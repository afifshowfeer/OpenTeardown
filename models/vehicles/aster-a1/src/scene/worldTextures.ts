import {
  CompressedArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterial, type CompressedPixelFormat, type CompressedTexture, type CompressedTextureMipmap,
  type IUniform, type Texture, type WebGLRenderer,
} from 'three'
import { loadKtx2 } from './ktx2.ts'
import { worldUrl } from './worldData.ts'

/**
 * The world's textures (world/export/textures/*.ktx2, made by world/bake_textures.mjs). They are Basis files: each
 * device turns them into a format its graphics chip reads directly (BC7, ASTC, ETC2), so they take a quarter of the
 * memory of a decoded picture. The ground, the roads and the scatter name their textures and share them here by name
 * (the dirt of a road is the dirt of the land).
 *
 * Phones load the half-size set (`textures/half/`). Elsewhere a first drive starts on that set too, as the full one is more than
 * half of all the island has to send before the first metre, and gets the full one behind the drive (`sharpen`). A later drive
 * starts on what the offline copy has kept of it.
 */

/** A material's textures as the export names them (glTF material extras.maps); `ao` is the occlusion's strength. */
export interface MaterialMaps { map?: string; orm?: string; normal?: string; ao?: number }

/** The file to load for a texture at full or half size. */
export const textureFile = (file: string, half: boolean) => (half ? file.replace(/^textures\//, 'textures/half/') : file)

/** The address a texture is fetched from, as the browser keeps it. */
const address = (file: string) => new URL(worldUrl(file), document.baseURI).href

/** The addresses of all that earlier visits have left on this device (the offline copy: the site's serviceWorker.js). */
export async function keptFiles(): Promise<ReadonlySet<string>> {
  const kept = new Set<string>()
  try {
    for (const name of await caches.keys()) {
      for (const { url } of await (await caches.open(name)).keys()) kept.add(url)
    }
  } catch { /* None is to be had here (a private window, say). */ }
  return kept
}

interface Options {
  /** Only ever the half-size set. */
  half: boolean
  anisotropy: number
  /** What is on this device already; null where the full set can be had at once. */
  kept?: Promise<ReadonlySet<string>> | null
  /** For the tests. */
  fetch?: typeof loadKtx2
}

export class WorldTextures {
  private readonly gl: WebGLRenderer
  private readonly made = new Map<string, Promise<Texture>>()
  private readonly half: boolean
  private readonly anisotropy: number
  private readonly kept: Promise<ReadonlySet<string>> | null
  private readonly get: typeof loadKtx2
  private readonly stacks: IUniform<CompressedArrayTexture>[] = []
  /** What is drawn at half its size for now, in the order it came in, and how each gets its full size. */
  private readonly soft: { files: string[]; sharpen: () => Promise<void> }[] = []
  private disposed = false

  constructor(gl: WebGLRenderer, { half, anisotropy, kept = null, fetch = loadKtx2 }: Options) {
    this.gl = gl
    this.half = half
    this.anisotropy = anisotropy
    this.kept = half ? null : kept
    this.get = fetch
  }

  /** Whether `files`, which go together, come at full size later: one of them at least is not here yet. */
  private async waits(files: string[]) {
    const kept = await this.kept
    return kept !== null && !files.every((f) => kept.has(address(f)))
  }

  private fetch(file: string, half: boolean) {
    return this.get(worldUrl(textureFile(file, half)), this.gl, 4)
  }

  /** The texture in `file` ("textures/x.ktx2"), loaded once however many materials use it. */
  load(file: string, srgb: boolean): Promise<Texture> {
    let made = this.made.get(file)
    if (!made) {
      made = (async () => {
        const later = await this.waits([file])
        const t = await this.fetch(file, this.half || later)
        t.name = file
        t.wrapS = t.wrapT = RepeatWrapping
        t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
        t.anisotropy = this.anisotropy
        t.needsUpdate = true
        if (later) this.soft.push({ files: [file], sharpen: () => this.sharpenOne(t, file) })
        if (this.disposed) t.dispose()
        return t
      })()
      this.made.set(file, made)
    }
    return made
  }

  /**
   * Several files as the layers of one texture array, in order: one texture unit however many there are. Each comes out of
   * the loader in the same format and size, so its blocks are copied as they are. What comes back is the uniform for all the
   * shaders that draw with it: the array in it is another once the full size is in.
   */
  async stack(files: string[], srgb: boolean): Promise<IUniform<CompressedArrayTexture>> {
    const later = await this.waits(files)
    const layers = await Promise.all(files.map((f) => this.fetch(f, this.half || later)))
    const array = this.room(files, layers[0], srgb)
    layers.forEach((layer, i) => lay(array, i, layer, files[i]))
    array.needsUpdate = true
    const uniform = { value: array }
    if (this.disposed) array.dispose()
    else this.stacks.push(uniform)
    if (later) this.soft.push({ files, sharpen: () => this.sharpenStack(uniform, files, srgb) })
    return uniform
  }

  /** An array with room for `files`, each like `first`. */
  private room(files: string[], first: CompressedTexture, srgb: boolean) {
    const { width, height } = first.image
    const mipmaps = first.mipmaps!.map((m) => ({ data: new Uint8Array((m.data as Uint8Array).byteLength * files.length), width: m.width, height: m.height }) as CompressedTextureMipmap)
    const array = new CompressedArrayTexture(mipmaps, width, height, files.length, first.format as CompressedPixelFormat, first.type)
    array.name = `${files[0]} and ${files.length - 1} more`
    array.wrapS = array.wrapT = RepeatWrapping
    array.minFilter = LinearMipmapLinearFilter
    array.magFilter = LinearFilter
    array.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
    array.anisotropy = this.anisotropy
    return array
  }

  /**
   * Fetches the full size of what is drawn at half its size, one file after the other, behind all else the drive asks for, and
   * at most one a picture. One that does not come stays as it is, and the next drive asks for it again.
   */
  async sharpen() {
    for (const { files, sharpen } of this.soft.splice(0)) {
      if (this.disposed) return
      try {
        await sharpen()
      } catch (e) {
        console.warn(`Drawn at half its size, as the rest did not come: ${files.join(', ')}`, e)
      }
    }
  }

  /** The texture stays the one it is and gets more in it, so the materials that draw with it need not know. */
  private async sharpenOne(texture: CompressedTexture, file: string) {
    const { image, mipmaps, format } = await this.get(worldUrl(file), this.gl, 2, true)
    if (this.disposed) return
    // The graphics card has room for the old size only: it is given back, and the next picture sends the new one.
    texture.dispose()
    Object.assign(texture, { image, mipmaps, format })
    texture.needsUpdate = true
    await nextPicture()
  }

  /** A new array takes the old one's place once it is whole. It is sent a layer a picture: the land's 12 MB in one go held a picture up for 60 ms. */
  private async sharpenStack(uniform: IUniform<CompressedArrayTexture>, files: string[], srgb: boolean) {
    let next: CompressedArrayTexture | null = null
    try {
      for (const [i, file] of files.entries()) {
        const layer = await this.get(worldUrl(file), this.gl, 2, true)
        if (this.disposed) return
        next ??= this.room(files, layer, srgb)
        lay(next, i, layer, file)
        next.addLayerUpdate(i)
        next.needsUpdate = true
        this.gl.initTexture(next)
        await nextPicture()
        if (this.disposed) return
      }
      if (!next) return
      uniform.value.dispose()
      uniform.value = next
      next = null
    } finally {
      next?.dispose()
    }
  }

  /** How much of a first load (`sizes`: world.json's, bytes a file) comes behind the drive, MB. */
  async later(sizes: Record<string, number>) {
    const kept = await this.kept
    if (kept === null) return 0
    let bytes = 0
    for (const [file, size] of Object.entries(sizes)) {
      const small = textureFile(file, true)
      if (small !== file && !file.startsWith('textures/half/') && small in sizes && !kept.has(address(file))) bytes += size - sizes[small]
    }
    return bytes / 1e6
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
    this.soft.length = 0
    for (const t of this.made.values()) t.then((texture) => texture.dispose(), () => {})
    this.made.clear()
    for (const uniform of this.stacks.splice(0)) uniform.value.dispose()
  }
}

/** Copies `layer`'s blocks into the array, as its layer `i`. */
function lay(array: CompressedArrayTexture, i: number, layer: CompressedTexture, file: string) {
  const own = layer.mipmaps!, all = array.mipmaps!
  if (own.length !== all.length || layer.format !== array.format || own[0].width !== all[0].width || own[0].height !== all[0].height) {
    throw new Error(`${file} does not match the other layers of its array`)
  }
  own.forEach(({ data }, level) => {
    const from = data as Uint8Array
    ;(all[level].data as Uint8Array).set(new Uint8Array(from.buffer, from.byteOffset, from.byteLength), i * from.byteLength)
  })
  layer.dispose()
}

/** So that no picture has more than one texture to send (a hidden page draws none, and fetches no more meanwhile). */
const nextPicture = () => new Promise<unknown>((done) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(done) : setTimeout(done)))
