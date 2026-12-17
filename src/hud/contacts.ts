/**
 * What marks a contact over the flight's view (`hud_targetable_objects.cpp`): its bracket, the cross
 * where to fire at it, a waypoint's diamond. Pure, no GL. See docs/retail/HUD.md.
 */
import type { Vector3 } from '@treewyrm/freelancer/math'
import type { Viewport } from '#/scene/camera.js'
import type { ByteColour } from '#/scene/frame.js'
import {
  HUD_GREEN,
  HUD_RED,
  HUD_VIOLET,
  HUD_WHITE,
  INTERFACE_AMBER,
  INTERFACE_CYAN,
  type InterfacePulse,
} from '#/scene/interface.js'
import type { HudLine, Pixel } from './lines.js'
import {
  contactDistance,
  contactOnScreen,
  type HudView,
  RETAIL_CONTACT_LIMITS,
  type ContactLimits,
  type ScreenContact,
} from './screen.js'

const f = Math.fround

/** A contact's colour by its attitude to the player, -1 to 1 (`NnReputationColorArgb`, `0x45a650`). */
export const attitudeColour = (attitude: number): ByteColour =>
  attitude <= f(-0.6) ? HUD_RED : attitude >= f(0.6) ? HUD_GREEN : HUD_WHITE

/** Whether a contact is hostile, which its bracket's shape says. */
export const isHostile = (attitude: number): boolean => attitude <= f(-0.6)

export interface HudContact {
  /** Its centre of mass, in the world. */
  position: Vector3
  /** Its radius in the world, which its bracket's size goes by. */
  radius: number
  /** Cyan when absent. A ship's or a solar's is `attitudeColour`; loot's is white whatever this says. */
  colour?: ByteColour
  hostile?: boolean
  loot?: boolean
  /** A player's ship. */
  player?: boolean
  /** On the watch list: the mission's own. */
  watched?: boolean
  /** The one the comm window is hearing, which turns amber. */
  speaking?: boolean
  /** Under the cursor: whole, and pulsing. */
  hovered?: boolean
}

/** One end of a bracket's arm: from a corner, a fraction of the way to another. */
const cut = ([x, y]: Pixel, towards: Pixel, fraction: number): Pixel => [
  f(x + f(towards[0] - x) * fraction),
  f(y + f(towards[1] - y) * fraction),
]

/** A bracket's lines (`DrawContactBracket`, `0x4eada0`). */
export const bracketLines = (
  { x, y, radius }: ScreenContact,
  colour: ByteColour,
  { hostile = false, player = false, watched = false }: Partial<HudContact> = {},
): HudLine[] => {
  if (radius === 0) return []

  const left = f(x - radius)
  const right = f(x + radius)
  const top = f(y - radius)
  const bottom = f(y + radius)
  // An arm is a fifth of a side at 10 pixels, down to a twentieth at 100.
  const arm = f(0.2 - ((radius - 10) * 0.15) / 90)
  const lines: HudLine[] = []
  const line = (from: Pixel, to: Pixel, of = colour) => lines.push({ from, to, colour: of })

  const topLeft: Pixel = [left, top]
  const topRight: Pixel = [right, top]
  const bottomLeft: Pixel = [left, bottom]
  const bottomRight: Pixel = [right, bottom]

  // Each corner with its neighbours, in the order drawn.
  const corners = [
    [topLeft, topRight, bottomLeft],
    [bottomRight, bottomLeft, topRight],
    [topRight, topLeft, bottomRight],
    [bottomLeft, topLeft, bottomRight],
  ] as const

  for (const [corner, first, second] of corners) {
    const from = cut(corner, first, arm)
    const to = cut(corner, second, arm)

    // A hostile's corners are cut across.
    if (hostile) line(from, to)
    else {
      line(from, corner)
      line(corner, to)
    }
  }

  if (hostile && watched)
    for (const [upper, lower] of [
      [topLeft, bottomLeft],
      [topRight, bottomRight],
    ] as const) {
      const [endX, endY] = cut(lower, upper, arm)
      line(cut(upper, lower, arm), [endX, f(endY + 1)])
    }

  if (player || watched) {
    // A mark on either side, pointing in: a player's blunt, a watched object's to a point.
    const half = f(arm * radius)
    const reach = f(half + half)
    const slant = player ? f(reach * 0.25) : half
    const marked: ByteColour = player && watched ? [0, 0, 0xff, colour[3]] : colour

    for (const [side, way] of [
      [left, 1],
      [right, -1],
    ] as const) {
      const above: Pixel = [side, f(y - half)]
      const below: Pixel = [side, f(y + half)]

      line(above, below, marked)
      line(above, [f(side + way * reach), f(above[1] + slant)], marked)
      line(below, [f(side + way * reach), f(below[1] - slant)], marked)
    }
  }

  return lines
}

/**
 * A contact's colour where it stands (`DrawContactMarkers`, `0x4ebf70`): whole to 625 from the player,
 * gone by 3125, and loot's at half that.
 */
export const contactColour = (
  { colour = INTERFACE_CYAN, loot = false, speaking = false, hovered = false }: HudContact,
  distance: number,
  pulse?: InterfacePulse,
): ByteColour => {
  const own = loot ? HUD_WHITE : colour
  if (hovered) return pulse ? pulse.from(own) : own

  const [red, green, blue, alpha] = speaking ? INTERFACE_AMBER : own
  const fade = (1.25 - distance * f(0.0004)) * (loot ? 0.5 : 1)

  return [red, green, blue, Math.trunc(alpha * Math.min(Math.max(fade, 0), 1))]
}

/**
 * The brackets of everything on the surface but the target, in the order given. Which contacts have
 * one is the host's: ships, loot and whatever is watched, not planets or stations.
 */
export const contactLines = (
  contacts: readonly HudContact[],
  view: HudView,
  {
    pulse,
    limits = RETAIL_CONTACT_LIMITS,
  }: { pulse?: InterfacePulse; limits?: ContactLimits } = {},
): HudLine[] =>
  contacts.flatMap((contact) => {
    const at = contactOnScreen(contact.position, contact.radius, view, limits)
    if (!at) return []

    const distance = contactDistance(contact.position, view)
    return bracketLines(at, contactColour(contact, distance, pulse), contact)
  })

/** A waypoint that isn't the target: a diamond on the middles of its bracket's sides (`0x4ebde0`). */
export const diamondLines = (
  { x, y, radius }: ScreenContact,
  colour: ByteColour = HUD_VIOLET,
): HudLine[] => {
  const bottom: Pixel = [x, f(y + radius)]
  const right: Pixel = [f(x + radius), y]
  const top: Pixel = [x, f(y - radius)]
  const left: Pixel = [f(x - radius), y]

  return (
    [
      [bottom, right],
      [right, top],
      [top, left],
      [left, bottom],
    ] as const
  ).map(([from, to]) => ({ from, to, colour }))
}

/**
 * The cross where to fire to hit something moving (`DrawLeadMarkers`, `0x4f2070`), given where that is
 * in pixels: 6 of a 640-wide surface's either way for the target, 2 for anything else.
 */
export const leadLines = (
  [x, y]: Pixel,
  surface: Viewport,
  target = false,
  colour: ByteColour = HUD_RED,
): HudLine[] => {
  const size = f(surface.width * f(0.0015625) * (target ? 6 : 2))

  return [
    { from: [f(x - size), y], to: [f(x + size), y], colour },
    { from: [x, f(y - size)], to: [x, f(y + size)], colour },
  ]
}
