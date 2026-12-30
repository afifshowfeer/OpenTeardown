/** The island's files are downloaded once for the drawing and the physics, but a failure is not handed on (src/scene/worldFetch.ts). */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { worldFetch } from '../src/scene/worldFetch.ts'

let asked = 0
/** What the server does with each request in turn. */
const serve = (...answers: (() => Response)[]) => {
  asked = 0
  globalThis.fetch = async () => answers[asked++]()
}
const ok = () => new Response('land')
const busy = () => new Response('busy', { status: 503 })
const unreachable = () => { throw new TypeError('no network') }

// The answers are let go by a timer, which would hold up the end of the tests.
beforeEach((t) => 'mock' in t && t.mock.timers.enable({ apis: ['setTimeout'] }))

test('world fetch: two readers share one download, a third asks again', async () => {
  serve(ok, ok)
  const [a, b] = await Promise.all([worldFetch('height.bin'), worldFetch('height.bin')])
  assert.deepEqual([await a.text(), await b.text(), asked], ['land', 'land', 1])
  await worldFetch('height.bin')
  assert.equal(asked, 2)
})

test('world fetch: a failure is not kept, so a retry reaches the server', async () => {
  for (const [file, failure] of [['a.bin', busy], ['b.bin', unreachable]] as const) {
    serve(failure, ok)
    const first = await worldFetch(file).catch(() => null)
    assert.ok(!first?.ok)
    assert.equal(await (await worldFetch(file)).text(), 'land', file)
    assert.equal(asked, 2)
  }
})
