import { create } from 'zustand'
import type { CornerId, Scenario } from './suspension.ts'

export type SuspLook = 'all' | 'front' | 'rear' | 'side' | 'under'
/** Which wheels the slider and keys move. */
export type SuspPick = CornerId | 'front' | 'rear' | 'all'

export const PICKED: Record<SuspPick, CornerId[]> = {
  FL: ['FL'], FR: ['FR'], RL: ['RL'], RR: ['RR'],
  front: ['FL', 'FR'], rear: ['RL', 'RR'], all: ['FL', 'FR', 'RL', 'RR'],
}

export interface CornerReadout {
  /** Wheel travel, metres, positive up (bump). */
  travel: number
  /** Spring and damper shortened by, metres (negative when longer than at rest). */
  spring: number
  damper: number
  /** Damper closing speed, m/s, and its force, newtons. */
  damperSpeed: number
  damperForce: number
  camber: number
  scrub: number
  motionRatio: number
  /** Tyre load, newtons: static plus spring plus bar. */
  load: number
  springLoad: number
  barLoad: number
  /** In the corner, the tyre's push on the car, to its right, newtons. */
  push: number
  bumpStop: boolean
  /** The arm's angle, radians. */
  arm: number
}

export interface SuspReadout {
  corners: Record<CornerId, CornerReadout>
  /** The anti-roll bar is hooked up. */
  bar: boolean
  /** In the corner (cornering.ts): the sideways force, g, the body's lean, and where that settles with the bar and without, degrees. */
  corner: { force: number; lean: number; withBar: number; without: number } | null
  /** Twist across the anti-roll bar and the twist beam, degrees. */
  frontTwist: number
  rearTwist: number
  bump: number
  rebound: number
  scenario: Scenario | null
  /** Front view of each front corner, for the diagram: points in metres (x across, y up). */
  front: Record<'FL' | 'FR', { arm: [number, number]; ball: [number, number]; top: [number, number]; wheel: [number, number] }>
  /** Side view of each rear corner: points (z forward, y up). */
  rear: Record<'RL' | 'RR', { pivot: [number, number]; wheel: [number, number]; seat: [number, number]; springTop: [number, number]; eye: [number, number]; shockTop: [number, number] }>
}

interface SuspState {
  active: boolean
  look: SuspLook
  xray: boolean
  pick: SuspPick
  /** Where each wheel has been asked to go, metres up from rest. */
  target: Record<CornerId, number>
  /** A road scenario playing, and when it was started (bumped to restart it). */
  scenario: Scenario | null
  runs: number
  slowMotion: number
  /** The anti-roll bar's drop links are hooked up; without the left one the bar swings with the right arm and does nothing. */
  bar: boolean
  /** Arrows at the tyres for the forces of the road on them (scene/forceArrows.ts). */
  forces: boolean
  /** The wheel being dragged in the 3D view, if any. */
  dragging: CornerId | null
  readout: SuspReadout | null
  open: () => void
  close: () => void
  setLook: (look: SuspLook) => void
  setXray: (xray: boolean) => void
  setPick: (pick: SuspPick) => void
  /** Moves the picked wheels (or the ones named) to `travel`. */
  setTravel: (travel: number, corners?: CornerId[]) => void
  centre: () => void
  play: (scenario: Scenario) => void
  stop: () => void
  setSlowMotion: (factor: number) => void
  setBar: (bar: boolean) => void
  setForces: (forces: boolean) => void
  setDragging: (corner: CornerId | null) => void
  publish: (readout: SuspReadout) => void
}

const REST: Record<CornerId, number> = { FL: 0, FR: 0, RL: 0, RR: 0 }

export const useSusp = create<SuspState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  pick: 'FL',
  target: REST,
  scenario: null,
  runs: 0,
  slowMotion: 1,
  bar: true,
  forces: true,
  dragging: null,
  readout: null,
  open: () => set({ active: true, look: 'all', target: REST, scenario: null, pick: 'FL', bar: true }),
  close: () => set({ active: false, target: REST, scenario: null, dragging: null }),
  setLook: (look) => set({ look }),
  setXray: (xray) => set({ xray }),
  setPick: (pick) => set({ pick }),
  setTravel: (travel, corners) =>
    set((s) => {
      const target = { ...s.target }
      for (const id of corners ?? PICKED[s.pick]) target[id] = travel
      return { target, scenario: null }
    }),
  centre: () => set({ target: REST, scenario: null }),
  play: (scenario) => set((s) => ({ scenario, runs: s.runs + 1, target: REST })),
  stop: () => set({ scenario: null, target: REST }),
  setSlowMotion: (slowMotion) => set({ slowMotion }),
  setBar: (bar) => set({ bar }),
  setForces: (forces) => set({ forces }),
  setDragging: (dragging) => set({ dragging }),
  publish: (readout) => set({ readout }),
}))
