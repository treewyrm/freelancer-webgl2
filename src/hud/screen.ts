/**
 * The flight HUD's ways between the world, the surface's pixels and interface space. Pixels are D3D's,
 * Y down. See docs/retail/HUD.md.
 */
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { Camera, Viewport } from '#/scene/camera.js'
import { viewMatrix } from '#/scene/camera.js'
import { INTERFACE_CAMERA } from '#/scene/interface.js'

const f = Math.fround
const RADIANS = Math.PI / 180

/** What the HUD is drawn over. */
export interface HudView {
  /** The flight's camera, which sees the whole surface. */
  camera: Camera
  surface: Viewport
  /** The player's ship, which distances are from. */
  player: Vector3
}

/** A camera's middle on a surface, and its pixels to a unit at depth 1. */
const lensOf = (fovh: number, { width, height }: Viewport) => {
  const tangent = Math.tan(fovh * RADIANS)
  const centre = { x: f(width * 0.5), y: f(height * 0.5) }

  return {
    centre,
    scale: { x: f(centre.x / tangent), y: f(centre.y / f(tangent / f(width / height))) },
  }
}

/** Win3D's camera on a surface. */
export const interfaceLens = (surface: Viewport) => lensOf(INTERFACE_CAMERA.fovh, surface)

/** A pixel in interface space, at depth 1 (`ReticleLabelPoint`, in `0x4ee260`). */
export const interfacePoint = (x: number, y: number, surface: Viewport): Vector3 => {
  const { centre, scale } = interfaceLens(surface)

  return { x: f((x - centre.x) / scale.x), y: f((centre.y - y) / scale.y), z: -1 }
}

/** A point in interface space, in pixels. It has to lie before the camera. */
export const projectInterface = ({ x, y, z }: Vector3, surface: Viewport): [number, number] => {
  const { centre, scale } = interfaceLens(surface)
  return [f(centre.x - (x * scale.x) / z), f(centre.y + (y * scale.y) / z)]
}

/** What the executable hardcodes of a contact's size on screen (`0x4ecfd0`), and a mod can patch. */
export interface ContactLimits {
  /** A bracket's half side in pixels, at its least and most. */
  smallest: number
  largest: number
}

export const RETAIL_CONTACT_LIMITS: Readonly<ContactLimits> = { smallest: 10, largest: 100 }

export interface ScreenContact {
  x: number
  y: number
  /** Half its bracket's side, in pixels. */
  radius: number
}

/** How far a contact's centre is from the player. */
export const contactDistance = ({ x, y, z }: Vector3, { player }: HudView): number =>
  f(Math.sqrt((player.x - x) ** 2 + (player.z - z) ** 2 + (player.y - y) ** 2))

/**
 * Where a contact's centre is on the surface, and how big its bracket (`ProjectContact`, `0x4ecfd0`):
 * sized by its distance from the player, not the camera. Nothing when it's off the surface.
 */
export const contactOnScreen = (
  position: Vector3,
  radius: number,
  view: HudView,
  { smallest, largest }: ContactLimits = RETAIL_CONTACT_LIMITS,
): ScreenContact | undefined => {
  const { camera, surface } = view
  const local = Matrix4.transformPoint(position, viewMatrix(camera))
  if (!(camera.near <= -local.z)) return undefined

  const { centre, scale } = lensOf(camera.fovh, surface)
  const x = f(centre.x - (local.x * scale.x) / local.z)
  const y = f(centre.y + (local.y * scale.y) / local.z)
  if (x < 0 || y < 0 || x > surface.width - 1 || y > surface.height - 1) return undefined

  const ratio = (contactDistance(position, view) / radius) * 10
  const size = (ratio < 100 ? 10 * ratio + 2000 : 3000) / ratio

  return { x, y, radius: f(Math.min(Math.max(size, smallest), largest)) }
}

/**
 * Where the way to something out of view leaves the interface's, at depth 1.3 and `side` or `end` of
 * the way to the left and right, or the top and bottom (`0x4f0900`, `0x4f0620`).
 */
export const edgePoint = (
  position: Vector3,
  { camera, surface }: Pick<HudView, 'camera' | 'surface'>,
  side: number,
  end: number,
): { point: Vector3; direction: { x: number; y: number } } => {
  const { x, y } = Matrix4.transformPoint(position, viewMatrix(camera))
  const aspect = surface.width / surface.height
  const tangent = Math.tan(INTERFACE_CAMERA.fovh * RADIANS)

  if (Math.abs(y) * aspect < Math.abs(x)) {
    const edge = tangent * EDGE_DEPTH * side * (x > 0 ? 1 : -1)
    return { point: { x: f(edge), y: f((y / x) * edge), z: -EDGE_DEPTH }, direction: { x, y } }
  }

  const edge = (tangent / aspect) * EDGE_DEPTH * end * (y > 0 ? 1 : -1)
  // Dead behind, `0 / 0` in retail too, which draws nowhere; the top's middle here.
  return {
    point: { x: y === 0 ? 0 : f((x / y) * edge), y: f(edge), z: -EDGE_DEPTH },
    direction: { x, y },
  }
}

const EDGE_DEPTH = 1.3

/** A flat mesh's extent in its own plane: a `VMeshRef`'s bounding box, less the axis it lies across. */
export interface HudRect {
  left: number
  bottom: number
  right: number
  top: number
}

/** A mesh's extent as the HUD measures it (`ClientMeshQueryAabb`). An edge arrow's bars lie in `xz`. */
export const hudRect = (
  { min, max }: { min: Vector3; max: Vector3 },
  plane: 'xy' | 'xz' = 'xy',
): HudRect => {
  const up = plane === 'xy' ? 'y' : 'z'
  return { left: min.x, right: max.x, bottom: min[up], top: max[up] }
}
