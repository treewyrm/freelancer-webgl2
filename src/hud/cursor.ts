/** The game's own cursor (`CursorComputeQuad`, `0x41d9c0`), drawn over everything but the fade. */
import type { Matrix4 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { Viewport } from '#/scene/camera.js'
import type { BlendMode, ByteColour, Draw } from '#/scene/frame.js'
import { batchDraw, pixelSpace } from '#/scene/immediate.js'
import { DEFAULT_SAMPLER } from '#/texture/texture.js'

const f = Math.fround

/** A `[Cursor]` of `mouse.ini` with its `[Shape]`, which the host reads. */
export interface HudCursor {
  texture: Texture
  /** The shape's corner and size, in the texture's pixels. */
  shape: { x: number; y: number; width: number; height: number }
  /** In the shape's pixels, from its corner. */
  hotspot: readonly [x: number, y: number]
  scale?: number
  colour?: ByteColour
  /** Radians a second. */
  spin?: number
  /** `blend`: 4, the one every retail cursor has, when absent. */
  blend?: 'alpha' | 'add' | 'alphaAdd'
  /** In D3D's pixels, Y down. */
  position: readonly [x: number, y: number]
}

// Every edge of a shape, in pixels (`0x4257e7`).
const SHAPE_INSET = 0.01

/** The cursor at `time` seconds, which only a spinning one minds. */
export const cursorDraw = (
  {
    texture,
    shape,
    hotspot,
    position,
    scale = 1,
    colour: [red, green, blue, alpha] = [0xff, 0xff, 0xff, 0xff],
    spin = 0,
    blend = 'alpha',
  }: HudCursor,
  surface: Viewport,
  view: Matrix4,
  time = 0,
): Draw => {
  const size = scale * f(surface.width * f(0.00125))
  const sin = Math.sin(time * spin) * size
  const cos = f(Math.cos(time * spin) * size)
  const x = f(position[0] - cos * hotspot[0] + sin * hotspot[1])
  const y = f(position[1] - sin * hotspot[0] - cos * hotspot[1])
  const u0 = (shape.x + SHAPE_INSET) / texture.width
  const v0 = (shape.y + SHAPE_INSET) / texture.height
  const u1 = (shape.x + shape.width - SHAPE_INSET) / texture.width
  const v1 = (shape.y + shape.height - SHAPE_INSET) / texture.height
  const corners = [
    [0, 0, u0, v0],
    [shape.width, 0, u1, v0],
    [shape.width, shape.height, u1, v1],
    [0, shape.height, u0, v1],
  ] as const
  const blendMode: BlendMode = blend

  return batchDraw(
    'cursor',
    {
      count: 4,
      vertices: corners.flatMap(([i, j, u, v]) => [
        f(x + cos * i - sin * j),
        f(y + sin * i + cos * j),
        0,
        u,
        v,
      ]),
      colors: corners.flatMap(() => [blue, green, red, alpha]),
      indices: [0, 1, 2, 0, 2, 3],
    },
    {
      ...pixelSpace(surface, view),
      texture: { name: texture.name, entry: texture, sampler: DEFAULT_SAMPLER, uvSet: 0 },
      blendMode,
      alphaFunction: 'always',
    },
  )!
}
