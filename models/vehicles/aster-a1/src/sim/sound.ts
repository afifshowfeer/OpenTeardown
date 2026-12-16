/**
 * What the car sounds like (TEST_DRIVE 10, phase 5), worked out from a frame with no audio code so it can be
 * tested: the engine's note follows its revs and load, the tyres squeal past their grip on hard ground and crunch
 * on loose ground, the road and the wind grow with speed, and the starter whirrs while the key is turned.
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
  /** Loose ground under rolling tyres: full at this speed, m/s. */
  crunch: { full: 15 },
  /** Road roar and wind: full at these speeds, m/s. */
  road: { full: 35 },
  wind: { full: 45 },
  /** The starter motor's whirr, Hz. */
  starter: 190,
}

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
  /** The starter motor. */
  starter: number
  /** Tyre squeal level and pitch, Hz. */
  squeal: number
  squealHz: number
  /** Tyres on loose ground. */
  crunch: number
  road: number
  wind: number
}

export const newMix = (): SoundMix => ({ rpm: 0, load: 0, throttle: 0, firing: false, engineHz: 0, engine: 0, tone: SOUND.tone.base, starter: 0, squeal: 0, squealHz: SOUND.squeal.pitch, crunch: 0, road: 0, wind: 0 })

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
  out.starter = f.engine === 'cranking' ? 0.5 : 0

  const speed = Math.abs(f.speed)
  let squeal = 0
  let loose = 0
  let wheels = 0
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
    }
  }
  out.squeal = squeal
  out.squealHz = SOUND.squeal.pitch * (1 + 0.15 * squeal)
  out.crunch = wheels ? (loose / wheels) * clamp01(speed / SOUND.crunch.full) : 0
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
