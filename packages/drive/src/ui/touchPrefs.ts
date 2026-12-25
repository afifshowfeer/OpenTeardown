import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * How a touch screen steers (TEST_DRIVE 7): the on-screen 900° wheel, or tilting the phone; each has its own layout
 * (TouchDrive). Also what a first-time player has seen: the how-to-drive card, and whether the corner window
 * (picture in picture) has been opened yet (its button is marked until then). Kept between visits.
 */
export interface TouchPrefs {
  steer: 'wheel' | 'tilt'
  /** Tilt the other way round (a few phones report it mirrored). */
  reverse: boolean
  /** A short buzz when the car hits its bump stops or its underside (src/sim/feel.ts), where the browser can. */
  buzz: boolean
  /** The engine's beat felt through the phone, faster with the revs (src/sim/feel.ts), where the browser can. */
  engineBuzz: boolean
  /** The how-to-drive card has been closed once. */
  coached: boolean
  /** The corner window has been opened once. */
  pipUsed: boolean
  setSteer: (steer: 'wheel' | 'tilt') => void
  setReverse: (reverse: boolean) => void
  setBuzz: (buzz: boolean) => void
  setEngineBuzz: (engineBuzz: boolean) => void
  setCoached: (coached: boolean) => void
  setPipUsed: () => void
}

/** The choices of one vehicle, kept in the browser under `name`; `start`: where they begin. */
export const createTouchPrefs = (name: string, start: Partial<Pick<TouchPrefs, 'steer' | 'reverse' | 'buzz' | 'engineBuzz'>> = {}) => create<TouchPrefs>()(
  persist(
    (set) => ({
      steer: 'wheel',
      reverse: false,
      buzz: true,
      engineBuzz: true,
      coached: false,
      pipUsed: false,
      ...start,
      setSteer: (steer) => set({ steer }),
      setReverse: (reverse) => set({ reverse }),
      setBuzz: (buzz) => set({ buzz }),
      setEngineBuzz: (engineBuzz) => set({ engineBuzz }),
      setCoached: (coached) => set({ coached }),
      setPipUsed: () => set({ pipUsed: true }),
    }),
    { name, version: 1 },
  ),
)

/** Whether this browser can make the phone buzz (Safari on iPhones cannot). */
export const CAN_BUZZ = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

/** A touch screen with no mouse: phones and tablets get the touch layout. */
export const TOUCH = '(hover: none) and (pointer: coarse)'
