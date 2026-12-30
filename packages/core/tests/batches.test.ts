import test from 'node:test'
import assert from 'node:assert/strict'
import { BatchedMesh, BoxGeometry, Color, Euler, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, Raycaster, Texture, Vector3, type BufferGeometry } from 'three'
import { alike, Batches, hitsBatched, Posed, type Piece } from '../src/scene/batches.ts'

/** A model of `n` boxes of one steel, each a metre from the last, two by two in assemblies; and its batches at work. */
function model(n = 8) {
  const pose = new Posed(), root = new Group()
  pose.add(root)
  const base = new MeshPhysicalMaterial({ name: 'Steel', clearcoat: 0.5 }), box = new BoxGeometry(0.1, 0.1, 0.1)
  const pieces: Piece[] = Array.from({ length: n }, (_, i) => {
    if (i % 2 === 0) root.add(new Group())
    const mesh = new Mesh(i % 4 === 0 ? box : new BoxGeometry(0.1, 0.1, 0.1 + i / 100), base.clone())
    mesh.position.x = i
    root.children.at(-1)!.add(mesh)
    return { mesh, material: mesh.material as MeshStandardMaterial, base }
  })
  const batches = new Batches(pieces, root, pose)
  pose.follow = batches.follow
  pose.add(batches.group)
  const look = () => pose.updateMatrixWorld()
  const whole = () => batches.group.children[0] as BatchedMesh
  /** The parts drawn by the batch, in turn, and where in the scene it draws them. */
  const together = () => pieces.flatMap((_, i) => (whole().visible && whole().getVisibleAt(i) ? [i] : []))
  const at = (i: number) => new Vector3().setFromMatrixPosition(whole().getMatrixAt(i, new Matrix4()).premultiply(whole().matrixWorld)).toArray().map((x) => +x.toFixed(6))
  /** The parts a camera sees by themselves. */
  const alone = () => pieces.flatMap(({ mesh }, i) => (mesh.layers.isEnabled(0) ? [i] : []))
  look()
  return { pose, root, pieces, batches, look, together, at, alone, whole }
}
const ALL = [0, 1, 2, 3, 4, 5, 6, 7]

test('parts that look alike are drawn once, together, where they stand', () => {
  const m = model()
  assert.equal(m.batches.group.children.length, 1)
  assert.deepEqual([m.together(), m.alone()], [ALL, []])
  assert.deepEqual(m.at(5), [5, 0, 0])
  // One moves, then the assembly above another, then the whole model.
  m.pieces[5].mesh.position.y = 2
  m.look()
  assert.deepEqual(m.at(5), [5, 2, 0])
  m.root.children[2].position.z = 1
  m.look()
  assert.deepEqual([m.at(4), m.at(5), m.at(6)], [[4, 0, 1], [5, 2, 1], [6, 0, 0]])
  m.pose.position.set(10, 0, 0)
  m.look()
  assert.deepEqual([m.at(0), m.at(5)], [[10, 0, 0], [15, 2, 1]])
})

test('a part that looks different is drawn by itself, and joins again afterwards', () => {
  const m = model(), { material } = m.pieces[3]
  material.emissive.set('#3aa0ff')
  m.look()
  assert.deepEqual([m.together(), m.alone()], [[0, 1, 2, 4, 5, 6, 7], [3]])
  material.emissive.set('#000000')
  m.look()
  assert.deepEqual([m.together(), m.alone()], [ALL, []])
  // A rig gives it a material of its own, and lights that; another bends.
  const { mesh } = m.pieces[2]
  const own = material.clone()
  mesh.material = own
  m.look()
  assert.deepEqual(m.alone(), [])
  own.emissiveIntensity = 2
  m.look()
  assert.deepEqual(m.alone(), [2])
  mesh.material = m.pieces[2].material
  m.pieces[6].mesh.geometry.attributes.position.needsUpdate = true
  m.look()
  assert.deepEqual(m.alone(), [6])
})

test('a world gives all parts its sky, which turns with it', () => {
  const m = model(), sky = new Texture(), turn = new Euler()
  const all = [...m.pieces.map((p) => p.material), m.whole().material as MeshStandardMaterial]
  for (const material of all) Object.assign(material, { envMap: sky, envMapRotation: turn })
  m.look()
  // Most of them are painted: the batch takes that look, and its sky still turns with the world's.
  for (const i of [0, 1, 2, 3, 4, 5]) m.pieces[i].material.color.set('#ff0000')
  m.look()
  const look = m.whole().material as MeshStandardMaterial
  assert.deepEqual([m.together(), m.alone()], [[0, 1, 2, 3, 4, 5], [6, 7]])
  assert.ok(look.envMap === sky && look.envMapRotation === turn)
  // The world is gone: none keeps its sky, and its turn is not written to.
  turn.y = 1
  for (const { material } of m.pieces) Object.assign(material, { envMap: null, envMapRotation: new Euler() })
  m.look()
  assert.deepEqual(m.together(), [0, 1, 2, 3, 4, 5])
  assert.equal(look.envMap, null)
  assert.equal(turn.y, 1)
})

test('what a batch draws is sent to the graphics card only when it changes', () => {
  const m = model()
  const camera = new PerspectiveCamera(60, 1, 0.1, 100)
  camera.position.set(3.5, 0, 10)
  camera.updateMatrixWorld()
  const whole = m.whole() as unknown as { _indirectTexture: Texture; _matricesTexture: Texture; _multiDrawCount: number; geometry: BufferGeometry; material: MeshStandardMaterial }
  const picture = () => {
    m.look()
    m.whole().onBeforeRender({} as never, null as never, camera, whole.geometry, whole.material, null as never)
    return [whole._indirectTexture.version, whole._matricesTexture.version, whole._multiDrawCount]
  }
  const first = picture()
  assert.equal(first[2], 8)
  // The model tips and rolls as one: nothing in it has moved.
  m.pose.quaternion.setFromEuler(new Euler(0.1, 0.4, 0.02))
  m.pose.position.set(0.3, 0.1, 0)
  assert.deepEqual(picture(), first)
  // One part moves, then the camera turns away from most of them.
  m.pieces[3].mesh.position.z = 0.01
  const moved = picture()
  assert.deepEqual([moved[0] - first[0], moved[1] > first[1]], [0, true])
  camera.position.set(0, 0, 0.5)
  camera.updateMatrixWorld()
  const near = picture()
  assert.ok(near[2] < 8 && near[0] > moved[0])
  assert.deepEqual(picture(), near)
})

test('the batch takes the look that most of its parts have', () => {
  const m = model()
  const dim = (i: number, on: boolean) => Object.assign(m.pieces[i].material, { transparent: on, opacity: on ? 0.035 : 1, clearcoat: on ? 0 : 0.5 })
  for (const i of [0, 1, 2, 3, 4]) dim(i, true)
  m.look()
  assert.deepEqual([m.together(), m.alone()], [[0, 1, 2, 3, 4], [5, 6, 7]])
  const look = m.whole().material as MeshPhysicalMaterial
  assert.deepEqual([look.transparent, look.opacity, look.clearcoat], [true, 0.035, 0])
  // Another assembly is opened: the shares change places.
  for (const i of ALL) dim(i, i > 5)
  m.look()
  assert.deepEqual([m.together(), m.alone()], [[0, 1, 2, 3, 4, 5], [6, 7]])
  assert.deepEqual([look.transparent, look.opacity, look.clearcoat], [false, 1, 0.5])
})

test('hidden parts are not drawn, and one or two are not worth a batch', () => {
  const m = model()
  m.root.children[0].visible = false
  m.pieces[7].mesh.visible = false
  m.look()
  assert.deepEqual(m.together(), [2, 3, 4, 5, 6])
  for (const i of [2, 3, 4]) m.pieces[i].mesh.visible = false
  m.look()
  assert.deepEqual([m.together(), m.whole().visible], [[], false])
  // What a view shows next looks different from what the last one did, in the same number.
  for (const { mesh, material } of m.pieces) {
    mesh.visible = true
    material.color.set('#ff0000')
  }
  m.root.children[0].visible = true
  m.pieces[0].material.color.set('#00ff00')
  m.look()
  assert.deepEqual([m.together(), m.alone()], [[1, 2, 3, 4, 5, 6, 7], [0]])
})

test('glass, single parts and mirrored ones stay out; a pointer finds batched parts; at the end all is as before', () => {
  const m = model(), more: Piece[] = []
  const add = (material: MeshStandardMaterial, n: number, x = 1) => Array.from({ length: n }, () => {
    const mesh = new Mesh(new BoxGeometry(), material.clone())
    mesh.scale.x = x
    m.root.add(mesh)
    more.push({ mesh, material: mesh.material, base: material })
  })
  add(new MeshStandardMaterial({ transparent: true, opacity: 0.3 }), 4)
  add(new MeshStandardMaterial(), 2)
  add(new MeshStandardMaterial(), 4, -1)
  m.root.updateMatrixWorld(true)
  const others = new Batches(more, m.root, m.pose)
  others.follow()
  assert.equal(others.group.children.length, 0)

  const ray = new Raycaster(new Vector3(3, 0, 5), new Vector3(0, 0, -1))
  assert.equal(ray.intersectObject(m.root).filter((h) => h.object === m.pieces[3].mesh).length, 0)
  hitsBatched(ray)
  assert.ok(ray.intersectObject(m.root).some((h) => h.object === m.pieces[3].mesh))
  assert.equal(ray.intersectObject(m.batches.group).length, 0)

  m.batches.dispose()
  assert.deepEqual([m.alone(), m.batches.group.children.length], [ALL, 0])
})

test('two copies of a material are alike until something seen is changed', () => {
  const base = new MeshPhysicalMaterial({ color: '#808080', metalness: 0.4 })
  const changes: ((m: MeshPhysicalMaterial) => void)[] = [
    (m) => m.color.set('#808081'), (m) => (m.emissive = new Color('#010000')), (m) => (m.emissiveIntensity = 0.5), (m) => (m.opacity = 0.99),
    (m) => (m.transparent = true), (m) => (m.depthWrite = false), (m) => (m.roughness = 0.2), (m) => (m.metalness = 0.1), (m) => (m.clearcoat = 1),
    (m) => (m.toneMapped = false), (m) => m.normalScale.setScalar(0.3), (m) => (m.onBeforeCompile = () => {}), (m) => (m.visible = false),
  ]
  assert.ok(alike(base.clone(), base.clone()))
  for (const change of changes) {
    const other = base.clone()
    change(other)
    assert.ok(!alike(base, other), String(change))
  }
})
