import { useEffect, useRef } from 'react'

/** What Escape closes now, the last one opened at the end. */
const open: (() => void)[] = []

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !open.length) return
  e.preventDefault()
  // The explorer leaves a working view on Escape: it must not see this one.
  e.stopImmediatePropagation()
  open[open.length - 1]()
}

/** Escape calls `close`, and nothing else sees it, until the function given back is called. */
export function catchEscape(close: () => void) {
  if (!open.length) window.addEventListener('keydown', onKey, true)
  open.push(close)
  return () => {
    open.splice(open.lastIndexOf(close), 1)
    if (!open.length) window.removeEventListener('keydown', onKey, true)
  }
}

/**
 * While `on`, Escape calls `close` and does nothing else: a dialog or menu goes first, before the view it stands in. Where one is
 * open inside another (a key being chosen in the settings), the last one opened goes first.
 */
export function useEscape(on: boolean, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => (on ? catchEscape(() => latest.current()) : undefined), [on])
}
