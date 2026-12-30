/**
 * The truck's physics on the page (driveStore.ts `tick`): with no worker, or after it was given up, and in every replay. A step
 * that costs more than the time it stands for must slow the truck down, not the picture (packages/drive stepBudget.ts); and a
 * worker that went quiet is tried once more, the new one taking the truck over as it drives. The car's: aster-a1 pagePhysics.test.ts.
 */
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { Assist } from '../src/sim/assists.ts'
import {
  currentDriver, currentTruck, physicsWhere, resetDriveForTests, setGroundLoader, setPhysicsClock, setWorkerChoice, tick, useDrive, whenReady,
} from '../src/sim/driveStore.ts'
import { HereWorker } from './helpers/hereWorker.ts'

const FLAT = flatGround(0)
const s = () => useDrive.getState()
const truck = () => currentTruck()!
mock.method(console, 'warn', () => {})
/** The page's clock, ms. */
let clock = 0
mock.method(performance, 'now', () => clock)

const workers: HereWorker[] = []
Object.assign(globalThis, {
  location: { href: 'http://localhost/', search: '' },
  document: { baseURI: 'http://localhost/' },
  Worker: class extends HereWorker {
    constructor() {
      super(FLAT)
      workers.push(this)
    }
  },
})
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)) }

/** A drive under way on Automatic with the accelerator down; in a worker, or on the page. */
async function open(inWorker: boolean) {
  resetDriveForTests()
  workers.length = 0
  setWorkerChoice(() => inWorker)
  setGroundLoader(async () => FLAT)
  useDrive.setState({ assist: Assist.automatic, spot: 'yard', ballast: 0 })
  s().open()
  await whenReady()
  assert.equal(physicsWhere(), inWorker ? 'worker' : 'page')
  currentDriver().togglePark()
  currentDriver().slot(2, truck())
  currentDriver().keys.throttle = true
}

/** `n` frames as a browser makes them: 8 ms of drawing, then the steps at `cost` ms each. Returns how long each was, ms. */
function frames(n: number, cost: number) {
  const ms: number[] = []
  // By the truck's own clock, that is by the steps it has run.
  setPhysicsClock(() => truck().time * 1000 * cost)
  let physics = 0
  for (let k = 0; k < n; k++) {
    const dt = 8 + physics
    clock += dt
    ms.push(dt)
    const from = truck().time, replayed = s().replay
    tick(dt / 1000)
    // (A replay's last frame puts the live drive back, whose clock is ahead.)
    physics = replayed && !s().replay ? 0 : (truck().time - from) * 1000 * cost
  }
  setPhysicsClock(null)
  return ms
}

test('on the page, against a rock: the truck drives in slow motion and the frames stay short', async () => {
  await open(false)
  frames(300, 0.25)
  const from = truck().time, at = clock
  const ms = frames(300, 1.5)
  assert.ok(Math.max(...ms) < 40 && Math.max(...ms.slice(10)) < 17, `${Math.max(...ms).toFixed(1)} ms, then ${Math.max(...ms.slice(10)).toFixed(1)}`)
  const speed = (truck().time - from) / ((clock - at) / 1000)
  assert.ok(speed > 0.25 && speed < 0.5, `at ${speed.toFixed(2)} of real time`)
  // Off the rock: real time again.
  frames(60, 0.25)
  const free = truck().time, then = clock
  frames(120, 0.25)
  assert.ok(Math.abs(truck().time - free - (clock - then) / 1000) < 0.02)
})

test('steps the page can afford: every one is run, and the drive is what it was to the last digit', async () => {
  await open(false)
  for (let k = 0; k < 400; k++) tick(1 / 60)
  const want = truck().snapshot()
  assert.ok(truck().speedKmh > 10, `${truck().speedKmh.toFixed(1)} km/h`)
  await open(false)
  setPhysicsClock(() => truck().time * 1000 * 0.4)
  for (let k = 0; k < 400; k++) tick(1 / 60)
  assert.deepEqual(truck().snapshot(), want)
})

test('a replay of it (always on the page): slower, not ragged, and it comes to its end', async () => {
  await open(true)
  for (let k = 0; k < 600; k++) { clock += 1000 / 60; tick(1 / 60) }
  s().startReplay()
  const span = s().replay!
  assert.ok(span.end - span.start > 8)
  s().scrubReplay(span.end - 3)
  const from = clock, ts: number[] = []
  const ms: number[] = []
  while (s().replay && ms.length < 2000) {
    ts.push(s().replay!.t)
    ms.push(...frames(20, 1.5))
  }
  assert.equal(s().replay, null, 'it ends, and the live drive is back')
  // Whole frames as they were recorded, so 17 steps at least.
  assert.ok(Math.max(...ms) < 8 + 18 * 1.5, `${Math.max(...ms).toFixed(1)} ms`)
  assert.ok(ts.every((t, i) => i === 0 || t > ts[i - 1]), 'always on')
  assert.ok(clock - from > 4000 && clock - from < 8000, `3 s of driving in ${((clock - from) / 1000).toFixed(1)} s`)
  // And at a cost it can afford, in its own time.
  s().startReplay()
  frames(60, 0.25)
  const start = clock, played = s().replay!.t
  frames(200, 0.25)
  assert.ok(Math.abs(clock - start - (s().replay!.t - played) * 1000) < 0.01, `${(s().replay!.t - played).toFixed(2)} s in ${((clock - start) / 1000).toFixed(2)}`)
  s().stopReplay()
})

/** Frames in the worker's drive at 60 a second, the newest worker answering or not. */
const go = (n: number) => { for (let k = 0; k < n; k++) { clock += 1000 / 60; tick(1 / 60) } }

test('a worker that goes quiet: the truck drives on on the page, and ten seconds later in a new worker, as if nothing had happened', async () => {
  await open(true)
  go(400)
  workers[0].prompt = false
  go(200)
  assert.equal(physicsWhere(), 'page')
  assert.equal(workers[0].stopped, true)
  go(9.5 * 60)
  await settle()
  assert.equal(workers.length, 1, 'not yet')
  go(60)
  await settle()
  assert.equal(workers.length, 2)
  assert.equal(physicsWhere(), 'page', 'until the next frame')
  const ch = () => truck().chassis.pos
  const before = truck().snapshot(), speed = truck().speedKmh, x = ch()[0], y = ch()[1]
  assert.ok(speed > 15, `${speed.toFixed(1)} km/h`)
  go(1)
  assert.equal(physicsWhere(), 'worker')
  assert.deepEqual(truck().snapshot(), before, 'where it was, as fast as it was')
  assert.deepEqual(workers[1].sent[0].cmds!.map((c) => c.c), ['goOn'])
  go(60)
  assert.ok(Math.abs(truck().speedKmh - speed) < 5)
  assert.ok(Math.hypot(ch()[0] - x, ch()[1] - y) > 0.8 * (speed / 3.6) * (58 / 60))
  assert.equal(s().sim.state, 'ready')

  // The recording runs on across the change: played again, it comes to where the live drive stands, to the last digit.
  s().startReplay()
  s().stopReplay()
  const live = truck().snapshot()
  s().startReplay()
  assert.ok(s().replay!.end - s().replay!.start > 11, 'from well before it')
  s().scrubReplay(s().replay!.start)
  while (truck().time < s().replay!.end - 0.5) tick(1 / 60)
  s().scrubReplay(s().replay!.end)
  const again = truck().snapshot()
  // But for the step the solids near it were last gathered at (truckWorker.test.ts `solidsAt`).
  const solidsAt = (truck().chassis as unknown as { scalars: Float64Array }).scalars.byteOffset / 8 + 2
  for (let i = 0; i < live.length; i++) if (i !== solidsAt && !Object.is(live[i], again[i])) assert.fail(`slot ${i}: ${again[i]} played back, ${live[i]} driven`)
  s().stopReplay()

  // A second one that goes quiet: the page for good.
  workers[1].prompt = false
  go(200)
  assert.equal(physicsWhere(), 'page')
  go(30 * 60)
  await settle()
  assert.equal(workers.length, 2)
})

test('the new worker finds another ballast chosen while it started: the truck is built with it; a drive closed meanwhile needs none', async () => {
  await open(true)
  go(60)
  workers[0].prompt = false
  go(200)
  go(10.5 * 60)
  s().setBallast(2)
  await settle()
  go(3)
  assert.equal(physicsWhere(), 'worker')
  assert.deepEqual(workers[1].sent[0].cmds!.map((c) => c.c), ['build', 'goOn'])
  assert.equal(workers[1].core!.truck.buffer.length, truck().buffer.length)
  go(30)
  assert.ok(Number.isFinite(truck().speed))

  await open(true)
  go(60)
  workers[0].prompt = false
  go(200)
  go(10.5 * 60)
  s().close()
  await settle()
  assert.ok(workers.length === 2 && workers.every((w) => w.stopped))
  assert.equal(physicsWhere(), 'page')
})

test('a worker that failed is not tried again', async () => {
  await open(true)
  go(60)
  workers[0].onerror!({ message: 'out of memory' })
  go(30 * 60)
  await settle()
  assert.equal(physicsWhere(), 'page')
  assert.equal(workers.length, 1)
  resetDriveForTests()
})
