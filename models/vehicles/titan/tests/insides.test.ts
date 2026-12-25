/**
 * Task 13 phases 3 and 4: what turns and slides inside the engine, gearbox, transfer case and axles. The model's own parts are
 * checked from its glTF extras (`by`, `turns`, `stations`) against the tooth counts, the crank and the simulation, so the
 * drawing cannot show a gear that slips, a ratio that is wrong or a piston off its crank.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainTurns, auxTurns, outTurns, centreShare, SHAFTS, Trains, wheelTag } from '../src/scene/trains.ts'
import { AXLE_RATIO, DRIVELINE, DRIVE_TEETH, ENGINE, ENGINE_LAYOUT, FORWARD, GEARBOX, GEAR_TEETH, gearboxRatio, REVERSE, VALVE_GEAR } from '../src/spec.ts'
import { CYCLE, CYLINDERS, phaseOf, pinX, pinY, pistonPin } from '../src/sim/crank.ts'
import { Lock } from '../src/sim/driveline.ts'
import { MAIN_GEARS } from '../src/sim/gearbox.ts'
import { Bench } from '../src/sim/bench.ts'
import { Assist } from '../src/sim/assists.ts'
import { WHEELS } from '../src/sim/contracts.ts'
import { rodStroke, TOUCH_BAR } from '../src/sim/brakes.ts'
import { camLift, strokeOf, valveLift } from '../src/sim/valves.ts'
import { readGlb } from './helpers/modelFile.ts'

const files = ['model.glb', 'insides.glb'].map((f) => readGlb(f).gltf)
const nodes = new Map(files.flatMap((f) => f.nodes).map((n) => [n.name, n]))
/** Turns of a part for one of a shaft it follows. */
const turns = (name: string, shaft: string) => {
  const e = nodes.get(name)!.extras!
  const i = (e.by as string[]).indexOf(shaft)
  assert.ok(i >= 0, `${name} does not follow ${shaft}`)
  return (e.turns as number[])[i]
}
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`)

test('every gear ratio by the drawn teeth is within 1.5 % of the specification, forward and reverse', () => {
  for (const g of [...FORWARD, ...REVERSE]) {
    const byTeeth = 1 / (mainTurns(MAIN_GEARS.indexOf(g.lever)) * auxTurns(g.split === 'hi' ? 1 : 0) * outTurns(g.range === 'high' ? 1 : 0))
    const spec = gearboxRatio(g.lever, g.range, g.split) * (g.lever === 'R' ? Math.sign(byTeeth) * Math.sign(GEARBOX.main.R) : 1)
    assert.ok(g.lever !== 'R' || byTeeth < 0, `${g.gear} turns the output backwards`)
    near(byTeeth / spec, 1, 0.015, `gear ${g.gear}`)
  }
})

test('every pair of gears that meshes in the model turns at the ratio of its teeth, the opposite way', () => {
  const T = GEAR_TEETH
  // [part, its teeth, the part it meshes with, that one's teeth, the shaft both follow]
  const pairs: [string, number, string, number, string][] = [
    ['InputShaft', T.input[0], 'Countershaft', T.input[1], 'input'], ['InputShaft', T.input[0], 'Countershaft_R', T.input[1], 'input'],
    ...(['L', '1', '2', '3', '4'] as const).map((g): [string, number, string, number, string] => [`MainGear_${g}`, T.main[g][0], 'Countershaft', T.main[g][1], 'input']),
    ['ReverseIdler', T.idler, 'Countershaft', T.main.R[1], 'input'], ['MainGear_R', T.main.R[0], 'ReverseIdler', T.idler, 'input'],
    ['ReverseIdler_R', T.idler, 'Countershaft_R', T.main.R[1], 'input'], ['MainGear_R', T.main.R[0], 'ReverseIdler_R', T.idler, 'input'],
    ['DriveGear', T.drive[0], 'AuxCounter', T.drive[1], 'aux'], ['SplitterGear', T.splitter[0], 'AuxCounter_R', T.splitter[1], 'aux'],
    ['ReductionGear', T.reduction[0], 'AuxCounter', T.reduction[1], 'aux'],
    ['DropGears', DRIVE_TEETH.drop, 'DropIdler', DRIVE_TEETH.drop, 'transfer'], ['DropIdler', DRIVE_TEETH.drop, 'CentreDiff', DRIVE_TEETH.drop, 'transfer'],
    ['AcrossGear', DRIVE_TEETH.across, 'AcrossIdler', DRIVE_TEETH.across, 'frontOut'], ['FrontOutput', DRIVE_TEETH.across, 'AcrossIdler', DRIVE_TEETH.across, 'frontOut'],
    ['Timing_Crank', 32, 'Camshaft', 64, 'crank'], ['Timing_Crank', 32, 'Timing_PumpIdler', 52, 'crank'], ['Timing_Pump', 28, 'Timing_PumpIdler', 52, 'crank'],
    ['Timing_Crank', 32, 'Timing_CompressorIdler', 52, 'crank'], ['Timing_Compressor', 28, 'Timing_CompressorIdler', 52, 'crank'], ['Timing_Crank', 32, 'Timing_Oil', 24, 'crank'],
  ]
  for (const [a, ta, b, tb, shaft] of pairs) near(turns(a, shaft) * ta, -turns(b, shaft) * tb, 1e-6, `${a} on ${b}`)
  // The crown wheels turn about the axle and their pinions about the truck: 29 teeth to 15.
  for (let n = 1; n <= 4; n++) near(Math.abs(turns(`DiffCarrier_${n}`, `crown${n}`)), Math.abs(turns(`PinionGear_${n}`, `pinion${n}`)), 1e-9, `axle ${n}`)
})

test('a planet between two gears rolls on both: the transfer case, the spiders and the hubs', () => {
  // Speeds seen from the carrier: planet teeth past the sun and past the ring must match.
  const { sun, planet, ring } = DRIVE_TEETH.centre
  near(centreShare(), DRIVELINE.centreFront, 1e-12, 'the sun gives the front its 40 %')
  const front = 13, rear = 7, carrier = DRIVELINE.centreFront * front + (1 - DRIVELINE.centreFront) * rear
  const own = turns('CentrePlanet_1', 'front') * front + turns('CentrePlanet_1', 'transfer') * carrier
  const sunRel = turns('CentreSun', 'front') * front - turns('CentreDiff', 'transfer') * carrier
  const ringRel = turns('CentreRing', 'rear') * rear - turns('CentreDiff', 'transfer') * carrier
  near(own * planet, -sunRel * sun, 1e-3, 'planet on the sun')
  near(own * planet, ringRel * ring, 1e-3, 'planet in the ring')
  for (let n = 1; n <= 4; n++) for (const s of ['L', 'R']) {
    const hub = DRIVE_TEETH.hub
    near(1 + hub.ring / hub.sun, DRIVELINE.hubReduction, 1e-12, 'hub ratio by its teeth')
    // Inside a fixed ring the planet turns against its carrier by ring over planet.
    near(Math.abs(turns(`HubPlanet_${n}${s}1`, `wheel${n}${s}`)), hub.ring / hub.planet, 1e-3, `hub ${n}${s}`)
  }
})

const run = (b: Bench, seconds: number, each: (dt: number) => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    b.step(1 / 60)
    each(1 / 60)
  }
}

test('driving, every shaft agrees with the wheels and with the simulation, in a corner and through gear changes', () => {
  const b = new Bench({ assist: Assist.automatic, gear: 0, parked: false, frontDrive: 1 })
  const tr = new Trains(), A = (n: string) => tr.angle[tr.shaft(n)]
  tr.update(b.truck, 0)
  const gears = new Set<number>()
  let worst = 0
  b.driver.toGear(1, b.truck)
  b.driver.touch.throttle = 0.8
  b.driver.touch.steer = 0.3
  run(b, 25, (dt) => {
    const main0 = A('main'), input0 = A('input')
    tr.update(b.truck, dt)
    const box = b.truck.gearbox
    gears.add(box.gear)
    // Differentials: each carrier at the mean of its sides; the crown on its pinion; the front and the rear on the centre's.
    for (let n = 1; n <= 4; n++) {
      near(A(`crown${n}`), (A(`half${n}L`) + A(`half${n}R`)) / 2, 1e-9, `axle ${n}'s carrier`)
      near(A(`pinion${n}`) * DRIVELINE.crownTeeth[1], A(`crown${n}`) * DRIVELINE.crownTeeth[0], 1e-6, `axle ${n}'s crown wheel`)
    }
    near(A('transfer'), 0.4 * A('front') + 0.6 * A('rear'), 1e-6, 'centre differential')
    if (box.main.engaged) near(A('main') - main0, (A('input') - input0) * mainTurns(box.main.gear), 1e-9, 'the engaged gear and the mainshaft')
    // The output by the wheels against the simulation's own.
    if (b.truck.speed > 3) worst = Math.max(worst, Math.abs(box.output / (b.truck.driveline.sys.omega[b.truck.driveline.body.transferCarrier] || 1) - 1))
  })
  assert.ok(gears.size >= 4, `went through ${[...gears]}`)
  assert.ok(b.truck.speed > 3)
  assert.ok(worst < 0.2, `propshaft 1 twists, no more: ${worst}`)
  let mean = 0
  for (let i = 0; i < WHEELS; i++) mean += b.truck.chassis.spin[i] / WHEELS
  near(A('prop1') / (mean * AXLE_RATIO), 1, 0.02, 'the output flange against the wheels')
})

test('with a wheel on ice the differential\'s spider turns; with its lock in it stands still', () => {
  const spiderTurns = (locks: number) => {
    const b = new Bench({ assist: Assist.helped, gear: 0, parked: false, frontDrive: 1 })
    b.driver.sw.locks = locks
    const tr = new Trains()
    run(b, 6, (dt) => tr.update(b.truck, dt)) // the locks go in, standing
    if (locks) assert.ok(b.truck.driveline.lockIn(Lock.axle3), 'axle 3 locked')
    b.ground.setGrip(4, 0.05)
    const angle = () => (tr.angle[tr.shaft('half3L')] - tr.angle[tr.shaft('crown3')]) * Math.abs(turns('Spider_31', 'half3L'))
    const from = angle()
    b.driver.toGear(1, b.truck)
    b.driver.touch.throttle = 0.5
    run(b, 8, (dt) => tr.update(b.truck, dt))
    return { spider: Math.abs(angle() - from), wheel: Math.abs(b.truck.chassis.spin[4]) }
  }
  const open = spiderTurns(0), locked = spiderTurns(2)
  assert.ok(open.wheel > 1 && locked.wheel > 1, `the truck moves: ${open.wheel}, ${locked.wheel}`)
  assert.ok(open.spider > 0.5, `open, it turned ${open.spider} rad`)
  assert.ok(locked.spider < 0.05, `locked, it turned ${locked.spider} rad`)
})

test('the pistons stand at the end of their rods at every angle, to a millionth of a metre', () => {
  for (const c of CYLINDERS) for (let k = 0; k < 720; k++) {
    const a = (k / 720) * CYCLE, up = pistonPin(c, a)
    const dx = up * Math.sin(c.lean) - pinX(c.throw, a), dy = up * Math.cos(c.lean) - pinY(c.throw, a)
    near(Math.hypot(dx, dy), ENGINE.rod, 1e-6, `cylinder ${c.number} at ${k}`)
    const p = nodes.get(`Piston_${c.number}`)!
    if (k === 0) near(Math.hypot(p.translation![0], p.translation![1] - ENGINE_LAYOUT.crankY), up, 1e-4, `piston ${c.number} drawn at its place`)
  }
})

test('the valves open once a cycle in the right strokes, exhaust before intake, and never touch a piston', () => {
  for (const c of CYLINDERS) {
    let burned = 0
    for (let k = 0; k < 1440; k++) {
      const a = (k / 1440) * CYCLE, ex = camLift(c, 'exhaust', a), inl = camLift(c, 'intake', a)
      const stroke = strokeOf(c, a)
      if (ex > 0.006) assert.equal(stroke, 'exhaust')
      if (inl > 0.006) assert.ok(stroke === 'intake' || stroke === 'compression', stroke)
      if (stroke === 'power' && phaseOf(c, a) < 2) { burned++; near(ex + inl, 0, 1e-12, 'shut while it fires') }
      // Room over the crown, whose rim stands 85 mm above its pin (blender/powertrain.py); the valves' faces are 1 mm over the deck.
      const room = ENGINE_LAYOUT.deck + 0.001 - 0.085 - pistonPin(c, a)
      assert.ok(Math.max(ex, inl) < room, `cylinder ${c.number} at ${k / 2}°: ${Math.max(ex, inl)} in ${room}`)
    }
    assert.ok(burned > 0)
    // The engine brake cracks the exhaust valves open at the top of compression, the right bank first.
    const top = c.fires - 0.2
    near(valveLift(c, 'exhaust', top, 1), 0, 1e-12, 'stage 1 is the flap alone')
    assert.equal(valveLift(c, 'exhaust', top, 2) > 0.001, c.number <= 3)
    assert.ok(valveLift(c, 'exhaust', top, 3) > 0.001)
  }
  assert.ok(VALVE_GEAR.exhaust.closes > VALVE_GEAR.intake.opens, 'they overlap at the top')
})

test('every shaft a part names is one the page knows, and every rig its figures', () => {
  for (const n of nodes.values()) {
    const e = n.extras
    for (const s of (e?.by ?? []) as string[]) assert.ok((SHAFTS as readonly string[]).includes(s), `${n.name}: ${s}`)
    if (e?.by) assert.equal(e.by.length, e.turns.length, n.name)
    if (e?.rig === 'spin' && !/^(Wheel_|SteeringWheel$)/.test(n.name)) assert.ok(e.by, `${n.name} turns with nothing`)
  }
  for (let i = 0; i < WHEELS; i++) for (const p of ['ShoeA', 'ShoeB', 'SCam', 'ChamberRod']) assert.equal(nodes.get(`${p}_${wheelTag(i)}`)?.extras?.wheel, i, p)
  // Each main gear is a station of just one collar, and its fork has the same.
  for (const g of MAIN_GEARS.slice(1).map(String)) {
    const with_ = ['34', '12', 'LR'].filter((k) => nodes.get(`CollarMain_${k}`)!.extras!.stations[g] !== undefined)
    assert.equal(with_.length, 1, g)
    assert.equal(nodes.get(`ShiftFork_${with_[0]}`)!.extras!.stations[g], nodes.get(`CollarMain_${with_[0]}`)!.extras!.stations[g])
  }
})

test('the brake chambers\' rods: slack first, then pressing harder, never past what is drawn', () => {
  assert.equal(rodStroke(0), 0)
  assert.ok(rodStroke(TOUCH_BAR) > 0.5 * rodStroke(8))
  for (let p = 0; p < 12; p += 0.1) {
    assert.ok(rodStroke(p + 0.1) >= rodStroke(p))
    assert.ok(rodStroke(p) < nodes.get('ChamberSpring_1L')!.extras!.length)
  }
  const b = new Bench({ assist: Assist.helped, gear: 0, parked: true })
  run(b, 2, () => {})
  assert.ok(b.truck.brakes.stroke(4) > 0.02, 'parked, the springs push the rear rods out')
  assert.equal(b.truck.brakes.stroke(0), 0)
})
