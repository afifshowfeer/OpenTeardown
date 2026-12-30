/**
 * Opening the test drive again while it is open (Retry on the loading cover) starts what failed and leaves the rest alone.
 * And the physics worker of a closed drive: kept for a minute, then stopped (packages/drive workerRest.ts); the next opening
 * starts one as the first did.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { REST_MS } from '@openteardown/drive/sim/workerRest.ts'
import { CarLink } from '../src/sim/carLink.ts'
import { watchFound } from '../src/sim/found.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { attachGeometry, setGroundLoader, setSimFactory, SPOTS, testDrive, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { HerePort } from './helpers/herePort.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const s = () => useTestDrive.getState()
const at = () => testDrive()!.frame.position
const near = (a: number, b: number, tol = 0.05) => Math.abs(a - b) < tol
const onPage: Parameters<typeof setSimFactory>[0] = async (g, ground, x, y, heading) => new TestDrive(g, ground, { x, y, heading })
/** The errors are told in the console as well; not in the tests' output. */
const told = mock.method(console, 'error', () => {})

test('the ground does not come: plain words, the error beside them; open() again and the drive is ready, where it was going', async () => {
  let tries = 0
  setGroundLoader(async () => {
    if (++tries === 1) throw new TypeError('Failed to fetch')
    return flatGround(10)
  })
  attachGeometry(geometry)
  s().open()
  // As an address does (`?testdrive=straight`).
  s().jumpTo('straight')
  await whenReady()
  assert.deepEqual(s().sim, { state: 'error', message: 'The connection dropped while the island was loading.', cause: 'TypeError: Failed to fetch' })
  assert.equal(told.mock.callCount(), 1)

  s().open()
  assert.equal(s().sim.state, 'loading')
  assert.equal(s().sim.cause, undefined)
  await whenReady()
  assert.deepEqual(s().sim, { state: 'ready', message: '' })
  assert.equal(tries, 2)
  assert.ok(near(at()[0], SPOTS.straight.x) && near(at()[1], SPOTS.straight.y), `at ${at()}`)

  // And once more with nothing amiss: the car drives on.
  const running = testDrive()
  ;(running as TestDrive).setSpeed(10)
  for (let i = 0; i < 60; i++) tick(1 / 60)
  const gone = Math.hypot(at()[0] - SPOTS.straight.x, at()[1] - SPOTS.straight.y)
  assert.ok(gone > 5)
  s().open()
  assert.equal(testDrive(), running)
  assert.ok(near(Math.hypot(at()[0] - SPOTS.straight.x, at()[1] - SPOTS.straight.y), gone))
  assert.equal(tries, 2, 'the ground that is there is not loaded again')
  s().close()

  // Closed and opened: the yard, as always.
  s().open()
  assert.ok(near(at()[0], SPOTS.yard.x) && near(at()[1], SPOTS.yard.y))
  s().close()
})

test('the physics do not start: the ground is kept, and open() again starts only them', async () => {
  let grounds = 0, sims = 0
  setGroundLoader(async () => { grounds++; return flatGround(10) })
  setSimFactory(async (...a) => {
    if (++sims === 1) throw new Error('Importing a module script failed.')
    return onPage(...a)
  })
  s().open()
  while (s().sim.state === 'loading') await new Promise((r) => setImmediate(r))
  assert.deepEqual(s().sim, { state: 'error', message: 'The physics could not be started.', cause: 'Error: Importing a module script failed.' })
  // Twice, as a visitor may press it: one simulation.
  s().open()
  s().open()
  assert.equal(s().sim.state, 'loading')
  await whenReady()
  assert.equal(s().sim.state, 'ready')
  assert.equal(sims, 2)
  assert.equal(grounds, 1)
  s().close()
})

test('sent somewhere else while the physics start: the car is there when they have', async () => {
  let go: () => void = () => {}
  const started = new Promise<void>((r) => { go = r })
  setGroundLoader(async () => flatGround(10))
  setSimFactory(async (...a) => { const made = await onPage(...a); await started; return made })
  s().open()
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  s().jumpTo('town')
  go()
  await whenReady()
  assert.ok(near(at()[0], SPOTS.town.x) && near(at()[1], SPOTS.town.y), `at ${at()}`)
  s().close()
})

test('sights.json does not come: it is not asked for every frame, but again when the drive is opened again', async () => {
  let asked = 0
  const load = async () => {
    if (++asked === 1) throw new TypeError('Failed to fetch')
    return { sights: [{ name: 'A mast', view: '', large: true, at: [0, 0] as [number, number], reach: 10 }] }
  }
  for (let i = 0; i < 100; i++) {
    watchFound(500, 500, 1 / 60, load)
    if (i % 10 === 0) await new Promise((r) => setImmediate(r))
  }
  assert.equal(asked, 1)
  setSimFactory(onPage)
  s().open()
  watchFound(500, 500, 1 / 60, load)
  await new Promise((r) => setImmediate(r))
  watchFound(500, 500, 1 / 60, load)
  assert.equal(asked, 2)
  await whenReady()
  s().close()
})

test('the worker of a closed drive: kept for a minute, then stopped; the next drive opens as the first did', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ports: HerePort[] = []
  setGroundLoader(async () => flatGround(10))
  setSimFactory((g, ground, x, y, heading) => {
    const port = new HerePort(ground)
    ports.push(port)
    return CarLink.open(port, g, { x, y, heading, load: 'driver', bugs: false })
  })
  s().open()
  await whenReady()
  const first = testDrive()
  assert.ok(first instanceof CarLink)
  const drive = () => {
    s().ignition()
    for (let i = 0; i < 120; i++) tick(1 / 60)
    assert.equal(testDrive()!.frame.engine, 'running')
    return testDrive()!.frame.time
  }
  drive()

  // Straight back: the same worker, however long the drive then stays open.
  s().close()
  t.mock.timers.tick(REST_MS - 1000)
  s().open()
  t.mock.timers.tick(REST_MS * 10)
  assert.equal(testDrive(), first)
  assert.equal(ports[0].stopped, false)
  assert.equal(s().sim.state, 'ready')

  // A minute after it closed, whatever else is opened meanwhile (each view opened closes all the others first).
  s().close()
  t.mock.timers.tick(REST_MS / 2)
  s().close()
  t.mock.timers.tick(REST_MS / 2)
  assert.equal(ports[0].stopped, true)
  assert.equal(testDrive(), null)
  assert.deepEqual(s().sim, { state: 'idle', message: '' })
  t.mock.timers.tick(REST_MS * 10)

  s().open()
  assert.deepEqual(s().sim, { state: 'loading', message: 'Starting the physics…' })
  await whenReady()
  assert.equal(s().sim.state, 'ready')
  assert.equal(ports.length, 2)
  assert.ok(near(at()[0], SPOTS.yard.x) && near(at()[1], SPOTS.yard.y))
  assert.equal(testDrive()!.frame.engine, 'off')
  assert.ok(near(drive(), 2, 0.1), 'a new drive, its clock from zero')

  // Closed while its worker is still starting: that one stops as well.
  s().close()
  t.mock.timers.tick(REST_MS)
  s().open()
  s().close()
  await whenReady()
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  assert.equal(ports.length, 3)
  t.mock.timers.tick(REST_MS)
  assert.ok(ports.every((p) => p.stopped))
})

test('on the page there is no worker to stop: the simulation stays', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  setGroundLoader(async () => flatGround(10))
  setSimFactory(onPage)
  s().open()
  await whenReady()
  const sim = testDrive()
  s().close()
  t.mock.timers.tick(REST_MS * 2)
  assert.equal(testDrive(), sim)
})
