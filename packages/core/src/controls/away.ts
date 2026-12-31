import { useEffect, useRef } from 'react'

/**
 * While `on`, a press anywhere outside calls `close`: a menu goes when what is behind it is pressed. `inside` is a selector for the menu
 * and the button that opens it (left out of it, the press would shut the menu and the button's click open it again).
 */
export function useAway(on: boolean, inside: string, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!on) return
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest(inside))) latest.current()
    }
    // On its way down, so nothing below can keep the press to itself.
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [on, inside])
}
