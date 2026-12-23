import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Drivetrain } from '../src/sim/drivetrain.ts'
import { liftAt, linkageFrom, pose, SPEEDS, WiperMotor } from '../src/sim/wipers.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const named = (name: string) => nodes.find((n) => n.name === name)
const linkage = linkageFrom(named('Wiper_Assembly')!.extras!.wiperLinkage as string)

/** The linkage through one full turn of the crank, a degree at a time. */
function turnOnce() {
  const poses = []
  let theta: number | undefined
  for (let i = 0; i <= 360; i++) {
    const p = pose(linkage, linkage.phiPark + (i * Math.PI) / 180, theta)
    theta = p.theta
    poses.push(p)
  }
  return poses
}

test('one turn of the crank swings the wipers about 100 degrees up and back', () => {
  const poses = turnOnce()
  const sweeps = poses.map((p) => (p.sweep * 180) / Math.PI)
  assert.ok(Math.min(...sweeps) > -0.5, 'parked is the bottom of the swing')
  assert.ok(Math.max(...sweeps) > 95 && Math.max(...sweeps) < 106, `sweep ${Math.max(...sweeps).toFixed(1)}°`)
  assert.ok(Math.abs(sweeps[360]) < 0.01, 'back where it started')
})

test('every link keeps its length, and the passenger arm copies the driver arm', () => {
  const span = Math.hypot(linkage.passenger[0] - linkage.driver[0], linkage.passenger[1] - linkage.driver[1])
  for (const p of turnOnce()) {
    assert.ok(Math.abs(Math.hypot(p.driverEnd[0] - p.pin[0], p.driverEnd[1] - p.pin[1]) - linkage.rod) < 1e-9)
    assert.ok(Math.abs(Math.hypot(p.passengerEnd[0] - p.driverEnd[0], p.passengerEnd[1] - p.driverEnd[1]) - span) < 1e-9)
  }
})

test('each arm leans on its hinge and each blade rocks on its saddle, a little, all through the sweep', () => {
  const top = Math.max(...turnOnce().map((p) => p.sweep))
  for (const side of ['R', 'L']) {
    for (const [name, key] of [[`Wiper_Arm${side}`, 'lean'], [`Wiper_Blade${side}`, 'rock']] as const) {
      const node = named(name)
      assert.ok(node?.extras?.wiperLift, `${name} has its table`)
      const lift = JSON.parse(node.extras.wiperLift as string) as { step: number; axis: number[]; hinge: number[] } & Record<string, number[]>
      const values = lift[key]
      assert.ok((values.length - 1) * lift.step >= top, `${name} covers the whole sweep`)
      assert.ok(values.every((v) => Math.abs(v) < (4 * Math.PI) / 180), `${name}: under 4 degrees`)
      assert.ok(Math.abs(Math.hypot(...lift.axis) - 1) < 1e-3, `${name}: a unit axis`)
      // In straight lines between the steps, and held at the ends.
      const table = { step: lift.step, values }
      assert.equal(liftAt(table, 0), values[0])
      assert.ok(Math.abs(liftAt(table, lift.step * 1.5) - (values[1] + values[2]) / 2) < 1e-12)
      assert.equal(liftAt(table, -0.01), values[0])
      assert.equal(liftAt(table, 99), values[values.length - 1])
    }
  }
})

test('switched off mid-wipe, the motor runs on until the blades are parked', () => {
  const motor = new WiperMotor()
  for (let i = 0; i < 30; i++) motor.update(1 / 60, 'low')
  assert.equal(motor.parked, false)
  let time = 0
  while (!motor.parked && time < 3) {
    motor.update(1 / 60, 'off')
    time += 1 / 60
  }
  assert.equal(motor.parked, true)
  assert.equal(motor.angle, 0)
  assert.equal(motor.wipes, 1)
})

test('low and high speed give their wipes a minute; intermittent pauses between wipes', () => {
  for (const mode of ['low', 'high'] as const) {
    const motor = new WiperMotor()
    for (let i = 0; i < 60 * 60; i++) motor.update(1 / 60, mode)
    assert.ok(Math.abs(motor.wipes - SPEEDS[mode]) <= 1, `${mode}: ${motor.wipes}`)
  }
  const motor = new WiperMotor()
  for (let i = 0; i < 60 * 60; i++) motor.update(1 / 60, 'int')
  assert.ok(motor.wipes > 8 && motor.wipes < 14, `intermittent: ${motor.wipes}`)
})

test('the fuel line runs from the pump in the tank to the fuel rail', () => {
  const pipes = JSON.parse(named('Fuel_Lines')!.extras!.fuelPipes as string)
  const points: number[][] = pipes.feed.points
  const first = points[0]
  const last = points[points.length - 1]
  assert.ok(first[2] < -0.6, 'starts under the rear seat (glTF Z is forward)')
  assert.ok(last[2] > 1.4, 'ends at the engine')
  for (const name of ['Fuel_TankShell', 'Fuel_PumpModule', 'Fuel_Filter', 'Fuel_FillerNeck']) assert.ok(named(name), name)
})

test('the engine burns more petrol under load than at idle, and none when off', () => {
  const car = new Drivetrain()
  assert.equal(car.fuelFlow, 0)
  car.ignition({ throttle: 0, clutch: 1, brake: 0 })
  for (let i = 0; i < 4 * 60; i++) car.update(1 / 60, { throttle: 0, clutch: 1, brake: 0 })
  const idle = car.fuelFlow
  // Revving up in neutral (not yet at the rev limiter, which cuts the fuel).
  for (let i = 0; i < 8; i++) car.update(1 / 60, { throttle: 1, clutch: 1, brake: 0 })
  assert.ok(idle > 0.05 && idle < 0.6, `idle ${idle.toFixed(2)} g/s`)
  assert.ok(car.fuelFlow > idle * 3, `full throttle ${car.fuelFlow.toFixed(2)} g/s`)
})
