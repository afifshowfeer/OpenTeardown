import type { MeshStandardMaterial } from 'three'

/**
 * Glass that mirrors. three.js fades a see-through surface's reflections along with its colour, so clear glass (28 %
 * opaque, say) shows 28 % of what it reflects and looks like a hole. Real glass is clear and shiny at once: here the
 * reflection stays at full strength over whatever shows through.
 */
export const GLASS_FRAGMENT = /* glsl */ `
{
  float body = diffuseColor.a;
  float peak = max( totalSpecular.r, max( totalSpecular.g, totalSpecular.b ) );
  float shown = body + ( 1.0 - body ) * clamp( peak, 0.0, 1.0 );
  outgoingLight = ( ( outgoingLight - totalSpecular ) * body + totalSpecular ) / max( shown, 1e-4 );
  diffuseColor.a = shown;
}
`
const END = '#include <opaque_fragment>'

/** Makes a see-through material mirror as glass does, while `shine.value` is 1 (0: three's own way, for ghosted parts). */
export function glassy(material: MeshStandardMaterial) {
  const shine = { value: 1 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glassShine = shine
    shader.fragmentShader = `uniform float glassShine;\n${shader.fragmentShader}`.replace(END, `if ( glassShine > 0.5 ) ${GLASS_FRAGMENT}\n${END}`)
  }
  material.customProgramCacheKey = () => 'glassy'
  return shine
}
