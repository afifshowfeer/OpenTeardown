import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { AirCon, CUT_OUT, saturationPressure, saturationTemperature, type AcInputs } from '../src/sim/aircon.ts'

const on: AcInputs = { ac: true, fan: 4, recirculate: true, outside: 35, engineRpm: 850 }

function run(car: AirCon, seconds: number, input: AcInputs) {
  for (let t = 0; t < seconds; t += 0.1) car.update(0.1, input)
}

test('R134a boils near 2 bar at 0 °C and condenses near 14 bar at 55 °C', () => {
  assert.ok(Math.abs(saturationPressure(0) - 1.9) < 0.1)
  assert.ok(Math.abs(saturationPressure(55) - 14) < 0.3)
  assert.ok(Math.abs(saturationTemperature(saturationPressure(23)) - 23) < 1e-9)
})

test('switched off, both sides sit at one pressure', () => {
  const car = new AirCon(35)
  run(car, 30, { ...on, ac: false })
  assert.equal(car.clutch, false)
  assert.ok(Math.abs(car.high - car.low) < 0.1)
})

test('running, the high side is far above the low side and the vents blow cold', () => {
  const car = new AirCon(35)
  run(car, 60, on)
  assert.ok(car.high > 8 && car.high < 18, `high ${car.high.toFixed(1)} bar`)
  assert.ok(car.low > 1 && car.low < 4, `low ${car.low.toFixed(1)} bar`)
  assert.ok(car.vent < 20, `vents ${car.vent.toFixed(1)} °C`)
  assert.ok(saturationTemperature(car.high) > 35, 'condenses above the outside temperature, so it can shed heat')
})

test('the cabin cools down from a hot soak', () => {
  const car = new AirCon(35, 45)
  run(car, 600, on)
  assert.ok(car.cabin < 30, `cabin ${car.cabin.toFixed(1)} °C after 10 minutes`)
})

test('the thermostat cycles the compressor to keep the evaporator from freezing', () => {
  const car = new AirCon(35, 25)
  let lowest = Infinity
  for (let t = 0; t < 600; t += 0.1) {
    car.update(0.1, { ...on, fan: 1, engineRpm: 2500 })
    lowest = Math.min(lowest, car.evaporator)
  }
  assert.ok(car.cycles >= 3, `${car.cycles} cycles`)
  assert.ok(lowest > CUT_OUT - 1.5, `evaporator never below ${lowest.toFixed(1)} °C`)
})

test('no cooling without the engine or the fan', () => {
  for (const input of [{ ...on, engineRpm: 0 }, { ...on, fan: 0 }]) {
    const car = new AirCon(35)
    run(car, 30, input)
    assert.equal(car.clutch, false)
    assert.equal(car.power, 0)
  }
})

test('the model carries the A/C loop and the compressor is on the belt', () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] =
    JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  const rig = JSON.parse(nodes.find((n) => n.name === 'AC_Assembly')!.extras!.acRig as string)
  assert.deepEqual(Object.keys(rig.pipes), ['discharge', 'condenser', 'liquid', 'evaporator', 'suction'])
  // The loop is closed: each section starts close to where the one before it ends (the suction gas
  // passes through the compressor to come out of the discharge port).
  const names = Object.keys(rig.pipes)
  for (let i = 0; i < names.length; i++) {
    const end = rig.pipes[names[i]].points.at(-1)
    const start = rig.pipes[names[(i + 1) % names.length]].points[0]
    assert.ok(Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]) < 0.1, `${names[i]} joins the next section`)
  }
  assert.equal(nodes.filter((n) => n.extras?.acMotion === 'piston').length, 5)
})
