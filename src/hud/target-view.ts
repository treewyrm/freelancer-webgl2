/**
 * The target window's picture: what's targeted as lines, seen from the player's way and coloured by its
 * damage (`HUD_Target_Base.cpp`, `HUD_Target.cpp`). Pure, no GL. See docs/retail/HUD.md.
 */
import { Matrix3, Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { Camera, Viewport } from '#/scene/camera.js'
import { projectionMatrix, viewMatrix } from '#/scene/camera.js'
import {
  BLACK_BACKGROUND,
  hooksOf,
  partLines,
  type ByteColour,
  type Draw,
  type Frame,
  type FrameInset,
  type PlacedPart,
  type SceneModel,
} from '#/scene/frame.js'
import { batchDraw, pixelSpace, type ImmediateBatch } from '#/scene/immediate.js'
import { HUD_BLUE, HUD_CHROME, INTERFACE_AMBER, type InterfacePulse } from '#/scene/interface.js'
import type { Pixel } from './lines.js'
import { projectInterface } from './screen.js'

const f = Math.fround

/** What the executable hardcodes, and a mod can patch. */
export interface TargetViewLimits {
  /** Its window's middle and half its side, in interface units at depth 1. */
  centre: readonly [x: number, y: number]
  half: number
  /** Half the camera's horizontal field, in degrees. */
  fovh: number
  near: number
  far: number
  /** How much of the target's radius the field takes in. */
  margin: number
}

export const RETAIL_TARGET_VIEW_LIMITS: Readonly<TargetViewLimits> = {
  centre: [f(-0.387), f(-0.29)],
  half: f(0.11),
  fovh: 35,
  near: 3,
  far: 250000,
  margin: f(1.1),
}

/** Where its picture goes, in pixels (`SetupViewCamera`, `0x4e70e0`): its window's box, an eighth in. */
export const targetViewport = (
  surface: Viewport,
  { centre: [x, y], half }: TargetViewLimits = RETAIL_TARGET_VIEW_LIMITS,
): FrameInset['viewport'] => {
  const corner = (across: number, up: number) =>
    projectInterface({ x: x + across * half, y: y + up * half, z: -1 }, surface).map(Math.trunc)
  const [left, top] = corner(-1, 1) as [number, number]
  const [right, bottom] = corner(1, -1) as [number, number]
  const shift = surface.width * f(-0.0125)
  const inset = (right - left) * 0.125
  const first = Math.trunc(Math.trunc(shift + left) + inset)
  const last = Math.trunc(Math.trunc(shift + right) - inset)
  const above = Math.trunc((bottom - top) * 0.125 + top)

  // The bottom comes in by an eighth of its width, as retail has it. Its rectangles hold their last pixel.
  return {
    x: first,
    y: above,
    width: last - first + 1,
    height: Math.trunc(bottom - inset) - above + 1,
  }
}

export interface TargetSight {
  /** The middle of its bounds, in the world. */
  centre: Vector3
  /** Half its bounds' wider side, across or along (`0x4e63b2`). */
  radius: number
  /** Loot stands four times as far off. */
  loot?: boolean
  /** The player's ship: the target is seen from its way, and its own way up. Rows, as a camera's. */
  from: { position: Vector3; orientation: Matrix3 }
  /** Game option 0xc: seen from over it instead, its nose up. Its own orientation. */
  above?: Matrix3
}

const axis = ({ x, y, z }: Matrix3, of: 'x' | 'y' | 'z'): Vector3 => ({
  x: x[of],
  y: y[of],
  z: z[of],
})
const rowsOf = (x: Vector3, y: Vector3, z: Vector3): Matrix3 => ({
  x: { x: x.x, y: y.x, z: z.x },
  y: { x: x.y, y: y.y, z: z.y },
  z: { x: x.z, y: y.z, z: z.z },
})
const scaled = ({ x, y, z }: Vector3, by: number): Vector3 => ({ x: x * by, y: y * by, z: z * by })
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vector3, b: Vector3): Vector3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
const unit = (vector: Vector3): Vector3 => scaled(vector, 1 / Math.sqrt(dot(vector, vector)))

/** `GetDirectionMatrix` (`common.dll` `0x6303c10`): looking from a place at another, up as near as it goes. */
const facing = (from: TargetSight['from'], at: Vector3): Matrix3 => {
  const back = {
    x: from.position.x - at.x,
    y: from.position.y - at.y,
    z: from.position.z - at.z,
  }
  if (!dot(back, back)) return from.orientation

  const z = unit(back)
  const up = axis(from.orientation, 'y')
  // Straight up or down, retail takes another axis: the ship's nose here.
  const reference = Math.abs(dot(up, z)) > 0.9999 ? axis(from.orientation, 'z') : up
  const along = dot(reference, z)
  const y = unit({
    x: reference.x - z.x * along,
    y: reference.y - z.y * along,
    z: reference.z - z.z * along,
  })

  return rowsOf(cross(y, z), y, z)
}

/** The view's camera, which stands where the target fills its field. */
export const targetCamera = (
  { centre, radius, loot = false, from, above }: TargetSight,
  { fovh, near, far, margin }: TargetViewLimits = RETAIL_TARGET_VIEW_LIMITS,
): Camera => {
  const orientation = above
    ? rowsOf(axis(above, 'x'), scaled(axis(above, 'z'), -1), axis(above, 'y'))
    : facing(from, centre)
  const distance = (radius * margin * (loot && !above ? 4 : 1)) / Math.tan((fovh * Math.PI) / 180)
  const back = scaled(axis(orientation, 'z'), distance)

  return {
    position: { x: centre.x + back.x, y: centre.y + back.y, z: centre.z + back.z },
    orientation,
    fovh,
    near,
    far,
  }
}

const byteTimes = (colour: ByteColour, by: number): ByteColour => {
  const [red, green, blue, alpha] = colour.map((byte) => Math.trunc(byte * f(by)))
  return [red!, green!, blue!, alpha!]
}

/**
 * A colour by how much of something is left, 0 to 1 (`HudDamageColorArgb`, `0x45a1a0`): the chrome to
 * three quarters, orange to a half, red to a quarter, then pulsing from black to white.
 */
export const damageColour = (health: number, pulse?: InterfacePulse): ByteColour => {
  const damage = 1 - health

  if (damage < 0.25) return HUD_CHROME
  if (damage < 0.5) return [0xff, 0x80, 0x40, 0xff]
  if (!(damage > 0.75)) return [0xff, 0x40, 0x40, 0xff]

  const level = pulse?.level ?? 1
  const red = Math.trunc(255 * level)
  const rest = Math.trunc(red * level)
  return [red, rest, rest, 0xff]
}

/** A part of the target, as its colour goes. */
export interface TargetPart {
  /** 0 to 1, whole when absent. */
  health?: number
  /** What's mounted on it: blue while whole. A gun the player can fire is `ready` or not, damage aside. */
  equipment?: boolean | 'ready' | 'idle'
  /** The sub-target under the cursor, which pulses. */
  picked?: boolean
}

/** `ColourGroupParts` (`0x4e6cb0`) and `ColourEquipParts` (`0x4e6ec0`). */
export const targetPartColour = (
  { health = 1, equipment = false, picked = false }: TargetPart,
  pulse?: InterfacePulse,
): ByteColour => {
  const own =
    equipment === 'ready'
      ? INTERFACE_AMBER
      : equipment === 'idle'
        ? HUD_CHROME
        : health < 1
          ? damageColour(health, pulse)
          : equipment
            ? HUD_BLUE
            : HUD_CHROME
  // The hull's parts are dimmed, and what's mounted on it isn't.
  const colour = equipment ? own : byteTimes(own, 0.7)

  return picked && pulse ? pulse.from(colour) : colour
}

const SPHERE = 16

/** A planet's or a sun's: rings and meridians of 16 by 16 points (`Win3DDrawWireSphere`, `0x423180`). */
const sphereDraw = (world: Matrix4, radius: number): Draw => {
  const [red, green, blue, alpha] = byteTimes(HUD_CHROME, 0.8)
  const batch: ImmediateBatch = { vertices: [], colors: [], indices: [], count: SPHERE * SPHERE }

  for (let row = 0; row < SPHERE; row++)
    for (let column = 0; column < SPHERE; column++) {
      const phi = (row * Math.PI) / (SPHERE - 1)
      const theta = (column * 2 * Math.PI) / SPHERE
      const ring = Math.sin(phi) * radius

      batch.vertices.push(
        ring * Math.cos(theta),
        Math.cos(phi) * radius,
        ring * Math.sin(theta),
        0,
        0,
      )
      batch.colors.push(blue, green, red, alpha)
      // Neither pole is a ring.
      if (row > 0 && row < SPHERE - 1)
        batch.indices.push(row * SPHERE + column, row * SPHERE + ((column + 1) % SPHERE))
      if (row < SPHERE - 1) batch.indices.push(row * SPHERE + column, (row + 1) * SPHERE + column)
    }

  return batchDraw('target sphere', batch, { world }, 'lines')!
}

export interface TargetViewScene {
  sight: TargetSight
  /**
   * Its parts, at the third level of detail where they have one, with their `wire`, and how each stands.
   * What `stateOf` gives nothing for isn't drawn. Or `sphere` alone.
   */
  model?: Pick<SceneModel, 'parts' | 'mesh'>
  stateOf?: (part: PlacedPart) => TargetPart | undefined
  /** For a planet, a sun or a moon: where it stands and its radius. */
  sphere?: { world: Matrix4; radius: number }
  pulse?: InterfacePulse
  /** The scanner's sweep, while its window is open. */
  sweep?: ScanSweep
  limits?: Partial<TargetViewLimits>
}

/** The view, for a `HudWindows` layer over `hud_target.cmp`. */
export const targetView = (
  { sight, model, stateOf = () => ({}), sphere, pulse, sweep, limits }: TargetViewScene,
  surface: Viewport,
): Omit<FrameInset, 'before'> & { camera: Camera } => {
  const resolved = { ...RETAIL_TARGET_VIEW_LIMITS, ...limits }
  const viewport = targetViewport(surface, resolved)
  const aspect = viewport.width / viewport.height
  const placed = targetCamera(sight, resolved)
  // A sphere's field is 45 degrees either side of its middle, upright.
  const camera = sphere ? { ...placed, fovh: (Math.atan(aspect) * 180) / Math.PI } : placed
  const view = viewMatrix(camera)
  const draws: Draw[] = []

  if (sphere) draws.push(sphereDraw(sphere.world, sphere.radius))
  else
    for (const part of model?.parts ?? []) {
      const state = stateOf(part)
      const draw = state && partLines(part, model!.mesh, targetPartColour(state, pulse))
      if (draw) draws.push(draw)
    }

  const swept = sweep?.draw(viewport, view)
  if (swept) draws.push(swept)

  const frame: Frame = {
    background: BLACK_BACKGROUND,
    hooks: hooksOf(draws),
    view,
    projection: projectionMatrix(camera, aspect),
    ambient: { x: 1, y: 1, z: 1 },
    lights: [],
    draws,
    effects: [],
    unsupported: [],
    unregistered: [],
  }

  return { viewport, frame, camera }
}

/** Where a point in the world is in the view, in its own pixels. Its middle for one behind the camera. */
export const targetViewPixel = (
  point: Vector3,
  camera: Camera,
  { width, height }: Viewport,
): Pixel => {
  const { x, y, z } = Matrix4.transformPoint(point, viewMatrix(camera))
  if (!(camera.near <= -z)) return [width / 2, height / 2]

  const scale = width / 2 / Math.tan((camera.fovh * Math.PI) / 180)
  return [f(width / 2 - (x * scale) / z), f(height / 2 + (y * scale) / z)]
}

const SWEEP_STEP = f(0.3)
const SWEEP_TRAIL = 10

/**
 * The scanner's red cross, running from hardpoint to hardpoint with ten fading behind it
 * (`DrawScanSweep`, `0x4e50d0`). Make another each time the scanner opens.
 */
export class ScanSweep {
  #next = 0
  #seconds = 0
  #from?: Pixel
  #to?: Pixel
  readonly #points: Pixel[] = []

  /** `pixelOf` a hardpoint by its place in the target's list, of `count`: `targetViewPixel`'s. */
  advance(seconds: number, count: number, pixelOf: (index: number) => Pixel): void {
    if (count <= 0) return

    const next = () => {
      const index = this.#next % count
      this.#next = (index + 1) % count
      return pixelOf(index)
    }
    let from = this.#from ?? next()
    let to = this.#to ?? next()

    this.#seconds = f(this.#seconds + seconds)
    while (this.#seconds >= SWEEP_STEP) {
      this.#seconds = f(this.#seconds - SWEEP_STEP)
      from = to
      to = next()
    }
    this.#from = from
    this.#to = to

    const along = this.#seconds / SWEEP_STEP
    this.#points.push([
      Math.floor(from[0] + (to[0] - from[0]) * along + 0.5),
      Math.floor(from[1] + (to[1] - from[1]) * along + 0.5),
    ])
    if (this.#points.length > SWEEP_TRAIL + 1) this.#points.shift()
  }

  draw({ width, height }: Viewport, view: Matrix4): Draw | undefined {
    const step = Math.trunc(128 / this.#points.length)
    const batch: ImmediateBatch = { vertices: [], colors: [], indices: [], count: 0 }

    // The newest first, each older one fainter by as much.
    ;[...this.#points].reverse().forEach(([x, y], age) => {
      for (const [lineX, lineY] of [
        [x, 0],
        [x, height],
        [0, y],
        [width, y],
      ] as const) {
        batch.vertices.push(lineX, lineY, 0, 0, 0)
        batch.colors.push(0, 0, 0xff, 128 - age * step)
        batch.indices.push(batch.count++)
      }
    })

    return batchDraw('scan sweep', batch, pixelSpace({ width, height }, view), 'lines')
  }
}

const FLASH_SECONDS = f(0.6)
const FLASH_SIZE = 16

/** The red bracket that closes on a sub-target as it's chosen, and stays (`FHudSubTargetFlash`, `0x4dfbd0`). */
export class SubTargetFlash {
  #left = 0

  /** On a new sub-target. */
  reset(): void {
    this.#left = FLASH_SECONDS
  }

  advance(seconds: number): void {
    this.#left = Math.max(f(this.#left - seconds), 0)
  }

  /** Over the windows, not in the view: `at` is in the surface's pixels. */
  draw([x, y]: Pixel, surface: Viewport, view: Matrix4): Draw {
    const size = f(2 ** ((7 / FLASH_SECONDS) * this.#left) * FLASH_SIZE)
    const centre = [Math.trunc(x + 0.5), Math.trunc(y + 0.5)] as const
    const batch: ImmediateBatch = { vertices: [], colors: [], indices: [], count: 0 }

    // Closing, two wider and fainter ones are about it.
    if (this.#left > 0) {
      flashBracket(batch, centre, f(size * 1.4), 63)
      flashBracket(batch, centre, f(size * 1.2), 127)
    }
    flashBracket(batch, centre, size, 255)

    return batchDraw(
      'sub-target flash',
      batch,
      { ...pixelSpace(surface, view), blendMode: 'screen' },
      'lines',
    )!
  }
}

/** A square at each corner and an arrowhead in from the middle of each side (`0x4dfca0`). */
const flashBracket = (
  batch: ImmediateBatch,
  [x, y]: readonly [number, number],
  size: number,
  red: number,
) => {
  const square = size * f(0.22727273) * 2
  const tick = size * f(0.27272728)
  const point = size * f(0.36363637) * 2
  const loop = (points: readonly Pixel[]) => {
    points.forEach(([atX, atY], at) => {
      batch.vertices.push(x + atX, y + atY, 0, 0, 0)
      batch.colors.push(0, 0, red, 0xff)
      batch.indices.push(batch.count + at, batch.count + ((at + 1) % points.length))
    })
    batch.count += points.length
  }

  for (const across of [-1, 1])
    for (const down of [-1, 1]) {
      const [outerX, outerY] = [across * size, down * size]
      const [innerX, innerY] = [outerX - across * square, outerY - down * square]
      loop([
        [outerX, outerY],
        [innerX, outerY],
        [innerX, innerY],
        [outerX, innerY],
      ])
    }
  for (const side of [-1, 1]) {
    const [edge, inner] = [side * size, side * (size - point)]
    loop([
      [0, inner],
      [-tick, edge],
      [tick, edge],
    ])
    loop([
      [inner, 0],
      [edge, -tick],
      [edge, tick],
    ])
  }
}
