import { worldFile } from '@openteardown/drive/world/worldFiles.ts'

/** Served by apps/explorer/worldAssets.ts, relative to the page like the Draco decoder. */
export const WORLD_URL = 'worlds/aster-a1/'
/** Where one of its files is: a built site puts a hash of its contents in the name (worldFiles.ts). */
export const worldUrl = (file: string) => worldFile(WORLD_URL + file)

/**
 * One download per world file while the test drive opens: the drawing (World.tsx, `loadJson`) and the
 * physics (terrain.ts loadTerrain) both read some of the same files (scatter.json), and the dev server sends them
 * with `no-cache`, so two fetches would download twice. Each answer is kept for a short while and handed out as
 * clones; a failure is not kept, so whoever asks again (a Retry button, say) asks the server. No 3D code: the store imports it.
 */

/** How long an answer is kept for the other reader, ms. */
const KEEP_MS = 30_000

const cache = new Map<string, Promise<Response>>()

/**
 * `fetch`, shared: a second request for the same URL within half a minute gets a copy of the first's answer, and
 * then the answer is let go (two readers at most), so big files are not held in memory.
 */
export const worldFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const kept = cache.get(url)
  if (kept) {
    cache.delete(url)
    return (await kept).clone()
  }
  const response = fetch(input, init)
  cache.set(url, response)
  const drop = () => cache.get(url) === response && cache.delete(url)
  setTimeout(drop, KEEP_MS)
  response.then((r) => r.ok || drop(), drop)
  return (await response).clone()
}

/** One of the export's JSON files. */
export async function loadJson<T>(file: string): Promise<T> {
  // Shared with the physics' terrain loader, so a file both read is downloaded once.
  const r = await worldFetch(worldUrl(file))
  if (!r.ok) throw new Error(`${file}: ${r.status}`)
  const type = r.headers.get('content-type') ?? ''
  // A dev server answers a missing file with the app's index.html.
  if (type.includes('text/html')) throw new Error(`${file}: not found`)
  return r.json() as Promise<T>
}
