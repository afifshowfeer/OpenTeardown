import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Vector3, type BatchedMesh, type DataTexture, type Material } from 'three'
import { CarProxy, joinMeshes, movePieces, splitPieces, thin } from '../src/scene/carProxy.ts'

/** A little car: a body with a wheel on a knuckle, and a spring that is squashed; the root stands somewhere odd. */
function car() {
  const root = new Group()
  root.position.set(3, 1, -2)
  root.rotation.set(0.1, 0.7, -0.05)
  const add = (parent: Object3D, name: string, at: [number, number, number], material = name) => {
    const m = new Mesh(new BoxGeometry(0.4, 0.3, 0.2), new MeshStandardMaterial({ name: material }))
    m.name = name
    m.position.set(...at)
    m.rotation.set(0.3, at[0], 0.2)
    parent.add(m)
    return m
  }
  const body = add(root, 'body', [0, 1, 0])
  const frame = new Object3D()
  frame.position.set(0.5, -0.2, 1)
  body.add(frame)
  const knuckle = new Object3D()
  knuckle.position.set(0.1, 0.1, 0.1)
  frame.add(knuckle)
  const bracket = add(knuckle, 'bracket', [0.1, 0, 0])
  const wheel = add(bracket, 'wheel', [0.2, 0, 0])
  const spring = add(frame, 'spring', [0, 0.3, 0])
  return { root, body, knuckle, bracket, wheel, spring }
}

test('each piece of the copy follows the real part through nested moves', () => {
  const { root, knuckle, wheel, spring, bracket, body } = car()
  const { pieces, pieceOf } = splitPieces(root, new Set<Object3D>([knuckle, wheel, spring]))
  assert.equal(pieces.length, 4)
  assert.equal(pieceOf.get(body), 0)
  assert.equal(pieceOf.get(bracket), pieceOf.get(knuckle))
  const toRoot = root.matrixWorld.clone().invert()
  const baked = [body, bracket, wheel, spring].map((mesh) => {
    const piece = pieces[pieceOf.get(mesh)!]
    return { mesh, piece, matrix: piece.rest.clone().invert().multiply(toRoot).multiply(mesh.matrixWorld) }
  })
  knuckle.rotation.y = 0.5
  knuckle.position.y += 0.07
  wheel.rotation.x = 2
  spring.scale.y = 0.6
  movePieces(pieces)
  root.updateMatrixWorld(true)
  for (const { mesh, piece, matrix } of baked) {
    const real = new Vector3(0.2, 0.15, 0.1).applyMatrix4(mesh.matrixWorld)
    const copy = new Vector3(0.2, 0.15, 0.1).applyMatrix4(matrix).applyMatrix4(piece.now).applyMatrix4(root.matrixWorld)
    assert.ok(real.distanceTo(copy) < 1e-9, `${mesh.name} is ${real.distanceTo(copy)} m off`)
  }
})

test('joined meshes keep their triangles facing out, mirrored parts included', () => {
  const box = new BoxGeometry(1, 1, 1)
  const mirror = new Object3D()
  mirror.scale.x = -1
  mirror.position.x = 5
  mirror.updateMatrix()
  const joined = joinMeshes([{ geometry: box, matrix: new Object3D().matrix, slot: 3 }, { geometry: box, matrix: mirror.matrix, slot: 7 }])
  const p = joined.getAttribute('position'), n = joined.getAttribute('normal'), index = joined.index!
  assert.equal(index.count, 72)
  assert.deepEqual([joined.getAttribute('slot').getX(0), joined.getAttribute('slot').getX(24)], [3, 7])
  const [a, b, c, m] = Array.from({ length: 4 }, () => new Vector3())
  for (let k = 0; k < index.count; k += 3) {
    a.fromBufferAttribute(p, index.getX(k))
    b.fromBufferAttribute(p, index.getX(k + 1)).sub(a)
    c.fromBufferAttribute(p, index.getX(k + 2)).sub(a)
    assert.ok(b.cross(c).dot(m.fromBufferAttribute(n, index.getX(k))) > 0)
  }
})

test('thinning for the shadow keeps the shape within a cell and drops what collapses', () => {
  const fine = joinMeshes([{ geometry: new BoxGeometry(1, 1, 1, 40, 40, 40), matrix: new Object3D().matrix, slot: 0 }])
  const coarse = thin(fine, 0.1)
  assert.ok(coarse.index!.count < fine.index!.count / 8)
  coarse.computeBoundingBox()
  const { min, max } = coarse.boundingBox!
  for (const v of [min.x, min.y, min.z]) assert.ok(Math.abs(v + 0.5) < 0.1)
  for (const v of [max.x, max.y, max.z]) assert.ok(Math.abs(v - 0.5) < 0.1)
})

test('thinning what is seen keeps colours apart and edges sharp', () => {
  const box = new BoxGeometry(1, 1, 1, 100, 100, 100)
  const half = new Matrix4().makeTranslation(1, 0, 0)
  const joined = joinMeshes([{ geometry: box, matrix: new Matrix4(), slot: 3 }, { geometry: box, matrix: half, slot: 5 }])
  const coarse = thin(joined, 0.05, true)
  assert.ok(coarse.index!.count < joined.index!.count / 8)
  const normal = coarse.getAttribute('normal')
  const slot = coarse.getAttribute('slot')
  // The two boxes touch, but no vertex is shared between their colours, and every face still points straight out.
  assert.deepEqual([...new Set(slot.array)].sort(), [3, 5])
  for (let k = 0; k < normal.count; k++) {
    assert.ok(Math.abs(Math.max(...[normal.getX(k), normal.getY(k), normal.getZ(k)].map(Math.abs)) - 1) < 1e-6)
  }
  const index = coarse.index!
  for (let k = 0; k < index.count; k += 3) assert.equal(slot.getX(index.getX(k)), slot.getX(index.getX(k + 1)))
})

test('the copy is a few draws, and closing it leaves the model as it was', () => {
  const { root, knuckle, wheel, spring } = car()
  const pose = new Group()
  pose.add(root)
  const proxy = new CarProxy({ root, moving: new Set<Object3D>([knuckle, wheel, spring]), live: new Set(), glowing: new Map(), inside: (m) => m === spring })
  proxy.build(pose, new Set([wheel]))
  assert.deepEqual(proxy.meshes.map((m) => m.name), ['Car_Solid', 'Car_Inside', 'Car_Shadow'])
  proxy.layer(true)
  assert.equal(wheel.layers.mask, 8)
  proxy.update(true, true, false)
  assert.deepEqual(proxy.meshes.map((m) => m.visible), [true, false, true])
  proxy.sleep(true)
  proxy.sleep(false)
  assert.ok(!Object.hasOwn(root, 'updateMatrixWorld'))
  proxy.dispose()
  assert.equal(wheel.layers.mask, 1)
  assert.deepEqual(pose.children, [root])
})

test('the copy gets simpler when the level goes down in a drive, in the same place, and never finer again', () => {
  const root = new Group(), pose = new Group()
  root.add(new Mesh(new BoxGeometry(1, 1, 1, 60, 60, 60), new MeshStandardMaterial({ name: 'Paint' })))
  pose.add(root)
  root.updateMatrixWorld(true)
  const proxy = new CarProxy({ root, moving: new Set(), live: new Set(), glowing: new Map(), inside: () => false })
  proxy.build(pose, new Set())
  proxy.update(true, false, false)
  const corners = () => (proxy.meshes[0] as Mesh).geometry.index!.count
  const whole = corners(), children = pose.children.length
  proxy.thinTo(0.1)
  const thinned = corners()
  assert.ok(thinned < whole / 4, `${whole} to ${thinned}`)
  assert.deepEqual([proxy.meshes[0].name, proxy.meshes[0].visible, pose.children.length], ['Car_Solid', true, children])
  proxy.thinTo(0.01)
  assert.equal(corners(), thinned)
  proxy.update(true, false, false)
  proxy.dispose()
  assert.deepEqual(pose.children, [root])
})

test('parts that glow together share a colour, and the clear coat reaches the palette', () => {
  const root = new Group()
  const add = (name: string, material: MeshStandardMaterial) => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), material)
    mesh.name = name
    root.add(mesh)
    return material
  }
  const steel = () => new MeshStandardMaterial({ name: 'Steel' })
  const [left, right, rear] = [add('fl', steel()), add('fr', steel()), add('rl', steel())]
  add('bracket', steel())
  add('roof', new MeshPhysicalMaterial({ name: 'Paint', clearcoat: 1, roughness: 0.25 }))
  const glowing = new Map<Material, string>([[left, 'front brakes'], [right, 'front brakes'], [rear, 'rear brakes']])
  const proxy = new CarProxy({ root, moving: new Set(), live: new Set(), glowing, inside: () => false })
  const pose = new Group()
  pose.add(root)
  proxy.build(pose, new Set())
  const solid = proxy.meshes.find((m) => m.name === 'Car_Solid') as BatchedMesh
  const slots = [...new Set(solid.geometry.getAttribute('slot').array)].sort()
  assert.deepEqual(slots, [0, 1, 2, 3])

  // The numbers the shader is given: a row each for colour, glow and surface.
  const shader = { uniforms: {} as Record<string, { value: DataTexture }>, vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: ['common', 'color_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'emissivemap_fragment', 'lights_physical_fragment', 'opaque_fragment'].map((c) => `#include <${c}>`).join('\n') }
  ;(solid.material as Material).onBeforeCompile(shader as never, null as never)
  const { data, width } = shader.uniforms.carPalette.value.image as { data: Float32Array; width: number }
  const texel = (slot: number, row: number) => [...data.subarray((row * width + slot) * 4, (row * width + slot) * 4 + 4)]
  left.emissive.setRGB(1, 0.5, 0)
  left.emissiveIntensity = 2
  proxy.update(true, false, false)
  assert.deepEqual(texel(0, 1), [2, 1, 0, 0])
  assert.deepEqual([texel(1, 1), texel(2, 1)], [[0, 0, 0, 0], [0, 0, 0, 0]])
  assert.deepEqual(texel(3, 2), [0.25, 0, 1, 0])

  // Nothing new, nothing sent to the graphics card.
  const { version } = shader.uniforms.carPalette.value
  proxy.update(true, false, false)
  assert.equal(shader.uniforms.carPalette.value.version, version)
  proxy.dispose()
})
