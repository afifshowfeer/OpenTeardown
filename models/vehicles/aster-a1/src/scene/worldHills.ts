import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, ShaderChunk, type IUniform } from 'three'
import { inflateAsync, unpackHeights } from '@openteardown/drive/world/terrainPng.ts'
import { replace } from './shaderPatch.ts'
import { worldUrl } from './worldData.ts'
import { worldFetch } from './worldFetch.ts'

/**
 * The shade of the hills round the vehicle. Past the live shadows' box the island map has it baked in, with that of the woods and the
 * houses; inside the box the woods and the houses cast live shadows, but the land casts none (it would have to be drawn into the sun's
 * map from far away). So a sunlit square used to travel through a hill's shade with the vehicle, and what stands above a cliff cast
 * its shadow through the rock. The sun never moves: how high the shade reaches over each point is worked out once, from the heights
 * that the grass reads anyway, and the shaders look it up (worldIsland.ts, vehicleShade.ts).
 */

/** The land's heights, a point every metre: rows from the south, each from the west; `min + step * data`, m. */
export interface LandHeights { data: Uint16Array; origin: [number, number]; size: [number, number]; min: number; step: number }

export async function landHeights(): Promise<LandHeights> {
  const [head, bytes] = await Promise.all([
    worldFetch(worldUrl('height.json')).then((r) => r.json() as Promise<Omit<LandHeights, 'data'>>),
    worldFetch(worldUrl('height.bin')).then((r) => r.arrayBuffer()).then((b) => inflateAsync(new Uint8Array(b))),
  ])
  return { ...head, data: unpackHeights(bytes, ...head.size) }
}

/** The shade is looked up every so many metres; its edge is softer than that anyway. */
export const HILL_STEP = 2
/** No shade: lower than any land. */
const NONE = -100

/**
 * How high the hills' shade reaches over every `every`-th point, m: what is lower there is out of the sun. `sun` points towards it, in
 * build axes. A point's shade is that of its neighbour on the sun's side, or that neighbour itself if it stands higher, less what the
 * sun's rays come down in between: so one pass over the land, from the sun's side, finds it.
 */
export function hillShade({ data, size, min, step }: LandHeights, [sx, sy, sz]: readonly number[], every = HILL_STEP) {
  const [columns, rows] = size.map((n) => Math.floor((n - 1) / every) + 1)
  const land = new Float32Array(columns * rows), shade = new Float32Array(columns * rows).fill(NONE)
  for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < columns; c++, i++) land[i] = min + step * data[(r * size[0] + c) * every]
  // Line by line along the axis that the sun lies nearer to; its neighbour towards the sun lies between two points of the line before.
  const byColumn = Math.abs(sx) >= Math.abs(sy), main = byColumn ? sx : sy
  const [lines, points, toLine, toPoint] = byColumn ? [columns, rows, 1, columns] : [rows, columns, columns, 1]
  const aside = (byColumn ? sy : sx) / Math.abs(main), drop = (sz / Math.abs(main)) * every
  for (let n = 1; n < lines; n++) {
    const line = main > 0 ? lines - 1 - n : n, before = line + Math.sign(main)
    for (let p = 0; p < points; p++) {
      const low = Math.floor(p + aside), f = p + aside - low, high = f > 0 ? low + 1 : low
      if (low < 0 || high >= points) continue
      const a = before * toLine + low * toPoint, b = before * toLine + high * toPoint
      shade[line * toLine + p * toPoint] = Math.max(land[a] + (land[b] - land[a]) * f, shade[a] + (shade[b] - shade[a]) * f) - drop
    }
  }
  return { shade, columns, rows }
}

/** The shade as the shaders read it (`hillSun` below), and where its points are: (x + place.x, place.y − z) times (place.z, place.w). */
export function hillMap(land: LandHeights, sun: readonly number[], every = HILL_STEP) {
  const { shade, columns, rows } = hillShade(land, sun, every)
  const texture = new DataTexture(Uint16Array.from(shade, DataUtils.toHalfFloat), columns, rows, RedFormat, HalfFloatType)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  const [x, y] = land.origin
  return { texture, place: [every / 2 - x, every / 2 - y, 1 / (every * columns), 1 / (every * rows)] as const }
}

/** For a vertex shader: how much of the sun gets past the hills at a place on the island (its own axes), for the fragments (`vHill`). */
export const HILL_SUN = /* glsl */ `
varying float vHill;
uniform sampler2D hillMap;
uniform vec4 hillPlace;
float hillSun( vec3 p ) {
  float edge = textureLod( hillMap, vec2( p.x + hillPlace.x, hillPlace.y - p.z ) * hillPlace.zw, 0.0 ).r;
  return clamp( ( p.y - edge ) / 0.8 + 0.5, 0.0, 1.0 );
}`

const LIGHTS = '#include <lights_fragment_begin>', SUN = 'getDirectionalLightInfo( directionalLight, directLight );'

/**
 * The hills' shade alone on a material: for trees and bushes, which would read the shade of their own leaves in the island map
 * (worldIsland.ts), and for the finds beside the roads.
 */
export function underHills(shader: { uniforms: Record<string, IUniform>; vertexShader: string; fragmentShader: string }, { hillMap, hillPlace }: Record<string, IUniform>) {
  Object.assign(shader.uniforms, { hillMap, hillPlace })
  shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>${HILL_SUN}`), '#include <project_vertex>', `#include <project_vertex>
{
  vec4 p = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  p = batchingMatrix * p;
#endif
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  vHill = hillSun( p.xyz );
}`)
  let f = replace(shader.fragmentShader, '#include <common>', '#include <common>\nvarying float vHill;')
  // The chunk as it is now, unless a patch before this one has put it in: at night the headlamps' beams are in it (headlampBeam.ts).
  if (f.includes(LIGHTS)) f = replace(f, LIGHTS, ShaderChunk.lights_fragment_begin)
  shader.fragmentShader = replace(f, SUN, `${SUN}\n\t\tdirectLight.color *= vHill;`)
}
