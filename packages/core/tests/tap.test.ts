import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { MouseEvent, PointerEvent } from 'react'
import { tap } from '../src/controls/tap.ts'

/** Buttons that work from any finger (controls/tap.ts): what the page finds under the finger as it lifts decides, not the drawn edge. */

let under: unknown = null
const page = globalThis as { document?: unknown }
const had = page.document
page.document = { elementFromPoint: () => under }
afterEach(() => { under = null })
process.on('exit', () => { page.document = had })

function button() {
  const icon = {}
  const el = { dataset: {} as Record<string, string>, disabled: false, contains: (n: unknown) => n === el || n === icon }
  let count = 0
  const on = tap(() => { count++ })
  return {
    el, icon,
    count: () => count,
    lift: (pointerType = 'touch') => on.onPointerUp({ pointerType, button: 0, clientX: 5, clientY: 60, currentTarget: el } as unknown as PointerEvent<HTMLButtonElement>),
    click: () => on.onClick({ currentTarget: el } as unknown as MouseEvent<HTMLButtonElement>),
  }
}

test('a finger lifted over the button works it once, and its own click after that is ignored', () => {
  const b = button()
  under = b.el
  b.lift()
  b.click()
  assert.equal(b.count(), 1)
})

test('it works wherever the button reacts: on its symbol, and past its drawn edge', () => {
  const b = button()
  under = b.icon
  b.lift()
  assert.equal(b.count(), 1)
  // The reacting area past the edge is a pseudo-element, for which the page answers with the button itself.
  under = b.el
  b.lift()
  assert.equal(b.count(), 2)
})

test('a finger that slid off to something else, or off the page, does nothing', () => {
  const b = button()
  under = {}
  b.lift()
  under = null
  b.lift()
  assert.equal(b.count(), 0)
})

test('a mouse and the keyboard work it by its click, and a disabled button not at all', () => {
  const b = button()
  under = b.el
  b.lift('mouse')
  assert.equal(b.count(), 0)
  b.click()
  assert.equal(b.count(), 1)
  b.el.disabled = true
  b.lift()
  assert.equal(b.count(), 1)
})
