import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture } from '#/harness.js'
import type { TriMeshReport } from './trimesh.fixture.js'

let browser: Browser
let report: TriMeshReport

before(async () => {
  browser = await launch()

  const { value } = await runFixture<TriMeshReport>(
    browser,
    new URL('./trimesh.fixture.ts', import.meta.url),
    { width: 64, height: 64, context: { antialias: false, alpha: false } },
  )

  report = value
})

after(() => browser.close())

test('raises no GL error', () => assert.equal(report.error, 0))

test('a part`s own mesh draws the pixels the same mesh in a library does', () => {
  assert.ok(report.drawn > 500 && report.colors > 20, `${report.drawn}, ${report.colors}`)
  assert.equal(report.differing, 0)
  assert.equal(report.stripDiffering, 0)
})

test('each instance moves its own UVs, and one at rest keeps the stored', () => {
  assert.deepEqual(report.moving, [
    ['g', 'r'],
    ['r', 'g'],
    ['r', 'r'],
  ])
})
