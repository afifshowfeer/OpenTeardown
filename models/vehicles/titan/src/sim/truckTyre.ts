/**
 * The truck's tyre (TRUCK.md 2.7 and 3.8): the car's tyre force model given the 14.00R20's numbers. No 3D code; nothing here
 * allocates, so it runs in the physics step.
 *
 * The car's `tyreForces` (aster-a1 src/sim/tyre.ts) reads the car's own `TYRE` constant (its radius, nominal load, relaxation
 * lengths, patch spring), so it cannot take the truck's numbers until the join makes them per vehicle (TRUCK.md phase 5). This
 * is a COPY of it, line for line, with the truck's figures from spec.ts; shared at the join. It imports only the car's
 * vehicle-free helpers (`slipCurve`, `isLoose`, `slipPeak`, as TRUCK.md section 0 allows). The three loose-ground helpers it
 * needs (`looseSlide`, `looseRolling`, `patchyGrip`, aster-a1 src/sim/looseGround.ts) are copied below, the rolling one scaled
 * to the truck's tyre. Listed in TRUCK.md section 8.
 *
 * What differs from the car, all from spec.ts TYRE:
 * - grip: the surface's peak and sliding grip × `gripShare` (0.8 on asphalt, as heavy tyres grip less), falling 8 % per doubling
 *   of load from `nominalLoad` (24 kN, a front wheel's static load);
 * - the radius in the slip and the wheel's torque is the loaded rolling radius (0.58 m), as the driveline, brakes and gearbox
 *   use it; the contact patch (tyrePatch.ts) presses the unloaded 0.6 m circle;
 * - relaxation lengths, the walking-pace patch spring, the self-aligning trail (*provisional*: 0.07 m, twice the car's);
 * - rolling resistance: `rollingShare` of the surface's (0.006 on asphalt); on loose ground the sinking part grows with load
 *   from the truck's nominal load, as the car's grows from its own.
 */

import { isLoose, slipCurve, slipPeak, type Patch, type Slip, type TyreForce } from '../../../aster-a1/src/sim/tyre.ts'
import type { SurfaceGrip } from '../../../aster-a1/src/world/ground.ts'
import { TYRE } from '../spec.ts'

export { isLoose, newTyreForce, type Patch, type Slip, type TyreForce } from '../../../aster-a1/src/sim/tyre.ts'

/** The tyre's figures the force model uses (spec.ts TYRE, plus the car's speeds where the truck's are the same). */
export const TRUCK_TYRE = {
  /** Loaded rolling radius, m: slip and the wheel's torque. */
  radius: TYRE.rollingRadius,
  nominalLoad: TYRE.nominalLoad,
  loadSensitivity: TYRE.loadSensitivity,
  gripShare: TYRE.gripShare,
  patchStiffness: TYRE.patchStiffness,
  patchDamping: TYRE.patchDamping,
  /** As the car's: the patch spring takes over completely below the first speed and not at all above the second, m/s. */
  stickSpeed: 0.3,
  slipSpeed: 0.6,
  relaxation: TYRE.relaxation,
  /** As the car's: below this more and more of the slip counts at once, m/s. */
  relaxFrom: 8,
  /** Trail of the lateral force behind the contact centre at small slip, m (readout only). provisional */
  trail: 0.07,
  rollingShare: TYRE.rollingShare,
}

/** Grip available at a load: the surface's peak μ × the truck's share, less 8 % per doubling of load above nominal. */
export function loadedGrip(mu: number, load: number) {
  return mu * TRUCK_TYRE.gripShare * Math.pow(Math.max(load, 1000) / TRUCK_TYRE.nominalLoad, TRUCK_TYRE.loadSensitivity)
}

/** How much of a tyre's movement over the ground is sliding: 0 rolling freely, 1 locked, or spinning on the spot. */
export function slideShare(vx: number, vy: number, omega: number) {
  const rim = omega * TRUCK_TYRE.radius
  return Math.min(1, Math.hypot(rim - vx, vy) / Math.max(Math.hypot(vx, vy), Math.abs(rim), 0.5))
}

// ---------------------------------------------------------------------------------------------------------------------
// Copies of aster-a1 src/sim/looseGround.ts (shared at the join)
// ---------------------------------------------------------------------------------------------------------------------

/** The car's LOOSE_GROUND figures the copies below use, unchanged but for the truck's own rolling and nominal load. */
const LOOSE = {
  /** The tyre's own rolling resistance on a hard road: the share of the car's 0.012 (TYRE.rollingShare). */
  tyreRolling: 0.012 * TYRE.rollingShare,
  /** The car's figure for its own tyre: the surfaces' rolling coefficients are written for it. */
  carTyreRolling: 0.012,
  loadPower: 1 / 3,
  /** Sinking against load counts from the truck's nominal load (the car's counts from its own, 3 kN). provisional */
  nominalLoad: TYRE.nominalLoad,
  slipSinkage: 1.5,
  bank: 0.6,
  bankFrom: 0.3,
  bankTo: 0.9,
  patchy: 0.08,
  patch: 1.7,
}

/** Rolling resistance coefficient on any surface at a load (N) and a slip (0 rolling, 1 locked or spinning). */
export function rollingCoefficient(surface: SurfaceGrip, load: number, slip: number): number {
  if (!isLoose(surface)) return surface.rolling * TRUCK_TYRE.rollingShare
  const L = LOOSE
  const sink = Math.pow(Math.max(load, 1000) / L.nominalLoad, L.loadPower) * (1 + L.slipSinkage * (slip > 1 ? 1 : slip))
  return L.tyreRolling + Math.max(0, surface.rolling - L.carTyreRolling) * sink
}

/** Sliding grip on loose ground, given how much of the tyre's movement over it is sliding (0 to 1). (Copy.) */
export function looseSlide(peak: number, slide: number, sliding: number): number {
  const L = LOOSE
  const t = (sliding - L.bankFrom) / (L.bankTo - L.bankFrom)
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return slide + (peak - slide) * L.bank * c * c * (3 - 2 * c)
}

/** A number from -1 to 1 for a point of a whole-number grid, always the same (integer hash). (Copy.) */
function hash(i: number, j: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + 8608) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h & 0xffff) / 32767.5 - 1
}

/** Factor on the grip at (x, y): 1 ± patchy, smooth, the same every time (the car's, so both feel the same patches). (Copy.) */
export function patchyGrip(x: number, y: number): number {
  const fx = x / LOOSE.patch, fy = y / LOOSE.patch
  const i = Math.floor(fx), j = Math.floor(fy)
  let u = fx - i, v = fy - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  const n = a + u * (b - a) + v * (c - a) + u * v * (a - b - c + d)
  return 1 + LOOSE.patchy * n
}

// ---------------------------------------------------------------------------------------------------------------------
// The force model: a copy of the car's tyreForces with the truck's figures
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The forces on one tyre (as the car's `tyreForces`). `vx`, `vy`: the contact patch's velocity along and across the wheel,
 * m/s; `omega`: wheel speed, rad/s; `load`: Fz, N. The patch spring's stretch and the slip taken up are advanced by `dt`
 * (pass 0 to only evaluate). `grip`: how well this very spot grips (1 = as the surface says).
 */
export function truckTyreForces(
  out: TyreForce,
  load: number,
  vx: number,
  vy: number,
  omega: number,
  surface: SurfaceGrip,
  patch: Patch,
  dt: number,
  slip?: Slip,
  grip = 1,
): TyreForce {
  const T = TRUCK_TYRE
  const r = T.radius
  if (load <= 0) {
    out.fx = out.fy = out.dfx = out.aligning = out.stick = 0
    out.kappa = 0
    out.alpha = 0
    patch.x = patch.y = 0
    if (slip) slip.kappa = slip.tan = 0
    return out
  }
  const mu = loadedGrip(surface.peak, load) * grip
  const limit = mu * load
  const loose = isLoose(surface)
  const peak = slipPeak(surface)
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
    const slide = (loose ? looseSlide(surface.peak, surface.slide, slideShare(vx, vy, omega)) : surface.slide)
    const f = limit * slipCurve(rho, surface.peak > 0 ? slide / surface.peak : 1)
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
    const size = Math.hypot(px, py)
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
