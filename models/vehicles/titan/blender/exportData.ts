/**
 * Writes data.json, the explorer's parts list for model.glb, from the specification (TRUCK.md, task 12 phase 8):
 * node names as blender/build.py draws them, masses and figures from src/spec.ts, so the two cannot drift
 * (tests/model.test.ts holds data.json to this). Run from the pack folder:
 *   node --experimental-strip-types blender/exportData.ts
 * Everything is the fictional design's, status "illustrative". Phase 9 adds the views (explode, isolate, cameras).
 */

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Component, ModelFile, Spec } from '../../../../packages/core/src/data/schema.ts'
import {
  AIR, AXLE_RATIO, AXLE_Z, BALLAST, BRAKES, CLUTCH, DRIVELINE, DRIVE_TEETH, ELECTRICS, ENGINE, ENGINE_LAYOUT, GUARDS, GEARBOX, GEAR_TEETH, GEOMETRY, LINKAGE, MASS, PARTS,
  STEERING, SUSPENSION, TURBO, TYRE, VALVE_GEAR,
} from '../src/spec.ts'

const s = (label: string, value: string | number, unit?: string): Spec =>
  ({ label, value, ...(unit ? { unit } : {}), sourceId: 'design', status: 'illustrative' })

/** A part's mass from the spec's parts table, found by the start of its name. */
function partMass(start: string): Spec {
  const part = PARTS.find(p => p.name.startsWith(start))
  if (!part) throw new Error(`no part "${start}" in PARTS`)
  return s('Mass', part.mass, 'kg')
}

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const mm = (m: number) => Math.round(m * 1000)
const percent = (share: number) => round(share * 100, 1)
/** A link's length, joint to joint. */
const link = (a: readonly number[], b: readonly number[]) => s('Length, joint to joint', mm(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])), 'mm')

type Entry = Omit<Component, 'parentId'> & { parentId?: string | null }

function part(parentId: string | null, id: string, name: string, meshName: string, category: string, description: string, specs: Spec[] = [], group?: string): Component {
  return { id, parentId, name, category, meshName, description, ...(group ? { group } : {}), specs }
}

export function dataJson(): ModelFile {
  const c: Component[] = []
  const add = (e: Entry) => c.push({ parentId: null, ...e } as Component)
  const steered = [0, 1]

  // Chassis
  add({ id: 'frame', name: 'Frame', category: 'chassis', meshName: 'Frame', group: 'Chassis',
    description: 'Two steel ladder rails with bolted crossmembers, running the length of the truck. Everything else hangs off it; it flexes a little in twist, which helps keep all eight wheels on uneven ground.',
    specs: [s('Overall length', mm(GEOMETRY.frontZ - GEOMETRY.rearZ), 'mm'), s('Rail height', mm(GEOMETRY.frameTop), 'mm'), s('Axle 1 to axle 4', mm(AXLE_Z[0] - AXLE_Z[3]), 'mm')] })
  c.push(part('frame', 'rail_left', 'Left frame rail', 'Rail_L', 'chassis', 'A C-section rail with an inner liner along the highly loaded middle.', [partMass('frame rail, left')]))
  c.push(part('frame', 'rail_right', 'Right frame rail', 'Rail_R', 'chassis', 'The right-hand rail, a mirror of the left.', [partMass('frame rail, right')]))
  c.push(part('frame', 'crossmembers', 'Crossmembers', 'Crossmembers', 'chassis', 'Tie the rails together and carry the engine, gearbox, transfer case and bogie mounts.', [partMass('crossmembers')]))
  c.push(part('frame', 'front_bumper', 'Front bumper', 'FrontBumper', 'chassis', 'A steel beam across the front ends of the rails, with the towing eye.', [partMass('front bumper')]))
  c.push(part('frame', 'lamp_band', 'Lamp band', 'LowerGrille', 'chassis', 'Carries the headlamp units each side of the cooling pack\'s lower air inlet.'))
  add({ id: 'guards', name: 'Guards', category: 'chassis', meshName: 'Guards', group: 'Chassis',
    description: 'Steel round what is easily broken off the road. Fitted as standard; the test drive\'s settings take them off.', specs: [s('Mass', GUARDS.reduce((m, p) => m + p.mass, 0), 'kg')] })
  for (const [mesh, name, text, mass] of [
    ['BullBar', 'Bull bar', 'Bent tube ahead of the grille and lamps, with two driving lamps.', 'bull bar'],
    ['StoneGuards', 'Stone guards', 'Rods before the headlamps\' glass.', ''],
    ['SumpGuard', 'Sump guard', 'A ribbed plate under the cooling pack.', 'sump guard'],
    ['SideRails', 'Side rails', 'Keep people and bicycles from going under between the axles.', 'side rails'],
    ['Rack', 'Rack', 'Bars before the rear window and the spare wheel, in case a load slides forward.', 'rack'],
  ] as const) c.push(part('guards', mesh.toLowerCase(), name, mesh, 'chassis', text, mass ? [s('Mass', GUARDS.find((p) => p.name.startsWith(mass))!.mass, 'kg')] : []))
  c.push(part('frame', 'rear_crossmember', 'Rear crossmember', 'RearCrossmember', 'chassis', 'Closes the frame at the back and carries the coupling point for a later trailer.', [partMass('rear crossmember')]))

  // Cab
  add({ id: 'cab', name: 'Cab', category: 'cab', meshName: 'Cab', group: 'Cab',
    description: 'A cab-over: the driver sits above the engine and the first axle, which keeps the truck short and lets the driver see the ground close in front.',
    specs: [partMass('cab shell'), s('Floor height', mm(GEOMETRY.cabFloor), 'mm')] })
  c.push(part('cab', 'cab_shell', 'Cab shell', 'CabShell', 'cab', 'The steel shell, with wheel arches in the floor over the first axle so the wheels can rise at full twist.'))
  c.push(part('cab', 'door_left', 'Driver\'s door', 'Door_L', 'cab', 'Hinged at its front edge.'))
  c.push(part('cab', 'door_right', 'Passenger door', 'Door_R', 'cab', 'Hinged at its front edge.'))
  c.push(part('cab', 'seat_driver', 'Driver\'s seat', 'Seat_Driver', 'cab', 'On the left, ahead of the gear lever.'))
  c.push(part('cab', 'steering_wheel', 'Steering wheel', 'SteeringWheel', 'cab', 'Turns the steering box through the column.', [s('Turns lock to lock', STEERING.turnsLockToLock), s('Overall ratio', STEERING.ratio, ': 1')]))
  c.push(part('cab', 'pedal_clutch', 'Clutch pedal', 'Pedal_Clutch', 'cab', 'Frees the twin-plate clutch; pressed to the floor it also works the clutch brake, which stops the gearbox for a quiet shift into first or reverse.', [s('Clutch bites from', percent(CLUTCH.biteStart), '% of the travel'), s('Clutch brake works from', percent(CLUTCH.brakeFrom), '% of the travel')]))
  c.push(part('cab', 'pedal_brake', 'Brake pedal', 'Pedal_Brake', 'cab', 'Works the dual-circuit foot valve: one circuit for the front axles, one for the rear.', [s('Pressure asked for, floored', BRAKES.valveFull, 'bar')]))
  c.push(part('cab', 'pedal_accelerator', 'Accelerator', 'Pedal_Accelerator', 'cab', 'Asks the engine for torque.', [s('Road speed limiter', ENGINE.speedLimiter.limitKmh, 'km/h')]))
  c.push(part('cab', 'gear_lever', 'Gear lever', 'GearLever', 'cab', 'Picks the main gear in an H-gate, with the range switch on its front face and the splitter button on its side: 18 forward speeds from 6 lever positions.', [s('Reverse goes in below', GEARBOX.reverseKmh, 'km/h')]))
  c.push(part('cab', 'hand_valve', 'Parking brake valve', 'HandValve', 'cab', 'Lets the air out of the spring brakes\' chambers, so their springs apply the rear brakes.', [s('Spring brakes are free above', BRAKES.releaseBar, 'bar')]))

  // Powertrain
  add({ id: 'engine', name: 'Engine', category: 'powertrain', meshName: 'Engine', group: 'Powertrain',
    description: 'A turbo diesel V6 under the cab, mounted lengthways: two banks of three cylinders at 90°.',
    specs: [partMass('engine'), s('Displacement', round(ENGINE.displacement * 1000, 1), 'l'), s('Cylinders', ENGINE.cylinders), s('Bore and stroke', `${mm(ENGINE.bore)} x ${mm(ENGINE.stroke)}`, 'mm'), s('Firing order', ENGINE.firingOrder.join('-')), s('Peak torque', Math.max(...ENGINE.torqueCurve.nm), 'N·m'), s('Peak power at', ENGINE.peakPowerRpm, 'rpm'), s('Idle', ENGINE.idleRpm, 'rpm')] })
  c.push(part('engine', 'engine_block', 'Block and head', 'EngineBlock', 'powertrain', 'Six cylinders in two banks of three, four valves each. Two connecting rods share each of the crank\'s three throws, so it fires in pairs: 90° apart, then 150°.', [s('Angle between the banks', ENGINE.bankAngle, '°'), s('From cylinder to cylinder', mm(ENGINE_LAYOUT.pitch), 'mm')]))
  c.push(part('engine', 'turbo', 'Turbocharger', 'Turbo', 'powertrain', 'Exhaust gas spins a turbine that drives a compressor, pushing more air into the cylinders; it takes a moment to spin up.', [s('Boost at full load', Math.max(...TURBO.boostFull.bar), 'bar'), s('Torque without boost', percent(TURBO.smokeFloor), '% of full')]))
  c.push(part('engine', 'crankshaft', 'Crankshaft', 'Crankshaft', 'powertrain', 'Three throws 120° apart, two rods on each, between four main bearings, with counterweights on its webs. It turns the pistons\' push into the torque the clutch passes on.', [s('Throw', mm(ENGINE.stroke / 2), 'mm')]))
  for (let n = 1; n <= ENGINE.cylinders; n++) {
    c.push(part('engine', `piston_${n}`, `Piston ${n}`, `Piston_${n}`, 'powertrain', `Cylinder ${n}, on the ${n <= 3 ? 'right' : 'left'} bank: a steel piston with a bowl in its crown, where the fuel burns, and three rings.`, [s('Diameter', mm(ENGINE.bore), 'mm'), s('Stroke', mm(ENGINE.stroke), 'mm')]))
    c.push(part('engine', `rod_${n}`, `Connecting rod ${n}`, `Rod_${n}`, 'powertrain', `Joins piston ${n} to the crank; it shares its throw with rod ${n <= 3 ? n + 3 : n - 3}.`, [s('Length, eye to eye', mm(ENGINE.rod), 'mm')]))
  }
  c.push(part('engine', 'camshaft', 'Camshaft', 'Camshaft', 'powertrain', 'One shaft in the valley, turned by the crank through the timing gears at half its speed. Its twelve lobes lift the followers and pushrods.', [s('Turns for each turn of the crank', 0.5), s('Valve lift, inlet and exhaust', `${mm(VALVE_GEAR.intake.lift)} and ${mm(VALVE_GEAR.exhaust.lift)}`, 'mm')]))
  c.push(part('engine', 'injectors', 'Injectors and rocker shafts', 'Injectors', 'powertrain', 'An injector stands over the middle of each cylinder, fed from a high pressure rail along its bank.', [s('Fuel at idle', ENGINE.bsfc.idleLph, 'l/h'), s('Fuel at its best', ENGINE.bsfc.best, 'g/kWh')]))
  c.push(part('engine', 'oil_pump', 'Oil pump', 'OilPump', 'powertrain', 'Below the crank, driven by its gear: it sends oil through the filters to the bearings.'))
  c.push(part('engine', 'flywheel', 'Flywheel', 'Flywheel', 'powertrain', 'On the back of the crank: it smooths the uneven firing, the clutch presses against it and the starter turns its toothed rim.', [s('Inertia, with crank and clutch', ENGINE.inertia, 'kg·m²')]))
  c.push(part('engine', 'air_compressor', 'Air compressor', 'AirCompressor', 'powertrain', 'Driven by the engine, it fills the air tanks that work the brakes, the shifts and the differential locks.', [s(`Free air at ${AIR.flowRpm} rpm`, AIR.flowLpm, 'l/min'), s('Pumps between', `${AIR.cutIn} and ${AIR.cutOut}`, 'bar')]))
  c.push(part('engine', 'cooling', 'Cooling pack', 'CoolingPack', 'powertrain', 'Radiator and intercooler ahead of the engine, with the fan behind them.', [partMass('cooling package')]))

  add({ id: 'gearbox', name: 'Gearbox', category: 'powertrain', meshName: 'Gearbox', group: 'Powertrain',
    description: 'An 18-speed range-splitter gearbox with twin countershafts: a main box of six gears, then a smaller back box with the splitter and the range. Every gear is always in mesh; sliding dog collars (orange) pick which ones carry the drive.',
    specs: [partMass('clutch housing'), s('Forward speeds', 18), s('Lowest ratio', round(GEARBOX.main.L * GEARBOX.range.low * GEARBOX.split.lo, 2), ': 1'), s('Top ratio', round(GEARBOX.main[4] * GEARBOX.range.high * GEARBOX.split.hi, 3), ': 1')] })
  c.push(part('gearbox', 'clutch', 'Clutch', 'Clutch', 'powertrain', 'Two friction plates between the flywheel and a pressure plate.', [s('Plates', CLUTCH.plates), s('Diameter', mm(CLUTCH.diameter), 'mm'), s('Holds up to', CLUTCH.capacity, 'N·m')]))
  c.push(part('gearbox', 'gearbox_case', 'Gearbox case', 'GearboxCase', 'powertrain', 'Hidden in the cut-open views.'))
  c.push(part('gearbox', 'input_shaft', 'Input shaft', 'InputShaft', 'powertrain', 'Turned by the clutch\'s plates; its gear drives both countershafts at half its speed.', [s('Teeth, input and countershaft', GEAR_TEETH.input.join(' and '))]))
  c.push(part('gearbox', 'countershaft', 'Left countershaft', 'Countershaft', 'powertrain', 'Always turns with the input. Each of the two countershafts carries half the load, and the mainshaft\'s gears float between them.', [s('Turns for each turn of the input', GEAR_TEETH.input[0] / GEAR_TEETH.input[1])]))
  c.push(part('gearbox', 'countershaft_right', 'Right countershaft', 'Countershaft_R', 'powertrain', 'The twin of the left one.', [s('Turns for each turn of the input', GEAR_TEETH.input[0] / GEAR_TEETH.input[1])]))
  c.push(part('gearbox', 'mainshaft', 'Mainshaft', 'Mainshaft', 'powertrain', 'Carries the main gears, free to turn until a collar locks one to the shaft.', [s('Distance to each countershaft', mm(GEAR_TEETH.centres), 'mm')]))
  for (const g of ['L', '1', '2', '3', '4', 'R'] as const) {
    const [main, counter] = GEAR_TEETH.main[g]
    c.push(part('gearbox', `main_gear_${g.toLowerCase()}`, g === 'R' ? 'Reverse gear' : g === 'L' ? 'Low gear' : `Main gear ${g}`, `MainGear_${g}`, 'powertrain',
      g === 'R' ? 'Turned the other way round by an idler on each side.' : 'Turns freely on the mainshaft until its collar locks it there.',
      [s('Teeth, gear and countershaft', `${main} and ${counter}`), s('Main box ratio', GEARBOX.main[g], ': 1')]))
  }
  c.push(part('gearbox', 'collar_split', 'Splitter collar', 'CollarSplit', 'powertrain', 'Moved by air, at the driver\'s button: sends the mainshaft\'s drive to the back box through the drive gear (low split) or the splitter gear (high split), half a step between the main gears.', [s('High split', GEARBOX.split.hi, ': 1')]))
  for (const [k, name, text] of [['34', 'Collar, 3rd and 4th', 'gears 3 and 4'], ['12', 'Collar, 1st and 2nd', 'gears 1 and 2'], ['LR', 'Collar, low and reverse', 'the low and reverse gears']] as const) {
    c.push(part('gearbox', `collar_main_${k.toLowerCase()}`, name, `CollarMain_${k}`, 'powertrain', `Slides on the mainshaft between ${text}, moved by the gear lever through its fork.`, [s('Goes in cleanly within', GEARBOX.dog.clean, 'rpm'), s('Grinds up to', GEARBOX.dog.grind, 'rpm')]))
  }
  c.push(part('gearbox', 'drive_gear', 'Back box drive gear', 'DriveGear', 'powertrain', 'Drives the back box\'s two countershafts in low split; in high range the output takes its drive straight from it.', [s('Teeth, gear and countershaft', GEAR_TEETH.drive.join(' and '))]))
  c.push(part('gearbox', 'splitter_gear', 'Splitter gear', 'SplitterGear', 'powertrain', 'Drives the same countershafts a little faster in high split.', [s('Teeth, gear and countershaft', GEAR_TEETH.splitter.join(' and '))]))
  c.push(part('gearbox', 'aux_countershaft', 'Back box countershaft', 'AuxCounter', 'powertrain', 'One of the pair that carries the drive round the output shaft for the splitter and low range.', [s('Distance to the output shaft', mm(GEAR_TEETH.auxCentres), 'mm')]))
  c.push(part('gearbox', 'reduction_gear', 'Range reduction gear', 'ReductionGear', 'powertrain', 'The biggest gear in the back box: low range drives the output through it.', [s('Teeth, gear and countershaft', GEAR_TEETH.reduction.join(' and ')), s('Low range', GEARBOX.range.low, ': 1')]))
  c.push(part('gearbox', 'collar_range', 'Range collar', 'CollarRange', 'powertrain', 'Moved by air at the range switch: joins the output shaft to the reduction gear for low range or to the drive gear for high.', [s('Shift time', GEARBOX.rangeTime, 's'), s('Air needed', GEARBOX.rangeMinBar, 'bar')]))
  c.push(part('gearbox', 'output_shaft', 'Output shaft', 'OutputShaft', 'powertrain', 'Passes the drive to the first propshaft.', [s('Most torque, in the lowest gear', Math.round((Math.max(...ENGINE.torqueCurve.nm) * GEARBOX.main.L * GEARBOX.range.low * GEARBOX.split.lo) / 100) * 100, 'N·m')]))
  c.push(part('gearbox', 'reverse_idler', 'Reverse idler', 'ReverseIdler', 'powertrain', 'An extra gear in the path, one on each side, that turns the mainshaft the other way.', [s('Reverse main ratio', GEARBOX.main.R, ': 1')]))

  // Driveline
  add({ id: 'transfer', name: 'Transfer case', category: 'driveline', meshName: 'TransferCase', group: 'Driveline',
    description: 'Splits the drive between the front and rear axle pairs through a lockable centre differential, and can disconnect the front axles.',
    specs: [partMass('transfer case'), s('Share to the front', DRIVELINE.centreFront * 100, '%')] })
  c.push(part('transfer', 'drop_gears', 'Drop gears', 'DropGears', 'driveline', 'Bring the drive down and across to the centre differential.', [s('Teeth, each of three', DRIVE_TEETH.drop), s('Ratio', DRIVELINE.transferRatio, ': 1')]))
  c.push(part('transfer', 'centre_diff', 'Centre differential', 'CentreDiff', 'driveline', 'A planetary gear: its five planets turn with the drive, its sun drives the front axles and its larger ring the rear, which is why the rear gets more. It lets front and rear turn at different speeds in a corner.', [s('Teeth, sun, planet and ring', `${DRIVE_TEETH.centre.sun}, ${DRIVE_TEETH.centre.planet} and ${DRIVE_TEETH.centre.ring}`)]))
  c.push(part('transfer', 'centre_sun', 'Front side gear', 'CentreSun', 'driveline', 'The differential\'s sun, to the front axles through the front drive collar.', [s('Teeth', DRIVE_TEETH.centre.sun), s('Share of the torque', percent(DRIVELINE.centreFront), '%')]))
  c.push(part('transfer', 'centre_ring', 'Rear side gear', 'CentreRing', 'driveline', 'The differential\'s ring, to the rear axles.', [s('Teeth', DRIVE_TEETH.centre.ring), s('Share of the torque', percent(1 - DRIVELINE.centreFront), '%')]))
  c.push(part('transfer', 'collar_centre_lock', 'Centre lock collar', 'CollarCentreLock', 'driveline', 'Locks the centre differential for loose ground.', [s('Goes in below', DRIVELINE.lockWindowRpm, 'rpm across it'), s('Air needed', DRIVELINE.lockMinBar, 'bar')]))
  c.push(part('transfer', 'collar_front_drive', 'Front drive collar', 'CollarFrontDrive', 'driveline', 'Connects or frees the front axles.', [s('Air needed', DRIVELINE.lockMinBar, 'bar')]))
  add({ id: 'propshafts', name: 'Propshafts', category: 'driveline', group: 'Driveline',
    description: 'Five shafts with a universal joint at each end and a sliding spline, so they follow the axles up and down.',
    specs: [partMass('propshafts')] })
  const props = ['gearbox to transfer case', 'transfer case to axle 2', 'axle 2 to axle 1', 'transfer case to axle 3', 'axle 3 to axle 4']
  props.forEach((what, i) => c.push(part('propshafts', `prop_${i + 1}`, `Propshaft ${i + 1}`, `Prop_${i + 1}`, 'driveline', `From the ${what}.`, [s('Torque to twist it', Math.round((DRIVELINE.propStiffness * Math.PI) / 180), 'N·m for each degree')])))

  // Axles and wheels
  for (let i = 0; i < 4; i++) {
    const n = i + 1
    const front = steered.includes(i)
    add({ id: `axle_${n}`, name: `Axle ${n}`, category: 'axles', meshName: `Axle_${n}`, group: 'Axles and wheels',
      description: `A solid driven axle${front ? ' that steers' : ''}, with a differential in the middle and a reduction gear in each hub, so the half shafts carry less torque.${i === 1 || i === 2 ? ' A through-drive passes power on to the next axle.' : ''}`,
      specs: [s('Unsprung mass', front ? MASS.unsprung.front : MASS.unsprung.rear, 'kg'), s('Static load, empty', MASS.axleLoad[i], 'kg'), s('Overall ratio', round(AXLE_RATIO, 2), ': 1'), s('Hub reduction', DRIVELINE.hubReduction, ': 1'), s('Distance from axle 1', mm(AXLE_Z[0] - AXLE_Z[i]), 'mm')] })
    c.push(part(`axle_${n}`, `axle_housing_${n}`, `Axle ${n} housing`, `AxleHousing_${n}`, 'axles', 'The beam with the differential housing.', [s('Clear of the ground by', mm(GEOMETRY.clearanceAxle), 'mm')]))
    c.push(part(`axle_${n}`, `crown_${n}`, `Axle ${n} differential`, `DiffCarrier_${n}`, 'driveline', 'The crown wheel and the differential it carries: a spider of small gears between two side gears lets the wheels turn at different speeds and gives each the same torque.', [s('Teeth, crown wheel and pinion', DRIVELINE.crownTeeth.join(' and '))]))
    c.push(part(`axle_${n}`, `pinion_gear_${n}`, `Axle ${n} pinion`, `PinionGear_${n}`, 'driveline', 'Turns the crown wheel; set below its middle, so its curved teeth slide as they roll and run quietly.', [s('Teeth', DRIVELINE.crownTeeth[1]), s('Turns for each turn of the crown wheel', round(DRIVELINE.crownTeeth[0] / DRIVELINE.crownTeeth[1]))]))
    c.push(part(`axle_${n}`, `lock_${n}`, `Axle ${n} differential lock`, `LockCollar_${n}`, 'driveline', 'Joins the left half shaft to the crown wheel, so both wheels must turn together.', [s('Goes in below', DRIVELINE.lockWindowRpm, 'rpm across it'), s('Air needed', DRIVELINE.lockMinBar, 'bar')]))
    if (i === 1 || i === 2) {
      c.push(part(`axle_${n}`, `inter_axle_${n}`, `Differential between axles ${i === 1 ? '1 and 2' : '3 and 4'}`, `InterAxle_${n}`, 'driveline', 'Shares the drive between this axle and the next one along, and lets them turn at different speeds. Its lock joins the two.', [s('Share to each axle', percent(DRIVELINE.interAxle), '%')]))
      c.push(part(`axle_${n}`, `through_shaft_${n}`, `Axle ${n} through shaft`, `ThroughShaft_${n}`, 'driveline', 'Passes the drive over the crown wheel to the next axle.'))
    }
    for (const [side, word] of [['L', 'left'], ['R', 'right']] as const) {
      c.push(part(`axle_${n}`, `half_shaft_${n}${side.toLowerCase()}`, `Axle ${n} ${word} half shaft`, `HalfShaft_${n}${side}`, 'driveline', `From the differential to the hub's sun gear${front ? ', through a joint at the kingpin' : ''}.`, [s('Turns for each turn of the wheel', DRIVELINE.hubReduction)]))
      c.push(part(`axle_${n}`, `hub_planets_${n}${side.toLowerCase()}`, `Axle ${n} ${word} hub reduction`, `HubCarrier_${n}${side}`, 'driveline', 'The half shaft turns the sun; four planets roll round a fixed ring and carry the wheel at a third of its speed, with three times its torque.', [s('Ratio', DRIVELINE.hubReduction, ': 1')]))
      c.push(part(`axle_${n}`, `shoe_${n}${side.toLowerCase()}`, `Axle ${n} ${word} brake shoe`, `ShoeA_${n}${side}`, 'brakes', 'One of the pair pressed against the drum\'s inside.', [s('Drum diameter', mm(BRAKES.drumDiameter), 'mm'), s(`Brake torque at ${BRAKES.fullBar} bar`, BRAKES.torqueAt8Bar, 'N·m')]))
      c.push(part(`axle_${n}`, `cam_${n}${side.toLowerCase()}`, `Axle ${n} ${word} brake cam`, `SCam_${n}${side}`, 'brakes', 'The air chamber\'s rod turns this S-shaped cam through a lever (the slack adjuster), which spreads the shoes.', [s('Air for full braking', BRAKES.fullBar, 'bar'), ...(front ? [] : [s('Torque from the parking spring', BRAKES.springTorque, 'N·m')])]))
      if (front) {
        c.push(part(`axle_${n}`, `knuckle_${n}${side.toLowerCase()}`, `Axle ${n} ${word} knuckle`, `Knuckle_${n}${side}`, 'steering', 'Turns on its kingpin to steer the wheel.', [s('Inner lock', STEERING.innerLock[i], '°')]))
      }
      c.push(part(`axle_${n}`, `wheel_${n}${side.toLowerCase()}`, `Axle ${n} ${word} wheel`, `Wheel_${n}${side}`, 'wheels', 'A single wheel with an off-road tyre, a hub reduction and a drum brake.',
        [s('Tyre', TYRE.size), s('Radius', mm(TYRE.radius), 'mm'), s('Wheel and tyre mass', TYRE.wheelMass, 'kg'), s('Pressure', TYRE.pressureBar, 'bar')]))
    }
  }

  // Suspension
  add({ id: 'suspension', name: 'Suspension', category: 'suspension', group: 'Suspension',
    description: 'Leaf springs at the front; at the back, a walking-beam bogie that pivots in the middle, so the two rear axles share the load over bumps.', specs: [] })
  for (const n of [1, 2]) for (const [side, word] of [['L', 'left'], ['R', 'right']] as const) {
    c.push(part('suspension', `spring_${n}${side.toLowerCase()}`, `Axle ${n} ${word} spring`, `Spring_${n}${side}`, 'suspension', 'A multi-leaf spring between hangers on the frame, with a damper beside it.',
      [s('Spring rate', SUSPENSION.frontSpring / 1000, 'N/mm'), s('Bump travel', mm(SUSPENSION.frontBump), 'mm'), s('Rebound travel', mm(SUSPENSION.frontRebound), 'mm')]))
  }
  c.push(part('suspension', 'trunnion', 'Bogie trunnion', 'Trunnion', 'suspension', 'The cross-tube the walking beams pivot on, midway between axles 3 and 4.', [partMass('bogie trunnions')]))
  for (const [side, word] of [['L', 'left'], ['R', 'right']] as const) {
    c.push(part('suspension', `beam_${side.toLowerCase()}`, `${word[0].toUpperCase()}${word.slice(1)} walking beam`, `Beam_${side}`, 'suspension', 'An inverted leaf spring clamped at the trunnion, its ends on the two rear axles: when one axle rises the other drops.',
      [s('Spring rate at the trunnion', SUSPENSION.rearSpring / 1000, 'N/mm'), s('Axle end rise to the bump stop', mm(SUSPENSION.rearEndStop), 'mm')]))
  }
  c.push(part('suspension', 'bump_stops', 'Rear bump stops', 'BumpStops', 'suspension', 'Rubber stops under the rails over each rear spring seat.', [s('Stop an axle end after', mm(SUSPENSION.rearEndStop), 'mm')]))

  // Steering
  add({ id: 'steering', name: 'Steering', category: 'steering', meshName: 'SteeringBox', group: 'Steering',
    description: 'A power-assisted box turns the pitman arm; a drag link steers axle 1 and a relay lever passes the motion on to axle 2, which turns less, so all four wheels roll round the same centre.',
    specs: [partMass('front spring hangers'), s('Inner lock, axle 1', STEERING.innerLock[0], '°'), s('Inner lock, axle 2', STEERING.innerLock[1], '°')] })
  c.push(part('steering', 'pitman_arm', 'Pitman arm', 'PitmanArm', 'steering', 'Swings with the steering box\'s output shaft.', [link(LINKAGE.pitman, LINKAGE.pitmanDrag)]))
  c.push(part('steering', 'steering_worm', 'Steering worm', 'SteeringWorm', 'steering', 'Turned by the steering wheel; balls rolling in its thread push the piston along with little friction.', [s('Turns lock to lock', STEERING.turnsLockToLock)]))
  c.push(part('steering', 'steering_piston', 'Steering piston', 'SteeringPiston', 'steering', 'The nut on the worm and the piston the pump\'s oil helps to push; the rack on its side turns the sector on the pitman arm\'s shaft.', [s('Diameter', mm(2 * STEERING.hydraulics.piston), 'mm'), s('Oil pressure, at most', STEERING.hydraulics.relief, 'bar')]))
  c.push(part('steering', 'steering_reservoir', 'Steering oil reservoir', 'SteeringReservoir', 'steering', 'Feeds the pump on the engine\'s timing case; the box\'s used oil comes back to it.', [s('Oil to the box, at most', STEERING.hydraulics.flowLimit, 'l/min')]))
  c.push(part('steering', 'relay_lever', 'Relay lever', 'RelayLever', 'steering', 'Pivoted on the frame between the axles; its arms set axle 2\'s smaller angles.', [link(LINKAGE.relay, LINKAGE.relayDrag)]))
  const { dragBall, tieBall } = LINKAGE
  const across = ([x, y, z]: readonly number[]) => link([x, y, z], [-x, y, z])
  for (const [mesh, name, text, length] of [
    ['DragLink_1', 'Drag link, axle 1', 'Pitman arm to axle 1\'s knuckle.', link(LINKAGE.pitmanDrag, dragBall[0])],
    ['RelayLink', 'Relay link', 'Pitman arm to the relay lever.', link(LINKAGE.pitmanRelay, LINKAGE.relayIn)],
    ['DragLink_2', 'Drag link, axle 2', 'Relay lever to axle 2\'s knuckle.', link(LINKAGE.relayDrag, dragBall[1])],
    ['TieRod_1', 'Tie rod, axle 1', 'Joins the two knuckles across the axle.', across(tieBall[0])],
    ['TieRod_2', 'Tie rod, axle 2', 'Joins the two knuckles across the axle.', across(tieBall[1])],
  ] as const) c.push(part('steering', mesh.toLowerCase(), name, mesh, 'steering', text, [length]))

  // Air
  add({ id: 'air_system', name: 'Air system', category: 'brakes', meshName: 'AirSystem', group: 'Air and brakes',
    description: 'Compressed air works the brakes, the shifts and the locks. It is kept in separate circuits (red for the front brakes, blue for the rear, green for parking), so one leak cannot take all the brakes.', specs: [] })
  for (const [mesh, name, text, ...specs] of [
    ['AirDryer', 'Air dryer', 'Takes the water out of the compressor\'s air, so the valves cannot freeze.', s('Blows off at', AIR.cutOut, 'bar')],
    ['ProtectionValve', 'Four-circuit protection valve', 'Shares the air between the circuits and shuts one off if it leaks.',
      s('Air for the parking brake from', AIR.parkingOpen, 'bar'), s('Air for shifts and locks from', AIR.auxOpen, 'bar')],
    ['FootValve', 'Foot valve', 'Under the brake pedal: two pistons, one for the front brakes\' signal and one for the rear\'s.', s('Pressure, pedal floored', BRAKES.valveFull, 'bar')],
    ['RelayFront', 'Front relay valve', 'The pedal\'s signal opens it, and it fills the front chambers from a tank close by, which is much quicker than through the cab.', s('Its tank', AIR.tanks.serviceFront, 'l')],
    ['RelayRear', 'Rear relay valve', 'Does the same for the rear axles.', s('Its tank', AIR.tanks.serviceRear, 'l')],
    ['RelaySpring', 'Spring brake relay valve', 'Fills or empties the spring brakes for the parking valve in the cab.', s('Its tank', AIR.tanks.parking, 'l')],
    ['AbsValve_1L', 'ABS valve', 'One for each wheel: lets air out of its chamber when the wheel starts to lock.',
      s('Lets air out above', percent(BRAKES.abs.slipRelease), '% slip'), s('Lets it in again below', percent(BRAKES.abs.slipReapply), '% slip')],
  ] as const) c.push(part('air_system', mesh.toLowerCase(), name, mesh, 'brakes', text, specs))

  // On the frame
  add({ id: 'ancillaries', name: 'On the frame', category: 'ancillaries', group: 'On the frame',
    description: 'Tanks, batteries, exhaust and the spare wheel, hung on the rails.', specs: [] })
  c.push(part('ancillaries', 'fuel_tank', 'Fuel tank', 'FuelTank', 'ancillaries', 'On the right rail.', [partMass('fuel tank'), s('Capacity', MASS.fuelLitres, 'l')]))
  c.push(part('ancillaries', 'air_tanks', 'Air tanks', 'AirTanks', 'ancillaries', 'Two large tanks for the brake circuits between the rails and two small ones outside the right rail.',
    [partMass('air tanks'), s('Each brake circuit', AIR.tanks.serviceFront, 'l'), s('Parking, and shifts and locks', `${AIR.tanks.parking} and ${AIR.tanks.auxiliary}`, 'l')]))
  c.push(part('ancillaries', 'battery_box', 'Battery box', 'BatteryBox', 'ancillaries', 'Two 12 V batteries in series, on the left rail.', [partMass('batteries'), s('Voltage', ELECTRICS.volts, 'V')]))
  c.push(part('ancillaries', 'silencer', 'Silencer', 'Silencer', 'ancillaries', 'On the left rail, behind the cab.', [partMass('exhaust')]))
  c.push(part('ancillaries', 'spare_wheel', 'Spare wheel', 'SpareWheel', 'ancillaries', 'On a carrier behind the cab.', [partMass('spare wheel')]))
  c.push(part('ancillaries', 'ballast', 'Ballast', 'Ballast', 'ancillaries', 'A concrete block strapped to a raised bed on the frame, for driving laden: none, half or full.',
    [s('Full', BALLAST.mass[2], 'kg'), s('Half', BALLAST.mass[1], 'kg'), s('Footprint', `${BALLAST.width} × ${BALLAST.length} m`)]))

  return {
    schemaVersion: 1,
    model: { id: 'titan', name: 'Titan', kind: 'vehicle', maker: 'Titan', year: 2026, fictional: true,
      notice: 'A fictional design: its figures are illustrative.' },
    sources: { design: { title: 'Fictional design assumption', type: 'assumption' } },
    components: c,
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('blender/exportData.ts')) {
  const out = new URL('../data.json', import.meta.url)
  writeFileSync(out, JSON.stringify(dataJson(), null, 2) + '\n')
  console.log(`wrote ${fileURLToPath(out)}`)
}
