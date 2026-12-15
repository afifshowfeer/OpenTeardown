/** Node only: loads the world export from a folder (tests, tools). The browser uses terrain.ts's loadTerrain. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { createTerrain, readUint16LE, type Terrain } from './terrain.ts'
import { decodeGreyPng } from './terrainPng.ts'
import type { TerrainData } from './terrainTypes.ts'

/** The parsed inputs of a world export folder (world/export). scatter.json is optional. */
export function readTerrainData(dir: string, withScatter = true): TerrainData {
  const json = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
  const img = decodeGreyPng(new Uint8Array(readFileSync(join(dir, 'surface.png'))), (z) => new Uint8Array(inflateSync(z)))
  const scatterPath = join(dir, 'scatter.json')
  return {
    heightHeader: json('height.json'),
    heights: readUint16LE(new Uint8Array(readFileSync(join(dir, 'height.bin')))),
    surfaceHeader: json('surface.json'),
    surfaceIds: img.pixels,
    roads: json('roads.json'),
    features: json('features.json').features,
    scatter: withScatter && existsSync(scatterPath) ? json('scatter.json') : null,
  }
}

export function loadTerrainFromDir(dir: string, withScatter = true): Terrain {
  return createTerrain(readTerrainData(dir, withScatter))
}
