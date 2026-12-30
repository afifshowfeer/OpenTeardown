import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, NoColorSpace, RepeatWrapping, RGBAFormat,
  Vector3, Vector4, type IUniform,
} from 'three'
import { noiseTile } from './groundNoise.ts'
import { replace } from './shaderPatch.ts'
import type { Atmosphere, WorldManifest } from './worldData.ts'
import type { IslandMap } from './worldIsland.ts'
import type { WorldTextures } from './worldTextures.ts'

/**
 * The ground: one shader for the land and for everything that lies on it (roads, shoulders, junctions, loose stones:
 * WB_ground in objects.glb), so that no line shows where one meets the other.
 *
 * - The materials are layers of two texture arrays (world.json ground.layers; world/wb/bake_ground.py): colour with the
 *   height of its bumps in alpha, and normal with roughness in alpha. Any number of layers takes two texture units.
 * - What the land is made of at a place is worked out there from the island's two maps (world/wb/island_map.py) and
 *   some noise, never from the mesh: a road's verge and the land under it come to the same answer.
 * - Where layers meet, the higher bump shows: stones stand out of the soil, grass grows between them.
 * - Each layer is laid in patches a few metres wide, each turned and shifted its own way, so it never repeats.
 *
 * Two qualities from the same code. Full: the three strongest layers at each point, steep ground read from two
 * sides, depth you can see into, the bumps' own shadows. Light: the two strongest, read once, and the plain mean
 * colour from nearer by.
 */

/** The order of the arrays: surfaces.GROUND in world/wb/surfaces.py. */
export const LAYERS = ['grass', 'forest', 'soil', 'pebbles', 'scree', 'rock', 'sand', 'asphalt', 'worn', 'gravel', 'mud'] as const

export interface GroundLayer {
  name: string
  /** Metres one copy of the texture covers, and the depth of its bumps. */
  size_m: number
  relief_m: number
  /** Mean colour (linear) and roughness. */
  mean: [number, number, number]
  roughness: number
  colour: string
  normal: string
}

/** The textures give way to their mean colours between these distances from the camera, m. */
const FADE = { full: [120, 190], light: [55, 95] }

export interface Ground {
  land: MeshStandardMaterial
  /** For what lies on the land: meshes with _ROAD, _ALONG and _KIND (world/wb/bake_ground.py). */
  pieces: MeshStandardMaterial
  /** For the rough roads and the rocks on them, which have _DETAIL too (WB_ground_rough, WB_ground_standing). */
  rough: MeshStandardMaterial
  /** The noise and the layers' mean colours, which the grass (worldGrass.ts) shares. */
  uniforms: Record<string, IUniform>
  dispose: () => void
}

export async function groundMaterials(manifest: WorldManifest, atmosphere: Atmosphere, files: WorldTextures, island: IslandMap, full: boolean): Promise<Ground> {
  const layers = manifest.ground.layers
  if (layers.map((l) => l.name).join() !== LAYERS.join()) throw new Error('the ground layers of the export are not the shader\'s: rebuild the world')
  const [colour, normal] = await Promise.all([
    files.stack(layers.map((l) => l.colour), true), files.stack(layers.map((l) => l.normal), false),
  ])
  const noise = new DataTexture(noiseTile(), 256, 256, RGBAFormat)
  noise.wrapS = noise.wrapT = RepeatWrapping
  noise.minFilter = LinearMipmapLinearFilter
  noise.magFilter = LinearFilter
  noise.generateMipmaps = true
  noise.colorSpace = NoColorSpace
  noise.needsUpdate = true

  const uniforms: Record<string, IUniform> = {
    gColour: colour,
    gNormal: normal,
    gNoise: { value: noise },
    gLook: { value: layers.map((l) => new Vector4(1 / l.size_m, l.relief_m, l.roughness, 0)) },
    gMean: { value: layers.map((l) => new Vector3(...l.mean)) },
    gSun: { value: new Vector3(...atmosphere.sun.direction_gltf).normalize() },
    gFade: { value: full ? FADE.full : FADE.light },
  }

  const make = (pieces: boolean, rough = false) => {
    const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 })
    material.name = rough ? 'WB_rough_game' : pieces ? 'WB_ground_game' : 'WB_land_game'
    const defines = `${LAYERS.map((l, i) => `#define ${l.toUpperCase()} ${i}`).join('\n')}
#define LAYERS ${LAYERS.length}
${full ? '#define FULL' : ''}
${pieces ? '#define PIECES' : ''}
${rough ? '#define ROUGH' : ''}
${pieces ? '' : '#define TERRAIN'}
`
    material.onBeforeCompile = (shader) => {
      island.shade(shader)
      Object.assign(shader.uniforms, uniforms)
      let v = replace(replace(shader.vertexShader, '#include <common>', `#include <common>
${defines}${VERTEX_HEAD}`), '#include <project_vertex>', `#include <project_vertex>
${VERTEX}`)
      if (!pieces) {
        v = replace(v, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
${MORPH_NORMAL}`)
        v = replace(v, '#include <begin_vertex>', `#include <begin_vertex>
transformed.y = mix( transformed.y, _mz, tK );`)
      }
      shader.vertexShader = v
      let f = replace(shader.fragmentShader, '#include <common>', `#include <common>
${defines}${HEAD}`)
      // After IslandMap.shade, whose functions this uses.
      f = replace(f, 'void main() {', `${GRASS_LOOK}
${FUNCTIONS}
void main() {`)
      f = replace(f, '#include <map_fragment>', 'ground();\ndiffuseColor.rgb = gAlbedo;')
      f = replace(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      // The land's per-chunk colour is its blend (MORPH_NORMAL), not a colour.
      if (!pieces) f = replace(f, '#include <color_fragment>', '')
      f = replace(f, '#include <normal_fragment_maps>', 'normal = normalize( normalMatrix * gShape );')
      f = replace(f, 'directLight.color *= islandSun( vIsland );', 'directLight.color *= islandSun( vIsland ) * gSunlit;')
      // The sky a road mirrors fades out with the road, so its verge is lit as the land is.
      if (pieces) f = replace(f, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#ifdef USE_ENVMAP
  iblIrradiance *= gRoad;
  radiance *= gRoad;
#endif`)
      shader.fragmentShader = f
    }
    material.customProgramCacheKey = () => `ground-${pieces}-${rough}-${full}`
    return material
  }
  const land = make(false)
  const pieces = make(true)
  const rough = make(true, true)
  return {
    land, pieces, rough, uniforms,
    dispose: () => {
      noise.dispose()
      land.dispose()
      pieces.dispose()
      rough.dispose()
    },
  }
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vShape;
#ifdef PIECES
attribute vec4 _road;
attribute float _along;
attribute vec4 _kind;
varying vec4 vRoad;
varying float vAlong;
varying vec4 vKind;
#endif
#ifdef ROUGH
attribute vec4 _detail;
varying vec4 vDetail;
#endif
#ifdef TERRAIN
attribute float _mz;            // the next level's height here (the chunk's units)
attribute vec3 _mn;             // and its normal
float tK;
#endif`

/**
 * The land's blend into its next level: how far the whole chunk has gone, from the batch's colour for it (worldTerrain.ts,
 * terrainMorph.ts morphWeight).
 */
const MORPH_NORMAL = /* glsl */ `
#ifdef USE_BATCHING_COLOR
tK = getBatchingColor( getIndirectIndex( gl_DrawID ) ).r;
#else
tK = 0.0;
#endif
objectNormal = normalize( mix( objectNormal, _mn, tK ) );`

const VERTEX = /* glsl */ `
vShape = objectNormal;
#ifdef PIECES
vRoad = _road;
vAlong = _along;
vKind = _kind;
#endif
#ifdef ROUGH
vDetail = _detail;
#endif`

const HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray gColour;
uniform sampler2DArray gNormal;
uniform sampler2D gNoise;
uniform sampler2D groundMap;
uniform sampler2D coverMap;
uniform vec4 gLook[ LAYERS ];   // repeats a metre, relief (m), mean roughness
uniform vec3 gMean[ LAYERS ];
uniform vec3 gSun;
uniform vec2 gFade;
uniform mat3 normalMatrix;
varying vec3 vShape;
#ifdef PIECES
varying vec4 vRoad;             // across, past the carriageway, past the shoulder, traffic (world/wb/bake_ground.py)
varying float vAlong;
varying vec4 vKind;             // made of, beside it, mud, brightness
#endif
#ifdef ROUGH
varying vec4 vDetail;           // under water (m), hollow; past a hole's rim or the mud, or above a rock's foot (m); the wheels' middle or rubber
#endif
// What ground() works out, in the island's axes.
vec3 gAlbedo = vec3( 0.0 );
vec3 gShape = vec3( 0.0, 1.0, 0.0 );
float gRough = 1.0;
float gSunlit = 1.0;            // the bumps' shadows on each other
float gRoad = 1.0;              // how much of it is road, not land`

/**
 * What grass looks like at a place, as a factor on the grass layer's colour: the ground and the blades on it
 * (worldGrass.ts) both use it, so one fades into the other. Straw on dry crests, green in hollows; grazed grass fresher,
 * hay golden. cover: cover.png (world/wb/cover.py).
 */
export const GRASS_LOOK = /* glsl */ `
vec3 grassColour( float damp, float rag, vec4 cover ) {
  vec3 c = mix( vec3( 0.86, 1.0, 0.95 ), vec3( 1.85, 1.22, 1.75 ), smoothstep( 0.62, 0.22, damp + rag * 0.35 ) );
  c *= mix( vec3( 1.0 ), vec3( 0.78, 1.08, 0.8 ), smoothstep( 0.2, 0.09, cover.r ) );
  c *= mix( vec3( 1.0 ), vec3( 1.55, 1.16, 1.2 ), smoothstep( 0.42, 0.68, cover.r ) );
  return c;
}`

const FUNCTIONS = /* glsl */ `
#define TINT( l ) ( l == GRASS ? grass : l == FOREST ? litter : l == SAND ? sand : l == SCREE || l == ROCK ? gStone : l == MUD ? gMud : vec3( 1.0 ) )
vec3 gStone = vec3( 1.0 );   // the dust of the place on broken stone
vec3 gMud = vec3( 1.0 );     // drying mud is paler
struct Look { vec4 colour; vec3 tilt; float rough; };
float gTurn;   // which patch a point is in, and how far into the next
float gNext;

// One reading of a layer, turned and shifted as patch k is. uv: metres along the island's x and z (or down a face).
Look gTap( int layer, vec2 uv, vec2 dx, vec2 dy, float k ) {
  k += float( layer ) * 5.0;
  float c = cos( k * 2.4 ), s = sin( k * 2.4 );
  mat2 turn = mat2( c, s, -s, c ) * gLook[ layer ].x;
  vec3 at = vec3( turn * uv + fract( k * vec2( 0.7549, 0.5698 ) ), float( layer ) );
  dx = turn * dx;
  dy = turn * dy;
  Look l;
  l.colour = textureGrad( gColour, at, dx, dy );
  vec4 n = textureGrad( gNormal, at, dx, dy );
  vec2 t = n.xy * 2.0 - 1.0;
  // Pictures run down the v axis; back from the patch's turn.
  l.tilt = vec3( vec2( t.x, - t.y ) * mat2( c, s, -s, c ), 0.0 );
  l.rough = n.a;
  return l;
}
Look gMix( Look a, Look b, float t ) {
  return Look( mix( a.colour, b.colour, t ), mix( a.tilt, b.tilt, t ), mix( a.rough, b.rough, t ) );
}
// One way out of each function: Windows' shader compiler takes an early one for a value not set, and warns.
Look gPatches( int layer, vec2 uv, vec2 dx, vec2 dy ) {
  Look l = gTap( layer, uv, dx, dy, gNext >= 1.0 ? gTurn + 1.0 : gTurn );
  if ( gNext > 0.0 && gNext < 1.0 ) {
    Look b = gTap( layer, uv, dx, dy, gTurn + 1.0 );
    l = gMix( l, b, smoothstep( 0.3, 0.7, gNext + ( b.colour.a - l.colour.a ) * 0.4 ) );
  }
  return l;
}
// A layer at p, from above, or from the side where the ground is steep (top: 1 above, 0 the side).
Look gRead( int layer, vec3 p, vec3 dx, vec3 dy, float top, bool east ) {
  if ( layer < SOIL ) top = 1.0;
  Look a = Look( vec4( 0.0 ), vec3( 0.0 ), 0.0 );
  if ( top > 0.0 ) {
    a = gPatches( layer, p.xz, dx.xz, dy.xz );
    a.tilt = vec3( a.tilt.x, 0.0, a.tilt.y );
  }
  if ( top < 1.0 ) {
    if ( east ) { p.x = p.z; dx.x = dx.z; dy.x = dy.z; }
    Look b = gTap( layer, vec2( p.x, - p.y ), vec2( dx.x, - dx.y ), vec2( dy.x, - dy.y ), gTurn );
    b.tilt = east ? vec3( 0.0, - b.tilt.y, b.tilt.x ) : vec3( b.tilt.x, - b.tilt.y, 0.0 );
    if ( top > 0.0 ) b = gMix( b, a, smoothstep( 0.2, 0.8, top + ( a.colour.a - b.colour.a ) * 0.5 ) );
    a = b;
  }
  return a;
}

// The land's layers at a place, times share. rag: -0.5 to 0.5, ragged; slow: 0 to 1 over tens of metres.
void gLand( vec4 made, vec4 here, float share, float rag, float slow, inout float w[ LAYERS ] ) {
  float left = share;
  float t = left * smoothstep( 0.3, 0.7, made.r + rag * 0.4 );
  w[ ROCK ] += t; left -= t;
  t = left * smoothstep( 0.35, 0.8, made.g + rag * 0.7 );
  w[ SCREE ] += t; left -= t;
  t = left * smoothstep( 0.25, 0.75, 1.0 - 2.0 * made.b + rag * 0.5 );
  w[ SAND ] += t; left -= t;
  // Worn beside the roads: stones, then soil, then the grass closes in.
  float off = ( 1.0 - here.b ) * 6.0;
  t = left * ( 1.0 - smoothstep( 0.0, 1.1, off + rag * 2.6 - 0.3 ) );
  w[ PEBBLES ] += t; left -= t;
  t = left * ( 1.0 - smoothstep( 0.2, 1.7, off - rag * 3.0 - 0.5 + slow * 0.8 ) );
  w[ SOIL ] += t; left -= t;
  t = left * smoothstep( 0.2, 0.8, 2.0 * made.b - 1.0 + rag * 0.8 );
  w[ FOREST ] += t; left -= t;
  // Bare patches on the driest crests.
  t = left * smoothstep( 0.26, 0.12, made.a + ( slow - 0.5 ) * 0.2 + rag * 0.3 );
  w[ SOIL ] += t * 0.6; w[ PEBBLES ] += t * 0.4; left -= t;
  w[ GRASS ] += left;
}

void ground() {
  vec3 p = vIsland;
  vec3 shape = normalize( vShape );
  vec3 facing = shape;
  vec3 dx = dFdx( p ), dy = dFdy( p );
  float far = length( vViewPosition );
  vec3 eye = normalize( vViewPosition * normalMatrix );
  vec4 slow = texture2D( gNoise, p.xz / 61.0 );
  vec4 fine = texture2D( gNoise, p.zx / 2.3 + 0.31 );
#ifdef FULL
  vec4 mid = texture2D( gNoise, p.xz / 11.0 + 0.17 );
#else
  vec4 mid = slow.gbra;
#endif
  float rag = mid.r * 0.55 + fine.r * 0.45 - 0.5;
  vec4 made = texture2D( groundMap, islandUv( p ) );
  vec4 here = islandAt( p );

  float w[ LAYERS ];
  for ( int i = 0; i < LAYERS; i ++ ) w[ i ] = 0.0;

#ifdef PIECES
  int body = int( vKind.x + 0.5 ), beside = int( vKind.y + 0.5 );
  bool hard = body == ASPHALT || body == WORN;
  float blur = hard ? 0.06 : 0.3;
#ifdef ROUGH
  bool stone = body == ROCK;
  // The edge has crumbled away in bites; a track has no edge, only less and less traffic.
  float outside = smoothstep( - blur, blur, vRoad.y + ( hard ? rag * 1.15 + ( mid.b - 0.5 ) * 0.5 : rag * 1.7 + ( mid.b - 0.5 ) * 0.9 ) + ( hard ? 0.08 : 0.16 ) );
  if ( stone ) outside = 0.0;
  // How high the ground lies here, of the drawn bumps that no wheel feels: 0 to 1 over a few hand's breadths.
  float bumps = texture2D( gNoise, p.xz / 2.7 ).r;
#else
  float outside = smoothstep( - blur, blur, vRoad.y + rag * ( hard ? ( body == WORN ? 0.8 : 0.34 ) : 1.5 ) + ( hard ? 0.03 : 0.1 ) );
#endif
  // Grass and soil grow over the shoulder in tongues.
  float land = outside * smoothstep( - 0.22, 0.22, vRoad.z + rag * 1.9 + ( mid.b - 0.5 ) * 0.8 + 0.34 );
  float on = 1.0 - outside;
  gRoad = 1.0 - land;
  float halfway = abs( vRoad.x ) - vRoad.y;
  float lane = halfway > 2.6 ? halfway * 0.5 : 0.0;
  float wheel = abs( abs( vRoad.x ) - lane );
  float track = exp( - 12.0 * ( wheel - 0.77 ) * ( wheel - 0.77 ) ) * vRoad.w;
  float oil = exp( - 9.0 * wheel * wheel ) * vRoad.w;
#ifdef ROUGH
  float wetness = 0.0;   // how damp: darker, and shinier
  float crust = 1.0;     // how much of the asphalt is left
  float crept = 0.0;     // on a rock, how much soil has crept over it
  if ( stone ) {
    // A rock: soil has crept up its foot, the same earth and broken stone as the dirt beside it (below, with no
    // traffic), so the rock's edge, which runs along its triangles, does not show where the rock is under the soil.
    crept = smoothstep( 0.1, 0.015, vDetail.z + rag * 0.13 );
    float broken = smoothstep( 0.42, 0.72, mid.r * 0.65 + fine.g * 0.35 + 0.1 );
    w[ ROCK ] += 1.0 - crept;
    w[ SCREE ] += crept * broken * 0.62;
    w[ PEBBLES ] += crept * ( broken * 0.38 + ( 1.0 - broken ) * 0.34 );
    w[ SOIL ] += crept * ( 1.0 - broken ) * 0.66;
    gStone = mix( vec3( 1.0 ), vec3( 0.8, 0.69, 0.57 ), crept );
    // Damp as the dirt is (below, untracked): in the bumps' hollows, and as far from mud as the rock garden bakes it.
    wetness = crept * max( smoothstep( 0.35, 0.95, ( 0.5 - bumps ) * 0.9 + 0.2 * ( made.a - 0.5 ) ),
                           smoothstep( 0.62, 0.02, 0.6 + rag * 0.5 ) * 0.85 );
    gMud = mix( vec3( 1.9, 1.95, 2.05 ), vec3( 1.25 ), smoothstep( 0.3, 0.75, ( 0.5 - bumps ) * 0.8 + 0.3 ) );
  } else if ( hard ) {
    // Broken asphalt: a crust on gravel, on earth. Its edge at a hole is ragged, crumbling a little way back.
    float rim = vDetail.z + rag * 0.11 + ( fine.b - 0.5 ) * 0.05;
    crust = smoothstep( - 0.016, 0.004, rim );
    float crumble = ( 1.0 - smoothstep( 0.0, 0.17, rim + ( mid.g - 0.5 ) * 0.14 ) ) * crust;
    float deep = smoothstep( 0.3, 0.75, vDetail.y + rag * 0.5 );
    float old = smoothstep( 0.5, 0.85, mid.b * 0.6 + slow.b * 0.4 );
    if ( body == ASPHALT ) { w[ ASPHALT ] += on; }
    else {
      w[ WORN ] += on * crust * ( 1.0 - 0.45 * crumble );
      w[ GRAVEL ] += on * ( crust * 0.45 * crumble + ( 1.0 - crust ) * ( 1.0 - 0.6 * deep ) );
      w[ SOIL ] += on * ( 1.0 - crust ) * 0.6 * deep;
    }
    wetness = ( 1.0 - crust ) * smoothstep( 0.35, 1.0, vDetail.y ) * 0.6;
  } else {
    // A track: two lines packed hard by wheels, which wander; loose stones between them and at the sides.
    float aside = abs( vRoad.x - vDetail.w + ( slow.b - 0.5 ) * 0.22 );
    float off = abs( aside - 0.765 ) + rag * 0.34;
    float packed = smoothstep( 0.36, 0.1, off ) * mix( 0.45, 1.0, vRoad.w );
    float verge = smoothstep( 1.25, 2.1, aside + rag * 1.1 );
    wheel = off;
    if ( body == GRAVEL ) {
      float loose = 1.0 - packed;
      w[ SOIL ] += on * packed * 0.8;
      w[ PEBBLES ] += on * ( packed * 0.2 + loose * ( 0.35 + 0.3 * mid.g ) );
      w[ GRAVEL ] += on * loose * ( 0.65 - 0.3 * mid.g ) * ( 1.0 - 0.5 * verge );
      // Leaves blown to the edges, under the trees.
      float litter = on * verge * loose * smoothstep( 0.45, 0.8, 2.0 * made.b - 0.6 + rag * 0.9 );
      for ( int i = 0; i < LAYERS; i ++ ) w[ i ] *= 1.0 - 0.75 * litter;
      w[ FOREST ] += 0.75 * litter;
    } else {
      // Bare mountain: earth, broken stone lying in it, the bed of the hill showing through here and there.
      float broken = smoothstep( 0.42, 0.72, mid.r * 0.65 + fine.g * 0.35 + 0.1 * verge - 0.26 * packed );
      float bed = smoothstep( 0.74, 0.82, mid.a * 0.62 + slow.r * 0.22 + fine.r * 0.16 ) * ( 1.0 - 0.5 * packed );
      w[ ROCK ] += on * bed;
      w[ SCREE ] += on * ( 1.0 - bed ) * broken * 0.62;
      w[ PEBBLES ] += on * ( 1.0 - bed ) * ( broken * 0.38 + ( 1.0 - broken ) * 0.34 * ( 1.0 - packed ) );
      w[ SOIL ] += on * ( 1.0 - bed ) * ( 1.0 - broken ) * ( 0.66 + 0.34 * packed );
      gStone = mix( vec3( 1.0 ), vec3( 0.8, 0.69, 0.57 ), on );
    }
    wetness = clamp( smoothstep( 0.35, 0.95, vDetail.y * 0.75 + ( 0.5 - bumps ) * 0.9 + 0.2 * ( made.a - 0.5 ) ), 0.0, 1.0 ) * on;
    gMud = mix( vec3( 1.9, 1.95, 2.05 ), vec3( 1.25 ), smoothstep( 0.3, 0.75, vDetail.y * 0.6 + ( 0.5 - bumps ) * 0.8 + 0.3 ) );
    // The ground is soaked some way out from the mud.
    wetness = max( wetness, smoothstep( 0.62, 0.02, vDetail.z + rag * 0.5 ) * 0.85 );
  }
#else
  if ( hard ) {
    // Old surface showing in places, most at the edges.
    float old = body == WORN ? 0.0 : smoothstep( 0.66, 0.8, slow.b * 0.6 + mid.b * 0.4 + 0.12 * smoothstep( - 0.9, 0.0, vRoad.y ) );
    w[ body ] += on * ( 1.0 - old );
    w[ WORN ] += on * old;
  } else if ( body == GRAVEL || body == SOIL ) {
    // Wheels pack the surface down; stones are thrown to the middle and the sides.
    float pressed = smoothstep( 0.2, 1.0, track * 0.95 + rag * 0.9 );
    float loose = body == GRAVEL ? 1.0 - 0.66 * pressed : smoothstep( 0.35, 0.8, 0.5 + rag * 1.3 - pressed * 0.4 );
    w[ body ] += on * ( body == GRAVEL ? loose : 1.0 - loose );
    w[ body == GRAVEL ? SOIL : PEBBLES ] += on * ( body == GRAVEL ? 1.0 - loose : loose );
  } else {
    w[ body ] += on;
  }
#endif
#ifdef ROUGH
  // Beside it loose stones lie in the soil.
  float strewn = ( outside - land ) * smoothstep( 0.3, 0.7, fine.g * 0.5 + mid.r * 0.5 );
  w[ PEBBLES ] += strewn * 0.8;
  w[ beside ] += outside - land - strewn * 0.8;
#else
  w[ beside ] += outside - land;
#endif
  gLand( made, here, land, rag, slow.g, w );
#ifdef ROUGH
  // (On a rock, its soil as far from mud as the dirt round it: the rock garden bakes its dirt 0.6 m off, as its track.)
  float mud = hard ? 0.0 : smoothstep( 0.2, - 0.3, ( stone ? 0.6 : vDetail.z ) + rag * 1.1 + ( mid.g - 0.5 ) * 0.4 ) * ( stone ? crept : 1.0 );
#else
  float mud = smoothstep( 0.35, 0.65, vKind.z + rag * 0.8 * step( 0.02, vKind.z ) );
#endif
  for ( int i = 0; i < LAYERS; i ++ ) w[ i ] *= 1.0 - mud;
  w[ MUD ] += mud;
  // The shoulder's edge is a step in the mesh: shaded as a soft one.
  shape = normalize( mix( shape, vec3( 0.0, 1.0, 0.0 ), 0.45 * smoothstep( - 0.7, 0.0, vRoad.z ) ) );
#ifdef ROUGH
  if ( ! stone || crept > 0.0 ) {
    // The bumps' slopes, for the light alone (on a rock, of the soil over it).
    const float STEP = 0.035;
    vec2 lean = vec2( texture2D( gNoise, ( p.xz + vec2( STEP, 0.0 ) ) / 2.7 ).r, texture2D( gNoise, ( p.xz + vec2( 0.0, STEP ) ) / 2.7 ).r ) - bumps;
    float rise = hard ? 0.012 * on : mix( 0.05, 0.03, vKind.z ) * ( stone ? crept : 1.0 );
    shape = normalize( shape - vec3( lean.x, 0.0, lean.y ) * ( rise / STEP ) * ( 1.0 - smoothstep( 25.0, 70.0, far ) ) );
  }
#endif
#else
  float land = 1.0;
  gLand( made, here, 1.0, rag, slow.g, w );
  shape = normalize( mix( shape, vec3( 0.0, 1.0, 0.0 ), 0.55 * smoothstep( 0.8, 1.0, here.b ) * ( 1.0 - made.r ) ) );
#endif

  // The strongest layers. The first one left out is taken off the others' shares, so none pops in or out.
  ivec3 at = ivec3( 0 );
  vec4 s = vec4( 0.0 );
  for ( int i = 0; i < LAYERS; i ++ ) {
    float x = w[ i ];
    if ( x > s.x ) { s = vec4( x, s.xyz ); at = ivec3( i, at.xy ); }
    else if ( x > s.y ) { s = vec4( s.x, x, s.yz ); at = ivec3( at.x, i, at.y ); }
    else if ( x > s.z ) { s = vec4( s.xy, x, s.z ); at.z = i; }
    else if ( x > s.w ) s.w = x;
  }
#ifdef FULL
  s.xyz -= s.w;
#else
  s.xyz = vec3( s.xy - s.z, 0.0 );
#endif
  s.xyz /= s.x + s.y + s.z;

  // What grows on it; wet sand at the water.
  vec4 cover = texture2D( coverMap, islandUv( p ) );
  vec3 grass = grassColour( made.a, rag, cover );
  // Heather, and from further off the flowers that are drawn one by one near by.
  grass = mix( grass, vec3( 0.95, 0.42, 1.8 ), smoothstep( 0.3, 0.7, cover.b + rag * 0.5 ) * 0.75 );
  vec3 bloom = slow.a * 0.6 + mid.a * 0.4 < 0.36 ? vec3( 3.2, 2.4, 7.0 ) : vec3( 3.6, 2.2, 0.9 );
  grass = mix( grass, bloom, cover.g * smoothstep( 0.45, 0.75, fine.g * 0.6 + mid.b * 0.4 ) * 0.4 * smoothstep( 14.0, 45.0, far ) * here.g );
  // Moss over the forest floor.
  vec3 litter = mix( vec3( 1.0 ), vec3( 0.5, 0.95, 0.42 ), smoothstep( 0.35, 0.75, cover.a + rag * 0.6 ) * 0.85 );
  float wet = smoothstep( 1.0, 0.35, p.y + rag * 0.5 );
  // Marram on the dunes, where its blades are too far off to be drawn.
  vec3 sand = mix( vec3( 1.0 - 0.5 * wet ), vec3( 0.5, 0.64, 0.5 ), here.g * smoothstep( 0.35, 0.6, fine.r * 0.5 + mid.g * 0.5 ) * smoothstep( 12.0, 45.0, far ) );

  vec3 mean = vec3( 0.0 );
  float rough = 0.0;
  for ( int i = 0; i < 3; i ++ ) {
    int l = at[ i ];
    mean += s[ i ] * gMean[ l ] * TINT( l );
    rough += s[ i ] * ( gLook[ l ].z - ( l == SAND ? 0.4 * wet : 0.0 ) );
  }
  gAlbedo = mean;
  gRough = rough;
  gShape = shape;

  float near = 1.0 - smoothstep( gFade.x, gFade.y, far );
  if ( near > 0.0 ) {
    float turn = slow.a * 9.0;
    gTurn = floor( turn );
#ifdef FULL
    gNext = smoothstep( 0.3, 0.7, turn - gTurn );
#else
    gNext = smoothstep( 0.42, 0.58, turn - gTurn );
#endif
    float top = smoothstep( 0.6, 0.8, facing.y + ( fine.g - 0.5 ) * 0.12 );
    bool east = abs( facing.x ) + ( fine.b - 0.5 ) * 0.3 > abs( facing.z );
#ifdef FULL
    // Short parallax: the point of the bumps the eye meets, not the one under them.
    float close = 1.0 - smoothstep( 7.0, 13.0, far );
    if ( close > 0.0 && top > 0.9 ) {
      float high = gTap( at.x, p.xz, dx.xz, dy.xz, gTurn + step( 0.5, gNext ) ).colour.a;
      p.xz += eye.xz / max( eye.y, 0.35 ) * ( high - 0.5 ) * gLook[ at.x ].y * close;
    }
#else
    top = step( 0.5, top );
#endif
#ifdef ROUGH
    // The grain of a rock is a little finer than a cliff's. (2.3 times suited the small rocks before the rock crawl;
    // over its slabs, metres wide, the texture repeated every metre in a diagonal quilt.) The rock's layer alone: the
    // soil crept over it lines up with the dirt's beside it.
    float grain = stone ? 1.15 : 1.0;
#else
    float grain = 1.0;
#endif
    float ga = at.x == ROCK ? grain : 1.0, gb = at.y == ROCK ? grain : 1.0;
    Look a = gRead( at.x, p * ga, dx * ga, dy * ga, top, east );
    Look b = a, c = a;
    if ( s.y > 0.0 ) b = gRead( at.y, p * gb, dx * gb, dy * gb, top, east );
#ifdef FULL
    float gc = at.z == ROCK ? grain : 1.0;
    if ( s.z > 0.0 ) c = gRead( at.z, p * gc, dx * gc, dy * gc, top, east );
#endif
    // The higher bump shows.
    vec3 high = vec3( a.colour.a, b.colour.a, c.colour.a );
    vec3 lead = ( s.xyz + high * 0.75 ) * min( s.xyz * 8.0, 1.0 );
    vec3 show = max( lead - max( lead.x, max( lead.y, lead.z ) ) + 0.14, 0.0 ) * step( 1e-4, s.xyz );
    show /= show.x + show.y + show.z;

    Look all[ 3 ] = Look[ 3 ]( a, b, c );
    vec3 colour = vec3( 0.0 ), tilt = vec3( 0.0 );
    rough = 0.0;
    for ( int i = 0; i < 3; i ++ ) {
      int l = at[ i ];
      colour += show[ i ] * all[ i ].colour.rgb * TINT( l );
      tilt += show[ i ] * all[ i ].tilt;
      rough += show[ i ] * ( all[ i ].rough - ( l == SAND ? 0.4 * wet : 0.0 ) );
    }
    float height = dot( show, high );
#ifdef FULL
    // Seen from further off, the same texture many times larger breaks up what is left of a pattern.
    float off = smoothstep( 10.0, 30.0, far );
    if ( off > 0.0 ) {
      vec2 k = vec2( gLook[ at.x ].x / 6.7 );
      vec3 wide = textureGrad( gColour, vec3( p.zx * k, float( at.x ) ), dx.zx * k, dy.zx * k ).rgb;
      colour *= mix( 1.0, clamp( dot( wide, vec3( 0.33 ) ) / dot( gMean[ at.x ], vec3( 0.33 ) ), 0.5, 1.6 ), 0.45 * off );
    }
    // The bumps' shadows: is the ground higher a little way towards the sun?
    float lit = 1.0 - smoothstep( 12.0, 32.0, far );
    if ( lit > 0.0 && top > 0.9 ) {
      vec2 q = p.xz + gSun.xz / gSun.y * gLook[ at.x ].y * 0.45;
      float over = gTap( at.x, q, dx.xz, dy.xz, gTurn + step( 0.5, gNext ) ).colour.a;
      gSunlit = 1.0 - lit * clamp( ( over - height ) * 1.5 - 0.1, 0.0, 0.65 );
    }
#endif
    // Hollows between the bumps see less sky.
    colour *= mix( 1.0, 0.72 + 0.42 * smoothstep( 0.0, 0.7, height ), 0.8 );
    gAlbedo = mix( mean, colour, near );
    gRough = mix( gRough, rough, near );
    gShape = normalize( shape + tilt * near );
#ifdef ROUGH
    // Water stands where the ground, bumps and stones and all, lies under its level.
    float under = vDetail.x - ( height - 0.45 ) * 0.022 - ( bumps - 0.5 ) * 0.02;
    float pool = smoothstep( - 0.0015, 0.0025, under ) * ( stone ? 0.0 : 1.0 );
    wetness = max( wetness, ( stone ? 0.0 : 1.0 ) * smoothstep( - 0.035, 0.0, under ) );
    gAlbedo *= mix( 1.0, 0.5, wetness * ( 1.0 - 0.6 * mud ) );
    gRough = mix( gRough, gRough * 0.55, wetness );
    if ( pool > 0.0 ) {
      gAlbedo = mix( gAlbedo, mix( gAlbedo * 0.75, vec3( 0.034, 0.026, 0.016 ), smoothstep( 0.0, 0.03, under ) ), pool );
      gRough = mix( gRough, 0.06, pool );
      gShape = normalize( mix( gShape, vec3( ( fine.r - 0.5 ) * 0.012, 1.0, ( fine.g - 0.5 ) * 0.012 ), pool ) );
      gSunlit = mix( gSunlit, 1.0, pool );
    }
#endif
  }
#ifdef ROUGH
  if ( stone ) {
    // Laid down in beds, light and dark, all leaning one way; worn pale on top, black with rubber where wheels climb.
    float bed = texture2D( gNoise, vec2( ( p.y + p.x * 0.16 - p.z * 0.1 ) / 0.62, 0.37 + ( p.x + p.z ) / 9.0 ) ).g;
    // The soil crept over it is shaded as the dirt beside it is (below).
    vec3 rock = mix( vec3( 0.7, 0.66, 0.62 ), vec3( 1.3, 1.26, 1.18 ), smoothstep( 0.2, 0.8, bed ) );
    rock *= mix( 0.8, 1.22, smoothstep( 0.35, 0.95, shape.y + rag * 0.25 ) ) * vec3( 1.06, 1.12, 1.2 );
    rock *= mix( 0.78, 1.0, smoothstep( - 0.01, 0.07, vDetail.z ) );
    gAlbedo *= mix( rock, vec3( mix( 0.78, 1.16, bumps ) ), crept );
    float rubber = vDetail.w * smoothstep( 0.3, 0.75, fine.r * 0.5 + fine.b * 0.5 + 0.2 * vDetail.w );
    gAlbedo = mix( gAlbedo, vec3( 0.03 ), 0.62 * rubber );
    gRough = mix( gRough, 0.75, rubber );
  } else if ( hard ) {
    // The broken edge of the crust is dark; what lies in the holes sees less sky.
    float cut = ( 1.0 - crust ) * smoothstep( 0.62, 0.1, vDetail.y );
    gAlbedo *= mix( vec3( 1.0 ), vec3( 0.66, 0.6, 0.53 ), ( 1.0 - crust ) * on );
    gAlbedo *= mix( 1.0, 0.42, cut * on ) * mix( 1.0, 0.72, smoothstep( 0.2, 0.9, vDetail.y ) );
    gAlbedo *= 1.0 - 0.45 * smoothstep( 0.11, 0.0, abs( vRoad.y + rag * 1.15 + ( mid.b - 0.5 ) * 0.5 + 0.1 ) );
  } else {
    // Packed lines are a little paler and smoother, hollows darker.
    gAlbedo *= mix( 1.0, mix( 0.78, 1.16, bumps ), on );
    gAlbedo *= 1.0 - 0.3 * vDetail.y * on;
  }
#endif
  // Slow changes of brightness and tint over tens of metres.
  gAlbedo *= 0.8 + 0.28 * slow.r + 0.12 * mid.g;
  gAlbedo *= mix( vec3( 1.0 ), vec3( 1.07, 1.0, 0.88 ), slow.b );
  gAlbedo *= mix( 1.0, here.a, land );
  // Bare rock: beds of lighter and darker stone, and streaks down the face, which still show from across the island.
  float face = land * clamp( ( made.r + made.g ) * 1.4 - 0.2, 0.0, 1.0 );
#ifdef FULL
  float beds = texture2D( gNoise, vec2( ( p.x + p.z ) / 310.0, p.y / 37.0 + slow.r * 0.12 ) ).r * 0.6 + slow.a * 0.4;
#else
  float beds = slow.a;
#endif
  gAlbedo *= mix( vec3( 1.0 ), mix( vec3( 0.6, 0.53, 0.46 ), vec3( 1.36, 1.28, 1.14 ), smoothstep( 0.15, 0.85, beds ) ), face );

#ifdef PIECES
#ifdef ROUGH
  // The rock's own brightness, not the soil's crept over it (the rock garden's dirt is 1).
  gAlbedo *= mix( vKind.w, 1.0, crept );
  on *= crust;
#else
  gAlbedo *= vKind.w;
#endif
  if ( hard && on > 0.0 ) {
    float lines = on * ( 1.0 - smoothstep( 20.0, 60.0, far ) );
    // Wheels polish two bands a lane, with oil dripped between them; dust lies along the edges.
    gAlbedo *= 1.0 + on * ( ( 0.11 * track - 0.12 * oil ) * ( 0.4 + 0.9 * mid.g ) + 0.12 * ( mid.r - 0.5 ) );
    gRough -= on * 0.06 * track;
    float dust = on * smoothstep( - 1.0, 0.05, vRoad.y + rag * 0.9 ) * ( 0.3 + 0.7 * vRoad.w );
    gAlbedo = mix( gAlbedo, gMean[ PEBBLES ], 0.42 * dust );
    // Cracks, and here and there a patch let into the surface with tar round it.
    float line = max( 0.02, fwidth( fine.b ) * 0.8 );
    float crack = 0.02 / line * smoothstep( line * 1.4, line * 0.4, abs( fine.b - 0.5 ) ) * smoothstep( 0.62, 0.8, slow.b * 0.5 + mid.a * 0.5 );
    vec2 cell = vec2( vAlong / 9.0, step( 0.0, vRoad.x ) );
    // A random number for each 9 m of each lane, without sin(): the chips round that differently.
    vec3 q = fract( floor( cell ).xyx * 0.1031 + vec3( 0.0, 0.37, 0.0 ) );
    q += dot( q, q.yzx + 33.33 );
    float pick = fract( ( q.x + q.y ) * q.z );
    float odd = fract( pick * 91.7 );
    vec2 d2 = abs( vec2( fract( cell.x ) * 9.0 - 3.0 - 3.0 * odd, abs( vRoad.x ) - lane - 0.7 * ( fract( pick * 37.1 ) - 0.5 ) ) )
      - vec2( 0.5 + 2.0 * odd, 0.45 + 0.4 * fract( pick * 13.3 ) );
    float inside = max( d2.x, d2.y ) + ( fine.r - 0.5 ) * 0.03;
    float patched = pick < 0.11 && vRoad.w > 0.9 ? 1.0 : 0.0;
    gAlbedo *= 1.0 - patched * on * 0.24 * smoothstep( 0.02, - 0.02, inside );
    float tar = patched * smoothstep( 0.045, 0.02, abs( inside ) );
    gAlbedo = mix( gAlbedo, vec3( 0.014 ), lines * max( crack * 0.8, tar * 0.75 ) );
  }
#endif
  gRough = clamp( gRough, 0.05, 1.0 );
}`
