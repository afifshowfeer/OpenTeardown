import { create } from 'zustand'
import { focusFor, hasChildren, type Index } from './data/hierarchy.ts'

/** When the 3D view last handled a click on a part, so a click on empty space can be told apart. */
export const picks = { last: 0 }

interface State {
  focusId: string | null
  selectedId: string | null
  hoveredId: string | null
  /** The exact part under the pointer, which may sit inside the hovered assembly. */
  hoveredPart: string | null
  exploded: boolean
  /** Technical line-drawing look instead of the rendered one. */
  drawing: boolean
  toggleDrawing: () => void
  /** The parts list down the left can be hidden to give the 3D view more room. */
  partsHidden: boolean
  toggleParts: () => void
  /** Bumped on reset so the camera returns home even if nothing else changed. */
  resetCount: number
  select: (index: Index, id: string) => void
  hover: (id: string | null, part?: string | null) => void
  setExploded: (exploded: boolean) => void
  /** A click on empty space: a part that jumped out goes back; otherwise the open assembly closes. */
  back: (index: Index) => void
  reset: () => void
}

export const useStore = create<State>((set) => ({
  focusId: null,
  selectedId: null,
  hoveredId: null,
  hoveredPart: null,
  exploded: false,
  resetCount: 0,
  drawing: false,
  toggleDrawing: () => set((state) => ({ drawing: !state.drawing })),
  partsHidden: false,
  toggleParts: () => set((state) => ({ partsHidden: !state.partsHidden })),
  select: (index, id) =>
    set((state) => {
      const focusId = focusFor(index, id, state.focusId)
      // Opening a new assembly explodes it; moving within one keeps the current state.
      const entering = focusId !== state.focusId
      const openExploded = focusId !== null && index.byId.get(focusId)?.explodeOnOpen !== false
      // Picking a loose panel while the whole car is apart keeps it apart.
      const exploded =
        focusId === null
          ? !entering && state.exploded
          : hasChildren(index, focusId) && (entering ? openExploded : state.exploded)
      return { focusId, selectedId: id, exploded, hoveredId: null, hoveredPart: null }
    }),
  hover: (hoveredId, part = hoveredId) => set({ hoveredId, hoveredPart: hoveredId ? part : null }),
  setExploded: (exploded) => set({ exploded }),
  back: (index) => {
    const { focusId, selectedId, select, reset } = useStore.getState()
    if (selectedId && selectedId !== focusId) set({ selectedId: focusId })
    else if (focusId) {
      const parent = index.byId.get(focusId)?.parentId
      if (parent) select(index, parent)
      else reset()
    }
  },
  reset: () =>
    set((state) => ({
      focusId: null,
      selectedId: null,
      hoveredId: null,
      hoveredPart: null,
      exploded: false,
      resetCount: state.resetCount + 1,
    })),
}))
