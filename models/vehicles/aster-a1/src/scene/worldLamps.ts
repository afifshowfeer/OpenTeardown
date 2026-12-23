import {
  AddEquation, AdditiveBlending, Color, CustomBlending, DataTexture, DstColorFactor, InstancedMesh, LinearFilter, Matrix4,
  MeshBasicMaterial, OneFactor, PlaneGeometry, Quaternion, RGBAFormat, Vector3, ZeroFactor, type Mesh, type MeshStandardMaterial, type Object3D,
} from 'three'

/**
 * The island's lamps by night (world revamp phase 9): the town's street lamps and the lamp over the workshop's side
 * door in the yard. Their glass glows only by night, and each throws a pool of warm light on the ground under it; the
yard's lamps light the wall they hang on too (phase 10).
 *
 * The pools are not lights (a light would cost every material on the island a little, all day): one instanced draw of
 * soft discs over the ground, hidden by day, that brighten what is drawn under them: the picture times one plus the
 * pool, so the asphalt and the paving keep their own pattern and colour instead of being washed over. The glass's glow
 * is multiplied by `dusk.lamps` (worldNight.ts), so it keeps its brightness when the exposure drops; the pools need not
 * be, as they scale the picture already exposed.
 */

/** Per lamp glass material: how far its head is above the ground under it (m), the pool's radius (m), its strength
 * (0 to 1: by night the picture in the pool's middle is brightened by 1 + power, at most 2 as the canvas holds 0 to 1,
 * and a faint warm wash is added), for a lamp that throws its light sideways, how far the pool's middle is from the
 * head (m, along the world build's x and y), and for a lamp on a wall, the light on the wall: the way the wall faces
 * (build axes), how far the wall is behind the head's middle and the light's middle below its foot (m), its radius. */
export const LAMPS: Record<string, {
  drop: number, reach: number, power: number, throw?: [number, number],
  wall?: { face: [number, number], back: number, down: number, reach: number },
}> = {
  WB_town_lamp: { drop: 5.92, reach: 7.5, power: 1.0 },
  // Over the workshop's side door, on its south wall: the pool's middle a metre out from the wall.
  WB_yk_lamp: { drop: 2.5, reach: 4.0, power: 1.0, throw: [0, -1.0], wall: { face: [0, -1], back: 0.07, down: 0.9, reach: 2.4 } },
  // The floodlight under the workshop's east gable (yard_build.FLOOD_HEIGHT), aimed down into the yard.
  // Its light on the gable lights the name board under it.
  WB_yk_flood: { drop: 4.4, reach: 13.0, power: 1.0, throw: [6.0, 0], wall: { face: [1, 0], back: 0.41, down: 1.3, reach: 4.0 } },
}
/** Window glass lit from inside by night: its glow, times `dusk.lamps`. */
export const WINDOWS: Record<string, number> = { WB_yk_glass: 0.5 }
/** The glass's glow by night, times `dusk.lamps`. */
const GLOW = 3
/** The pools' warm wash in their middle, times a lamp's power and `dusk.lamps`. */
const WASH = 0.04
const WARM = new Color(1.0, 0.78, 0.5)

/** Lamp heads in a mesh's own space: its vertices grouped by place (heads stand metres apart), the lowest point of each. */
export function lampHeads(position: { count: number, getX(i: number): number, getY(i: number): number, getZ(i: number): number }, gap = 1.0) {
  const heads: { x: number, z: number, low: number, n: number }[] = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    let h = heads.find((c) => Math.abs(c.x / c.n - x) < gap && Math.abs(c.z / c.n - z) < gap)
    if (!h) heads.push(h = { x: 0, z: 0, low: Infinity, n: 0 })
    h.x += x
    h.z += z
    h.n += 1
    h.low = Math.min(h.low, y)
  }
  return heads.map((h) => ({ x: h.x / h.n, z: h.z / h.n, low: h.low }))
}

/** A soft round spot: bright in the middle, gone at the edge. */
function spot(size = 64) {
  const data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const r = Math.hypot((i + 0.5) / size * 2 - 1, (j + 0.5) / size * 2 - 1)
      const v = Math.max(0, 1 - r * r) ** 2
      const k = (j * size + i) * 4
      data[k] = data[k + 1] = data[k + 2] = Math.round(255 * v)
      data[k + 3] = 255
    }
  }
  const t = new DataTexture(data, size, size, RGBAFormat)
  t.magFilter = t.minFilter = LinearFilter
  t.needsUpdate = true
  return t
}

export interface Lamps {
  /** Each frame: how dark it is (0 day, 1 night) and `dusk.lamps`. */
  update(night: number, lamps: number): void
  dispose(): void
}

/** Finds the lamps in objects.glb (`root`, set up by setUpObjects) and lays their pools on the ground under them: two
 * instanced draws for every lamp on the island, one brightening the picture, one a faint warm wash over it (needed
 * where the ground is near black, which no brightening lifts). */
export function setUpLamps(root: Object3D): Lamps {
  const glass: MeshStandardMaterial[] = []
  const windows: MeshStandardMaterial[] = []
  const heads: { at: Vector3, turn: Quaternion, reach: number, power: number }[] = []
  const up = new Vector3(0, 1, 0)
  root.updateMatrixWorld(true)
  const toRoot = root.matrixWorld.clone().invert()
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as MeshStandardMaterial
    const spec = LAMPS[material.name]
    if (spec) {
      if (!glass.includes(material)) glass.push(material)
      material.emissiveIntensity = 0
      for (const h of lampHeads(mesh.geometry.getAttribute('position'))) {
        // glTF's space: the build's x, its z up, its y as -z. From the lamp mesh's space into the root's.
        const at = new Vector3(h.x + (spec.throw?.[0] ?? 0), h.low - spec.drop + 0.04, h.z - (spec.throw?.[1] ?? 0))
        heads.push({ at: at.applyMatrix4(mesh.matrixWorld).applyMatrix4(toRoot), turn: new Quaternion(), reach: spec.reach, power: spec.power })
        const w = spec.wall
        if (w) {
          // Stood up against the wall, facing out of it, a few centimetres in front.
          const on = new Vector3(h.x - w.face[0] * w.back, h.low - w.down, h.z + w.face[1] * w.back)
          const out = new Vector3(w.face[0], 0, -w.face[1]).transformDirection(mesh.matrixWorld).transformDirection(toRoot)
          heads.push({
            at: on.applyMatrix4(mesh.matrixWorld).applyMatrix4(toRoot), turn: new Quaternion().setFromUnitVectors(up, out),
            reach: w.reach, power: spec.power,
          })
        }
      }
    }
    if (material.name in WINDOWS && !windows.includes(material)) {
      windows.push(material)
      material.emissive.copy(WARM)
      material.emissiveIntensity = 0
    }
  })
  const texture = spot()
  const disc = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
  const common = {
    map: texture, color: WARM.clone(), transparent: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }
  const pools = [
    // The picture × (1 + pool): the ground keeps its own pattern and colour.
    new MeshBasicMaterial({
      ...common, toneMapped: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: DstColorFactor, blendDst: OneFactor,
      blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    }),
    new MeshBasicMaterial({ ...common, blending: AdditiveBlending }),
  ].map((look, i) => {
    look.name = i === 0 ? 'WB_lamp_pool' : 'WB_lamp_wash'
    const pool = new InstancedMesh(disc, look, heads.length)
    const m = new Matrix4(), c = new Color(), scale = new Vector3()
    heads.forEach((h, k) => {
      pool.setMatrixAt(k, m.compose(h.at, h.turn, scale.set(h.reach, 1, h.reach)))
      pool.setColorAt(k, c.setScalar(h.power))
    })
    pool.name = i === 0 ? 'LampPools' : 'LampWash'
    pool.frustumCulled = false
    pool.visible = false
    pool.renderOrder = 2
    root.add(pool)
    return pool
  })
  return {
    update(night, lamps) {
      for (const g of glass) g.emissiveIntensity = GLOW * night * lamps
      for (const w of windows) w.emissiveIntensity = WINDOWS[w.name] * night * lamps
      for (const p of pools) p.visible = night > 0.02 && heads.length > 0
      ;(pools[0].material as MeshBasicMaterial).color.copy(WARM).multiplyScalar(night)
      // The wash is a glow like any other: times dusk.lamps, to come through the night's exposure.
      ;(pools[1].material as MeshBasicMaterial).color.copy(WARM).multiplyScalar(WASH * night * lamps)
    },
    dispose() {
      for (const p of pools) {
        p.removeFromParent()
        p.dispose()
        ;(p.material as MeshBasicMaterial).dispose()
      }
      disc.dispose()
      texture.dispose()
    },
  }
}
