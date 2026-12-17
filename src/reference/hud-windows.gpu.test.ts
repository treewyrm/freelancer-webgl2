/** The HUD's windows that hold a camera of their own, drawn from retail's art. Uncaptured: see HUD.md. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Browser } from 'playwright'
import { launch, runFixture, saveArtifact } from '#/harness.js'
import type { HudWindowsReport } from './hud-windows.fixture.js'

const data = process.env['FREELANCER_DATA'] ?? join(homedir(), 'Downloads/Freelancer/DATA')
const skip = existsSync(data) ? false : 'no retail DATA'

describe("the HUD's target view and comm window", { skip }, () => {
  let browser: Browser
  let report: HudWindowsReport

  before(async () => {
    browser = await launch()

    const { value, png } = await runFixture<HudWindowsReport>(
      browser,
      new URL('./hud-windows.fixture.ts', import.meta.url),
      {
        width: 1024,
        height: 768,
        context: { antialias: false, alpha: false },
        read: async (path) => new Uint8Array(readFileSync(join(data, path))),
      },
    )

    await saveArtifact('hud-windows', png)
    report = value
  })

  after(() => browser?.close())

  test('draws all of it', () => assert.deepEqual([report.error, report.unsupported], [0, []]))

  test("the target is lines in two flat colours: the hull's own, and a damaged part's", () => {
    // The chrome at 0.7, and `ff 40 40` at 0.7.
    assert.deepEqual(Object.keys(report.target).sort(), ['178,44,44', '94,136,156'])
    for (const count of Object.values(report.target)) assert.ok(count > 200, `${count}`)
  })

  test('the speaker fills a third of the picture or more, and static nearly all of it', () => {
    assert.ok(report.speaker > report.picture / 3, `${report.speaker} of ${report.picture}`)
    assert.ok(report.noise > report.picture * 0.8, `${report.noise} of ${report.picture}`)
  })

  test("neither leaves its window, nor changes what's drawn after", () =>
    assert.deepEqual([report.stray, report.after], [0, 0]))
})
