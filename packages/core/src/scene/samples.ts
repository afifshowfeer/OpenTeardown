import { BatchedMesh, BufferAttribute, BufferGeometry, Group, Mesh, MeshPhysicalMaterial, type MeshStandardMaterial } from 'three'
import { FEWEST, sameShader, type Piece } from './batches.ts'

/** How a casing looks that the visitor sees through. */
export const SEE_THROUGH = { transparent: true, opacity: 0.14, depthWrite: false, clearcoat: 0 }

/** What a shape says about each of its points, which a shader is made for. */
const dataOf = (g: BufferGeometry) => Object.entries(g.attributes).map(([name, a]) => `${name}${a.itemSize}`).sort().join()

/** One triangle of no size with the same data. */
function speck({ attributes, index }: BufferGeometry) {
  const g = new BufferGeometry()
  for (const [name, { itemSize }] of Object.entries(attributes)) g.setAttribute(name, new BufferAttribute(new Float32Array(3 * itemSize), itemSize))
  if (index) g.setIndex([0, 1, 2])
  return g
}

/** A copy of a part's material as it is solid, or see-through. */
function lookOf(material: MeshStandardMaterial, look: Partial<typeof SEE_THROUGH>) {
  const own = Object.assign(material.clone(), look)
  own.envMapRotation = material.envMapRotation
  own.onBeforeCompile = material.onBeforeCompile
  own.customProgramCacheKey = material.customProgramCacheKey
  return own
}

/**
 * Casings to come: one of each kind, solid and see-through, by itself and in a batch, never shown. What makes a world's shaders ahead
 * (the test drive's warm-up) finds them in the scene and makes theirs too, and they are kept as long as these are: made as the first
 * see-through camera opened, they stopped the truck's picture for three and a half seconds.
 */
export class Samples {
  readonly group = new Group()

  constructor(casings: Piece[]) {
    const kinds: { piece: Piece; data: string; many: number }[] = []
    for (const piece of casings) {
      const { mesh, material, base } = piece, data = dataOf(mesh.geometry)
      // One that a rig has given a material of its own is not turned see-through; one that bends has shaders of its own.
      if (mesh.material !== material || Object.keys(mesh.geometry.morphAttributes).length > 0) continue
      const known = kinds.find((k) => k.data === data && k.piece.base.transparent === base.transparent && sameShader(k.piece.material, material))
      if (known) known.many++
      else kinds.push({ piece, data, many: 1 })
    }
    for (const { piece: { mesh, material, base }, many } of kinds) {
      const shape = speck(mesh.geometry)
      const { transparent, opacity, depthWrite } = base, coat = base instanceof MeshPhysicalMaterial ? { clearcoat: base.clearcoat } : null
      for (const look of [{ transparent, opacity, depthWrite, ...coat }, { ...SEE_THROUGH, ...(coat && { clearcoat: 0 }) }]) {
        const own = lookOf(material, look)
        this.group.add(new Mesh(shape, own))
        if (many < FEWEST || base.transparent) continue
        const batch = new BatchedMesh(1, 3, 3, own)
        batch.addInstance(batch.addGeometry(shape))
        this.group.add(batch)
      }
    }
    this.group.name = 'Samples'
    this.group.visible = false
  }

  dispose() {
    for (const sample of this.group.children as Mesh<BufferGeometry, MeshStandardMaterial>[]) {
      if (sample instanceof BatchedMesh) sample.dispose()
      else sample.geometry.dispose()
      sample.material.dispose()
    }
    this.group.removeFromParent()
  }
}
