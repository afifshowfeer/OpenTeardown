import { Color, Matrix4, Vector3 } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { worldFetch } from './worldFetch.ts'
import type { ImpostorSpec } from './worldImpostor.ts'

/**
 * The world export as the game reads it: where it is served, its manifest's shape (world/export/world.json,
 * atmosphere.json, scatter.json), the axes, and one shared glTF loader. The export's own notes say what each field
 * means; only what the drawing uses is typed here.
 */

/** Served by apps/explorer/worldAssets.ts, relative to the page like the Draco decoder. */
export const WORLD_URL = 'worlds/aster-a1/'
/** Where the site serves the Draco decoder (apps/explorer/public/draco), as ModelView does. */
const DRACO_DECODER = 'draco/'

export interface TerrainLevel { lod: number; step_m: number; band_m: number; triangles_per_chunk: number }
export interface ChunkLod { file: string; node: string; tris: number }
export interface Chunk { id: string; i: number; j: number; bounds: [number, number, number, number]; flat: boolean; lods: ChunkLod[] }
export interface TextureSpec { size_m: number; diff: string; nor: string; orm: string }
export type Layer = 'grass' | 'forest' | 'dirt' | 'sand' | 'rock'

export interface WorldManifest {
  /** The map of the whole island (worldIsland.ts): where its points are, build axes. */
  island_map: { file: string; half: string; origin: [number, number]; size: [number, number] }
  sea: { normal: string }
  terrain: {
    chunk_m: number
    levels: TerrainLevel[]
    chunks: Chunk[]
    shading: { textures: Record<Layer, TextureSpec>; albedo_linear: Record<Layer, [number, number, number]> }
  }
  objects: { file: string; draw_m: number; nodes: { name: string; material: string; tris: number; bounds_gltf: [number[], number[]] }[] }
  budget: { terrain_triangles_max: number }
}

export interface Atmosphere {
  sun: { direction_gltf: [number, number, number]; direction_build: [number, number, number]; colour: [number, number, number]; intensity: number;
    shadow: { frustum_m: number; map_size: number; bias: number; normal_bias: number } }
  ambient: { sky: [number, number, number]; ground: [number, number, number]; intensity: number }
  sky: { stops: { elevation_deg: number; colour: [number, number, number] }[]; below_horizon: [number, number, number]
    /** The sky's picture (worldSky.ts): radiance = range * value ^ gamma. */
    file: string; half: string; range: number; gamma: number }
  fog: { density: number; falloff_m: number; power: number; colour: [number, number, number]
    colour_sunward: [number, number, number]; sunward_power: number }
  /** `look`: contrast round a pivot, both in AgX's log space (worldSky.ts useLook). */
  tone_mapping: { operator: string; exposure: number; look: { contrast: number; pivot: number } }
}

/** [x, y, z, yaw, scale] in build axes. */
export type Placement = [number, number, number, number, number]
export interface ScatterKind {
  count: number
  draw: [number, number]
  tall: boolean
  /** Height and crown radius at scale 1, m. */
  height?: number
  crown?: number
  near: { node: string }
  /** Trees and the bush: a version between, drawn to `mid_to` m. */
  mid?: { node: string }
  mid_to?: number
  /** A mesh, or pictures of the near version (worldImpostor.ts). */
  far: { node?: string; impostor?: ImpostorSpec }
  placements: Placement[]
}
export interface ScatterFile { kinds: Record<string, ScatterKind> }

/** Linear colour from the export's linear RGB triple (three's working colour space is linear). */
export const linear = (c: [number, number, number]) => new Color().setRGB(c[0], c[1], c[2])

/** Build axes (X east, Y north, Z up) to glTF (X east, Y up, Z south). */
export const toGltf = (x: number, y: number, z: number, out = new Vector3()) => out.set(x, z, -y)

/** A placement's matrix in glTF axes: at (x, y, z), turned by yaw about up, scaled. */
export function placementMatrix(p: Placement, out: Float32Array, at: number) {
  const [x, y, z, yaw, s] = p
  const c = Math.cos(yaw) * s
  const n = Math.sin(yaw) * s
  out.set([c, 0, -n, 0, 0, s, 0, 0, n, 0, c, 0, x, z, -y, 1], at)
}

export const IDENTITY = new Matrix4()

let loader: GLTFLoader | null = null
/** One glTF loader for the world: Draco is decoded in the decoder's own web workers, off the main thread. */
export function worldLoader() {
  if (!loader) {
    const draco = new DRACOLoader().setDecoderPath(DRACO_DECODER)
    draco.setWorkerLimit(4)
    loader = new GLTFLoader().setDRACOLoader(draco)
  }
  return loader
}

export const loadGlb = (file: string): Promise<GLTF> => worldLoader().loadAsync(WORLD_URL + file)

export async function loadJson<T>(file: string): Promise<T> {
  // Shared with the physics' terrain loader, so a file both read is downloaded once.
  const r = await worldFetch(WORLD_URL + file)
  if (!r.ok) throw new Error(`${file}: ${r.status}`)
  const type = r.headers.get('content-type') ?? ''
  // A dev server answers a missing file with the app's index.html.
  if (type.includes('text/html')) throw new Error(`${file}: not found`)
  return r.json() as Promise<T>
}
