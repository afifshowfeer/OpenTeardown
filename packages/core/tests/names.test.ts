import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// The names of the working views' buttons, against the words they show (WorkingView in src/views.ts): somebody who works the page by
// voice says what they see. The packs' files bring in the 3D view, so they are read as text.

for (const model of ['aster-a1', 'titan']) {
  test(`${model}: a view's button is named by the word on it, open or closed`, () => {
    const source = readFileSync(new URL(`../../../models/vehicles/${model}/src/views.ts`, import.meta.url), 'utf8')
    const views = [...source.matchAll(/\{ id: '(\w+)', label: '([^']+)',(?: short: '([^']+)',)? leave: '([^']+)'/g)]
    assert.ok(views.length >= 8, `${views.length} views read`)
    for (const [, id, label, short, leave] of views) {
      const seen = (short ?? label).toLowerCase()
      assert.ok(label.toLowerCase().startsWith(seen), `${id}: "${label}" begins with "${seen}"`)
      assert.ok(leave.toLowerCase().includes(seen), `${id}: "${leave}" has "${seen}"`)
    }
  })
}
