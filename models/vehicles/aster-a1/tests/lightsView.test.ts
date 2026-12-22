import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { beamPicture, cutoff, DIP, dippedBeam, mainBeam } from '../src/sim/beams.ts'
import { HEAD_SWITCH, FUSES, type Circuit, type FuseId } from '../src/sim/lights.ts'
import { CRANKS, lampOnBench, stepLights, useLights } from '../src/sim/lightStore.ts'
import { wiring } from '../src/sim/lightWiring.ts'
import { defaultPadMap, withNewActions } from '../src/sim/padBindings.ts'

// The lights view (docs/CAR_REVAMP.md 8.6): its wiring diagram, its beams, its faults.

const s = () => useLights.getState()
const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) stepLights(1 / 60) }
/** The lamps each row of the diagram feeds. */
const FEEDS: Record<string, Circuit[]> = {
  side: ['LitTail', 'LitPlate'], dipped: ['LitDipped'], main: ['LitMain'], left: ['LitTurnL'], right: ['LitTurnR'],
  brake: ['LitBrakeHigh'], reverse: ['LitReverse'], fog: ['LitFog'], cabin: ['LitCabin'],
}

test('the diagram says what the lamps do, whatever the switches, key and fuses', () => {
  let seen = 0
  for (const night of [false, true]) for (const head of HEAD_SWITCH) for (const key of [true, false]) for (const out of [null, ...Object.keys(FUSES)] as (FuseId | null)[]) {
    s().open()
    s().setNight(night)
    s().setHead(head)
    run(CRANKS + 0.1)
    s().setMain(true)
    s().setFog(true)
    s().indicate('left')
    s().setBrake(1)
    s().setReverse(true)
    s().setCabin(true)
    if (!key) s().turnKey()
    if (out) s().pull(out, true)
    run(0.1)
    const lamps = lampOnBench()
    for (const row of wiring(s(), lamps)) {
      const here = `${row.id}, ${head}, ${night ? 'night' : 'day'}, key ${key}, ${out} out`
      const lit = row.id === 'blades' ? [...(lamps.amberL ? [] : [lamps.LitBladeL]), ...(lamps.amberR ? [] : [lamps.LitBladeR])] : FEEDS[row.id].map((c) => lamps[c])
      assert.equal(row.lit, lit.some((v) => v > 0), here)
      assert.equal(row.amps > 0, row.lit, here)
      // Current needs a whole path: a fuse, the key if it is in the path, and a closed switch.
      if (row.lit) assert.ok(row.fuse !== out && row.key !== false && row.closed && row.wanted, here)
      assert.ok(/^[A-Z].*\.$/.test(row.why) && !row.why.includes('undefined'), row.why)
      seen++
    }
  }
  s().close()
  assert.ok(seen > 1000)
})

test('no fuse carries more than it is rated for', () => {
  s().open()
  run(CRANKS + 0.1)
  s().setMain(true)
  s().setFog(true)
  s().toggleHazards()
  s().setBrake(1)
  s().setReverse(true)
  run(0.05)
  const through: Partial<Record<FuseId, number>> = {}
  for (const row of wiring(s(), lampOnBench())) through[row.fuse] = (through[row.fuse] ?? 0) + row.amps
  for (const [id, amps] of Object.entries(through)) assert.ok(amps < FUSES[id as FuseId].amps * 0.8, `${id}: ${amps.toFixed(1)} A`)
  s().close()
})

test('a pulled fuse puts out its own lamps and no others; a failed lamp doubles the rate', () => {
  s().open()
  run(CRANKS + 0.1)
  s().pull('F04', true)
  stepLights(0)
  assert.equal(lampOnBench().LitDipped, 0)
  assert.equal(lampOnBench().LitTail, 1)
  s().pull('F04', false)
  stepLights(0)
  assert.equal(lampOnBench().LitDipped, 1)
  const flashes = () => {
    let n = 0
    let was = 0
    for (let i = 0; i < 600; i++) {
      const on = stepLights(1 / 60).LitTurnL
      if (on && !was) n++
      was = on
    }
    return n
  }
  s().indicate('left')
  const normal = flashes()
  s().fail('left')
  assert.ok(Math.abs(flashes() - 2 * normal) <= 1)
  s().close()
})

test('the fuse box in the parts data has the same fuses', () => {
  const { components } = JSON.parse(readFileSync(new URL('../data.json', import.meta.url), 'utf8'))
  const { specs } = components.find((c: { id: string }) => c.id === 'fuse_box')
  for (const [id, { label, amps }] of Object.entries(FUSES)) {
    const spec = specs.find((x: { label: string }) => x.label.startsWith(id))
    assert.equal(spec?.label, `${id} ${label}`)
    assert.equal(spec.value, amps)
    assert.equal(spec.status, 'illustrative')
  }
})

test('the dipped beam ends 1% down, higher on the left only; main beam shines above it', () => {
  assert.ok(Math.abs(Math.tan((DIP * Math.PI) / 180) - 0.01) < 1e-6)
  for (const h of [0, 3, 10, 20]) assert.equal(cutoff(h), -DIP)
  assert.ok(cutoff(-5) > 0 && cutoff(-2) > cutoff(-1))
  // 0.6° either side of the edge, on the right: light below it, next to none above.
  assert.ok(dippedBeam(2, -DIP - 0.6) > 30 * dippedBeam(2, -DIP + 0.6))
  assert.ok(dippedBeam(-5, 0.3) > 20 * dippedBeam(5, 0.3))
  assert.ok(mainBeam(0, 1) > 50 * dippedBeam(0, 1))
})

test('a beam picture runs from the bottom row up and from the driver\'s left', () => {
  const size = 64
  const p = beamPicture(dippedBeam, 40, size)
  const row = (y: number) => p.slice(y * size, (y + 1) * size).reduce((a, b) => a + b, 0)
  assert.ok(row(size / 2 - 3) > 5 * row(size / 2 + 5), 'lit below the middle')
  const y = size / 2 // just above level
  let left = 0
  let right = 0
  for (let x = 0; x < size / 2; x++) {
    left += p[y * size + x]
    right += p[y * size + size - 1 - x]
  }
  assert.ok(left > 3 * right, 'the kick is on the left')
})

test('a controller map saved before the lights gets their buttons, unless they are taken', () => {
  const all = defaultPadMap()
  const { indicateLeft, indicateRight, hazards, ...old } = all
  assert.deepEqual(withNewActions(old), all)
  assert.equal(withNewActions({ ...old, horn: hazards }).hazards, null)
  assert.ok(indicateLeft && indicateRight)
  assert.equal(withNewActions({ ...all, hazards: null }).hazards, null, 'one the player cleared stays cleared')
})
