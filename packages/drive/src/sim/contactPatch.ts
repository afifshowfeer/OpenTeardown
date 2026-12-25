/**
 * A tyre pressed onto uneven ground: how much load it carries and which way it is pushed (TEST_DRIVE 4.2). No 3D
 * code; nothing here allocates once loaded.
 *
 * The ground under the wheel is a line through the sampled points, in the wheel's own plane: `p` forwards from the
 * wheel's centre, `q` down. All of that line which lies inside the tyre's circle presses on it, each bit like a small
 * spring along its own ray: the deeper it is in the circle, the harder it presses, towards the wheel's centre. So a
 * rock's top is shared over what it touches and the tyre wraps round it.
 *
 * The springs are scaled so that flat ground gives exactly `TYRE.stiffness` per metre of deflection, at any
 * deflection and however the wheel is pitched: what they store together (`energy` below) gives the deflection flat
 * ground would have, and what they push together is measured against flat ground's push at that deflection.
 *
 * With ρ a point's distance from the wheel's centre, the pressure is (r² − ρ²)², close to the depth squared: the
 * tyre stiffens as it is squeezed towards its rim. (With the depth alone a sharp hump was so soft that the town's speed
 * bumps no longer reached the bump stops, TEST_DRIVE 3.2.) Every stretch of ground between two samples then has a closed
 * form, and flat ground comes out exact.
 *
 * Shared at the join (TRUCK.md phase 5): `tyrePatch` makes the model for one vehicle's tyre (its radius, its lines across the
 * tread, the reach of its deflection table); the car's and the truck's were the same code with three numbers apart. Each
 * vehicle keeps its own (aster-a1 contactPatch.ts, titan tyrePatch.ts), with its own `Pressed`.
 */

/** The patch model of one tyre: its radius, m; its lines across the tread, m from the middle (positive to the wheel's left);
 *  how far its deflection table reaches, m. Tables are made once here; nothing allocates after. */
export function tyrePatch(radius: number, across: number[], dMax: number) {
  const r = radius
  /** Seven angles across the bottom of the tyre, −35° to +35° from the lowest point. */
  const ANGLES = 7
  const HALF_ANGLE = (35 * Math.PI) / 180
  const SIN = new Float64Array(ANGLES)
  const COS = new Float64Array(ANGLES)
  for (let j = 0; j < ANGLES; j++) {
    const a = -HALF_ANGLE + (2 * HALF_ANGLE * j) / (ANGLES - 1)
    SIN[j] = Math.sin(a)
    COS[j] = Math.cos(a)
  }
  /** Three lines across the tread, m from its middle (positive to the wheel's left). */
  const ACROSS = across
  const LINES = ACROSS.length

  /** Half the length of the sampled stretch of ground, m: flat ground reaches no further than this. */
  const REACH = r * Math.sin(HALF_ANGLE)

  /** Length of flat ground inside the circle at deflection d. */
  function flatLength(d: number) {
    if (d <= 0) return 0
    return 2 * Math.min(REACH, Math.sqrt(Math.max(0, 2 * r * d - d * d)))
  }

  /** The springs' push summed along flat ground at deflection d (pressure times distance from the centre). */
  function flatPush(d: number) {
    const p = flatLength(d) / 2
    const h = r - d
    const room = r * r - h * h
    const pp = p * p
    return 2 * h * p * (room * room - (2 / 3) * room * pp + 0.2 * pp * pp)
  }

  /** The energy stored by a stretch of straight ground `h` from the wheel's centre, from `s0` to `s1` along it. */
  function energy(h: number, s0: number, s1: number) {
    const rr = r * r, hh = h * h
    const turn = Math.atan2(h * (s1 - s0), hh + s0 * s1)
    const a0 = s0 * s0 * s0, a1 = s1 * s1 * s1
    const d1 = s1 - s0, d3 = (a1 - a0) / 3, d5 = (a1 * s1 * s1 - a0 * s0 * s0) / 5
    return (rr * rr * rr * turn - 3 * rr * rr * h * d1 + 3 * rr * h * (hh * d1 + d3) - h * (hh * hh * d1 + 2 * hh * d3 + d5)) / 6
  }

  /** The same for flat ground at deflection d. */
  function flatEnergy(d: number) {
    const p = flatLength(d) / 2
    return energy(r - d, -p, p)
  }

  // Deflection from energy: the energy grows as d^3.5, so its 3.5th root is almost straight in d and a fine table is exact
  // to a few nanometres.
  const TABLE = 1024
  const D_MAX = dMax
  const S_MAX = flatEnergy(D_MAX) ** (1 / 3.5)
  const DEFLECTION = new Float64Array(TABLE + 1)
  for (let k = 1; k <= TABLE; k++) {
    const want = ((k * S_MAX) / TABLE) ** 3.5
    let lo = 0, hi = D_MAX
    for (let n = 0; n < 60; n++) {
      const mid = (lo + hi) / 2
      if (flatEnergy(mid) < want) lo = mid
      else hi = mid
    }
    DEFLECTION[k] = (lo + hi) / 2
  }

  /** The deflection on flat ground that stores this much. */
  function flatDeflection(stored: number) {
    const f = (Math.pow(stored, 1 / 3.5) / S_MAX) * TABLE
    const k = f >= TABLE ? TABLE - 1 : Math.floor(f)
    return DEFLECTION[k] + (DEFLECTION[k + 1] - DEFLECTION[k]) * (f - k)
  }

  /** What `press` gives back (one object, reused). */
  const Pressed = {
    /** The deflection flat ground would need to store as much, m; 0 when the tyre is in the air. */
    deflection: 0,
    /** How hard it pushes against flat ground at that deflection (1 on the flat): the load is stiffness × deflection × this. */
    share: 0,
    /** Which way the ground pushes, a unit vector: forwards and up in the wheel's plane. */
    forward: 0,
    up: 1,
    /** Where across the tread the load sits, m to the wheel's left. */
    across: 0,
  }

  /**
   * Presses the tyre on the ground. `p` and `q` hold `ANGLES` points (forwards, down from the wheel's centre, m) for
   * each of the `LINES` lines across the tread, one line after the other. False when nothing touches.
   */
  function press(p: Float64Array, q: Float64Array): boolean {
    const rr = r * r
    let stored = 0
    let forward = 0, up = 0
    let side = 0, total = 0
    for (let k = 0; k < LINES; k++) {
      let lf = 0, lu = 0
      for (let j = k * ANGLES, end = j + ANGLES - 1; j < end; j++) {
        // The stretch of ground between two samples: its direction, its distance from the centre, and the part of it
        // inside the circle, measured along it from the point nearest the centre.
        const ep = p[j + 1] - p[j], eq = q[j + 1] - q[j]
        const l = Math.sqrt(ep * ep + eq * eq)
        if (l < 1e-6) continue
        const up0 = ep / l, uq0 = eq / l
        const h = up0 * q[j] - uq0 * p[j]
        const room = rr - h * h
        if (room <= 0) continue
        const half = Math.sqrt(room)
        let s0 = up0 * p[j] + uq0 * q[j]
        let s1 = s0 + l
        if (s0 < -half) s0 = -half
        if (s1 > half) s1 = half
        if (s0 >= s1) continue
        stored += energy(h, s0, s1)
        const a0 = s0 * s0 * s0, a1 = s1 * s1 * s1
        const push = h * (room * room * (s1 - s0) - (2 / 3) * room * (a1 - a0) + 0.2 * (a1 * s1 * s1 - a0 * s0 * s0))
        const e0 = room - s0 * s0, e1 = room - s1 * s1
        const lean = (e0 * e0 * e0 - e1 * e1 * e1) / 6
        // Towards the centre from every point: square to the ground by `push`, back along it by `lean`.
        lf += uq0 * push - up0 * lean
        lu += up0 * push + uq0 * lean
      }
      forward += lf
      up += lu
      const l = Math.sqrt(lf * lf + lu * lu)
      side += l * ACROSS[k]
      total += l
    }
    const l = Math.sqrt(forward * forward + up * up)
    if (!(stored > 1e-18) || !(l > 1e-15)) {
      Pressed.deflection = 0
      Pressed.share = 0
      return false
    }
    const d = flatDeflection(stored / LINES)
    Pressed.deflection = d
    Pressed.share = l / LINES / flatPush(d)
    Pressed.forward = forward / l
    Pressed.up = up / l
    Pressed.across = side / total
    return true
  }
  return { ANGLES, SIN, COS, ACROSS, LINES, flatLength, flatPush, flatEnergy, flatDeflection, Pressed, press }
}
