/**
 * The marker over the waypoint the player has targeted: a solar of type `waypoint` (`TypeBits` bit 9),
 * drawn among the rest, through two override materials rather than its own
 * (`FClientSolarGameobj::Slot188`, `0x54831f`).
 */
import { Matrix3, Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { ByteColour, SceneModel } from './frame.js'

const f = Math.fround

/** What the executable hardcodes, and a mod can patch. */
export interface WaypointLimits {
  /** `0x679b80`, whose alpha the fade scales. */
  colour: ByteColour
  /** Its lines', at the fade for an alpha (`0x54845e`). */
  outline: readonly [number, number, number]
  /** Past `growFrom` from the player it grows by `growth` a unit, to `largest` (`0x5483a0`). */
  growFrom: number
  growth: number
  largest: number
  /** Gone nearer the player than `hidden`, whole from `whole`, by `fading` a unit between. */
  hidden: number
  whole: number
  fading: number
  /** Degrees a second. */
  spin: number
}

export const RETAIL_WAYPOINT_LIMITS: Readonly<WaypointLimits> = {
  colour: [0xce, 0x5a, 0xff, 0xff],
  outline: [0xff, 0x80, 0xff],
  growFrom: 2500,
  growth: f(0.0005),
  largest: 99,
  hidden: 15,
  whole: 100,
  fading: f(0.01),
  spin: 250,
}

/** What the marker needs beside its object. The game draws none with the cursor hidden (`0x41dd90`). */
export interface Waypoint {
  /** The player's ship, which it grows and fades by. With none, it stands whole at its own size. */
  player?: Vector3
  /** Game option 0xb, which draws its lines. On when absent. */
  wires?: boolean
  /** Over `RETAIL_WAYPOINT_LIMITS`, for a mod that patches them. */
  limits?: Partial<WaypointLimits>
}

/** Its scale at a distance from the player: 1 up to 2500, then growing with it to 99. */
export const waypointSize = (
  distance: number,
  { growFrom, growth, largest }: WaypointLimits = RETAIL_WAYPOINT_LIMITS,
): number => (distance > growFrom ? f(Math.min(distance * growth, largest)) : 1)

/** Its alpha at a distance from the player, which hides it as they arrive (`0x4f3fdd`). */
export const waypointFade = (
  distance: number,
  { hidden, whole, fading }: WaypointLimits = RETAIL_WAYPOINT_LIMITS,
): number => (distance < hidden ? 0 : distance < whole ? f(fading * distance) : 1)

/** Its spin after `seconds`, in degrees: the sum runs on, as the game keeps it (`0x4f41c0`). */
export const waypointAngle = (
  angle: number,
  seconds: number,
  { spin }: WaypointLimits = RETAIL_WAYPOINT_LIMITS,
): number => f(seconds * spin + angle)

/** Where its model stands, turned about +Y. Place it with no camera: it draws at its top level. */
export const waypointWorld = (position: Vector3, angle: number): Matrix4 =>
  Matrix4.fromRotationTranslation(
    Matrix3.axisAngle({ x: 0, y: 1, z: 0 }, (angle * Math.PI) / 180),
    position,
  )

/**
 * Its two submits: the faces through `ColorizeMaterial` (`0x433f40`), then the lines through
 * `WireMaterial` (`0x434630`), both scaled about its own origin.
 */
export const waypointModels = (
  model: SceneModel,
  position: Vector3,
  { player, wires = true, limits }: Waypoint,
): { faces: SceneModel; lines?: SceneModel } => {
  const resolved = { ...RETAIL_WAYPOINT_LIMITS, ...limits }
  const distance =
    player && Math.hypot(position.x - player.x, position.y - player.y, position.z - player.z)
  const size = distance === undefined ? 1 : waypointSize(distance, resolved)
  const fade = distance === undefined ? 1 : waypointFade(distance, resolved)
  const { x, y, z } = position
  const scaled = [
    Matrix4.translation(position),
    Matrix4.scaling(size),
    Matrix4.translation({ x: -x, y: -y, z: -z }),
  ].reduce((all, next) => Matrix4.multiply(all, next))
  const parts =
    size === 1
      ? model.parts
      : model.parts.map((part) => ({ ...part, world: Matrix4.multiply(scaled, part.world) }))
  const [red, green, blue, alpha] = resolved.colour
  const through = (material: 'colorize' | 'wire', colour: ByteColour): SceneModel => ({
    ...model,
    parts,
    override: { material, colour },
  })

  return {
    faces: through('colorize', [red, green, blue, Math.trunc(alpha * fade)]),
    ...(wires && { lines: through('wire', [...resolved.outline, Math.trunc(fade * 255)]) }),
  }
}
