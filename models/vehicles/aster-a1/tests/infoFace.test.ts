import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { INFO_GLASS, nextTurn, rangeKm, sayDistance } from '../src/scene/infoFace.ts'

const cockpit = readFileSync(new URL('../blender/cockpit.py', import.meta.url), 'utf8')
const build = readFileSync(new URL('../blender/build.py', import.meta.url), 'utf8')
const cabin = readFileSync(new URL('../src/scene/pose/cabin.ts', import.meta.url), 'utf8')

test('the infotainment face matches the glass the model builds, and glows as a screen', () => {
  const half = /INFO_HALF = \(([\d.]+), ([\d.]+)\)/.exec(cockpit)!
  assert.deepEqual([Number(half[1]), Number(half[2])], [INFO_GLASS.w, INFO_GLASS.h])
  assert.match(build, /\("Int_Infotainment", cockpit\.infotainment, \[GLOSS_BLACK, cockpit\.INFO_FACE, SILVER\]\)/)
  assert.match(cockpit, /INFO_FACE = material\("InfoFace"/)
  assert.match(cabin, /'InfoFace'/)
})

test('the route turns every 900 m, alternately right and left, counting down to each turn', () => {
  assert.deepEqual(nextTurn(0), { left: 900, right: true, street: 'Harbour Road' })
  const a = nextTurn(0.4)
  assert.ok(Math.abs(a.left - 500) < 1e-9 && a.right)
  const b = nextTurn(0.95)
  assert.ok(Math.abs(b.left - 850) < 1e-9 && !b.right)
  assert.equal(b.street, 'Ridge Lane')
})

test('the turn card says metres to the nearest 10, then kilometres, and the range follows the fuel', () => {
  assert.equal(sayDistance(347), '350 m')
  assert.equal(sayDistance(4), '0 m')
  assert.equal(sayDistance(1250), '1.3 km')
  assert.equal(rangeKm(0.74), 510)
  assert.equal(rangeKm(0), 0)
  assert.equal(rangeKm(-0.1), 0)
})
