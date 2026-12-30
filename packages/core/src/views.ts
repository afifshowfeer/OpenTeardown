import { useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import type { Object3D, WebGLRenderer } from 'three'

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
  /** Opens the view; again while it is open, it asks for what could not be loaded. */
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
 * controls and readouts (the car's Drive, Brake and Suspension views are examples). A model pack
 * lists its views, in toolbar order; the explorer gives each a toolbar button and does the rest.
 */
export interface WorkingView {
  id: string
  /**
   * The name of its toolbar button, and of the same button while the view is open. The button shows `short`, or else `label`: `label`
   * begins with what is shown and `leave` has it too, so that somebody who works the page by voice can say what they see.
   */
  label: string
  leave: string
  /** A shorter name for its button, where `label` is long (the button's words are always shown, under the symbol). */
  short?: string
  /** Its symbol on the button: an `Icon` from the controls kit, say. */
  icon?: ReactNode
  /** What it shows, in a line: the button's hover text. */
  blurb?: string
  /** Views of one group sit together in the toolbar, with a divider between groups (the car's: go, handle, body). */
  group?: string
  /** The model's main event (the car's test drive): its button comes first and stands out. */
  featured?: boolean
  store: ViewStore
  /** Which meshes the view shows, and which are casings to draw see-through. */
  role: (object: Object3D) => Role
  looks: Record<string, Look>
  /** Looks that take in the whole system, so they are framed a little wider. */
  wide?: string[]
  /**
   * Moves the model each frame while the view is open (and puts it back when it closes). Every view's rig is
   * mounted all the time, so it must check its store's `active` before moving anything.
   */
  Rig: ComponentType<RigProps>
  /** Overlaid on the 3D view, along the bottom. */
  Controls: ComponentType
  /** In the Readouts drawer, behind its switch in the view tools. */
  Readouts: ComponentType
  /**
   * Surroundings drawn inside the 3D view, outside the model, only while the view is open (a test track, say).
   * While a view has one, the explorer's own background, lights and contact shadow are off: the world brings its
   * own sky, sun and fog. Whatever it sets on the scene (`background`, `fog`, `environment`) and the renderer's
   * shadow and tone settings are cleared or put back when the view closes.
   */
  World?: ComponentType
  /**
   * The view moves the camera itself (from its World or Rig, with `useThree` and `useFrame`): the explorer's
   * framing and orbit controls stand aside (the controls are disabled and their limits lifted). The camera, its
   * lens and the orbit target are put back as they were when the view closes.
   */
  ownsCamera?: boolean
  /** The view draws the model its own way (a copy of it, on layers of its own): the explorer leaves each part to be drawn by itself. */
  ownsModel?: boolean
  /** The camera's far plane while the view is open, in metres (the default is 1000); put back when it closes. */
  far?: number
  /**
   * The view fills the screen (a game, say): the explorer's header, parts list, breadcrumb and toolbar are put
   * away, the readouts move into a drawer opened from a button, and Esc or the Leave button goes back. Where the
   * browser allows it, a button also takes the page itself full screen.
   */
  immersive?: boolean
}

/** What a view's rig is given. */
export interface RigProps {
  /**
   * The model, in its own frame (glTF axes). Its own transform is never changed by the explorer. Parts that look alike are drawn
   * together (scene/batches.ts); a ray caster of the rig's own has to be told of them (`hitsBatched`).
   */
  root: Object3D
  /**
   * The model's pose in the scene: the group `root` hangs from. The open view's rig may set its position and
   * rotation (a body's pitch, roll and bounce, or the car's place in a world); the explorer leaves it alone while the
   * view is open and puts it back to identity when the view closes. Picking and the parts' own movements carry on
   * in the model's frame underneath it.
   */
  pose: Object3D
}

/** The explorer's orbit limits with no view open, or with a view that leaves the camera to it. */
export const HOME_ORBIT = { minDistance: 0.2, maxDistance: 14, maxPolarAngle: Math.PI * 0.52 }

/** How the 3D view is set up around the model, given the open working view (or none). */
export interface Stage {
  /** The view draws its own surroundings. */
  world: boolean
  /** The explorer's background colour, lights and contact shadow. */
  homeLighting: boolean
  /** The view moves the camera; the explorer's framing stands aside. */
  ownsCamera: boolean
  orbit: { enabled: boolean; minDistance: number; maxDistance: number; maxPolarAngle: number }
  /** The far plane the view asks for, or null to leave the camera's own. */
  far: number | null
}

/** Decides the stage for the open view: plain logic, so it is tested without WebGL. */
export function stageFor(view: Pick<WorkingView, 'World' | 'ownsCamera' | 'far'> | null): Stage {
  const world = !!view?.World
  const ownsCamera = !!view?.ownsCamera
  return {
    world,
    homeLighting: !world,
    ownsCamera,
    orbit: ownsCamera
      ? { enabled: false, minDistance: 0, maxDistance: Infinity, maxPolarAngle: Math.PI }
      : { enabled: true, ...HOME_ORBIT },
    far: view?.far ?? null,
  }
}

/** Where the camera stands to show a whole model, and how far out it may go (metres, glTF axes). */
export interface HomeView {
  position: [number, number, number]
  target: [number, number, number]
  maxDistance: number
}

/** A model's size beside a car's, and where along its length (z) its middle is: all its start view needs. */
export interface Size { scale: number; middle: number }
export const CAR_SIZE: Size = { scale: 1, middle: 0 }

/**
 * The start view of a model of this size: the car's, scaled up. The studio's floor is scaled with it (Viewer.tsx), so the
 * floor and the background are the same picture whichever model is on it, and stay put while one takes another's place.
 */
export const homeOf = ({ scale, middle }: Size): HomeView => ({
  position: [5.2 * scale, 2.4 * scale, 5.2 * scale + middle],
  target: [0, 0.6 * scale, middle],
  maxDistance: HOME_ORBIT.maxDistance * scale,
})

/**
 * A model taking another's place across the studio floor. `enter`: it comes in, or else it goes out; `side`: the next model
 * comes from the right (1), the previous one from the left (-1); `progress`: from 0 to 1.
 */
export interface Passing { enter: boolean; side: 1 | -1; progress: () => number }

/** Everything the explorer needs to show one model. */
export interface ModelPack {
  id: string
  /** Shown on the arrow that leads to it, and before the data has loaded. */
  name: string
  kind: string
  /** What it is, as a sentence has it: "any part of the car". */
  noun: string
  summary: string
  /** URLs of the parts data (see data/schema.ts) and the glTF binary model. */
  dataUrl: string
  modelUrl: string
  /**
   * Parts hidden inside others until something opens them, in a glTF file of their own that is loaded only when needed: by
   * the working views named in `views` (and any view while its casings are see-through), and with nothing open while one of
   * `components` (ids) or a part of it is focused or picked. Each of its top nodes names the node it hangs from in `modelUrl`
   * in its extras (`under`), and stands where it should in the model's frame.
   */
  insides?: { url: string; views: string[]; components: string[] }
  views: WorkingView[]
  /** For a model that is not the size of a car (CAR_SIZE): sets its start view and the studio floor. */
  size?: Size
  /**
   * Materials drawn in another material's colour, except while a component is open: the car's body
   * structure shows its steel grades only when opened, and is painted body colour otherwise.
   */
  paintOver?: { materials: string[]; paint: string; unlessOpen: string }
  /** Body colours the visitor can pick from the toolbar (paint.ts), the first being the model's own. */
  paints?: Paints
  /**
   * Adds to the model what its glTF does not carry (textures loaded on the side, for example), once each time it is
   * shown, on the explorer's own copy of it. May return what undoes it. The explorer draws only when something changes: what comes
   * in later calls `redraw`.
   */
  dress?: (root: Object3D, renderer: WebGLRenderer, redraw: () => void) => void | (() => void)
}

/** A body colour: as seen (sRGB hex), and its metalness and roughness under the clear coat. */
export interface Paint {
  name: string
  colour: string
  metalness: number
  roughness: number
}

export interface Paints {
  /** The material that takes the picked colour. */
  material: string
  choices: Paint[]
  /** A contrast roof the visitor can switch on: the nodes it covers (with their children) and its finish. */
  roof?: { label: string; nodes: string[]; finish: Omit<Paint, 'name'> }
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
