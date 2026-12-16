import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fade, withFade } from './fade.js'
import { collectInterfaceFrame } from './interface.js'

const white = { x: 1, y: 1, z: 1 }
const frame = collectInterfaceFrame({ aspect: 4 / 3, models: [] })
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} against ${expected}`)

test('it boots covered and uncovers over a second, with no call', () => {
  const fade = new Fade()

  assert.equal(fade.opaque, true)
  for (let at = 0; at < 5; at++) fade.step(0.1)
  near(fade.level, 0.5)
  for (let at = 0; at < 6; at++) fade.step(0.1)
  assert.deepEqual([fade.level, fade.animating], [0, false])
})

test('the first step of a fade moves nothing, and no step moves more than a tenth of a second', () => {
  const fade = new Fade()

  fade.out()
  fade.step(5)
  assert.equal(fade.level, 0)
  fade.step(5)
  near(fade.level, 0.1)
})

test('a cut lands at once and stays', () => {
  const fade = new Fade()

  fade.out({ colour: white, seconds: 0.4 })
  fade.cut(1)
  fade.step(0.1)
  fade.step(0.1)
  assert.deepEqual([fade.level, fade.target, fade.duration], [1, 1, 1])
  assert.deepEqual(fade.colour, { x: 0, y: 0, z: 0 })
})

test('aim keeps the colour and the level, at its own speed', () => {
  const fade = new Fade()

  fade.out({ colour: white, seconds: 0.4 })
  fade.step(0)
  fade.step(0.1)
  near(fade.level, 0.25)
  fade.aim(1, 5)
  fade.step(0.1)
  near(fade.level, 0.25)
  fade.step(0.1)
  near(fade.level, 0.75)
  assert.equal(fade.colour, white)
})

test("a tint's seconds not above 0 keep the last fade's only when it starts from where it is", () => {
  const fade = new Fade()

  fade.out({ colour: white, seconds: 0.5 })
  fade.in(false, { colour: white, seconds: 0 })
  assert.deepEqual([fade.level, fade.duration, fade.speed], [0, 0.5, 2])
  fade.in(true, { colour: white, seconds: 0 })
  assert.deepEqual([fade.level, fade.duration], [1, 1])
})

test('covered from 0.999, not 1', () => {
  const fade = new Fade()

  fade.cut(0.998)
  assert.equal(fade.opaque, false)
  fade.cut(0.9995)
  assert.equal(fade.opaque, true)
})

test('the limits are defaults', () => {
  const fade = new Fade({ duration: 2, colour: white })

  fade.out()
  assert.deepEqual([fade.speed, fade.colour], [0.5, white])
})

test('a clear fade leaves the frame alone; otherwise its sheet blends until covered', () => {
  const fade = new Fade()

  fade.cut(0)
  assert.equal(withFade(frame, fade), frame)
  fade.cut(0.5)

  const { fade: half } = withFade(frame, fade)

  assert.deepEqual([...half!.mesh.vertices.slice(12, 16)], [0, 0, 0, 127])
  assert.deepEqual([half!.blend, half!.depthFunc, half!.depthWrite], [true, 'always', false])
  fade.cut(1)
  assert.equal(withFade(frame, fade).fade!.blend, false)
})
