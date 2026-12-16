/** The stock menu's labels in the game's own font, where retail's stand: run by `menu-text.gpu.test.ts`. */
import { Matrix4 } from '@treewyrm/freelancer/math'
import type { Fixture } from '#/harness.js'
import { createRenderer } from '#/scene/render.js'
import { TextPainter } from '#/text/label.js'
import { readFontHinting } from '#/text/hinting.js'
import { createCanvasRasterizer } from '#/text/rasterizer.js'

export type MenuTextReport = { size: number[]; at: number[] }[]

const TEXTS = [
  ['NEW GAME', 142, 212, 0.0435],
  ['LOAD GAME', 139, 294, 0.0435],
  ['MULTIPLAYER', 131, 375, 0.0435],
  ['OPTIONS', 149, 457, 0.0435],
  ['EXIT', 168, 539, 0.0435],
  ['VER. 1.0', 936, 732, 0.03],
] as const

export default (async (gl, { read }) => {
  const bytes = await read('AgencyR.TTF')
  document.fonts.add(await new FontFace('Agency FB', bytes.slice().buffer).load())
  const hinting = readFontHinting(bytes)
  const painter = new TextPainter(createCanvasRasterizer({ hinting: () => hinting }))
  const surface = { width: 1024, height: 768 }
  const spread = Math.tan((27.216 * Math.PI) / 180)
  const batches = painter.labels(
    TEXTS.map(([text, x, y, fixedHeight]) => ({
      text,
      face: { family: '"Agency FB"', fixedHeight },
      position: {
        x: ((x + 0.25) / 512 - 1) * spread,
        y: (1 - (y + 0.25) / 384) * spread * 0.75,
        z: -1,
      },
      width: 1,
      colour: [0x87, 0xc3, 0xe0, 0xff],
    })),
    surface,
  )
  createRenderer(gl).render({
    background: { x: 15 / 255, y: 15 / 255, z: 41 / 255 },
    hooks: [],
    view: Matrix4.identity,
    projection: Matrix4.identity,
    ambient: { x: 0, y: 0, z: 0 },
    lights: [],
    draws: [],
    quadLayers: [{ before: 0, batches }],
    effects: [],
    unsupported: [],
    unregistered: [],
  })
  return batches.map(({ texture: { width, height }, quads }) => ({
    size: [width, height],
    at: [quads[1]!.x0, quads[1]!.y0],
  }))
}) satisfies Fixture<MenuTextReport>
