/**
 * Builds the listening page, one file that needs nothing else: `node docs/sound/page.mjs <out folder>`. If the folder holds
 * real-start.wav and real-away.wav (a real small three, only to compare), they go in as well. About a minute, in an installed Chrome.
 *
 * 1. Records today's sound from the game's own code (page/today.ts).  2. Bundles the page and its worker.
 * 3. Matches the sounds' loudness, each over all eight moments, and checks nothing clips.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { openChrome, sleep } from '../revamp/chrome.mjs'

const here = fileURLToPath(new URL('.', import.meta.url)), out = resolve(process.argv[2] ?? '.')
/** The loudness every sound is brought to, LUFS: low enough that the loudest moment keeps its peaks. */
const TARGET = -19
const tmp = mkdtempSync(join(tmpdir(), 'listen-'))
mkdirSync(out, { recursive: true })
const json = (f) => JSON.parse(readFileSync(join(here, 'data', f), 'utf8'))
const tracks = json('tracks.json'), samples = json('samples.json')
const quiet = { configFile: false, logLevel: 'error' }
const bundle = async (entry) => {
  const r = await build({ ...quiet, build: { write: false, minify: false, target: 'es2022', lib: { entry: join(here, 'page', entry), formats: ['iife'], name: 'x' } } })
  return [r].flat()[0].output[0].code
}
await build({ ...quiet, root: join(here, 'page'), base: './', worker: { format: 'es' }, build: { outDir: tmp, emptyOutDir: true, target: 'es2022', rollupOptions: { input: join(here, 'page/today.html') } } })
const worker = await bundle('worker.ts'), code = await bundle('listen.ts')
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' }
const server = createServer((q, s) => {
  const f = join(tmp, decodeURIComponent(new URL(q.url, 'http://x').pathname))
  if (!f.startsWith(tmp) || !existsSync(f)) return s.writeHead(404).end()
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const at = `http://127.0.0.1:${server.address().port}`
const chrome = await openChrome({ size: [900, 800, 1] })
const go = async (page, ready) => {
  await chrome.send('Page.navigate', { url: `${at}/${page}` })
  for (let i = 0; i < 100; i++) {
    await sleep(200)
    if (await chrome.js(`typeof ${ready} === 'function'`)) return
  }
  throw new Error(`${page} did not start: ${chrome.log?.join('\n')}`)
}
try {
  await go('today.html', 'globalThis.record')
  const today = {}, real = {}
  for (const t of tracks) for (const place of ['outside', 'cab']) {
    const r = await chrome.js(`record(${JSON.stringify(t)}, ${place === 'cab'})`)
    today[`${t.id} ${place}`] = { aac: r.aac }
    console.log(`today, ${t.id}, ${place}: peak ${r.peak.toFixed(2)}, ${r.seconds.toFixed(1)} s, ${Math.round(r.aac.length / 1365)} KB`)
  }
  for (const [id, seconds] of [['start', 10.5], ['away', 10.5]]) {
    const f = join(out, `real-${id}.wav`)
    if (!existsSync(f)) continue
    const r = await chrome.js(`clip(${JSON.stringify(readFileSync(f).toString('base64'))}, 0, ${seconds})`)
    real[id] = { aac: r.aac }
  }
  const page = (levels) => {
    const data = JSON.stringify({ tracks, samples, today, real, levels, worker }).replaceAll('<', '\\u003c')
    return readFileSync(join(here, 'page/listen.html'), 'utf8').replace('<!--DATA-->', () => data).replace('<!--CODE-->', () => `{\n${code.replaceAll('</script', '<\\/script')}\n}`)
  }
  writeFileSync(join(tmp, 'listen.html'), page({}))
  await go('listen.html', 'globalThis.__loud')
  const levels = {}, sounds = ['today', 'real', 'smooth', 'sport'], ids = tracks.map((t) => t.id)
  let worst = 0
  for (const place of ['outside', 'cab']) for (const s of [...sounds, 'car']) {
    const m = s === 'car' ? Object.keys(real) : ids
    if (!m.length) continue
    const r = await chrome.js(`__loud('${s}', ${JSON.stringify(m)}, '${place}')`)
    const g = 10 ** ((TARGET - r.lufs) / 20)
    levels[`${s} ${place}`] = Math.round(g * 1000) / 1000
    worst = Math.max(worst, r.peak * g)
    console.log(`${s}, ${place}: ${r.lufs.toFixed(1)} LUFS, times ${g.toFixed(2)}, peak then ${(r.peak * g).toFixed(2)}`)
  }
  if (worst > 0.99) console.warn(`The loudest peak is ${worst.toFixed(2)}: lower TARGET.`)
  writeFileSync(join(out, 'listen.html'), page(levels))
  console.log(`${join(out, 'listen.html')}, ${(page(levels).length / 1e6).toFixed(1)} MB`)
} finally {
  await chrome.close()
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(0)
