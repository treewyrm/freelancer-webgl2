/**
 * The flight HUD's frame, in the game's order (`space_state.cpp`, `0x54b0df` to `0x54b123`, then
 * `Win3DDrawAll`, `0x59e300`; `tractor_loot`'s draws 58 to 122). Pure, no GL. See docs/retail/HUD.md.
 */
import type {
  Draw,
  Frame,
  FrameInset,
  QuadLayer,
  SceneModel,
  ScreenQuadBatch,
} from '#/scene/frame.js'
import { hooksOf } from '#/scene/frame.js'
import type { Viewport } from '#/scene/camera.js'
import { collectInterfaceFrame, type InterfaceScene } from '#/scene/interface.js'
import type { Label, TextPainter } from '#/text/label.js'
import { cursorDraw, type HudCursor } from './cursor.js'
import { linesDraw } from './lines.js'
import { iconBatches, type HudIcon } from './montage.js'
import type { HudPiece } from './piece.js'
import { tooltipDraws } from './tooltip.js'

/** A window's own drawing where it stands: insets, then draws. Several at one index go in turn. */
export interface HudLayer {
  /** Index of the model it goes in front of, so the length of `models` is after the last. */
  before: number
  insets?: readonly Omit<FrameInset, 'before'>[]
  draws?: readonly Draw[]
}

/** What stands in the HUD's windows: an `InterfaceScene`, with the icons of its buttons. */
export interface HudWindows {
  /** In draw order, each placed in interface space, its tint in `instance`. */
  models?: SceneModel[]
  /** Quads where their control stands: the gauges' rows, and rich text. */
  panels?: readonly QuadLayer[]
  /** The target view and the comm window, each where its own window stands, under any panel there. */
  layers?: readonly HudLayer[]
  /** Over every model: the game queues them all and draws them once. */
  icons?: readonly HudIcon[]
  /** Over every icon. */
  labels?: readonly Label[]
}

/** A tooltip, its box over the windows' models and under their icons. */
export interface HudTooltip {
  /** Its text's box, in pixels. */
  box: Parameters<typeof tooltipDraws>[0]
  fill?: Parameters<typeof tooltipDraws>[3]
}

export interface HudScene {
  /** The whole surface, in pixels, which the HUD spans. */
  surface: Viewport
  /** What draws over the flight's view, under every window, in the order the elements are walked. */
  flight?: readonly (HudPiece | undefined)[]
  windows?: HudWindows
  tooltip?: HudTooltip
  cursor?: HudCursor
  /** Paints the labels. Without one, none are drawn. */
  text?: TextPainter
  /** Seconds, for material UV animation and a spinning cursor. 0 when absent. */
  time?: number
  limits?: InterfaceScene['limits']
}

/**
 * The HUD over a flight's frame: render it with `over`, after that one. Lay the screen's fade over this
 * one, which the game draws past even the cursor.
 */
export const collectHudFrame = ({
  surface,
  flight = [],
  windows = {},
  tooltip,
  cursor,
  text,
  time = 0,
  limits,
}: HudScene): Frame => {
  const aspect = surface.width / surface.height
  const draws: Draw[] = []
  const quadLayers: QuadLayer[] = []
  const insets: FrameInset[] = []
  const unsupported = new Set<string>()
  const unregistered = new Set<string>()

  const collect = (models: SceneModel[], panels?: readonly QuadLayer[]) => {
    const frame = collectInterfaceFrame({ aspect, models, panels, time, limits })

    for (const { before, batches } of frame.quadLayers ?? [])
      quadLayers.push({ before: before + draws.length, batches })
    draws.push(...frame.draws)
    frame.unsupported.forEach((name) => unsupported.add(name))
    frame.unregistered.forEach((name) => unregistered.add(name))
    return frame
  }
  const lay = (batches: ScreenQuadBatch[]) => {
    if (batches.length) quadLayers.push({ before: draws.length, batches })
  }
  const write = (labels: readonly Label[]) => {
    if (text) lay(text.labels(labels, surface))
  }

  const pieces = flight.filter((piece) => piece !== undefined)
  const empty = collect([])
  const { view } = empty

  for (const { models = [], draws: own = [] } of pieces) {
    if (models.length) collect(models)
    draws.push(...own)
  }

  const lines = linesDraw(
    pieces.flatMap(({ lines = [] }) => lines),
    surface,
    view,
  )
  if (lines) draws.push(lines)
  lay(
    iconBatches(
      pieces.flatMap(({ icons = [] }) => icons),
      surface,
    ),
  )
  write(pieces.flatMap(({ labels = [] }) => labels))

  const { models = [], panels = [], layers = [] } = windows
  const stops = [...new Set(layers.map(({ before }) => before))].sort((a, b) => a - b)
  let from = 0

  // The models in runs, each up to the next layer. A panel there goes with the run after it.
  for (const stop of [...stops, undefined]) {
    const end = stop ?? models.length

    collect(
      models.slice(from, end),
      panels
        .filter(({ before }) => before >= from && (stop === undefined || before < stop))
        .map((panel) => ({ ...panel, before: panel.before - from })),
    )
    if (stop === undefined) break
    from = stop
    for (const { insets: shown = [], draws: own = [] } of layers.filter(
      ({ before }) => before === stop,
    )) {
      for (const inset of shown) {
        insets.push({ ...inset, before: draws.length })
        inset.frame.unsupported.forEach((name) => unsupported.add(name))
        inset.frame.unregistered.forEach((name) => unregistered.add(name))
      }
      draws.push(...own)
    }
  }
  if (tooltip) draws.push(...tooltipDraws(tooltip.box, surface, view, tooltip.fill))
  lay(iconBatches(windows.icons ?? [], surface))
  write(windows.labels ?? [])
  if (cursor) draws.push(cursorDraw(cursor, surface, view, time))

  return {
    ...empty,
    hooks: hooksOf(draws),
    draws,
    ...(quadLayers.length && { quadLayers }),
    ...(insets.length && { insets }),
    unsupported: [...unsupported],
    unregistered: [...unregistered],
  }
}
