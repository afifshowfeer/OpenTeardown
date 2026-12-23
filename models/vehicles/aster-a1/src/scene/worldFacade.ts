import type { MeshStandardMaterial } from 'three'
import { replace } from './shaderPatch.ts'

/**
 * The town's walls (world revamp phase 9), drawn by the shader from the walls' UVs alone: u along the wall in bays of
 * 2.6 m, v up from the ground in storeys of 3.1 m (world/wb/zones/town.py, `Buf.box` with `ground`; bake_objects.py
 * `facade_texture` scales them). The export's small facade texture is read only for the wall's own colour, where it
 * is always plain wall; nothing is added to the download.
 *
 * Each window is a hole in a wall 14 cm thick: its sides (the reveal) show as the eye moves, the frame and glass sit at
 * the back, and behind the glass a room 4 m deep is found along the eye's ray (interior mapping), with curtains or a
 * blind. Ground floors are shops (a fascia, big glass) or houses (doors, smaller windows) by wall; a stone plinth runs
 * along the foot, a band marks each floor, the plaster is mottled and darker near the ground and under the sills.
 * By night a share of the rooms are lit (multiplied by `dusk.lamps`, worldNight.ts, so they keep their brightness when
 * the exposure drops); the rest darken with everything else.
 *
 * Every pattern is picked from the wall's own place in the island (object space), so it stays put as the island moves
 * under the car. Past a few centimetres a pixel, the detail gives way to its average, so nothing shimmers far off.
 */

export const FACADE = {
  bay: 2.6,
  storey: 3.1,
  /** How deep the window sits in the wall, m. */
  reveal: 0.14,
  /** How deep the rooms are behind the glass, m. */
  room: 4.0,
  /** The share of rooms lit by night. */
  lit: 0.38,
} as const

/** Shared by every facade material; World.tsx moves them on each frame. */
export const facadeUniforms = {
  fNight: { value: 0 },
  fLamps: { value: 1 },
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vFLocal;
varying vec3 vFNormal;
varying vec3 vFEye;
`
const VERTEX_BODY = /* glsl */ `
vFLocal = position;
vFNormal = normal;
vFEye = ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
`

const FRAGMENT_HEAD = /* glsl */ `
uniform float fNight;
uniform float fLamps;
uniform float fFloor0;
varying vec3 vFLocal;
varying vec3 vFNormal;
varying vec3 vFEye;
float fRough = 0.9;
vec3 fEmit = vec3( 0.0 );

float fHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float fHash3( vec3 p ) { return fHash( p.xy + p.z * 17.13 ); }
float fNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fHash( i ), fHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fHash( i + vec2( 0.0, 1.0 ) ), fHash( i + 1.0 ), f.x ), f.y );
}
// 1 inside [lo, hi] on both axes, softened over aa (m) so edges do not stair-step.
float fBox( vec2 p, vec4 r, float aa ) {
  vec2 a = smoothstep( r.xy - aa, r.xy + aa, p ) * ( 1.0 - smoothstep( r.zw - aa, r.zw + aa, p ) );
  return a.x * a.y;
}
`

/** Replaces the map's colour with the facade's; sets fRough and fEmit for later. */
const FRAGMENT_BODY = /* glsl */ `
{
  const float BAY = ${FACADE.bay.toFixed(2)};
  const float STOREY = ${FACADE.storey.toFixed(2)};
  const float R = ${FACADE.reveal.toFixed(3)};
  const float ROOM = ${FACADE.room.toFixed(2)};
  vec3 wall = texture2D( map, vec2( 0.05, 0.5 ) ).rgb;
  // glTF's v runs down, and the export took whole repeats off to keep the numbers small (bake_objects.py): fFloor0.
  vec2 uv = vec2( vMapUv.x, 1.0 - vMapUv.y - fFloor0 );
  vec3 N = normalize( vFNormal );
  // The wall's directions in the object: up is +Y (glTF); along u from the UVs' change across the screen.
  vec3 dp1 = dFdx( vFLocal ), dp2 = dFdy( vFLocal );
  vec2 duv1 = dFdx( uv ), duv2 = dFdy( uv );
  vec3 along = cross( dp2, N ) * duv1.x + cross( N, dp1 ) * duv2.x;
  vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), N ) );
  T *= dot( along, T ) < 0.0 ? - 1.0 : 1.0;
  vec3 B = vec3( 0.0, 1.0, 0.0 );
  vec3 ray = normalize( vFLocal - vFEye );
  vec3 d = vec3( dot( ray, T ), dot( ray, B ), max( - dot( ray, N ), 0.05 ) );
  // Metres along the wall and up from its foot; how many metres a pixel spans.
  vec2 m = uv * vec2( BAY, STOREY );
  float fw = max( length( vec2( dFdx( m.x ), dFdy( m.x ) ) ), length( vec2( dFdx( m.y ), dFdy( m.y ) ) ) );
  float aa = clamp( fw * 0.7, 0.004, 0.2 );
  float detail = 1.0 - smoothstep( 0.06, 0.22, fw );
  // One wall from another: where its u = 0, v = 0 corner lies.
  vec3 corner = floor( ( vFLocal - T * m.x - B * m.y ) * 0.5 + 0.5 );
  float wid = fHash3( corner + N * 3.0 );
  float floorNo = floor( uv.y ), bayNo = floor( uv.x );
  vec2 p = vec2( fract( uv.x ) * BAY, fract( uv.y ) * STOREY );
  bool ground = floorNo < 0.5;
  bool shop = ground && wid < 0.45;
  float roomId = fHash( vec2( bayNo, floorNo ) + wid * 91.7 );

  // The wall: mottled plaster, darker towards the ground; a stone plinth; a band at each floor.
  float mott = fNoise( m * 1.7 + wid * 40.0 ) * 0.6 + fNoise( m * 0.31 + wid * 13.0 ) * 0.4;
  vec3 col = wall * ( 0.9 + 0.16 * mott ) * mix( 0.82, 1.0, smoothstep( 0.0, 1.6, m.y ) );
  vec3 stone = vec3( 0.36, 0.35, 0.33 ) * ( 0.9 + 0.2 * fNoise( m * 5.0 ) );
  col = mix( col, stone, 1.0 - smoothstep( 0.45 - aa, 0.45 + aa, m.y ) );
  float band = floorNo > 0.5 ? fBox( p, vec4( - 1.0, 0.0, BAY + 1.0, 0.16 ), aa ) : 0.0;
  col = mix( col, wall * 1.1 + 0.03, band );
  col *= 1.0 - 0.18 * ( floorNo > 0.5 ? fBox( p, vec4( - 1.0, 0.16, BAY + 1.0, 0.2 ), aa ) : 0.0 );

  // The opening in this bay: x0, y0, x1, y1 in metres of the bay and the storey.
  vec4 o = vec4( 0.47, 0.9, 2.13, 2.39 );
  float door = 0.0;
  if ( shop ) o = vec4( 0.15, 0.5, 2.45, 2.36 );
  else if ( ground && fHash( vec2( bayNo, wid * 31.0 ) ) < 0.3 ) { o = vec4( 0.8, 0.0, 1.8, 2.25 ); door = 1.0; }
  vec3 frameCol = wid < 0.3 ? vec3( 0.07, 0.07, 0.075 ) : wid < 0.75 ? vec3( 0.78, 0.77, 0.74 ) : vec3( 0.24, 0.14, 0.08 );

  // A shop's fascia with its name board's colour, the stall riser under the glass.
  if ( shop ) {
    // One shop every two bays, each with its own board and a line of letters on it.
    float unit = floor( bayNo * 0.5 ), at = p.x + ( mod( bayNo, 2.0 ) ) * BAY;
    vec3 board = vec3( fHash( vec2( unit, wid + 1.0 ) ), fHash( vec2( unit, wid + 2.0 ) ), fHash( vec2( unit, wid + 3.0 ) ) ) * 0.45 + 0.05;
    float onBoard = fBox( vec2( at, p.y ), vec4( 0.2, 2.52, 2.0 * BAY - 0.2, 2.93 ), aa );
    col = mix( col, board, onBoard );
    float letter = step( 0.3, fHash( vec2( floor( at / 0.24 ), unit + wid * 7.0 ) ) ) * fBox( vec2( fract( at / 0.24 ), p.y ), vec4( 0.15, 2.64, 0.85, 2.81 ), aa );
    col = mix( col, mix( vec3( 0.9, 0.88, 0.8 ), vec3( 0.05 ), step( 0.45, dot( board, vec3( 0.33 ) ) ) ), letter * fBox( vec2( at, p.y ), vec4( 0.6, 0.0, 2.0 * BAY - 0.6, 9.0 ), aa ) * onBoard );
    col = mix( col, frameCol * 0.8, fBox( p, vec4( - 1.0, 0.0, BAY + 1.0, 0.5 ), aa ) );
  }
  // Sill under a window, and the dirt washed down from it.
  if ( door < 0.5 && ! shop ) {
    float under = fBox( p, vec4( o.x - 0.02, o.y - 0.75, o.z + 0.02, o.y - 0.07 ), aa ) * smoothstep( o.y - 0.75, o.y - 0.08, p.y );
    col *= 1.0 - 0.14 * under * ( 0.6 + 0.4 * fNoise( vec2( p.x * 9.0, m.y ) ) );
    col = mix( col, vec3( 0.5, 0.49, 0.46 ), fBox( p, vec4( o.x - 0.07, o.y - 0.07, o.z + 0.07, o.y ), aa ) );
    col *= 1.0 - 0.25 * fBox( p, vec4( o.x - 0.07, o.y - 0.16, o.z + 0.07, o.y - 0.07 ), aa );
  }

  float hole = fBox( p, o, aa );
  vec3 albedo = col;
  float glassShare = 0.0;
  if ( hole > 0.0 && detail > 0.0 ) {
    // Where the eye's ray meets the back of the hole.
    vec2 q = p + d.xy * ( R / d.z );
    float inner = fBox( q, o, aa );
    // The reveal: lit a little on the sides, in shade under the lintel, bright on the sill.
    float side = abs( q.x - clamp( q.x, o.x, o.z ) ) > abs( q.y - clamp( q.y, o.y, o.w ) ) ? 0.86 : ( q.y > o.w ? 0.62 : 1.08 );
    vec3 back = col * side;
    if ( inner > 0.0 ) {
      float fr = door > 0.5 ? 0.0 : 0.06;
      float frame = 1.0 - fBox( q, o + vec4( fr, fr, - fr, - fr ), aa );
      // A mullion in the middle of the house windows, a transom in shops.
      if ( door < 0.5 && ! shop ) frame = max( frame, 1.0 - smoothstep( 0.022 - aa, 0.022 + aa, abs( q.x - ( o.x + o.z ) * 0.5 ) ) );
      if ( shop ) frame = max( frame, 1.0 - smoothstep( 0.03 - aa, 0.03 + aa, abs( q.y - 2.05 ) ) );
      vec3 inside;
      float lit = step( roomId, ${FACADE.lit.toFixed(2)} );
      if ( door > 0.5 ) {
        // A panelled door.
        vec3 wood = mix( vec3( 0.22, 0.12, 0.06 ), vec3( 0.08, 0.16, 0.12 ), step( 0.5, wid ) ) * ( 0.85 + 0.25 * fNoise( q * vec2( 3.0, 40.0 ) ) );
        float panel = fBox( q, vec4( o.x + 0.12, 0.25, o.z - 0.12, 1.05 ), aa ) + fBox( q, vec4( o.x + 0.12, 1.2, o.z - 0.12, 2.1 ), aa );
        inside = wood * ( 1.0 - 0.25 * ( 1.0 - panel ) );
        albedo = mix( back, inside, inner );
      } else {
        // The room behind: back wall, side walls, floor, ceiling, whichever the ray meets first.
        vec3 g = vec3( q, 0.0 );
        float tb = ROOM / d.z;
        float tx = d.x > 0.0 ? ( BAY - g.x ) / d.x : g.x / max( - d.x, 1e-4 );
        float ty = d.y > 0.0 ? ( STOREY - 0.12 - g.y ) / d.y : ( 0.02 - g.y ) / min( d.y, - 1e-4 );
        float t = min( tb, min( tx, ty ) );
        vec3 h = g + d * t;
        vec3 paint = mix( vec3( 0.75, 0.72, 0.66 ), vec3( 0.55, 0.62, 0.58 ), fHash( vec2( roomId, 5.0 ) ) );
        vec3 room = t == tb ? paint : t == tx ? paint * 0.78 : ( d.y > 0.0 ? vec3( 0.8 ) : vec3( 0.2, 0.13, 0.08 ) );
        // A cupboard or a picture against the back wall.
        float piece = fHash( vec2( roomId, 7.0 ) );
        if ( t == tb && ! shop ) room = mix( room, room * 0.45, fBox( h.xy, vec4( 0.3 + piece, 0.02, 1.1 + piece, piece < 0.5 ? 1.9 : 0.9 ), 0.01 ) );
        // A shop's shelves along its back and side walls, goods of many colours on them.
        if ( shop && t != ty && h.y > 0.3 && h.y < 2.25 ) {
          float along = t == tb ? h.x : t * d.z;
          float row = floor( ( h.y - 0.3 ) / 0.45 ), up = fract( ( h.y - 0.3 ) / 0.45 );
          float slot = floor( along / 0.18 + row * 3.7 );
          vec3 goods = vec3( fHash( vec2( slot, row + roomId ) ), fHash( vec2( slot + 3.1, row ) ), fHash( vec2( slot, row + 7.7 ) ) ) * 0.7 + 0.1;
          float filled = step( 0.25, fHash( vec2( slot * 1.3, row + wid ) ) ) * step( 0.06, up ) * step( up, 0.2 + 0.5 * fHash( vec2( slot, row * 2.1 ) ) );
          room = mix( room * 0.55, goods, filled );
          room = mix( room, vec3( 0.55, 0.5, 0.42 ), 1.0 - step( 0.04, up ) );
        }
        // Rooms are dim beside the day outside; lit ones glow by night.
        vec3 light = mix( vec3( 1.0 ), vec3( 1.0, 0.78, 0.52 ), fNight * lit );
        // Daylight in a room is a fifth or less of what falls on the wall outside, and less the further in.
        inside = room * ( 0.045 + 0.03 * fHash( vec2( roomId, 9.0 ) ) ) / ( 1.0 + 0.35 * t );
        // By night a lit room has a lamp under its ceiling: bright round it and on the ceiling above, dim in the corners.
        vec3 lamp = vec3( BAY * 0.5, STOREY - 0.45, ROOM * 0.45 );
        vec3 at3 = vec3( h.xy, t * d.z );
        float near = dot( at3 - lamp, at3 - lamp );
        float pool = 0.25 + 1.9 / ( 1.0 + 0.55 * near ) + ( t == ty && d.y > 0.0 ? 2.0 * exp( - 6.0 * near ) : 0.0 );
        inside *= mix( 1.0, pool, fNight * lit );
        // Curtains just behind the glass, or a blind pulled part way down.
        vec2 c = q + d.xy * ( 0.12 / d.z );
        float hang = fHash( vec2( roomId, 11.0 ) );
        vec3 cloth = mix( vec3( 0.62, 0.58, 0.5 ), vec3( 0.42, 0.18, 0.15 ), step( 0.7, fHash( vec2( wid, 13.0 ) ) ) );
        float curtain = hang < 0.55 ? 1.0 - fBox( c, vec4( o.x + 0.18 + 0.25 * hang, - 9.0, o.z - 0.18 - 0.25 * hang, 9.0 ), 0.01 )
                      : fBox( c, vec4( - 9.0, o.w - ( hang - 0.55 ) * 2.2, 9.0, 9.0 ), 0.01 );
        if ( shop ) curtain = 0.0;
        inside = mix( inside, cloth * 0.11, curtain );
        // A lit room by night: as bright on the screen as a dim room by day, five times over.
        fEmit = inside * light * mix( 1.0, fLamps * 5.0, fNight * lit ) * ( 1.0 - frame ) * inner * hole * detail;
        albedo = mix( back, mix( vec3( 0.015 ), frameCol, frame ), inner );
        glassShare = ( 1.0 - frame ) * inner;
      }
      albedo = mix( albedo, frameCol, door > 0.5 ? 1.0 - fBox( q, o + vec4( 0.05, 0.0, - 0.05, - 0.05 ), aa ) : 0.0 );
    } else {
      albedo = back;
    }
    albedo = mix( col, albedo, hole );
    glassShare *= hole;
  }
  // Far off: the average of a bay, so the pattern does not shimmer.
  vec3 far = mix( col, vec3( 0.05 ), shop ? 0.55 : 0.28 );
  diffuseColor.rgb = mix( far, albedo, detail );
  fEmit *= detail;
  fRough = mix( 0.9, 0.06, glassShare * detail );
}
`

/**
 * Whole storeys the export took off the walls' v (bake_objects.py keeps UVs small). Every wall's foot is sunk less than
 * a storey below its ground (town.py, 0.4 m), so the lowest `1 - v` of the mesh rounds up to it.
 */
export function floorShift(uv: { count: number, getY(i: number): number }) {
  let low = Infinity
  for (let i = 0; i < uv.count; i++) low = Math.min(low, 1 - uv.getY(i))
  return Number.isFinite(low) ? Math.ceil(low - 1e-3) || 0 : 0
}

/** Makes a town facade material draw the facade above; `shift` from floorShift. */
export function facadeMaterial(material: MeshStandardMaterial, shift: number) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, facadeUniforms, { fFloor0: { value: shift } })
    shader.vertexShader = replace(replace(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_HEAD}`),
      '#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`)
    let f = replace(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
    f = replace(f, '#include <map_fragment>', FRAGMENT_BODY)
    f = replace(f, '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = fRough;')
    f = replace(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fEmit;')
    shader.fragmentShader = f
  }
  material.customProgramCacheKey = () => 'world-facade'
}
