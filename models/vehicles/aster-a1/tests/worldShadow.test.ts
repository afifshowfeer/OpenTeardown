import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DirectionalLight, Matrix4, ShaderChunk, Vector3 } from 'three'
import { inMap, onGrid, outOfRoom, ROOM, shadowMargin, windowAt } from '../src/scene/worldShadow.ts'
import { GRAPHICS } from '../src/scene/graphics.ts'
import { useBeam } from '../src/scene/headlampBeam.ts'
import { crownLights, shadowBox } from '../src/scene/worldScatter.ts'

// The sun's cached shadow map (src/scene/worldShadow.ts, perf revamp phase 7): a border of whole texels round the plain map.

test('the cached map keeps the plain map\'s texels: same size, on the same grid, about ROOM m further each way', () => {
  for (const g of Object.values(GRAPHICS)) {
    const { texels, room, size } = shadowMargin(g.shadowMap, g.shadowSize)
    const texel = g.shadowSize / g.shadowMap
    // The same texel, so the shadows are as sharp as before.
    assert.ok(Math.abs((g.shadowSize + 2 * room) / size - texel) < 1e-12, g.level)
    // Whole texels on each side: the centre texel's edges fall where they did, so a car at rest is shadowed to the pixel.
    assert.equal(size, g.shadowMap + 2 * texels)
    assert.ok(Number.isInteger(texels) && texels > 0)
    // In fours: the fading plants' 4x4 dither falls on the same texels.
    assert.equal(texels % 4, 0, g.level)
    assert.ok(Math.abs(room - ROOM) <= 2 * texel + 1e-9, `${g.level}: ${room} m`)
  }
})

test('the map is drawn again once the car has gone further than the room across the sun, never along it', () => {
  const box = shadowBox([0.35, -0.5, 0.79], 42)
  const room = 4
  // Along the sun the shadow camera's picture does not change.
  const [dx, dy, dz] = box.d
  assert.equal(outOfRoom(box, dx * 50, dy * 50, dz * 50, room), false)
  for (const e of [box.e1, box.e2]) {
    assert.equal(outOfRoom(box, e[0] * 3.9, e[1] * 3.9, e[2] * 3.9, room), false)
    assert.equal(outOfRoom(box, e[0] * 4.1, e[1] * 4.1, e[2] * 4.1, room), true)
    assert.equal(outOfRoom(box, -e[0] * 4.1, -e[1] * 4.1, -e[2] * 4.1, room), true)
  }
})

test('the sun\'s window lies on the cached map\'s grid, within half a texel of the car, and never past its margin', () => {
  const texel = 42 / 1024
  for (const [x, y] of [[0, 0], [0.01, -0.03], [1.234, -2.5], [3.99, 3.99]]) {
    const { u, v } = windowAt(x, y, texel, 98)
    assert.ok(Number.isInteger(u) && Number.isInteger(v))
    assert.ok(Math.abs(u * texel - x) <= texel / 2 + 1e-12 && Math.abs(v * texel - y) <= texel / 2 + 1e-12)
  }
  assert.deepEqual(windowAt(0, 0, texel, 98), { u: 0, v: 0 })
  assert.deepEqual(windowAt(10, -10, texel, 98), { u: 98, v: -98 })
})

test('a map drawn while the car moves sits on a grid fixed to the island: across the sun on whole texels, along it where the car is', () => {
  const box = shadowBox([0.35, -0.5, 0.79], 42)
  const texel = 42 / 1024
  const dot = (a: number[], p: { x: number; y: number; z: number }) => a[0] * p.x + a[1] * p.y + a[2] * p.z
  for (const [x, y, z] of [[0, 0, 0], [123.456, -78.9, 12.3], [-512.01, 300.77, 41.2]]) {
    const g = onGrid(box, x, y, z, texel)
    for (const e of [box.e1, box.e2]) {
      const k = dot(e, g) / texel
      assert.ok(Math.abs(k - Math.round(k)) < 1e-6, `${k}`)
      assert.ok(Math.abs(dot(e, g) - dot(e, { x, y, z })) <= texel / 2 + 1e-9)
    }
    // Along the sun it has not moved.
    assert.ok(Math.abs(dot(box.d, g) - dot(box.d, { x, y, z })) < 1e-9)
  }
})

test("a place in the land's map is where three.js would have it for the light that drew the map", () => {
  const towards = new Vector3(0.3, 0.64, -0.7).normalize(), at = new Vector3(3, 1.5, -2), reach = 25
  const across = new Vector3().crossVectors(new Vector3(0, 1, 0), towards).normalize(), up = new Vector3().crossVectors(towards, across)
  const sun = new DirectionalLight(), { camera } = sun.shadow
  Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 400 })
  sun.target.position.copy(at)
  sun.position.copy(towards).multiplyScalar(150).add(at)
  sun.target.updateMatrixWorld()
  sun.updateMatrixWorld()
  camera.updateProjectionMatrix()
  sun.shadow.updateMatrices(sun)
  const ours = inMap(at, across, up, towards, reach, false, new Matrix4())
  for (const p of [at, new Vector3(0, 0, 0), new Vector3(-9, 4, 12)]) {
    const a = p.clone().applyMatrix4(ours), b = p.clone().applyMatrix4(sun.shadow.matrix)
    assert.ok(a.distanceTo(b) < 1e-6, `${a.toArray()} and ${b.toArray()}`)
    // With the depth the other way round (a float buffer), near is 1.
    const c = p.clone().applyMatrix4(inMap(at, across, up, towards, reach, true, new Matrix4()))
    assert.ok(Math.abs(a.z + c.z - 1) < 1e-6 && a.x === c.x && a.y === c.y)
  }
})

test("a crown's light shadow is in the sun's light only, by day and with the headlamps' beams in the shader", () => {
  const undo = useBeam()
  const night = ShaderChunk.lights_fragment_begin
  undo()
  for (const chunk of [ShaderChunk.lights_fragment_begin, night]) {
    const lines = crownLights(chunk).split('\n').filter((line) => line.includes('crownShade('))
    assert.equal(lines.length, 1)
    assert.match(lines[0], /directionalShadowMap\[ i \].*shadowIntensity \* crownShade\( vDirectionalShadowCoord\[ i \] \),/)
  }
})
