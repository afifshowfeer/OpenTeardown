import type { Opened } from '@openteardown/core'
import type { ModelCard } from '@openteardown/core/card'

/**
 * The site's addresses. A model has a page (`titan/`) and so has each of its working views (`titan/driveline/`): the build writes
 * them (pages.ts), and the explorer starts on what they stand for. A part has none; it is added to its model's
 * (`titan/?part=gearbox`). The test drive takes a place to start from (`titan/test-drive/?place=yard`) and the words after it that
 * the packs' own `openFromUrl` read.
 *
 * Addresses from before there were pages go on working: `?model=titan`, the first model where none is named, and a test drive as
 * `?testdrive=yard` (the car's) or `?model=titan&drive=yard` (the truck's).
 */

/** Where the site lives, for what must name it in full: canonical addresses, link previews and the sitemap. */
export const SITE = 'https://open-teardown.vercel.app/'

/** What an address stands for: a model, and what is open in it. */
export interface Asked extends Opened {
  model: string
}

/** A model with nothing open. */
export const whole = (model: string): Asked => ({ model, view: null, part: null, within: null })

/** The view a place belongs to. */
const DRIVE = 'testdrive'
/** A place to drive from, as it is spelt now and as it was. */
const PLACE = ['place', 'testdrive', 'drive']
/** What only a test drive reads: it goes from the address when the drive is left. */
const DRIVE_WORDS = [...PLACE, 'at', 'cam', 'camera', 'night', 'day', 'nocar', 'assist', 'ballast', 'diagnostics']

/** `root` is the folder the site is served from, in full. */
export function readAddress(href: string, root: string, models: ModelCard[]): Asked {
  const { pathname, searchParams: words } = new URL(href)
  const folder = new URL(root).pathname
  const [id, path] = pathname.startsWith(folder) ? pathname.slice(folder.length).split('/') : []
  const own = models.find((m) => m.id === id)
  const model = own ?? models.find((m) => m.id === words.get('model')) ?? models[0]
  const view = own?.pages.find((p) => p.path === path)?.view ?? (PLACE.some((word) => words.has(word)) ? DRIVE : null)
  const part = (!view && words.get('part')) || null
  return { model: model.id, view, part, within: (part && words.get('in')) || null }
}

/**
 * The address of what is open. Whatever else the page's present address holds (`search`: the flags for tests, say) stays in it,
 * as it was written.
 */
export function addressOf({ model, view, part, within }: Asked, root: string, models: ModelCard[], search = '') {
  const page = models.find((m) => m.id === model)?.pages.find((p) => p.view === view)
  const ours = ['model', 'part', 'in', ...(view === DRIVE ? [] : DRIVE_WORDS)]
  const words = search.replace('?', '').split('&').filter((word) => word && !ours.includes(word.split('=')[0]))
  if (part) words.unshift(`part=${encodeURIComponent(part)}`, ...(within ? [`in=${encodeURIComponent(within)}`] : []))
  return `${root}${model}/${page ? `${page.path}/` : ''}${words.length ? `?${words.join('&')}` : ''}`
}

/** The page's title for what is open. The start page has its own, in index.html. */
export function titleOf({ model, view, part }: Asked, models: ModelCard[], partName?: string | null) {
  const card = models.find((m) => m.id === model)!
  const title = card.pages.find((p) => p.view === view)?.title
    ?? (part && partName ? `${partName}: ${card.name} in 3D` : `${card.name}: ${card.what} taken apart in 3D`)
  return `${title} | OpenTeardown`
}
