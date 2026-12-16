import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { placementMatrix, type ScatterFile } from './worldData.ts'
import { GRAPHICS, type Graphics } from './graphics.ts'

/**
 * Trees, rocks, bushes and plants (world/export/scatter.json + scatter.glb): each kind has a near and a far version,
 * drawn as one InstancedMesh per version per material, the near one within draw[0] m of the camera and the far one
 * out to draw[1] m. Every placement's matrix is worked out once; choosing what to draw is a pass over a grid of
 * 32 m cells around the camera, redone when the camera has moved a couple of metres.
 *
 * Near and far versions cross-fade over `FADE` m round draw[0] by a screen-door dither (each pixel drawn by one
 * version or the other, as games' dithered LOD transitions do), so a tree never pops from one to the other. On the
 * Light graphics level (graphics.ts) trees and rocks thin out past `thinFrom`; which ones go is fixed per placement,
 * so the same trees stay as the camera moves.
 */

const CELL = 32
const MOVE = 2
/** Width of the near-to-far cross-fade, m (centred on draw[0]). */
export const FADE = 6
/** Kinds whose far end is at most this are small plants (Light brings them in by `plants`). */
const PLANT_FAR = 100

interface Version { meshes: InstancedMesh[]; fades: Float32Array[] }

/** The layer of the shadow-only copies: the sun's shadow camera sees it, the cameras do not (World enables it). */
export const SHADOW_LAYER = 1

/**
 * The sun's shadow box in build axes: centre, the sun's direction `d` (towards the sun), the box's two cross axes
 * (`e1` level, `e2` = d × e1) and its half size, m.
 */
export interface ShadowBox {
  x: number; y: number; z: number
  d: [number, number, number]
  e1: [number, number, number]
  e2: [number, number, number]
  half: number
}

/** The shadow box from the sun's direction and its size (`frustum` m across), centred at (x, y, z). */
export function shadowBox(sun: [number, number, number], frustum: number, out?: ShadowBox): ShadowBox {
  const l = Math.hypot(sun[0], sun[1], sun[2])
  const d: [number, number, number] = [sun[0] / l, sun[1] / l, sun[2] / l]
  // Level and across the sun: d × up, normalised; then e2 = e1 × d (in the sun's vertical plane).
  const h = Math.hypot(d[0], d[1]) || 1
  const e1: [number, number, number] = [d[1] / h, -d[0] / h, 0]
  const e2: [number, number, number] = [e1[1] * d[2] - e1[2] * d[1], e1[2] * d[0] - e1[0] * d[2], e1[0] * d[1] - e1[1] * d[0]]
  const box = out ?? { x: 0, y: 0, z: 0, d, e1, e2, half: frustum / 2 }
  box.d = d
  box.e1 = e1
  box.e2 = e2
  box.half = frustum / 2
  return box
}

/**
 * Whether an upright object standing at (x, y, z), `height` tall and `crown` round (at most that far from its axis
 * anywhere), can shadow anything in the box: whether it reaches into the box's prism along the sun. The axis from
 * foot to top projects onto each cross axis as an interval, widened by the crown and `margin`.
 */
export function inShadowBox(b: ShadowBox, x: number, y: number, z: number, height: number, crown: number, margin = 0) {
  const qx = x - b.x, qy = y - b.y, qz = z - b.z
  const reach = b.half + crown + margin
  const u = qx * b.e1[0] + qy * b.e1[1] + qz * b.e1[2]
  const u1 = u + height * b.e1[2]
  if (Math.min(u, u1) > reach || Math.max(u, u1) < -reach) return false
  const v = qx * b.e2[0] + qy * b.e2[1] + qz * b.e2[2]
  const v1 = v + height * b.e2[2]
  return !(Math.min(v, v1) > reach || Math.max(v, v1) < -reach)
}

/** How far the car may move between scatter updates (MOVE) and more: the shadow lists' margin, m. */
const SHADOW_MARGIN = 3
interface Kind {
  name: string
  draw: [number, number]
  near: Version
  far: Version
  /** Shadow-only copies of the near version (SHADOW_LAYER), drawing only the placements inside the shadow box. */
  shadow: InstancedMesh[]
  /** The kind's height and crown radius at scale 1 for the shadow box test (generous where the export has none), m. */
  height: number
  crown: number
  /** Every placement's matrix (16 floats each) and position (x, y). */
  matrices: Float32Array
  xy: Float32Array
  /** A fixed number in [0, 1) per placement: thinning keeps those under its fraction. */
  rank: Float32Array
  /** Placement indices by grid cell. */
  cells: Map<number, number[]>
}

const cellKey = (cx: number, cy: number) => (cx + 1000) * 4096 + (cy + 1000)

/** Kinds whose near version casts a shadow (small plants would only add cost). */
const SHADOWS = new Set(['fir', 'fir_young', 'broadleaf', 'broadleaf_b', 'rock_l', 'beach_rock', 'rock_m', 'bush', 'stump', 'driftwood'])

/**
 * How much of a placement each version draws at distance `d`: near 1 inside the fade, 0 past it, a smooth step
 * between; far the rest. Pure, for the tests.
 */
export function nearWeight(d: number, nearR: number, fade = FADE) {
  const t = (d - (nearR - fade / 2)) / fade
  if (t <= 0) return 1
  if (t >= 1) return 0
  return 1 - t * t * (3 - 2 * t)
}

/** The fraction of placements kept at distance `d` (thinning, Light level). */
export function keptFraction(d: number, farR: number, g: Pick<Graphics, 'thinFrom' | 'thinTo'>) {
  if (d <= g.thinFrom || g.thinTo >= 1 || farR <= g.thinFrom) return 1
  const t = Math.min(1, (d - g.thinFrom) / (farR - g.thinFrom))
  return 1 + (g.thinTo - 1) * t
}

/** A kind's distances on a graphics level: [near, far]. */
export function drawDistances(draw: [number, number], g: Pick<Graphics, 'far' | 'plants'>): [number, number] {
  if (draw[1] <= PLANT_FAR) return [draw[0] * g.plants, draw[1] * g.plants]
  return [draw[0], Math.max(draw[0] + FADE, draw[1] * g.far)]
}

export class Scatter {
  readonly group = new Group()
  private kinds: Kind[] = []
  private last = { x: Infinity, y: Infinity }
  private graphics: Graphics = GRAPHICS.full
  instances = 0
  /** Near placements in the shadow lists (a debug figure). */
  shadowInstances = 0

  constructor(file: ScatterFile, gltf: GLTF, anisotropy: number) {
    this.group.name = 'Scatter'
    for (const [name, spec] of Object.entries(file.kinds)) {
      const n = spec.placements.length
      const matrices = new Float32Array(n * 16)
      const xy = new Float32Array(n * 2)
      const rank = new Float32Array(n)
      const height = (spec.height ?? 12) * 1.1
      const crown = (spec.crown ?? 6) * 1.1
      const cells = new Map<number, number[]>()
      spec.placements.forEach((p, i) => {
        placementMatrix(p, matrices, i * 16)
        xy[i * 2] = p[0]
        xy[i * 2 + 1] = p[1]
        // The golden ratio's sequence spreads the kept ones evenly through the list (which is in no spatial order).
        rank[i] = (i * 0.6180339887498949) % 1
        const key = cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))
        let list = cells.get(key)
        if (!list) cells.set(key, (list = []))
        list.push(i)
      })
      const version = (node: string, near: boolean): Version => {
        const source = gltf.scene.getObjectByName(node)
        const meshes: InstancedMesh[] = []
        const fades: Float32Array[] = []
        source?.traverse((o: Object3D) => {
          const m = o as Mesh
          if (!m.isMesh) return
          const material = m.material as MeshStandardMaterial
          setUpFoliage(material, anisotropy)
          const fade = new InstancedBufferAttribute(new Float32Array(n).fill(1), 1)
          fade.setUsage(DynamicDrawUsage)
          m.geometry.setAttribute('instanceFade', fade)
          const im = new InstancedMesh(m.geometry, material as Material, n)
          im.instanceMatrix.setUsage(DynamicDrawUsage)
          im.count = 0
          im.visible = false
          im.frustumCulled = false
          // The near version's shadow comes from its shadow-only copy below.
          im.castShadow = false
          im.receiveShadow = true
          im.name = `${node}:${material.name}`
          meshes.push(im)
          fades.push(fade.array as Float32Array)
          this.group.add(im)
        })
        return { meshes, fades }
      }
      const near = version(spec.near.node, true)
      const shadow = SHADOWS.has(name) ? near.meshes.map((m) => {
        const s = new InstancedMesh(m.geometry, m.material, n)
        s.instanceMatrix.setUsage(DynamicDrawUsage)
        s.count = 0
        s.visible = false
        s.frustumCulled = false
        s.castShadow = true
        s.receiveShadow = false
        s.layers.set(SHADOW_LAYER)
        s.name = `${m.name}:shadow`
        this.group.add(s)
        return s
      }) : []
      this.kinds.push({ name, draw: spec.draw, near, far: version(spec.far.node, false), shadow, height, crown, matrices, xy, rank, cells })
    }
  }

  /** Sets the graphics level (distances and thinning); the next update redraws. */
  setGraphics(g: Graphics) {
    this.graphics = g
    this.invalidate()
  }

  /** Makes the next update redraw wherever the camera is. */
  invalidate() {
    this.last = { x: Infinity, y: Infinity }
  }

  /**
   * Shows every version with at least one instance, so a warm-up render (World) makes each one's shader, textures
   * and buffers ready before it is first needed; `update(…, true)` puts the real lists back.
   */
  showAll() {
    for (const k of this.kinds) {
      for (const v of [k.near, k.far, { meshes: k.shadow }]) {
        for (const m of v.meshes) {
          m.count = Math.max(1, m.count)
          m.visible = true
          m.instanceMatrix.needsUpdate = true
        }
      }
    }
  }

  /**
   * Redraws the instance lists for a camera at build (x, y), if it has moved far enough; `shadow` is the sun's
   * shadow box (round the car), whose near trees get shadow-only copies. Instanced meshes are drawn whole, so
   * without the box every near tree within 60 m of the camera went through the shadow pass, most of them with
   * their shadow nowhere near the box.
   */
  update(x: number, y: number, force = false, shadow?: ShadowBox) {
    if (!force && Math.hypot(x - this.last.x, y - this.last.y) < MOVE) return
    this.last = { x, y }
    const g = this.graphics
    let total = 0
    this.shadowInstances = 0
    for (const k of this.kinds) {
      const [nearR, farR] = drawDistances(k.draw, g)
      const fadeIn = nearR - FADE / 2
      const fadeOut = nearR + FADE / 2
      const far2 = farR * farR
      let nNear = 0
      let nFar = 0
      let nShadow = 0
      const shadowArrays = shadow ? k.shadow.map((m) => m.instanceMatrix.array as Float32Array) : []
      const casts = shadowArrays.length > 0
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
            const d = Math.sqrt(d2)
            if (d > g.thinFrom && k.rank[i] >= keptFraction(d, farR, g)) continue
            const m = k.matrices.subarray(i * 16, i * 16 + 16)
            // Inside the fade both versions draw, each its own share of the pixels (+ near, − far: see dither()).
            const w = d <= fadeIn ? 1 : d >= fadeOut ? 0 : nearWeight(d, nearR)
            if (w > 0) {
              for (const a of nearArrays) a.set(m, nNear * 16)
              for (const f of k.near.fades) f[nNear] = w
              nNear++
              // The placement's height is the matrix's glTF y (build z).
              const sc = k.matrices[i * 16 + 5] // the placement's scale (the matrix's up axis)
              if (casts && inShadowBox(shadow!, k.xy[i * 2], k.xy[i * 2 + 1], k.matrices[i * 16 + 13], k.height * sc, k.crown * sc, SHADOW_MARGIN)) {
                for (const a of shadowArrays) a.set(m, nShadow * 16)
                nShadow++
              }
            }
            if (w < 1) {
              for (const a of farArrays) a.set(m, nFar * 16)
              for (const f of k.far.fades) f[nFar] = w - 1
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
            const fade = m.geometry.getAttribute('instanceFade') as InstancedBufferAttribute
            fade.clearUpdateRanges()
            fade.addUpdateRange(0, count)
            fade.needsUpdate = true
          }
        }
      }
      for (const m of k.shadow) {
        m.count = nShadow
        m.visible = nShadow > 0
        if (nShadow) {
          m.instanceMatrix.clearUpdateRanges()
          m.instanceMatrix.addUpdateRange(0, nShadow * 16)
          m.instanceMatrix.needsUpdate = true
        }
      }
      total += nNear + nFar
      this.shadowInstances += nShadow
    }
    this.instances = total
  }

  dispose() {
    this.group.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose())
  }
}

/**
 * The scatter's shader additions (every scatter material is drawn only by these instanced meshes):
 *
 * - **Dither:** `instanceFade` w > 0 keeps the pixels whose 4x4 Bayer threshold is under w (the near version), w < 0
 *   those at or over 1 + w (the far version), so the two together cover each pixel once. Cut-out leaves with alpha to
 *   coverage scale their coverage by |w| instead (finer than a pixel, where the canvas is multisampled).
 * - **Leaves at a distance** (cut-out foliage): each mip level of the leaf texture averages the alpha, so past a few
 *   tens of metres fewer and fewer texels clear the 0.5 cut and the canopy thins to speckles. The alpha is scaled up
 *   by a quarter per mip level, after Ben Golus, "Anti-aliased Alpha Test: The Esoteric Alpha To Coverage" (2017).
 */
function patchShader(shader: WebGLProgramParametersWithUniforms, cutOut: boolean) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float instanceFade;\nvarying float vFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = instanceFade;')
  let fragment = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>
varying float vFade;
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int a = i.x & 1, b = i.y & 1, c = (i.x >> 1) & 1, d = (i.y >> 1) & 1;
  int v = a * 8 + b * 12 - 16 * a * b + c * 2 + d * 3 - 4 * c * d;
  return (float(v) + 0.5) / 16.0;
}`,
  )
  fragment = fragment.replace(
    '#include <clipping_planes_fragment>',
    `#include <clipping_planes_fragment>
#ifndef ALPHA_TO_COVERAGE
{
  float b = bayer4(gl_FragCoord.xy);
  if (vFade > 0.0 ? b >= vFade : b < 1.0 + vFade) discard;
}
#endif`,
  )
  // Leaves on a multisampled canvas fade through their coverage instead: a dither inside each pixel, so a tree in
  // the fade does not show the 4x4 pattern (each version keeps its share: near w, far 1 − w).
  fragment = fragment.replace(
    '#include <alphatest_fragment>',
    `#include <alphatest_fragment>
#ifdef ALPHA_TO_COVERAGE
diffuseColor.a *= abs(vFade);
#endif`,
  )
  if (cutOut) {
    fragment = fragment.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
#ifdef USE_MAP
{
  vec2 texel = vMapUv * vec2(textureSize(map, 0));
  vec2 dx = dFdx(texel);
  vec2 dy = dFdy(texel);
  float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  diffuseColor.a *= 1.0 + mip * 0.25;
}
#endif`,
    )
  }
  shader.fragmentShader = fragment
}

/**
 * The 4x4 Bayer matrix's rank (0-15) at pixel (x, y), neighbours far apart (0 8 2 10 / 12 4 14 6 / ...): the
 * shader's bit arithmetic in plain numbers, for the tests.
 */
export function bayer4(x: number, y: number) {
  const ix = ((x % 4) + 4) % 4
  const iy = ((y % 4) + 4) % 4
  const a = ix & 1, b = iy & 1, c = (ix >> 1) & 1, d = (iy >> 1) & 1
  return a * 8 + b * 12 - 16 * a * b + c * 2 + d * 3 - 4 * c * d
}

/** Foliage cut out by its alpha (as exported: MASK at 0.5, double-sided), with sharp texture filtering. */
function setUpFoliage(material: MeshStandardMaterial, anisotropy: number) {
  if (material.userData.wbReady) return
  material.userData.wbReady = true
  const cutOut = material.alphaTest > 0
  if (cutOut) {
    material.transparent = false
    // Alpha to coverage softens the cut edges where the canvas is multisampled.
    material.alphaToCoverage = true
  }
  if (material.map) material.map.anisotropy = anisotropy
  material.onBeforeCompile = (shader) => patchShader(shader, cutOut)
  material.customProgramCacheKey = () => `scatter-${cutOut ? 1 : 0}`
}
