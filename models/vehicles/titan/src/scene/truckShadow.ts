import { BatchedMesh, DoubleSide, MeshBasicMaterial, type BufferGeometry, type Matrix4, type Mesh, type Object3D } from 'three'
import { joinMeshes, movePieces, splitPieces, thin, type Piece } from '../../../aster-a1/src/scene/carProxy.ts'
import { SHADOW_LAYER } from '../../../aster-a1/src/scene/worldScatter.ts'
import { driveRole } from './driveRole.ts'

/**
 * The truck's shadow on the island. What moves is drawn into the sun's map again every frame (aster-a1 worldShadow.ts), and the truck
 * is some 360 meshes: its bigger parts are copied once, thinned, into one `BatchedMesh` on the shadow layer, as the car's are
 * (carProxy.ts). That is one draw call, which the cameras never see. Each node the poser moves (truckPose.ts) carries a piece of its
 * own, so the wheels, the axles and the cab cast where they are drawn. While the casings are see-through, only what stays solid casts.
 *
 * Part of the island's own code (TruckWorld.tsx loads it): the truck's page does without it.
 */

/** What a sphere of this radius holds casts nothing worth drawing, m (the car's rule: aster-a1 TestDriveRig.tsx). */
const SIZE = 0.3
/** The grid the copies are thinned to, m: about a texel of the sun's map (3 to 4 cm), which its edges are softened over anyway. */
const GRID = 0.035
/** The wheels', the round 1.2 m of them being all that shows: their tread and spokes were over half of the shadow's triangles. */
const WHEEL_GRID = 0.07
const WHEEL = /^(Tyre_|Rim_|Hub_|Drum_|SpareWheel|SpareRim)/
/** Out of the sun inside the cab, or lying on what casts anyway: the lamps' lit faces on their cases, the pipes along the frame. */
const SHADED = /^(CabInterior|Seat|SteeringColumn|SteeringWheel|Lit_|ChassisLines)/

/** The meshes that cast, and whether each is a casing (driveRole.ts). The insides cast nothing: they come and go with the cameras. */
export function castersOf(root: Object3D) {
  const casters: { mesh: Mesh; casing: boolean }[] = []
  const walk = (o: Object3D) => {
    if (SHADED.test(o.name) || o.userData.under) return
    const mesh = o as Mesh
    if (mesh.isMesh && mesh.geometry.getAttribute('position')) {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
      const radius = mesh.geometry.boundingSphere!.radius * mesh.matrixWorld.getMaxScaleOnAxis()
      if (radius >= SIZE) casters.push({ mesh, casing: driveRole(mesh) === 'casing' })
    }
    for (const c of o.children) walk(c)
  }
  root.updateMatrixWorld(true)
  walk(root)
  return casters
}

type Parts = { geometry: BufferGeometry; matrix: Matrix4; slot: number }[]

/**
 * Thinned copies by what they are made of, for as long as the model's own geometry is kept: the eight wheels are one, and nothing is
 * made again when the insides arrive (the viewer then builds the model anew) or the drive opens a second time.
 */
const copies = new WeakMap<BufferGeometry, Map<string, BufferGeometry>>()

function copyOf(parts: Parts, grid: number) {
  const key = parts.map(({ geometry, matrix }) => [geometry.id, ...matrix.elements.map((n) => Math.round(n * 1e4))].join()).join(' ')
  let known = copies.get(parts[0].geometry)
  if (!known) copies.set(parts[0].geometry, (known = new Map()))
  let copy = known.get(key)
  if (!copy) known.set(key, (copy = thin(joinMeshes(parts), grid)))
  return copy
}

export class TruckShadow {
  readonly mesh: BatchedMesh
  readonly root: Object3D
  private readonly pieces: Piece[]
  /** Which piece each of the batch's copies goes with, and whether it is a casing's. */
  private readonly made: { piece: number; casing: boolean }[]
  private readonly shown: boolean[] = []

  /** Reads the model as it stands (posed or not) once its poser has marked what it moves; `pose` holds the model. */
  constructor(root: Object3D, pose: Object3D) {
    this.root = root
    const casters = castersOf(root)
    const moving = new Set<Object3D>()
    for (const { mesh } of casters) for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) if (o.userData.rigged) moving.add(o)
    const { pieces, pieceOf } = splitPieces(root, moving)
    this.pieces = pieces
    const toRoot = root.matrixWorld.clone().invert()
    const groups = new Map<string, { piece: number; casing: boolean; grid: number; parts: Parts }>()
    for (const { mesh, casing } of casters) {
      const piece = pieceOf.get(mesh)!, grid = WHEEL.test(mesh.name) ? WHEEL_GRID : GRID, key = `${piece} ${casing} ${grid}`
      const matrix = pieces[piece].rest.clone().invert().multiply(toRoot).multiply(mesh.matrixWorld)
      if (!groups.has(key)) groups.set(key, { piece, casing, grid, parts: [] })
      groups.get(key)!.parts.push({ geometry: mesh.geometry, matrix, slot: 0 })
    }
    const made = [...groups.values()].map((g) => ({ ...g, copy: copyOf(g.parts, g.grid) })).filter((g) => g.copy.index!.count > 0)
    const kinds = [...new Set(made.map((g) => g.copy))]
    const sum = (count: (g: BufferGeometry) => number) => kinds.reduce((n, g) => n + count(g), 0)
    const mesh = new BatchedMesh(made.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count),
      new MeshBasicMaterial({ name: 'Truck_Shadow', side: DoubleSide }))
    const ids = new Map(kinds.map((g) => [g, mesh.addGeometry(g)]))
    for (const g of made) mesh.addInstance(ids.get(g.copy)!)
    this.made = made.map(({ piece, casing }) => ({ piece, casing }))
    mesh.name = 'Truck_Shadow'
    mesh.castShadow = true
    mesh.layers.set(SHADOW_LAYER)
    mesh.perObjectFrustumCulled = false
    mesh.sortObjects = false
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.raycast = () => {}
    this.mesh = mesh
    pose.add(mesh)
  }

  /** Once a frame, when the truck is posed: every copy to where its part is, those that cast now. Allocates nothing. */
  update(seeThrough: boolean) {
    const { mesh, root, pieces, made, shown } = this
    movePieces(pieces)
    shown[0] = root.visible
    for (let i = 1; i < pieces.length; i++) shown[i] = shown[pieces[i].parent] && pieces[i].node!.visible
    for (let i = 0; i < made.length; i++) {
      const { piece, casing } = made[i]
      const casts = shown[piece] && !(casing && seeThrough)
      mesh.setVisibleAt(i, casts)
      if (casts) mesh.setMatrixAt(i, pieces[piece].now)
    }
    mesh.matrix.copy(root.matrix)
    mesh.matrixWorldNeedsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    ;(this.mesh.material as MeshBasicMaterial).dispose()
  }
}
