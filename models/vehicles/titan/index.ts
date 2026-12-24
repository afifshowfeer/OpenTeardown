/**
 * The Titan: a fictional 8x8 heavy chassis cab with real mechanics (TRUCK.md, task 12).
 *
 * Not yet a ModelPack and not in the explorer's MODELS: model.glb and data.json exist (phase 8, from blender/build.py and
 * blender/exportData.ts) but the truck stays hidden from players until phase 9 (its own page and Test drive view). For now
 * the pack is its specification, its model and the simulation's modules, read by the tests and the bench (tests/bench).
 */

export { TITAN_SPEC } from './src/spec.ts'

export const titanInfo = {
  id: 'titan',
  name: 'Titan',
  kind: 'vehicle',
  summary: 'A fictional 8x8 heavy truck: turbo diesel, twin-plate clutch, 18-speed range-splitter gearbox, lockable differentials, air brakes, solid axles and a walking-beam bogie.',
} as const
