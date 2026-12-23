import { create } from 'zustand'
import { Color } from 'three'
import type { Paint, Paints } from './views.ts'

/**
 * The body colour the visitor picked for each model, and whether its contrast roof is on (ModelPack.paints). Kept in
 * the browser, so a model comes back in the colour it was left in.
 */
interface PaintState {
  /** The picked paint's name, by model id; none means the model's own. */
  paint: Record<string, string>
  roof: Record<string, boolean>
  pick: (model: string, paint: string) => void
  setRoof: (model: string, on: boolean) => void
}

const KEY = 'openteardown.paint'

function load(): Pick<PaintState, 'paint' | 'roof'> {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}')
    return { paint: saved.paint ?? {}, roof: saved.roof ?? {} }
  } catch {
    return { paint: {}, roof: {} }
  }
}

function save(state: Pick<PaintState, 'paint' | 'roof'>) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify({ paint: state.paint, roof: state.roof }))
  } catch {
    // Private browsing or storage full: the choice lasts for this visit only.
  }
}

export const usePaint = create<PaintState>((set, get) => ({
  ...load(),
  pick: (model, paint) => {
    set({ paint: { ...get().paint, [model]: paint } })
    save(get())
  },
  setRoof: (model, on) => {
    set({ roof: { ...get().roof, [model]: on } })
    save(get())
  },
}))

/** The paint in use for a model: the picked one if it still exists, else the first (the model's own). */
export function currentPaint(paints: Paints, picked: string | undefined): Paint {
  return paints.choices.find((p) => p.name === picked) ?? paints.choices[0]
}

/** A paint as a material's linear colour, metalness and roughness. */
export interface Finish { color: Color; metalness: number; roughness: number }

export const finishOf = (p: Omit<Paint, 'name'>): Finish => ({ color: new Color(p.colour), metalness: p.metalness, roughness: p.roughness })
