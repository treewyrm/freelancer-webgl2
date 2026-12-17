/** The flight HUD's elements that no capture has yet, against the functions they're read from. */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Matrix3, Matrix4, Vector3 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { SceneModel } from '#/scene/frame.js'
import {
  HUD_CHROME,
  HUD_RED,
  HUD_VIOLET,
  HUD_WHITE,
  INTERFACE_CYAN,
  InterfacePulse,
} from '#/scene/interface.js'
import { fakeRasterizer } from '#/text/fake.js'
import { TextPainter } from '#/text/label.js'
import { commWindow } from './comm.js'
import { contactArrows, targetArrow, waypointArrow, type ArrowTile } from './arrows.js'
import {
  attitudeColour,
  bracketLines,
  contactColour,
  contactLines,
  diamondLines,
  leadLines,
} from './contacts.js'
import { cursorDraw } from './cursor.js'
import { DamageArrows } from './damage.js'
import { collectHudFrame } from './frame.js'
import { cruiseText, gaugeBatches, speedText, thrustText } from './gauges.js'
import { iconBatches, montageCell, type MontageTile } from './montage.js'
import { numberText } from './piece.js'
import { rangeText, targetReticle, TargetPulse, type ReticleRects } from './reticle.js'
import { contactOnScreen, edgePoint, type HudView } from './screen.js'
import { steerWorlds } from './steer.js'
import {
  damageColour,
  ScanSweep,
  SubTargetFlash,
  targetCamera,
  targetPartColour,
  targetView,
  targetViewPixel,
  targetViewport,
  type TargetSight,
} from './target-view.js'

const surface = { width: 1024, height: 768 }
const origin = { x: 0, y: 0, z: 0 }
const view: HudView = {
  camera: { position: Vector3.zero, orientation: Matrix3.identity, fovh: 45, near: 1, far: 1e5 },
  surface,
  player: origin,
}
const texture: Texture = {
  name: 'page',
  type: 'image',
  storage: 'targa',
  format: 'rgba32_8888',
  width: 256,
  height: 256,
  flip: false,
  levels: [],
}
const names = new Map<MontageTile, ArrowTile>()
const tile = (name: ArrowTile): MontageTile => {
  const made = { texture, u: 0, v: 0, step: 0.25 }
  names.set(made, name)
  return made
}
const rect = { left: -0.1, right: 0.1, bottom: -0.07, top: 0.07 }
const rects: ReticleRects = { reticle: rect, hull: rect, shield: rect }
const face = { family: '', fixedHeight: 0.03 }
const near = (actual: number, expected: number, within = 1e-5) =>
  assert.ok(Math.abs(actual - expected) < within, `${actual} is not ${expected}`)

describe('a contact on screen', () => {
  test('is sized by its distance over its radius, from 10 pixels to 100', () => {
    const sizeAt = (distance: number, radius: number) =>
      contactOnScreen({ x: 0, y: 0, z: -distance }, radius, view)!.radius

    // `r` radii away: `10 + 200 / r` pixels under ten, `300 / r` from there on.
    assert.equal(sizeAt(1000, 10), 10)
    near(sizeAt(2000, 100), 15)
    near(sizeAt(100, 10), 30)
    near(sizeAt(50, 10), 50)
    assert.equal(sizeAt(10, 10), 100)
  })

  test('is nowhere behind the camera or off the surface', () => {
    assert.equal(contactOnScreen({ x: 0, y: 0, z: 10 }, 1, view), undefined)
    assert.equal(contactOnScreen({ x: 11, y: 0, z: -10 }, 1, view), undefined)
    const { x, y } = contactOnScreen({ x: 5, y: 5, z: -10 }, 1, view)!
    assert.deepEqual([x, y], [768, 128])
  })
})

describe('brackets', () => {
  const at = { x: 100, y: 100, radius: 10 }

  test("a hostile's cuts its corners, and a watched one's joins them", () => {
    const lines = bracketLines(at, HUD_RED, { hostile: true })

    assert.equal(lines.length, 4)
    // A fifth of the way along from the top left corner, to a fifth of the way down.
    assert.deepEqual(
      [lines[0]!.from, lines[0]!.to],
      [
        [94, 90],
        [90, 94],
      ],
    )
    // Two sides, and three lines of a mark on each.
    assert.equal(bracketLines(at, HUD_RED, { hostile: true, watched: true }).length, 4 + 2 + 6)
  })

  test("a player's marks are blunt, a watched object's meet at a point, a watched player's are blue", () => {
    const marks = (of: object) => bracketLines(at, INTERFACE_CYAN, of).slice(8)
    const [bar, upper] = marks({ player: true })

    assert.deepEqual(
      [bar!.from, bar!.to],
      [
        [90, 98],
        [90, 102],
      ],
    )
    assert.deepEqual(upper!.to, [94, 99])
    assert.deepEqual(marks({ watched: true })[1]!.to, [94, 100])
    assert.deepEqual(marks({ player: true, watched: true })[0]!.colour, [0, 0, 255, 255])
  })

  test('fade with distance, loot sooner, but not under the cursor', () => {
    const contact = { position: origin, radius: 1, colour: HUD_RED }

    assert.equal(contactColour(contact, 600)[3], 255)
    assert.equal(contactColour(contact, 1875)[3], 127)
    assert.equal(contactColour(contact, 4000)[3], 0)
    assert.deepEqual(contactColour({ ...contact, loot: true }, 0), [255, 255, 255, 159])
    assert.equal(contactColour({ ...contact, hovered: true }, 4000)[3], 255)
  })

  test('leave out what has left the surface', () => {
    const ahead = { position: { x: 0, y: 0, z: -100 }, radius: 10 }

    assert.equal(
      contactLines([ahead, { ...ahead, position: { x: 0, y: 0, z: 100 } }], view).length,
      8,
    )
  })

  test("a waypoint's diamond and a lead's cross", () => {
    assert.deepEqual(
      diamondLines(at).map(({ from }) => from),
      [
        [100, 110],
        [110, 100],
        [100, 90],
        [90, 100],
      ],
    )
    // 6 of 640, on 1024.
    near((leadLines([100, 100], surface, true)[0]!.to[0] as number) - 100, 9.6, 1e-4)
    near((leadLines([100, 100], surface)[0]!.to[0] as number) - 100, 3.2, 1e-4)
  })
})

test('attitude colours', () => {
  assert.deepEqual([-0.7, -0.3, 0, 0.5, 0.7].map(attitudeColour), [
    HUD_RED,
    HUD_WHITE,
    HUD_WHITE,
    HUD_WHITE,
    [0x3b, 0xbf, 0x1d, 0xff],
  ])
})

test("a colour's own pulse runs through its grey to amber", () => {
  const pulse = new InterfacePulse()

  pulse.reset()
  const grey = pulse.from(HUD_RED)
  assert.ok(grey[0] === grey[1] && grey[1] === grey[2])
  pulse.advance(0.1499)
  assert.ok(Math.abs(pulse.from(HUD_RED)[0] - 0xf5) <= 1)
  // And back through the same grey to itself, 0.3 s on.
  pulse.advance(0.3)
  assert.ok(Math.abs(pulse.from(HUD_RED)[0] - HUD_RED[0]) <= 1)
})

describe("the target's reticle", () => {
  const options = { tile: tile as never, rects, faces: { small: face, player: face } }
  const target = { position: { x: 0, y: 0, z: -100 }, radius: 10 }

  test('opens over 0.3 s', () => {
    const pulse = new TargetPulse()
    const cornerAt = () => targetReticle(target, view, { ...options, pulse })!.icons![0]!

    pulse.advance(0.15)
    near(cornerAt().position.x, 0.04)
    pulse.advance(1)
    near(cornerAt().position.x, 0.08)
    // `1 - (1 - r / 100) / 4`, at 30 pixels.
    near(cornerAt().size, 0.04 * 0.825)
    pulse.reset()
    assert.equal(pulse.open, 0)
  })

  test('a waypoint has one mark, violet, fainter in the middle', () => {
    const { icons, labels } = targetReticle(
      { ...target, waypoint: true, caption: 'WAYPOINT' },
      view,
      options,
    )!

    assert.equal(icons!.length, 1)
    assert.deepEqual(icons![0]!.colour, [...HUD_VIOLET.slice(0, 3), 150])
    assert.deepEqual(
      labels!.map(({ text }) => text),
      ['100-M', 'WAYPOINT'],
    )
  })

  test('a hat for what is watched, and nothing out of view', () => {
    assert.equal(targetReticle({ ...target, watched: true }, view, options)!.icons!.length, 6)
    assert.equal(
      targetReticle({ ...target, position: { x: 0, y: 0, z: 1 } }, view, options),
      undefined,
    )
  })
})

test('ranges', () => {
  assert.equal(numberText('20 M'), '20-M')
  assert.deepEqual(
    [rangeText(50, 100), rangeText(2000.9), rangeText(2001), rangeText(15990)],
    ['0-M', '2000-M', '2.0-K', '15.9-K'],
  )
})

describe('edge arrows', () => {
  const right = { x: 100, y: 0, z: 1 }
  const above = { x: 0, y: 100, z: 1 }
  const halfWidth = Math.tan((27.216 * Math.PI) / 180) * 1.3

  test('stand where the way leaves the view, at 0.89 of its sides and 0.855 of its ends', () => {
    near(edgePoint(right, view, 0.89, 0.855).point.x, halfWidth * 0.89)
    near(edgePoint(above, view, 0.89, 0.855).point.y, (halfWidth / (4 / 3)) * 0.855)
  })

  test('only for the hostile, the watched and players, fading past 1500', () => {
    const contact = { position: right, radius: 1 }
    const shown = (of: object) =>
      contactArrows([{ ...contact, ...of }], view, tile).map(({ tile }) => names.get(tile))

    assert.deepEqual(shown({}), [])
    assert.deepEqual(shown({ hostile: true }), ['NSArrowBackground', 'NSTargetArrow'])
    assert.deepEqual(shown({ watched: true, loot: true }), [
      'LootArrowBackground',
      'LootArrow',
      'NSTargetHat',
    ])
    assert.deepEqual(shown({ player: true }), ['PlayerArrowBackground', 'PlayerArrow'])

    const far = { position: { x: 2000, y: 0, z: 0 }, radius: 1, hostile: true }
    assert.equal(contactArrows([far], view, tile)[0]!.colour[3], 127)
  })

  test("a turned tile points out: its upper left corner's the farthest along", () => {
    for (const [position, axis, sign] of [
      [right, 'x', 1],
      [above, 'y', -1],
    ] as const) {
      const icons = targetArrow({ position, radius: 1 }, view, { tile, rects })!.icons!
      const { corners } = iconBatches(icons, surface)[0]!.quads[0]!
      const tip = corners![0]!
      const along = corners!.map(([x, y]) => (axis === 'x' ? x : y) * sign)

      assert.equal((axis === 'x' ? tip[0] : tip[1]) * sign, Math.max(...along))
    }
  })

  test("the target's bars lie behind its arrow", () => {
    const bar = { left: -0.01, right: 0.01, bottom: 0.045, top: 0.053 }
    const { draws, icons } = targetArrow({ position: right, radius: 1, hull: 0.5 }, view, {
      tile,
      rects: { hull: bar, shield: bar },
    })!
    const { x, y } = Matrix4.transformPoint({ x: 0, y: 0, z: 0.05 }, draws![0]!.world)

    near(x, icons![0]!.position.x - 0.05)
    near(y, 0)
  })

  test("a waypoint's isn't turned", () => {
    const icons = waypointArrow(right, view, tile)

    assert.equal(icons.length, 2)
    assert.equal(icons[0]!.angle, undefined)
    assert.deepEqual(waypointArrow({ x: 0, y: 0, z: -10 }, view, tile), [])
  })
})

describe('montage cells', () => {
  test('run across, then down', () => {
    assert.deepEqual(montageCell(5, 64), { u: 0.25, v: 0.25, step: 0.25 })
    assert.deepEqual(montageCell(8, 32), { u: 0, v: 0.125, step: 0.125 })
    assert.deepEqual(montageCell(1, 64, 3), { u: 0.5, v: 0, step: 0.5 })
  })

  test('an icon is cut at the edge, and a turned one is gone', () => {
    const icon = {
      tile: { texture, u: 0, v: 0, step: 0.25 },
      position: { x: -Math.tan((27.216 * Math.PI) / 180), y: 0, z: -1 },
      colour: INTERFACE_CYAN,
      size: 0.1,
    }

    assert.equal(iconBatches([icon], surface)[0]!.quads[0]!.x0, 0)
    assert.equal(iconBatches([{ ...icon, angle: 1 }], surface).length, 0)
  })
})

describe('gauges', () => {
  test('cut their last chip, and an empty one keeps a sliver of none', () => {
    const [power, shield] = gaugeBatches({ power: 0.5, shield: 0, hull: 1 }, surface)

    assert.equal(power!.quads.length, 9)
    assert.equal(power!.quads.at(-1)!.x1, power!.quads.at(-1)!.x0)
    assert.deepEqual([shield!.quads.length, shield!.quads[0]!.x1], [1, shield!.quads[0]!.x0])
  })

  test('numbers', () => {
    assert.deepEqual(
      [0, 0.4, -0.4, 79.9, 1000].map((speed) => speedText(speed)),
      ['0', '1', '-1', '79', undefined],
    )
    assert.equal(speedText(305, { cruising: true }), '300')
    assert.deepEqual(thrustText(0.2), { text: '20%', colour: HUD_RED })
    assert.equal(thrustText(1).text, '100%')

    const words = { countdown: 'CRUISE', charging: 'CHARGING' }
    assert.equal(cruiseText(-1.5, 5, words)!.text, 'CRUISE - 2')
    assert.equal(cruiseText(2.5, 5, words)!.text, 'CHARGING - 50%')
    assert.equal(cruiseText(5, 5, words), undefined)
  })
})

test('steering trails every 0.15 towards the cursor, and not within the dead zone', () => {
  // Half of 200 pixels of 800, on 1024: 128 right.
  const worlds = steerWorlds([512 + 128, 384], surface)

  assert.equal(worlds.length, 3)
  const first = Matrix4.transformPoint(origin, worlds[0]!)
  near(first.x, 0.15 * 0.265)
  near(first.y, 0)
  // The mesh's up turns to point right, at `0.15 / 2 + 0.1`.
  near(Matrix4.transformPoint({ x: 0, y: 1, z: 0 }, worlds[0]!).x - first.x, 0.175)
  assert.equal(steerWorlds([512 + 51, 384], surface).length, 0)
  assert.equal(steerWorlds([1023, 384], surface).length, 6)
})

describe('damage arrows', () => {
  const ship = { centre: origin, orientation: Matrix3.identity, radius: 10 }
  const place = (world: Matrix4) => ({ parts: [{ world }] }) as unknown as SceneModel
  /** Where each showing arrow's mesh, at the bottom of its own space, ends up. */
  const shown = (arrows: DamageArrows) =>
    arrows.models(place).map(({ parts }) => {
      const { x, y } = Matrix4.transformPoint({ x: 0, y: -1, z: 0 }, parts[0]!.world)
      return [Math.round(x), Math.round(y)].map((value) => value || 0)
    })

  test('a hit from each side lights that side', () => {
    for (const [x, y] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const arrows = new DamageArrows()
      arrows.hit({ x: x! * 100, y: y! * 100, z: 0 }, ship)
      assert.deepEqual(shown(arrows), [[x, y]])
    }
  })

  test('ahead lights none, astern all, and they go out', () => {
    const arrows = new DamageArrows()

    arrows.hit({ x: 0, y: 1, z: -500 }, ship)
    assert.equal(shown(arrows).length, 0)
    arrows.hit({ x: 0, y: 1, z: 500 }, ship)
    assert.equal(shown(arrows).length, 4)
    arrows.advance(0.35)
    assert.deepEqual(shown(arrows), [[0, 1]])
    arrows.advance(0.71)
    assert.equal(shown(arrows).length, 0)
  })

  test('at 0.8 at the most', () => {
    const arrows = new DamageArrows()
    arrows.knock({ x: 5, y: 0, z: 0 }, ship)
    assert.deepEqual(arrows.models(place)[0]!.instance!.alpha, Math.fround(204 / 255))
  })
})

test('a spinning cursor turns about its hotspot', () => {
  const { mesh } = cursorDraw(
    {
      texture,
      shape: { x: 64, y: 0, width: 64, height: 64 },
      hotspot: [32, 32],
      position: [500, 300],
      spin: Math.PI / 2,
    },
    surface,
    Matrix4.identity,
    1,
  )
  const floats = new Float32Array(mesh.vertices.buffer)

  // The upper left corner, a quarter turn clockwise on.
  near(floats[0]!, 500 + 32 * 1.28, 1e-3)
  near(floats[1]!, 300 - 32 * 1.28, 1e-3)
})

test('the frame keeps the order: lines, icons, labels, windows, tooltip, their icons and labels, cursor', () => {
  const position = { x: 0, y: 0, z: -1 }
  const icon = { tile: { texture, u: 0, v: 0, step: 0.25 }, position, colour: HUD_WHITE, size: 0.1 }
  const label = { text: 'A', face, position, width: 0.1, colour: HUD_WHITE }
  const frame = collectHudFrame({
    surface,
    text: new TextPainter(fakeRasterizer()),
    flight: [
      undefined,
      { lines: diamondLines({ x: 10, y: 10, radius: 5 }), icons: [icon], labels: [label] },
    ],
    windows: {
      panels: [{ before: 0, batches: gaugeBatches({ power: 1, shield: 1, hull: 1 }, surface) }],
      icons: [icon],
      labels: [label],
    },
    tooltip: { box: { x: 0, y: 0, width: 10, height: 10 } },
    cursor: {
      texture,
      shape: { x: 0, y: 0, width: 64, height: 64 },
      hotspot: [0, 0],
      position: [0, 0],
    },
  })

  assert.deepEqual(
    frame.draws.map(({ materialName }) => materialName),
    ['hud lines', 'tooltip', 'tooltip frame', 'cursor'],
  )
  assert.deepEqual(
    frame.quadLayers!.map(({ before, batches }) => [
      before,
      batches.length,
      batches[0]!.opaque ?? false,
    ]),
    [
      [1, 1, false],
      [1, 1, false],
      [1, 3, true],
      [3, 1, false],
      [3, 1, false],
    ],
  )
  assert.equal(
    frame.draws.every(({ depthFunc }) => depthFunc === 'always'),
    true,
  )
})

describe('the target view', () => {
  const sight: TargetSight = {
    centre: { x: 0, y: 0, z: -100 },
    radius: 10,
    from: { position: origin, orientation: Matrix3.identity },
  }
  const distance = 11 / Math.tan((35 * Math.PI) / 180)

  test("stands an eighth inside its window's box", () => {
    const { x, y, width, height } = targetViewport(surface)
    const middle = 512 - 0.387 * 995.56 - 0.0125 * 1024
    near(x + width / 2, middle, 1.5)
    near(width, 0.75 * 0.22 * 995.56, 2)
    near(y + height / 2, 384 + 0.29 * 995.56, 1.5)
  })

  test("looks the player's way, four times as far off for loot, or down on it", () => {
    const camera = targetCamera(sight)
    near(camera.position.z, -100 + distance)
    near(camera.position.x, 0)
    near(targetCamera({ ...sight, loot: true }).position.z, -100 + 4 * distance, 1e-4)

    const above = targetCamera({ ...sight, above: Matrix3.identity })
    near(above.position.y, distance)
    // Its nose, down -Z, is up.
    const [x, y] = targetViewPixel({ x: 0, y: 0, z: -105 }, above, { width: 100, height: 100 })
    near(x, 50)
    assert.ok(y < 50)
  })

  test("keeps the player's up, from any side", () => {
    const camera = targetCamera({
      ...sight,
      from: { ...sight.from, position: { x: 100, y: 50, z: -100 } },
    })
    const at = (point: Vector3) => targetViewPixel(point, camera, { width: 100, height: 100 })

    near(at(sight.centre)[0], 50, 1e-3)
    near(at(sight.centre)[1], 50, 1e-3)
    assert.ok(at({ x: 0, y: 5, z: -100 })[1] < 50)
    // From its +X side, further away along -Z is to the right.
    assert.ok(at({ x: 0, y: 0, z: -105 })[0] > 50)
  })

  test('colours by damage, dimmed on the hull', () => {
    assert.deepEqual(
      [0.8, 0.6, 0.4].map((health) => damageColour(health)),
      [HUD_CHROME, [0xff, 0x80, 0x40, 0xff], [0xff, 0x40, 0x40, 0xff]],
    )
    assert.deepEqual(targetPartColour({}), [94, 136, 156, 134])
    assert.deepEqual(targetPartColour({ equipment: true }), [0x48, 0x48, 0xe0, 0xff])
    assert.deepEqual(
      targetPartColour({ equipment: 'ready', health: 0.3 }),
      [0xf5, 0xea, 0x52, 0xff],
    )
    const pulse = new InterfacePulse()
    pulse.advance(0.15)
    assert.deepEqual(damageColour(0.1, pulse), [127, 63, 63, 255])
  })

  test('a sphere is fourteen rings and sixteen meridians', () => {
    const { frame, camera } = targetView(
      { sight, sphere: { world: Matrix4.identity, radius: 10 } },
      surface,
    )
    assert.equal(frame.draws[0]!.count, (14 * 16 + 15 * 16) * 2)
    near(camera.fovh, 45, 0.5)
  })

  test("the scanner's cross runs a hardpoint each 0.3 s and trails ten", () => {
    const sweep = new ScanSweep()
    const pixels = [
      [0, 0],
      [30, 60],
      [90, 90],
    ] as const
    const crosses = () => {
      const { mesh, count } = sweep.draw({ width: 100, height: 100 }, Matrix4.identity)!
      const data = new DataView(mesh.vertices.buffer)
      return {
        count: count / 4,
        x: data.getFloat32(0, true),
        alphas: Array.from({ length: count / 4 }, (_, age) => data.getUint8(age * 96 + 15)),
      }
    }

    sweep.advance(0.1, 3, (index) => pixels[index]!)
    assert.deepEqual([crosses().count, crosses().x], [1, 10])
    sweep.advance(0.3, 3, (index) => pixels[index]!)
    assert.deepEqual(crosses(), { count: 2, x: 50, alphas: [128, 64] })
    for (let frame = 0; frame < 20; frame++) sweep.advance(0.01, 3, (index) => pixels[index]!)
    assert.equal(crosses().count, 11)
  })

  test("a sub-target's bracket closes from 128 times its size, and stays", () => {
    const flash = new SubTargetFlash()
    const lines = () => flash.draw([50.2, 50], surface, Matrix4.identity)

    assert.equal(lines().count, 28 * 2)
    flash.reset()
    assert.equal(lines().count, 3 * 28 * 2)
    assert.equal(lines().blendMode, 'screen')
    near(new Float32Array(lines().mesh.vertices.buffer)[0]!, 50 - 16 * 128 * 1.4, 0.01)
    flash.advance(1)
    near(new Float32Array(lines().mesh.vertices.buffer)[0]!, 50 - 16)
  })
})

describe('the comm window', () => {
  const backdrop = { ...texture, name: 'backdrop' }

  test('draws its frame, its speaker and the static, in that order', () => {
    const speaker = [
      { parts: [], mesh: () => undefined, material: () => undefined, texture: () => undefined },
    ]
    const layers = commWindow({ speaker, backdrop, noise: texture, scatter: [0.5, 0] }, surface)

    assert.deepEqual(
      layers.map(({ draws, insets }) => [draws?.[0]?.materialName, insets?.length]),
      [
        ['comm frame', undefined],
        [undefined, 1],
        ['comm static', undefined],
      ],
    )
    const { viewport, frame } = layers[1]!.insets![0]!
    // 0.2 at depth 2.392, within its border's 0.207.
    near(viewport.width, (0.2 * 995.56) / 2.392, 2)
    assert.equal(frame.draws[0]!.materialName, 'comm backdrop')
    assert.equal(commWindow({ speaker: [], backdrop }, surface).length, 1)
  })

  test('goes where its window stands', () => {
    const noise = { ...texture }
    const frame = collectHudFrame({
      surface,
      windows: {
        layers: commWindow({ speaker: [], backdrop, noise }, surface).map((layer) => ({
          before: 0,
          ...layer,
        })),
        panels: [{ before: 0, batches: gaugeBatches({ power: 1, shield: 1, hull: 1 }, surface) }],
      },
    })

    assert.deepEqual(
      frame.draws.map(({ materialName }) => materialName),
      ['comm frame', 'comm static'],
    )
    assert.equal(frame.quadLayers![0]!.before, 2)
  })
})
