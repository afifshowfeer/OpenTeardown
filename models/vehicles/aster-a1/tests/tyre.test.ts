import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadedGrip, newTyreForce, slipCurve, slipPeak, tyreForces, TYRE, type Patch } from '../src/sim/tyre.ts'
import { tyreGrip } from '../src/sim/braking.ts'
import { ASPHALT, type SurfaceGrip } from '@openteardown/drive/world/ground.ts'

const GRAVEL: SurfaceGrip = { id: 4, name: 'gravel', peak: 0.6, slide: 0.5, rolling: 0.03 }
const load = TYRE.nominalLoad
const patch = (): Patch => ({ x: 0, y: 0 })
const r = TYRE.radius

/** Force at a slip ratio and slip angle, rolling at 20 m/s. */
function force(kappa: number, alphaDeg: number, surface: SurfaceGrip = ASPHALT, fz = load) {
  const vx = 20
  const vy = vx * Math.tan((alphaDeg * Math.PI) / 180)
  const omega = ((1 + kappa) * vx) / r
  return tyreForces(newTyreForce(), fz, vx, vy, omega, surface, patch(), 0)
}

test('pure drive and braking follow the brake model\'s tyreGrip curve, peaking at its slip', () => {
  for (const kappa of [0.02, 0.05, 0.1, 0.14]) {
    const f = force(kappa, 0)
    assert.ok(Math.abs(f.fx - load * tyreGrip(kappa)) < 1e-4 * load, `κ ${kappa}: ${f.fx.toFixed(0)} N`)
    assert.ok(Math.abs(force(-kappa, 0).fx + f.fx) < 1e-6, 'braking mirrors driving')
  }
  let best = 0
  let at = 0
  for (let k = 0.01; k < 1; k += 0.01) {
    const fx = force(k, 0).fx
    if (fx > best) [best, at] = [fx, k]
  }
  assert.ok(Math.abs(at - 0.14) < 0.015, `peak at κ ${at.toFixed(2)}`)
  assert.ok(Math.abs(best - load) < 0.01 * load, 'peak is μ·Fz at the nominal load')
  // Locked, the tyre slides at the surface's sliding grip.
  const locked = -tyreForces(newTyreForce(), load, 20, 0, 0, ASPHALT, patch(), 0).fx
  assert.ok(Math.abs(locked / load - ASPHALT.slide) < 0.06, `locked: μ ${(locked / load).toFixed(2)}`)
})

test('cornering force peaks near 7° on asphalt and pushes against the sideways slide', () => {
  let best = 0
  let at = 0
  for (let a = 0.5; a < 20; a += 0.5) {
    const fy = -force(0, a).fy
    if (fy > best) [best, at] = [fy, a]
  }
  assert.ok(at >= 6 && at <= 8, `peak at ${at}°`)
  assert.ok(force(0, 3).fy < 0 && force(0, -3).fy > 0)
})

test('the forces stay inside the friction circle: braking hard leaves little for cornering', () => {
  for (let k = -1; k <= 1; k += 0.05) {
    for (let a = -30; a <= 30; a += 2) {
      const f = force(k, a)
      assert.ok(Math.hypot(f.fx, f.fy) <= loadedGrip(ASPHALT.peak, load) * load * 1.0001, `κ ${k.toFixed(2)} α ${a}`)
    }
  }
  const cornering = -force(0, 5).fy
  const both = force(-0.14, 5)
  assert.ok(-both.fy < 0.7 * cornering, `braking at the peak leaves ${(-both.fy).toFixed(0)} N of ${cornering.toFixed(0)} N`)
})

test('grip falls 8 % per doubling of load; loose ground peaks later and lower', () => {
  assert.ok(Math.abs(loadedGrip(1, 2 * load) - 0.92) < 1e-9)
  assert.ok(Math.abs(loadedGrip(1, load / 2) - 1 / 0.92) < 1e-9)
  assert.ok(slipPeak(GRAVEL).kappa > slipPeak(ASPHALT).kappa)
  assert.ok(force(0.14, 0, GRAVEL).fx < force(0.22, 0, GRAVEL).fx, 'gravel still rising at κ 0.14')
  assert.ok(Math.abs(force(0.22, 0, GRAVEL).fx - 0.6 * load) < 0.01 * load)
  assert.equal(slipCurve(1, 0.75), tyreGrip(0.14))
  assert.ok(slipCurve(10, 0.75) < 0.8 && slipCurve(10, 0.75) > 0.75)
})

test('in the air there is no force; rolling freely there is none either', () => {
  const air = tyreForces(newTyreForce(), 0, 10, 1, 50, ASPHALT, patch(), 0.001)
  assert.equal(air.fx, 0)
  assert.equal(air.fy, 0)
  const free = force(0, 0)
  assert.ok(Math.abs(free.fx) < 1e-9 && Math.abs(free.fy) < 1e-9)
  for (const k of [-0.5, 0, 0.1, 2]) assert.ok(force(k, 3).dfx >= 0, 'wheel stiffness is never negative')
})

test('at walking pace the contact patch holds like a spring, up to the grip, then slides', () => {
  const p = patch()
  const out = newTyreForce()
  // Pushed sideways at 1 cm/s for half a second: the patch stretches and pushes back.
  for (let i = 0; i < 500; i++) tyreForces(out, load, 0, 0.01, 0, ASPHALT, p, 0.001)
  assert.equal(out.stick, 1)
  assert.ok(out.fy < -0.5 * TYRE.patchStiffness * 0.005, `holds with ${out.fy.toFixed(0)} N`)
  // Pushed far: it can hold no more than the grip.
  for (let i = 0; i < 2000; i++) tyreForces(out, load, 0, 0.5, 0, ASPHALT, p, 0.001)
  assert.ok(Math.abs(Math.hypot(out.fx, out.fy) - loadedGrip(1, load) * load) < 1, 'sliding at the grip')
})
