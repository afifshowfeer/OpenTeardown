import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { openPage } from './browser.mjs'
import { drive } from './drive.mjs'
import { explorer } from './explorer.mjs'

/**
 * Opens the built site in a browser and tries what the other tests cannot: that the pages open, that a drive can be left and begun
 * again, that a lost connection has a way back. `npm run build` first, then
 *
 *   npm run check                      every check
 *   npm run check -- explorer          the pages without the island, which also a computer without a graphics chip can draw
 *   npm run check -- drive             the test drives: run these on a computer with a graphics chip, before a release
 *   npm run check -- "second drive"    the checks with these words in their names
 *
 * It uses the installed Chrome or Edge (CHROME: the path of another one; CHROME_ARGS: more switches for it). SITE=<address> checks a
 * site that is served already instead of the build. A check that fails leaves a picture of the page, and its path is printed.
 */

const words = process.argv.slice(2).join(' ')
const wanted = (group, checks) => (words === group ? checks : checks.filter(([name]) => name.toLowerCase().includes(words.toLowerCase())))
const quick = words === 'drive' ? [] : wanted('explorer', explorer), slow = words === 'explorer' ? [] : wanted('drive', drive)
const all = quick.length + slow.length
if (!all) throw new Error(`No check has "${words}" in its name.`)

/** A server of the built site: its address, and a way to pull its plug. */
async function serve() {
  const server = await preview({ configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)), logLevel: 'error', preview: { open: false, strictPort: false } })
  const stop = () => new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections() })
  return { site: server.resolvedUrls.local[0].replace(/\/$/, ''), stop }
}

const shared = process.env.SITE ? { site: process.env.SITE.replace(/\/$/, ''), stop() {} } : await serve()
const pictures = join(tmpdir(), 'openteardown-checks')
mkdirSync(pictures, { recursive: true })
let failed = 0
async function run([name, check]) {
  const began = Date.now(), pages = [], servers = []
  /** A page that is closed when the check is over; what it complains of fails the check, but for `expected` words. */
  const open = async (screen, { site = shared.site, expected, switches } = {}) => {
    const page = await openPage(site, screen, switches)
    pages.push({ page, expected })
    return page
  }
  const own = async () => { const s = await serve(); servers.push(s); return s }
  let note, error
  try {
    note = await check({ open, serve: own })
    for (const { page, expected } of pages) {
      const wrong = page.errors.filter((e) => !expected?.test(e))
      if (wrong.length) throw new Error(`the page complained: ${[...new Set(wrong)].slice(0, 3).join(' | ').slice(0, 600)}`)
    }
  } catch (e) { error = e }
  const seconds = `${Math.round((Date.now() - began) / 1000)} s`.padStart(6)
  if (error) {
    failed++
    const file = join(pictures, `${name.replace(/\W+/g, '-').slice(0, 60)}.png`)
    const kept = await pages[0]?.page.picture(file).then(() => `\n        picture: ${file}`, () => '')
    console.log(`FAILED${seconds}  ${name}\n        ${error.message}${kept ?? ''}`)
  } else console.log(`ok    ${seconds}  ${name}${note ? ` (${note})` : ''}`)
  for (const { page } of pages) await page.close()
  for (const s of servers) await s.stop()
}
/** The explorer's checks three at a time; the drives' one by one, because they look at how fast things go. */
const several = (list, atOnce) => Promise.all(Array.from({ length: atOnce }, async () => { while (list.length) await run(list.shift()) }))
await several(quick, 3)
await several(slow, 1)
await shared.stop()
console.log(failed ? `${failed} of ${all} checks failed` : `all ${all} checks passed`)
process.exit(failed ? 1 : 0)
