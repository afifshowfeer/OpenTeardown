import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { copyFrame, Replay, REPLAY_CAPACITY, REPLAY_RATE, REPLAY_SECONDS } from '../src/sim/replay.ts'
import { eventMessage, momentCamera, updateMessages, type Message } from '../src/sim/testDriveLogic.ts'
import {
  attachGeometry, bodyLift, replayMoment, replayRecording, setGroundLoader, tick, useTestDrive, whenReady,
} from '../src/sim/testDriveStore.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** Drives a simulation away in first gear on flat ground, recording every 1/240 s; returns it and the frames' copies. */
function drive(seconds: number) {
  const sim = new TestDrive(geometry, flatGround(0), { x: 0, y: 0, heading: Math.PI / 2 })
  const rec = new Replay()
  const kept: ReturnType<typeof copyFrame>[] = []
  sim.ignition()
  sim.inputs.clutch = 1
  sim.update(1.5)
  sim.selectGear(1)
  sim.inputs.clutch = 0
  sim.inputs.throttle = 0.6
  sim.inputs.steer = 0.2
  const car = { x: 0, y: 0, z: 0, heading: 0, lift: 0 }
  for (let i = 0; i < seconds * 240; i++) {
    sim.update(1 / 240)
    const f = sim.frame
    car.x = f.position[0]
    car.y = f.position[1]
    car.z = f.position[2]
    car.heading = f.heading
    rec.record(f, car)
    kept.push(copyFrame(f))
  }
  return { sim, rec, kept }
}

test('replay: records at most 120 Hz, holds the last 12 s, and plays back what the simulation showed', () => {
  const { sim, rec, kept } = drive(14)
  assert.equal(rec.count, REPLAY_CAPACITY)
  assert.ok(Math.abs(rec.end - rec.start - REPLAY_SECONDS) < 0.02, `${rec.end - rec.start} s held`)
  assert.ok(Math.abs(rec.end - sim.frame.time) < 1e-9)

  // At a recorded sample it gives the frame back exactly; between two it lies between them.
  const out = copyFrame(sim.frame)
  const car = { x: 0, y: 0, z: 0, heading: 0, lift: 0 }
  let worst = 0
  const recorded = new Set<number>()
  for (let i = 0; i < rec.count; i++) recorded.add(rec.timeOf(i))
  for (const f of kept) {
    if (f.time < rec.start) continue
    assert.ok(rec.sample(f.time, out, car))
    // Samples every 1/120 s, frames every 1/240 s: the frames in between are interpolated.
    const tol = recorded.has(f.time) ? 1e-9 : Infinity
    for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(out.position[i] - f.position[i]))
    if (tol < Infinity) {
      for (let i = 0; i < 4; i++) {
        assert.ok(Math.abs(out.travel[i] - f.travel[i]) < tol)
        assert.ok(Math.abs(out.wheelAngle[i] - f.wheelAngle[i]) < tol)
        assert.ok(Math.abs(Math.abs(out.gltfQuaternion[i]) - Math.abs(f.gltfQuaternion[i])) < 1e-9)
      }
      assert.ok(Math.abs(out.engineAngle - f.engineAngle) < tol)
      assert.equal(out.gear, f.gear)
      assert.ok(Math.abs(out.steering.wheelAngle - f.steering.wheelAngle) < tol)
    }
  }
  // Positions between samples are within a few mm of the simulation's at 1/240 s.
  assert.ok(worst < 0.01, `worst position error ${(worst * 1000).toFixed(2)} mm`)

  // Before the oldest sample (or after the newest) it holds the end; a rotation stays a unit quaternion.
  rec.sample(rec.start - 5, out, car)
  assert.ok(Math.abs(out.time - rec.start) < 1e-12)
  const q = out.gltfQuaternion
  assert.ok(Math.abs(Math.hypot(q[0], q[1], q[2], q[3]) - 1) < 1e-12)

  // A frame from before the newest sample (time went back) starts the recording again. (The store also clears it on
  // every reset, where the simulation's clock runs on.)
  out.time = rec.start - 1
  rec.record(out, car)
  assert.equal(rec.count, 1)
})

test('moments: a camera for each, a slow replay from before the event, once per zone visit', () => {
  assert.equal(momentCamera({ kind: 'bumpStop', index: 1 }), 'frontRight')
  assert.equal(momentCamera({ kind: 'bumpStop', index: 3 }), 'rear')
  assert.equal(momentCamera({ kind: 'fade', index: 0 }), 'brakes')
  assert.equal(momentCamera({ kind: 'understeer', index: 0 }), 'steering')
  assert.equal(momentCamera({ kind: 'sea', index: -1 }), null)
  assert.match(eventMessage({ kind: 'stall', index: -1, speedKmh: 0, value: 15 })!, /15 % slope/)
  assert.match(eventMessage({ kind: 'wheelspin', index: 0, speedKmh: 5, value: 18 })!, /18 % climb/)
  assert.match(eventMessage({ kind: 'understeer', index: 0, speedKmh: 62, value: 9 })!, /Running wide at 62 km\/h/)

  const shown = new Map<string, number>()
  let id = 0
  let list: Message[] = []
  const add = (visit: number, now: number) => {
    list = updateMessages(list, now, { kind: 'bumpStop', text: 'x', key: `bumpStop:f:${visit}`, replay: { at: now - 2.5, camera: 'frontLeft' } },
      shown, () => ++id, 3, Infinity)
  }
  add(1, 0)
  add(1, 5) // the same visit, later: not again
  assert.equal(list.length, 1)
  assert.equal(list[0].replay?.camera, 'frontLeft')
  add(2, 6) // a new visit
  assert.equal(list.length, 2)
})

test('store: Z replays the drive without running the physics, a moment replays slow from its camera', async () => {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(geometry)
  const store = useTestDrive.getState()
  store.open()
  store.setAntiStall(true) // the anti-stall's foot (off by default since 2026-12-16)
  const sim = (await whenReady())!
  store.hold('clutch', true)
  for (let i = 0; i < 30; i++) tick(1 / 60)
  store.ignition()
  for (let i = 0; i < 120; i++) tick(1 / 60)
  store.selectGear(1)
  store.hold('clutch', false)
  store.hold('throttle', true)
  for (let i = 0; i < 300; i++) tick(1 / 60)
  store.hold('throttle', false)
  const rec = replayRecording()
  assert.ok(rec.count > 400, `${rec.count} samples`)
  const live = { y: useTestDrive.getState().car.y, time: sim.frame.time }

  // Replay from the start: the car is drawn back where it was, and the simulation does not move.
  store.toggleReplay()
  const r = useTestDrive.getState().replay!
  assert.ok(r && Math.abs(r.t - rec.start) < 1e-9)
  tick(1 / 60)
  assert.ok(useTestDrive.getState().car.y < live.y - 3, 'drawn back at the start')
  for (let i = 0; i < 60; i++) tick(1 / 60)
  assert.equal(sim.frame.time, live.time)
  assert.ok(Math.abs(useTestDrive.getState().replay!.t - (rec.start + 61 / 60)) < 0.02)
  // Pause holds the replay; scrubbing moves it.
  store.togglePause()
  const held = useTestDrive.getState().car.y
  for (let i = 0; i < 10; i++) tick(1 / 60)
  assert.equal(useTestDrive.getState().car.y, held)
  store.scrubReplay(rec.end)
  tick(1 / 60)
  assert.ok(Math.abs(useTestDrive.getState().car.y - live.y) < 0.01)
  assert.ok(Number.isFinite(bodyLift()))

  // Back to driving where it stopped.
  store.toggleReplay()
  assert.equal(useTestDrive.getState().replay, null)
  assert.equal(useTestDrive.getState().paused, false)
  tick(1 / 60)
  assert.ok(sim.frame.time > live.time)

  // A moment's Replay: from 2.5 s before, at 1/4 speed, through its camera; driving on puts the camera back.
  const at = sim.frame.time - 2
  replayMoment({ id: 1, kind: 'bumpStop', text: '', until: 0, replay: { at, camera: 'frontLeft' } })
  const s = useTestDrive.getState()
  assert.equal(s.camera.mode, 'frontLeft')
  assert.equal(s.timeScale, 0.25)
  assert.ok(Math.abs(s.replay!.t - at) < 1e-9)
  store.stopReplay()
  assert.equal(useTestDrive.getState().camera.mode, 'chase')
  assert.equal(useTestDrive.getState().timeScale, 1)
  store.close()
})
