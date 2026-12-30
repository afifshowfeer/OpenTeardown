import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BAR, BrakeSystem, masterPressure, pedalForces, rearPressure, tyreGrip } from '../src/sim/braking.ts'

const kmh = (v: number) => v / 3.6

/** Brakes from a speed with the pedal held, and reports the stop. */
function stopFrom(speedKmh: number, pedal: number, abs: boolean) {
  const car = new BrakeSystem(undefined, kmh(speedKmh))
  let time = 0
  let lockedTime = 0
  while (car.speed > 0.01 && time < 20) {
    car.update(1 / 60, { pedal, abs, cruise: 0 })
    time += 1 / 60
    if (car.speed > 3 && car.axles.front.slip > 0.6) lockedTime += 1 / 60
  }
  return { car, time, lockedTime, distance: car.stop?.distance ?? NaN }
}

test('pedal free play and take-up give little pressure; then it rises to the maximum', () => {
  assert.equal(masterPressure(0), 0)
  assert.equal(masterPressure(0.05), 0)
  assert.ok(masterPressure(0.25) < 3 * BAR)
  assert.ok(masterPressure(0.6) > 20 * BAR)
  assert.equal(masterPressure(1), 120 * BAR)
  for (let p = 0; p < 1; p += 0.01) assert.ok(masterPressure(p + 0.01) >= masterPressure(p), 'never falls as the pedal goes down')
})

test('the servo does most of the work at full pressure', () => {
  const { foot, servo, master } = pedalForces(1)
  assert.ok(foot > 150 && foot < 350, `foot force ${foot.toFixed(0)} N is a firm push`)
  assert.ok(servo > master * 0.7)
})

test('the rear brakes get less pressure above the knee', () => {
  assert.equal(rearPressure(20 * BAR), 20 * BAR)
  assert.ok(rearPressure(100 * BAR) < 60 * BAR)
})

test('tyre grip peaks at moderate slip and falls when locked', () => {
  const peak = Math.max(...Array.from({ length: 100 }, (_, i) => tyreGrip(i / 100)))
  assert.ok(peak > 0.99)
  assert.ok(tyreGrip(1) < 0.75 && tyreGrip(1) > 0.55)
})

test('without the brake, the wheels roll at road speed and the car holds the set speed', () => {
  const car = new BrakeSystem(undefined, 0)
  for (let i = 0; i < 900; i++) car.update(1 / 60, { pedal: 0, abs: true, cruise: kmh(50) })
  assert.ok(Math.abs(car.speed - kmh(50)) < 0.3)
  assert.ok(Math.abs(car.axles.rear.omega * car.spec.wheelRadius - car.speed) < 0.05)
})

test('a light press slows the car gently without locking', () => {
  const { car, lockedTime, distance } = stopFrom(50, 0.5, true)
  assert.equal(lockedTime, 0)
  assert.ok(distance > 25, `${distance.toFixed(1)} m`)
  assert.equal(car.absCycles, 0)
})

test('an emergency stop with ABS cycles the pressure and keeps the wheels turning', () => {
  const { car, lockedTime, distance } = stopFrom(50, 1, true)
  assert.ok(car.absCycles > 5, `ABS cycled ${car.absCycles} times`)
  assert.ok(lockedTime < 0.1, `locked for ${lockedTime.toFixed(2)} s`)
  assert.ok(distance > 9 && distance < 13, `${distance.toFixed(1)} m from 50 km/h`)
})

test('without ABS the front wheels lock and the stop is longer', () => {
  const withAbs = stopFrom(50, 1, true)
  const without = stopFrom(50, 1, false)
  assert.ok(without.lockedTime > 1, 'the fronts slide')
  assert.ok(without.distance > withAbs.distance * 1.15)
})

test('the car stays stopped while the brake is held', () => {
  const { car } = stopFrom(30, 0.7, true)
  for (let i = 0; i < 120; i++) car.update(1 / 60, { pedal: 0.7, abs: true, cruise: kmh(30) })
  assert.ok(car.speed < 0.01)
  assert.ok(car.stop?.done)
})

test('the ABS is simulated per axle, and its part says so', () => {
  const { axles } = new BrakeSystem()
  assert.deepEqual(Object.keys(axles), ['front', 'rear'], 'one channel for each of these')
  const { components } = JSON.parse(readFileSync(new URL('../data.json', import.meta.url), 'utf8')) as { components: { id: string; description: string; specs: { value: unknown }[] }[] }
  const part = components.find((c) => c.id === 'abs_module')!
  assert.match(part.description, /one per axle/)
  assert.ok(part.specs.some((s) => s.value === 'one channel per axle'))
  assert.ok(components.find((c) => c.id === 'braking')!.specs.some((s) => /simulated as one channel per axle/.test(String(s.value))))
})

test('the model carries the brake rig', () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] =
    JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  const named = (name: string) => nodes.find((n) => n.name === name)
  assert.equal(named('Brake_PedalArm')?.extras?.brakeMotion, 'pedal')
  assert.equal(named('Brake_Pushrod')?.extras?.brakeMotion, 'pushrod')
  assert.equal(named('Brake_SecondaryPiston')?.extras?.ratio, 0.5)
  // Every brake has parts that close the gap: two pads and a caliper or two shoes on each wheel.
  const clamps = nodes.filter((n) => n.extras?.brakeMotion === 'clamp').map((n) => n.name)
  for (const wheel of ['FL_', 'FR_']) assert.equal(clamps.filter((n) => n.startsWith(wheel)).length, 4)
  for (const side of ['L', 'R']) assert.equal(clamps.filter((n) => n.startsWith('Drum_Shoe') && n.endsWith(side)).length, 2)

  const pipes = JSON.parse(named('Brake_Lines')!.extras!.brakePipes as string)
  const wheels = (circuit: string) => Object.values(pipes as Record<string, { circuit: string; from: string; wheels: string[] }>)
    .filter((p) => p.circuit === circuit && p.from === 'abs').flatMap((p) => p.wheels).sort()
  assert.deepEqual(wheels('A'), ['FL', 'RR'], 'diagonal split')
  assert.deepEqual(wheels('B'), ['FR', 'RL'])
})
