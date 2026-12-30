import { Matrix4, type Object3D } from 'three'

/**
 * How dark it is round the truck, for its lamps, and where its body is, for their light on the island. Kept here, without the
 * island's code: scene/TruckWorld.tsx (loaded with the island) fills it in each frame and the truck's rig reads it.
 */
export const truckNight = {
  /** Dark enough for Auto to light the headlamps. */
  dark: false,
  /** How dark, 0 to 1, for the lamps' glare. */
  amount: 0,
  /** What a lamp's face is multiplied by to look as bright as by day (the exposure drops at night). */
  boost: 1,
}

/** The truck's body as drawn, model axes to the scene. */
export const truckBody = new Matrix4()

/** The truck's model while it drives, and what holds it: for its shadow on the island (truckShadow.ts). The truck's rig fills it in. */
export const truckShown = { root: null as Object3D | null, pose: null as Object3D | null }
