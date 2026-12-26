import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Matrix4, ShaderChunk, Vector3 } from 'three'
import { carBody, HeadlampBeam, useBeam } from '../src/scene/headlampBeam.ts'
import { dusk, exposureFor, moveDusk, NIGHT, useMoonlight } from '../src/scene/worldNight.ts'
import { newOutput, packLamps } from '../src/sim/lights.ts'
import { attachGeometry, lampOutput, replayRecording, setGroundLoader, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

// The headlamps' beam on the island, and its night (docs/CAR_REVAMP.md 8.4 and 8.5).

test('by day everything is as it was: exposure 1, lamps and glare as tuned', () => {
  moveDusk(false, 0, true)
  assert.deepEqual({ ...dusk }, { amount: 0, lamps: 1, glare: 1, beam: NIGHT.beam[0], rear: 0 })
  for (const mode of ['chase', 'orbit', 'engine'] as const) assert.equal(exposureFor(mode), 1)
})

test('night falls in a second and a half, the same at any frame rate, and can turn back half way', () => {
  for (const fps of [20, 60, 144]) {
    moveDusk(false, 0, true)
    let frames = 0
    let last = 1
    while (dusk.amount < 1) {
      moveDusk(true, 1 / fps)
      assert.ok(exposureFor('chase') < last, 'ever darker')
      last = exposureFor('chase')
      // A lamp's face keeps its brightness on the screen all the way.
      assert.ok(Math.abs(dusk.lamps * exposureFor('chase') - 1) < 1e-9)
      frames++
    }
    assert.ok(Math.abs(frames / fps - NIGHT.fade) <= 1 / fps + 1e-9, `${frames / fps} s at ${fps} a second`)
  }
  assert.ok(Math.abs(exposureFor('chase') - NIGHT.exposure) < 1e-12)
  assert.ok(Math.abs(dusk.beam - NIGHT.beam[1]) < 1e-6)
  assert.ok(exposureFor('engine') > 2 * exposureFor('chase'), 'a look through the body is brighter')
  moveDusk(false, 0.75)
  assert.ok(Math.abs(dusk.amount - 0.5) < 1e-9)
  moveDusk(true, 10)
  assert.equal(dusk.amount, 1)
  moveDusk(false, 10)
  assert.equal(dusk.amount, 0)
  assert.equal(exposureFor('chase'), 1)
})

test('the shaders: a dark beam and full exposure skip everything new, and closing the island puts three\'s own back', () => {
  const lights = ShaderChunk.lights_fragment_begin
  const tones = ShaderChunk.tonemapping_pars_fragment
  const undo = [useBeam(), useMoonlight()]
  assert.match(ShaderChunk.lights_fragment_begin, /if \( spotLights\[ 0 \]\.color\.r \+ spotLights\[ 0 \]\.color\.g > 0\.0/)
  assert.match(ShaderChunk.tonemapping_pars_fragment, /if \( toneMappingExposure < 1\.0 \)/)
  // three's own spot lights are out: with the lamps' brightness for a colour they would shine red and green.
  assert.match(ShaderChunk.lights_fragment_begin, /#if 0\s+SpotLight spotLight;/)
  undo.reverse().forEach((u) => u())
  assert.equal(ShaderChunk.lights_fragment_begin, lights)
  assert.equal(ShaderChunk.tonemapping_pars_fragment, tones)
})

test('the beam follows the car\'s body and its lamps, dipped and main apart, and is never taken out of the scene', () => {
  const beam = new HeadlampBeam()
  carBody.identity()
  beam.update(newOutput(), 1000)
  assert.deepEqual(beam.light.color.toArray(), [0, 0, 0])
  assert.ok(beam.light.visible)
  beam.update({ ...newOutput(), LitDipped: 1 }, 1000)
  assert.deepEqual(beam.light.color.toArray(), [1000, 0, 0])
  // Cranking, the headlamps fall to 60%; a flash of main beam alone.
  beam.update({ ...newOutput(), LitDipped: 0.6 }, 1000)
  assert.deepEqual(beam.light.color.toArray(), [600, 0, 0])
  beam.update({ ...newOutput(), LitMain: 1 }, 1000)
  assert.equal(beam.light.color.r, 0)
  assert.ok(beam.light.color.g > 1000, 'main reaches further')
  const way = () => beam.light.target.position.clone().sub(beam.light.position).normalize()
  assert.ok(way().distanceTo(new Vector3(0, 0, 1)) < 1e-9, 'straight ahead, level')
  // Nose down by 2 degrees, as under braking.
  carBody.copy(new Matrix4().makeRotationX((2 * Math.PI) / 180))
  beam.update({ ...newOutput(), LitDipped: 1 }, 1000)
  assert.ok(Math.abs((Math.asin(-way().y) * 180) / Math.PI - 2) < 1e-6)
  carBody.identity()
  beam.dispose()
})

test('the rear lamps light the road behind by night only: red, stronger on the brake, white in reverse', () => {
  const beam = new HeadlampBeam()
  carBody.identity()
  const tail = { ...newOutput(), LitTail: 1, LitBrake: 0.3, LitPlate: 1 }
  beam.update(tail, NIGHT.beam[0], 0)
  assert.deepEqual(beam.rear.color.toArray(), [0, 0, 0], 'nothing by day')
  beam.update(tail, NIGHT.beam[1], NIGHT.rear)
  const glow = beam.rear.color.r
  assert.ok(glow > 0 && beam.rear.color.g < glow * 0.05, 'red')
  beam.update({ ...tail, LitBrake: 1, LitBrakeHigh: 1 }, NIGHT.beam[1], NIGHT.rear)
  assert.ok(beam.rear.color.r > 4 * glow, 'brighter on the brake')
  beam.update({ ...newOutput(), LitReverse: 1 }, NIGHT.beam[1], NIGHT.rear)
  assert.ok(beam.rear.color.b > 0.9 * beam.rear.color.r, 'white in reverse')
  // Behind the car and down at the road.
  const way = beam.rear.target.position.clone().sub(beam.rear.position).normalize()
  assert.ok(way.z < -0.9 && way.y < -0.2)
  beam.dispose()
})

const gltf = (() => {
  const file = readFileSync(new URL('../model.glb', import.meta.url))
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as { nodes: { name: string; extras?: Record<string, unknown> }[] }
})()

/** Pulls away and drives for 12 s; `switching`: between day and night, and between beams, on the way. */
async function drive(switching: boolean) {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(vehicleGeometry((name) => gltf.nodes.find((n) => n.name === name)?.extras))
  const s = () => useTestDrive.getState()
  s().open()
  const sim = (await whenReady())!
  s().setNight(false)
  s().recover()
  tick(1 / 60)
  s().ignition()
  let night = 0
  const lit = { day: 0, night: 0 }
  for (let i = 0; i < 60 * 14; i++) {
    if (i === 150) s().hold('clutch', true)
    if (i === 180) { s().selectGear(1); s().hold('throttle', true) }
    if (i === 200) s().hold('clutch', false)
    if (i === 500) s().hold('left', true)
    if (i === 560) s().hold('left', false)
    if (i === 700) { s().hold('throttle', false); s().hold('brake', true) }
    if (switching && i >= 150 && i % 90 === 0) s().setNight(!s().night)
    if (switching && i % 70 === 0) s().setMainBeam(!s().lights.main)
    tick(1 / 60)
    if (s().night) night++
    if (sim.frame.engine === 'running' && lampOutput().LitDipped) lit[s().night ? 'night' : 'day']++
  }
  s().releaseAll()
  return { sim, night, lit, end: [...sim.frame.position, ...sim.frame.quaternion, ...sim.frame.wheelAngle, ...sim.frame.travel, sim.frame.rpm, sim.frame.fuelUsed] }
}

test('Auto has the headlamps on by night and off by day; the car drives exactly the same; a replay shows the beams as recorded', async () => {
  const plain = await drive(false)
  assert.equal(plain.night, 0)
  assert.deepEqual(plain.lit, { day: 0, night: 0 })
  const start = plain.end.slice(0, 2)
  const switched = await drive(true)
  assert.deepEqual(switched.end, plain.end)
  assert.ok(Math.hypot(start[0], start[1] + 60) > 5, 'it did drive')
  assert.equal(switched.lit.day, 0)
  assert.ok(switched.lit.night > 200)

  const s = () => useTestDrive.getState()
  const rec = replayRecording()
  s().setNight(false)
  s().startReplay()
  const seen = new Set<string>()
  for (let t = rec.start; t < rec.end; t += 0.1) {
    s().scrubReplay(t)
    tick(0)
    const o = lampOutput()
    seen.add(`${o.LitDipped > 0} ${o.LitMain > 0}`)
    assert.equal(s().lights.bits, packLamps(o))
  }
  assert.ok(seen.has('true false') && seen.has('true true') && seen.has('false false'), [...seen].join(', '))
  s().stopReplay()
})
