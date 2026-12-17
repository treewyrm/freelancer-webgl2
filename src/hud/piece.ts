/** What an element of the flight HUD draws, before `collectHudFrame` sorts it into the game's order. */
import type { Vector3 } from '@treewyrm/freelancer/math'
import type { Draw, SceneModel } from '#/scene/frame.js'
import type { TextFace } from '#/text/font.js'
import type { Label } from '#/text/label.js'
import type { HudLine } from './lines.js'
import type { HudIcon } from './montage.js'

export interface HudPiece {
  /** As they come, under every line, icon and label. Models go before draws. */
  models?: SceneModel[]
  draws?: Draw[]
  /** Over those, all of the HUD's together, then every icon, then every label. */
  lines?: HudLine[]
  icons?: HudIcon[]
  labels?: Label[]
}

/** The faces the flight HUD writes in, from `fonts.ini`: `HudSmall`, and `PlayerName` for players. */
export interface HudFaces {
  small: TextFace
  player: TextFace
}

const f = Math.fround
/** `ReticleRangeText`'s box and offset (`0x4e97fb`), which every label over the view is drawn through. */
const BOX = { width: f(0.171), height: f(0.03), across: f(0.003) }

/** A white label centred over a point in interface space. */
export const pointLabel = (text: string, face: TextFace, { x, y, z }: Vector3): Label => ({
  text,
  face,
  position: { x: f(x - BOX.width * 0.5 + BOX.across), y: f(y + BOX.height * 0.5), z },
  width: BOX.width,
  align: 'center',
  colour: [0xff, 0xff, 0xff, 0xff],
})

const NUMBER_GLYPHS = '-.0123456789MK%/'

/**
 * Text as a `NumberString` draws it: its glyphs alone, anything else as the first, a dash. So the game's
 * ranges read `20-M` though it writes `20 M` (`0x5c8c90`; `tractor_loot`'s draw 63).
 */
export const numberText = (text: string): string =>
  [...text].map((glyph) => (NUMBER_GLYPHS.includes(glyph) ? glyph : '-')).join('')
