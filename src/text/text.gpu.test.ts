import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture } from '#/harness.js'
import type { TextReport } from './text.fixture.js'

let browser: Browser
let report: TextReport

before(async () => {
  browser = await launch()

  const { value } = await runFixture<TextReport>(
    browser,
    new URL('./text.fixture.ts', import.meta.url),
    { width: 64, height: 32, context: { antialias: false, alpha: false } },
  )

  report = value
})

after(() => browser.close())

const BLUE = [0, 0, 255]

const near = (actual: readonly number[], expected: readonly number[]) =>
  actual.forEach((value, at) =>
    assert.ok(Math.abs(value - expected[at]!) <= 1, `${actual} is not ${expected}`),
  )

test('raises no GL error', () => assert.equal(report.error, 0))

test('a texel lands on its pixel, and an edge blends with the background', () => {
  const { row } = report

  assert.deepEqual(row[3], BLUE)
  assert.deepEqual(row[4], [255, 255, 255])
  // White at a half, and at 8 of 255, with the blue whole behind them: no dark rim.
  assert.deepEqual(row[5], [128, 128, 255])
  assert.deepEqual(row[6], [8, 8, 255])
  assert.deepEqual(row[7], BLUE)
})

test('the shadow lies under the text', () => {
  const { shadowed } = report

  assert.deepEqual(shadowed[4], [255, 255, 255])
  // The shadow's first texel under the text's faintest; its second, at half, over the blue.
  assert.deepEqual(shadowed[6], [16, 16, 16])
  near(shadowed[7]!, [4, 4, 131])
  assert.deepEqual(shadowed[9], BLUE)
})

test('a panel stands between the draws around it', () => {
  assert.deepEqual(report.panel.left, [255, 255, 255])
  assert.deepEqual(report.panel.right, [255, 0, 0])
})

test('the fade covers text', () =>
  assert.ok(Math.abs(report.faded[0]! - 128) <= 1, `${report.faded}`))

test('a canvas sizes a font by its cell, at whole advances', () => {
  const { width, measured, ascent, descent, rows, columns, partial } = report.canvas

  assert.equal(width, measured)
  assert.equal(ascent + descent, 40)
  assert.ok(ascent > descent)
  // `H` rises most of the way up the ascent, and `g` falls into the descent.
  assert.ok(rows[0] > 0 && rows[0] < ascent / 2, `${rows}`)
  assert.ok(rows[1] >= ascent && rows[1] < 40, `${rows}`)
  assert.ok(columns[0] < width / 4 && columns[1] > width / 2, `${columns}`)
  assert.ok(partial > 8, `${partial}`)
})
