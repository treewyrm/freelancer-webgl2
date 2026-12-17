/** The target's reticle: corners, bars and labels (`DrawOnScreenTarget`, `0x4ef030`). Pure, no GL. */
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { ByteColour, Draw } from '#/scene/frame.js'
import { batchDraw } from '#/scene/immediate.js'
import {
  HUD_BLUE,
  HUD_RED,
  HUD_VIOLET,
  INTERFACE_AMBER,
  INTERFACE_CYAN,
} from '#/scene/interface.js'
import { LOOP_INDICES, quadBatch } from './lines.js'
import type { HudIcon, MontageTile } from './montage.js'
import { numberText, pointLabel, type HudFaces, type HudPiece } from './piece.js'
import {
  contactDistance,
  contactOnScreen,
  interfacePoint,
  type ContactLimits,
  type HudRect,
  type HudView,
} from './screen.js'

const f = Math.fround

export interface HudTarget {
  /** Its centre of mass, in the world. */
  position: Vector3
  radius: number
  /** Cyan when absent. A ship's or a solar's is `attitudeColour`, loot's white, a missile's red. */
  colour?: ByteColour
  /** A waypoint itself, or whatever the player's waypoint stands on: violet, with a mark of its own. */
  waypoint?: boolean
  /** Next on the best path: violet, with a hat. */
  bestPath?: boolean
  /** On the watch list, which wears a hat. */
  watched?: boolean
  speaking?: boolean
  /** 0 to 1. Absent for what has no hull to show: planets, suns and solars nothing can destroy. */
  hull?: number
  /** 0 to 1. Absent with no shield up, and then no bar is drawn. */
  shield?: number
  /** Over the reticle. `playerOwned` writes it in the players' face. */
  name?: string
  playerOwned?: boolean
  /** Over the name, or a waypoint's only words. */
  caption?: string
  /** A ship's toughness, at the lower right. */
  rating?: number
}

/** `hud_reticle.3db`, `hud_reticle_health.3db` and `hud_reticle_shields.3db`: meshes used as measures. */
export interface ReticleRects {
  reticle: HudRect
  hull: HudRect
  shield: HudRect
}

/** What the executable hardcodes, and a mod can patch. In interface units at depth 1. */
export interface ReticleLimits {
  /** Seconds a new target's reticle opens over. */
  opening: number
  corner: readonly [x: number, y: number]
  cornerSize: number
  hat: number
  hatSize: number
  waypointSize: number
}

export const RETAIL_RETICLE_LIMITS: Readonly<ReticleLimits> = {
  opening: f(0.3),
  corner: [f(0.08), f(0.05)],
  cornerSize: f(0.04),
  hat: f(0.091),
  hatSize: f(0.04),
  waypointSize: f(0.25),
}

export type ReticleTile = 'CurrentTargetCorner' | 'CurrentTargetHat' | 'WaypointTarget'

/** The reticle's opening on a new target. `reset` it whenever the target changes or leaves the view. */
export class TargetPulse {
  #seconds = 0

  constructor(readonly opening: number = RETAIL_RETICLE_LIMITS.opening) {}

  reset(): void {
    this.#seconds = 0
  }

  /** Each frame the target's in view, before its reticle is drawn. */
  advance(seconds: number): void {
    if (this.#seconds < this.opening) this.#seconds = f(this.#seconds + seconds)
  }

  /** How far it has opened, 0 to 1. */
  get open(): number {
    return Math.min(this.#seconds / this.opening, 1)
  }
}

/** A distance as the HUD writes it: to the surface, in metres to 2000, then in tenths of a kilometre. */
export const rangeText = (distance: number, radius = 0): string => {
  const whole = Math.trunc(distance)
  const range = radius > 0 ? Math.max(Math.trunc(whole - radius), 0) : whole

  return numberText(
    range <= 2000
      ? `${range} M`
      : `${Math.trunc(range / 1000)}.${Math.trunc((range % 1000) / 100)} K`,
  )
}

const dimmed = ([red, green, blue, alpha]: ByteColour): ByteColour => [
  Math.trunc((red * 3) / 4),
  Math.trunc((green * 3) / 4),
  Math.trunc((blue * 3) / 4),
  alpha,
]

/**
 * Bars over a mesh's extent: black under all of them, each filled as far as its ratio, then a frame one
 * pixel wide. `plane` is the one they lie in under `world`.
 */
export const barDraws = (
  bars: readonly { rect: HudRect; ratio: number; colour: ByteColour }[],
  world: Matrix4,
  plane: 'xy' | 'xz' = 'xy',
): Draw[] => {
  const corners = ({ left, bottom, right, top }: HudRect, ratio = 1) => {
    const end = ratio === 1 ? right : f(ratio * f(right - left) + left)
    return [
      [left, bottom],
      [end, bottom],
      [end, top],
      [left, top],
    ].map(([x, up]): [number, number, number] => (plane === 'xy' ? [x!, up!, 0] : [x!, 0, up!]))
  }
  const fills = [
    ...bars.map(({ rect }) => quadBatch(corners(rect), [0, 0, 0, 0xff])),
    ...bars
      .filter(({ ratio }) => ratio > 0)
      .map(({ rect, ratio, colour }) => quadBatch(corners(rect, ratio), colour)),
  ]
  const filled = {
    count: fills.length * 4,
    vertices: fills.flatMap(({ vertices }) => vertices),
    colors: fills.flatMap(({ colors }) => colors),
    indices: fills.flatMap(({ indices }, at) => indices.map((index) => index + at * 4)),
  }
  const frames = bars.map(({ rect, colour }) =>
    batchDraw(
      'hud bar frame',
      { ...quadBatch(corners(rect), dimmed(colour)), indices: [...LOOP_INDICES] },
      { world },
      'lines',
    ),
  )

  return [batchDraw('hud bars', filled, { world }), ...frames].filter((draw) => draw !== undefined)
}

export interface ReticleOptions {
  tile: (name: ReticleTile) => MontageTile | undefined
  rects: ReticleRects
  faces: HudFaces
  /** Open when absent. */
  pulse?: TargetPulse
  limits?: Partial<ReticleLimits>
  contactLimits?: ContactLimits
}

/** The target's reticle, or nothing with it out of view: that's `targetArrow`'s. */
export const targetReticle = (
  target: HudTarget,
  view: HudView,
  { tile, rects, faces, pulse, limits, contactLimits }: ReticleOptions,
): HudPiece | undefined => {
  const at = contactOnScreen(target.position, target.radius, view, contactLimits)
  if (!at) return undefined

  const { corner, cornerSize, hat, hatSize, waypointSize } = { ...RETAIL_RETICLE_LIMITS, ...limits }
  const { waypoint = false, bestPath = false, watched = false } = target
  const open = pulse?.open ?? 1
  const point = interfacePoint(at.x, at.y, view.surface)
  let scale = f(1 - (1 - at.radius / 100) * 0.25)

  if (open < 1 && scale > 0.25) scale = f((scale - 0.25) * open + 0.25)

  const colour = target.speaking
    ? INTERFACE_AMBER
    : waypoint || bestPath
      ? HUD_VIOLET
      : (target.colour ?? INTERFACE_CYAN)
  const from = (x: number, y: number): Vector3 => ({
    x: f(point.x + x),
    y: f(point.y + y),
    z: point.z,
  })
  const icons: HudIcon[] = []
  const icon = (name: ReticleTile, made: Omit<HudIcon, 'tile'>) => {
    const found = tile(name)
    if (found) icons.push({ tile: found, ...made })
  }

  if (waypoint) {
    // Fainter towards the middle of the view, where it would be in the way.
    const away = Math.min(
      Math.max(((point.y ** 2 + point.x ** 2) * 4 - f(0.01)) * f(3.44828), 0),
      1,
    )
    const [red, green, blue] = colour
    const alpha = Math.trunc((1 - away) * 150 + away * 255)

    icon('WaypointTarget', {
      position: point,
      colour: [red, green, blue, alpha],
      size: f(scale * waypointSize),
    })
  } else {
    const x = f(corner[0] * open)
    const y = f(corner[1] * open)
    const size = f(scale * cornerSize)

    icon('CurrentTargetCorner', { position: from(x, y), colour, size, mirror: 'across' })
    icon('CurrentTargetCorner', { position: from(-x, -y), colour, size, mirror: 'down' })
    icon('CurrentTargetCorner', { position: from(-x, y), colour, size })
    icon('CurrentTargetCorner', { position: from(x, -y), colour, size, mirror: 'both' })

    if (watched || bestPath) {
      const across = f(hat * open)

      icon('CurrentTargetHat', { position: from(-across, 0), colour, size: hatSize })
      icon('CurrentTargetHat', {
        position: from(across, 0),
        colour,
        size: hatSize,
        mirror: 'across',
      })
    }
  }

  const bars = [
    ...(target.hull === undefined
      ? []
      : [{ rect: rects.hull, ratio: target.hull, colour: HUD_RED }]),
    ...(target.shield === undefined
      ? []
      : [{ rect: rects.shield, ratio: target.shield, colour: HUD_BLUE }]),
  ]
  const draws = barDraws(
    bars,
    Matrix4.multiply(
      Matrix4.translation(waypoint ? from(f(0.003), -f(0.04)) : point),
      Matrix4.scaling(scale),
    ),
  )

  const height = f(rects.reticle.top - rects.reticle.bottom)
  const width = f(rects.reticle.right - rects.reticle.left)
  const distance = contactDistance(target.position, view)
  const label = (text: string, up: number, across = 0, raised = 0, face = faces.small) =>
    pointLabel(text, face, from(across * width * scale, up * height * scale + raised))
  const labels = []

  // A waypoint of its own, in open space, has nothing else to say.
  if (waypoint && target.name === undefined) {
    labels.push(label(rangeText(distance), 0.4))
    if (target.caption) labels.push(label(target.caption, 0.8))
  } else {
    labels.push(label(rangeText(distance, target.radius), 0.4))
    if (target.name)
      labels.push(
        label(
          target.name,
          0.55,
          0,
          waypoint ? f(0.03) : 0,
          target.playerOwned ? faces.player : faces.small,
        ),
      )
    if (bestPath && target.caption) labels.push(label(target.caption, waypoint ? 1 : 0.7))
    if (target.rating !== undefined && target.rating >= 0 && target.rating < 10000)
      labels.push(label(`${Math.trunc(target.rating)}`, 0.34, 0.37))
  }

  return { draws, icons, labels }
}
