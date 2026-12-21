import { BatchedMesh, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial } from 'three'

/**
 * The thinned copies of the roads, ground and buildings that are far away (world/wb/bake_far.py), one draw call for each
 * material instead of one for each 128 m tile (docs/PERFORMANCE.md 3.3): a draw call costs a phone's main thread a tenth of a
 * millisecond, and a view down a road had 45 of them. The tiles stay apart inside it: each is shown, hidden and left out of
 * a camera's view by itself.
 */

/** One tile's thinned copy: where it is in its batch. */
export interface FarPiece { batch: BatchedMesh; id: number }

/** What tells two tiles that can share a batch: the same numbers on every vertex, of the same kind. */
export function layoutOf(g: BufferGeometry) {
  return Object.keys(g.attributes).sort().map((name) => {
    const a = g.getAttribute(name)
    return `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`
  }).join()
}

/**
 * The batches for `tiles` (each a thinned geometry and the material to draw it with), and each tile's piece in the same order.
 * The geometries are copied and let go of. A batch is drawn with a twin of its tiles' material: one material drawn both ways
 * would change its shader twice a frame, which three.js works out anew each time. Dispose of both, the batch and its material.
 */
export function farBatches(tiles: { geometry: BufferGeometry; material: Material; name: string }[]): { batches: BatchedMesh[]; pieces: FarPiece[] } {
  const groups = new Map<string, number[]>()
  tiles.forEach((t, i) => {
    const key = `${t.material.uuid} ${layoutOf(t.geometry)}`
    groups.set(key, [...(groups.get(key) ?? []), i])
  })
  const batches: BatchedMesh[] = []
  const pieces: FarPiece[] = []
  for (const list of groups.values()) {
    const sum = (f: (g: BufferGeometry) => number) => list.reduce((n, i) => n + f(tiles[i].geometry), 0)
    const { material, name } = tiles[list[0]]
    const batch = new BatchedMesh(list.length, sum((g) => g.getAttribute('position').count), sum((g) => g.index!.count), twin(material))
    batch.name = `${name.split('|')[0]}:far`
    // Tile by tile instead of all or nothing.
    batch.frustumCulled = false
    batch.perObjectFrustumCulled = true
    batch.sortObjects = true
    for (const i of list) {
      const id = batch.addInstance(batch.addGeometry(tiles[i].geometry))
      tiles[i].geometry.dispose()
      pieces[i] = { batch, id }
    }
    batches.push(batch)
  }
  return { batches, pieces }
}

function twin(material: Material) {
  const copy = material.clone() as MeshStandardMaterial
  copy.onBeforeCompile = material.onBeforeCompile
  copy.customProgramCacheKey = material.customProgramCacheKey
  // The sky's turn is one object for every material (World.tsx): the twin follows it too.
  if ('envMapRotation' in material) copy.envMapRotation = (material as MeshStandardMaterial).envMapRotation
  return copy
}

/** Where a tile's box is from a point, m across the ground: the World's distance for choosing copies. */
export const acrossTo = (box: { min: { x: number; z: number }; max: { x: number; z: number } }, x: number, z: number) =>
  Math.hypot(Math.max(box.min.x - x, 0, x - box.max.x), Math.max(box.min.z - z, 0, z - box.max.z))

export const isMeshWithIndex = (o: unknown): o is Mesh => (o as Mesh | undefined)?.isMesh === true && (o as Mesh).geometry.index !== null
