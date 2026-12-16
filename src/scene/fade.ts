/**
 * The full-screen fade the client runs over every transition (`FadeToBlack.cpp`): a level that moves
 * toward a target, and the sheet it draws. All checked in the binary, `0x411f90`–`0x4125c2`. Pure, no GL.
 */
import type { Vector3 } from '@treewyrm/freelancer/math'
import type { Frame } from './frame.js'
import { sheetDraw } from './sheet.js'

const f = Math.fround

export interface FadeLimits {
  /** The level from which the screen counts as covered, and the sheet draws opaque. */
  opaque: number
  /** Seconds one step may move it, so a stall doesn't jump the fade. */
  step: number
  /** Seconds a fade lasts unless it says. */
  duration: number
  /** What it fades to unless it says. */
  colour: Vector3
}

export const RETAIL_FADE_LIMITS: Readonly<FadeLimits> = {
  opaque: 0.999,
  step: f(0.1),
  duration: 1,
  colour: { x: 0, y: 0, z: 0 },
}

/** A fade of its own colour and seconds. Seconds not above 0 keep those already set. */
export interface FadeTint {
  colour: Vector3
  seconds: number
}

/**
 * The fade's state, one for the whole client. As the game boots it is covered and fading in, so a
 * host that isn't starting up cuts it to 0.
 */
export class Fade {
  readonly limits: Readonly<FadeLimits>
  /** 0, clear, to 1, covered. */
  level = 1
  target = 0
  /** Seconds the last fade was given, which a closing script compares its time left with. */
  duration: number
  /** Levels a second. */
  speed: number
  colour: Vector3
  animating = true
  #started = false

  constructor(limits?: Partial<FadeLimits>) {
    this.limits = { ...RETAIL_FADE_LIMITS, ...limits }
    this.duration = this.limits.duration
    this.speed = f(1 / this.duration)
    this.colour = this.limits.colour
  }

  /** Whether it hides everything (`0x412010`), as `Letterbox.aim` asks. */
  get opaque(): boolean {
    return this.level >= this.limits.opaque
  }

  /** Heads for `target` from where it is, in the same colour (`0x412050`). */
  aim(target: number, speed = f(1 / this.duration)): void {
    this.target = target
    this.speed = f(speed)
    this.animating = true
    this.#started = true
  }

  /** Puts it at `level` and leaves it there (`0x412070`). */
  cut(level: number): void {
    this.#reset()
    this.level = this.target = f(level)
    this.speed = f(1 / this.duration)
    this.animating = false
  }

  /** Uncovers the screen: from covered, or from the level it has (`0x4120d0`, `0x4121d0`). */
  in(covered = true, tint?: FadeTint): void {
    if (covered) this.level = 1
    // A tinted fade from where it is keeps the last one's duration if its own isn't above 0.
    if (covered || !tint) this.#reset()
    this.#tint(tint)
    this.aim(0)
  }

  /** Covers the screen, always from clear (`0x412170`, `0x4122a0`). */
  out(tint?: FadeTint): void {
    this.level = 0
    this.#reset()
    this.#tint(tint)
    this.aim(1)
  }

  /** Moves it (`0x412360`). The first step after a fade starts moves nothing, however long it was. */
  step(seconds: number): void {
    const elapsed = this.#started ? 0 : Math.min(seconds, this.limits.step)

    this.#started = false
    if (!this.animating) return

    const rising = this.level < this.target
    const next = this.level + (rising ? 1 : -1) * this.speed * elapsed

    if (this.level === this.target || (rising ? next >= this.target : next <= this.target)) {
      this.level = this.target
      this.animating = false
    } else this.level = f(next)
  }

  #reset(): void {
    this.duration = this.limits.duration
    this.colour = this.limits.colour
  }

  #tint(tint?: FadeTint): void {
    if (!tint) return
    this.colour = tint.colour
    if (tint.seconds > 0) this.duration = f(tint.seconds)
  }
}

// Past every edge, where retail goes half a pixel past: all that's outside is clipped.
const CORNERS = [
  [-2, 2],
  [2, 2],
  [2, -2],
  [-2, -2],
] as const

/**
 * A frame with the fade over it (`DrawFade`, `0x412430`), unchanged at a level of 0. It goes over
 * everything the `end` hook drew, so on the frame rendered last: the interface's, where there is one.
 * Retail leaves whatever texture was bound; drawn here without one.
 */
export const withFade = <F extends Frame>(
  frame: F,
  { level, colour: { x, y, z }, opaque }: Pick<Fade, 'level' | 'colour' | 'opaque'>,
): F =>
  level > 0
    ? { ...frame, fade: sheetDraw('fade', CORNERS, [x, y, z, level], frame.view, !opaque) }
    : frame
