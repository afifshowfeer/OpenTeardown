import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { SIGHT, TestDriveCameras, newWorldPlace, type CameraContext } from '../src/scene/testDriveCameras.ts'
import type { CameraState } from '../src/sim/testDriveStore.ts'

// World revamp phase 11: a system camera low beside the car rises over rock that stands between it and the car.

function rig(ground: (x: number, z: number) => number) {
  const cameras = new TestDriveCameras(new Group())
  const camera = new PerspectiveCamera()
  const ctx: CameraContext = {
    camera, body: new Matrix4(), heading: 0, speed: 0, dt: 1 / 60, groundAt: (x, z) => ground(x, z), world: newWorldPlace(() => 0),
  }
  const state: CameraState = { mode: 'suspension', yaw: 0, pitch: 0, distance: 0 }
  return { cameras, camera, ctx, state }
}

test('system cameras: lifted over rock between them and the car, and only then', () => {
  let ridge = false
  const { cameras, camera, ctx, state } = rig(() => 0)
  cameras.update(state, ctx)
  const low = camera.position.clone()
  // The camera is on the car's left (+x); rock 1 m high fills the band between it and the car.
  ctx.groundAt = (x) => (ridge && x > low.x * 0.4 && x < low.x * 0.8 ? 1.0 : -0.5)
  cameras.update(state, ctx)
  assert.ok(Math.abs(camera.position.y - low.y) < 1e-9, 'nothing in the way: as it was')

  ridge = true
  cameras.update(state, ctx)
  assert.ok(camera.position.y > low.y + 0.3, `rose over the rock (${camera.position.y.toFixed(2)} from ${low.y.toFixed(2)})`)
  assert.ok(camera.position.y <= low.y + SIGHT.most + 1e-9)
  // From the parts it frames (the car's middle here) to the camera, the line passes over the rock.
  const aim = new Vector3(0, 0.7, 0)
  for (let t = SIGHT.from; t <= 1; t += 0.05) {
    const x = aim.x + (camera.position.x - aim.x) * t, y = aim.y + (camera.position.y - aim.y) * t
    if (x > low.x * 0.4 && x < low.x * 0.8) assert.ok(y >= 1.0, `clear at ${t.toFixed(2)} of the way`)
  }

  // Past the rock it settles back slowly, not at once.
  const high = camera.position.y
  ridge = false
  cameras.update(state, ctx)
  assert.ok(camera.position.y < high && camera.position.y > high - 0.05)
  for (let i = 0; i < 300; i++) cameras.update(state, ctx)
  assert.ok(Math.abs(camera.position.y - low.y) < 1e-9, 'back where it was')
})

test('system cameras: a new camera starts unlifted', () => {
  const { cameras, camera, ctx, state } = rig(() => 0)
  cameras.update(state, ctx)
  const low = camera.position.y
  ctx.groundAt = (x) => (x > 0.5 ? 2.5 : 0)
  cameras.update(state, ctx)
  assert.ok(camera.position.y > low)
  ctx.groundAt = () => 0
  cameras.update({ ...state, mode: 'brakes' }, ctx)
  const brakes = camera.position.y
  cameras.update({ ...state, mode: 'suspension' }, ctx)
  assert.ok(Math.abs(camera.position.y - low) < 1e-9, `${camera.position.y} ${low} (brakes ${brakes})`)
})
