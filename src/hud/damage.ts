/** The four arrows about the view's middle that say where a hit came from (`HUD_DamageIndicator`, `0x4d62d0`). */
import { Matrix3, Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import type { SceneModel } from '#/scene/frame.js'
import { HUD_RED, tintOf } from '#/scene/interface.js'

const f = Math.fround

/** What the executable hardcodes, and a mod can patch. */
export interface DamageLimits {
  /** Seconds a hit adds to its arrow, and what its alpha is judged against. */
  flash: number
  /** What one from dead astern adds to all four. */
  around: number
  /** The most seconds an arrow holds. */
  most: number
  /** The most alpha it draws at. */
  alpha: number
}

export const RETAIL_DAMAGE_LIMITS: Readonly<DamageLimits> = {
  flash: f(0.7),
  around: f(0.35),
  most: 1,
  alpha: f(0.8),
}

/** An arrow by the turn its mesh takes, in degrees, in the order drawn. */
const TURNS = [0, 180, -90, 90] as const
type Turn = (typeof TURNS)[number]

/** The player's ship as a hit finds it. */
export interface DamagedShip {
  /** The middle of its hull, in the world. */
  centre: Vector3
  /** Rows, as a camera's. */
  orientation: Matrix3
  radius: number
}

export class DamageArrows {
  readonly #seconds: Record<Turn, number> = { 0: 0, 180: 0, [-90]: 0, 90: 0 }
  readonly #limits: Readonly<DamageLimits>

  constructor(limits?: Partial<DamageLimits>) {
    this.#limits = { ...RETAIL_DAMAGE_LIMITS, ...limits }
  }

  /**
   * A hit from a point in the world (`FlashTowards`, `0x4d6f10`), seen from the ship's nose. One from
   * mostly ahead shows nothing; from mostly astern, every arrow as well as its own.
   */
  hit(from: Vector3, { centre, orientation, radius }: DamagedShip): void {
    const nose = Matrix4.transformPoint(
      { x: 0, y: 0, z: -radius },
      Matrix4.fromRotationTranslation(orientation, centre),
    )
    const local = Matrix4.transformPoint(
      from,
      Matrix4.invert(Matrix4.fromRotationTranslation(orientation, nose)),
    )
    const { flash, around } = this.#limits

    if (Math.abs(local.z) > Math.abs(local.x) && Math.abs(local.z) > Math.abs(local.y)) {
      if (local.z < 0) return
      for (const turn of TURNS) this.#add(turn, around)
    }

    this.#towards(local, flash)
  }

  /** Something the ship ran into, from the point they touched at (`FlashFromPosition`, `0x4d6d40`). */
  knock(at: Vector3, { centre, orientation }: Pick<DamagedShip, 'centre' | 'orientation'>): void {
    this.#towards(
      Matrix4.transformPoint(
        at,
        Matrix4.invert(Matrix4.fromRotationTranslation(orientation, centre)),
      ),
      this.#limits.flash,
    )
  }

  #towards(local: Vector3, flash: number): void {
    // The quadrants lie an eighth of a half turn off the axes, not a quarter (`0x5d8158`).
    const cos = Math.cos(Math.PI / 8)
    const sin = Math.sin(Math.PI / 8)
    const right = cos * local.x + sin * local.y > 0

    if (cos * local.y - sin * local.x > 0) this.#add(right ? 180 : -90, flash)
    else this.#add(right ? 90 : 0, flash)
  }

  advance(seconds: number): void {
    for (const turn of TURNS) this.#seconds[turn] = Math.max(f(this.#seconds[turn] - seconds), 0)
  }

  /**
   * Those showing, for a `HudWindows`' `models`: the game draws them among its windows. `place` stands
   * `hud_damagebottom.3db` at a world matrix.
   */
  models(place: (world: Matrix4) => SceneModel): SceneModel[] {
    const { flash, alpha } = this.#limits
    const [red, green, blue] = HUD_RED

    return TURNS.flatMap((turn) => {
      const shown = Math.min(this.#seconds[turn] / flash, alpha)
      if (!(shown > 0)) return []

      const world = Matrix4.fromRotationTranslation(
        Matrix3.axisAngle({ x: 0, y: 0, z: 1 }, (turn * Math.PI) / 180),
        { x: 0, y: 0, z: -1 },
      )
      return [{ ...place(world), instance: tintOf([red, green, blue, Math.trunc(f(shown) * 255)]) }]
    })
  }

  #add(turn: Turn, seconds: number): void {
    this.#seconds[turn] = f(Math.min(this.#seconds[turn] + seconds, this.#limits.most))
  }
}
