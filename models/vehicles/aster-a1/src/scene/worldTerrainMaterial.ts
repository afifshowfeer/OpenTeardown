import {
  MeshStandardMaterial,
  Vector3,
} from 'three'
import type { Layer, WorldManifest } from './worldData.ts'
import type { IslandMap } from './worldIsland.ts'
import type { WorldTextures } from './worldTextures.ts'

/**
 * The ground's material (world.json terrain.shading): near the car the five Poly Haven ground textures blended by
 * the chunk's `_masks` like Blender's materials.terrain_material (grass, then forest, dirt, sand, rock in that
 * order; rock projected three ways), times the baked AO in COLOR_0.a; farther away the baked albedo in COLOR_0.rgb.
 * A MeshStandardMaterial with its colour and normal steps replaced, so light, shadows and fog stay three's own.
 *
 * `tint` multiplies a layer's colour near and far alike (1 = as exported): the place to correct a texture's colour
 * without a rebuild (see World.tsx for the values used and why).
 */

const LAYERS: Layer[] = ['grass', 'forest', 'dirt', 'sand', 'rock']

export interface TerrainLook {
  tint: Record<Layer, [number, number, number]>
  /** The textures fade into the baked colour between these distances from the camera, m. */
  fade: [number, number]
  /** Normal map strength, 0..1. */
  bump: number
}

export async function terrainMaterial(manifest: WorldManifest, look: TerrainLook, files: WorldTextures, island: IslandMap) {
  const { textures, albedo_linear: albedo } = manifest.terrain.shading
  const [grassD, grassN, forestD, forestN, dirtD, dirtN, sandD, sandN, rockD] = await Promise.all([
    files.load(textures.grass.diff, true), files.load(textures.grass.nor, false),
    files.load(textures.forest.diff, true), files.load(textures.forest.nor, false),
    files.load(textures.dirt.diff, true), files.load(textures.dirt.nor, false),
    files.load(textures.sand.diff, true), files.load(textures.sand.nor, false),
    files.load(textures.rock.diff, true),
  ])
  const uniforms = {
    tGrassD: { value: grassD },
    tGrassN: { value: grassN },
    tForestD: { value: forestD },
    tForestN: { value: forestN },
    tDirtD: { value: dirtD },
    tDirtN: { value: dirtN },
    tSandD: { value: sandD },
    tSandN: { value: sandN },
    tRockD: { value: rockD },
    // Metres to texture repeats: grass, forest, dirt, sand; and rock.
    tScale: { value: [1 / textures.grass.size_m, 1 / textures.forest.size_m, 1 / textures.dirt.size_m, 1 / textures.sand.size_m] },
    tRockScale: { value: 1 / textures.rock.size_m },
    tFade: { value: look.fade },
    tBump: { value: look.bump },
    tTint: { value: LAYERS.map((l) => new Vector3(...look.tint[l])) },
    tAlbedo: { value: LAYERS.map((l) => new Vector3(...albedo[l])) },
  }

  const material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
  material.name = 'WB_terrain_game'
  material.onBeforeCompile = (shader) => {
    island.shade(shader)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 color;
attribute vec4 _masks;
varying vec4 vTColor;
varying vec4 vTMask;
varying vec3 vTPos;
varying vec3 vTNormal;
varying vec3 vTTan;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vTColor = color;
vTMask = _masks;
{
  vec4 lp = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  lp = batchingMatrix * lp;
#endif
  vTPos = lp.xyz;
  vTNormal = normalize( objectNormal );
  vTTan = normalize( mat3( modelViewMatrix ) * vec3( 1.0, 0.0, 0.0 ) );
}`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D tGrassD, tGrassN, tForestD, tForestN, tDirtD, tDirtN, tSandD, tSandN, tRockD;
uniform vec4 tScale;
uniform float tRockScale;
uniform vec2 tFade;
uniform float tBump;
uniform vec3 tTint[ 5 ];
uniform vec3 tAlbedo[ 5 ];
varying vec4 vTColor;
varying vec4 vTMask;
varying vec3 vTPos;
varying vec3 vTNormal;
varying vec3 vTTan;
vec3 tNormalTS = vec3( 0.0, 0.0, 1.0 );

// A smooth value noise, to break up the textures' repeats with slow changes of brightness.
float tHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float tNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( tHash( i ), tHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( tHash( i + vec2( 0.0, 1.0 ) ), tHash( i + 1.0 ), u.x ), u.y );
}
// The blend order of materials.terrain_material: grass, then forest, dirt, sand, rock.
vec3 tChain( vec3 g, vec3 f, vec3 d, vec3 s, vec3 r, vec4 m ) {
  vec3 c = mix( g, f, m.b );
  c = mix( c, d, m.a );
  c = mix( c, s, m.g );
  return mix( c, r, m.r );
}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec4 m = clamp( vTMask, 0.0, 1.0 );
  // Far: the baked albedo x AO, re-tinted by the ratio of the tinted to the plain mean colours.
  vec3 plain = tChain( tAlbedo[ 0 ], tAlbedo[ 1 ], tAlbedo[ 2 ], tAlbedo[ 3 ], tAlbedo[ 4 ], m );
  vec3 tinted = tChain( tAlbedo[ 0 ] * tTint[ 0 ], tAlbedo[ 1 ] * tTint[ 1 ], tAlbedo[ 2 ] * tTint[ 2 ],
    tAlbedo[ 3 ] * tTint[ 3 ], tAlbedo[ 4 ] * tTint[ 4 ], m );
  vec3 far = vTColor.rgb * tinted / max( plain, vec3( 1e-4 ) );
  vec3 albedo = far;
  float near = 1.0 - smoothstep( tFade.x, tFade.y, length( vViewPosition ) );
  // Derivatives outside the branch, so mip levels are right where some pixels of a quad skip it.
  vec2 xy = vec2( vTPos.x, -vTPos.z );
  vec2 dx = dFdx( xy ), dy = dFdy( xy );
  vec3 dpx = dFdx( vTPos ), dpy = dFdy( vTPos );
  if ( near > 0.002 ) {
    vec2 ug = xy * tScale.x, uf = xy * tScale.y, ud = xy * tScale.z, us = xy * tScale.w;
    vec3 g = textureGrad( tGrassD, ug, dx * tScale.x, dy * tScale.x ).rgb;
    vec3 f = textureGrad( tForestD, uf, dx * tScale.y, dy * tScale.y ).rgb;
    vec3 d = textureGrad( tDirtD, ud, dx * tScale.z, dy * tScale.z ).rgb;
    vec3 s = textureGrad( tSandD, us, dx * tScale.w, dy * tScale.w ).rgb;
    vec3 gn = textureGrad( tGrassN, ug, dx * tScale.x, dy * tScale.x ).xyz;
    vec3 fn = textureGrad( tForestN, uf, dx * tScale.y, dy * tScale.y ).xyz;
    vec3 dn = textureGrad( tDirtN, ud, dx * tScale.z, dy * tScale.z ).xyz;
    vec3 sn = textureGrad( tSandN, us, dx * tScale.w, dy * tScale.w ).xyz;
    // Rock: projected along each axis, weighted by the ground's normal, so cliffs are not smeared.
    vec3 w = pow( abs( vTNormal ), vec3( 4.0 ) );
    w /= w.x + w.y + w.z;
    float k = tRockScale;
    vec3 r = textureGrad( tRockD, vTPos.zy * k, dpx.zy * k, dpy.zy * k ).rgb * w.x
      + textureGrad( tRockD, vTPos.xz * k, dpx.xz * k, dpy.xz * k ).rgb * w.y
      + textureGrad( tRockD, vTPos.xy * k, dpx.xy * k, dpy.xy * k ).rgb * w.z;
    vec3 c = tChain( g * tTint[ 0 ], f * tTint[ 1 ], d * tTint[ 2 ], s * tTint[ 3 ], r * tTint[ 4 ], m );
    // Slow brightness changes over tens of metres hide the repeats.
    float v = tNoise( xy / 23.0 ) * 0.6 + tNoise( xy / 7.0 ) * 0.4;
    c *= 0.86 + 0.28 * v;
    c *= vTColor.a;
    albedo = mix( far, c, near );
    vec3 n = tChain( gn, fn, dn, sn, vec3( 0.5, 0.5, 1.0 ), m ) * 2.0 - 1.0;
    tNormalTS = normalize( mix( vec3( 0.0, 0.0, 1.0 ), n, near * tBump ) );
  }
  diffuseColor.rgb *= albedo;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  // Tangent along east, bitangent along north, in view space (the textures are laid flat by world x, y).
  vec3 T = normalize( vTTan - normal * dot( normal, vTTan ) );
  vec3 B = cross( normal, T );
  normal = normalize( T * tNormalTS.x + B * tNormalTS.y + normal * tNormalTS.z );
}`,
      )
  }
  // One program for every terrain batch, whatever the uniforms' values.
  material.customProgramCacheKey = () => 'wb-terrain-2'
  return { material, uniforms }
}
