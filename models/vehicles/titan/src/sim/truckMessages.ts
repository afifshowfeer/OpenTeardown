/**
 * What the truck's parts have to tell the driver after each body step (their `event`s, the engine starting, stalling or
 * switched off, and the truck's own sea and righting events), as the words the test drive shows. Made where the steps
 * run: on the page (driveStore.ts) or in the physics worker (truckWorkerCore.ts, TRUCK.md phase 5), the same way in both.
 */

import { ENGINE_MESSAGES, EngineEvent } from './engine.ts'
import { Assist } from './assists.ts'
import { GEAR_MESSAGES, gearNews, ULTRA_GEAR_MESSAGES } from './gearbox.ts'
import { AIR_MESSAGES } from './air.ts'
import { BRAKE_MESSAGES } from './brakes.ts'
import { CLUTCH_MESSAGES } from './clutch.ts'
import { DRIVE_MESSAGES } from './driveline.ts'
import type { Truck } from './truck.ts'

export class TruckMessages {
  /** The engine's mode after the last step (−1 before the first). */
  private engineMode = -1

  /** After a jump (a new place, a new truck): the engine's mode now, said nothing of. */
  reset(t: Truck) {
    this.engineMode = t.engine.mode
  }

  /** After a body step: each thing to say, in order. */
  after(t: Truck, say: (s: string) => void) {
    const m = (table: Record<number, string>, ev: number) => {
      const text = ev ? table[ev] : undefined
      if (text) say(text)
    }
    m(t.drive.assist === Assist.ultra ? ULTRA_GEAR_MESSAGES : GEAR_MESSAGES, gearNews(t.gearEvents))
    m(AIR_MESSAGES, t.air.event)
    m(BRAKE_MESSAGES, t.brakes.event)
    m(CLUTCH_MESSAGES, t.clutch.event)
    m(DRIVE_MESSAGES, t.driveline.event)
    const mode = t.engine.mode
    if (mode !== this.engineMode) {
      if (this.engineMode === 2 && mode === 0) say(ENGINE_MESSAGES[t.controls.key === 0 ? EngineEvent.switchedOff : EngineEvent.stalled])
      if (mode === 2 && this.engineMode !== -1) say(ENGINE_MESSAGES[EngineEvent.started])
      this.engineMode = mode
    }
    for (const e of t.events) say(e.kind === 'sea' ? 'Back on dry land.' : 'Set back on its wheels.')
  }
}
