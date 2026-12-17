/** The trail of arrows from the view's middle to the cursor in mouse flight (`HUD_Steer::Render`, `0x4c8680`). */
import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
import type { Viewport } from '#/scene/camera.js'
import type { SceneModel } from '#/scene/frame.js'
import { HUD_CHROME, tintOf } from '#/scene/interface.js'

const f = Math.fround
const STEP = f(0.15)

/** `hud.ini`'s `[Steer]`, both in pixels of an 800-wide surface. */
export interface SteerLimits {
  /** Nearer the middle than this, nothing steers and nothing draws. */
  radius: number
  /** As far as the cursor counts. */
  range: number
}

/** What the executable starts from (`0x4c84a0`), which `hud.ini` may write over. */
export const RETAIL_STEER_LIMITS: Readonly<SteerLimits> = { radius: 40, range: 200 }

/** Where each arrow stands: every 0.15 of the way, growing as they go. `cursor` is in D3D's pixels. */
export const steerWorlds = (
  [cursorX, cursorY]: readonly [x: number, y: number],
  { width, height }: Viewport,
  { radius, range }: SteerLimits = RETAIL_STEER_LIMITS,
): Matrix4[] => {
  const x = cursorX - Math.trunc(width / 2)
  const y = Math.trunc(height / 2) - cursorY
  const reach = f(range * width * f(0.00125))
  const length = Math.min(f(Math.hypot(x, y) / reach), 1)
  if (length <= f(radius / range)) return []

  const turn = Matrix3.axisAngle({ x: 0, y: 0, z: 1 }, Math.atan2(-x, y))
  const worlds: Matrix4[] = []

  for (let at = STEP; at < length; at = f(at + STEP)) {
    const away = f(at * f(0.265)) / Math.hypot(x, y)

    worlds.push(
      Matrix4.multiply(
        Matrix4.fromRotationTranslation(turn, { x: x * away, y: y * away, z: -1 }),
        Matrix4.scaling(f(at * 0.5 + f(0.1))),
      ),
    )
  }

  return worlds
}

/**
 * The trail, for a `HudPiece`'s `models`. `place` stands `hud_steeringarrow.3db` at a world matrix. The
 * game draws it in mouse flight alone, and not in a trade lane, the turret's view or the one behind.
 */
export const steerModels = (
  place: (world: Matrix4) => SceneModel,
  cursor: readonly [x: number, y: number],
  surface: Viewport,
  limits?: SteerLimits,
): SceneModel[] =>
  steerWorlds(cursor, surface, limits).map((world) => ({
    ...place(world),
    instance: tintOf(HUD_CHROME),
  }))
