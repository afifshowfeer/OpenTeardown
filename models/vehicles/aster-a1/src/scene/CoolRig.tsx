import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { boilingPoint, DRIVING, type EngineCooling } from '../sim/cooling.ts'
import { PULLEY_RATIO } from '../sim/aircon.ts'
import { Climate } from '../sim/climate.ts'
import { useCool } from '../sim/coolStore.ts'
import { coolantColour } from '../sim/coolView.ts'
import { temperatureColour } from '../sim/acView.ts'
import { FluidPipes } from '@openteardown/core/fluid-pipes'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
}

/** Roles of the coolant routes in the model (see COOL_PIPES in blender/build_vehicle.py). */
type Role = 'engine' | 'bypass' | 'upper' | 'radTop' | 'radCore0' | 'radCore1' | 'radCore2' | 'radBottom' | 'lower'
  | 'heaterFeed' | 'heaterCore' | 'heaterReturn'

export interface CoolRigData {
  pipes: Record<string, { role: Role; points: number[][] }>
  air: Record<string, { side: 'in' | 'out'; points: number[][] }>
  pumpRatio: number
}

export function readCoolRig(root: Object3D): CoolRigData | null {
  const json = root.getObjectByName('Bay_CoolantHoses')?.userData.coolRig as string | undefined
  return json ? (JSON.parse(json) as CoolRigData) : null
}

const turn = new Quaternion()
const axis = new Vector3()
const colour = new Color()
const WHITE = new Color(1, 1, 1)
const TAU = 2 * Math.PI
const DENSITY = 1050 // kg/m³
/** Bore of each route, m², so that the beads move at the coolant's speed. Several routes share some flows. */
const AREA: Record<Role, number> = {
  engine: 6e-4, bypass: 2.5e-4, upper: 8e-4, radTop: 1e-3, radCore0: 4e-4, radCore1: 4e-4, radCore2: 4e-4, radBottom: 1e-3,
  lower: 8e-4, heaterFeed: 2e-4, heaterCore: 3e-4, heaterReturn: 2e-4,
}
const FAN_RPM = 2500
const BLOWER = 3 // the cabin fan's setting with the heater or the air conditioning on

/** Coolant flow (kg/s) along a route of each role, out of the sim's split. */
function flowFor(role: Role, sim: EngineCooling) {
  switch (role) {
    case 'engine': return sim.pumpFlow / 3 // three passages: either side of the block, and the head
    case 'bypass': return sim.bypassFlow
    case 'upper': case 'lower': return sim.radiatorFlow + (role === 'lower' ? sim.heaterFlow : 0)
    case 'radTop': case 'radBottom': return sim.radiatorFlow / 2
    case 'radCore0': case 'radCore1': case 'radCore2': return sim.radiatorFlow / 5
    default: return sim.heaterFlow
  }
}

/** Temperature along a route: the radiator's tubes cool from top to bottom, and so does the heater core. */
function temperatureFor(role: Role, sim: EngineCooling, lower: number) {
  const across = (k: number) => sim.engine + ((sim.radiator - sim.engine) * (2 * k + 1)) / 6
  switch (role) {
    case 'radCore0': return across(0)
    case 'radCore1': return across(1)
    case 'radCore2': return across(2)
    case 'radBottom': return sim.radiator
    case 'lower': return lower
    case 'heaterCore': return (sim.engine + sim.heater) / 2
    case 'heaterReturn': return sim.heater
    default: return sim.engine
  }
}

/**
 * Runs the engine's cooling system while its view is open: the belt turns the water pump, the coolant
 * flows round the engine and out through the thermostat, the bypass, the radiator and the heater core,
 * coloured by its temperature; the thermostat's valve opens as the wax melts, and the fans switch on
 * when the coolant gets too hot. With the air conditioning on, its condenser in front of the radiator
 * glows and warms the air that comes through, and the fans run for it too.
 */
export default function CoolRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const parts: Rest[] = []
    root.traverse((object) => {
      const data = object.userData
      if (data.coolMotion || data.acMotion === 'pulley' || (data.motion === 'rotate' && data.shaft === 'crank')) {
        parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone() })
      }
    })
    const condenser: MeshStandardMaterial[] = []
    root.getObjectByName('AC_Condenser')?.traverse((o) => o instanceof Mesh && condenser.push(o.material as MeshStandardMaterial))
    return { parts, condenser, data: readCoolRig(root) }
  }, [root])

  const flows = useMemo(() => {
    if (!rig.data) return null
    const coolant = new FluidPipes<Role>(
      Object.values(rig.data.pipes).map(({ role, points }) => ({ data: role, points })),
      { core: 0.0045, bead: 0.0062, spacing: 0.032, colour: new Color('#7ee08a') },
    )
    const air = new FluidPipes<'in' | 'out'>(
      Object.values(rig.data.air).map(({ side, points }) => ({ data: side, points })),
      { core: 0.0004, bead: 0.005, spacing: 0.07, colour: new Color('#c9d3e0') },
    )
    for (const set of [coolant, air]) (set.beads.material as MeshStandardMaterial).emissiveIntensity = 0.15
    return { coolant, air }
  }, [rig.data])
  useEffect(() => () => {
    flows?.coolant.dispose()
    flows?.air.dispose()
  }, [flows])

  const sim = useRef<Climate | null>(null)
  const restarts = useRef(-1)
  const angles = useRef({ crank: 0, fan: 0, fanSpeed: 0 })
  const travel = useRef<number[]>([])
  const airTravel = useRef(0)
  const time = useRef(0)
  const published = useRef(0)
  const running = useRef(false)
  const group = useRef<Object3D>(null)

  useFrame((state, delta) => {
    const cool = useCool.getState()
    if (group.current) group.current.visible = cool.active
    if (!cool.active) {
      if (running.current) {
        for (const part of rig.parts) {
          part.object.position.copy(part.position)
          part.object.quaternion.copy(part.quaternion)
        }
        for (const m of rig.condenser) m.emissive.setRGB(0, 0, 0)
      }
      running.current = false
      return
    }
    running.current = true
    if (!sim.current || restarts.current !== cool.restarts) {
      sim.current = new Climate(cool.outside, { cabin: cool.outside })
      restarts.current = cool.restarts
      time.current = 0
    }
    const car = sim.current.coolant
    const air = sim.current.air
    const dt = frameStep(delta)
    const drive = DRIVING[cool.driving]
    // With the heater on, the blower pushes cabin-bound air through the heater core; with the air conditioning on, through the evaporator.
    sim.current.update(dt * cool.timeScale, {
      ac: cool.ac, fan: cool.heater || cool.ac ? BLOWER : 0, recirculate: false, outside: cool.outside, engineRpm: drive.rpm, blend: cool.heater ? 1 : 0,
    }, drive)
    time.current += dt * cool.timeScale

    // Spinning parts, drawn slowed down.
    const draw = dt / cool.slowMotion
    const a = angles.current
    a.crank += (drive.rpm / 60) * TAU * draw
    // The fans run up quickly when switched on and coast down; at speed the passing air turns them a little.
    const fanTarget = car.fansTurn ? FAN_RPM : (drive.speed / 120) * 500
    a.fanSpeed += (fanTarget - a.fanSpeed) * Math.min(1, dt / (car.fansTurn ? 0.4 : 2))
    a.fan += (a.fanSpeed / 60) * TAU * draw
    for (const { object, position, quaternion } of rig.parts) {
      const data = object.userData
      const rotate = (angle: number) => object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), angle), quaternion)
      if (data.coolMotion === 'fan') rotate(-a.fan)
      else if (data.coolMotion === 'thermostat') object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.travel * car.opening)
      else if (data.acMotion === 'pulley') rotate(a.crank * PULLEY_RATIO)
      else if (data.motion === 'rotate') rotate(a.crank * data.ratio)
    }

    // Coolant, coloured by temperature and moving with the flow.
    const sections = car.sections()
    if (flows) {
      flows.coolant.pipes.forEach((pipe, i) => {
        const t = temperatureFor(pipe.data, car, sections.lower)
        coolantColour(t, pipe.fluid.color)
        pipe.fluid.emissive.copy(pipe.fluid.color)
        pipe.fluid.emissiveIntensity = 0.45
        const flow = flowFor(pipe.data, car)
        if (flow < 1e-4) {
          flows.coolant.hide(pipe)
          // Standing coolant is still there, just dimmer.
          pipe.fluid.emissiveIntensity = 0.15
          return
        }
        flows.coolant.tint(pipe, colour.copy(pipe.fluid.color).lerp(WHITE, 0.35))
        travel.current[i] = (travel.current[i] ?? 0) + (flow / (DENSITY * AREA[pipe.data])) * draw
        flows.coolant.place(pipe, travel.current[i])
      })
      // Air through the radiator: about 0.3 m² of core, at 1.2 kg/m³.
      airTravel.current += (car.air / (1.2 * 0.3)) * draw
      for (const pipe of flows.air.pipes) {
        flows.air.tint(pipe, temperatureColour(pipe.data === 'in' ? car.airIn : car.airOut, colour))
        flows.air.place(pipe, airTravel.current)
      }
    }

    // The condenser glows with its own temperature while it sheds heat, as brightly where it is see-through as where it is solid.
    const shedding = Math.min(1, Math.max(0, air.shed / 2000))
    for (const m of rig.condenser) {
      m.emissive.copy(temperatureColour(air.condenser, colour)).multiplyScalar((0.3 * shedding) / Math.max(0.1, m.opacity))
      m.emissiveIntensity = 1
    }

    if (state.clock.elapsedTime - published.current > 0.1) {
      published.current = state.clock.elapsedTime
      cool.publish({
        driving: cool.driving,
        rpm: drive.rpm,
        speed: drive.speed,
        outside: cool.outside,
        engine: car.engine,
        radiator: car.radiator,
        heater: car.heater,
        opening: car.opening,
        fan: car.fansTurn,
        fanHot: car.fan,
        fanCycles: car.fanCycles,
        ac: cool.ac && drive.rpm > 0,
        condenser: air.condenser,
        condenserHeat: air.shed,
        acPower: air.power,
        pumpFlow: car.pumpFlow,
        radiatorFlow: car.radiatorFlow,
        bypassFlow: car.bypassFlow,
        heaterFlow: car.heaterFlow,
        air: car.air,
        airIn: car.airIn,
        airOut: car.airOut,
        heatIn: car.heatIn,
        heatRadiator: car.heatRadiator,
        heatHeater: car.heatHeater,
        heatLost: car.heatLost,
        heatStored: car.heatStored,
        pressure: car.pressure,
        boilingPoint: boilingPoint(car.pressure),
        sections,
        time: time.current,
      })
    }
  })

  if (!flows) return null
  return (
    <group ref={group} visible={false}>
      {flows.coolant.cores.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      <primitive object={flows.coolant.beads} />
      <primitive object={flows.air.beads} />
    </group>
  )
}
