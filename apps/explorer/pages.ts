import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import type { ModelCard } from '@openteardown/core/card'
import type { ModelFile, Spec } from '@openteardown/core/data'
import { addressOf, SITE, titleOf, whole, type Asked } from './src/address.ts'
import { MODELS } from './src/models.ts'

/**
 * The site's pages for search engines, link previews and readers without JavaScript: besides the start page (index.html), one
 * for each model and one for each of its working views, each in a folder of its own (`titan/driveline/index.html`), and the
 * sitemap that lists them. The explorer starts on what the page's address stands for (src/address.ts) and takes the place of
 * its words.
 *
 * All of it comes from the packs: `card.json` names the pages, `data.json` holds the parts and their figures, and `pages.json`
 * the words between them. A part has no page of its own: hundreds of short ones would only be in each other's way.
 */

/** pages.json: what a page says besides its parts' own descriptions. All of it may be left out. */
interface Words {
  /** For search results and link previews, about 150 letters. */
  description?: string
  /** Paragraphs. */
  text?: string[]
  /** More under headings of their own, for who wants to know more: best a question somebody would ask, and its answer. */
  sections?: { heading: string; text: string[] }[]
  /** The parts a view's page describes, by id. */
  parts?: string[]
}

interface Pack {
  card: ModelCard
  folder: string
  data: ModelFile
  words: { model?: Words; views?: Record<string, Words> }
  /** The day its content last changed, or null where git cannot say. */
  changed: string | null
}

export interface SitePage {
  /** Its folder on the site, `titan/driveline/`. */
  path: string
  title: string
  description: string
  /** The share picture: its file, or null for the site's own; and what it shows. */
  picture: { file: string | null; alt: string }
  /** The JSON-LD graph. */
  data: object[]
  /** What stands in `<main>`. */
  words: string
  /** The model whose code the page needs. */
  model: string
  changed: string | null
}

const text = (value: string | number) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** From the site's own folder, which every page names in its `<base>`. */
const link = (path: string, name: string) => `<a href="${path || './'}">${text(name)}</a>`
const paragraphs = (all: string[] = []) => all.map((p) => `<p>${text(p)}</p>`)
const list = (items: string[]) => ['<ul>', ...items.map((i) => `  <li>${i}</li>`), '</ul>']
const pathOf = (asked: Asked, models: ModelCard[]) => addressOf(asked, '', models)
/** A title without the site's name. */
const short = (title: string) => title.replace(/ \| OpenTeardown$/, '')

const require = createRequire(import.meta.url)
/** Whether two paths lead to one file: links between the packages, and Windows' two ways to write a drive, make them differ. */
const sameFile = (a: string, b: string) => existsSync(a) && realpathSync.native(a) === realpathSync.native(b)

/** The day any of these last changed, YYYY-MM-DD. In a shallow clone the oldest commit seems to hold everything: that one says nothing. */
function lastChange(folder: string, files: string[]) {
  const git = (...words: string[]) => execFileSync('git', words, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    const [day, parent] = git('log', '-1', '--format=%cs %P', '--', ...files).split(' ')
    return day && (parent || git('rev-parse', '--is-shallow-repository') === 'false') ? day : null
  } catch {
    return null
  }
}

function readPack(card: ModelCard): Pack {
  const folder = dirname(require.resolve(`@openteardown/${card.id}/card.json`))
  const json = (file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'))
  return {
    card, folder, data: json('data.json'), words: existsSync(join(folder, 'pages.json')) ? json('pages.json') : {},
    changed: lastChange(folder, ['card.json', 'pages.json', 'pages', 'data.json', 'model.glb', 'src']),
  }
}

/** The figure as the parts panel gives it: the unknown ones left out, and marked where it is not simply illustrative. */
function figure({ label, value, unit, status }: Spec) {
  if (value === null) return []
  const mark = status === 'illustrative' ? '' : ` (${status === 'secondary' ? 'secondary source' : status})`
  return [`${label}: ${value}${unit ? ` ${unit}` : ''}${mark}`]
}

function partWords({ data }: Pack, ids: string[] = []) {
  return ids.flatMap((id) => {
    const part = data.components.find((c) => c.id === id)
    if (!part) throw new Error(`pages.json of ${data.model.id}: there is no part ${id}`)
    const figures = part.specs.flatMap(figure)
    return [`<h3>${text(part.name)}</h3>`, `<p>${text(part.description)}</p>`, ...(figures.length ? [`<p class="figures">${text(figures.join(' · '))}</p>`] : [])]
  })
}

/** The top of the model's parts tree, group by group, each with the first sentence of its description. */
function insideWords({ data }: Pack) {
  const top = data.components.filter((c) => c.parentId === null)
  const groups = [...new Set(top.map((c) => c.group ?? 'Parts'))]
  return groups.flatMap((group) => [
    `<h3>${text(group)}</h3>`,
    ...list(top.filter((c) => (c.group ?? 'Parts') === group).map((c) => `${text(c.name)}: ${text(c.description.split(/(?<=\.)\s/)[0])}`)),
  ])
}

/** The rest of what a page needs, from its place in the site. */
function pageOf(asked: Asked, pack: Pack, packs: Pack[], words: Words, body: string[]): SitePage {
  const models = packs.map((p) => p.card)
  const { card } = pack
  const page = card.pages.find((p) => p.view === asked.view)
  const path = pathOf(asked, models)
  const title = titleOf(asked, models)
  const description = words.description ?? card.summary
  const file = join(pack.folder, 'pages', `${page?.path ?? 'model'}.jpg`)
  const above: [string, string][] = [['', 'OpenTeardown'], ...(page ? [[pathOf(whole(card.id), models), card.name] as [string, string]] : [])]
  const picture = { file: existsSync(file) ? file : null, alt: page ? `The ${card.name}'s ${page.name} view.` : `The ${card.name}.` }
  const crumbs = [...above, [path, page?.name ?? card.name] as [string, string]]
  return {
    path, title, description, picture, model: card.id, changed: pack.changed,
    data: [
      {
        '@type': 'LearningResource', '@id': `${SITE}${path}#page`, name: short(title), description, url: SITE + path, image: SITE + pictureOf({ path, picture }),
        learningResourceType: 'Interactive 3D simulation', inLanguage: 'en', isAccessibleForFree: true, license: 'https://creativecommons.org/licenses/by/4.0/',
        ...(pack.changed && { dateModified: pack.changed }), isPartOf: { '@type': 'WebSite', '@id': `${SITE}#site`, name: 'OpenTeardown', url: SITE },
      },
      { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([to, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + to })) },
    ],
    words: [
      `<nav aria-label="Where this page is">${above.map(([to, name]) => link(to, name)).join(' › ')} › ${text(page?.name ?? card.name)}</nav>`,
      `<h1>${text(short(title))}</h1>`,
      ...paragraphs(words.text ?? [card.summary]),
      `<img src="${pictureOf({ path, picture })}" width="1200" height="630" alt="${text(picture.file ? picture.alt : '')}" />`,
      ...(words.sections ?? []).flatMap((s) => [`<h2>${text(s.heading)}</h2>`, ...paragraphs(s.text)]),
      ...body,
      ...(packs.length > 1 ? ['<h2>Other machines</h2>', ...list(packs.filter((p) => p !== pack).map((p) => `${link(pathOf(whole(p.card.id), models), p.card.name)}, ${text(p.card.what)}`))] : []),
      `<p>${link('', 'OpenTeardown')} is free and open source, and runs in your browser.</p>`,
    ].join('\n        '),
  }
}

/** The picture's address, from the site's folder. */
const pictureOf = ({ path, picture }: Pick<SitePage, 'path' | 'picture'>) => (picture.file ? `${path}page.jpg` : 'og-image.jpg')

/** Every page but the start page. */
export function pagesOf(packs: Pack[]): SitePage[] {
  const models = packs.map((p) => p.card)
  return packs.flatMap((pack) => {
    const { card, data, words } = pack
    const view = (path: string) => words.views?.[path] ?? {}
    const to = (viewId: string) => pathOf({ ...whole(card.id), view: viewId }, models)
    const notice = data.model.notice ? [`<p>${text(data.model.notice)}</p>`] : []
    return [
      pageOf(whole(card.id), pack, packs, words.model ?? {}, [
        ...(card.pages.length ? ['<h2>Working views</h2>', ...list(card.pages.map((p) => `${link(to(p.view), p.name)}${view(p.path).description ? `: ${text(view(p.path).description!)}` : ''}`))] : []),
        '<h2>What is in it</h2>', ...notice, ...insideWords(pack),
      ]),
      ...card.pages.map((p) => pageOf({ ...whole(card.id), view: p.view }, pack, packs, view(p.path), [
        ...(view(p.path).parts ? ['<h2>The parts in it</h2>', ...notice, ...partWords(pack, view(p.path).parts)] : []),
        `<h2>More of the ${text(card.name)}</h2>`,
        ...list([`${link(pathOf(whole(card.id), models), card.name)}, ${text(card.what)}`, ...card.pages.filter((o) => o !== p).map((o) => link(to(o.view), o.name))]),
      ])),
    ]
  })
}

/** The start page's list of the models and their views. */
export function modelsList(packs: Pack[]) {
  const models = packs.map((p) => p.card)
  return packs.flatMap(({ card, data, words }) => [
    `<h2>${link(pathOf(whole(card.id), models), `${card.name}, ${card.what}`)}</h2>`,
    `<p>${text(`${card.summary} ${data.model.notice ?? ''}`.trim())}</p>`,
    ...list(card.pages.map((p) => {
      const { description } = words.views?.[p.path] ?? {}
      return `${link(pathOf({ ...whole(card.id), view: p.view }, models), p.name)}${description ? `: ${text(description)}` : ''}`
    })),
  ]).map((line) => `        ${line}`).join('\n')
}

/** Puts `by` in the place of the one piece of the page that fits `what`. */
function put(page: string, what: RegExp, by: string) {
  const found = page.match(new RegExp(what, 'g'))?.length ?? 0
  if (found !== 1) throw new Error(`index.html: ${what} is there ${found} times, not once`)
  return page.replace(what, () => by)
}

/** A page made from the start page, as it was built: its own words in place of that one's, everything else the same. */
export function writePage(start: string, page: SitePage) {
  const up = '../'.repeat(page.path.split('/').length - 1)
  const picture = SITE + pictureOf(page)
  const heads: [string, string][] = [
    ['name="description"', page.description], ['property="og:description"', page.description], ['name="twitter:description"', page.description],
    ['property="og:title"', short(page.title)], ['name="twitter:title"', short(page.title)], ['property="og:url"', SITE + page.path],
    ['property="og:image"', picture], ['name="twitter:image"', picture],
    ...(page.picture.file ? [['property="og:image:alt"', page.picture.alt] as [string, string]] : []),
  ]
  let html = put(start, /<base href="[^"]*" \/>/, `<base href="${up}" />`)
  html = put(html, /<title>[^<]*<\/title>/, `<title>${text(page.title)}</title>`)
  html = put(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${SITE}${page.path}" />`)
  for (const [name, content] of heads) html = put(html, new RegExp(`<meta ${name} content="[^"]*" />`), `<meta ${name} content="${text(content)}" />`)
  const graph = JSON.stringify({ '@context': 'https://schema.org', '@graph': page.data }).replace(/</g, '\\u003c')
  html = put(html, /<script type="application\/ld\+json">[^]*?<\/script>/, `<script type="application/ld+json">${graph}</script>`)
  return put(html, /<main class="ot-static">[^]*?(?=\s*<noscript>)/, `<main class="ot-static">\n        ${page.words}`)
}

export function sitemapOf(pages: Pick<SitePage, 'path' | 'changed'>[]) {
  const days = pages.map((p) => p.changed)
  // The start page speaks of them all.
  const start = { path: '', changed: days.includes(null) ? null : (days as string[]).sort().at(-1)! }
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...[start, ...pages].map(({ path, changed }) => `  <url><loc>${SITE}${path}</loc>${changed ? `<lastmod>${changed}</lastmod>` : ''}</url>`), '</urlset>', ''].join('\n')
}

export const readPacks = () => MODELS.map(readPack)

/** index.html with the models filled in: their list, and their names where the page works out the site's folder. */
export const startPage = (html: string, packs: Pack[]) =>
  put(put(html, /<!--models-->/, modelsList(packs)), /__MODELS__/, packs.map((p) => p.card.id).join('|'))

/** Writes the pages into the build; the start page gets its list of models in dev too. */
export function sitePages(): Plugin {
  const packs = readPacks()
  let out = '', root = '', building = false
  /** The tags that fetch a model's code along with the page's own, by id: without them it would be asked for only once that runs. */
  const ahead = new Map<string, string>()
  return {
    name: 'openteardown-pages',
    configResolved(config) {
      out = resolve(config.root, config.build.outDir)
      root = config.base
      building = config.command === 'build'
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const page = startPage(html, packs)
        // The dev server sends this page for every address.
        if (!bundle) return put(page, /<base href="[^"]*" \/>/, `<base href="${root}" />`)
        for (const { card } of packs) {
          const entry = require.resolve(`@openteardown/${card.id}`)
          const files = new Set<string>()
          const add = (name: string) => {
            const chunk = bundle[name]
            if (chunk?.type !== 'chunk' || files.has(name) || page.includes(`"./${name}"`)) return
            chunk.imports.forEach(add)
            chunk.viteMetadata?.importedCss.forEach((css) => files.add(css))
            files.add(name)
          }
          for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && chunk.facadeModuleId && sameFile(chunk.facadeModuleId, entry)) add(chunk.fileName)
          if (!files.size) throw new Error(`The code of ${card.id} is not in a file of its own`)
          ahead.set(card.id, [...files].map((f) => `    <link ${f.endsWith('.css') ? 'rel="preload" as="style"' : 'rel="modulepreload"'} crossorigin href="./${f}">\n`).join(''))
        }
        return put(page, /[ \t]*<\/head>/, `${ahead.get(packs[0].card.id)}  </head>`)
      },
    },
    // The service worker keeps none of these (pwa.ts): offline every address gets the start page, which finds its way (see its `<base>`).
    closeBundle() {
      if (!building) return
      const start = readFileSync(join(out, 'index.html'), 'utf8')
      const pages = pagesOf(packs)
      for (const page of pages) {
        const folder = join(out, page.path)
        mkdirSync(folder, { recursive: true })
        writeFileSync(join(folder, 'index.html'), writePage(start.replace(ahead.get(packs[0].card.id)!, () => ahead.get(page.model)!), page))
        if (page.picture.file) copyFileSync(page.picture.file, join(folder, 'page.jpg'))
      }
      writeFileSync(join(out, 'sitemap.xml'), sitemapOf(pages))
      console.log(`[pages] ${pages.length + 1} pages in the sitemap`)
    },
  }
}
