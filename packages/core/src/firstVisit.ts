/** Whether a visitor has used the explorer before: the line on how to start is for those who have not (Explorer.tsx). */

const KEY = 'openteardown-started'
/** For a browser that keeps nothing (a private window may refuse): once a visit then. */
let started = false

type Store = Pick<Storage, 'getItem' | 'setItem'>
/** The browser's store; even asking for it may be refused. */
const browser = () => window.localStorage

export function firstVisit(store: () => Store = browser) {
  if (started) return false
  try {
    return store().getItem(KEY) === null
  } catch {
    return true
  }
}

export function markStarted(store: () => Store = browser) {
  started = true
  try {
    store().setItem(KEY, '1')
  } catch {
    // Kept in `started` until the page closes.
  }
}
