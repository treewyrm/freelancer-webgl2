import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { getResourceId } from '@treewyrm/freelancer'
import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
import { readRigidModel, readTriMesh, type Rigid, type TriMesh } from '@treewyrm/freelancer/rigid'
import { Directory } from '@treewyrm/freelancer/utf'
import { instanceExtent } from '#/scene/extent.js'
import { placeParts } from '#/scene/frame.js'
import { levelEnds } from '#/scene/level.js'
import { planReference, vertexLayout } from './plan.js'
import { buildTriMesh, triMeshUvs } from './trimesh.js'

/** Two triangles over four points, the second group a strip, every attribute indexed its own way. */
const mesh = (): TriMesh => ({
  type: 'trimesh',
  groups: [
    { material: 'One', primitive: 'list', indices: Uint16Array.from([0, 1, 2]) },
    { material: 'none', primitive: 'strip', indices: Uint16Array.from([1, 1, 2]) },
    { material: 'Two', primitive: 'strip', indices: Uint16Array.from([0, 1, 2, 3]) },
  ],
  geometry: {
    indices: Uint32Array.from([3, 2, 1, 0]),
    points: Float32Array.from([0, 0, 0, 4, 0, 0, 0, 2, 0, 4, 2, 0]),
    normals: {
      indices: Uint32Array.from([0, 1, 0, 1]),
      normals: Float32Array.from([0, 0, 1, 1, 0, 0]),
    },
    uv0: {
      indices: Uint32Array.from([1, 0, 0, 1]),
      coordinates: Float32Array.from([0.25, 0.5, 1, 2]),
    },
    colors: {
      indices: Uint32Array.from([0, 1, 0, 1]),
      colors: Uint32Array.from([0x80112233, 0xffffffff]),
    },
  },
})

const rigid = (part: TriMesh): Rigid => ({ type: 'rigid', hardpoints: [], part })

test('each corner is a vertex, its attributes read through their own lists', () => {
  const { mesh: built } = buildTriMesh(mesh())
  const { stride, attributes } = vertexLayout(built.format)
  const view = new DataView(built.vertices.buffer)
  const at = (name: string) => attributes.find((attribute) => attribute.name === name)!.offset
  const floats = (corner: number, name: string, count: number) =>
    Array.from({ length: count }, (_, n) =>
      view.getFloat32(corner * stride + at(name) + n * 4, true),
    )

  assert.equal(built.format, 0x152)
  assert.deepEqual(floats(0, 'position', 3), [4, 2, 0])
  assert.deepEqual(floats(3, 'position', 3), [0, 0, 0])
  assert.deepEqual(floats(1, 'normal', 3), [1, 0, 0])
  assert.deepEqual(floats(0, 'uv0', 2), [1, 2])
  assert.equal(view.getUint32(stride * 2 + at('diffuse'), true), 0x80112233)
})

test('a strip draws as a list, and a group with no area not at all', () => {
  const { mesh: built, reference } = buildTriMesh(mesh())
  const { indices, groups } = planReference(built, reference)

  assert.deepEqual([...indices], [0, 1, 2, 0, 1, 2, 1, 3, 2])
  assert.deepEqual(
    groups.map(({ materialId, count }) => [materialId, count]),
    [
      [getResourceId('One'), 3],
      [getResourceId('Two'), 6],
    ],
  )
})

test('the sphere starts on the longest side and grows over a point outside it', () => {
  const { boundingBox, boundingSphere } = buildTriMesh(mesh()).reference

  assert.deepEqual(boundingBox, { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2, z: 0 } })
  // Radius 2 about (2, 1), then half way out to the first corner, 2.236 away.
  assert.ok(boundingSphere.radius > 2 && boundingSphere.radius < Math.hypot(4, 2) / 2 + 0.2)

  for (const [x, y] of [
    [0, 0],
    [4, 0],
    [0, 2],
    [4, 2],
  ]) {
    const { center } = boundingSphere
    assert.ok(Math.hypot(x! - center.x, y! - center.y) <= boundingSphere.radius + 1e-9)
  }
})

test('a face group past the corners is an error, and an absent UV0 leaves its room before UV1', () => {
  const past = mesh()
  past.groups[0]!.indices[0] = 4
  assert.throws(() => buildTriMesh(past), RangeError)

  const second = mesh()
  second.geometry.uv1 = second.geometry.uv0!
  delete second.geometry.uv0
  assert.equal(buildTriMesh(second).mesh.format & 0xf00, 0x200)
})

test('a part places with its mesh, pinned or by the camera, as one level', () => {
  const model = rigid(mesh())
  const built = buildTriMesh(model.part as TriMesh)
  const camera = {
    position: { x: 0, y: 0, z: 50 },
    orientation: Matrix3.identity,
    fovh: 35,
    near: 1,
    far: 1000,
  }

  for (const options of [{}, { level: 3 }, { camera }]) {
    const [placed, ...rest] = placeParts(model, Matrix4.identity, options)

    assert.equal(rest.length, 0)
    // The same objects each time, which a renderer's buffers are kept by.
    assert.equal(placed!.mesh, built.mesh)
    assert.equal(placed!.reference, built.reference)
  }

  assert.deepEqual(levelEnds(model.part!, 'Root'), [1e6])
  assert.equal(
    placeParts(model, Matrix4.identity, { camera, lod: [{ ranges: [0, 10] }] }).length,
    0,
  )
  assert.ok(instanceExtent(model).radius >= built.reference.boundingSphere.radius)
})

/** Coordinate 1 alone moves, through 0, 10, 20, 30 in U, one frame a second: a loop of 3. */
const moving = (interpolate: boolean): TriMesh => {
  const source = mesh()
  const frames = [0, 10, 20, 30].flatMap((u) => [u, -u, 99, 99])

  source.geometry.uvAnimation = {
    targets: Int32Array.from([1, -1]),
    frames: Float32Array.from(frames),
    rate: 1,
    interpolate,
  }

  return source
}

test('an interpolated UV animation blends, and wraps before its last frame', () => {
  const source = moving(true)
  const u = (time: number) => triMeshUvs(source, time)![0]

  // Corner 0 reads coordinate 1, and corner 1 coordinate 0, which no target names.
  assert.deepEqual([...triMeshUvs(source, 0.5)!].slice(0, 4), [5, -5, 0.25, 0.5])
  assert.equal(u(2.5), 25)
  assert.equal(u(3.5), 5)
  assert.equal(triMeshUvs(source, 0), undefined)
})

test('a stepped one never writes frame 0: the stored UVs stand, then the last frame played', () => {
  const source = moving(false)

  assert.equal(triMeshUvs(source, 0.5), undefined)
  assert.equal(triMeshUvs(source, 1.5)![0], 10)
  assert.equal(triMeshUvs(source, 2.9)![0], 20)
  assert.equal(triMeshUvs(source, 3.5)![0], 20)
  assert.equal(triMeshUvs(source, 4.5)![0], 10)
})

test('one frame, which crashes retail, and no animation change nothing', () => {
  const source = moving(true)
  source.geometry.uvAnimation!.frames = source.geometry.uvAnimation!.frames.slice(0, 4)

  assert.equal(triMeshUvs(source, 1), undefined)
  assert.equal(triMeshUvs(mesh(), 1), undefined)
})

test('UVs move only for a prop given its time, as no other object is ticked', () => {
  const model = rigid(moving(true))
  const place = (options = {}) => placeParts(model, Matrix4.identity, options)[0]!

  assert.ok(!('uvs' in place()))
  assert.equal(place({ propTime: 1 }).uvs![0], 10)
  assert.equal(place({ propTime: 1 }).mesh, place().mesh)
})

const data = process.env['FREELANCER_DATA'] ?? join(homedir(), 'Downloads/Freelancer/DATA')

test('retail`s one builds and places', async (context) => {
  const file = await readFile(join(data, 'FX/MISC/tlrtube.3db')).catch(() => undefined)
  if (!file) return context.skip(`no game data at ${data}`)

  const root = Directory.read(file)
  const { mesh: built, reference } = buildTriMesh(readTriMesh(root)!)

  assert.equal(reference.vertexCount, 57)
  assert.equal(reference.indexCount, 216)
  assert.deepEqual(
    built.groups.map(({ materialId }) => materialId),
    [getResourceId('tlr_energy')],
  )
  assert.equal(placeParts(readRigidModel(root), Matrix4.identity).length, 1)

  // 151 frames at 30: a loop of five seconds.
  const source = readTriMesh(root)!
  const [early, looped] = [triMeshUvs(source, 1)!, triMeshUvs(source, 6)!]

  assert.equal(early.length, 114)
  assert.ok(early.every((value, at) => Math.abs(value - looped[at]!) < 1e-4))
})
