import type { ModelPack } from '@openteardown/core/views'
import dataUrl from './data.json?url'
import insidesUrl from './insides.glb?url'
import modelUrl from './model.glb?url'
import { views } from './src/views.ts'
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
  insides: { url: insidesUrl, views: ['engine', 'gearbox', 'driveline', 'steering', 'air'], components: ['engine', 'gearbox', 'transfer', 'axle_1', 'axle_2', 'axle_3', 'axle_4', 'steering', 'air_system'] },
  views,
}

export default titan
