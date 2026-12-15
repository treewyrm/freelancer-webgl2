import type { Material } from '@treewyrm/freelancer/material'
import { Matrix3, Matrix4 } from '@treewyrm/freelancer/math'
import {
  Primitive,
  type VertexFormat,
  type VMeshData,
  type VMeshRef,
  type VMeshWire,
} from '@treewyrm/freelancer/vmesh'
import type { Fixture } from '#/harness.js'
import { type ByteColour, type ModelOverride, type SceneModel } from './frame.js'
import { collectInterfaceFrame } from './interface.js'
import { createRenderer } from './render.js'
import { collectSpaceFrame } from './space.js'

export interface WaypointReport {
  error: number
  /** The middle of a green square through `colorize`, at full and at half alpha over black. */
  colorized: number[][]
  /** The brightest pixel of the middle column, a line drawn across it: at full and at half alpha. */
  lines: number[][]
  /** How many of that column's pixels the line covers. */
  width: number
  /**
   * The marker behind a green square's face: its middle and its line, when the square's object
   * stands farther, so draws first, then the middle when it stands nearer, so draws after.
   */
  marker: { middle: number[]; line: number[]; covered: number[] }
}

// XYZ and one UV set, as the interface's library: a unit square, then two points of a line offset by
// four, so an index not made absolute lands on the square's corner instead.
const mesh: VMeshData = {
  name: 'square',
  version: 1,
  primitive: Primitive.TriangleList,
  format: 0x102 as VertexFormat,
  groups: [{ materialId: 1, vertexStart: 0, vertexEnd: 3, elementCount: 6, padding: 0 }],
  indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  vertices: new Uint8Array(
    new Float32Array(
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [-1, 0.51],
        [1, 0.51],
      ].flatMap(([x, y]) => [x!, y!, 0, 0, 0]),
    ).buffer,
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

const wire: VMeshWire = {
  meshId: 1,
  vertexStart: 4,
  vertexCount: 2,
  vertexRange: 2,
  indices: new Uint16Array([0, 1]),
}

const GREEN: Material = {
  name: 'green',
  type: 'DcDt',
  diffuse: { x: 0, y: 0, z: 0 },
  emission: { x: 0, y: 1, z: 0 },
}

const modelOf = (z: number, override?: ModelOverride): SceneModel => ({
  parts: [{ reference, world: Matrix4.translation({ x: 0, y: 0, z }), wire }],
  mesh: () => mesh,
  material: () => GREEN,
  texture: () => undefined,
  ...(override && { override }),
})

export default ((gl) => {
  const renderer = createRenderer(gl)
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
  const column = () => {
    const pixels = new Uint8Array(height * 4)

    gl.readPixels(width / 2, 0, 1, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return Array.from({ length: height }, (_, at) => [...pixels.subarray(at * 4, at * 4 + 4)])
  }
  const sum = ([r, g, b]: number[]) => r! + g! + b!
  const brightest = (pixels: number[][]) => pixels.reduce((a, b) => (sum(b) > sum(a) ? b : a))
  const through = (material: ModelOverride['material'], colour: ByteColour) => {
    renderer.render(
      collectInterfaceFrame({
        aspect: width / height,
        models: [modelOf(-5, { material, colour })],
      }),
    )
    return column()
  }

  const colorized = [0xff, 0x80].map(
    (alpha) => through('colorize', [0x80, 0x40, 0xff, alpha])[height / 2]!,
  )
  const full = through('wire', [0x80, 0x40, 0xff, 0xff])
  const half = through('wire', [0x80, 0x40, 0xff, 0x80])

  // Under a white ambient, behind a square's face, whose object's own place decides the order.
  const at = (z: number) => ({ x: 0, y: 0, z })
  const sphere = (z: number) => ({ center: at(z), radius: 1.5 })

  const marked = (hull: number) => {
    renderer.render(
      collectSpaceFrame({
        camera: {
          position: at(0),
          orientation: Matrix3.identity,
          fovh: 1,
          near: 1,
          far: 1,
        },
        aspect: width / height,
        ambient: { x: 255, y: 255, z: 255 },
        lights: [],
        objects: [
          { model: modelOf(-100), position: at(hull), sphere: sphere(-100) },
          { model: modelOf(-101), position: at(-101), sphere: sphere(-101), waypoint: {} },
        ],
      }),
    )
    return column()
  }
  const pixels = marked(-200)

  return {
    error: gl.getError(),
    colorized,
    lines: [brightest(full), brightest(half)],
    width: full.filter((pixel) => sum(pixel) > 0).length,
    marker: {
      middle: pixels[height / 2]!,
      line: brightest(pixels),
      covered: marked(-100)[height / 2]!,
    },
  }
}) satisfies Fixture<WaypointReport>
