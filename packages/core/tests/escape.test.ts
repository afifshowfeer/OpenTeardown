import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { catchEscape } from '../src/controls/escape.ts'

// What Escape closes (src/controls/escape.ts): the dialog on top first, and the view behind it only when none is open.

/** A window as a browser has it, which Node lacks: those who listen on the way down (capture) hear a key before the page does. */
const down = new EventTarget(), up = new EventTarget()
const side = (capture?: boolean) => (capture ? down : up)
Object.assign(globalThis, {
  window: {
    addEventListener: (type: string, fn: EventListener, capture?: boolean) => side(capture).addEventListener(type, fn),
    removeEventListener: (type: string, fn: EventListener, capture?: boolean) => side(capture).removeEventListener(type, fn),
  },
})
let seenByPage: string[] = []
beforeEach(() => { seenByPage = [] })
window.addEventListener('keydown', (e) => { seenByPage.push(e.key) })

/** Presses a key; returns whether somebody took it (its default is prevented). */
const press = (key: string) => {
  let stopped = false
  const e = Object.assign(new Event('keydown', { cancelable: true }), { key, stopImmediatePropagation: () => { stopped = true } })
  down.dispatchEvent(e)
  if (!stopped) up.dispatchEvent(e)
  return e.defaultPrevented
}

test('Escape closes the last one opened, and the page behind sees none of it', () => {
  const closed: string[] = []
  const settings = catchEscape(() => closed.push('settings'))
  const keyChooser = catchEscape(() => closed.push('key chooser'))
  assert.equal(press('Escape'), true)
  assert.deepEqual(closed, ['key chooser'])
  keyChooser()
  press('Escape')
  assert.deepEqual(closed, ['key chooser', 'settings'])
  assert.deepEqual(seenByPage, [])
  settings()
})

test('with nothing open, Escape is the page’s again, and other keys always were', () => {
  const shut = catchEscape(() => assert.fail('closed by another key'))
  press('w')
  shut()
  assert.equal(press('Escape'), false)
  assert.deepEqual(seenByPage, ['w', 'Escape'])
})

test('one closed out of its turn leaves the others in place', () => {
  const closed: string[] = []
  const first = catchEscape(() => closed.push('first'))
  const second = catchEscape(() => closed.push('second'))
  first()
  press('Escape')
  assert.deepEqual(closed, ['second'])
  second()
  press('Escape')
  assert.deepEqual(seenByPage, ['Escape'])
})
