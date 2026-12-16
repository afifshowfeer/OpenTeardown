import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** How a touch screen steers (TEST_DRIVE 7): the on-screen 900° wheel, or tilting the phone. Kept between visits. */
interface TouchPrefs {
  steer: 'wheel' | 'tilt'
  /** Tilt the other way round (a few phones report it mirrored). */
  reverse: boolean
  setSteer: (steer: 'wheel' | 'tilt') => void
  setReverse: (reverse: boolean) => void
}

export const useTouchPrefs = create<TouchPrefs>()(
  persist(
    (set) => ({
      steer: 'wheel',
      reverse: false,
      setSteer: (steer) => set({ steer }),
      setReverse: (reverse) => set({ reverse }),
    }),
    { name: 'openteardown-touch', version: 1 },
  ),
)

/** A touch screen with no mouse: phones and tablets get the touch layout. */
export const TOUCH = '(hover: none) and (pointer: coarse)'
