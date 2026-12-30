/**
 * What a body step of the truck costs, where: drives it along the island's roads (the pilot) and over open slopes (accelerator
 * held), and times every picture's worth of steps (17 at 60 a second). Each drive is played `--again` times from the same start
 * (it is deterministic) and the least time of each group is kept, so what else the computer does hardly counts. Also adds up
 * where the truck went (`sum`), to show that a change made for speed changed nothing.
 *
 *   node --experimental-strip-types models/vehicles/titan/tests/bench/stepCost.ts [--roads a,b] [--slopes n] [--seconds 12]
 *        [--kmh 35] [--again 3] [--at x,y,heading[,seconds]]
 */

import { fileURLToPath } from 'node:url'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { Assist } from '../../src/sim/assists.ts'
import { BODY_STEP } from '../../src/sim/contracts.ts'
import { Truck } from '../../src/sim/truck.ts'
import { makeLine, Pilot } from './lib/pilot.ts'

const arg = (name: string, or: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : or
}
const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../../../aster-a1/world/export', import.meta.url))
const T = loadTerrainFromDir(EXPORT)
const SECONDS = Number(arg('seconds', '12')), KMH = Number(arg('kmh', '35')), AGAIN = Number(arg('again', '3'))
/** The fuzz driver's random numbers (mulberry32); its file cannot be imported here, it starts a run. */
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

/** Steps in a picture at 60 a second. */
const GROUP = 17

interface Drive { name: string; x: number; y: number; heading: number; seconds: number; line?: number[][] }

function play(d: Drive) {
  const groups = Math.floor(d.seconds / BODY_STEP / GROUP)
  const least = new Float64Array(groups).fill(Infinity)
  const where: string[] = new Array(groups)
  let sum = 0, km = 0, top = 0, solids = 0, touching = 0, tilt = 0
  for (let again = 0; again < AGAIN; again++) {
    const truck = new Truck({ ballast: 0 })
    const spot = [0, 0]
    if (!truck.placeNear(T, d.x, d.y, d.heading, spot)) return null
    truck.reset(T, spot[0], spot[1], d.heading, { assist: Assist.automatic, frontDrive: 1 })
    const pilot = d.line ? new Pilot(truck, makeLine(d.line), { kmh: KMH, startGear: 0, topGear: 18 }) : null
    const c = truck.controls
    c.locks = 3
    km = 0; sum = 0; solids = 0; touching = 0; tilt = 0
    for (let g = 0; g < groups; g++) {
      const from = performance.now()
      for (let k = 0; k < GROUP; k++) {
        if (pilot) pilot.drive(BODY_STEP)
        else { c.leverX = -1; c.leverY = 1; c.throttle = 1; c.brake = 0; c.parkBrake = 0; c.steer = 0; c.frontDrive = 1 }
        truck.step(T)
      }
      const took = performance.now() - from
      if (took < least[g]) least[g] = took
      const ch = truck.chassis
      km += (Math.abs(truck.speed) * GROUP * BODY_STEP) / 1000
      top = Math.max(top, truck.speedKmh)
      sum = (sum * 31 + ch.pos[0] * 1e3 + ch.pos[1] * 7e3 + ch.pos[2] * 13e3 + ch.omega[1] * 1e5) % 1e9
      if (ch.solidForce > 0) solids++
      if (ch.bodyForce[0] + ch.bodyForce[1] + ch.bodyForce[2] > 0) touching++
      tilt = Math.max(tilt, ch.tilt)
      where[g] = `${ch.pos[0].toFixed(0)},${ch.pos[1].toFixed(0)},${ch.heading.toFixed(2)} ${truck.speedKmh.toFixed(0)} km/h tilt ${((ch.tilt * 180) / Math.PI).toFixed(0)}`
    }
  }
  const sorted = Array.from(least).sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  let worst = 0
  for (let g = 0; g < groups; g++) if (least[g] > least[worst]) worst = g
  return { mean: sorted.reduce((a, b) => a + b, 0) / groups, median: at(0.5), p95: at(0.95), most: least[worst], where: where[worst], km, top, solids: solids / groups, touching: touching / groups, tilt: (tilt * 180) / Math.PI, sum }
}

const drives: Drive[] = []
const place = arg('at', '')
if (place) {
  const [x, y, heading, seconds = SECONDS] = place.split(',').map(Number)
  drives.push({ name: place, x, y, heading, seconds })
} else {
  const names = arg('roads', '')
  for (const r of T.roads) {
    if (names === 'none' || (names && !names.split(',').includes(r.name))) continue
    // From a third of the way along, so a long road's quiet start is not all there is.
    const from = Math.floor(r.n / 3)
    const line = Array.from({ length: r.n - from }, (_, i) => [r.x[from + i], r.y[from + i]])
    if (line.length < 20) continue
    drives.push({ name: r.name, x: line[0][0], y: line[0][1], heading: Math.atan2(line[5][1] - line[0][1], line[5][0] - line[0][0]), seconds: SECONDS, line })
  }
  // Open slopes: places as steep as 0.2 to 0.5, facing up them.
  const rnd = random(12)
  for (let n = 0; n < Number(arg('slopes', '12'));) {
    const x = -600 + 1200 * rnd(), y = -600 + 1200 * rnd()
    if (T.inSea(x, y) || T.height(x, y) < 5) continue
    const gx = (T.height(x + 4, y) - T.height(x - 4, y)) / 8, gy = (T.height(x, y + 4) - T.height(x, y - 4)) / 8
    const g = Math.hypot(gx, gy)
    if (g < 0.2 || g > 0.5) continue
    drives.push({ name: `slope ${(g * 100).toFixed(0)} %`, x, y, heading: Math.atan2(gy, gx) + (rnd() - 0.5) * 1.6, seconds: SECONDS })
    n++
  }
}
console.log('ms for 17 steps (a picture at 60 a second)')
console.log('drive                  mean  median   95 %   most | at the most                              | m    solid touch tilt  sum')
for (const d of drives) {
  const r = play(d)
  if (!r) { console.log(`${d.name.padEnd(20)} no room for the truck`); continue }
  console.log(`${d.name.padEnd(20)} ${r.mean.toFixed(2).padStart(6)} ${r.median.toFixed(2).padStart(6)} ${r.p95.toFixed(2).padStart(6)} ${r.most.toFixed(2).padStart(6)} | ${r.where.padEnd(40)} | ${(r.km * 1000).toFixed(0).padStart(4)} ${(100 * r.solids).toFixed(0).padStart(4)}% ${(100 * r.touching).toFixed(0).padStart(4)}% ${r.tilt.toFixed(0).padStart(3)}  ${r.sum.toFixed(3)}`)
}
