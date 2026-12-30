import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { buildIndex } from '../src/data/hierarchy.ts'
import type { Component, ModelFile } from '../src/data/schema.ts'
import { openedNow, openThis, type Opened } from '../src/opened.ts'
import { useStore } from '../src/store.ts'
import type { ViewState, WorkingView } from '../src/views.ts'

// What is open in the explorer, as an address says it (src/opened.ts), there and back.

const part = (id: string, parentId: string | null, more: Partial<Component> = {}) =>
  ({ id, parentId, name: id, category: 'test', description: '', specs: [], ...more }) as Component
const index = buildIndex({
  components: [
    part('wheel', null), part('disc', 'wheel'), part('tyre', 'wheel'),
    part('brakes', null, { includes: [{ id: 'disc' }] }), part('pedal', 'brakes'),
    part('mirror', null),
  ],
} as unknown as ModelFile)

let opened: string[] = []
function view(id: string): WorkingView {
  const state = { active: false, look: '', xray: false, open: () => { state.active = true; opened.push(id) }, close: () => { state.active = false } } as ViewState
  return { id, store: { getState: () => state, subscribe: () => () => {} } } as unknown as WorkingView
}
const views = [view('drive'), view('cooling')]
const nothing: Opened = { view: null, part: null, within: null }
const now = () => openedNow(views, index)

beforeEach(() => {
  for (const v of views) v.store.getState().close()
  useStore.getState().reset()
  opened = []
})

test('whatever can be picked is opened again just as it was', () => {
  const { select } = useStore.getState()
  const picks: [string[], Opened][] = [
    [['mirror'], { ...nothing, part: 'mirror' }],
    [['wheel'], { ...nothing, part: 'wheel' }],
    [['wheel', 'disc'], { ...nothing, part: 'disc' }],
    [['brakes', 'pedal'], { ...nothing, part: 'pedal' }],
    // The disc is a part of the wheel; picked in the braking system it stays in that.
    [['brakes', 'disc'], { ...nothing, part: 'disc', within: 'brakes' }],
  ]
  for (const [clicks, expected] of picks) {
    useStore.getState().reset()
    for (const id of clicks) select(index, id)
    const { focusId, selectedId, exploded } = useStore.getState()
    assert.deepEqual(now(), expected, clicks.join(' > '))
    useStore.getState().reset()
    openThis(views, index, expected)
    const again = useStore.getState()
    assert.deepEqual([again.focusId, again.selectedId, again.exploded], [focusId, selectedId, exploded], clicks.join(' > '))
  }
})

test('a view goes before a part, and one takes the place of the other', () => {
  openThis(views, index, { ...nothing, part: 'disc' })
  openThis(views, index, { ...nothing, view: 'cooling' })
  assert.deepEqual(now(), { ...nothing, view: 'cooling' })
  assert.equal(useStore.getState().selectedId, null)
  openThis(views, index, { ...nothing, view: 'drive' })
  assert.deepEqual(views.map((v) => v.store.getState().active), [true, false])
  openThis(views, index, { ...nothing, part: 'mirror' })
  assert.deepEqual(now(), { ...nothing, part: 'mirror' })
  openThis(views, index, nothing)
  assert.deepEqual(now(), nothing)
})

test('what is open already is left as it is', () => {
  openThis(views, index, { ...nothing, view: 'drive' })
  openThis(views, index, { ...nothing, view: 'drive' })
  assert.deepEqual(opened, ['drive'])
  openThis(views, index, nothing)
  const { resetCount } = useStore.getState()
  openThis(views, index, nothing)
  assert.equal(useStore.getState().resetCount, resetCount, 'the camera is not sent home for nothing')
})

test('an id the model does not have opens nothing', () => {
  openThis(views, index, { view: 'gone', part: null, within: null })
  openThis(views, index, { view: null, part: 'gone', within: 'gone too' })
  assert.deepEqual(now(), nothing)
  openThis(views, index, { view: null, part: 'mirror', within: 'gone' })
  assert.deepEqual(now(), { ...nothing, part: 'mirror' })
})
