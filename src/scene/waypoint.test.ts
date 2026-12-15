import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waypointAngle, waypointFade, waypointSize } from './waypoint.js'

const f = Math.fround

test('the marker keeps its size to 2500 from the player, then grows with it to 99', () => {
  assert.deepEqual(
    [0, 2500, 300000].map((distance) => waypointSize(distance)),
    [1, 1, 99],
  )
  assert.equal(waypointSize(10000), f(10000 * f(0.0005)))
})

test('it fades from 100 to 15, where it goes at once', () => {
  assert.deepEqual(
    [14.9, 100].map((distance) => waypointFade(distance)),
    [0, 1],
  )
  assert.equal(waypointFade(50), f(f(0.01) * 50))
})

test('it turns 250 degrees a second, and never wraps', () => {
  assert.equal(waypointAngle(300, 1), 550)
})
