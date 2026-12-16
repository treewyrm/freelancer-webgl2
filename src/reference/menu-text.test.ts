/** The stock menu's labels against what retail drew, given the sizes GDI gave it: state, quads, colours. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { readCapture } from '#/capture/capture.js'
import { INTERFACE_CYAN } from '#/scene/interface.js'
import { fakeRasterizer } from '#/text/fake.js'
import { textHeight } from '#/text/font.js'
import { stringQuads } from '#/text/label.js'

const references = process.env['FREELANCER_REFERENCES'] ?? 'references'
const run = join(references, 'run1-stock-menu/d3d8log.jsonl')
const skip = existsSync(run) ? false : 'no run1-stock-menu capture in references'

const SURFACE = { width: 1024, height: 768 }
const FIRST = 77
const LAST = 82

test("the menu's five buttons and its version, vertex for vertex", { skip }, () => {
  const frame = readCapture(readFileSync(run, 'utf8')).frames.at(-1)!
  const labels = frame.draws.filter(({ n }) => n >= FIRST && n <= LAST)

  assert.equal(labels.length, 6)

  for (const { n, fvf, states, stages, vertexData } of labels) {
    const { texture, states: stage } = stages[0]!
    const { width: pageWidth, height: pageHeight, format } = texture!
    const vertices = vertexData!
    const [left, top] = vertices[4]!.p
    // The string's size is what the quad spans; its texture rounds each side up to a power of two.
    const width = vertices[6]!.p[0]! - left!
    const height = vertices[6]!.p[1]! - top!
    const quads = stringQuads(
      { x: left! + 0.5, y: top! + 0.5, width, height },
      INTERFACE_CYAN,
      [8, 8, 8, 255],
      SURFACE,
    )

    assert.equal(fvf, 0x1c4)
    assert.equal(format, 25, 'A1R5G5B5')
    assert.deepEqual(
      [states['ZENABLE'], states['ALPHABLENDENABLE'], states['SRCBLEND'], states['DESTBLEND']],
      [0, 1, 5, 6],
    )
    assert.deepEqual([stage['MAGFILTER'], stage['MINFILTER'], stage['ADDRESSU']], [1, 1, 3])
    // The version is a smaller face than the buttons, at 0.03 of the surface.
    assert.equal(
      height,
      textHeight(
        fakeRasterizer(({ height }) => height / 2),
        { family: '', fixedHeight: n === LAST ? 0.03 : 0.0435 },
        SURFACE,
      ),
    )

    const ours = quads.flatMap(({ x0, y0, x1, y1, u0, v0, u1, v1, color }) =>
      (
        [
          [x0, y0, u0, v0],
          [x0, y1, u0, v1],
          [x1, y1, u1, v1],
          [x1, y0, u1, v0],
        ] as const
      ).map(([x, y, u, v]) => ({
        p: [x, y],
        t0: [(u * width) / pageWidth!, (v * height) / pageHeight!],
        d: color,
      })),
    )

    assert.deepEqual(
      ours,
      vertices.map(({ p, t0, d }) => ({ p: p.slice(0, 2), t0, d: Number(d) })),
      `draw ${n}`,
    )
  }
})
