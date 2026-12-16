import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, Fog, Group, NoToneMapping, PCFShadowMap, PerspectiveCamera, ACESFilmicToneMapping, VSMShadowMap, Vector3 } from 'three'
import { HOME_ORBIT, stageFor } from '../src/views.ts'
import { clearWorld, type RendererLike, resetPose, restoreCamera, restoreRenderer, saveCamera, saveRenderer } from '../src/scene/keep.ts'

const World = () => null

test('with no view open, or a view without a world, the explorer keeps its own light, camera and orbit limits', () => {
  for (const view of [null, {}, { ownsCamera: false }]) {
    const stage = stageFor(view)
    assert.equal(stage.world, false)
    assert.equal(stage.homeLighting, true)
    assert.equal(stage.ownsCamera, false)
    assert.deepEqual(stage.orbit, { enabled: true, ...HOME_ORBIT })
    assert.equal(stage.far, null)
  }
  assert.deepEqual(HOME_ORBIT, { minDistance: 0.2, maxDistance: 14, maxPolarAngle: Math.PI * 0.52 })
})

test('a view with a world turns the home lighting off', () => {
  const stage = stageFor({ World })
  assert.equal(stage.world, true)
  assert.equal(stage.homeLighting, false)
  assert.equal(stage.ownsCamera, false, 'a world alone does not take the camera')
  assert.equal(stage.orbit.enabled, true)
})

test('a view that owns the camera disables the orbit controls and lifts their limits', () => {
  const stage = stageFor({ World, ownsCamera: true, far: 2500 })
  assert.equal(stage.ownsCamera, true)
  assert.equal(stage.orbit.enabled, false)
  assert.equal(stage.orbit.maxDistance, Infinity)
  assert.equal(stage.orbit.maxPolarAngle, Math.PI)
  assert.equal(stage.far, 2500)
})

test('the camera is given back exactly as it was', () => {
  const camera = new PerspectiveCamera(35, 1.5, 0.1, 1000)
  camera.position.set(5.2, 2.4, 5.2)
  camera.lookAt(0, 0.6, 0)
  const target = new Vector3(0, 0.6, 0)
  const before = saveCamera(camera, target)

  camera.position.set(100, 3, -40)
  camera.up.set(1, 0, 0)
  camera.lookAt(0, 0, 0)
  camera.fov = 60
  camera.far = 2500
  target.set(9, 9, 9)
  restoreCamera(camera, before, true, target)

  assert.deepEqual(camera.position.toArray(), [5.2, 2.4, 5.2])
  assert.deepEqual(camera.quaternion.toArray(), before.quaternion.toArray())
  assert.deepEqual(camera.up.toArray(), [0, 1, 0])
  assert.equal(camera.fov, 35)
  assert.equal(camera.far, 1000)
  assert.deepEqual(target.toArray(), [0, 0.6, 0])
  assert.deepEqual(camera.projectionMatrix.toArray(), new PerspectiveCamera(35, 1.5, 0.1, 1000).projectionMatrix.toArray())
})

test('a view that only set the far plane gets only the far plane put back', () => {
  const camera = new PerspectiveCamera(35, 1, 0.1, 1000)
  const before = saveCamera(camera)
  camera.far = 2500
  camera.position.set(1, 2, 3) // the explorer's own framing moved it meanwhile
  restoreCamera(camera, before, false)
  assert.equal(camera.far, 1000)
  assert.deepEqual(camera.position.toArray(), [1, 2, 3])
})

test("leaving a world clears its sky, fog and light, and puts the renderer's settings back", () => {
  const scene = { background: new Color('#88aaff') as Color | null, fog: new Fog('#ccc', 10, 900) as Fog | null, environment: null }
  clearWorld(scene)
  assert.equal(scene.background, null)
  assert.equal(scene.fog, null)
  assert.equal(scene.environment, null)

  const gl: RendererLike = { shadowMap: { enabled: false, type: PCFShadowMap }, toneMapping: NoToneMapping, toneMappingExposure: 1 }
  const saved = saveRenderer(gl)
  gl.shadowMap.enabled = true
  gl.shadowMap.type = VSMShadowMap
  gl.toneMapping = ACESFilmicToneMapping
  gl.toneMappingExposure = 0.6
  restoreRenderer(gl, saved)
  assert.deepEqual(gl, { shadowMap: { enabled: false, type: PCFShadowMap }, toneMapping: NoToneMapping, toneMappingExposure: 1 })
})

test("the model's pose goes back to identity, and the model keeps its own frame beneath it", () => {
  const pose = new Group()
  const root = new Group()
  const wheel = new Group()
  wheel.position.set(0.76, 0.31, 1.3)
  root.add(wheel)
  pose.add(root)
  pose.position.set(120, 4, -300)
  pose.rotation.set(0.05, 1.2, -0.02)
  pose.updateMatrixWorld(true)
  assert.deepEqual(root.position.toArray(), [0, 0, 0], 'the root itself is never moved')
  // A point in the car's frame comes back the same through the pose.
  const local = root.worldToLocal(wheel.getWorldPosition(new Vector3()))
  assert.ok(local.distanceTo(wheel.position) < 1e-9)

  resetPose(pose)
  assert.deepEqual(pose.position.toArray(), [0, 0, 0])
  assert.deepEqual(pose.quaternion.toArray(), [0, 0, 0, 1])
  assert.ok(wheel.getWorldPosition(new Vector3()).distanceTo(wheel.position) < 1e-9)
})
