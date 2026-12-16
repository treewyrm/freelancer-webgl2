/**
 * What GDI does for the game's text: measures characters and rasterises strings. Nothing here is the
 * game's own; a host may bring another, and layout asks only for this.
 */

/** A face's height above and below the baseline, over its em. */
export interface FaceMetrics {
  ascent: number
  descent: number
}

/** A face at one size, as `CreateFontIndirect` takes it. */
export interface TextFont {
  /** A CSS `font-family` list: the game's face name, and any fallbacks. The host loads the font. */
  family: string
  /** The cell's height in pixels, ascent and descent together: a positive `lfHeight`, not the em. */
  height: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  /**
   * The face's `usWinAscent` and `usWinDescent` over its em, which GDI sizes a cell by. The browser's
   * own when absent, and those may come from other fields of the font.
   */
  metrics?: FaceMetrics
}

/** In whole pixels, adding up to the font's height. */
export interface TextMetrics {
  ascent: number
  descent: number
}

export interface TextRasterizer {
  metrics: (font: TextFont) => TextMetrics
  /** How far one character moves the pen, in whole pixels (`GetCharWidthW`). */
  advance: (font: TextFont, character: string) => number
  /**
   * A string's coverage, 0 to 255, in rows from the top of a `width` by `height` cell its pen starts at
   * the left of. What falls outside is cut, as `ExtTextOutW`'s rectangle cuts it.
   */
  rasterize: (font: TextFont, text: string, width: number, height: number) => Uint8Array
}

/** A string's width: the sum of its characters', with no kerning, as GDI's extent is. */
export const textWidth = (rasterizer: TextRasterizer, font: TextFont, text: string): number => {
  let width = 0
  for (const character of text) width += rasterizer.advance(font, character)
  return width
}

export const fontKey = ({ family, height, bold, italic, underline, metrics }: TextFont): string =>
  `${bold ? 'b' : ''}${italic ? 'i' : ''}${underline ? 'u' : ''}${height}|${metrics?.ascent ?? ''}|${metrics?.descent ?? ''}|${family}`

/** The em a face's own metrics are measured at, large enough for a browser that rounds them. */
const MEASURE_EM = 1000

interface SizedFont {
  css: string
  em: number
  metrics: TextMetrics
  advances: Map<string, number>
}

/**
 * Rasterises through a 2D canvas, in a page or a worker. Fonts must have loaded first: what's measured
 * is kept, so make another once a late one arrives. Hinting and antialiasing are the browser's, not GDI's.
 */
export const createCanvasRasterizer = (): TextRasterizer => {
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No 2D canvas to draw text with')

  const fonts = new Map<string, SizedFont>()

  const sized = (font: TextFont): SizedFont => {
    const key = fontKey(font)
    const known = fonts.get(key)
    if (known) return known

    const { family, height, bold, italic } = font
    const cssAt = (em: number) => `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${em}px ${family}`

    const measured = (): FaceMetrics => {
      context.font = cssAt(MEASURE_EM)
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText('')

      return {
        ascent: fontBoundingBoxAscent / MEASURE_EM,
        descent: fontBoundingBoxDescent / MEASURE_EM,
      }
    }

    const { ascent, descent } = font.metrics ?? measured()
    const cell = ascent + descent
    // GDI hints TrueType at a whole em. Which way it rounds one wasn't checked.
    const em = Math.max(1, Math.round(height / cell))
    const above = Math.round((height * ascent) / cell)
    const result: SizedFont = {
      css: cssAt(em),
      em,
      metrics: { ascent: above, descent: height - above },
      advances: new Map(),
    }

    fonts.set(key, result)
    return result
  }

  const advance: TextRasterizer['advance'] = (font, character) => {
    const { css, advances } = sized(font)
    let width = advances.get(character)

    if (width === undefined) {
      context.font = css
      width = Math.round(context.measureText(character).width)
      advances.set(character, width)
    }

    return width
  }

  const rasterize: TextRasterizer['rasterize'] = (font, text, width, height) => {
    const coverage = new Uint8Array(width * height)
    if (!coverage.length) return coverage

    const { css, em, metrics } = sized(font)

    if (canvas.width < width) canvas.width = width
    if (canvas.height < height) canvas.height = height
    // Resizing a canvas resets its state, so all of it is set here.
    context.clearRect(0, 0, width, height)
    context.font = css
    context.textAlign = 'left'
    context.textBaseline = 'alphabetic'
    context.fillStyle = '#fff'

    let pen = 0
    for (const character of text) {
      context.fillText(character, pen, metrics.ascent)
      pen += advance(font, character)
    }

    // A guess at the font's own underline, which a canvas can't be asked for.
    if (font.underline)
      context.fillRect(
        0,
        metrics.ascent + Math.max(1, Math.round(em / 10)),
        pen,
        Math.max(1, Math.round(em / 18)),
      )

    const { data } = context.getImageData(0, 0, width, height)
    for (let at = 0; at < coverage.length; at++) coverage[at] = data[at * 4 + 3]!
    return coverage
  }

  return { metrics: (font) => sized(font).metrics, advance, rasterize }
}
