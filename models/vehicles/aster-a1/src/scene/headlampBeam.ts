import { DataTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, RGFormat, ShaderChunk, SpotLight } from 'three'
import { BEAM_CONE, beamPicture, dippedBeam, mainBeam } from '../sim/beams.ts'
import type { LampOutput } from '../sim/lights.ts'
import { replace } from './shaderPatch.ts'

/**
 * The headlamps' light on the island (docs/CAR_REVAMP.md 8.4): one spot light at the nose that throws a picture of the beams
 * (sim/beams.ts). It is made with the island and stays there, dark when the lamps are out: adding or hiding a light makes
 * three.js rebuild every shader, which freezes the picture. No shadows.
 *
 * Dipped and main are two channels of one picture, and the light's "colour" carries how bright each is (red dipped, green
 * main), so a change of beam changes two numbers and no texture.
 *
 * `beamLight` puts our own reading of that light in place of three's in every lit shader of the island. A dark beam is one test
 * of two numbers, so by day it costs nothing and adds nothing.
 */

/** Where the light comes from: between the headlamps, just ahead of their lenses, model axes, m. */
const NOSE = { y: 0.62, z: 2.06 }
/** It fades out over the last part of this distance, m. */
const REACH = 190
const PICTURE = 512
/** A headlamp's light (an LED's), as a colour. */
const COLOUR = 'vec3( 0.95, 0.97, 1.0 )'
/**
 * Roads, soil and leaves are rough: their grains stand up and face the lamps, where a flat sheet lit from 0.6 m up would go dark
 * within a few metres. This leans every surface a little towards the light.
 */
const GRAIN = 0.16

/**
 * Added to the distance squared, m²: without it the first metres of road burn out long before the far end shows. A real lamp holds its
 * light back there, and the eye does the rest.
 */
const NEAR = '100.0'
/** Main beam beside dipped: its picture peaks at about the same, a real one at two or three times as much. */
const MAIN = 2.6

const LIGHTS = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'
/** three's spot lights switched off, and ours before them. */
const BEAM = `#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	if ( spotLights[ 0 ].color.r + spotLights[ 0 ].color.g > 0.0 && vSpotLightCoord[ 0 ].w > 0.0 ) {
		vec2 beamAt = vSpotLightCoord[ 0 ].xy / vSpotLightCoord[ 0 ].w;
		vec3 toLamp = spotLights[ 0 ].position - geometryPosition;
		float lampAway = length( toLamp );
		vec2 rim = 1.0 - smoothstep( 0.36, 0.5, abs( beamAt - 0.5 ) );
		if ( lampAway < spotLights[ 0 ].distance && rim.x * rim.y > 0.0 ) {
			float beam = dot( textureLod( spotLightMap[ 0 ], beamAt, 0.0 ).rg, spotLights[ 0 ].color.rg );
			directLight.direction = toLamp / lampAway;
			directLight.color = ${COLOUR} * beam * rim.x * rim.y * ( 1.0 - smoothstep( 0.6, 1.0, lampAway / spotLights[ 0 ].distance ) ) / ( lampAway * lampAway + ${NEAR} );
			directLight.visible = true;
			RE_Direct( directLight, geometryPosition, normalize( geometryNormal + ${GRAIN} * directLight.direction ), geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
#endif
#if 0`

/** three's light loop with the headlamps' beam in place of its spot lights. */
export const beamLight = (lights: string) => replace(lights, LIGHTS, BEAM)

/** Lights everything drawn from now on by the beam; returns what puts three's own lights back. */
export function useBeam() {
  const own = ShaderChunk.lights_fragment_begin
  ShaderChunk.lights_fragment_begin = beamLight(own)
  return () => void (ShaderChunk.lights_fragment_begin = own)
}

/** Where the car's body is in the scene: the test drive's rig writes it every frame, and the beam dips and rolls with it. */
export const carBody = new Matrix4()

/** Dipped in red, main in green. */
function beamTexture() {
  const pictures = [dippedBeam, mainBeam].map((beam) => beamPicture(beam, BEAM_CONE, PICTURE))
  const data = new Uint16Array(PICTURE * PICTURE * 2)
  for (let i = 0; i < PICTURE * PICTURE; i++) pictures.forEach((p, c) => (data[i * 2 + c] = DataUtils.toHalfFloat(p[i])))
  const t = new DataTexture(data, PICTURE, PICTURE, RGFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

export class HeadlampBeam {
  readonly light: SpotLight
  private readonly picture = beamTexture()

  constructor() {
    const light = new SpotLight(0x000000, 1, REACH, (BEAM_CONE * Math.PI) / 180)
    light.name = 'Headlamp_Beam'
    light.map = this.picture
    this.light = light
  }

  /** Both beams on, for the warm-up's one frame: a graphics driver may put off work until a shader first takes a new path. */
  warm() {
    this.light.color.setRGB(1, 1, 0)
  }

  /** Follows the car and its lamps; `candela`: how strong a full beam is. */
  update(lamps: LampOutput, candela: number) {
    const { light } = this
    light.color.setRGB(lamps.LitDipped * candela, lamps.LitMain * candela * MAIN, 0)
    light.position.set(0, NOSE.y, NOSE.z).applyMatrix4(carBody)
    light.target.position.set(0, NOSE.y, NOSE.z + 10).applyMatrix4(carBody)
    // The picture rolls with the car.
    light.shadow.camera.up.setFromMatrixColumn(carBody, 1)
  }

  dispose() {
    this.picture.dispose()
    this.light.dispose()
  }
}
