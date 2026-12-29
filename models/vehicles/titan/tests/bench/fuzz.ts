/**
 * The truck's fuzz driver (phase 7): the whole truck (src/sim/truck.ts) on the real island, driven by a seeded random driver
 * (the pilot, lib/pilot.ts, and chaos) faster than real time, with the truck's watchdog (src/sim/watchdog.ts) looking at
 * every body step. A copy of task 10's (models/vehicles/aster-a1/docs/physics/fuzz.ts), for the truck: **shared at the join
 * (TRUCK.md phase 5)**. Its modes and rules are the car's: it roams the open land (at least half the distance), follows the
 * roads, drives at the sights and into the sea; each episode picks Helped or Automatic, empty or laden, the front drive and
 * a lock position, and now and then the driver yanks the wheel, stamps on the brake, pulls the hand valve, floors it, forces
 * a gear, flips the range switch or the splitter, moves the locks or the front drive, or works the stalk. Every fall, launch,
 * NaN, contact rescue and reset the simulation made by itself is reported with its seed and time, and every place it got
 * stuck. The drives are deterministic: `--only <seed>` plays one episode again from its seed.
 *
 *   node --experimental-strip-types models/vehicles/titan/tests/bench/fuzz.ts [--km 2000] [--seed 1] [--workers 14] [--minutes 8]
 *        [--out <folder>] [--only <seed> [--mode land|road|sight|sea]]
 *
 * Writes <out>/summary.json, events.json and report.md. Default out: docs/fuzz/<date>. Not the car's: no recordings (the
 * truck's bug recorder comes with its test drive, phase 9) and no map (the car's island map is not among the borrowed entry
 * points); Real and Ultra Realistic are left out (the pilot needs the assist's clutch).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { Assist } from '../../src/sim/assists.ts'
import { BODY_STEP } from '../../src/sim/contracts.ts'
import { selection, slotTarget } from '../../src/sim/shifter.ts'
import { Truck } from '../../src/sim/truck.ts'
import { Watchdog, type WatchEvent } from '../../src/sim/watchdog.ts'
import { makeLine, Pilot, type Line } from './lib/pilot.ts'

const PACK = fileURLToPath(new URL('../../', import.meta.url))
const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../../../aster-a1/world/export', import.meta.url))
const H = BODY_STEP
const TRACE = !!process.env.FUZZ_TRACE
const LOG = !!process.env.FUZZ_LOG

type Mode = 'land' | 'road' | 'sight' | 'sea'
export interface FuzzEvent extends Omit<WatchEvent, 'kind'> {
  kind: WatchEvent['kind'] | 'stuck' | 'blocked'
  seed: number
  mode: Mode
  /** Seconds into the episode; off the roads then; the tilt, degrees; the setup (level, ballast, front drive, locks). */
  at: number
  offRoad: boolean
  tilt: number
  setup: string
}
interface WorkerResult {
  km: number
  offRoadKm: number
  simSeconds: number
  cpuSeconds: number
  episodes: number
  byMode: Record<Mode, number>
  chaos: Record<string, number>
  events: FuzzEvent[]
}

/** A small, fast, seeded random number generator (mulberry32), as the car's. */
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

/** A smooth line through the points, a point every metre (Catmull-Rom), as the car's. */
function smoothLine(xs: number[], ys: number[]): Line {
  const pts: number[][] = []
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = Math.max(0, i - 1), d = Math.min(xs.length - 1, i + 2)
    const n = Math.max(2, Math.ceil(Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i])))
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t
      const f = (p0: number, p1: number, p2: number, p3: number) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
      pts.push([f(xs[a], xs[i], xs[i + 1], xs[d]), f(ys[a], ys[i], ys[i + 1], ys[d])])
    }
  }
  pts.push([xs[xs.length - 1], ys[ys.length - 1]])
  return makeLine(pts)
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

/** A random place on dry land, gently enough sloped to set the truck down, off the roads when `off`. */
function landPlace(T: Terrain, rnd: () => number, off: boolean): [number, number] {
  for (let tries = 0; tries < 400; tries++) {
    const x = -600 + 1200 * rnd(), y = -600 + 1200 * rnd()
    if (T.inSea(x, y) || T.height(x, y) < 0.5) continue
    if (off && !offRoad(T, x, y)) continue
    if (steepness(T, x, y) > 0.2) continue
    // Clear of solids (the truck is 8.6 m long: the car's placement did not need this).
    if (T.solidsNear(x, y, 6).length > 0) continue
    return [x, y]
  }
  return [0, -60]
}

/** The sights' places (sights.json, glTF axes to world axes), one a sight. */
function sightPlaces(): [number, number][] {
  const j = JSON.parse(readFileSync(join(EXPORT, 'sights.json'), 'utf8')) as { things: { sight?: string; p: number[] }[] }
  const seen = new Map<string, [number, number]>()
  for (const t of j.things) if (t.sight && !seen.has(t.sight)) seen.set(t.sight, [t.p[0], -t.p[2]])
  return [...seen.values()]
}

/** The coast along a random bearing from the middle. */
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
  /** The episode's own truck: a new one each time, so that `--only <seed>` replays it whatever ran before (air, wear, heat). */
  truck: Truck | null
  out: WorkerResult
  verbose: boolean
  /** Wall-clock deadline (Date.now(), ms): the run stops there however far it has come (`--minutes`). */
  until: number
}

let SIGHTS: [number, number][] = []

/** One episode: a start, a few legs, the chaos in between; ends after `km`, at the sea, or when stuck. */
function episode(run: Run, seed: number, mode: Mode, km: number) {
  const { T, out } = run
  const rnd = random(seed)
  // The setup: level, load, front drive, locks.
  const level = rnd() < 0.5 ? Assist.helped : Assist.automatic
  const ballast = rnd() < 0.6 ? 0 : rnd() < 0.5 ? 1 : 2
  let frontDrive = rnd() < 0.5 ? 1 : 0
  let locks = rnd() < 0.5 ? 0 : Math.floor(rnd() * 4)
  const setup = `${level === Assist.helped ? 'Helped' : 'Automatic'}, ballast ${ballast}, ${frontDrive ? '8x8' : '8x4'}, locks ${locks}`
  // Where to start, and the legs.
  let start: [number, number]
  const legs: { line: Line; kmh: number }[] = []
  if (mode === 'road') {
    for (let k = 0; k < 3; k++) {
      const r = T.roads[Math.floor(rnd() * T.roads.length)]
      const pts = Array.from({ length: r.n }, (_, i) => [r.x[i], r.y[i]])
      if (rnd() < 0.5) pts.reverse()
      legs.push({ line: makeLine(pts), kmh: 25 + 65 * rnd() })
    }
    start = [legs[0].line.x[0], legs[0].line.y[0]]
  } else {
    start = landPlace(T, rnd, mode === 'land')
    let [x, y] = start
    const n = mode === 'land' ? 4 + Math.floor(rnd() * 4) : 1
    for (let k = 0; k < n; k++) {
      const xs = [x], ys = [y]
      let tx: number, ty: number
      if (mode === 'sight') {
        const s = SIGHTS[Math.floor(rnd() * SIGHTS.length)]
        let a = rnd() * 2 * Math.PI, r = 50 + 60 * rnd()
        // From a little way off, on clear dry land (the truck is long: a few tries round the sight).
        for (let tries = 0; tries < 24; tries++) {
          const px = s[0] + r * Math.cos(a), py = s[1] + r * Math.sin(a)
          if (!T.inSea(px, py) && T.solidsNear(px, py, 6).length === 0 && steepness(T, px, py) < 0.25) break
          a += 0.7; r = 50 + 60 * rnd()
        }
        ;[x, y] = [s[0] + r * Math.cos(a), s[1] + r * Math.sin(a)]
        start = [x, y]
        xs[0] = x; ys[0] = y
        tx = s[0] - r * Math.cos(a) * 0.5; ty = s[1] - r * Math.sin(a) * 0.5
      } else if (mode === 'sea') {
        ;[tx, ty] = coastPoint(T, rnd)
        tx *= 1.05; ty *= 1.05
      } else {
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
      legs.push({ line: smoothLine(xs, ys), kmh: mode === 'sight' ? 10 + 30 * rnd() : mode === 'sea' ? 30 : 8 + 50 * rnd() })
      x = tx; y = ty
    }
  }
  const L0 = legs[0].line
  const j = Math.min(5, L0.x.length - 1)
  const heading = Math.atan2(L0.y[j] - L0.y[0], L0.x[j] - L0.x[0])
  const truck = run.truck = new Truck({ ballast })
  // Set down only where it fits, by the truck's own rule (the sea return's and the righting's): a start half on a bank pushed
  // the truck out of the ground (a launch at 0.13 s, phase 7). Nowhere near: the episode is skipped.
  const spot = [0, 0]
  if (!truck.placeNear(T, start[0], start[1], heading, spot)) return 0
  truck.reset(T, spot[0], spot[1], heading, { assist: level, frontDrive })
  const c = truck.controls
  const dog = new Watchdog(truck)
  const pilot = new Pilot(truck, L0, { kmh: legs[0].kmh, startGear: 0, topGear: 18 })
  let t = 0, driven = 0, chaos = 0, chaosKind = '', blocked = 0, leg = 0, stepK = 0, spin = 0, lift = 0, backing = 0, backSteer = 0, backs = 0
  let force: Partial<Record<string, number>> = {}
  const back: number[] = []
  const event = (e: Omit<FuzzEvent, 'seed' | 'mode' | 'at' | 'offRoad' | 'tilt' | 'setup'>, off: boolean) => {
    const ev: FuzzEvent = { ...e, seed, mode, at: Math.round(t * 100) / 100, offRoad: off, tilt: Math.round((truck.chassis.tilt * 180) / Math.PI), setup }
    out.events.push(ev)
    if (run.verbose) console.log(JSON.stringify(ev))
  }
  for (; leg < legs.length; leg++) {
    if (leg > 0) {
      pilot.setLine(legs[leg].line)
      pilot.o.kmh = legs[leg].kmh
    }
    let limit = 60 + ((3.6 * legs[leg].line.length) / Math.max(8, legs[leg].kmh)) * 3
    let t0 = t
    while (!pilot.done && t - t0 < limit) {
      pilot.drive(H)
      if (backing > 0) {
        // Backing away from what blocked it: reverse, a little accelerator, the wheel over; then a new way on.
        backing -= H
        c.throttle = 0.4; c.brake = 0; c.parkBrake = 0; c.steer = backSteer
        if (level === Assist.helped) {
          const sel = selection(-1), slot = slotTarget(sel.main)
          c.leverX = slot.x; c.leverY = slot.y; c.leverForce = 1; c.range = sel.range; c.split = sel.split
        } else { c.leverX = -1; c.leverY = 1; c.leverForce = 0 }
        chaos = 0; force = {}
        if (backing <= 0) {
          const ch = truck.chassis
          const a = ch.heading + Math.sign(backSteer) * (Math.PI / 2) + (rnd() - 0.5) * (Math.PI / 2), r = 60 + 190 * rnd()
          const x = ch.pos[0], y = ch.pos[1]
          const tx = Math.max(-600, Math.min(600, x + r * Math.cos(a))), ty = Math.max(-600, Math.min(600, y + r * Math.sin(a)))
          legs[leg] = { line: smoothLine([x, (x + tx) / 2 + (rnd() - 0.5) * r * 0.3, tx], [y, (y + ty) / 2 + (rnd() - 0.5) * r * 0.3, ty]), kmh: legs[leg].kmh }
          pilot.setLine(legs[leg].line)
          t0 = t
          limit = 60 + ((3.6 * legs[leg].line.length) / Math.max(8, legs[leg].kmh)) * 3
          back.length = 0
          c.leverForce = 0
        }
      }
      // Wheels spinning and the truck hardly moving: the driver puts the front drive in, then the locks one by one.
      if ((stepK & 15) === 0) {
        let most = 0
        for (let i = 0; i < 8; i++) most = Math.max(most, Math.abs(truck.chassis.wheelSpeed[i]))
        if (Math.abs(truck.speed) < 2 && most * 0.58 > Math.abs(truck.speed) + 2) spin += 16 * H
        else spin = 0
        if (spin > 1.5) {
          spin = 0
          // Off the accelerator a moment (the collars wait for the wheels to turn together).
          lift = 1.2
          if (!frontDrive) frontDrive = 1
          else if (locks < 3) locks++
          out.chaos['driver: drive and locks'] = (out.chaos['driver: drive and locks'] ?? 0) + 1
        }
      }
      c.frontDrive = frontDrive
      c.locks = locks
      if (lift > 0) { lift -= H; c.throttle = 0; c.brake = Math.max(c.brake, 0.3) }
      // Now and then the driver does something sudden, held for a moment.
      if (backing <= 0 && chaos <= 0 && rnd() < H / 6) {
        const what = rnd()
        force = {}
        if (what < 0.2) { force.steer = rnd() < 0.5 ? 1 : -1; chaosKind = 'steer' }
        else if (what < 0.35) { force.brake = 1; chaosKind = 'brake' }
        else if (what < 0.45) { force.parkBrake = 1; chaosKind = 'hand valve' }
        else if (what < 0.55) { force.throttle = 1; chaosKind = 'floor it' }
        else if (what < 0.67) {
          // A gear forced: Helped, the hand on a random gear's slot (range and split with it); Automatic, + or −, or L held.
          if (level === Assist.helped) {
            const g = 1 + Math.floor(rnd() * 18)
            const sel = selection(g), slot = slotTarget(sel.main)
            force.leverX = slot.x; force.leverY = slot.y; force.leverForce = 1; force.range = sel.range; force.split = sel.split
          } else if (rnd() < 0.7) force.autoShift = rnd() < 0.5 ? 1 : -1
          else { force.leverX = -1; force.leverY = -1 }
          chaosKind = 'gear'
        } else if (what < 0.75) { force.range = 1 - c.range; chaosKind = 'range' }
        else if (what < 0.83) { force.split = 1 - c.split; chaosKind = 'split' }
        else if (what < 0.9) { locks = Math.floor(rnd() * 4); chaosKind = 'locks' }
        else if (what < 0.95) { frontDrive = 1 - frontDrive; chaosKind = 'front drive' }
        else { force.engineBrake = Math.floor(rnd() * 4); chaosKind = 'stalk' }
        out.chaos[chaosKind] = (out.chaos[chaosKind] ?? 0) + 1
        chaos = 0.3 + 1.7 * rnd()
      }
      if (chaos > 0) {
        for (const k in force) (c as unknown as Record<string, number>)[k] = force[k]!
        if ((chaos -= H) <= 0) force = {}
      }
      truck.step(T)
      t += H
      stepK++
      const ch = truck.chassis
      const d = Math.abs(truck.speed) * H
      driven += d
      out.km += d / 1000
      const off = (stepK & 63) === 0 ? offRoad(T, ch.pos[0], ch.pos[1]) : false
      if ((stepK & 63) === 0 && off) out.offRoadKm += (64 * d) / 1000
      if (dog.check(T)) for (const e of dog.events.splice(0)) event(e, offRoad(T, ch.pos[0], ch.pos[1]))
      // FUZZ_TRACE=1 with --only <seed>: where the replayed episode is every half second.
      if (TRACE && stepK % 500 === 0) console.log(`${t.toFixed(1)} s leg ${leg} ${pilot.s.toFixed(0)}/${pilot.line.length.toFixed(0)} m off ${pilot.off.toFixed(1)} gear ${truck.gearbox.gear} ${truck.rpm.toFixed(0)} rpm ${truck.speedKmh.toFixed(1)} km/h at (${ch.pos[0].toFixed(0)}, ${ch.pos[1].toFixed(0)}) tilt ${((ch.tilt * 180) / Math.PI).toFixed(0)}° ${chaos > 0 ? chaosKind : ''}`)
      // Back from the sea (the game then takes it to the nearest road) or set upright (the driver starts elsewhere, rather
      // than drive at the same bank again): the episode ends here.
      for (const e of truck.events) if (e.kind === 'sea' || e.kind === 'righted') return driven
      // Blocked: stopped with a solid at the body (within 5 m of its middle) for 4 s (not a bug: the driver gives up and starts
      // elsewhere). The chassis does not report its solid contacts, so this is by place, as near as the car's rule.
      if (Math.abs(truck.speed) < 0.3 && (stepK & 63) === 0) {
        if (T.solidsNear(ch.pos[0], ch.pos[1], 5).length > 0) blocked += 64 * H
      } else if (Math.abs(truck.speed) > 1) blocked = 0
      if (blocked > 3 && backing <= 0) {
        blocked = 0
        if (backs++ < 6) {
          backing = 4
          backSteer = (rnd() < 0.5 ? -1 : 1) * (0.5 + 0.5 * rnd())
          out.chaos['driver: backs away'] = (out.chaos['driver: backs away'] ?? 0) + 1
        } else {
          event({ kind: 'blocked', time: truck.time, x: ch.pos[0], y: ch.pos[1], z: ch.pos[2], value: 0, what: 'against solids, six times', speedKmh: truck.speedKmh }, offRoad(T, ch.pos[0], ch.pos[1]))
          return driven
        }
      }
      // Stuck: trying to go, but within 4 m of where it was 15 s ago.
      if (stepK % 1000 === 0 && backing <= 0) {
        back.push(ch.pos[0], ch.pos[1])
        if (back.length > 32) back.splice(0, 2)
        if (back.length === 32 && Math.hypot(ch.pos[0] - back[0], ch.pos[1] - back[1]) < 4) {
          event({ kind: 'stuck', time: truck.time, x: ch.pos[0], y: ch.pos[1], z: ch.pos[2], value: steepness(T, ch.pos[0], ch.pos[1]),
            what: `tilt ${Math.round((ch.tilt * 180) / Math.PI)}°, ${truck.engine.running ? 'running' : 'stalled'}, gear ${truck.gearbox.gear}`, speedKmh: truck.speedKmh }, offRoad(T, ch.pos[0], ch.pos[1]))
          return driven
        }
      }
      if (driven / 1000 > km) return driven
      if ((stepK & 1023) === 0 && Date.now() > run.until) return driven
      if (Math.abs(ch.pos[0]) > 640 || Math.abs(ch.pos[1]) > 640) return driven
    }
  }
  return driven
}

function work(data: { seed: number; km: number; verbose: boolean; only?: number; mode?: Mode; until?: number }): WorkerResult {
  const T = loadTerrainFromDir(EXPORT)
  SIGHTS = sightPlaces()
  const run: Run = {
    T, truck: null, verbose: data.verbose, until: data.until ?? Infinity,
    out: { km: 0, offRoadKm: 0, simSeconds: 0, cpuSeconds: 0, episodes: 0, byMode: { land: 0, road: 0, sight: 0, sea: 0 }, chaos: {}, events: [] },
  }
  const cpu0 = process.threadCpuUsage()
  const rnd = random(data.seed)
  for (let n = 0; data.only !== undefined ? n < 1 : run.out.km < data.km && Date.now() < run.until; n++) {
    const seed = data.only ?? (data.seed * 100003 + n) >>> 0
    // Land most of the time, and more when the off-road share falls behind half (the car's rule).
    const r = random(seed ^ 0x9e3779b9)()
    const behind = run.out.offRoadKm < 0.55 * run.out.km
    const mode: Mode = data.mode ?? (r < (behind ? 0.75 : 0.5) ? 'land' : r < 0.85 ? 'road' : r < 0.96 ? 'sight' : 'sea')
    if (data.only !== undefined) console.log(`seed ${seed}: ${mode}`)
    const e0 = process.threadCpuUsage()
    const driven = episode(run, seed, mode, 1.5 + 3 * rnd())
    const sim = (run.truck as Truck | null)?.time ?? 0
    run.out.simSeconds += sim
    // FUZZ_LOG=1: one line per episode on stderr (where the time goes).
    if (LOG) {
      const e = process.threadCpuUsage(e0)
      console.error(`episode ${seed} ${mode}: ${(driven / 1000).toFixed(2)} km, ${sim.toFixed(0)} s simulated, ${((e.user + e.system) / 1e6).toFixed(1)} s CPU, ${run.out.events.at(-1)?.seed === seed ? run.out.events.at(-1)!.kind : 'ran out'}`)
    }
    run.out.episodes++
    run.out.byMode[mode]++
  }
  const cpu = process.threadCpuUsage(cpu0)
  run.out.cpuSeconds = (cpu.user + cpu.system) / 1e6
  return run.out
}

if (!isMainThread) {
  parentPort!.postMessage(work(workerData))
} else {
  const args = process.argv.slice(2)
  const opt = (name: string, or: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
  const km = Number(opt('--km', '2000'))
  const seed = Number(opt('--seed', '1'))
  const workers = Number(opt('--workers', String(Math.max(1, availableParallelism() - 2))))
  // --minutes: stop there, wall clock, however far the run has come (the summary says how far).
  const minutes = Number(opt('--minutes', 'Infinity'))
  const until = Date.now() + minutes * 60000
  const only = args.includes('--only') ? Number(opt('--only', '0')) : undefined
  const stamp = new Date().toISOString().slice(0, 10)
  const outDir = opt('--out', join(PACK, 'docs/fuzz', stamp))
  const t0 = Date.now()
  if (only !== undefined) {
    const r = work({ seed, km: 0, verbose: true, only, mode: (opt('--mode', '') as Mode) || undefined })
    console.log(`${r.km.toFixed(2)} km, ${r.events.length} events, ${(r.simSeconds).toFixed(0)} s simulated, ${r.cpuSeconds.toFixed(1)} s CPU`)
    process.exit(0)
  }
  console.log(`truck fuzz: ${km} km over ${workers} workers, seed ${seed}`)
  const results = await Promise.all(Array.from({ length: workers }, (_, w) => new Promise<WorkerResult>((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { seed: seed * 1000 + w, km: km / workers, verbose: false, until }, execArgv: ['--experimental-strip-types', '--no-warnings'] })
    worker.on('message', done)
    worker.on('error', fail)
  })))
  const all = results.flatMap((r) => r.events)
  const sum = (f: (r: WorkerResult) => number) => results.reduce((a, r) => a + f(r), 0)
  const count = (k: string, off?: boolean) => all.filter((e) => e.kind === k && (off === undefined || e.offRoad === off)).length
  const chaos: Record<string, number> = {}
  for (const r of results) for (const k in r.chaos) chaos[k] = (chaos[k] ?? 0) + r.chaos[k]
  const summary = {
    date: new Date().toISOString(),
    seed, workers, kmAsked: km, minutesAsked: minutes,
    km: Math.round(sum((r) => r.km) * 10) / 10,
    offRoadKm: Math.round(sum((r) => r.offRoadKm) * 10) / 10,
    simHours: Math.round((sum((r) => r.simSeconds) / 3600) * 100) / 100,
    cpuMinutes: Math.round(sum((r) => r.cpuSeconds) / 6) / 10,
    wallMinutes: Math.round((Date.now() - t0) / 6000) / 10,
    episodes: sum((r) => r.episodes),
    byMode: Object.fromEntries((['land', 'road', 'sight', 'sea'] as Mode[]).map((m) => [m, sum((r) => r.byMode[m])])),
    chaos,
    counts: {
      fall: count('fall'), launch: count('launch'), nan: count('nan'), rescue: count('rescue'), solid: count('solid'),
      resetSea: all.filter((e) => e.kind === 'reset' && e.what === 'sea').length,
      resetSeaNotAimed: all.filter((e) => e.kind === 'reset' && e.what === 'sea' && e.mode !== 'sea').length,
      resetRighted: all.filter((e) => e.kind === 'reset' && e.what === 'righted').length,
      stuck: count('stuck'),
      blocked: count('blocked'),
    },
    offRoad: { fall: count('fall', true), launch: count('launch', true), nan: count('nan', true), stuck: count('stuck', true) },
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(outDir, 'events.json'), JSON.stringify(all))
  const top = (k: string) => all.filter((e) => e.kind === k).slice(0, 12).map((e) =>
    `| ${e.seed} | ${e.mode} | ${e.at.toFixed(1)} | (${e.x.toFixed(0)}, ${e.y.toFixed(0)}) | ${e.offRoad ? 'off' : 'on'} | ${e.speedKmh.toFixed(0)} | ${e.value.toFixed(2)} | ${e.what} | ${e.setup} |`).join('\n')
  const md = [`# Truck fuzz ${summary.date.slice(0, 16)}`, '', '```', JSON.stringify(summary, null, 2), '```', '',
    ...['fall', 'launch', 'nan', 'rescue', 'solid', 'reset', 'stuck', 'blocked'].map((k) => `## ${k} (${count(k)})\n\n| seed | mode | s | where | road | km/h | value | what | setup |\n|---|---|---|---|---|---|---|---|---|\n${top(k)}\n`)].join('\n')
  writeFileSync(join(outDir, 'report.md'), md)
  console.log(JSON.stringify(summary, null, 2))
  console.log(`written to ${outDir}`)
}
