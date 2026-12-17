/**
 * The HUD's icons: tiles of `buttontextures.txm` drawn as screen quads at a point in interface space
 * (`NnMontageDrawTileAt`, `0x559900`; `ScreenQuadEnqueueIcon`, `0x4034a0`). Pure, no GL.
 */
import type { Vector3 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { Viewport } from '#/scene/camera.js'
import { clipEdges, type ScreenQuad } from '#/scene/flare.js'
import type { ByteColour, ScreenQuadBatch } from '#/scene/frame.js'
import { INTERFACE_CAMERA } from '#/scene/interface.js'
import { interfaceLens } from './screen.js'

const f = Math.fround
/** Off each side of a tile, so its neighbour doesn't show (`DAT_005d748c`). */
const INSET = 0.00390625

/** A cell of a montage's page. */
export interface MontageTile {
  texture: Texture
  /** The cell's corner and side, in UVs. */
  u: number
  v: number
  step: number
}

/**
 * Where a `[Montage]`'s entry stands: its place among the section's tiles, left to right then down, as
 * `LoadButtonMontage` (`0x559db0`) lays them out. The `size` is the tiles' in pixels, of a 256 page;
 * `texture = 3`'s page is always halves.
 */
export const montageCell = (
  index: number,
  size: number,
  page = 0,
): Omit<MontageTile, 'texture'> => {
  const across = page === 3 ? 2 : size > 0 ? Math.trunc(256 / size) : 4
  const step = 1 / across

  return { u: (index % across) * step, v: (Math.trunc(index / across) % across) * step, step }
}

export interface HudIcon {
  tile: MontageTile
  /** Its middle, in interface space. */
  position: Vector3
  colour: ByteColour
  /** Its side, in interface units. */
  size: number
  mirror?: 'across' | 'down' | 'both'
  /** Radians. A turned icon that would cross the surface's edge isn't drawn; an unturned one is cut. */
  angle?: number
}

const iconQuad = (
  { tile, position, colour, size, mirror, angle = 0 }: HudIcon,
  surface: Viewport,
): ScreenQuad | undefined => {
  if (!(position.z - INTERFACE_CAMERA.near < 0)) return undefined

  const { scale } = interfaceLens(surface)
  const rhw = f(-1 / position.z)
  const halfWidth = scale.x * rhw * size * 0.5
  if (halfWidth < 1) return undefined

  const width = f(halfWidth)
  const height = f(scale.y * rhw * size * 0.5)
  // `GetViewport`'s rectangle ends on the last pixel, so its middle is half one short.
  const right = surface.width - 1
  const bottom = surface.height - 1
  const x = f(right * 0.5 + position.x * scale.x * rhw)
  const y = f(bottom * 0.5 - position.y * scale.y * rhw)
  const low = [f(tile.u + INSET), f(tile.v + INSET)] as const
  const high = [f(tile.step + tile.u - INSET), f(tile.step + tile.v - INSET)] as const
  const across = mirror === 'across' || mirror === 'both'
  const down = mirror === 'down' || mirror === 'both'
  const us: [number, number] = across ? [high[0], low[0]] : [low[0], high[0]]
  const vs: [number, number] = down ? [high[1], low[1]] : [low[1], high[1]]
  const [red, green, blue, alpha] = colour
  const shared = {
    z: f(1 - INTERFACE_CAMERA.near * rhw),
    rhw,
    color: ((alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0,
  }

  if (Math.abs(angle) > 1e-5) {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const corners = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].map(([i, j]): [number, number] => [
      f(x + i! * cos * width + j! * sin * height),
      f(y - i! * sin * width + j! * cos * height),
    ])
    const outside = corners.some(
      ([cornerX, cornerY]) => cornerX < 0 || cornerY < 0 || cornerX >= right || cornerY >= bottom,
    )
    if (outside) return undefined

    return {
      x0: x,
      y0: y,
      x1: x,
      y1: y,
      u0: us[0],
      v0: vs[0],
      u1: us[1],
      v1: vs[1],
      corners,
      ...shared,
    }
  }

  const xs: [number, number] = [f(x - width + 0.5), f(x + width + 0.5)]
  const ys: [number, number] = [f(y - height + 0.5), f(y + height + 0.5)]

  if (!clipEdges(xs, us, 0, right, width + width)) return undefined
  if (!clipEdges(ys, vs, 0, bottom, height + height)) return undefined
  return {
    x0: xs[0],
    y0: ys[0],
    x1: xs[1],
    y1: ys[1],
    u0: us[0],
    v0: vs[0],
    u1: us[1],
    v1: vs[1],
    ...shared,
  }
}

/** Icons as batches, one a page in the order first used, each page's turned icons last. */
export const iconBatches = (icons: readonly HudIcon[], surface: Viewport): ScreenQuadBatch[] => {
  const pages = new Map<Texture, { straight: ScreenQuad[]; turned: ScreenQuad[] }>()

  for (const icon of icons) {
    const quad = iconQuad(icon, surface)
    if (!quad) continue

    let page = pages.get(icon.tile.texture)
    if (!page) pages.set(icon.tile.texture, (page = { straight: [], turned: [] }))
    page[quad.corners ? 'turned' : 'straight'].push(quad)
  }

  return [...pages].map(([texture, { straight, turned }]) => ({
    texture,
    quads: [...straight, ...turned],
    filter: 'linear',
  }))
}
