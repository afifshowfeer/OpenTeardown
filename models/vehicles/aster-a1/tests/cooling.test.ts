import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { boilingPoint, DRIVING, EngineCooling, FAN_OFF, FAN_ON, OPEN_START, type Driving } from '../src/sim/cooling.ts'
import { Climate } from '../src/sim/climate.ts'
import type { AcInputs } from '../src/sim/aircon.ts'

function drive(car: EngineCooling, seconds: number, driving: Driving, outside: number, heaterAir = 0, each?: () => void) {
  const { rpm, speed, heat } = DRIVING[driving]
  for (let t = 0; t < seconds; t += 0.5) {
    car.update(0.5, { rpm, speed, heat, outside, heaterAir, heaterAirIn: outside })
    each?.()
  }
}

test('from cold, the thermostat stays shut and the coolant takes the bypass until the engine is warm', () => {
  const car = new EngineCooling(20)
  let warmAt = -1
  let t = 0
  drive(car, 1200, 'idle', 20, 0, () => {
    t += 0.5
    if (car.engine < OPEN_START - 2) {
      assert.ok(car.opening < 0.01, 'shut while cold')
      assert.ok(car.radiatorFlow < 0.01 && car.bypassFlow > 0.25, 'the pump\'s flow goes round the bypass')
    }
    if (warmAt < 0 && car.engine >= OPEN_START) warmAt = t
  })
  assert.ok(warmAt > 300 && warmAt < 900, `warm after ${(warmAt / 60).toFixed(1)} minutes at idle`)
  assert.ok(car.opening > 0.05, 'then it opens')
})

test('warm, the thermostat holds the engine near 90 °C and the radiator sheds the heat', () => {
  for (const driving of ['town', 'motorway'] as Driving[]) {
    const car = new EngineCooling(20)
    drive(car, 1800, driving, 20)
    assert.ok(car.engine > 87 && car.engine < 93, `${driving}: ${car.engine.toFixed(1)} °C`)
    assert.ok(car.opening > 0.02 && car.opening < 0.6, `${driving}: ${Math.round(car.opening * 100)}% open`)
    assert.ok(!car.fan, `${driving}: the car's speed is enough, no fans`)
    assert.ok(Math.abs(car.heatRadiator - DRIVING[driving].heat) < 0.15 * DRIVING[driving].heat, 'heat in ≈ heat out')
    assert.ok(car.radiator < car.engine - 15, 'the radiator cools the coolant on its way through')
  }
})

test('idling on a hot day, the fans switch on and off to hold the temperature', () => {
  const car = new EngineCooling(35)
  let ons = 0
  let wasOn = false
  let hottest = 0
  drive(car, 3600, 'idle', 35, 0, () => {
    if (car.fan && !wasOn) ons++
    wasOn = car.fan
    hottest = Math.max(hottest, car.engine)
  })
  assert.ok(ons >= 2, `fans came on ${ons} times`)
  assert.ok(hottest < FAN_ON + 1, `peaked at ${hottest.toFixed(1)} °C`)
  assert.ok(FAN_OFF < FAN_ON)
})

test('towing uphill on a hot day the fans run but the coolant stays well below boiling', () => {
  const car = new EngineCooling(35)
  drive(car, 1800, 'hill', 35)
  assert.ok(car.fan, 'fans on')
  assert.ok(car.opening > 0.5, 'thermostat wide open')
  assert.ok(car.engine < boilingPoint(car.pressure) - 15, `${car.engine.toFixed(1)} °C`)
  assert.ok(car.pressure > 0.9, 'the warm coolant pressurises the system')
})

test('with the engine off nothing flows and nothing turns', () => {
  const car = new EngineCooling(20)
  drive(car, 600, 'town', 20)
  drive(car, 600, 'off', 20)
  assert.equal(car.pumpFlow, 0)
  assert.equal(car.fan, false)
  assert.ok(car.engine < 88, 'and the engine cools down slowly')
})

test('the heater only warms the cabin air once the engine has warmed the coolant', () => {
  // Driving off on a frosty morning with the knob at full hot.
  const heat: AcInputs = { ac: false, fan: 3, recirculate: false, outside: -5, engineRpm: 2500, blend: 1 }
  const climate = new Climate(-5)
  climate.update(30, heat)
  assert.ok(climate.air.vent < 5, `vents ${climate.air.vent.toFixed(1)} °C with a cold engine`)
  climate.update(1200, heat)
  assert.ok(climate.coolant.engine > 80, `coolant ${climate.coolant.engine.toFixed(1)} °C after 20 minutes`)
  assert.ok(climate.air.vent > 30, `vents ${climate.air.vent.toFixed(1)} °C`)
  assert.ok(climate.air.heating > 2000, `heater ${(climate.air.heating / 1000).toFixed(1)} kW`)
  assert.ok(Math.abs(climate.coolant.heatHeater - climate.air.heating) < 300, 'the heat the air gains is what the coolant loses')
  assert.ok(climate.air.cabin > 10, `cabin ${climate.air.cabin.toFixed(1)} °C`)
  // Turn the knob to cold: the blend door covers the core and the vents blow outside air.
  climate.update(5, { ...heat, blend: 0 })
  assert.ok(Math.abs(climate.air.vent - climate.air.afterEvap) < 1e-9)
  assert.equal(climate.air.heating, 0)
})

test('A/C and heat together dry the air and warm it again', () => {
  const both: AcInputs = { ac: true, fan: 3, recirculate: false, outside: 18, engineRpm: 2500, blend: 0.6 }
  const climate = new Climate(18)
  climate.update(900, both)
  assert.ok(climate.air.clutch || climate.air.stopped === 'cold', 'the compressor runs (or has just cycled)')
  assert.ok(climate.air.afterEvap < 12, `cooled to ${climate.air.afterEvap.toFixed(1)} °C`)
  assert.ok(climate.air.vent > climate.air.afterEvap + 10, `then warmed to ${climate.air.vent.toFixed(1)} °C`)
})

test('the model carries the cooling rig, the thermostat valve, the fans and the heater', () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] =
    JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  const named = (name: string) => nodes.find((n) => n.name === name)
  const rig = JSON.parse(named('Bay_CoolantHoses')!.extras!.coolRig as string)
  const roles = new Set(Object.values(rig.pipes as Record<string, { role: string }>).map((p) => p.role))
  for (const role of ['engine', 'bypass', 'upper', 'radTop', 'radCore0', 'radBottom', 'lower', 'heaterFeed', 'heaterCore', 'heaterReturn']) {
    assert.ok(roles.has(role), `route for ${role}`)
  }
  // The circuit is closed: the upper hose leaves the thermostat, the lower hose ends at the pump, and
  // the heater's return ends on the lower hose.
  const end = (name: string) => rig.pipes[name].points.at(-1)
  const start = (name: string) => rig.pipes[name].points[0]
  const near = (a: number[], b: number[], d = 0.05) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < d
  assert.ok(near(end('lower'), start('pump')), 'lower hose ends at the pump')
  assert.ok(near(end('bypass'), start('pump')), 'bypass ends at the pump')
  assert.ok(near(end('upper'), start('radTop')), 'upper hose ends at the radiator')
  assert.ok(rig.pipes.lower.points.some((p: number[]) => near(p, end('heaterReturn'), 0.01)), 'heater return joins the lower hose')
  const valve = named('Eng_ThermostatValve')!.extras!
  assert.equal(valve.coolMotion, 'thermostat')
  assert.ok((valve.travel as number) > 0.005)
  assert.equal(nodes.filter((n) => n.extras?.coolMotion === 'fan').length, 2)
  assert.equal(named('AC_BlendDoor')!.extras!.acMotion, 'blend')
  assert.ok(named('AC_HeaterCore') && named('Eng_WaterPumpImpeller'))
})

test('the body structure is split into its areas', () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
  const nodes: { name: string; children?: number[] }[] = gltf.nodes
  const body = nodes.find((n) => n.name === 'Body_Structure')!
  const children = (body.children ?? []).map((i) => nodes[i].name)
  for (const name of ['Body_FrontCrash', 'Body_FrontWheelhouses', 'Body_Bulkhead', 'Body_Underbody', 'Body_Sills', 'Body_Sides', 'Body_Rear']) {
    assert.ok(children.includes(name), name)
  }
  const grades = new Set(gltf.materials.map((m: { name: string }) => m.name))
  for (const grade of ['SteelMild', 'SteelHighStrength', 'SteelAdvanced', 'SteelPressHardened']) assert.ok(grades.has(grade), grade)
})
