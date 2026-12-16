/**
 * A flat quad laid over the viewport in one colour, as Win3D's immediate layer draws it
 * (`win3d_immediate.cpp`): FVF `0x142`, untextured, no depth test or writes, no culling. Pure, no GL.
 */
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import {
  Primitive,
  setMapCount,
  VertexFormat,
  type VMeshData,
  type VMeshRef,
} from '@treewyrm/freelancer/vmesh'
import type { Draw } from './frame.js'
import { unitByteRounded } from './retail.js'

// XYZ, D3DCOLOR and one UV set, 24 bytes. The UVs are stale in retail; unread.
const FORMAT = setMapCount(VertexFormat.Position | VertexFormat.Diffuse, 1)
const STRIDE = 24
const BLACK: Vector3 = { x: 0, y: 0, z: 0 }

/**
 * The quad through four corners in clip space, its colour red, green, blue and alpha from 0 to 1,
 * each a byte by `ScaleClampToByte`. `view` is the frame's, undone by the draw's `world`.
 */
export const sheetDraw = (
  name: string,
  corners: readonly (readonly [number, number])[],
  [red, green, blue, alpha]: readonly [number, number, number, number],
  view: Matrix4,
  blend = true,
): Draw => {
  const bytes = [blue, green, red, alpha].map(unitByteRounded)
  const vertices = new Uint8Array(corners.length * STRIDE)
  const floats = new Float32Array(vertices.buffer)

  // Per vertex: xyz floats at byte 0, BGRA at 12, the unread UV set after.
  corners.forEach(([x, y], at) => {
    floats.set([x, y, 0], (at * STRIDE) / 4)
    vertices.set(bytes, at * STRIDE + 12)
  })

  const mesh: VMeshData = {
    name,
    version: 1,
    primitive: Primitive.TriangleList,
    format: FORMAT,
    groups: [{ materialId: 0, vertexStart: 0, vertexEnd: 3, elementCount: 6, padding: 0 }],
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    vertices,
  }
  const reference: VMeshRef = {
    meshId: 0,
    vertexStart: 0,
    vertexCount: 4,
    indexStart: 0,
    indexCount: 6,
    groupStart: 0,
    groupCount: 1,
    boundingBox: { min: BLACK, max: BLACK },
    boundingSphere: { center: BLACK, radius: 0 },
  }

  return {
    mesh,
    reference,
    transient: true,
    byteOffset: 0,
    count: 6,
    world: Matrix4.invert(view),
    projection: Matrix4.identity,
    materialName: name,
    diffuse: [1, 1, 1, 1],
    ambient: BLACK,
    emissive: BLACK,
    colorVertex: true,
    nomad: false,
    cull: 'none',
    depthWrite: false,
    depthFunc: 'always',
    lightless: true,
    negateNormals: false,
    normalizeNormals: false,
    blend,
    blendMode: 'alpha',
    unlit: true,
    alphaReference: 0,
    alphaFunction: 'greater',
  }
}
