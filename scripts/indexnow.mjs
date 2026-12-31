import { readdirSync } from 'node:fs'
import { SITE } from '../apps/explorer/src/address.ts'

/**
 * Tells Bing and the other search engines of IndexNow (not Google) which pages changed: those the live sitemap says changed since
 * yesterday. Run by .github/workflows/indexnow.yml once a release is live; `--dry` only prints them.
 *
 *   node --experimental-strip-types scripts/indexnow.mjs [--dry]
 *
 * The key is no secret: the file of that name on the site shows that the sender may speak for it.
 */
const key = readdirSync(new URL('../apps/explorer/public/', import.meta.url)).find((f) => /^[0-9a-f]{32}\.txt$/.test(f))?.slice(0, -4)
if (!key) throw new Error('There is no key file in apps/explorer/public')
const read = async (path) => {
  const answer = await fetch(SITE + path, { signal: AbortSignal.timeout(20_000) })
  if (!answer.ok) throw new Error(`${SITE}${path}: ${answer.status}`)
  return answer.text()
}
const since = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
const pages = [...(await read('sitemap.xml')).matchAll(/<loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/g)]
const changed = pages.filter(([, , day]) => day >= since).map(([, page]) => page)
console.log(`${changed.length} of ${pages.length} pages changed since ${since}`, changed)
if (!changed.length || process.argv.includes('--dry')) process.exit()
if ((await read(`${key}.txt`)).trim() !== key) throw new Error('The key is not on the site')
const answer = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(20_000),
  body: JSON.stringify({ host: new URL(SITE).host, key, keyLocation: `${SITE}${key}.txt`, urlList: changed }),
})
if (!answer.ok) throw new Error(`IndexNow: ${answer.status} ${await answer.text()}`)
console.log(`IndexNow: ${answer.status}`)
