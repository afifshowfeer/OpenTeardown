import { Matrix4 } from 'three'

/**
 * The car is shut: nothing from outside shows inside its cabin. Dust and spray thrown up round the wheels
 * (worldEffects.ts) and the plants and branches the car drives through (worldScatter.ts) are cut away where they
 * fall inside it, seen from the driver's seat or through the glass (2026-12-23: both showed inside the driver's view
 * on the forest trail).
 *
 * The cabin, car frame (glTF axes: the car faces +Z, its left is +X), measured from the model: over the carpet
 * (0.24), under the headlining (1.48), within the door glass as it leans in, behind the dashboard (0.91) and the
 * windscreen's slope (its foot at 0.98 high, its top at 1.40 high and 0.23 ahead), ahead of the tailgate and its
 * glass (-1.94 low, -1.58 at the top), the boot included.
 */
export const CABIN_GLSL = /* glsl */ `
uniform mat4 cabinToCar;
bool inCabin( vec3 p ) {
  if ( p.y < 0.25 || p.y > 1.49 ) return false;
  if ( abs( p.x ) > 0.80 - 0.33 * max( 0.0, p.y - 1.0 ) ) return false;
  if ( p.z > 0.91 - 1.59 * max( 0.0, p.y - 0.983 ) ) return false;
  return p.z > - 1.95 + 0.85 * max( 0.0, p.y - 1.067 );
}`

/** The same test in plain numbers, for the tests. */
export function inCabin(x: number, y: number, z: number) {
  if (y < 0.25 || y > 1.49) return false
  if (Math.abs(x) > 0.8 - 0.33 * Math.max(0, y - 1)) return false
  if (z > 0.91 - 1.59 * Math.max(0, y - 0.983)) return false
  return z > -1.95 + 0.85 * Math.max(0, y - 1.067)
}

const NOWHERE = new Matrix4().makeTranslation(0, 1e6, 0)
/** From the scene to the car's frame, shared by every material that leaves the cabin clear; nowhere till placed. */
export const cabinToCar = { value: NOWHERE.clone() }

/**
 * Whether the plants are cut too (1) or not (0). Only from inside the car: every plant on the island would pay for the
 * test, which cost a phone half as much again on the chase camera (24 to 29 ms a frame against 16.6, 2026-12-23), and
 * from outside a branch through the cabin shows only dimly through the glass. Dust is cut from every camera: there
 * is little of it.
 */
export const cabinPlants = { value: 0 }

/** Where the car's body is now (its world matrix), and whether a camera inside the car is drawing. */
export const placeCabin = (body: Matrix4, inside: boolean) => {
  cabinToCar.value.copy(body).invert()
  cabinPlants.value = inside ? 1 : 0
}
/** No car: nothing is cut. */
export const forgetCabin = () => {
  cabinToCar.value.copy(NOWHERE)
  cabinPlants.value = 0
}
