import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { car, KEY_RATES, readCar, useDrive, type PedalName } from '../sim/driveStore.ts'
import { currentPedals, keyPedals } from '../sim/driveView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** How far a synchroniser sleeve, fork or reverse idler has slid from neutral. */
  slide: number
  /** Meshes lit up when this part carries the drive in the selected gear. */
  glow: MeshStandardMaterial[]
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const HOT = new Color('#ff3a0a')
const SLIP = new Color('#ff9a1f')
const ENGAGED = new Color('#2fd36a')
/** Sleeves and forks slide at this speed, m/s: a shift takes about half a second to watch. */
const SLIDE_SPEED = 0.012
const DEG = Math.PI / 180
const PETROL = new Color('#e0b830')
/** Petrol density, kg/m³, and the feed line's bore area (6 mm), m². */
const DENSITY = 745
const LINE_AREA = Math.PI * 0.003 ** 2

/** Wrist pin height above the crank axis, for a pin angle in degrees (see docs/ENGINE_RIG.md). */
function wristHeight(a: number, crank: number, rod: number) {
  const s = Math.sin(a * DEG) * crank
  return crank * Math.cos(a * DEG) + Math.sqrt(rod * rod - s * s)
}

function valveLift(theta: number, data: Record<string, number>) {
  const d = ((((theta - data.peakDeg) / 2 + 180) % 360) + 360) % 360 - 180
  return Math.abs(d) < data.halfDurationDeg ? (data.lift * (1 + Math.cos((Math.PI * d) / data.halfDurationDeg))) / 2 : 0
}

function meshesUnder(root: Object3D, names: string[]) {
  const found: { mesh: Mesh; material: MeshStandardMaterial }[] = []
  for (const name of names) {
    root.getObjectByName(name)?.traverse((o) => {
      if (o instanceof Mesh) found.push({ mesh: o, material: o.material as MeshStandardMaterial })
    })
  }
  return found
}

/**
 * Drives the model from the simulated car while the drive view is open: the engine's parts follow
 * the crank angle, the clutch disc and gearbox input follow the input shaft, and everything from
 * the output shaft to the tyres follows the road wheels.
 */
export default function DriveRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const parts: Rest[] = []
    root.traverse((object) => {
      const data = object.userData
      if (!data.motion && !data.slideGears) return
      const glow: MeshStandardMaterial[] = []
      if (data.gear !== undefined || data.slideGears) {
        object.traverse((o) => o instanceof Mesh && glow.push(o.material as MeshStandardMaterial))
      }
      parts.push({
        object,
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
        slide: 0,
        glow,
      })
    })
    return {
      parts,
      brakes: meshesUnder(root, ['FL_BrakeDisc', 'FR_Disc']),
      clutch: meshesUnder(root, ['Clutch_Disc']),
    }
  }, [root])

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
  /** Whether last frame's sleeves had finished locking the selected gear. */
  const locked = useRef(false)

  const restore = () => {
    for (const part of rig.parts) {
      part.object.position.copy(part.position)
      part.object.quaternion.copy(part.quaternion)
      part.object.scale.copy(part.scale)
      part.slide = 0
      for (const material of part.glow) material.emissive.setRGB(0, 0, 0)
    }
    for (const { material } of [...rig.brakes, ...rig.clutch]) material.emissive.setRGB(0, 0, 0)
  }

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
    const dt = Math.min(delta, 0.25)

    // Held keys push a pedal down at a steady rate and let it back up; pointer positions stay put.
    for (const pedal of Object.keys(KEY_RATES) as PedalName[]) {
      const rate = KEY_RATES[pedal]
      const value = keyPedals[pedal]
      keyPedals[pedal] = drive.held[pedal] ? Math.min(1, value + rate.down * dt) : Math.max(0, value - rate.up * dt)
    }
    const pedals = currentPedals()
    car.update(dt, pedals)

    // The physics runs in real time; the parts are drawn slower so they can be followed by eye.
    const k = dt / drive.slowMotion
    const a = angles.current
    a.crank += car.engine * k
    a.input += car.input * k
    a.wheel += car.wheel * k
    const theta = a.crank / DEG

    // The gear lever's choice, as the numbers the model uses: 1 to 5, -1 for reverse.
    const selected = car.gear === 'N' ? null : car.gear === 'R' ? -1 : car.gear
    let settled = selected !== null
    for (const part of rig.parts) {
      const { object, position, quaternion } = part
      const data = object.userData
      if (data.slideGears) {
        const at = (data.slideGears as number[]).indexOf(selected ?? 0)
        const target = at >= 0 ? data.slideOffsets[at] : 0
        const step = SLIDE_SPEED * dt
        part.slide = Math.abs(target - part.slide) <= step ? target : part.slide + Math.sign(target - part.slide) * step
        object.position.copy(position).addScaledVector(axis.fromArray(data.slideAxis), part.slide)
        // Lit once the sleeve has fully locked its gear.
        if (at >= 0 && part.slide !== target) settled = false
        const lit = at >= 0 && part.slide === target
        for (const material of part.glow) material.emissive.copy(ENGAGED).multiplyScalar(lit ? 0.55 : 0)
      } else if (data.gear !== undefined) {
        const lit = locked.current && data.gear === selected
        for (const material of part.glow) material.emissive.copy(ENGAGED).multiplyScalar(lit ? 0.55 : 0)
      }
      switch (data.motion) {
        case 'rotate': {
          const angle = a[data.shaft as 'crank' | 'input' | 'wheel'] * data.ratio
          axis.fromArray(data.axis)
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis, angle), quaternion)
          break
        }
        case 'piston':
        case 'conrod': {
          const rise = wristHeight(data.phaseDeg + theta, data.throw, data.rod) - wristHeight(data.phaseDeg, data.throw, data.rod)
          object.position.set(position.x, position.y + rise, position.z)
          if (data.motion === 'conrod') {
            const beta = -Math.asin((data.throw * Math.sin((data.phaseDeg + theta) * DEG)) / data.rod)
            object.quaternion.setFromAxisAngle(X, beta)
          }
          break
        }
        case 'valve': {
          const move = valveLift(theta, data) - valveLift(0, data)
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), move)
          break
        }
        case 'spring':
          object.scale.y = (data.length - valveLift(theta, data)) / data.length
          break
      }
    }

    locked.current = settled

    // Hot brake discs glow; a slipping clutch disc glows orange with the heat it is making.
    for (const { material } of rig.brakes) material.emissive.copy(HOT).multiplyScalar(car.brakeHeat * 1.6)
    for (const { material } of rig.clutch) material.emissive.copy(SLIP).multiplyScalar(car.clutchHeat * 1.4)
    for (const { material } of [...rig.brakes, ...rig.clutch]) material.emissiveIntensity = 1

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
