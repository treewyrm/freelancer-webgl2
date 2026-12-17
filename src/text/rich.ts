/**
 * The interface's rich text: infocards and lists. `LayoutRichText` (`common.dll!0x6326600`,
 * `src/Common/common_renderdisplaylist.cpp`) lays a markup's instructions out in lines; `DeviceTRC`
 * draws each run into the panel's bitmap. Pure but for the rasteriser.
 */
import { mergeStyle, type Alignment, type RDLNode, type StyleNode } from '@treewyrm/freelancer/rdl'
import type { Viewport } from '#/scene/camera.js'
import { cellHeight, textWidth, type TextFont, type TextRasterizer } from './rasterizer.js'

/** A `font` line of `rich_fonts.ini`'s `[TrueType]`, at the index it names. */
export interface RichFace extends Omit<TextFont, 'height' | 'bold' | 'italic' | 'underline'> {
  /** The cell's height on a surface 768 high. */
  size: number
}

export interface RichTextLimits {
  /** The surface height `size` is for. */
  height: number
  /** The shadow's distance on that surface, each way. */
  shadowOffset: number
  /** `0xRRGGBB`. */
  shadow: number
  /** The style word text starts in: white, in font 0. */
  style: number
  /** Pixels of a panel's width its lines leave free (`0x57b320`). */
  margin: number
}

export const RETAIL_RICH_TEXT_LIMITS: Readonly<RichTextLimits> = {
  height: 768,
  shadowOffset: 2,
  shadow: 0x0a0a0a,
  style: 0xffffff00,
  margin: 4,
}

/** A run where it draws: its cell's upper left corner, in pixels from the text's. */
export interface RichRun {
  x: number
  y: number
  text: string
  /** Its packed style word, as `unpackTextStyle` takes it. */
  style: number
}

export interface RichLayout {
  runs: RichRun[]
  /** Every line's height together. */
  height: number
  /** Whether anything was wrapped, split or dropped. */
  broken: boolean
}

export interface RichLayoutOptions {
  width: number
  /** The font of a style word. */
  font: (style: number) => TextFont
  /** The style word to start in, and the one `defaults` restore with nothing pushed. */
  style?: number
  /** False cuts a run where it overflows, rather than at a space. */
  wrap?: boolean
  /** One line, ending in a dot if there was more. */
  singleLine?: boolean
  /** What a `STYLE` splices in. */
  styles?: (id: number) => readonly RDLNode[] | undefined
}

/** The dot a cut line ends in: font 2, plain, in the colour it's reached with. */
const DOT: Readonly<StyleNode> = { type: 'style', data: 0x10, mask: 0xff, defaults: 0 }

interface Entry {
  width: number
  height: number
  ascent: number
  run?: { text: string; style: number }
}

const EMPTY: Readonly<Entry> = { width: 0, height: 0, ascent: 0 }

/**
 * Lays instructions out in lines no wider than `width`. Each line is as tall as its highest ascent and
 * deepest descent, its runs on one baseline, and takes the alignment in force when it ends.
 */
export const layoutRichText = (
  rasterizer: TextRasterizer,
  nodes: readonly RDLNode[],
  {
    width: full,
    font,
    style: initial = RETAIL_RICH_TEXT_LIMITS.style,
    wrap = true,
    singleLine = false,
    styles,
  }: RichLayoutOptions,
): RichLayout => {
  const runs: RichRun[] = []
  const pushed: number[] = []
  const frames: Iterator<RDLNode>[] = [nodes[Symbol.iterator]()]
  let style = initial
  let alignment: Alignment = 'left'
  let line: Entry[] = []
  let pending: RDLNode | undefined
  let broken = false
  let y = 0

  const measure = (text: string, word: number): Entry => {
    const face = font(word)

    return {
      width: textWidth(rasterizer, face, text),
      height: cellHeight(rasterizer, face),
      ascent: rasterizer.metrics(face).ascent,
      run: { text, style: word },
    }
  }

  const dot = measure('.', mergeStyle(DOT, initial, initial))
  const room = singleLine && dot.width < full ? full - dot.width : full
  let left = room

  /** `SplitTextAtSize` (`0x6328f20`): what fits, back to the last space unless `hard`. */
  const split = (text: string, hard: boolean): [string, string] | undefined => {
    const face = font(style)
    let end = 0
    let sum = 0

    for (const character of text) {
      sum += rasterizer.advance(face, character)
      if (sum > left) break
      end += character.length
    }

    if (end >= text.length) return undefined
    // The space stays on the left part.
    if (!hard) while (end > 0 && !/\s/.test(text[end - 1]!)) end--
    return end ? [text.slice(0, end), text.slice(end)] : undefined
  }

  const flush = (cut: boolean) => {
    if (singleLine && cut) {
      if (dot.width >= full) line = []
      line.push(measure('.', mergeStyle(DOT, style, initial)))
    }

    const total = line.reduce((sum, { width }) => sum + width, 0)
    const ascent = line.reduce((most, entry) => Math.max(most, entry.ascent), 0)
    const below = line.reduce((most, entry) => Math.max(most, entry.height - entry.ascent), 0)
    let x =
      alignment === 'center'
        ? Math.trunc((full - total) / 2)
        : alignment === 'right'
          ? full - total
          : 0

    for (const entry of line) {
      if (entry.run && entry.width > 0) runs.push({ x, y: y + ascent - entry.ascent, ...entry.run })
      x += entry.width
    }

    y += ascent + below
    line = []
    left = room
  }

  /** Puts a run or an advance on the line, or as much as fits. True when that ends the line. */
  const place = (node: RDLNode & { type: 'text' | 'position' }): boolean => {
    const entry =
      node.type === 'text'
        ? measure(node.text, style)
        : {
            ...EMPTY,
            width: node.relativeH ? Math.trunc(node.h) : 0,
            height: node.relativeV ? Math.trunc(node.v) : 0,
          }

    pending = undefined
    if (entry.width <= left) {
      line.push(entry)
      left -= entry.width
      return false
    }

    broken = true

    const text = node.type === 'text' ? node.text : undefined
    const soft = !singleLine && wrap && text !== undefined ? split(text, false) : undefined

    if (!soft && !singleLine && wrap && left !== room) {
      // It waits for the next line.
      pending = node
      return true
    }

    const parts = soft ?? (text === undefined ? undefined : split(text, true))

    if (parts) {
      line.push(measure(parts[0], style))
      pending = { type: 'text', text: parts[1] }
    } else if (!singleLine) line.push(entry)
    return true
  }

  for (;;) {
    let node = pending

    if (!node) {
      const top = frames.at(-1)

      if (top) {
        const next = top.next()

        if (next.done) {
          frames.pop()
          continue
        }
        node = next.value
      } else if (!line.length) break
      else {
        flush(false)
        if (singleLine) break
        continue
      }
    }

    switch (node.type) {
      case 'styleReference':
        frames.push((styles?.(node.id) ?? [])[Symbol.iterator]())
        continue
      case 'style':
        style = mergeStyle(node, style, pushed.at(-1) ?? initial)
        continue
      case 'push':
        pushed.push(style)
        continue
      case 'pop':
        // With nothing pushed the game corrupts its heap.
        pushed.pop()
        continue
      case 'justify':
        alignment = node.alignment
        continue
      case 'paragraph': {
        // As tall as the font in force, with no run of its own.
        const { height, ascent } = measure('', style)

        line.push({ width: 0, height, ascent })
        flush(false)
        break
      }
      default:
        if (!place(node)) continue
        flush(true)
    }

    if (singleLine) break
  }

  return { runs, height: y, broken }
}

/** The fonts of style words on a surface (`InitializeRichText`, `0x6326340`): its height over 768. */
export const richFont =
  (
    faces: readonly RichFace[],
    surface: Viewport,
    limits: Readonly<RichTextLimits> = RETAIL_RICH_TEXT_LIMITS,
  ): ((style: number) => TextFont) =>
  (style) => {
    const { size, ...face } = faces[(style >>> 3) & 0x1f] ??
      faces[0] ?? { family: 'sans-serif', size: 22 }

    return {
      ...face,
      height: Math.trunc(size * Math.fround(surface.height / limits.height)),
      bold: (style & 1) !== 0,
      italic: (style & 2) !== 0,
      underline: (style & 4) !== 0,
    }
  }

/**
 * A panel's pixels, `0xAARRGGBB` over nothing (`DeviceTRC::execute_text`, `0x6328240`): each run's shadow,
 * then the run, in order, its text's upper left corner at `origin`.
 */
export const paintRichText = (
  rasterizer: TextRasterizer,
  runs: readonly RichRun[],
  font: (style: number) => TextFont,
  { width, height }: Viewport,
  origin: { x: number; y: number },
  shadow: { colour: number; offset: number },
): Uint32Array => {
  const pixels = new Uint32Array(width * height)

  for (const run of runs) {
    const face = font(run.style)
    const left = origin.x + run.x
    const top = origin.y + run.y
    const faceHeight = cellHeight(rasterizer, face)
    const runWidth = textWidth(rasterizer, face, run.text)

    if (top >= height || top + faceHeight + shadow.offset <= 0) continue

    const coverage = rasterizer.rasterize(face, run.text, runWidth, faceHeight)
    const lay = (colour: number, offset: number) => {
      const atX = left + offset
      const atY = top + offset

      for (let y = Math.max(0, -atY); y < faceHeight && atY + y < height; y++)
        for (let x = Math.max(0, -atX); x < runWidth && atX + x < width; x++) {
          const covered = coverage[y * runWidth + x]!
          if (!covered) continue

          const at = (atY + y) * width + atX + x
          const under = pixels[at]!
          // Over what's there: what shows of it is what this leaves uncovered.
          const rest = ((under >>> 24) * (255 - covered)) / 255
          const alpha = covered + rest
          const mix = (shift: number) =>
            Math.round(
              (((colour >>> shift) & 0xff) * covered + ((under >>> shift) & 0xff) * rest) / alpha,
            ) << shift

          pixels[at] = ((Math.round(alpha) << 24) | mix(16) | mix(8) | mix(0)) >>> 0
        }
    }
    // The word's colour is a COLORREF, `0xBBGGRR`.
    const reference = run.style >>> 8

    lay(shadow.colour, shadow.offset)
    lay(((reference & 0xff) << 16) | (reference & 0xff00) | (reference >>> 16), 0)
  }

  return pixels
}
