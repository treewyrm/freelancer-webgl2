import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture } from '#/harness.js'
import type { FadeReport } from './fade.fixture.js'

let browser: Browser
let report: FadeReport

before(async () => {
  browser = await launch()

  const { value } = await runFixture<FadeReport>(
    browser,
    new URL('./fade.fixture.ts', import.meta.url),
    { width: 64, height: 48, context: { antialias: false, alpha: false } },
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

test('a clear fade shows the picture whole', () => near(report.clear, [255, 153, 51, 255]))

test('half a fade leaves half the picture, its alpha the byte 127', () =>
  near(report.half, [128, 77, 26, 255]))

test('a covered one leaves none of it', () => near(report.covered, [0, 0, 0, 255]))

test('it fades to its own colour', () => near(report.white, [255, 255, 255, 255]))

test('it covers what the end hook drew', () => near(report.hooked, [0, 128, 0, 255]))

test('it fills its viewport to every edge, and nothing past it', () =>
  assert.deepEqual(report.letterboxed, { outsideChanged: 0, insideMissed: 0 }))
