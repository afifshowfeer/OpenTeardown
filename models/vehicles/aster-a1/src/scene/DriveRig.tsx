import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import { Color, Object3D } from 'three'
import { car, KEY_RATES, readCar, useDrive, type PedalName } from '../sim/driveStore.ts'
import { releaseClutch } from '../sim/drivetrain.ts'
import { discGlow } from '../sim/braking.ts'
import { currentPedals, keyPedals } from '../sim/driveView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'
import { DrivelinePoser } from './pose/driveline.ts'

const PETROL = new Color('#e0b830')
/** Petrol density, kg/m³, and the feed line's bore area (6 mm), m². */
const DENSITY = 745
const LINE_AREA = Math.PI * 0.003 ** 2

/**
 * Drives the model from the simulated car while the drive view is open: the engine's parts follow
 * the crank angle, the clutch disc and gearbox input follow the input shaft, and everything from
 * the output shaft to the tyres follows the road wheels.
 */
export default function DriveRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => new DrivelinePoser(root), [root])

  // Petrol in the feed line, with beads moving at the fluid's real speed (it is slow: mm/s at idle).
  const fuel = useMemo(() => {
    const json = root.getObjectByName('Fuel_Lines')?.userData.fuelPipes as string | undefined
    if (!json) return null
    const pipes = Object.values(JSON.parse(json) as Record<string, { points: number[][] }>)
    return new FluidPipes(pipes.map(({ points }) => ({ data: null, points })), { core: 0.0035, bead: 0.0052, spacing: 0.04, colour: PETROL })
  }, [root])
  useEffect(() => () => fuel?.dispose(), [fuel])
  const fuelGroup = useRef<Object3D>(null)
  const fuelTravel = useRef(0)

  const angles = useRef({ crank: 0, input: 0, wheel: 0 })
  const published = useRef(0)
  const running = useRef(false)

  const restore = () => rig.restore()

  useFrame((state, delta) => {
    const drive = useDrive.getState()
    if (fuelGroup.current) fuelGroup.current.visible = drive.active
    if (!drive.active) {
      if (running.current) restore()
      running.current = false
      return
    }
    running.current = true
    // Slow frames still advance the car by the real time that passed (up to a quarter second).
    const dt = frameStep(delta, 0.25)

    // Held keys push a pedal down at a steady rate and let it back up; pointer positions stay put. Pedals and
    // car advance together in small steps, so the anti-stall reacts in time however slow the frames are.
    let pedals = currentPedals()
    for (let left = dt; left > 1e-6; left -= 0.01) {
      const h = Math.min(0.01, left)
      for (const pedal of Object.keys(KEY_RATES) as PedalName[]) {
        const rate = KEY_RATES[pedal]
        const value = keyPedals[pedal]
        if (drive.held[pedal]) keyPedals[pedal] = Math.min(1, value + rate.down * h)
        else if (pedal === 'clutch') keyPedals.clutch = releaseClutch(car, value, rate.up, h, drive.antiStall)
        else keyPedals[pedal] = Math.max(0, value - rate.up * h)
      }
      pedals = currentPedals()
      car.update(h, pedals)
    }

    // The physics runs in real time; the parts are drawn slower so they can be followed by eye.
    const k = dt / drive.slowMotion
    const a = angles.current
    a.crank += car.engine * k
    a.input += car.input * k
    a.wheel += car.wheel * k
    rig.pose(a, car.gear, dt)

    // Hot brake discs glow; a slipping clutch disc glows orange with the heat it is making.
    rig.glow(discGlow(car.brakeHeat), car.clutchHeat)

    // Petrol moves only as fast as the engine burns it; the pump keeps the line under pressure.
    if (fuel) {
      fuelTravel.current += ((car.fuelFlow / 1000 / DENSITY) / LINE_AREA) * dt
      for (const pipe of fuel.pipes) {
        fuel.place(pipe, fuelTravel.current)
        pipe.fluid.emissiveIntensity = car.state === 'off' ? 0.15 : 0.5
      }
    }

    if (state.clock.elapsedTime - published.current > 0.05) {
      published.current = state.clock.elapsedTime
      drive.publish(readCar(pedals))
    }
  })

  if (!fuel) return null
  return (
    <group ref={fuelGroup} visible={false}>
      {fuel.cores.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      <primitive object={fuel.beads} />
    </group>
  )
}
