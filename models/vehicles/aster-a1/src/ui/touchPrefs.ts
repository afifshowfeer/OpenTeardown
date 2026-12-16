import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * How a touch screen steers (TEST_DRIVE 7): the on-screen 900° wheel, or tilting the phone; each has its own layout
 * (TouchDrive). Also what a first-time player has seen: the how-to-drive card, and whether the corner window
 * (picture in picture) has been opened yet (its button is marked until then). Kept between visits.
 */
interface TouchPrefs {
  steer: 'wheel' | 'tilt'
  /** Tilt the other way round (a few phones report it mirrored). */
  reverse: boolean
  /** The how-to-drive card has been closed once. */
  coached: boolean
  /** The corner window has been opened once. */
  pipUsed: boolean
  setSteer: (steer: 'wheel' | 'tilt') => void
  setReverse: (reverse: boolean) => void
  setCoached: (coached: boolean) => void
  setPipUsed: () => void
}

export const useTouchPrefs = create<TouchPrefs>()(
  persist(
    (set) => ({
      steer: 'wheel',
      reverse: false,
      coached: false,
      pipUsed: false,
      setSteer: (steer) => set({ steer }),
      setReverse: (reverse) => set({ reverse }),
      setCoached: (coached) => set({ coached }),
      setPipUsed: () => set({ pipUsed: true }),
    }),
    { name: 'openteardown-touch', version: 1 },
  ),
)

/** A touch screen with no mouse: phones and tablets get the touch layout. */
export const TOUCH = '(hover: none) and (pointer: coarse)'
