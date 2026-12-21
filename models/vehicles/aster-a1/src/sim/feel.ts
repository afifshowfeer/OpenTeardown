/**
 * What a phone that can vibrate lets the player feel: a short buzz for a hard knock (world revamp 6.7) and the engine's
 * beat. Both come from the simulation. No browser code here: src/ui/haptics.ts does the vibrating.
 */

/** How long a phone buzzes for what the car has just done, ms, and the shortest time between two. */
export const BUZZ = { bumpStop: 18, underbody: 35, apart: 140 }

export class Buzz {
  private last = -Infinity

  /** The buzz for this frame's events at real time `now` (ms): 0 for none. */
  next(events: readonly { kind: string }[], now: number): number {
    let ms = 0
    for (const e of events) {
      if (e.kind === 'underbody') ms = Math.max(ms, BUZZ.underbody)
      else if (e.kind === 'bumpStop') ms = Math.max(ms, BUZZ.bumpStop)
    }
    if (!ms || now - this.last < BUZZ.apart) return 0
    this.last = now
    return ms
  }
}

/**
 * The engine's beat. A browser can only switch the phone's motor on and off, and the motor is far too slow for the real
 * firing rate (26 a second at idle, 200 at 6000 rpm), so it gives one pulse per engine cycle (two turns): separate ticks at
 * idle, running together into a hum as the revs rise. The throttle makes each pulse longer, which feels stronger.
 */
export const HUM = {
  /** Below this the engine is standing still, rpm. */
  leastRpm: 150,
  /** Length of a pulse with the throttle shut, and what full throttle adds, ms. */
  pulse: 8,
  throttle: 6,
  /** The most of the time the motor may be on. */
  mostOn: 0.6,
  /** Pulses are sent in runs of about this long, ms: short enough to follow the revs. */
  run: 240,
}

export class EngineHum {
  /** When the next run is due, and when the last pulse of this one ends (real time, ms). */
  private due = -Infinity
  private ends = -Infinity

  /**
   * The next run of pulses (on, off, on ... in ms) if one is due at real time `now`, or null. `timeScale` slows the beat
   * with slow motion.
   */
  next(now: number, rpm: number, throttle: number, timeScale = 1): number[] | null {
    if (now < this.due || !(rpm >= HUM.leastRpm) || !(timeScale > 0)) return null
    const period = 120000 / (rpm * timeScale)
    const on = Math.max(1, Math.round(Math.min(HUM.pulse + HUM.throttle * throttle, HUM.mostOn * period)))
    const count = Math.max(1, Math.round(HUM.run / period))
    const run: number[] = []
    // Whole milliseconds only, rounded from the start of the run so the beat stays true.
    for (let k = 0; k < count; k++) {
      if (k) run.push(Math.round(k * period) - Math.round((k - 1) * period) - on)
      run.push(on)
    }
    this.due = now + count * period
    this.ends = now + Math.round((count - 1) * period) + on
    return run
  }

  /** Something else has the motor for `ms`: the beat waits for it, and a little longer so that it stands out. */
  hold(now: number, ms: number) {
    this.due = now + ms + 60
    this.ends = -Infinity
  }

  /** Stops the beat; true if a run was still playing and has to be cut off. */
  stop(now: number): boolean {
    const playing = now < this.ends
    this.due = this.ends = -Infinity
    return playing
  }
}
