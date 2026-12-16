/** Rasterised text as the texture the game uploads: A1R5G5B5, its alpha set wherever it isn't black. */
import type { Texture } from '@treewyrm/freelancer/texture'

/**
 * A texture of `0xRRGGBB` pixels' top five bits a channel. Alpha is 1 for any that isn't then 0
 * (`0x412b80`), so an antialiased edge covers what's behind it in a darker colour: text has a dark rim.
 * That GDI truncates to five bits is not checked.
 */
export const textTexture = (
  name: string,
  width: number,
  height: number,
  colourAt: (at: number) => number,
): Texture => {
  const level = new Uint8Array(width * height * 2)

  for (let at = 0; at < width * height; at++) {
    const rgb = colourAt(at)
    const pixel = ((rgb >> 9) & 0x7c00) | ((rgb >> 6) & 0x3e0) | ((rgb >> 3) & 0x1f)

    if (!pixel) continue
    level[at * 2] = pixel & 0xff
    level[at * 2 + 1] = (pixel >> 8) | 0x80
  }

  return {
    name,
    type: 'image',
    storage: 'dds',
    format: 'rgba16_5551',
    width,
    height,
    flip: false,
    levels: [level],
  }
}
