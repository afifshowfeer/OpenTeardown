import { useSyncExternalStore } from 'react'

/**
 * The site as an installable app (PWA): registers the service worker (built sites only), keeps the browser's
 * install offer for the Install button, and notices a new version waiting so the page can offer to switch to it.
 * What the worker (serviceWorker.js) does with the messages it gets from here is said there.
 */

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface InstallState {
  /** The browser offers installing (Chrome, Edge, Samsung Internet, desktop Chrome): the button can ask it. */
  canPrompt: boolean
  /** Running as the installed app (no browser bar). */
  installed: boolean
  /** iPhone or iPad Safari: no install offer; Share, then Add to Home Screen, does it. */
  ios: boolean
  /** A version newer than this page is downloaded and waiting. */
  update: boolean
}

let offer: InstallPrompt | null = null
let waiting: ServiceWorker | null = null
/** The worker of this page's own version, while an older one is still in charge (see `isThisVersion`). */
let own: ServiceWorker | null = null
/** Set by `applyUpdate`: the next change of worker is the update taking over, and the page reloads. */
let switching = false
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
let state: InstallState = { canPrompt: false, installed: standalone(), ios: isIos, update: false }
const listeners = new Set<() => void>()
const set = (part: Partial<InstallState>) => {
  state = { ...state, ...part }
  listeners.forEach((l) => l())
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  offer = e as InstallPrompt
  set({ canPrompt: true })
})
window.addEventListener('appinstalled', () => {
  offer = null
  set({ canPrompt: false, installed: true })
  keepStorage()
})
matchMedia('(display-mode: standalone)').addEventListener('change', () => set({ installed: standalone() }))

/** A browser short of space may delete what a site has stored; an installed app's files it is asked to keep. */
const keepStorage = () => navigator.storage?.persist?.().catch(() => {})

/** Whether the site has had a new release since this page was opened: its start page then names another script than this one. */
async function newerRelease() {
  const start = await fetch(document.baseURI, { cache: 'no-store' })
  return start.ok && !(await start.text()).includes(import.meta.url.split('/').pop()!.split('?')[0])
}

/** How many loads are under way that nobody has asked for yet. */
let ahead = 0
/** Loads something in advance: when it does not come, the page stays as it is, and tries again once somebody asks for it. */
export async function loadAhead<T>(load: () => Promise<T>) {
  ahead++
  try {
    return await load()
  } finally {
    ahead--
  }
}

/**
 * A script that does not come may be one of an older release, asked for by a page left open since: the page reloads and is the new
 * one. Only for something that was asked for, and once for each page's script (a loop would be worse than the message the view
 * shows); when only the network failed, the view's own message and its button are all it takes.
 */
window.addEventListener('vite:preloadError', async () => {
  if (ahead) return
  try {
    if (sessionStorage.getItem('ot-reloaded') === import.meta.url || !(await newerRelease())) return
    sessionStorage.setItem('ot-reloaded', import.meta.url)
    location.reload()
  } catch {
    // No network, or no storage to note it in: the view says so.
  }
})

/**
 * Whether the waiting worker is of this page's own version: pages come from the network first, so the first visit after a release
 * is new already. There is nothing to offer then: the worker's turn comes when the site is closed. (It has to be the worker that
 * says so. One that gives no answer is taken for a new version.)
 */
const isThisVersion = (worker: ServiceWorker) => new Promise<boolean>((resolve) => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = (e) => resolve(e.data === true)
  setTimeout(() => resolve(false), 2000)
  worker.postMessage({ script: import.meta.url }, [port2])
})

/** How long the page has to itself before the worker is asked to store more, ms. */
const STORE_DELAY = 10_000
let storing = 0

/** Has this version's worker store what the page loaded without it, and the files no one has asked for yet (not with data saving on). */
function storeMore() {
  clearTimeout(storing)
  storing = window.setTimeout(() => {
    const { connection } = navigator as { connection?: { saveData?: boolean } }
    const worker = own ?? navigator.serviceWorker.controller
    worker?.postMessage({ loaded: performance.getEntriesByType('resource').map((f) => f.name), rest: !connection?.saveData })
  }, STORE_DELAY)
}

/** Registers the service worker on a built site (in dev it would serve stale files). */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (state.installed) keepStorage()
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js')
      const watch = (worker: ServiceWorker | null) => {
        if (!worker) return
        const check = async () => {
          // Installed while another worker controls the page: this page's version, or a newer one, which waits for the page's word.
          if (worker.state !== 'installed' || !navigator.serviceWorker.controller) return
          if (await isThisVersion(worker)) {
            own = worker
          } else {
            waiting = worker
            set({ update: true })
          }
        }
        check()
        worker.addEventListener('statechange', check)
      }
      watch(reg.waiting)
      reg.addEventListener('updatefound', () => watch(reg.installing))
      // A long session (the app left open) looks for a new version now and then.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
      // Reload only when the page asked the new version to take over (not when the first one claims the page).
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!switching) return storeMore()
        switching = false
        location.reload()
      })
      if (navigator.serviceWorker.controller) storeMore()
    } catch (err) {
      console.warn('Service worker not registered:', err)
    }
  })
}

/** Asks the browser to install the app (only after a tap: the browser requires one). */
export async function install() {
  if (!offer) return
  await offer.prompt()
  await offer.userChoice
  offer = null
  set({ canPrompt: false })
}

/** How long the waiting version may take to take over before the page reloads all the same, ms. */
const TAKEOVER = 3000

/**
 * Switches to the waiting version: the page reloads once it has taken over. Browsers hold that back while the old worker is still
 * answering requests (a drive that is loading, say); the page then reloads without it, and is the new version too.
 */
export function applyUpdate() {
  if (!waiting) return
  switching = true
  waiting.postMessage('skipWaiting')
  setTimeout(() => location.reload(), TAKEOVER)
}

export const useInstall = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
