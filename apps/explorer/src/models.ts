import type { ModelPack } from '@openteardown/core'
import type { ModelCard } from '@openteardown/core/card'
import asterA1 from '@openteardown/aster-a1/card.json' with { type: 'json' }
import titan from '@openteardown/titan/card.json' with { type: 'json' }

/** A model on offer: its card, which every visit loads, and the way to its pack (parts, views, simulations), loaded once it is wanted. */
export interface Offer extends ModelCard {
  load: () => Promise<ModelPack>
}

/** Every model the site offers, in the arrows' order. Add a pack here (and to package.json) to publish it. */
export const MODELS: Offer[] = [
  { ...asterA1, load: async () => (await import('@openteardown/aster-a1')).default },
  { ...titan, load: async () => (await import('@openteardown/titan')).default },
]
