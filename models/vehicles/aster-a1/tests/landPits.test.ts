/**
 * Task 10, phase 1: every pit on the open land has a way out a car can climb. Phase 0's pit and land scan
 * (docs/physics/landScan.ts) found 76 places a car could drive into but not out of (ten largest below, their floors); the
 * world build now raises each hollow's floor just enough for a slope no steeper than 0.2 to lead out (`way_out`,
 * world/wb/terrain.py). From each floor, moving as the scan does (downhill always, uphill no steeper than 0.6 × the
 * surface's grip), a road or the sea must be reached; and the scan over the whole island finds no pit (the last was a 1 m
 * hollow at the foot of the rock bank inside the switchbacks' hairpin, nearer the road than the open land begins: a second
 * pass of `way_out` for the banks, 0.4, out to the shoulder). A car driven off the hairpin into that bank can still end up
 * nosed into the rock with a front wheel hanging, which the open differential then spins: a crash, for Reset, as against
 * a wall; filling the foot of the bank did not change it (PERF_PHYSICS_REVAMP section 7, phase 1 findings).
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { closedHollows, scanGrid } from '../docs/physics/landScan.ts'

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = !existsSync(`${EXPORT}/height.bin`) && 'no world export'

const PITS: [number, number, string][] = [
  [-428, 427, 'north-west cliffs, 233 cells'], [-235, 511, 'north rock, 165'], [-156, 102, 'rock, 157'], [-441, 323, 'west rock, 89'],
  [-480, 223, 'west grass, 88'], [-74, 113, 'rock, 67'], [73, 518, 'north forest, 67'], [-193, 127, 'rock, 64'],
  [-461, 357, 'west grass, 39'], [-368, 81, 'rock, 24'], [-187, 451, 'the bank beside the switchbacks\' hairpin, 1 cell on rock'],
]
const CLIMB = 0.6
const REACH = 200

test('phase 1: the pit and land scan finds no pit anywhere on the island (only the shore, where the sea takes the car back)', { skip }, (t) => {
  const T = loadTerrainFromDir(EXPORT)
  const { origin, n } = scanGrid(T)
  const { pits, shore, traps, reachable } = closedHollows(T, origin, n, CLIMB)
  t.diagnostic(`pits ${pits.length}; shore hollows ${shore.length}; ${traps} trap cells of ${reachable} reachable`)
  assert.deepEqual(pits.map((h) => `(${h.x}, ${h.y}) ${h.cells} cells on ${h.surface}, ${h.depth} m deep`), [])
})

test('phase 1: from the floor of each of phase 0\'s largest pits a car can climb out to a road or the sea', { skip }, () => {
  const T = loadTerrainFromDir(EXPORT)
  const stuck: string[] = []
  for (const [x0, y0, what] of PITS) {
    const n = 2 * REACH + 1
    const felt = new Float32Array(n * n).fill(Number.NaN)
    const grip = new Float32Array(n * n)
    const at = (k: number) => {
      if (Number.isNaN(felt[k])) {
        const x = x0 - REACH + (k % n), y = y0 - REACH + Math.floor(k / n)
        felt[k] = T.height(x, y)
        grip[k] = T.surface(x, y).peak
      }
      return felt[k]
    }
    const seen = new Uint8Array(n * n)
    const queue = new Int32Array(n * n)
    let head = 0, tail = 0, out = false
    const start = REACH * n + REACH
    seen[start] = 1
    queue[tail++] = start
    while (head < tail && !out) {
      const k = queue[head++]
      const gx = k % n, gy = (k / n) | 0
      const x = x0 - REACH + gx, y = y0 - REACH + gy
      const road = T.nearestRoad(x, y)
      if (T.inSea(x, y) || (road && Math.abs(road.offset) < 4)) { out = true; break }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = gx + dx, ny = gy + dy
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
        const m = ny * n + nx
        if (seen[m]) continue
        const rise = (at(m) - at(k)) / (dx && dy ? Math.SQRT2 : 1)
        if (rise <= CLIMB * Math.min(grip[k], grip[m])) { seen[m] = 1; queue[tail++] = m }
      }
    }
    if (!out) stuck.push(`(${x0}, ${y0}) ${what}: ${tail} cells reachable, no way out`)
  }
  assert.deepEqual(stuck, [])
})
