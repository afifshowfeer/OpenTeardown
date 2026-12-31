import { DataTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, RGFormat, ShaderChunk, SpotLight } from 'three'
import type { Headlamps, LampThrow } from '@openteardown/drive/drive/driveVehicle.ts'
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
 *
 * A second spot at the tail, with no picture, is the rear lamps' light on the road behind: red from the tail, brake and fog
 * lamps, white from the reversing lamps. It is lit only by night (`dusk.rear`), so by day it too is one test.
 *
 * A vehicle with more lamps (the truck: roof, fog, work, beacons, indicators) names them (`LampThrow`), and each is one more spot like
 * the tail's, all passed over by the same one test while none is lit. What three's own light has no use for here carries the rest: the
 * beam's blue is how far its two lamps are apart, its `decay` whether any other spot is lit, theirs what is added to the distance squared.
 */

/** Where the light comes from: between the headlamps, just ahead of their lenses, model axes, m. */
const NOSE = { y: 0.62, z: 2.06 }
/** The rear lamps' light: from just behind the tail lamps, aimed back and down at the road. */
const TAIL = { y: 0.84, z: -2.08, aim: { y: -3.2, z: -10 } }
const REAR_REACH = 16
const REAR_CONE = 62
/**
 * How much of the rear light each lamp gives, with the brake lamps at full as 1: the tail lamps (and the brake lamps' glow with
 * them) a fifth, the fog lamp a little less than the brake lamps, the reversing lamps more, in white.
 */
export const REAR_SHARE = { tail: 0.12, brake: 1, fog: 0.7, reverse: 1.2 }
const RED = { r: 1, g: 0.02, b: 0.015 }
const REVERSE = { r: 0.92, g: 0.96, b: 1 }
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
		float apart = spotLights[ 0 ].color.b / vSpotLightCoord[ 0 ].w;
		float beam = 0.0;
		if ( lampAway < spotLights[ 0 ].distance ) {
			for ( int side = 0; side < 2; side ++ ) {
				vec2 at = beamAt + vec2( side == 0 ? apart : - apart, 0.0 );
				vec2 rim = 1.0 - smoothstep( 0.36, 0.5, abs( at - 0.5 ) );
				beam += rim.x * rim.y * dot( textureLod( spotLightMap[ 0 ], at, 0.0 ).rg, spotLights[ 0 ].color.rg );
				if ( apart == 0.0 ) break;
			}
			if ( apart > 0.0 ) beam *= 0.5;
		}
		if ( beam > 0.0 ) {
			directLight.direction = toLamp / lampAway;
			directLight.color = ${COLOUR} * beam * ( 1.0 - smoothstep( 0.6, 1.0, lampAway / spotLights[ 0 ].distance ) ) / ( lampAway * lampAway + ${NEAR} );
			directLight.visible = true;
			RE_Direct( directLight, geometryPosition, normalize( geometryNormal + ${GRAIN} * directLight.direction ), geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
	#if ( NUM_SPOT_LIGHTS > 1 )
	if ( spotLights[ 0 ].decay > 0.0 ) for ( int i = 1; i < NUM_SPOT_LIGHTS; i ++ ) {
		if ( spotLights[ i ].color.r <= 0.0 ) continue;
		vec3 toTail = spotLights[ i ].position - geometryPosition;
		float tailAway = length( toTail );
		directLight.direction = toTail / tailAway;
		float cone = smoothstep( spotLights[ i ].coneCos, spotLights[ i ].penumbraCos, dot( directLight.direction, spotLights[ i ].direction ) );
		if ( tailAway < spotLights[ i ].distance && cone > 0.0 ) {
			directLight.color = spotLights[ i ].color * cone * ( 1.0 - smoothstep( 0.4, 1.0, tailAway / spotLights[ i ].distance ) ) / ( tailAway * tailAway + spotLights[ i ].decay );
			directLight.visible = true;
			RE_Direct( directLight, geometryPosition, normalize( geometryNormal + ${GRAIN} * directLight.direction ), geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
	#endif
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
function beamTexture({ dipped, main }: Pick<Headlamps, 'dipped' | 'main'>) {
  const pictures = [dipped, main].map((beam) => beamPicture(beam, BEAM_CONE, PICTURE))
  const data = new Uint16Array(PICTURE * PICTURE * 2)
  for (let i = 0; i < PICTURE * PICTURE; i++) pictures.forEach((p, c) => (data[i * 2 + c] = DataUtils.toHalfFloat(p[i])))
  const t = new DataTexture(data, PICTURE, PICTURE, RGFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

export class HeadlampBeam {
  readonly light: SpotLight
  /** The rear lamps' light on the road behind. Without a picture, so it comes second among the spot lights (three puts those with one first). */
  readonly rear: SpotLight
  /** The vehicle's other lamps, in the order of `throws`. */
  readonly others: SpotLight[]
  private readonly throws: readonly LampThrow[]
  private readonly picture: DataTexture
  /** The headlamps' distance from the middle, in the picture's width at 1 m. */
  private readonly apart: number

  constructor({ headlamps, throws = [] }: { headlamps?: Headlamps; throws?: readonly LampThrow[] } = {}) {
    this.picture = beamTexture(headlamps ?? { dipped: dippedBeam, main: mainBeam })
    this.apart = (0.5 * (headlamps?.apart ?? 0)) / Math.tan((BEAM_CONE * Math.PI) / 180)
    this.throws = throws
    const light = new SpotLight(0x000000, 1, REACH, (BEAM_CONE * Math.PI) / 180)
    light.name = 'Headlamp_Beam'
    light.map = this.picture
    this.light = light
    this.rear = new SpotLight(0x000000, 1, REAR_REACH, (REAR_CONE * Math.PI) / 180, 0.55)
    this.rear.name = 'Rear_Lamps_Light'
    this.rear.decay = 1
    this.others = throws.map((t) => {
      const s = new SpotLight(0x000000, 1, t.reach, (t.cone * Math.PI) / 180, t.soft, t.near)
      s.name = `Lamp_Light_${t.name}`
      return s
    })
  }

  /** Every light, the beam first. */
  get all() { return [this.light, this.rear, ...this.others] }

  /** Every light on, for the warm-up's one frame: a graphics driver may put off work until a shader first takes a new path. */
  warm() {
    this.light.color.setRGB(1, 1, this.apart)
    this.light.decay = 1
    for (const s of [this.rear, ...this.others]) s.color.setRGB(1, 0.02, 0.02)
  }

  /**
   * Follows the car and its lamps; `candela`: how strong a full beam is; `rear`: the brake lamps' light on the road behind; `at`: where
   * another vehicle has its lamps (left out, the car's).
   */
  update(lamps: LampOutput, candela: number, rear = 0, at?: { nose: { y: number; z: number }; tail: { y: number; z: number } }) {
    const nose = at?.nose ?? NOSE, tail = at?.tail ?? TAIL
    const { light } = this
    light.color.setRGB(lamps.LitDipped * candela, lamps.LitMain * candela * MAIN, this.apart)
    light.position.set(0, nose.y, nose.z).applyMatrix4(carBody)
    light.target.position.set(0, nose.y, nose.z + 10).applyMatrix4(carBody)
    // The picture rolls with the car.
    light.shadow.camera.up.setFromMatrixColumn(carBody, 1)

    const red = rear * (REAR_SHARE.tail * lamps.LitTail + REAR_SHARE.brake * lamps.LitBrakeHigh + REAR_SHARE.fog * lamps.LitFog)
    const white = rear * REAR_SHARE.reverse * lamps.LitReverse
    this.rear.color.setRGB(red * RED.r + white * REVERSE.r, red * RED.g + white * REVERSE.g, red * RED.b + white * REVERSE.b)
    this.rear.position.set(0, tail.y, tail.z).applyMatrix4(carBody)
    this.rear.target.position.set(0, tail.y + TAIL.aim.y, tail.z + TAIL.aim.z).applyMatrix4(carBody)
    let lit = red + white > 0
    this.others.forEach((s, i) => {
      const { at: [x, y, z], aim, colour: [r, g, b] } = this.throws[i]
      s.color.setRGB(rear * r, rear * g, rear * b)
      s.position.set(x, y, z).applyMatrix4(carBody)
      s.target.position.set(x + aim[0], y + aim[1], z + aim[2]).applyMatrix4(carBody)
      lit ||= s.color.r > 0
    })
    light.decay = lit ? 1 : 0
  }

  dispose() {
    this.picture.dispose()
    this.light.dispose()
    this.rear.dispose()
    for (const s of this.others) s.dispose()
  }
}
