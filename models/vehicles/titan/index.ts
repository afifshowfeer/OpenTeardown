import type { ModelPack } from '@openteardown/core/views'
import dataUrl from './data.json?url'
import insidesUrl from './insides.glb?url'
import modelUrl from './model.glb?url'
import { layCabFaces } from './src/scene/cabFaces.ts'
import { dressTruck } from './src/scene/truckTextures.ts'
import { views } from './src/views.ts'
// The test drive's touch controls, bar and settings, shared by the car and the truck: loaded once, before their own.
import '@openteardown/drive/ui/touch.css'
import './styles.css'

/**
 * The Titan: a fictional 8x8 heavy chassis cab with real mechanics (TRUCK.md, task 12). Listed in the explorer from phase 9,
 * with its own Test drive view on the island. The specification, the simulation's modules and the bench stay as they were
 * (tests/bench reads src/ directly).
 */
export { TITAN_SPEC } from './src/spec.ts'

export const titanInfo = {
  id: 'titan',
  name: 'Titan',
  kind: 'vehicle',
  summary: 'A fictional 8x8 heavy truck: turbo diesel, twin-plate clutch, 18-speed range-splitter gearbox, lockable differentials, air brakes, solid axles and a walking-beam bogie.',
} as const

export const titan: ModelPack = {
  ...titanInfo,
  summary: `${titanInfo.summary} Drive it round the island: Real, Helped or Automatic.`,
  dataUrl,
  modelUrl,
  // Twice the car's length: further back, aimed at the middle of the chassis.
  home: { position: [9, 4.6, 9.3], target: [0, 1.4, 0.3], maxDistance: 32 },
  insides: { url: insidesUrl, views: ['engine', 'gearbox', 'driveline', 'steering', 'air'], components: ['engine', 'gearbox', 'transfer', 'axle_1', 'axle_2', 'axle_3', 'axle_4', 'steering', 'air_system'] },
  views,
  // The model's own champagne first; then colours heavy trucks wear.
  paints: {
    material: 'Paint',
    choices: [
      { name: 'Champagne', colour: '#A8946A', metalness: 0.75, roughness: 0.32 },
      { name: 'Desert Sand', colour: '#C2A878', metalness: 0, roughness: 0.55 },
      { name: 'Field Green', colour: '#47523A', metalness: 0, roughness: 0.6 },
      { name: 'Signal Orange', colour: '#D2571B', metalness: 0, roughness: 0.4 },
      { name: 'Polar White', colour: '#E6E8E8', metalness: 0, roughness: 0.4 },
      { name: 'Anthracite', colour: '#33373C', metalness: 0.8, roughness: 0.36 },
    ],
  },
  dress: (root) => {
    const undress = dressTruck(root), bare = layCabFaces(root)
    return () => {
      bare()
      undress()
    }
  },
}

export default titan
