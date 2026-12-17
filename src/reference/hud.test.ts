/**
 * The flight HUD over `tractor_loot`'s last frame, against what retail drew: draws 58 to 122, from the
 * state they say the game was in.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { Matrix3, Matrix4, Vector3 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import { readCapture, type CaptureDraw } from '#/capture/capture.js'
import { bracketLines, contactColour } from '#/hud/contacts.js'
import { cursorDraw } from '#/hud/cursor.js'
import { gaugeBatches } from '#/hud/gauges.js'
import { linesDraw } from '#/hud/lines.js'
import { iconBatches, montageCell, type HudIcon, type MontageTile } from '#/hud/montage.js'
import { barDraws, rangeText, targetReticle, type ReticleRects } from '#/hud/reticle.js'
import { interfacePoint } from '#/hud/screen.js'
import { tooltipDraws } from '#/hud/tooltip.js'
import { viewMatrix, type Camera } from '#/scene/camera.js'
import type { Draw, ScreenQuadBatch } from '#/scene/frame.js'
import { INTERFACE_CAMERA, INTERFACE_CYAN } from '#/scene/interface.js'

const references = process.env['FREELANCER_REFERENCES'] ?? 'references'
const run = join(references, 'tractor_loot/d3d8log.jsonl')
const skip = existsSync(run) ? false : 'no tractor_loot capture in references'

const SURFACE = { width: 1024, height: 768 }
const VIEW = viewMatrix(INTERFACE_CAMERA)
/** The capture prints nine digits; the arithmetic here is double where retail's is x87. */
const NEAR = 0.002

const page = (name: string, size = 256): Texture => ({
  name,
  type: 'image',
  storage: 'targa',
  format: 'rgba32_8888',
  width: size,
  height: size,
  flip: false,
  levels: [],
})

const near = (actual: readonly number[], expected: readonly number[], what: string) => {
  assert.equal(actual.length, expected.length, what)
  actual.forEach((value, at) =>
    assert.ok(Math.abs(value - expected[at]!) < NEAR, `${what}: ${value} is not ${expected[at]}`),
  )
}

/** A code-built draw's vertices as a capture has them. */
const verticesOf = ({ mesh }: Draw) => {
  const view = new DataView(mesh.vertices.buffer)

  return Array.from({ length: mesh.vertices.length / 24 }, (_, at) => ({
    p: [0, 4, 8].map((offset) => view.getFloat32(at * 24 + offset, true)),
    d: view.getUint32(at * 24 + 12, true),
    t0: [16, 20].map((offset) => view.getFloat32(at * 24 + offset, true)),
  }))
}

const quadVertices = ({ quads }: ScreenQuadBatch) =>
  quads.flatMap(({ x0, y0, x1, y1, z, rhw, u0, v0, u1, v1, color }) =>
    (
      [
        [x0, y0, u0, v0],
        [x0, y1, u0, v1],
        [x1, y1, u1, v1],
        [x1, y0, u1, v0],
      ] as const
    ).map(([x, y, u, v]) => ({ p: [x, y, z, rhw], d: color, t0: [u, v] })),
  )

type Vertices = { p: number[]; d: number; t0: number[] }[]

const compare = (ours: Vertices, { n, vertexData }: CaptureDraw, uvs = true) => {
  assert.equal(ours.length, vertexData!.length, `draw ${n}`)
  ours.forEach(({ p, d, t0 }, at) => {
    const theirs = vertexData![at]!

    near(p, theirs.p, `draw ${n}, vertex ${at}`)
    assert.equal(d, Number(theirs.d), `draw ${n}, vertex ${at}'s colour`)
    if (uvs) near(t0, theirs.t0!, `draw ${n}, vertex ${at}'s UVs`)
  })
}

describe("tractor_loot's HUD", { skip }, () => {
  const draws = skip ? [] : readCapture(readFileSync(run, 'utf8')).frames.at(-1)!.draws
  const draw = (n: number) => draws.find((one) => one.n === n)!

  // What `hud_reticle*.3db` measure, as `hudRect` reads their references.
  const rects: ReticleRects = {
    reticle: { left: -0.10058768, right: 0.10058769, bottom: -0.0740694, top: 0.07406939 },
    hull: {
      left: -0.03837102651596069,
      right: 0.03816302865743637,
      bottom: -0.06472592800855637,
      top: -0.05869952216744423,
    },
    shield: { left: -0.03826683, right: 0.03826722, bottom: -0.07387868, top: -0.06785228 },
  }
  const element = page('HUD_targetingelement')
  const tiles: Record<string, MontageTile> = {
    CurrentTargetCorner: { texture: element, ...montageCell(0, 64, 2) },
  }
  const reticle = () => {
    // The target's bars stand where its reticle does, at the scale its bracket gives.
    const world = draw(58).world!
    const radius = 100 * (1 - (1 - world[0]!) / 0.25)
    const x = 512 + world[12]! * 1.94445395 * 512
    const y = 384 - world[13]! * 2.59260535 * 384
    // A camera and a place that put it there: 45 degrees, at depth 1.
    const camera: Camera = {
      position: Vector3.zero,
      orientation: Matrix3.identity,
      fovh: 45,
      near: 0.1,
      far: 1000,
    }
    const position = { x: x / 512 - 1, y: -(y - 384) / 512, z: -1 }
    // Distance over radius is `r`: `100 + 2000 / (10 r)` pixels, and 3000 past 10.
    const ratio = 3000 / radius / 10
    const face = { family: '', fixedHeight: 0.03 }

    return targetReticle(
      { position, radius: 1, colour: [255, 255, 255, 255], name: 'Consumer Goods', hull: fill() },
      { camera, surface: SURFACE, player: { ...position, x: position.x + ratio } },
      { tile: (name) => tiles[name], rects, faces: { small: face, player: face } },
    )!
  }
  /** The hull its bar shows: the end of its fill over the mesh's width. */
  const fill = () => {
    const end = draw(58).vertexData![5]!.p[0]!
    return (end - rects.hull.left) / (rects.hull.right - rects.hull.left)
  }

  test("the target's bar and its frame", () => {
    const [bars, frame] = reticle().draws!

    compare(verticesOf(bars!), draw(58), false)
    compare(verticesOf(frame!), draw(59), false)

    const world = Matrix4.toArray(bars!.world)
    const theirs = draw(58).world!
    // D3D's camera looks the other way along Z, which its world matrix undoes.
    near([world[0]!, world[5]!], [theirs[0]!, theirs[5]!], "the bar's scale")
    near([world[12]!, world[13]!], [theirs[12]!, theirs[13]!], "the bar's place")
  })

  test('a bar with a shield draws both under both', () => {
    const both = barDraws(
      [
        { rect: rects.hull, ratio: 1, colour: [0xbf, 0x1d, 0x1d, 0xff] },
        { rect: rects.shield, ratio: 0, colour: [0x48, 0x48, 0xe0, 0xff] },
      ],
      VIEW,
    )

    // Two backs and the hull's fill: an empty bar has none.
    assert.deepEqual(
      both.map(({ count }) => count),
      [18, 8, 8],
    )
  })

  test("the other crate's bracket", () => {
    const { vertexData } = draw(61)
    const [left, top] = vertexData![2]!.p
    const right = vertexData![18]!.p[0]!
    const radius = (right - left!) / 2
    const at = { x: left! + radius, y: top! + radius, radius }
    // Past 625 a contact fades; white, at half, as loot is.
    const colour = contactColour({ position: Vector3.zero, radius: 1, loot: true }, 8)

    assert.deepEqual(colour, [255, 255, 255, 0x9e])
    compare(verticesOf(linesDraw(bracketLines(at, colour), SURFACE, VIEW)!), draw(61), false)
  })

  test("the reticle's corners", () => {
    const [batch] = iconBatches(reticle().icons!, SURFACE)

    assert.equal(batch!.filter, 'linear')
    assert.equal(draw(62).stages[0]!.states['MAGFILTER'], 2)
    compare(quadVertices(batch!), draw(62))
  })

  test('its labels stand where the game wrote them', () => {
    const { labels } = reticle()

    assert.deepEqual(
      labels!.map(({ text }) => text),
      [rangeText(13.8, 1), 'Consumer Goods'],
    )
    // A row starts at its box's top, to the pixel, and half a pixel out; the shadow is drawn first.
    for (const [at, n] of [
      [0, 63],
      [1, 64],
    ] as const) {
      const { position, width } = labels![at]!
      const scale = 1.94445395 * 512
      const { vertexData } = draw(n)
      const text = vertexData!.filter((_, vertex) => vertex % 8 >= 4)
      const middle = (text[0]!.p[0]! + text.at(-1)!.p[0]!) / 2 + 0.5

      assert.equal(Math.floor(384 - position.y * scale), text[0]!.p[1]! + 0.5, `draw ${n}`)
      assert.ok(Math.abs(512 + (position.x + width / 2) * scale - middle) <= 1, `draw ${n}`)
    }
  })

  test('the gauges', () => {
    const batches = gaugeBatches({ power: 1, shield: 0, hull: hullOf() }, SURFACE)

    batches.forEach((batch, row) => {
      const { states } = draw(96 + row)

      assert.deepEqual([batch.opaque, states['ALPHABLENDENABLE']], [true, 0])
      compare(quadVertices(batch), draw(96 + row))
    })
  })
  /** The last hull chip's end, over the sixteen chips' way. */
  const hullOf = () => (draw(98).vertexData!.at(-1)!.p[0]! - 437) / 160

  test("the button's tooltip", () => {
    const [box, frame] = tooltipDraws({ x: 4.3, y: 0, width: 176, height: 20 }, SURFACE, VIEW)

    compare(verticesOf(box!), draw(107), false)
    compare(verticesOf(frame!), draw(108), false)
  })

  test("a window's icons, at their control's depth", () => {
    // The contact list's first row, and a button of the NeuroNet's bar, deeper and cyan.
    const montage = page('Montage64')
    const of = (n: number, at: number) => draw(n).vertexData!.slice(at * 4, at * 4 + 4)
    const icon = (corners: ReturnType<typeof of>, tile: MontageTile): HudIcon => {
      const z = -1 / corners[0]!.p[3]!
      const scale = 1.94445395 * 512
      const size = ((corners[2]!.p[0]! - corners[0]!.p[0]!) * -z) / scale
      const middle = (axis: 0 | 1) => (corners[0]!.p[axis]! + corners[2]!.p[axis]!) / 2 - 0.5
      const d = Number(corners[0]!.d)

      return {
        tile,
        position: {
          x: ((middle(0) - 511.5) * -z) / scale,
          y: ((383.5 - middle(1)) * -z) / scale,
          z,
        },
        colour: [(d >>> 16) & 0xff, (d >>> 8) & 0xff, d & 0xff, d >>> 24],
        size,
      }
    }
    // `NN_Map` is the fourteenth of the 64-pixel tiles, and `HUD_contactloot` the third.
    const icons = [
      icon(of(110, 0), { texture: montage, ...montageCell(13, 64) }),
      icon(of(110, 1), { texture: montage, ...montageCell(2, 64) }),
    ]

    assert.deepEqual(icons[0]!.colour, INTERFACE_CYAN)
    compare(quadVertices(iconBatches(icons, SURFACE)[0]!), {
      ...draw(110),
      vertexData: [...of(110, 0), ...of(110, 1)],
    })
  })

  test('the cursor', () => {
    const { vertexData, states } = draw(122)
    const arrow = cursorDraw(
      {
        texture: page('newcursors'),
        shape: { x: 0, y: 64, width: 64, height: 64 },
        hotspot: [20, 18],
        position: [124, 553],
      },
      SURFACE,
      VIEW,
    )

    assert.equal(states['ALPHATESTENABLE'], 0)
    assert.equal(arrow.alphaFunction, 'always')
    compare(verticesOf(arrow), { ...draw(122), vertexData })
  })

  test('a pixel and back', () => {
    const { x, y, z } = interfacePoint(512, 384, SURFACE)
    assert.deepEqual([x, Math.abs(y), z], [0, 0, -1])
  })
})
