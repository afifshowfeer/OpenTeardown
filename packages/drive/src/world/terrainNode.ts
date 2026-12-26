/** Node only: loads the world export from a folder (tests, tools). The browser uses terrain.ts's loadTerrain. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { createTerrain, type Terrain } from './terrain.ts'
import { decodeGreyPng, unpackHeights } from './terrainPng.ts'
import type { TerrainData } from './terrainTypes.ts'

/** The parsed inputs of a world export folder (world/export). scatter.json is optional. */
export function readTerrainData(dir: string, withScatter = true): TerrainData {
  const json = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
  const img = decodeGreyPng(new Uint8Array(readFileSync(join(dir, 'surface.png'))), (z) => new Uint8Array(inflateSync(z)))
  const scatterPath = join(dir, 'scatter.json')
  const heightHeader = json('height.json')
  const features = json('features.json').features
  const field = features.find((f: { kind: string }) => f.kind === 'rock_field')
  const pieces = features.find((f: { kind: string }) => f.kind === 'collision')
  const late = features.find((f: { kind: string }) => f.kind === 'collision_late')
  return {
    heightHeader,
    heights: unpackHeights(new Uint8Array(inflateSync(readFileSync(join(dir, 'height.bin')))), heightHeader.size[0], heightHeader.size[1]),
    surfaceHeader: json('surface.json'),
    surfaceIds: img.pixels,
    roads: json('roads.json'),
    features,
    scatter: withScatter && existsSync(scatterPath) ? json('scatter.json') : null,
    rockField: field ? { header: field, bytes: new Uint8Array(inflateSync(readFileSync(join(dir, field.file)))) } : null,
    collision: pieces ? { header: pieces, bytes: new Uint8Array(inflateSync(readFileSync(join(dir, pieces.file)))) } : null,
    // Node has the sights' collision from the start (the browser fetches it after the first view).
    collisionLate: late ? { header: late, bytes: new Uint8Array(inflateSync(readFileSync(join(dir, late.file)))) } : null,
  }
}

export function loadTerrainFromDir(dir: string, withScatter = true): Terrain {
  return createTerrain(readTerrainData(dir, withScatter))
}
