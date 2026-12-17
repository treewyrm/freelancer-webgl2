import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
import { readRigidModel } from '@treewyrm/freelancer/rigid'
import { readTextureLibrary, type Texture } from '@treewyrm/freelancer/texture'
import { Directory } from '@treewyrm/freelancer/utf'
import { getMesh, readVMeshLibrary } from '@treewyrm/freelancer/vmesh'
import type { Fixture } from '#/harness.js'
import { commWindow } from '#/hud/comm.js'
import { collectHudFrame, type HudLayer } from '#/hud/frame.js'
import { gaugeBatches } from '#/hud/gauges.js'
import { targetView } from '#/hud/target-view.js'
import { placeParts } from '#/scene/frame.js'
import { createRenderer } from '#/scene/render.js'
import { loadScene } from './load.js'
import { scenes } from './scenes.js'

export interface HudWindowsReport {
  error: number
  unsupported: string[]
  /** The target's lines: how many pixels of each colour, as `r,g,b`. */
  target: Record<string, number>
  /** Pixels of the comm window's picture that its speaker changes, and those its static does. */
  speaker: number
  noise: number
  /** Their share of the picture's pixels. */
  picture: number
  /** Pixels drawn by either outside its rectangle, the comm window's border aside. */
  stray: number
  /** Pixels of what's drawn after both that differ from the same drawn alone. */
  after: number
}

/** A target's view and a comm window from retail's art, which no capture shows yet. */
export default (async (gl, { read }) => {
  const { width, height } = gl.canvas
  const surface = { width, height }
  const directory = async (path: string) => Directory.read(await read(path))

  const ship = await directory('SHIPS/LIBERTY/LI_ELITE/li_elite.cmp')
  const meshes = readVMeshLibrary(ship)
  const parts = placeParts(readRigidModel(ship), Matrix4.identity, { level: 3 })
  const target = targetView(
    {
      sight: {
        centre: { x: 0, y: 0, z: 0 },
        radius: 10,
        from: { position: { x: -40, y: 25, z: 30 }, orientation: Matrix3.identity },
      },
      model: { parts, mesh: (id) => getMesh(meshes, id) },
      stateOf: (part) => (parts.indexOf(part) % 3 ? {} : { health: 0.4 }),
    },
    surface,
  )

  const reed = scenes.get('character_reed')!
  const textures = [...readTextureLibrary(await directory('INTERFACE/HUD/hud.txm'))]
  const image = (name: string): Texture => {
    const found = textures.find((entry) => entry.name.toLowerCase() === name)
    if (found?.type !== 'image') throw new Error(`hud.txm has no ${name}`)
    return found
  }
  const { scene } = await loadScene(
    {
      ...reed,
      // Facing the camera. The loader stands a character by its script's height, so it's moved after.
      character: {
        ...reed.character!,
        position: [0, 0, 0],
        orientation: [
          [-1, 0, 0],
          [0, 1, 0],
          [0, 0, -1],
        ],
      },
    },
    read,
  )
  // `male_speaker_offset`.
  const offset = Matrix4.translation({ x: 0, y: -1.25, z: -2.15 })
  const speaker = scene.models.map((model) => ({
    ...model,
    parts: model.parts.map((part) => ({ ...part, world: Matrix4.multiply(offset, part.world) })),
  }))
  const nobody = speaker.map((model) => ({ ...model, parts: [] }))
  const comm = (of: typeof speaker, noise = false): HudLayer[] =>
    commWindow(
      { speaker: of, backdrop: image('backdrop'), ...(noise && { noise: image('static') }) },
      surface,
    ).map((layer) => ({ before: 0, ...layer }))

  const renderer = createRenderer(gl)
  const unsupported = new Set<string>()
  // The gauges go after, drawn by another program and over every layer.
  const picture = (layers: HudLayer[]) => {
    const frame = collectHudFrame({
      surface,
      windows: {
        layers,
        panels: [{ before: 0, batches: gaugeBatches({ power: 1, shield: 1, hull: 1 }, surface) }],
      },
    })
    const pixels = new Uint8Array(width * height * 4)

    frame.unsupported.forEach((name) => unsupported.add(name))
    renderer.render(frame)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return pixels
  }

  const view: HudLayer = { before: 0, insets: [target] }
  const bare = picture([])
  const viewed = picture([view])
  const empty = picture(comm(nobody))
  const spoken = picture(comm(speaker))
  const noisy = picture(comm(speaker, true))
  const all = picture([view, ...comm(speaker, true)])

  const window = comm(speaker).flatMap(({ insets = [] }) => insets)[0]!.viewport
  const inside = (x: number, y: number, box: typeof window, margin = 0) =>
    x >= box.x - margin &&
    x < box.x + box.width + margin &&
    y >= box.y - margin &&
    y < box.y + box.height + margin
  const differs = (a: Uint8Array, b: Uint8Array, at: number) =>
    a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2]
  const report: HudWindowsReport = {
    error: gl.getError(),
    unsupported: [...unsupported],
    target: {},
    speaker: 0,
    noise: 0,
    picture: window.width * window.height,
    stray: 0,
    after: 0,
  }

  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = ((height - 1 - y) * width + x) * 4

      if (inside(x, y, target.viewport)) {
        if (differs(viewed, bare, at)) {
          const colour = [...viewed.subarray(at, at + 3)].join()
          report.target[colour] = (report.target[colour] ?? 0) + 1
        }
      } else if (inside(x, y, window)) {
        if (differs(spoken, empty, at)) report.speaker++
        if (differs(noisy, spoken, at)) report.noise++
      } else if (inside(x, y, window, 4)) continue
      else if (bare[at]! + bare[at + 1]! + bare[at + 2]!) {
        if (differs(all, bare, at)) report.after++
      } else if (differs(all, bare, at)) report.stray++
    }

  renderer.dispose()
  return report
}) satisfies Fixture<HudWindowsReport>
