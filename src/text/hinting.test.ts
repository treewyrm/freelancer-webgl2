import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFontHinting } from './hinting.js'

const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 0xff, value & 0xff])
const u32 = (value: number) => u16(value >>> 16, value & 0xffff)
const zeros = (count: number) => Array<number>(count).fill(0)

/** A font of two characters, `A` and `B`, its em 1000 units; nothing in it but what's read. */
const fontOf = (extra: Record<string, number[]> = {}): Uint8Array => {
  const tables: Record<string, number[]> = {
    head: [...zeros(18), ...u16(1000)],
    'OS/2': [...zeros(74), ...u16(900, 300)],
    hhea: [...zeros(34), ...u16(2)],
    // Glyphs 0 and 1 have their own advance, and 2 the last of them.
    hmtx: u16(0, 0, 500, 0, 0),
    cmap: [
      ...[...u16(0, 1, 3, 1), ...u32(12)],
      // Format 4: `A` to `B` as glyphs 1 and 2, then the closing segment.
      ...u16(4, 32, 0, 4, 0, 0, 0, 0x42, 0xffff, 0, 0x41, 0xffff, (1 - 0x41) & 0xffff, 1, 0, 0),
    ],
    ...extra,
  }
  const names = Object.keys(tables)
  const directory: number[] = [...u32(0x10000), ...u16(names.length, 0, 0, 0)]
  const body: number[] = []

  for (const name of names) {
    const at = 12 + names.length * 16 + body.length
    directory.push(...[...name].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(at))
    directory.push(...u32(tables[name]!.length))
    body.push(...tables[name]!)
  }
  return new Uint8Array([...directory, ...body])
}

// Ems 10, 11 and 12, with cells of 12, 14 and 15.
const VDMX = [
  ...u16(1, 1, 1, 0x0101, 0x0101, 12),
  ...[...u16(3), 10, 12],
  ...u16(10, 9, -3, 11, 10, -4, 12, 11, -4),
]
// Ems 10 and 13: advances for the three glyphs, and a byte of padding.
const HDMX = [...u16(0, 2), ...u32(6), 10, 5, 0, 4, 5, 0, 13, 7, 0, 6, 7, 0]

test('takes the largest em whose hinted cell fits', () => {
  const { cell } = readFontHinting(fontOf({ VDMX }))

  assert.deepEqual(cell(14), { em: 11, ascent: 10, descent: 4 })
  // One pixel short of the next: the cell comes out smaller than asked.
  assert.deepEqual(cell(13), { em: 10, ascent: 9, descent: 3 })
})

test("outside the table, and without one, goes by the font's Windows metrics", () => {
  assert.deepEqual(readFontHinting(fontOf({ VDMX })).cell(24), { em: 20, ascent: 18, descent: 6 })
  assert.deepEqual(readFontHinting(fontOf()).cell(12), { em: 10, ascent: 9, descent: 3 })
})

test('advances are the hinted ones, the nearest em’s between two, and the outline’s outside them', () => {
  const { advance } = readFontHinting(fontOf({ hdmx: HDMX }))

  assert.equal(advance(10, 'A'), 4)
  assert.equal(advance(11, 'B'), 5)
  assert.equal(advance(12, 'B'), 7)
  assert.equal(advance(20, 'A'), 10)
  assert.equal(advance(20, 'B'), 10)
  assert.equal(advance(10, 'C'), undefined)
})

test('refuses what is not a font', () =>
  assert.throws(() => readFontHinting(new Uint8Array(12)), /no head table/))
