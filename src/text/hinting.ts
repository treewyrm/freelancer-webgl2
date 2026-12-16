/**
 * The TrueType tables GDI sizes hinted text by, which a browser ignores. At the game's sizes they matter:
 * Agency FB's hinted advances are a tenth narrower than its outlines'.
 */
import type { TextMetrics } from './rasterizer.js'

export interface FontHinting {
  /** The em GDI picks for a cell of `height` pixels, and the cell it then has, which may be shorter. */
  cell: (height: number) => TextMetrics & { em: number }
  /** A character's advance at an em, in whole pixels. Nothing if the font has no such character. */
  advance: (em: number, character: string) => number | undefined
}

/** A Windows Unicode `cmap` subtable in format 4, the one GDI reads the game's text through. */
const readCharacterMap = (view: DataView, table: number): ((code: number) => number) => {
  const count = view.getUint16(table + 2)

  for (let record = table + 4; record < table + 4 + count * 8; record += 8) {
    const at = table + view.getUint32(record + 4)

    if (view.getUint16(record) !== 3 || view.getUint16(record + 2) !== 1) continue
    if (view.getUint16(at) !== 4) continue

    const bytes = view.getUint16(at + 6)
    // Four arrays of one entry a segment: its end, start, delta and range offset. Two bytes pad the first.
    const [ends, starts] = [at + 14, at + 16 + bytes]
    const [deltas, offsets] = [starts + bytes, starts + bytes * 2]

    return (code) => {
      for (let segment = 0; segment < bytes; segment += 2) {
        if (code > view.getUint16(ends + segment)) continue

        const start = view.getUint16(starts + segment)
        if (code < start) return 0

        const delta = view.getUint16(deltas + segment)
        const offset = view.getUint16(offsets + segment)
        if (!offset) return (code + delta) & 0xffff

        const glyph = view.getUint16(offsets + segment + offset + (code - start) * 2)
        return glyph && (glyph + delta) & 0xffff
      }
      return 0
    }
  }

  throw new RangeError('Font has no Windows Unicode character map')
}

/** Reads a `.ttf`'s hinting. Throws on one without the tables every TrueType font has. */
export const readFontHinting = (data: Uint8Array): FontHinting => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tables = new Map<string, number>()

  for (let at = 12; at < 12 + view.getUint16(4) * 16; at += 16)
    tables.set(String.fromCharCode(...data.subarray(at, at + 4)), view.getUint32(at + 8))

  const tableOf = (tag: string): number => {
    const at = tables.get(tag)
    if (at === undefined) throw new RangeError(`Font has no ${tag} table`)
    return at
  }

  const unitsPerEm = view.getUint16(tableOf('head') + 18)
  const winAscent = view.getUint16(tableOf('OS/2') + 74)
  const winDescent = view.getUint16(tableOf('OS/2') + 76)
  const longMetrics = view.getUint16(tableOf('hhea') + 34)
  const widths = tableOf('hmtx')
  const glyphOf = readCharacterMap(view, tableOf('cmap'))

  // `VDMX`: the hinted cell at each em, in ascending order. The first ratio's group is taken, the only
  // one Agency FB has; a font that tells aspects apart wants the one for square pixels.
  const cells: (TextMetrics & { em: number })[] = []
  const vdmx = tables.get('VDMX')

  if (vdmx !== undefined) {
    const group = vdmx + view.getUint16(vdmx + 6 + view.getUint16(vdmx + 4) * 4)

    for (let record = 0; record < view.getUint16(group); record++) {
      const at = group + 4 + record * 6

      cells.push({
        em: view.getUint16(at),
        ascent: view.getInt16(at + 2),
        descent: -view.getInt16(at + 4),
      })
    }
  }

  // `hdmx`: every glyph's hinted advance at some ems, in ascending order.
  const sizes: { em: number; at: number }[] = []
  const hdmx = tables.get('hdmx')

  if (hdmx !== undefined)
    for (let record = 0; record < view.getUint16(hdmx + 2); record++) {
      const at = hdmx + 8 + record * view.getUint32(hdmx + 4)
      sizes.push({ em: view.getUint8(at), at: at + 2 })
    }

  /**
   * The sizes' own, or between two of them the nearer's, the smaller on a tie. GDI would run the glyph
   * programs there; at 28, which Agency FB leaves out, 27's give the stock menu's widths exactly.
   */
  const hintedSize = (em: number) => {
    const above = sizes.findIndex((size) => size.em >= em)
    const high = sizes[above]
    const low = sizes[above - 1]

    if (!high || high.em === em || !low) return high?.em === em ? high : undefined
    return high.em - em < em - low.em ? high : low
  }

  return {
    cell: (height) => {
      const hinted = cells.filter(({ ascent, descent }) => ascent + descent <= height).at(-1)
      const last = cells.at(-1)

      if (hinted && !(hinted === last && height > last.ascent + last.descent)) return hinted

      // How GDI rounds these was not checked.
      const em = Math.max(1, Math.round((height * unitsPerEm) / (winAscent + winDescent)))
      const ascent = Math.round((height * winAscent) / (winAscent + winDescent))
      return { em, ascent, descent: height - ascent }
    },
    advance: (em, character) => {
      const glyph = glyphOf(character.codePointAt(0)!)
      if (!glyph) return undefined

      const size = hintedSize(em)
      if (size) return view.getUint8(size.at + glyph)
      return Math.round(
        (view.getUint16(widths + Math.min(glyph, longMetrics - 1) * 4) * em) / unitsPerEm,
      )
    },
  }
}
