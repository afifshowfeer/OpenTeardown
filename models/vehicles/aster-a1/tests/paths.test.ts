import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BrakeReadout } from '../src/sim/brakeStore.ts'
import { BAR, BrakeSystem, frontBrake, pedalForces, rearBrake } from '../src/sim/braking.ts'
import { Climate } from '../src/sim/climate.ts'
import { DRIVING } from '../src/sim/cooling.ts'
import { DEFAULT_SPEC, type Pedals } from '../src/sim/drivetrain.ts'
import { car, readCar } from '../src/sim/driveStore.ts'
import { airPath, brakePath, heatPath, stoppingDistance, torquePath, type Path } from '../src/sim/paths.ts'

const NONE: Pedals = { throttle: 0, clutch: 0, brake: 0 }
const near = (a: number, b: number, off: number, what: string) => assert.ok(Math.abs(a - b) <= off, `${what}: ${a} and ${b}`)
const at = (path: Path, name: string) => path.stations.find((s) => s.name === name)!
const value = (path: Path, name: string, i: number) => at(path, name).figures[i].value
const rail = (path: Path) => path.stations.map((s) => s.passes)

/** Every bar fits its track, and every figure can be read. */
function sound(path: Path) {
  for (const s of path.stations) {
    for (const f of s.figures) {
      if (f.share !== undefined) assert.ok(f.share >= 0 && f.share <= 1, `${s.name}: a bar of ${f.share}`)
      assert.ok(!/NaN|Infinity|undefined|-0|−0(?![.\d])/.test(f.text), `${s.name}: "${f.text}"`)
    }
  }
  assert.ok(!/NaN|Infinity|undefined/.test(path.note), path.note)
}

/** Runs the Engine view's car, looking at its torque path all the while. */
function drive(seconds: number, pedals: Pedals) {
  let path = torquePath(readCar(pedals))
  for (let t = 0; t < seconds; t += 1 / 60) {
    car.update(1 / 60, pedals)
    path = torquePath(readCar(pedals))
    sound(path)
  }
  return path
}

test('the torque path: what the gears take from the speed they give to the torque, and the way ends where nothing gets on', () => {
  let path = torquePath(readCar(NONE))
  assert.deepEqual(rail(path), [false, false, false, false], 'all stands still')
  assert.match(path.note, /Nothing turns/)

  car.ignition(NONE)
  assert.equal(at(drive(0.1, NONE), 'Engine').how, 'turned by the starter')
  path = drive(3, NONE)
  assert.deepEqual(rail(path), [true, true, false, false], 'in neutral the way ends in the gearbox')
  assert.equal(value(path, 'Front wheels', 1), 0)

  path = drive(0.5, { ...NONE, clutch: 1 })
  assert.deepEqual(rail(path), [false, false, false, false], 'with the clutch down it ends there')
  assert.match(path.note, /ends at the clutch/)

  // Pulling away in first: the clutch slips, and what does not get through it is heat.
  assert.ok(car.selectGear(1, { ...NONE, clutch: 1 }))
  path = drive(0.4, { throttle: 0.6, clutch: 0.7, brake: 0 })
  assert.equal(at(path, 'Clutch').how, 'slipping')
  const heat = car.clutchTorque * (car.engine - car.input)
  const [given, through, lost] = path.note.match(/[\d.]+(?= kW)/g)!.map(Number)
  near(given, (car.clutchTorque * car.engine) / 1000, 0.06, 'given to the clutch, kW')
  near(through, (car.clutchTorque * car.input) / 1000, 0.06, 'through it, kW')
  near(lost, heat / 1000, 0.06, 'turned into heat, kW')

  // Driving in second: speed and torque change by the same ratios, so the power stays.
  drive(1.5, { throttle: 0.6, clutch: 0.6, brake: 0 })
  drive(3, { throttle: 0.6, clutch: 0, brake: 0 })
  assert.ok(car.selectGear(2, { throttle: 0, clutch: 1, brake: 0 }))
  path = drive(3, { throttle: 0.7, clutch: 0, brake: 0 })
  assert.deepEqual(rail(path), [true, true, true, false])
  const { gearRatios, finalDrive } = DEFAULT_SPEC
  near(value(path, 'Gearbox', 1), value(path, 'Clutch', 1) * gearRatios[1], 1e-9, 'torque behind the gearbox')
  near(value(path, 'Front wheels', 1), value(path, 'Gearbox', 1) * finalDrive, 1e-9, 'torque at the wheels')
  const power = (name: string) => value(path, name, 0) * value(path, name, 1)
  near(power('Front wheels') / power('Clutch'), 1, 1e-6, 'power at the wheels over power behind the clutch')
  near(value(path, 'Engine', 1), value(path, 'Clutch', 1), 6, 'what the engine gives is what the clutch passes, but for the flywheel speeding up')
  assert.match(path.note, /turns harder/)

  // Off the accelerator in gear, the wheels turn the engine.
  path = drive(1, NONE)
  assert.ok(value(path, 'Front wheels', 1) < -20, at(path, 'Front wheels').figures[1].text)
  assert.match(at(path, 'Front wheels').figures[1].text, /^−\d+ N·m$/)
  assert.match(path.note, /wheels turn the engine/)
})

/** What the Brakes view's readout holds (scene/BrakeRig.tsx). */
function readBrakes(b: BrakeSystem, pedal: number): Parameters<typeof brakePath>[0] {
  const { front, rear } = b.axles
  const { foot, servo } = pedalForces(pedal)
  return {
    pedal, foot, servo, master: b.master / BAR, pressure: { front: front.pressure / BAR, rear: rear.pressure / BAR },
    torque: { front: frontBrake(front.pressure).torque, rear: rearBrake(rear.pressure).torque },
    contact: { front: 1, rear: 1 }, slip: { front: front.slip, rear: rear.slip }, speedKmh: b.speed * 3.6, decelG: b.decel / 9.81,
    stop: b.stop && { fromKmh: b.stop.from * 3.6, distance: b.stop.distance, done: b.stop.done },
    absActive: Math.min(front.absQuiet, rear.absQuiet) < 0.15,
  }
}

test('the brake chain: each link follows from the one before, and the stopping distance is foretold', () => {
  const b = new BrakeSystem(undefined, 50 / 3.6)
  let path = brakePath(readBrakes(b, 0))
  assert.deepEqual(rail(path), [false, false, false, false, false], 'nothing is passed on with the pedal up')

  // A steady firm press: a second in, it already says where the car will stand.
  const pedal = 0.55
  let foretold = 0
  for (let t = 0; b.speed > 0 && t < 20; t += 1 / 60) {
    b.update(1 / 60, { pedal, abs: true, cruise: 0 })
    const r = readBrakes(b, pedal)
    path = brakePath(r)
    sound(path)
    if (Math.abs(t - 1) < 1 / 120) {
      foretold = stoppingDistance(r)!
      assert.deepEqual(rail(path), [true, true, true, true, false])
      const road = Number(path.note.match(/([\d.]+) kN/)![1])
      near(road, (r.decelG * 9.81 * 1150) / 1000, 0.06, 'at the road, kN')
      assert.match(path.note, new RegExp(` ${Math.round((r.decelG * 9.81 * 1150) / r.foot)} times as much`))
      assert.ok(r.torque.front > r.torque.rear, 'the front brakes do more')
    }
  }
  assert.ok(b.stop!.done)
  near(foretold / b.stop!.distance, 1, 0.05, 'foretold after a second, over what it was')
  assert.equal(at(path, 'Car').how, 'stopped from 50 km/h')
  assert.equal(at(path, 'Car').figures[1].text, `in ${b.stop!.distance.toFixed(1)} m`)

  // As hard as it goes, the tyres are the limit; without ABS the wheels lock.
  for (const [abs, says] of [[true, /ABS lets out/], [false, /have locked/]] as const) {
    const hard = new BrakeSystem(undefined, 100 / 3.6)
    const notes: string[] = []
    for (let t = 0; t < 1.5; t += 1 / 60) {
      hard.update(1 / 60, { pedal: 1, abs, cruise: 0 })
      const p = brakePath(readBrakes(hard, 1))
      sound(p)
      notes.push(p.note)
    }
    assert.match(notes.at(-1)!, says)
  }
  // Held at its speed again, the last stop stays to be read.
  const again: BrakeReadout['stop'] = { fromKmh: 50, distance: 23.4, done: true }
  assert.equal(at(brakePath({ ...readBrakes(new BrakeSystem(undefined, 10), 0), stop: again }), 'Car').figures[1].text, 'last stop 23.4 m')
})

test('the heat path: its parts are all of the engine’s heat, warming up, warm, in the heat with the A/C on, and with the engine off', () => {
  const run = (outside: number, driving: keyof typeof DRIVING, minutes: number, { ac = false, heater = false, start = undefined as number | undefined } = {}) => {
    const c = new Climate(outside, { cabin: outside })
    if (start !== undefined) c.coolant.engine = start
    const drive = DRIVING[driving]
    for (let t = 0; t < minutes * 60; t += 0.1) {
      c.update(0.1, { ac, fan: heater || ac ? 3 : 0, recirculate: false, outside, engineRpm: drive.rpm, blend: heater ? 1 : 0 }, drive)
    }
    return { r: c.coolant, heat: heatPath(c.coolant) }
  }
  const part = (heat: ReturnType<typeof heatPath>, id: string) => heat.parts.find((p) => p.id === id)!
  const all = (heat: ReturnType<typeof heatPath>) => heat.parts.reduce((sum, p) => sum + p.share, 0)

  const cold = run(5, 'idle', 1)
  assert.ok(part(cold.heat, 'metal').share > 0.8, 'cold, most of it warms the engine')
  const warm = run(20, 'town', 40)
  assert.ok(part(warm.heat, 'radiator').share > 0.6, 'warm, most of it leaves through the radiator')
  const heated = run(0, 'town', 40, { heater: true })
  assert.ok(part(heated.heat, 'heater').watts > 1500, 'the heater takes its part')
  const hot = run(35, 'town', 40, { ac: true })
  for (const { r, heat } of [cold, warm, heated, hot]) {
    near(all(heat), 1, 1e-9, 'the parts of the bar')
    near(heat.total, r.heatIn + Math.max(0, -r.heatStored), 0.02 * r.heatIn + 30, 'what goes out is what came in, W')
  }

  // Engine off while hot: no heat comes in, and the metal gives back what goes out.
  const off = run(20, 'off', 2, { start: 95 })
  assert.match(off.heat.note, /engine is off/)
  assert.match(part(off.heat, 'metal').name, /Given back/)
  assert.equal(part(off.heat, 'metal').share, 0)
  near(part(off.heat, 'metal').watts, off.heat.total, 30, 'given back, over what goes out, W')
})

test('the air on its way: warmer behind the condenser, which counts only while the A/C runs, and again behind the radiator', () => {
  const r = { ac: true, outside: 35, airIn: 38, airOut: 44 }
  assert.deepEqual(airPath(r).map((a) => a.celsius), [35, 38, 44])
  assert.deepEqual(airPath({ ...r, ac: false, airIn: 35 }).map((a) => a.name), ['Outside', 'Behind the radiator'])
})
