import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// Task 10 phase 3: the sights' steps, plinths and low walls are ground a car climbs (wb/collision.py `climb`, collision_sights.bin).
// Drawn = felt there too: wb/collision.py casts rays onto each sight's own mesh at flat points of its tops (probes.json
// `sight_tops`), and height() must give the same within 1 cm.

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const PROBES = join(EXPORT, 'probes.json')
const probes: { x: number; y: number; z: number; object: string }[] | undefined = existsSync(PROBES)
  ? JSON.parse(readFileSync(PROBES, 'utf8')).sight_tops
  : undefined
const skip = probes ? false : `no sight_tops in ${PROBES}`

test('sight tops: what a car climbs at the sights is what is drawn, within 1 cm', { skip }, (t) => {
  const T = loadTerrainFromDir(EXPORT)
  const worst: Record<string, number> = {}, off: string[] = []
  for (const p of probes!) {
    const e = Math.abs(T.height(p.x, p.y) - p.z)
    worst[p.object] = Math.max(worst[p.object] ?? 0, e)
    if (e > 0.01) off.push(`${p.object} at (${p.x}, ${p.y}): drawn ${p.z}, felt ${T.height(p.x, p.y).toFixed(3)}`)
  }
  for (const k of Object.keys(worst).sort()) t.diagnostic(`${k}: at most ${(1000 * worst[k]).toFixed(1)} mm`)
  assert.ok(probes!.length >= 100, `${probes!.length} probes`)
  assert.ok(Object.keys(worst).length >= 5, 'tops on several sights')
  assert.deepEqual(off, [])
})
