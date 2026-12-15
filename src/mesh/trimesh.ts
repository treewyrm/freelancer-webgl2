/**
 * A part's own mesh, `Mesh` in its file, as one a library would hold: `FTriMeshArch` in
 * `src/RendComp/TriMesh.cpp`. Pure, no GL. Its UV animation isn't played: UV0 stands as stored, which
 * is what an instance starts from.
 */
import { getResourceId } from '@treewyrm/freelancer'
import type { TriMesh } from '@treewyrm/freelancer/rigid'
import type { BoundingBox, BoundingSphere } from '@treewyrm/freelancer/math'
import {
  Primitive,
  setMapCount,
  vertexByteLength,
  VertexFormat,
  type VMeshData,
  type VMeshRef,
} from '@treewyrm/freelancer/vmesh'
import { expandStrip } from './strip.js'

export interface BuiltTriMesh {
  mesh: VMeshData
  reference: VMeshRef
}

/** `GetBox` (`0x6c25790`), over every point, drawn or not. */
const boxOf = (points: Float32Array): BoundingBox => {
  const min = { x: Infinity, y: Infinity, z: Infinity }
  const max = { x: -Infinity, y: -Infinity, z: -Infinity }

  for (let at = 0; at + 2 < points.length; at += 3)
    for (const [offset, axis] of (['x', 'y', 'z'] as const).entries()) {
      min[axis] = Math.min(min[axis], points[at + offset]!)
      max[axis] = Math.max(max[axis], points[at + offset]!)
    }

  return points.length < 3 ? { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } } : { min, max }
}

/**
 * `GetSphere` (`0x6c258c0`), which the engine takes as the instance's extent: a sphere on the box's
 * longest side, grown over each point still outside it in turn. So it depends on their order.
 */
const sphereOf = (points: Float32Array, { min, max }: BoundingBox): BoundingSphere => {
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
  let radius = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) / 2

  for (let at = 0; at + 2 < points.length; at += 3) {
    const [x, y, z] = [points[at]!, points[at + 1]!, points[at + 2]!]
    const distance = Math.hypot(x - center.x, y - center.y, z - center.z)
    if (distance <= radius) continue

    // Just enough to hold both the old sphere and the point.
    radius = (distance + radius) / 2
    const shift = (distance - radius) / distance

    center.x += (x - center.x) * shift
    center.y += (y - center.y) * shift
    center.z += (z - center.z) * shift
  }

  return { center, radius }
}

const build = ({ geometry, groups }: TriMesh): BuiltTriMesh => {
  const { indices: corners, points, normals, uv0, uv1, colors } = geometry
  const count = corners.length

  // UV1 without UV0 still takes the first set's room, as `SrcFvf` counts sets.
  const format = setMapCount(
    VertexFormat.Position |
      (normals ? VertexFormat.Normal : 0) |
      (colors ? VertexFormat.Diffuse : 0),
    uv1 ? 2 : uv0 ? 1 : 0,
  )
  const stride = vertexByteLength(format)
  const vertices = new DataView(new ArrayBuffer(count * stride))

  // A corner names a place in every pool at once, and becomes a vertex of its own.
  for (let corner = 0; corner < count; corner++) {
    let offset = corner * stride

    const floats = (pool: Float32Array | undefined, index: number | undefined, size: number) => {
      for (let at = 0; at < size; at++, offset += 4)
        vertices.setFloat32(offset, pool?.[index! * size + at] ?? 0, true)
    }

    floats(points, corners[corner], 3)
    if (normals) floats(normals.normals, normals.indices[corner], 3)

    if (colors) {
      vertices.setUint32(offset, colors.colors[colors.indices[corner]!] ?? 0, true)
      offset += 4
    }

    if (uv0 || uv1) floats(uv0?.coordinates, uv0?.indices[corner], 2)
    if (uv1) floats(uv1.coordinates, uv1.indices[corner], 2)
  }

  // Retail's `dacom.ini` has `[TriMesh] tristrips = 0`, so a strip is made a list at load. Either way
  // it draws the same triangles, and one mesh here has one primitive.
  const drawn = groups
    .map(({ material, primitive, indices }) => ({
      material,
      list: primitive === 'list' ? [...indices] : expandStrip(indices),
    }))
    .filter(({ list }) => list.length > 0)
  const indices = new Uint16Array(drawn.flatMap(({ list }) => list))

  for (const index of indices)
    if (index >= count) throw new RangeError(`Face group index ${index} past ${count} corners`)

  const boundingBox = boxOf(points)

  return {
    mesh: {
      name: 'trimesh',
      version: 1,
      primitive: Primitive.TriangleList,
      format,
      groups: drawn.map(({ material, list }) => ({
        materialId: getResourceId(material),
        vertexStart: 0,
        vertexEnd: count - 1,
        elementCount: list.length,
        padding: 0,
      })),
      indices,
      vertices: new Uint8Array(vertices.buffer),
    },
    reference: {
      meshId: 0,
      vertexStart: 0,
      vertexCount: count,
      indexStart: 0,
      indexCount: indices.length,
      groupStart: 0,
      groupCount: drawn.length,
      boundingBox,
      boundingSphere: sphereOf(points, boundingBox),
    },
  }
}

const built = new WeakMap<TriMesh, BuiltTriMesh>()

/**
 * The same object for the same mesh, so a renderer's buffers are shared between its instances. A
 * host that edits a mesh passes a new one.
 * @throws RangeError when a face group names a corner the mesh doesn't have.
 */
export const buildTriMesh = (source: TriMesh): BuiltTriMesh => {
  let result = built.get(source)

  if (!result) {
    result = build(source)
    built.set(source, result)
  }

  return result
}
