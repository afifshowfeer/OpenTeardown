/**
 * The physics worker's start (perf revamp phase 6, fixed after phones stayed on the loading screen): a worker that never
 * answers, or whose script fails, is stopped and the start rejects, so the store runs the physics on the page.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CarLink, type Port } from '../src/sim/carLink.ts'

const START = { x: 0, y: 0, heading: 0, load: 'driver' as const, bugs: false }

function stub() {
  const port: Port & { stopped: boolean } = {
    onmessage: null,
    onerror: null,
    stopped: false,
    postMessage() {},
    terminate() { port.stopped = true },
  }
  return port
}

test('physics worker start: no answer in time rejects and stops the worker', async () => {
  const port = stub()
  await assert.rejects(CarLink.open(port, {}, START, undefined, 30), /no answer within/)
  assert.equal(port.stopped, true)
  assert.equal(port.onmessage, null)
})

test('physics worker start: a script that fails rejects at once and stops the worker', async () => {
  const port = stub()
  const opening = CarLink.open(port, {}, START, undefined, 60000)
  port.onerror?.({ message: 'failed to fetch the worker' })
  await assert.rejects(opening, /failed to fetch/)
  assert.equal(port.stopped, true)
})

test('physics worker start: an error message from the worker rejects', async () => {
  const port = stub()
  const opening = CarLink.open(port, {}, START, undefined, 60000)
  port.onmessage?.({ data: { t: 'error', message: 'out of memory' } })
  await assert.rejects(opening, /out of memory/)
  assert.equal(port.stopped, true)
})
