import type { MouseEvent, PointerEvent } from 'react'

/** How long after a finger works a button its own click is ignored (the browser's click after a lone tap). */
const CLICK_AFTER_MS = 700

/**
 * A button that works from any finger (2026-12-22). A phone sends a button its click only for a lone touch: with a
 * thumb already holding the clutch, the brake or the wheel, a tap on the engine or a lamp gave no click. So a finger
 * (or pen) lifted over the button works it at once; the click that follows a lone tap is then ignored, and a mouse or
 * the keyboard still works it by its click. A button may react past its drawn edge (a pseudo-element): the finger is over it as
 * long as the page finds the button under it.
 */
export function tap<E extends HTMLElement = HTMLButtonElement>(action: () => void) {
  return {
    onPointerUp: (e: PointerEvent<E>) => {
      if (e.pointerType === 'mouse' || e.button > 0) return
      const el = e.currentTarget
      // Slid off before lifting: not meant.
      if (!el.contains(document.elementFromPoint(e.clientX, e.clientY))) return
      if ((el as unknown as HTMLButtonElement).disabled) return
      el.dataset.tapped = String(performance.now())
      action()
    },
    onClick: (e: MouseEvent<E>) => {
      const at = Number(e.currentTarget.dataset.tapped ?? -Infinity)
      if (performance.now() - at < CLICK_AFTER_MS) return
      action()
    },
  }
}
