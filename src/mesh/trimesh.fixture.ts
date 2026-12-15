import type { Material } from '@treewyrm/freelancer/material'
import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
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

export interface TriMeshReport {
  error: number
  /** The square drawn from a library mesh, then from the part's own: pixels that differ. */
  differing: number
  /** Pixels either drew at all, and how many colours among them. */
  drawn: number
  colors: number
  /** The same through a strip. */
  stripDiffering: number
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

export default (async (gl) => {
  const renderer = createRenderer(gl)

  const draw = (parts: PlacedPart[]): Uint32Array => {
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
        models: [
          { parts, mesh: () => library, material: () => MATERIAL, texture: () => undefined },
        ],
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

  return {
    error: gl.getError(),
    differing: differing(expected, list),
    drawn: expected.filter((value) => value !== background).length,
    colors: new Set(expected).size,
    stripDiffering: differing(expected, strip),
  }
}) satisfies Fixture<TriMeshReport>
