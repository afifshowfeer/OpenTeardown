import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import type { BenchView } from '../sim/benchStore.ts'
import { PATH_PARTS, TorquePath } from '../sim/torquePath.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * Lights the parts that carry torque now (task 13 phase 5, sim/torquePath.ts): orange from the engine to the wheels, blue the
 * other way (the wheels turning the engine), brighter the more passes. Works on the material each mesh has while the view is
 * open (the explorer gives every mesh its own there and takes it back after), so nothing needs putting back but the light.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useTorqueLight(view: BenchView<any>, root: Object3D) {
  const active = view.useStore((s) => s.active)
  const parts = useRef<{ mesh: Mesh; stretch: number }[]>([])
  const path = useMemo(() => new TorquePath(), [])
  useEffect(() => {
    if (!active) return
    const names = new Map(PATH_PARTS.map((p) => [p.name, p.stretch]))
    const out: typeof parts.current = []
    for (const { name, stretch } of PATH_PARTS) {
      // A part's own meshes, not those of a named part under it (the clutch hangs from the flywheel).
      const walk = (o: Object3D) => {
        if ((o as Mesh).isMesh) out.push({ mesh: o as Mesh, stretch })
        for (const c of o.children) if (!names.has(c.name)) walk(c)
      }
      const node = root.getObjectByName(name)
      if (node) walk(node)
    }
    parts.current = out
    return () => { parts.current = [] }
  }, [active, root])

  return useCallback((t: Truck) => {
    const on = view.useStore.getState().options.torqueLight
    path.update(t)
    for (const p of parts.current) {
      const m = p.mesh.material as MeshStandardMaterial
      if (!m.isMeshStandardMaterial) continue
      const v = on ? path.share[p.stretch] : 0
      // A tenth of the torque can be seen; under a hundredth (idling along, a shaft only turning) nothing is lit.
      const a = Math.abs(v)
      const k = a < 0.01 ? 0 : 0.08 + 0.5 * Math.sqrt(a)
      if (v >= 0) m.emissive.setRGB(1, 0.32, 0.02)
      else m.emissive.setRGB(0.08, 0.35, 1)
      m.emissiveIntensity = k
    }
  }, [path, view])
}
