import test from 'node:test'
import assert from 'node:assert/strict'
import { BatchedMesh, BoxGeometry, BufferAttribute, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Texture, type BufferGeometry } from 'three'
import type { Piece } from '../src/scene/batches.ts'
import { Samples, SEE_THROUGH } from '../src/scene/samples.ts'

const piece = (base: MeshStandardMaterial, geometry: BufferGeometry = new BoxGeometry()): Piece => {
  const material = base.clone()
  return { mesh: new Mesh(geometry, material), material, base }
}
const seen = (s: Samples) => (s.group.children as Mesh<BufferGeometry, MeshPhysicalMaterial>[]).map((m) =>
  [m.material.name, m instanceof BatchedMesh, m.material.transparent, m.material.clearcoat ?? null])

test('one sample of each kind of casing, solid and see-through, by itself and in a batch where three or more are alike', () => {
  const paint = new MeshPhysicalMaterial({ name: 'Paint', clearcoat: 1 }), glass = new MeshStandardMaterial({ name: 'Glass', transparent: true, opacity: 0.3 })
  const casings = [piece(paint), piece(paint), piece(paint), piece(glass), piece(glass), piece(glass)]
  const s = new Samples(casings)
  assert.deepEqual(seen(s), [
    ['Paint', false, false, 1], ['Paint', true, false, 1], ['Paint', false, true, 0], ['Paint', true, true, 0],
    ['Glass', false, true, null], ['Glass', false, true, 0],
  ])
  assert.equal(s.group.visible, false, 'never shown')
  // Taken from casings that are see-through already (the model was built anew), they are the same.
  for (const c of casings) Object.assign(c.material, SEE_THROUGH)
  assert.deepEqual(seen(new Samples(casings)), seen(s))
})

test('another texture, other data in the shape or a patched shader make another kind; a material that a rig has given is left out', () => {
  const steel = new MeshStandardMaterial({ name: 'Steel' })
  const more = new BoxGeometry()
  more.setAttribute('uv1', more.attributes.uv)
  const casings = [piece(steel), piece(steel), piece(steel, more), piece(steel), piece(steel)]
  casings[3].material.map = new Texture()
  const patch = () => {}, key = () => 'mine'
  Object.assign(casings[4].material, { onBeforeCompile: patch, customProgramCacheKey: key })
  const swapped = piece(steel)
  swapped.mesh.material = steel.clone()
  const s = new Samples([...casings, swapped])
  const all = s.group.children as Mesh<BufferGeometry, MeshStandardMaterial>[]
  assert.equal(all.length, 8, 'four kinds, solid and see-through')
  assert.deepEqual(Object.keys(all[2].geometry.attributes).sort(), ['normal', 'position', 'uv', 'uv1'])
  assert.ok(all.slice(6).every((m) => m.material.onBeforeCompile === patch && m.material.customProgramCacheKey === key))
  // A shape that bends has shaders of its own.
  const spring = new BoxGeometry()
  spring.morphAttributes.position = [new BufferAttribute(new Float32Array(72), 3)]
  assert.equal(new Samples([piece(steel, spring)]).group.children.length, 0)
})
