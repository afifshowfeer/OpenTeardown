/**
 * What the car's physics asks of the world: the contract between `terrain.ts` (the island, read from the world
 * export) and `../sim/vehicle.ts`. Kept apart so the vehicle can be built and tested on flat ground.
 *
 * World axes are the export's build axes: X east, Y north, Z up, metres, sea level at Z = 0
 * (docs/TEST_DRIVE.md 3.4; world/export/world.json "axes"). Drawing converts to glTF as (x, y, z) -> (x, z, -y).
 */

/** A ground surface's grip, from world/export/surface.json (`peak` and `slide` are friction coefficients). */
export interface SurfaceGrip {
  id: number
  name: string
  /** Peak friction coefficient (the top of the tyre curve). */
  peak: number
  /** Friction coefficient when fully sliding. */
  slide: number
  /** Rolling resistance coefficient. */
  rolling: number
}

/** A shape the body cannot pass through (TEST_DRIVE 4.7). Heights are absolute Z. */
export type Solid =
  | { shape: 'cylinder'; x: number; y: number; radius: number; z0: number; z1: number }
  /** A box turned by `yaw` (radians about +Z, from +X towards +Y); `size` is [along X, along Y, up Z] before turning. */
  | { shape: 'box'; centre: [number, number, number]; size: [number, number, number]; yaw: number }
  /** A thin wall, barrier or railing along a polyline of [x, y, z_base] points. */
  | { shape: 'wall'; points: [number, number, number][]; height: number; thickness: number }

export interface Ground {
  /**
   * Height of whatever the tyre stands on at (x, y): the road surface with its camber, the zone features
   * (potholes, rocks, bumps, washboard...), or the land. Continuous wherever the drawn world is continuous.
   */
  height(x: number, y: number): number
  /** The surface at (x, y). */
  surface(x: number, y: number): SurfaceGrip
  /** True where (x, y) is open sea, which the car may not enter (TEST_DRIVE 4.7). */
  inSea(x: number, y: number): boolean
  /** Solids whose footprint comes within `radius` m of (x, y). */
  solidsNear(x: number, y: number, radius: number): Solid[]
}

export const ASPHALT: SurfaceGrip = { id: 1, name: 'asphalt', peak: 1.0, slide: 0.75, rolling: 0.012 }

/** Flat, endless ground at height `z`: for tests and the bench. */
export function flatGround(z = 0, grip: SurfaceGrip = ASPHALT, solids: Solid[] = []): Ground {
  return {
    height: () => z,
    surface: () => grip,
    inSea: () => false,
    solidsNear: () => solids,
  }
}
