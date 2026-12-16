import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeRasterizer } from './fake.js'
import { textHeight, type TextFace } from './font.js'

const face = (fixedHeight: number): TextFace => ({ family: 'Agency FB', fixedHeight })
const BUTTON = face(0.0435)

test("a face stands its share of the surface's height, at 4:3", () => {
  assert.equal(textHeight(fakeRasterizer(), BUTTON, { width: 800, height: 600 }), 26)
  // Both as `run1-stock-menu` measures them.
  const fine = fakeRasterizer(({ height }) => height / 2)
  assert.equal(textHeight(fine, BUTTON, { width: 1024, height: 768 }), 33)
  assert.equal(textHeight(fine, face(0.03), { width: 1024, height: 768 }), 23)
})

test('on a wide surface it grows until the pangram has its share of the width, stopping short', () => {
  const height = textHeight(
    fakeRasterizer(({ height }) => height / 2),
    BUTTON,
    {
      width: 1920,
      height: 1080,
    },
  )

  // 26 pixels at 800 wide is 62.4 at 1920.
  assert.equal(height, 62)
})

test('on a narrow one it shrinks to the first height at or under that share', () => {
  const height = textHeight(
    fakeRasterizer(({ height }) => height / 2),
    BUTTON,
    {
      width: 600,
      height: 600,
    },
  )

  // 19.5: 20 is still over it.
  assert.equal(height, 19)
})

test('a rasteriser that never grows still ends, and no height is no text', () => {
  assert.ok(
    textHeight(
      fakeRasterizer(() => 1),
      BUTTON,
      { width: 1920, height: 1080 },
    ) > 0,
  )
  assert.equal(textHeight(fakeRasterizer(), face(0), { width: 800, height: 600 }), 0)
})
