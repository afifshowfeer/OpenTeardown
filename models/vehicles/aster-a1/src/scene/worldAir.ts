import { FogExp2, ShaderChunk } from 'three'
import type { Atmosphere } from './worldData.ts'
import { replace } from './shaderPatch.ts'

/**
 * The air between the camera and what it sees (atmosphere.json `fog`). It thins with height, so the far side of the
 * island shows from the summit while the sea's horizon melts away from the beach, and it glows towards the sun. The
 * same rule colours the sky's lowest degrees (world/wb/sky.py), so land and sea meet the sky without a seam.
 *
 * three's own fog has one colour and no heights, and is mixed in after tone mapping. `useAir` rewrites its shader
 * chunks once, for every material drawn with fog, until the island closes; nothing else in the app has fog.
 */

const CHUNKS = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment', 'opaque_fragment'] as const
const glsl = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x))
const vec3 = (c: readonly number[]) => `vec3(${c.map(glsl).join(', ')})`

/** The haze's colour along a direction level with the ground (`toSun`: the cosine of the angle from the sun's bearing). */
export const haze = (fog: Atmosphere['fog']) =>
  `mix(${vec3(fog.colour)}, ${vec3(fog.colour_sunward)}, pow(clamp(toSun * 0.5 + 0.5, 0.0, 1.0), ${glsl(fog.sunward_power)}))`

/**
 * How much the air hides (0..1) of something `metres` away and `rise` m above the camera, which is `height` m above
 * the sea: the shader's arithmetic, for the tests.
 */
export function hidden(fog: Pick<Atmosphere['fog'], 'density' | 'falloff_m' | 'power'>, metres: number, rise: number, height: number) {
  const t = Math.min(8, Math.max(-8, rise / fog.falloff_m))
  const thinning = Math.exp(-Math.max(0, height) / fog.falloff_m) * (Math.abs(t) < 1e-3 ? 1 : (1 - Math.exp(-t)) / t)
  return 1 - Math.exp(-((fog.density * metres * thinning) ** fog.power))
}

/** Puts the island's air into three's fog; returns what puts three's own back. */
export function useAir(fog: Atmosphere['fog']) {
  const own = Object.fromEntries(CHUNKS.map((c) => [c, ShaderChunk[c]]))
  ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vAirRay;\n#endif'
  // From the camera to the point, in the scene's axes (the view matrix only turns and moves).
  ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvAirRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif'
  ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
varying vec3 vAirRay;
uniform vec3 fogColor; // not a colour: the sun's bearing (x, z) and the camera's height above the sea
uniform float fogDensity;
vec3 throughAir(vec3 c) {
  float metres = length(vAirRay);
  float t = clamp(vAirRay.y / ${glsl(fog.falloff_m)}, -8.0, 8.0);
  float thinning = exp(-max(fogColor.z, 0.0) / ${glsl(fog.falloff_m)}) * (abs(t) < 1e-3 ? 1.0 : (1.0 - exp(-t)) / t);
  float seen = exp(-pow(fogDensity * metres * thinning, ${glsl(fog.power)}));
  float toSun = dot(vAirRay.xz, fogColor.xy) / max(length(vAirRay.xz), 1e-3);
  return mix(${haze(fog)}, c, seen);
}
#endif`
  ShaderChunk.fog_fragment = ''
  // Before tone mapping: the haze is light like any other.
  ShaderChunk.opaque_fragment = replace(own.opaque_fragment, 'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
    `gl_FragColor = vec4( outgoingLight, diffuseColor.a );
#ifdef USE_FOG
gl_FragColor.rgb = throughAir(gl_FragColor.rgb);
#endif`)
  return () => void Object.assign(ShaderChunk, own)
}

/** The scene's fog: what `throughAir` needs each frame, carried in three's fog uniforms. */
export class Air extends FogExp2 {
  private sunX = 0
  private sunZ = 0
  private height = 0

  constructor(density: number) {
    super(0xffffff, density)
    // three asks the fog's colour for its numbers as it fills in each material's uniforms.
    this.color.getRGB = (target) => Object.assign(target, { r: this.sunX, g: this.sunZ, b: this.height })
  }

  /** The direction to the sun in the scene's axes, and the camera's height above the sea. */
  update(sun: { x: number; z: number }, height: number) {
    const l = Math.hypot(sun.x, sun.z) || 1
    this.sunX = sun.x / l
    this.sunZ = sun.z / l
    this.height = height
  }
}
