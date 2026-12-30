import { Color, Matrix4, Vector3, type InstancedMesh, type Object3D } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { worldUrl } from './worldFetch.ts'
import type { ImpostorSpec } from './worldImpostor.ts'
import type { GroundLayer } from './worldGround.ts'
import type { StonesSpec } from './worldStones.ts'

/**
 * The world export as the game reads it: where it is served, its manifest's shape (world/export/world.json,
 * atmosphere.json, scatter.json), the axes, and one shared glTF loader. The export's own notes say what each field
 * means; only what the drawing uses is typed here.
 */

// Where the files are, and the small JSON ones (no 3D code there, so the store can use them too).
export { loadJson, WORLD_URL, worldUrl } from './worldFetch.ts'
/** Where the site serves the Draco decoder (apps/explorer/public/draco), as ModelView does. */
const DRACO_DECODER = 'draco/'

export interface TerrainLevel { lod: number; step_m: number; band_m: number; triangles_per_chunk: number }
export interface ChunkLod { file: string; node: string; tris: number }
export interface Chunk { id: string; i: number; j: number; bounds: [number, number, number, number]; flat: boolean; lods: ChunkLod[] }

export interface WorldManifest {
  /** The map of the whole island (worldIsland.ts): where its points are, build axes. */
  island_map: { file: string; half: string; ground: string; ground_half: string; origin: [number, number]; size: [number, number] }
  /** What grows on the land (world/wb/cover.py): grass height, flowers, heather, moss. */
  cover_map: { file: string }
  sea: { normal: string }
  /** The layers of the ground's texture arrays (worldGround.ts), in order. */
  ground: { layers: GroundLayer[] }
  terrain: {
    chunk_m: number
    extent_m: [number, number]
    grid: [number, number]
    levels: TerrainLevel[]
    chunks: Chunk[]
  }
  objects: { file: string; far: { file: string }; draw_m: number; nodes: { name: string; material: string; tris: number; bounds_gltf: [number[], number[]] }[] }
  /** `ground`: how far the drawn ground lies from each placement at the coarser terrain levels (worldScatter.ts). */
  scatter: { ground: { file: string; step_m: number; levels: number } }
  /** What stands along the roads (worldSights.ts). */
  sights: { file: string }
  /** Loose stones on and beside the roads (worldStones.ts). */
  stones: StonesSpec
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

/** Build axes. Some lean, their up axis towards (ux, uy): walls along a slope, trees bent by the wind. */
export type Placement = [x: number, y: number, z: number, yaw: number, scale: number, ux?: number, uy?: number]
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

/** A placement's matrix in glTF axes: at (x, y, z), turned by yaw about up, leant over, scaled. */
export function placementMatrix(p: Placement, out: Float32Array, at: number) {
  const [x, y, z, yaw, s, ux = 0, uy = 0] = p
  const c = Math.cos(yaw) * s
  const n = Math.sin(yaw) * s
  // The shortest turn from straight up to the lean: a level w goes to w - (u.w / (1 + uz)) (up + u).
  const uz = Math.sqrt(1 - ux * ux - uy * uy)
  const a = (ux * c + uy * n) / (1 + uz)
  const b = (ux * n - uy * c) / (1 + uz)
  out.set([
    c - a * ux, -a * (1 + uz), -(n - a * uy), 0,
    s * ux, s * uz, -s * uy, 0,
    n - b * ux, -b * (1 + uz), c + b * uy, 0,
    x, z, -y, 1,
  ], at)
}

export const IDENTITY = new Matrix4()

let loader: GLTFLoader | null = null
let draco: DRACOLoader | null = null
/** One glTF loader for the world: Draco is decoded in the decoder's own web workers, off the main thread. */
export function worldLoader() {
  if (!loader) {
    draco = new DRACOLoader().setDecoderPath(DRACO_DECODER)
    draco.setWorkerLimit(4)
    loader = new GLTFLoader().setDRACOLoader(draco)
  }
  return loader
}
/** Ends its workers, once the island has closed (the next one makes its own). */
export function stopWorldLoader() {
  draco?.dispose()
  loader = draco = null
}

/**
 * Takes every shape under `root` off the graphics card. The materials stay, so their shaders are there the next time the island
 * opens (their textures belong to WorldTextures), but for the cut-out leaves': three.js keeps a copy of those for their shadow, and
 * the leaf's picture with it, until the material goes.
 */
export function freeShapes(root: Object3D) {
  root.traverse((o) => {
    const mesh = o as InstancedMesh
    mesh.geometry?.dispose()
    if (mesh.isInstancedMesh) mesh.dispose()
    for (const m of [mesh.material ?? []].flat()) if (m.alphaTest > 0 || m.alphaToCoverage) m.dispose()
  })
}

export const loadGlb = (file: string): Promise<GLTF> => worldLoader().loadAsync(worldUrl(file))
