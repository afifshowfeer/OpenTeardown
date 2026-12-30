import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, readdirSync } from 'node:fs'
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { worldFile } from '@openteardown/drive/world/worldFiles.ts'

/** The module the build's list of hashes takes the place of (packages/drive). */
const HASHES_MODULE = '/drive/src/world/worldHashes.ts'

/** The files of a world the site gets, as its own list has them (world.json `files`): the tests' probes.json, 4 MB, is not in it. */
function filesOf(dir: string) {
  const { files } = JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8')) as { files?: Record<string, number> }
  const all = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/')).sort()
  if (!files) return { files: all, left: [] }
  return { files: ['world.json', ...Object.keys(files)], left: all.filter((f) => f !== 'world.json' && !(f in files)) }
}

/** Hashes of the contents of each world's files, by address under `worlds/`; the folders do not change while the site is built. */
const known = new Map<string, Record<string, string>>()
function hashesOf(folders: Record<string, string>) {
  const out: Record<string, string> = {}
  for (const [url, dir] of Object.entries(folders)) {
    if (!existsSync(join(dir, 'world.json'))) continue
    let hashes = known.get(dir)
    if (!hashes) {
      hashes = Object.fromEntries(filesOf(dir).files.map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex').slice(0, 8)]))
      known.set(dir, hashes)
    }
    for (const [f, hash] of Object.entries(hashes)) out[`${url.replace(/^worlds\//, '')}/${f}`] = hash
  }
  return out
}

/**
 * Tells the site's scripts the names its worlds' files are served under (packages/drive's worldFiles.ts). The physics workers
 * are built on their own, so they need it too (`worker.plugins`). In dev the files keep their own names.
 */
export function worldNames(folders: Record<string, string>): Plugin {
  return {
    name: 'openteardown-world-names',
    apply: 'build',
    load(id) {
      if (id.split(sep).join('/').endsWith(HASHES_MODULE)) return `export const HASHES = ${JSON.stringify(hashesOf(folders))}`
    },
  }
}

/**
 * Serves big generated folders (a model's world export) at a URL of the site without putting them in the bundle:
 * in dev from where they are, and on `vite build` copied into the output at the same relative URL (the site uses
 * base './', so a page fetches `worlds/<id>/world.json` next to its index.html), each with a hash of its contents in its name
 * (worldNames). They are fetched only when a view
 * asks for them, so the explorer's first load does not grow. A missing folder is skipped with a note: the build
 * still succeeds and the view says its world is not built.
 */
export function worldAssets(folders: Record<string, string>): Plugin {
  let outDir = ''
  let building = false
  const TYPES: Record<string, string> = {
    '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2',
  }
  return {
    name: 'openteardown-world-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      building = config.command === 'build'
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0])
        for (const [url, dir] of Object.entries(folders)) {
          const prefix = `/${url}/`
          if (!path.startsWith(prefix)) continue
          const file = normalize(join(dir, path.slice(prefix.length)))
          // Nothing outside the folder, whatever the URL says.
          if (!file.startsWith(normalize(dir) + sep) || !existsSync(file) || !statSync(file).isFile()) {
            res.statusCode = 404
            res.end('not found')
            return
          }
          res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
          res.setHeader('Content-Length', statSync(file).size)
          res.setHeader('Cache-Control', 'no-cache')
          createReadStream(file).pipe(res)
          return
        }
        next()
      })
    },
    closeBundle() {
      if (!building) return
      const hashes = hashesOf(folders)
      for (const [url, dir] of Object.entries(folders)) {
        if (!existsSync(join(dir, 'world.json'))) {
          console.warn(`[world-assets] ${dir} has no world.json: ${url}/ is left out (the view will say it is not built)`)
          continue
        }
        const { files, left } = filesOf(dir)
        for (const file of files) {
          const to = join(outDir, worldFile(`${url}/${file}`, hashes))
          mkdirSync(dirname(to), { recursive: true })
          copyFileSync(join(dir, file), to)
        }
        console.log(`[world-assets] ${url}/: ${files.length} files${left.length ? `; not on the world's own list, so left out: ${left.join(', ')}` : ''}`)
      }
    },
  }
}
