/**
 * The comm window: whoever's on the radio, behind static (`hud_comm.cpp`). Pure, no GL. See
 * docs/retail/HUD.md.
 */
import { Matrix3, Matrix4, Vector3 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { Camera, Viewport } from '#/scene/camera.js'
import { collectFrame, type Draw, type FrameInset, type SceneModel } from '#/scene/frame.js'
import { batchDraw, pixelSpace } from '#/scene/immediate.js'
import { HUD_CHROME } from '#/scene/interface.js'
import { DEFAULT_SAMPLER } from '#/texture/texture.js'
import { LOOP_INDICES, quadBatch } from './lines.js'
import { projectInterface } from './screen.js'

const f = Math.fround

/** What the executable hardcodes and what `hud.ini`'s `[Receiver]` writes over it. */
export interface CommLimits {
  /** Its middle in interface space, which the constructor fixes whatever `win_pos` says (`0x4cd740`). */
  position: Vector3
  /** `win_size`. */
  size: readonly [width: number, height: number]
  /** `video_fovx`: half the portrait camera's horizontal field, in degrees. */
  fovh: number
}

export const RETAIL_COMM_LIMITS: Readonly<CommLimits> = {
  position: { x: f(-1.068), y: f(0.65), z: f(-2.392) },
  size: [f(0.2), f(0.2)],
  fovh: 5,
}

/** The portrait's camera stands at the origin: place the speaker before it. */
export const commCamera = (fovh = RETAIL_COMM_LIMITS.fovh): Camera => ({
  position: Vector3.zero,
  orientation: Matrix3.identity,
  fovh,
  near: f(1.4),
  far: 50,
})

export interface CommWindow {
  /**
   * The speaker's parts, as `placeCostume` makes them, turned by `speaker_rotate` and standing at
   * `male_speaker_offset` or the female's. None, and the window shows no picture.
   */
  speaker: SceneModel[]
  /** `backdrop`'s texture, the whole of it. */
  backdrop: Texture
  /** `static`'s texture, while there's static. */
  noise?: Texture
  /** 0 to 1 twice: where the static's texture starts, which the game draws anew each frame. */
  scatter?: readonly [u: number, v: number]
  time?: number
  limits?: Partial<CommLimits>
}

const textured = (entry: Texture): Draw['texture'] => ({
  name: entry.name,
  entry,
  sampler: DEFAULT_SAMPLER,
  uvSet: 0,
})

/** Its frame, then its picture, then the static: a `HudWindows` layer each, in that order. */
export const commWindow = (
  { speaker, backdrop, noise, scatter = [0, 0], time = 0, limits }: CommWindow,
  surface: Viewport,
): { draws?: Draw[]; insets?: Omit<FrameInset, 'before'>[] }[] => {
  const { position, size, fovh } = { ...RETAIL_COMM_LIMITS, ...limits }
  const { x, y, z } = position
  const left = f(x - f(0.105))
  const top = f(y + f(0.105))
  const right = f(left + f(0.207))
  const bottom = f(top - f(0.207))
  const border = batchDraw(
    'comm frame',
    {
      ...quadBatch(
        [
          [left, top, z],
          [right, top, z],
          [right, bottom, z],
          [left, bottom, z],
        ],
        HUD_CHROME,
      ),
      indices: [...LOOP_INDICES],
    },
    // `ONE, ZERO`: whatever its alpha.
    { blend: false },
    'lines',
  )!

  const pixel = (across: number, up: number) =>
    projectInterface({ x: x + (across * size[0]) / 2, y: y + (up * size[1]) / 2, z }, surface).map(
      Math.trunc,
    ) as [number, number]
  const [first, above] = pixel(-1, 1)
  const [last, below] = pixel(1, -1)
  const viewport = { x: first, y: above, width: last - first + 1, height: below - above + 1 }
  const layers: ReturnType<typeof commWindow> = [{ draws: [border] }]

  if (speaker.length) {
    const frame = collectFrame({
      camera: commCamera(fovh),
      aspect: viewport.width / viewport.height,
      ambient: { x: 0x14 / 255, y: 0x14 / 255, z: 0x14 / 255 },
      lights: [
        {
          // A point a hand's width off the camera, which its range of 1e9 never fades.
          color: { x: 0x80 / 255, y: 0x80 / 255, z: 0x80 / 255 },
          direction: { x: 0, y: 0, z: -1 },
          position: { x: f(0.23), y: f(0.31), z: f(-0.92) },
          range: 1e9,
          attenuation: { x: 1, y: 0, z: 0 },
        },
      ],
      models: speaker,
      time,
    })
    const behind = batchDraw(
      'comm backdrop',
      {
        count: 4,
        vertices: [
          [-3, 3, 0, 0],
          [3, 3, 1, 0],
          [3, -3, 1, 1],
          [-3, -3, 0, 1],
        ].flatMap(([atX, atY, u, v]) => [atX!, atY!, -30, u!, v!]),
        colors: Array.from({ length: 4 }, () => [0xc8, 0x80, 0x80, 0xff]).flat(),
        indices: [0, 1, 2, 0, 2, 3],
      },
      { texture: textured(backdrop), blend: false, alphaFunction: 'always' },
    )!
    const draws = [behind, ...frame.draws]

    layers.push({
      insets: [
        {
          viewport,
          frame: {
            ...frame,
            draws,
            hooks: frame.hooks.map((hook) => ({ ...hook, before: hook.before + 1 })),
          },
        },
      ],
    })
  }

  if (noise) {
    const [u, v] = scatter
    layers.push({
      draws: [
        batchDraw(
          'comm static',
          {
            count: 4,
            vertices: [
              [first, above, u, v],
              [last, above, u + 1, v],
              [last, below, u + 1, v + 1],
              [first, below, u, v + 1],
            ].flatMap(([atX, atY, atU, atV]) => [atX!, atY!, 0, atU!, atV!]),
            colors: Array.from({ length: 16 }, () => 0xff),
            indices: [0, 1, 2, 0, 2, 3],
          },
          // `static_blend` 2, which `hud.ini` leaves be: `SRCALPHA, ONE`.
          {
            ...pixelSpace(surface, Matrix4.identity),
            texture: textured(noise),
            blendMode: 'alphaAdd',
          },
        )!,
      ],
    })
  }

  return layers
}
