/**
 * The arrows at the view's edge, towards what's out of it (`DrawOffScreenContact`, `0x4f0900`;
 * `DrawWaypointArrow`, `0x4f0620`). Pure, no GL. See docs/retail/HUD.md.
 */
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { ByteColour } from '#/scene/frame.js'
import {
  HUD_BLUE,
  HUD_RED,
  HUD_VIOLET,
  INTERFACE_AMBER,
  INTERFACE_CYAN,
  HUD_WHITE,
} from '#/scene/interface.js'
import type { HudContact } from './contacts.js'
import type { HudIcon, MontageTile } from './montage.js'
import type { HudPiece } from './piece.js'
import { barDraws, type HudTarget } from './reticle.js'
import {
  contactDistance,
  contactOnScreen,
  edgePoint,
  type HudRect,
  type HudView,
} from './screen.js'

const f = Math.fround
/** Behind every arrow. */
const BACKGROUND = [0x0c, 0x3e, 0x7a] as const

export type ArrowTile =
  | 'CurrentTargetArrow'
  | 'CurrentTargetArrowOutline'
  | 'CurrentTargetArrowHat'
  | 'NSTargetArrow'
  | 'NSTargetHat'
  | 'NSArrowBackground'
  | 'LootArrow'
  | 'LootArrowBackground'
  | 'PlayerArrow'
  | 'PlayerArrowBackground'
  | 'WaypointArrow'
  | 'WaypointArrowBackground'

type Tiles = (name: ArrowTile) => MontageTile | undefined

/** What the executable hardcodes, and a mod can patch. */
export interface ArrowLimits {
  /** How far out an arrow stands, of the way to the view's sides and to its top and bottom. */
  side: number
  end: number
  waypointEdge: number
  /** Sides in interface units, at depth 1.3: the target's, anyone else's, and a waypoint's. */
  targetSize: number
  contactSize: number
  waypointSize: number
  /** Where one starts to fade, by a thousandth a unit. */
  fadeFrom: number
  lootFadeFrom: number
}

export const RETAIL_ARROW_LIMITS: Readonly<ArrowLimits> = {
  side: f(0.89),
  end: f(0.855),
  waypointEdge: f(0.945),
  targetSize: f(0.1),
  contactSize: f(0.05),
  waypointSize: f(0.06),
  fadeFrom: 1500,
  lootFadeFrom: 500,
}

/** An arrow tile points up and to the left, so it takes an eighth of a turn back. */
const turnOf = ({ x, y }: { x: number; y: number }): number => f(Math.atan2(-x, y) - Math.PI / 4)

const withAlpha = ([red, green, blue]: readonly number[], alpha: number): ByteColour => [
  red!,
  green!,
  blue!,
  alpha,
]

/** Icons one over another at a point, those whose tile is missing left out. */
const stack = (
  tile: Tiles,
  shared: Pick<HudIcon, 'position' | 'size' | 'angle'>,
  made: readonly (readonly [ArrowTile, ByteColour])[],
): HudIcon[] =>
  made.flatMap(([name, colour]) => {
    const found = tile(name)
    return found ? [{ tile: found, colour, ...shared }] : []
  })

/**
 * Arrows towards the contacts out of view that have one: the hostile, the watched and other players.
 * Which else to leave out is the host's: planets, docking rings, jump gates and waypoints never have.
 */
export const contactArrows = (
  contacts: readonly HudContact[],
  view: HudView,
  tile: Tiles,
  limits?: Partial<ArrowLimits>,
): HudIcon[] => {
  const { side, end, contactSize, fadeFrom, lootFadeFrom } = { ...RETAIL_ARROW_LIMITS, ...limits }

  return contacts.flatMap((contact) => {
    const { position, radius, hostile, loot, player, watched, speaking } = contact
    if (!hostile && !player && !watched) return []
    if (contactOnScreen(position, radius, view)) return []

    const past = contactDistance(position, view) - (loot ? lootFadeFrom : fadeFrom)
    const alpha = Math.trunc(Math.min(Math.max(1 - Math.max(past, 0) * 0.001, 0), 1) * 255)
    const own = loot ? HUD_WHITE : (contact.colour ?? INTERFACE_CYAN)
    const colour = withAlpha(speaking ? INTERFACE_AMBER : own, alpha)
    const background = withAlpha(BACKGROUND, alpha)
    const { point, direction } = edgePoint(position, view, side, end)
    const kinds = [...(loot ? (['Loot'] as const) : []), ...(player ? (['Player'] as const) : [])]

    return stack(tile, { position: point, size: contactSize, angle: turnOf(direction) }, [
      ...kinds.flatMap((kind) => [
        [`${kind}ArrowBackground`, background] as const,
        [`${kind}Arrow`, colour] as const,
      ]),
      ...(kinds.length
        ? []
        : [['NSArrowBackground', background] as const, ['NSTargetArrow', colour] as const]),
      ...(watched ? [['NSTargetHat', colour] as const] : []),
    ])
  })
}

/** `hud_targethealth.3db` and `hud_targetshields.3db`: `hudRect` of each in `xz`. */
export interface ArrowRects {
  hull: HudRect
  shield: HudRect
}

/**
 * The target's arrow with its bars, or nothing with the target in view: that's `targetReticle`'s. Reset
 * the reticle's `TargetPulse` when this draws, so it opens again on the target's return.
 */
export const targetArrow = (
  target: HudTarget & { player?: boolean },
  view: HudView,
  { tile, rects, limits }: { tile: Tiles; rects: ArrowRects; limits?: Partial<ArrowLimits> },
): HudPiece | undefined => {
  if (contactOnScreen(target.position, target.radius, view)) return undefined

  const { side, end, targetSize } = { ...RETAIL_ARROW_LIMITS, ...limits }
  const { point, direction } = edgePoint(target.position, view, side, end)
  const background = withAlpha(BACKGROUND, 0xff)
  const colour = target.speaking
    ? INTERFACE_AMBER
    : target.waypoint
      ? HUD_VIOLET
      : (target.colour ?? INTERFACE_CYAN)

  if (target.waypoint)
    return {
      icons: stack(tile, { position: point, size: targetSize }, [
        ['WaypointArrowBackground', background],
        ['WaypointArrow', colour],
      ]),
    }

  const icons = stack(tile, { position: point, size: targetSize, angle: turnOf(direction) }, [
    ...(target.watched || target.bestPath ? [['CurrentTargetArrowHat', colour] as const] : []),
    [target.player ? 'PlayerArrow' : 'CurrentTargetArrow', background],
    [target.player ? 'PlayerArrow' : 'CurrentTargetArrowOutline', colour],
  ])
  const draws = barDraws(
    [
      ...(target.hull === undefined
        ? []
        : [{ rect: rects.hull, ratio: target.hull, colour: HUD_RED }]),
      ...(target.shield === undefined
        ? []
        : [{ rect: rects.shield, ratio: target.shield, colour: HUD_BLUE }]),
    ],
    arrowWorld(point, direction),
    'xz',
  )

  return { draws, icons }
}

/**
 * `LookMatrix(x, y, 0)` times a half turn about Z: the mesh's Z runs back from the edge to the view's
 * middle, and its X along the edge.
 */
const arrowWorld = (point: Vector3, direction: { x: number; y: number }): Matrix4 => {
  const length = Math.hypot(direction.x, direction.y) || 1
  const x = direction.x / length
  const y = direction.y / length

  return Matrix4.fromRotationTranslation(
    { x: { x: y, y: 0, z: -x }, y: { x: -x, y: 0, z: -y }, z: { x: 0, y: 1, z: 0 } },
    point,
  )
}

/** The arrow towards a waypoint out of view that isn't the target. Nothing with it in view. */
export const waypointArrow = (
  position: Vector3,
  view: HudView,
  tile: Tiles,
  limits?: Partial<ArrowLimits>,
): HudIcon[] => {
  if (contactOnScreen(position, 1, view)) return []

  const { waypointEdge, waypointSize } = { ...RETAIL_ARROW_LIMITS, ...limits }
  const { point } = edgePoint(position, view, waypointEdge, waypointEdge)

  return stack(tile, { position: point, size: waypointSize }, [
    ['WaypointArrowBackground', withAlpha(BACKGROUND, 0xff)],
    ['WaypointArrow', HUD_VIOLET],
  ])
}
