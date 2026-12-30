import { InstancedBufferAttribute, MeshStandardMaterial, PlaneGeometry, Vector3, type IUniform, type Texture } from 'three'
import { replace } from './shaderPatch.ts'

/**
 * Trees and bushes past their middle distance: one upright rectangle each, turned to the camera and textured with
 * pictures of the near version taken from eight directions and two heights (world/wb/impostor.py makes them). The two
 * nearest directions are blended; the height is picked per pixel through the same 4x4 dither as the fades. A second
 * picture holds the normals, so the sun and sky light them like any tree.
 *
 * The kinds whose pictures are the same size share one draw call (perf revamp phase 7): their pictures are the layers of one
 * texture array, and each placement says which layer is its own (`instanceKind`), and so which kind's size it has.
 */

/** Where a kind's pictures are and how they were taken (scatter.json, far.impostor). */
export interface ImpostorSpec {
  /** Directions round the tree, and degrees above the horizon of each row. */
  views: number
  rows_deg: [number, number]
  /** The pictures' half width and half height and the height of their middle, m at scale 1. */
  half_width: number
  half_height: number
  middle: number
  /** The height of one picture, texels: kinds with pictures of the same size can share a draw. */
  pixels?: number
  map: string
  normal: string
}

const glsl = (x: number) => x.toFixed(5)

/** The rectangle (corners at ±1; the shader places it), with room for `count` placements' fades and kinds. */
export function impostorGeometry(count: number) {
  const geometry = new PlaneGeometry(2, 2)
  geometry.setAttribute('instanceFade', new InstancedBufferAttribute(new Float32Array(count).fill(1), 1))
  geometry.setAttribute('instanceKind', new InstancedBufferAttribute(new Float32Array(count), 1))
  return geometry
}

/** The views and rows are the same for every kind that shares a draw; the sizes are each kind's own. */
export function sameViews(specs: Pick<ImpostorSpec, 'views' | 'rows_deg'>[]) {
  return specs.every((s) => s.views === specs[0].views && s.rows_deg[0] === specs[0].rows_deg[0] && s.rows_deg[1] === specs[0].rows_deg[1])
}

/**
 * Which pictures show a tree seen along (x, z) (glTF axes, from the tree to the camera, the tree's own frame): the
 * first of the two directions and how much of the next to mix in. The shader's arithmetic, for the tests.
 */
export function impostorViews(x: number, z: number, views: number): [number, number] {
  const turn = Math.atan2(-z, x) / (2 * Math.PI)
  const at = (turn - Math.floor(turn)) * views
  const k = Math.floor(at) % views
  const t = Math.min(1, Math.max(0, (at - Math.floor(at) - 0.2) / 0.6))
  return [k, t * t * (3 - 2 * t)]
}

/**
 * The material for the kinds of `specs` (same views, same picture size), whose pictures are the layers of `maps` and `normals`
 * in that order; `patch` adds what every scatter material has (the fade and its dither, the hills' shade).
 */
export function impostorMaterial(
  specs: ImpostorSpec[], maps: IUniform<Texture>, normals: IUniform<Texture>,
  patch: (shader: { uniforms: Record<string, IUniform>; vertexShader: string; fragmentShader: string }) => void, soft = true,
) {
  if (!sameViews(specs)) throw new Error('kinds drawn together must share their views')
  const spec = specs[0]
  const material = new MeshStandardMaterial({ alphaTest: 0.5, roughness: 0.9, metalness: 0 })
  material.alphaToCoverage = soft
  const [low, high] = spec.rows_deg.map((d) => Math.cos((d * Math.PI) / 180))
  // Each kind's half width, half height and middle, m at scale 1.
  const shapes = specs.map((s) => new Vector3(s.half_width, s.half_height, s.middle))
  material.onBeforeCompile = (shader) => {
    shader.uniforms.impostorMap = maps
    shader.uniforms.impostorNormals = normals
    shader.uniforms.impostorShape = { value: shapes }
    patch(shader)
    let v = replace(shader.vertexShader, '#include <common>', `#include <common>
attribute float instanceKind;
uniform vec3 impostorShape[${specs.length}];
varying vec2 vAt;
flat varying vec3 vView;
flat varying vec2 vTurn;
flat varying float vLayer;`)
    // The camera in the tree's own frame gives the direction and the height it is seen from.
    v = replace(v, '#include <begin_vertex>', `vec3 shape = impostorShape[int(instanceKind + 0.5)];
vLayer = instanceKind;
vec3 eye = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.0)).xyz - vec3(0.0, shape.z, 0.0);
float away = max(length(eye.xz), 1e-3);
vec2 to = eye.xz / away;
float turn = fract(atan(-to.y, to.x) / 6.28318531) * ${glsl(spec.views)};
vView = vec3(floor(turn), smoothstep(0.2, 0.8, fract(turn)), smoothstep(0.18, 0.5, atan(eye.y, away)));
vTurn = normalize(instanceMatrix[0].xz);
vAt = vec2(position.x, position.y / ${glsl(high)});
vec3 transformed = vec3(to.y * vAt.x * shape.x, shape.z + vAt.y * shape.y, -to.x * vAt.x * shape.x);
vFade = instanceFade;`)
    // Its depth is its nearest leaves', not its trunk's: the slope in front of a tree does not cut its crown.
    v = replace(v, '#include <project_vertex>', `#include <project_vertex>
{
  float forward = min(length(instanceMatrix[1].xyz) * shape.x * 0.7, 0.5 * length(mvPosition.xyz));
  vec4 nearer = projectionMatrix * vec4(mvPosition.xyz - normalize(mvPosition.xyz) * forward, 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}`)
    shader.vertexShader = v

    let f = replace(shader.fragmentShader, '#include <map_pars_fragment>', `#include <map_pars_fragment>
uniform sampler2DArray impostorMap;
uniform sampler2DArray impostorNormals;
uniform mat3 normalMatrix;
varying vec2 vAt;
flat varying vec3 vView;
flat varying vec2 vTurn;
flat varying float vLayer;`)
    f = replace(f, '#include <map_fragment>', `float row = bayer4(gl_FragCoord.xy + 1.0) < vView.z ? 1.0 : 0.0;
float tall = vAt.y * (row > 0.5 ? ${glsl(high)} : ${glsl(low)});
if (abs(tall) > 1.0) discard;
vec2 size = vec2(0.5 / ${glsl(spec.views)}, -0.25);
vec2 uvA = vec2((vView.x + 0.5) / ${glsl(spec.views)}, 0.25 + 0.5 * row) + vec2(vAt.x, tall) * size;
vec2 uvB = uvA + vec2(vView.x > ${glsl(spec.views - 1.5)} ? ${glsl((1 - spec.views) / spec.views)} : ${glsl(1 / spec.views)}, 0.0);
// The steps are taken from the rectangle itself (across a change of picture they would jump), and a little short: a
// finer mip level, so a crown keeps its ragged edge and its clumps.
vec2 gx = dFdx(vAt) * size * 0.55, gy = dFdy(vAt) * size * 0.55;
vec4 a = textureGrad(impostorMap, vec3(uvA, vLayer), gx, gy), b = textureGrad(impostorMap, vec3(uvB, vLayer), gx, gy);
float wa = (1.0 - vView.y) * a.a, wb = vView.y * b.a;
vec2 texels = vec2(textureSize(impostorMap, 0).xy);
float mip = max(0.0, 0.5 * log2(max(dot(gx * texels, gx * texels), dot(gy * texels, gy * texels))));
diffuseColor.rgb *= (a.rgb * wa + b.rgb * wb) / max(wa + wb, 1e-4);
diffuseColor.a = (wa + wb) * (1.0 + 0.12 * mip);`)
    f = replace(f, '#include <normal_fragment_begin>', `vec3 leaf = (textureGrad(impostorNormals, vec3(uvA, vLayer), gx, gy).xyz * wa + textureGrad(impostorNormals, vec3(uvB, vLayer), gx, gy).xyz * wb) / max(wa + wb, 1e-4) * 2.0 - 1.0;
vec3 normal = normalize(normalMatrix * vec3(vTurn.x * leaf.x - vTurn.y * leaf.z, leaf.y, vTurn.y * leaf.x + vTurn.x * leaf.z));
vec3 nonPerturbedNormal = normal;`)
    shader.fragmentShader = f
  }
  const key = `impostor-${JSON.stringify([spec.views, spec.rows_deg, specs.length])}`
  material.customProgramCacheKey = () => key
  return material
}
