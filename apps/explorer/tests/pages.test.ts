import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { modelsList, pagesOf, readPacks, sitemapOf, startPage, writePage } from '../pages.ts'
import { readAddress, SITE } from '../src/address.ts'

// The pages the build writes for search engines, link previews and readers without JavaScript (pages.ts): one for each model and
// each of its working views, from the packs alone.

const packs = readPacks()
const models = packs.map((p) => p.card)
const pages = pagesOf(packs)
const template = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const start = startPage(template, packs)
const written = pages.map((page) => ({ page, html: writePage(start, page) }))

const one = (html: string, what: RegExp) => {
  const all = [...html.matchAll(new RegExp(what, 'g'))]
  assert.equal(all.length, 1, `${what} is there ${all.length} times`)
  return all[0][1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}
const main = (html: string) => html.match(/<main class="ot-static">([^]*)<\/main>/)![1]
const words = (html: string) => main(html).replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean)
/** The links to the site's own pages, in full, as a browser finds them: from the folder the page's `<base>` names. */
const links = (html: string, path: string) => {
  const base = new URL(one(html, /<base href="([^"]*)" \/>/), SITE + path)
  return [...main(html).matchAll(/<a href="([^"]*)"/g)].map((m) => new URL(m[1], base).href).filter((href) => href.startsWith(SITE))
}

test('a page for each model and each of its working views', () => {
  assert.equal(pages.length, models.reduce((n, m) => n + 1 + m.pages.length, 0))
  assert.equal(new Set(pages.map((p) => p.path)).size, pages.length)
  for (const { path, model } of pages) assert.equal(readAddress(SITE + path, SITE, models).model, model)
})

test('each has its own title, description, address and heading, in the lengths search results show', () => {
  const seen = new Set([one(start, /<title>([^<]*)<\/title>/), one(start, /<meta name="description" content="([^"]*)" \/>/)])
  for (const { page, html } of written) {
    const title = one(html, /<title>([^<]*)<\/title>/)
    const description = one(html, /<meta name="description" content="([^"]*)" \/>/)
    for (const own of [title, description]) {
      assert.ok(!seen.has(own), `${page.path}: "${own}" is another page's too`)
      seen.add(own)
    }
    assert.ok(title.length <= 66, `${title}: ${title.length} letters`)
    assert.ok(description.length >= 70 && description.length <= 160, `${page.path}: a description of ${description.length} letters`)
    assert.equal(one(html, /<link rel="canonical" href="([^"]*)" \/>/), SITE + page.path)
    assert.equal(one(html, /<h1>([^<]*)<\/h1>/), title.replace(' | OpenTeardown', ''))
  }
})

test('the link preview says what the page says', () => {
  for (const { page, html } of written) {
    const meta = (name: string) => one(html, new RegExp(`<meta ${name} content="([^"]*)" />`))
    assert.equal(meta('property="og:url"'), SITE + page.path)
    assert.equal(`${meta('property="og:title"')} | OpenTeardown`, page.title)
    assert.equal(meta('name="twitter:title"'), meta('property="og:title"'))
    for (const name of ['property="og:description"', 'name="twitter:description"']) assert.equal(meta(name), page.description)
    assert.equal(meta('name="twitter:image"'), meta('property="og:image"'))
    assert.ok(meta('property="og:image"').startsWith(SITE), 'the picture\'s address in full')
  }
})

test('everything a page names is found from the site\'s folder', () => {
  for (const { page, html } of written) {
    assert.equal(new URL(one(html, /<base href="([^"]*)" \/>/), SITE + page.path).href, SITE, page.path)
    // What a web server sends for a folder without its last slash, and what the service worker sends for any address, is put right by
    // the script after it.
    assert.ok(html.indexOf('<base ') < html.search(/<(?:link|script)\b/), page.path)
  }
})

test('the site\'s folder is worked out from the address, wherever a page is served', () => {
  const script = one(start, /<script>([^<]*)<\/script>/)
  const folder = (pathname: string) => {
    const base = { href: '' }
    new Function('document', 'location', script)({ querySelector: () => base }, { pathname })
    return base.href
  }
  for (const root of ['/', '/OpenTeardown/']) {
    assert.equal(folder(root), root)
    for (const { path } of pages) {
      assert.equal(folder(root + path), root)
      assert.equal(folder((root + path).slice(0, -1)), root, 'without the last slash')
    }
  }
})

test('the words are there without the app, and say that the figures are illustrative', () => {
  for (const { page, html } of written) {
    const count = words(html).length
    assert.ok(count >= 250, `${page.path}: only ${count} words`)
    const pack = packs.find((p) => p.card.id === page.model)!
    if (/class="figures"/.test(main(html))) assert.ok(main(html).includes(pack.data.model.notice!), page.path)
  }
  for (const { card } of packs) assert.ok(main(start).includes(card.name))
})

test('the sections of pages.json stand on their page, under their headings', () => {
  let seen = 0
  for (const { card, words: own } of packs) for (const [path, { sections = [] }] of Object.entries(own.views ?? {})) {
    const { html } = written.find(({ page }) => page.path === `${card.id}/${path}/`)!
    for (const { heading, text } of sections) {
      assert.ok(main(html).includes(`<h2>${heading}</h2>`), `${path}: ${heading}`)
      assert.ok(text.length, `${path}: nothing under "${heading}"`)
      seen++
    }
  }
  assert.ok(seen > 0)
})

test('every page can be reached from the start page, and no link leads nowhere', () => {
  const known = new Set([SITE, ...pages.map((p) => SITE + p.path)])
  const from = new Map([[SITE, links(start, '')], ...written.map(({ page, html }) => [SITE + page.path, links(html, page.path)] as [string, string[]])])
  for (const [page, to] of from) for (const href of to) assert.ok(known.has(href), `${page}: ${href}`)
  const reached = new Set([SITE])
  for (const page of reached) from.get(page)!.forEach((to) => reached.add(to)) // a Set hands out what is added on the way
  assert.deepEqual([...known].filter((page) => !reached.has(page)), [])
})

test('the structured data can be read, and names the page and its place', () => {
  for (const { page, html } of written) {
    const { '@graph': [item, crumbs] } = JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)![1])
    assert.equal(item['@type'], 'LearningResource')
    assert.equal(item.url, SITE + page.path)
    assert.equal(item.description, page.description)
    assert.equal(crumbs['@type'], 'BreadcrumbList')
    assert.deepEqual(crumbs.itemListElement.map((c: { position: number }) => c.position), crumbs.itemListElement.map((_: unknown, i: number) => i + 1))
    assert.equal(crumbs.itemListElement[0].item, SITE)
    assert.equal(crumbs.itemListElement.at(-1).item, SITE + page.path)
  }
})

test('the sitemap holds them all, with a day only where there is one', () => {
  const map = sitemapOf([{ path: 'a/', changed: '2026-01-02' }, { path: 'b/', changed: '2026-03-01' }])
  assert.match(map, new RegExp(`<url><loc>${SITE}</loc><lastmod>2026-03-01</lastmod></url>`), 'the start page is as new as the newest')
  assert.match(map, new RegExp(`<url><loc>${SITE}a/</loc><lastmod>2026-01-02</lastmod></url>`))
  assert.doesNotMatch(sitemapOf([{ path: 'a/', changed: null }]), /lastmod/)
  assert.equal(sitemapOf(pages).match(/<loc>/g)!.length, pages.length + 1)
})

test('a new pack needs no more than its card and its data', () => {
  const [{ folder, data }] = packs
  const card = { id: 'loader', name: 'Loader', kind: 'Heavy equipment', what: 'a wheel loader', summary: 'A wheel <loader> & its "bucket".', pages: [{ view: 'lift', path: 'lift', name: 'Lift', title: 'How a loader lifts, in 3D' }] }
  const all = [...packs, { card, folder, data, words: {}, changed: null }]
  const page = startPage(template, all)
  assert.ok(modelsList(all).includes('A wheel &lt;loader&gt; &amp; its &quot;bucket&quot;.'))
  const own = pagesOf(all).filter((p) => p.model === 'loader')
  assert.deepEqual(own.map((p) => p.path), ['loader/', 'loader/lift/'])
  for (const p of own) assert.equal(one(writePage(page, p), /<meta name="description" content="([^"]*)" \/>/), card.summary)
  assert.ok(pagesOf(all).every((p) => p.model === 'loader' || p.words.includes('<a href="loader/">Loader</a>')), 'the others lead to it')
})

test('line endings make no difference', () => {
  const windows = startPage(template.replace(/\n/g, '\r\n'), packs)
  assert.equal(writePage(windows, pages[1]).replace(/\r\n/g, '\n'), writePage(start, pages[1]))
})
