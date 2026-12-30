import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildIndex, sayOpen } from '../src/data/hierarchy.ts'
import type { Component, ModelFile } from '../src/data/schema.ts'
import { plain, searchParts } from '../src/data/search.ts'

// The parts list's search (src/data/search.ts): names first, then other names, the assemblies round a part, and its description,
// with the reason said wherever the name alone does not give it. And what a screen reader is told is open.

const part = (id: string, name: string, more: Partial<Component> = {}): Component =>
  ({ id, name, parentId: null, category: 'body', description: '', specs: [], ...more })
const model = (components: Component[]) => buildIndex({ components } as ModelFile)

/** A small car: an engine bay with a hood and an engine, cooling that borrows the radiator, and four words worth finding. */
const car = model([
  part('bay', 'Engine bay'),
  part('hood', 'Hood', { parentId: 'bay', description: 'Covers the engine bay.' }),
  part('hinge', 'Hood hinge', { parentId: 'hood', description: 'Holds the panel.' }),
  part('engine', 'Engine', { parentId: 'bay', category: 'engine', description: 'Turns fuel into motion. Its heat has to go somewhere.' }),
  part('sump', 'Oil pan', { parentId: 'engine', category: 'lubrication', description: 'Holds the oil; the pump draws from it.' }),
  part('radiator', 'Radiator', { parentId: 'bay', category: 'cooling', description: 'Thin tubes and fins. The air that passes carries the heat of the coolant away.' }),
  part('cooling', 'Cooling', { category: 'cooling', includes: [{ id: 'radiator' }], description: 'Keeps the engine at its temperature.' }),
  part('bar', 'Front anti-roll bar', { category: 'suspension', description: 'Keeps the body level in a bend.' }),
  part('ac', 'A/C compressor', { category: 'climate', description: 'Squeezes the refrigerant. Beside the towing eye.' }),
])
const names = (question: string) => searchParts(car, question).map((f) => f.part.name)
const why = (question: string, name: string) => searchParts(car, question).find((f) => f.part.name === name)?.why

test('names come first, those that are or begin with the question at the top', () => {
  assert.deepEqual(names('engine').slice(0, 2), ['Engine', 'Engine bay'])
  assert.equal(why('engine', 'Engine'), null)
  assert.deepEqual(names('hood'), ['Hood', 'Hood hinge'])
  // A part inside, found by its own name, says where it is.
  assert.equal(searchParts(car, 'oil')[0].where, 'Engine bay › Engine')
})

test('a part is found by the other names it goes by, and the list says which', () => {
  assert.deepEqual(names('bonnet').slice(0, 2), ['Hood', 'Hood hinge'])
  assert.equal(why('bonnet', 'Hood hinge'), 'also called bonnet hinge')
  assert.equal(why('sway bar', 'Front anti-roll bar'), 'also called front sway bar')
  // As it is typed, before the word is finished.
  assert.equal(names('bonn')[0], 'Hood')
})

test('then come the parts in an assembly of that name, and those a system borrows', () => {
  const engine = searchParts(car, 'engine')
  const at = (name: string) => engine.findIndex((f) => f.part.name === name)
  assert.ok(at('Radiator') > at('Engine bay'), 'after the names')
  assert.equal(why('engine', 'Oil pan'), 'in Engine bay › Engine')
  // Its place is the reason: it is not said twice.
  assert.equal(engine[at('Oil pan')].where, null)
  assert.equal(why('cooling', 'Radiator'), 'also in Cooling')
  assert.equal(why('lubrication', 'Oil pan'), 'filed under lubrication')
})

test('last, a part is found by its job, with the words of its description', () => {
  assert.deepEqual(names('carries heat away'), ['Radiator'])
  assert.equal(why('carries heat away', 'Radiator'), '“The air that passes carries the heat of the coolant away”')
  // Endings do not matter, nor do the small words of a question.
  assert.deepEqual(names('what is keeping the body level'), ['Front anti-roll bar'])
  // Only whole beginnings of words count there: no wing in "towing".
  assert.deepEqual(names('wing'), [])
})

test('every word of a question has to fit', () => {
  assert.deepEqual(names('oil bonnet'), [])
  assert.deepEqual(names('  '), [])
  assert.deepEqual(names('?'), [])
})

test('accents, hyphens, "&" and "A/C" are no obstacle, and two letters only begin a word', () => {
  assert.equal(plain('  Écrou & A/C-pump, driver’s '), 'ecrou and ac pump drivers')
  assert.deepEqual(names('antiroll'), ['Front anti-roll bar'])
  assert.deepEqual(names('anti-roll'), ['Front anti-roll bar'])
  assert.deepEqual(names('ac'), ['A/C compressor'])
})

test('a long sentence is cut at words, with the one that was found in it', () => {
  const long = model([part('x', 'Thing', { description: `${'far '.repeat(40)}needle ${'near '.repeat(40)}end.` })])
  const said = searchParts(long, 'needle')[0].why!
  assert.match(said, /^“… far .*\bneedle\b.* near …”$/)
  assert.ok(said.length < 110, `${said.length} letters`)
})

test('both models: British and American names, and a part by its job', () => {
  const of = (id: string) => buildIndex(JSON.parse(readFileSync(new URL(`../../../models/vehicles/${id}/data.json`, import.meta.url), 'utf8')))
  const first = (id: string, question: string) => searchParts(of(id), question)[0]?.part.name
  assert.equal(first('aster-a1', 'bonnet'), 'Hood')
  assert.equal(first('aster-a1', 'windshield'), 'Windscreen')
  assert.equal(first('aster-a1', 'tire'), 'Tyre')
  assert.equal(first('titan', 'muffler'), 'Silencer')
  assert.ok(searchParts(of('aster-a1'), 'what cools the engine').some((f) => f.part.name === 'Radiator'))
  // The truck's wheels are found by "tire" too, although only their descriptions speak of a tyre.
  assert.match(searchParts(of('titan'), 'tire').find((f) => f.part.name === 'Axle 1 left wheel')?.why ?? '', /tyre/)
  // The wipers' gearbox is not taken for a transmission.
  assert.ok(!searchParts(of('aster-a1'), 'transmission').some((f) => f.part.name.startsWith('Wiper')))
})

test('what is open is said with where it is and how much is in it', () => {
  assert.equal(sayOpen(car, null, null), null)
  assert.equal(sayOpen(car, 'bay', 'bay'), 'Engine bay: 3 parts')
  assert.equal(sayOpen(car, 'hood', 'hood'), 'Hood, in Engine bay: 1 part')
  assert.equal(sayOpen(car, 'engine', 'sump'), 'Oil pan, in Engine')
  // Borrowed: listed under the system it was opened from, as the path over the picture has it.
  assert.equal(sayOpen(car, 'cooling', 'radiator'), 'Radiator, in Cooling')
  assert.equal(sayOpen(car, 'cooling', null), 'Cooling: 1 part')
})
