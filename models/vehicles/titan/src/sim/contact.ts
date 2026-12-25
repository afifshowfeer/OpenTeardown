/**
 * The contact rule for the truck's body, axles and beams against the ground and solids: a COPY of task 10's rule in the car's
 * vehicle.ts (PERF_PHYSICS_REVAMP decision 5), taken from task 10 phase 1's working tree on 2026-12-24 (mod 2/OpenTeardown-perf,
 * not yet merged). Shared at the join (TRUCK.md phase 5): then this file goes and the truck uses packages/drive's. Until then,
 * when task 10 changes the original, this copy takes the change too (TRUCK.md section 8, "Copies").
 *
 * Kept as in the car, word for word where it could be: `CONTACT` (the budgets and the push-out), `groundTouch` (a face or the
 * ground under the body), `lookAgain` (how long a clear point may be left), `invMass`, and `solidPush` with its helpers (the way
 * out of a box, cylinder, boulder or wall, kept while a point stays in). Only these differ: the module's own state (`sideZ`,
 * `solidWay`, `solidWas` in the car) is the one object `SOLID`, so the chassis can set it; `length2` and `length3` are here;
 * the car-only buffers (`cf`, `hullAt`, the clear-out's reach) are left out. The forces (`contactForces` in the car) are in
 * chassis.ts, as the truck has more than one body. No 3D code; nothing here allocates.
 */

import type { Ground, HullSolid, Solid } from '../../../aster-a1/src/world/ground.ts'

export const length2 = (x: number, y: number) => Math.sqrt(x * x + y * y)
export const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z)

/**
 * One rule for every contact of the body, the ground's and the solids' (task 10 phase 1; PERF_PHYSICS_REVAMP decision 5).
 * Each touching point is a spring and damper on how deep it is, but
 * - all the contacts' damping together takes at most `damping` of an approach speed in one step (h·Σ c/m, m each contact's
 *   effective mass), their springs stay within `stiffness` (h²·Σ k/m) and their friction within `friction`: below these the
 *   explicit 1 kHz step is stable however many points touch;
 * - a spring pushes its point out no faster than `pushOut`, and coming apart gives back only its contact's `rebound`, so a
 *   point found deep is eased out, never thrown;
 * - nothing caps the push otherwise, so a landing truck stops at the ground, not half a metre into it;
 * - a point found deeper than `net` is moved out at once and counted (`Chassis.rescues`): the safety net, never needed;
 * - a body point resting on the ground holds by static friction (it gives at most `stick` before it slides) up to its
 *   friction times its load.
 * Figures *provisional* (task 10, 2026-12-24).
 */
export const CONTACT = {
  damping: 0.5,
  stiffness: 1,
  friction: 0.5,
  pushOut: 1,
  /** Separating speed over which a contact's spring falls to its rebound share, m/s (smooth, so a resting contact does not chatter). */
  parting: 0.05,
  /** Sliding speed below which friction fades in, m/s. */
  slide: 0.05,
  /** How far a resting body point gives along the ground before its friction lets go, m: it holds, it does not creep. */
  stick: 0.005,
  net: 0.5,
  /** The body's ends' speed changing by more than this in one step, m/s, cancels every point's look-ahead (`lookAgain`). */
  jolt: 0.1,
}

/** Shared result of `groundTouch`: the ground's normal (world), how deep the point is along it, m, and the kind of touch (1 under, 2 face). */
export const touch = new Float64Array(5)
/** How far round a new touch the ground is looked at to tell a step's face from ground under the body, m. */
export const INWARD = 0.1
/** How far ahead (along the point's own path) the ground is looked at before a point is left alone a while, m. */
export const AHEAD = 0.3
/** Within this of the ground a body point looks over its whole patch, m. */
export const NEAR = 0.15
/** A new touch deeper than this came in sideways (at 1 kHz a point would have to come down at 50 m/s), m. */
export const NEW_DEEP = 0.05

/**
 * How the ground meets a body point at (px, py, pz), with the ground at hp above it there (hp > pz) and the car's middle at
 * (cx, cy). `was` is how the point touched last step (0 not, 1 ground under the body, 2 a face). Fills `touch`: the normal,
 * the depth along it and the kind; the force is the contact rule's (`contactForces`).
 *
 * A face is told by looking round the point, on the car's side of it (never out through the far side of a thin bank), for
 * where the ground is below the point: within 10 cm for a new touch, and as far as 0.8 m for a face it was already on or a new
 * touch deeper than a point comes down in a step (`NEW_DEEP`: it came in sideways, over a step's edge). The way out is the
 * middle of the ways the ground is low, which is square to the face: a car scraping along a step's side is pushed off it, not
 * back along it. The ground rises outward with the slope between the two, and on a face steeper than 2:1 the depth is how far
 * the point is past the face's edge (found by halving). Otherwise the point is over ground that runs on under the body (a rock
 * under the floor): its normal comes from the slope round the point, and the depth from the height. A touch keeps its kind
 * while it lasts: a bumper driven deep into a step at speed still meets a face, and is not pushed up onto it.
 *
 * Before (task 10 phase 1) the way out was always towards the car's middle, looked at 10 cm in: scraping along the side of the
 * ramp at (40, -76), that ran along the face, so it was taken for ground under the body, 0.84 m deep (the safety net, and 13
 * falls of a 150 km fuzz there), or it pushed the car back along the face and let it in 8 cm.
 */
export function groundTouch(ground: Ground, px: number, py: number, pz: number, hp: number, cx: number, cy: number, was: number) {
  let mx = cx - px, my = cy - py
  const dl = length2(mx, my)
  mx /= dl || 1
  my /= dl || 1
  let reach = 0, inside = 0, nx = 0, ny = 0, hi = hp
  if (was !== 1) {
    const far = was === 2 || (was === 0 && hp - pz > NEW_DEEP) ? 8 * INWARD : INWARD
    for (let r = INWARD / 4; r <= far + 1e-9; r *= 2) {
      let sx = 0, sy = 0, low = Infinity, lx = 0, ly = 0
      for (let a = 0; a < 16; a++) {
        const ax = AROUND[2 * a], ay = AROUND[2 * a + 1]
        if (ax * mx + ay * my < -1e-9) continue
        const ht = ground.height(px + r * ax, py + r * ay)
        if (ht < pz) {
          sx += ax; sy += ay
          if (ht < low) { low = ht; lx = ax; ly = ay }
        }
      }
      if (low < Infinity) {
        const sl = length2(sx, sy)
        nx = sl > 1e-6 ? sx / sl : lx
        ny = sl > 1e-6 ? sy / sl : ly
        hi = ground.height(px + r * nx, py + r * ny)
        // Where the low ways are not all on one side (a corner), the lowest of them.
        if (hi >= pz) { nx = lx; ny = ly; hi = low }
        reach = r
        break
      }
      inside = r
    }
  }
  if (reach > 0) {
    // A face: the ground rises from (outward) to the point by k per metre.
    const k = (hp - hi) / reach
    const l = Math.sqrt(1 + k * k)
    touch[0] = (k * nx) / l
    touch[1] = (k * ny) / l
    touch[2] = 1 / l
    if (k > 2 || inside > 0) {
      // Steep: how far past the face's edge, along the way out, by halving between the last high look and the low one.
      let a = inside, b = reach
      for (let j = 0; j < 6; j++) {
        const m = (a + b) / 2
        if (ground.height(px + m * nx, py + m * ny) > pz) a = m
        else b = m
      }
      touch[3] = ((a + b) / 2) * k / l
    } else touch[3] = (hp - pz) / l
    touch[4] = 2
  } else {
    // Ground under the body: its slope round the point.
    const e = 0.04
    const gx = (ground.height(px + e, py) - ground.height(px - e, py)) / (2 * e)
    const gy = (ground.height(px, py + e) - ground.height(px, py - e)) / (2 * e)
    const l = Math.sqrt(1 + gx * gx + gy * gy)
    touch[0] = -gx / l
    touch[1] = -gy / l
    touch[2] = 1 / l
    touch[3] = (hp - pz) / l
    touch[4] = 1
  }
}

/** Sixteen ways round, (cos, sin), for `groundTouch`. */
export const AROUND = new Float64Array(32).map((_, i) => (i % 2 ? Math.sin : Math.cos)((Math.PI / 8) * (i >> 1)))

/**
 * The body's inverse effective mass at offset (rx, ry, rz) from its centre of mass along the unit direction (dx, dy, dz),
 * both world, 1/kg: how fast a push there along that way moves the point. Across the body's up axis the whole car moves,
 * along it the sprung mass (as `integrate`); the turning through the body's moments of inertia (pitch, yaw, roll).
 */
export function invMass(R: Float64Array, M: number, Ms: number, Ix: number, Iy: number, Iz: number,
  rx: number, ry: number, rz: number, dx: number, dy: number, dz: number) {
  const du = R[1] * dx + R[4] * dy + R[7] * dz
  const ux = ry * dz - rz * dy, uy = rz * dx - rx * dz, uz = rx * dy - ry * dx
  const b0 = R[0] * ux + R[3] * uy + R[6] * uz, b1 = R[1] * ux + R[4] * uy + R[7] * uz, b2 = R[2] * ux + R[5] * uy + R[8] * uz
  return (1 - du * du) / M + (du * du) / Ms + (b0 * b0) / Ix + (b1 * b1) / Iy + (b2 * b2) / Iz
}

/**
 * Steps (of h seconds) a body point clear of the ground can be left alone: until it could have come down by its
 * clearance, or gone AHEAD along its path, whichever is sooner, and no more than 30. The clearance counts the ground
 * where the point will be then too, so a step or a rock just ahead is seen in time. Every step while within 5 mm.
 */
export function lookAgain(ground: Ground, px: number, py: number, pz: number, hp: number, vx: number, vy: number, vz: number, h: number): number {
  const vh = length2(vx, vy)
  let n = Math.min(30, Math.floor(AHEAD / (vh * h + 1e-9)))
  if (n < 1) return 1
  const ha = ground.height(px + vx * n * h, py + vy * n * h)
  const clear = pz - Math.max(hp, ha) - 0.005
  if (clear <= 0) return 1
  n = Math.min(n, Math.floor(clear / ((Math.abs(vz) + 1) * h)))
  return n < 1 ? 1 : n
}

/** How far down from the hull's points the body's sides reach, m: what a boulder or a stump shorter than the bumper meets. */
export const BODY_SIDE = 0.3
/**
 * The state `solidPush` reads (in the car three module variables):
 * - `sideZ`: how far down from a point the body's side reaches, as a height (in the car BODY_SIDE × the up axis's height, set
 *   at the start of each step). The truck's points cover its parts' bottoms as well as their tops (chassisPoints.ts), so the
 *   chassis sets it to 0: nothing reaches below a drawn point.
 * - `way`: the way out `solidPush` must take (the chassis keeps it while a point stays in a solid), −1 to choose: a box's side
 *   0 +x, 1 −x, 2 +y, 3 −y (its own axes); 4 up through the top; 5 a cylinder's or a boulder's side; 6 the same, come into from
 *   beyond its middle as the body's centre sees it; 16 + i the side of a wall's segment i.
 * - `was`: how deep that point was in that solid last step (0 when it was not).
 */
export const SOLID = { sideZ: BODY_SIDE, way: -1, was: 0 }

/** Shared result of `solidPush`: outward direction (x, y), depth, 1 when the way out is up through the top; for a box, its
 *  other side's way out (x, y) and depth (−1 if none); the way used, and the box's other side (as `SOLID.way`). */
export const push = new Float64Array(9)


/**
 * How far the point (px, py, pz) is inside a solid, and which way out. A point coming in goes out by the side or the top
 * nearest to it then (of a box's sides only those facing the car's centre (cx, cy), so a fast car is never pushed out
 * through the far side of a thin wall), and `findContacts` keeps that way while it stays in (`SOLID.way`): a car come down
 * onto a house, a sheepfold or a boulder is held up by its top, one driven into its side is pushed back out of the side.
 * Before, the way out was always sideways, towards the car's centre: a car come down on a boulder was shoved off by as much
 * as the boulder's width, and a corner 9 cm past a house's side was pushed out through its front, 0.9 m away. Fills
 * `push`; false if outside.
 */
export function solidPush(s: Solid, px: number, py: number, pz: number, cx: number, cy: number): boolean {
  push[3] = 0
  push[6] = -1
  if (s.shape === 'hull') return hullPush(s, px, py, pz, cx, cy)
  if (s.shape === 'ellipsoid') {
    const [ex, ey, ez] = s.centre
    const [a, b, c] = s.radii
    if ((px - ex) * (px - ex) + (py - ey) * (py - ey) > Math.max(a * a, b * b) || pz < ez - c) return false
    // The body's side reaches down from the point: it meets the boulder where that is widest within reach.
    const up = Math.max(pz - SOLID.sideZ, Math.min(pz, ez)) - ez
    const wide = 1 - (up * up) / (c * c)
    if (wide <= 0) return false
    const c0 = Math.cos(s.yaw), s0 = Math.sin(s.yaw)
    const w = Math.sqrt(wide), hx = a * w, hy = b * w
    const lx = c0 * (px - ex) + s0 * (py - ey), ly = -s0 * (px - ex) + c0 * (py - ey)
    const rho = length2(lx / hx, ly / hy)
    if (rho >= 1) return false
    // Out along the way its side faces there; a point already in and now past its middle, out towards the car (so a fast
    // car is not pushed out through the far side), unless the car's middle is over it too (a boulder under the car). A point just come in goes the nearest way: a car's side come down on a
    // stump from above, or one that slipped past it, is not shoved its whole width sideways (phase 1: the safety net at
    // (276, 498), a tipped car dropping onto a stump, 0.7 m).
    const ox = c0 * (cx - ex) + s0 * (cy - ey), oy = -s0 * (cx - ex) + c0 * (cy - ey)
    // Only a point that came in on the car's side (5) and was deep last step is ever past it (it moves a few centimetres a step):
    // one come in from beyond (6) goes out the way it came, and one just under the surface the nearest way, whichever side of
    // the middle the car's centre now is. Before (phase 1, fuzz), the tail of a car whose rear half came down over a boulder,
    // met by it from behind, was sent out at once through the whole boulder towards the car's centre, 1 m (at (84, 266), and 8
    // more), and so was a corner 4 cm into a small boulder that the spinning car's centre swung round past (at (-331, 18)): the
    // safety net.
    const behind = lx * ox + ly * oy < 0
    const past = rho < 1e-6 || (SOLID.way === 5 && behind && SOLID.was > 0.5 * Math.min(hx, hy) && length2(ox / hx, oy / hy) > 1)
    const qx = past ? ox : lx, qy = past ? oy : ly
    const ro = length2(qx / hx, qy / hy) || 1
    let nx = qx / (hx * hx), ny = qy / (hy * hy)
    const nl = length2(nx, ny) || 1
    nx /= nl
    ny /= nl
    // How far inside: from its outline in that direction, measured along the way out.
    push[2] = ((qx / ro - lx) * nx + (qy / ro - ly) * ny)
    push[0] = c0 * nx - s0 * ny
    push[1] = s0 * nx + c0 * ny
    if (push[2] <= 0) return false
    // Or up onto the dome, for the body's side reaching down from the point: out square to the dome there, so a car pressed
    // against its flank is pushed off it as well as up (before, straight up only: a car driven slowly against a boulder at
    // (-397, -36) went on into its flank, 0.5 m, the safety net).
    const dome = 1 - (lx / a) * (lx / a) - (ly / b) * (ly / b)
    const zs = dome > 0 ? c * Math.sqrt(dome) : 0
    sideOrTop(dome > 0 ? ez + zs + SOLID.sideZ - pz : Infinity, SOLID.way === 6 || (SOLID.way === -1 && behind) ? 6 : 5)
    if (push[7] === 4) {
      let gx = lx / (a * a), gy = ly / (b * b), gz = zs / (c * c)
      const gl = length3(gx, gy, gz) || 1
      gx /= gl
      gy /= gl
      gz /= gl
      push[0] = c0 * gx - s0 * gy
      push[1] = s0 * gx + c0 * gy
      push[3] = gz
      push[2] *= gz
    }
    return true
  }
  if (s.shape === 'cylinder') {
    if (pz < s.z0 || pz - SOLID.sideZ > s.z1) return false
    let dx = px - s.x
    let dy = py - s.y
    const d = length2(dx, dy)
    if (d >= s.radius) return false
    // Out the nearest way; a point already in and past the trunk's middle, out on the car's side (as a boulder's).
    const ox = cx - s.x, oy = cy - s.y
    const ol = length2(ox, oy) || 1
    const behind = dx * ox + dy * oy < 0
    if (d < 1e-6 || (SOLID.way === 5 && behind && SOLID.was > 0.5 * s.radius && ol > s.radius)) {
      dx = ox / ol
      dy = oy / ol
      push[2] = s.radius + Math.max(0, -( (px - s.x) * dx + (py - s.y) * dy))
    } else {
      dx /= d
      dy /= d
      push[2] = s.radius - d
    }
    push[0] = dx
    push[1] = dy
    // Or up onto its top, for the body's side reaching down from the point (a stump a tipped car comes down on).
    sideOrTop(s.z1 - pz + SOLID.sideZ, SOLID.way === 6 || (SOLID.way === -1 && behind) ? 6 : 5)
    return true
  }
  if (s.shape === 'box') {
    const [bx, by, bz] = s.centre
    const [sx, sy, sz] = s.size
    // The body's side reaches down from the point (BODY_SIDE): before, a stone wall standing 0.43 m out of a slope passed
    // under the hull's points, and the car drove onto it and straddled it.
    if (pz < bz - sz / 2 || pz - SOLID.sideZ > bz + sz / 2) return false
    // Outside the circle round it.
    if ((px - bx) * (px - bx) + (py - by) * (py - by) > (sx * sx + sy * sy) / 4) return false
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
    const lx = c * (px - bx) + sn * (py - by)
    const ly = -sn * (px - bx) + c * (py - by)
    const hx = sx / 2, hy = sy / 2
    if (Math.abs(lx) >= hx || Math.abs(ly) >= hy) return false
    const top = bz + sz / 2
    const ox = c * (cx - bx) + sn * (cy - by)
    const oy = -sn * (cx - bx) + c * (cy - by)
    const fx = ox >= 0 ? 0 : 1, fy = oy >= 0 ? 2 : 3
    if (SOLID.way === 4) {
      boxSide(4, c, sn, lx, ly, hx, hy, top, pz)
      return true
    }
    if (SOLID.way >= 0) {
      // Still in: the side it came in by, unless the other side facing the car is less than half as deep (a corner that
      // caught the end of the next box of a wall by a centimetre is not driven along inside it): `findContacts` decides.
      const other = SOLID.way < 2 ? fy : fx
      boxSide(other, c, sn, lx, ly, hx, hy, top, pz)
      const ax = push[0], ay = push[1], ad = push[2]
      boxSide(SOLID.way, c, sn, lx, ly, hx, hy, top, pz)
      if (ad < 0.5 * push[2]) { push[4] = ax; push[5] = ay; push[6] = ad; push[8] = other }
      return true
    }
    // Coming in: the nearer of the two sides facing the car, and the other (for a wall built of boxes), or the top.
    const inX = hx - (fx === 0 ? lx : -lx), inY = hy - (fy === 2 ? ly : -ly)
    const face = inX < inY ? fx : fy, other = inX < inY ? fy : fx
    boxSide(other, c, sn, lx, ly, hx, hy, top, pz)
    push[4] = push[0]; push[5] = push[1]; push[6] = push[2]; push[8] = other
    boxSide(face, c, sn, lx, ly, hx, hy, top, pz)
    if (top - pz + SOLID.sideZ < push[2]) {
      boxSide(4, c, sn, lx, ly, hx, hy, top, pz)
      push[6] = -1
    }
    return true
  }
  // Wall: a polyline with a thickness.
  const pts = s.points
  const half = s.thickness / 2
  let found = false
  let bestDepth = 0
  let bestTop = Infinity
  let bestSeg = 0
  // Nothing further than this from a segment can touch it (the tests below): most of a long barrier ends here.
  const reach = s.thickness + 1.5
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[i], p1 = pts[i + 1]
    const x0 = p0[0], x1 = p1[0]
    if ((px < x0 - reach && px < x1 - reach) || (px > x0 + reach && px > x1 + reach)) continue
    const y0 = p0[1], y1 = p1[1]
    if ((py < y0 - reach && py < y1 - reach) || (py > y0 + reach && py > y1 + reach)) continue
    const z0 = p0[2], z1 = p1[2]
    const ex = x1 - x0, ey = y1 - y0
    const len2 = ex * ex + ey * ey
    if (len2 < 1e-9) continue
    const t = Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / len2))
    const base = z0 + (z1 - z0) * t
    if (pz < base || pz - SOLID.sideZ > base + s.height) continue
    const len = Math.sqrt(len2)
    // Normal to the segment, on the car's side.
    let nx = -ey / len, ny = ex / len
    if ((cx - x0) * nx + (cy - y0) * ny < 0) {
      nx = -nx
      ny = -ny
    }
    const along = t * len
    if (along <= 0 && (px - x0) * ex + (py - y0) * ey < -half * len) continue
    if (along >= len && (px - x1) * ex + (py - y1) * ey > half * len) continue
    const signed = (px - x0) * nx + (py - y0) * ny
    const depth = half - signed
    if (depth <= 0 || depth > s.thickness + 1.5) continue
    // Past a segment's end only its thickness counts: before, at a corner (30, -62 by the old quarry), a point 1.2 m past the
    // end of the next segment's line was taken to be 1.2 m into it.
    if ((along <= 0 || along >= len) && signed < -half) continue
    // Past its far side it holds only a point already pushing on it, this segment (one going through it: at 1 kHz none passes a
    // wall unseen). One first found there came over the top (a nose come down behind a low wall on a bank): not this wall's.
    // Before (phase 1), on the wall at all: a corner sliding off the end of the yard wall's east side at (-29, -40) was claimed
    // by its north side, 1.1 m behind it, 1.13 m deep, the safety net.
    if (signed < -half && SOLID.way !== 16 + i) continue
    // The shallowest: at a corner, the segment whose line the car is merely beside does not claim the point.
    if (!found || depth < bestDepth) {
      found = true
      bestDepth = depth
      bestSeg = i
      push[0] = nx
      push[1] = ny
      push[2] = depth
    }
    // Over the wall itself, its top is a way out too (a car's nose come down onto a low wall on a bank).
    if (signed >= -half) bestTop = Math.min(bestTop, base + s.height - pz + SOLID.sideZ)
  }
  if (found) sideOrTop(bestTop, 16 + bestSeg)
  return found
}

/**
 * A drawn object's hull (task 10's collision for everything: an upright prism over a convex footprint): out through the
 * nearest side facing the truck's middle, or up through its top; a point still in keeps the side it came in by (`SOLID.way`
 * 16 + i), the next facing side offered when much shallower. The car's `hullPush` (vehicle.ts), copied (shared at the join).
 */
function hullPush(s: HullSolid, px: number, py: number, pz: number, cx: number, cy: number): boolean {
  if (pz < s.z0 || pz - SOLID.sideZ > s.z1) return false
  if ((px - s.x) * (px - s.x) + (py - s.y) * (py - s.y) > s.r * s.r) return false
  const pl = s.planes, n = pl.length / 3
  const ox = cx - s.x, oy = cy - s.y
  let anyFacing = false
  for (let i = 0; i < n; i++) {
    if (pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py <= 0) return false
    if (pl[3 * i] * ox + pl[3 * i + 1] * oy > 0) anyFacing = true
  }
  const top = s.z1 - pz + SOLID.sideZ
  let face = -1, faceD = Infinity, other = -1, otherD = Infinity
  for (let i = 0; i < n; i++) {
    if (anyFacing && pl[3 * i] * ox + pl[3 * i + 1] * oy <= 0) continue
    const d = pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py
    if (d < faceD) { other = face; otherD = faceD; face = i; faceD = d }
    else if (d < otherD) { other = i; otherD = d }
  }
  push[3] = 0
  push[6] = -1
  if (SOLID.way === 4) {
    push[0] = 0; push[1] = 0; push[2] = top; push[3] = 1; push[7] = 4
    return true
  }
  if (SOLID.way >= 16 && SOLID.way - 16 < n) {
    const i = SOLID.way - 16
    push[0] = pl[3 * i]; push[1] = pl[3 * i + 1]; push[2] = pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py; push[7] = SOLID.way
    const alt = face === i ? other : face, altD = face === i ? otherD : faceD
    if (alt >= 0 && altD < 0.5 * push[2]) { push[4] = pl[3 * alt]; push[5] = pl[3 * alt + 1]; push[6] = altD; push[8] = 16 + alt }
    return true
  }
  if (face < 0) return false
  if (top < faceD) {
    push[0] = 0; push[1] = 0; push[2] = top; push[3] = 1; push[7] = 4
    return true
  }
  push[0] = pl[3 * face]; push[1] = pl[3 * face + 1]; push[2] = faceD; push[7] = 16 + face
  if (other >= 0) { push[4] = pl[3 * other]; push[5] = pl[3 * other + 1]; push[6] = otherD; push[8] = 16 + other }
  return true
}

/** The way out of a box through side `f` (as `SOLID.way`), for the point at (lx, ly) in its own axes, into `push`. */
function boxSide(f: number, c: number, sn: number, lx: number, ly: number, hx: number, hy: number, top: number, pz: number) {
  const nx = f === 0 ? 1 : f === 1 ? -1 : 0, ny = f === 2 ? 1 : f === 3 ? -1 : 0
  push[0] = c * nx - sn * ny
  push[1] = sn * nx + c * ny
  push[2] = f === 4 ? top - pz + SOLID.sideZ : f < 2 ? hx - nx * lx : hy - ny * ly
  push[3] = f === 4 ? 1 : 0
  push[7] = f
}

/** A cylinder, a boulder or a wall: out of the side already in `push` (kept as `side`: 5, 6 or a wall's 16 + i), or up through
 *  the top with the point `depth` under it: as `SOLID.way` says, else the nearer. */
function sideOrTop(depth: number, side: number) {
  if (Number.isFinite(depth) && (SOLID.way === 4 || (SOLID.way < 5 && depth < push[2]))) {
    push[0] = 0
    push[1] = 0
    push[2] = depth
    push[3] = 1
    push[7] = 4
  } else push[7] = side
}

