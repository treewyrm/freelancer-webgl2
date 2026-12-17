import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { Fixture } from '#/harness.js'
import { bracketLines } from '#/hud/contacts.js'
import type { HudCursor } from '#/hud/cursor.js'
import { collectHudFrame, type HudTooltip } from '#/hud/frame.js'
import { gaugeBatches, type HudGauges } from '#/hud/gauges.js'
import { barDraws } from '#/hud/reticle.js'
import type { ScreenContact } from '#/hud/screen.js'
import type { ByteColour } from '#/scene/frame.js'
import { HUD_RED, HUD_WHITE } from '#/scene/interface.js'
import { createRenderer } from '#/scene/render.js'
import { loadHudArt, type HudModel, type PageIcon } from './hud-load.js'

export interface HudArgs {
  /** In draw order. `gauges` follows the one it names. */
  windows: HudModel[]
  gauges: { after: string; values: HudGauges }
  bracket: { at: ScreenContact; colour: ByteColour }
  bar: { position: Vector3; scale: number; hull: number }
  flightIcons: PageIcon[]
  icons: PageIcon[]
  /** What retail's draws of the windows had for a texture transform: u's and v's offsets. */
  offsets: ([u: number, v: number] | undefined)[]
  tooltip: HudTooltip
  cursor: Omit<HudCursor, 'texture'>
}

export interface HudReport {
  /** Over black, then over white: RGBA rows, top row first, as base64. */
  pixels: [string, string]
  /** The windows' models, as drawn. */
  windows: { count: number; blend: boolean; diffuse: number[]; place: number[] }[]
  unsupported: string[]
  unregistered: string[]
  error: number
}

export default (async (gl, { args, read }) => {
  const scene = args as HudArgs
  const { width, height } = gl.canvas
  const { iconsOf, modelsOf, rectOf, cursor } = await loadHudArt(read)
  const models = await modelsOf(scene.windows)
  const surface = { width, height }
  const rect = await rectOf('hud_reticle_health')
  const { position, scale, hull: ratio } = scene.bar
  const frame = collectHudFrame({
    surface,
    flight: [
      {
        draws: barDraws(
          [{ rect, ratio, colour: HUD_RED }],
          Matrix4.multiply(Matrix4.translation(position), Matrix4.scaling(scale)),
        ),
        lines: bracketLines(scene.bracket.at, scene.bracket.colour),
        icons: iconsOf(scene.flightIcons),
      },
    ],
    windows: {
      models,
      panels: [
        {
          before: scene.windows.findIndex(({ model }) => model === scene.gauges.after) + 1,
          batches: gaugeBatches(scene.gauges.values, surface),
        },
      ],
      icons: iconsOf(scene.icons),
    },
    tooltip: scene.tooltip,
    cursor: { colour: HUD_WHITE, ...scene.cursor, texture: cursor },
  })
  // The windows' models draw in the interface's own materials, after the flight's and before the tooltip.
  const windows = frame.draws.filter(
    ({ materialName }) => !/^(hud|tooltip|cursor)\b/.test(materialName),
  )
  windows.forEach((draw, at) => {
    const offset = scene.offsets[at]
    if (offset) draw.uvTransform = { offset, scale: [1, 1] }
  })

  const renderer = createRenderer(gl)
  const picture = (level: number) => {
    renderer.render({ ...frame, background: { x: level, y: level, z: level } })

    const raw = new Uint8Array(width * height * 4)

    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw)

    let text = ''
    for (let y = height - 1; y >= 0; y--)
      text += String.fromCharCode(...raw.subarray(y * width * 4, (y + 1) * width * 4))
    return btoa(text)
  }
  const white = picture(1)
  const pixels: [string, string] = [picture(0), white]
  const error = gl.getError()

  renderer.dispose()
  return {
    pixels,
    windows: windows.map(({ count, blend, diffuse, world }) => ({
      count,
      blend,
      diffuse,
      place: [...Matrix4.toArray(world).slice(12, 15)],
    })),
    unsupported: frame.unsupported,
    unregistered: frame.unregistered,
    error,
  }
}) satisfies Fixture<HudReport>
