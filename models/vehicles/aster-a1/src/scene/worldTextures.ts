import {
  CompressedArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterial, type CompressedPixelFormat, type CompressedTexture, type CompressedTextureMipmap,
  type Texture, type WebGLRenderer,
} from 'three'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { WORLD_URL } from './worldData.ts'

/**
 * The world's textures (world/export/textures/*.ktx2, made by world/bake_textures.mjs). They are Basis files: each
 * device turns them into a format its graphics chip reads directly (BC7, ASTC, ETC2), so they take a quarter of the
 * memory of a decoded picture. The ground, the roads and the scatter name their textures and share them here by name
 * (the dirt of a road is the dirt of the land). Phones load the half-size set (`textures/half/`).
 */

/** Where the site serves the Basis transcoder (apps/explorer/public/basis: three's own copy). */
const TRANSCODER = 'basis/'

/** A material's textures as the export names them (glTF material extras.maps); `ao` is the occlusion's strength. */
export interface MaterialMaps { map?: string; orm?: string; normal?: string; ao?: number }

/** The file to load for a texture at full or half size. */
export const textureFile = (file: string, half: boolean) => (half ? file.replace(/^textures\//, 'textures/half/') : file)

export class WorldTextures {
  private readonly loader: KTX2Loader
  private readonly made = new Map<string, Promise<Texture>>()
  private readonly half: boolean
  private readonly anisotropy: number
  private disposed = false

  constructor(gl: WebGLRenderer, { half, anisotropy }: { half: boolean; anisotropy: number }) {
    this.loader = new KTX2Loader().setTranscoderPath(TRANSCODER).setWorkerLimit(4).detectSupport(gl)
    this.half = half
    this.anisotropy = anisotropy
  }

  /** The texture in `file` ("textures/x.ktx2"), loaded once however many materials use it. */
  load(file: string, srgb: boolean): Promise<Texture> {
    let made = this.made.get(file)
    if (!made) {
      made = this.loader.loadAsync(WORLD_URL + textureFile(file, this.half)).then((t) => {
        t.name = file
        t.wrapS = t.wrapT = RepeatWrapping
        t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
        t.anisotropy = this.anisotropy
        t.needsUpdate = true
        if (this.disposed) t.dispose()
        return t
      })
      this.made.set(file, made)
    }
    return made
  }

  /**
   * Several files as the layers of one texture array, in order: one texture unit however many there are. Each comes out of
   * the loader in the same format and size, so its blocks are copied as they are.
   */
  async stack(files: string[], srgb: boolean): Promise<CompressedArrayTexture> {
    const layers = await Promise.all(files.map((f) => this.loader.loadAsync(WORLD_URL + textureFile(f, this.half))))
    const { width, height } = layers[0].image
    const format = layers[0].format as CompressedPixelFormat
    files.forEach((file, i) => {
      const { image, format: own, mipmaps } = layers[i]
      if (image.width !== width || image.height !== height || own !== format || mipmaps!.length !== layers[0].mipmaps!.length) {
        throw new Error(`${file} does not match the other layers of its array`)
      }
    })
    const mipmaps = layers[0].mipmaps!.map((first, level) => {
      const parts = layers.map((l) => (l as CompressedTexture).mipmaps![level].data as Uint8Array)
      const data = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
      let at = 0
      for (const p of parts) {
        data.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at)
        at += p.byteLength
      }
      return { data, width: first.width, height: first.height } as CompressedTextureMipmap
    })
    for (const l of layers) l.dispose()
    const array = new CompressedArrayTexture(mipmaps, width, height, files.length, format, layers[0].type)
    array.name = `${files[0]} and ${files.length - 1} more`
    array.wrapS = array.wrapT = RepeatWrapping
    array.minFilter = LinearMipmapLinearFilter
    array.magFilter = LinearFilter
    array.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
    array.anisotropy = this.anisotropy
    array.needsUpdate = true
    this.made.set(array.name, Promise.resolve(array))
    if (this.disposed) array.dispose()
    return array
  }

  /** Gives a glTF material of the export the textures its extras name. */
  async apply(material: MeshStandardMaterial) {
    const maps = material.userData.maps as MaterialMaps | undefined
    if (!maps) return
    const [map, orm, normal] = await Promise.all([
      maps.map ? this.load(maps.map, true) : null,
      maps.orm ? this.load(maps.orm, false) : null,
      maps.normal ? this.load(maps.normal, false) : null,
    ])
    if (map) material.map = map
    if (orm) {
      material.roughnessMap = material.metalnessMap = orm
      if (maps.ao) {
        material.aoMap = orm
        material.aoMapIntensity = maps.ao
      }
    }
    if (normal) material.normalMap = normal
    material.needsUpdate = true
  }

  dispose() {
    this.disposed = true
    for (const t of this.made.values()) t.then((texture) => texture.dispose(), () => {})
    this.made.clear()
    this.loader.dispose()
  }
}
