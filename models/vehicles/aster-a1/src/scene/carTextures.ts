import { Mesh, NoColorSpace, RepeatWrapping, Vector2, type MeshStandardMaterial, type Object3D, type Texture, type WebGLRenderer } from 'three'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { patchTelltales } from './telltaleShader.ts'
import { ClusterFace, clusterFaces } from './clusterFace.ts'
import { InfoFace, infoFaces } from './infoFace.ts'

/**
 * The cabin's and the cladding's surface textures (CAR_REVAMP.md 6.4): normal maps made by textures/make_textures.mjs,
 * laid on the model's materials by name. Their texture coordinates are in metres (`unwrap` in build.py), so each tile's
 * size is real. Phones and other touch screens get the half-size files. The test drive's cheap copy of the car has
 * none (section 9.1); its cameras inside the car (bonnet, driver's seat, systems) draw the real one, which has them.
 */

const FILES = import.meta.glob('../../textures/*.ktx2', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const HALF = import.meta.glob('../../textures/half/*.ktx2', { query: '?url', import: 'default', eager: true }) as Record<string, string>

type Name = 'grain' | 'leather' | 'fabric' | 'carpet' | 'felt'

/** Each textured material: its texture, how many metres one tile covers, and how strongly it shows. */
export const SURFACES: Record<string, { texture: Name; tile: number; strength: number }> = {
  SoftTouch: { texture: 'grain', tile: 0.09, strength: 0.45 },
  TrimCharcoal: { texture: 'grain', tile: 0.09, strength: 0.4 },
  Accent: { texture: 'grain', tile: 0.05, strength: 0.2 },
  Cladding: { texture: 'grain', tile: 0.12, strength: 0.6 },
  SeatFabric: { texture: 'fabric', tile: 0.07, strength: 0.9 },
  Leatherette: { texture: 'leather', tile: 0.11, strength: 0.3 },
  Carpet: { texture: 'carpet', tile: 0.1, strength: 1 },
  CarpetMat: { texture: 'carpet', tile: 0.08, strength: 1 },
  Headliner: { texture: 'felt', tile: 0.15, strength: 0.6 },
}

/** Where the site serves the Basis transcoder (as for the world's textures). */
const TRANSCODER = 'basis/'
const small = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

let loader: KTX2Loader | null = null
const loaded = new Map<Name, Promise<Texture>>()

function load(name: Name, renderer: WebGLRenderer) {
  let texture = loaded.get(name)
  if (!texture) {
    loader ??= new KTX2Loader().setTranscoderPath(TRANSCODER).setWorkerLimit(2).detectSupport(renderer)
    const files = small ? HALF : FILES
    const url = Object.entries(files).find(([path]) => path.endsWith(`/${name}.ktx2`))?.[1]
    texture = url ? loader.loadAsync(url) : Promise.reject(new Error(`No texture ${name}`))
    loaded.set(name, texture)
  }
  return texture
}

/**
 * Lays the textures on the model's own materials (ModelPack.dress), lets the instruments' symbols light one by one
 * (telltaleShader.ts) and draws the instruments' face (clusterFace.ts) and the infotainment screen (infoFace.ts); gives back
 * what takes them off again.
 */
export function dressCar(root: Object3D, renderer: WebGLRenderer) {
  const users: { material: MeshStandardMaterial; name: string }[] = []
  const faces: ClusterFace[] = []
  const screens: InfoFace[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const material = o.material as MeshStandardMaterial
    if (material.name === 'Telltale') patchTelltales(material)
    // The instruments' face, drawn and kept live by clusterFace.ts.
    if (material.name === 'ClusterFace' && !faces.some((f) => f.texture === material.emissiveMap)) {
      const face = new ClusterFace(material, renderer)
      faces.push(face)
      clusterFaces.add(face)
    }
    if (material.name === 'InfoFace' && !screens.some((f) => f.texture === material.emissiveMap)) {
      const screen = new InfoFace(material, renderer)
      screens.push(screen)
      infoFaces.add(screen)
    }
    if (SURFACES[material.name] && o.geometry.attributes.uv) users.push({ material, name: material.name })
  })
  let undone = false
  // One copy of each texture per tile size, sharing its image.
  const tiled = new Map<string, Texture>()
  for (const { material, name } of users) {
    const surface = SURFACES[name]
    load(surface.texture, renderer).then((texture) => {
      if (undone) return
      let t = tiled.get(name)
      if (!t) {
        t = texture.clone()
        t.colorSpace = NoColorSpace
        t.wrapS = t.wrapT = RepeatWrapping
        t.repeat.setScalar(1 / surface.tile)
        t.anisotropy = 4
        t.needsUpdate = true
        tiled.set(name, t)
      }
      material.normalMap = t
      material.normalScale = new Vector2(surface.strength, surface.strength)
      material.needsUpdate = true
    }, (error) => console.warn('Car texture not loaded:', error))
  }
  return () => {
    undone = true
    for (const face of faces) {
      clusterFaces.delete(face)
      face.dispose()
    }
    for (const screen of screens) {
      infoFaces.delete(screen)
      screen.dispose()
    }
    for (const { material } of users) {
      material.normalMap = null
      material.needsUpdate = true
    }
  }
}
