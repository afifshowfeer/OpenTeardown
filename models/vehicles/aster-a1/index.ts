import type { ModelPack } from '@openteardown/core/views'
import card from './card.json' with { type: 'json' }
import dataUrl from './data.json?url'
import modelUrl from './model.glb?url'
import { dressCar } from './src/scene/carTextures.ts'
import { views } from './src/views.ts'
// The test drive's touch controls, bar and settings, and the working views' controls, shared by the car and the truck: loaded once,
// before their own.
import '@openteardown/drive/ui/touch.css'
import '@openteardown/drive/ui/cover.css'
import '@openteardown/core/kit.css'
import './styles.css'

/** The Aster A1: a fictional five-door compact crossover with nine working systems. */
export const asterA1: ModelPack = {
  id: card.id,
  name: card.name,
  kind: card.kind,
  noun: 'car',
  summary: card.summary,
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
  // The six colours of CAR_REVAMP.md 6.2, Meridian Blue (the model's own) first, and a gloss black roof.
  paints: {
    material: 'Paint',
    choices: [
      { name: 'Meridian Blue', colour: '#12406F', metalness: 0.85, roughness: 0.38 },
      { name: 'Glacier White', colour: '#E9EBEA', metalness: 0, roughness: 0.45 },
      { name: 'Graphite', colour: '#3B4046', metalness: 0.85, roughness: 0.38 },
      { name: 'Ember Red', colour: '#8E1420', metalness: 0.85, roughness: 0.38 },
      { name: 'Moss', colour: '#4E5B47', metalness: 0, roughness: 0.45 },
      { name: 'Citron', colour: '#C6C22E', metalness: 0, roughness: 0.45 },
    ],
    roof: { label: 'Black roof', nodes: ['Panel_Roof'], finish: { colour: '#0C0D0F', metalness: 0, roughness: 0.3 } },
  },
  // The cabin's and the cladding's textures, loaded beside the model (src/scene/carTextures.ts).
  dress: dressCar,
}

export default asterA1
