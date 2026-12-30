import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { FAN_FLOW, PULLEY_RATIO, saturationTemperature } from '../sim/aircon.ts'
import { Climate } from '../sim/climate.ts'
import { ENGINE_RPM, useAc } from '../sim/acStore.ts'
import { temperatureColour } from '../sim/acView.ts'
import { coolantColour } from '../sim/coolView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'
import { readCoolRig } from './CoolRig.tsx'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
}

type Section = 'discharge' | 'condenser' | 'liquid' | 'evaporator' | 'suction'
/** Stretches of the air's path through the heater box (see AIR_PATHS in blender/build_vehicle.py). */
type AirStretch = 'in' | 'cooled' | 'over' | 'through' | 'out'
type HeaterRole = 'heaterFeed' | 'heaterCore' | 'heaterReturn'

const turn = new Quaternion()
const axis = new Vector3()
const colour = new Color()
const COIL = new Color('#ff8a1f')
const WHITE = new Color(1, 1, 1)
const TAU = 2 * Math.PI
/** Refrigerant speed in each section at full flow, m/s: gas moves fast, liquid slowly. */
const SPEED: Record<Section, number> = { discharge: 4, condenser: 1.5, liquid: 0.6, evaporator: 2.5, suction: 7 }
const FULL_FLOW = 0.028
/** Blower speed for each fan setting, rpm, and air speed through the box at full fan, m/s. */
const BLOWER_RPM = [0, 1300, 2100, 2900, 3700]
const AIR_SPEED = 4
const HEATER_BORE = 2e-4 // m², heater hoses
const DOOR_SPEED = 0.6 // of its travel per second: the blend door is moved by a small motor

function materials(root: Object3D, name: string) {
  const found: MeshStandardMaterial[] = []
  root.getObjectByName(name)?.traverse((o) => o instanceof Mesh && found.push(o.material as MeshStandardMaterial))
  return found
}

/**
 * Runs the climate system while its view is open: the belt turns the compressor pulley, the clutch
 * pulls in when cooling is called for, the swashplate drives the pistons, the refrigerant flows round
 * the loop coloured by its temperature, and the blower pushes air through the evaporator. The blend
 * door then sends the air over the heater core or through it, and hot coolant from the engine flows
 * through the core.
 */
export default function AcRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const parts: Rest[] = []
    root.traverse((object) => {
      const data = object.userData
      if (data.acMotion || (data.motion === 'rotate' && data.shaft === 'crank')) {
        parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone() })
      }
    })
    const json = root.getObjectByName('AC_Assembly')?.userData.acRig as string | undefined
    return {
      parts,
      data: json ? (JSON.parse(json) as {
        pipes: Record<Section, { points: number[][] }>
        air: Record<string, { side: AirStretch; points: number[][] }>
      }) : null,
      coolant: readCoolRig(root),
      coil: materials(root, 'AC_ClutchCoil'),
      evaporator: materials(root, 'AC_Evaporator'),
      condenser: materials(root, 'AC_Condenser'),
    }
  }, [root])

  const flows = useMemo(() => {
    if (!rig.data) return null
    const refrigerant = new FluidPipes<Section>(
      (Object.keys(rig.data.pipes) as Section[]).map((name) => ({ data: name, points: rig.data!.pipes[name].points })),
      { core: 0.0034, bead: 0.0052, spacing: 0.035, colour: new Color('#c9d3e0') },
    )
    const air = new FluidPipes<AirStretch>(
      Object.values(rig.data.air).map(({ side, points }) => ({ data: side, points })),
      { core: 0.0008, bead: 0.0065, spacing: 0.03, colour: new Color('#c9d3e0') },
    )
    const heater = new FluidPipes<HeaterRole>(
      Object.values(rig.coolant?.pipes ?? {}).filter(({ role }) => role.startsWith('heater'))
        .map(({ role, points }) => ({ data: role as HeaterRole, points })),
      { core: 0.0034, bead: 0.0052, spacing: 0.035, colour: new Color('#7ee08a') },
    )
    for (const set of [refrigerant, air, heater]) (set.beads.material as MeshStandardMaterial).emissiveIntensity = 0.15
    return { refrigerant, air, heater }
  }, [rig.data, rig.coolant])
  useEffect(() => () => {
    flows?.refrigerant.dispose()
    flows?.air.dispose()
    flows?.heater.dispose()
  }, [flows])

  const sim = useRef<Climate | null>(null)
  const restarts = useRef(-1)
  const angles = useRef({ crank: 0, shaft: 0, shaftSpeed: 0, blower: 0, engaged: 0, door: 0 })
  const travel = useRef<Record<string, number>>({})
  const time = useRef(0)
  const published = useRef(0)
  const running = useRef(false)
  const group = useRef<Object3D>(null)

  useFrame((state, delta) => {
    const ac = useAc.getState()
    if (group.current) group.current.visible = ac.active
    if (!ac.active) {
      if (running.current) {
        for (const part of rig.parts) {
          part.object.position.copy(part.position)
          part.object.quaternion.copy(part.quaternion)
        }
        for (const m of [...rig.coil, ...rig.evaporator, ...rig.condenser]) m.emissive.setRGB(0, 0, 0)
      }
      running.current = false
      return
    }
    running.current = true
    if (!sim.current || restarts.current !== ac.restarts) {
      sim.current = new Climate(ac.outside, { rpm: ENGINE_RPM[ac.engine] })
      restarts.current = ac.restarts
      time.current = 0
      angles.current.door = ac.temperature
    }
    const climate = sim.current
    const car = climate.air
    const dt = frameStep(delta)
    const a = angles.current
    // The door follows the knob at the speed of its motor.
    a.door += Math.max(-DOOR_SPEED * dt, Math.min(DOOR_SPEED * dt, ac.temperature - a.door))
    // The engine is held at the speed picked, and dips when the compressor comes in.
    const inputs = { ac: ac.ac, fan: ac.fan, recirculate: ac.recirculate, outside: ac.outside, engineRpm: ENGINE_RPM[ac.engine], blend: a.door }
    climate.run(dt, ac.timeScale, inputs)
    const engine = climate.engine
    time.current += dt * ac.timeScale

    // Spinning parts, drawn slowed down. The pulley always turns with the engine; the shaft only
    // when the clutch holds it, and it spins down quickly when let go.
    const draw = dt / ac.slowMotion
    const crankSpeed = (engine.rpm / 60) * TAU
    a.crank += crankSpeed * draw
    const pulleySpeed = crankSpeed * PULLEY_RATIO
    a.engaged += ((car.clutch ? 1 : 0) - a.engaged) * Math.min(1, dt / 0.05)
    a.shaftSpeed += ((car.clutch ? pulleySpeed : 0) - a.shaftSpeed) * Math.min(1, dt / (car.clutch ? 0.04 : 0.25))
    a.shaft += a.shaftSpeed * draw
    a.blower += ((BLOWER_RPM[ac.fan] ?? 0) / 60) * TAU * draw

    for (const { object, position, quaternion } of rig.parts) {
      const data = object.userData
      const rotate = (angle: number) => object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), angle), quaternion)
      switch (data.acMotion) {
        case 'pulley':
          rotate(a.crank * PULLEY_RATIO)
          break
        case 'shaft':
          rotate(a.shaft)
          break
        case 'clutch':
          rotate(a.shaft)
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.travel * a.engaged)
          break
        case 'piston':
          // The tilted swashplate pushes each piston to and fro as the shaft turns.
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), -data.amplitude * Math.cos(data.phase - a.shaft))
          break
        case 'blower':
          rotate(a.blower)
          break
        case 'blend':
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.travel * a.door)
          break
        default:
          if (data.motion === 'rotate') rotate(a.crank * data.ratio)
      }
    }
    for (const m of rig.coil) {
      m.emissive.copy(COIL).multiplyScalar(0.6 * a.engaged)
      m.emissiveIntensity = 1
    }

    // Refrigerant, coloured by temperature and moving with the flow.
    const sections = car.sections()
    const coolant = climate.coolant
    if (flows) {
      const flow = car.flow / FULL_FLOW
      for (const pipe of flows.refrigerant.pipes) {
        const t = sections[pipe.data]
        temperatureColour(t, pipe.fluid.color)
        pipe.fluid.emissive.copy(pipe.fluid.color)
        pipe.fluid.emissiveIntensity = 0.45
        flows.refrigerant.tint(pipe, colour.copy(pipe.fluid.color).lerp(WHITE, 0.35))
        travel.current[pipe.data] = (travel.current[pipe.data] ?? 0) + SPEED[pipe.data] * flow * draw
        flows.refrigerant.place(pipe, travel.current[pipe.data])
      }
      // Air: over the heater core, through it, or both, as the door sits.
      const airFlow = (FAN_FLOW[ac.fan] ?? 0) / FAN_FLOW[4]
      travel.current.air = (travel.current.air ?? 0) + AIR_SPEED * airFlow * draw
      flows.air.beads.visible = airFlow > 0
      const airTemperature: Record<AirStretch, number> = {
        in: car.intake, cooled: car.afterEvap, over: car.afterEvap, through: car.heaterOut, out: car.vent,
      }
      for (const pipe of flows.air.pipes) {
        if ((pipe.data === 'over' && a.door > 0.97) || (pipe.data === 'through' && a.door < 0.03)) {
          flows.air.hide(pipe)
          continue
        }
        flows.air.tint(pipe, temperatureColour(airTemperature[pipe.data], colour))
        flows.air.place(pipe, travel.current.air)
      }
      // Coolant through the heater core, coloured on the coolant's own scale.
      const heaterSpeed = coolant.heaterFlow / (1050 * HEATER_BORE)
      travel.current.heater = (travel.current.heater ?? 0) + heaterSpeed * draw
      for (const pipe of flows.heater.pipes) {
        const t = pipe.data === 'heaterFeed' ? coolant.engine : pipe.data === 'heaterReturn' ? coolant.heater : (coolant.engine + coolant.heater) / 2
        coolantColour(t, pipe.fluid.color)
        pipe.fluid.emissive.copy(pipe.fluid.color)
        pipe.fluid.emissiveIntensity = 0.45
        if (heaterSpeed <= 0) {
          flows.heater.hide(pipe)
          continue
        }
        flows.heater.tint(pipe, colour.copy(pipe.fluid.color).lerp(WHITE, 0.35))
        flows.heater.place(pipe, travel.current.heater)
      }
    }
    for (const m of rig.evaporator) {
      m.emissive.copy(temperatureColour(car.evaporator, colour)).multiplyScalar(car.evaporator < 15 ? 0.35 : 0)
      m.emissiveIntensity = 1
    }
    for (const m of rig.condenser) {
      m.emissive.copy(temperatureColour(sections.condenser, colour)).multiplyScalar(car.clutch ? 0.25 : 0)
      m.emissiveIntensity = 1
    }

    if (state.clock.elapsedTime - published.current > 0.1) {
      published.current = state.clock.elapsedTime
      ac.publish({
        clutch: car.clutch,
        stopped: car.stopped,
        wanted: inputs.ac && inputs.fan > 0 && engine.running,
        engineRpm: Math.round(engine.rpm),
        throttle: engine.throttle,
        throttleFree: engine.free,
        drag: engine.drag,
        fall: engine.fall,
        compressorRpm: (a.shaftSpeed / TAU) * 60,
        high: car.high,
        low: car.low,
        condensing: saturationTemperature(car.high),
        boiling: saturationTemperature(car.low),
        evaporator: car.evaporator,
        intake: car.intake,
        vent: car.vent,
        cabin: car.cabin,
        outside: ac.outside,
        cooling: car.cooling,
        power: car.power,
        cycles: car.cycles,
        sections,
        blend: a.door,
        afterEvap: car.afterEvap,
        heaterOut: car.heaterOut,
        core: coolant.heater,
        coolant: coolant.engine,
        heating: car.heating,
        time: time.current,
      })
    }
  })

  if (!flows) return null
  return (
    <group ref={group} visible={false}>
      {flows.refrigerant.cores.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      {flows.heater.cores.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      <primitive object={flows.refrigerant.beads} />
      <primitive object={flows.air.beads} />
      <primitive object={flows.heater.beads} />
    </group>
  )
}
