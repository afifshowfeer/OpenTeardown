/**
 * The island's named places to start a test drive from (shared at the join, TRUCK.md phase 5: the car's test drive had
 * them, aster-a1 testDriveStore.ts `SPOTS`, and the truck a copy of those it fits at). Build axes; `z` the height of the
 * ground there (the simulation puts the vehicle on it itself); `heading` a compass heading.
 */

export interface Place {
  label: string
  x: number
  y: number
  /** Height of a vehicle's origin (its wheels' contact plane), m. */
  z: number
  heading: number
}

const deg = (d: number) => (d * Math.PI) / 180

export const PLACES = {
  // features.json kind 'start': the yard, facing out of its north gate.
  yard: { label: 'Yard', x: 0, y: -60, z: 10.004, heading: 0 },
  // The top of the hill climb, looking back down over the island (south-east).
  summit: { label: 'Summit lookout', x: -330, y: 400, z: 140, heading: deg(140) },
  forest: { label: 'Forest trail', x: 411.923, y: 328.744, z: 43.908, heading: deg(146) },
  town: { label: 'Town', x: -380, y: -270, z: 6, heading: deg(90) },
  // On the sand below the long straight, facing the sea.
  beach: { label: 'Beach', x: 0, y: -535, z: 1.1, heading: deg(200) },
  centre: { label: 'Island centre', x: 1.186, y: -0.044, z: 13.199, heading: deg(1.5) },
  // On the centre line 12 m into the pothole lane (the first pothole is at 37 m) and 8 m into the rock garden.
  potholes: { label: 'Pothole lane', x: -381.829, y: -56.563, z: 21.9, heading: deg(162.8) },
  rocks: { label: 'Rock garden', x: -492.269, y: -17.017, z: 28.55, heading: deg(104.6) },
  straight: { label: 'Long straight', x: -401, y: -480, z: 4, heading: deg(90) },
  // 15 m before the first roller of the suspension road (zone 11, on the town link), facing along it.
  suspension: { label: 'Suspension road', x: -277.46, y: -255.33, z: 6.15, heading: deg(71) },
} satisfies Record<string, Place>

export type PlaceName = keyof typeof PLACES
