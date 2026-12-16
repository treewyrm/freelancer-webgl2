import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Matrix4 } from '@treewyrm/freelancer/math'
import { collectInterfaceFrame, INTERFACE_CAMERA, INTERFACE_CYAN } from '#/scene/interface.js'
import { projectionMatrix } from '#/scene/camera.js'
import { fakeRasterizer } from './fake.js'
import { projectBox, stringQuads, TextPainter, wrapText, type Label } from './label.js'
import { textTexture } from './surface.js'

const SURFACE = { width: 1024, height: 768 }
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} against ${expected}`)

describe('wrapText', () => {
  const wrap = (text: string, width: number) => wrapText(text, width, () => 1)

  test('breaks at spaces and drops those that trail', () =>
    assert.deepEqual(wrap('one two three', 8), ['one two', 'three']))

  test('a space counts toward the line even where it overflows', () =>
    assert.deepEqual(wrap('abc def', 3), ['abc', 'def']))

  test('cuts a word longer than the line', () =>
    assert.deepEqual(wrap('abcdefgh', 3), ['abc', 'def', 'gh']))

  test('breaks at a line feed, keeps an empty line, and no more than one space of it', () => {
    assert.deepEqual(wrap('a\n\nb', 9), ['a', '', 'b'])
    assert.deepEqual(wrap('   ', 9), [' '])
  })

  test('gives up on a box no character fits, where the game never returns', () =>
    assert.deepEqual(
      wrapText('wide', 3, () => 4),
      [],
    ))
})

test('a box lands where the interface camera puts its corner', () => {
  const at = { x: -0.2, y: 0.1, z: -1.5 }
  const box = projectBox(at, 0.4, 0.1, SURFACE)!
  const seen = Matrix4.multiply(
    projectionMatrix(INTERFACE_CAMERA, SURFACE.width / SURFACE.height),
    Matrix4.translation(at),
  ).w

  near(box.x, (seen.x / seen.w + 1) * 512)
  near(box.y, (1 - seen.y / seen.w) * 384)
  near(box.width / box.height, 4)
  assert.equal(projectBox({ x: 0, y: 0, z: 0 }, 1, 1, SURFACE), undefined)
})

describe('stringQuads', () => {
  const row = { x: 100.7, y: 50.2, width: 20, height: 10 }
  const shadow = [8, 8, 8, 255] as const

  test("the shadow goes first, two pixels away, under the text's alpha", () => {
    const [under, text] = stringQuads(row, [0x87, 0xc3, 0xe0, 0x80], [...shadow], SURFACE)

    assert.equal(under!.color, 0x80080808)
    assert.equal(text!.color, 0x8087c3e0)
    assert.deepEqual([text!.x0, text!.y0, text!.x1, text!.y1], [99.5, 49.5, 119.5, 59.5])
    assert.deepEqual([under!.x0, under!.y0], [101.5, 51.5])
  })

  test('one pixel up to 800 wide, and none if it has no shadow', () => {
    const small = { width: 800, height: 600 }

    assert.equal(stringQuads(row, INTERFACE_CYAN, [...shadow], small)[0]!.x0, 100.5)
    assert.equal(stringQuads(row, INTERFACE_CYAN, false, small).length, 1)
  })

  test('a trim keeps the string where its left edge was, showing what is between', () => {
    const [text] = stringQuads(row, INTERFACE_CYAN, false, SURFACE, [5, 3])

    // Clipped to pixel 100, where the string itself now starts at 95.
    assert.equal(text!.x0, 100)
    assert.equal(text!.x1, 112)
    near(text!.u0, 5.5 / 21)
  })

  test('nothing off the surface', () =>
    assert.deepEqual(stringQuads({ ...row, x: 2000 }, INTERFACE_CYAN, [...shadow], SURFACE), []))
})

test('coverage narrows to five bits, and alpha is set only where something is left', () => {
  const pixels = [0, 0x070707, 0x080808, 0xffffff]
  const { levels } = textTexture('t', 4, 1, (at) => pixels[at]!)

  assert.deepEqual([...new Uint16Array(levels[0]!.slice().buffer)], [0, 0, 0x8421, 0xffff])
})

describe('TextPainter', () => {
  const label: Label = {
    text: 'ab cd',
    face: { family: 'Agency FB', fixedHeight: 0.05 },
    position: { x: -0.1, y: 0.1, z: -1 },
    width: 0.2,
    colour: INTERFACE_CYAN,
  }
  const x0 = (painter: TextPainter, align?: Label['align']) =>
    painter.labels([{ ...label, align }], SURFACE)[0]!.quads[1]!.x0

  test('aligns in the box', () => {
    const painter = new TextPainter(fakeRasterizer())
    const { x, width } = projectBox(label.position, label.width, 0, SURFACE)!
    const { height } = painter.font(label.face, SURFACE)
    const text = 5 * Math.round(height / 2)

    assert.equal(x0(painter), Math.floor(x) - 0.5)
    assert.equal(x0(painter, 'center'), Math.floor(x + (width - text) / 2) - 0.5)
    assert.equal(x0(painter, 'right'), Math.floor(x + width - text) - 0.5)
  })

  test('stacks wrapped lines a cell apart', () => {
    const painter = new TextPainter(fakeRasterizer())
    const { height } = painter.font(label.face, SURFACE)
    const [first, second] = painter.labels([{ ...label, width: 0.06, multiline: true }], SURFACE)

    assert.equal(second!.quads[1]!.y0 - first!.quads[1]!.y0, height)
  })

  test("keeps a string's texture while it's used, and lets it go after", () => {
    const painter = new TextPainter(fakeRasterizer())
    const texture = () => painter.labels([label], SURFACE)[0]!.texture
    const first = texture()

    assert.equal(texture(), first)
    for (let frame = 0; frame < 200; frame++) painter.labels([], SURFACE)
    assert.notEqual(texture(), first)
  })
})

test('labels lie over every model, and a panel under the model after it', () => {
  const batches = [{ texture: textTexture('t', 1, 1, () => 0xffffff), quads: [] }]
  const frame = collectInterfaceFrame({
    aspect: 4 / 3,
    models: [],
    labels: batches,
    panels: [{ before: 0, batches: [] }],
  })

  assert.deepEqual(
    frame.quadLayers?.map(({ batches: { length } }) => length),
    [0, 1],
  )
  assert.equal(collectInterfaceFrame({ aspect: 1, models: [] }).quadLayers, undefined)
})
