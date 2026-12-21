import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { PerspectiveCamera } from 'three'
import { shake, shakes } from '../src/scene/testDriveCameras.ts'
import { AutoDrive, roadPath } from '../src/sim/autodrive.ts'
import { Buzz, BUZZ, CameraShake, SHAKE } from '../src/sim/feel.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { SYSTEM_CAMERAS } from '../src/sim/testDriveStore.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { loadTerrainFromDir } from '../src/world/terrainNode.ts'

// World revamp 6.7: the camera shakes with the body's own acceleration, and phones buzz for hard knocks.

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const DEG = 180 / Math.PI

test('camera shake: still on smooth asphalt, small on gravel, plain over a speed bump, at 30 and at 60 frames a second', (t) => {
  const terrain = loadTerrainFromDir(EXPORT)
  const roads = JSON.parse(readFileSync(`${EXPORT}/roads.json`, 'utf8'))
  const ride = (road: string, off: number, from: number, to: number, kmh: number, fps: number) => {
    const d = new AutoDrive(new TestDrive(geometry, terrain, {}), roadPath(roads, [road], off), { speedKmh: kmh })
    d.rollingStart(from - 14, kmh)
    d.drive(from, 60, 1 / fps)
    const s = new CameraShake()
    let sum = 0, n = 0, most = 0
    d.drive(to, 60, 1 / fps, () => {
      const f = d.td.frame
      s.update(f.time, f.velocity, f.heading)
      sum += s.pitch ** 2
      n++
      most = Math.max(most, Math.abs(s.pitch))
    })
    return { rms: Math.sqrt(sum / n) * DEG, most: most * DEG }
  }
  for (const fps of [60, 30]) {
    const asphalt = ride('long_straight', -1.9, 300, 400, 40, fps)
    const gravel = ride('forest_trail', -0.6, 225, 325, 40, fps)
    const bump = ride('town_north', -1.75, 28, 42, 20, fps)
    t.diagnostic(`${fps} frames/s: asphalt ${asphalt.rms.toFixed(3)}, gravel ${gravel.rms.toFixed(3)}, speed bump ${bump.most.toFixed(2)} degrees at most`)
    assert.ok(asphalt.rms < 0.01)
    assert.ok(gravel.rms > 0.05 && gravel.most < 0.4, `${gravel.rms}, ${gravel.most}`)
    assert.ok(bump.most > 0.4 && bump.most <= SHAKE.mostAngle * DEG)
  }
})

test('camera shake: a knock dies away within a second, a wild one stays within its limits, and a jump or a reset starts it still', () => {
  const s = new CameraShake()
  s.update(0, [10, 0, 0], 0)
  s.update(1 / 60, [10, 0, 2], 0)
  assert.ok(s.pitch !== 0)
  for (let k = 2; k < 62; k++) s.update(k / 60, [10, 0, 2], 0)
  assert.ok(Math.abs(s.pitch) * DEG < 0.01 && Math.abs(s.move[1]) < 1e-4)
  for (let k = 0; k < 60; k++) {
    s.update(2 + k / 60, [k % 2 ? 30 : -30, k % 3 ? 20 : -20, k % 2 ? 30 : -30], 1)
    for (const m of s.move) assert.ok(Math.abs(m) <= SHAKE.mostMove)
    assert.ok(Math.abs(s.pitch) <= SHAKE.mostAngle && Math.abs(s.roll) <= SHAKE.mostAngle)
  }
  s.update(50, [0, 0, 0], 0)
  assert.ok(s.pitch === 0 && s.roll === 0 && s.move.every((m) => m === 0), 'after a jump in time')
  // Steady braking at 1 g leans it, no more than a little.
  for (let k = 0; k < 120; k++) s.update(50 + k / 60, [30 - (9.81 * k) / 60, 0, 0], 0)
  assert.ok(s.move[2] > 0.005 && s.move[2] < 0.02, `${s.move[2]} m forwards`)
  s.reset()
  assert.ok(s.move.every((m) => m === 0))
})

test('camera shake: only the cameras that ride along have it, and it moves them by no more than it says', () => {
  for (const mode of SYSTEM_CAMERAS) assert.equal(shakes(mode), false, mode)
  assert.equal(shakes('trackside'), false)
  assert.ok(shakes('chase') && shakes('bonnet'))
  const camera = new PerspectiveCamera(), s = new CameraShake()
  camera.position.set(0, 2, -6)
  camera.lookAt(0, 1, 0)
  const before = camera.quaternion.clone()
  s.update(0, [0, 0, 0], 0)
  s.update(0.02, [0, 0, 5], 0)
  shake(camera, s)
  assert.ok(camera.quaternion.angleTo(before) <= Math.hypot(s.pitch, s.roll) + 1e-6)
  assert.ok(Math.abs(camera.position.y - 2) <= SHAKE.mostMove)
})

test('buzz: for bump stops and the underside, not for anything else, and not one on top of another', () => {
  const b = new Buzz()
  assert.equal(b.next([], 0), 0)
  assert.equal(b.next([{ kind: 'reboundStop' }, { kind: 'abs' }], 0), 0)
  assert.equal(b.next([{ kind: 'bumpStop' }], 0), BUZZ.bumpStop)
  assert.equal(b.next([{ kind: 'underbody' }], 50), 0)
  assert.equal(b.next([{ kind: 'bumpStop' }, { kind: 'underbody' }], 200), BUZZ.underbody)
})
