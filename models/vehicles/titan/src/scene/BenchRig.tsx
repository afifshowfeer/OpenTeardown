import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3, type Material } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { COURSE, courseHeight, type Course } from '../sim/bench.ts'
import { CRAWL_KMH, type BenchView } from '../sim/benchStore.ts'
import { WHEELS } from '../sim/contracts.ts'
import { poseQuaternion } from '../sim/pose.ts'
import { airView, drivelineView, engineView, gearboxView, suspensionView } from '../sim/viewStores.ts'
import { TruckPoser } from './truckPose.ts'
import { useTorqueLight } from './torqueLight.ts'

/**
 * The rigs of the truck's working views (TRUCK.md phase 11). Each steps its view's bench (bench.ts) with the frame's simulated
 * time and poses the model from the truck with the test drive's poser, so what the view draws is what the truck does: the
 * gearbox's shafts, gears and collars, the propshafts and wheels, the axles and springs. The views stand the truck still (on
 * its stand, on rollers); the Suspension view carries its pitch, roll and heave and moves the course under it instead of the
 * truck along the course. Every rig is mounted all the time: it does nothing until its view opens, and gives the model back
 * when it closes.
 */

/** Real seconds between readouts. */
const PUBLISH_EVERY = 0.1

interface Placing {
  /** The Suspension view: the truck's attitude and heave drawn, its travel taken off. */
  course: boolean
  /** Called after each pose, with the simulated time of the frame. */
  after?: (dt: number) => void
  /** Before each step (the crawl). */
  before?: () => void
}

/** Steps and poses `view`'s truck each frame while the view is open; the poser while it is, or null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useBenchRig(view: BenchView<any>, root: Object3D, pose: Object3D, placing: Placing) {
  const active = view.useStore((s) => s.active)
  const [poser, setPoser] = useState<TruckPoser | null>(null)
  useEffect(() => {
    if (!active) return
    const p = new TruckPoser(root)
    setPoser(p)
    return () => {
      p.dispose()
      setPoser(null)
      pose.position.set(0, 0, 0)
      pose.quaternion.identity()
      pose.updateMatrixWorld()
    }
  }, [active, root, pose])

  // Where a script can measure the drawing (docs/views/views.mjs): the dev server only.
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    if (active && import.meta.env.DEV) (globalThis as { __truckScene?: unknown }).__truckScene = scene
  }, [active, scene])

  const published = useRef(0)
  const scratch = useMemo(() => ({ q: new Float64Array(4), qh: new Float64Array(4), a: new Quaternion(), b: new Quaternion(), v: new Vector3(), cg: new Vector3() }), [])

  useFrame((state, delta) => {
    const s = view.useStore.getState()
    const b = view.bench()
    if (!s.active || !b || !poser) return
    const dt = s.paused ? 0 : Math.min(0.1, delta) * s.scale
    placing.before?.()
    b.step(dt)
    const t = b.truck
    if (placing.course) {
      // Attitude: the frame's rotation against its starting heading (the island's rule in TruckRig).
      const ch = t.chassis
      const { q, qh, a, b: qb, v, cg } = scratch
      q.set(ch.q)
      poseQuaternion(qh, Math.PI / 2)
      a.set(qh[1], qh[2], qh[3], qh[0]).invert()
      qb.set(q[1], q[2], q[3], q[0])
      pose.quaternion.copy(a.multiply(qb))
      // Position: the frame's drift across and up (world to model axes: X left is west, Y up, Z forward is north), its
      // travel taken off; turned about its centre of mass, as the physics turns it.
      cg.set(ch.cg[0], ch.cg[1], ch.cg[2])
      v.copy(cg).applyQuaternion(pose.quaternion).sub(cg)
      pose.position.set(-(ch.pos[0] - b.start0[0]) - v.x, ch.pos[2] - b.start0[2] - v.y, -v.z)
    } else {
      pose.position.set(0, 0, 0)
      pose.quaternion.identity()
    }
    pose.updateMatrixWorld()
    poser.pose(t, dt, b.setup.ballast ?? 0)
    placing.after?.(dt)
    if (state.clock.elapsedTime - published.current > PUBLISH_EVERY) {
      published.current = state.clock.elapsedTime
      s.publish()
    }
  }, -500)

  return { active, poser }
}

// ---- Gearbox ---------------------------------------------------------------------------------------------------------

export function GearboxRig({ root, pose }: RigProps) {
  useBenchRig(gearboxView, root, pose, { course: false })
  return null
}

// ---- Engine and Driveline: rollers under the wheels -----------------------------------------------------------------------------

const ROLLER = { radius: 0.22, length: 0.55 }
const DRY = new Color('#59616b')
const ICE = new Color('#8fd3ff')

export function EngineRig(p: RigProps) {
  return <RollerRig {...p} view={engineView} />
}

export function DrivelineRig(p: RigProps) {
  return <RollerRig {...p} view={drivelineView} />
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function RollerRig({ root, pose, view }: RigProps & { view: BenchView<any> }) {
  const light = useTorqueLight(view, root)
  const rollers = useRef<(Mesh | null)[]>([])
  const angle = useRef(0)
  const { active } = useBenchRig(view, root, pose, {
    course: false,
    after: (dt) => {
      const b = view.bench()
      if (!b) return
      light(b.truck)
      // The rollers turn at the road's speed under the wheels (a wheel turning faster than its roller is spinning).
      angle.current = (angle.current + (b.truck.speed / ROLLER.radius) * dt) % (2 * Math.PI)
      for (let i = 0; i < WHEELS; i++) {
        const m = rollers.current[i]
        if (!m) continue
        m.rotation.x = angle.current
        ;(m.material as MeshStandardMaterial).color.copy(DRY).lerp(ICE, 1 - Math.min(1, b.ground.grip(i)))
      }
    },
  })
  // Under each tyre at rest, from its bounds (a wheel node's origin is not the tyre's middle): x and z its middle, y its bottom.
  const places = useMemo(() => {
    if (!active) return []
    root.updateMatrixWorld(true)
    const out: Vector3[] = []
    const box = new Box3()
    for (let i = 0; i < WHEELS; i++) {
      const n = root.getObjectByName(`Tyre_${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`)
      if (!n) { out.push(new Vector3()); continue }
      box.setFromObject(n)
      const c = box.getCenter(new Vector3())
      out.push(new Vector3(c.x, box.min.y, c.z))
    }
    return out
  }, [active, root])
  if (!active) return null
  return (
    <group>
      {places.map((p, i) => (
        <mesh key={i} ref={(m) => { rollers.current[i] = m }} position={[p.x, p.y - ROLLER.radius + 0.02, p.z]}
          rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[ROLLER.radius, ROLLER.radius, ROLLER.length, 24, 1]} />
          <meshStandardMaterial color={DRY} metalness={0.6} roughness={0.35} />
        </mesh>
      ))}
    </group>
  )
}

// ---- Air and brakes: the drums glow with their chambers' air, the tanks with theirs ------------------------------------

export function AirRig({ root, pose }: RigProps) {
  const lit = useRef<{ mesh: Mesh; wheel: number; original: Material | Material[]; own: MeshStandardMaterial }[]>([])
  const { active } = useBenchRig(airView, root, pose, {
    course: false,
    after: () => {
      const b = airView.bench()
      if (!b) return
      const t = b.truck
      for (const l of lit.current) {
        if (l.wheel >= 0) {
          // A chamber's pressure, 0 to about 8 bar: the drum lit amber, brighter the harder it is pressed.
          l.own.emissive.setRGB(1, 0.45, 0.05)
          l.own.emissiveIntensity = Math.min(1, t.brakes.chamber(l.wheel) / 8) * 1.2
        } else {
          l.own.emissive.setRGB(0.2, 0.6, 1)
          l.own.emissiveIntensity = Math.min(1, Math.min(t.air.frontService, t.air.rearService) / 8.5) * 0.5
        }
      }
    },
  })
  useEffect(() => {
    if (!active) return
    const own: typeof lit.current = []
    const take = (mesh: Mesh, wheel: number) => {
      const base = [mesh.material].flat()[0] as MeshStandardMaterial
      if (!base?.isMeshStandardMaterial) return
      const m = base.clone()
      own.push({ mesh, wheel, original: mesh.material, own: m })
      mesh.material = m
    }
    for (let i = 0; i < WHEELS; i++) {
      root.getObjectByName(`Drum_${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`)?.traverse((o) => { if ((o as Mesh).isMesh) take(o as Mesh, i) })
    }
    root.getObjectByName('AirTanks')?.traverse((o) => { if ((o as Mesh).isMesh) take(o as Mesh, -1) })
    lit.current = own
    return () => {
      for (const l of own) {
        l.mesh.material = l.original
        l.own.dispose()
      }
      lit.current = []
    }
  }, [active, root])
  return null
}

// ---- Suspension: the course moves under the truck --------------------------------------------------------------------

/** The course's ground, built over three periods and moved by whole periods under the truck. */
function courseGeometry(course: Course) {
  const across = [-4, -1.6, -1.2, -0.8, -0.4, -0.2, 0, 0.2, 0.4, 0.8, 1.2, 1.6, 4]
  const length = 3 * COURSE.period, step = 0.25
  const rows = Math.round(length / step) + 1, cols = across.length
  const pos = new Float32Array(rows * cols * 3)
  for (let r = 0; r < rows; r++) {
    const y = r * step
    for (let c = 0; c < cols; c++) {
      const x = across[c], o = 3 * (r * cols + c)
      // World x east is the model's −X (its left is west).
      pos[o] = -x
      pos[o + 1] = courseHeight(course, x, y)
      pos[o + 2] = y
    }
  }
  const index: number[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1
      // Facing up (the model's X runs against the course's x).
      index.push(a, b, d, b, e, d)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export function SuspensionRig({ root, pose }: RigProps) {
  const course = suspensionView.useStore((s) => s.options.course)
  const ground = useRef<Mesh>(null)
  const geometry = useMemo(() => courseGeometry(course), [course])
  useEffect(() => () => geometry.dispose(), [geometry])
  const { active } = useBenchRig(suspensionView, root, pose, {
    course: true,
    before: () => {
      const b = suspensionView.bench()
      if (!b) return
      if (suspensionView.useStore.getState().options.crawl) b.crawl(CRAWL_KMH)
      else b.stopCrawl()
    },
    after: () => {
      const b = suspensionView.bench(), g = ground.current
      if (!b || !g) return
      // Ground point (x, y, h) is drawn at (−(x − x0), h − z0, y − y_now) plus the centre of mass (bench.ts, the drawing's
      // anchor); the mesh repeats every period, so it moves by whole periods.
      const ch = b.truck.chassis, y = ch.pos[1]
      const base = Math.floor(y / COURSE.period) * COURSE.period - COURSE.period
      g.position.set(b.start0[0] + ch.cg[0], -b.start0[2] + ch.cg[1], base - y + ch.cg[2])
    },
  })
  if (!active) return null
  return (
    <mesh ref={ground} geometry={geometry} receiveShadow>
      <meshStandardMaterial color="#6f6a5e" roughness={0.95} flatShading />
    </mesh>
  )
}
