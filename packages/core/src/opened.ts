import { useEffect, useRef } from 'react'
import { focusFor, type Index } from './data/hierarchy.ts'
import { leaveView, openView } from './openView.ts'
import { useStore } from './store.ts'
import { activeView, type WorkingView } from './views.ts'

/** What is open in the explorer, by id: what a link to it has to say. */
export interface Opened {
  view: string | null
  /** With no view open: the part that is picked, or the open assembly while nothing in it is. */
  part: string | null
  /** The assembly the part was picked in, where the part alone would open another (one borrowed from it: Component.includes). */
  within: string | null
}

export const sameOpened = (a: Opened, b: Opened) => a.view === b.view && a.part === b.part && a.within === b.within

export function openedNow(views: WorkingView[], index: Index): Opened {
  const { focusId, selectedId } = useStore.getState()
  const view = activeView(views)?.id ?? null
  const part = view ? null : selectedId ?? focusId
  return { view, part, within: part && focusId !== focusFor(index, part) ? focusId : null }
}

/** Opens a view or a part, or puts everything back when neither is asked for. An id the model does not have is ignored. */
export function openThis(views: WorkingView[], index: Index, asked: Opened) {
  const now = openedNow(views, index)
  if (sameOpened(now, asked)) return
  const view = views.find((v) => v.id === asked.view)
  if (view) return openView(views, view)
  if (now.view ?? now.part) leaveView(views)
  const { select } = useStore.getState()
  for (const id of [asked.within, asked.part]) if (id && index.byId.has(id)) select(index, id)
}

/**
 * Opens what the page's address asks for, and tells the site what is open whenever that changes, for the address to follow.
 * `open` is to be given once the model is on the screen: a view's camera looks for its parts only as the view opens. The first
 * one gives way to whatever the visitor has opened in the meantime.
 */
export function useOpened(views: WorkingView[], index: Index | null, working: WorkingView | null, open?: Opened,
  onOpened?: (opened: Opened, partName: string | null) => void) {
  const focusId = useStore((s) => s.focusId)
  const selectedId = useStore((s) => s.selectedId)
  const first = useRef(true)

  useEffect(() => {
    if (!open || !index) return
    const { view, part } = openedNow(views, index)
    if (!first.current || !(view ?? part)) openThis(views, index, open)
    first.current = false
  }, [views, index, open])

  // Read from the stores, not from this render: the effect above may just have opened something.
  useEffect(() => {
    if (!onOpened || !index) return
    const opened = openedNow(views, index)
    onOpened(opened, index.byId.get(opened.part ?? '')?.name ?? null)
  }, [views, index, working, focusId, selectedId, onOpened])
}
