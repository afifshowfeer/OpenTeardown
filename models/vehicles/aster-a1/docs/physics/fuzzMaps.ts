/**
 * One map per kind of failure from a fuzz run's events.json (fuzz.ts writes all kinds on one map, too busy to read):
 * map_fall.png, map_launch.png, map_reset_sea.png, map_reset_righted.png, map_stuck.png next to it, with the land
 * scan's pits ringed in white for comparison.
 *
 *   node --experimental-strip-types models/vehicles/aster-a1/docs/physics/fuzzMaps.ts docs/physics/fuzz/<date> [docs/physics/land/<date>]
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { IslandMap } from './islandMap.ts'

const dir = process.argv[2]
if (!dir) throw new Error('usage: fuzzMaps.ts <fuzz folder> [land scan folder]')
const land = process.argv[3]
const EXPORT = fileURLToPath(new URL('../../world/export', import.meta.url))
type Event = { kind: string; what?: string; x: number; y: number }
const events: Event[] = JSON.parse(readFileSync(join(dir, 'events.json'), 'utf8'))
type Hollow = { x: number; y: number; cells: number; surface: string }
const pits: Hollow[] = land && existsSync(join(land, 'hollows.json'))
  ? (JSON.parse(readFileSync(join(land, 'hollows.json'), 'utf8')) as Hollow[]).filter((h) => h.surface !== 'water')
  : []
const T = loadTerrainFromDir(EXPORT, false)

const maps: [string, (e: Event) => boolean, [number, number, number]][] = [
  ['fall', (e) => e.kind === 'fall', [230, 40, 30]],
  ['launch', (e) => e.kind === 'launch', [255, 140, 0]],
  ['reset_sea', (e) => e.kind === 'reset' && e.what === 'sea', [40, 110, 255]],
  ['reset_righted', (e) => e.kind === 'reset' && e.what === 'righted', [190, 60, 255]],
  ['stuck', (e) => e.kind === 'stuck', [250, 220, 40]],
]
for (const [name, test, colour] of maps) {
  const map = new IslandMap(T)
  for (const p of pits) {
    const r = Math.sqrt(p.cells / Math.PI) + 3
    for (let a = 0; a < 48; a++) map.disc(p.x + r * Math.cos((a / 48) * 2 * Math.PI), p.y + r * Math.sin((a / 48) * 2 * Math.PI), [255, 255, 255], 0.8)
  }
  const mine = events.filter(test)
  map.dots(mine.map((e) => ({ x: e.x, y: e.y, colour, radius: 2.5 })))
  map.save(join(dir, `map_${name}.png`))
  console.log(`map_${name}.png: ${mine.length}`)
}
