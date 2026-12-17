import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { packTextStyle, readRDL } from '@treewyrm/freelancer/rdl'
import { fakeRasterizer } from './fake.js'
import { TextPainter, type Panel } from './label.js'
import { layoutRichText, paintRichText, richFont, type RichLayoutOptions } from './rich.js'

// Font 0 is 4 high and each character 2 wide; font 1 is 8 and 4; font 2, the dot's, is 4 and 2.
const FACES = [4, 8, 4].map((size) => ({ family: 'x', size }))
const font = richFont(FACES, { width: 1024, height: 768 })
const layout = (body: string, options?: Partial<RichLayoutOptions>) =>
  layoutRichText(fakeRasterizer(), readRDL(`<RDL>${body}</RDL>`), { width: 20, font, ...options })
const placed = (body: string, options?: Partial<RichLayoutOptions>) =>
  layout(body, options).runs.map(({ x, y, text }) => [text, x, y])

describe('layoutRichText', () => {
  test('wraps at a space, which stays on the line it ends', () => {
    assert.deepEqual(placed('<TEXT>one two three</TEXT>'), [
      ['one two ', 0, 0],
      ['three', 0, 4],
    ])
    assert.equal(layout('<TEXT>one two three</TEXT>').broken, true)
  })

  test('a run with no space in what fits waits for the next line, or is cut if it has one whole', () => {
    assert.deepEqual(placed('<TEXT>one two</TEXT><TEXT>three</TEXT>'), [
      ['one two', 0, 0],
      ['three', 0, 4],
    ])
    assert.deepEqual(placed('<TEXT>abcdefghijklm</TEXT>'), [
      ['abcdefghij', 0, 0],
      ['klm', 0, 4],
    ])
  })

  test('a paragraph with no text is a line of the font in force', () => {
    const { runs, height } = layout('<PARA/><TRA font="2"/><PARA/><TEXT>a</TEXT>')

    assert.equal(runs[0]!.y, 12)
    assert.equal(height, 20)
  })

  test('runs of two fonts share a baseline', () =>
    // Ascents 3 and 6, under a fake that puts three quarters of a cell above the baseline.
    assert.deepEqual(placed('<TEXT>a</TEXT><TRA font="2"/><TEXT>b</TEXT>'), [
      ['a', 0, 3],
      ['b', 2, 0],
    ]))

  test('aligns a line by what is in force as it ends, and keeps it for the next', () =>
    assert.deepEqual(
      placed(
        '<TEXT>ab</TEXT><JUST loc="center"/><PARA/><TEXT>ab</TEXT><PARA/><JUST loc="r"/><TEXT>ab</TEXT>',
      ),
      [
        ['ab', 8, 0],
        ['ab', 8, 4],
        ['ab', 16, 8],
      ],
    ))

  test('a style merges, and its defaults are what was pushed', () => {
    const styles = layout(
      '<TRA italic="true"/><PUSH/><TRA bold="true" italic="false"/><TEXT>a</TEXT>' +
        '<TRA data="0" mask="3" def="-1"/><TEXT>b</TEXT><POP/><TRA mask="3" def="-1"/><TEXT>c</TEXT>',
    ).runs.map(({ style }) => style & 7)

    assert.deepEqual(styles, [1, 2, 0])
  })

  test('a relative POS advances, and a STYLE brings its own nodes', () => {
    assert.deepEqual(placed('<TEXT>a</TEXT><POS h="5" relH="true"/><TEXT>b</TEXT>'), [
      ['a', 0, 0],
      ['b', 7, 0],
    ])

    const styles = (id: number) =>
      id === 7 ? readRDL('<RDL><JUST loc="right"/></RDL>') : undefined
    assert.deepEqual(placed('<STYLE id="7"/><STYLE id="8"/><TEXT>a</TEXT>', { styles }), [
      ['a', 18, 0],
    ])
  })

  test('a single line leaves room for its dot, and stops', () => {
    assert.deepEqual(placed('<TEXT>one two three</TEXT><PARA/>', { singleLine: true }), [
      ['one two t', 0, 0],
      ['.', 18, 0],
    ])
    assert.deepEqual(placed('<TEXT>one</TEXT><PARA/><TEXT>two</TEXT>', { singleLine: true }), [
      ['one', 0, 0],
    ])
  })

  test('ends in a box nothing fits', () =>
    assert.deepEqual(placed('<TEXT>ab</TEXT>', { width: 1 }), [['ab', 0, 0]]))
})

test('a run is laid over its shadow, and both over the runs before', () => {
  const style = packTextStyle({
    color: 0x204060,
    font: 0,
    bold: false,
    italic: false,
    underline: false,
  })
  const pixels = paintRichText(
    { ...fakeRasterizer(), rasterize: () => new Uint8Array(8).fill(255) },
    [{ x: 0, y: 0, text: 'a', style }],
    font,
    { width: 4, height: 6 },
    { x: 0, y: -1 },
    { colour: 0x0a0a0a, offset: 1 },
  )
  const [A, S] = [0xff204060, 0xff0a0a0a]

  // The cell is 2 by 4, its first row scrolled off.
  assert.deepEqual(
    [...pixels],
    [A, A, S, 0, A, A, S, 0, A, A, S, 0, 0, S, S, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  )
})

test('what half covers a shadow mixes with it, and what half covers nothing lets it through', () => {
  const [over, alone] = paintRichText(
    {
      ...fakeRasterizer(),
      // Whole then half: the shadow's first texel lies under the text's second.
      rasterize: () => new Uint8Array([255, 128, 255, 128, 255, 128, 255, 128]),
    },
    [{ x: -1, y: -1, text: 'a', style: 0xffffff << 8 }],
    font,
    { width: 2, height: 1 },
    { x: 0, y: 0 },
    { colour: 0, offset: 1 },
  )

  assert.equal(over, 0xff808080)
  assert.equal(alone, 0x80000000)
})

describe('TextPainter.panel', () => {
  const surface = { width: 1024, height: 768 }
  const panel: Panel = {
    nodes: readRDL('<RDL><TEXT>a</TEXT><PARA/><TEXT>b</TEXT></RDL>'),
    faces: FACES,
    position: { x: -0.1, y: 0.1, z: -1 },
    width: 0.1,
    height: 0.1,
  }

  test('covers its corners to the last pixel, a texel each', () => {
    const { batches, box, height } = new TextPainter(fakeRasterizer()).panel(panel, surface)!
    const [{ texture, quads }] = batches as [(typeof batches)[0]]

    assert.equal(height, 8)
    assert.equal(texture!.width, box.width + 1)
    assert.deepEqual(
      [quads.length, quads[0]!.x0, quads[0]!.x1, quads[0]!.color],
      [1, box.x - 0.5, box.x + box.width + 0.5, 0xffffffff],
    )
  })

  test('paints again only when something moves, and not for its alpha', () => {
    const painter = new TextPainter(fakeRasterizer())
    const textureOf = (changes: Partial<Panel>) =>
      painter.panel({ ...panel, ...changes }, surface)!.batches[0]!.texture!
    const first = textureOf({})

    assert.equal(textureOf({ alpha: 0.5 }), first)
    assert.notEqual(textureOf({ scroll: { x: 0, y: 2 } }), first)
  })

  test('stands at the bottom, or the middle', () => {
    const rowOf = (align: Panel['align']) => {
      const { batches, box } = new TextPainter(fakeRasterizer()).panel(
        { ...panel, align },
        surface,
      )!
      const { levels, width } = batches[0]!.texture!
      const first = levels[0]!.findIndex((byte) => byte !== 0)

      return { row: Math.floor(first / 4 / width), spare: box.height - 8 }
    }
    const bottom = rowOf('bottom')
    const center = rowOf('center')

    assert.equal(bottom.row, bottom.spare)
    assert.equal(center.row, Math.trunc(center.spare / 2))
  })

  test('nothing for one at the eye', () =>
    assert.equal(
      new TextPainter(fakeRasterizer()).panel(
        { ...panel, position: { x: 0, y: 0, z: 0 } },
        surface,
      ),
      undefined,
    ))
})
