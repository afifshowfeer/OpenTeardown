import {
  LinearFilter, LinearMipmapLinearFilter, NoColorSpace, ShaderChunk, TextureLoader, Vector3, Vector4, type IUniform, type Texture,
} from 'three'
import { worldUrl, type WorldManifest } from './worldData.ts'
import { replace } from './shaderPatch.ts'
import { beamLight } from './headlampBeam.ts'
import { HILL_SUN, hillMap, type LandHeights } from './worldHills.ts'
import type { ShadowBox } from './worldScatter.ts'

/**
 * The island map (world/wb/island_map.py): one picture of the whole island, read by position. Its red is the sun as
 * the ground sees it, with the shadows of hills, trees and buildings baked in: the sun never moves, so past the live
 * shadow box round the car every tree still stands on its shadow, for one texture read. Inside the box the hills' shade comes
 * from a map of its own (worldHills.ts), and what stands on the land casts live. Under the sea its green is
 * the depth (worldSea.ts), on land how much grass grows. Its blue and alpha, and two more maps read the same way
 * (`groundMap`, `coverMap`), are for the ground (worldGround.ts) and the grass (worldGrass.ts).
 */

interface Shader { uniforms: Record<string, IUniform>; vertexShader: string; fragmentShader: string }

/** Where the picture's points are: build (x, y) is at ((x + a) / w, (b − y) / h). Rows run from the north. */
export function islandPlace(at: Pick<WorldManifest['island_map'], 'origin' | 'size'>, half: boolean) {
  // Points covered from edge to edge of the picture: the half-size one drops an odd last point.
  const [w, h] = half ? at.size.map((n) => Math.floor(n / 2) * 2) : at.size
  return { a: 0.5 - at.origin[0], b: at.origin[1] + at.size[1] - 0.5, w, h }
}

export class IslandMap {
  readonly uniforms: Record<string, IUniform>
  private readonly maps: Texture[]
  private readonly box = new Vector4()
  private readonly across = new Vector3()
  private readonly along = new Vector3()

  private constructor(map: Texture, ground: Texture, cover: Texture, at: WorldManifest['island_map'], half: boolean, land: LandHeights, sun: readonly number[]) {
    const { a, b, w, h } = islandPlace(at, half)
    const hills = hillMap(land, sun)
    this.maps = [map, ground, cover, hills.texture]
    this.uniforms = {
      islandMap: { value: map },
      groundMap: { value: ground },
      coverMap: { value: cover },
      islandPlace: { value: new Vector4(a, b, 1 / w, 1 / h) },
      islandBox: { value: this.box },
      islandAcross: { value: this.across },
      islandAlong: { value: this.along },
      hillMap: { value: hills.texture },
      hillPlace: { value: new Vector4(...hills.place) },
    }
  }

  /** `heights`: the land's; `sun`: the way to it, build axes. */
  static async load(manifest: Pick<WorldManifest, 'island_map' | 'cover_map'>, half: boolean, heights: Promise<LandHeights>, sun: readonly number[]) {
    const at = manifest.island_map
    const files = [...(half ? [at.half, at.ground_half] : [at.file, at.ground]), manifest.cover_map.file]
    const [map, ground, cover] = await Promise.all(files.map(async (file) => {
      const t = await new TextureLoader().loadAsync(worldUrl(file))
      t.flipY = false
      t.colorSpace = NoColorSpace
      t.minFilter = LinearMipmapLinearFilter
      t.magFilter = LinearFilter
      t.needsUpdate = true
      return t
    }))
    return new IslandMap(map, ground, cover, at, half, await heights, sun)
  }

  /** Where the live shadows are drawn: past it the baked ones take over. */
  update(b: ShadowBox) {
    this.box.set(b.x, b.y, b.z, 1 / b.half)
    this.across.fromArray(b.e1)
    this.along.fromArray(b.e2)
  }

  /**
   * Puts the baked shadows on a material, and `vIsland` (the place, glTF axes) and `islandAt(vIsland)` (the map there)
   * in its fragment shader. `byInstance` takes each plant's own place for the whole of it.
   */
  shade(shader: Shader, byInstance = false) {
    Object.assign(shader.uniforms, this.uniforms)
    shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>\nvarying vec3 vIsland;${HILL_SUN}`),
      '#include <project_vertex>', `#include <project_vertex>
{
  vec4 p = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  p = batchingMatrix * p;
#endif
#ifdef USE_INSTANCING
  p = ${byInstance ? 'instanceMatrix[3]' : 'instanceMatrix * p'};
#endif
  vIsland = p.xyz;
  vHill = hillSun( vIsland );
}`)
    const f = replace(shader.fragmentShader, '#include <common>', `#include <common>
varying vec3 vIsland;
varying float vHill;
uniform sampler2D islandMap;
uniform vec4 islandPlace;
uniform vec4 islandBox;
uniform vec3 islandAcross;
uniform vec3 islandAlong;
vec2 islandUv(vec3 p) { return vec2(p.x + islandPlace.x, p.z + islandPlace.y) * islandPlace.zw; }
vec4 islandAt(vec3 p) { return texture2D(islandMap, islandUv(p)); }
// The sun at p: the hills' shade, and past the live shadows all the baked ones, coming in over the last metres.
float islandSun(vec3 p) {
  vec3 d = (vec3(p.x, -p.z, p.y) - islandBox.xyz) * islandBox.w;
  float past = max(abs(dot(d, islandAcross)), abs(dot(d, islandAlong)));
  return mix(vHill, islandAt(p).r, smoothstep(0.8, 0.97, past));
}`)
    shader.fragmentShader = replace(f, '#include <lights_fragment_begin>', SUNLIT)
  }

  dispose() {
    for (const m of this.maps) m.dispose()
  }
}

/** three's light loop with the headlamps' beam, and with the sun dimmed by `islandSun`. */
const SUNLIT = replace(beamLight(ShaderChunk.lights_fragment_begin), 'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= islandSun( vIsland );')
