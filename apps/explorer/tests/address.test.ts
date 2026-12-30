import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { addressOf, readAddress, titleOf, whole, type Asked } from '../src/address.ts'
import { MODELS } from '../src/models.ts'

// The site's addresses (src/address.ts): what each stands for, and what is written back when something is opened.

const ROOT = 'https://example.org/'
const read = (path: string, root = ROOT) => readAddress(root + path, root, MODELS)
const drive = (model: string): Asked => ({ ...whole(model), view: 'testdrive' })

test('a page for each model and each of its views', () => {
  assert.deepEqual(read(''), whole('aster-a1'))
  assert.deepEqual(read('titan/'), whole('titan'))
  assert.deepEqual(read('titan'), whole('titan'), 'a host may leave the last slash out')
  for (const model of MODELS) {
    for (const { view, path } of model.pages) {
      const open = { ...whole(model.id), view }
      assert.deepEqual(read(`${model.id}/${path}/`), open)
      assert.equal(addressOf(open, ROOT, MODELS), `${ROOT}${model.id}/${path}/`)
    }
  }
})

test('a part is added to its model, with the assembly it was picked in where that is another', () => {
  assert.deepEqual(read('titan/?part=gearbox'), { ...whole('titan'), part: 'gearbox' })
  const borrowed = { ...whole('aster-a1'), part: 'fl_disc', within: 'braking' }
  assert.equal(addressOf(borrowed, ROOT, MODELS), `${ROOT}aster-a1/?part=fl_disc&in=braking`)
  assert.deepEqual(read('aster-a1/?part=fl_disc&in=braking'), borrowed)
  assert.deepEqual(read('aster-a1/?in=braking'), whole('aster-a1'))
  assert.deepEqual(read('titan/driveline/?part=gearbox'), { ...whole('titan'), view: 'driveline' }, 'a view has no part open')
})

test('the addresses from before there were pages', () => {
  assert.deepEqual(read('?model=titan'), whole('titan'))
  assert.deepEqual(read('?model=aster-a1'), whole('aster-a1'))
  assert.deepEqual(read('?model=gone'), whole('aster-a1'))
  assert.deepEqual(read('index.html?model=titan&debug'), whole('titan'))
  for (const search of ['?testdrive=yard', '?testdrive', '?testdrive=at&at=-40,180,30&night=1&camera=suspension', '?debug=collision&testdrive=forest&real&pace=off']) {
    assert.deepEqual(read(search), drive('aster-a1'), search)
  }
  assert.deepEqual(read('?model=titan&drive=yard&assist=2&diagnostics=1'), drive('titan'))
  assert.deepEqual(read('?night=1&debug'), whole('aster-a1'), 'the night alone opens nothing')
})

test('one form for a place to drive from, whichever the model', () => {
  for (const { id } of MODELS) {
    assert.deepEqual(read(`${id}/test-drive/?place=yard`), drive(id))
    assert.deepEqual(read(`${id}/?place=at&at=1,2,3`), drive(id))
  }
})

test('the flags stay as they are written; what belongs to a drive goes with it', () => {
  const search = '?model=titan&debug&shadows=exact&place=yard&night=1&at=1,2,3&camera=chase&pace=off'
  assert.equal(addressOf(whole('titan'), ROOT, MODELS, search), `${ROOT}titan/?debug&shadows=exact&pace=off`)
  assert.equal(addressOf(drive('titan'), ROOT, MODELS, search), `${ROOT}titan/test-drive/?debug&shadows=exact&place=yard&night=1&at=1,2,3&camera=chase&pace=off`)
  assert.equal(addressOf({ ...whole('aster-a1'), part: 'engine' }, ROOT, MODELS, '?part=clutch&in=engine_bay&real'), `${ROOT}aster-a1/?part=engine&real`)
})

test('from a folder, as GitHub Pages serves it', () => {
  const root = 'https://example.github.io/OpenTeardown/'
  assert.deepEqual(read('', root), whole('aster-a1'))
  assert.deepEqual(read('titan/air-brakes/', root), { ...whole('titan'), view: 'air' })
  assert.equal(addressOf({ ...whole('titan'), view: 'air' }, root, MODELS), `${root}titan/air-brakes/`)
})

test('titles say what is open', () => {
  assert.equal(titleOf(whole('titan'), MODELS), 'Titan: an 8x8 heavy truck taken apart in 3D | OpenTeardown')
  assert.equal(titleOf({ ...whole('aster-a1'), view: 'brake' }, MODELS), 'How car brakes work, in 3D | OpenTeardown')
  assert.equal(titleOf({ ...whole('aster-a1'), part: 'clutch' }, MODELS, 'Clutch'), 'Clutch: Aster A1 in 3D | OpenTeardown')
})

test('every working view has its page on the card, in the toolbar\'s order', () => {
  const require = createRequire(import.meta.url)
  for (const { id, pages } of MODELS) {
    const pack = dirname(require.resolve(`@openteardown/${id}/card.json`))
    // Read as text: the views bring their 3D rigs and styles, which Node cannot load.
    const views = [...readFileSync(join(pack, 'src/views.ts'), 'utf8').matchAll(/^ {2}\{ id: '([\w-]+)'/gm)].map((m) => m[1])
    assert.ok(views.length > 0, id)
    assert.deepEqual(pages.map((p) => p.view), views, id)
    assert.equal(new Set(pages.map((p) => p.path)).size, pages.length, id)
    for (const { path, title } of pages) {
      assert.match(path, /^[a-z0-9]+(-[a-z0-9]+)*$/)
      assert.ok(title.length + ' | OpenTeardown'.length <= 66, `${title}: too long for a search result`)
    }
  }
})
