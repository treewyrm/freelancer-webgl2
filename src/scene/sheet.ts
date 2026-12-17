/**
 * A flat quad laid over the viewport in one colour, as Win3D's immediate layer draws it
 * (`win3d_immediate.cpp`): FVF `0x142`, untextured, no depth test or writes, no culling. Pure, no GL.
 */
import { Matrix4 } from '@treewyrm/freelancer/math'
import type { Draw } from './frame.js'
import { batchDraw } from './immediate.js'
import { unitByteRounded } from './retail.js'

/**
 * The quad through four corners in clip space, its colour red, green, blue and alpha from 0 to 1,
 * each a byte by `ScaleClampToByte`. `view` is the frame's, undone by the draw's `world`.
 */
export const sheetDraw = (
  name: string,
  corners: readonly (readonly [number, number])[],
  [red, green, blue, alpha]: readonly [number, number, number, number],
  view: Matrix4,
  blend = true,
): Draw => {
  const bytes = [blue, green, red, alpha].map(unitByteRounded)

  return batchDraw(
    name,
    {
      count: corners.length,
      vertices: corners.flatMap(([x, y]) => [x, y, 0, 0, 0]),
      colors: corners.flatMap(() => bytes),
      indices: [0, 1, 2, 0, 2, 3],
    },
    { world: Matrix4.invert(view), projection: Matrix4.identity, blend },
  )!
}
