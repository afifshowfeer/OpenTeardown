/**
 * Where the air conditioning, the engine and its cooling meet (climate.ts, beltEngine.ts): the engine feels the compressor in the
 * Climate view, and the condenser's heat reaches the radiator in the Cooling view.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AcInputs } from '../src/sim/aircon.ts'
import { Climate } from '../src/sim/climate.ts'
import { boilingPoint, DRIVING, EngineCooling, FAN_ON, type Driving } from '../src/sim/cooling.ts'

const on: AcInputs = { ac: true, fan: 3, recirculate: false, outside: 35, engineRpm: 850, blend: 0 }
const off = { ...on, ac: false }

/** The Climate view for `seconds`, at 60 frames a second and in real time. */
function run(car: Climate, seconds: number, input: AcInputs, each?: (t: number) => void) {
  for (let i = 0; i < seconds * 60; i++) {
    car.run(1 / 60, 1, input)
    each?.((i + 1) / 60)
  }
}

/** The Cooling view for `seconds`. */
function drive(car: Climate, seconds: number, driving: Driving, outside: number, ac: boolean, each?: () => void) {
  const d = DRIVING[driving]
  for (let t = 0; t < seconds; t += 0.5) {
    car.update(0.5, { ac, fan: ac ? 3 : 0, recirculate: false, outside, engineRpm: d.rpm, blend: 0 }, d)
    each?.()
  }
}

test('at idle the compressor pulls the revs down, the throttle catches them; when it lets go they flare up and settle', () => {
  const car = new Climate(35, { rpm: 850 })
  run(car, 3, off)
  assert.ok(Math.abs(car.engine.rpm - 850) < 2, `idles at ${car.engine.rpm.toFixed(0)}`)
  const alone = car.engine.throttle
  assert.ok(alone > 0.05 && alone < 0.2)

  let low = Infinity, after5 = 0
  run(car, 20, on, (t) => {
    low = Math.min(low, car.engine.rpm)
    if (t > 5) after5 = Math.max(after5, Math.abs(car.engine.rpm - 850))
  })
  assert.ok(car.air.clutch)
  assert.ok(850 - low > 30 && 850 - low < 100, `down by ${(850 - low).toFixed(0)} rpm`)
  assert.ok(Math.abs(car.engine.fall - (850 - low)) < 1, 'and the readout says so')
  assert.ok(after5 < 10, `within ${after5.toFixed(0)} rpm after 5 s`)
  assert.ok(car.engine.throttle > 1.8 * alone, `throttle ${(car.engine.throttle * 100).toFixed(0)} % for ${(alone * 100).toFixed(0)}`)
  assert.ok(Math.abs(car.engine.free - alone) < 0.01)

  let high = 0
  run(car, 6, off, () => { high = Math.max(high, car.engine.rpm) })
  assert.ok(high > 865 && high < 950, `up to ${high.toFixed(0)}`)
  assert.ok(Math.abs(car.engine.rpm - 850) < 10 && Math.abs(car.engine.throttle - alone) < 0.03)
})

test('the thermostat\'s cycling is felt at the crankshaft too, and at higher revs the same compressor hardly is', () => {
  const car = new Climate(25, { rpm: 850, cabin: 25 })
  const revs: number[] = []
  run(car, 200, { ...on, outside: 25, fan: 1, recirculate: true }, (t) => { if (t > 30) revs.push(car.engine.rpm) })
  assert.ok(car.air.cycles >= 3)
  assert.ok(Math.min(...revs) < 835 && Math.max(...revs) > 865, `${Math.min(...revs).toFixed(0)} to ${Math.max(...revs).toFixed(0)}`)
  const falls = [850, 2500, 4000].map((rpm) => {
    const c = new Climate(35, { rpm })
    run(c, 10, { ...on, engineRpm: rpm })
    assert.ok(Math.abs(c.engine.rpm - rpm) < 10, `holds ${rpm}`)
    return c.engine.fall
  })
  assert.ok(falls[0] > 2 * falls[1] && falls[1] > falls[2], falls.map((f) => f.toFixed(0)).join(', '))
})

test('started with the air conditioning on, the clutch waits until the engine runs; switched off, the engine turns to a stop', () => {
  const car = new Climate(35)
  let runs = -1, pulled = -1
  run(car, 5, on, (t) => {
    if (runs < 0 && car.engine.running) runs = t
    if (pulled < 0 && car.air.clutch) pulled = t
    assert.ok(!car.air.clutch || car.engine.running)
  })
  assert.ok(runs > 0.1 && runs < 2 && pulled >= runs, `runs after ${runs.toFixed(2)} s, compressor after ${pulled.toFixed(2)}`)
  assert.ok(Math.abs(car.engine.rpm - 850) < 20)
  run(car, 4, { ...on, engineRpm: 0 })
  assert.equal(car.engine.rpm, 0)
  assert.equal(car.air.clutch, false)
  assert.equal(car.engine.throttle, 0)
})

test('nothing comes from nowhere: the belt gives what the compressor takes, the condenser sheds that and the cabin\'s heat', () => {
  const car = new Climate(35, { rpm: 850 })
  run(car, 20, on)
  assert.ok(car.air.clutch)
  const belt = car.engine.drag * (car.engine.rpm * 2 * Math.PI) / 60
  assert.ok(Math.abs(belt / car.air.power - 1) < 0.02, `${belt.toFixed(0)} W at the crankshaft, ${car.air.power.toFixed(0)} W`)
  // Ten minutes on the fast clock for the condenser to warm up, then the means of half an hour: by now the thermostat cycles.
  for (let i = 0; i < 1800; i++) car.run(1 / 60, 20, on)
  let shed = 0, taken = 0
  for (let i = 0; i < 5400; i++) {
    car.run(1 / 60, 20, on)
    shed += car.air.shed / 5400
    taken += (car.air.cooling + car.air.power) / 5400
  }
  // (The evaporator's housing lets some heat in besides the air's.)
  assert.ok(taken > 1000 && shed / taken > 0.99 && shed / taken < 1.08, `${shed.toFixed(0)} W out, ${taken.toFixed(0)} W in`)
  // At the radiator the air is that much warmer.
  const k = car.coolant
  assert.ok(Math.abs((k.airIn - 35) * k.air * 1005 / car.air.shed - 1) < 0.02)
})

test('uphill on a hot day the condenser\'s heat makes the engine run hotter, still short of boiling', () => {
  const hot = [false, true].map((ac) => {
    const car = new Climate(40, { cabin: 40 })
    drive(car, 2400, 'hill', 40, ac)
    return car.coolant
  })
  assert.ok(hot[1].airIn > 41 && hot[0].airIn === 40, `the radiator gets air at ${hot[1].airIn.toFixed(1)} °C`)
  const more = hot[1].engine - hot[0].engine
  assert.ok(more > 2 && more < 8, `${hot[0].engine.toFixed(1)} °C without, ${hot[1].engine.toFixed(1)} with`)
  assert.ok(hot[1].engine < boilingPoint(hot[1].pressure) - 10)
})

test('the fans run for the condenser while the car is slow, however cool the engine is', () => {
  for (const [driving, want] of [['idle', true], ['town', true], ['motorway', false], ['off', false]] as [Driving, boolean][]) {
    const car = new Climate(20, { cabin: 20 })
    drive(car, 30, driving, 20, true)
    assert.ok(car.coolant.engine < FAN_ON - 20 && !car.coolant.fan)
    assert.equal(car.coolant.fansTurn, want, driving)
  }
})

test('without the air conditioning the Cooling view\'s figures are the cooling system\'s own, to the last digit', () => {
  for (const driving of ['idle', 'town', 'hill'] as Driving[]) {
    const d = DRIVING[driving]
    const car = new Climate(30, { cabin: 30 }), alone = new EngineCooling(30)
    drive(car, 1500, driving, 30, false, () => {
      alone.update(0.5, { rpm: d.rpm, speed: d.speed, heat: d.heat, outside: 30, heaterAir: 0, heaterAirIn: 30 })
      assert.equal(car.coolant.engine, alone.engine)
      assert.equal(car.coolant.radiator, alone.radiator)
      assert.equal(car.coolant.fansTurn, alone.fan)
    })
  }
})
