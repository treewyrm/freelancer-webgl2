import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture } from '#/harness.js'
import type { WaypointReport } from './waypoint.fixture.js'

let browser: Browser
let report: WaypointReport

before(async () => {
  browser = await launch()

  const { value } = await runFixture<WaypointReport>(
    browser,
    new URL('./waypoint.fixture.ts', import.meta.url),
    { width: 64, height: 64, context: { antialias: false, alpha: false } },
  )

  report = value
})

after(() => browser.close())

const near = (actual: number[], expected: number[]) =>
  assert.ok(
    actual.every((value, at) => Math.abs(value - expected[at]!) <= 1),
    `${actual} against ${expected}`,
  )

test('raises no GL error', () => assert.equal(report.error, 0))

test("colorize draws its colour in place of the material's, blending by its alpha", () => {
  near(report.colorized[0]!, [0x80, 0x40, 0xff, 255])
  near(report.colorized[1]!, [0x40, 0x20, 0x80, 255])
})

test('wire draws lines from their own base vertex, at the colour squared', () => {
  near(report.lines[0]!, [0x40, 0x10, 0xff, 255])
  near(report.lines[1]!, [0x20, 0x08, 0x80, 255])
  assert.equal(report.width, 1)
})

test("a waypoint's marker covers what its list drew before it, and no more", () => {
  near(report.marker.middle, [0xce, 0x5a, 0xff, 255])
  near(report.marker.covered, [0, 255, 0, 255])
  near(report.marker.line, [255, 64, 255, 255])
})
