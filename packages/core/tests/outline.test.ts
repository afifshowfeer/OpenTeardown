import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, EdgesGeometry, SphereGeometry, TorusKnotGeometry } from 'three'
import { sharpEdges } from '../src/scene/outline.ts'

/** Lines in an order of their own, each written from its lesser end. */
function lines(at: ArrayLike<number>) {
  const out: string[] = []
  for (let i = 0; i < at.length; i += 6) {
    const [a, b] = [0, 3].map((k) => [at[i + k], at[i + k + 1], at[i + k + 2]].map((n) => (n + 0).toFixed(6)).join(' '))
    out.push(a < b ? `${a} | ${b}` : `${b} | ${a}`)
  }
  return out.sort()
}
const same = (geometry: BufferGeometry, what: string) => {
  const theirs = lines(new EdgesGeometry(geometry, 20).getAttribute('position').array)
  assert.deepEqual(lines(sharpEdges(geometry)), theirs, what)
  return theirs.length
}

test('the outlines are the edges three finds, on closed, open and round shapes, with an index and without', () => {
  assert.equal(same(new BoxGeometry(1, 2, 3), 'a box'), 12)
  assert.ok(same(new CylinderGeometry(0.4, 0.7, 1, 12, 1, true), 'an open pipe') > 0)
  assert.ok(same(new CylinderGeometry(0.4, 0.4, 1, 24), 'a drum: its rims, not its round side') >= 48)
  same(new SphereGeometry(0.02, 24, 16), 'a small ball, with thin triangles at its poles')
  same(new SphereGeometry(1, 8, 6), 'a coarse ball')
  same(new TorusKnotGeometry(0.3, 0.1, 64, 8), 'a knot')
  same(new TorusKnotGeometry(0.3, 0.1, 64, 8).toNonIndexed(), 'a knot without an index')
})

test('and on the untidy ones: three faces on one edge, faces twice, faces without a surface, specks', () => {
  const soup = new BufferGeometry()
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  // A few places used again and again, some of them within the same tenth of a millimetre.
  const places = Array.from({ length: 40 }, () => [random() * 0.2 - 0.1, random() * 0.2 - 0.1, random() * 0.2 - 0.1])
  const at: number[] = []
  for (let t = 0; t < 600; t++) for (let k = 0; k < 3; k++) at.push(...places[Math.floor(random() * 40)].map((n) => n + (random() - 0.5) * 2e-5))
  soup.setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
  assert.ok(same(soup, 'a heap of triangles') > 100)
  same(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(0), 3)), 'nothing at all')
})
