// The truck's contact points are held against the solids round it in bundles (chassis.ts `reaching`): a bundle that cannot reach
// a solid takes all its points with it. It may leave out nothing a point is in, however the truck stands and whatever its axles
// do; and beside the switchbacks, where a hundred posts and stones are within reach of its middle, little may be left to do (each
// of its 2,985 points against each solid took longer than the step lasts, and the game fell to 5 pictures a second).

import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { ASPHALT, hull, type Ground, type Solid } from '@openteardown/drive/world/ground.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { Chassis } from '../src/sim/chassis.ts'

/** What the test looks at inside the chassis. */
interface Inside {
  near: Solid[]
  nearStep: Uint8Array
  nearBox: Float64Array
  nearWall: Float64Array
  nearFirst: Int32Array
  nearOf: Int32Array
  bundleOf: Uint16Array
  wp: Float64Array
  lookUpSolids(ground: Ground): void
  solidsBy(): Solid[]
  reaching(): boolean
  prepareAxles(): void
  placePoint(k: number): void
  placeRing(i: number, j: number): void
}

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

const rnd = random(5)
const about = (r: number) => (rnd() * 2 - 1) * r

/** Solids of every kind round (0, 0), most of them small, some under the truck and some taller than it. */
function someSolids(count: number): Solid[] {
  const out: Solid[] = []
  for (let i = 0; i < count; i++) {
    const x = about(7), y = about(7), z0 = about(2), high = 0.1 + 4 * rnd() * rnd(), wide = 0.05 + 1.5 * rnd() * rnd()
    const kind = i % 5
    if (kind === 0) out.push({ shape: 'cylinder', x, y, radius: wide, z0, z1: z0 + high })
    else if (kind === 1) out.push({ shape: 'box', centre: [x, y, z0], size: [wide, 2 * wide, high], yaw: about(3) })
    else if (kind === 2) out.push({ shape: 'ellipsoid', centre: [x, y, z0], radii: [wide, wide / 2, high / 2], yaw: about(3) })
    else if (kind === 3) out.push(hull([[x - wide, y], [x, y - wide / 2], [x + wide, y + wide]], z0, z0 + high))
    else out.push({ shape: 'wall', points: [[x, y, z0], [x + about(3), y + about(3), z0], [x + about(6), y + about(6), z0]], height: high, thickness: 0.2 })
  }
  return out
}

test('no bundle leaves out a solid that one of its points is in', () => {
  const ch = new Chassis({ ballast: 2 })
  const inside = ch as unknown as Inside
  let held = 0
  for (let n = 0; n < 80; n++) {
    const solids = someSolids(40)
    const ground: Ground = { height: () => -1.5, surface: () => ASPHALT, inSea: () => false, solidsNear: () => solids }
    ch.pose(about(3), about(n % 2 ? 0.3 : 1.5), about(n % 3 ? 0.3 : 3))
    for (let i = 0; i < 3; i++) ch.pos[i] = about(1)
    for (let a = 0; a < 4; a++) { ch.heave[a] = about(0.35); ch.roll[a] = about(0.3) }
    ch.twist[0] = about(0.2)
    ch.steer(1, about(1))
    inside.lookUpSolids(ground)
    ch.contact(ground)
    inside.prepareAxles()
    const near = inside.solidsBy()
    if (!inside.reaching()) continue
    const lists = Array.from({ length: inside.nearFirst.length - 1 }, (_, b) => new Set(inside.nearOf.subarray(inside.nearFirst[b], inside.nearFirst[b + 1])))
    const rings = inside.bundleOf.length - ch.nPoints
    assert.equal(rings, 128)
    for (let k = 0; k < inside.bundleOf.length; k++) {
      const ring = k - ch.nPoints
      if (ring >= 0) inside.placeRing(ring >> 4, ring & 15)
      else inside.placePoint(k)
      const [x, y, z] = inside.wp
      for (let s = 0; s < near.length; s++) {
        const o = 4 * s
        if (inside.nearBox[o + 2] === Infinity) {
          if (x < inside.nearWall[o] || y < inside.nearWall[o + 1] || x > inside.nearWall[o + 2] || y > inside.nearWall[o + 3]) continue
        } else if (Math.hypot(x - inside.nearBox[o], y - inside.nearBox[o + 1]) > inside.nearBox[o + 2] || z > inside.nearBox[o + 3]) continue
        const list = lists[inside.bundleOf[k]]
        if (ring >= 0 && inside.nearStep[s]) assert.ok(!list.has(s), 'a tyre climbs a step: its ring does not meet it')
        else {
          assert.ok(list.has(s), `pose ${n}: point ${k} is within the ${near[s].shape} ${s}, which its bundle left out`)
          held++
        }
      }
    }
  }
  assert.ok(held > 20000, `points within solids were looked at (${held})`)
})

test('beside the switchbacks few points are left to hold against a solid', () => {
  const T = loadTerrainFromDir(fileURLToPath(new URL('../../aster-a1/world/export', import.meta.url)))
  const ch = new Chassis()
  const inside = ch as unknown as Inside
  // On the road and beside it, where the shipped physics took 30 to 54 ms for a picture's 17 steps.
  const places = [[-189, 483], [-191, 483], [-232, 480], [-237, 483]].flatMap(([x, y]) => [0, 0.8, 1.6, 2.4].map((heading) => [x, y, heading]))
  const road = T.road('switchbacks')!
  for (let i = 20; i < road.n - 20; i += 15) places.push([road.x[i], road.y[i], Math.atan2(road.y[i + 1] - road.y[i], road.x[i + 1] - road.x[i])])
  let before = 0, left = 0, most = 0
  for (const [x, y, heading] of places) {
    ch.reset(T, x, y, heading)
    inside.lookUpSolids(T)
    ch.contact(T)
    before = Math.max(before, inside.solidsBy().length * inside.bundleOf.length)
    let pairs = 0
    if (inside.reaching()) for (const b of inside.bundleOf) pairs += inside.nearFirst[b + 1] - inside.nearFirst[b]
    most = Math.max(most, pairs)
    left += pairs / places.length
  }
  assert.ok(before > 150000, `many solids stand there (${before} pairs of a point and a solid without bundles)`)
  assert.ok(left < 1000 && most < 10000, `few pairs are left: ${left.toFixed(0)} on average, ${most} at most`)
})
