/**
 * Phase 8: the plain model. model.glb, insides.glb (its engine, gearbox and transfer case insides, fetched when a view shows
 * them: task 13), data.json and outline.json, as blender/build.py and blender/exportData.ts write them, agree with
 * src/spec.ts and with each other: every part named in data.json is in the model, every moving part
 * carries its rig, the eight wheels share their meshes, the outline covers the parts it should. The drawn-versus-outline
 * 1 cm check and the clearance check at full lock and full articulation run in Blender (build.check()); the headless
 * build exits non-zero if either fails.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { validateModel, type ModelFile } from '@openteardown/core/data'
import { BALLAST, GEOMETRY, STEERING, SUSPENSION } from '../src/spec.ts'
import { specJson } from '../blender/exportSpec.ts'
import { dataJson } from '../blender/exportData.ts'
import { packDir, readGlb } from './helpers/modelFile.ts'

const read = (path: string) => readFileSync(new URL(path, packDir))

const model = readGlb('model.glb').gltf
const insides = readGlb('insides.glb').gltf
const everyNode = [...model.nodes, ...insides.nodes]
const nodes = new Map(everyNode.map(n => [n.name, n]))
const data = JSON.parse(read('data.json').toString('utf8')) as ModelFile
const outline = JSON.parse(read('outline.json').toString('utf8')) as {
  schemaVersion: number
  points: Record<string, { part: string; at: [number, number, number] }[]>
}

test('blender/spec.json is up to date with src/spec.ts', () => {
  assert.equal(read('blender/spec.json').toString('utf8').replace(/\r\n/g, '\n'), specJson(),
    'run node --experimental-strip-types models/vehicles/titan/blender/exportSpec.ts and rebuild the model')
})

test('data.json is up to date with src/spec.ts and valid', () => {
  assert.deepEqual(data, JSON.parse(JSON.stringify(dataJson())), 'run node --experimental-strip-types blender/exportData.ts')
  assert.deepEqual(validateModel(data), [])
})

test('every part data.json names is a node in model.glb or insides.glb', () => {
  const missing = data.components.filter(c => c.meshName && !nodes.has(c.meshName)).map(c => c.meshName)
  assert.deepEqual(missing, [])
})

test('insides.glb hangs in model.glb: each top part names a node there, none is in both files, and the big file has none of them', () => {
  const outside = new Set(model.nodes.map(n => n.name))
  assert.deepEqual(insides.nodes.filter(n => outside.has(n.name)).map(n => n.name), [])
  for (const i of insides.scenes[0].nodes) {
    const under = insides.nodes[i].extras?.under
    assert.ok(outside.has(under), `${insides.nodes[i].name}: under ${under}`)
  }
  for (const name of ['Mainshaft', 'Countershaft', 'ClutchPlates', 'CollarMain_12', 'CentreDiff', 'Crankshaft', 'DiffCarrier_1', 'SteeringPiston', 'AirDryer']) assert.ok(!outside.has(name) && nodes.has(name), name)
  // Every inside part the data names sits under a component that index.ts fetches them for.
  const fetchedFor = JSON.parse(read('index.ts').toString('utf8').match(/components: (\[[^\]]*\])/)![1].replaceAll("'", '"')) as string[]
  const parents = new Map(data.components.map(c => [c.id, c.parentId]))
  for (const c of data.components.filter(c => c.meshName && !outside.has(c.meshName))) {
    let at: string | null | undefined = c.id
    while (at && !fetchedFor.includes(at)) at = parents.get(at)
    assert.ok(at, `${c.id}: opening it would not fetch the insides`)
  }
})

test('the eight wheels share their meshes', () => {
  for (const piece of ['Tyre', 'Rim', 'Hub', 'Drum']) {
    const meshes = new Set([1, 2, 3, 4].flatMap(n => ['L', 'R'].map(s => nodes.get(`${piece}_${n}${s}`)?.mesh)))
    assert.equal(meshes.size, 1, piece)
    assert.ok(!meshes.has(undefined), piece)
  }
})

test('every moving part carries its rig', () => {
  const kinds = new Set(['axle', 'steer', 'spin', 'leaf', 'beam', 'prop', 'link', 'damper', 'slide', 'hinge', 'lever', 'positions', 'needle', 'crank', 'ballast', 'fixed', 'rocker',
    'piston', 'rod', 'burn', 'valve', 'vspring', 'pushrod', 'rockerarm', 'shoe', 'scam', 'rod_push', 'rod_spring', 'park_spring', 'guards', 'seat', 'seatair'])
  for (const n of everyNode) {
    const rig = n.extras?.rig
    if (rig !== undefined) assert.ok(kinds.has(rig), `${n.name}: unknown rig ${rig}`)
  }
  const rig = (name: string) => nodes.get(name)?.extras?.rig
  for (let n = 1; n <= 4; n++) {
    assert.equal(rig(`Axle_${n}`), 'axle')
    for (const s of ['L', 'R']) assert.equal(rig(`Wheel_${n}${s}`), 'spin')
  }
  for (const [i, n] of [1, 2].entries()) {
    assert.deepEqual(nodes.get(`Knuckle_${n}L`)?.extras?.limitsDeg[1], STEERING.innerLock[i])
    assert.deepEqual(nodes.get(`Knuckle_${n}R`)?.extras?.limitsDeg[0], -STEERING.innerLock[i])
  }
  for (const name of ['Spring_1L', 'Spring_1R', 'Spring_2L', 'Spring_2R', 'BeamSpring_L', 'BeamSpring_R']) {
    const mesh = model.meshes[nodes.get(name)!.mesh!]
    assert.deepEqual(mesh.extras?.targetNames, ['Bump', 'Rebound'], name)
    assert.equal(mesh.primitives[0].targets?.length, 2, name)
  }
  assert.deepEqual(nodes.get('Spring_1L')?.extras?.shapeKeys, { Bump: SUSPENSION.frontBump, Rebound: SUSPENSION.frontRebound })
  for (const s of ['L', 'R']) assert.equal(rig(`Beam_${s}`), 'beam')
  for (let n = 1; n <= 5; n++) assert.equal(rig(`Prop_${n}`), 'prop')
  for (const name of ['CollarSplit', 'CollarMain_34', 'CollarMain_12', 'CollarMain_LR', 'CollarRange', 'CollarCentreLock', 'CollarFrontDrive']) assert.equal(rig(name), 'slide', name)
  for (const name of ['Pedal_Clutch', 'Pedal_Brake', 'Pedal_Accelerator', 'Door_L', 'Door_R']) assert.equal(rig(name), 'hinge', name)
  assert.equal(rig('GearLever'), 'lever')
  assert.equal(rig('SteeringWheel'), 'spin')
  const full = BALLAST.mass[2] / (BALLAST.density * BALLAST.width * BALLAST.length)
  assert.ok(Math.abs(nodes.get('Ballast')!.extras!.heights.full - full) < 1e-3)
  // Links and propshafts name the nodes their ends follow.
  for (const n of everyNode) {
    for (const end of n.extras?.ends ?? []) assert.ok(nodes.has(end), `${n.name}: no end node ${end}`)
  }
})

test('the outline covers the body, each axle and each beam, on drawn parts, inside the truck', () => {
  assert.equal(outline.schemaVersion, 1)
  assert.deepEqual(Object.keys(outline.points).sort(), ['axle_1', 'axle_2', 'axle_3', 'axle_4', 'beam_L', 'beam_R', 'body', 'guards'])
  const halfWidth = GEOMETRY.width / 2 + 0.25 // mirrors stand out past the body
  for (const [group, points] of Object.entries(outline.points)) {
    assert.ok(points.length >= 8, group) // at least a box's corners (repeated extremes are written once)
    for (const { part, at } of points) {
      assert.ok(nodes.has(part), `${group}: no part ${part}`)
      assert.ok(Math.abs(at[0]) <= halfWidth, `${part} ${at}`)
      assert.ok(at[1] >= 0 && at[1] <= GEOMETRY.cabRoof + 0.2, `${part} ${at}`)
      // The guards stand ahead of the truck's own length.
      assert.ok(at[2] <= GEOMETRY.frontZ + (group === 'guards' ? 0.2 : 0.01) && at[2] >= GEOMETRY.rearZ - 0.15, `${part} ${at}`)
    }
  }
})

test('the model stays within its budget', () => {
  const triangles = (file: typeof model) => {
    let sum = 0
    for (const n of file.nodes) {
      if (n.mesh === undefined) continue
      for (const p of file.meshes[n.mesh].primitives) sum += file.accessors[p.indices!].count / 3
    }
    return sum
  }
  // The truck everyone loads; and its insides, loaded and drawn only by a view that opens a casing.
  assert.ok(triangles(model) <= 300_000, `${triangles(model)} triangles`)
  assert.ok(model.meshes.length <= 400, `${model.meshes.length} meshes`)
  assert.ok(triangles(insides) <= 350_000, `${triangles(insides)} triangles inside`)
  assert.ok(insides.meshes.length <= 400, `${insides.meshes.length} meshes inside`)
  assert.ok(read('model.glb').length <= 6e6 && read('insides.glb').length <= 5e6, 'the files stay within the plan\'s sizes')
  // Everyone who opens the site downloads the truck: four times as much without the compression, the last step of build.py's export.
  for (const [name, file] of [['model.glb', model], ['insides.glb', insides]] as const) {
    assert.ok(file.extensionsUsed?.includes('KHR_draco_mesh_compression'), `${name}: npm run compress-model -- models/vehicles/titan/${name}`)
  }
})
