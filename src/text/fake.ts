/** A rasteriser for Node's tests, never shipped: every character half as wide as its cell is high. */
import type { TextRasterizer } from './rasterizer.js'

export const fakeRasterizer = (
  advance: TextRasterizer['advance'] = ({ height }) => Math.round(height / 2),
): TextRasterizer => ({
  metrics: ({ height }) => {
    const ascent = Math.round(height * 0.75)
    return { ascent, descent: height - ascent }
  },
  advance,
  rasterize: (_font, _text, width, height) => new Uint8Array(width * height).fill(255),
})
