import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { BAR, BrakeSystem, contact, displaced, frontBrake, pedalForces, rearBrake, type Axle } from '../sim/braking.ts'
import { BRAKE_KEY_RATE, useBrake } from '../sim/brakeStore.ts'
import { FLUID_REST, pressureColour } from '../sim/brakeView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** Road wheels, discs and drums: which axle's speed turns them. */
  axle?: Axle
}

interface PipeData {
  /** 'mc' pipes carry the master cylinder's pressure; 'abs' pipes the pressure ABS lets through. */
  from: 'mc' | 'abs'
  wheels: string[]
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const v = new Vector3()
const w = new Vector3()
const c = new Vector3()
const t = new Vector3()
const HOT = new Color('#ff3a0a')
const ABS_ON = new Color('#3aa0ff')
const RPM = 60 / (2 * Math.PI)
/** Spacing of the tracers that show the fluid moving, metres. */
const SPACING = 0.035
/** How far the fluid in a pipe is drawn moving when one wheel's brake takes its full volume. */
const STROKE = 0.3
const wheelAxle = (name: string): Axle | undefined =>
  /^(RL_|RR_|Drum_)/.test(name) ? 'rear' : /^(FL_|FR_)/.test(name) ? 'front' : undefined

/**
 * Works the brakes while the brake view is open. The pedal turns about its pivot and drives the
 * pushrod, servo and master cylinder pistons; the fluid flows down the pipes as the pistons move,
 * its colour showing the pressure; pads and shoes close onto the disc and drum; and the wheels slow.
 */
export default function BrakeRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const parts: Rest[] = []
    root.traverse((object) => {
      const data = object.userData
      const axle = data.motion === 'rotate' && data.shaft === 'wheel' ? wheelAxle(object.name) : undefined
      if (!data.brakeMotion && !axle) return
      parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone(), scale: object.scale.clone(), axle })
    })
    const glow = (names: string[]) => names.flatMap((name) => {
      const found: MeshStandardMaterial[] = []
      root.getObjectByName(name)?.traverse((o) => o instanceof Mesh && found.push(o.material as MeshStandardMaterial))
      return found
    })
    const chambers = parts.filter((p) => p.object.userData.brakeMotion === 'chamber').flatMap((p) => glow([p.object.name]))
    return {
      parts,
      chambers,
      discs: { front: glow(['FL_BrakeDisc', 'FR_Disc']), rear: glow(['Drum_L', 'Drum_R']) } as Record<Axle, MeshStandardMaterial[]>,
      abs: glow(['ABS_Module']),
      pipesJson: root.getObjectByName('Brake_Lines')?.userData.brakePipes as string | undefined,
      pedalAngle: (root.getObjectByName('Brake_PedalArm')?.userData.maxAngle as number | undefined) ?? 0,
    }
  }, [root])

  // The fluid: a core inside each pipe, coloured by pressure, and beads that move with the flow.
  const fluid = useMemo(() => {
    if (!rig.pipesJson) return null
    const data = JSON.parse(rig.pipesJson) as Record<string, PipeData & { points: number[][] }>
    return new FluidPipes<PipeData>(
      Object.values(data).map(({ points, ...pipe }) => ({ data: pipe, points })),
      { core: 0.0042, bead: 0.0058, spacing: SPACING, colour: FLUID_REST },
    )
  }, [rig.pipesJson])

  useEffect(() => () => fluid?.dispose(), [fluid])

  const sim = useRef<BrakeSystem | null>(null)
  const key = useRef(0)
  const lastPedal = useRef(0)
  const moving = useRef(0)
  const angles = useRef<Record<Axle, number>>({ front: 0, rear: 0 })
  const published = useRef(0)
  const running = useRef(false)
  const group = useRef<Object3D>(null)

  const restore = () => {
    for (const part of rig.parts) {
      part.object.position.copy(part.position)
      part.object.quaternion.copy(part.quaternion)
      part.object.scale.copy(part.scale)
    }
    for (const material of [...rig.discs.front, ...rig.discs.rear, ...rig.abs]) material.emissive.setRGB(0, 0, 0)
  }

  useFrame((state, delta) => {
    const brake = useBrake.getState()
    if (group.current) group.current.visible = brake.active
    if (!brake.active) {
      if (running.current) restore()
      running.current = false
      sim.current = null
      return
    }
    // Start already moving at the chosen speed, so the wheels are turning when the view opens.
    if (!sim.current) {
      sim.current = new BrakeSystem(undefined, brake.cruise / 3.6)
      key.current = 0
    }
    running.current = true
    const car = sim.current
    const dt = Math.min(delta, 0.1)

    // A held key pushes the pedal at a steady rate; the pointer's position stays put.
    key.current = brake.held ? Math.min(1, key.current + BRAKE_KEY_RATE.down * dt) : Math.max(0, key.current - BRAKE_KEY_RATE.up * dt)
    const pedal = Math.max(brake.pointer, key.current)
    const rate = (pedal - lastPedal.current) / dt
    lastPedal.current = pedal
    moving.current += ((Math.abs(rate) > 0.05 ? Math.sign(rate) : 0) - moving.current) * Math.min(1, dt * 8)

    // The car, fluid and ABS run in slow motion so they can be followed; the pedal is real time.
    const simDt = dt / brake.slowMotion
    car.update(simDt, { pedal, abs: brake.abs, cruise: brake.cruise / 3.6 })
    const a = angles.current
    a.front += car.axles.front.omega * simDt
    a.rear += car.axles.rear.omega * simDt

    const front = car.axles.front
    const rear = car.axles.rear
    const closed: Record<Axle, number> = { front: contact(front.pressure), rear: contact(rear.pressure) }
    let travel = 0 // pushrod travel, metres

    for (const part of rig.parts) {
      const { object, quaternion } = part
      const data = object.userData
      if (part.axle) {
        object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), a[part.axle] * data.ratio), quaternion)
        continue
      }
      switch (data.brakeMotion) {
        case 'pedal':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), pedal * data.maxAngle), quaternion)
          break
        case 'pushrod': {
          // The clevis swings round with the pedal; the rod's front end stays on the servo's axis.
          turn.setFromAxisAngle(axis.fromArray(data.axis), pedal * rig.pedalAngle)
          const rest = v.fromArray(data.clevis)
          const clevis = c.copy(rest).sub(w.fromArray(data.pivot)).applyQuaternion(turn).add(w)
          const towards = t.fromArray(data.towards)
          travel = w.copy(towards).sub(rest).normalize().dot(rest.sub(clevis).negate())
          object.position.copy(clevis)
          object.quaternion.setFromUnitVectors(X, towards.sub(clevis).normalize())
          break
        }
      }
    }
    // Pistons follow the pushrod (after the loop, so the travel is this frame's).
    for (const { object, position, scale } of rig.parts) {
      const data = object.userData
      if (data.brakeMotion === 'piston') {
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), travel * data.ratio)
      } else if (data.brakeMotion === 'chamber') {
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), travel * data.front)
        object.scale.set(scale.x, scale.y, scale.z * Math.max(0.05, (data.length - travel * (data.rear - data.front)) / data.length))
      } else if (data.brakeMotion === 'clamp') {
        const axle: Axle = wheelAxle(object.name) ?? 'front'
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.travel * closed[axle])
      }
    }

    // Fluid colour and flow. Pipes from the master cylinder carry its pressure; ABS can lower each wheel's.
    const wheelBar = (wheel: string) => (wheel.startsWith('F') ? front.pressure : rear.pressure) / BAR
    const masterBar = car.master / BAR
    if (fluid) {
      for (const pipe of fluid.pipes) {
        const { from, wheels } = pipe.data
        const bar = from === 'mc' ? masterBar : wheelBar(wheels[0])
        pressureColour(bar, pipe.fluid.color)
        pipe.fluid.emissive.copy(pipe.fluid.color)
        pipe.fluid.emissiveIntensity = 0.25 + 0.75 * Math.min(1, bar / 100)
        // The fluid has moved as far as the volume the brakes downstream have taken.
        fluid.place(pipe, STROKE * wheels.reduce((sum, wheel) => sum + displaced((from === 'mc' ? masterBar : wheelBar(wheel)) * BAR), 0))
      }
    }
    for (const material of rig.chambers) {
      pressureColour(masterBar, material.color)
      material.emissive.copy(material.color)
      material.emissiveIntensity = 0.2 + 0.8 * Math.min(1, masterBar / 100)
    }

    // Brakes glow as they heat up; the ABS module lights while it is working.
    const absActive = front.absQuiet < 0.15 || rear.absQuiet < 0.15
    for (const name of ['front', 'rear'] as Axle[]) {
      const glow = Math.max(0, (car.axles[name].heat - 250) / 350)
      for (const material of rig.discs[name]) {
        material.emissive.copy(HOT).multiplyScalar(Math.min(1, glow) * 1.6)
        material.emissiveIntensity = 1
      }
    }
    const pulse = absActive ? 0.45 + 0.35 * Math.sin(state.clock.elapsedTime * 30) : 0
    for (const material of rig.abs) {
      material.emissive.copy(ABS_ON).multiplyScalar(pulse)
      material.emissiveIntensity = 1
    }

    if (state.clock.elapsedTime - published.current > 0.05) {
      published.current = state.clock.elapsedTime
      const forces = pedalForces(pedal)
      const f = frontBrake(front.pressure)
      const r = rearBrake(rear.pressure)
      brake.publish({
        pedal,
        pedalMoving: Math.round(moving.current),
        speedKmh: car.speed * 3.6,
        wheelRpm: { front: front.omega * RPM, rear: rear.omega * RPM },
        master: masterBar,
        pressure: { front: front.pressure / BAR, rear: rear.pressure / BAR },
        slip: { front: front.slip, rear: rear.slip },
        abs: { front: front.abs, rear: rear.abs },
        absActive,
        foot: forces.foot,
        servo: forces.servo,
        clamp: { front: f.clamp, rear: r.clamp },
        torque: { front: f.torque, rear: r.torque },
        decelG: car.decel / 9.81,
        heat: { front: front.heat, rear: rear.heat },
        stop: car.stop && { fromKmh: car.stop.from * 3.6, distance: car.stop.distance, done: car.stop.done },
        contact: closed,
      })
    }
  })

  if (!fluid) return null
  return (
    <group ref={group} visible={false}>
      {fluid.cores.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      <primitive object={fluid.beads} />
    </group>
  )
}
