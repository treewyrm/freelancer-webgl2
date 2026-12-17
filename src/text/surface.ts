/**
 * Rasterised text as a texture: 8 bits a channel, its coverage in its alpha, so an edge blends with what's
 * behind it. The game's is A1R5G5B5 with the coverage in the colour and alpha set wherever that isn't 0
 * (`0x412b80`), which darkens what an edge half covers. GDI's hinting leaves few such pixels; a canvas
 * leaves one along every stroke, and they'd outline the text in black. See docs/retail/TEXT.md.
 */
import type { Texture } from '@treewyrm/freelancer/texture'

/** A texture of `0xAARRGGBB` pixels, the colour not multiplied by the alpha. */
export const textTexture = (
  name: string,
  width: number,
  height: number,
  pixelAt: (at: number) => number,
): Texture => {
  const level = new Uint8Array(width * height * 4)

  for (let at = 0; at < width * height; at++) {
    const pixel = pixelAt(at)
    level.set([(pixel >>> 16) & 0xff, (pixel >>> 8) & 0xff, pixel & 0xff, pixel >>> 24], at * 4)
  }

  return {
    name,
    type: 'image',
    storage: 'targa',
    format: 'rgba32_8888',
    width,
    height,
    flip: false,
    levels: [level],
  }
}
