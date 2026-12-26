/**
 * The zone challenges (TEST_DRIVE 6.4): one per zone, read from features.json's `challenge` features. Fed the test
 * drive's frame each update, `Challenges` sees the car's path cross a start line in the right direction (a segment
 * crossing of the car-frame origin's path, so a fast car cannot jump over a line between frames), runs the zone's rule
 * and, when the run ends, hands back a result card: pass or fail, the time, the reason in a sentence, the figures the
 * card shows, any charts (the gear chart, the disc temperature trace) and the working view to open.
 *
 * Lines: a challenge line runs from `a` to `b`; the way forward is `b − a` turned a quarter left (so `a` is on the
 * driver's left when crossing it the right way). World axes are the export's build axes (X east, Y north, Z up).
 * No 3D code: runs under node. `update` allocates only when a run starts, ends, or records a sample (about 1 Hz).
 */

import { DEFAULT_SPEC, type Gear } from './drivetrain.ts'
import type { TestDriveEvent } from './testDrive.ts'
import type { Feature } from '@openteardown/drive/world/terrainTypes.ts'

export type ChallengeRule =
  | 'hill_start' | 'hold_circle' | 'no_bump_stop' | 'rock_crossing' | 'hill_climb'
  | 'switchbacks' | 'descent' | 'target_time' | 'town' | 'gear_top_speeds'

/** The working views a result card links to (ids from src/views.ts). */
export type WorkingView = 'suspension' | 'drive' | 'brake' | 'steer' | 'cooling'

export const VIEW_LINK: Record<WorkingView, string> = {
  suspension: 'Open the Suspension view',
  drive: 'Open the Drive view',
  brake: 'Open the Brake view',
  steer: 'Open the Steer view',
  cooling: 'Open the Engine Cooling view',
}

type P2 = [number, number]
type P3 = [number, number, number]

export interface ChallengeLine { a: P3; b: P3; name?: string; road?: string; s?: number }

/** A `challenge` feature of features.json (one per zone). */
export interface ChallengeSpec {
  kind: 'challenge'
  zone: number
  name: string
  title: string
  rule: ChallengeRule
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params: Record<string, any>
  road: string | null
  start: ChallengeLine
  finish: ChallengeLine
  area: P2[] | null
  board: { centre: P3; normal: P2; width: number; height: number }
}

/** What the challenges read of the test drive's frame (`TestDrive.frame` fits it). */
export interface ChallengeFrame {
  time: number
  position: ArrayLike<number>
  heading: number
  speed: number
  speedKmh: number
  roll: number
  travel: ArrayLike<number>
  wheelSpeed: ArrayLike<number>
  load: ArrayLike<number>
  brakeTemp: ArrayLike<number>
  underbody: ArrayLike<number>
  rpm: number
  gear: Gear
  engine: string
  clutch?: string
  coolant: number
  events: readonly TestDriveEvent[]
}

export interface CardFigure { label: string; value: number | string; unit: string }

/** A chart on the card: a line (theory, a trace) or measured points. */
export interface CardSeries { name: string; x: string; y: string; kind: 'line' | 'points'; points: P2[] }

export interface ChallengeResult {
  zone: number
  name: string
  title: string
  rule: ChallengeRule
  passed: boolean
  /** Seconds from the start line to the end of the run. */
  time: number
  /** One or two sentences: why it passed or failed, and what that teaches. */
  reason: string
  figures: CardFigure[]
  series: CardSeries[]
  link: WorkingView
  linkLabel: string
}

/** A run in progress, for the HUD. */
export interface ChallengeStatus { zone: number; title: string; elapsed: number; note: string }

// ------------------------------------------------------------------ board text

/** Each zone's board: its title and 2-4 short lines on what it teaches and the rule (TEST_DRIVE 3.2 and 6.4). */
export interface BoardText { title: string; lines: string[] }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function boardText(zone: number, params: Record<string, any> = {}): BoardText {
  const n = (k: string, d: number) => (typeof params[k] === 'number' ? params[k] : d)
  switch (zone) {
    case 1: return { title: 'Hill start', lines: [
      'Stop on the 15 % ramp at the line, then pull away.',
      `Rule: roll back no more than ${Math.round(n('max_rollback_m', 0.2) * 100)} cm.`,
      'Clutch to its biting point before the brake comes off.'] }
    case 2: return { title: 'Skid pad', lines: [
      `Drive a full lap of the circle at ${n('speed_kmh', 40)} km/h.`,
      'The body rolls and the load moves to the outside tyres.',
      'On full lock the inner front wheel turns more (Ackermann).'] }
    case 3: return { title: 'Pothole lane', lines: [
      'Potholes 0.3-0.8 m wide and up to 15 cm deep.',
      'Rule: reach the end with no bump stop hits. Timed.',
      'A deep hole hits the stop slow or fast: steer round it.'] }
    case 4: return { title: 'Rock garden', lines: [
      'Yellow dots mark the easy line, red the hard one (20 cm ledges).',
      'One wheel up, its opposite down: the open diff spins the light one.',
      `Rule: sump clear, across in ${n('max_time_s', 150)} s, no wheel spin over ${n('max_drive_loss_s', 2)} s.`] }
    case 5: return { title: 'Hill climb', lines: [
      '1 km rising from 8 % to 22 %: change down before the engine labours.',
      'Watch the thermostat open and the fans come on.',
      `Rule: summit without stalling, coolant under ${n('max_coolant_c', 105)} °C.`] }
    case 6: return { title: 'Switchbacks', lines: [
      'Seven hairpins of 12 m radius: full lock, the rack at its stops.',
      'Clutch work at walking pace, uphill and down.',
      'Rule: down and back up without touching a kerb.'] }
    case 7: return { title: 'Ridge descent', lines: [
      '840 m down, 760 m of it at 14 %.',
      'The brakes turn speed into heat; a low gear holds the car instead.',
      `Rule: reach the bottom with the front discs under ${n('max_front_disc_c', 150)} °C.`] }
    case 8: return { title: 'Forest trail', lines: [
      'Gravel and mud: the driven front wheels spin and slide.',
      'Washboard works the dampers fast; long dips pitch the body.',
      `Rule: a lap in under ${n('target_s', 120)} s.`] }
    case 9: return { title: 'Town', lines: [
      'Stop and go: clutch, first and second, braking to a line.',
      `Rule: all ${n('bumps', 6)} speed bumps under ${n('max_bump_kmh', 20)} km/h,`,
      'and a full stop at every junction line.'] }
    case 10: return { title: 'Long straight', lines: [
      'Take each gear to the limiter between the gantries.',
      'The card draws your gear chart: the ratios, and drag growing with speed.',
      'Then try 100-0: about 40-46 m with ABS.'] }
    default: return { title: `Zone ${zone}`, lines: [] }
  }
}

// ------------------------------------------------------------------ geometry

interface Line { ax: number; ay: number; bx: number; by: number; nx: number; ny: number; mx: number; my: number }

function line(l: ChallengeLine | { a: number[]; b: number[] }): Line {
  const ax = l.a[0], ay = l.a[1], bx = l.b[0], by = l.b[1]
  const len = Math.hypot(bx - ax, by - ay) || 1
  return { ax, ay, bx, by, nx: -(by - ay) / len, ny: (bx - ax) / len, mx: (ax + bx) / 2, my: (ay + by) / 2 }
}

/** 0 if the path p→q does not cross the line; +1 crossing it forwards, −1 backwards. */
export function crossing(L: { ax: number; ay: number; bx: number; by: number }, px: number, py: number, qx: number, qy: number): number {
  const rx = qx - px, ry = qy - py
  const sx = L.bx - L.ax, sy = L.by - L.ay
  const den = rx * sy - ry * sx
  if (den === 0) return 0
  const wx = L.ax - px, wy = L.ay - py
  const t = (wx * sy - wy * sx) / den
  const u = (wx * ry - wy * rx) / den
  if (t <= 0 || t > 1 || u < 0 || u > 1) return 0
  // Forward is (b − a) turned left: crossing forward means r · n > 0, n = (−sy, sx).
  return rx * -sy + ry * sx > 0 ? 1 : -1
}

function insidePolygon(poly: P2[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function segDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

/** Corner positions from the car's origin and heading when no contact points are given: FL FR RL RR. */
export const CAR = { wheelbase: 2.55, track: 1.53, wheelRadius: 0.31 }
const CORNER_NAMES = ['front left', 'front right', 'rear left', 'rear right']
const UNDERBODY_NAMES = ['sump', 'gearbox', 'rear beam left', 'rear beam right', 'left sill', 'right sill']

function cornerXY(out: Float64Array, fr: ChallengeFrame) {
  const c = Math.cos(fr.heading), s = Math.sin(fr.heading)
  const x = fr.position[0], y = fr.position[1]
  for (let i = 0; i < 4; i++) {
    const along = i < 2 ? CAR.wheelbase / 2 : -CAR.wheelbase / 2
    const left = i % 2 === 0 ? CAR.track / 2 : -CAR.track / 2
    out[i * 3] = x + c * along - s * left
    out[i * 3 + 1] = y + s * along + c * left
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10
const fig = (label: string, value: number | string, unit = ''): CardFigure => ({ label, value: typeof value === 'number' ? r1(value) : value, unit })

// ------------------------------------------------------------------ the rules

/** What a crossing means to a running rule. */
type Cross = 'done' | 'abort' | 'ignore'

interface Context {
  spec: ChallengeSpec
  dt: number
  /** Seconds and metres since the start line. */
  elapsed: number
  distance: number
  /** Tyre positions, x y z per corner. */
  corners: Float64Array
}

abstract class Rule {
  failure: string | null = null
  note = ''
  /** The direction this run went through its start line (rules that may start either way). */
  dir = 1
  readonly spec: ChallengeSpec
  constructor(spec: ChallengeSpec) { this.spec = spec }
  /** Whether a crossing of `which` line in direction `dir` (+1 forward) starts a run, and which way. */
  starts(which: 'start' | 'finish', dir: number): boolean { return which === 'start' && dir > 0 }
  abstract step(fr: ChallengeFrame, ctx: Context): void
  crossed(which: 'start' | 'finish', dir: number, _fr: ChallengeFrame, _ctx: Context): Cross {
    if (which === 'finish' && dir > 0) return 'done'
    if (which === 'start' && dir < 0) return 'abort'
    return 'ignore'
  }
  abstract card(passed: boolean, ctx: Context): { reason: string; figures: CardFigure[]; series?: CardSeries[] }
  abstract readonly link: WorkingView
  fail(reason: string) { if (this.failure === null) this.failure = reason }
}

class HillStart extends Rule {
  readonly link = 'drive' as const
  private start = line(this.spec.start)
  private best = -Infinity
  private rollback = 0
  private still = 0
  private stopped = false
  private stopAt = 0
  step(fr: ChallengeFrame, ctx: Context) {
    const p = (fr.position[0] - this.start.mx) * this.start.nx + (fr.position[1] - this.start.my) * this.start.ny
    this.best = Math.max(this.best, p)
    this.rollback = Math.max(this.rollback, this.best - p)
    this.still = Math.abs(fr.speed) < 0.05 ? this.still + ctx.dt : 0
    if (this.still >= 0.5 && p > 3 && !this.stopped) { this.stopped = true; this.stopAt = p }
    const max = this.spec.params.max_rollback_m ?? 0.2
    this.note = this.stopped ? `rolled back ${Math.round(this.rollback * 100)} cm` : 'stop on the ramp'
    // Judged once it stops rolling back, so the card gives the whole roll.
    if (this.rollback > max && fr.speed >= 0) this.fail(`The car rolled back ${Math.round(this.rollback * 100)} cm (the limit is ${Math.round(max * 100)} cm): bring the clutch to its biting point and add throttle before the brake comes off.`)
  }
  crossed(which: 'start' | 'finish', dir: number, fr: ChallengeFrame, ctx: Context): Cross {
    const c = super.crossed(which, dir, fr, ctx)
    if (c === 'done' && !this.stopped) this.fail('You drove straight up: stop on the ramp first, then pull away from rest.')
    return c
  }
  card(passed: boolean) {
    return {
      reason: passed ? `Stopped on the 15 % slope and pulled away rolling back only ${Math.round(this.rollback * 100)} cm: the clutch held the car before the brake let go.` : this.failure!,
      figures: [fig('Roll-back', this.rollback * 100, 'cm'), fig('Limit', (this.spec.params.max_rollback_m ?? 0.2) * 100, 'cm'),
        fig('Stopped', this.stopped ? `${r1(this.stopAt)} m up the ramp` : 'no', '')],
    }
  }
}

class HoldCircle extends Rule {
  readonly link = 'suspension' as const
  private cx: number
  private cy: number
  private angle = NaN
  private swept = 0
  private minSpeed = Infinity
  private speedSum = 0
  private rollMax = 0
  private rollSum = 0
  private loads = new Float64Array(4)
  private time = 0
  constructor(spec: ChallengeSpec) {
    super(spec)
    const a = spec.area
    if (a && a.length) {
      this.cx = a.reduce((s, p) => s + p[0], 0) / a.length
      this.cy = a.reduce((s, p) => s + p[1], 0) / a.length
    } else { this.cx = spec.start.a[0]; this.cy = spec.start.a[1] }
  }
  step(fr: ChallengeFrame, ctx: Context) {
    const x = fr.position[0], y = fr.position[1]
    const a = Math.atan2(y - this.cy, x - this.cx)
    if (!Number.isNaN(this.angle)) {
      let d = a - this.angle
      if (d > Math.PI) d -= 2 * Math.PI
      if (d < -Math.PI) d += 2 * Math.PI
      this.swept += d
    }
    this.angle = a
    const dt = ctx.dt
    this.time += dt
    this.minSpeed = Math.min(this.minSpeed, Math.abs(fr.speedKmh))
    this.speedSum += Math.abs(fr.speedKmh) * dt
    const roll = Math.abs(fr.roll) * 180 / Math.PI
    this.rollMax = Math.max(this.rollMax, roll)
    this.rollSum += roll * dt
    for (let i = 0; i < 4; i++) this.loads[i] += fr.load[i] * dt
    this.note = `${Math.round(Math.abs(fr.speedKmh))} km/h, ${Math.round((Math.abs(this.swept) * 180) / Math.PI)}° round`
    if (this.spec.area && !insidePolygon(this.spec.area, x, y)) this.fail('The car left the pad: at the grip limit the front tyres ran wide (understeer). Ease off a little and steer more.')
  }
  crossed(which: 'start' | 'finish', dir: number): Cross {
    // Start and finish are the same line: a lap ends crossing it forwards after most of a turn.
    if (dir > 0 && Math.abs(this.swept) > 1.5 * Math.PI) {
      const target = this.spec.params.speed_kmh ?? 40
      const mean = this.speedSum / Math.max(this.time, 1e-9)
      if (mean < target - 2 || this.minSpeed < target - 5) this.fail(`The lap averaged ${Math.round(mean)} km/h and fell to ${Math.round(this.minSpeed)} km/h: hold ${target} km/h all the way round.`)
      return 'done'
    }
    if (which === 'start' && dir < 0) return 'abort'
    return 'ignore'
  }
  card(passed: boolean) {
    const t = Math.max(this.time, 1e-9)
    const mean = this.speedSum / t
    const l = [...this.loads].map((v) => v / t)
    const outer = this.swept > 0 ? 'right' : 'left' // anticlockwise: the outside of the turn is the car's right
    return {
      reason: passed
        ? `A lap at ${Math.round(mean)} km/h: the body rolled ${r1(this.rollSum / t)}° and the load moved to the ${outer} tyres, which carried ${Math.round(((outer === 'right' ? l[1] + l[3] : l[0] + l[2]) / (l[0] + l[1] + l[2] + l[3])) * 100)} % of the car.`
        : this.failure!,
      figures: [fig('Mean speed', mean, 'km/h'), fig('Lowest speed', this.minSpeed, 'km/h'), fig('Roll angle', this.rollSum / t, '°'),
        fig('Most roll', this.rollMax, '°'), fig('Load FL', l[0], 'N'), fig('Load FR', l[1], 'N'), fig('Load RL', l[2], 'N'), fig('Load RR', l[3], 'N')],
    }
  }
}

class NoBumpStop extends Rule {
  readonly link = 'suspension' as const
  hits: { corner: number; speedKmh: number }[] = []
  private peak = new Float64Array(4)
  step(fr: ChallengeFrame) {
    for (const e of fr.events) if (e.kind === 'bumpStop') this.hits.push({ corner: e.index, speedKmh: Math.abs(e.speedKmh) })
    for (let i = 0; i < 4; i++) this.peak[i] = Math.max(this.peak[i], fr.travel[i])
    this.note = `${this.hits.length} bump stop hit${this.hits.length === 1 ? '' : 's'}`
  }
  crossed(which: 'start' | 'finish', dir: number, fr: ChallengeFrame, ctx: Context): Cross {
    const c = super.crossed(which, dir, fr, ctx)
    const max = this.spec.params.max_bump_stop_hits ?? 0
    if (c === 'done' && this.hits.length > max) {
      const h = this.hits[0]
      this.fail(`${this.hits.length} bump stop hit${this.hits.length === 1 ? '' : 's'}, the first ${CORNER_NAMES[h.corner] ?? ''} at ${Math.round(h.speedKmh)} km/h: the spring ran out of travel. Slowing down does not save a deep hole; steering round it does.`)
    }
    return c
  }
  card(passed: boolean, ctx: Context) {
    return {
      reason: passed ? `Clean in ${r1(ctx.elapsed)} s: no wheel reached its bump stop.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Bump stop hits', this.hits.length),
        ...[0, 1, 2, 3].map((i) => fig(`Most travel ${['FL', 'FR', 'RL', 'RR'][i]}`, this.peak[i] * 1000, 'mm'))],
    }
  }
}

/**
 * Rock garden: fails when the sump touches (TEST_DRIVE 6.4) or drive is lost too long. The other underbody points
 * (gearbox, the rear beam's ends, the sills at ±0.55-0.70 m) pass over rocks in the wheel tracks by design: their
 * touches are counted for the card, not failed.
 */
class RockCrossing extends Rule {
  readonly link = 'drive' as const
  private loss = 0
  private longest = 0
  private lifts = 0
  /** Touches (rising edges) per underbody point, and whether each touched last frame. */
  private touches = new Int32Array(UNDERBODY_NAMES.length)
  private was = new Uint8Array(UNDERBODY_NAMES.length)
  step(fr: ChallengeFrame, ctx: Context) {
    const rim = Math.max(Math.abs(fr.wheelSpeed[0]), Math.abs(fr.wheelSpeed[1])) * CAR.wheelRadius
    const v = Math.abs(fr.speed)
    // Drive lost: a front wheel spinning (rim far faster than the road) while the car hardly moves.
    this.loss = v < 0.5 && rim > v + 1 ? this.loss + ctx.dt : 0
    this.longest = Math.max(this.longest, this.loss)
    for (const e of fr.events) if (e.kind === 'wheelInAir') this.lifts++
    const n = Math.min(this.touches.length, fr.underbody.length)
    for (let k = 0; k < n; k++) {
      let now = fr.underbody[k] > 0
      if (!now) for (const e of fr.events) if (e.kind === 'underbody' && e.index === k) { now = true; break }
      if (now && !this.was[k]) this.touch(k)
      this.was[k] = now ? 1 : 0
    }
    const max = this.spec.params.max_drive_loss_s ?? 2
    const limit = this.spec.params.max_time_s
    if (typeof limit === 'number' && ctx.elapsed > limit) {
      this.fail(`Over the ${limit} s limit: pick a line before you reach the rock and keep the car moving; stopping to think on a ledge is where the time goes.`)
      return
    }
    this.note = this.loss > 0 ? `wheel spinning ${r1(this.loss)} s` : `${this.lifts} wheel lift${this.lifts === 1 ? '' : 's'}`
    if (this.loss > max) this.fail(`Drive lost for over ${max} s: a front wheel spun while the car stood still. The open differential sends the torque to the light wheel; use a low gear and a gentle clutch, and pick a line that keeps both fronts down.`)
  }
  private touch(k: number) {
    this.touches[k]++
    if (k === 0 && this.spec.params.no_grounding !== false) this.fail('The sump touched a rock: the car has only about 15 cm of ground clearance under the engine. Put the wheels on the rocks, not the rocks under the car.')
  }
  card(passed: boolean, ctx: Context) {
    const t = this.touches
    const others = t[1] + t[2] + t[3] + t[4] + t[5]
    return {
      reason: passed ? `Across in ${r1(ctx.elapsed)} s with the sump clear; the longest the wheels spun with the car stopped was ${r1(this.longest)} s.${others > 0 ? ' The sills or the beam brushed rocks in the wheel tracks: that is allowed, they sit outboard where the rocks pass under.' : ''}` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Limit', this.spec.params.max_time_s ?? '-', 's'), fig('Longest drive loss', this.longest, 's'), fig('Wheel lifts', this.lifts),
        fig('Sump touched', t[0] ? `${t[0]}×` : 'no'), fig('Gearbox touched', t[1] ? `${t[1]}×` : 'no'),
        fig('Rear beam touched', t[2] + t[3] ? `${t[2] + t[3]}×` : 'no'), fig('Sills touched', t[4] + t[5] ? `${t[4] + t[5]}×` : 'no')],
    }
  }
}

class HillClimb extends Rule {
  readonly link = 'cooling' as const
  private maxCoolant = -Infinity
  private thermostat = -1
  private fans = -1
  private minRpm = Infinity
  private running = false
  private gears = new Set<Gear>()
  step(fr: ChallengeFrame, ctx: Context) {
    this.maxCoolant = Math.max(this.maxCoolant, fr.coolant)
    if (fr.engine === 'running') { this.running = true; if (fr.gear !== 'N') this.minRpm = Math.min(this.minRpm, fr.rpm) }
    if (typeof fr.gear === 'number') this.gears.add(fr.gear)
    for (const e of fr.events) {
      if (e.kind === 'thermostat' && this.thermostat < 0) this.thermostat = ctx.distance
      if (e.kind === 'fans' && this.fans < 0) this.fans = ctx.distance
      if (e.kind === 'stall') this.fail(`Stalled ${Math.round(ctx.distance)} m up at ${Math.round(e.value)} rpm: change down before the revs fall, and keep the clutch down when stopping.`)
    }
    if (this.running && fr.engine === 'off' && this.spec.params.no_stall !== false) this.fail(`The engine stopped ${Math.round(ctx.distance)} m up: change down before the revs fall.`)
    const max = this.spec.params.max_coolant_c ?? 105
    this.note = `coolant ${Math.round(fr.coolant)} °C`
    if (fr.coolant > max) this.fail(`The coolant reached ${Math.round(fr.coolant)} °C (the limit is ${max} °C): labouring slowly at full throttle makes the most heat with the least air through the radiator.`)
  }
  card(passed: boolean, ctx: Context) {
    const at = (d: number) => (d < 0 ? 'not yet' : `${Math.round(d)} m up`)
    return {
      reason: passed ? `Summit in ${r1(ctx.elapsed)} s with the coolant at most ${Math.round(this.maxCoolant)} °C: the thermostat opened ${at(this.thermostat)}, the fans came on ${at(this.fans)}.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Hottest coolant', this.maxCoolant, '°C'), fig('Thermostat opened', at(this.thermostat)),
        fig('Fans on', at(this.fans)), fig('Lowest revs in gear', Number.isFinite(this.minRpm) ? Math.round(this.minRpm) : '-', 'rpm'),
        fig('Gears used', [...this.gears].sort().join(', ') || '-')],
    }
  }
}

/** Kerb lines of the challenge's road, bucketed on an 8 m grid for the per-frame tyre test. */
class Kerbs {
  private segs: number[] = []
  private half: number[] = []
  private cells = new Map<number, number[]>()
  constructor(kerbs: Feature[]) {
    for (const k of kerbs) {
      const pts = k.points as number[][]
      const half = (Number(k.width) || 0.3) / 2
      for (let i = 0; i + 1 < pts.length; i++) {
        const id = this.half.length
        this.segs.push(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
        this.half.push(half)
        const x0 = Math.floor(Math.min(pts[i][0], pts[i + 1][0]) / 8) - 1, x1 = Math.floor(Math.max(pts[i][0], pts[i + 1][0]) / 8) + 1
        const y0 = Math.floor(Math.min(pts[i][1], pts[i + 1][1]) / 8) - 1, y1 = Math.floor(Math.max(pts[i][1], pts[i + 1][1]) / 8) + 1
        for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
          const key = cx * 100003 + cy
          const list = this.cells.get(key)
          if (list) list.push(id)
          else this.cells.set(key, [id])
        }
      }
    }
  }
  get count() { return this.half.length }
  /** True when a tyre (0.2 m wide) at (x, y) is on a kerb. */
  touches(x: number, y: number): boolean {
    const list = this.cells.get(Math.floor(x / 8) * 100003 + Math.floor(y / 8))
    if (!list) return false
    for (const id of list) {
      const o = id * 4
      if (segDistance(x, y, this.segs[o], this.segs[o + 1], this.segs[o + 2], this.segs[o + 3]) <= this.half[id] + 0.1) return true
    }
    return false
  }
}

class Switchbacks extends Rule {
  readonly link = 'steer' as const
  kerbs: Kerbs
  private onKerb = [false, false, false, false]
  private plan: ['start' | 'finish', number][] = []
  private legTimes: number[] = []
  private hits = 0
  constructor(spec: ChallengeSpec, kerbs: Feature[]) {
    super(spec)
    this.kerbs = new Kerbs(kerbs.filter((k) => k.road === spec.road))
  }
  starts(which: 'start' | 'finish', dir: number) {
    const both = this.spec.params.both_ways !== false
    if (which === 'start' && dir > 0) { this.plan = both ? [['finish', 1], ['finish', -1], ['start', -1]] : [['finish', 1]]; return true }
    if (both && which === 'finish' && dir < 0) { this.plan = [['start', -1], ['start', 1], ['finish', 1]]; this.dir = -1; return true }
    return false
  }
  step(fr: ChallengeFrame, ctx: Context) {
    for (let i = 0; i < 4; i++) {
      const on = this.kerbs.touches(ctx.corners[i * 3], ctx.corners[i * 3 + 1])
      if (on && !this.onKerb[i]) {
        this.hits++
        this.fail(`The ${CORNER_NAMES[i]} tyre hit a kerb at ${Math.round(Math.abs(fr.speedKmh))} km/h: on full lock, start the turn later and wider so the inside rear wheel clears the apex.`)
      }
      this.onKerb[i] = on
    }
    this.note = this.plan.length > 2 ? (this.dir > 0 ? 'going down' : 'going up') : this.plan.length === 2 ? 'turn round, then back' : this.dir > 0 ? 'going up' : 'going down'
  }
  crossed(which: 'start' | 'finish', dir: number, _fr: ChallengeFrame, ctx: Context): Cross {
    const next = this.plan[0]
    if (next && next[0] === which && next[1] === dir) {
      this.plan.shift()
      if (this.plan.length !== 1) this.legTimes.push(ctx.elapsed)
      return this.plan.length === 0 ? 'done' : 'ignore'
    }
    // Back through the line the run began at, the wrong way, ends it.
    if (this.legTimes.length === 0 && ((this.dir > 0 && which === 'start' && dir < 0) || (this.dir < 0 && which === 'finish' && dir > 0))) return 'abort'
    return 'ignore'
  }
  card(passed: boolean, ctx: Context) {
    const first = this.legTimes[0] ?? ctx.elapsed
    return {
      reason: passed ? `${this.spec.params.both_ways !== false ? 'Down and back up' : 'Through'} in ${r1(ctx.elapsed)} s without touching a kerb: full lock and the rack at its stops, every hairpin.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig(this.dir > 0 ? 'Down' : 'Up', first, 's'),
        ...(this.legTimes.length > 1 ? [fig(this.dir > 0 ? 'Up' : 'Down', ctx.elapsed - (this.legTimes[1] ?? first), 's')] : []), fig('Kerb hits', this.hits)],
    }
  }
}

class Descent extends Rule {
  readonly link = 'brake' as const
  private hottest = -Infinity
  private trace: P2[] = []
  private nextSample = 0
  private gears = new Map<string, number>()
  step(fr: ChallengeFrame, ctx: Context) {
    const disc = Math.max(fr.brakeTemp[0], fr.brakeTemp[1])
    this.hottest = Math.max(this.hottest, disc)
    if (ctx.elapsed >= this.nextSample) { this.trace.push([r1(ctx.distance), r1(disc)]); this.nextSample += 1 }
    const g = String(fr.gear)
    this.gears.set(g, (this.gears.get(g) ?? 0) + ctx.dt)
    const max = this.spec.params.max_front_disc_c ?? 150
    this.note = `front discs ${Math.round(disc)} °C`
    if (disc > max) this.fail(`The front discs reached ${Math.round(disc)} °C ${Math.round(ctx.distance)} m down (the limit is ${max} °C): every metre down turns the car's height into heat. A low gear lets the engine take it.`)
  }
  card(passed: boolean, ctx: Context) {
    const main = [...this.gears].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '-'
    return {
      reason: passed ? `Down in ${r1(ctx.elapsed)} s with the front discs at most ${Math.round(this.hottest)} °C, mostly in ${main === 'N' ? 'neutral' : `gear ${main}`}.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Hottest front disc', this.hottest, '°C'), fig('Limit', this.spec.params.max_front_disc_c ?? 150, '°C'), fig('Mostly in', main)],
      series: [{ name: 'Front disc temperature', x: 'm', y: '°C', kind: 'line' as const, points: this.trace }],
    }
  }
}

class TargetTime extends Rule {
  readonly link = 'suspension' as const
  private top = 0
  private spins = 0
  private stops = 0
  step(fr: ChallengeFrame, ctx: Context) {
    this.top = Math.max(this.top, Math.abs(fr.speedKmh))
    for (const e of fr.events) { if (e.kind === 'wheelspin') this.spins++; if (e.kind === 'bumpStop') this.stops++ }
    this.note = `${r1(ctx.elapsed)} s of ${this.spec.params.target_s ?? '?'} s`
  }
  crossed(which: 'start' | 'finish', dir: number, fr: ChallengeFrame, ctx: Context): Cross {
    const c = super.crossed(which, dir, fr, ctx)
    const target = this.spec.params.target_s ?? Infinity
    if (c === 'done' && ctx.elapsed > target) this.fail(`${r1(ctx.elapsed)} s, over the ${target} s target: on gravel the front tyres can push only about 60 % as hard as on asphalt. Smooth throttle keeps them gripping.`)
    return c
  }
  card(passed: boolean, ctx: Context) {
    return {
      reason: passed ? `${r1(ctx.elapsed)} s, inside the ${this.spec.params.target_s} s target.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Target', this.spec.params.target_s ?? '-', 's'), fig('Top speed', this.top, 'km/h'),
        fig('Wheelspins', this.spins), fig('Bump stop hits', this.stops)],
    }
  }
}

interface Mark { L: Line; name: string; table: boolean; near: boolean; minKmh: number; done: boolean; kmh: number }

class Town extends Rule {
  readonly link = 'suspension' as const
  private bumps: Mark[]
  private lines: Mark[]
  private prev = [NaN, NaN]
  constructor(spec: ChallengeSpec, features: Feature[]) {
    super(spec)
    const z = spec.zone
    this.bumps = features.filter((f) => (f.kind === 'speed_bump' || f.kind === 'speed_table') && f.zone === z && f.crest)
      .map((f) => ({ L: line({ a: f.crest[0], b: f.crest[f.crest.length - 1] }), name: `${f.road} ${f.s} m`, table: f.kind === 'speed_table', near: false, minKmh: Infinity, done: false, kmh: 0 }))
    this.lines = features.filter((f) => f.kind === 'stop_line' && f.zone === z)
      .map((f) => ({ L: line(f as unknown as ChallengeLine), name: `${f.junction} (${f.road})`, table: false, near: false, minKmh: Infinity, done: false, kmh: 0 }))
  }
  step(fr: ChallengeFrame) {
    const x = fr.position[0], y = fr.position[1]
    const px = this.prev[0], py = this.prev[1]
    this.prev[0] = x; this.prev[1] = y
    const kmh = Math.abs(fr.speedKmh)
    const max = this.spec.params.max_bump_kmh ?? 20
    const stopKmh = this.spec.params.stop_kmh ?? 1
    for (const b of this.bumps) {
      if (Number.isNaN(px) || !crossing(b.L, px, py, x, y)) continue
      b.done = true
      b.kmh = Math.max(b.kmh, kmh)
      if (kmh > max) this.fail(`Over the ${b.table ? 'speed table' : 'speed bump'} on ${b.name} at ${Math.round(kmh)} km/h (the limit is ${max}): the damper cannot let the wheel rise fast enough, so the bump goes into the body.`)
    }
    for (const l of this.lines) {
      // Each stop line spans only its approach lane, so any crossing of it is an approach to the junction.
      const d = Math.hypot(x - l.L.mx, y - l.L.my)
      if (d < 8) { l.near = true; l.minKmh = Math.min(l.minKmh, kmh) } else if (d > 10) { l.near = false; l.minKmh = Infinity }
      if (Number.isNaN(px) || !crossing(l.L, px, py, x, y)) continue
      l.done = true
      l.kmh = l.minKmh
      if (l.minKmh >= stopKmh) this.fail(`Through the stop line at ${l.name} without stopping (slowest ${r1(l.minKmh)} km/h): brake to the line, clutch down, then first gear.`)
    }
    const taken = this.bumps.filter((b) => b.done && !b.table).length
    this.note = `bumps ${taken}/${this.spec.params.bumps ?? 6}, stops ${this.lines.filter((l) => l.done).length}`
  }
  crossed(which: 'start' | 'finish', dir: number, _fr: ChallengeFrame, ctx: Context): Cross {
    // Start and finish are the same line: the lap ends crossing it forwards again, round the block.
    if (dir > 0 && ctx.distance > 100) {
      const need = this.spec.params.bumps ?? 6
      const taken = this.bumps.filter((b) => b.done && !b.table).length
      if (taken < need) this.fail(`Only ${taken} of the ${need} speed bumps were crossed: drive the whole block.`)
      if (this.lines.filter((l) => l.done).length < 4) this.fail('Fewer than four junction lines were crossed: drive round the whole block.')
      return 'done'
    }
    if (which === 'start' && dir < 0) return 'abort'
    return 'ignore'
  }
  card(passed: boolean, ctx: Context) {
    const bumps = this.bumps.filter((b) => b.done)
    return {
      reason: passed ? `Round the block in ${r1(ctx.elapsed)} s: every bump under ${this.spec.params.max_bump_kmh ?? 20} km/h and a full stop at every line.` : this.failure!,
      figures: [fig('Time', ctx.elapsed, 's'), fig('Fastest over a bump', bumps.length ? Math.max(...bumps.map((b) => b.kmh)) : 0, 'km/h'),
        fig('Bumps crossed', bumps.filter((b) => !b.table).length), fig('Stop lines', `${this.lines.filter((l) => l.done && l.kmh < (this.spec.params.stop_kmh ?? 1)).length} stopped of ${this.lines.filter((l) => l.done).length}`)],
    }
  }
}

/**
 * Long straight: top speed per gear. The gantries time the run, but the speeds are recorded from where the car enters
 * the road (the lead-in before the start gantry, see `Challenges`), so first gear, used up before the gantry, shows.
 */
class GearTopSpeeds extends Rule {
  static readonly MIN_GEARS = 3
  readonly link = 'drive' as const
  private top = new Map<number, { kmh: number; rpm: number }>()
  private samples = new Map<number, P2[]>()
  private nextSample = 0
  /** The run proper starts at the gantry: the lead-in's records are kept, its sample clock starts again. */
  carryIn() { this.nextSample = 0 }
  starts(which: 'start' | 'finish', dir: number) {
    if (which === 'start' && dir > 0) return true
    if (this.spec.params.either_way !== false && which === 'finish' && dir < 0) { this.dir = -1; return true }
    return false
  }
  step(fr: ChallengeFrame, ctx: Context) {
    const g = fr.gear
    if (typeof g !== 'number' || fr.engine !== 'running' || (fr.clutch !== undefined && fr.clutch !== 'engaged')) return
    const kmh = Math.abs(fr.speedKmh)
    const t = this.top.get(g)
    if (!t || kmh > t.kmh) this.top.set(g, { kmh, rpm: fr.rpm })
    if (ctx.elapsed >= this.nextSample) {
      this.nextSample = ctx.elapsed + 0.25
      let s = this.samples.get(g)
      if (!s) this.samples.set(g, (s = []))
      s.push([r1(kmh), Math.round(fr.rpm)])
    }
    this.note = `gear ${g}: ${Math.round(kmh)} km/h at ${Math.round(fr.rpm)} rpm`
  }
  crossed(which: 'start' | 'finish', dir: number, fr: ChallengeFrame, ctx: Context): Cross {
    if (this.dir > 0) return super.crossed(which, dir, fr, ctx)
    if (which === 'start' && dir < 0) return 'done'
    if (which === 'finish' && dir > 0) return 'abort'
    return 'ignore'
  }
  card(passed: boolean, ctx: Context) {
    const gears = [...this.top.keys()].sort()
    const need = this.spec.params.min_gears ?? GearTopSpeeds.MIN_GEARS
    if (passed && gears.length < need) { passed = false; this.fail(`Only ${gears.length} gear${gears.length === 1 ? '' : 's'} used: take each gear near the limiter before changing up.`) }
    const spec = DEFAULT_SPEC
    const lines: CardSeries[] = spec.gearRatios.map((ratio, i) => {
      const perKmh = (ratio * spec.finalDrive * 60) / (3.6 * spec.wheelRadius * 2 * Math.PI)
      return { name: `Gear ${i + 1} (${ratio}:1)`, x: 'km/h', y: 'rpm', kind: 'line' as const, points: [[0, 0], [r1(6400 / perKmh), 6400]] as P2[] }
    })
    const points: CardSeries[] = gears.map((g) => ({ name: `Gear ${g}, measured`, x: 'km/h', y: 'rpm', kind: 'points' as const, points: this.samples.get(g) ?? [] }))
    const top = Math.max(0, ...gears.map((g) => this.top.get(g)!.kmh))
    return {
      reason: passed ? `Top speed ${Math.round(top)} km/h. Each gear's line is its ratio: the same revs give more speed in a taller gear, until drag, growing with the square of speed, uses up the power.` : this.failure!,
      figures: [fig('Time between the gantries', ctx.elapsed, 's'), ...gears.map((g) => fig(`Gear ${g}`, `${r1(this.top.get(g)!.kmh)} km/h at ${Math.round(this.top.get(g)!.rpm)} rpm`))],
      series: [...lines, ...points],
    }
  }
}

function makeRule(spec: ChallengeSpec, features: Feature[]): Rule {
  switch (spec.rule) {
    case 'hill_start': return new HillStart(spec)
    case 'hold_circle': return new HoldCircle(spec)
    case 'no_bump_stop': return new NoBumpStop(spec)
    case 'rock_crossing': return new RockCrossing(spec)
    case 'hill_climb': return new HillClimb(spec)
    case 'switchbacks': return new Switchbacks(spec, features.filter((f) => f.kind === 'kerb'))
    case 'descent': return new Descent(spec)
    case 'target_time': return new TargetTime(spec)
    case 'town': return new Town(spec, features)
    case 'gear_top_speeds': return new GearTopSpeeds(spec)
  }
  throw new Error(`unknown challenge rule ${(spec as ChallengeSpec).rule}`)
}

// ------------------------------------------------------------------ the watcher

interface Slot {
  spec: ChallengeSpec; start: Line; finish: Line; same: boolean; rule: Rule | null; t0: number; ctx: Context
  /** gear_top_speeds: the recorder running on the lead-in before a gantry, the side it is on (+1 start, −1 finish). */
  lead: GearTopSpeeds | null; leadSide: number; leadT0: number; leadCtx: Context; leadLength: number
}

/**
 * Which lead-in of a gear_top_speeds slot (x, y) is on: +1 behind the start line (up to `leadLength` m before it,
 * within the line's own width and 1 m more), −1 beyond the finish line (for runs the other way), 0 neither.
 */
export function leadSide(start: { ax: number; ay: number; bx: number; by: number }, finish: { ax: number; ay: number; bx: number; by: number },
  leadLength: number, either: boolean, x: number, y: number): number {
  const behind = (L: { ax: number; ay: number; bx: number; by: number }, sign: number) => {
    const sx = L.bx - L.ax, sy = L.by - L.ay
    const len = Math.hypot(sx, sy) || 1
    const ux = sx / len, uy = sy / len
    const mx = (L.ax + L.bx) / 2, my = (L.ay + L.by) / 2
    const along = (x - mx) * -uy + (y - my) * ux // forward (b − a turned left) distance
    const across = (x - mx) * ux + (y - my) * uy
    const d = -sign * along
    return d > 0 && d <= leadLength && Math.abs(across) <= len / 2 + 1
  }
  if (behind(start, 1)) return 1
  if (either && behind(finish, -1)) return -1
  return 0
}

/** The features.json entries that are challenges. */
export function challengeSpecs(features: readonly Feature[]): ChallengeSpec[] {
  return features.filter((f) => f.kind === 'challenge') as unknown as ChallengeSpec[]
}

export class Challenges {
  readonly specs: ChallengeSpec[]
  /** Results finished by the latest `update` (reused array). */
  readonly finished: ChallengeResult[] = []
  /** Every result so far, newest last. */
  readonly history: ChallengeResult[] = []
  /** A jump of the car's origin longer than this between frames (a reset or teleport) ends any run without a result. */
  teleport = 15
  private slots: Slot[]
  private features: readonly Feature[]
  private px = NaN
  private py = NaN
  private lastTime = NaN
  private corners = new Float64Array(12)

  /** `features`: all of features.json (the challenges, and the kerbs, bumps and stop lines some rules need). */
  constructor(features: readonly Feature[]) {
    this.features = features
    this.specs = challengeSpecs(features)
    this.slots = this.specs.map((spec) => {
      const start = line(spec.start), finish = line(spec.finish)
      const same = Math.abs(start.ax - finish.ax) + Math.abs(start.ay - finish.ay) + Math.abs(start.bx - finish.bx) + Math.abs(start.by - finish.by) < 1e-6
      const leadLength = spec.rule === 'gear_top_speeds' ? spec.params.lead_in_m ?? spec.start.s ?? 100 : 0
      return { spec, start, finish, same, rule: null, t0: 0, ctx: { spec, dt: 0, elapsed: 0, distance: 0, corners: this.corners },
        lead: null, leadSide: 0, leadT0: 0, leadCtx: { spec, dt: 0, elapsed: 0, distance: 0, corners: this.corners }, leadLength }
    })
  }

  /** The run in progress (the newest started), for the HUD; null when none. */
  status(): ChallengeStatus | null {
    let best: Slot | null = null
    for (const s of this.slots) if (s.rule && (!best || s.t0 > best.t0)) best = s
    return best ? { zone: best.spec.zone, title: best.spec.title, elapsed: best.ctx.elapsed, note: best.rule!.note } : null
  }

  /** Ends every run without a result (the player gave up, or the car was put back at the yard). */
  abort() {
    for (const s of this.slots) { s.rule = null; s.lead = null }
    this.px = this.py = NaN
  }

  /**
   * Feeds one frame. `contacts` (x, y, z per corner, FL FR RL RR: `TestDrive.vehicle.contactPoint`) places the tyres
   * for the kerb test; without it they are placed from the origin and heading. Returns the results finished now.
   */
  update(fr: ChallengeFrame, contacts?: ArrayLike<number>): ChallengeResult[] {
    this.finished.length = 0
    const x = fr.position[0], y = fr.position[1]
    const px = this.px, py = this.py
    const dt = Number.isNaN(this.lastTime) ? 0 : Math.max(0, fr.time - this.lastTime)
    this.px = x
    this.py = y
    this.lastTime = fr.time
    if (Number.isNaN(px)) return this.finished
    const step = Math.hypot(x - px, y - py)
    if (step > this.teleport) {
      for (const s of this.slots) { s.rule = null; s.lead = null }
      return this.finished
    }
    if (contacts) for (let i = 0; i < 12; i++) this.corners[i] = contacts[i]
    else cornerXY(this.corners, fr)
    for (const s of this.slots) {
      const cs = crossing(s.start, px, py, x, y)
      const cf = s.same ? 0 : crossing(s.finish, px, py, x, y)
      if (!s.rule) {
        let rule: Rule | null = null
        // A lead-in recorder crossing its own line becomes the run, keeping what it recorded.
        const lead = s.lead && ((s.leadSide > 0 && cs) || (s.leadSide < 0 && cf)) ? s.lead : null
        if (lead && lead.starts(s.leadSide > 0 ? 'start' : 'finish', s.leadSide > 0 ? cs : cf)) { rule = lead; lead.carryIn() }
        if (!rule && cs) { rule = makeRule(s.spec, this.features as Feature[]); if (!rule.starts('start', cs)) rule = null }
        if (!rule && cf) { rule = makeRule(s.spec, this.features as Feature[]); if (!rule.starts('finish', cf)) rule = null }
        if (rule) {
          s.rule = rule
          s.lead = null
          s.t0 = fr.time
          s.ctx.elapsed = 0
          s.ctx.distance = 0
        } else if (s.leadLength > 0) this.leadIn(s, fr, x, y, dt, step)
        continue
      }
      const rule = s.rule
      const ctx = s.ctx
      ctx.dt = dt
      ctx.elapsed = fr.time - s.t0
      ctx.distance += step
      rule.step(fr, ctx)
      let outcome: Cross = 'ignore'
      if (rule.failure === null && cs) outcome = rule.crossed('start', cs, fr, ctx)
      if (rule.failure === null && outcome === 'ignore' && cf) outcome = rule.crossed('finish', cf, fr, ctx)
      if (outcome === 'abort') { s.rule = null; continue }
      if (rule.failure !== null || outcome === 'done') this.finish(s, rule.failure === null)
    }
    return this.finished
  }

  /** gear_top_speeds before its gantry: records gear speeds on the lead-in, dropped when the car leaves it. */
  private leadIn(s: Slot, fr: ChallengeFrame, x: number, y: number, dt: number, step: number) {
    const side = leadSide(s.start, s.finish, s.leadLength, s.spec.params.either_way !== false, x, y)
    if (side === 0) { s.lead = null; return }
    if (!s.lead || s.leadSide !== side) {
      s.lead = new GearTopSpeeds(s.spec)
      s.leadSide = side
      s.leadT0 = fr.time
      s.leadCtx.distance = 0
    }
    const ctx = s.leadCtx
    ctx.dt = dt
    ctx.elapsed = fr.time - s.leadT0
    ctx.distance += step
    s.lead.step(fr, ctx)
  }

  private finish(s: Slot, passed: boolean) {
    const rule = s.rule!
    const card = rule.card(passed, s.ctx)
    const ok = passed && rule.failure === null
    const result: ChallengeResult = {
      zone: s.spec.zone, name: s.spec.name, title: s.spec.title, rule: s.spec.rule, passed: ok, time: r1(s.ctx.elapsed),
      reason: ok ? card.reason : rule.failure ?? card.reason, figures: card.figures, series: card.series ?? [],
      link: rule.link, linkLabel: VIEW_LINK[rule.link],
    }
    s.rule = null
    this.finished.push(result)
    this.history.push(result)
  }
}
