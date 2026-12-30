/**
 * The car's physics on the page (testDriveStore.ts `tick`), with no worker or after it was given up: a step that costs more than the
 * time it stands for slows the car down, not the picture (packages/drive stepBudget.ts). And a worker that went quiet is tried once
 * more, when the drive is opened again. The truck's: titan pagePhysics.test.ts.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { CarLink } from '../src/sim/carLink.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import {
  attachGeometry, physicsInWorker, sessionLog, setGroundLoader, setPhysicsClock, setSimFactory, testDrive, tick, useTestDrive, whenReady,
} from '../src/sim/testDriveStore.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { HerePort } from './helpers/herePort.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const s = () => useTestDrive.getState()
const time = () => testDrive()!.frame.time
mock.method(console, 'warn', () => {})
let clock = 0
mock.method(performance, 'now', () => clock)
Object.assign(globalThis, { Worker: class {}, location: { href: 'http://localhost/', search: '' } })

const ports: HerePort[] = []
/** As the store's own: in a worker where that is allowed, else on the page. */
setSimFactory((g, ground, x, y, heading) => {
  if (!physicsInWorker()) return Promise.resolve(new TestDrive(g, ground, { x, y, heading }))
  const port = new HerePort(ground)
  ports.push(port)
  return CarLink.open(port, g, { x, y, heading, load: 'driver', bugs: false })
})
setGroundLoader(async () => flatGround(10))
attachGeometry(geometry)
const go = (n: number) => { for (let k = 0; k < n; k++) { clock += 1000 / 60; tick(1 / 60) } }

test('a worker that goes quiet: on the page for this drive, once more a worker in the next, then no more', async () => {
  s().open()
  await whenReady()
  go(60)
  assert.ok(testDrive() instanceof CarLink)
  const quiet = async () => {
    ports.at(-1)!.prompt = false
    go(200)
    await whenReady()
    assert.ok(!(testDrive() instanceof CarLink))
    assert.equal(ports.at(-1)!.stopped, true)
    go(30 * 60)
  }
  await quiet()
  assert.equal(ports.length, 1)
  s().close()
  s().open()
  await whenReady()
  assert.equal(ports.length, 2)
  assert.ok(testDrive() instanceof CarLink)
  assert.equal(s().sim.state, 'ready')
  go(60)
  assert.ok(time() > 0.9)
  await quiet()
  s().close()
  s().open()
  await whenReady()
  assert.equal(ports.length, 2)
  assert.ok(!(testDrive() instanceof CarLink))
  s().close()
})

/** `n` frames as a browser makes them: 8 ms of drawing, then the steps at `cost` ms each. Returns how long each was, ms. */
function frames(n: number, cost: number) {
  const ms: number[] = []
  // By the car's own clock, that is by the steps it has run.
  setPhysicsClock(() => time() * 1000 * cost)
  let physics = 0
  for (let k = 0; k < n; k++) {
    const dt = 8 + physics
    clock += dt
    ms.push(dt)
    const from = time()
    tick(dt / 1000)
    physics = (time() - from) * 1000 * cost
  }
  setPhysicsClock(null)
  return ms
}

test('on the page, steps that cost too much: the car drives in slow motion and the frames stay short', async () => {
  s().open()
  await whenReady()
  const car = testDrive() as TestDrive
  car.setSpeed(15)
  frames(120, 0.25)
  car.setSpeed(15)
  const from = time(), at = clock, gone = sessionLog().distance, x = car.frame.position[0], y = car.frame.position[1]
  const ms = frames(300, 1.5)
  assert.ok(Math.max(...ms) < 40 && Math.max(...ms.slice(10)) < 17, `${Math.max(...ms).toFixed(1)} ms, then ${Math.max(...ms.slice(10)).toFixed(1)}`)
  const speed = (time() - from) / ((clock - at) / 1000)
  assert.ok(speed > 0.25 && speed < 0.5, `at ${speed.toFixed(2)} of real time`)
  const p = car.frame.position, went = Math.hypot(p[0] - x, p[1] - y)
  assert.ok(Math.abs(sessionLog().distance - gone - went) < 0.02 * went, 'the drive\'s own distance is what the car went')
  // Slow motion on top of it, and a pause.
  useTestDrive.setState({ timeScale: 0.25 })
  frames(60, 0.25)
  const slow = time(), then = clock
  frames(120, 0.25)
  assert.ok(Math.abs(time() - slow - (clock - then) / 4000) < 0.01)
  useTestDrive.setState({ timeScale: 1, paused: true })
  const still = time()
  frames(10, 1.5)
  assert.equal(time(), still)
  useTestDrive.setState({ paused: false })
  s().close()
})

test('steps the page can afford: every one is run, and the drive is what it was to the last digit', async () => {
  const drive = async (cost: number | null) => {
    // (A new ground makes a new car.)
    setGroundLoader(async () => flatGround(10))
    s().open()
    await whenReady()
    const td = testDrive() as TestDrive
    td.setSpeed(20)
    setPhysicsClock(cost === null ? null : () => time() * 1000 * cost)
    for (let k = 0; k < 300; k++) tick(1 / 60)
    setPhysicsClock(null)
    const f = td.frame
    s().close()
    return [...f.position, f.heading, f.speed]
  }
  const want = await drive(null)
  assert.deepEqual(await drive(0.4), want)
})
