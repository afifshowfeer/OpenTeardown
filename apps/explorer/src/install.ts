import { useSyncExternalStore } from 'react'

/**
 * The site as an installable app (PWA): registers the service worker (built sites only), keeps the browser's
 * install offer for the Install button, and notices a new version waiting so the page can offer to switch to it.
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
  /** A new version is downloaded and waiting. */
  update: boolean
}

let offer: InstallPrompt | null = null
let waiting: ServiceWorker | null = null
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
})
matchMedia('(display-mode: standalone)').addEventListener('change', () => set({ installed: standalone() }))

/** Registers the service worker on a built site (in dev it would serve stale files). */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js')
      const watch = (worker: ServiceWorker | null) => {
        if (!worker) return
        const check = () => {
          // Installed while another worker controls the page: a new version, waiting for the page's word.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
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
        if (!switching) return
        switching = false
        location.reload()
      })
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

/** Switches to the waiting version (the page reloads once it takes over). */
export function applyUpdate() {
  if (!waiting) return
  switching = true
  waiting.postMessage('skipWaiting')
}

export const useInstall = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
