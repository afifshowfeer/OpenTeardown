import { BatchedMesh, Group, Matrix4, type BufferAttribute, type BufferGeometry, type DataTexture, type Mesh, type MeshPhysicalMaterial, type MeshStandardMaterial, type Object3D, type Raycaster } from 'three'

/**
 * Draws the model's parts together, a batch for each material, wherever they look alike: some 90 draws for the whole car in place of
 * 700. A part that looks different for now (under the pointer, picked, its lamp lit) is drawn by itself, as is one whose shape a
 * view's rig has bent. The parts stay in the scene as they are, so rigs move them and the pointer finds them there; only no camera
 * sees one that its batch draws.
 */

/** Fewer parts than this of one material are not worth a batch. */
export const FEWEST = 3

/** The layer of a part that its batch draws: no camera looks at it. */
export const BATCHED_LAYER = 8

/** Lets a ray find the parts that a batch draws, too. */
export const hitsBatched = (raycaster: Raycaster) => raycaster.layers.enable(BATCHED_LAYER)

/** A part's mesh and its own copy of its material. `batch` tells pieces of one material apart that never look alike (a roof's paint). */
export interface Piece { mesh: Mesh; material: MeshStandardMaterial; base: MeshStandardMaterial; batch?: string }

/** A pose whose `follow` is called whenever the places under it have been worked out: before each picture. */
export class Posed extends Group {
  follow: (() => void) | null = null
  override updateMatrixWorld(force?: boolean) {
    super.updateMatrixWorld(force)
    this.follow?.()
  }
}

type Look = MeshStandardMaterial & Partial<Pick<MeshPhysicalMaterial, 'clearcoat'>>
// Both are asked for every part in every picture: written out field by field, they take a fifth of the time of a list of names.
/** What differs here asks for another shader. */
export const sameShader = (a: Look, b: Look) => a.transparent === b.transparent && a.envMap === b.envMap && a.map === b.map && a.normalMap === b.normalMap
  && a.emissiveMap === b.emissiveMap && a.roughnessMap === b.roughnessMap && a.metalnessMap === b.metalnessMap && a.aoMap === b.aoMap
  && a.onBeforeCompile === b.onBeforeCompile && a.side === b.side && a.type === b.type
/** Whether two copies of one material look the same: what the viewer and the rigs change on a part, and its shader. */
export const alike = (a: Look, b: Look) => a.emissiveIntensity === b.emissiveIntensity && a.opacity === b.opacity && a.clearcoat === b.clearcoat
  && a.metalness === b.metalness && a.roughness === b.roughness && a.visible === b.visible && a.depthWrite === b.depthWrite && a.toneMapped === b.toneMapped
  && a.color.equals(b.color) && a.emissive.equals(b.emissive) && a.normalScale.equals(b.normalScale) && sameShader(a, b)

/** Whether two places are the same but for the rounding (a model that moves as one leaves its parts where they are in it). */
function sameMatrix({ elements: a }: Matrix4, { elements: b }: Matrix4) {
  for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return false
  return true
}

/** A batch that tells the graphics card which parts to draw only when that changes: three.js sends the list anew for every picture. */
class Together extends BatchedMesh {
  private sent = new Uint32Array(0)
  override onBeforeRender(...args: Parameters<BatchedMesh['onBeforeRender']>) {
    const own = this as unknown as { _indirectTexture: DataTexture; _multiDrawCount: number }
    const list = own._indirectTexture, { version } = list
    super.onBeforeRender(...args)
    const parts = list.image.data as Uint32Array, n = own._multiDrawCount, { sent } = this
    let same = n === sent.length
    for (let i = 0; same && i < n; i++) same = parts[i] === sent[i]
    if (same) list.version = version
    else this.sent = parts.slice(0, n)
  }
}

interface Member {
  mesh: Mesh
  geometry: BufferGeometry
  /** The shape's state when it was copied: a rig that bends it (a spring, a hose) makes it another. */
  version: number
  layers: number
  id: number
  /** Where it last stood in the scene, and where in the model its batch draws it. */
  at: Matrix4
  put: Matrix4
  fits: boolean
  /** Its batch draws it. */
  drawn: boolean
}
interface Batch {
  mesh: Together
  look: MeshStandardMaterial
  members: Member[]
  /** How many showed, and how many of those had its look, last time. */
  showing: number
  fitting: number
}

const positionsOf = (geometry: BufferGeometry) => geometry.attributes.position as BufferAttribute

/** Pieces that one batch can draw: of one material, with the same data for each vertex. Glass is left out, as its order matters. */
function sortOut(pieces: Piece[]) {
  const groups = new Map<string, Piece[]>()
  for (const piece of pieces) {
    const { mesh, base } = piece, g = mesh.geometry
    if (base.transparent || (mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh || Object.keys(g.morphAttributes).length > 0) continue
    if (mesh.matrixWorld.determinant() < 0) continue // seen from inside: a batch cannot turn single parts
    const data = Object.entries(g.attributes).map(([name, a]) => `${name}${a.itemSize}${a.normalized}`).sort()
    const key = [base.uuid, piece.batch, g.index !== null, mesh.renderOrder, ...data].join()
    const group = groups.get(key)
    if (group) group.push(piece)
    else groups.set(key, [piece])
  }
  return [...groups.values()].filter((g) => g.length >= FEWEST)
}

function makeBatch(pieces: Piece[]): Batch {
  const shapes = [...new Set(pieces.map((p) => p.mesh.geometry))]
  const sum = (of: (g: BufferGeometry) => number) => shapes.reduce((n, g) => n + of(g), 0)
  const look = pieces[0].material.clone()
  const mesh = new Together(pieces.length, sum((g) => positionsOf(g).count), sum((g) => g.index?.count ?? 0), look)
  mesh.name = `Batch ${look.name}`
  // It looks at each part by itself, so the whole is never out of the picture; the parts keep the order they were built in.
  mesh.frustumCulled = false
  mesh.sortObjects = false
  mesh.renderOrder = pieces[0].mesh.renderOrder
  mesh.raycast = () => {}
  const ids = new Map(shapes.map((g) => {
    if (!g.boundingBox) g.computeBoundingBox()
    if (!g.boundingSphere) g.computeBoundingSphere()
    return [g, mesh.addGeometry(g)]
  }))
  // The parts keep their data in memory, and the graphics card has this copy once it is drawn.
  const { index, attributes } = mesh.geometry
  for (const a of [index, ...Object.values(attributes)] as (BufferAttribute | null)[]) {
    a?.onUpload(function (this: BufferAttribute) { this.array = this.array.slice(0, 0) })
  }
  const members = pieces.map(({ mesh: own }): Member => {
    const id = mesh.addInstance(ids.get(own.geometry)!)
    mesh.setVisibleAt(id, false)
    // What its own drawing left on the graphics card is not needed there twice.
    own.geometry.dispose()
    const nowhere = new Matrix4().makeScale(0, 0, 0)
    return { mesh: own, geometry: own.geometry, version: positionsOf(own.geometry).version, layers: own.layers.mask, id, at: nowhere, put: nowhere.clone(), fits: false, drawn: false }
  })
  return { mesh, look, members, showing: 0, fitting: Infinity }
}

export class Batches {
  /** Hangs beside the model, under the same pose. */
  readonly group = new Group()
  private batches: Batch[] | null = null
  private readonly pieces: Piece[]
  private readonly root: Object3D
  private readonly pose: Object3D
  private readonly poseAt = new Matrix4()
  private readonly toPose = new Matrix4()
  private readonly m = new Matrix4()
  /** Whether each assembly shows, looked up once a picture for all the parts in it. */
  private readonly open = new Map<Object3D, boolean>()

  constructor(pieces: Piece[], root: Object3D, pose: Object3D) {
    this.pieces = pieces
    this.root = root
    this.pose = pose
  }

  /** One part of each batch, to build the shaders that parts need when they are drawn by themselves. */
  samples() {
    return (this.batches ?? []).map((b) => b.members[0].mesh)
  }

  /** Shares the parts out again, by where they stand and how they look now. The first time makes the batches. */
  follow = () => {
    if (!this.batches) {
      this.batches = sortOut(this.pieces).map(makeBatch)
      if (this.batches.length > 0) this.group.add(...this.batches.map((b) => b.mesh))
      this.group.updateMatrixWorld(true)
    }
    this.open.clear()
    const posed = !this.poseAt.equals(this.pose.matrixWorld)
    if (posed) this.toPose.copy(this.poseAt.copy(this.pose.matrixWorld)).invert()
    for (const batch of this.batches) this.share(batch, posed)
  }

  private share(batch: Batch, posed: boolean) {
    const { mesh: whole, members, look } = batch
    const before = batch.fitting, showing = this.fit(batch)
    // Fewer have its look than before, or others have come that do not: another may suit more of them.
    if (batch.fitting < before || (showing !== batch.showing && batch.fitting < showing / 2)) {
      this.choose(batch)
      this.fit(batch)
    }
    batch.showing = showing
    whole.visible = batch.fitting >= FEWEST && look.visible
    for (const p of members) {
      const drawn = whole.visible && p.fits
      if (drawn && (posed || !p.at.equals(p.mesh.matrixWorld))) {
        p.at.copy(p.mesh.matrixWorld)
        if (!sameMatrix(this.m.multiplyMatrices(this.toPose, p.at), p.put)) whole.setMatrixAt(p.id, p.put.copy(this.m))
      }
      if (drawn === p.drawn) continue
      p.drawn = drawn
      whole.setVisibleAt(p.id, drawn)
      if (drawn) p.mesh.layers.set(BATCHED_LAYER)
      else p.mesh.layers.mask = p.layers
    }
  }

  /** Whether everything from here up to the model shows. */
  private shows(o: Object3D | null): boolean {
    if (!o?.visible) return false
    if (o === this.root) return true
    let known = this.open.get(o)
    if (known === undefined) this.open.set(o, (known = this.shows(o.parent)))
    return known
  }

  /** What a part looks like now, in its own material or one that a rig has given it, if it shows in its own shape. */
  private lookOf(p: Member) {
    if (!p.mesh.visible || p.mesh.geometry !== p.geometry || positionsOf(p.geometry).version !== p.version || !this.shows(p.mesh.parent)) return null
    const now = p.mesh.material as MeshStandardMaterial
    return now.isMeshStandardMaterial ? now : null
  }

  /** Finds the parts that have the batch's look, and gives back how many show. */
  private fit(batch: Batch) {
    let showing = 0, fitting = 0
    for (const p of batch.members) {
      const now = this.lookOf(p)
      if (now) showing++
      if ((p.fits = now !== null && alike(now, batch.look))) fitting++
    }
    batch.fitting = fitting
    return showing
  }

  /** Gives the batch the look that most of its parts have. */
  private choose({ members, look }: Batch) {
    const looks: { of: MeshStandardMaterial; n: number }[] = []
    for (const p of members) {
      const now = this.lookOf(p)
      if (!now || now.type !== look.type) continue
      const known = looks.find((l) => alike(l.of, now))
      if (known) known.n++
      else looks.push({ of: now, n: 1 })
    }
    if (looks.length === 0) return
    const { of } = looks.reduce((a, b) => (b.n > a.n ? b : a))
    const other = !sameShader(look, of)
    // The sky that a world gives the parts turns with it, one turn for all: the same one, not a copy of how it stands now.
    look.envMapRotation = of.envMapRotation
    look.copy(of)
    look.onBeforeCompile = of.onBeforeCompile
    look.customProgramCacheKey = of.customProgramCacheKey
    if (other) look.needsUpdate = true
  }

  /** Every part is drawn by itself again. */
  dispose() {
    for (const { mesh, look, members } of this.batches ?? []) {
      for (const p of members) if (p.drawn) p.mesh.layers.mask = p.layers
      mesh.dispose()
      look.dispose()
    }
    this.batches = null
    this.group.clear()
  }
}
