import { Matrix4 } from '@treewyrm/freelancer/math'
import type { Fixture } from '#/harness.js'
import type { ScreenQuad } from './flare.js'
import type { Draw, Frame, ScreenQuadBatch } from './frame.js'
import { batchDraw, pixelSpace } from './immediate.js'
import { createRenderer } from './render.js'

export interface ImmediateReport {
  error: number
  /** Pixels by D3D's rows, RGB, of each picture. */
  quads: number[][][]
  shapes: number[][][]
}

const SIZE = { width: 32, height: 32 }

// Two texels, black and white, side by side.
const halves = {
  name: 'halves',
  type: 'image' as const,
  storage: 'targa' as const,
  format: 'rgba32_8888' as const,
  width: 2,
  height: 1,
  flip: false,
  levels: [new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255])],
}

const quad = (
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  color: number,
  corners?: ScreenQuad['corners'],
): ScreenQuad => ({ x0, y0, x1, y1, z: 1, rhw: 1, u0: 0, v0: 0, u1: 1, v1: 1, color, corners })

const frameOf = (draws: Draw[], batches: ScreenQuadBatch[]): Frame => ({
  background: { x: 0, y: 0, z: 1 },
  hooks: [],
  view: Matrix4.identity,
  projection: Matrix4.identity,
  ambient: { x: 0, y: 0, z: 0 },
  lights: [],
  draws,
  quadLayers: [{ before: draws.length, batches }],
  effects: [],
  unsupported: [],
  unregistered: [],
})

export default ((gl) => {
  const renderer = createRenderer(gl)
  const picture = (frame: Frame) => {
    renderer.render(frame)

    const pixels = new Uint8Array(32 * 32 * 4)

    gl.readPixels(0, 0, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return Array.from({ length: 32 }, (_, y) =>
      Array.from({ length: 32 }, (_, x) => [
        ...pixels.slice(((31 - y) * 32 + x) * 4, ((31 - y) * 32 + x) * 4 + 3),
      ]),
    )
  }

  const quads = picture(
    frameOf(
      [],
      [
        // Half red over blue, then the same with blending off.
        { quads: [quad([2, 2, 6, 6], 0x80ff0000)] },
        { quads: [quad([8, 2, 12, 6], 0x80ff0000)], opaque: true },
        { quads: [quad([14, 2, 18, 6], 0x80ff0000)] },
        // Eight pixels over two texels, by the nearest and between them.
        { texture: halves, quads: [quad([2, 10, 10, 12], 0xffffffff)] },
        { texture: halves, quads: [quad([12, 10, 20, 12], 0xffffffff)], filter: 'linear' },
        // A quarter turn: `(u0, v0)` at the top right, so the black texel is along the top.
        {
          texture: halves,
          quads: [
            quad([0, 0, 0, 0], 0xffffffff, [
              [10, 20],
              [2, 20],
              [2, 28],
              [10, 28],
            ]),
          ],
        },
      ],
    ),
  )

  const space = pixelSpace(SIZE, Matrix4.identity)
  const corners = [
    [4, 4],
    [12, 4],
    [12, 10],
    [4, 10],
  ]
  const batch = (colour: number[], indices: number[]) => ({
    count: 4,
    vertices: corners.flatMap(([x, y]) => [x!, y!, 0, 0, 0]),
    colors: corners.flatMap(() => colour),
    indices,
  })
  const shapes = picture(
    frameOf(
      [
        batchDraw('fill', batch([0, 0, 255, 255], [0, 1, 2, 0, 2, 3]), space)!,
        batchDraw('loop', batch([0, 255, 0, 255], [0, 1, 1, 2, 2, 3, 3, 0]), space, 'lines')!,
        // Fades from white at its left to nothing at its right.
        batchDraw(
          'fade',
          {
            count: 4,
            vertices: [4, 20, 0, 0, 0, 20, 20, 0, 0, 0, 20, 24, 0, 0, 0, 4, 24, 0, 0, 0],
            colors: [255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255, 255],
            indices: [0, 1, 2, 0, 2, 3],
          },
          space,
        )!,
      ],
      [],
    ),
  )
  const report = { error: gl.getError(), quads, shapes }

  renderer.dispose()
  return report
}) satisfies Fixture<ImmediateReport>
