import { readMaterialLibrary, getMaterial } from '@treewyrm/freelancer/material'
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import { readRigidModel } from '@treewyrm/freelancer/rigid'
import { readTextureLibrary, type Texture } from '@treewyrm/freelancer/texture'
import { Directory } from '@treewyrm/freelancer/utf'
import { getMesh, readVMeshLibrary } from '@treewyrm/freelancer/vmesh'
import type { Fixture } from '#/harness.js'
import { bracketLines } from '#/hud/contacts.js'
import type { HudCursor } from '#/hud/cursor.js'
import { collectHudFrame, type HudTooltip } from '#/hud/frame.js'
import { gaugeBatches, type HudGauges } from '#/hud/gauges.js'
import { montageCell, type HudIcon } from '#/hud/montage.js'
import { barDraws } from '#/hud/reticle.js'
import { hudRect, type ScreenContact } from '#/hud/screen.js'
import { placeParts, type ByteColour, type SceneModel } from '#/scene/frame.js'
import { HUD_RED, HUD_WHITE, tintOf } from '#/scene/interface.js'
import { createRenderer } from '#/scene/render.js'

/** An icon by its page in `buttontextures.txm` and its cell there. */
export interface PageIcon extends Omit<HudIcon, 'tile'> {
  page: string
  cell: number
  side: number
}

export interface HudArgs {
  /** In draw order. `gauges` follows the one it names. */
  windows: { model: string; position: Vector3; tint?: ByteColour }[]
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
  const directory = async (path: string) => Directory.read(await read(path))
  const generic = readVMeshLibrary(await directory('INTERFACE/interface.generic.vms'))
  const pages = [...readTextureLibrary(await directory('INTERFACE/buttontextures.txm'))]
  const cursors = [...readTextureLibrary(await directory('SCREENS/cursor.txm'))]
  const image = (of: typeof pages, name: string): Texture => {
    const found = of.find((one) => one.name.toLowerCase() === name.toLowerCase())
    if (found?.type !== 'image') throw new Error(`No texture ${name}`)
    return found
  }
  const iconsOf = (icons: readonly PageIcon[]): HudIcon[] =>
    icons.map(({ page, cell, side, ...icon }) => ({
      ...icon,
      tile: { texture: image(pages, page), ...montageCell(cell, side) },
    }))

  const models: SceneModel[] = []
  for (const { model: path, position, tint } of scene.windows) {
    const root = await directory(`INTERFACE/${path}`)
    const materials = [...readMaterialLibrary(root)]
    const textures = [...readTextureLibrary(root)]

    models.push({
      parts: placeParts(readRigidModel(root), Matrix4.translation(position)),
      mesh: (id) => getMesh(generic, id),
      material: (id) => getMaterial(materials, id),
      texture: (name) => textures.find((one) => one.name.toLowerCase() === name.toLowerCase()),
      ...(tint && { instance: tintOf(tint) }),
    })
  }

  const surface = { width, height }
  const [hull] = placeParts(
    readRigidModel(await directory('INTERFACE/HUD/hud_reticle_health.3db')),
    Matrix4.identity,
  )
  const { position, scale, hull: ratio } = scene.bar
  const frame = collectHudFrame({
    surface,
    flight: [
      {
        draws: barDraws(
          [{ rect: hudRect(hull!.reference.boundingBox), ratio, colour: HUD_RED }],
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
    cursor: { colour: HUD_WHITE, ...scene.cursor, texture: image(cursors, 'newcursors') },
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
