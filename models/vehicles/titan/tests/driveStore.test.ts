/**
 * The truck's drive as it opens and closes (driveStore.ts): opened again while it is open (Retry on the loading cover) it starts
 * what failed and leaves the rest alone; its physics worker is kept for a minute after it closes, then stopped (packages/drive
 * workerRest.ts), and the next opening starts one as the first did. The car's: aster-a1 openAgain.test.ts.
 */
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { REST_MS } from '@openteardown/drive/sim/workerRest.ts'
import {
  currentTruck, physicsWhere, resetDriveForTests, setGroundLoader, setWorkerChoice, SPOTS, tick, useDrive, whenReady,
} from '../src/sim/driveStore.ts'
import { HereWorker } from './helpers/hereWorker.ts'

const FLAT = flatGround(0)
const s = () => useDrive.getState()
// No storage in Node: the settings are not kept, and the store says so at every change.
mock.method(console, 'warn', () => {})
/** The errors are told in the console as well; not in the tests' output. */
const told = mock.method(console, 'error', () => {})

const workers: HereWorker[] = []
/** What `new Worker` makes here, and whether it may (a browser that cannot start one throws or reports an error). */
let workerStarts = true
Object.assign(globalThis, {
  location: { href: 'http://localhost/', search: '' },
  document: { baseURI: 'http://localhost/' },
  Worker: class extends HereWorker {
    constructor() {
      super(FLAT)
      if (!workerStarts) throw new Error('no worker')
      workers.push(this)
    }
  },
})
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)) }
const drive = (frames: number) => {
  const from = currentTruck()!.time
  for (let i = 0; i < frames; i++) tick(1 / 60)
  return currentTruck()!.time - from
}

test('the ground does not come: plain words, the error beside them; open() again and the drive is ready, where it was going', async () => {
  resetDriveForTests()
  setWorkerChoice(() => false)
  let tries = 0
  setGroundLoader(async () => {
    if (++tries === 1) throw new TypeError('Failed to fetch')
    return FLAT
  })
  // As an address does (`&drive=town`).
  useDrive.setState({ spot: 'town' })
  s().open()
  await settle()
  assert.deepEqual(s().sim, { state: 'error', message: 'The connection dropped while the island was loading.', cause: 'TypeError: Failed to fetch' })
  assert.equal(told.mock.callCount(), 1)

  s().open()
  assert.equal(s().sim.state, 'loading')
  assert.equal(s().sim.cause, undefined)
  await settle()
  assert.deepEqual(s().sim, { state: 'ready', message: '' })
  assert.equal(tries, 2)
  assert.ok(Math.hypot(s().place.x - SPOTS.town.x, s().place.y - SPOTS.town.y) < 5)

  // And once more with nothing amiss: the same truck, and what the driver has open stays open.
  const truck = currentTruck()
  useDrive.setState({ menu: 'driving' })
  s().open()
  await settle()
  assert.equal(currentTruck(), truck)
  assert.equal(s().menu, 'driving')
  assert.equal(tries, 2)
  s().close()
})

test('the physics do not start: the ground is kept, and open() again starts only them', async () => {
  resetDriveForTests()
  setWorkerChoice(() => { throw new Error('out of memory') })
  let grounds = 0
  setGroundLoader(async () => { grounds++; return FLAT })
  s().open()
  await settle()
  assert.deepEqual(s().sim, { state: 'error', message: 'The physics could not be started.', cause: 'Error: out of memory' })
  setWorkerChoice(() => false)
  s().open()
  await settle()
  assert.equal(s().sim.state, 'ready')
  assert.equal(grounds, 1)
  s().close()
})

test('the worker of a closed drive: kept for a minute, then stopped; the next drive opens as the first did', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  resetDriveForTests()
  workers.length = 0
  setWorkerChoice(() => true)
  setGroundLoader(async () => FLAT)
  useDrive.setState({ spot: 'yard' })
  s().open()
  await whenReady()
  assert.equal(physicsWhere(), 'worker')
  const truck = currentTruck()
  assert.ok(drive(60) > 0.9)

  // Straight back: the same truck where it stood, however long the drive then stays open.
  s().close()
  t.mock.timers.tick(REST_MS - 1000)
  s().open()
  t.mock.timers.tick(REST_MS * 10)
  assert.equal(currentTruck(), truck)
  assert.equal(workers[0].stopped, false)
  assert.ok(drive(60) > 0.9)

  // A minute after it closed, whatever else is opened meanwhile (each view opened closes all the others first).
  s().close()
  t.mock.timers.tick(REST_MS / 2)
  s().close()
  t.mock.timers.tick(REST_MS / 2)
  assert.equal(workers[0].stopped, true)
  assert.equal(currentTruck(), null)
  assert.equal(physicsWhere(), 'page')
  assert.deepEqual(s().sim, { state: 'idle', message: '' })
  // A setting changed while there is no truck does not make one on the page.
  s().setBallast(1)
  assert.equal(currentTruck(), null)

  s().open()
  await settle()
  assert.equal(s().sim.state, 'ready')
  assert.equal(physicsWhere(), 'worker')
  assert.equal(workers.length, 2)
  assert.ok(Math.hypot(s().place.x - SPOTS.yard.x, s().place.y - SPOTS.yard.y) < 5)
  assert.ok(drive(60) > 0.9 && currentTruck()!.time < 1.1, 'a new drive, its clock from zero')

  // Closed while its worker is still starting: that one stops as well.
  s().close()
  t.mock.timers.tick(REST_MS)
  s().open()
  await Promise.resolve()
  await Promise.resolve()
  s().close()
  await settle()
  t.mock.timers.tick(REST_MS)
  assert.ok(workers.length >= 2 && workers.every((w) => w.stopped))
})

test('a setting changed while the worker starts: the truck that comes has it, and runs in the worker', async () => {
  resetDriveForTests()
  workers.length = 0
  setWorkerChoice(() => true)
  setGroundLoader(async () => FLAT)
  useDrive.setState({ ballast: 0 })
  s().open()
  // Up to where the worker is made and has not answered yet.
  while (!workers.length) await Promise.resolve()
  s().setBallast(2)
  await settle()
  assert.equal(physicsWhere(), 'worker')
  assert.ok(drive(60) > 0.9, 'it runs')
  assert.equal(workers[0].core!.truck.buffer.length, currentTruck()!.buffer.length)
  s().close()
  resetDriveForTests()
})

test('no worker here: the truck runs on the page, and a closed drive keeps it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  resetDriveForTests()
  workerStarts = false
  setWorkerChoice(() => true)
  setGroundLoader(async () => FLAT)
  s().open()
  await whenReady()
  assert.equal(s().sim.state, 'ready')
  assert.equal(physicsWhere(), 'page')
  const truck = currentTruck()
  s().close()
  t.mock.timers.tick(REST_MS * 2)
  assert.equal(currentTruck(), truck)
  resetDriveForTests()
})
