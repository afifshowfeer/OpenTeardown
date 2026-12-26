/**
 * The tyre force model (TEST_DRIVE 4.4): from the tyre's load, the surface and how the tread moves over the ground,
 * the forces the road pushes the car with. No 3D code; nothing here allocates, so it can run in the physics step.
 *
 * Two slips: longitudinal κ = (ωr − v_x) / max(|v_x|, 0.5) and the slip angle α = atan2(v_y, |v_x|). Each is
 * divided by the slip at which the tyre makes its peak force; the two together give one combined slip ρ, the force
 * follows one curve of ρ and points along the slip, so the resultant stays inside the friction circle μ·Fz: a tyre
 * braking hard cannot also corner hard. The curve's rising side is the brake model's `tyreGrip()`, so ABS sees the
 * same tyre as in the Brake view; past the peak it falls to the surface's sliding grip.
 *
 * Below about 2 km/h slip ratios mean nothing, so the forces come from a stiff spring and damper on the contact
 * patch's movement instead (the tread sticks to the ground and stretches), which lets the car stand on a hill.
 *
 * A tyre does not grip at once: its carcass must bend first, which takes some distance rolled (the relaxation length).
 * So the slip the force is made from (`Slip`, one per tyre) follows the wheel's own slip over that distance.
 *
 * Loose ground gives way: looseGround.ts holds what that changes.
 *
 * Shared at the join (TRUCK.md phase 5): written for the car (its `TYRE` is now in its pack, aster-a1 src/sim/tyre.ts), every
 * figure the model reads comes from the vehicle as `TyreFigures`, so the truck's 14.00R20 runs on the same code.
 */

import { looseSlide } from './looseGround.ts'
import type { SurfaceGrip } from '../world/ground.ts'
import { length2 } from '../world/lengths.ts'

/** What the force model reads of a vehicle's tyre (the car's `TYRE`, the truck's `TRUCK_TYRE`). */
export interface TyreFigures {
  /** Rolling radius, m: the slip and the wheel's torque. */
  radius: number
  /** Load at which the surface's μ applies, N; μ changes by 2^loadSensitivity per doubling of load from here. */
  nominalLoad: number
  loadSensitivity: number
  /** The surface's μ times this (1 for the car, the truck's heavy tyres grip less), and the least load the grip is worked
   *  out at, N. */
  gripShare: number
  minLoad: number
  /** Contact patch spring at walking pace: per tyre, N/m and N·s/m, along and across the wheel. */
  patchStiffness: number
  patchDamping: number
  /** The patch spring takes over completely below the first speed and not at all above the second, m/s. */
  stickSpeed: number
  slipSpeed: number
  /** Distance rolled in which the force reaches 63 % of a new slip's, m: along and across, on roads and on loose ground. */
  relaxation: { road: { along: number; across: number }; loose: { along: number; across: number } }
  /** Below this, m/s, more and more of the slip counts at once, all of it at `slipSpeed`. */
  relaxFrom: number
  /** Trail of the lateral force behind the contact centre at small slip, m (the self-aligning torque). */
  trail: number
}

/** Tyre grip against slip (0 rolling freely, 1 locked): a simplified Pacejka curve, peak near 14 %. (The brake model's
 *  curve, aster-a1 braking.ts, which takes it from here.) */
export function tyreGrip(slip: number, peak = 1) {
  return peak * Math.sin(1.65 * Math.atan(10 * slip))
}

/** Where a surface's force curve peaks: on loose ground (gravel, dirt, mud, grass) at larger slip. */
export interface SlipPeak {
  kappa: number
  /** Slip angle at the peak, radians. */
  alpha: number
}

/** `tyreGrip(κ)` peaks at κ = 0.14; the curve below is written in κ / 0.14. */
const GRIP_PEAK = 0.14
const ROAD: SlipPeak = { kappa: GRIP_PEAK, alpha: (7 * Math.PI) / 180 }
const LOOSE: SlipPeak = { kappa: 0.22, alpha: (10 * Math.PI) / 180 }
const LOOSE_NAMES = new Set(['gravel', 'dirt', 'packed dirt', 'packed_dirt', 'mud', 'grass', 'sand', 'forest'])

/** The slip at which a surface's grip peaks: larger on loose ground (TEST_DRIVE 3.3 and 4.4). */
export function slipPeak(surface: SurfaceGrip): SlipPeak {
  return isLoose(surface) ? LOOSE : ROAD
}

/** Gravel, dirt, mud, grass and the like: ground that gives way under a tyre. */
export function isLoose(surface: SurfaceGrip) {
  return LOOSE_NAMES.has(surface.name) || surface.rolling >= 0.025 || LOOSE_NAMES.has(surface.name.toLowerCase())
}

/** Grip available at a load: the surface's peak μ times the tyre's share, less 8 % per doubling of load above nominal. */
export function loadedGrip(mu: number, load: number, T: TyreFigures) {
  return mu * T.gripShare * Math.pow(Math.max(load, T.minLoad) / T.nominalLoad, T.loadSensitivity)
}

/**
 * Share of peak force at a combined slip ρ (1 = the peak). Rising side: `tyreGrip`; beyond the peak it falls
 * towards slide/peak, smoothly from the top.
 */
export function slipCurve(rho: number, slideRatio: number) {
  if (rho <= 1) return tyreGrip(rho * GRIP_PEAK)
  const d = (rho - 1) / 2.5
  return slideRatio + (1 - slideRatio) / (1 + d * d)
}

/** How much of a tyre's movement over the ground is sliding: 0 rolling freely, 1 locked, or spinning on the spot. */
export function slideShare(vx: number, vy: number, omega: number, T: TyreFigures) {
  const rim = omega * T.radius
  return Math.min(1, length2(rim - vx, vy) / Math.max(length2(vx, vy), Math.abs(rim), 0.5))
}

/** What `tyreForces` gives back. Preallocate one per tyre and reuse it. */
export interface TyreForce {
  /** Force along the wheel's heading (positive forwards) and across it (positive to the wheel's left), N. */
  fx: number
  fy: number
  /** How fast fx falls as the wheel spins faster, N per rad/s (≥ 0): for the implicit wheel step. */
  dfx: number
  kappa: number
  /** Slip angle, radians. */
  alpha: number
  /** Self-aligning torque, N·m (readout only). */
  aligning: number
  /** 1 while the patch spring holds the tyre (walking pace or stopped), 0 when rolling on slip. */
  stick: number
}

export function newTyreForce(): TyreForce {
  return { fx: 0, fy: 0, dfx: 0, kappa: 0, alpha: 0, aligning: 0, stick: 0 }
}

/** The contact patch's stretch for the walking-pace spring, m; one per tyre, kept between steps. */
export interface Patch {
  x: number
  y: number
}

/** The slip the tyre's carcass has taken up so far (it follows the wheel's over the relaxation length); one per tyre. */
export interface Slip {
  kappa: number
  /** Tangent of the slip angle. */
  tan: number
}

/**
 * The forces on one tyre. `vx`, `vy`: the contact patch's velocity along and across the wheel, m/s; `omega`: wheel
 * speed, rad/s; `load`: Fz, N. The patch spring's stretch and the slip taken up are advanced by `dt` (pass 0 to only
 * evaluate). Without `slip` the force is the one the tyre settles at. `grip`: how well this very spot grips (1 = as the
 * surface says).
 */
export function tyreForces(
  out: TyreForce,
  load: number,
  vx: number,
  vy: number,
  omega: number,
  surface: SurfaceGrip,
  patch: Patch,
  dt: number,
  T: TyreFigures,
  slip?: Slip,
  grip = 1,
): TyreForce {
  const r = T.radius
  if (load <= 0) {
    out.fx = out.fy = out.dfx = out.aligning = out.stick = 0
    out.kappa = 0
    out.alpha = 0
    patch.x = patch.y = 0
    if (slip) slip.kappa = slip.tan = 0
    return out
  }
  const mu = loadedGrip(surface.peak, load, T) * grip
  const limit = mu * load
  const loose = isLoose(surface)
  const peak = loose ? LOOSE : ROAD
  const speed = Math.abs(vx)

  // Slip model.
  const denom = Math.max(speed, 0.5)
  const kappa = (omega * r - vx) / denom
  const alpha = Math.atan2(vy, speed)
  let ks = kappa
  let ts = Math.tan(Math.max(-1.3, Math.min(1.3, alpha)))
  // How much of a change of wheel speed the force feels at once (for dfx).
  let at = 1
  if (slip) {
    const now = speed >= T.relaxFrom ? 0 : speed <= T.slipSpeed ? 1 : (T.relaxFrom - speed) / (T.relaxFrom - T.slipSpeed)
    if (now === 1) {
      slip.kappa = ks
      slip.tan = ts
    } else {
      const length = loose ? T.relaxation.loose : T.relaxation.road
      const rolled = Math.max(speed, Math.abs(omega * r), Math.abs(vy)) * dt
      const a = 1 - Math.exp(-rolled / length.along)
      slip.kappa += (ks - slip.kappa) * a
      slip.tan += (ts - slip.tan) * (1 - Math.exp(-rolled / length.across))
      ks = slip.kappa + now * (ks - slip.kappa)
      ts = slip.tan + now * (ts - slip.tan)
      at = now + (1 - now) * a
    }
  }
  const kn = ks / peak.kappa
  const an = ts / Math.tan(peak.alpha)
  const rho = Math.sqrt(kn * kn + an * an)
  let fx = 0
  let fy = 0
  let dfx = 0
  if (rho > 1e-9) {
    // Shallow water at the shore has no grip at all (peak 0): 0 / 0 here turned the whole car to NaN (2026-12-16).
    const slide = loose ? looseSlide(surface.peak, surface.slide, slideShare(vx, vy, omega, T)) : surface.slide
    const f = limit * slipCurve(rho, surface.peak > 0 ? slide / surface.peak : 1)
    // Secant slope: the force is (f / ρ) times the normalised slip, so dF/dω ≈ (f / ρ) / κpeak · r / denom.
    const secant = f / rho
    fx = secant * kn
    fy = -secant * an
    dfx = at * (secant / peak.kappa) * (r / denom)
  } else {
    dfx = at * ((limit * 1.65 * 1.4) / peak.kappa) * (r / denom) // the curve's slope at the origin
  }
  out.kappa = kappa
  out.alpha = alpha
  out.aligning = -fy * T.trail * Math.max(0, 1 - Math.min(1, rho))

  // Walking pace: the patch spring, blended in below slipSpeed.
  const stick = speed >= T.slipSpeed ? 0 : speed <= T.stickSpeed ? 1 : (T.slipSpeed - speed) / (T.slipSpeed - T.stickSpeed)
  if (stick > 0) {
    const k = T.patchStiffness
    const c = T.patchDamping
    const sx = vx - omega * r // the tread moving forwards over the ground
    patch.x += sx * dt
    patch.y += vy * dt
    let px = -k * patch.x - c * sx
    let py = -k * patch.y - c * vy
    const size = length2(px, py)
    if (size > limit) {
      // The tread slides: the patch stretches no further than the grip can hold.
      const s = limit / size
      px *= s
      py *= s
      patch.x = -px / k
      patch.y = -py / k
    }
    fx = stick * px + (1 - stick) * fx
    fy = stick * py + (1 - stick) * fy
    dfx = stick * c * r + (1 - stick) * dfx
  } else {
    patch.x = 0
    patch.y = 0
  }
  out.fx = fx
  out.fy = fy
  out.dfx = dfx
  out.stick = stick
  return out
}
