import { createReadStream, existsSync, statSync, cpSync } from 'node:fs'
import { extname, join, normalize, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Serves big generated folders (a model's world export) at a URL of the site without putting them in the bundle:
 * in dev from where they are, and on `vite build` copied into the output at the same relative URL (the site uses
 * base './', so a page fetches `worlds/<id>/world.json` next to its index.html). They are fetched only when a view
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
      for (const [url, dir] of Object.entries(folders)) {
        if (!existsSync(join(dir, 'world.json'))) {
          console.warn(`[world-assets] ${dir} has no world.json: ${url}/ is left out (the view will say it is not built)`)
          continue
        }
        cpSync(dir, join(outDir, url), { recursive: true })
      }
    },
  }
}
