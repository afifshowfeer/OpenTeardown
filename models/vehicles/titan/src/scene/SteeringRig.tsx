import { useEffect, useRef } from 'react'
import { Mesh, MeshStandardMaterial } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { newOil, steeringOil } from '../sim/hydraulics.ts'
import { steeringView } from '../sim/viewStores.ts'
import { STEERING } from '../spec.ts'
import { useBenchRig } from './BenchRig.tsx'

/**
 * The Steering view (task 13 phase 5): the handwheel, shaft, box, linkage and front wheels as the truck poses them, with the
 * oil lit by its pressure (sim/hydraulics.ts): the pressure hose, and the box's piston while the oil pushes it.
 */
export function SteeringRig({ root, pose }: RigProps) {
  const lit = useRef<{ mesh: Mesh; kind: 'pressure' | 'return' | 'piston' }[]>([])
  const oil = useRef(newOil())
  const { active } = useBenchRig(steeringView, root, pose, {
    course: false,
    after: () => {
      const b = steeringView.bench()
      if (!b) return
      const o = steeringOil(b.truck, b.handRate, oil.current)
      const p = Math.min(1, o.pressure / STEERING.hydraulics.relief)
      for (const l of lit.current) {
        const m = l.mesh.material as MeshStandardMaterial
        if (!m.isMeshStandardMaterial) continue
        const v = l.kind === 'pressure' ? p : l.kind === 'piston' ? (o.side ? p : 0) : o.flow > 0 ? 0.04 : 0
        m.emissive.setRGB(1, l.kind === 'return' ? 0.5 : 0.25, 0.02)
        m.emissiveIntensity = v < 0.02 ? 0 : 0.1 + v
      }
    },
  })
  useEffect(() => {
    if (!active) return
    const out: typeof lit.current = []
    const take = (name: string, kind: (typeof out)[number]['kind']) =>
      root.getObjectByName(name)?.traverse((o) => { if ((o as Mesh).isMesh && o.name !== 'SteeringBalls') out.push({ mesh: o as Mesh, kind }) })
    take('SteeringHose_Pressure', 'pressure')
    take('SteeringHose_Return', 'return')
    take('SteeringHose_Suction', 'return')
    take('SteeringPiston', 'piston')
    lit.current = out
    return () => { lit.current = [] }
  }, [active, root])
  return null
}
