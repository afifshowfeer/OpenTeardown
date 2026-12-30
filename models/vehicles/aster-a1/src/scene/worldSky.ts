import {
  BackSide,
  Color,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
  Vector3,
  type Euler,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import { linear, worldUrl, type Atmosphere } from './worldData.ts'
import { haze } from './worldAir.ts'
import type { IslandMap } from './worldIsland.ts'
import { replace } from './shaderPatch.ts'
import { facadeMaterial, floorShift } from './worldFacade.ts'

/**
 * The sky and how the static world's materials are set up. The sky is a photograph (world/wb/sky.py) on a dome, with
 * the sun's disc drawn over it and, until the picture has loaded, a gradient by height; the same dome baked to
 * environment maps is what the sea, metal, paint and walls mirror. Then objects.glb's materials: markings drawn over
 * the road, shadows, the sea.
 */

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  // On the far plane, whatever the dome's size.
  gl_Position = p.xyww;
}`

const skyFragment = (a: Atmosphere) => `
uniform vec3 horizon, low, zenith, ground, sun;
uniform float blend, shown, disc, trees, night, dip;
uniform sampler2D picture;
varying vec3 vDir;
void main() {
  vec3 dir = normalize( vDir );
  float s = dir.y;
  float toSun = dot( dir.xz, sun.xz ) / max( length( dir.xz ) * length( sun.xz ), 1e-4 );
  // Under the horizon the haze goes on, as the fog does over the sea.
  vec3 c = ground.r < 0.0 ? ${haze(a.fog)} : ground;
  // Height over the horizon, which from up high lies below level by \`dip\` degrees: the sky reaches down to it.
  float e = degrees( asin( clamp( s, -1.0, 1.0 ) ) ) + dip;
  if ( e > 0.0 ) {
    float sb = sin( radians( blend ) );
    if ( e < blend ) c = mix( horizon, low, smoothstep( 0.0, blend, e ) );
    else c = mix( low, zenith, pow( clamp( ( sin( radians( min( e, 90.0 ) ) ) - sb ) / ( 1.0 - sb ), 0.0, 1.0 ), 0.5 ) );
    if ( shown > 0.0 ) {
      // Bearing across (0 = north, -z; clockwise), height up; no mip levels, so the seam does not show.
      vec2 at = vec2( atan( dir.x, -dir.z ) / 6.28318531, min( e, 90.0 ) / 90.0 );
      c = mix( c, ${a.sky.range.toFixed(3)} * pow( texture2D( picture, at ).rgb, vec3( ${a.sky.gamma.toFixed(3)} ) ), shown );
    }
    if ( night > 0.0 ) {
      // The day's sky is brighter beside its land than a night's. Stars where it is clear, fewer and fainter low down.
      float clear = smoothstep( 0.1, 0.45, ( c.b - c.r ) / max( c.b, 1e-3 ) );
      c *= mix( 1.0, mix( 0.5, 0.34, clear ), night );
      vec3 p = dir * 190.0, cell = floor( p );
      vec3 q = fract( cell * vec3( 0.1031, 0.1030, 0.0973 ) );
      q += dot( q, q.yxz + 33.33 );
      vec3 any = fract( ( q.xxy + q.yxx ) * q.zyx );
      float big = any.x * any.x * any.x;
      float star = ( 1.0 - smoothstep( 0.0, 0.2 + 0.16 * big, length( p - cell - 0.25 - 0.5 * any ) ) ) * step( 0.86, fract( any.y * 17.3 + any.z ) );
      c += night * clear * star * ( 0.25 + 5.0 * big * big ) * smoothstep( 4.0, 22.0, e ) * vec3( 0.86, 0.94, 1.1 );
    }
    float d = 1.0 - dot( dir, sun );
    c += disc * vec3( 1.0, 0.93, 0.8 ) * ( 40.0 * smoothstep( 4.4e-5, 3.2e-5, d ) + 2.5 * exp( -d * 2500.0 ) + 0.35 * exp( -d * 120.0 ) );
  }
  if ( trees > 0.0 ) {
    // A rough line of woods and hills, 2 to 7 degrees high.
    float b = atan( dir.x, -dir.z );
    float top = 0.075 + 0.025 * sin( b * 3.0 + 1.0 ) + 0.012 * sin( b * 11.0 ) + 0.006 * sin( b * 29.0 );
    c = mix( c, ground * vec3( 0.28, 0.36, 0.3 ), smoothstep( top, top - 0.012, s ) * smoothstep( -0.05, -0.01, s ) );
  }
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Half a step of noise: an 8-bit picture of a clear sky would show bands.
  gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 160.0 * disc;
}`

/**
 * Adds Blender's AgX look (contrast in AgX's log space) to three's AgX, which has only the base curve, so the island
 * looks the same in both. Returns what puts three's own back.
 */
export function useLook({ contrast, pivot }: Atmosphere['tone_mapping']['look']) {
  const own = ShaderChunk.tonemapping_pars_fragment
  ShaderChunk.tonemapping_pars_fragment = replace(own, 'color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );',
    `color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
color = ( color - ${pivot.toFixed(4)} ) * ${contrast.toFixed(4)} + ${pivot.toFixed(4)};`)
  return () => void (ShaderChunk.tonemapping_pars_fragment = own)
}

/** Loads the sky's picture. */
export async function skyPicture(atmosphere: Atmosphere, half: boolean): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(worldUrl(half ? atmosphere.sky.half : atmosphere.sky.file))
  t.colorSpace = NoColorSpace
  t.generateMipmaps = false
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = RepeatWrapping
  t.needsUpdate = true
  return t
}

/**
 * The sky dome, its axes the island's (turn it with the island). `ground` replaces the haze under the horizon;
 * `disc` draws the sun itself; `trees` a dark line of woods along the horizon.
 */
export function skyDome(atmosphere: Atmosphere, picture: Texture | null, { ground, disc = true, trees = false }: { ground?: Color; disc?: boolean; trees?: boolean } = {}) {
  const [h, l, z] = atmosphere.sky.stops
  const material = new ShaderMaterial({
    uniforms: {
      horizon: { value: linear(h.colour) },
      low: { value: linear(l.colour) },
      zenith: { value: linear(z.colour) },
      ground: { value: ground ?? new Color().setRGB(-1, 0, 0) },
      blend: { value: l.elevation_deg },
      sun: { value: new Vector3(...atmosphere.sun.direction_gltf).normalize() },
      disc: { value: disc ? 1 : 0 },
      trees: { value: trees ? 1 : 0 },
      night: { value: 0 },
      dip: { value: 0 },
      picture: { value: picture },
      shown: { value: picture ? 1 : 0 },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: skyFragment(atmosphere),
    side: BackSide,
    depthWrite: false,
    fog: false,
  })
  const dome = new Mesh(new SphereGeometry(100, 32, 16), material)
  dome.name = 'Sky'
  dome.frustumCulled = false
  // Last of the solid things (perf revamp phase 7): on the far plane, it fills only the pixels nothing has covered, and a
  // phone's chip shades no sky under the land. What blends over it (the sea, glare, dust) is drawn after the solid things.
  dome.renderOrder = 1000
  return dome
}

/** The Earth's radius, m: how far the horizon sinks below level for an eye `height` m above the sea. */
const EARTH = 6_371_000
export const horizonDip = (height: number) => (Math.acos(EARTH / (EARTH + Math.max(0, height))) * 180) / Math.PI

/**
 * The sea is drawn this far round the middle, m, and the camera sees as far (views.ts `far`): from the summit the air has
 * hidden it all by 8 to 10 km (worldAir.ts `hidden`), so it melts into the haze under the sky. objects.glb's sea is 8 km
 * across; at that size, and with the camera's 2.5 km reach, it ended in a line 4 degrees below the sky.
 */
export const SEA_REACH = 20_000

/** Puts the picture on a dome that was made without it. */
export function showSky(dome: Mesh, picture: Texture) {
  const { uniforms } = dome.material as ShaderMaterial
  uniforms.picture.value = picture
  uniforms.shown.value = 1
}

/**
 * The sky dome as a prefiltered environment map, without the sun's disc (the sun lamp gives its highlight). With
 * `ground`, the lower half is the island's own radiance (the hemisphere's ground irradiance over π) instead of the
 * horizon's haze: the map everything but the sea takes (see `setUpObjects`), so a wall is not lit from below by a
 * bright sky. With `trees` too, the car's own: its sides mirror what stands along the horizon, and without a dark line
 * there between sky and ground the paint looks flat. Given back as the target it was drawn into: only that can be freed.
 */
export function skyEnvironment(gl: WebGLRenderer, atmosphere: Atmosphere, picture: Texture | null, ground = false, trees = false): WebGLRenderTarget {
  const scene = new Scene()
  const a = atmosphere.ambient
  const dome = skyDome(atmosphere, picture, {
    disc: false, trees, ground: ground ? linear(a.ground).multiplyScalar(a.intensity / Math.PI) : undefined,
  })
  // No tone mapping inside the map: it is applied when the reflecting surface is drawn.
  ;(dome.material as ShaderMaterial).toneMapped = false
  scene.add(dome)
  const pmrem = new PMREMGenerator(gl)
  const target = pmrem.fromScene(scene, 0, 0.1, 1000)
  pmrem.dispose()
  dome.geometry.dispose()
  ;(dome.material as Material).dispose()
  return target
}

/** Materials of objects.glb whose colour lies on another surface (lines, paint): drawn over it, never under. */
const OVERLAYS = /^WB_(line_|yk_paint|town_yellow|stud)/
/** Ground-hugging materials: they take shadows but cast none worth drawing. */
const FLAT = /^WB_(concrete|kerb|line_|pavement|yk_paint|yk_slab|town_yellow|water|stud)/

/** The merged plain colours: colour in COLOR_0, roughness and metalness in _SURF (world/wb/bake.py). */
const PLAIN = /^WB_plain/
/** The town's walls, drawn by worldFacade.ts. */
const FACADES = /^WB_town_facade/

/** Reads a material's roughness and metalness from the mesh's `_surf` attribute. */
function vertexSurface(material: MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>',
      '#include <common>\nattribute vec2 _surf;\nvarying vec2 vSurf;'),
    '#include <begin_vertex>', '#include <begin_vertex>\nvSurf = _surf;')
    let f = replace(shader.fragmentShader, '#include <common>', '#include <common>\nvarying vec2 vSurf;')
    f = replace(f, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurf.x;')
    f = replace(f, '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurf.y;')
    shader.fragmentShader = f
  }
  material.customProgramCacheKey = () => 'world-plain'
}

/** Share of the sky map non-metal objects take (see setUpObjects): 1 would count the sky's light twice. */
export const BOUNCE = 0.35

/**
 * Sets up objects.glb (roads, zones, the sea) once it is loaded. `env` is the sky map, `turn` its rotation (shared: it
 * follows the island), `sea` the sea's material, `pieces` and `rough` the ground's, for what lies on the land (worldGround.ts).
 */
export function setUpObjects(root: Object3D, env: Texture, turn: Euler, island: IslandMap, sea: Material, pieces: MeshStandardMaterial, rough: MeshStandardMaterial) {
  for (const m of [pieces, rough]) Object.assign(m, { envMap: env, envMapRotation: turn, envMapIntensity: BOUNCE })
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    let material = mesh.material as MeshStandardMaterial
    if (FACADES.test(material.name)) {
      // One material for every tile's walls of a colour, but each tile's UVs were shifted on their own.
      const shift = floorShift(mesh.geometry.getAttribute('uv'))
      if (material.userData.floorShift !== undefined && material.userData.floorShift !== shift) mesh.material = material = material.clone()
      material.userData.floorShift = shift
      facadeMaterial(material, shift)
    }
    if (material.name === 'WB_water') {
      growSea(mesh)
      mesh.material = sea
      mesh.receiveShadow = false
      material.dispose()
      return
    }
    mesh.receiveShadow = true
    if (material.name.startsWith('WB_ground')) {
      mesh.castShadow = material.name === 'WB_ground_standing'
      mesh.material = material.name === 'WB_ground' ? pieces : rough
      material.dispose()
      return
    }
    mesh.castShadow = !FLAT.test(material.name)
    if (PLAIN.test(material.name)) vertexSurface(material)
    if (OVERLAYS.test(material.name)) {
      material.polygonOffset = true
      material.polygonOffsetFactor = -2
      material.polygonOffsetUnits = -2
    }
    // Far from the car, what lies on the ground takes the baked shadows (walls would read the ground they stand on).
    if (FLAT.test(material.name)) {
      material.onBeforeCompile = (shader) => island.shade(shader)
      material.customProgramCacheKey = () => 'world-flat'
    }
    material.envMap = env
    material.envMapRotation = turn
    // Metal (barriers, posts, railings) shows what it reflects: without the sky it would be black.
    if (material.metalness <= 0.3) {
      // Everything else (roads, pavements, walls, facades) takes the sky map at `BOUNCE`: its glancing reflection of
      // the sky (a rough dielectric's 4 % rising towards grazing, missing without a map), and light bounced back
      // from the sunlit surroundings, which the hemisphere light leaves out. In a town street in shade both are most
      // of what lights the road (the facade across is sunlit); the terrain and the grass are not touched.
      material.envMapIntensity = BOUNCE
    }
  })
}

/** Moves the sea's outer corners out to SEA_REACH (a flat quad of a few vertices; inner ones, if any, stay). */
function growSea(mesh: Mesh) {
  const p = mesh.geometry.getAttribute('position')
  let most = 0
  for (let i = 0; i < p.count; i++) most = Math.max(most, Math.abs(p.getX(i)), Math.abs(p.getZ(i)))
  if (most >= SEA_REACH) return
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) === most) p.setX(i, Math.sign(p.getX(i)) * SEA_REACH)
    if (Math.abs(p.getZ(i)) === most) p.setZ(i, Math.sign(p.getZ(i)) * SEA_REACH)
  }
  p.needsUpdate = true
  mesh.geometry.computeBoundingBox()
  mesh.geometry.computeBoundingSphere()
}
