/**
 * Phase 3: the driveline behind the gearbox on the bench's eight wheels (TRUCK.md section 4 "Locks", phase 3 step 3).
 * The scenarios (tests/bench/drivelineBench.ts) drive only through the controls: pedals, lever, lock switch, front drive
 * switch. Wheels are numbered 1L 1R 2L … 4R (0 to 7).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DRIVELINE, GEARBOX } from '../src/spec.ts'
import { WHEELS } from '../src/sim/contracts.ts'
import { DRIVE_MESSAGES, DriveEvent, LOCKS, Lock, Prop, lockAsked } from '../src/sim/driveline.ts'
import { Driver } from './bench/drivers.ts'
import {
  COLUMNS, allLocksCircle, axleOnIce, frontDrive, lifted, lockWaits, pull, rollers, shares, splitSlope, tailMean, windUp,
} from './bench/drivelineBench.ts'
import { DriveRig } from './bench/lib/driverig.ts'

const ALL_LOCKS = (1 << LOCKS) - 1
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} vs ${b.toFixed(4)}`)

test('the lock switch: 1 brings the centre and both inter-axle locks, 2 adds axles 3 and 4, 3 adds axles 1 and 2', () => {
  const asked = (p: number) => Array.from({ length: LOCKS }, (_, k) => lockAsked(p, k))
  assert.deepEqual(asked(0), [false, false, false, false, false, false, false])
  assert.deepEqual(asked(1), [true, true, true, false, false, false, false])
  assert.deepEqual(asked(2), [true, true, true, false, false, true, true])
  assert.deepEqual(asked(3), [true, true, true, true, true, true, true])
})

test('rollers, open: the differentials split 40:60 and 50:50 whatever the speeds (10 % to each front wheel, 15 % rear)', () => {
  const { rig, rec } = rollers(0)
  const s = shares(rec, 1)
  for (let i = 0; i < 4; i++) near(s[i], 0.1, 0.002, `wheel ${i}`)
  for (let i = 4; i < 8; i++) near(s[i], 0.15, 0.002, `wheel ${i}`)
  // The lightly loaded rear rollers run faster: the differentials let them.
  assert.ok(rig.ground.rollerSpeed(4) > 2 * rig.ground.rollerSpeed(0))
  assert.equal(rig.driveline.lockLamps, 0)
})

test('rollers, every lock in: all eight turn together and the torque follows the load', () => {
  const { rig, rec } = rollers(3)
  assert.equal(rig.driveline.lockLamps, ALL_LOCKS)
  const s = shares(rec, 1)
  const v0 = rig.ground.rollerSpeed(0)
  for (let i = 1; i < WHEELS; i++) near(rig.ground.rollerSpeed(i), v0, 0.01 * v0, `roller ${i}`)
  // Front rollers are loaded three times the rear's: at one speed each takes three times the torque.
  for (let i = 0; i < 4; i++) near(s[i] / s[4 + (i & 1)], 3, 0.15, `wheel ${i} over rear`)
})

test('split surface (left side on ice, 10 %): positions 0 and 1 do not climb, 2 and 3 do', () => {
  const end: number[] = []
  for (let p = 0; p <= 3; p++) {
    const { rig, rec, lampsAtRest } = splitSlope(p)
    const want = [0, 0b111, 0b1100111, ALL_LOCKS][p]
    assert.equal(lampsAtRest, want, `position ${p}: the locks go in at rest`)
    end.push(rig.speedKmh)
    if (p <= 1) assert.ok(rec.last('x') < 0 && rig.speedKmh < 0, `position ${p} should not climb (x ${rec.last('x').toFixed(2)} m)`)
    else assert.ok(rec.last('x') > 2 && rig.speedKmh > 1.5, `position ${p} should climb (x ${rec.last('x').toFixed(2)} m)`)
  }
  assert.ok(end[3] > end[2], 'all locks climb faster than the rear cross-axle locks alone')
})

test('split surface: open, the ice wheels spin and every wheel gets the same small torque; position 3 drives the grippy side', () => {
  const open = splitSlope(0)
  const T = (r: typeof open, w: number) => tailMean(r.rec, COLUMNS[7 + w], 1)
  // Open: each axle's two wheels get equal torque (the ice wheel's), so the grippy wheel cannot use its grip.
  // (Within 10 %: the spinning wheel's half-shaft and hub take some of its side's torque to spin up.)
  for (let a = 0; a < 4; a++) near(T(open, 2 * a), T(open, 2 * a + 1), 0.1 * Math.abs(T(open, 2 * a + 1)) + 5, `axle ${a + 1} L vs R`)
  const locked = splitSlope(3)
  for (let a = 0; a < 4; a++) assert.ok(T(locked, 2 * a + 1) > 3 * T(locked, 2 * a), `axle ${a + 1}: the grippy right wheel takes most`)
  const sumOpen = Array.from({ length: 8 }, (_, w) => T(open, w)).reduce((x, y) => x + y, 0)
  const sumLocked = Array.from({ length: 8 }, (_, w) => T(locked, w)).reduce((x, y) => x + y, 0)
  assert.ok(sumLocked > 2.5 * sumOpen, `locked ${sumLocked.toFixed(0)} vs open ${sumOpen.toFixed(0)} N·m`)
})

test('one axle on ice both sides (10 %): open it does not climb; the longitudinal locks (position 1) climb', () => {
  const open = axleOnIce(0)
  assert.ok(open.rec.last('x') < 0.5 && open.rig.speedKmh < 0.5, `open: x ${open.rec.last('x').toFixed(2)} m`)
  const p1 = axleOnIce(1)
  assert.ok(p1.rec.last('x') > 5 && p1.rig.speedKmh > 3, `position 1: x ${p1.rec.last('x').toFixed(2)} m`)
})

test('one wheel lifted: open, it spins and nothing else drives (the truck only creeps on its spin-up); locked, the rest drive', () => {
  const open = lifted(0)
  const L = open.rig.driveline
  let others = 0
  for (let i = 1; i < WHEELS; i++) others += L.wheelSpeed(i) / 7
  assert.ok(L.wheelSpeed(0) > 5 * others, `lifted ${L.wheelSpeed(0).toFixed(1)} vs others ${others.toFixed(2)} rad/s`)
  const p1 = lifted(1)
  const p3 = lifted(3)
  assert.ok(p1.rec.last('x') > 2 * open.rec.last('x'), `position 1 travels ${p1.rec.last('x').toFixed(1)} m vs open ${open.rec.last('x').toFixed(1)} m`)
  // Position 1: axle 1's own differential is open, so its grounded wheel gets only what the lifted one takes.
  const s1 = shares(p1.rec, 1)
  assert.ok(Math.abs(s1[0]) < 0.01 && Math.abs(s1[1]) < 0.01, 'position 1: axle 1 drives nothing')
  for (let i = 2; i < WHEELS; i++) assert.ok(s1[i] > 0.05, `position 1: wheel ${i} drives`)
  // Position 3: axle 1's lock passes its torque to the grounded wheel.
  const s3 = shares(p3.rec, 1)
  assert.ok(Math.abs(s3[0]) < 0.01, 'position 3: the lifted wheel carries nothing')
  for (let i = 1; i < WHEELS; i++) assert.ok(s3[i] > 0.05, `position 3: wheel ${i} drives`)
  near(p3.rig.driveline.wheelSpeed(0), p3.rig.driveline.wheelSpeed(1), 0.01, 'position 3: the lifted wheel turns with its partner')
})

test('wind-up: round a tight circle with the locks in, the propshafts wind up; the locks hold it in when switched off until the truck rolls back', () => {
  const { rig, rec, marks } = windUp(1)
  const at = (t: number, c: string) => {
    const ts = rec.column('t')
    const i = ts.findIndex((x) => x >= t - 1e-9)
    return rec.column(c)[i < 0 ? ts.length - 1 : i]
  }
  // Built: the steered front axles run on the bigger arcs, so the front propshaft is wound back against the rear.
  const front = at(marks.built, 'prop2'), rear = at(marks.built, 'prop3')
  assert.ok(front < -1000 && rear > 1000, `front ${front.toFixed(0)}, rear ${rear.toFixed(0)} N·m`)
  // Stopped and the brakes off: the twist stays (the tyres hold it).
  assert.ok(at(marks.held, 'prop3') > 1000, 'twist kept at a standstill')
  // Switched to 0: the wound locks stay in (lamps on) and say so.
  const lamps = at(marks.switchedOff, 'lamps')
  assert.ok((lamps & (1 << Lock.centre)) !== 0, 'centre lock held in by wind-up')
  // Rolled back: they let go and the twist is gone.
  assert.equal(rig.driveline.lockLamps, 0, 'released by rolling back')
  assert.ok(Math.abs(rig.driveline.propTorque(Prop.front)) < 200, `front prop ${rig.driveline.propTorque(Prop.front).toFixed(0)} N·m after release`)
})

test('wind-up: a lock asked out while it carries more than lockHold raises lockHeld, with a message', () => {
  const rig = new DriveRig({ kind: 'truck', radius: 10 })
  rig.start(1, 0, 1)
  rig.controls.locks = 1
  rig.run(0.4)
  rig.controls.handThrottle = 900
  const t0 = rig.time
  rig.run(2, () => { rig.controls.clutch = Math.max(0, 1 - (rig.time - t0) / 2) })
  rig.run(8)
  assert.ok(Math.abs(rig.driveline.lockTorque(Lock.centre)) > DRIVELINE.lockHold)
  rig.controls.locks = 0
  const events: number[] = []
  rig.run(0.5, () => { if (rig.driveline.event) events.push(rig.driveline.event) })
  assert.ok(events.includes(DriveEvent.lockHeld))
  assert.ok(rig.driveline.lockIn(Lock.centre))
  assert.ok(DRIVE_MESSAGES[DriveEvent.lockHeld].length > 0)
})

test('lock engagement waits for matching speeds: asked while the ice wheels spin, they wait; lifted, they go in; then it climbs', () => {
  const r = lockWaits()
  // While the left wheels of axles 3 and 4 spin and the rear runs ahead of the front, those locks wait.
  assert.equal(r.lampsSpinning & (1 << Lock.axle3), 0)
  assert.equal(r.lampsSpinning & (1 << Lock.axle4), 0)
  assert.equal(r.lampsSpinning & (1 << Lock.centre), 0)
  assert.ok(r.inAt - r.marks.lifted < 1.5, `all in ${(r.inAt - r.marks.lifted).toFixed(2)} s after lifting`)
  assert.ok(r.rig.speedKmh > 3, 'climbs on the locks')
})

test('no lock goes in outside its window, whatever the driver does', () => {
  const rig = new DriveRig({ kind: 'truck', grade: 0.1, grip: [0.1, 1, 0.1, 1, 0.1, 1, 0.1, 1] })
  rig.start(1, 0, 1)
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const was = new Array<boolean>(LOCKS).fill(false)
  const before = new Array<number>(LOCKS).fill(0)
  let checked = 0
  for (let n = 0; n < 40; n++) {
    rig.controls.locks = Math.floor(rnd() * 4)
    rig.controls.throttle = rnd() * 0.8
    rig.controls.clutch = rnd() < 0.3 ? 1 : 0
    rig.run(0.25, () => {
      for (let k = 0; k < LOCKS; k++) {
        const now = rig.driveline.lockIn(k)
        if (now && !was[k]) {
          checked++
          // The speed across at the start of the step it went in, and after it (the solver joins the two).
          assert.ok(Math.abs(before[k]) < DRIVELINE.lockWindowRpm, `lock ${k} went in at ${before[k].toFixed(1)} rpm`)
          assert.ok(Math.abs(rig.driveline.lockDelta(k)) < 1e-6, `lock ${k} joined`)
        }
        was[k] = now
        before[k] = rig.driveline.lockDelta(k)
      }
    })
  }
  assert.ok(checked > 5, `${checked} engagements seen`)
})

test('front drive: 8x4 to 8x8 and back, each held under load and going over once stopped with the clutch down', () => {
  const { rig, rec, marks, times } = frontDrive()
  // Held while pulling: the collar did not leave for the 1.5 s after each request.
  assert.ok(times.leftFor8x8 >= marks.stopped, `left for 8x8 at ${(times.leftFor8x8 - marks.asked).toFixed(2)} s after asking`)
  assert.ok(times.leftFor8x4 >= marks.stoppedBack, `left for 8x4 at ${(times.leftFor8x4 - marks.back).toFixed(2)} s after asking`)
  assert.ok(times.in8x8 - marks.stopped < 2, `8x8 in ${(times.in8x8 - marks.stopped).toFixed(2)} s after stopping`)
  assert.ok(times.in8x4 - marks.stoppedBack < 2.5, `8x4 in ${(times.in8x4 - marks.stoppedBack).toFixed(2)} s after stopping`)
  // 8x8: the front takes 40 % (just before going back); 8x4 at the end: nothing.
  const sum = (from: number, to: number) => {
    const t = rec.column('t')
    let f = 0, all = 0
    for (let i = 0; i < t.length; i++) if (t[i] >= from && t[i] < to) for (let w = 0; w < WHEELS; w++) {
      const v = rec.column(COLUMNS[7 + w])[i]
      all += v
      if (w < 4) f += v
    }
    return f / all
  }
  near(sum(marks.back - 1, marks.back), 0.4, 0.01, '8x8 front share')
  near(sum(rig.time - 1, rig.time + 1), 0, 0.01, '8x4 front share')
  assert.ok(rig.driveline.frontOut)
})

test('front drive: asked under load it says it is held; with too little air nothing moves and it says so', () => {
  const rig = new DriveRig({ kind: 'truck', grade: 0.1 })
  rig.start(1, 0, 0)
  rig.controls.throttle = 0.3
  const t0 = rig.time
  rig.run(1.5, () => { rig.controls.clutch = Math.max(0, 1 - (rig.time - t0) / 1.5) })
  rig.run(5)
  rig.controls.frontDrive = 1
  const events: number[] = []
  rig.run(0.5, () => { if (rig.driveline.event) events.push(rig.driveline.event) })
  assert.ok(events.includes(DriveEvent.frontHeld))
  assert.ok(rig.driveline.frontOut)

  const dry = new DriveRig({ kind: 'truck' })
  dry.start(0, 0, 0)
  dry.air = 3
  dry.controls.frontDrive = 1
  dry.controls.locks = 3
  const ev2: number[] = []
  dry.run(1, () => { if (dry.driveline.event) ev2.push(dry.driveline.event) })
  assert.ok(ev2.includes(DriveEvent.airLow))
  assert.ok(dry.driveline.frontOut)
  assert.equal(dry.driveline.lockLamps, 0)
})

test('60 s round a tight circle with every lock in: steady, finite, the locks stay in', () => {
  const { rig, rec } = allLocksCircle(60)
  assert.ok(rec.data.every((c) => c.every(Number.isFinite)), 'finite')
  const t = rec.column('t'), lamps = rec.column('lamps')
  for (let i = 0; i < t.length; i++) if (t[i] > 1) assert.equal(lamps[i], ALL_LOCKS, `lamps at ${t[i].toFixed(1)} s`)
  // Steady over the last 30 s: speed and every propshaft's torque.
  for (const c of ['kmh', 'prop1', 'prop2', 'prop3', 'prop4', 'prop5']) {
    const v = rec.column(c).filter((_, i) => t[i] > t[t.length - 1] - 30)
    const lo = Math.min(...v), hi = Math.max(...v)
    assert.ok(hi - lo < 0.02 * Math.max(Math.abs(hi), Math.abs(lo)) + 5, `${c} ${lo.toFixed(1)}..${hi.toFixed(1)}`)
  }
  assert.ok(rig.speedKmh > 1 && rig.engine.running)
})

test('reactions: each housing takes its wheels\' torque about the axle; the pinions\' about the long axis balance the clutch', () => {
  const { rig } = pull({ kind: 'truck' }, { locks: 0, gear: 3, throttle: 0.4, seconds: 12 })
  const L = rig.driveline, o = rig.out
  for (let a = 0; a < 4; a++) {
    const wheels = L.wheelTorque(2 * a) + L.wheelTorque(2 * a + 1)
    near(o.housingTorque[a], -wheels, 0.02 * Math.abs(wheels) + 2, `axle ${a + 1} housing about X`)
    assert.ok(o.housingRoll[a] < 0, `axle ${a + 1} roll reaction under drive`)
  }
  const roll = o.housingRoll.reduce((x, y) => x + y, 0)
  const clutch = rig.clutchTorque
  near(roll + o.engineReaction, -clutch, 0.02 * Math.abs(clutch) + 2, 'Σ roll + frame = −clutch torque at steady speed')
})

test('joined to phase 2: the good driver goes through 1 to 18 and back on the 8x8 driveline with no grind or refusal', () => {
  const rig = new DriveRig({ kind: 'truck' })
  rig.start(0, 0, 1)
  rig.controls.parkBrake = 0
  const d = new Driver(rig, 0)
  d.run(d.allGears(), 400)
  assert.equal(d.log.length, 35, 'pull-away + 17 up + 17 down')
  for (const l of d.log) {
    assert.ok(l.ok, `${l.kind} ${l.from} → ${l.to} did not end in gear ${l.to}`)
    assert.equal(l.knocks + l.refusals, 0, `${l.kind} ${l.from} → ${l.to}: ${l.knocks} knocks, ${l.refusals} refusals`)
    // With the propshafts' give, the collar's torque rings for a moment as the clutch goes down: the lever may be held
    // for a few milliseconds, never longer (phase 2's rigid bench had none).
    if (l.stuck) assert.ok(l.out - l.start < 0.12 + 0.03, `${l.from} → ${l.to} held ${(l.out - l.start - 0.12).toFixed(3)} s`)
  }
  assert.ok(rig.engine.running, 'no stall')
  assert.ok(rig.gearbox.engagedAt < GEARBOX.dog.clean)
})

test('every failure has a short message saying what to do', () => {
  for (const e of [DriveEvent.lockWaiting, DriveEvent.lockHeld, DriveEvent.frontWaiting, DriveEvent.frontHeld, DriveEvent.airLow]) {
    const m = DRIVE_MESSAGES[e]
    assert.ok(m && m.length < 140, `event ${e}`)
  }
})

test('deterministic: the same drive gives the same buffer to the last digit', () => {
  const a = splitSlope(3, 3).rig
  const b = splitSlope(3, 3).rig
  for (let i = 0; i < a.buffer.length; i++) assert.ok(Object.is(a.buffer[i], b.buffer[i]), `slot ${i} (${a.layout.find(i)?.name})`)
})
