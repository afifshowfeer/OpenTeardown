/**
 * What carries a vehicle's physics worker's messages (perf revamp phase 6; shared at the join, TRUCK.md phase 5): a browser
 * `Worker`, or a Node worker thread made to look like one (tests). The car's link (aster-a1 carLink.ts) and the truck's
 * (titan truckLink.ts) both talk through it.
 */
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((e: { data: unknown }) => void) | null
  /** A browser worker's: its script would not load, or threw outside the message handler. */
  onerror?: ((e: { message?: string }) => void) | null
  terminate?(): void
}

/** How long the worker may take to load the island and answer before the physics run on the page instead, ms (*provisional*). */
export const START_LIMIT_MS = 15000
