/**
 * What the car sounds like (TEST_DRIVE 10, phase 5), worked out from a frame with no audio code so it can be
 * tested: the engine's note follows its revs and load, the tyres squeal past their grip on hard ground and crunch
 * on loose ground, the road and the wind grow with speed (turning over on the starter is the engine's own sound, quieter).
 * `scene/carSound.ts` plays these levels through Web Audio.
 */

/**
 * The engine is an inline three (docs/ENGINE_RIG.md): a four-stroke three fires one and a half times a crankshaft
 * turn, so its note's firing frequency is rpm / 40 Hz. (The physical model in engineVoice.ts gets this from the
 * firing angles; the oscillator engine, used only where AudioWorklet is missing, needs it written down.)
 */
export const FIRINGS_PER_REV = 1.5

/** Surfaces (world/export/surface.json ids) the tyres squeal on; the rest are loose and crunch instead. */
export const HARD_SURFACES = new Set([1, 2, 3, 4, 10, 12])

export const SOUND = {
  /** Engine: quiet at idle with the throttle shut, loud at full load. */
  engine: { idle: 0.16, load: 0.5, rpm: 0.18 },
  /** Lowpass on the engine note: brighter with load and revs, Hz. */
  tone: { base: 380, load: 2200, perRpm: 0.35 },
  /** Tyre squeal: from this slip angle (rad) or wheel slip ratio, full this much beyond it. */
  squeal: { angle: 0.07, ratio: 0.12, range: 0.12, pitch: 780 },
  /** Loose ground under rolling tyres: full at this speed, m/s; its band by surface, Hz (phase 7). */
  crunch: { full: 15 },
  /** Gravel rattling in the arches and under the floor: full at this speed, m/s. */
  rattle: { full: 12 },
  /** Road roar and wind: full at these speeds, m/s. */
  road: { full: 35 },
  wind: { full: 45 },
}

/**
 * Where the noise of tyres on loose ground sits, by surface (world revamp phase 7, *provisional*): gravel bright, dirt and
 * forest duller, grass a soft swish, sand a hiss, mud a low squelch. Surfaces not listed use `CRUNCH_HZ_DEFAULT`.
 */
export const CRUNCH_HZ: Record<number, number> = { 5: 2300, 14: 2000, 6: 950, 9: 750, 8: 3200, 11: 1700, 7: 380, 13: 500 }
const CRUNCH_HZ_DEFAULT = 1400
/** Surfaces whose stones rattle (gravel, the escape lane, broken asphalt), with how much. */
export const RATTLE: Record<number, number> = { 5: 1, 14: 1, 4: 0.35, 6: 0.25 }
/** How loud each loose surface is under a rolling tyre, against gravel's 1. */
const CRUNCH_LEVEL: Record<number, number> = { 8: 0.45, 9: 0.7, 11: 0.6, 7: 0.8 }

/** The levels (0 to 1) and pitches the sound engine sets each frame. */
export interface SoundMix {
  /** The revs, the engine's load (0 to 1) and whether fuel is burning, for the physical model. */
  rpm: number
  load: number
  throttle: number
  firing: boolean
  /** Engine note fundamental, Hz, and its loudness and filter cutoff (Hz), for the oscillator engine. */
  engineHz: number
  engine: number
  tone: number
  /** Tyre squeal level and pitch, Hz. */
  squeal: number
  squealHz: number
  /** Tyres on loose ground, and where the noise sits, Hz. */
  crunch: number
  crunchHz: number
  /** Gravel rattling. */
  rattle: number
  road: number
  wind: number
}

export const newMix = (): SoundMix => ({ rpm: 0, load: 0, throttle: 0, firing: false, engineHz: 0, engine: 0, tone: SOUND.tone.base, squeal: 0, squealHz: SOUND.squeal.pitch, crunch: 0, crunchHz: CRUNCH_HZ_DEFAULT, rattle: 0, road: 0, wind: 0 })

/** The parts of a frame the sound reads (TestDriveFrame has them all). */
export interface SoundFrame {
  rpm: number
  engine: 'off' | 'cranking' | 'running'
  engineTorque: number
  pedals: { throttle: number }
  speed: number
  slip: ArrayLike<number>
  slipAngle: ArrayLike<number>
  load: ArrayLike<number>
  grounded: ArrayLike<number>
  surface: ArrayLike<number>
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** Engine torque that counts as full load, N·m (the engine makes about 112 at its peak). */
const FULL_TORQUE = 110

/** Works out the mix for a frame. Allocates nothing. */
export function soundMix(f: SoundFrame, out: SoundMix = newMix()): SoundMix {
  const rpm = Math.max(0, f.rpm)
  const running = f.engine === 'running'
  // Load: the throttle while the engine pulls, a little on the overrun so a closed throttle still sounds alive.
  const load = running ? clamp01(Math.max(f.pedals.throttle * 0.6, f.engineTorque / FULL_TORQUE)) : 0
  out.rpm = rpm
  out.load = load
  out.throttle = running ? clamp01(f.pedals.throttle) : 0
  out.firing = running
  out.engineHz = (rpm / 60) * FIRINGS_PER_REV
  const revs = clamp01(rpm / 6400)
  out.engine = running ? SOUND.engine.idle + SOUND.engine.load * load + SOUND.engine.rpm * revs : f.engine === 'cranking' ? 0.1 : 0
  out.tone = SOUND.tone.base + SOUND.tone.load * load + SOUND.tone.perRpm * rpm

  const speed = Math.abs(f.speed)
  let squeal = 0
  let loose = 0
  let wheels = 0
  let looseLevel = 0
  let hz = 0
  let rattle = 0
  for (let i = 0; i < 4; i++) {
    if (!f.grounded[i]) continue
    wheels++
    const share = clamp01(f.load[i] / 3500)
    if (HARD_SURFACES.has(f.surface[i])) {
      const over = Math.max(
        (Math.abs(f.slipAngle[i]) - SOUND.squeal.angle) / SOUND.squeal.range,
        (Math.abs(f.slip[i]) - SOUND.squeal.ratio) / SOUND.squeal.range,
      )
      // Nothing squeals below walking pace.
      squeal = Math.max(squeal, clamp01(over) * share * clamp01((speed - 1) / 3))
    } else {
      loose++
      looseLevel += CRUNCH_LEVEL[f.surface[i]] ?? 1
      hz += CRUNCH_HZ[f.surface[i]] ?? CRUNCH_HZ_DEFAULT
    }
    rattle += RATTLE[f.surface[i]] ?? 0
  }
  out.squeal = squeal
  out.squealHz = SOUND.squeal.pitch * (1 + 0.15 * squeal)
  out.crunch = wheels ? (looseLevel / wheels) * clamp01(speed / SOUND.crunch.full) : 0
  if (loose) out.crunchHz = hz / loose
  out.rattle = wheels ? (rattle / wheels) * clamp01(speed / SOUND.rattle.full) : 0
  out.road = wheels ? (1 - loose / wheels) * clamp01(speed / SOUND.road.full) : 0
  out.wind = clamp01(speed / SOUND.wind.full) ** 2
  return out
}

/** What the listener hears of the car from where the camera is: each engine source's share, and the distance's toll. */
export interface ListenerMix {
  exhaust: number
  intake: number
  block: number
  /** Gain for distance (1 within `near` m, then falling as 1/r) and a lowpass for the air and the body, Hz. */
  gain: number
  cutoff: number
}

export const LISTENER = {
  /** The chase camera's distance: nothing is lost this close. */
  near: 7,
  /** In the cabin (bonnet camera): the exhaust is at the far end of the car, the engine through the bulkhead. */
  cabin: { exhaust: 0.4, intake: 0.75, block: 0.7, cutoff: 2200 },
  /** The air takes the highs over long distances: cutoff = air / (1 + d / airRange), Hz. */
  air: 18000,
  airRange: 45,
}

export const newListener = (): ListenerMix => ({ exhaust: 1, intake: 0.4, block: 0.4, gain: 1, cutoff: LISTENER.air })

/**
 * The mix for a listener `distance` m from the car, `behind` the cosine of the angle between the car's rear and the
 * direction to the listener (1 straight behind, where the tailpipe points, −1 straight ahead, by the intake and the
 * engine), or in the cabin.
 */
export function listenerMix(cabin: boolean, distance: number, behind: number, out: ListenerMix = newListener()) {
  if (cabin) {
    out.exhaust = LISTENER.cabin.exhaust
    out.intake = LISTENER.cabin.intake
    out.block = LISTENER.cabin.block
    out.gain = 1
    out.cutoff = LISTENER.cabin.cutoff
    return out
  }
  const b = clamp01((behind + 1) / 2)
  out.exhaust = 0.35 + 0.65 * b
  out.intake = 0.25 + 0.55 * (1 - b)
  out.block = 0.3 + 0.45 * (1 - b)
  const d = Math.max(0.5, distance)
  out.gain = d <= LISTENER.near ? 1 : LISTENER.near / d
  out.cutoff = LISTENER.air / (1 + d / LISTENER.airRange)
  return out
}
