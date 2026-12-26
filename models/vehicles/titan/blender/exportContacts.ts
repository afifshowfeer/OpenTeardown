/**
 * Writes src/sim/contactPoints.ts: the points where the chassis meets the ground and solids (TRUCK.md 3.7), sampled from the
 * drawn model so that what is felt is what is drawn (TEST_DRIVE 3.4). Run after the model changes:
 *
 *   node --experimental-strip-types models/vehicles/titan/blender/exportContacts.ts
 *
 * For each part the truck can strike with (the cab, frame, bumper, steps, tanks, engine and gearbox, mudguards, mirrors, the
 * axle housings and tie rods, the walking beams, the ballast), its triangles are sampled on a grid `CHASSIS.sampleSpacing`
 * apart and one point kept in each cell of that size for each way the surface faces (six ways): a shell of points on the
 * drawn surfaces, on the part itself to the float (tests/chassis.test.ts checks every one within 1 cm). Phase 8's outline
 * (outline.json, each part's furthest vertices) is added, so every part's extremes are there too. Parts inside the cab, the
 * gearbox's internals, lamps, links that move with the steering and the springs' leaves (which bend between frame and axle)
 * are left out. Wheels and tyres are not here: the tyres meet the ground by their contact patch (tyrePatch.ts) and solids by
 * rings the chassis puts round each tyre as it steers.
 *
 * Bodies: 'frame' (Frame and the cab, engine and gearbox hung on it), 'axle1' to 'axle4', 'beamL' / 'beamR', and 'ballast' (the
 * full block; the chassis scales it to the setting), 'guards' (left out when they are off). Coordinates in the truck frame at rest; axle points relative to the axle's
 * centre (its wheels' centre line), beam points relative to the trunnion.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readParts, type PartMesh } from '../tests/bench/lib/glb.ts'
import { AXLE_Z, CHASSIS, GEOMETRY, TYRE } from '../src/spec.ts'

const pack = new URL('../', import.meta.url)

/** Parts that strike, by name. */
const STRIKE = /^(CabShell|DoorPanel_[LR]|Mirror_[LR]|LowerGrille|FrontBumper|Steps_[LR]|Rail_[LR]|Crossmembers|RearCrossmember|RearLampBar|FuelTank|FuelTankBrackets|AirTanks|BatteryBox|Silencer|ExhaustPipe|SpareWheel|SpareCarrier|Mudguard_\d[LR]|Trunnion|CoolingPack|EngineBlock|AirCompressor|SteeringPump|GearboxCase|TransferCaseShell|SteeringBox|SpringHangers_\d[LR]|BumpStops|AxleHousing_\d|TieRod_\d|BeamSpring_[LR]|BallastBlock|BallastSubframe|BullBar|SumpGuard|SideRails|Rack)$/

/** The parts the guards switch takes off: their own set of points, on the frame when fitted. */
const GUARDS = /^(BullBar|SumpGuard|SideRails|Rack)$/

export interface ContactPointSet {
  /** Bodies in order, and each body's points: x, y, z each (truck frame; relative to its body's own origin, see above). */
  bodies: string[]
  points: number[][]
  /** For each point, its part's index in `parts`. */
  part: number[][]
  parts: string[]
}

function bodyOf(p: PartMesh): string | null {
  if (!STRIKE.test(p.name)) return null
  if (/^Ballast/.test(p.name)) return 'ballast'
  if (GUARDS.test(p.name)) return 'guards'
  if (p.body === 'Frame' || p.body === 'root') return 'frame'
  const a = /^Axle_(\d)$/.exec(p.body)
  if (a) return `axle${a[1]}`
  const b = /^Beam_([LR])$/.exec(p.body)
  if (b) return `beam${b[1]}`
  return null
}

/** The body's origin in the truck frame at rest: axles at their wheels' centre line, beams at the trunnion. */
function origin(body: string): [number, number, number] {
  const a = /^axle(\d)$/.exec(body)
  if (a) return [0, TYRE.rollingRadius, AXLE_Z[Number(a[1]) - 1]]
  const b = /^beam([LR])$/.exec(body)
  if (b) return [0, CHASSIS.trunnionY, GEOMETRY.bogieZ]
  return [0, 0, 0]
}

const round = (v: number) => Math.round(v * 1e5) / 1e5

export function contactPoints(): ContactPointSet {
  const s = CHASSIS.sampleSpacing
  const parts = readParts(fileURLToPath(new URL('model.glb', pack)))
  const outline = JSON.parse(readFileSync(new URL('outline.json', pack), 'utf8')) as { points: Record<string, { part: string; at: number[] }[]> }
  const bodies = ['frame', 'axle1', 'axle2', 'axle3', 'axle4', 'beamL', 'beamR', 'ballast', 'guards']
  const points: number[][] = bodies.map(() => [])
  const partOf: number[][] = bodies.map(() => [])
  const names: string[] = []
  const seen = bodies.map(() => new Set<string>())
  const add = (body: string, part: string, x: number, y: number, z: number, way: number) => {
    const b = bodies.indexOf(body)
    const key = `${way}|${Math.floor(x / s)},${Math.floor(y / s)},${Math.floor(z / s)}`
    if (seen[b].has(key)) return
    seen[b].add(key)
    let pi = names.indexOf(part)
    if (pi < 0) pi = names.push(part) - 1
    const o = origin(body)
    points[b].push(round(x - o[0]), round(y - o[1]), round(z - o[2]))
    partOf[b].push(pi)
  }
  // Phase 8's outline first: every part's furthest vertices.
  const outlineBody: Record<string, string> = { body: 'frame', guards: 'guards', axle_1: 'axle1', axle_2: 'axle2', axle_3: 'axle3', axle_4: 'axle4', beam_L: 'beamL', beam_R: 'beamR' }
  for (const [group, list] of Object.entries(outline.points)) {
    const body = outlineBody[group]
    if (!body) continue
    for (const p of list) add(body, p.part, p.at[0], p.at[1], p.at[2], 6)
  }
  // Then each striking part's surface, sampled.
  for (const p of parts) {
    const body = bodyOf(p)
    if (!body) continue
    const t = p.triangles
    for (let k = 0; k < t.length; k += 9) {
      const ax = t[k], ay = t[k + 1], az = t[k + 2]
      const ux = t[k + 3] - ax, uy = t[k + 4] - ay, uz = t[k + 5] - az
      const vx = t[k + 6] - ax, vy = t[k + 7] - ay, vz = t[k + 8] - az
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const nl = Math.hypot(nx, ny, nz)
      if (nl < 1e-12) continue
      nx /= nl; ny /= nl; nz /= nl
      // Which of six ways it faces most.
      const m = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz))
      const way = m === Math.abs(ny) ? (ny < 0 ? 0 : 1) : m === Math.abs(nx) ? (nx < 0 ? 2 : 3) : nz < 0 ? 4 : 5
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / s))
      for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
        const a = i / n, b = j / n
        add(body, p.name, ax + a * ux + b * vx, ay + a * uy + b * vy, az + a * uz + b * vz, way)
      }
    }
  }
  return { bodies, points, part: partOf, parts: names }
}

export function contactPointsSource(set: ContactPointSet): string {
  const lines = [
    '/**',
    ' * The chassis\'s contact points, sampled from model.glb\'s drawn parts by blender/exportContacts.ts (do not edit by hand;',
    ' * run it again when the model changes; tests/chassis.test.ts checks this file against it and every point against its part).',
    ' * Truck frame at rest, m; axle points from their axle\'s centre, beam points from the trunnion, the rest from the truck\'s origin.',
    ' */',
    '',
    `export const CONTACT_BODIES = ${JSON.stringify(set.bodies)} as const`,
    '',
    `export const CONTACT_PARTS: readonly string[] = ${JSON.stringify(set.parts)}`,
    '',
    '/** Per body: x, y, z of each point. */',
    'export const CONTACT_POINTS: readonly (readonly number[])[] = [',
    ...set.points.map((p, i) => `  // ${set.bodies[i]}: ${p.length / 3}\n  ${JSON.stringify(p)},`),
    ']',
    '',
    '/** Per body: each point\'s part, an index into CONTACT_PARTS. */',
    'export const CONTACT_PART_OF: readonly (readonly number[])[] = [',
    ...set.part.map((p) => `  ${JSON.stringify(p)},`),
    ']',
    '',
  ]
  return lines.join('\n')
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('blender/exportContacts.ts')) {
  const set = contactPoints()
  writeFileSync(new URL('src/sim/contactPoints.ts', pack), contactPointsSource(set))
  console.log(`wrote src/sim/contactPoints.ts: ${set.bodies.map((b, i) => `${b} ${set.points[i].length / 3}`).join(', ')}`)
}
