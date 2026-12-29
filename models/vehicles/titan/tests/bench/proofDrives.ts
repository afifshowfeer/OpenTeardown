/**
 * Phase 12's drives (TRUCK.md phase 12 step 2): every road of the island end to end, the switchbacks both ways, the hill
 * climb laden, the forest trail's mud in 8x8 (the island has no ford: the wettest ground there is) and the rock crawl's easy
 * line, at one assist level, driven by the pilot (lib/pilot.ts) and at Ultra Realistic by the pilot with the good driver's hands
 * (lib/realHand.ts). Every 150 m the truck's whole state is kept, so the test drive can put it back and picture it on the
 * island (docs/proof/pictures.mjs).
 *
 *   node --experimental-strip-types models/vehicles/titan/tests/bench/proofDrives.ts --level ultra|helped|automatic --out <dir>
 *
 * Writes <dir>/drives-<level>.json (figures and states) and prints a table.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Assist } from '../../src/sim/assists.ts'
import type { Truck } from '../../src/sim/truck.ts'
import { crawlLines, truckLine } from './chassisBench.ts'
import { TERRAIN_DIR, driveLine, island, roadLine, type DriveOptions } from './islandDrives.ts'
import { makeLine, type Line, type Pilot } from './lib/pilot.ts'
import { RealHand } from './lib/realHand.ts'

const KMH: Record<string, number> = { mountain: 40, track: 20, road: 50, lane: 25, street: 30, straight: 90 }

interface Job {
  name: string
  road?: string
  line: Line
  half: number
  o: DriveOptions
}

export function jobs(level: number): Job[] {
  const T = island()
  const out: Job[] = []
  for (const r of T.roads) {
    let half = Infinity
    for (let k = 0; k < r.n; k++) half = Math.min(half, r.h[k])
    const kmh = KMH[r.kind] ?? 30
    const length = r.s[r.n - 1]
    const o: DriveOptions = { kmh, level, seconds: 60 + length / ((kmh / 3.6) * 0.2) }
    // The car's rock garden line: in 8x8 with the rear locks, at a crawl (the truck does not fit it as drawn: phase 6).
    if (r.name === 'rock_garden') Object.assign(o, { kmh: 5, frontDrive: 1, locks: 2, startGear: 1, topGear: 4, lateral: 0.6, seconds: 300 })
    // The forest trail in 8x8: its mud holes and puddles stand in for the ford the island does not have.
    if (r.name === 'forest_trail') Object.assign(o, { frontDrive: 1 })
    out.push({ name: r.name, road: r.name, line: roadLine(T, r.name), half, o })
    if (r.name === 'switchbacks') out.push({ name: 'switchbacks, back', road: r.name, line: roadLine(T, r.name, 0, Infinity, true), half, o: { ...o } })
    if (r.name === 'hill_climb') out.push({ name: 'hill climb, laden', road: r.name, line: roadLine(T, r.name), half, o: { ...o, ballast: 1, seconds: 600 } })
  }
  // The rock crawl's easy line as phase 6 fitted it to the truck (Automatic has no hold in L: Helped and Ultra Realistic only).
  if (level !== Assist.automatic) {
    const line = makeLine(truckLine(T, crawlLines(TERRAIN_DIR).easy).line)
    out.push({ name: 'rock crawl, easy line', line, half: Infinity, o: { kmh: 4, level, frontDrive: 1, locks: 2, startGear: 1, topGear: 2, lateral: 0.6, seconds: 300 } })
  }
  return out
}

export interface Shot { s: number, x: number, y: number, kmh: number, gear: number, state: number[] }

export function run(level: number) {
  const T = island()
  const rows = []
  for (const j of jobs(level)) {
    let hand: RealHand | null = null
    const o: DriveOptions = { ...j.o }
    if (level === Assist.ultra) o.makeHand = (t: Truck, p: Pilot) => (hand = new RealHand(t, p, { topGear: o.topGear, startGear: o.startGear }))
    const shots: Shot[] = []
    const t0 = Date.now()
    const r = driveLine(T, j.name, j.line, o, (t, s) => {
      shots.push({ s, x: t.chassis.pos[0], y: t.chassis.pos[1], kmh: t.speedKmh, gear: t.gearbox.gear, state: Array.from(t.snapshot()) })
    })
    const h = hand as RealHand | null
    rows.push({
      name: j.name, done: r.done, seconds: r.seconds, metres: r.metres, length: j.line.length, kmhMean: r.kmhMean, kmhMost: r.kmhMost,
      offMost: r.offMost, tiltMost: r.tiltMost, deepest: r.deepest, rescues: r.rescues, stalls: r.stalls, sea: r.sea, rightings: r.rightings,
      liftedMost: r.liftedMost, wheelMost: r.wheelMost, cornerMost: r.cornerMost, half: j.half, gears: r.gears,
      shifts: h?.shifts ?? 0, knocks: h?.knocks ?? 0, refusals: h?.refusals ?? 0, stuck: h?.stuck ?? 0, cpu: (Date.now() - t0) / 1000, shots,
    })
    const x = rows[rows.length - 1]
    console.log([x.name.padEnd(22), x.done ? 'done' : 'NOT DONE', `${x.metres.toFixed(0)}/${x.length.toFixed(0)} m`, `${x.seconds.toFixed(0)} s`,
      `${x.kmhMean.toFixed(1)}/${x.kmhMost.toFixed(1)} km/h`, `off ${x.offMost.toFixed(2)}`, `tilt ${x.tiltMost.toFixed(1)}`,
      `walls ${x.wheelMost.toFixed(2)} corners ${x.cornerMost.toFixed(2)} / ${Number.isFinite(x.half) ? x.half.toFixed(2) : '-'}`,
      `stall ${x.stalls} rescue ${x.rescues} sea ${x.sea} right ${x.rightings}`,
      level === Assist.ultra ? `shifts ${x.shifts} knocks ${x.knocks} refused ${x.refusals} stuck ${x.stuck}` : '', `cpu ${x.cpu.toFixed(0)} s`].join('  '))
  }
  return rows
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('proofDrives.ts')) {
  const args = process.argv.slice(2)
  const opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
  const name = opt('--level', 'automatic')
  const level = { ultra: Assist.ultra, helped: Assist.helped, automatic: Assist.automatic }[name as 'ultra']
  const out = opt('--out', '.')
  mkdirSync(out, { recursive: true })
  const rows = run(level)
  writeFileSync(join(out, `drives-${name}.json`), JSON.stringify({ level: name, rows }))
}
