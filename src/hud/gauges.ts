/**
 * The player's gauges (`HUD_Core`, `0x4d5410`): rows of chips under the view, and what its numbers say.
 * Pure, no GL.
 */
import type { Viewport } from '#/scene/camera.js'
import type { ScreenQuad } from '#/scene/flare.js'
import type { ByteColour, ScreenQuadBatch } from '#/scene/frame.js'
import { HUD_RED, INTERFACE_CYAN } from '#/scene/interface.js'

const f = Math.fround

export interface HudGauges {
  /** 0 to 1 each. A shield the ship hasn't got is 0. */
  power: number
  shield: number
  hull: number
}

/** What the executable hardcodes, and a mod can patch. */
export interface GaugeLimits {
  /** Each row's top, of 768 lines, and its colour. */
  rows: Readonly<Record<keyof HudGauges, { top: number; colour: ByteColour }>>
}

export const RETAIL_GAUGE_LIMITS: Readonly<GaugeLimits> = {
  rows: {
    power: { top: 735, colour: [0xa7, 0xa1, 0x5e, 0xff] },
    shield: { top: 745, colour: [0x3e, 0x3d, 0xb5, 0xff] },
    hull: { top: 755, colour: [0x78, 0x2a, 0x33, 0xff] },
  },
}

const CHIPS = 16

/** A row's chips, the last cut where the ratio ends. Empty still makes one, with no width. */
const chips = (
  ratio: number,
  top: number,
  [red, green, blue, alpha]: ByteColour,
  { width, height }: Viewport,
): ScreenQuad[] => {
  const step = Math.trunc(width * 0.08544921875 * 0.125)
  const span = step * CHIPS
  const y0 = f(top * (1 / 768) * height)
  const y1 = f(f(height * (1 / 192)) * 2 + y0)
  let x0 = f(Math.trunc(width / 2) - span * 0.5 + step * 0.5)
  const end = f(span * ratio + x0)
  let x1 = Math.min(f(x0 + f(step * 0.8)), end)
  const quads: ScreenQuad[] = []

  for (let chip = 0; chip < CHIPS; chip++) {
    quads.push({
      x0,
      y0,
      x1,
      y1,
      z: 1,
      rhw: 1,
      u0: 0,
      v0: 0,
      u1: 1,
      v1: 1,
      color: ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0,
    })
    x0 = f(x0 + step)
    if (x0 > end) break
    x1 = Math.min(f(x1 + step), end)
  }

  return quads
}

/**
 * The three rows, for a `QuadLayer` over `hud_guagewindow.cmp` and `hud_numberboxes.cmp`. They go by the
 * surface alone, so a frame any wider than 4:3 spreads them past the window that holds them.
 */
export const gaugeBatches = (
  gauges: HudGauges,
  surface: Viewport,
  { rows }: GaugeLimits = RETAIL_GAUGE_LIMITS,
): ScreenQuadBatch[] =>
  (['power', 'shield', 'hull'] as const).map((row) => ({
    quads: chips(gauges[row], rows[row].top, rows[row].colour, surface),
    opaque: true,
  }))

/** The speed box's digits: nothing that moves reads 0, and past 999 the game writes a string (`0x526`). */
export const speedText = (speed: number, { cruising = false } = {}): string | undefined => {
  const shown = cruising && speed > 300 ? 300 : speed
  const moving =
    shown > 1e-5 && shown < 1 ? 1 : shown < -1e-5 && shown > -1 ? -1 : Math.trunc(shown)

  return moving > 999 ? undefined : `${moving}`
}

/** The thruster box's digits and colour, red under a quarter. */
export const thrustText = (ratio: number): { text: string; colour: ByteColour } => {
  const percent = Math.trunc(ratio * 100)
  return { text: `${percent}%`, colour: percent < 25 ? HUD_RED : INTERFACE_CYAN }
}

/**
 * The cruise engine's line (`HUD_CruiseProgress::Draw`, `0x4d5eb0`), or nothing once it's charged:
 * `countdown` and the seconds left before it charges, red, then `charging` and how far.
 */
export const cruiseText = (
  elapsed: number,
  chargeTime: number,
  { countdown, charging }: { countdown: string; charging: string },
): { text: string; colour: ByteColour } | undefined => {
  if (chargeTime === 0) return undefined

  const ratio = f(elapsed / chargeTime)

  if (ratio < 0) return { text: `${countdown} - ${Math.ceil(-elapsed)}`, colour: HUD_RED }
  if (ratio < 1)
    return { text: `${charging} - ${Math.trunc(ratio * 100 + 0.5)}%`, colour: INTERFACE_CYAN }
  return undefined
}
