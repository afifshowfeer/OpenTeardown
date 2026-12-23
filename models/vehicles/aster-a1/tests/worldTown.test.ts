import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, ShaderLib, Vector3 } from 'three'
import { FACADE, facadeMaterial, facadeUniforms, floorShift } from '../src/scene/worldFacade.ts'
import { LAMPS, lampHeads, setUpLamps, WINDOWS } from '../src/scene/worldLamps.ts'

// The town's walls and the island's lamps by night (world revamp, phase 9).

const uvs = (v: number[]) => ({ count: v.length, getY: (i: number) => v[i] })

test('facades: the storey count is found from the UVs as the export flips and shifts them', () => {
  // glTF writes v' = 1 - v, and bake_objects.py takes the whole tiles below the lowest v off each primitive.
  assert.equal(floorShift(uvs([1 - 0.0, 1 - 3.2])), 0, 'a wall from the ground up')
  assert.equal(floorShift(uvs([1 - 2.0, 1 - 2.6, 1 - 3.0])), 2, 'a primitive starting on the third storey')
  assert.equal(floorShift(uvs([1 - 0.9995, 1 - 2.0])), 1, 'within a hair of a whole storey counts as on it')
  assert.equal(floorShift(uvs([])), 0)
})

test('facades: the patch finds every place it changes in three.js\'s own standard shader', () => {
  const material = new MeshStandardMaterial({ name: 'WB_town_facade_0' })
  facadeMaterial(material, 2)
  const shader = {
    uniforms: { ...ShaderLib.standard.uniforms },
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  }
  material.onBeforeCompile(shader as never, null as never)
  assert.equal((shader.uniforms as Record<string, { value: number }>).fFloor0.value, 2)
  assert.equal((shader.uniforms as Record<string, unknown>).fNight, facadeUniforms.fNight, 'one night for every wall')
  assert.ok(!shader.fragmentShader.includes('#include <map_fragment>'))
  for (const s of ['totalEmissiveRadiance += fEmit', 'roughnessFactor = fRough', 'vFEye']) assert.ok(shader.fragmentShader.includes(s), s)
  assert.ok(shader.vertexShader.includes('vFEye = '))
  assert.equal(material.customProgramCacheKey(), 'world-facade')
  assert.ok(FACADE.lit > 0.2 && FACADE.lit < 0.6, 'some rooms lit by night, not all')
})

/** A lamp mesh of small boxes, one per head, each `low` above the ground, as the build would export it. */
function lampMesh(name: string, heads: [number, number, number][]) {
  const parts = heads.map(([x, y, z]) => new BoxGeometry(0.4, 0.2, 0.4).translate(x, y + 0.1, z))
  const position = new Float32Array(parts.flatMap((g) => [...(g.getAttribute('position').array as Float32Array)]))
  const geometry = new BoxGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setIndex(null)
  return new Mesh(geometry, new MeshStandardMaterial({ name }))
}

test('lamps: heads are told apart by place, each at its lowest point', () => {
  const mesh = lampMesh('WB_town_lamp', [[0, 6, 0], [20, 7, 5], [-30, 6.5, 40]])
  const heads = lampHeads(mesh.geometry.getAttribute('position') as never)
  assert.equal(heads.length, 3)
  const near = (p: { x: number, z: number, low: number }, x: number, z: number, low: number) =>
    Math.abs(p.x - x) < 1e-6 && Math.abs(p.z - z) < 1e-6 && Math.abs(p.low - low) < 1e-6
  assert.ok(near(heads[1], 20, 5, 7))
  assert.ok(near(heads[2], -30, 40, 6.5))
})

test('lamps: dark by day; by night the glass glows, the pools lie on the ground and the windows are lit', () => {
  const root = new Group()
  const street = lampMesh('WB_town_lamp', [[0, LAMPS.WB_town_lamp.drop, 0], [25, LAMPS.WB_town_lamp.drop, 0]])
  const flood = lampMesh('WB_yk_flood', [[-12.5, 10 + LAMPS.WB_yk_flood.drop, 45.5]])
  const window = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: 'WB_yk_glass' }))
  street.position.set(100, 0, 0)
  street.updateMatrix()
  root.add(street, flood, window)
  const lamps = setUpLamps(root)
  const pools = root.children.filter((o): o is InstancedMesh => (o as InstancedMesh).isInstancedMesh)
  assert.deepEqual(pools.map((p) => p.name), ['LampPools', 'LampWash'], 'two draws for every lamp on the island')

  const at = (pool: InstancedMesh, i: number) => new Vector3().setFromMatrixPosition(new Matrix4().fromArray(pool.instanceMatrix.array, i * 16))
  for (const pool of pools) {
    assert.equal(pool.count, 4, 'the floodlight lights its wall too')
    assert.ok(at(pool, 1).distanceTo(new Vector3(125, 0.04, 0)) < 1e-4, 'under its head, carried with its mesh')
    // Thrown 6 m along the build's x, out into the yard, on the ground 10 m up.
    assert.ok(at(pool, 2).distanceTo(new Vector3(-6.5, 10.04, 45.5)) < 1e-4)
    const scale = new Vector3().setFromMatrixScale(new Matrix4().fromArray(pool.instanceMatrix.array, 2 * 16))
    assert.ok(Math.abs(scale.x - LAMPS.WB_yk_flood.reach) < 1e-6)
    // On the gable behind it, standing up and facing out (east, the build's +x), below the lamp.
    const wall = LAMPS.WB_yk_flood.wall!
    assert.ok(at(pool, 3).distanceTo(new Vector3(-12.5 - wall.back, 10 + LAMPS.WB_yk_flood.drop - wall.down, 45.5)) < 1e-4)
    const facing = new Vector3(0, 1, 0).applyMatrix4(new Matrix4().extractRotation(new Matrix4().fromArray(pool.instanceMatrix.array, 3 * 16)))
    assert.ok(facing.distanceTo(new Vector3(1, 0, 0)) < 1e-6)
  }

  const glass = street.material as MeshStandardMaterial
  const lit = window.material as MeshStandardMaterial
  lamps.update(0, 1)
  assert.equal(glass.emissiveIntensity, 0)
  assert.equal(lit.emissiveIntensity, 0)
  assert.ok(pools.every((p) => !p.visible), 'nothing drawn by day')

  lamps.update(1, 10)
  assert.ok(glass.emissiveIntensity > 0)
  assert.equal(lit.emissiveIntensity, WINDOWS.WB_yk_glass * 10, 'multiplied by dusk.lamps')
  assert.ok(pools.every((p) => p.visible))
  lamps.dispose()
  assert.equal(root.children.length, 3)
})
