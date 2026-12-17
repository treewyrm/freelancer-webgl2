/**
 * `tractor_loot`'s whole HUD on the canvas against retail's screenshot: its windows where the game
 * stands them, and the rest from the state the capture's draws say. Its text is left out, being the
 * browser's to rasterise, and the view behind it is black here.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Browser } from 'playwright'
import { readCapture, type CaptureDraw } from '#/capture/capture.js'
import { launch, runFixture, saveArtifact } from '#/harness.js'
import type { HudArgs, HudReport } from './hud.fixture.js'
import type { PageIcon } from './hud-load.js'

const data = process.env['FREELANCER_DATA'] ?? join(homedir(), 'Downloads/Freelancer/DATA')
const references = process.env['FREELANCER_REFERENCES'] ?? 'references'
const folder = join(references, 'tractor_loot')
const skip = !existsSync(data)
  ? 'no retail DATA'
  : existsSync(join(folder, 'd3d8log.jsonl'))
    ? false
    : 'no tractor_loot capture in references'

const WIDTH = 1024
const HEIGHT = 768
const SCALE = 1.94445395 * 512
const at = (x: number, y: number, z: number) => ({ x, y, z })

/** Icons as the quads drawn say they were: where, how deep, how big, and which tile. */
const iconsOf = ({ vertexData }: CaptureDraw, page: string, side: number): PageIcon[] => {
  const across = 256 / side
  const icons: PageIcon[] = []

  for (let first = 0; first < vertexData!.length; first += 4) {
    const [a, , c] = vertexData!.slice(first, first + 4)
    const z = -1 / a!.p[3]!
    const width = c!.p[0]! - a!.p[0]!
    // From its right and bottom: the surface's top cuts the manoeuvres' own.
    const middle = (axis: 0 | 1) => c!.p[axis]! - width / 2 - 0.5
    const [u, v] = [0, 1].map((axis) => Math.min(a!.t0![axis]!, c!.t0![axis]!) * across)
    const flipped = [0, 1].map((axis) => a!.t0![axis]! > c!.t0![axis]!)
    const colour = Number(a!.d)

    icons.push({
      page,
      side,
      cell: Math.floor(v!) * across + Math.floor(u!),
      position: at(((middle(0) - 511.5) * -z) / SCALE, ((383.5 - middle(1)) * -z) / SCALE, z),
      size: (width * -z) / SCALE,
      colour: [(colour >>> 16) & 0xff, (colour >>> 8) & 0xff, colour & 0xff, colour >>> 24],
      mirror: flipped[0] ? (flipped[1] ? 'both' : 'across') : flipped[1] ? 'down' : undefined,
    })
  }
  return icons
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const inside = (x: number, y: number, { left, top, right, bottom }: Box) =>
  x >= left && x < right && y >= top && y < bottom

describe("tractor_loot's HUD", { skip }, () => {
  let browser: Browser
  let value: HudReport
  let png: Buffer
  let words: Box[]
  let shown: CaptureDraw[]

  before(async () => {
    const { draws } = readCapture(readFileSync(join(folder, 'd3d8log.jsonl'), 'utf8')).frames.at(
      -1,
    )!
    const draw = (n: number) => draws.find((one) => one.n === n)!
    const world = draw(58).world!
    const [bar] = [draw(58).vertexData!]
    const bracket = draw(61).vertexData!
    const radius = (bracket[18]!.p[0]! - bracket[2]!.p[0]!) / 2

    // All but the gauges' rows.
    shown = draws.filter(({ n }) => n >= 65 && n <= 106 && (n < 96 || n > 98))
    words = [63, 64, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121].map((n) => {
      const points = draw(n).vertexData!.map(({ p }) => p)
      const [xs, ys] = [0, 1].map((axis) => points.map((p) => p[axis]!))
      return {
        left: Math.min(...xs!) - 1,
        right: Math.max(...xs!) + 2,
        top: Math.min(...ys!) - 1,
        bottom: Math.max(...ys!) + 2,
      }
    })

    const args: HudArgs = {
      // Where `hud_*.cpp` and `nn_main_button.cpp` stand them, in the order drawn.
      windows: [
        { model: 'HUD/hud_nnbox5.cmp', position: at(0.403, 0.366, -1) },
        { model: 'HUD/hud_shipinfo.cmp', position: at(0.3387, -0.243, -0.91) },
        {
          model: 'HUD/hud_loot_bw.3db',
          position: at(0.21, -0.37, -1),
          tint: [0x87, 0xc3, 0xe0, 0xff],
        },
        { model: 'HUD/hud_target.cmp', position: at(-0.3405, -0.243, -0.91) },
        { model: 'HUD/hud_numberboxes.cmp', position: at(0.005, -0.365, -1) },
        { model: 'HUD/hud_guagewindow.cmp', position: at(0.005, -0.365, -1) },
        { model: 'HUD/hud_maneuverbox5.cmp', position: at(0, 0.176, -0.5) },
        { model: 'BASESIDE/city_maneuvertab1.cmp', position: at(-0.12, 0.2938, -1) },
      ],
      gauges: {
        after: 'HUD/hud_guagewindow.cmp',
        values: {
          power: 1,
          shield: 0,
          hull: (draw(98).vertexData!.at(-1)!.p[0]! - 437) / 160,
        },
      },
      bracket: {
        at: { x: bracket[2]!.p[0]! + radius, y: bracket[2]!.p[1]! + radius, radius },
        colour: [0xff, 0xff, 0xff, 0x9e],
      },
      bar: {
        position: at(world[12]!, world[13]!, -1),
        scale: world[0]!,
        hull: (bar[5]!.p[0]! - bar[0]!.p[0]!) / (bar[1]!.p[0]! - bar[0]!.p[0]!),
      },
      flightIcons: iconsOf(draw(62), 'HUD_targetingelement', 64),
      icons: [...iconsOf(draw(110), 'Montage64', 64), ...iconsOf(draw(111), 'Montage32', 32)],
      // Each window's scan line runs from when that window was loaded.
      offsets: shown.map(({ stages }) => {
        const transform = stages[0]!.transform
        return transform && [transform[8]!, transform[9]!]
      }),
      tooltip: { box: { x: 4, y: 0, width: 176, height: 20 } },
      cursor: {
        shape: { x: 0, y: 64, width: 64, height: 64 },
        hotspot: [20, 18],
        position: [124, 553],
      },
    }

    browser = await launch()
    ;({ value, png } = await runFixture<HudReport>(
      browser,
      new URL('./hud.fixture.ts', import.meta.url),
      {
        width: WIDTH,
        height: HEIGHT,
        context: { antialias: false, alpha: false },
        args,
        read: async (path) => new Uint8Array(readFileSync(join(data, path))),
      },
    ))
    await saveArtifact('tractor_loot-hud', png)
  })

  after(() => browser?.close())

  test('draws all of it', () => {
    assert.deepEqual([value.error, value.unsupported, value.unregistered], [0, [], []])
  })

  test("the windows' models draw as retail's do, one for one", () => {
    assert.deepEqual(
      value.windows.map(({ count, blend }) => [count, blend]),
      shown.map(({ indices, states }) => [indices, states['ALPHABLENDENABLE'] === 1]),
    )
    value.windows.forEach(({ diffuse, place }, at) => {
      const { n, material, world } = shown[at]!
      const near = (ours: number, theirs: number, what: string) =>
        assert.ok(Math.abs(ours - theirs) < 1e-4, `draw ${n}'s ${what}: ${ours}, not ${theirs}`)

      diffuse.forEach((channel, c) => near(channel, material.diffuse[c]!, 'diffuse'))
      // D3D's Z runs the other way.
      place.forEach((value, axis) => near(axis === 2 ? -value : value, world![12 + axis]!, 'place'))
    })
  })

  test('matches the screenshot', () => {
    const [black, white] = value.pixels.map((pixels) => Buffer.from(pixels, 'base64'))
    const name = readdirSync(folder).find((file) => file.endsWith('.bmp'))!
    const bmp = readFileSync(join(folder, name))
    const start = bmp.readUInt32LE(10)
    const bytes = bmp.readUInt16LE(28) / 8
    const stride = Math.ceil((WIDTH * bytes) / 4) * 4
    // The view behind is unknown here, so retail's pixel has to lie between ours over black and over
    // white: one value where the HUD covers it whole, a range where it shows through.
    const counted = { whole: 0, through: 0 }
    const close = { whole: 0, through: 0 }

    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        const mine = (y * WIDTH + x) * 4
        const theirs = start + (HEIGHT - 1 - y) * stride + x * bytes
        const channels = [0, 1, 2].map((c) => ({
          low: black![mine + c]!,
          high: white![mine + c]!,
          retail: bmp[theirs + 2 - c]!,
        }))
        const span = Math.max(...channels.map(({ low, high }) => high - low))

        // Nothing of the HUD's here, or words.
        if (span === 255 || words.some((word) => inside(x, y, word))) continue

        const kind = span <= 4 ? 'whole' : 'through'

        counted[kind]++
        if (channels.every(({ low, high, retail }) => retail >= low - 2 && retail <= high + 2))
          close[kind]++
      }

    assert.ok(counted.whole > 13000 && counted.through > 130000, JSON.stringify(counted))
    // Measured at 99.2% and 99.88%. Most of the rest is the left and right column of the tab under the
    // manoeuvres, which retail draws at three fifths of ours: see docs/retail/HUD.md.
    assert.ok(close.whole / counted.whole > 0.99, `${close.whole} of ${counted.whole}`)
    assert.ok(close.through / counted.through > 0.998, `${close.through} of ${counted.through}`)
  })
})
