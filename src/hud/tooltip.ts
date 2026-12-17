/** A tooltip's box (`NnToolTipControl::Draw`, `0x4bdfe0`, and `nn_rollover.cpp`'s), under its text. Pure, no GL. */
import type { Matrix4 } from '@treewyrm/freelancer/math'
import type { Viewport } from '#/scene/camera.js'
import type { ByteColour, Draw } from '#/scene/frame.js'
import { batchDraw, pixelSpace } from '#/scene/immediate.js'
import { HUD_CHROME } from '#/scene/interface.js'
import { LOOP_INDICES, quadBatch } from './lines.js'

/** A button's tooltip (`nn_rollover.cpp`): its fill; its text is `INTERFACE_CYAN`. */
export const TOOLTIP_FILL: ByteColour = [0x43, 0x43, 0x43, 0xff]
/** The tooltip of something in space (`0x4bd8dc`): its fill and its text. */
export const OBJECT_TOOLTIP_FILL: ByteColour = [0x43, 0x61, 0x70, 0xff]
export const OBJECT_TOOLTIP_TEXT: ByteColour = [0xb9, 0xf7, 0xff, 0xff]

/** Round text of a size in pixels whose box starts at `x`, `y`: 3 wider and 2 taller, with a frame. */
export const tooltipDraws = (
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
  surface: Viewport,
  view: Matrix4,
  fill: ByteColour = TOOLTIP_FILL,
): Draw[] => {
  const left = Math.floor(x)
  const top = Math.floor(y)
  const right = left + width + 3
  const bottom = top + height + 2
  const corners = [
    [left, top, 0],
    [right, top, 0],
    [right, bottom, 0],
    [left, bottom, 0],
  ] as const
  const space = pixelSpace(surface, view)

  return [
    batchDraw('tooltip', quadBatch(corners, fill), space)!,
    batchDraw(
      'tooltip frame',
      { ...quadBatch(corners, HUD_CHROME), indices: [...LOOP_INDICES] },
      space,
      'lines',
    )!,
  ]
}
