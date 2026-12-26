import { BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoColorSpace, RepeatWrapping, RGBAFormat, Vector2, Vector3, type MeshStandardMaterial, type Object3D } from 'three'

/**
 * The truck's fine surface texture (TRUCK_REVAMP.md 4.5): flake in the paint, moulded plastic's grain, seat cloth, cast and brushed
 * metal, as small repeating normal maps worked out here when the model loads (no files), laid on its materials by name
 * (ModelPack.dress). Texture coordinates are laid from the side each surface faces most, in metres, so each tile's size is real.
 */

type Name = 'flake' | 'grain' | 'weave' | 'cast' | 'brushed'

/** Each textured material: its texture, how many metres a tile covers, how strongly it shows. */
export const SURFACES: Record<string, { texture: Name; tile: number; strength: number }> = {
  Paint: { texture: 'flake', tile: 0.06, strength: 0.05 },
  BlackPlastic: { texture: 'grain', tile: 0.09, strength: 0.45 },
  InteriorTrim: { texture: 'grain', tile: 0.08, strength: 0.4 },
  Trim: { texture: 'grain', tile: 0.07, strength: 0.35 },
  SeatFabric: { texture: 'weave', tile: 0.05, strength: 0.8 },
  Webbing: { texture: 'weave', tile: 0.03, strength: 0.8 },
  BumperSteel: { texture: 'grain', tile: 0.05, strength: 0.25 },
  Casing: { texture: 'cast', tile: 0.12, strength: 0.35 },
  Frame: { texture: 'cast', tile: 0.2, strength: 0.18 },
  Tank: { texture: 'brushed', tile: 0.25, strength: 0.12 },
  Concrete: { texture: 'cast', tile: 0.4, strength: 0.7 },
}

/** Smooth noise that repeats after `n` cells, −1 to 1. */
function noise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1
  }
  return (u: number, v: number, nu: number, nv = nu) => {
    const x = u * nu, y = v * nv, x0 = Math.floor(x), y0 = Math.floor(y)
    const s = (t: number) => t * t * (3 - 2 * t), fx = s(x - x0), fy = s(y - y0)
    const at = (i: number, j: number) => hash((x0 + i) % nu, (y0 + j) % nv)
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
  }
}

const n1 = noise(11), n2 = noise(29), n3 = noise(71)
/** Heights over one tile, in tile widths. */
const HEIGHT: Record<Name, (u: number, v: number) => number> = {
  flake: (u, v) => 0.004 * n1(u, v, 128),
  grain: (u, v) => 0.012 * Math.max(-0.4, n1(u, v, 24)) + 0.006 * n2(u, v, 48),
  weave: (u, v) => {
    const over = (Math.floor(u * 16) + Math.floor(v * 16)) % 2
    const a = Math.abs(Math.sin(Math.PI * 16 * (over ? u : v)))
    return 0.014 * a + 0.003 * n1(u, v, 64)
  },
  cast: (u, v) => 0.014 * n1(u, v, 10) + 0.009 * n2(u, v, 27) + 0.005 * n3(u, v, 60),
  brushed: (u, v) => 0.004 * n1(u, v, 4, 128) + 0.003 * n2(u, v, 8, 64),
}

function normalMap(name: Name, size: number) {
  const h = new Float32Array(size * size)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) h[j * size + i] = HEIGHT[name](i / size, j / size) * size
  const data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const at = (a: number, b: number) => h[((j + b + size) % size) * size + ((i + a + size) % size)]
    const x = (at(-1, 0) - at(1, 0)) / 2, y = (at(0, -1) - at(0, 1)) / 2, l = Math.hypot(x, y, 1), k = 4 * (j * size + i)
    data[k] = 127.5 + (127.5 * x) / l
    data[k + 1] = 127.5 + (127.5 * y) / l
    data[k + 2] = 127.5 + 127.5 / l
    data[k + 3] = 255
  }
  const t = new DataTexture(data, size, size, RGBAFormat)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** Texture coordinates in metres, from the side each vertex faces most. */
function unwrap(mesh: Mesh, rootInv: Matrix4) {
  const g = mesh.geometry
  if (g.attributes.uv || !g.attributes.normal) return false
  const m = new Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld)
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(2 * p.count), v = new Vector3(), w = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m)
    w.fromBufferAttribute(n, i).transformDirection(m)
    const x = Math.abs(w.x), y = Math.abs(w.y), z = Math.abs(w.z)
    const [a, b] = y >= x && y >= z ? [v.x, v.z] : x >= z ? [v.z, v.y] : [v.x, v.y]
    uv[2 * i] = a
    uv[2 * i + 1] = b
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  return true
}

/** Lays the textures on the model's own materials; gives back what takes them off again. */
export function dressTruck(root: Object3D) {
  const small = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
  const made = new Map<Name, DataTexture>()
  const tiles = new Map<string, DataTexture>()
  const users = new Set<MeshStandardMaterial>()
  const laid: Mesh[] = []
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const material = o.material as MeshStandardMaterial
    const s = SURFACES[material.name]
    if (!s) return
    if (unwrap(o, inv)) laid.push(o)
    if (users.has(material)) return
    let map = tiles.get(material.name)
    if (!map) {
      let base = made.get(s.texture)
      if (!base) made.set(s.texture, (base = normalMap(s.texture, small ? 128 : 256)))
      map = base.clone()
      map.repeat.setScalar(1 / s.tile)
      map.needsUpdate = true
      tiles.set(material.name, map)
    }
    material.normalMap = map
    material.normalScale = new Vector2(s.strength, s.strength)
    material.needsUpdate = true
    users.add(material)
  })
  return () => {
    for (const m of users) {
      m.normalMap = null
      m.needsUpdate = true
    }
    for (const mesh of laid) mesh.geometry.deleteAttribute('uv')
    for (const t of [...made.values(), ...tiles.values()]) t.dispose()
  }
}
