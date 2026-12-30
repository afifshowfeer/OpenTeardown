/**
 * Being found (task 10 phase 3, step 4; *provisional*): driving within reach of a sight for the first time shows its one line
 * in the corner for a few seconds, and Readouts counts them ("Found 12 of 47"). Which have been found is remembered between
 * visits; the card can be switched off in Settings. The sights come from sights.json `sights` (wb/bake_sights.py).
 */
import { create } from 'zustand'

export interface FoundSight { name: string; view: string; large: boolean; at: [number, number]; reach: number }

const SEEN_KEY = 'openteardown-found'
const ON_KEY = 'openteardown-found-card'
/** How long the card shows, s. */
export const CARD_SECONDS = 6

interface FoundState {
  sights: FoundSight[]
  seen: string[]
  /** The card showing: the sight and when it was found (performance.now() ms). */
  card: { sight: FoundSight; at: number } | null
  /** The card is on (Settings). */
  on: boolean
  setOn: (on: boolean) => void
  /** Forgets which have been found. */
  forget: () => void
  dismiss: () => void
}

function stored(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function store(key: string, value: string) {
  try {
    if (typeof window !== 'undefined') localStorage.setItem(key, value)
  } catch {
    // private browsing: remembered for this visit only
  }
}

function rememberedSeen(): string[] {
  try {
    const v = JSON.parse(stored(SEEN_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((n) => typeof n === 'string') : []
  } catch {
    return []
  }
}

export const useFound = create<FoundState>((set) => ({
  sights: [],
  seen: rememberedSeen(),
  card: null,
  on: stored(ON_KEY) !== '0',
  setOn: (on) => {
    store(ON_KEY, on ? '1' : '0')
    set({ on, ...(on ? {} : { card: null }) })
  },
  forget: () => {
    store(SEEN_KEY, '[]')
    set({ seen: [], card: null })
  },
  dismiss: () => set({ card: null }),
}))

/** The sights not yet found within reach of (x, y): the first of them, or null. Pure, for tests. */
export function newlyFound(sights: FoundSight[], seen: ReadonlySet<string>, x: number, y: number): FoundSight | null {
  for (const s of sights) {
    if (seen.has(s.name)) continue
    const dx = x - s.at[0], dy = y - s.at[1]
    if (dx * dx + dy * dy <= s.reach * s.reach) return s
  }
  return null
}

let loading = false
/** The list did not come: it is asked for again when the drive is opened (again), not every frame. */
let failed = false
let seenSet: Set<string> | null = null
let clock = 0

/** The drive was opened, or opened again (Retry): a list that did not come is asked for again. */
export function retryFound() {
  if (failed) failed = loading = false
}

/** Called with the car's place every frame: finds a sight once the list has come (fetched the first time). */
export function watchFound(x: number, y: number, dt: number, load: () => Promise<{ sights?: FoundSight[] }>) {
  const s = useFound.getState()
  if (!s.sights.length) {
    if (!loading) {
      loading = true
      load().then((doc) => useFound.setState({ sights: doc.sights ?? [] }), () => { failed = true })
    }
    return
  }
  // A quarter of a second is close enough (the nearest reach is 11 m).
  clock += dt
  if (clock < 0.25) return
  clock = 0
  if (!seenSet || seenSet.size !== s.seen.length) seenSet = new Set(s.seen)
  const got = newlyFound(s.sights, seenSet, x, y)
  if (!got) return
  const seen = [...s.seen, got.name]
  store(SEEN_KEY, JSON.stringify(seen))
  useFound.setState({ seen, card: s.on ? { sight: got, at: performance.now() } : s.card })
}
