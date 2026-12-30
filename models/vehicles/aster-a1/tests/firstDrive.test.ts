/**
 * A first drive has the anti-stall on, and says so until the car is under way (ui/FirstDriveNote.tsx); later drives leave the clutch
 * to the driver again, as decided on 2026-12-16, and a visitor who has set it keeps their choice.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** The browser's storage, or a browser that refuses it. */
const kept = new Map<string, string>()
let blocked = false
const storage = {
  getItem: (k: string) => { if (blocked) throw new Error('blocked'); return kept.get(k) ?? null },
  setItem: (k: string, v: string) => { if (blocked) throw new Error('blocked'); kept.set(k, v) },
}
Object.assign(globalThis, { window: globalThis, localStorage: storage })

type Store = typeof import('../src/sim/testDriveStore.ts')
let visits = 0
/** The page loaded again: the store as a new visit finds it, with what the browser kept. */
async function visit() {
  const m: Store = await import(new URL(`../src/sim/testDriveStore.ts?visit=${++visits}`, import.meta.url).href)
  m.setGroundLoader(async () => flatGround(10))
  m.setSimFactory(async (g, ground, x, y, heading) => new TestDrive(g, ground, { x, y, heading }))
  m.attachGeometry(geometry)
  return { m, s: m.useTestDrive.getState }
}
const run = (m: Store, seconds: number) => { for (let i = 0; i < seconds * 60; i++) m.tick(1 / 60) }

/** What a visitor who has never worked a clutch does: the clutch down, the key, first gear, a little accelerator, and the clutch let go. */
async function firstTry({ m, s }: Awaited<ReturnType<typeof visit>>) {
  s().open()
  await m.whenReady()
  s().hold('clutch', true)
  run(m, 0.6)
  s().selectGear('N')
  if (m.testDrive()!.drivetrain.state !== 'running') s().ignition()
  run(m, 2)
  s().selectGear(1)
  s().setPointer('throttle', 0.15)
  run(m, 0.3)
  const f = m.testDrive()!.frame
  assert.deepEqual([f.engine, f.gear], ['running', 1], 'ready to pull away')
  s().hold('clutch', false)
  run(m, 6)
  return m.testDrive()!.frame
}

test('a first drive: the help is on, a clutch let go does not stall the engine, and the line goes once the car is under way', async () => {
  const v = await visit()
  v.s().open()
  assert.equal(v.s().antiStall, true)
  assert.equal(v.s().firstDrive, true)
  // Looked in and left without driving: still a first drive the next time.
  v.s().close()
  const f = await firstTry(v)
  assert.equal(f.engine, 'running')
  assert.ok(f.speedKmh > 5, `${f.speedKmh.toFixed(1)} km/h`)
  run(v.m, 10)
  assert.equal(v.s().firstDrive, false, 'the line has gone')
  assert.equal(v.s().antiStall, true, 'the help stays for this drive')
  v.s().close()

  // The next one: the driver's own clutch.
  const again = await firstTry(v)
  assert.equal(v.s().antiStall, false)
  assert.equal(v.s().firstDrive, false)
  assert.notEqual(again.engine, 'running', 'let go like that, it stalls')
  v.s().close()
  const next = await visit()
  next.s().open()
  assert.deepEqual([next.s().antiStall, next.s().firstDrive], [false, false])
})

test('switched off on the line, or set in Settings: the choice is kept', async () => {
  kept.clear()
  const v = await visit()
  v.s().open()
  assert.equal(v.s().firstDrive, true)
  v.s().setAntiStall(false)
  assert.deepEqual([v.s().antiStall, v.s().firstDrive], [false, false])
  v.s().close()
  v.s().open()
  assert.deepEqual([v.s().antiStall, v.s().firstDrive], [false, false])
  v.s().setAntiStall(true)
  const next = await visit()
  next.s().open()
  assert.deepEqual([next.s().antiStall, next.s().firstDrive], [true, false])
})

test('a browser that keeps nothing: a first drive once a visit', async () => {
  kept.clear()
  blocked = true
  const v = await visit()
  assert.equal((await firstTry(v)).engine, 'running')
  run(v.m, 10)
  v.s().close()
  v.s().open()
  assert.deepEqual([v.s().antiStall, v.s().firstDrive], [false, false])
  blocked = false
})
