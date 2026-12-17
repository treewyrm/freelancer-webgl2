/**
 * The interface's single-style text: `Font::String` (`src/freelancer/Client/font_string.cpp`), which
 * wraps and aligns a string in its control's box and queues a shadow and the text as screen quads.
 * Pure but for the rasteriser.
 */
import type { Vector3 } from '@treewyrm/freelancer/math'
import type { RDLNode } from '@treewyrm/freelancer/rdl'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { Viewport } from '#/scene/camera.js'
import { clipEdges, type ScreenQuad } from '#/scene/flare.js'
import type { ByteColour, ScreenQuadBatch } from '#/scene/frame.js'
import { INTERFACE_CAMERA } from '#/scene/interface.js'
import { FaceSizes, RETAIL_TEXT_LIMITS, type TextFace, type TextLimits } from './font.js'
import { cellHeight, fontKey, textWidth, type TextFont, type TextRasterizer } from './rasterizer.js'
import {
  layoutRichText,
  paintRichText,
  RETAIL_RICH_TEXT_LIMITS,
  richFont,
  type RichFace,
  type RichLayout,
  type RichTextLimits,
} from './rich.js'
import { textTexture } from './surface.js'

const f = Math.fround

export interface Label {
  text: string
  face: TextFace
  /** The box's upper left corner in interface space, where its control stands. */
  position: Vector3
  /** The box's size in interface units. Text is never cut by it, only wrapped and aligned. */
  width: number
  /** `left` when absent. Every retail label starts at the box's top. */
  align?: 'left' | 'center' | 'right'
  /** Wrapped at spaces to the box's width; one line otherwise (`bMultiLine`). */
  multiline?: boolean
  colour: ByteColour
  /** Its colour, the text's alpha over it. `0x080808` when absent, none if `false`. */
  shadow?: ByteColour | false
  /** Pixels of the string cut from its left and right, as a list trims an overlong row. */
  trim?: readonly [left: number, right: number]
}

/** A rich text control: `BaseRichTextWin`. */
export interface Panel {
  /** Laid out again only for another array, so keep one while its text is the same. */
  nodes: readonly RDLNode[]
  /** `rich_fonts.ini`'s table. */
  faces: readonly RichFace[]
  /** The upper left corner in interface space. */
  position: Vector3
  /** In interface units. What doesn't fit is cut. */
  width: number
  height: number
  /** The style word to start in: `packTextStyle` of a `[Style]`. White in font 0 when absent. */
  style?: number
  /** Where the text stands in the panel. `scroll` when absent: at its top, less `scroll`. */
  align?: 'scroll' | 'top' | 'center' | 'bottom'
  /** Pixels scrolled. Down applies only to `scroll`. */
  scroll?: { x: number; y: number }
  /** 0 to 1. */
  alpha?: number
  wrap?: boolean
  singleLine?: boolean
  styles?: (id: number) => readonly RDLNode[] | undefined
}

export interface PaintedPanel {
  /** For an `InterfaceScene`'s `panels`. */
  batches: ScreenQuadBatch[]
  /** The laid out text's height, in pixels: against the panel's `box`, how far it scrolls. */
  height: number
  box: ScreenBox
}

/** The shadow a string has unless it's given one (`0x4147a0`). */
const SHADOW: ByteColour = [8, 8, 8, 0xff]

export interface ScreenBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * A box in interface space on the surface, in D3D's pixels (`0x417730`, `0x4176c0`): its upper left
 * corner, and its size at that depth. Nothing nearer than the near plane shows.
 */
export const projectBox = (
  { x, y, z }: Vector3,
  width: number,
  height: number,
  surface: Viewport,
): ScreenBox | undefined => {
  if (!(-INTERFACE_CAMERA.near >= z)) return undefined

  const tangent = Math.tan((INTERFACE_CAMERA.fovh * Math.PI) / 180)
  const centre = { x: f(surface.width * 0.5), y: f(surface.height * 0.5) }
  const scale = {
    x: f(centre.x / tangent),
    y: f(centre.y / f(tangent / f(surface.width / surface.height))),
  }
  const inverse = -1 / z

  return {
    x: f(x * scale.x * inverse + centre.x),
    y: f(-y * scale.y * inverse + centre.y),
    width: f(scale.x * inverse * width),
    height: f(scale.y * inverse * height),
  }
}

/**
 * Greedy word wrap (`0x418180`). A break character ends its chunk and counts toward the line; a chunk
 * that overflows starts the next line, unless it's the line's first, which is cut where it overflows.
 * Trailing spaces then go, but never the last character (`0x415682`).
 */
export const wrapText = (
  text: string,
  width: number,
  advance: (at: string) => number,
): string[] => {
  const characters = [...text]
  const lines: string[] = []
  let cursor = 0

  while (cursor < characters.length) {
    let line = ''
    let left = width
    let first = true
    const start = cursor

    for (let done = false; !done; first = false) {
      let taken = 0
      let sum = 0
      let end: 'space' | 'line' | 'text' | 'overflow' | undefined

      while (!end) {
        const character = characters[cursor + taken]

        if (character === undefined) {
          end = 'text'
          break
        }

        const step = advance(character)

        if (character === '\r' || character === '\n') end = 'line'
        else if (character === ' ' || character === '\t') end = 'space'
        else if (!(sum + step <= left)) {
          end = 'overflow'
          break
        }
        taken++
        sum = f(sum + step)
      }

      if (first || end !== 'overflow') {
        line += characters
          .slice(cursor, cursor + taken)
          .filter((character) => character !== '\r' && character !== '\n')
          .join('')
        cursor += taken
        left = f(left - sum)
      }
      done = end !== 'space'
    }

    // A box narrower than the next character: the game never returns from this.
    if (cursor === start) break
    lines.push(line.length > 1 ? line[0] + line.slice(1).replace(/ +$/, '') : line)
  }

  return lines
}

/** A row of a label: a string's texture and where its upper left pixel goes. */
interface Row {
  x: number
  y: number
  width: number
  height: number
}

/** `NumberPackColor`: `0xAARRGGBB`. */
const pack = ([red, green, blue]: ByteColour, alpha: number): number =>
  ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0

/**
 * One string's quads (`0x412e50`), its shadow first: at whole pixels less a half, which puts a texel on
 * a pixel, and held to the surface and the trimmed window.
 */
export const stringQuads = (
  { x, y, width, height }: Row,
  colour: ByteColour,
  shadow: ByteColour | false,
  surface: Viewport,
  [trimLeft, trimRight]: readonly [number, number] = [0, 0],
  narrow = RETAIL_TEXT_LIMITS.narrow,
): ScreenQuad[] => {
  const last = surface.width - 1
  const left = Math.floor(trimLeft)
  const right = Math.floor(trimRight)
  let originX = Math.floor(x)
  let from = 0
  let to = last

  if (left > 0 || right > 0) {
    const shifted = originX - left

    to = Math.min(Math.max(Math.trunc(width + shifted - right), 0), last)
    if (left > 0) {
      from = Math.max(originX, 0)
      originX = shifted
    }
  }

  const quad = (offset: number, color: number): ScreenQuad | undefined => {
    const x0 = f(originX - 0.5 + offset)
    const y0 = f(Math.floor(y) - 0.5 + offset)
    const xs: [number, number] = [x0, f(x0 + width)]
    const ys: [number, number] = [y0, f(y0 + height)]
    const us: [number, number] = [0, 1]
    const vs: [number, number] = [0, 1]

    if (!clipEdges(xs, us, from, to, width + 1)) return undefined
    if (!clipEdges(ys, vs, 0, surface.height - 1, height + 1)) return undefined
    return {
      x0: xs[0],
      y0: ys[0],
      x1: xs[1],
      y1: ys[1],
      z: 1,
      rhw: 1,
      u0: us[0],
      v0: vs[0],
      u1: us[1],
      v1: vs[1],
      color,
    }
  }

  const text = quad(0, pack(colour, colour[3]))
  if (!text) return []

  const under = shadow && quad(surface.width > narrow ? 2 : 1, pack(shadow, colour[3]))
  return under ? [under, text] : [text]
}

/** What was last painted for a list of nodes, and from what. */
interface PanelImage {
  layoutKey: string
  layout: RichLayout
  imageKey: string
  texture: Texture
}

/** Frames a string's texture is kept past its last use. The renderer frees its own copy likewise. */
const KEPT_FRAMES = 120

/**
 * Turns labels into an `InterfaceScene`'s, keeping each string's texture while it's in use. One
 * painter serves one rasteriser; make another if its fonts change.
 */
export class TextPainter {
  readonly limits: Readonly<TextLimits>
  readonly richLimits: Readonly<RichTextLimits>
  readonly #rasterizer: TextRasterizer
  readonly #sizes: FaceSizes
  readonly #strings = new Map<string, { texture: Texture; used: number }>()
  readonly #panels = new WeakMap<readonly RDLNode[], PanelImage>()
  #frame = 0

  constructor(
    rasterizer: TextRasterizer,
    limits?: Partial<TextLimits>,
    richLimits?: Partial<RichTextLimits>,
  ) {
    this.#rasterizer = rasterizer
    this.limits = { ...RETAIL_TEXT_LIMITS, ...limits }
    this.richLimits = { ...RETAIL_RICH_TEXT_LIMITS, ...richLimits }
    this.#sizes = new FaceSizes(rasterizer, this.limits)
  }

  /** A face's font on a surface, for measuring with the same rasteriser. */
  font(face: TextFace, surface: Viewport): TextFont {
    return this.#sizes.font(face, surface)
  }

  /**
   * Every label of a frame, in order. Call it once a frame, or twice as `collectHudFrame` does: what it
   * leaves out is let go in time.
   */
  labels(labels: readonly Label[], surface: Viewport): ScreenQuadBatch[] {
    const batches = labels.flatMap((label) => this.#label(label, surface))

    for (const [key, { used }] of this.#strings)
      if (this.#frame - used >= KEPT_FRAMES) this.#strings.delete(key)
    this.#frame++
    return batches
  }

  /**
   * A panel's image and where it draws (`0x57ab10`): its corners to whole pixels, the last of each
   * included. Nothing for one nearer than the near plane or with no size.
   */
  panel(panel: Panel, surface: Viewport): PaintedPanel | undefined {
    const { nodes, faces, style, align = 'scroll', scroll, alpha = 1, wrap, singleLine } = panel
    const projected = projectBox(panel.position, panel.width, panel.height, surface)
    if (!projected) return undefined

    const x = Math.trunc(projected.x)
    const y = Math.trunc(projected.y)
    const box: ScreenBox = {
      x,
      y,
      width: Math.trunc(projected.x + projected.width) - x,
      height: Math.trunc(projected.y + projected.height) - y,
    }
    if (box.width <= 0 || box.height <= 0) return undefined

    const limits = this.richLimits
    const font = richFont(faces, surface, limits)
    const layoutKey = JSON.stringify([box.width, surface.height, faces, style, wrap, singleLine])
    const known = this.#panels.get(nodes)
    const layout =
      known?.layoutKey === layoutKey
        ? known.layout
        : layoutRichText(this.#rasterizer, nodes, {
            width: box.width - limits.margin,
            font,
            style: style ?? limits.style,
            wrap,
            singleLine,
            styles: panel.styles,
          })
    const spare = box.height - layout.height
    const origin = {
      x: -(scroll?.x ?? 0),
      y: {
        scroll: -(scroll?.y ?? 0),
        top: 0,
        center: Math.trunc(spare / 2),
        bottom: spare,
      }[align],
    }
    const size = { width: box.width + 1, height: box.height + 1 }
    const imageKey = JSON.stringify([size, origin])
    let texture = known?.texture

    if (!texture || layout !== known?.layout || imageKey !== known.imageKey) {
      const scale = Math.fround(surface.height / limits.height)
      const pixels = paintRichText(this.#rasterizer, layout.runs, font, size, origin, {
        colour: limits.shadow,
        offset: Math.trunc(limits.shadowOffset * scale),
      })

      texture = textTexture('panel', size.width, size.height, (at) => pixels[at]!)
      this.#panels.set(nodes, { layoutKey, layout, imageKey, texture })
    }

    const colour: ByteColour = [255, 255, 255, Math.trunc(alpha * 255)]
    const quads = stringQuads({ x, y, ...size }, colour, false, surface)

    return { batches: quads.length ? [{ texture, quads }] : [], height: layout.height, box }
  }

  #label(label: Label, surface: Viewport): ScreenQuadBatch[] {
    const { text, face, position, align, multiline, colour, shadow = SHADOW, trim } = label
    const box = projectBox(position, label.width, 0, surface)
    if (!box || !text) return []

    const font = this.font(face, surface)
    const advance = (character: string) => this.#rasterizer.advance(font, character)
    const room = Math.trunc(box.width)

    // A single line shows whole if its first character fits (`0x4156ee`), whatever it overflows.
    const lines = multiline
      ? wrapText(text, room, advance)
      : room > 0 && advance(String.fromCodePoint(text.codePointAt(0)!)) <= room
        ? [text]
        : []

    return lines.flatMap((line, at) => {
      const width = textWidth(this.#rasterizer, font, line)
      if (!width) return []

      const height = cellHeight(this.#rasterizer, font)
      const x =
        align === 'center'
          ? f((box.width - width) * 0.5 + box.x)
          : align === 'right'
            ? f(box.width + box.x - width)
            : box.x
      const row = { x, y: f(height * at + box.y), width, height }
      const quads = stringQuads(row, colour, shadow, surface, trim, this.limits.narrow)

      return quads.length ? [{ texture: this.#texture(font, line, width), quads }] : []
    })
  }

  #texture(font: TextFont, text: string, width: number): Texture {
    const key = `${fontKey(font)}\n${text}`
    let string = this.#strings.get(key)

    if (!string) {
      const height = cellHeight(this.#rasterizer, font)
      const coverage = this.#rasterizer.rasterize(font, text, width, height)

      string = {
        // White on black: coverage is the colour.
        texture: textTexture(text, width, height, (at) => coverage[at]! * 0x010101),
        used: this.#frame,
      }
      this.#strings.set(key, string)
    }

    string.used = this.#frame
    return string.texture
  }
}
