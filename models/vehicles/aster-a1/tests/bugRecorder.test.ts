import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { AutoDrive, makePath } from '../src/sim/autodrive.ts'
import { differences, play, Recorder, snapshot, SNAPSHOT_EVERY, type Recording } from '../src/sim/bugRecorder.ts'
import { FALL_DEPTH, Watchdog } from '../src/sim/watchdog.ts'
import { flatGround, type Ground } from '@openteardown/drive/world/ground.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// The bug recorder and the watchdog (task 10, phase 0): a drive recorded and played back on a new simulation comes out the
// same to the last digit, after a trip through JSON as a saved file makes; each watchdog event is raised when it should
// be and not otherwise; and every recording saved in docs/bugs/ plays back exactly.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** Rolling ground with a few humps and a wall: enough to touch the body points, the solids and the bump stops. */
const hilly: Ground = {
  height: (x, y) => 0.4 * Math.sin(x / 9) * Math.cos(y / 13) + (Math.abs(x - 60) < 2 ? 0.25 * (1 - Math.abs(x - 60) / 2) : 0),
  surface: flatGround().surface,
  inSea: () => false,
  solidsNear: () => [{ shape: 'box', centre: [140, 0, 1], size: [1, 30, 2], yaw: 0 }],
}

/** A drive with everything the recorder must catch: the key, gears, a reset, a rolling start, slow motion, a pause. */
function drive(td: TestDrive, seconds: number) {
  const path = makePath([0, 40, 80, 120, 130, 90, 40], [0, 5, -5, 8, 30, 50, 40])
  const auto = new AutoDrive(td, path, { speedKmh: 45 })
  auto.place(0)
  for (let t = 0; t < seconds; t += 1 / 60) {
    if (Math.abs(t - 9) < 0.01) td.timeScale = 0.25
    if (Math.abs(t - 10) < 0.01) td.timeScale = 1
    if (Math.abs(t - 11) < 0.01) td.paused = true
    if (Math.abs(t - 11.3) < 0.01) td.paused = false
    if (Math.abs(t - 14) < 0.01) auto.place(30)
    if (Math.abs(t - 17) < 0.01) auto.rollingStart(60, 30, 2)
    auto.step(1 / 60)
  }
}

test('bug recorder: a recorded drive plays back the same to the last digit, after a trip through JSON', () => {
  const a = new TestDrive(geometry, hilly, { x: 0, y: 0, heading: 0 })
  const rec = new Recorder(a)
  drive(a, 24)
  assert.ok(rec.seconds >= 15 && rec.seconds <= 15 + SNAPSHOT_EVERY + 0.1, `holds the last 15 to 20 s: ${rec.seconds.toFixed(1)}`)
  const saved: Recording = JSON.parse(JSON.stringify(rec.take('test', { where: 'hilly' })))
  assert.ok(saved.log.length > 500)
  const b = new TestDrive(geometry, hilly, { x: 50, y: 50, heading: 1 })
  play(saved, b)
  const diff = differences(saved.end, snapshot(b))
  assert.deepEqual(diff, [], `differs: ${diff.join('; ')}`)
  // And the same as the drive itself, frame for frame at the end.
  for (let k = 0; k < 3; k++) assert.equal(b.frame.position[k], a.frame.position[k])
  assert.equal(b.frame.rpm, a.frame.rpm)
})

test('bug recorder: a change of one input in the log changes the outcome (the playback really runs the log)', () => {
  const a = new TestDrive(geometry, hilly, { x: 0, y: 0, heading: 0 })
  const rec = new Recorder(a)
  drive(a, 16)
  const saved: Recording = JSON.parse(JSON.stringify(rec.take('test')))
  const u = saved.log.findIndex((e) => e.k === 'u' && e.i[0] > 0.2)
  ;(saved.log[u] as { i: number[] }).i[0] = 0
  const b = play(saved, new TestDrive(geometry, hilly))
  assert.notDeepEqual(differences(saved.end, snapshot(b)), [])
})

test('watchdog: a fall through the ground, a launch, a NaN and a reset by the simulation are each raised once', () => {
  const td = new TestDrive(geometry, flatGround(), { x: 0, y: 0, heading: 0 })
  const dog = new Watchdog(td)
  for (let i = 0; i < 120; i++) { td.update(1 / 60); dog.check() }
  assert.deepEqual(dog.counts, { fall: 0, launch: 0, nan: 0, reset: 0 }, 'standing still: nothing')
  // Through the floor: the car 0.8 m down, held there.
  const v = td.vehicle
  for (let i = 0; i < 10; i++) { v.pos[2] = 0.55 - 0.8; v.vel.fill(0); td.update(1 / 60); v.pos[2] = 0.55 - 0.8; dog.check() }
  assert.equal(dog.counts.fall, 1, 'one fall however long it lasts')
  assert.ok(dog.events[0].value > FALL_DEPTH)
  td.reset(0, 0, 0)
  for (let i = 0; i < 200; i++) { td.update(1 / 60); dog.check() }
  // Thrown up at 6 m/s with no engine.
  v.vel[2] = 6
  for (let i = 0; i < 30; i++) { td.update(1 / 60); dog.check() }
  assert.equal(dog.counts.launch, 1, `launch: ${JSON.stringify(dog.events.at(-1))}`)
  // The sea: the simulation puts the car back by itself.
  const sea = new TestDrive(geometry, { ...flatGround(), inSea: (x) => x > 20 }, { x: 0, y: 0, heading: 0 })
  const dog2 = new Watchdog(sea)
  sea.setSpeed(15)
  for (let i = 0; i < 120; i++) { sea.update(1 / 60); dog2.check() }
  assert.ok(dog2.counts.reset >= 1 && dog2.events[0].what === 'sea')
  // NaN.
  v.vel[0] = Number.NaN
  td.update(1 / 60)
  dog.check()
  assert.equal(dog.counts.nan, 1)
})

test('watchdog: an ordinary hard drive on rolling ground raises nothing', () => {
  const td = new TestDrive(geometry, hilly, { x: 0, y: 0, heading: 0 })
  const dog = new Watchdog(td)
  const auto = new AutoDrive(td, makePath([0, 60, 120, 125], [0, 0, 0, 0]), { speedKmh: 70 })
  auto.place(0)
  for (let t = 0; t < 20; t += 1 / 60) { auto.step(1 / 60); dog.check() }
  assert.deepEqual(dog.counts, { fall: 0, launch: 0, nan: 0, reset: 0 }, JSON.stringify(dog.events.slice(0, 3)))
})

// Every recording the game saved (docs/bugs/, from a dev build or the fuzz driver) plays back exactly on the island.
const BUGS = fileURLToPath(new URL('../docs/bugs', import.meta.url))
const EXPORT = fileURLToPath(new URL('../world/export', import.meta.url))
const files = existsSync(BUGS) ? readdirSync(BUGS).filter((f) => f.endsWith('.json')) : []
test('bug recorder: every saved recording in docs/bugs plays back exactly', { skip: !files.length ? 'no recordings saved' : !existsSync(join(EXPORT, 'height.bin')) && 'no world export' }, (t) => {
  const island = loadTerrainFromDir(EXPORT)
  for (const f of files) {
    const rec: Recording = JSON.parse(readFileSync(join(BUGS, f), 'utf8'))
    if (rec.note?.ground && rec.note.ground !== 'island') continue
    const td = play(rec, new TestDrive(geometry, island))
    const diff = differences(rec.end, snapshot(td))
    t.diagnostic(`${f}: ${rec.kind}, ${rec.log.length} steps, ${diff.length ? 'DIFFERS' : 'same'}`)
    assert.deepEqual(diff, [], `${f} differs: ${diff.join('; ')}`)
  }
})
