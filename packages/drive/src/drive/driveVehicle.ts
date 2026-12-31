/**
 * What the island's drawing needs of whatever is driven on it (TRUCK.md phase 5, the join: the test drive's seam, made
 * for any vehicle). The world (aster-a1 src/scene/World.tsx) draws round a `DriveVehicle`: the car's test drive is one
 * (aster-a1 src/scene/carVehicle.ts), the truck's another (titan src/scene/TruckWorld.tsx). No 3D code here.
 *
 * Axes: the world export's build axes, X east, Y north, Z up, metres; `heading` a compass heading (0 north, π/2 east).
 */

/** Where a vehicle is drawn: its origin on the ground, read each frame (changed in place, or a getter). */
export interface DrivePlace {
  x: number
  y: number
  z: number
  heading: number
}

/** What the world drawing reports back: whether it loaded, and what it costs (for the debug readout). */
export interface WorldStatus {
  state: 'idle' | 'loading' | 'ready' | 'missing' | 'error'
  message: string
  /** Draw calls, triangles and frame time of the last frame, and the terrain's share. */
  stats: { calls: number; triangles: number; terrainTriangles: number; terrainDraws: number; frameMs: number;
    chunksPerLevel: number[]; pagesLoaded: number; dpr?: number; level?: string;
    /** The rung drawn (quality.ts) and, on Auto, what it chose and why. */
    rung?: string; auto?: string | null;
    /** The worst frame of the last 3 s and the main thread's share of a frame, ms; the canvas's own pixels. */
    worstMs?: number; busyMs?: number; pixels?: [number, number];
    /** What draws it (graphics.ts, plainName). */
    chip?: string } | null
}

/**
 * A lamp, or a pair close enough to be one, that lights the island by night besides the headlamps and the rear lamps: a soft cone
 * with no picture in it. Model axes, m.
 */
export interface LampThrow {
  readonly name: string
  readonly at: readonly [number, number, number]
  /** The way it shines (any length). */
  readonly aim: readonly [number, number, number]
  /** Half the cone's angle, degrees (past 90 it lights behind itself too), and the share of it that fades out. */
  readonly cone: number
  readonly soft: number
  /** Gone at this distance, m. */
  readonly reach: number
  /** Added to the distance squared, m²: the larger, the less it burns out close by. */
  readonly near: number
  /** Its light now, with the car's brake lamps as 1. Changed in place by `DriveVehicle.lamps`. */
  readonly colour: [number, number, number]
}

/** A vehicle's own headlamp beams, in degrees as the driver sees them (aster-a1 src/sim/beams.ts). */
export interface Headlamps {
  dipped(h: number, v: number): number
  main(h: number, v: number): number
  /** From the middle to each lamp, m: far enough apart, they light the ground as two. */
  readonly apart: number
}

/**
 * A vehicle as the island's drawing sees it. `Lamps` is the record its headlamp beam reads (the world's own type: the
 * car's `LampOutput`, which the truck fills in from its own lamps).
 */
export interface DriveVehicle<Lamps = unknown> {
  /** The model's name (its pack's folder). */
  readonly name: string
  /** Where it is drawn now. */
  readonly place: DrivePlace
  /** Its lamps now, for the beam on the island by night. */
  lamps(): Lamps
  /** Where its headlamps and rear lamps are, model axes, m (left out: the car's). */
  readonly lampsAt?: { nose: { y: number; z: number }; tail: { y: number; z: number } }
  /** Its headlamps' beams (left out: the car's, from the middle). */
  readonly headlamps?: Headlamps
  /** Its other lamps that light the island by night. The list stays as it is while the island is open: only the colours change. */
  readonly throws?: readonly LampThrow[]
  /** Where the island's loading is told (the vehicle's store). */
  setWorld(world: Partial<WorldStatus>): void
}
