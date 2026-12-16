import {
  BackSide,
  Color,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { linear, type Atmosphere } from './worldData.ts'

/**
 * The sky and how the static world's materials are set up: a gradient dome by elevation as atmosphere.json's
 * `sky` gives it (unlit, no fog, tone mapped like everything else), the same dome baked to an environment map for
 * the sea's and the metal's reflections, and objects.glb's materials (markings drawn over the road, shadows, the sea).
 */

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  // On the far plane, whatever the dome's size.
  gl_Position = p.xyww;
}`

const SKY_FRAGMENT = `
uniform vec3 horizon, low, zenith, below;
uniform float blend;
varying vec3 vDir;
void main() {
  float s = normalize( vDir ).y;
  vec3 c;
  if ( s <= 0.0 ) c = below;
  else {
    float e = degrees( asin( s ) );
    float sb = sin( radians( blend ) );
    if ( e < blend ) c = mix( horizon, low, smoothstep( 0.0, blend, e ) );
    else c = mix( low, zenith, pow( clamp( ( s - sb ) / ( 1.0 - sb ), 0.0, 1.0 ), 0.5 ) );
  }
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** The sky dome; `below` replaces what shows under the horizon (the export's is the horizon's colour, for the fog). */
export function skyDome(atmosphere: Atmosphere, below?: Color) {
  const [h, l, z] = atmosphere.sky.stops
  const material = new ShaderMaterial({
    uniforms: {
      horizon: { value: linear(h.colour) },
      low: { value: linear(l.colour) },
      zenith: { value: linear(z.colour) },
      below: { value: below ?? linear(atmosphere.sky.below_horizon) },
      blend: { value: l.elevation_deg },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: BackSide,
    depthWrite: false,
    fog: false,
  })
  const dome = new Mesh(new SphereGeometry(100, 32, 16), material)
  dome.name = 'Sky'
  dome.frustumCulled = false
  dome.renderOrder = -1000
  return dome
}

/**
 * The sky dome as a prefiltered environment map (for reflections only: the hemisphere light does the rest). With
 * `ground`, the lower half is the island's own radiance (the hemisphere's ground irradiance over π) instead of the
 * horizon's haze: the map non-metals take (see `setUpObjects`), so a wall is not lit from below by a bright sky.
 */
export function skyEnvironment(gl: WebGLRenderer, atmosphere: Atmosphere, ground = false): Texture {
  const scene = new Scene()
  const a = atmosphere.ambient
  const dome = skyDome(atmosphere, ground ? linear(a.ground).multiplyScalar(a.intensity / Math.PI) : undefined)
  // No tone mapping inside the map: it is applied when the reflecting surface is drawn.
  ;(dome.material as ShaderMaterial).toneMapped = false
  scene.add(dome)
  const pmrem = new PMREMGenerator(gl)
  const target = pmrem.fromScene(scene, 0, 0.1, 1000)
  pmrem.dispose()
  dome.geometry.dispose()
  ;(dome.material as Material).dispose()
  return target.texture
}

/** Materials of objects.glb whose colour lies on another surface (lines, paint): drawn over it, never under. */
const OVERLAYS = /^WB_(line_|yk_paint|town_yellow|stud)/
/** Ground-hugging materials: they take shadows but cast none worth drawing. */
const FLAT = /^WB_(asphalt|concrete|dirt|forest_mud|gravel|kerb|line_|mt_arrester|pavement|potholes_(floor|lane|patch|shoulder|edge)|rock_garden_(dirt|rut|shoulder)|yk_paint|yk_slab|town_yellow|water|stud)/

/** Share of the sky map non-metal objects take (see setUpObjects): 1 would count the sky's light twice. */
export const BOUNCE = 0.35

/**
 * Sets up objects.glb (roads, zones, the sea) once it is loaded. `sky` is the sky map for metal and water,
 * `bounce` the one with the ground below the horizon, for everything else.
 */
export function setUpObjects(root: Object3D, sky: Texture | null, anisotropy: number, bounce: Texture | null = sky) {
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as MeshStandardMaterial
    mesh.receiveShadow = true
    mesh.castShadow = !FLAT.test(material.name)
    for (const map of [material.map, material.normalMap, material.roughnessMap]) if (map) map.anisotropy = anisotropy
    if (OVERLAYS.test(material.name)) {
      material.polygonOffset = true
      material.polygonOffsetFactor = -2
      material.polygonOffsetUnits = -2
    }
    // Metal (barriers, posts, railings) shows what it reflects: without the sky it would be black.
    if (material.metalness > 0.3) material.envMap = sky
    else if (bounce) {
      // Everything else (roads, pavements, walls, facades) takes the sky map at `BOUNCE`: its glancing reflection of
      // the sky (a rough dielectric's 4 % rising towards grazing, missing without a map), and light bounced back
      // from the sunlit surroundings, which the hemisphere light leaves out. In a town street in shade both are most
      // of what lights the road (the facade across is sunlit); the terrain and the grass are not touched.
      material.envMap = bounce
      material.envMapIntensity = BOUNCE
    }
    if (material.name === 'WB_water') {
      mesh.receiveShadow = false
      material.envMap = sky
      material.envMapIntensity = 1
      material.color = new Color().setRGB(0.02, 0.09, 0.12)
    }
  })
}

type V3 = [number, number, number]
/** GLSL mat3 (columns) times a vector. */
const mul = (m: V3[], v: V3): V3 => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]) as V3
const SRGB_TO_2020: V3[] = [[0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.088], [0.0433, 0.0113, 0.8956]]
const REC2020_TO_SRGB: V3[] = [[1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187]]
const INSET: V3[] = [[0.856627153315983, 0.137318972929847, 0.11189821299995], [0.0951212405381588, 0.761241990602591, 0.0767994186031903], [0.0482516061458583, 0.101439036467562, 0.811302368396859]]
const OUTSET: V3[] = [[1.1271005818144368, -0.1413297634984383, -0.14132976349843826], [-0.11060664309660323, 1.157823702216272, -0.11060664309660294], [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405]]

/**
 * three.js's AgX tone mapping (tonemapping_pars_fragment), on the CPU. three mixes fog into a pixel after tone
 * mapping, so a fully fogged hill would show the fog colour as is, while the sky at the horizon (and Blender's
 * fogged land) shows it tone mapped: the fog colour is set to its tone-mapped value so they meet without a seam.
 */
export function agx(c: V3, exposure = 1): V3 {
  const min = -12.47393
  const max = 4.026069
  let v = mul(INSET, mul(SRGB_TO_2020, c.map((x) => x * exposure) as V3))
  v = v.map((x) => {
    const t = Math.min(1, Math.max(0, (Math.log2(Math.max(x, 1e-10)) - min) / (max - min)))
    const t2 = t * t
    const t4 = t2 * t2
    return 15.5 * t4 * t2 - 40.14 * t4 * t + 31.96 * t4 - 6.868 * t2 * t + 0.4298 * t2 + 0.1191 * t - 0.00232
  }) as V3
  v = mul(OUTSET, v).map((x) => Math.pow(Math.max(0, x), 2.2)) as V3
  return mul(REC2020_TO_SRGB, v).map((x) => Math.min(1, Math.max(0, x))) as V3
}
