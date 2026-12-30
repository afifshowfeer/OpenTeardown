// What the island gives back when it closes, and how it mends itself after a dropped connection.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial } from 'three'
import { freeShapes } from '../src/scene/worldData.ts'
import { Retries } from '../src/scene/retries.ts'

test('closing the island frees every shape on it, and of the materials only the cut-out ones', () => {
  const island = new Group(), roads = new Group()
  const material = new MeshBasicMaterial(), leaves = new MeshBasicMaterial({ alphaTest: 0.5 })
  const road = new Mesh(new BoxGeometry(), material), trees = new InstancedMesh(new BoxGeometry(), leaves, 3)
  trees.visible = false
  roads.add(road)
  island.add(roads, trees)
  const freed: string[] = []
  road.geometry.addEventListener('dispose', () => freed.push('road'))
  trees.geometry.addEventListener('dispose', () => freed.push('tree'))
  trees.addEventListener('dispose', () => freed.push('places of the trees'))
  material.addEventListener('dispose', () => freed.push('material'))
  leaves.addEventListener('dispose', () => freed.push('leaves'))
  freeShapes(island)
  assert.deepEqual(freed.sort(), ['leaves', 'places of the trees', 'road', 'tree'])
})

test('land that could not be fetched is asked for again: after 2 s, 4, 8, 16, then every half minute', () => {
  const r = new Retries()
  assert.equal(r.waits('a.glb', 0), false)
  assert.equal(r.fail('a.glb', 1000), 2000)
  assert.equal(r.waits('a.glb', 2999), true)
  assert.equal(r.waits('b.glb', 2999), false)
  assert.equal(r.waits('a.glb', 3000), false)
  assert.deepEqual([4, 5, 6, 7, 8].map(() => r.fail('a.glb', 0)), [4000, 8000, 16000, 30000, 30000])
  // Once it is in, the next failure starts from the beginning.
  r.came('a.glb')
  assert.equal(r.waits('a.glb', 1), false)
  assert.equal(r.fail('a.glb', 0), 2000)
})
