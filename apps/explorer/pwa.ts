import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/**
 * Makes the built site installable and able to open offline: after `vite build` writes `sw.js` from
 * `serviceWorker.js`, with the list of the build's files to pre-cache (all but the worlds and textures, which are
 * cached as they are used, and source maps) and a version hashed from their contents. The manifest and icons are in `public/`;
 * `src/install.ts` registers the worker. Nothing happens in dev, where a worker's cache would only get in the way.
 */
export function serviceWorker(): Plugin {
  let outDir = ''
  let building = false
  return {
    name: 'openteardown-service-worker',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      building = config.command === 'build'
    },
    closeBundle() {
      if (!building) return
      const files: string[] = []
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const file = join(dir, name)
          const rel = relative(outDir, file).split(sep).join('/')
          if (statSync(file).isDirectory()) {
            if (rel !== 'worlds') walk(file)
          // Textures come in two sizes, of which a device loads one: cached as they are used, not on install.
          } else if (rel !== 'sw.js' && !rel.endsWith('.map') && !rel.endsWith('.ktx2')) files.push(rel)
        }
      }
      walk(outDir)
      files.sort()
      const hash = createHash('sha256')
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)))
      const version = hash.digest('hex').slice(0, 12)
      const shell = ['./', ...files.filter((f) => f !== 'index.html'), 'index.html']
      const source = readFileSync(fileURLToPath(new URL('./serviceWorker.js', import.meta.url)), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace('__SHELL__', JSON.stringify(shell))
      writeFileSync(join(outDir, 'sw.js'), source)
      console.log(`[service-worker] sw.js: ${shell.length} files pre-cached, version ${version}`)
    },
  }
}
