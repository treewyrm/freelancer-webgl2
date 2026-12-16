import { Matrix3 } from '@treewyrm/freelancer/math'
import type { Fixture } from '#/harness.js'
import { Fade, withFade } from './fade.js'
import { collectFrame } from './frame.js'
import { collectInterfaceFrame } from './interface.js'
import { createRenderer } from './render.js'

export interface FadeReport {
  error: number
  clear: number[]
  half: number[]
  covered: number[]
  white: number[]
  /** Where the `end` hook painted green, under a half fade. */
  hooked: number[]
  /** How many pixels a covered fade in a viewport left outside it, and how many it missed inside. */
  letterboxed: { outsideChanged: number; insideMissed: number }
}

export default ((gl) => {
  const renderer = createRenderer(gl)
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
  const read = (): number[] => {
    const pixel = new Uint8Array(4)

    gl.readPixels(width / 2, height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    return [...pixel]
  }
  // Turned and moved, so the sheet has a view to undo; nothing but its orange background.
  const scene = collectFrame({
    camera: {
      position: { x: 300, y: -20, z: 5000 },
      orientation: Matrix3.axisAngle({ x: 0, y: 1, z: 0 }, 1),
      fovh: 45,
      near: 1,
      far: 10,
    },
    aspect: width / height,
    ambient: { x: 1, y: 1, z: 1 },
    lights: [],
    models: [],
    background: { x: 1, y: 0.6, z: 0.2 },
  })
  const fade = new Fade()
  const at = (level: number) => {
    fade.cut(level)
    renderer.render(withFade(scene, fade))
    return read()
  }
  const clear = at(0)
  const half = at(0.5)
  const covered = at(1)

  fade.out({ colour: { x: 1, y: 1, z: 1 }, seconds: 0.4 })
  fade.level = 1
  renderer.render(withFade(scene, fade))
  const white = read()

  fade.cut(0.5)
  renderer.render(withFade(scene, fade), {
    end: ({ gl }) => {
      gl.clearColor(0, 1, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    },
  })
  const hooked = read()

  // Over the picture between two bars alone, on an interface frame with nothing on it.
  const bar = 7

  renderer.render(scene)
  fade.cut(1)
  renderer.render(
    withFade(collectInterfaceFrame({ aspect: width / height, models: [] }), fade),
    {},
    { over: true, viewport: { x: 0, y: bar, width, height: height - 2 * bar } },
  )

  const pixels = new Uint8Array(width * height * 4)
  const letterboxed = { outsideChanged: 0, insideMissed: 0 }

  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const black = pixels[(y * width + x) * 4] === 0
      const inside = y >= bar && y < height - bar

      if (inside && !black) letterboxed.insideMissed++
      if (!inside && black) letterboxed.outsideChanged++
    }

  return { error: gl.getError(), clear, half, covered, white, hooked, letterboxed }
}) satisfies Fixture<FadeReport>
