import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture } from '#/harness.js'
import type { ImmediateReport } from './immediate.fixture.js'

let browser: Browser
let report: ImmediateReport

before(async () => {
  browser = await launch()

  const { value } = await runFixture<ImmediateReport>(
    browser,
    new URL('./immediate.fixture.ts', import.meta.url),
    { width: 32, height: 32, context: { antialias: false, alpha: false } },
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

test('a quad with no texture is its colour, and an opaque batch ignores its alpha', () => {
  const row = report.quads[4]!

  assert.deepEqual(row[1], BLUE)
  assert.deepEqual(row[3], [128, 0, 127])
  assert.deepEqual(row[9], [255, 0, 0])
  // The batch after an opaque one blends again.
  assert.deepEqual(row[15], [128, 0, 127])
})

test('a batch samples as it asks', () => {
  const row = report.quads[11]!

  assert.deepEqual(
    [2, 5, 6, 9].map((x) => row[x]![0]),
    [0, 0, 255, 255],
  )
  // D3D samples at whole pixels, so these are 0, 3, 4 and 7 eighths along: a quarter of a texel apart.
  near(
    [12, 15, 16, 19].map((x) => row[x]![0]!),
    [0, 64, 128, 255],
  )
})

test("a turned quad's corners take their own UVs", () => {
  const column = [21, 23, 24, 27].map((y) => report.quads[y]![5]![0])
  assert.deepEqual(column, [0, 0, 255, 255])
})

test('triangles and a one-pixel loop land on the pixels they name', () => {
  const { shapes } = report

  assert.deepEqual(shapes[7]![8], [255, 0, 0])
  assert.deepEqual(shapes[7]![3], BLUE)
  for (const [x, y] of [
    [5, 4],
    [8, 4],
    [4, 7],
    [12, 7],
    [8, 10],
  ] as const)
    assert.deepEqual(shapes[y]![x], [0, 255, 0], `${x}, ${y}`)
  // Two pixels wide nowhere.
  assert.deepEqual(shapes[5]![8], [255, 0, 0])
  assert.deepEqual(shapes[11]![8], BLUE)
})

test("a vertex's alpha fades between them", () => {
  const row = report.shapes[22]!

  near(
    [4, 12, 19].map((x) => row[x]![0]!),
    [255, 128, 16],
  )
})
