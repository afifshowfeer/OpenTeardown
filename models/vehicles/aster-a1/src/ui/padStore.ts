import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { assign, defaultPadMap, RAMPABLE, withNewActions, type PadInput, type PadMap } from '../sim/padBindings.ts'

/**
 * The player's controller bindings, kept in the browser between visits (as the keyboard's are). `learning` is the
 * control or action waiting for an input in the Controller panel; while it waits the controller drives nothing.
 */
interface PadStore {
  map: PadMap
  learning: string | null
  /** Sets one binding, taking its input from whatever had it. */
  bind: (id: string, input: PadInput) => void
  setRamp: (id: string, ramp: boolean) => void
  clear: (id: string) => void
  reset: () => void
  learn: (id: string | null) => void
}

export const usePadBindings = create<PadStore>()(
  persist(
    (set) => ({
      map: defaultPadMap(),
      learning: null,
      bind: (id, input) => set((s) => ({ map: assign(s.map, id, input), learning: null })),
      setRamp: (id, ramp) => set((s) => {
        const b = s.map[id]
        if (!b || !RAMPABLE.has(id)) return {}
        return { map: { ...s.map, [id]: { ...b, ramp } } }
      }),
      clear: (id) => set((s) => ({ map: { ...s.map, [id]: null } })),
      reset: () => set({ map: defaultPadMap(), learning: null }),
      learn: (id) => set({ learning: id }),
    }),
    { name: 'openteardown-pad', version: 1, partialize: (s) => ({ map: s.map }),
      merge: (saved, now) => {
        const map = (saved as { map?: PadMap } | undefined)?.map
        return map ? { ...now, map: withNewActions(map) } : now
      } },
  ),
)
