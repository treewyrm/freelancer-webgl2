/**
 * The HUD's soft lines: Win3D's line batch (`ImmedBatchAddLine`, `0x5a2a40`), each a strip either side
 * of the line that fades to nothing. Pure, no GL.
 */
import type { Matrix4 } from '@treewyrm/freelancer/math'
import type { Viewport } from '#/scene/camera.js'
import type { ByteColour, Draw } from '#/scene/frame.js'
import { batchDraw, pixelSpace, type ImmediateBatch } from '#/scene/immediate.js'

const f = Math.fround

export type Pixel = readonly [x: number, y: number]

export interface HudLine {
  from: Pixel
  to: Pixel
  colour: ByteColour
  /** Pixels from the line to where it has faded out, either side. 2 when absent, as every retail one. */
  width?: number
}

const INDICES = [0, 1, 2, 2, 3, 1, 4, 5, 6, 6, 7, 5]
// `DAT_005d3e88`.
const QUARTER_TURN = 1.57079632675

/** The lines' vertices, eight each: both ends twice, beside each end's faded point. */
export const lineBatch = (lines: readonly HudLine[]): ImmediateBatch => {
  const batch: ImmediateBatch = { vertices: [], colors: [], indices: [], count: 0 }

  for (const { from, to, colour, width = 2 } of lines) {
    const angle = Math.atan2(to[0] - from[0], to[1] - from[1]) + QUARTER_TURN
    const x = Math.sin(angle) * width
    const y = f(Math.cos(angle)) * width
    const [red, green, blue, alpha] = colour

    batch.indices.push(...INDICES.map((index) => index + batch.count))
    for (const side of [1, -1])
      for (const end of [from, to]) {
        batch.vertices.push(end[0], end[1], 0, 0, 0)
        batch.vertices.push(f(end[0] + x * side), f(end[1] + y * side), 0, 0, 0)
        batch.colors.push(blue, green, red, alpha, blue, green, red, 0)
      }
    batch.count += 8
  }

  return batch
}

/** The lines as one draw, or nothing. */
export const linesDraw = (
  lines: readonly HudLine[],
  surface: Viewport,
  view: Matrix4,
): Draw | undefined => batchDraw('hud lines', lineBatch(lines), pixelSpace(surface, view))

/** Corners in order as a filled quad, and as the one-pixel loop around it (`Win3DBegin` 8 and 7). */
export const quadBatch = (
  corners: readonly (readonly [x: number, y: number, z: number])[],
  [red, green, blue, alpha]: ByteColour,
): ImmediateBatch => ({
  count: corners.length,
  vertices: corners.flatMap(([x, y, z]) => [x, y, z, 0, 0]),
  colors: corners.flatMap(() => [blue, green, red, alpha]),
  indices: [0, 1, 2, 0, 2, 3],
})

export const LOOP_INDICES: readonly number[] = [0, 1, 1, 2, 2, 3, 3, 0]
