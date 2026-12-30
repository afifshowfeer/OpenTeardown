import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstVisit, markStarted } from '../src/firstVisit.ts'
import { loadProblem } from '../src/loadProblem.ts'

// The line on how to start, for a first visit only (src/firstVisit.ts), and what is said when a model does not load (src/loadProblem.ts).

const shut = () => { throw new Error('denied') }

test('the first visit is remembered, and without a store for as long as the page is open', () => {
  const kept = new Map<string, string>()
  const store = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  assert.equal(firstVisit(store), true)
  // Asking changes nothing.
  assert.equal(firstVisit(store), true)
  // A browser that keeps nothing: still a first visit, and no error.
  assert.equal(firstVisit(shut), true)
  markStarted(shut)
  assert.equal(firstVisit(shut), false)
  markStarted(store)
  assert.equal(kept.size, 1)
  assert.equal(firstVisit(store), false)
})

test('a failed download is told in plain words', () => {
  assert.equal(loadProblem(new TypeError('Failed to fetch'), false), 'this device is offline')
  assert.equal(loadProblem(new TypeError('Failed to fetch'), true), 'the connection failed')
  assert.equal(loadProblem(new SyntaxError("Unexpected token '<'"), true), 'its data could not be read')
  assert.equal(loadProblem(new Error('Model data not found (404)'), true), 'Model data not found (404)')
})
