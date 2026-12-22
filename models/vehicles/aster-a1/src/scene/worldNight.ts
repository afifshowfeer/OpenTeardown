import { ShaderChunk } from 'three'
import { isSystemCamera, type CameraMode } from '../sim/testDriveStore.ts'
import { replace } from './shaderPatch.ts'

/**
 * Night on the island (docs/CAR_REVAMP.md 8.5), by film's "day for night": the sun stays where it is, as the island's baked
 * shadows need it to, and stands for the moon. The exposure drops, so sky, haze, sea, land and shadows darken together, and
 * what is left dim turns towards the grey-blue that eyes see by moonlight, while whatever a lamp lights keeps its colours.
 *
 * Both hang on the exposure alone (three's `toneMappingExposure`): at 1, by day, the shaders do exactly what they did, and the
 * fade changes numbers, never a shader.
 */

export const NIGHT = {
  /** The exposure by night; 1 by day. */
  exposure: 0.1,
  /** With a camera that looks through the body the parts matter more than the dark: as if by an inspection lamp. */
  inside: 0.4,
  /** How long dusk and dawn take, s. */
  fade: 1.5,
  /** The headlamps' strength by day and by night, candela: next to nothing beside the sun, then enough to drive by. */
  beam: [25, 110000],
  /** How much wider a lamp's glare is in the dark. */
  glare: 1.7,
  /** The rear lamps' light on the road behind by night, in the beam's units; none by day, where it could not be seen. */
  rear: 300,
} as const

const between = (day: number, night: number, amount: number) => day * (night / day) ** amount

/** How dark it is now (0 day, 1 night) and what follows from it. World.tsx moves it on; the car's lamps read it. */
export const dusk = {
  amount: 0,
  /** What a lamp's faces are multiplied by to look as bright as by day. */
  lamps: 1,
  glare: 1,
  beam: NIGHT.beam[0] as number,
  rear: 0,
}

/** Moves the dusk on by `dt` s towards night or day, or (`at` once) straight there. */
export function moveDusk(night: boolean, dt: number, at = false) {
  const to = night ? 1 : 0
  const step = at ? 1 : dt / NIGHT.fade
  dusk.amount = Math.min(1, Math.max(0, dusk.amount + Math.min(step, Math.abs(to - dusk.amount)) * Math.sign(to - dusk.amount)))
  dusk.lamps = 1 / between(1, NIGHT.exposure, dusk.amount)
  dusk.glare = 1 + (NIGHT.glare - 1) * dusk.amount
  dusk.beam = between(NIGHT.beam[0], NIGHT.beam[1], dusk.amount)
  dusk.rear = NIGHT.rear * dusk.amount ** 2
}

/** The exposure for a camera now, as a share of the day's. */
export const exposureFor = (mode: CameraMode) => between(1, isSystemCamera(mode) ? NIGHT.inside : NIGHT.exposure, dusk.amount)

/** AgX just after the exposure, before its curve. */
const EXPOSED = 'color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;'
/** Puts moonlight into AgX; returns what takes it out again. */
export function useMoonlight() {
  const own = ShaderChunk.tonemapping_pars_fragment
  ShaderChunk.tonemapping_pars_fragment = replace(own, EXPOSED, `if ( toneMappingExposure < 1.0 ) {
		float dark = min( 1.0, log2( toneMappingExposure ) / ${Math.log2(NIGHT.exposure).toFixed(4)} );
		float light = max( color.r, max( color.g, color.b ) ) / 0.07;
		float seen = dot( color, vec3( 0.16, 0.6, 0.24 ) );
		color = mix( color, seen * vec3( 0.66, 0.9, 1.34 ), 0.8 * dark / ( 1.0 + light * light ) );
	}
	${EXPOSED}`)
  return () => void (ShaderChunk.tonemapping_pars_fragment = own)
}
