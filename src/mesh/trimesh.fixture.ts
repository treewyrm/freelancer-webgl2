import type { Material } from '@treewyrm/freelancer/material'
import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
import type { Texture } from '@treewyrm/freelancer/texture'
import type { TriMesh } from '@treewyrm/freelancer/rigid'
import {
  Primitive,
  type VertexFormat,
  type VMeshData,
  type VMeshRef,
} from '@treewyrm/freelancer/vmesh'
import type { Fixture } from '#/harness.js'
import { collectFrame, placeParts, type PlacedPart } from '#/scene/frame.js'
import { createRenderer } from '#/scene/render.js'

/** Left and right, `r` or `g`. */
type Side = [string, string]

export interface TriMeshReport {
  error: number
  /** The square drawn from a library mesh, then from the part's own: pixels that differ. */
  differing: number
  /** Pixels either drew at all, and how many colours among them. */
  drawn: number
  colors: number
  /** The same through a strip. */
  stripDiffering: number
  /**
   * Two instances of one mesh, side by side, its stored UVs on a red texel and its animation's on a
   * green one: each side's colour with the left moving, then the right, then neither.
   */
  moving: Side[]
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const

// A normal apiece, so the square shades across and a mixed-up index shows.
const NORMALS = [
  [0, 0, 1],
  [0.8, 0, 0.6],
  [0, 0.8, 0.6],
  [-0.6, 0, 0.8],
] as const

const library: VMeshData = {
  name: 'square',
  version: 1,
  primitive: Primitive.TriangleList,
  format: 0x112 as VertexFormat,
  groups: [{ materialId: 1, vertexStart: 0, vertexEnd: 3, elementCount: 6, padding: 0 }],
  indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  vertices: new Uint8Array(
    new Float32Array(CORNERS.flatMap(([x, y], at) => [x, y, 0, ...NORMALS[at]!, 0, 0])).buffer,
  ),
}

const reference: VMeshRef = {
  meshId: 1,
  vertexStart: 0,
  vertexCount: 4,
  indexStart: 0,
  indexCount: 6,
  groupStart: 0,
  groupCount: 1,
  boundingBox: { min: { x: -1, y: -1, z: 0 }, max: { x: 1, y: 1, z: 0 } },
  boundingSphere: { center: { x: 0, y: 0, z: 0 }, radius: 1.5 },
}

/** The same square, its pools stored backwards so nothing lines up but through the lists. */
const own = (primitive: 'list' | 'strip'): TriMesh => ({
  type: 'trimesh',
  groups: [
    {
      material: 'm',
      primitive,
      // The strip splits along the same diagonal as the list.
      indices: Uint16Array.from(primitive === 'list' ? [0, 1, 2, 0, 2, 3] : [1, 2, 0, 3]),
    },
  ],
  geometry: {
    indices: Uint32Array.from([3, 2, 1, 0]),
    points: Float32Array.from([...CORNERS].reverse().flatMap(([x, y]) => [x, y, 0])),
    normals: {
      indices: Uint32Array.from([3, 2, 1, 0]),
      normals: Float32Array.from([...NORMALS].reverse().flat()),
    },
    uv0: { indices: new Uint32Array(4), coordinates: new Float32Array(2) },
  },
})

const MATERIAL: Material = { name: 'm', type: 'DcDt', diffuse: { x: 1, y: 0.5, z: 0.25 } }

const HALVES: Texture = {
  name: 'halves',
  type: 'image',
  storage: 'targa',
  format: 'rgba32_8888',
  width: 2,
  height: 1,
  flip: false,
  levels: [new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255])],
}

const MOVING: TriMesh = {
  type: 'trimesh',
  groups: own('list').groups,
  geometry: {
    ...own('list').geometry,
    normals: { indices: new Uint32Array(4), normals: Float32Array.from([0, 0, 1]) },
    uv0: { indices: new Uint32Array(4), coordinates: Float32Array.from([0.25, 0.5]) },
    uvAnimation: {
      targets: Int32Array.from([0]),
      frames: Float32Array.from([0.25, 0.5, 0.75, 0.5, 0.25, 0.5]),
      rate: 1,
      interpolate: true,
    },
  },
}

export default (async (gl) => {
  const renderer = createRenderer(gl)

  const draw = (parts: PlacedPart[], material = MATERIAL): Uint32Array => {
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    renderer.render(
      collectFrame({
        camera: {
          position: { x: 0, y: 0, z: 4 },
          orientation: Matrix3.identity,
          fovh: 35,
          near: 1,
          far: 100,
        },
        aspect: 1,
        ambient: { x: 0, y: 0, z: 0 },
        lights: [{ color: { x: 1, y: 1, z: 1 }, direction: { x: 0, y: 0, z: -1 } }],
        models: [{ parts, mesh: () => library, material: () => material, texture: () => HALVES }],
      }),
    )

    const out = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
    gl.readPixels(
      0,
      0,
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      out,
    )
    return new Uint32Array(out.buffer)
  }

  const differing = (a: Uint32Array, b: Uint32Array) =>
    a.reduce((count, value, at) => count + (value === b[at] ? 0 : 1), 0)

  const expected = draw([{ reference, world: Matrix4.identity }])
  const place = (part: TriMesh) =>
    placeParts({ type: 'rigid', hardpoints: [], part }, Matrix4.identity)
  const background = expected[0]!
  const list = draw(place(own('list')))
  const strip = draw(place(own('strip')))

  const side = (pixels: Uint32Array, x: number): string => {
    const at = (gl.drawingBufferHeight >> 1) * gl.drawingBufferWidth + x * gl.drawingBufferWidth
    const value = pixels[Math.floor(at)]!
    const [red, green] = [value & 0xff, (value >> 8) & 0xff]

    return red > 200 && green < 50 ? 'r' : green > 200 && red < 50 ? 'g' : `${red},${green}`
  }

  const pair = (...times: (number | undefined)[]): Side => {
    const pixels = draw(
      times.flatMap((propTime, index) =>
        placeParts(
          { type: 'rigid', hardpoints: [], part: MOVING },
          Matrix4.translation({ x: index * 2 - 1, y: 0, z: 0 }),
          propTime === undefined ? {} : { propTime },
        ),
      ),
      {
        name: 'm',
        type: 'DcDt',
        diffuse: { x: 1, y: 1, z: 1 },
        diffuseTexture: { name: 'halves', flags: 0 },
      },
    )

    return [side(pixels, 0.4), side(pixels, 0.6)]
  }

  const moving = [pair(1, undefined), pair(undefined, 1), pair(undefined, undefined)]

  return {
    error: gl.getError(),
    differing: differing(expected, list),
    drawn: expected.filter((value) => value !== background).length,
    colors: new Set(expected).size,
    stripDiffering: differing(expected, strip),
    moving,
  }
}) satisfies Fixture<TriMeshReport>
