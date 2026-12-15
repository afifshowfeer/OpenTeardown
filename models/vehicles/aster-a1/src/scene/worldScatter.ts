import { DynamicDrawUsage, Group, InstancedMesh, Mesh, type Material, type MeshStandardMaterial, type Object3D } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { placementMatrix, type ScatterFile } from './worldData.ts'

/**
 * Trees, rocks, bushes and plants (world/export/scatter.json + scatter.glb): each kind has a near and a far version,
 * drawn as one InstancedMesh per version per material, the near one within draw[0] m of the camera and the far one
 * out to draw[1] m. Every placement's matrix is worked out once; choosing what to draw is a pass over a grid of
 * 32 m cells around the camera, redone when the camera has moved a couple of metres.
 */

const CELL = 32
const MOVE = 2

interface Version { meshes: InstancedMesh[] }
interface Kind {
  name: string
  draw: [number, number]
  near: Version
  far: Version
  /** Every placement's matrix (16 floats each) and position (x, y). */
  matrices: Float32Array
  xy: Float32Array
  /** Placement indices by grid cell. */
  cells: Map<number, number[]>
}

const cellKey = (cx: number, cy: number) => (cx + 1000) * 4096 + (cy + 1000)

/** Kinds whose near version casts a shadow (small plants would only add cost). */
const SHADOWS = new Set(['fir', 'fir_young', 'broadleaf', 'broadleaf_b', 'rock_l', 'beach_rock', 'rock_m', 'bush', 'stump', 'driftwood'])

export class Scatter {
  readonly group = new Group()
  private kinds: Kind[] = []
  private last = { x: Infinity, y: Infinity }
  instances = 0

  constructor(file: ScatterFile, gltf: GLTF, anisotropy: number) {
    this.group.name = 'Scatter'
    for (const [name, spec] of Object.entries(file.kinds)) {
      const n = spec.placements.length
      const matrices = new Float32Array(n * 16)
      const xy = new Float32Array(n * 2)
      const cells = new Map<number, number[]>()
      spec.placements.forEach((p, i) => {
        placementMatrix(p, matrices, i * 16)
        xy[i * 2] = p[0]
        xy[i * 2 + 1] = p[1]
        const key = cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))
        let list = cells.get(key)
        if (!list) cells.set(key, (list = []))
        list.push(i)
      })
      const version = (node: string, near: boolean): Version => {
        const source = gltf.scene.getObjectByName(node)
        const meshes: InstancedMesh[] = []
        source?.traverse((o: Object3D) => {
          const m = o as Mesh
          if (!m.isMesh) return
          const material = m.material as MeshStandardMaterial
          setUpFoliage(material, anisotropy)
          const im = new InstancedMesh(m.geometry, material as Material, n)
          im.instanceMatrix.setUsage(DynamicDrawUsage)
          im.count = 0
          im.visible = false
          im.frustumCulled = false
          im.castShadow = near && SHADOWS.has(name)
          im.receiveShadow = true
          im.name = `${node}:${material.name}`
          meshes.push(im)
          this.group.add(im)
        })
        return { meshes }
      }
      this.kinds.push({ name, draw: spec.draw, near: version(spec.near.node, true), far: version(spec.far.node, false), matrices, xy, cells })
    }
  }

  /** Redraws the instance lists for a camera at build (x, y), if it has moved far enough. */
  update(x: number, y: number, force = false) {
    if (!force && Math.hypot(x - this.last.x, y - this.last.y) < MOVE) return
    this.last = { x, y }
    let total = 0
    for (const k of this.kinds) {
      const [nearR, farR] = k.draw
      const near2 = nearR * nearR
      const far2 = farR * farR
      let nNear = 0
      let nFar = 0
      const nearArrays = k.near.meshes.map((m) => m.instanceMatrix.array as Float32Array)
      const farArrays = k.far.meshes.map((m) => m.instanceMatrix.array as Float32Array)
      const c0x = Math.floor((x - farR) / CELL)
      const c1x = Math.floor((x + farR) / CELL)
      const c0y = Math.floor((y - farR) / CELL)
      const c1y = Math.floor((y + farR) / CELL)
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cy = c0y; cy <= c1y; cy++) {
          const list = k.cells.get(cellKey(cx, cy))
          if (!list) continue
          for (const i of list) {
            const dx = k.xy[i * 2] - x
            const dy = k.xy[i * 2 + 1] - y
            const d2 = dx * dx + dy * dy
            if (d2 >= far2) continue
            const m = k.matrices.subarray(i * 16, i * 16 + 16)
            if (d2 < near2) {
              for (const a of nearArrays) a.set(m, nNear * 16)
              nNear++
            } else {
              for (const a of farArrays) a.set(m, nFar * 16)
              nFar++
            }
          }
        }
      }
      for (const [v, count] of [[k.near, nNear], [k.far, nFar]] as const) {
        for (const m of v.meshes) {
          m.count = count
          m.visible = count > 0
          if (count) {
            m.instanceMatrix.clearUpdateRanges()
            m.instanceMatrix.addUpdateRange(0, count * 16)
            m.instanceMatrix.needsUpdate = true
          }
        }
      }
      total += nNear + nFar
    }
    this.instances = total
  }

  dispose() {
    this.group.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose())
  }
}

/** Foliage cut out by its alpha (as exported: MASK at 0.5, double-sided), with sharp texture filtering. */
function setUpFoliage(material: MeshStandardMaterial, anisotropy: number) {
  if (material.userData.wbReady) return
  material.userData.wbReady = true
  if (material.alphaTest > 0) {
    material.transparent = false
    // Alpha to coverage softens the cut edges where the canvas is multisampled.
    material.alphaToCoverage = true
  }
  if (material.map) material.map.anisotropy = anisotropy
}
