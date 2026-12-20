import type { ModelPack } from '@openteardown/core/views'
import dataUrl from './data.json?url'
import modelUrl from './model.glb?url'
import { views } from './src/views.ts'
import './styles.css'

/** The Aster A1: a fictional five-door hatchback with nine working systems. */
export const asterA1: ModelPack = {
  id: 'aster-a1',
  name: 'Aster A1',
  kind: 'vehicle',
  summary: 'A fictional five-door hatchback. Drive it, steer it, brake it, work its suspension, wipers, AC and cooling, and switch its lights.',
  dataUrl,
  modelUrl,
  views,
  // The body structure is drawn in dark underseal, as seen in the arches and from below, except while it is opened to
  // show its steel grades.
  paintOver: {
    materials: ['SteelMild', 'SteelHighStrength', 'SteelAdvanced', 'SteelPressHardened'],
    paint: 'Underseal',
    unlessOpen: 'Body_Structure',
  },
}

export default asterA1
