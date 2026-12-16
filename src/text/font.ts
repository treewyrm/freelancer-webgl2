/**
 * The interface's fonts: `FontImp` (`src/freelancer/Client/font_imp.cpp`), a `fonts.ini` face whose
 * height follows the surface's. Pure, no GL.
 */
import type { Viewport } from '#/scene/camera.js'
import { fontKey, textWidth, type TextFont, type TextRasterizer } from './rasterizer.js'

const f = Math.fround

/** A `[TrueType]` section of `fonts.ini`. The game builds each plain: no key sets the three styles. */
export interface TextFace extends Omit<TextFont, 'height'> {
  /** `fixed_height`: the cell's height over the surface's. */
  fixedHeight: number
}

export interface TextLimits {
  /** The string whose width sizes every font. */
  pangram: string
  /** The surface a face is authored for. */
  reference: Viewport
  /** How near the pangram's share of the surface must come to the reference's. */
  tolerance: number
  /** The height the search stops shrinking at. */
  minimum: number
  /** The widest surface with a shadow one pixel away, not two (`0x412e8b`). */
  narrow: number
}

export const RETAIL_TEXT_LIMITS: Readonly<TextLimits> = {
  pangram: 'In the beginning the Earth was without form and void.',
  reference: { width: 800, height: 600 },
  tolerance: 0.001,
  minimum: 4,
  narrow: 800,
}

/**
 * A face's cell height on a surface, in pixels (`0x416110`, `0x416f50`): its share of the height, then
 * a pixel at a time until the pangram spans the share of the width it does at 800 by 600. So text keeps
 * to the width on a surface that isn't 4:3, as the interface's models do. Growing stops short of the
 * target, shrinking on the first height at or under it.
 */
export const textHeight = (
  rasterizer: TextRasterizer,
  { fixedHeight, ...style }: TextFace,
  surface: Viewport,
  limits: Readonly<TextLimits> = RETAIL_TEXT_LIMITS,
): number => {
  const fixed = f(fixedHeight)
  const share = (height: number, width: number) =>
    textWidth(rasterizer, { ...style, height }, limits.pangram) / width
  const start = Math.floor(surface.height * fixed + 0.5)
  let delta = 0

  if (fixed !== 0) {
    const reference = Math.floor(fixed * limits.reference.height + 0.5)
    const target = f(share(reference, limits.reference.width))
    let ratio = share(start, surface.width)
    const step = ratio > target ? -1 : 1

    while (Math.abs(ratio - target) > limits.tolerance) {
      ratio = share(start + delta + step, surface.width)
      if (step > 0) {
        // A rasteriser that measures the same at every size would never arrive.
        if (ratio > target || start + delta >= surface.height) break
        delta += step
      } else {
        delta += step
        if (ratio <= target || start + delta <= limits.minimum) break
      }
    }
  }

  return Math.floor(delta + f(fixed * surface.height) + 0.5)
}

/** Each face's font per surface, searched for once, as `ScaleDeltaByWidth` keeps it. */
export class FaceSizes {
  readonly #heights = new Map<string, number>()

  constructor(
    readonly rasterizer: TextRasterizer,
    readonly limits: Readonly<TextLimits>,
  ) {}

  font(face: TextFace, surface: Viewport): TextFont {
    const { fixedHeight, ...style } = face
    const key = `${surface.width}x${surface.height}|${fixedHeight}|${fontKey({ ...style, height: 0 })}`
    let height = this.#heights.get(key)

    if (height === undefined) {
      height = textHeight(this.rasterizer, face, surface, this.limits)
      this.#heights.set(key, height)
    }

    return { ...style, height }
  }
}
