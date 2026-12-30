import { pathTo, type Index } from './hierarchy.ts'
import type { Component } from './schema.ts'

/** A part the parts list's search came up with. */
export interface Found {
  part: Component
  /** The assemblies it sits in, from the top; null when `why` says it, or when it sits in none. */
  where: string | null
  /** Why it is here when its name does not say so: another name it goes by, an assembly round it, or what its description says. */
  why: string | null
}

/**
 * Names for the same thing, British and American, book and workshop, as `plain` writes them. A part whose name holds one of a line
 * goes by the others too: "Front left fender" is also found as "front left wing". `^`: only where a name begins with it (the
 * wipers' gearbox is no transmission).
 */
const SAME = [
  ['hood', 'bonnet'],
  ['tailgate', 'liftgate', 'hatch', 'boot lid', 'trunk lid'],
  ['boot', 'trunk'],
  ['windscreen', 'windshield'],
  ['fender', 'wing', 'mudguard'],
  ['quarter panel', 'rear wing', 'rear fender'],
  ['sill', 'side skirt', 'rocker panel'],
  ['wheel arch liner', 'fender liner', 'wheel well liner'],
  ['undertray', 'splash shield', 'belly pan'],
  ['bulkhead', 'firewall'],
  ['door mirror', 'wing mirror', 'side mirror'],
  ['rear view mirror', 'interior mirror', 'inside mirror'],
  ['headlight', 'headlamp'],
  ['tail light', 'tail lamp', 'rear light', 'rear lamp'],
  ['indicator', 'turn signal', 'blinker'],
  ['tyre', 'tire'],
  ['alloy rim', 'alloy wheel', 'wheel rim'],
  ['wheel bolt', 'lug bolt', 'lug nut'],
  ['^transmission', '^gearbox'],
  ['transfer case', 'transfer box'],
  ['gear lever', 'gear stick', 'gear shift', 'shifter'],
  ['clutch disc', 'friction plate', 'driven plate'],
  ['release bearing', 'throw out bearing', 'throwout bearing'],
  ['drive shaft', 'half shaft', 'axle shaft'],
  ['propshaft', 'propeller shaft', 'cardan shaft', 'driveshaft'],
  ['shock absorber', 'damper'],
  ['anti roll bar', 'sway bar', 'stabiliser bar', 'stabilizer bar'],
  ['control arm', 'wishbone', 'suspension arm'],
  ['knuckle', 'upright', 'hub carrier'],
  ['tie rod', 'track rod'],
  ['walking beam', 'balance beam', 'equaliser beam', 'equalizer beam'],
  ['brake disc', 'brake rotor'],
  ['handbrake', 'parking brake', 'emergency brake'],
  ['accelerator', 'gas pedal', 'throttle pedal'],
  ['foot valve', 'brake pedal valve', 'treadle valve'],
  ['air tank', 'air reservoir'],
  ['silencer', 'muffler'],
  ['engine block', 'cylinder block'],
  ['cam cover', 'valve cover', 'rocker cover'],
  ['oil pan', 'sump'],
  ['sump guard', 'skid plate', 'bash plate'],
  ['connecting rod', 'conrod', 'con rod'],
  ['timing chain', 'cam chain'],
  ['intake manifold', 'inlet manifold'],
  ['air filter box', 'air cleaner', 'airbox'],
  ['spark plug', 'sparking plug'],
  ['alternator', 'generator', 'dynamo'],
  ['accessory belt', 'fan belt', 'serpentine belt'],
  ['expansion tank', 'coolant reservoir', 'header tank'],
  ['washer fluid reservoir', 'screenwash bottle', 'washer bottle'],
  ['fuel tank', 'petrol tank', 'gas tank', 'diesel tank'],
  ['ac', 'air conditioning', 'air con', 'aircon'],
  ['dashboard', 'instrument panel', 'fascia'],
  ['instruments', 'gauges', 'speedometer', 'rev counter', 'tachometer'],
  ['infotainment screen', 'touchscreen', 'radio'],
  ['headliner', 'headlining', 'roof lining'],
  ['seat belt', 'safety belt'],
  ['centre', 'center'],
  ['cab', 'cabin'],
  ['bull bar', 'roo bar', 'brush guard'],
  ['spare wheel', 'spare tyre', 'spare tire'],
  ['ballast', 'cargo', 'payload'],
].map((names) => names.map((name) => ({ name: name.replace('^', ''), whole: new RegExp(`${name[0] === '^' ? '' : '\\b'}${name}(s?)\\b`) })))

/** Words that say nothing about a part, left out of a question such as "what cools the engine". */
const SMALL = new Set('a an and are at by car do does for from how in is it its of on or part parts that the this to truck vehicle what where which with'.split(' '))

/** Small letters without accents, "&" as "and", "A/C" as "ac", and a space for all that is not a letter or a figure. */
export const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\p{M}'’]/gu, '').replace(/&/g, ' and ')
  .replace(/\b(\p{L})\/(\p{L})\b/gu, '$1$2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Whether the text has the word, or from three letters a word with it inside; shorter ones only begin a word ("ac", not "back"). */
const has = (text: string, word: string) => (word.length > 2 ? text.includes(word) : begins(text, word))
/** Whether one of the text's words begins with it. */
const begins = (text: string, word: string) => ` ${text}`.includes(` ${word}`)

interface Word { word: string; one: string; stem: string }
/** A word as asked, as one of them ("discs", "disc"), and without its ending, so that "braking" is found in "brakes". */
function wordOf(word: string): Word {
  const long = (cut: string) => (cut.length >= 4 ? cut : word)
  const one = long(word.replace(/([^s])s$/, '$1'))
  return { word, one, stem: one === word ? long(word.replace(/(?:ing|ed)$/, '')) : one }
}
/** The words of a question that say something. */
function wordsOf(question: string) {
  const all = question.split(' ').filter(Boolean)
  const telling = all.filter((w) => !SMALL.has(w))
  return (telling.length ? telling : all).map(wordOf)
}

/** What a part goes by: its name (also with its hyphens left out: "antiroll"), and its other names. */
interface Names { name: string; others: string[] }
function namesOf(name: string): Names {
  const own = plain(name)
  const others = SAME.flatMap((names) => {
    const held = names.find((n) => n.whole.test(own))
    return held ? names.filter((n) => n !== held).map((n) => own.replace(held.whole, `${n.name}$1`)) : []
  })
  return { name: name.includes('-') ? `${own} ${plain(name.replace(/-/g, ''))}` : own, others: [...new Set(others)].filter((o) => !own.includes(o)) }
}
const named = (text: string, w: Word) => has(text, w.word) || has(text, w.one)

/** What is looked through for each part, written out once for a model. */
interface Known extends Names {
  part: Component
  category: string
  about: string
  /** The assemblies it sits in, from the top, and the systems that borrow it from there. */
  path: { name: string; names: Names }[]
  systems: { name: string; names: Names }[]
}
const written = new WeakMap<Index, Known[]>()
function write(index: Index) {
  const parts = [...index.byId.values()]
  const all = new Map(parts.map((c) => [c.id, { name: c.name, names: namesOf(c.name) }]))
  const systems = new Map<string, Known['systems']>()
  for (const c of parts) for (const { id } of c.includes ?? []) systems.set(id, [...(systems.get(id) ?? []), all.get(c.id)!])
  const known = parts.map((part): Known => ({
    part, ...all.get(part.id)!.names, category: plain(part.category), about: plain(part.description),
    path: pathTo(index, part.id).slice(0, -1).map((c) => all.get(c.id)!), systems: systems.get(part.id) ?? [],
  }))
  written.set(index, known)
  return known
}

/** Where a word was found, best first; the worst of a question's words places the part in the list. */
const NAME = 0, OTHER = 1, ROUND = 2, ABOUT = 3
interface Fit { by: number; why: string | null; where: boolean }
const names = (path: { name: string }[]) => path.map((p) => p.name).join(' › ')

/** How a part fits all these words, or null. `where`: its place in the model still needs saying. */
function fit(k: Known, words: Word[]): Fit | null {
  let best: Fit = { by: NAME, why: null, where: true }
  for (const w of words) {
    if (named(k.name, w)) continue
    const other = k.others.find((o) => named(o, w))
    if (other) {
      if (best.by < OTHER) best = { by: OTHER, why: `also called ${other}`, where: true }
      continue
    }
    const round = (p: { names: Names }) => named(p.names.name, w) || p.names.others.some((o) => named(o, w))
    const inside = k.path.some(round), system = inside ? undefined : k.systems.find(round)
    if (inside || system || named(k.category, w)) {
      if (best.by < ROUND) best = inside ? { by: ROUND, why: `in ${names(k.path)}`, where: false }
        : { by: ROUND, why: system ? `also in ${system.name}` : `filed under ${k.part.category}`, where: true }
      continue
    }
    // One or two letters are in every description.
    if (w.word.length < 3 || !begins(k.about, w.stem)) return null
    if (best.by < ABOUT) best = { by: ABOUT, why: quote(k.part.description, w.stem), where: true }
  }
  return best
}

/** The sentence of a description that has the word, or as much of it as fits a few short lines. */
function quote(description: string, word: string, room = 90) {
  const sentences = description.match(/\S.*?(?:[.;](?=\s|$)|$)/g) ?? [description]
  const said = (sentences.find((s) => begins(plain(s), word)) ?? sentences[0]).replace(/[.;]$/, '')
  if (said.length <= room) return `“${said}”`
  const at = Math.max(0, said.toLowerCase().indexOf(word))
  const from = at < room * 0.6 ? 0 : said.indexOf(' ', at - room / 2) + 1
  const cut = said.slice(from, from + room)
  return `“${from ? '… ' : ''}${from + room >= said.length ? cut : `${cut.slice(0, cut.lastIndexOf(' '))} …`}”`
}

/**
 * The parts a question fits, for the parts list: by their names first (those that begin with it at the top), then by other names they
 * go by, then by the assemblies round them, then by what their descriptions say, so a part can be found by its job. Every word has to
 * be found somewhere. Empty for an empty question.
 */
export function searchParts(index: Index, question: string): Found[] {
  const asked = plain(question)
  if (!asked) return []
  const words = wordsOf(asked)
  // Descriptions use one name for a thing, so the others are looked for there as well ("tire": "tyre").
  const turned = SAME.flatMap((same) => {
    const held = same.find((n) => n.whole.test(asked))
    return held ? same.filter((n) => n !== held).map((n) => ({ ...n, rest: wordsOf(asked.replace(held.whole, '')) })) : []
  })
  const byAnother = (k: Known): Fit | null => {
    const n = turned.find((n) => n.whole.test(k.about) && fit(k, n.rest))
    return n ? { by: ABOUT, why: quote(k.part.description, n.name), where: true } : null
  }
  const found = (written.get(index) ?? write(index)).flatMap((k) => {
    const how = fit(k, words) ?? byAnother(k)
    if (!how) return []
    const own = plain(k.part.name)
    const close = own === asked ? 0 : own.startsWith(asked) ? 1 : begins(own, asked) ? 2 : 3
    return [{ part: k.part, where: how.where && k.path.length ? names(k.path) : null, why: how.why, order: [how.by, close, k.path.length] }]
  })
  // The rest in the model's own order (sort keeps it).
  const before = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
  return found.sort((a, b) => before(a.order, b.order)).map(({ part, where, why }) => ({ part, where, why }))
}
