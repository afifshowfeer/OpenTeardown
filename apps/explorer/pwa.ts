import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'
import type { Plugin } from 'vite'

/** The files of a built site, by when the service worker stores them (serviceWorker.js says what it does with each list). */
export interface OfflineCopy {
  needed: string[]
  later: string[]
  used: string[]
}

/** For search engines, link previews and reading the code: never stored. A page in a folder is answered with the start page when offline. */
const LEFT_OUT = /^(sw\.js|robots\.txt|sitemap\.xml|[0-9a-f]{32}\.txt|.+\.map|.+\/(index\.html|page\.jpg))$/

/**
 * Sorts a built site's files into the lists of its offline copy. `madeFrom` tells the source files of one, from the top of the
 * repository (none for the workers' scripts and what is copied from public/); `first` is the folder of the model the site opens with.
 * Whatever no rule names is needed, so a new kind of file works offline from the start and shows in the build's sizes.
 */
export function offlineCopy(files: string[], madeFrom: (file: string) => string[], first: string): OfflineCopy {
  const copy: OfflineCopy = { needed: [], later: [], used: [] }
  for (const file of [...files].sort()) {
    if (LEFT_OUT.test(file)) continue
    const from = madeFrom(file)
    const models = from.filter((f) => f.startsWith('models/'))
    // The island is big, textures come in two sizes of which a device loads one, and no view needs a picture (webp, jpg) to work.
    // Three.js's loaders name decoders of their own, which the build then adds though the site uses those in public/; and of these,
    // draco_decoder.js is only for browsers without WebAssembly.
    if (/^worlds\/|\.(ktx2|webp|jpe?g)$|^draco\/draco_decoder\.js$/.test(file) || (from.length && from.every((f) => f.includes('/jsm/libs/')))) copy.used.push(file)
    // The other models' own files, and sounds, which play once a view that has them is open.
    else if (/\.wav$/.test(file) || (models.length && !models.some((f) => f.startsWith(`${first}/`)))) copy.later.push(file)
    // The start page goes by the site's address: some hosts answer index.html with a redirect, which cannot be stored as a page.
    else copy.needed.push(file === 'index.html' ? './' : file)
  }
  return copy
}

/** The service worker's script for one build. */
export function workerScript(version: string, copy: OfflineCopy) {
  return readFileSync(fileURLToPath(new URL('./serviceWorker.js', import.meta.url)), 'utf8')
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('__NEEDED__', JSON.stringify(copy.needed))
    .replace('__LATER__', JSON.stringify(copy.later))
    .replace('__USED__', JSON.stringify(copy.used))
}

/**
 * Makes the built site installable and able to open offline: after `vite build` writes `sw.js` from `serviceWorker.js`, with the
 * lists of the build's files (offlineCopy) and a version hashed from their contents, and prints what each list comes to. It has to be
 * the last plugin, after those that add files to the finished build. The manifest and icons are in `public/`; `src/install.ts`
 * registers the worker. Nothing happens in dev, where a worker's cache would only get in the way.
 */
export function serviceWorker({ first }: { first: string }): Plugin {
  const top = fileURLToPath(new URL('../..', import.meta.url))
  let root = ''
  let outDir = ''
  let building = false
  const sources = new Map<string, string[]>()
  return {
    name: 'openteardown-service-worker',
    configResolved(config) {
      root = config.root
      outDir = resolve(config.root, config.build.outDir)
      building = config.command === 'build'
    },
    generateBundle(_options, bundle) {
      for (const [file, made] of Object.entries(bundle)) {
        const from = made.type === 'chunk' ? made.moduleIds : made.originalFileNames
        sources.set(file, from.map((f) => relative(top, resolve(root, f)).split(sep).join('/')))
      }
    },
    closeBundle() {
      if (!building) return
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
        .map((e) => relative(outDir, join(e.parentPath, e.name)).split(sep).join('/'))
      const copy = offlineCopy(files, (file) => sources.get(file) ?? [], first)
      const at = (file: string) => join(outDir, file === './' ? 'index.html' : file)
      const hash = createHash('sha256')
      // The island's names carry its contents (worldAssets.ts).
      for (const f of [...copy.needed, ...copy.later, ...copy.used]) hash.update(f).update(f.startsWith('worlds/') ? '' : readFileSync(at(f)))
      const version = hash.digest('hex').slice(0, 12)
      writeFileSync(join(outDir, 'sw.js'), workerScript(version, copy))
      const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
      const sent = (list: string[]) => list.reduce((sum, f) =>
        sum + brotliCompressSync(readFileSync(at(f)), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length, 0)
      const island = copy.used.filter((f) => f.startsWith('worlds/'))
      console.log(`[service-worker] sw.js, version ${version}: ${copy.needed.length} files needed (about ${mb(sent(copy.needed))} to download), ` +
        `${copy.later.length} later (${mb(sent(copy.later))}), ${copy.used.length - island.length} and the island's ${island.length} ` +
        `(${mb(island.reduce((sum, f) => sum + statSync(at(f)).size, 0))} on disk) when used`)
    },
  }
}
