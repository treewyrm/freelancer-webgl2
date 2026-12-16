/** The stock menu's labels in the game's own Agency FB come out at GDI's sizes. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { launch, runFixture } from '#/harness.js'
import type { MenuTextReport } from './menu-text.fixture.js'

const references = process.env['FREELANCER_REFERENCES'] ?? 'references'
const font = join(references, 'fonts/AgencyR.TTF')
const skip = existsSync(font) ? false : "no fonts/AgencyR.TTF in references, the game's Agency FB"

test("every label comes out where retail's is, at its size", { skip }, async () => {
  const browser = await launch()

  try {
    const { value } = await runFixture<MenuTextReport>(
      browser,
      new URL('./menu-text.fixture.ts', import.meta.url),
      {
        width: 1024,
        height: 768,
        context: { antialias: false, alpha: false },
        read: async (path) => new Uint8Array(readFileSync(join(references, 'fonts', path))),
      },
    )

    // `run1-stock-menu`, frame 5707, draws 77 to 82.
    assert.deepEqual(value, [
      { size: [82, 33], at: [141.5, 211.5] },
      { size: [88, 33], at: [138.5, 293.5] },
      { size: [103, 33], at: [130.5, 374.5] },
      { size: [67, 33], at: [148.5, 456.5] },
      { size: [30, 33], at: [167.5, 538.5] },
      { size: [38, 23], at: [935.5, 731.5] },
    ])
  } finally {
    await browser.close()
  }
})
