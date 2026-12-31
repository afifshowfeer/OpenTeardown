import assert from 'node:assert/strict'
import { sleep } from './browser.mjs'

/** The checks of the pages without the island. Each is a name and what to do; run.mjs says what they are given. */

const MODELS = [['aster-a1', 'Aster A1'], ['titan', 'Titan']]
const TITLE = `document.querySelector('.slide:not([inert]) h1')?.textContent`

export const explorer = [
  ...MODELS.map(([id, name]) => [`The ${name} stands on its page, and nothing is drawn while nobody touches it`, async ({ open }) => {
    const page = await open()
    await page.go(`/${id}/`)
    await page.settled()
    assert.equal(await page.js(TITLE), name)
    const detail = await page.detail()
    assert.ok(detail > 0.02, `it is not to be seen: ${(100 * detail).toFixed(1)} % of the picture has an edge in it`)
    const before = await page.js('__seen.draws')
    await sleep(2000)
    assert.equal(await page.js('__seen.draws') - before, 0, 'draw calls in two seconds at rest')
  }]),

  ['The arrow brings the truck under its own address, and Back the car', async ({ open }) => {
    const page = await open()
    await page.go('/')
    await page.settled()
    await page.press('.slide:not([inert]) .turn.next')
    await page.until(`${TITLE} === 'Titan' && location.pathname === '/titan/'`, 'the truck')
    await page.settled()
    await page.js('history.back()')
    await page.until(`${TITLE} === 'Aster A1' && location.pathname === '/'`, 'the car again')
    await page.settled()
  }],

  ...MODELS.map(([id, name]) => [`Every working view of the ${name} opens under an address of its own, and Escape leaves the model as it was`, async ({ open }) => {
    const page = await open()
    await page.go(`/${id}/`)
    await page.settled()
    const views = await page.js(`[...document.querySelectorAll('.system:not(.featured)')].map((e) => e.dataset.view)`)
    assert.ok(views.length >= 7, `only ${views.length} views`)
    const before = await page.view()
    // Lights twice: it has light of its own, and once its code is there it comes in another order than the first time.
    for (const view of [...views, 'lights']) {
      await page.press(`[data-view=${view}]`)
      await page.until(`!!document.querySelector('[data-view-exit]') && /^\\/${id}\\/[a-z-]+\\/$/.test(location.pathname)`, `the ${view} view`)
      await sleep(1000)
      await page.key('Escape')
      await page.until(`!document.querySelector('[data-view-exit]') && location.pathname === '/${id}/'`, `the way back from the ${view} view`)
    }
    await page.settled()
    const changed = await page.difference(before, await page.view())
    assert.ok(changed < 0.01, `${(100 * changed).toFixed(1)} % of the picture is not as it was before the views`)
  }]),

  ['Without 3D every page keeps its own words, title, address and links, and the parts list opens', async ({ open }) => {
    const page = await open('phone', { switches: ['--disable-3d-apis'] })
    await page.go('/')
    await page.until(`!!document.querySelector('.start-note button')`, 'the start page')
    const paths = await page.js(`fetch('/sitemap.xml').then((r) => r.text()).then((t) => [...t.matchAll(/<loc>([^<]*)/g)].map((m) => new URL(m[1]).pathname))`)
    assert.ok(paths.length >= 20, `only ${paths.length} pages in the sitemap`)
    /** What a search engine takes from a page: `root` is the page as it stands, or as it was sent. */
    const read = `((root) => ({ title: root.title, address: root.querySelector('link[rel=canonical]').getAttribute('href'),
      heading: root.querySelector('.ot-static h1')?.textContent, links: [...root.querySelectorAll('.ot-static a')].map((a) => a.getAttribute('href')),
      words: [...root.querySelectorAll('.ot-static > :not(.start-note, noscript)')].map((e) => e.textContent).join(' ') }))`
    for (const path of paths) {
      await page.go(path)
      await page.until(`location.pathname === '${path}' && !!document.querySelector('.start-note button')`, path)
      const sent = await page.js(`fetch(location.href).then((r) => r.text()).then((t) => ${read}(new DOMParser().parseFromString(t, 'text/html')))`)
      assert.deepEqual(await page.js(`${read}(document)`), sent, path)
      assert.equal(new URL(sent.address).pathname, path)
      assert.ok(sent.links.length > 5, `${path}: ${sent.links.length} links`)
    }
    assert.ok(await page.js(`(scrollTo(0, 1e6), scrollY > 0 || document.documentElement.scrollHeight <= innerHeight)`), 'the text cannot be scrolled')
    await page.press('.start-note button')
    await page.until(`!!document.querySelector('.slide h1') && !document.querySelector('.ot-static')`, 'the parts list')
    return `${paths.length} pages`
  }],

  ['About shows the words of the page that is open, which are there from the start, and Escape closes nothing else', async ({ open }) => {
    const page = await open('phone')
    await page.go('/titan/gearbox/')
    await page.until(`!!document.querySelector('[data-view-exit]')`, 'the gearbox')
    const heading = `document.querySelector('.about-words h1')?.textContent`, shown = `document.querySelector('.about').open`
    assert.match(await page.js(heading), /18-speed/)
    assert.ok(await page.js(`document.querySelectorAll('.about-words a[href]').length > 5 && !${shown}`), 'the links, unopened')
    await page.press('[aria-label=About]')
    await page.until(shown, 'the words')
    assert.deepEqual(await page.cramped().then((all) => all.filter((e) => /^Close/.test(e))), [])
    await page.key('Escape')
    await page.until(`!${shown}`, 'the way back')
    assert.ok(await page.js(`!!document.querySelector('[data-view-exit]')`), 'the view was closed too')
    await page.key('Escape')
    await page.until(`location.pathname === '/titan/'`, 'the truck')
    await page.press('[aria-label=About]')
    await page.until(`/^Titan/.test(${heading})`, 'the words of the truck')
    await page.press('.about-close')
    await page.until(`!${shown}`, 'the way back')
  }],

  ['A link to a part opens it', async ({ open }) => {
    const page = await open()
    await page.go('/titan/?part=gearbox')
    await page.until(`document.querySelector('aside h2')?.textContent === 'Gearbox'`, 'what there is to say of the gearbox')
  }],

  ['A model that does not come says so, and Try again brings it', async ({ open }) => {
    const page = await open('computer', { expected: /model|Failed to load/i })
    await page.refuse(/model[^/]*\.glb/)
    await page.go('/aster-a1/')
    await page.until(`[...document.querySelectorAll('button')].some((e) => e.innerText === 'Try again')`, 'the message')
    await page.refuse(null)
    await page.press('button', 'Try again')
    await page.settled()
  }],

  ['When the browser takes the graphics away, a button brings the picture back', async ({ open }) => {
    const page = await open()
    await page.go('/')
    await page.settled()
    await page.js(`document.querySelector('.slide canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`)
    await page.until(`!!document.querySelector('.graphics-lost button')`, 'the message')
    const before = await page.js('__seen.draws')
    await page.press('.graphics-lost button')
    await page.until(`!document.querySelector('.graphics-lost') && __seen.draws > ${before} + 20`, 'the picture')
    await page.settled()
    assert.ok(await page.detail() > 0.02, 'the car is not to be seen')
  }],

  ['After one visit the site opens with the network gone', async ({ open, serve }) => {
    const { site, stop } = await serve()
    // The page's own words, there until the explorer starts, have a picture that is not worth keeping.
    const page = await open('computer', { site, expected: /og-image/ })
    await page.go('/')
    await page.settled()
    await page.until(`navigator.serviceWorker.ready.then((r) => r.active.state === 'activated')`, 'the offline copy')
    await stop()
    await page.go('/aster-a1/brakes/')
    await page.until(`!!document.querySelector('[data-view-exit]')`, 'the brakes')
    assert.ok(await page.detail() > 0.02, 'the car is not to be seen')
  }],

  ...[['phone', 'a phone'], ['turned', 'a phone on its side']].map(([screen, name]) => [`On ${name} every button takes a thumb`, async ({ open }) => {
    const page = await open(screen)
    for (const address of ['/', '/titan/', '/aster-a1/brakes/', '/titan/air-brakes/']) {
      await page.go(address)
      await page.until(`!!document.querySelector('.slide canvas') && !document.querySelector('.loading') && __seen.draws > 20`, address)
      if (/brakes/.test(address)) await page.until(`!!document.querySelector('[data-view-exit]')`, address)
      await sleep(1000)
      assert.deepEqual(await page.cramped(), [], address)
    }
  }]),
]
