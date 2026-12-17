import { Matrix4 } from '@treewyrm/freelancer/math'
import type { Fixture } from '#/harness.js'
import type { ScreenQuad } from '#/scene/flare.js'
import type { Frame } from '#/scene/frame.js'
import { Fade, withFade } from '#/scene/fade.js'
import { createRenderer } from '#/scene/render.js'
import { sheetDraw } from '#/scene/sheet.js'
import { stringQuads } from './label.js'
import { createCanvasRasterizer, textWidth, type TextFont } from './rasterizer.js'
import { textTexture } from './surface.js'

export interface TextReport {
  error: number
  /** Row 8 of a four-texel string at x 4: covered, half, barely, not at all. Its shadow is two right and down. */
  row: number[][]
  /** Row 10, the string's second, over its shadow's first. */
  shadowed: number[][]
  /** A panel with a sheet drawn before it, and half of one after. */
  panel: { left: number[]; right: number[] }
  /** The text at x 4, under a fade at half. */
  faded: number[]
  canvas: {
    width: number
    measured: number
    ascent: number
    descent: number
    /** The first and last rows and columns with any coverage. */
    rows: [number, number]
    columns: [number, number]
    /** Distinct coverage between none and whole: antialiasing. */
    partial: number
  }
}

export default ((gl) => {
  const renderer = createRenderer(gl)
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
  const surface = { width, height }
  const read = (x: number, y: number) => {
    const pixel = new Uint8Array(4)
    gl.readPixels(x, height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    return [...pixel].slice(0, 3)
  }
  const frameOf = (parts: Partial<Frame>): Frame => ({
    background: { x: 0, y: 0, z: 1 },
    hooks: [],
    view: Matrix4.identity,
    projection: Matrix4.identity,
    ambient: { x: 0, y: 0, z: 0 },
    lights: [],
    draws: [],
    effects: [],
    unsupported: [],
    unregistered: [],
    ...parts,
  })

  const coverage = [0xff, 0x80, 0x08, 0]
  const texture = textTexture('text', 4, 4, (at) => ((coverage[at % 4]! << 24) | 0xffffff) >>> 0)
  const quads = stringQuads(
    { x: 4, y: 8, width: 4, height: 4 },
    [255, 255, 255, 255],
    [8, 8, 8, 255],
    { width: 1024, height: 768 },
  )
  const text = frameOf({ quadLayers: [{ before: 0, batches: [{ texture, quads }] }] })
  const rowOf = (y: number) => Array.from({ length: 12 }, (_, x) => read(x, y))

  renderer.render(text)
  const row = rowOf(8)
  const shadowed = rowOf(10)

  const fade = new Fade()
  fade.cut(0.5)
  renderer.render(withFade(text, fade))
  const faded = read(4, 8)

  // A green sheet under the panel, then a red one over its right half.
  const sheet = (from: number, colour: [number, number, number, number]) =>
    sheetDraw(
      'sheet',
      [
        [from, 1],
        [1, 1],
        [1, -1],
        [from, -1],
      ],
      colour,
      Matrix4.identity,
    )
  const whole: ScreenQuad = {
    ...{ x0: -0.5, y0: -0.5, x1: width - 0.5, y1: height - 0.5, z: 1, rhw: 1 },
    ...{ u0: 0, v0: 0, u1: 1, v1: 1, color: 0xffffffff },
  }
  const white = textTexture('white', 1, 1, () => 0xffffffff)

  renderer.render(
    frameOf({
      draws: [sheet(-1, [0, 1, 0, 1]), sheet(0, [1, 0, 0, 1])],
      quadLayers: [{ before: 1, batches: [{ texture: white, quads: [whole] }] }],
    }),
  )
  const panel = { left: read(4, 8), right: read(width - 4, 8) }

  const rasterizer = createCanvasRasterizer()
  const font: TextFont = { family: 'sans-serif', height: 40 }
  const measured = textWidth(rasterizer, font, 'Hg')
  const { ascent, descent } = rasterizer.metrics(font)
  const pixels = rasterizer.rasterize(font, 'Hg', measured, font.height)
  const covered = [...pixels.keys()].filter((at) => pixels[at]!)
  const rows = covered.map((at) => Math.floor(at / measured))
  const columns = covered.map((at) => at % measured)

  return {
    error: gl.getError(),
    row,
    shadowed,
    panel,
    faded,
    canvas: {
      width: measured,
      measured: rasterizer.advance(font, 'H') + rasterizer.advance(font, 'g'),
      ascent,
      descent,
      rows: [Math.min(...rows), Math.max(...rows)],
      columns: [Math.min(...columns), Math.max(...columns)],
      partial: new Set([...pixels].filter((value) => value > 0 && value < 255)).size,
    },
  }
}) satisfies Fixture<TextReport>
