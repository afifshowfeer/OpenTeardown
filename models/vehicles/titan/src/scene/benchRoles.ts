import type { Object3D } from 'three'
import type { Look, Role } from '@openteardown/core/views'
import type { AirLook, DrivelineLook, EngineLook, GearboxLook, LightsLook, SteeringLook, SuspensionLook } from '../sim/viewStores.ts'

/**
 * What each of the truck's working views shows (TRUCK.md phase 11) and where its cameras look from. A mesh is shown when it
 * or one of its parents matches the view's parts, drawn see-through when one of them is a casing, hidden otherwise. Names are
 * the model's (phase 8; TRUCK.md "Phase 8 notes"). Model axes: X left, Y up, Z forward.
 */

function roleBy(parts: RegExp, casings: RegExp, hidden?: RegExp) {
  return (object: Object3D | null): Role => {
    let role: Role = null
    for (let node = object; node; node = node.parent) {
      if (hidden?.test(node.name)) return null
      if (casings.test(node.name)) return 'casing'
      if (!role && parts.test(node.name)) role = 'part'
    }
    return role
  }
}

/** The gearbox on its stand: the box with its clutch and flywheel, the case see-through. */
export const gearboxRole = roleBy(/^(Gearbox|Flywheel)$/, /^(GearboxCase|ClutchCover)$/)

export const GEARBOX_LOOKS: Record<GearboxLook, Look> = {
  all: { label: 'The whole box', frame: ['Gearbox', 'Clutch', 'Flywheel'], from: [1, 0.55, 0.35] },
  // From above, so the main collar's travel between the gears shows.
  main: { label: 'Main box collars', frame: ['MainGear_L', 'MainGear_1', 'MainGear_4'], from: [0.35, 1, 0.15] },
  splitter: { label: 'Splitter', frame: ['CollarSplit', 'SplitterGear', 'DriveGear'], from: [0.8, 0.8, 0.6] },
  range: { label: 'Range', frame: ['ReductionGear', 'CollarRange', 'DriveGear'], from: [0.9, 0.5, -0.7] },
  clutch: { label: 'Clutch and brake', frame: ['Clutch', 'Flywheel', 'ReleaseBearing'], from: [1, 0.45, 0.9] },
}

/** The driveline on rollers: shafts, transfer case, axles' centres and the wheels; the cases see-through. */
export const drivelineRole = roleBy(
  /^(Gearbox|Flywheel|Prop_\d|TransferCase|AxleHousing_\d|DiffCarrier_\d|PinionGear_\d|ThroughShaft_\d|InterAxle(Case)?_\d|HalfShaft_\d[LR]|JointFork_\d[LR]|StubShaft_\d[LR]|Hub(Carrier|Ring)_\d[LR]|Wheel_\d[LR])$/,
  /^(GearboxCase|ClutchCover|TransferCaseShell|AxleHousing_\d|(Tyre|Rim|Drum|Hub)_\d[LR])$/,
)

export const DRIVELINE_LOOKS: Record<DrivelineLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R'], from: [0.75, 0.9, 0.35] },
  transfer: { label: 'Transfer case', frame: ['TransferCase'], from: [0.9, 0.5, 0.5] },
  front: { label: 'Front axles', frame: ['Wheel_1L', 'Wheel_2R'], from: [0.8, 0.7, 0.9] },
  bogie: { label: 'Rear bogie', frame: ['Wheel_3L', 'Wheel_4R'], from: [0.8, 0.7, -0.9] },
}

/** The engine and everything it turns, to the hubs: the block, the gearbox's and transfer case's cases, the axles and wheels see-through. */
export const engineRole = roleBy(
  /^(Engine|Crankshaft|Camshaft|OilPump|Liners|Injectors|TurboWheels|Burn_\d|(Piston|Rod)_\d|(Pushrod|RockerArm|Valves|ValveSpring)_\d[EI]|Timing_\w+|Gearbox|Flywheel|Prop_\d|TransferCase|AxleHousing_\d|DiffCarrier_\d|PinionGear_\d|ThroughShaft_\d|InterAxle(Case)?_\d|HalfShaft_\d[LR]|JointFork_\d[LR]|StubShaft_\d[LR]|Hub(Carrier|Ring)_\d[LR]|Wheel_\d[LR])$/,
  /^(EngineBlock|Turbo|IntakeManifold|ExhaustManifold|GearboxCase|ClutchCover|TransferCaseShell|AxleHousing_\d|(Tyre|Rim|Drum|Hub)_\d[LR])$/,
)

export const ENGINE_LOOKS: Record<EngineLook, Look> = {
  all: { label: 'The whole line', frame: ['EngineBlock', 'Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R'], from: [0.9, 0.7, 0.45] },
  cylinders: { label: 'Pistons and crankshaft', frame: ['Crankshaft', 'Piston_1', 'Piston_6'], from: [0.55, 0.35, 1] },
  valves: { label: 'Valves and injectors', frame: ['Valves_4E', 'Valves_6I', 'RockerArm_4E', 'RockerArm_6I'], from: [0.9, 0.7, 0.35] },
  turbo: { label: 'Turbocharger', frame: ['Turbo', 'TurboWheels'], from: [0.9, 0.4, -0.5] },
  clutch: { label: 'Clutch', frame: ['Clutch', 'Flywheel', 'ReleaseBearing'], from: [1, 0.45, 0.9] },
  front: { label: 'Front box', frame: ['MainGear_L', 'MainGear_1', 'MainGear_4'], from: [0.6, 1, 0.15] },
  back: { label: 'Splitter and range', frame: ['SplitterGear', 'DriveGear', 'ReductionGear'], from: [0.9, 0.7, -0.4] },
  transfer: { label: 'Transfer case', frame: ['TransferCase'], from: [0.9, 0.5, 0.5] },
  axle: { label: "An axle's differential", frame: ['DiffCarrier_4', 'PinionGear_4'], from: [0.7, 0.7, 0.7] },
  hub: { label: 'A hub', frame: ['HubCarrier_1L', 'HubRing_1L'], from: [1, 0.35, 0.45] },
}

/** Steering: from the handwheel to the four front wheels; the box, frame and wheels see-through, the brakes left out. */
export const steeringRole = roleBy(
  /^(SteeringWheel|SteeringColumn|IntermediateShaft|Steering(Box|Pump|Worm|Piston|Sector|Balls|Reservoir)|SteeringHose_\w+|PitmanArm|RelayLever|RelayLink|RelayBracket|DragLink_\d|TieRod_\d|Knuckle_[12][LR]|AxleHousing_[12]|Rail_L|Timing_(Compressor|CompressorIdler|Crank))$/,
  /^(SteeringBox|AxleHousing_[12]|Rail_L|(Tyre|Rim|Drum|Hub)_[12][LR])$/,
  /^(Shoe[AB]|SCam|ChamberRod|ChamberSpring|HubCarrier|HubRing)_/,
)

export const STEERING_LOOKS: Record<SteeringLook, Look> = {
  all: { label: 'Everything', frame: ['SteeringWheel', 'Wheel_1L', 'Wheel_1R', 'Wheel_2L', 'Wheel_2R'], from: [0.75, 0.6, 1] },
  wheel: { label: 'Wheel and column', frame: ['SteeringWheel', 'SteeringColumn', 'IntermediateShaft'], from: [1, 0.35, 0.35] },
  box: { label: 'Steering box', frame: ['SteeringBox'], from: [1, 0.35, 0.5] },
  pump: { label: 'Pump, reservoir and hoses', frame: ['SteeringPump', 'SteeringReservoir', 'SteeringBox'], from: [1, 0.7, 0.1] },
  axle1: { label: 'Axle 1', frame: ['Wheel_1L', 'Wheel_1R', 'TieRod_1'], from: [0.35, 0.7, -1] },
  axle2: { label: 'Relay and axle 2', frame: ['RelayLever', 'RelayLink', 'Wheel_2L'], from: [1, 0.45, 0.4] },
}

/** Air and brakes: the compressor, tanks, valves and pipes, the wheels' brakes inside their see-through drums, the pedal, valve and gauges. */
export const airRole = roleBy(
  /^(AirCompressor|AirTanks|AirSystem|Wheel_\d[LR]|KnuckleBody_\d[LR]|AxleHousing_\d|Shoe[AB]_\d[LR]|SCam_\d[LR]|ChamberRod_\d[LR]|ChamberSpring_\d[LR]|ParkSpring_\d[LR]|HandValve|Pedal_Brake|Gauge_Air(Front|Rear))$/,
  /^((Tyre|Rim|Hub|Drum|KnuckleBody)_\d[LR]|AxleHousing_\d)$/,
)

export const AIR_LOOKS: Record<AirLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R', 'AirTanks'], from: [0.8, 1, 0.2] },
  tanks: { label: 'Dryer, protection valve and tanks', frame: ['AirTanks', 'AirDryer', 'ProtectionValve'], from: [0.9, 1, 0.7] },
  valve: { label: 'Foot valve, cut open', frame: ['FootValve', 'FootValvePlunger'], from: [1, 0.25, 0.2] },
  relays: { label: 'Rear relays and ABS valves', frame: ['RelayRear', 'RelaySpring', 'AbsValve_3L', 'AbsValve_4R'], from: [0.5, 1, -0.6] },
  front: { label: 'Front brakes', frame: ['Wheel_1L', 'Wheel_2L'], from: [1, 0.35, 0.6] },
  rear: { label: 'Rear brakes', frame: ['Wheel_3L', 'Wheel_4L'], from: [1, 0.35, -0.6] },
  brake: { label: 'One brake, opened', frame: ['ShoeA_4L', 'ShoeB_4L', 'ChamberRod_4L'], from: [-0.75, 0.35, -0.8] },
  cab: { label: 'Pedal, valve and gauges', frame: ['Pedal_Brake', 'HandValve', 'Gauge_AirFront', 'Gauge_AirRear'], from: [0.3, 0.6, -1] },
}

/** The lights: the whole truck, solid; the yard's own wall ahead (LightsYard.tsx). */
export const lightsRole = (): Role => 'part'

export const LIGHTS_LOOKS: Record<LightsLook, Look> = {
  all: { label: 'All', frame: ['Cab', 'FrontBumper', 'Wheel_4L', 'Wheel_4R'], from: [0.75, 0.3, 1] },
  front: { label: 'Front', frame: ['FrontBumper', 'LowerGrille', 'BullBar'], from: [0.35, 0.18, 1] },
  side: { label: 'Side', frame: ['Wheel_1L', 'Wheel_4L', 'Cab'], from: [1, 0.12, 0.05] },
  rear: { label: 'Rear', frame: ['RearLampBar', 'Wheel_4L', 'Wheel_4R'], from: [0.4, 0.3, -1] },
  wall: { label: 'Beam on the wall', frame: ['Yard_Wall'], from: [0, 0.35, -1] },
}

/** Suspension: the axles, springs, beams, rods and dampers; the frame see-through. */
export const suspensionRole = roleBy(
  /^(Axle_\d|Beam_[LR]|Trunnion|Spring_\d[LR]|SpringHangers_\d[LR]|Rocker(_|Bracket_|Plates_|Shackle_\d)[LR]|Damper(Body|Top)_\d[LR]|ReactionRod_\d[LR]|RodFrame_\d[LR]|RollLinkTop_\d[LR]|DragLink_\d|BumpStops|Rail_[LR]|Crossmembers|Ballast)$/,
  /^(Rail_[LR]|Crossmembers|Ballast)$/,
  // The bogie's mudguards hang from its axles; they would hide the beams.
  /^Mudguard_\d[LR]$/,
)

export const SUSPENSION_LOOKS: Record<SuspensionLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R'], from: [1, 0.45, 0.45] },
  front: { label: 'Front axles', frame: ['Axle_1', 'Axle_2'], from: [0.9, 0.4, 1] },
  bogie: { label: 'Bogie', frame: ['Axle_3', 'Axle_4', 'Trunnion'], from: [1, 0.35, -0.9] },
  under: { label: 'From behind', frame: ['Axle_3', 'Axle_4'], from: [0.15, 0.25, -1] },
}
