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
import { AXLE_RATIO, AXLE_Z, BALLAST, CLUTCH, DRIVELINE, ENGINE, GEARBOX, GEOMETRY, MASS, PARTS, STEERING, SUSPENSION, TYRE } from '../src/spec.ts'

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
  c.push(part('cab', 'pedal_clutch', 'Clutch pedal', 'Pedal_Clutch', 'cab', 'Frees the twin-plate clutch; pressed to the floor it also works the clutch brake, which stops the gearbox for a quiet shift into first or reverse.'))
  c.push(part('cab', 'pedal_brake', 'Brake pedal', 'Pedal_Brake', 'cab', 'Works the dual-circuit foot valve: one circuit for the front axles, one for the rear.'))
  c.push(part('cab', 'pedal_accelerator', 'Accelerator', 'Pedal_Accelerator', 'cab', 'Asks the engine for torque.'))
  c.push(part('cab', 'gear_lever', 'Gear lever', 'GearLever', 'cab', 'Picks the main gear in an H-gate, with the range switch on its front face and the splitter button on its side: 18 forward speeds from 6 lever positions.'))
  c.push(part('cab', 'hand_valve', 'Parking brake valve', 'HandValve', 'cab', 'Lets the air out of the spring brakes\' chambers, so their springs apply the rear brakes.'))

  // Powertrain
  add({ id: 'engine', name: 'Engine', category: 'powertrain', meshName: 'Engine', group: 'Powertrain',
    description: 'A turbo diesel V6 under the cab, mounted lengthways: two banks of three cylinders at 90°.',
    specs: [partMass('engine'), s('Displacement', round(ENGINE.displacement * 1000, 1), 'l'), s('Cylinders', ENGINE.cylinders), s('Bore and stroke', `${mm(ENGINE.bore)} x ${mm(ENGINE.stroke)}`, 'mm'), s('Firing order', ENGINE.firingOrder.join('-')), s('Peak torque', Math.max(...ENGINE.torqueCurve.nm), 'N·m'), s('Peak power at', ENGINE.peakPowerRpm, 'rpm'), s('Idle', ENGINE.idleRpm, 'rpm')] })
  c.push(part('engine', 'engine_block', 'Block and head', 'EngineBlock', 'powertrain', 'Six cylinders in two banks of three, four valves each. Two connecting rods share each of the crank\'s three throws, so it fires in pairs: 90° apart, then 150°.'))
  c.push(part('engine', 'turbo', 'Turbocharger', 'Turbo', 'powertrain', 'Exhaust gas spins a turbine that drives a compressor, pushing more air into the cylinders; it takes a moment to spin up.'))
  c.push(part('engine', 'air_compressor', 'Air compressor', 'AirCompressor', 'powertrain', 'Driven by the engine, it fills the air tanks that work the brakes, the shifts and the differential locks.'))
  c.push(part('engine', 'cooling', 'Cooling pack', 'CoolingPack', 'powertrain', 'Radiator and intercooler ahead of the engine, with the fan behind them.', [partMass('cooling package')]))

  add({ id: 'gearbox', name: 'Gearbox', category: 'powertrain', meshName: 'Gearbox', group: 'Powertrain',
    description: 'An 18-speed range-splitter gearbox, drawn cut open: a splitter at the front, a six-position main box, a planetary range at the back. Sliding dog collars (orange) pick each gear.',
    specs: [partMass('clutch housing'), s('Forward speeds', 18), s('Lowest ratio', round(GEARBOX.main.L * GEARBOX.range.low * GEARBOX.split.lo, 2), ': 1'), s('Top ratio', round(GEARBOX.main[4] * GEARBOX.range.high * GEARBOX.split.hi, 3), ': 1')] })
  c.push(part('gearbox', 'clutch', 'Clutch', 'Clutch', 'powertrain', 'Two friction plates between the flywheel and a pressure plate.', [s('Plates', CLUTCH.plates), s('Diameter', mm(CLUTCH.diameter), 'mm')]))
  c.push(part('gearbox', 'gearbox_case', 'Gearbox case', 'GearboxCase', 'powertrain', 'Hidden in the cut-open views.'))
  c.push(part('gearbox', 'countershaft', 'Countershaft', 'Countershaft', 'powertrain', 'Beside the mainshaft, always turning with the input; its gears mesh with the mainshaft\'s loose gears.'))
  c.push(part('gearbox', 'mainshaft', 'Mainshaft', 'Mainshaft', 'powertrain', 'Carries the main gears, free to turn until a collar locks one to the shaft.'))
  c.push(part('gearbox', 'collar_split', 'Splitter collar', 'CollarSplit', 'powertrain', 'Picks low or high split: half steps between the main gears.', [s('High split', GEARBOX.split.hi, ': 1')]))
  c.push(part('gearbox', 'collar_main', 'Main collar', 'CollarMain', 'powertrain', 'Moved by the gear lever to lock one of the main gears.'))
  c.push(part('gearbox', 'range_planetary', 'Range planetary', 'RangePlanetary', 'powertrain', 'A sun, four planets and a ring: low range runs through the planets, high range locks it solid.', [s('Low range', GEARBOX.range.low, ': 1')]))
  c.push(part('gearbox', 'collar_range', 'Range collar', 'CollarRange', 'powertrain', 'Holds the ring still for low range or locks it to the carrier for high.'))
  c.push(part('gearbox', 'reverse_idler', 'Reverse idler', 'ReverseIdler', 'powertrain', 'An extra gear in the path that turns the output the other way.', [s('Reverse main ratio', GEARBOX.main.R, ': 1')]))

  // Driveline
  add({ id: 'transfer', name: 'Transfer case', category: 'driveline', meshName: 'TransferCase', group: 'Driveline',
    description: 'Splits the drive between the front and rear axle pairs through a lockable centre differential, and can disconnect the front axles.',
    specs: [partMass('transfer case'), s('Share to the front', DRIVELINE.centreFront * 100, '%')] })
  c.push(part('transfer', 'drop_gears', 'Drop gears', 'DropGears', 'driveline', 'Bring the drive down and across to the centre differential.'))
  c.push(part('transfer', 'centre_diff', 'Centre differential', 'CentreDiff', 'driveline', 'Lets the front and rear axles turn at different speeds in a corner.'))
  c.push(part('transfer', 'collar_centre_lock', 'Centre lock collar', 'CollarCentreLock', 'driveline', 'Locks the centre differential for loose ground.'))
  c.push(part('transfer', 'collar_front_drive', 'Front drive collar', 'CollarFrontDrive', 'driveline', 'Connects or frees the front axles.'))
  add({ id: 'propshafts', name: 'Propshafts', category: 'driveline', group: 'Driveline',
    description: 'Five shafts with a universal joint at each end and a sliding spline, so they follow the axles up and down.',
    specs: [partMass('propshafts')] })
  const props = ['gearbox to transfer case', 'transfer case to axle 2', 'axle 2 to axle 1', 'transfer case to axle 3', 'axle 3 to axle 4']
  props.forEach((what, i) => c.push(part('propshafts', `prop_${i + 1}`, `Propshaft ${i + 1}`, `Prop_${i + 1}`, 'driveline', `From the ${what}.`)))

  // Axles and wheels
  for (let i = 0; i < 4; i++) {
    const n = i + 1
    const front = steered.includes(i)
    add({ id: `axle_${n}`, name: `Axle ${n}`, category: 'axles', meshName: `Axle_${n}`, group: 'Axles and wheels',
      description: `A solid driven axle${front ? ' that steers' : ''}, with a differential in the middle and a reduction gear in each hub, so the half shafts carry less torque.${i === 1 || i === 2 ? ' A through-drive passes power on to the next axle.' : ''}`,
      specs: [s('Unsprung mass', front ? MASS.unsprung.front : MASS.unsprung.rear, 'kg'), s('Static load, empty', MASS.axleLoad[i], 'kg'), s('Overall ratio', round(AXLE_RATIO, 2), ': 1'), s('Hub reduction', DRIVELINE.hubReduction, ': 1'), s('Distance from axle 1', mm(AXLE_Z[0] - AXLE_Z[i]), 'mm')] })
    c.push(part(`axle_${n}`, `axle_housing_${n}`, `Axle ${n} housing`, `AxleHousing_${n}`, 'axles', 'The beam with the differential housing.'))
    for (const [side, word] of [['L', 'left'], ['R', 'right']] as const) {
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
      n === 1 && side === 'L' ? [s('Bump travel', mm(SUSPENSION.frontBump), 'mm'), s('Rebound travel', mm(SUSPENSION.frontRebound), 'mm')] : []))
  }
  c.push(part('suspension', 'trunnion', 'Bogie trunnion', 'Trunnion', 'suspension', 'The cross-tube the walking beams pivot on, midway between axles 3 and 4.', [partMass('bogie trunnions')]))
  for (const [side, word] of [['L', 'left'], ['R', 'right']] as const) {
    c.push(part('suspension', `beam_${side.toLowerCase()}`, `${word[0].toUpperCase()}${word.slice(1)} walking beam`, `Beam_${side}`, 'suspension', 'An inverted leaf spring clamped at the trunnion, its ends on the two rear axles: when one axle rises the other drops.',
      side === 'L' ? [s('Axle end rise to the bump stop', mm(SUSPENSION.rearEndStop), 'mm')] : []))
  }
  c.push(part('suspension', 'bump_stops', 'Rear bump stops', 'BumpStops', 'suspension', 'Rubber stops under the rails over each rear spring seat.'))

  // Steering
  add({ id: 'steering', name: 'Steering', category: 'steering', meshName: 'SteeringBox', group: 'Steering',
    description: 'A power-assisted box turns the pitman arm; a drag link steers axle 1 and a relay lever passes the motion on to axle 2, which turns less, so all four wheels roll round the same centre.',
    specs: [partMass('front spring hangers'), s('Inner lock, axle 1', STEERING.innerLock[0], '°'), s('Inner lock, axle 2', STEERING.innerLock[1], '°')] })
  c.push(part('steering', 'pitman_arm', 'Pitman arm', 'PitmanArm', 'steering', 'Swings with the steering box\'s output shaft.'))
  c.push(part('steering', 'relay_lever', 'Relay lever', 'RelayLever', 'steering', 'Pivoted on the frame between the axles; its arms set axle 2\'s smaller angles.'))
  for (const [mesh, name, text] of [['DragLink_1', 'Drag link, axle 1', 'Pitman arm to axle 1\'s knuckle.'], ['RelayLink', 'Relay link', 'Pitman arm to the relay lever.'], ['DragLink_2', 'Drag link, axle 2', 'Relay lever to axle 2\'s knuckle.'], ['TieRod_1', 'Tie rod, axle 1', 'Joins the two knuckles across the axle.'], ['TieRod_2', 'Tie rod, axle 2', 'Joins the two knuckles across the axle.']] as const) {
    c.push(part('steering', mesh.toLowerCase(), name, mesh, 'steering', text))
  }

  // On the frame
  add({ id: 'ancillaries', name: 'On the frame', category: 'ancillaries', group: 'On the frame',
    description: 'Tanks, batteries, exhaust and the spare wheel, hung on the rails.', specs: [] })
  c.push(part('ancillaries', 'fuel_tank', 'Fuel tank', 'FuelTank', 'ancillaries', 'On the right rail.', [partMass('fuel tank'), s('Capacity', MASS.fuelLitres, 'l')]))
  c.push(part('ancillaries', 'air_tanks', 'Air tanks', 'AirTanks', 'ancillaries', 'Two large tanks for the brake circuits between the rails and two small ones outside the right rail.', [partMass('air tanks')]))
  c.push(part('ancillaries', 'battery_box', 'Battery box', 'BatteryBox', 'ancillaries', 'Two 12 V batteries in series, on the left rail.', [partMass('batteries')]))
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
