/**
 * The fuzz driver (task 10, phase 0; PERF_PHYSICS_REVAMP decision 4): the real simulation on the real island (terrain.ts
 * from world/export, the car from model.glb), driven by a seeded random driver faster than real time, with the watchdog
 * (src/sim/watchdog.ts) looking at every frame. It leaves the roads and roams the open land (at least half the distance:
 * the player falls into pits there), climbs banks, drives at the sights, follows the roads at speed over the crests,
 * drives into the sea, and now and then yanks the wheel, stamps on the brake or pulls the handbrake. Every fall through
 * the ground, launch, NaN and reset the simulation made by itself is reported with its seed and time, and so is every
 * place the car got stuck (a pit it could not climb out of). The first recordings of each kind are saved in docs/bugs/,
 * where tests/bugRecorder.test.ts plays them back exactly.
 *
 *   node --experimental-strip-types models/vehicles/aster-a1/docs/physics/fuzz.ts [--km 2000] [--seed 1] [--workers 14]
 *        [--out <folder>] [--save 3] [--only <seed> [--mode land|road|sight|sea] [--keep]]
 *
 * --only <seed> drives one episode (its seed from the report) and prints what happens: for finding a cause.
 * Writes <out>/summary.json, events.json, map.png (dots: red fall, orange launch, magenta NaN, blue reset, yellow stuck)
 * and report.md. Default out: docs/physics/fuzz/<date>.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { vehicleGeometry, type VehicleGeometry } from '../../src/sim/vehicle.ts'
import { TestDrive } from '../../src/sim/testDrive.ts'
import { AutoDrive, makePath, nearestS, roadPath, type Path } from '../../src/sim/autodrive.ts'
import { Recorder } from '../../src/sim/bugRecorder.ts'
import { Watchdog, type WatchEvent } from '../../src/sim/watchdog.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'

const PACK = fileURLToPath(new URL('../../', import.meta.url))
const EXPORT = process.env.WB_EXPORT ?? join(PACK, 'world/export')
const DT = 1 / 60
const TRACE = !!process.env.FUZZ_TRACE
const TRACE2 = !!process.env.FUZZ_TRACE2

export type Mode = 'land' | 'road' | 'sight' | 'sea'
export interface FuzzEvent extends Omit<WatchEvent, 'kind'> {
  kind: WatchEvent['kind'] | 'stuck' | 'blocked'
  seed: number
  mode: Mode
  /** Seconds into the episode, and whether the car was off the roads then. */
  at: number
  offRoad: boolean
  /** The car's tilt then, degrees. */
  tilt: number
}
interface WorkerResult {
  km: number
  offRoadKm: number
  simSeconds: number
  cpuSeconds: number
  episodes: number
  byMode: Record<Mode, number>
  events: FuzzEvent[]
  recordings: { kind: string; seed: number; json: string }[]
  /** Where the car went, a point every 50 m: for the coverage on the map. */
  trail: number[]
}

/** A small, fast, seeded random number generator (mulberry32). */
export function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let geometryRead: VehicleGeometry | undefined
function geometry(): VehicleGeometry {
  if (geometryRead) return geometryRead
  const buffer = readFileSync(join(PACK, 'model.glb'))
  const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  return (geometryRead = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras))
}

/** A smooth line through the points, a point every metre (Catmull-Rom). */
function smoothPath(xs: number[], ys: number[]): Path {
  const px: number[] = [], py: number[] = []
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = Math.max(0, i - 1), d = Math.min(xs.length - 1, i + 2)
    const n = Math.max(2, Math.ceil(Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i])))
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t
      const f = (p0: number, p1: number, p2: number, p3: number) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
      px.push(f(xs[a], xs[i], xs[i + 1], xs[d]))
      py.push(f(ys[a], ys[i], ys[i + 1], ys[d]))
    }
  }
  px.push(xs[xs.length - 1])
  py.push(ys[ys.length - 1])
  return makePath(px, py)
}

/** Off the roads: past the road lookup's reach, or more than 6 m from a centre line. */
function offRoad(T: Terrain, x: number, y: number) {
  const p = T.nearestRoad(x, y)
  return !p || Math.abs(p.offset) > 6
}

function steepness(T: Terrain, x: number, y: number) {
  const d = 2
  return Math.hypot(T.height(x + d, y) - T.height(x - d, y), T.height(x, y + d) - T.height(x, y - d)) / (2 * d)
}

/** A random place on dry land, gently enough sloped to set a car down, off the roads when `off`. */
function landPlace(T: Terrain, rnd: () => number, off: boolean): [number, number] {
  for (let tries = 0; tries < 400; tries++) {
    const x = -600 + 1200 * rnd(), y = -600 + 1200 * rnd()
    if (T.inSea(x, y) || T.height(x, y) < 0.5) continue
    if (off && !offRoad(T, x, y)) continue
    if (steepness(T, x, y) > 0.25) continue
    return [x, y]
  }
  return [0, -60]
}

/** The sights' places (sights.json, glTF axes to build axes), one a sight. */
function sightPlaces(): [number, number][] {
  const j = JSON.parse(readFileSync(join(EXPORT, 'sights.json'), 'utf8')) as { things: { sight?: string; p: number[] }[] }
  const seen = new Map<string, [number, number]>()
  for (const t of j.things) if (t.sight && !seen.has(t.sight)) seen.set(t.sight, [t.p[0], -t.p[2]])
  return [...seen.values()]
}

/** The coast nearest a place: walking out from the middle along a random bearing until the sea. */
function coastPoint(T: Terrain, rnd: () => number): [number, number] {
  const a = rnd() * 2 * Math.PI
  for (let r = 100; r < 700; r += 5) {
    const x = r * Math.cos(a), y = r * Math.sin(a)
    if (T.inSea(x, y)) return [x, y]
  }
  return [600 * Math.cos(a), 600 * Math.sin(a)]
}

interface Run {
  T: Terrain
  td: TestDrive
  dog: Watchdog
  rec: Recorder
  out: WorkerResult
  saved: Set<string>
  verbose: boolean
  /** Stop the episode here, s (a test playing a fuzz seed up to its event). */
  until?: number
}

/** One episode: a start, a few legs, the chaos in between; ends after `km` or when stuck. */
function episode(run: Run, seed: number, mode: Mode, km: number) {
  const { T, td, dog, out } = run
  const rnd = random(seed)
  const sights = SIGHTS
  // Where to start, and the legs.
  let start: [number, number]
  const legs: { path: Path; kmh: number }[] = []
  if (mode === 'road') {
    const names = T.roads.map((r) => r.name)
    const pick = () => (rnd() < 0.5 ? '-' : '') + names[Math.floor(rnd() * names.length)]
    for (let k = 0; k < 3; k++) {
      const path = roadPath({ roads: T.roads.map((r) => ({ name: r.name, points: Array.from({ length: r.n }, (_, i) => [r.x[i], r.y[i], 0, 0]) })) } as never,
        [pick()], -1 - 1.5 * rnd())
      legs.push({ path, kmh: 30 + 100 * rnd() })
    }
    start = [legs[0].path.x[0], legs[0].path.y[0]]
  } else {
    start = landPlace(T, rnd, mode === 'land')
    let [x, y] = start
    const n = mode === 'land' ? 4 + Math.floor(rnd() * 4) : 1
    for (let k = 0; k < n; k++) {
      const xs = [x], ys = [y]
      let tx: number, ty: number
      if (mode === 'sight') {
        const s = sights[Math.floor(rnd() * sights.length)]
        const a = rnd() * 2 * Math.PI, r = 50 + 60 * rnd()
        // From a little way off, straight at it and through.
        ;[x, y] = [s[0] + r * Math.cos(a), s[1] + r * Math.sin(a)]
        start = [x, y]
        xs[0] = x; ys[0] = y
        tx = s[0] - r * Math.cos(a) * 0.5; ty = s[1] - r * Math.sin(a) * 0.5
      } else if (mode === 'sea') {
        ;[tx, ty] = coastPoint(T, rnd)
        tx *= 1.05; ty *= 1.05
      } else {
        // A wander over the land: two or three bends to somewhere 80 to 350 m away.
        const a = rnd() * 2 * Math.PI, r = 80 + 270 * rnd()
        tx = Math.max(-600, Math.min(600, x + r * Math.cos(a)))
        ty = Math.max(-600, Math.min(600, y + r * Math.sin(a)))
        const bends = 1 + Math.floor(rnd() * 3)
        for (let b = 1; b <= bends; b++) {
          const t = b / (bends + 1)
          xs.push(x + (tx - x) * t + (rnd() - 0.5) * r * 0.4)
          ys.push(y + (ty - y) * t + (rnd() - 0.5) * r * 0.4)
        }
      }
      xs.push(tx); ys.push(ty)
      legs.push({ path: smoothPath(xs, ys), kmh: mode === 'sight' ? 15 + 45 * rnd() : mode === 'sea' ? 35 : 12 + 80 * rnd() })
      x = tx; y = ty
    }
  }
  const p0 = legs[0].path
  const heading = Math.atan2(p0.y[Math.min(5, p0.x.length - 1)] - p0.y[0], p0.x[Math.min(5, p0.x.length - 1)] - p0.x[0])
  td.reset(start[0], start[1], heading)
  const auto = new AutoDrive(td, legs[0].path, { speedKmh: legs[0].kmh })
  const a = auto as unknown as { path: Path; s: number }
  let t = 0
  let driven = 0
  let chaos = 0
  let blocked = 0
  let stalled = 0
  let rescued = false
  const trailAt = { d: 0 }
  // The last 15 s of places, a point a second, for telling when it is stuck.
  const back: number[] = []
  for (let leg = 0; leg < legs.length; leg++) {
    if (leg > 0) {
      a.path = legs[leg].path
      a.s = nearestS(a.path, td.frame.position[0], td.frame.position[1], 0)
      auto.options.speedKmh = legs[leg].kmh
    }
    const limit = 60 + (3.6 * legs[leg].path.length) / Math.max(10, legs[leg].kmh) * 3
    const t0 = t
    while (auto.s < a.path.length - 3 && t - t0 < limit) {
      // Now and then the driver does something sudden for a moment.
      if (chaos <= 0 && rnd() < DT / 6) {
        const what = rnd()
        auto.override = what < 0.35 ? { steer: rnd() < 0.5 ? 1 : -1 } : what < 0.6 ? { brake: 1 } : what < 0.8 ? { handbrake: 1 } : { throttle: 1 }
        chaos = 0.3 + 1.2 * rnd()
      }
      if (chaos > 0 && (chaos -= DT) <= 0) { auto.override = {}; td.inputs.handbrake = 0 }
      // A stall while pulling away: the scripted driver only restarts from its driving phase; a player turns the key.
      if (td.frame.engine === 'off' && !td.vehicle.isRighting) stalled += DT
      else stalled = 0
      if (stalled > 1.5) { auto.phase = 'off'; auto.override = {}; td.inputs.handbrake = 0; chaos = 0; stalled = 0 }
      auto.step(DT)
      t += DT
      const f = td.frame
      const d = Math.abs(f.speed) * DT
      driven += d
      out.km += d / 1000
      const off = offRoad(T, f.position[0], f.position[1])
      if (off) out.offRoadKm += d / 1000
      trailAt.d += d
      if (trailAt.d > 50) { trailAt.d = 0; out.trail.push(Math.round(f.position[0]), Math.round(f.position[1])) }
      if (dog.check()) {
        for (const e of dog.events.splice(0)) {
          const ev: FuzzEvent = { ...e, seed, mode, at: Math.round(t * 100) / 100, offRoad: off, tilt: Math.round((td.vehicle.tilt * 180) / Math.PI) }
          out.events.push(ev)
          if (run.verbose) console.log(JSON.stringify(ev))
          // Back from the sea: the game then takes the car to the nearest road (the store's recover); the episode ends here.
          // So it does after the car is set on its wheels on ground too steep to stand on (the store's `standable`): before
          // (phase 1), the fuzz went on, and counted the car tipping over again on the same slope, 12 times at (-370, 296).
          if (e.kind === 'reset' && e.what === 'sea') rescued = true
          if (e.kind === 'reset' && e.what === 'righted' && !standable(T, f.position[0], f.position[1])) rescued = true
          const key = `${e.kind}:${e.kind === 'reset' ? e.what : ''}`
          if (!run.saved.has(key)) {
            run.saved.add(key)
            // The recording runs a little past the event, so its playback shows it whole.
            out.recordings.push({ kind: `fuzz-${e.kind}${e.kind === 'reset' ? '-' + e.what : ''}`, seed, json: '' })
            ;(out.recordings[out.recordings.length - 1] as { pending?: number }).pending = t + 1
          }
        }
      }
      for (const r of out.recordings) {
        const p = r as { pending?: number }
        if (p.pending !== undefined && t >= p.pending) {
          r.json = JSON.stringify(run.rec.take(r.kind, { ground: 'island', seed, mode, event: out.events.find((e) => e.seed === seed && `fuzz-${e.kind}${e.kind === 'reset' ? '-' + e.what : ''}` === r.kind) as never }))
          delete p.pending
        }
      }
      if (TRACE2 && t < 2.5) { const v = td.vehicle; console.log(`${t.toFixed(2)} E ${dog.energy().toFixed(0)} pz ${v.pos[2].toFixed(3)} v ${[...v.vel].map((x) => x.toFixed(2))} w ${[...v.omega].map((x) => x.toFixed(2))} wheels ${[...v.wheelSpeed].map((x) => x.toFixed(1))} eng ${td.drivetrain.engine.toFixed(0)} loads ${[...f.load].map((x) => x.toFixed(0))} under ${f.underbody.reduce((a, b) => a + b, 0).toFixed(0)} righting ${v.isRighting}`) }
      if (TRACE && Math.abs(t % 5) < DT * 0.99) console.log(`${t.toFixed(0)} s leg ${leg} s ${auto.s.toFixed(0)}/${a.path.length.toFixed(0)} off ${auto.offPath.toFixed(1)} ${auto.phase} ${f.engine} g${f.gear} ${f.rpm.toFixed(0)} rpm ${f.speedKmh.toFixed(1)} km/h target ${auto.target.toFixed(0)} thr ${f.pedals.throttle.toFixed(2)} clutch ${f.pedals.clutch.toFixed(2)} brk ${f.pedals.brake.toFixed(2)} hb ${f.pedals.handbrake.toFixed(2)} (${f.position[0].toFixed(0)}, ${f.position[1].toFixed(0)}) solid ${f.solidForce.toFixed(0)}`)
      if (rescued) return driven
      // Blocked: stopped against a solid (a tree, a wall) for 4 s. Not a bug: the driver gives up and starts elsewhere.
      if (Math.abs(f.speed) < 0.3 && f.solidForce > 0) blocked += DT
      else if (Math.abs(f.speed) > 1) blocked = 0
      if (blocked > 4) {
        out.events.push({ kind: 'blocked', time: td.time, x: f.position[0], y: f.position[1], z: f.position[2], value: f.solidForce, what: 'against a solid',
          speedKmh: f.speedKmh, seed, mode, at: t, offRoad: off, tilt: Math.round((td.vehicle.tilt * 180) / Math.PI) })
        return driven
      }
      // Stuck: trying to go, but within 4 m of where it was 15 s ago.
      if (Math.abs(t % 1) < DT * 0.99) {
        back.push(f.position[0], f.position[1])
        if (back.length > 32) back.splice(0, 2)
        if (back.length === 32 && Math.hypot(f.position[0] - back[0], f.position[1] - back[1]) < 4) {
          const ev: FuzzEvent = { kind: 'stuck', time: td.time, x: f.position[0], y: f.position[1], z: f.position[2], value: steepness(T, f.position[0], f.position[1]),
            what: `tilt ${Math.round((td.vehicle.tilt * 180) / Math.PI)}°, ${f.engine}, gear ${f.gear}`, speedKmh: f.speedKmh, seed, mode, at: t, offRoad: off, tilt: Math.round((td.vehicle.tilt * 180) / Math.PI) }
          out.events.push(ev)
          if (run.verbose) console.log(JSON.stringify(ev))
          return driven
        }
      }
      if (driven / 1000 > km) return driven
      if (run.until !== undefined && t > run.until) return driven
      if (Math.abs(f.position[0]) > 640 || Math.abs(f.position[1]) > 640) return driven
    }
  }
  return driven
}

let SIGHTS: [number, number][] = []

/** Ground the game sets a car down on after righting it (testDriveStore's `standable`, RESET_STEEPEST 0.35 over ±2 m). */
function standable(T: Terrain, x: number, y: number) {
  if (T.inSea(x, y) || T.surface(x, y).peak <= 0) return false
  const gx = (T.height(x + 2, y) - T.height(x - 2, y)) / 4, gy = (T.height(x, y + 2) - T.height(x, y - 2)) / 4
  return Math.hypot(gx, gy) <= 0.35
}

/**
 * One fuzz episode, played again from its seed and mode (as `--only`) up to `until` seconds: the watchdog's events and the
 * safety net's count. For tests made from the fuzz's own findings (task 10 phase 1).
 */
export function playEpisode(seed: number, mode: Mode, until: number) {
  const T = loadTerrainFromDir(EXPORT)
  SIGHTS = sightPlaces()
  const td = new TestDrive(geometry(), T, { x: 0, y: -60, heading: 0 })
  const run: Run = {
    T, td, dog: new Watchdog(td), rec: new Recorder(td), saved: new Set(), verbose: false, until,
    out: { km: 0, offRoadKm: 0, simSeconds: 0, cpuSeconds: 0, episodes: 0, byMode: { land: 0, road: 0, sight: 0, sea: 0 }, events: [], recordings: [], trail: [] },
  }
  episode(run, seed, mode, 1.5 + 3 * random(seed ^ 0x51ed270b)())
  return { events: run.out.events, rescues: run.td.vehicle.rescues, time: run.td.time }
}

function work(data: { seed: number; km: number; save: number; verbose: boolean; only?: number; mode?: Mode }): WorkerResult {
  const T = loadTerrainFromDir(EXPORT)
  SIGHTS = sightPlaces()
  const td = new TestDrive(geometry(), T, { x: 0, y: -60, heading: 0 })
  const run: Run = {
    T, td, dog: new Watchdog(td), rec: new Recorder(td), saved: new Set(), verbose: data.verbose,
    out: { km: 0, offRoadKm: 0, simSeconds: 0, cpuSeconds: 0, episodes: 0, byMode: { land: 0, road: 0, sight: 0, sea: 0 }, events: [], recordings: [], trail: [] },
  }
  const cpu0 = process.cpuUsage()
  let simSeconds = 0
  for (let n = 0; data.only !== undefined ? n < 1 : run.out.km < data.km; n++) {
    const seed = data.only ?? (data.seed * 100003 + n) >>> 0
    // Land most of the time, and more when the off-road share falls behind half.
    const r = random(seed ^ 0x9e3779b9)()
    const behind = run.out.offRoadKm < 0.55 * run.out.km
    const mode: Mode = data.mode ?? (r < (behind ? 0.75 : 0.5) ? 'land' : r < 0.85 ? 'road' : r < 0.96 ? 'sight' : 'sea')
    if (data.only !== undefined) console.log(`seed ${seed}: ${mode}`)
    // Each episode a fresh car, and all of it from its own seed, so `--only <seed>` drives it again exactly (task 10 phase 1:
    // before, the car, its engine and gear came on from the episode before, and the length from the worker's own draw).
    if (n > 0) {
      simSeconds += run.td.time
      run.td = new TestDrive(geometry(), T, { x: 0, y: -60, heading: 0 })
      run.dog = new Watchdog(run.td)
      run.rec = new Recorder(run.td)
    }
    episode(run, seed, mode, 1.5 + 3 * random(seed ^ 0x51ed270b)())
    run.out.episodes++
    run.out.byMode[mode]++
    if (run.saved.size > data.save * 8) run.saved.clear()
  }
  const cpu = process.cpuUsage(cpu0)
  run.out.cpuSeconds = (cpu.user + cpu.system) / 1e6
  run.out.simSeconds = simSeconds + run.td.time
  run.out.recordings = run.out.recordings.filter((r) => r.json)
  return run.out
}

if (!isMainThread) {
  parentPort!.postMessage(work(workerData))
} else if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  const args = process.argv.slice(2)
  const opt = (name: string, or: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
  const km = Number(opt('--km', '2000'))
  const seed = Number(opt('--seed', '1'))
  const workers = Number(opt('--workers', String(Math.max(1, availableParallelism() - 2))))
  const save = Number(opt('--save', '3'))
  const only = args.includes('--only') ? Number(opt('--only', '0')) : undefined
  const stamp = new Date().toISOString().slice(0, 10)
  const outDir = opt('--out', join(PACK, 'docs/physics/fuzz', stamp))
  const t0 = Date.now()
  if (only !== undefined) {
    const r = work({ seed, km: 0, save, verbose: true, only, mode: opt('--mode', '') as Mode || undefined })
    console.log(`${r.km.toFixed(2)} km, ${r.events.length} events`)
    if (args.includes('--keep')) {
      // Keep this episode's recordings (to save a fresh copy of one the report names).
      const bugs = join(PACK, 'docs/bugs')
      mkdirSync(bugs, { recursive: true })
      for (const rec of r.recordings) writeFileSync(join(bugs, `${stamp}-${rec.kind}-${rec.seed}.json`), rec.json)
      console.log(`kept ${r.recordings.length} recordings in ${bugs}`)
    }
    process.exit(0)
  }
  console.log(`fuzz: ${km} km over ${workers} workers, seed ${seed}`)
  const results = await Promise.all(Array.from({ length: workers }, (_, w) => new Promise<WorkerResult>((done, fail) => {
    // The workers get this process's own flags too (an --import used to look inside the physics, for instance).
    const execArgv = [...new Set(['--experimental-strip-types', '--no-warnings', ...process.execArgv])]
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { seed: seed * 1000 + w, km: km / workers, save, verbose: false }, execArgv })
    worker.on('message', done)
    worker.on('error', fail)
  })))
  const all = results.flatMap((r) => r.events)
  const sum = (f: (r: WorkerResult) => number) => results.reduce((a, r) => a + f(r), 0)
  const count = (k: string, off?: boolean) => all.filter((e) => e.kind === k && (off === undefined || e.offRoad === off)).length
  const summary = {
    date: new Date().toISOString(),
    seed, workers, kmAsked: km,
    km: Math.round(sum((r) => r.km) * 10) / 10,
    offRoadKm: Math.round(sum((r) => r.offRoadKm) * 10) / 10,
    simHours: Math.round((sum((r) => r.simSeconds) / 3600) * 100) / 100,
    cpuMinutes: Math.round(sum((r) => r.cpuSeconds) / 6) / 10,
    wallMinutes: Math.round((Date.now() - t0) / 6000) / 10,
    episodes: sum((r) => r.episodes),
    byMode: Object.fromEntries((['land', 'road', 'sight', 'sea'] as Mode[]).map((m) => [m, sum((r) => r.byMode[m])])),
    counts: {
      fall: count('fall'), launch: count('launch'), nan: count('nan'),
      resetSea: all.filter((e) => e.kind === 'reset' && e.what === 'sea').length,
      resetSeaNotAimed: all.filter((e) => e.kind === 'reset' && e.what === 'sea' && e.mode !== 'sea').length,
      resetRighted: all.filter((e) => e.kind === 'reset' && e.what === 'righted').length,
      resetNet: all.filter((e) => e.kind === 'reset' && e.what === 'net').length,
      stuck: count('stuck'),
      blocked: count('blocked'),
    },
    offRoad: { fall: count('fall', true), launch: count('launch', true), nan: count('nan', true), stuck: count('stuck', true) },
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(outDir, 'events.json'), JSON.stringify(all))
  // Recordings: the first `save` of each kind into docs/bugs/.
  const bugs = join(PACK, 'docs/bugs')
  mkdirSync(bugs, { recursive: true })
  const per = new Map<string, number>()
  for (const r of results.flatMap((x) => x.recordings)) {
    const n = per.get(r.kind) ?? 0
    if (n >= save) continue
    per.set(r.kind, n + 1)
    writeFileSync(join(bugs, `${stamp}-${r.kind}-${r.seed}.json`), r.json)
  }
  // The map.
  const { IslandMap } = await import('./islandMap.ts')
  const T = loadTerrainFromDir(EXPORT, false)
  const map = new IslandMap(T)
  for (const r of results) for (let i = 0; i < r.trail.length; i += 2) map.tint(r.trail[i], r.trail[i + 1], [40, 90, 200], 0.35)
  const COLOURS: Record<string, [number, number, number]> = { fall: [230, 30, 30], launch: [255, 140, 0], nan: [220, 0, 220], reset: [40, 110, 255], stuck: [250, 220, 0] }
  map.dots(all.filter((e) => e.kind !== 'blocked' && (e.kind !== 'reset' || e.what !== 'sea' || e.mode !== 'sea')).map((e) => ({ x: e.x, y: e.y, colour: COLOURS[e.kind] })))
  map.save(join(outDir, 'map.png'))
  // The report.
  const top = (k: string) => all.filter((e) => e.kind === k).slice(0, 12).map((e) =>
    `| ${e.seed} | ${e.mode} | ${e.at.toFixed(1)} | (${e.x.toFixed(0)}, ${e.y.toFixed(0)}) | ${e.offRoad ? 'off' : 'on'} | ${e.speedKmh.toFixed(0)} | ${e.value.toFixed(2)} | ${e.what} |`).join('\n')
  const md = [`# Fuzz ${summary.date.slice(0, 16)}`, '', '```', JSON.stringify(summary, null, 2), '```', '',
    ...['fall', 'launch', 'nan', 'reset', 'stuck'].map((k) => `## ${k} (${count(k)})\n\n| seed | mode | s | where | road | km/h | value | what |\n|---|---|---|---|---|---|---|---|\n${top(k)}\n`)].join('\n')
  writeFileSync(join(outDir, 'report.md'), md)
  console.log(JSON.stringify(summary, null, 2))
  console.log(`written to ${outDir}`)
}
