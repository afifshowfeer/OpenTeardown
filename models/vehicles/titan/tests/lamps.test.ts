/**
 * Task 13 phase 7: the lamps (src/sim/lamps.ts), each from its own switch, against the rules named there; and the model has a
 * lit part for every kind, where the regulation lets it be. The guards: their switch takes their mass and contact points away, and
 * the approach angle with them on.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { FLASH, HEAD_SWITCH, headAt, LAMP, LAMP_KINDS, lampLevels, newLevels, type LampInputs, type LampKind } from '../src/sim/lamps.ts'
import { Driver } from '../src/sim/driveHand.ts'
import { Truck } from '../src/sim/truck.ts'
import { AXLE_Z, GUARDS, MASS, TYRE } from '../src/spec.ts'
import { readParts } from './bench/lib/glb.ts'

const base: LampInputs = { lamps: 0, time: 0, key: true, running: false, brake: false, reverse: false, dark: false, guards: true }
const lit = (i: Partial<LampInputs>): LampKind[] => {
  const l = lampLevels({ ...base, ...i }, newLevels())
  return LAMP_KINDS.filter((k) => l[k] > 0.1)
}
const same = (a: LampKind[], b: LampKind[], what: string) => assert.deepEqual([...a].sort(), [...b].sort(), what)
const SIDE: LampKind[] = ['position', 'marker', 'plate', 'tail', 'sideL', 'sideR']

test('each lamp lights from its own switch', () => {
  same(lit({}), [], 'nothing on')
  same(lit({ lamps: LAMP.side }), SIDE, 'side')
  same(lit({ lamps: LAMP.dipped }), [...SIDE, 'dipped'], 'dipped')
  same(lit({ lamps: LAMP.dipped | LAMP.main }), [...SIDE, 'dipped', 'main'], 'main beam')
  same(lit({ lamps: LAMP.main }), [], 'main beam needs the dipped beam')
  same(lit({ lamps: LAMP.flash }), ['main'], 'the flash does not')
  same(lit({ lamps: LAMP.dipped | LAMP.main | LAMP.driving }), [...SIDE, 'dipped', 'main', 'driving'], 'driving lamps with main beam')
  same(lit({ lamps: LAMP.dipped | LAMP.driving }), [...SIDE, 'dipped'], 'and not without')
  same(lit({ lamps: LAMP.dipped | LAMP.main | LAMP.driving | LAMP.roof }), [...SIDE, 'dipped', 'main', 'roof'], 'never more than two pairs of main beams')
  same(lit({ lamps: LAMP.dipped | LAMP.main | LAMP.driving, guards: false }), [...SIDE, 'dipped', 'main'], 'the bull bar off takes its lamps')
  same(lit({ lamps: LAMP.side | LAMP.fog }), [...SIDE, 'fog'], 'front fog with the side lamps')
  same(lit({ lamps: LAMP.side | LAMP.rearFog }), SIDE, 'rear fog not with the side lamps alone')
  same(lit({ lamps: LAMP.dipped | LAMP.rearFog }), [...SIDE, 'dipped', 'rearFog'], 'rear fog with the dipped beam')
  same(lit({ lamps: LAMP.work }), ['work'], 'work lamps')
  same(lit({ lamps: LAMP.cab }), ['cab'], 'cab lamp')
  same(lit({ lamps: LAMP.beacon }), ['beacon'], 'beacons')
  same(lit({ brake: true }), ['brake'], 'the pedal')
  same(lit({ reverse: true }), ['reverse'], 'reverse')
  same(lit({ running: true }), ['position'], 'daytime strips with the engine running')
  same(lit({ lamps: LAMP.auto }), [], 'Auto by day')
  same(lit({ lamps: LAMP.auto, dark: true }), [...SIDE, 'dipped'], 'Auto in the dark')
})

test('with the key off: hazards, position lamps and the brake lamps still work, the rest not', () => {
  same(lit({ key: false, lamps: LAMP.hazards }), ['turnL', 'turnR', 'sideL', 'sideR'], 'hazards')
  same(lit({ key: false, lamps: LAMP.left }), [], 'an indicator')
  same(lit({ key: false, lamps: LAMP.dipped | LAMP.main | LAMP.fog | LAMP.rearFog }), SIDE, 'headlamps fall back to the side lamps')
  same(lit({ key: false, brake: true, reverse: true }), ['brake'], 'brake')
})

test('indicators: 90 flashes a minute, all in step, the side lamps with them', () => {
  for (const [bit, on, off] of [[LAMP.left, ['turnL', 'sideL'], ['turnR', 'sideR']], [LAMP.right, ['turnR', 'sideR'], ['turnL', 'sideL']]] as const) {
    let flashes = 0, before = 0
    const l = newLevels()
    for (let k = 0; k < 6000; k++) {
      lampLevels({ ...base, lamps: bit | LAMP.side, time: k / 100 }, l)
      const [a, b] = on.map((kind) => l[kind])
      assert.equal(a, b, 'in step')
      assert.equal(l[off[0]], 0)
      assert.equal(l[off[1]], 0.5, 'the other side burns steadily')
      if (a > before) flashes++
      before = a
    }
    assert.ok(Math.abs(flashes - FLASH.perMinute) <= 1, `${flashes} a minute`)
  }
})

test('the headlamp switch goes round, main beam and flash leave it alone', () => {
  const d = new Driver(1)
  assert.equal(HEAD_SWITCH[headAt(d.sw.lamps)].id, 'auto', 'as the driver finds it')
  d.toggleLamp(LAMP.main)
  d.flash(true)
  d.setHead(3)
  assert.equal(HEAD_SWITCH[headAt(d.sw.lamps)].id, 'dipped')
  assert.ok(d.sw.lamps & LAMP.main && d.sw.lamps & LAMP.flash)
  d.flash(false)
  assert.ok(!(d.sw.lamps & LAMP.flash))
})

const parts = readParts(fileURLToPath(new URL('../model.glb', import.meta.url)))
function box(name: string) {
  const list = parts.filter((p) => p.name === name)
  assert.ok(list.length, `${name} is in the model`)
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const p of list) for (let k = 0; k < p.triangles.length; k++) {
    lo[k % 3] = Math.min(lo[k % 3], p.triangles[k])
    hi[k % 3] = Math.max(hi[k % 3], p.triangles[k])
  }
  return { lo, hi }
}

test('the model has every kind of lamp, where UN Regulation 48 has them', () => {
  for (const k of LAMP_KINDS) box(`Lit_${k}`)
  assert.ok(box('Lit_dipped').hi[1] <= 1.5, 'dipped beam: 1.5 m at most on an off-road truck')
  assert.ok(box('Lit_fog').hi[1] <= 1.2 && box('Lit_fog').hi[0] >= 1.275 - 0.4, 'front fog: 1.2 m at most, within 0.4 m of the side')
  for (const k of ['turnL', 'tail'] as const) assert.ok(box(`Lit_${k}`).hi[0] >= 1.275 - 0.4, `${k} near the side`)
  assert.ok(box('Lit_sideL').hi[1] <= 2.1 && box('Lit_sideL').hi[2] > 4.55 - 3 && box('Lit_sideL').lo[2] < -4.05 + 1, 'side lamps from end to end')
})

test('the guards: their mass counts in the total, and goes with the switch, with their contact points', () => {
  const on = new Truck({}), off = new Truck({ guards: false })
  const mass = GUARDS.reduce((m, p) => m + p.mass, 0)
  assert.ok(Math.abs(on.chassis.mass - MASS.total) < 1, `${on.chassis.mass} kg with them`)
  assert.ok(Math.abs(on.chassis.mass - off.chassis.mass - mass) < 1e-6)
  assert.ok(on.buffer.length > off.buffer.length, 'fewer points without')
})

test('approach angle with the guards on: 30° or more', () => {
  // From each part ahead of axle 1's tyres: the line up from the tyre's front that just clears it.
  let worst = 90, name = ''
  const R = TYRE.radius, cy = TYRE.rollingRadius
  for (const p of parts) {
    if (!/^(FrontBumper|BullBar|SumpGuard|StoneGuards|LowerGrille)$/.test(p.name)) continue
    for (let k = 0; k < p.triangles.length; k += 3) {
      const y = p.triangles[k + 1], z = p.triangles[k + 2]
      const dz = z - AXLE_Z[0], dy = y - cy, d = Math.hypot(dz, dy)
      if (z < AXLE_Z[0] + R || d <= R) continue
      // The tangent from the point to the tyre's circle, on its underside.
      const angle = ((Math.atan2(dy, dz) + Math.asin(R / d)) * 180) / Math.PI
      if (angle < worst) (worst = angle), (name = p.name)
    }
  }
  assert.ok(worst >= 30, `${worst.toFixed(1)}° at ${name}`)
  console.log(`# approach angle ${worst.toFixed(1)}° (${name})`)
})
