import { useSyncExternalStore, type ComponentType } from 'react'
import type { Object3D } from 'three'

/** How a mesh takes part in a working view: shown, shown see-through, or hidden (null). */
export type Role = 'part' | 'casing' | null

/** A camera position a working view offers: frame these nodes, seen from this direction. */
export interface Look {
  label: string
  /** Node names to fit in the picture. */
  frame: string[]
  /** Direction from the framed nodes towards the camera, glTF axes. */
  from: [number, number, number]
}

/** The state the explorer reads from every working view's store. */
export interface ViewState {
  active: boolean
  look: string
  /** Casings drawn see-through. */
  xray: boolean
  open: () => void
  close: () => void
}

/** A store the explorer can read and watch: a zustand store fits. */
export interface ViewStore {
  getState: () => ViewState
  subscribe: (listener: (state: ViewState, previous: ViewState) => void) => () => void
}

/**
 * A working view: a mode that takes over the 3D view to show part of the model working, with its own
 * controls and side panel (the car's Drive, Brake and Suspension views are examples). A model pack
 * lists its views; the explorer gives each a toolbar button and does the rest.
 */
export interface WorkingView {
  id: string
  /** Toolbar button, and its label while the view is open. */
  label: string
  leave: string
  store: ViewStore
  /** Which meshes the view shows, and which are casings to draw see-through. */
  role: (object: Object3D) => Role
  looks: Record<string, Look>
  /** Looks that take in the whole system, so they are framed a little wider. */
  wide?: string[]
  /** Moves the model each frame while the view is open (and puts it back when it closes). */
  Rig: ComponentType<{ root: Object3D }>
  /** Overlaid on the 3D view, along the bottom. */
  Controls: ComponentType
  /** In the side panel. */
  Readouts: ComponentType
}

/** Everything the explorer needs to show one model. */
export interface ModelPack {
  id: string
  /** Shown in the model picker before the data has loaded. */
  name: string
  kind: string
  summary: string
  /** URLs of the parts data (see data/schema.ts) and the glTF binary model. */
  dataUrl: string
  modelUrl: string
  views: WorkingView[]
  /**
   * Materials drawn in another material's colour, except while a component is open: the car's body
   * structure shows its steel grades only when opened, and is painted body colour otherwise.
   */
  paintOver?: { materials: string[]; paint: string; unlessOpen: string }
}

/** The working view that is open, if any. */
export const activeView = (views: WorkingView[]) => views.find((view) => view.store.getState().active) ?? null

/** Re-renders when a view opens or closes, or the open view's look or see-through setting changes. */
export function useActiveView(views: WorkingView[]) {
  const key = useSyncExternalStore(
    (onChange) => {
      const stops = views.map((view) => view.store.subscribe(onChange))
      return () => stops.forEach((stop) => stop())
    },
    () => {
      const view = activeView(views)
      if (!view) return ''
      const { look, xray } = view.store.getState()
      return `${view.id}\n${look}\n${xray}`
    },
  )
  const [id, look, xray] = key.split('\n')
  return { view: views.find((v) => v.id === id) ?? null, look: look ?? '', xray: xray === 'true' }
}

/** Closes every working view. */
export const closeAll = (views: WorkingView[]) => views.forEach((view) => view.store.getState().close())
