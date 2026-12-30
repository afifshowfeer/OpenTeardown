import { autoStart, chip, GRAPHICS, KEEP, thisDevice, useGraphicsPrefs, type Graphics, type GraphicsChoice, type GraphicsLevel, type Learned } from './graphics.ts'

/**
 * Auto that fits each device (perf revamp phase 7b, decision 16): the graphics levels split into settings, set out as a
 * ladder of rungs from a floor below Light to Full, and a governor that climbs and descends it one rung at a time from the
 * frame times. Pure arithmetic: the rules are tested with made-up frame times (tests/quality.test.ts).
 *
 * The ladder buys settings best value first (*provisional*: the order is judged from phase 7's figures and by eye, not yet
 * from a measured cost of each): between Light and Medium the sun's shadows come first (the sharper, wider map is seen at
 * once round the car), then the trees' nearer versions further out, then the grass and the small things by the road.
 * Sharpness is not on the ladder: dynamic resolution (graphics.ts) moves it within each rung, and the governor only climbs
 * when it is at its top. What a rung changes is live: the pixel ratio's range, the shadow map, the scatter's distances,
 * the grass, the small things. Textures (half size) and leaves' edges stay as chosen when the island opened.
 */

export interface Rung extends Graphics {
  /** The rung's name, as Show performance says it. */
  name: string
}

const light = GRAPHICS.light
const medium = GRAPHICS.medium

/** From least to most. */
export const RUNGS: readonly Rung[] = [
  // Below Light, for phones that cannot hold 30 a second there (section 0's one exception): the same settings lower still.
  {
    ...light, name: 'floor', car: 0.014, maxDpr: 1, minDpr: 0.6, shadowMap: 512, shadowSize: 30, near: 0.3, mid: 0.4, far: 0.65, plants: 0.6,
    thinFrom: 120, thinTo: 0.25, details: 200,
    grass: { squares: [[1000, 12], [700, 30]], flowers: [[300, 18]], trail: 8, blades: 3 },
  },
  { ...light, name: 'light' },
  { ...light, name: 'light, shadows', shadowMap: medium.shadowMap, shadowSize: medium.shadowSize },
  { ...light, name: 'light, shadows, trees', shadowMap: medium.shadowMap, shadowSize: medium.shadowSize, near: medium.near, mid: medium.mid, far: medium.far, plants: medium.plants, thinFrom: medium.thinFrom, thinTo: medium.thinTo },
  { ...medium, name: 'medium' },
  { ...GRAPHICS.full, name: 'full' },
]

export const rungIndex = (name: string | undefined) => RUNGS.findIndex((r) => r.name === name)
/** The rung a level starts from. */
export const rungOf = (level: GraphicsLevel) => rungIndex(level)

/** A frame on time is within this much of the aim, a late one this much over. */
const ON_TIME = 1.05
const LATE = 1.12
/** Below this share of the frame on the main thread, the graphics chip is what holds frames up. */
const CPU_SHARE = 0.6
/** Seconds on time with sharpness to spare before a rung up is tried: at first (the start-up test), then normally, at most. */
const FIRST_TRY = 2
const TRY = 8
const MOST_WAIT = 160
/** Seconds a try must hold, and of late frames in it before it is undone. */
const HOLD = 4
const UNDO_AFTER = 0.75
/** Seconds of late frames with no sharpness left before a rung down (long enough that heat steps down gently). */
const DOWN_AFTER = 6
/** Frames later than `FAR` times the aim are no matter of a warm chip: the start was wrong, so down it goes this soon, s, and two at once if worse still. */
const FAR = 1.6
const WORSE = 2.2
const DOWN_AT_ONCE = 1.5
/** Never two changes closer than this, s. */
const GAP = 1

export interface FrameIn {
  /** The frame's time and the main thread's busy time in it, ms. */
  ms: number
  cpuMs: number
  /** The frame time aimed for, ms (the frame pacer's: 60, 40 or 30 a second). */
  aim: number
  /** Dynamic resolution is at the top of its range (there is no sharpness to win back before buying more). */
  sharpAtTop: boolean
  /** Frames are late with no sharpness left to give (DynamicResolution.struggling). */
  struggling: boolean
}

/**
 * The governor: climbs a rung after some seconds on time with sharpness at its top and the main thread not the limit,
 * keeps it if frames stay on time for a few seconds, else undoes it and waits twice as long before trying it again (a change
 * that was undone is not tried again for a while); descends a rung after seconds of late frames with no sharpness left.
 * Never two changes within a second. `reason` says why it stands where it does, for Show performance.
 */
export class Governor {
  rung: number
  readonly top: number
  reason = 'starting'
  /** The graphics chip or the processor, as last judged. */
  limit: 'graphics chip' | 'processor' = 'graphics chip'
  private avg: number
  private aim: number
  private cpu = 0
  private onTimeFor = 0
  private lateFor = 0
  private strugglingFor = 0
  private sinceChange = 0
  private wait = FIRST_TRY
  /** The rung tried (now held on trial), or −1. */
  private trying = -1
  /** Per rung, seconds before it may be tried again. */
  private readonly barred: number[]

  constructor(start: number, top = RUNGS.length - 1, aim = 1000 / 60) {
    this.top = top
    this.rung = Math.max(0, Math.min(top, start))
    this.avg = aim
    this.aim = aim
    this.barred = RUNGS.map(() => 0)
  }

  get name() { return RUNGS[this.rung].name }

  /** Why it stands where it does: the last change's reason for a while, then what holds it there now. */
  get why() {
    if (this.sinceChange < 10 || this.trying >= 0) return this.reason
    if (this.rung === this.top) return 'the top rung holds'
    if (this.limit === 'processor' || this.cpu >= CPU_SHARE * this.aim) return 'the processor is busy: no room to climb'
    if (this.lateFor > 0 || this.avg > this.aim * ON_TIME) return 'frames late: the graphics chip limits'
    if (this.barred[this.rung + 1] > 0) return `${RUNGS[this.rung + 1].name} was too much: tried again later`
    return 'on time: sharpness first, then the next rung'
  }

  /** A frame; returns the new rung when it changes, else null. */
  frame(f: FrameIn): number | null {
    if (f.ms > 250) return null
    const s = f.ms / 1000
    this.aim = f.aim
    this.avg += (f.ms - this.avg) * 0.1
    this.cpu += (Math.min(f.cpuMs, f.ms) - this.cpu) * 0.1
    this.sinceChange += s
    for (let i = 0; i < this.barred.length; i++) this.barred[i] = Math.max(0, this.barred[i] - s)
    this.limit = this.cpu >= CPU_SHARE * this.avg ? 'processor' : 'graphics chip'
    const onTime = this.avg < f.aim * ON_TIME
    this.onTimeFor = onTime && f.sharpAtTop && this.cpu < CPU_SHARE * f.aim ? this.onTimeFor + s : 0
    this.lateFor = this.avg > f.aim * LATE ? this.lateFor + s : 0
    this.strugglingFor = f.struggling ? this.strugglingFor + s : 0
    if (this.sinceChange < GAP) return null

    // A try that made frames late is undone, and that rung waits.
    if (this.trying >= 0) {
      if (this.lateFor >= UNDO_AFTER) {
        const tried = RUNGS[this.trying].name
        this.wait = Math.min(MOST_WAIT, Math.max(TRY, this.wait * 2))
        this.barred[this.trying] = this.wait
        this.trying = -1
        this.reason = `${tried} was too much for the ${this.limit}`
        return this.set(this.rung - 1)
      }
      if (this.sinceChange >= HOLD) {
        this.trying = -1
        this.wait = Math.max(this.wait, TRY)
        this.reason = this.rung === this.top ? 'the top rung holds' : `${this.name} holds`
      }
      return null
    }
    if (this.strugglingFor >= (this.avg > f.aim * FAR ? DOWN_AT_ONCE : DOWN_AFTER) && this.rung > 0) {
      this.reason = `frames late: the ${this.limit} limits`
      this.wait = Math.max(this.wait, TRY)
      return this.set(Math.max(0, this.rung - (this.avg > f.aim * WORSE ? 2 : 1)))
    }
    const up = this.rung + 1
    if (up <= this.top && this.onTimeFor >= this.wait && this.barred[up] <= 0) {
      this.trying = up
      this.reason = `room to spare: trying ${RUNGS[up].name}`
      return this.set(up)
    }
    return null
  }

  /** Frames come at another rate now (the pacer): what was measured says nothing about the new one. */
  restart(aim: number) {
    this.avg = aim
    this.onTimeFor = this.lateFor = this.strugglingFor = 0
  }

  private set(rung: number) {
    this.rung = rung
    this.sinceChange = this.onTimeFor = this.lateFor = this.strugglingFor = 0
    return rung
  }
}

/** What Show performance says: the rung, the frame rate held and why ("graphics chip limits, shadows 1024, grass 4,600"). */
export function describe(rung: Rung, perSecond: number, reason: string) {
  const blades = rung.grass.squares.reduce((n, [count]) => n + count * rung.grass.blades, 0)
  return `Auto: ${rung.name}, ${Math.round(perSecond)} a second; ${reason}; shadows ${rung.shadowMap}, grass ${blades.toLocaleString('en-GB')}`
}

/**
 * A frame's time as the resolution and the governor should take it, ms. They leave out a gap of over a quarter of a second (a hidden
 * tab, a stall); but where such frames keep coming the device is that slow, and must not be left where it is.
 */
export class LongFrames {
  private run = 0
  take(ms: number) {
    this.run = ms > 250 ? this.run + 1 : 0
    return this.run >= 3 && ms < 3000 ? 250 : ms
  }
}

/** The rung this device is to be drawn on now. */
export const rungNow = () => {
  const { graphics, learned } = useGraphicsPrefs.getState()
  return currentRung(graphics, learned, chip())
}

/**
 * The rung to draw now: the chosen level's own, or on Auto the rung learned on this chip lately (where the last visit's
 * governor stood), else the one Auto picks for the device (graphics.ts `autoStart`).
 */
export function currentRung(choice: GraphicsChoice, learned: Learned | null, chipName: string, now = Date.now()): Rung {
  if (choice !== 'auto') return RUNGS[rungOf(choice)] ?? RUNGS[RUNGS.length - 1]
  const kept = learned && learned.chip === chipName && now - learned.on < KEEP ? rungIndex(learned.rung) : -1
  return RUNGS[kept >= 0 ? kept : rungIndex(autoStart(thisDevice()).rung)]
}
