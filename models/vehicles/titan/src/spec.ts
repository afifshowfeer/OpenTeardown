/**
 * The Titan's specification (TRUCK.md section 2): every figure the simulation, the tests, the bench and the Blender build read.
 * A change is made here, noted in TRUCK.md section 8, and the bench and docs/SPEC.md's calculations run again
 * (`npm run bench -w @openteardown/titan -- spec`).
 *
 * All figures are illustrative: the truck is fictional, chosen to be plausible for a 2020s European 8x8 off-road chassis
 * cab. Units are SI (m, kg, s, N, N·m, rad) unless a name says otherwise (rpm, bar, kW, l, °C, km/h, degrees).
 * `provisional` in a comment marks a figure the brief left open or phase 0 chose; docs/SPEC.md says why.
 *
 * The truck's frame is the car's (glTF axes): X to the truck's left, Y up, Z forward. Its origin is on the ground, on the
 * centre line, midway between axle 1 and axle 4, with the truck empty and at rest.
 *
 * No 3D code and no imports: Node, the browser, the worker and Blender's exporter all read this file as plain data.
 */

const G = 9.81

// ---------------------------------------------------------------------------------------------------------------------
// 2.1 Size and mass
// ---------------------------------------------------------------------------------------------------------------------

/** Axle positions along the truck, Z, m: axle 1 (front) to axle 4. Spacing 1.70, 3.05, 1.45 m. */
export const AXLE_Z = [3.1, 1.4, -1.65, -3.1] as const

export const GEOMETRY = {
  /** Axle spacing, m: 1 to 2, 2 to 3, 3 to 4. */
  spacing: [1.7, 3.05, 1.45],
  /** The bogie's centre (its trunnions), Z, m: midway between axles 3 and 4, 3.775 m behind axle 2 (the brief said 4.025: a
   *  slip; 3.05 + 1.45 / 2 = 3.775). */
  bogieZ: -2.375,
  /** Overhangs past axle 1 and axle 4, m; overall length, width, cab roof height and frame top, m. */
  frontOverhang: 1.45,
  rearOverhang: 0.95,
  length: 8.6,
  width: 2.55,
  cabRoof: 3.35,
  frameTop: 1.25,
  /** Frame rails: depth, and their centres either side of the centre line, m. */
  railDepth: 0.32,
  railX: 0.45,
  /** Track, every axle, wheel centre to wheel centre, m. */
  track: 2.05,
  /** Lowest points, m above flat ground at rest: axle housings (differentials); anything hung under the frame between
   *  axles 2 and 3 (transfer case, fuel tank); the front bumper's lower edge at its front face; the rear crossmember's
   *  lower edge at the frame's end. */
  clearanceAxle: 0.4,
  clearanceFrame: 0.62,
  bumperLow: 0.75,
  rearLow: 0.62,
  /** Front of the bumper and back of the frame, Z, m. */
  frontZ: 3.1 + 1.45,
  rearZ: -3.1 - 0.95,
  /** The cab: its back wall Z, its floor height, m (cab-over: it sits over axle 1). */
  cabBackZ: 2.4,
  cabFloor: 1.45,
  /** The coupling point on the rear crossmember for a later trailer (3.12), truck frame, m. */
  coupling: [0, 0.95, -4.05],
}

/** Ballast settings (2.1): a strapped concrete block on the frame between axles 2 and 4. */
export const BALLAST = {
  /** kg for none, half and full payload. Gross with full: 30,200 kg. */
  mass: [0, 8000, 16000],
  /** Centre of the block along the truck, Z, m (2.4 m behind axle 2, 2.1 m ahead of axle 4). provisional */
  z: -1.0,
  /** Footprint on the frame, m: across, along. Height follows from 2,400 kg/m³. */
  width: 2.3,
  length: 3.0,
  density: 2400,
  /** The block sits on a bed this far above the frame's top, m, on posts only where no wheel passes: the bogie's tyres swing
   *  in over the rails at full articulation (phase 8's clearance check), and on the frame they would go 34 cm into a 2.3 m
   *  block. provisional (phase 8 drew it, phase 6 put it in the mass model: the laden centre of mass rises with it) */
  bed: 0.46,
}

/** Masses (2.1). The axle loads are the design's targets; the parts table below must sum to them (tests/spec.test.ts). */
export const MASS = {
  /** Empty, full fuel, driver, kg. */
  total: 14200,
  /** Static axle loads, empty, kg: axles 1 to 4. From the parts table (the brief's 3,700 / 3,700 / 3,400 / 3,400 put the centre
   *  of mass 2.9 m behind axle 1; a cab-over's cab, engine, cooling and bumper put it 2.24 m behind: nose-heavy, as real
   *  empty chassis cabs are). The front axles' springs are preloaded to share equally. */
  axleLoad: [4960, 4960, 2140, 2140],
  /** Unsprung mass per axle, kg: beam, hub reductions, drums, two wheels. Front axles 1-2, rear axles 3-4. */
  unsprung: { front: 850, rear: 950 },
  /** Centre of mass height, empty, m (from the parts table; the brief said 1.15). */
  cgHeight: 1.08,
  /** The unsprung masses' centre height: the wheel centres, m. */
  unsprungHeight: 0.58,
  /** Each axle's roll inertia about its own centre, kg·m² (wheels at the track's ends and the beam). */
  axleRollInertia: { front: 675, rear: 740 },
  /** Fuel: 400 l of diesel at 0.835 kg/l, full at the start of a drive. */
  fuelLitres: 400,
  fuelDensity: 0.835,
  driver: 75,
}

/**
 * The sprung parts (task 10's mass-from-parts method): each a box of uniform density, `pos` its centre, `size` its extent
 * along X, Y, Z, truck frame, m. Summed in src/sim/massProps.ts into the sprung mass, its centre and inertia. The axles,
 * wheels and hub reductions are unsprung (MASS.unsprung) and are not here. Fuel is in the tank's line, full.
 */
export interface Part {
  name: string
  mass: number
  pos: readonly [number, number, number]
  size: readonly [number, number, number]
}

export const PARTS: readonly Part[] = [
  { name: 'frame rail, left (with liner)', mass: 1000, pos: [0.45, 1.09, 0.2], size: [0.1, 0.32, 8.5] },
  { name: 'frame rail, right (with liner)', mass: 1000, pos: [-0.45, 1.09, 0.2], size: [0.1, 0.32, 8.5] },
  { name: 'crossmembers and gussets', mass: 400, pos: [0, 1.09, 0.2], size: [0.9, 0.25, 8.0] },
  { name: 'cab shell, doors, glass, interior', mass: 1450, pos: [0, 2.4, 3.5], size: [2.5, 1.9, 2.1] },
  { name: 'driver', mass: 75, pos: [0.6, 2.25, 3.35], size: [0.45, 0.9, 0.45] },
  { name: 'cab mounts and tilt frame', mass: 150, pos: [0, 1.4, 3.5], size: [1.6, 0.2, 1.8] },
  { name: 'engine, wet, with turbo, compressor and ancillaries', mass: 1450, pos: [0, 1.15, 2.35], size: [0.9, 1.1, 1.5] },
  { name: 'clutch housing and 18-speed gearbox with oil', mass: 470, pos: [0, 0.98, 1.15], size: [0.6, 0.6, 1.0] },
  { name: 'transfer case', mass: 480, pos: [0, 0.85, -0.1], size: [0.7, 0.5, 0.6] },
  { name: 'cooling package (radiator, intercooler, fan)', mass: 300, pos: [0, 1.3, 3.8], size: [1.1, 1.1, 0.4] },
  { name: 'front bumper, towing eyes, steps', mass: 380, pos: [0, 0.98, 4.4], size: [2.5, 0.5, 0.3] },
  { name: 'fuel tank, full (400 l)', mass: 404, pos: [-0.98, 0.95, 0.2], size: [0.6, 0.65, 1.4] },
  { name: 'air tanks, valves, lines', mass: 180, pos: [0.92, 0.92, -0.3], size: [0.45, 0.45, 1.6] },
  { name: 'batteries and box', mass: 160, pos: [0.95, 0.95, 0.85], size: [0.5, 0.4, 0.6] },
  { name: 'exhaust, silencer and aftertreatment', mass: 300, pos: [0.95, 1.0, 1.75], size: [0.55, 0.6, 1.0] },
  { name: 'spare wheel and carrier behind the cab', mass: 240, pos: [0, 1.75, 2.05], size: [1.2, 1.2, 0.4] },
  { name: 'bogie trunnions, cross-tube, hangers', mass: 800, pos: [0, 0.85, -2.375], size: [2.0, 0.4, 0.5] },
  { name: 'front spring hangers, steering box, pump', mass: 360, pos: [0, 0.95, 2.25], size: [1.0, 0.4, 2.4] },
  { name: 'propshafts (sprung half)', mass: 90, pos: [0, 0.72, 0.0], size: [0.2, 0.2, 5.0] },
  { name: 'rear crossmember, coupling point, lamps', mass: 180, pos: [0, 0.9, -3.95], size: [2.2, 0.35, 0.2] },
  { name: 'wiring, mudguards, brackets, fluids', mass: 551, pos: [0, 1.2, -0.25], size: [2.4, 0.6, 7.0] },
]

/**
 * The guards (task 13, the user's decision: fitted as standard, a switch takes them off): bent and pressed steel, their masses
 * from the drawn tubes and plates. `MASS.total` counts them; without them the truck is 180 kg lighter. provisional
 */
export const GUARDS: readonly Part[] = [
  { name: 'bull bar, stone guards and driving lamps', mass: 74, pos: [0, 1.32, 4.58], size: [2.3, 0.75, 0.2] },
  { name: 'sump guard', mass: 40, pos: [0, 0.79, 4.03], size: [0.72, 0.15, 0.7] },
  { name: 'side rails', mass: 32, pos: [0, 0.93, -0.16], size: [2.5, 0.45, 1.53] },
  { name: 'rack behind the cab', mass: 34, pos: [0, 2.6, 1.85], size: [2.25, 1.25, 0.05] },
]

// ---------------------------------------------------------------------------------------------------------------------
// 2.2 Engine
// ---------------------------------------------------------------------------------------------------------------------

export const ENGINE = {
  /** 12.8 l 90° V6 (task 13: the user's choice, in place of the straight six of task 12, whose pull it keeps), four valves a
   *  cylinder, one turbo between the banks, intercooled, common rail. Its layout is worked out in src/sim/crank.ts. */
  displacement: 0.0128,
  cylinders: 6,
  bore: 0.132,
  stroke: 0.156,
  /** Connecting rod, centre to centre, m. provisional */
  rod: 0.26,
  /** Angle between the banks, degrees: cylinders 1 to 3 (1 at the front) on the right bank, 4 to 6 on the left. */
  bankAngle: 90,
  firingOrder: [1, 4, 2, 5, 3, 6],
  /** The crank's three throws, two rods on each (1 and 4, 2 and 5, 3 and 6): where each stands with the crank at 0 (cylinder
   *  1 at the top of its firing stroke), degrees from straight up, clockwise seen from the front as the crank turns. */
  throws: [-45, 75, -165],
  /** Full-load torque with full boost, N·m, against rpm (before the high-speed governor): 2,300 N·m from 1,000 to
   *  1,400 rpm, then constant power, 337 to 338 kW, to 1,800 rpm. Linear between points. */
  torqueCurve: {
    rpm: [500, 600, 700, 800, 900, 1000, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200],
    nm: [900, 1150, 1450, 1780, 2080, 2300, 2300, 2150, 2015, 1898, 1793, 1690, 1590, 1480, 1380],
  },
  idleRpm: 600,
  greenBand: [1000, 1500],
  peakPowerRpm: 1800,
  /** High-speed governor: torque fades from `governorStart` to zero at `cutRpm` (no load). */
  governorStart: 1900,
  cutRpm: 2150,
  stallRpm: 300,
  /** Crank, flywheel and clutch pressure plates, kg·m². */
  inertia: 3.2,
  /** Friction and pumping, N·m (linear between). provisional, raised in phase 1 from 70 N·m at idle and 170 at the
   *  cut-off: idling on 2.5 l/h is about 25 kW of fuel, 10 kW at the crank at 40 %, so about 160 N·m at 600 rpm, as a
   *  friction mean effective pressure of 1.5 to 2.5 bar gives a 12.8 l engine. With the old figures a free-revving engine
   *  took 5 s to fall from 2,150 rpm to idle; now about 3. */
  friction: { rpm: [0, 600, 1200, 1800, 2150, 2600], nm: [130, 155, 185, 220, 245, 285] },
  /** Starter: its torque at rest, N·m, falling to nothing at `freeRpm` (it cranks at about 180 rpm against friction and
   *  compression). The engine fires once the rail has built pressure (`railTime`, s, of cranking) and the crank turns faster
   *  than `fireRpm`: a start takes about 1 s. provisional */
  starter: { torque: 450, freeRpm: 250, fireRpm: 120, railTime: 0.8 },
  /** Idle (and hand throttle) governor: a PI controller on rpm, giving a share of full torque: kp per rpm, ki per rpm·s.
   *  provisional, tuned in phase 1 */
  idleGovernor: { kp: 0.004, ki: 0.01 },
  /** The accelerator's pedal map: torque share asked = pedal ^ this (a little progressive near closed). provisional */
  pedalExponent: 1.3,
  /** Road speed limiter: torque fades out over the last `fade` km/h before `limitKmh`. */
  speedLimiter: { limitKmh: 90, fadeKmh: 2 },
  /** Hand throttle: the all-speed rpm hold (crawling), lowest and highest rpm it can be set to. provisional */
  handThrottle: { min: 600, max: 1500 },
  /** Specific fuel consumption, g/kWh: best at `bestRpm` and `bestLoad` (share of full torque), rising to `worst` at
   *  the corners of the map; idle burns `idleLph` litres an hour. */
  bsfc: { best: 190, worst: 230, bestRpm: 1200, bestLoad: 0.75, idleLph: 2.5 },
}

/**
 * The room the V6 takes, blocked out before it is drawn (task 13 phase 2, *provisional* until phase 3 draws it): boxes, m, that
 * tests/enginefit.test.ts holds clear of the rails, the front axle at full travel and the steering at every angle. `bank` −1 is
 * the right bank, 1 the left, 0 neither; `at` is each box's centre and `size` its extent: across, up, and along the truck (Z).
 * A bank's box is measured in the bank's own axes from the crank's centre line (up along the cylinders, across away from the
 * other bank); the others from the crank's centre line in the truck's axes.
 *
 * It stands 25 cm further forward than the six did: shorter, it would else move the truck's centre of mass back. `mass`, kg,
 * is a first estimate of each box's share with what hangs on it (the front: compressor, alternator, pumps; the back: flywheel
 * and clutch cover), which puts the engine's centre within 5 cm of where the mass table has it (PARTS, Z 2.35), so that table
 * and the drive stay as they were.
 */
export const ENGINE_LAYOUT = {
  /** The crank's centre line, height; the block's rear face (the flywheel's side); the cylinders' pitch; how far the left
   *  bank's cylinders stand ahead of the right's (two rods side by side on a throw); the rearmost cylinder ahead of the face. */
  crankY: 1.15,
  backZ: 2.03,
  pitch: 0.16,
  bankOffset: 0.036,
  firstZ: 0.115,
  /** From the crank's centre line along a cylinder to the head's gasket. */
  deck: 0.428,
  envelope: [
    { name: 'crankcase', mass: 330, bank: 0, at: [0, -0.02, 2.31], size: [0.44, 0.28, 0.56] },
    { name: 'sump', mass: 75, bank: 0, at: [0, -0.31, 2.34], size: [0.44, 0.3, 0.46] },
    { name: 'right cylinders and head', mass: 165, bank: -1, at: [0, 0.34, 2.287], size: [0.26, 0.4, 0.52] },
    { name: 'left cylinders and head', mass: 165, bank: 1, at: [0, 0.34, 2.323], size: [0.26, 0.4, 0.52] },
    { name: 'right valve cover', mass: 12, bank: -1, at: [-0.01, 0.58, 2.287], size: [0.2, 0.08, 0.5] },
    { name: 'left valve cover', mass: 12, bank: 1, at: [-0.01, 0.58, 2.323], size: [0.2, 0.08, 0.5] },
    { name: 'right intake manifold', mass: 14, bank: -1, at: [0.15, 0.49, 2.287], size: [0.04, 0.09, 0.46] },
    { name: 'left intake manifold', mass: 14, bank: 1, at: [0.15, 0.49, 2.323], size: [0.04, 0.09, 0.46] },
    { name: 'exhaust, turbo and boost pipe between the banks', mass: 95, bank: 0, at: [0, 0.51, 2.31], size: [0.3, 0.34, 0.52] },
    { name: 'timing gears, damper and belt', mass: 190, bank: 0, at: [0, 0.06, 2.69], size: [0.52, 0.5, 0.2] },
    { name: 'flywheel housing', mass: 215, bank: 0, at: [0, 0, 1.99], size: [0.66, 0.66, 0.08] },
  ] as readonly { name: string; mass: number; bank: -1 | 0 | 1; at: readonly [number, number, number]; size: readonly [number, number, number] }[],
}

/**
 * The valve gear (task 13 phase 3, *provisional*): one camshaft in the valley over the crank, driven gear to gear at half its
 * speed, twelve lobes, pushrods and rockers; each rocker opens a pair of valves through a bridge. src/sim/valves.ts works out the
 * lift, blender/powertrain.py grinds the lobes from the same figures. Opening and closing are crank degrees after the top of the
 * firing stroke; the engine brake opens the exhaust valves a little about that top (compression release).
 */
export const VALVE_GEAR = {
  exhaust: { opens: 135, closes: 370, lift: 0.013 },
  intake: { opens: 345, closes: 590, lift: 0.012 },
  brake: { opens: -60, closes: 40, lift: 0.002 },
  /** The rocker: valve side over pushrod side; its valve arm, m. */
  rocker: 1.5,
  valveArm: 0.051,
  /** The camshaft over the crank's centre line, its lobes' base circle and the followers' rollers, m. */
  camY: 0.192,
  camBase: 0.024,
  roller: 0.011,
  /** Along the engine from its cylinder's middle: the exhaust and the intake lobe of a right-bank and of a left-bank cylinder, m. */
  lobes: { right: [-0.04, -0.012], left: [-0.02, 0.008] },
  /** The pairs of valves along the engine from their cylinder's middle (exhaust −, intake +), and across it, m. */
  pairZ: 0.03,
  valveX: 0.032,
}

/** Turbo (2.2, 3.1). */
export const TURBO = {
  /** Boost at full load, bar above the air: reached in steady running at each rpm. 2.4 bar from 1,200 rpm. */
  boostFull: { rpm: [500, 600, 800, 1000, 1200, 2200], bar: [0.2, 0.3, 0.9, 1.9, 2.4, 2.4] },
  /** Without boost the engine can burn enough fuel for this share of full torque (the smoke limit). */
  smokeFloor: 0.45,
  /**
   * The boost's time constant, s, against rpm. The brief's "spool time about 1.2 s at 1,000 rpm, 0.4 s at 1,800" is the
   * time to 90 % of full torque from no boost: with torque = full × (0.45 + 0.55 × boost / boostFull), 90 % torque is
   * 82 % boost, 1.70 time constants: so 0.70 s at 1,000 rpm and 0.24 s at 1,800.
   */
  tau: { rpm: [600, 1000, 1400, 1800, 2200], s: [1.0, 0.7, 0.4, 0.24, 0.2] },
}

/**
 * Endurance brakes (2.2, 2.8): the exhaust brake is stage 0, the two compression-release stages add to it. Retarding
 * power at 2,100 rpm, kW; the torque grows from nothing at `fromRpm` in proportion to rpm above it. Works only with the
 * accelerator off, above `minRpm`, and only while the clutch passes torque.
 */
export const ENGINE_BRAKE = {
  stageKw: [120, 220, 330],
  atRpm: 2100,
  fromRpm: 700,
  minRpm: 900,
  /** It comes on again only above this, rpm (hysteresis, so it does not chatter at 900). provisional */
  onRpm: 950,
  /** The accelerator counts as touched above this pedal travel; the clutch as up above this engagement. */
  throttleOff: 0.02,
  clutchUp: 0.9,
  /** Time constant of the valves' solenoids and the exhaust flap coming on and going off, s: cut within 0.1 s. provisional */
  switchTime: 0.03,
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.3 Clutch
// ---------------------------------------------------------------------------------------------------------------------

export const CLUTCH = {
  plates: 2,
  diameter: 0.43,
  /** Torque it holds fully clamped, N·m: 1.4 times the engine's. */
  capacity: 3200,
  /** Pedal 0 = up, 1 = floored. As the car's: engagement = ((biteStart − pedal) / biteSpan)², clamped to 0..1: nothing
   *  above 85 % travel, full clamp below 10 %, a long gentle build between. */
  biteStart: 0.85,
  biteSpan: 0.75,
  /** Slip speed over which the friction torque reaches its capacity (tanh), rad/s. */
  slipScale: 3,
  /** Clutch brake: in the last 5 % of the pedal's travel, a friction disc on the input shaft, N·m. */
  brakeFrom: 0.95,
  brakeTorque: 80,
  /** Heat: plates' heat capacity, J/K; cooling share a second; warning and damage, °C. Past `damageC` the facings' friction
   *  falls, to `fadeMin` of it 150 °C further on. provisional */
  heatCapacity: 18000,
  cooling: 0.03,
  warnC: 250,
  damageC: 350,
  fadeMin: 0.7,
  ambientC: 20,
  /** The clutch brake's small disc: heat capacity, J/K; cooling share a second; reported hot above, °C. provisional */
  brakeHeatCapacity: 2500,
  brakeCooling: 0.05,
  brakeWarnC: 150,
  /** Input shaft, clutch discs, countershafts and every main box gear, as seen at the input, kg·m². */
  inputInertia: 0.9,
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.4 Gearbox: 18 speeds (three sections, each a dog clutch or synchroniser)
// ---------------------------------------------------------------------------------------------------------------------

export type MainGear = 'L' | 1 | 2 | 3 | 4 | 'R'
export type Range = 'low' | 'high'
export type Split = 'lo' | 'hi'

/**
 * The overall ratios are those published for the Eaton Fuller RTLO-18918B and its 18-speed family (brochure TRSL0250; docs/SPEC.md),
 * the same at every help level: 14.40 and 12.29 in LO; 8.56 / 7.30, 6.05 / 5.16, 4.38 / 3.74, 3.20 / 2.73 in 1 to 4; 2.29 / 1.95,
 * 1.62 / 1.38, 1.17 / 1.00, 0.86 / 0.73 in 5 to 8; reverse 15.06 / 12.85 and 4.03 / 3.43. The sections below multiply out to
 * every one of them within 0.6 % (tests/spec.test.ts; the published ones are rounded).
 */
export const GEARBOX = {
  /** Main box, not synchronised. */
  main: { L: 3.85, 1: 2.29, 2: 1.62, 3: 1.17, 4: 0.86, R: 4.03 } as Record<MainGear, number>,
  /** Range (planetary, synchronised, air-shifted). */
  range: { low: 3.74, high: 1.0 } as Record<Range, number>,
  /** Splitter (dog clutch, air-shifted): low is direct, high overdrive (a 17 % step). */
  split: { lo: 1.0, hi: 0.8525 } as Record<Split, number>,
  /** Gear meshes each section adds (for losses): main box through the countershaft 2, the range's planetary in low 2,
   *  the splitter's overdrive pair 2; direct is none. */
  meshes: { main: 2, rangeLow: 2, rangeHigh: 0, splitLo: 0, splitHi: 2 },
  /** Loss per gear mesh. provisional */
  meshLoss: 0.015,
  /** Mainshaft, range section, output shaft, kg·m² (each at its own shaft). */
  inertia: { mainshaft: 0.3, range: 0.15, output: 0.1 },
  /** Dog collars: speed across the teeth, rpm, under which a collar slides in cleanly; up to which it grinds; above,
   *  it refuses. Each grinding knock brings the speeds `knock` of the way closer. provisional, tuned in phase 2 */
  dog: { clean: 40, grind: 150, knock: 0.1, hysteresis: 10, travel: 0.05, knockEvery: 0.025, stuckAfter: 0.25 },
  // `stuckAfter`: the lever pulled this long against loaded teeth is called stuck, s. provisional
  /** Wear of a main gear's dog teeth, 0 new to 1 worn out: what one grinding knock at the edge of the grinding window adds, and
   *  one refusal (at 1,000 rpm across the teeth and over). Worn teeth's rounded tips leave a narrower window: at 1 the clean and
   *  the grinding windows are `narrow` of themselves less. provisional */
  wear: { knock: 0.0008, refusal: 0.006, narrow: 0.35 },
  /** The range's and the splitter's synchroniser cones (air-pushed): their friction capacity, N·m at the range's mainshaft
   *  side and at the splitter's range side, and the slip over which it builds (as the clutch's tanh), rad/s. The splitter's
   *  cone is provisional: with a bare dog the light shafts behind a split could never be brought into the dog's window, and
   *  real range-splitter boxes synchronise it. `window`: the blocker ring lets the collar in only within this, rpm. */
  cone: { range: 600, split: 400, slipScale: 3, window: 5 },
  /** The main box's synchronisers, only at the help level Realistic (assists.ts), whose matching is done for the driver; a real truck box
   *  of this kind has none (Ultra Realistic). A cone on the gear being selected brings the input shaft to its speed: its friction
   *  capacity, N·m at the input shaft; the slip over which it builds, rad/s; the speed left across the teeth, rpm, under which
   *  the collar goes in; how long the lever may push before it is refused, s (the clutch is up: the engine holds the shaft);
   *  the fastest it will turn the input shaft, rpm (a gear too low for the speed is refused). provisional */
  synchro: { torque: 350, slipScale: 3, window: 10, limit: 0.8, maxInput: 2400 },
  /** The gear lever (shifter.ts): how fast the hand moves it, gate units a second; the half-width of the neutral rail and
   *  of each plane's slot; how far along a slot the collar meets the teeth (the lever's block point); how fast the neutral
   *  spring centres it across. provisional */
  lever: { speed: 8, rail: 0.15, engage: 0.5, spring: 6 },
  /** A main collar carrying more than this at the input cannot be pulled out, N·m (float shifting needs less). */
  holdTorque: 250,
  /** Range shift by air: time, s, and the least air pressure it works with, bar. */
  rangeTime: 0.4,
  rangeMinBar: 5,
  /** The range will not go down to LOW while that would turn the mainshaft faster than this, rpm (4 direct at 2,400): about 28 km/h
   *  with the splitter in direct, 33 in overdrive. A real box has no such guard and burns its range synchroniser. provisional */
  rangeLowMax: 2800,
  /** Splitter shift by air: time, s; least pressure, bar; the torque through it under which it moves, N·m at the input. */
  splitTime: 0.2,
  splitMinBar: 5,
  splitTorque: 100,
  /** Reverse only below this speed, km/h; L only in low range. */
  reverseKmh: 2,
}

/**
 * The gearbox's teeth (task 13 phase 3, *provisional*): what the drawing turns by. A front box with two countershafts either side of
 * the mainshaft, and a back box with two more. Each pair is [on the middle shaft, on each countershaft]. In the front box a gear's
 * ratio is `input` × its pair, reverse through an idler; in the back box the splitter's collar joins the mainshaft to `drive`
 * (direct) or `splitter` (overdrive), and the range's joins the output to `drive` (high) or `reduction` (low). Chosen by a search
 * for whole teeth (even on the middle shaft, so both countershafts mesh alike): every ratio within 1.5 % of `GEARBOX`
 * (tests/insides.test.ts), which stays what is felt.
 */
export const GEAR_TEETH = {
  module: 0.004,
  /** Mainshaft to countershaft, front and back box, m. */
  centres: 0.132,
  auxCentres: 0.13,
  input: [22, 44],
  main: { L: [44, 23], 1: [36, 31], 2: [30, 37], 3: [24, 41], 4: [20, 46], R: [30, 15] } as Record<MainGear, readonly [number, number]>,
  idler: 14,
  drive: [22, 43],
  splitter: [24, 40],
  reduction: [42, 22],
}

/** The 18 forward gears, 1 to 18, as lever, range and split (2.4's table). */
export const FORWARD: readonly { gear: number; lever: MainGear; range: Range; split: Split }[] = (() => {
  const out: { gear: number; lever: MainGear; range: Range; split: Split }[] = []
  const levers: MainGear[] = ['L', 1, 2, 3, 4]
  for (const lever of levers) for (const split of ['lo', 'hi'] as Split[]) out.push({ gear: out.length + 1, lever, range: 'low', split })
  for (const lever of [1, 2, 3, 4] as MainGear[]) for (const split of ['lo', 'hi'] as Split[]) out.push({ gear: out.length + 1, lever, range: 'high', split })
  return out
})()

/** Reverse gears R1 to R4: low range lo / hi, high range lo / hi. */
export const REVERSE: readonly { gear: string; lever: MainGear; range: Range; split: Split }[] = [
  { gear: 'R1', lever: 'R', range: 'low', split: 'lo' },
  { gear: 'R2', lever: 'R', range: 'low', split: 'hi' },
  { gear: 'R3', lever: 'R', range: 'high', split: 'lo' },
  { gear: 'R4', lever: 'R', range: 'high', split: 'hi' },
]

/** Overall gearbox ratio for a lever, range and split. */
export function gearboxRatio(lever: MainGear, range: Range, split: Split) {
  return GEARBOX.main[lever] * GEARBOX.range[range] * GEARBOX.split[split]
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.5 Driveline after the gearbox
// ---------------------------------------------------------------------------------------------------------------------

export const DRIVELINE = {
  transferRatio: 1.0,
  /** Centre differential: share of torque to the front pair (axles 1-2). */
  centreFront: 0.4,
  /** Inter-axle differentials in each tandem: share to the first axle of the pair. */
  interAxle: 0.5,
  /** Axle ratio 5.80: crown wheel 29:15 (1.933) times hub reduction 3.00 (the brief's "1.93 × 3.00" rounded 5.79). */
  crownTeeth: [29, 15],
  hubReduction: 3.0,
  /** Lock switch positions: 0 none; 1 longitudinal (centre and both inter-axle); 2 plus rear cross-axle; 3 plus front. */
  lockPositions: 4,
  /** A lock goes in only when the speed across it is under this, rpm at the lock. provisional */
  lockWindowRpm: 10,
  /** The locks and the front drive's collar are dogs pushed by air: travel to the teeth, s; least air, bar; and the torque
   *  through a dog above which its teeth will not slide out (wind-up holds it in), N·m at the dog: a return spring of
   *  about 300 N at the fork against teeth of 0.06 m mean radius and friction 0.12 lets go near 150 N·m, and the teeth's
   *  back-taper doubles that. provisional (phase 3) */
  lockTravel: 0.15,
  lockMinBar: 5,
  /** Once a fork is moving or in, its cylinder holds it with this much less, bar: the air it takes as it starts must not
   *  drop it out again (with none, at 5.0 bar a lock started, took its air, fell out and started again every few steps,
   *  emptying the auxiliary tank). provisional (phase 4) */
  lockAirHysteresis: 0.5,
  lockHold: 300,
  /** The front drive collar's synchroniser cone while it moves: friction capacity, N·m at the centre differential's front
   *  side gear, and the slip over which it builds, rad/s. provisional (phase 3): between its two sides that gear turns
   *  free, so a bare dog could never find the other side's speed on the move. */
  frontCone: { capacity: 300, slipScale: 3 },
  /** Turning parts behind the gearbox, kg·m² each at its own shaft (a propshaft's own half is added to each end).
   *  provisional (phase 3) */
  inertia: {
    /** Transfer case input with its drop gears and the centre differential's carrier. */
    transferCarrier: 0.25,
    /** Each of the centre differential's side gears with its output shaft. */
    transferSide: 0.04,
    /** The front output beyond the front drive's collar. */
    frontOutput: 0.03,
    /** An inter-axle differential's carrier; each of its side gears (the through shaft, or the side on its own pinion). */
    interAxleCarrier: 0.06,
    interAxleSide: 0.03,
    /** An axle's pinion with its yoke; its crown wheel with the differential's carrier and gears; each half-shaft with
     *  its hub reduction's sun gear. */
    pinion: 0.04,
    axleCarrier: 0.6,
    halfShaft: 0.06,
  },
  /** Above this speed with any lock in, a warning shows, km/h. provisional: locks are not dropped by speed. */
  lockWarnKmh: 30,
  /** Propshafts' torsional give: N·m/rad and N·m·s/rad; each shaft's inertia, kg·m². provisional. The damping (phase 3:
   *  was 40) lumps what the shafts leave out, the joints' and splines' friction and the meshes' and bearings' drag: with
   *  40 the clutched-out gearbox rang on its propshaft for seconds (damping ratio about 0.01); 400 gives about 0.1. */
  propStiffness: 40000,
  propDamping: 400,
  propInertia: 0.05,
  /** Losses: transfer case meshes, each differential, the crown wheel and the hub reduction's meshes. provisional */
  meshes: { transfer: 2, crown: 1, hub: 2 },
  diffLoss: 0.01,
  /** Oil churning, N·m per rad/s, per shaft. provisional */
  churning: 0.002,
}

/**
 * Teeth behind the gearbox (task 13 phase 4, *provisional*), exact to the ratios above. Transfer case: three equal drop gears; an
 * epicyclic centre differential whose sun drives the front and whose ring drives the rear, so its teeth set the 40:60 split; three
 * equal gears across to the front output. Axles: bevel differentials; a hub's sun on the half-shaft, its ring held, its planets
 * carrying the wheel: 1 + ring / sun = 3.
 */
export const DRIVE_TEETH = {
  drop: 30,
  centre: { sun: 40, planet: 10, ring: 60, planets: 5 },
  across: 24,
  side: 16,
  spider: 10,
  hub: { sun: 24, planet: 12, ring: 48, planets: 4 },
}

/** Axle ratio: crown wheel times hub reduction. */
export const AXLE_RATIO = (DRIVELINE.crownTeeth[0] / DRIVELINE.crownTeeth[1]) * DRIVELINE.hubReduction

// ---------------------------------------------------------------------------------------------------------------------
// 2.6 Axles, suspension, steering
// ---------------------------------------------------------------------------------------------------------------------

export const SUSPENSION = {
  /** Front axles 1 and 2: parabolic leaf springs, rate per side, N/m; their seats either side of the centre line, m. */
  frontSpring: 260000,
  frontSeatX: 0.475,
  /** Travel from static, m: bump (up) and rebound (down). Rubber bump stops; rebound straps. provisional (the looks task raised
   *  them from 0.12 and 0.14 with the load-sharing rockers, so a front wheel takes section 4's 0.5 m block) */
  frontBump: 0.15,
  frontRebound: 0.2,
  /** Dampers at the wheel, per side, N·s/m: bump and rebound. provisional (phase 6 raised them from 8,000 and 20,000, with the
   *  bogie's own below, so the drops of section 4 settle within 2 s: before, the body still bounced at 3 to 4 s) */
  frontDamper: { bump: 22500, rebound: 56000 },
  /** Anti-roll bar, each front axle, N·m/rad of axle roll against the frame. provisional (the looks task: 50,000, was 150,000;
   *  the stiffer bar lifted the other front wheel off a 0.5 m block) */
  frontBar: 50000,
  /** Each front axle's roll against the frame stops here, degrees: rubber stops on the bar's drop links (the stop law of CHASSIS.stop
   *  at the seats). provisional (the looks task: with the softer bar and the longer travel an axle could roll 20°, one seat in
   *  bump and the other in rebound, and the tyres at full lock reached the rails, the engine and the exhaust; the 0.5 m block
   *  needs 7.8°) */
  frontRollStop: 9,
  /** Rear bogie: a walking beam (the leaf spring) on each side, pivoting on a trunnion at the bogie's centre. Rate per
   *  side at the trunnion, N/m, rising by `progressive` per metre of deflection past the static (empty). */
  rearSpring: 600000,
  rearProgressive: 3,
  rearSeatX: 0.5,
  /** Trunnion travel from static, m (bump, rebound), and the most one axle's end may be above the other's, m. provisional
   *  (phase 6 raised beamTwist from 0.25: with axle 3 on section 4's 0.3 m step the free beam tilts 0.35 m against the frame,
   *  and at 0.25 it lifted axle 4. The model shows the new limit when build.py next runs.) */
  rearBump: 0.15,
  rearRebound: 0.12,
  beamTwist: 0.4,
  /** Bump stops under the rails over each rear axle's spring seat: an axle's end rises at most this much from static, m.
   *  The trunnion's bump plus half the beams' difference (0.15 + 0.125) would put the axle 6 cm into the rails, which sit
   *  0.21 m above the seats. provisional (phase 8, from the model's clearance check; phase 6 makes it a stop) */
  rearEndStop: 0.2,
  /** Dampers on the bogie's axles, at each spring seat, N·s/m: bump and rebound. provisional (phase 6: with the leaves' friction
   *  alone, 5 % of the load, a dropped truck bounced on its bogie for 4 s; many walking-beam bogies have them) */
  rearDamper: { bump: 22500, rebound: 56000 },
  /** Leaf friction, a share of the spring's load, smoothed over this travel speed... over 2 mm of travel. */
  leafFriction: 0.05,
  leafFrictionSmooth: 0.002,
  /** While the leaves hold (within the smoothing travel), the give is damped too: damping = the friction's stiffness there times
   *  this, s (as the car's carcass, 0.04 s, is damped). Without it a bogie, which has no dampers, rings on its tyres for ever once
   *  the motion is under 2 mm. provisional (phase 6) */
  leafFrictionTime: 0.01,
  /** Frame twist between front and rear halves, N·m per degree (optional, phase 6: chassis.ts, CHASSIS.twist). */
  frameTwist: 6000,
}

/**
 * The chassis as the simulation holds it (phase 6, TRUCK.md 3.7): where the drawn model puts what the springs and links act at,
 * the stops' rubber and steel, and the contact rule's figures for the truck's own body, axles and tyres. All provisional.
 */
export const CHASSIS = {
  /** Steering axes either side of the centre line, m (blender/build.py KINGPIN_X: 25 mm inside the wheel's centre plane). */
  kingpinX: 1.0,
  /** Front dampers either side of the centre line, m (drawn 0.11 m outside the spring seats). */
  damperX: 0.585,
  /** The trunnion's height on the frame at rest, m (drawn). */
  trunnionY: 0.86,
  /**
   * Rubber bump stops (front seats, the bogie's end stops under the rails, the trunnion's): pressed by p, the force rises as
   * the car's stops do but ten times as stiff (k1 N/m after d1 m, k2 after d2), and damps by `damping` N·s/m once pressed
   * past d1 (rubber gives back less than it takes).
   */
  stop: { k1: 400_000, d1: 0.01, k2: 4_000_000, d2: 0.03, damping: 100_000 },
  /** Rebound straps (front axles), the trunnion's rebound and the walking beams' stops: steel, stiff, damped. */
  strap: { stiffness: 5_000_000, damping: 50_000 },
  /**
   * Load sharing between the front axles: on each side a rocker on the frame between axle 1's spring's rear eye and axle 2's
   * front eye, so both springs on that side carry the same load (as the bogie's beam shares the rear's), free up to `travel` m of
   * difference between the two seats, then a steel stop. Off (0) the springs are independent. provisional (phase 6: without it a
   * 0.5 m block under one front wheel lifts the other front wheel on that side off the ground, section 4's articulation row;
   * on since the looks task, with the front travel and bar above: the block's worst wheel keeps 0.36 of its load). The model
   * draws the rocker as a stand-in: it rocks up to `drawnAngle` degrees at `travel` (the springs' eyes would have to move by the
   * whole difference, which no rocker in the 0.3 m between them can)
   */
  frontRocker: { on: 1, travel: 0.4, drawnAngle: 20 },
  /**
   * Frame twist (3.7, optional; on since phase 6 showed a rigid frame lifting the bogie's wheels on a 0.5 m block under axle 2):
   * the frame behind `cutZ` (the bogie's trunnions, the ballast, the rear crossmember) rolls against the front half (cab, engine,
   * front axles) about the rails' middle (`axisY`), on SUSPENSION.frameTwist, damped at `dampingRatio` of critical. provisional
   */
  twist: { on: 1, cutZ: 0.95, axisY: 1.09, dampingRatio: 0.2 },
  /** The walking beam's own pivot friction at the trunnion, N·m per rad/s (a bronze bush, greased): damps bogie hop a little. */
  beamPivotDamping: 2000,
  /** A solid no taller than this above the ground under its middle (a stump, a stone, a low block) is ground to the tyres, m: the
   *  truck's 1.2 m wheels climb it where the car's meet it as a wall (its rings and the patch). The body and axles still meet it.
   *  PROVISIONAL: the tyre's radius less 0.1 m. */
  tyreStep: 0.5,
  /**
   * The contact rule (contact.ts, task 10's CONTACT) for the truck's points: spring N/m, damper N·s/m, sliding friction,
   * and the share of the spring given back coming away. Scaled from the car's body (2.5 MN/m, 60 kN·s/m for 1,150 kg) by about
   * the mass: a frame rail resting on rock gives a few centimetres, not a bounce. Axle housings and the walking beams are
   * steel castings on a lighter body; solids as the car's, three times as stiff.
   */
  contact: {
    body: { stiffness: 20_000_000, damping: 400_000, friction: 0.4, rebound: 0.3 },
    axle: { stiffness: 8_000_000, damping: 100_000, friction: 0.4, rebound: 0.3 },
    solid: { stiffness: 1_200_000, damping: 450_000, friction: 0.4, rebound: 0.3 },
  },
  /** Contact points sampled over each drawn part's faces (chassisPoints.ts), m apart: under parts and their outer faces. */
  sampleSpacing: 0.5,
}

export const STEERING = {
  /** Power-assisted recirculating ball box. Overall ratio, handwheel to axle 1's left wheel (the brief said 22:1; with
   *  5.5 turns lock to lock and the left wheel's 45° + 36° = 81°, it must be 24.4:1). */
  ratio: 24.4,
  turnsLockToLock: 5.5,
  /** Inside wheel's lock, degrees: axle 1 (by the drag link) and axle 2 (by the relay; Ackermann about the bogie's
   *  middle gives 34.6°, the brief's "about 30°"). Outside wheels follow Ackermann about the same centre. */
  innerLock: [45, 34.6],
  /** The pump limits how fast the handwheel can turn, turns a second. provisional */
  maxTurnsPerSecond: 1.5,
  /**
   * The hydraulic help (task 13 phase 5, *provisional*, src/sim/hydraulics.ts): a vane pump on the timing gears whose flow grows
   * with the engine's speed up to its limiter; the box's power piston on the sector's rack; the relief valve. At idle the pump
   * gives a little less than the fastest turn needs. With the engine off the driver moves the oil by arm alone.
   */
  hydraulics: {
    /** Pump: cm³ a turn, its turns for one of the crank's, and the flow its limiter lets on, l/min. */
    pump: 6, pumpTurns: 32 / 28, flowLimit: 5.6,
    /** The piston's radius and its hollow shaft's, the sector's radius, m. */
    piston: 0.043, bore: 0.0105, sector: 0.046,
    /** Relief valve, and what the oil needs just to go round, bar. */
    relief: 180, idle: 6,
    /** How fast an arm turns the wheel with no help, turns a second. */
    byArm: 0.3,
    /** A tyre turned on the spot rubs at this mean radius, m: less than a locked tyre's, as it rolls round its kingpin too. */
    scrub: 0.05,
  },
}

/**
 * The steering linkage's joints at rest, wheels straight and axles level: truck frame, m (task 13 phase 1, *provisional*).
 * src/sim/linkage.ts solves it for the drawing and blender/build.py draws it from the same figures. The box sits on the left
 * rail and turns the pitman arm: its low end pulls axle 1's drag link, a short arm above its shaft the relay link, which runs
 * back over the rail to the relay lever between the front axles; that lever's low end pulls axle 2's drag link.
 *
 * Chosen by a search over the whole lock and the axles' whole travel: every link reaches its joints, the links stay clear of
 * the tyres and dampers, and the relay link need not change its length by more than 2 cm (5 mm with the axles level).
 * `dragBall` and `tieBall` are on the left knuckles; the right ones mirror `tieBall`.
 */
export const LINKAGE = {
  pitman: [0.594, 1.34, 3.882],
  pitmanDrag: [0.594, 1.027, 3.885],
  pitmanRelay: [0.561, 1.408, 3.864],
  relay: [0.612, 1.297, 2.416],
  relayIn: [0.561, 1.387, 2.393],
  relayDrag: [0.612, 1.007, 2.415],
  dragBall: [[0.655, 1.18, 3.221], [0.71, 1.07, 1.55]],
  tieBall: [[0.932, 0.5, 2.808], [0.895, 0.5, 1.119]],
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.7 Tyres and wheels
// ---------------------------------------------------------------------------------------------------------------------

export const TYRE = {
  size: '14.00R20',
  /** Unloaded radius, loaded rolling radius, tread width, m. */
  radius: 0.6,
  rollingRadius: 0.58,
  width: 0.375,
  /** Wheel with tyre and rim, kg; with the drum and hub, kg·m² about its axle. Ten studs. */
  wheelMass: 170,
  wheelInertia: 36,
  studs: 10,
  /** Vertical stiffness at 7 bar, N/m, and damping, N·s/m. provisional damping (phase 6: 2,000 was 2 % of critical for a wheel, and
   *  a dropped truck was thrown back off its tyres; task 13 phase 12: 10,000, about 23 %, as the chassis now has its true
   *  inertias and with 6,000 a drop from 2 m onto one side bounced 20 % of it, limit 15 %) */
  stiffness: 1_100_000,
  damping: 10000,
  pressureBar: 7,
  /** Peak grip as a share of the surface's (asphalt peak 1.0, so 0.8 on dry asphalt). Grip falls 8 % per doubling of
   *  load from `nominalLoad` (and rises as much per halving), as tyre.ts does; `nominalLoad` is a front wheel's static load,
   *  empty. */
  gripShare: 0.8,
  nominalLoad: 24000,
  loadSensitivity: Math.log2(0.92),
  /** Relaxation lengths, m (longer than the car's 0.15 and 0.35). provisional */
  relaxation: { road: { along: 0.35, across: 0.8 }, loose: { along: 0.5, across: 1.0 } },
  /** Rolling resistance as a share of the surface's (asphalt 0.012 for the car, so 0.006). */
  rollingShare: 0.5,
  /** Contact patch spring at walking pace, per tyre: N/m and N·s/m. provisional */
  patchStiffness: 700_000,
  patchDamping: 30_000,
  /** Central tyre inflation (optional, phase 6): pressure range, bar, and the speed limit when low, km/h. */
  inflation: { min: 2, max: 7, lowLimitKmh: 30 },
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.8 Air, brakes and electrics
// ---------------------------------------------------------------------------------------------------------------------

export const AIR = {
  /** Compressor: free air, l/min, at 1,800 engine rpm, in proportion to rpm, falling to `atCutOut` of it at the
   *  cut-out pressure. provisional */
  flowLpm: 600,
  flowRpm: 1800,
  atCutOut: 0.8,
  /** Governor, bar (gauge): cuts in, cuts out (the dryer purges at each cut-out). */
  cutIn: 7.2,
  cutOut: 8.5,
  /** Reservoirs, l: two service circuits (front axles, rear axles), parking, auxiliary (shift cylinders, clutch assist,
   *  horn, locks). A closed trailer supply for later (3.12). */
  tanks: { serviceFront: 60, serviceRear: 60, parking: 20, auxiliary: 20, trailer: 0 },
  /** Four-circuit protection valve: the service circuits fill first; parking opens when they reach `parkingOpen`, the
   *  auxiliary at `auxOpen`, bar. provisional */
  parkingOpen: 6.0,
  auxOpen: 6.5,
  /** Air each user takes, l of its own volume at the pressure it works at: a service chamber with its hose (its circuit's pipes
   *  are in BRAKES.valves), a spring brake chamber, a range shift, a splitter shift, the clutch assist per press, a lock (or the front drive's collar);
   *  the horn, l of free air a second. provisional */
  use: { serviceChamber: 0.9, springChamber: 1.6, range: 0.15, splitter: 0.1, clutch: 0.4, lock: 0.2, hornPerS: 2 },
  /** Low air warning (lamp and buzzer), bar: the lower service circuit below this. */
  lowWarning: 5.0,
  /** Start of a drive: tanks full, spring brakes on. "Start cold" starts them empty. */
  startFull: true,
  /** The air's pressure, bar absolute: free air from the compressor at this. */
  atm: 1.01325,
  /**
   * The four-circuit protection valve (phase 4, provisional). Behind the dryer's check valve a small gallery feeds each
   * circuit through its own valve: the service circuits' valves always let air in; parking's opens when the gallery reaches
   * `parkingOpen`, auxiliary's at `auxOpen` (each over `ramp` bar). Air flows back out of a circuit into the gallery only
   * above `shareAbove`, so above it all the circuits share one store and below it each keeps its own (a burst circuit
   * cannot empty the others). `conductance`: air through an open valve, bar·l a second per bar across it; `gallery`, l.
   * The governor senses the gallery.
   */
  protection: { shareAbove: 7.0, conductance: 20, gallery: 2, ramp: 0.2 },
  /** The dryer purges its cartridge at each cut-out, s of hiss (sound and an event; its air is not the tanks'). */
  purgeTime: 2,
  /**
   * Clutch assist (phase 4, provisional): the air lightens the pedal; with less than `clutchAssistBar` in the auxiliary
   * circuit the same foot travels the pedal less, down to `clutchNoAir` of its travel with none (so the clutch still frees,
   * at 85 %, but the clutch brake in the last 5 % cannot be reached). The pedal counts as pressed (one use of air) past
   * `clutchPress`.
   */
  clutchAssistBar: 5.0,
  clutchNoAir: 0.9,
  clutchPress: 0.5,
}

export const BRAKES = {
  /** Air-over drum brakes, 420 mm, every wheel: torque at 8 bar in the chamber, N·m (the brief said 10 kN·m: too little
   *  to stop the truck laden; 18 kN·m gives 0.84 g laden, past the tyres' grip). */
  drumDiameter: 0.42,
  torqueAt8Bar: 18000,
  fullBar: 8,
  /**
   * The valves and pipes between the tanks and the chambers (task 13 phase 6, *provisional*): each opening passes air in
   * proportion to the pressure across it, bar·l a second a bar, until it chokes (src/sim/brakes.ts `through`); each stretch of pipe
   * is a volume, l. Foot valve to relay (`signal`, the rear one is the longer), relay to the wheels' ABS valves (`line`), ABS
   * valve to chamber. About 0.3 s from the pedal floored to full braking.
   */
  valves: {
    signal: [0.1, 0.2], line: [0.3, 0.2], parkSignal: 0.2,
    /** Foot valve and hand valve, in and out; relay valves, in from the tank and out to the air; an ABS valve, through and out. */
    foot: 6, footOut: 6, relay: 90, relayOut: 90, abs: 14, absOut: 40,
    /** The spring brakes' relay, to and from each chamber. */
    springIn: 7, springOut: 14,
  },
  /** Each drum's heat capacity, J/K; cooling, share a second at rest and per m/s. provisional */
  heatCapacity: 22500,
  cooling: 0.003,
  coolingPerSpeed: 0.0002,
  /** Fade: friction falls from 1 at `fadeStart` to `fadeMin` at `fadeEnd`, °C. */
  fadeStart: 300,
  fadeEnd: 500,
  fadeMin: 0.7,
  /** Spring brakes on axles 3 and 4: torque per wheel with the chamber empty, N·m, gone above `releaseBar`. provisional */
  springTorque: 9000,
  releaseBar: 5.5,
  /** Endurance brake stalk positions: off, stage 0 (exhaust), 1, 2. Blended with the brake pedal's first travel: over the
   *  first `blendPedal` of it the engine brake comes in, stage by stage, and only past it the service brakes (when the
   *  engine brake can act; when it cannot, the service brakes answer the pedal from the start). provisional */
  stalk: 4,
  blendPedal: 0.15,
  /** The foot valve: chamber pressure asked for = pedal × `valveFull`, never above the circuit's tank. The chambers' return
   *  springs take `pushout` before the shoes touch, bar. provisional (phase 4) */
  valveFull: 8.5,
  pushout: 0.3,
  /** ABS per wheel (as the car's: release above `slipRelease`, hold, reapply below `slipReapply`), standing down below
   *  `minSpeed`, m/s. The modulator lets the chamber go through `valves.absOut` and reapplies at most `reapplyRate` bar/s
   *  (pulses). provisional (phase 4) */
  abs: { slipRelease: 0.2, slipReapply: 0.08, minSpeed: 1.5, reapplyRate: 25 },
  /** Spring brake chambers: the relay valve fills them (releasing) and vents them (applying) through `valves.springIn` and
   *  `springOut`; full spring torque with the chamber below `springFullBar` (the spring is
   *  fully extended), none above `releaseBar`. Anti-compounding: service and spring force on one drum do not add (the
   *  larger wins), so a parked truck's brakes are not overloaded when the pedal is pressed. provisional (phase 4) */
  springFullBar: 0.5,
}

export const ELECTRICS = {
  volts: 24,
  /** Their kinds, switches and rules: src/sim/lamps.ts. */
  flashesPerMinute: 90,
}

/** Air drag: Cd × frontal area, m² (a bare chassis cab: about 0.7 × 8.5 m²). provisional */
export const AERO = { cda: 6.0, density: 1.2 }

// ---------------------------------------------------------------------------------------------------------------------
// Targets (section 4, as phase 0's calculations corrected them)
// ---------------------------------------------------------------------------------------------------------------------

export const TARGETS = {
  idleRpm: [585, 615],
  fullLoadTolerance: 0.02,
  cutRpm: [2125, 2175],
  /** From closed accelerator at 1,000 rpm, 90 % of full torque within, s. */
  turboLag: [1.0, 1.6],
  /** Gear 1 on the flat at idle, no accelerator, km/h (the brief said 1.8 to 2.2: 600 rpm in gear 1 is 1.59 km/h). */
  crawlKmh: [1.5, 1.7],
  /** Shift times, s. */
  rangeShift: [0.3, 0.5],
  splitShift: [0.15, 0.25],
  doubleClutch: [1.0, 1.8],
  /** 0 to 60 km/h, empty, 8x4, dry asphalt, good shifts (Helped), s; top speed, km/h. */
  zeroTo60: [20, 30],
  topKmh: 90,
  /** Hill starts from rest, grade (rise over run): empty 8x8 in L; laden; spring brakes hold empty. */
  hillEmpty: 0.4,
  hillLaden: 0.25,
  /** Spring brakes hold, empty: facing uphill, and facing downhill (the brief said 25 % with no direction; nose-heavy, facing
   *  downhill the bogie is too light to grip on 25 %: 18 % is the EU's laden figure); laden, either way. */
  springHoldUp: 0.25,
  springHoldDown: 0.18,
  springHoldLaden: 0.18,
  /** 80 to 0 km/h, empty, dry asphalt, ABS: at most, m; within this of the line, m. */
  stop80: 45,
  stopLine: 0.5,
  /** Engine brake: laden (full ballast), stage 2 in gear 14 holds 60 km/h (about 2,220 rpm) on this downhill grade with no
   *  pedal; empty, stage 0 holds it on `engineBrakeEmpty` (the brief's "2,000 rpm, 6 % empty, stage 2" was too easy:
   *  stage 0 alone does that, and 60 km/h in 14 is 2,220 rpm). */
  engineBrakeLaden: 0.08,
  engineBrakeEmpty: 0.06,
  staticSum: 0.005,
  staticAxle: 0.02,
  articulationKeep: 0.3,
  bogieShare: 0.1,
  tiltDeg: 33,
  /** Turning circle wall to wall, m (the brief said 21 to 24; the geometry gives 20.8). */
  turningCircle: [20, 23],
  dropBounce: 0.15,
  dropSettle: 2,
  dropDepth: 0.03,
  physicsMs: 1.5,
}

/** Everything above in one object, for the Blender build's JSON export (phase 8). */
export const TITAN_SPEC = {
  AXLE_Z, GEOMETRY, BALLAST, MASS, PARTS, GUARDS, ENGINE, ENGINE_LAYOUT, VALVE_GEAR, TURBO, ENGINE_BRAKE, CLUTCH, GEARBOX, GEAR_TEETH, FORWARD, REVERSE,
  DRIVELINE, DRIVE_TEETH, AXLE_RATIO,
  SUSPENSION, CHASSIS, STEERING, LINKAGE, TYRE, AIR, BRAKES, ELECTRICS, AERO, TARGETS, G,
}

export { G }
