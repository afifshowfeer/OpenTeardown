/**
 * The transmission's state machine and its judge of shifts (transmission.ts), with the whole truck at Ultra Realistic driven by the
 * gearbox bench's scripted driver, who works only the pedals, lever, switch and button: a double clutch, a float, a single clutch,
 * splits good and bad; the gear asked for apart from the gear in; wear; and that the two modes share one gearbox.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist, changeLock } from '../src/sim/assists.ts'
import { GearEvent } from '../src/sim/gearbox.ts'
import { shiftVerdict } from '../src/sim/shiftHints.ts'
import { Technique, TransState, ShiftStep, requestedGear, transmission, transState, transStep, transText } from '../src/sim/transmission.ts'
import { RPM } from '../src/sim/table.ts'
import { Truck } from '../src/sim/truck.ts'
import { TruckMessages } from '../src/sim/truckMessages.ts'
import { GEARBOX } from '../src/spec.ts'
import { Driver, type Move, type ShiftRig } from './bench/drivers.ts'

const FLAT = flatGround(0)

function rig(gear: number, kmh: number, assist: number = Assist.ultra) {
  const truck = new Truck()
  truck.reset(FLAT, 0, 0, Math.PI / 2, { gear, kmh, running: true, parked: false, assist })
  const seen: string[] = []
  let events = 0
  const shiftRig = {
    controls: truck.controls, gearbox: truck.gearbox, shifter: truck.shifter,
    get time() { return truck.time },
    get rpm() { return truck.rpm },
    get inputRpm() { return truck.gearbox.input * RPM },
    get mainRpm() { return truck.gearbox.mainshaft * RPM },
    get outputRpm() { return truck.gearbox.output * RPM },
    get speedKmh() { return truck.speedKmh },
    step() {
      truck.step(FLAT)
      events |= truck.gearEvents
      const now = transText(transmission(truck))
      if (seen[seen.length - 1] !== now) seen.push(now)
    },
  } as unknown as ShiftRig
  const d = new Driver(shiftRig, 0)
  const run = (seconds: number) => d.run(d.wait(seconds), seconds + 1)
  return { truck, d, seen, run, has: (e: number) => (events & (1 << e)) !== 0 }
}

test('Ultra Realistic: a double clutch up goes in clean, and is judged one; the states follow the parts', () => {
  const { truck, d, seen, has } = rig(13, 40)
  d.run(d.accelerate(1, 1700))
  d.run(d.doubleClutch(15), 6)
  const j = truck.shifts
  assert.equal(truck.gearbox.gear, 15)
  assert.deepEqual([j.count, j.from, j.to, j.technique, j.knocks, j.refusals], [1, 13, 15, Technique.double, 0, 0])
  assert.ok(j.error < GEARBOX.dog.clean, `${j.error.toFixed(1)} rpm across the teeth`)
  assert.ok(!has(GearEvent.knock))
  const at = (s: string) => seen.indexOf(s)
  assert.ok(at('Engaged') < at('Neutral') && at('Neutral') < at('Shifting: synchronising') && seen[seen.length - 1] === 'Engaged', seen.join(' → '))
})

test('Ultra Realistic: a double clutch down with a blip is judged one, blipped; the revs are the driver\'s alone', () => {
  const { truck, d } = rig(15, 45)
  d.run(d.doubleClutch(13, {}, 0), 6)
  const j = truck.shifts
  assert.equal(truck.gearbox.gear, 13)
  assert.deepEqual([j.technique, j.blipped, j.knocks], [Technique.double, true, 0])
  // Without the driver's foot nothing raises them.
  const b = rig(15, 45)
  b.truck.controls.clutch = 0.9
  b.run(0.2)
  b.d.hand(0)
  b.run(0.3)
  const rpm = b.truck.rpm
  b.truck.controls.clutch = 0
  b.d.hand(3)
  b.run(0.5)
  assert.equal(b.truck.drive.throttle, 0)
  assert.ok(b.truck.rpm < rpm)
})

test('Ultra Realistic: a float shift is as good: no clutch at all', () => {
  const { truck, d } = rig(13, 40)
  d.run(d.accelerate(1, 1500))
  d.run(d.float(15), 6)
  assert.equal(truck.gearbox.gear, 15)
  assert.equal(truck.shifts.technique, Technique.float)
  assert.equal(truck.shifts.knocks, 0)
})

test('Ultra Realistic: a rushed single clutch grinds or is refused; the message says what happened, not what to do; the teeth wear', () => {
  const { truck, d, has } = rig(5, 12)
  const said: string[] = []
  const m = new TruckMessages()
  m.reset(truck)
  const step = d.rig.step.bind(d.rig)
  ;(d.rig as { step: () => void }).step = () => { step(); m.after(truck, (s) => said.push(s)) }
  d.run(d.accelerate(1, 1700))
  d.run((function* (): Move {
    truck.controls.throttle = 0
    yield* d.pedal('clutch', 0.9, 0.1)
    d.hand(4)
    yield* d.wait(1)
    yield* d.pedal('clutch', 0, 0.3)
  })(), 4)
  assert.ok(has(GearEvent.knock) || has(GearEvent.refused))
  assert.ok(truck.gearbox.wear(4) > 0)
  assert.ok(said.some((s) => s === 'Missed: kicked back to neutral.' || s === 'Grinding.'), said.join(' | '))
  assert.ok(!said.some((s) => /blip|match the revs/i.test(s)), 'no advice')
})

test('wear: many bad shifts narrow a gear\'s windows, never shut them; a new truck has none', () => {
  const { truck, d } = rig(0, 40)
  const box = truck.gearbox
  assert.equal(box.wear(box.mostWorn), 0)
  truck.controls.range = 1
  d.run(d.wait(0.6))
  // The clutch up and the engine idling, 6th asked for again and again.
  d.run((function* (): Move {
    for (let k = 0; k < 40; k++) {
      d.hand(3)
      yield* d.wait(0.25)
      d.hand(0)
      yield* d.wait(0.15)
    }
  })(), 60)
  assert.equal(box.mostWorn, 3)
  assert.ok(box.wear(3) > 0.05 && box.wear(3) <= 1, `wear ${box.wear(3)}`)
  assert.ok(GEARBOX.dog.clean * (1 - GEARBOX.wear.narrow) > 25, 'worn out, a careful driver (and Helped) still gets it in')
})

test('asked for and engaged are two things: range and splitter preselected in gear change what is asked for, not what is in', () => {
  const { truck, d, run } = rig(10, 25)
  truck.controls.throttle = 0.6
  run(0.5)
  assert.deepEqual([truck.gearbox.gear, requestedGear(truck)], [10, 10])
  truck.controls.range = 1
  truck.controls.split = 0
  run(0.5)
  assert.deepEqual([truck.gearbox.gear, requestedGear(truck)], [10, 17], '4/8\'s slot, HIGH, direct')
  assert.equal(transState(transmission(truck)), TransState.engaged)
  // Pulled at under load, the teeth hold it.
  d.hand(0)
  run(0.05)
  assert.deepEqual([transState(transmission(truck)), transStep(transmission(truck))], [TransState.shifting, ShiftStep.held])
})

test('Ultra Realistic: a split is judged: the accelerator lifted goes over at once; back on too early is seen', () => {
  const a = rig(13, 34)
  a.truck.controls.throttle = 0.6
  a.run(0.5)
  a.truck.controls.split = 1
  a.run(0.4)
  assert.equal(a.truck.gearbox.gear, 13, 'loaded: it waits')
  a.truck.controls.throttle = 0
  a.run(0.6)
  assert.equal(a.truck.gearbox.gear, 14)
  assert.deepEqual([a.truck.shifts.technique, a.truck.shifts.from, a.truck.shifts.to, a.truck.shifts.early], [Technique.split, 13, 14, false])
  assert.ok(a.truck.shifts.time >= GEARBOX.splitTime - 0.01, `${a.truck.shifts.time} s`)
  assert.equal(a.truck.controls.clutch, 0)

  // The pedal still coming up as the air moves it is not "back on".
  const slow = rig(13, 34)
  slow.truck.controls.throttle = 0.6
  slow.run(0.5)
  slow.truck.controls.split = 1
  for (let k = 0; k < 30; k++) {
    slow.truck.controls.throttle = 0.6 * (1 - (k + 1) / 30)
    slow.run(0.01)
  }
  slow.run(0.6)
  assert.deepEqual([slow.truck.gearbox.gear, slow.truck.shifts.early], [14, false])

  const b = rig(13, 34)
  b.truck.controls.throttle = 0.6
  b.run(0.5)
  b.truck.controls.split = 1
  b.run(0.1)
  b.truck.controls.throttle = 0
  b.d.run(b.d.until(() => b.truck.gearbox.split.shifting), 2)
  b.truck.controls.throttle = 0.3
  b.run(0.4)
  b.truck.controls.throttle = 0
  b.run(1.5)
  assert.equal(b.truck.gearbox.gear, 14)
  assert.ok(b.truck.shifts.early)
  assert.ok(b.truck.shifts.time > a.truck.shifts.time, 'and it took longer')
})

test('one gearbox: in gear with the clutch up, Realistic and Ultra Realistic drive exactly alike', () => {
  const run = (assist: number) => {
    const { truck, d } = rig(9, 18, assist)
    truck.controls.throttle = 0.7
    d.run(d.wait(1.2), 2)
    truck.controls.throttle = 0
    truck.controls.engineBrake = 2
    d.run(d.wait(1), 2)
    return [truck.speed, truck.rpm, truck.gearbox.output, truck.gearbox.ratio, truck.clutch.temperature]
  }
  assert.deepEqual(run(Assist.real), run(Assist.ultra))
})

test('the mode changes only standing still in neutral, save between Helped and Automatic', () => {
  const at = (gear: number, kmh: number) => {
    const truck = new Truck()
    truck.reset(FLAT, 0, 0, Math.PI / 2, { gear, kmh, running: true, parked: kmh === 0 })
    return truck
  }
  const rest = at(0, 0), inGear = at(9, 18), rolling = at(0, 18)
  for (const from of Object.values(Assist)) {
    for (const to of Object.values(Assist)) {
      assert.equal(changeLock(rest, from, to), '', `${from} to ${to} at rest`)
      const free = from === to || ![from, to].some((l) => l === Assist.real || l === Assist.ultra)
      assert.equal(changeLock(rolling, from, to) === '', free, `${from} to ${to} rolling in neutral`)
      assert.equal(changeLock(inGear, from, to) === '', free, `${from} to ${to} on the move`)
    }
  }
  assert.match(changeLock(inGear, Assist.real, Assist.ultra), /^Stop first: Ultra Realistic/)
  const { truck, d, run } = rig(0, 0)
  truck.controls.clutch = 1
  run(1)
  d.hand(2)
  run(1)
  assert.ok(truck.gearbox.main.engaged && Math.abs(truck.speed) < 0.3, 'standing in gear, clutch down')
  assert.match(changeLock(truck, Assist.ultra, Assist.real), /^Neutral first: Realistic/)
})

test('the last shift is told in a line: from, to, how, how far apart, how long', () => {
  const { truck, run } = rig(13, 34)
  assert.equal(shiftVerdict(truck.shifts), '', 'none yet')
  truck.controls.throttle = 0
  truck.controls.split = 1
  run(1)
  assert.match(shiftVerdict(truck.shifts), /^6D → 6OD · split.* · clean · \d\.\d s$/i)
})
