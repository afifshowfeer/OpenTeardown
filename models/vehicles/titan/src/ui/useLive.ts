import { useEffect, useState } from 'react'
import { currentDriver, currentTruck, useDrive } from '../sim/driveStore.ts'
import { LAMP_KINDS, newLevels, truckLevels, type LampLevels } from '../sim/lamps.ts'
import { truckNight } from '../scene/truckNight.ts'
import type { Driver } from '../sim/driveHand.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * A few figures of the truck and its driver for a control's drawing, read about sixteen times a second; the control is drawn
 * again only when one of them has changed. (The dashboard writes itself into the page each frame instead: Hud.tsx.)
 */
export function useLive<T extends Record<string, number | string | boolean>>(read: (t: Truck, d: Driver) => T, none: T): T {
  const [now, setNow] = useState(none)
  useEffect(() => {
    const look = () => {
      const t = currentTruck()
      if (!t) return
      const next = read(t, currentDriver())
      setNow((was) => (Object.keys(next).every((k) => was[k] === next[k]) ? was : next))
    }
    look()
    const id = setInterval(look, 60)
    return () => clearInterval(id)
    // The reader is the component's own and does the same each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return now
}

const levels = newLevels()
/** Each kind of lamp, lit or not, as it burns on the truck now. */
export function useLitLamps(): Record<keyof LampLevels, boolean> {
  useDrive((s) => s.night)
  return useLive((t) => {
    truckLevels(t, truckNight.dark, levels)
    return Object.fromEntries(LAMP_KINDS.map((k) => [k, levels[k] > 0.1])) as Record<keyof LampLevels, boolean>
  }, Object.fromEntries(LAMP_KINDS.map((k) => [k, false])) as Record<keyof LampLevels, boolean>)
}
