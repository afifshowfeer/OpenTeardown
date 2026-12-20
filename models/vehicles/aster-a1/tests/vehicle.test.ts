import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildIndex, canExplodeCar, focusFor, isInView, offsetFor, resolvePick, viewPath } from '@openteardown/core/data'
import { validateModel, type ModelFile } from '@openteardown/core/data'
import { useStore } from '@openteardown/core/store'

const packDir = new URL('../', import.meta.url)
const data: ModelFile = JSON.parse(readFileSync(new URL('data.json', packDir), 'utf8'))
const index = buildIndex(data)

interface GltfNode {
  name: string
  mesh?: number
  extras?: Record<string, unknown>
}

/** Reads the node list from the JSON chunk of a binary glTF file. */
function glbNodes(path: string): GltfNode[] {
  const buffer = readFileSync(new URL(path, packDir))
  assert.equal(buffer.toString('utf8', 0, 4), 'glTF')
  return JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
}

const glbNodeNames = (path: string) => new Set(glbNodes(path).map((n) => n.name))

test('vehicle data is valid', () => {
  assert.deepEqual(validateModel(data), [])
})

test('every meshName exists in the model', () => {
  const names = glbNodeNames('model.glb')
  const missing = data.components.filter((c) => c.meshName && !names.has(c.meshName)).map((c) => c.meshName)
  assert.deepEqual(missing, [])
})

test('the four wheels share their meshes', () => {
  const nodes = glbNodes('model.glb')
  for (const part of ['Tyre', 'Rim', 'Hub', 'WheelBolts']) {
    const meshes = ['FL', 'FR', 'RL', 'RR'].map((at) => nodes.find((n) => n.name === `${at}_${part}`)?.mesh)
    assert.ok(meshes[0] !== undefined, `no FL_${part}`)
    assert.equal(new Set(meshes).size, 1, `${part}: ${meshes}`)
  }
})

test('validator reports broken data', () => {
  const broken = structuredClone(data)
  broken.components[0].parentId = 'nowhere'
  broken.components[1].specs.push({ label: 'x', value: 1, status: 'verified' })
  const errors = validateModel(broken).join('\n')
  assert.match(errors, /unknown parent nowhere/)
  assert.match(errors, /verified value needs a source/)
})

test('picking follows the nesting level', () => {
  assert.equal(resolvePick(index, null, 'fl_tyre'), 'wheel_fl')
  assert.equal(resolvePick(index, 'wheel_fl', 'fl_tyre'), 'fl_tyre')
  assert.equal(resolvePick(index, 'wheel_fl', 'body_shell'), null)
})

test('the hood opens the engine bay', () => {
  assert.equal(resolvePick(index, null, 'hood'), 'engine_bay')
  assert.equal(resolvePick(index, 'engine_bay', 'battery'), 'battery')
})

test('opening the engine bay moves only the hood until Explode is pressed', () => {
  const { select, setExploded, reset } = useStore.getState()
  select(index, 'engine_bay')
  assert.equal(useStore.getState().exploded, false)
  setExploded(true)
  select(index, 'battery')
  assert.equal(useStore.getState().exploded, true)
  select(index, 'wheel_fl')
  assert.equal(useStore.getState().exploded, true)
  reset()
  assert.deepEqual(
    index.children.get('engine_bay')!.filter((c) => c.explode?.whenOpen).map((c) => c.id),
    ['hood'],
  )
})

test('selecting a part keeps its assembly focused', () => {
  assert.equal(focusFor(index, 'wheel_fl'), 'wheel_fl')
  assert.equal(focusFor(index, 'fl_rim'), 'wheel_fl')
  assert.equal(focusFor(index, 'glazing'), null)
})

test('a system view includes parts owned by other assemblies', () => {
  assert.equal(resolvePick(index, 'braking', 'fl_caliper'), 'fl_caliper')
  assert.equal(resolvePick(index, 'braking', 'brake_fluid'), 'brake_fluid')
  assert.equal(resolvePick(index, 'braking', 'fl_tyre'), null)
  assert.equal(focusFor(index, 'fl_caliper', 'braking'), 'braking')
  assert.equal(focusFor(index, 'fl_caliper'), 'wheel_fl')
  assert.equal(isInView(index, 'braking', 'fl_disc'), true)
  assert.equal(isInView(index, 'braking', 'fl_rim'), false)
  assert.deepEqual(viewPath(index, 'braking', 'fl_disc').map((c) => c.id), ['braking', 'fl_disc'])
})

test('an included part moves by the offset of the view it is shown in', () => {
  assert.equal(offsetFor(index, 'braking', 'fl_caliper', true)?.distance, 0.55)
  assert.equal(offsetFor(index, 'wheel_fl', 'fl_caliper', true)?.distance, 0.4)
  assert.equal(offsetFor(index, 'braking', 'fl_caliper', false), null)
  assert.equal(offsetFor(index, 'braking', 'fl_disc', true), null)
  assert.equal(offsetFor(index, 'engine_bay', 'hood', false)?.distance, 1.15)
})

test('the whole car can be pulled apart without opening anything', () => {
  assert.equal(canExplodeCar(index), true)
  assert.equal(offsetFor(index, null, 'door_fl', false), null)
  assert.ok(offsetFor(index, null, 'door_fl', true)!.direction[0] > 0, 'left door goes left (+X)')
  assert.ok(offsetFor(index, null, 'door_fr', true)!.direction[0] < 0)
  assert.ok(offsetFor(index, null, 'hood', true), 'the hood lifts although it belongs to the engine bay')
  assert.equal(offsetFor(index, null, 'engine', true), null)

  const { select, setExploded, reset } = useStore.getState()
  reset()
  setExploded(true)
  select(index, 'door_fl')
  assert.equal(useStore.getState().exploded, true, 'selecting a loose panel keeps the car apart')
  select(index, 'wheel_fl')
  reset()
  assert.equal(useStore.getState().exploded, false)
})

test('the engine, clutch and transmission open one level below the engine bay', () => {
  for (const [assembly, part] of [['engine', 'pistons'], ['clutch', 'clutch_disc'], ['transmission', 'differential']]) {
    assert.equal(resolvePick(index, null, part), 'engine_bay')
    assert.equal(resolvePick(index, 'engine_bay', part), assembly)
    assert.equal(resolvePick(index, assembly, part), part)
    assert.equal(focusFor(index, assembly), assembly)
    assert.equal(index.byId.get(assembly)!.isolate, true)
    assert.ok(offsetFor(index, assembly, part, true), `${part} moves when ${assembly} explodes`)
  }
  assert.equal(index.byId.has('gearbox'), false)
})

test('every moving engine part carries its animation data', () => {
  const nodes = glbNodes('model.glb')
  const motion = (kind: string) => nodes.filter((n) => n.extras?.motion === kind)
  const named = (name: string) => nodes.find((n) => n.name === name)!
  assert.equal(motion('piston').length, 3)
  assert.equal(motion('conrod').length, 3)
  assert.equal(motion('valve').length, 12)
  assert.equal(motion('spring').length, 12)
  assert.equal(named('Eng_Crankshaft').extras?.ratio, 1)
  assert.equal(named('Eng_CamIntake').extras?.ratio, 0.5)
  assert.equal(named('Eng_CamExhaust').extras?.ratio, 0.5)
  for (const valve of motion('valve')) {
    const axis = valve.extras!.axis as number[]
    assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-3, `${valve.name} has a unit axis`)
    assert.ok(axis[1] < -0.9, `${valve.name} opens downwards`)
  }
  // The three cylinders fire 240 degrees of crank apart.
  const phases = motion('piston').map((n) => n.extras!.phaseDeg as number).sort((a, b) => a - b)
  assert.deepEqual(phases, [0, 120, 240])
})
