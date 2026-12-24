/** The world export's JSON, as terrain.ts reads it (world/export/*.json; build axes X east, Y north, Z up). */

export interface HeightHeader {
  origin: [number, number]
  cell: number
  /** [columns (west to east), rows (south to north)] */
  size: [number, number]
  min: number
  step: number
}

export interface SurfaceSpec { id: number; peak: number; slide: number; rolling: number }

export interface SurfaceHeader {
  cell: number
  origin: [number, number]
  /** [columns, rows]; image rows run north to south. */
  size: [number, number]
  ids: Record<string, number>
  surfaces: Record<string, SurfaceSpec>
}

export interface RoadJson {
  name: string
  zone: string | number | null
  kind: string
  surface: string
  from: string
  to: string
  camber: number | string
  shoulder: number | string
  length: number | string
  /** [x, y, z, width] every metre of arc length. */
  points: number[][]
}

export interface RoadsJson {
  nodes: Record<string, number[]>
  roads: RoadJson[]
}

/** One entry of features.json: `kind` names it; the rest is the shape (see each zone module's formula). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Feature = { kind: string; [key: string]: any }

export interface ScatterKind {
  count: number
  solid: null | { shape: 'cylinder'; radius: number; height: number } | { shape: 'ellipsoid'; radii: number[] } | { shape: 'box'; size: number[] }
  /**
   * The shape fitted to the kind's model by the world build (world/wb/collision.py, task 10 phase 2), at scale 1 in its own
   * axes (turned by the placement's yaw): what the car meets, where present. `solid` still says how tall it is, and so which
   * placements are low enough to be ground.
   */
  fit?:
    | { shape: 'cylinder'; radius: number; height: number; offset: [number, number] }
    | { shape: 'ellipsoid'; radii: [number, number, number]; offset: [number, number]; yaw: number }
    | { shape: 'hull'; pieces: [number, number][][]; z0: number; height: number }
  /** Kinds some of which are low enough to drive over (lowThings.ts): their shape seen from above. */
  top?: { low_m: number; surface: string; step: number; origin: [number, number]; size: [number, number]; mm: number[] }
  /** [x, y, z, yaw, scale] */
  placements: number[][]
}

export interface ScatterJson { kinds: Record<string, ScatterKind> }

/** Everything Terrain needs, already parsed (node and browser loaders fill it). */
export interface TerrainData {
  heightHeader: HeightHeader
  /** height.bin: rows south to north, height = min + q * step. */
  heights: Uint16Array
  surfaceHeader: SurfaceHeader
  /** surface.png's pixels, rows north to south. */
  surfaceIds: Uint8Array
  roads: RoadsJson
  features: Feature[]
  scatter?: ScatterJson | null
  /** Zone 4's rock crawl: its features.json entry (kind 'rock_field') and rock_field.bin, inflated. */
  rockField?: { header: Feature; bytes: Uint8Array } | null
  /** Task 10 phase 2: every solid drawn object's pieces, its features.json entry (kind 'collision') and collision.bin, inflated. */
  collision?: { header: Feature; bytes: Uint8Array } | null
  /** Task 10 phase 3: the sights' pieces and climbable tops (kind 'collision_late', collision_sights.bin), inflated. */
  collisionLate?: { header: Feature; bytes: Uint8Array } | null
}
