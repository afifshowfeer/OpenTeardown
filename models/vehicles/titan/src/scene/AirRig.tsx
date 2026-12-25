import { useEffect, useRef } from 'react'
import { Color, Mesh, MeshStandardMaterial } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { Circuit } from '../sim/air.ts'
import { AbsMode } from '../sim/brakes.ts'
import { WHEELS } from '../sim/contracts.ts'
import type { Truck } from '../sim/truck.ts'
import { airView } from '../sim/viewStores.ts'
import { useBenchRig } from './BenchRig.tsx'

/**
 * Air and brakes (task 13 phase 6): every pipe in its circuit's colour (the model's: front red, rear blue, parking green,
 * auxiliary yellow), brighter with the pressure in that pipe now; the shoes lit as they press; the dryer while it purges; an ABS
 * valve while it lets air go. The pressures are the simulation's own, pipe by pipe (sim/brakes.ts, sim/air.ts).
 */

const FULL = 8.5
const wheelOf = (name: string) => 2 * (Number(name.at(-2)) - 1) + (name.endsWith('R') ? 1 : 0)
const AMBER = new Color(1, 0.4, 0.05)

/** What lights a part, 0 to 1, by its name; null for a part that is never lit. */
function source(name: string): { light: (t: Truck) => number; own: boolean } | null {
  const bar = (f: (t: Truck) => number) => ({ light: (t: Truck) => Math.min(1, f(t) / FULL), own: true })
  switch (name) {
    case 'Pipe_Supply': return bar((t) => t.air.gallery)
    case 'Pipe_Front': return bar((t) => t.air.pressure(Circuit.serviceFront))
    case 'Pipe_Rear': return bar((t) => t.air.pressure(Circuit.serviceRear))
    case 'Pipe_Parking': return bar((t) => t.air.pressure(Circuit.parking))
    case 'Pipe_Aux': return bar((t) => t.air.pressure(Circuit.auxiliary))
    case 'Pipe_SignalFront': return bar((t) => t.brakes.signal(0))
    case 'Pipe_SignalRear': return bar((t) => t.brakes.signal(1))
    case 'Pipe_SignalPark': return bar((t) => t.brakes.parkSignal)
    case 'AirDryer': return { light: (t) => (t.air.purging ? 0.8 : 0), own: false }
  }
  const w = wheelOf(name)
  if (name.startsWith('Pipe_Chamber_')) return bar((t) => t.brakes.chamber(w))
  if (name.startsWith('Pipe_Spring_')) return bar((t) => t.brakes.springChamber(w))
  if (name.startsWith('AbsValve_')) return { light: (t) => (t.brakes.absMode(w) === AbsMode.release ? 1 : 0), own: false }
  if (/^Shoe[AB]_/.test(name)) return { light: (t) => Math.min(1, t.brakes.capacity(w) / 18000), own: false }
  return null
}

export function AirRig({ root, pose }: RigProps) {
  const lit = useRef<{ mesh: Mesh; light: (t: Truck) => number; own: boolean }[]>([])
  const { active } = useBenchRig(airView, root, pose, {
    course: false,
    after: () => {
      const b = airView.bench()
      if (!b) return
      for (const l of lit.current) {
        const m = l.mesh.material as MeshStandardMaterial
        if (!m.isMeshStandardMaterial) continue
        const v = l.light(b.truck)
        m.emissive.copy(l.own ? m.color : AMBER)
        m.emissiveIntensity = v < 0.01 ? 0 : l.own ? 0.15 + 1.1 * v : 0.6 * v
      }
    },
  })
  useEffect(() => {
    if (!active) return
    const names = ['Pipe_Supply', 'Pipe_Front', 'Pipe_Rear', 'Pipe_Parking', 'Pipe_Aux', 'Pipe_SignalFront', 'Pipe_SignalRear', 'Pipe_SignalPark', 'AirDryer']
    for (let i = 0; i < WHEELS; i++) {
      const w = `${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`
      names.push(`Pipe_Chamber_${w}`, `AbsValve_${w}`, `ShoeA_${w}`, `ShoeB_${w}`, ...(i > 3 ? [`Pipe_Spring_${w}`] : []))
    }
    const out: typeof lit.current = []
    for (const n of names) {
      const s = source(n)
      if (s) root.getObjectByName(n)?.traverse((o) => { if ((o as Mesh).isMesh) out.push({ mesh: o as Mesh, ...s }) })
    }
    lit.current = out
    return () => { lit.current = [] }
  }, [active, root])
  return null
}
