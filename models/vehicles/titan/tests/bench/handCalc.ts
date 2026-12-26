/**
 * Phase 0's hand calculations (TRUCK.md section 6, phase 0 step 3), worked from src/spec.ts alone: closed-form figures,
 * plus two tiny quasi-static integrations where a formula would hide too much (0 to 60 km/h, filling the air tanks).
 * They check the specification against section 4's targets before any simulation exists; tests/spec.test.ts asserts them,
 * and `npm run bench -w @openteardown/titan -- spec` writes them into docs/SPEC.md between its calc markers.
 *
 * Simplifications are named where they are made. Nothing here is used by the simulation.
 */

import {
  AERO, AIR, AXLE_RATIO, AXLE_Z, BALLAST, BRAKES, CHASSIS, CLUTCH, DRIVELINE, ENGINE, ENGINE_BRAKE, FORWARD, G, GEARBOX, GEOMETRY,
  MASS, REVERSE, STEERING, SUSPENSION, TARGETS, TURBO, TYRE, gearboxRatio, type MainGear, type Range, type Split,
} from '../../src/spec.ts'
import { ballastPart, sprungProps, wholeProps, type MassProps } from '../../src/sim/massProps.ts'
import { lookup, RPM } from '../../src/sim/table.ts'

export interface CalcTable {
  id: string
  title: string
  note?: string
  head: string[]
  rows: (string | number)[][]
}

export interface Calc {
  tables: CalcTable[]
  /** Single figures by name, for the tests. */
  fig: Record<string, number>
}

const r = TYRE.rollingRadius
const ROLLING = 0.012 * TYRE.rollingShare // asphalt's rolling coefficient for the car, times the truck tyre's share
const deg = (rad: number) => (rad * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
const f = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–')
const pct = (grade: number, d = 0) => (Number.isFinite(grade) ? `${(grade * 100).toFixed(d)} %` : '∞')

/** The brakes' lag as one time constant, s: what the valves and pipes of BRAKES.valves amount to. */
const LAG = 0.1

/** Full-load torque with full boost, before the governor, N·m. */
export function fullTorque(rpm: number) {
  return lookup(ENGINE.torqueCurve.rpm, ENGINE.torqueCurve.nm, rpm)
}

/** Driveline efficiency through a gear: every mesh and the three differentials in the path. */
export function efficiency(lever: MainGear, range: Range, split: Split) {
  const m = GEARBOX.meshes
  const meshes = (lever === 'R' ? 3 : 2) + (range === 'low' ? m.rangeLow : m.rangeHigh) + (split === 'lo' ? m.splitLo : m.splitHi) +
    DRIVELINE.meshes.transfer + DRIVELINE.meshes.crown + DRIVELINE.meshes.hub
  return (1 - GEARBOX.meshLoss) ** meshes * (1 - DRIVELINE.diffLoss) ** 3
}

/** Road speed, km/h, at an engine rpm in a gearbox ratio. */
export function kmh(rpm: number, ratio: number) {
  return ((rpm / RPM) / (ratio * AXLE_RATIO)) * r * 3.6
}

/** Peak grip of a tyre at a load, dry asphalt: 0.8 at the nominal load, 8 % less per doubling (and more per halving), as tyre.ts. */
export function grip(load: number) {
  return TYRE.gripShare * Math.pow(Math.max(load, 200) / TYRE.nominalLoad, TYRE.loadSensitivity)
}

/** The steepest grade (rise over run) a force can climb against a weight, with rolling resistance. */
function gradeFor(force: number, weight: number) {
  const a = force / weight
  const k = Math.hypot(1, ROLLING)
  if (a >= k) return Infinity
  return Math.tan(Math.asin(a / k) - Math.atan(ROLLING))
}

/** Front pair (axles 1-2) and the bogie as two supports: their Z, and the span. */
const zFront = (AXLE_Z[0] + AXLE_Z[1]) / 2
const zBogie = GEOMETRY.bogieZ
const span = zFront - zBogie

/** Static axle loads (kg) with the front axles' springs preloaded to share equally (design), from a centre of mass Z. */
function pairLoads(mass: number, zcg: number) {
  const front = (mass * (zcg - zBogie)) / span
  return [front / 2, front / 2, (mass - front) / 2, (mass - front) / 2]
}

// Effective vertical rates, springs in series with the tyres, N/m.
const frontSide = 1 / (1 / SUSPENSION.frontSpring + 1 / TYRE.stiffness)
const rearSideAt = (k: number) => 1 / (1 / k + 1 / (2 * TYRE.stiffness))

/**
 * The ballast's load shared between axle 1, axle 2 and the bogie, as a rigid frame on three springy supports (statically
 * indeterminate: the springs decide). The bogie's spring is progressive, so the solve repeats with its secant rate.
 */
function ballastShare(mass: number, zb: number): [number, number, number, number] {
  if (mass <= 0) return [0, 0, 0, 0]
  const P = mass * G
  let kb = 2 * rearSideAt(SUSPENSION.rearSpring)
  let share: [number, number, number, number] = [0, 0, 0, 0]
  for (let it = 0; it < 30; it++) {
    // With the load-sharing rockers (CHASSIS.frontRocker) the front pair is one spring midway between its axles, split evenly.
    const pair = CHASSIS.frontRocker.on !== 0
    const k = pair ? [4 * frontSide, kb] : [2 * frontSide, 2 * frontSide, kb]
    const z = pair ? [(AXLE_Z[0] + AXLE_Z[1]) / 2, zBogie] : [AXLE_Z[0], AXLE_Z[1], zBogie]
    let s0 = 0, s1 = 0, s2 = 0
    for (let i = 0; i < k.length; i++) {
      s0 += k[i]
      s1 += k[i] * z[i]
      s2 += k[i] * z[i] * z[i]
    }
    // [s0 s1; s1 s2] [w; θ] = [P; P zb]
    const det = s0 * s2 - s1 * s1
    const w = (P * s2 - s1 * P * zb) / det
    const th = (s0 * P * zb - s1 * P) / det
    const Fz = z.map((zi, i) => k[i] * (w + th * zi))
    const F = pair ? [Fz[0] / 2, Fz[0] / 2, Fz[1]] : Fz
    share = [F[0] / G, F[1] / G, F[2] / 2 / G, F[2] / 2 / G]
    // Secant rate of the progressive spring over the extra deflection at the trunnion (per side).
    const springDefl = F[2] / 2 / SUSPENSION.rearSpring
    let d = springDefl
    for (let j = 0; j < 10; j++) d = F[2] / 2 / (SUSPENSION.rearSpring * (1 + (SUSPENSION.rearProgressive * d) / 2))
    const secant = F[2] / 2 / d
    kb = 2 * rearSideAt(secant)
  }
  return share
}

/** Axle loads, kg, for a ballast setting: the empty table (spec) plus the ballast's share. */
export function axleLoads(ballast: number) {
  const empty = MASS.axleLoad
  const b = ballastPart(ballast)
  const add = b ? ballastShare(b.mass, BALLAST.z) : [0, 0, 0, 0]
  return empty.map((l, i) => l + add[i])
}

/** Rear spring rate at the trunnion with `extra` m of deflection past the empty static. */
const rearRate = (extra: number) => SUSPENSION.rearSpring * (1 + SUSPENSION.rearProgressive * Math.max(0, extra))

export function handCalc(): Calc {
  const tables: CalcTable[] = []
  const fig: Record<string, number> = {}
  const empty = wholeProps(0)
  const laden = wholeProps(2)
  const Wempty = MASS.total * G
  const Wladen = laden.mass * G

  // ---- Masses and inertia from the parts --------------------------------------------------------------------------
  const sprung0 = sprungProps(0)
  const sprung2 = sprungProps(2)
  const loadsFromParts = pairLoads(empty.mass, empty.cg[2])
  const row = (name: string, p: MassProps) => [name, f(p.mass), f(p.cg[2], 3), f(p.cg[1], 3), f(p.roll), f(p.pitch), f(p.yaw), f(p.yz)]
  tables.push({
    id: 'mass',
    title: 'Mass, centre of mass and inertia, summed from the parts table',
    note: 'Inertia about the centre of mass: roll about Z, pitch about X, yaw about Y; Iyz is the roll-yaw product (the principal roll ' +
      `axis is tipped nose down by ${f(deg(0.5 * Math.atan2(2 * sprung0.yz, sprung0.yaw - sprung0.roll)), 1)}°). Z is from the ` +
      'origin midway between axles 1 and 4; axle 1 is at +3.10 m. The body is the sprung mass.',
    head: ['', 'kg', 'CG Z, m', 'CG height, m', 'roll, kg·m²', 'pitch, kg·m²', 'yaw, kg·m²', 'Iyz, kg·m²'],
    rows: [row('Sprung body, empty', sprung0), row('Sprung body, full ballast', sprung2), row('Whole truck, empty', empty), row('Whole truck, full ballast', laden)],
  })
  fig.massTotal = empty.mass
  fig.cgHeight = empty.cg[1]
  fig.cgZ = empty.cg[2]
  fig.sprungMass = sprung0.mass
  fig.sprungRoll = sprung0.roll
  fig.sprungPitch = sprung0.pitch
  fig.sprungYaw = sprung0.yaw
  fig.cgBehindAxle1 = AXLE_Z[0] - empty.cg[2]
  for (let i = 0; i < 4; i++) fig[`axleFromParts${i + 1}`] = loadsFromParts[i]

  // ---- Static loads, deflections --------------------------------------------------------------------------------------
  const loadRows: (string | number)[][] = []
  for (const setting of [0, 1, 2]) {
    const L = axleLoads(setting)
    const sum = L.reduce((a, b) => a + b, 0)
    const front = ((L[0] - MASS.unsprung.front) * G) / 2 / SUSPENSION.frontSpring
    const rearSprungPerSide = (2 * (L[2] - MASS.unsprung.rear) * G) / 2
    const static0 = ((2 * (MASS.axleLoad[2] - MASS.unsprung.rear) * G) / 2) / SUSPENSION.rearSpring
    let d = static0
    for (let j = 0; j < 30; j++) {
      const extra = d - static0
      d = static0 + (rearSprungPerSide - static0 * SUSPENSION.rearSpring) / (SUSPENSION.rearSpring * (1 + (SUSPENSION.rearProgressive * extra) / 2))
    }
    const tyre = (Math.max(...L) * G) / 2 / TYRE.stiffness
    loadRows.push([['Empty', 'Half', 'Full'][setting], ...L.map((l) => f(l)), f(sum), f((L[0] * G) / 2000, 1), f((L[2] * G) / 2000, 1), f(front * 1000), f(d * 1000), f(tyre * 1000)])
    fig[`axleSum${setting}`] = sum
    if (setting === 2) for (let i = 0; i < 4; i++) fig[`axleLaden${i + 1}`] = L[i]
    if (setting === 0) {
      fig.frontSpringDefl = front
      fig.rearSpringDefl = d
    }
  }
  tables.push({
    id: 'loads',
    title: 'Static axle and wheel loads, spring and tyre deflections',
    note: 'Empty: the axle loads of spec.ts (the parts table gives ' + loadsFromParts.map((l) => f(l)).join(', ') + ' kg with the front ' +
      'axles\' springs preloaded to share equally, as a twin-steer design does). Ballast: shared by a rigid frame on three springy ' +
      'supports (axle 1, axle 2, the bogie), the bogie\'s spring progressive; so the ballast loads axle 2 more than axle 1.',
    head: ['Ballast', 'axle 1, kg', 'axle 2, kg', 'axle 3, kg', 'axle 4, kg', 'sum, kg', 'front wheel, kN', 'rear wheel, kN', 'front spring, mm', 'bogie spring, mm', 'most tyre, mm'],
    rows: loadRows,
  })

  // ---- Gears --------------------------------------------------------------------------------------------------------
  const gearRows: (string | number)[][] = []
  let prev = 0
  for (const g of FORWARD) {
    const ratio = gearboxRatio(g.lever, g.range, g.split)
    const eta = efficiency(g.lever, g.range, g.split)
    const force = (2300 * ratio * AXLE_RATIO * eta) / r
    gearRows.push([
      g.gear, `${g.lever} ${g.range} ${g.split}`, f(ratio, 3), prev ? `${f((prev / ratio - 1) * 100)} %` : '–', f(ratio * AXLE_RATIO, 1),
      f(kmh(1000, ratio), 1), f(kmh(1500, ratio), 1), f(kmh(1800, ratio), 1), f(eta, 3), f(force / 1000), pct(gradeFor(force, Wempty)), pct(gradeFor(force, Wladen)),
    ])
    prev = ratio
    fig[`kmh1800_${g.gear}`] = kmh(1800, ratio)
    fig[`ratio_${g.gear}`] = ratio
  }
  for (const g of REVERSE) {
    const ratio = gearboxRatio(g.lever, g.range, g.split)
    const eta = efficiency(g.lever, g.range, g.split)
    const force = (2300 * ratio * AXLE_RATIO * eta) / r
    gearRows.push([g.gear, `${g.lever} ${g.range} ${g.split}`, f(ratio, 3), '–', f(ratio * AXLE_RATIO, 1), f(kmh(1000, ratio), 1), f(kmh(1500, ratio), 1),
      f(kmh(1800, ratio), 1), f(eta, 3), f(force / 1000), pct(gradeFor(force, Wempty)), pct(gradeFor(force, Wladen))])
  }
  tables.push({
    id: 'gears',
    title: 'Speed and tractive force in every gear',
    note: `Axle ratio ${AXLE_RATIO.toFixed(3)}, rolling radius ${r} m. Force at the tyres at 2,300 N·m (the plateau) through every mesh ` +
      `(${GEARBOX.meshLoss * 100} % each) and three differentials (${DRIVELINE.diffLoss * 100} % each). Grades are what the engine could climb ` +
      `with rolling resistance ${ROLLING}; grip decides first in low gears (next table). ∞: more force than the weight.`,
    head: ['Gear', 'lever, range, split', 'ratio', 'step', 'overall', 'km/h at 1,000', 'at 1,500', 'at 1,800', 'efficiency', 'force, kN', 'grade, empty', 'grade, laden'],
    rows: gearRows,
  })
  const g1 = FORWARD[0]
  fig.crawlKmh = kmh(ENGINE.idleRpm, gearboxRatio(g1.lever, g1.range, g1.split))
  fig.topRpm = (TARGETS.topKmh / 3.6 / r) * gearboxRatio(4, 'high', 'hi') * AXLE_RATIO * RPM

  // ---- Grip and hills -------------------------------------------------------------------------------------------------
  /** Normal load on the bogie on a grade facing uphill (+) or downhill (−), from a centre of mass. */
  const bogieShareOn = (p: MassProps, theta: number, facingUp: boolean) =>
    (Math.cos(theta) * (zFront - p.cg[2])) / span + ((facingUp ? 1 : -1) * Math.sin(theta) * p.cg[1]) / span
  /** Steepest grade a set of driven wheels can climb (or a set of braked wheels hold) on grip alone. */
  const gripGrade = (p: MassProps, driven: 'all' | 'bogie', facingUp: boolean, rolling: boolean) => {
    const loads = driven === 'all' ? null : 1
    let lo = 0, hi = Math.PI / 3
    for (let i = 0; i < 60; i++) {
      const th = (lo + hi) / 2
      const N = loads === null ? Math.cos(th) : bogieShareOn(p, th, facingUp)
      const mu = grip((p.mass * G * N) / (driven === 'all' ? 8 : 4))
      const need = Math.sin(th) + (rolling ? ROLLING * Math.cos(th) : 0)
      if (mu * N >= need) lo = th
      else hi = th
    }
    return Math.tan(lo)
  }
  const Lratio = gearboxRatio('L', 'low', 'lo')
  const engineL = (m: number) => gradeFor((2300 * Lratio * AXLE_RATIO * efficiency('L', 'low', 'lo')) / r, m * G)
  const hill = [
    ['Empty, 8x8', pct(gripGrade(empty, 'all', true, true)), pct(engineL(empty.mass)), pct(TARGETS.hillEmpty)],
    ['Empty, 8x4', pct(gripGrade(empty, 'bogie', true, true)), pct(engineL(empty.mass)), '–'],
    ['Full ballast, 8x8', pct(gripGrade(laden, 'all', true, true)), pct(engineL(laden.mass)), pct(TARGETS.hillLaden)],
    ['Full ballast, 8x4', pct(gripGrade(laden, 'bogie', true, true)), pct(engineL(laden.mass)), '–'],
  ]
  fig.hillGripEmpty8x8 = gripGrade(empty, 'all', true, true)
  fig.hillGripLaden8x8 = gripGrade(laden, 'all', true, true)
  fig.hillEngineEmptyL = engineL(empty.mass)
  fig.hillEngineLadenL = engineL(laden.mass)
  // Clutch heat on a laden start on the target grade in L: slip from 1,000 rpm to locked over 2 s at the torque the hill asks plus
  // 0.3 m/s² of acceleration (illustrative driver).
  {
    const th = Math.atan(TARGETS.hillLaden)
    const force = laden.mass * G * (Math.sin(th) + ROLLING * Math.cos(th)) + laden.mass * 0.3
    const torque = (force * r) / (Lratio * AXLE_RATIO * efficiency('L', 'low', 'lo'))
    const energy = (torque * (1000 / RPM) * 2) / 2
    fig.clutchHeatHillLaden = energy / CLUTCH.heatCapacity
    hill.push(['Clutch heat, laden start in L on ' + pct(TARGETS.hillLaden), `${f(torque)} N·m at the clutch`, `${f(energy / 1000)} kJ`, `+${f(energy / CLUTCH.heatCapacity, 1)} °C`])
  }
  tables.push({
    id: 'hills',
    title: 'Hill starts: grip against the engine in L',
    note: `Grip ${TYRE.gripShare} on dry asphalt at ${TYRE.nominalLoad / 1000} kN a wheel, 8 % less per doubling of load; with 8x4 only the bogie drives, and its load rises on the ` +
      'climb by the centre of mass\'s height over the span between the front pair and the bogie. The engine at 2,300 N·m in L is far ' +
      'beyond grip: the truck starts in L on any grade it can grip. The clutch hardly warms on a start in L.',
    head: ['', 'grip limit', 'engine in L', 'target'],
    rows: hill,
  })

  // ---- Parking: spring brakes on axles 3 and 4 ----------------------------------------------------------------------
  const springForce = (4 * BRAKES.springTorque) / r
  const springGrade = (p: MassProps, up: boolean) => Math.min(Math.tan(Math.asin(Math.min(1, springForce / (p.mass * G)))), gripGrade(p, 'bogie', up, false))
  fig.springEmptyUp = springGrade(empty, true)
  fig.springEmptyDown = springGrade(empty, false)
  fig.springLadenUp = springGrade(laden, true)
  fig.springLadenDown = springGrade(laden, false)
  tables.push({
    id: 'parking',
    title: 'Spring brakes (axles 3 and 4) holding on a grade',
    note: `${BRAKES.springTorque / 1000} kN·m a wheel with the chamber empty; the hold is the lesser of the brake and the bogie's grip. Facing downhill ` +
      'the weight moves off the bogie, so an empty truck, nose-heavy, slides first.',
    head: ['', 'brake alone', 'grip, facing uphill', 'grip, facing downhill', 'holds, uphill', 'holds, downhill', 'target up / down'],
    rows: [empty, laden].map((p, i) => [
      i ? 'Full ballast' : 'Empty', pct(Math.tan(Math.asin(Math.min(1, springForce / (p.mass * G))))), pct(gripGrade(p, 'bogie', true, false)),
      pct(gripGrade(p, 'bogie', false, false)), pct(springGrade(p, true)), pct(springGrade(p, false)),
      i ? `${pct(TARGETS.springHoldLaden)} / ${pct(TARGETS.springHoldLaden)}` : `${pct(TARGETS.springHoldUp)} / ${pct(TARGETS.springHoldDown)}`,
    ]),
  })

  // ---- Service brakes and stopping -----------------------------------------------------------------------------------
  const v80 = 80 / 3.6
  const ABS_SHARE = 0.9 // ABS keeps the tyres near their peak: about 90 % of it on average (provisional assumption)
  const stop = (p: MassProps, setting: number) => {
    const L = axleLoads(setting)
    let gripForce = 0
    for (const l of L) gripForce += 2 * grip((l * G) / 2) * ((l * G) / 2)
    const brakeForce = (8 * BRAKES.torqueAt8Bar) / r
    const decel = Math.min(gripForce * ABS_SHARE, brakeForce) / p.mass
    const dist = v80 * LAG + (v80 * v80) / (2 * decel)
    return { decel, dist, capacity: brakeForce / (p.mass * G) }
  }
  const s0 = stop(empty, 0)
  const s2 = stop(laden, 2)
  fig.stop80Empty = s0.dist
  fig.stop80Laden = s2.dist
  fig.brakeCapacityLaden = s2.capacity
  tables.push({
    id: 'braking',
    title: 'Service brakes: 80 to 0 km/h on dry asphalt with ABS',
    note: `${BRAKES.torqueAt8Bar / 1000} kN·m a wheel at ${BRAKES.fullBar} bar; ABS holds about ${ABS_SHARE * 100} % of the tyres' peak (provisional); ` +
      `the chamber lag (time constant ${LAG} s, about 0.3 s to full) costs v × τ. Driver's reaction not counted.`,
    head: ['', 'brake capacity', 'deceleration', 'distance', 'target'],
    rows: [
      ['Empty', `${f(s0.capacity, 2)} g`, `${f(s0.decel, 2)} m/s²`, `${f(s0.dist, 1)} m`, `≤ ${TARGETS.stop80} m`],
      ['Full ballast', `${f(s2.capacity, 2)} g`, `${f(s2.decel, 2)} m/s²`, `${f(s2.dist, 1)} m`, '–'],
    ],
  })

  // ---- Endurance brakes --------------------------------------------------------------------------------------------
  const v60 = 60 / 3.6
  const g14 = FORWARD[13]
  const ratio14 = gearboxRatio(g14.lever, g14.range, g14.split)
  const rpm60 = (v60 / r) * ratio14 * AXLE_RATIO * RPM
  const ebTorque = (stage: number, rpm: number) => {
    const t2100 = (ENGINE_BRAKE.stageKw[stage] * 1000) / (ENGINE_BRAKE.atRpm / RPM)
    return (t2100 * Math.max(0, rpm - ENGINE_BRAKE.fromRpm)) / (ENGINE_BRAKE.atRpm - ENGINE_BRAKE.fromRpm)
  }
  const friction = (rpm: number) => lookup(ENGINE.friction.rpm, ENGINE.friction.nm, rpm)
  const drag = 0.5 * AERO.density * AERO.cda * v60 * v60
  const holdGrade = (stage: number, mass: number) => {
    // Driven backwards, the losses add to the retarding: force at the tyres = engine torque × ratio / (η r).
    const eta = efficiency(g14.lever, g14.range, g14.split)
    const retard = ((ebTorque(stage, rpm60) + friction(rpm60)) * ratio14 * AXLE_RATIO) / (eta * r)
    const W = mass * G
    // W (sin θ − f cos θ) = retard + drag
    const a = (retard + drag) / W
    const k = Math.hypot(1, ROLLING)
    return Math.tan(Math.asin(Math.min(1, a / k)) + Math.atan(ROLLING))
  }
  const ebRows = [0, 1, 2].map((s) => [`Stage ${s}`, f(ENGINE_BRAKE.stageKw[s]), f((ebTorque(s, rpm60) * rpm60) / RPM / 1000), pct(holdGrade(s, empty.mass), 1), pct(holdGrade(s, laden.mass), 1)])
  ebRows.unshift(['Off (engine friction only)', '–', f((friction(rpm60) * rpm60) / RPM / 1000), pct(Math.tan(Math.asin(Math.min(1, (((friction(rpm60) * ratio14 * AXLE_RATIO) / (efficiency(g14.lever, g14.range, g14.split) * r) + drag) / Wempty) / Math.hypot(1, ROLLING))) + Math.atan(ROLLING)), 1), '–'])
  fig.ebRpm60 = rpm60
  fig.ebStage0Empty = holdGrade(0, empty.mass)
  fig.ebStage2Empty = holdGrade(2, empty.mass)
  fig.ebStage2Laden = holdGrade(2, laden.mass)
  tables.push({
    id: 'engineBrake',
    title: `Engine brake: the steepest downhill held at 60 km/h in gear 14 (${f(rpm60)} rpm) with no pedal`,
    note: `Retarding torque grows in proportion to rpm above ${ENGINE_BRAKE.fromRpm}; engine friction adds to it, and so do the driveline's losses; ` +
      `air drag ${f(drag)} N (Cd·A ${AERO.cda} m²).`,
    head: ['', 'kW at 2,100 rpm', `kW at ${f(rpm60)} rpm`, 'grade held, empty', 'grade held, full ballast'],
    rows: ebRows,
  })

  // ---- Ride frequencies ------------------------------------------------------------------------------------------------
  const twoDof = (m: number, I: number, zc: number, ks: number[], zs: number[]) => {
    let k11 = 0, k12 = 0, k22 = 0
    for (let i = 0; i < ks.length; i++) {
      const d = zs[i] - zc
      k11 += ks[i]
      k12 += ks[i] * d
      k22 += ks[i] * d * d
    }
    // det(K − λM) = 0
    const a = m * I
    const b = -(k11 * I + k22 * m)
    const c = k11 * k22 - k12 * k12
    const disc = Math.sqrt(b * b - 4 * a * c)
    const l1 = (-b - disc) / (2 * a)
    const l2 = (-b + disc) / (2 * a)
    return [Math.sqrt(l1) / (2 * Math.PI), Math.sqrt(l2) / (2 * Math.PI)]
  }
  const kFront = 2 * frontSide
  const kRear0 = 2 * rearSideAt(SUSPENSION.rearSpring)
  const ladenExtra = fig.rearSpringDefl !== undefined ? 0 : 0
  const Ll = axleLoads(2)
  const rearExtra = ((2 * (Ll[2] - MASS.axleLoad[2]) * G) / 2) / SUSPENSION.rearSpring
  const kRear2 = 2 * rearSideAt(rearRate(rearExtra * 0.8 + ladenExtra))
  const [b0lo, b0hi] = twoDof(sprung0.mass, sprung0.pitch, sprung0.cg[2], [kFront, kFront, kRear0], [AXLE_Z[0], AXLE_Z[1], zBogie])
  const [b2lo, b2hi] = twoDof(sprung2.mass, sprung2.pitch, sprung2.cg[2], [kFront, kFront, kRear2], [AXLE_Z[0], AXLE_Z[1], zBogie])
  const hz = (k: number, m: number) => Math.sqrt(k / m) / (2 * Math.PI)
  const T = GEOMETRY.track / 2
  const frontHop = hz(2 * SUSPENSION.frontSpring + 2 * TYRE.stiffness, MASS.unsprung.front)
  const frontTramp = hz(2 * TYRE.stiffness * T * T + 2 * SUSPENSION.frontSpring * SUSPENSION.frontSeatX ** 2 + SUSPENSION.frontBar, MASS.axleRollInertia.front)
  const rearHop = hz(2 * TYRE.stiffness + SUSPENSION.rearSpring, MASS.unsprung.rear)
  const beamPitch = hz(2 * TYRE.stiffness, MASS.unsprung.rear)
  const rearTramp = hz(2 * TYRE.stiffness * T * T, MASS.axleRollInertia.rear)
  const freqs: [string, number][] = [
    ['Body, empty: bounce and pitch (coupled)', b0lo], ['', b0hi], ['Body, full ballast', b2lo], ['', b2hi],
    ['Front axle hop', frontHop], ['Front axle tramp (roll)', frontTramp], ['Rear axle hop (both together)', rearHop],
    ['Rear axles against each other (beam pitch)', beamPitch], ['Rear axle tramp', rearTramp],
  ]
  fig.axleHzMax = Math.max(frontHop, frontTramp, rearHop, beamPitch, rearTramp)
  fig.bodyHzEmpty = b0hi
  tables.push({
    id: 'frequencies',
    title: 'Natural frequencies, and what they ask of the 1 kHz step',
    note: 'Springs in series with the tyres for the body; tyres and springs in parallel for the axles. ω·h is the step\'s share of a ' +
      'radian at 1 kHz: under 0.1 is comfortable for the explicit body step; nothing here needs sub-stepping. Leaf friction (5 % of the ' +
      'load) stiffens small movements further and is not counted.',
    head: ['Mode', 'Hz', 'ω·h at 1 kHz'],
    rows: freqs.map(([n, h]) => [n, f(h, 2), f((2 * Math.PI * h) / 1000, 3)]),
  })

  // ---- Rollover ---------------------------------------------------------------------------------------------------------
  const ROLL_CENTRE = 0.8 // spring seats and trunnions are near this height (provisional estimate)
  const rollStiff = (() => {
    const tyreAxle = 2 * TYRE.stiffness * T * T
    const front = 1 / (1 / (2 * SUSPENSION.frontSpring * SUSPENSION.frontSeatX ** 2 + SUSPENSION.frontBar) + 1 / tyreAxle)
    const rear = 1 / (1 / (2 * SUSPENSION.rearSpring * SUSPENSION.rearSeatX ** 2) + 1 / (2 * tyreAxle))
    return 2 * front + rear
  })()
  const tilt = (whole: MassProps, sprung: MassProps) => {
    const rigid = Math.atan(T / whole.cg[1])
    const arm = sprung.cg[1] - ROLL_CENTRE
    let a = Math.tan(rigid)
    for (let i = 0; i < 40; i++) {
      const phi = (sprung.mass * G * arm * a) / (rollStiff - sprung.mass * G * arm)
      const dy = (sprung.mass / whole.mass) * arm * Math.sin(phi)
      a = (T - dy) / whole.cg[1]
    }
    return { rigid: deg(rigid), est: deg(Math.atan(a)) }
  }
  const t0 = tilt(empty, sprung0)
  const t2 = tilt(laden, sprung2)
  fig.tiltRigid = t0.rigid
  fig.tiltEst = t0.est
  tables.push({
    id: 'rollover',
    title: 'Static rollover threshold (tilt table)',
    note: `Rigid: atan(half track / CG height). Estimate: the body rolls on its springs and tyres about a roll axis near ${ROLL_CENTRE} m ` +
      `(roll stiffness ${f(rollStiff / 1000)} kN·m/rad for the whole truck), moving its centre of mass outwards; tyre side-wall give not counted.`,
    head: ['', 'rigid', 'with body roll (estimate)', 'target'],
    rows: [['Empty', `${f(t0.rigid, 1)}°`, `${f(t0.est, 1)}°`, `≥ ${TARGETS.tiltDeg}°`], ['Full ballast', `${f(t2.rigid, 1)}°`, `${f(t2.est, 1)}°`, '–']],
  })

  // ---- Geometry: angles and turning ------------------------------------------------------------------------------------
  const R0 = TYRE.radius
  const approach = (overhang: number, h: number) => {
    // Steepest ramp line touching the tyre that passes under the point (overhang, h): bisection on the angle.
    let lo = 0, hi = Math.PI / 2 - 0.01
    for (let i = 0; i < 60; i++) {
      const th = (lo + hi) / 2
      const t = Math.tan(th)
      const x0 = (R0 * (Math.sqrt(1 + t * t) - 1)) / t
      if ((overhang - x0) * t <= h) lo = th
      else hi = th
    }
    return deg(lo)
  }
  const breakover = (half: number, h: number) => {
    // a sin β + (r − h) cos β = r: lines from the point under the middle tangent to both tyres.
    let lo = 0, hi = Math.PI / 2
    for (let i = 0; i < 60; i++) {
      const b = (lo + hi) / 2
      if (half * Math.sin(b) + (R0 - h) * Math.cos(b) < R0) lo = b
      else hi = b
    }
    return deg(2 * lo)
  }
  const appr = approach(GEOMETRY.frontOverhang, GEOMETRY.bumperLow)
  const dep = approach(GEOMETRY.rearOverhang, GEOMETRY.rearLow)
  const brk = breakover(GEOMETRY.spacing[1] / 2, GEOMETRY.clearanceFrame)
  fig.approach = appr
  fig.departure = dep
  fig.breakover = brk
  // Turning: Ackermann about a centre level with the bogie's middle.
  const L1 = AXLE_Z[0] - zBogie
  const L2 = AXLE_Z[1] - zBogie
  const innerR = L1 / Math.tan(rad(STEERING.innerLock[0]))
  const Rc = innerR + T
  const outer1 = deg(Math.atan(L1 / (Rc + T)))
  const inner2 = deg(Math.atan(L2 / innerR))
  const outer2 = deg(Math.atan(L2 / (Rc + T)))
  const kerb = 2 * (Math.hypot(Rc + T, L1) + TYRE.width / 2)
  const wall = 2 * Math.hypot(Rc + GEOMETRY.width / 2, L1 + GEOMETRY.frontOverhang)
  const leftSweep = STEERING.innerLock[0] + outer1
  fig.turningWall = wall
  fig.turningKerb = kerb
  fig.inner2 = inner2
  fig.steerTurns = (leftSweep * STEERING.ratio) / 360
  tables.push({
    id: 'geometry',
    title: 'Angles and turning',
    note: `Tyre radius ${R0} m unloaded. Breakover between axles 2 and 3 under the lowest thing there (${GEOMETRY.clearanceFrame} m); between ` +
      'the other pairs the tyres nearly touch. The turning centre is level with the bogie\'s middle; the bogie\'s tyres scrub about it.',
    head: ['', 'value', 'brief'],
    rows: [
      ['Approach angle (bumper\'s lower edge ' + GEOMETRY.bumperLow + ' m)', `${f(appr, 1)}°`, 'about 30°'],
      ['Departure angle (rear crossmember ' + GEOMETRY.rearLow + ' m)', `${f(dep, 1)}°`, 'about 40°'],
      ['Breakover angle (axles 2 to 3)', `${f(brk, 1)}°`, 'about 25°'],
      ['Axle 1 lock, inside / outside', `${STEERING.innerLock[0]}° / ${f(outer1, 1)}°`, '45°'],
      ['Axle 2 lock, inside / outside (Ackermann)', `${f(inner2, 1)}° / ${f(outer2, 1)}°`, 'about 30°'],
      ['Handwheel turns lock to lock at ' + STEERING.ratio + ':1', f(fig.steerTurns, 2), '5.5'],
      ['Turning circle, kerb to kerb', `${f(kerb, 1)} m`, '–'],
      ['Turning circle, wall to wall', `${f(wall, 1)} m`, 'about 22 m'],
    ],
  })

  // ---- Air ------------------------------------------------------------------------------------------------------------
  const ATM = 1.013
  const svc = AIR.tanks.serviceFront
  const chambers = 4 * AIR.use.serviceChamber + BRAKES.valves.line[0] + BRAKES.valves.signal[0] // with their pipes
  const perApp = (gauge: number) => (((gauge + ATM) * svc + ATM * chambers) / (svc + chambers)) - ATM
  let p = AIR.cutOut
  let apps = 0
  while (p >= AIR.lowWarning && apps < 100) {
    p = perApp(p)
    apps++
  }
  fig.appsToWarning = apps
  fig.dropFirstApp = AIR.cutOut - perApp(AIR.cutOut)
  // Filling from empty at an engine speed: the service circuits first, then parking, then auxiliary (pressures equal among open ones).
  const fill = (rpm: number) => {
    const P = { sf: 0, sr: 0, pk: 0, ax: 0 }
    let t = 0
    let release = NaN
    const dt = 0.05
    while (t < 3600) {
      const pMean = Math.max(P.sf, P.sr)
      const flow = ((AIR.flowLpm * rpm) / AIR.flowRpm / 60) * (1 - ((1 - AIR.atCutOut) * pMean) / AIR.cutOut) // free l/s
      const open: (keyof typeof P)[] = ['sf', 'sr']
      if (P.sf >= AIR.parkingOpen) open.push('pk')
      if (P.sf >= AIR.auxOpen) open.push('ax')
      const vol = { sf: AIR.tanks.serviceFront, sr: AIR.tanks.serviceRear, pk: AIR.tanks.parking, ax: AIR.tanks.auxiliary }
      const totalVol = open.reduce((a, k) => a + (P[k] < AIR.cutOut ? vol[k] : 0), 0)
      if (totalVol === 0) break
      for (const k of open) if (P[k] < AIR.cutOut) P[k] += (flow * dt * ATM) / totalVol
      if (Number.isNaN(release) && P.pk >= BRAKES.releaseBar) release = t
      t += dt
    }
    return { release, full: t }
  }
  const fIdle = fill(ENGINE.idleRpm)
  const f1200 = fill(1200)
  fig.fillReleaseIdle = fIdle.release
  fig.fillFullIdle = fIdle.full
  tables.push({
    id: 'air',
    title: 'Air: use per brake application, and filling from empty',
    note: `Service circuits ${svc} l each, four ${AIR.use.serviceChamber} l chambers each; Boyle's law, the compressor stopped. Filling: ` +
      `${AIR.flowLpm} l/min of free air at ${AIR.flowRpm} rpm in proportion to rpm, ${AIR.atCutOut * 100} % of it at cut-out; parking opens at ` +
      `${AIR.parkingOpen} bar in the service circuits, auxiliary at ${AIR.auxOpen}.`,
    head: ['', 'value'],
    rows: [
      ['Pressure drop of one full application from ' + AIR.cutOut + ' bar', `${f(fig.dropFirstApp, 2)} bar`],
      ['Full applications from cut-out to the low air warning (' + AIR.lowWarning + ' bar)', f(apps)],
      ['From empty at idle (' + ENGINE.idleRpm + ' rpm): spring brakes released (' + BRAKES.releaseBar + ' bar)', `${f(fIdle.release / 60, 1)} min`],
      ['From empty at idle: every tank at cut-out', `${f(fIdle.full / 60, 1)} min`],
      ['From empty at 1,200 rpm: spring brakes released', `${f(f1200.release / 60, 1)} min`],
      ['From empty at 1,200 rpm: every tank at cut-out', `${f(f1200.full / 60, 1)} min`],
    ],
  })

  // ---- Performance: crawl, 0 to 60, top speed, turbo lag ----------------------------------------------------------------
  const zeroTo60 = accelerate()
  fig.zeroTo60 = zeroTo60.time
  const powerAt90 = ((ROLLING * Wempty + 0.5 * AERO.density * AERO.cda * 25 * 25) * 25) / efficiency(4, 'high', 'hi')
  fig.powerAt90 = powerAt90
  const lag90 = 1.7 * lookup(TURBO.tau.rpm, TURBO.tau.s, 1000)
  fig.turboLag90 = lag90
  tables.push({
    id: 'performance',
    title: 'Crawl, acceleration, top speed, turbo lag',
    note: '0 to 60 km/h: a quasi-static run, empty, 8x4 on dry asphalt; start in ' + zeroTo60.start + ', full throttle to 1,800 rpm, then the highest gear ' +
      'that lands at 1,250 rpm or more (skipping), each shift a torque break of 1.2 s (main box) or 0.3 s (split only); torque limited by the ' +
      'bogie\'s grip with load transfer; the engine\'s and wheels\' inertia counted; boost falls away in each torque break and builds again with the turbo\'s time constant.',
    head: ['', 'value', 'target'],
    rows: [
      ['Crawl in gear 1 at idle (600 rpm), no slip', `${f(fig.crawlKmh, 2)} km/h`, `${TARGETS.crawlKmh[0]} to ${TARGETS.crawlKmh[1]} km/h`],
      ['0 to 60 km/h, empty, 8x4 (estimate)', `${f(zeroTo60.time, 1)} s, gears ${zeroTo60.gears}`, `${TARGETS.zeroTo60[0]} to ${TARGETS.zeroTo60[1]} s`],
      ['Engine speed at 90 km/h in gear 18', `${f(fig.topRpm)} rpm`, 'limiter at 90 km/h'],
      ['Power needed at 90 km/h on the flat, empty', `${f(powerAt90 / 1000)} kW of 338`, '–'],
      ['Time to 90 % torque from no boost at 1,000 rpm', `${f(lag90, 2)} s`, `${TARGETS.turboLag[0]} to ${TARGETS.turboLag[1]} s`],
    ],
  })

  return { tables, fig }
}

/** The quasi-static 0 to 60 km/h run (see the performance table's note). */
function accelerate() {
  const p = wholeProps(0)
  const M = p.mass
  const W = M * G
  const h = 0.01
  let v = 0
  let t = 0
  let gi = 2 // gear 3: 1 low lo
  const startName = `gear ${gi + 1}`
  const used = [gi + 1]
  let breakLeft = 0
  let accel = 0
  let boost = lookup(TURBO.boostFull.rpm, TURBO.boostFull.bar, 1000) // held at the launch revs before the clutch comes up
  const LAUNCH_RPM = 1000
  while (v < 60 / 3.6 && t < 120) {
    const g = FORWARD[gi]
    const ratio = gearboxRatio(g.lever, g.range, g.split)
    const eta = efficiency(g.lever, g.range, g.split)
    const wheel = v / r
    let rpm = wheel * ratio * AXLE_RATIO * RPM
    const slipping = rpm < LAUNCH_RPM
    if (slipping) rpm = LAUNCH_RPM
    // Bogie's load with the transfer from accelerating; its grip.
    const N = W * ((zFront - p.cg[2]) / span) + (M * accel * p.cg[1]) / span
    const gripForce = 4 * grip(N / 4) * (N / 4)
    // Boost chases full boost while driving and falls away in a torque break (accelerator lifted), with the spec's time constant.
    const full = lookup(TURBO.boostFull.rpm, TURBO.boostFull.bar, rpm)
    boost += ((breakLeft > 0 ? 0 : full) - boost) * (h / lookup(TURBO.tau.rpm, TURBO.tau.s, rpm))
    const share = TURBO.smokeFloor + (1 - TURBO.smokeFloor) * Math.min(1, boost / full)
    let drive = 0
    if (breakLeft > 0) breakLeft -= h
    else drive = Math.min((share * fullTorque(rpm) * ratio * AXLE_RATIO * eta) / r, gripForce)
    const resist = ROLLING * W + 0.5 * AERO.density * AERO.cda * v * v
    const jEng = slipping || breakLeft > 0 ? 0 : (ENGINE.inertia + CLUTCH.inputInertia) * (ratio * AXLE_RATIO) ** 2 * eta
    const mEff = M + (8 * TYRE.wheelInertia + jEng) / (r * r)
    accel = (drive - resist) / mEff
    v = Math.max(0, v + accel * h)
    t += h
    if (!slipping && breakLeft <= 0 && rpm >= ENGINE.peakPowerRpm && gi < FORWARD.length - 1) {
      // Skip to the highest gear landing at 1,250 rpm or more.
      let next = gi + 1
      for (let k = FORWARD.length - 1; k > gi; k--) {
        const gk = FORWARD[k]
        if ((v / r) * gearboxRatio(gk.lever, gk.range, gk.split) * AXLE_RATIO * RPM >= 1250) {
          next = k
          break
        }
      }
      breakLeft = FORWARD[next].lever === g.lever && FORWARD[next].range === g.range ? 0.3 : 1.2
      gi = next
      used.push(gi + 1)
    }
  }
  return { time: t, gears: used.join(', '), start: startName }
}

/** Markdown for docs/SPEC.md. */
export function toMarkdown(calc: Calc) {
  const out: string[] = []
  for (const t of calc.tables) {
    out.push(`### ${t.title}`, '')
    if (t.note) out.push(t.note, '')
    out.push(`| ${t.head.join(' | ')} |`, `|${t.head.map(() => '---').join('|')}|`)
    for (const row of t.rows) out.push(`| ${row.join(' | ')} |`)
    out.push('')
  }
  return out.join('\n')
}
