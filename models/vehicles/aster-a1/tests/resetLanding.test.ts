/**
 * Task 10, phase 1, step 5: Reset and back-from-the-sea set the car down on its wheels, wherever on the island it was.
 * The store itself on the real island (world/export): the car is put at a place (open land, a pit, a bank, a beach, a
 * road), Reset is pressed (`recover`: here on a road or made ground, else to the nearest road), and for three seconds it
 * must stand: upright, all four tyres loaded, at rest, on ground (not under it), and the simulation must not right it,
 * rescue it or take it from the sea. Then the same from the sea: driven off the beach at 45 km/h, the simulation brings
 * it back, the store takes it to the nearest road, and it stands there the same way.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { Watchdog } from '../src/sim/watchdog.ts'
import { attachGeometry, setGroundLoader, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = !existsSync(`${EXPORT}/height.bin`) && 'no world export'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** A small seeded random number generator (mulberry32), so the places are the same every run. */
function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DT = 1 / 60

test('reset: from anywhere on the island and back from the sea, the car stands on its wheels', { skip, timeout: 600_000 }, async (t) => {
  const T = loadTerrainFromDir(EXPORT)
  setGroundLoader(async () => T)
  attachGeometry(geometry)
  const store = useTestDrive.getState()
  store.open()
  const sim = await whenReady()
  assert.ok(sim)

  const bad: string[] = []
  const worst = { tilt: 0, load: Infinity, under: -Infinity }
  /** Three seconds after a reset: watches every frame. */
  function stands(what: string) {
    const dog = new Watchdog(sim!)
    let worstUp = 1, minLoad = Infinity, under = 0
    const events = new Set<string>()
    for (let i = 0; i < 180; i++) {
      const f = tick(DT)!
      dog.check()
      for (const e of f.events) if (e.kind === 'righted' || e.kind === 'rescue' || e.kind === 'sea') events.add(e.kind)
      const R = sim!.vehicle.R
      worstUp = Math.min(worstUp, R[7])
      if (i > 60) for (let k = 0; k < 4; k++) minLoad = Math.min(minLoad, f.load[k])
      under = Math.max(under, T.height(f.position[0], f.position[1]) - sim!.vehicle.pos[2])
    }
    worst.tilt = Math.max(worst.tilt, (Math.acos(Math.min(1, worstUp)) * 180) / Math.PI)
    worst.load = Math.min(worst.load, minLoad)
    worst.under = Math.max(worst.under, under)
    const f = sim!.frame
    const p = `(${f.position[0].toFixed(0)}, ${f.position[1].toFixed(0)})`
    const wrong: string[] = []
    if (worstUp < Math.cos((35 * Math.PI) / 180)) wrong.push(`tilted ${((Math.acos(worstUp) * 180) / Math.PI).toFixed(0)} deg`)
    if (!(minLoad > 500)) wrong.push(`a tyre at ${minLoad.toFixed(0)} N`)
    if (Math.abs(f.speed) > 0.3) wrong.push(`still moving ${f.speed.toFixed(2)} m/s`)
    if (under > 0.2) wrong.push(`${under.toFixed(2)} m under the ground`)
    if (T.inSea(f.position[0], f.position[1])) wrong.push('in the sea')
    if (events.size) wrong.push([...events].join(', '))
    for (const e of dog.events) wrong.push(`${e.kind} ${e.what}`)
    if (wrong.length) bad.push(`${what} -> ${p}: ${wrong.join('; ')}`)
  }

  // Reset from 160 places: random over the island (the open land, its hollows and banks, the roads, the beaches).
  const rnd = random(5150)
  let places = 0, toRoad = 0
  while (places < 160) {
    const x = -580 + 1160 * rnd(), y = -580 + 1160 * rnd(), heading = 2 * Math.PI * rnd()
    if (T.inSea(x, y)) continue
    places++
    sim.reset(x, y, heading)
    sim.setSpeed(8 * rnd())
    tick(DT)
    store.recover()
    const f = sim.frame
    if (Math.hypot(f.position[0] - x, f.position[1] - y) > 3) toRoad++
    stands(`reset at (${x.toFixed(0)}, ${y.toFixed(0)})`)
  }

  // And 60 on the roads themselves, anywhere across them (Reset keeps the spot, 1 m inside the edges, facing along).
  const roads = (T as unknown as { roads: { name: string; n: number; x: Float64Array; y: Float64Array }[] }).roads
  let onRoads = 0
  while (onRoads < 60) {
    const r = roads[Math.floor(rnd() * roads.length)]
    const i = Math.floor(rnd() * (r.n - 1))
    const dx = r.x[i + 1] - r.x[i], dy = r.y[i + 1] - r.y[i], l = Math.hypot(dx, dy) || 1
    const o = (rnd() * 2 - 1) * 4
    const x = r.x[i] - (dy / l) * o, y = r.y[i] + (dx / l) * o
    if (T.inSea(x, y)) continue
    onRoads++
    sim.reset(x, y, 2 * Math.PI * rnd())
    sim.setSpeed(8 * rnd())
    tick(DT)
    store.recover()
    stands(`reset on ${r.name} at (${x.toFixed(0)}, ${y.toFixed(0)})`)
  }

  // Back from the sea: off the beach at 24 places round the coast, aimed out to sea at 45 km/h, engine off.
  let reached = 0
  for (let k = 0; k < 24; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / 24
    const c = Math.cos(a), s = Math.sin(a)
    let r = 100
    while (r < 900 && !T.inSea(r * c, r * s)) r += 2
    if (r >= 900) continue
    const start = r - 30
    sim.reset(start * c, start * s, a)
    tick(DT)
    sim.setSpeed(12.5)
    let back = false
    for (let i = 0; i < 600 && !back; i++) back = tick(DT)!.events.some((e) => e.kind === 'sea')
    if (!back) continue
    reached++
    stands(`back from the sea at (${(r * c).toFixed(0)}, ${(r * s).toFixed(0)})`)
  }

  t.diagnostic(`reset from ${places} places (${toRoad} taken to a road) and ${onRoads} on roads; back from the sea at ${reached} of 24 beaches`)
  t.diagnostic(`worst: tilt ${worst.tilt.toFixed(1)} deg, lightest tyre ${worst.load.toFixed(0)} N, deepest ${(worst.under * 100).toFixed(1)} cm below the ground's height at the car's middle`)
  for (const b of bad.slice(0, 20)) t.diagnostic(b)
  assert.ok(reached >= 12, `the sea reached from only ${reached} beaches`)
  assert.deepEqual(bad, [])
})
