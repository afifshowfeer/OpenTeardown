import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carBody, HeadlampBeam } from '../../aster-a1/src/scene/headlampBeam.ts'
import { lightThrows, truckHeadlamps, truckThrows } from '../src/scene/truckThrows.ts'
import { Driver } from '../src/sim/driveHand.ts'
import { HEAD_SWITCH, headAt, LAMP, lampLevels, newLevels, type LampInputs, type LampKind } from '../src/sim/lamps.ts'

// What the truck's lamps light on the island by night (src/scene/truckThrows.ts), and that no switch does nothing.

const lit = () => truckThrows.filter((t) => t.colour[0] > 0).map((t) => t.name).sort()

test('every lamp that throws light has its own, where it is; none is lit with the lamps out', () => {
  const want: Partial<Record<LampKind, string[]>> = {
    driving: ['driving'], roof: ['roof'], fog: ['nose'], work: ['work'], beacon: ['beacon'], turnL: ['turnFrontL', 'turnRearL'],
    turnR: ['turnFrontR', 'turnRearR'], sideL: ['sideL'], sideR: ['sideR'],
  }
  for (const [kind, names] of Object.entries(want)) {
    lightThrows({ ...newLevels(), [kind]: 1 })
    assert.deepEqual(lit(), names, kind)
  }
  lightThrows(newLevels())
  assert.deepEqual(lit(), [])
  for (const t of truckThrows) if (/[LR]$/.test(t.name)) assert.equal(Math.sign(t.at[0]), t.name.endsWith('L') ? 1 : -1, t.name)
  const of = (name: string) => truckThrows.find((t) => t.name === name)!
  assert.ok(of('work').aim[2] < 0 && of('work').at[1] > 3, 'the work lamps: behind the cab, looking back')
})

test('the lights on the island: two headlamps, the others in their colours by night, all passed over by day', () => {
  const beam = new HeadlampBeam({ headlamps: truckHeadlamps, throws: truckThrows })
  carBody.identity()
  const lamps = { LitDipped: 1, LitMain: 0, LitTail: 0, LitBrake: 0, LitBrakeHigh: 0, LitReverse: 0, LitFog: 0 } as Parameters<HeadlampBeam['update']>[0]
  lightThrows({ ...newLevels(), beacon: 1 })
  beam.update(lamps, 1000, 300)
  assert.ok(beam.light.color.b > 0, 'apart')
  assert.equal(beam.light.decay, 1)
  const beacon = beam.others[truckThrows.findIndex((t) => t.name === 'beacon')]
  assert.ok(beacon.color.r > 0 && beacon.color.b === 0, 'amber')
  assert.equal(beam.others.filter((s) => s.color.r > 0).length, 1)
  beam.update(lamps, 25, 0)
  assert.equal(beam.light.decay, 0, 'by day')
  lightThrows(null)
  beam.update(lamps, 1000, 300)
  assert.equal(beam.light.decay, 0, 'and by night with none lit')
  beam.dispose()
})

test('a lamp switched on lights, whatever the headlamp switch: what it needs comes on with it', () => {
  const base: LampInputs = { lamps: 0, time: 0, key: true, running: true, brake: false, reverse: false, dark: true, guards: true }
  const kinds: LampKind[] = ['main', 'driving', 'roof', 'fog', 'rearFog', 'work', 'beacon', 'cab']
  for (let head = 0; head < HEAD_SWITCH.length; head++) {
    for (const kind of kinds) {
      const d = new Driver(1)
      d.setHead(head)
      d.toggleLamp(LAMP[kind as keyof typeof LAMP])
      assert.equal(lampLevels({ ...base, lamps: d.sw.lamps }, newLevels())[kind], 1, `${kind} at ${HEAD_SWITCH[head].id}`)
      if (head === 0) assert.equal(headAt(d.sw.lamps), 0, 'Auto stays')
    }
  }
  const d = new Driver(1)
  d.toggleLamp(LAMP.roof)
  d.toggleLamp(LAMP.driving)
  assert.ok(d.sw.lamps & LAMP.driving && !(d.sw.lamps & LAMP.roof), 'one pair takes over from the other')
})
