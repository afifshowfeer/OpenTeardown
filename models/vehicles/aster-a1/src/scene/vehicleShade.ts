import { Material, ShaderChunk, type IUniform, type MeshStandardMaterial } from 'three'
import { replace } from './shaderPatch.ts'
import { HILL_SUN } from './worldHills.ts'

/**
 * The vehicle in the shade. It takes no shadow from the sun's map, which has its own thinned copy in it, so it stood in full sun under
 * trees and behind houses. Its materials look into the map of the land's shadows instead, which has no vehicle in it (worldShadow.ts),
 * and at the hills' shade (worldHills.ts).
 */

const SUN = 'getDirectionalLightInfo( directionalLight, directLight );'

/** `soft`: the shade's edge from several places in the map, as on the ground; otherwise (phones) from one. */
function shadeIn(shader: { uniforms: Record<string, IUniform>; vertexShader: string; fragmentShader: string }, uniforms: Record<string, IUniform>, soft: boolean) {
  Object.assign(shader.uniforms, uniforms)
  shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>${HILL_SUN}
varying vec3 vLandShadow;
uniform mat4 landShadowAt;
uniform mat4 toIsland;`), '#include <project_vertex>', `#include <project_vertex>
{
  vec4 p = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  p = batchingMatrix * p;
#endif
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  p = modelMatrix * p;
  vLandShadow = ( landShadowAt * p ).xyz;
  vHill = hillSun( ( toIsland * p ).xyz );
}`)
  const f = replace(shader.fragmentShader, '#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>
varying float vHill;
varying vec3 vLandShadow;
uniform vec2 landShadowSize;
// How much of the sun gets past the land and what stands on it.
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
uniform sampler2DShadow landShadow;
float landSun() {
  if ( vHill <= 0.0 || landShadowSize.x < 1.0 ) return vHill;
  return vHill * ${soft ? 'getShadow( landShadow, landShadowSize, 1.0, 0.0, 2.0, vec4( vLandShadow, 1.0 ) )' : 'texture( landShadow, vLandShadow )'};
}
#else
float landSun() { return vHill; }
#endif`)
  shader.fragmentShader = replace(f, '#include <lights_fragment_begin>',
    replace(ShaderChunk.lights_fragment_begin, SUN, `${SUN}\n\t\tdirectLight.color *= landSun();`))
}

type Compile = MeshStandardMaterial['onBeforeCompile']

/** Puts a vehicle's materials in the shade, one by one; each call returns what takes that one out again. */
export function vehicleShade(uniforms: Record<string, IUniform>, soft: boolean) {
  // One patch for all materials that have the same one of their own, or none: they go on sharing a shader, and a batch (core's batches.ts).
  const patches = new Map<Compile, Compile>()
  return (material: MeshStandardMaterial) => {
    const compile = material.onBeforeCompile, own = Object.hasOwn(material, 'onBeforeCompile')
    // three's own reads the patch below, once it is in: a copy of a material may carry it as one of its own (core's samples.ts).
    const { customProgramCacheKey: key } = material, ownKey = key === Material.prototype.customProgramCacheKey ? null : key
    let patch = patches.get(compile)
    if (!patch) {
      patches.set(compile, (patch = function (this: MeshStandardMaterial, shader, gl) {
        compile.call(this, shader, gl)
        shadeIn(shader, uniforms, soft)
      }))
    }
    material.onBeforeCompile = patch
    // three's own key is the text of the patch, which is now this one's for all.
    material.customProgramCacheKey = () => `${ownKey ? ownKey.call(material) : compile.toString()} in the shade`
    return () => {
      // Another may have put its own in since (a screen in the cab): it puts back what it found.
      if (material.onBeforeCompile !== patch) return
      if (own) material.onBeforeCompile = compile
      else delete (material as Partial<MeshStandardMaterial>).onBeforeCompile
      if (ownKey) material.customProgramCacheKey = ownKey
      else delete (material as Partial<MeshStandardMaterial>).customProgramCacheKey
    }
  }
}
