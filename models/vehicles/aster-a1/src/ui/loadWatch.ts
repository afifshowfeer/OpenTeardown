/**
 * What the loading panel (LoadingPanel.tsx) shows when the test drive takes long to open (2026-12-25, after a phone
 * stayed on the background colour with only the spinner): how much of the island has come in and when the last file
 * came, and the page's errors. No 3D code: World.tsx and the panel import it.
 */

import { plainName } from '@openteardown/drive/world/worldFiles.ts'

/** A finished download, as the browser's resource timing gives it. */
export interface Arrival { name: string; responseEnd: number; encodedBodySize: number }

/** How much of the island has come in: MB (world.json's sizes, else what the browser counted), files, the last one's time. */
export interface IslandProgress { mb: number; files: number; lastAt: number | null }

const ISLAND = /\/worlds\/[^/]+\/([^?#]+)/

/** Sums the island's files among `arrivals`, each counted once, sized from world.json's `files` where it is known. */
export function islandProgress(arrivals: Iterable<Arrival>, sizes: Record<string, number> | null): IslandProgress {
  const seen = new Set<string>()
  let bytes = 0, lastAt: number | null = null
  for (const a of arrivals) {
    // A built site has a hash in the name, world.json has not.
    const file = plainName(ISLAND.exec(a.name)?.[1] ?? '')
    if (!file || seen.has(file)) continue
    seen.add(file)
    bytes += sizes?.[file] ?? a.encodedBodySize
    lastAt = Math.max(lastAt ?? 0, a.responseEnd)
  }
  return { mb: bytes / 1e6, files: seen.size, lastAt }
}

/** The page's last errors (console errors, uncaught errors and rejections, the graphics stopping), newest last. */
const errors: string[] = []
const KEEP_ERRORS = 8
const arrivals: Arrival[] = []
/** world.json's file sizes and the first load's MB for the textures chosen (World.tsx, once it has read it). */
let island: { sizes: Record<string, number>; expectMb: number | null } | null = null

export function noteError(text: string) {
  const line = text.replace(/\s+/g, ' ').trim().slice(0, 240)
  if (!line || errors[errors.length - 1] === line) return
  errors.push(line)
  if (errors.length > KEEP_ERRORS) errors.shift()
}

/** Something that breaks the view without stopping the loading (a value that is not a number): the panel shows anyway. */
let problem = false
const told = new Set<string>()
/** Notes a problem once per `key` (it may come every frame), and keeps the panel up even after loading. */
export function noteProblem(key: string, text: string) {
  if (told.has(key)) return
  told.add(key)
  problem = true
  noteError(text)
  console.warn(text)
}

/** Numbers as the panel shows them: three decimals, and what is not a number said plainly. */
export const shown = (values: Record<string, number | ArrayLike<number> | undefined>) => Object.entries(values)
  .map(([k, v]) => `${k} ${v === undefined ? 'none' : typeof v === 'number' ? +v.toFixed(3) : Array.from(v, (x) => +x.toFixed(3)).join(',')}`)
  .join(', ')

export function noteIsland(sizes: Record<string, number>, expectMb: number | null) {
  island = { sizes, expectMb }
}

export function loadReport() {
  return { ...islandProgress(arrivals, island?.sizes ?? null), expectMb: island?.expectMb ?? null, errors: [...errors], problem }
}

const said = (x: unknown) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'string' ? x : (() => {
  try { return JSON.stringify(x) } catch { return String(x) }
})())

let watching = false
/** Starts listening, once, as early as the test drive's controls load (earlier downloads come from the browser's buffer). */
export function watchLoading() {
  if (watching || typeof window === 'undefined') return
  watching = true
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        arrivals.push({ name: e.name, responseEnd: e.responseEnd, encodedBodySize: e.encodedBodySize })
      }
    }).observe({ type: 'resource', buffered: true })
  } catch { /* no resource timing here: the panel shows no MB */ }
  window.addEventListener('error', (e) => noteError(`${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`))
  window.addEventListener('unhandledrejection', (e) => noteError(`Unhandled: ${said(e.reason)}`))
  // The events do not bubble: caught on their way down.
  document.addEventListener('webglcontextlost', () => noteError('The graphics stopped (WebGL context lost)'), true)
  document.addEventListener('webglcontextrestored', () => noteError('The graphics came back (WebGL context restored)'), true)
  const own = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    noteError(args.map(said).join(' '))
    own(...args)
  }
}
