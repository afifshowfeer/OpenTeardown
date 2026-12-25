import { create } from 'zustand'
import { Recorder, type Recording } from '../sim/bugRecorder.ts'
import { Watchdog, type WatchEvent } from '../sim/watchdog.ts'
import type { TestDrive } from '../sim/testDrive.ts'
import { askWorkerBug, setBugSink, watchSim } from '../sim/testDriveStore.ts'

/**
 * The bug recorder in the game (task 10, phase 0; PERF_PHYSICS_REVAMP decision 3), in a dev build or with `?debug` in the
 * address: the simulation is recorded all the time (src/sim/bugRecorder.ts) and watched (src/sim/watchdog.ts). When the
 * watchdog sees the car fall through the ground, launch, turn to NaN or get put somewhere by itself, the last 15 to 20 s
 * are sent to the dev server (apps/explorer/devReports.ts), which saves them in `docs/bugs/`, where a test plays each back
 * exactly. "Report a bug" in Settings saves one on demand. Off in a player's ordinary visit. With the physics in their
 * worker (perf revamp phase 6) the recorder and the watchdog run there (carWorkerCore.ts) and their recordings come here.
 */

export const BUG_RECORDER = import.meta.env.DEV || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))

interface BugState {
  /** Recordings sent this visit, and the last answer. */
  sent: number
  last: string | null
}
export const useBugs = create<BugState>(() => ({ sent: 0, last: null }))

let recorder: Recorder | null = null
let dog: Watchdog | null = null
let watched: TestDrive | null = null
let stop: (() => void) | null = null
/** When each kind was last sent: no more than one a kind every 30 s. */
const sentAt: Record<string, number> = {}

/** Starts recording and watching, if this is a dev build or `?debug`. Once a visit. */
export function startBugRecorder() {
  if (!BUG_RECORDER || stop) return
  setBugSink((rec, event) => {
    if (event) {
      const now = performance.now()
      if (now - (sentAt[event.kind] ?? -Infinity) <= 30_000) return
      sentAt[event.kind] = now
    }
    void send({ ...rec, note: { ...rec.note, userAgent: navigator.userAgent } })
  })
  stop = watchSim((sim) => {
    if (sim !== watched) {
      watched = sim
      recorder = new Recorder(sim)
      dog = new Watchdog(sim)
    }
    if (dog!.check()) {
      const e = dog!.events[dog!.events.length - 1]
      const now = performance.now()
      if (now - (sentAt[e.kind] ?? -Infinity) > 30_000) {
        sentAt[e.kind] = now
        void save(e.kind, e)
      }
    }
  })
}

/** Sends what is held now ("Report a bug" in Settings, or the watchdog). */
export async function save(kind: string, event?: WatchEvent) {
  if (askWorkerBug(kind, { ground: 'island', ...(event ? { event: { ...event } } : {}) })) return
  if (!recorder || recorder.seconds <= 0) return
  const rec: Recording = recorder.take(kind, {
    ground: 'island',
    ...(event ? { event: { ...event } } : {}),
    userAgent: navigator.userAgent,
  })
  await send(rec)
}

/** Posts a recording to the dev server, which saves it in `docs/bugs/`. */
async function send(rec: Recording) {
  try {
    const r = await fetch(new URL('__report/bug', location.href), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) })
    if (!r.ok) throw new Error(`the computer answered ${r.status}`)
    const { saved } = await r.json() as { saved: string }
    useBugs.setState((s) => ({ sent: s.sent + 1, last: `Saved ${saved}` }))
  } catch (e) {
    useBugs.setState({ last: `Not saved: ${e instanceof Error ? e.message : String(e)}` })
  }
}
