/**
 * `npm run hud`: the flight HUD over New York, a fight staged before Fort Bush, written to
 * `artifacts/system-li01-hud.png`. The README's picture. For looking, not comparing: nothing captured it.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { launch, runFixture, saveArtifact } from '#/harness.js'

const data = process.env['FREELANCER_DATA'] ?? join(homedir(), 'Downloads/Freelancer/DATA')
const references = process.env['FREELANCER_REFERENCES'] ?? 'references'
/** Agency FB is the game's installer's, so it's beside the captures. */
const fileOf = (path: string) =>
  path.endsWith('.TTF') ? join(references, 'fonts', path) : join(data, path)
const name = 'system-li01-hud'
const browser = await launch()

try {
  const { value, png } = await runFixture(
    browser,
    new URL('./hud-view.fixture.ts', import.meta.url),
    {
      width: 1024,
      height: 768,
      context: { antialias: false, alpha: false },
      read: async (path) => new Uint8Array(readFileSync(fileOf(path.replace(/\\/g, '/')))),
    },
  )

  await saveArtifact(name, png)
  console.log(JSON.stringify(value), `\nartifacts/${name}.png`)
} finally {
  await browser.close()
}
