import { Color, type MeshStandardMaterial } from 'three'

/**
 * The instruments' ink and warning symbols share one material, `Telltale` (build: cockpit.py), to keep the model within
 * its meshes: each face's first texture coordinate says what it is, 0 to 5 a symbol in the order of `TELLTALES`
 * (sim/lights.ts) and 6 the ink. This patch lets each glow by itself: what the face shows is the material's own glow times
 * `mask`, plus `add`, both per face kind. At rest the ink glows as built and the symbols are dark.
 */
export const TELLTALE_INK = 6
const KINDS = 7

export interface TelltaleUniforms {
  mask: { value: number[] }
  add: { value: Color[] }
}

/** Resets them to rest: ink as built, symbols dark. */
export function restTelltales(u: TelltaleUniforms) {
  for (let i = 0; i < KINDS; i++) {
    u.mask.value[i] = i === TELLTALE_INK ? 1 : 0
    u.add.value[i].setRGB(0, 0, 0)
  }
}

/** Patches a Telltale material once; its uniforms are kept in `userData.telltale`. */
export function patchTelltales(material: MeshStandardMaterial): TelltaleUniforms {
  const kept = material.userData.telltale as TelltaleUniforms | undefined
  if (kept) return kept
  const u: TelltaleUniforms = { mask: { value: new Array(KINDS).fill(0) }, add: { value: Array.from({ length: KINDS }, () => new Color()) } }
  restTelltales(u)
  material.userData.telltale = u
  material.onBeforeCompile = (shader) => {
    shader.uniforms.telltaleMask = u.mask
    shader.uniforms.telltaleAdd = u.add
    shader.vertexShader = `varying float vTelltale;\n${shader.vertexShader}`.replace(
      '#include <uv_vertex>', '#include <uv_vertex>\nvTelltale = uv.x;')
    shader.fragmentShader = `varying float vTelltale;\nuniform float telltaleMask[ ${KINDS} ];\nuniform vec3 telltaleAdd[ ${KINDS} ];\n${shader.fragmentShader}`.replace(
      // The symbols are dark glass when unlit: they must not take the ink's colour from the room's light.
      '#include <color_fragment>',
      `#include <color_fragment>
      if ( int( floor( vTelltale + 0.5 ) ) != ${TELLTALE_INK} ) diffuseColor.rgb = min( diffuseColor.rgb, vec3( 0.02, 0.022, 0.026 ) );`).replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        int kind = clamp( int( floor( vTelltale + 0.5 ) ), 0, ${KINDS - 1} );
        totalEmissiveRadiance = totalEmissiveRadiance * telltaleMask[ kind ] + telltaleAdd[ kind ];
      }`)
  }
  material.customProgramCacheKey = () => 'aster-telltale'
  material.needsUpdate = true
  return u
}
