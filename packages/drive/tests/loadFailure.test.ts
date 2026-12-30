// What a visitor reads when the island cannot be loaded (world/loadFailure.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFailure, UPDATED } from '../src/world/loadFailure.ts'

test('words the usual failures, whichever loader and browser they come from', () => {
  const offline = /^You are offline/, server = /error 503/, dropped = /^The connection dropped/, memory = /memory/
  assert.match(loadFailure(new TypeError('Failed to fetch'), false), offline)
  assert.match(loadFailure(new Error('world.json: 503'), true), server)
  assert.match(loadFailure(Object.assign(new Error('fetch for "https://x.app/worlds/a.glb" responded with'), { response: { status: 503 } }), true), server)
  assert.equal(loadFailure(new Error('scatter.json: 404'), true), UPDATED)
  for (const words of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
    assert.match(loadFailure(new TypeError(words), true), dropped)
  }
  assert.match(loadFailure({ type: 'error' }, true), dropped) // a picture's error event
  assert.match(loadFailure(new RangeError('Array buffer allocation failed'), true), memory)
  assert.equal(loadFailure(new Error('objects.glb: 12 meshes, 1500 wanted'), true), 'The island could not be loaded.')
})
