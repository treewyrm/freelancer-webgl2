/**
 * A nebula's fog overlay: `FNebulaEffect::DrawFogOverlay` (`LAB_00508b00`, `cli_nebula.cpp`). Inside
 * a field, after the main lists, one quad over the viewport in the fog's colour, as opaque as the
 * camera is deep, so what lies outside the nebula fades to its fog. Pure, no GL.
 */
import type { Matrix4 } from '@treewyrm/freelancer/math'
import type { Draw } from './frame.js'
import type { NebulaState, SpaceNebula } from './nebula.js'
import { sheetDraw } from './sheet.js'

const f = Math.fround

/**
 * `+0x2b8`, per nebula: set on the frame the camera's depth reaches 1, which still draws, and cleared
 * once it's under 1 again. While set, no overlay. Kept here as retail keeps it on the nebula.
 */
const latched = new WeakMap<SpaceNebula, boolean>()

/**
 * The overlay for a frame in a field, or nothing: none at a depth of 0 or less, nor past the frame
 * that reached 1. The quad runs from the viewport's corner to its last pixel, `0` to `width - 1`
 * (`GetViewport`'s rectangle ends on it), under `Win3DSetOrtho2DForCamera`, so retail leaves the
 * last column and row bare. Without a viewport it covers the whole view. Untextured (`0xde1` off),
 * blended, with no depth test or writes and no culling; `ALPHAREF` is the frame's, 0 as captured.
 */
export const fogOverlayDraw = (
  { nebula, depth }: NebulaState,
  view: Matrix4,
  viewport?: { width: number; height: number },
): Draw | undefined => {
  if (depth < 1) latched.set(nebula, false)
  if (!(depth < 1) && latched.get(nebula)) return undefined
  if (!(depth > 0)) return undefined
  if (depth >= 1) latched.set(nebula, true)

  const { color } = nebula.fog
  // In clip space: the ortho's x · 2 / width - 1 and 1 - y · 2 / height.
  const right = viewport ? f(f(viewport.width - 1) * (2 / viewport.width) - 1) : 1
  const bottom = viewport ? f(1 - f(viewport.height - 1) * (2 / viewport.height)) : -1
  const corners: [number, number][] = [
    [-1, 1],
    [right, 1],
    [right, bottom],
    [-1, bottom],
  ]

  return sheetDraw('fog overlay', corners, [color.x, color.y, color.z, depth], view)
}
