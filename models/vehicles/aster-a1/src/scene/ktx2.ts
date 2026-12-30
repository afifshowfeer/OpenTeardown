import type { CompressedTexture, WebGLRenderer } from 'three'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'

/**
 * One loader for every .ktx2 texture, the car's and the island's. Each loader keeps web workers of its own (and three.js warns
 * of a second one), so this one is made when a texture is asked for and stopped a little after the last one is in.
 */

/** Where the site serves the Basis transcoder (apps/explorer/public/basis: three's own copy). */
const TRANSCODER = 'basis/'
/** Kept this long for the next texture, ms. */
const REST_MS = 5000

let loader: KTX2Loader | null = null
let loading = 0
let rest: ReturnType<typeof setTimeout> | undefined

/** Loads the texture at `url`, on at most `workers` workers; with `behind` the browser fetches it after all else the page asks for. */
export async function loadKtx2(url: string, renderer: WebGLRenderer, workers = 2, behind = false): Promise<CompressedTexture> {
  clearTimeout(rest)
  loader ??= new KTX2Loader().setTranscoderPath(TRANSCODER).detectSupport(renderer)
  loader.setWorkerLimit(workers)
  loading++
  try {
    if (!behind) return await loader.loadAsync(url)
    const answer = await fetch(url, { priority: 'low' })
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`)
    const data = await answer.arrayBuffer()
    return await new Promise<CompressedTexture>((done, failed) => loader!.parse(data, done, failed))
  } finally {
    loading--
    if (!loading) {
      rest = setTimeout(() => {
        loader?.dispose()
        loader = null
      }, REST_MS)
    }
  }
}
