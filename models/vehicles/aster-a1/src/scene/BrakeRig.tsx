import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import type { Object3D } from 'three'
import { BAR, BrakeSystem, contact, displaced, frontBrake, pedalForces, rearBrake, type Axle } from '../sim/braking.ts'
import { BRAKE_KEY_RATE, useBrake } from '../sim/brakeStore.ts'
import { FLUID_REST, pressureColour } from '../sim/brakeView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'
import { BrakePoser } from './pose/brakes.ts'

interface PipeData {
  /** 'mc' pipes carry the master cylinder's pressure; 'abs' pipes the pressure ABS lets through. */
  from: 'mc' | 'abs'
  wheels: string[]
}

const RPM = 60 / (2 * Math.PI)
/** Spacing of the tracers that show the fluid moving, metres. */
const SPACING = 0.035
/** How far the fluid in a pipe is drawn moving when one wheel's brake takes its full volume. */
const STROKE = 0.3

/**
 * Works the brakes while the brake view is open. The pedal turns about its pivot and drives the
 * pushrod, servo and master cylinder pistons; the fluid flows down the pipes as the pistons move,
 * its colour showing the pressure; pads and shoes close onto the disc and drum; and the wheels slow.
 */
export default function BrakeRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => new BrakePoser(root), [root])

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

  const restore = () => rig.restore()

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
    const dt = frameStep(delta)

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
    rig.pose({ pedal, closed, wheels: a })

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
    const pulse = absActive ? 0.45 + 0.35 * Math.sin(state.clock.elapsedTime * 30) : 0
    rig.glow({ front: front.heat, rear: rear.heat }, pulse)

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
