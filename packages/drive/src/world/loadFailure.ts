/**
 * A file's name changes with its contents (worldFiles.ts): one that is not there any more belongs to an older release than the site's.
 * Only another page helps, so the cover offers that (IslandCover.tsx).
 */
export const UPDATED = 'The site has been updated since this page was opened.'

/**
 * Why a part of the island (or the physics on it) could not be loaded, in words for whoever wanted to drive. The error itself goes to
 * the console.
 */
export function loadFailure(error: unknown, online = typeof navigator === 'undefined' || navigator.onLine !== false): string {
  if (!online) return 'You are offline, and the island is not on this device yet.'
  const said = error instanceof Error ? error.message : ''
  // three.js's loaders give the answer itself; fetch's readers write its number into the message.
  const status = (error as { response?: { status?: number } } | null)?.response?.status ?? Number(/\b[45]\d\d\b/.exec(said)?.[0] ?? 0)
  if (status === 404) return UPDATED
  if (status) return `The server could not send the island (error ${status}). It may work in a moment.`
  if (/memory|allocat|quota/i.test(said)) return 'There is not enough memory for the island. Closing other tabs may help.'
  // A dropped download: fetch says so in each browser's own words, and a picture only sends an event.
  if (!(error instanceof Error) || /fetch|network|load failed|connection/i.test(said)) return 'The connection dropped while the island was loading.'
  return 'The island could not be loaded.'
}
