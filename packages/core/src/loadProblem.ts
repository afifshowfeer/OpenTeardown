/** Why a download failed, for whoever is waiting: a browser's own words for it ("Failed to fetch") differ and say little. */
export function loadProblem(error: unknown, online = typeof navigator === 'undefined' || navigator.onLine) {
  if (!online) return 'this device is offline'
  if (error instanceof SyntaxError) return 'its data could not be read'
  if (error instanceof TypeError) return 'the connection failed'
  return error instanceof Error ? error.message : String(error)
}
