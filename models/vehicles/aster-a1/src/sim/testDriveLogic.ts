/**
 * The test drive's plain logic, kept apart from the store and the 3D rig so it is tested under node: heading
 * conventions, how held keys and on-screen controls become the driver's inputs, the chase camera's lag, the
 * height the floating origin follows, and the short messages shown for the simulation's events. Nothing here
 * allocates per frame.
 */

import type { TestDriveEvent } from './testDrive.ts'
import { BODY, UPPER } from './vehicle.ts'

const TAU = 2 * Math.PI

/** An angle brought into [−π, π). */
export function wrapAngle(a: number) {
  return a - TAU * Math.floor((a + Math.PI) / TAU)
}

/** An angle brought into [0, 2π). */
const wrapTurn = (a: number) => a - TAU * Math.floor(a / TAU)

/**
 * The simulation measures the car's heading from +X (east) towards +Y (north); the store, the world drawing and
 * features.json use a compass heading (0 north, π/2 east, clockwise seen from above). Each is the other's mirror
 * about the north-east diagonal, so one formula turns either into the other; both answers are in [0, 2π).
 */
export function compassFromSim(simHeading: number) {
  return wrapTurn(Math.PI / 2 - simHeading)
}

export function simFromCompass(compass: number) {
  return wrapTurn(Math.PI / 2 - compass)
}

/** How a held key moves each pedal, per second: down when held, back up when let go (as the Drive view's keys). */
export const KEY_RATES = {
  throttle: { down: 1.6, up: 3 },
  brake: { down: 2.5, up: 4 },
  clutch: { down: 4, up: 0.9 },
  handbrake: { down: 4, up: 4 },
  /** The steering key's target, −1 to 1, per second; it springs back faster than it goes out. */
  steer: { down: 2.2, up: 3.5 },
}

/** Keys held down right now. */
export interface Held {
  throttle: boolean
  brake: boolean
  clutch: boolean
  handbrake: boolean
  left: boolean
  right: boolean
}

/** Where held keys have pushed each control, 0 to 1 (`steer` −1 full right to 1 full left). */
export interface KeyControls {
  throttle: number
  brake: number
  clutch: number
  handbrake: number
  steer: number
}

/** Positions set on screen with the mouse or a finger; `steer` is null when the wheel is not being held. */
export interface PointerControls {
  throttle: number
  brake: number
  clutch: number
  handbrake: number
  steer: number | null
  /**
   * The steering comes from the on-screen 900° wheel: turned as far as a real wheel would be, so it goes to the car
   * one to one, without the speed limit the keys, pad and slider need.
   */
  direct: boolean
}

export const newHeld = (): Held => ({ throttle: false, brake: false, clutch: false, handbrake: false, left: false, right: false })
export const newKeys = (): KeyControls => ({ throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 })
export const newPointer = (): PointerControls => ({ throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: null, direct: false })

const toward = (value: number, target: number, step: number) =>
  Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step

/**
 * Moves the key-driven controls on by `dt`. `releaseClutch(value, rate, dt)` lets the clutch up (the Drive view's
 * anti-stall lives there), so a key can feed it in as a foot would.
 */
export function rampKeys(keys: KeyControls, held: Held, dt: number, releaseClutch: (value: number, rate: number, dt: number) => number) {
  for (const pedal of ['throttle', 'brake', 'handbrake'] as const) {
    const rate = KEY_RATES[pedal]
    keys[pedal] = held[pedal] ? Math.min(1, keys[pedal] + rate.down * dt) : Math.max(0, keys[pedal] - rate.up * dt)
  }
  keys.clutch = held.clutch ? Math.min(1, keys.clutch + KEY_RATES.clutch.down * dt) : releaseClutch(keys.clutch, KEY_RATES.clutch.up, dt)
  const target = held.left === held.right ? 0 : held.left ? 1 : -1
  const going = target !== 0 && Math.sign(target) === Math.sign(keys.steer || target)
  keys.steer = toward(keys.steer, target, (going ? KEY_RATES.steer.down : KEY_RATES.steer.up) * dt)
}

/**
 * How much of the steering lock the controls may ask for at a speed (m/s): all of it when parked, about a sixth at
 * 50 km/h, a twentieth at 100 km/h, so a key or a quick swipe does not throw the car off the road. The simulation
 * then turns the wheel at its own rate.
 */
export function steerLimit(speed: number) {
  const v = Math.abs(speed) / 6
  return 1 / (1 + v * v)
}

/** The driver's inputs the simulation reads (a subset of `DriveInputs`). */
export interface Inputs {
  throttle: number
  brake: number
  clutch: number
  handbrake: number
  steer: number
}

/**
 * A controller's analogue controls (sim/padBindings.ts reads them): the pedals 0 to 1, the steering −1 to 1 (null
 * when centred, so the keys steer). Pedals bound on/off go through the keys' ramps instead.
 */
export interface PadControls {
  throttle: number
  brake: number
  clutch: number
  handbrake: number
  steer: number | null
}

export const newPad = (): PadControls => ({ throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: null })

/**
 * The further of the keys, the pointer and the controller for each pedal. For the steering the pointer wins while
 * it is held, then the stick or wheel while it is off centre, then the keys.
 */
export function combineInputs(out: Inputs, keys: KeyControls, pointer: PointerControls, speed: number, pad: PadControls = NO_PAD, tilt: number | null = null) {
  out.throttle = Math.max(keys.throttle, pointer.throttle, pad.throttle)
  out.brake = Math.max(keys.brake, pointer.brake, pad.brake)
  out.clutch = Math.max(keys.clutch, pointer.clutch, pad.clutch)
  out.handbrake = Math.max(keys.handbrake, pointer.handbrake, pad.handbrake)
  out.steer = pointer.steer !== null && pointer.direct ? pointer.steer : (pointer.steer ?? tilt ?? pad.steer ?? keys.steer) * steerLimit(speed)
  return out
}

/** The on-screen wheel: lock to lock, degrees (a real car's is about this). */
export const WHEEL_LOCK = 900

/** Tilt steering: full lock at this tilt (rad), nothing inside the dead zone (rad), and the smoothing per second. */
export const TILT = { full: (40 * Math.PI) / 180, deadzone: (2 * Math.PI) / 180, smooth: 12 }

/**
 * How far a phone held like a steering wheel is turned, rad, positive anticlockwise (to the left), from the
 * device's acceleration including gravity (`x`, `y` in its portrait frame, the reaction to gravity, so up when
 * still) and the screen's orientation angle (deg: 0 portrait, 90 or 270 landscape). The angle is that of "up" in the
 * screen's plane, so it does not change as the phone is leaned back or forward.
 */
export function tiltAngle(x: number, y: number, screenAngle: number) {
  const a = (screenAngle * Math.PI) / 180
  const sx = x * Math.cos(a) - y * Math.sin(a)
  const sy = x * Math.sin(a) + y * Math.cos(a)
  return Math.atan2(sx, sy)
}

/** The steering (−1 full right to 1 full left) for a tilt `angle` from where the player centred it. */
export function tiltSteer(angle: number, centre: number) {
  const d = wrapAngle(angle - centre)
  const past = Math.abs(d) - TILT.deadzone
  if (past <= 0) return 0
  return Math.sign(d) * Math.min(1, past / (TILT.full - TILT.deadzone))
}

const NO_PAD: PadControls = newPad()

/** Controller response (the bindings themselves are in padBindings.ts). */
export const PAD = {
  deadzone: 0.12,
  /** Stick response: |x|^curve past the dead zone, for fine control near the centre. */
  curve: 1.6,
  /** A pedal or trigger counts from this far in, so a resting finger or foot does not touch it. */
  trigger: 0.04,
  /** Right stick: orbit turn rate at full deflection, rad/s. */
  look: 2.2,
}

/** The chase camera's state: the compass heading it looks along, its distance behind and its height. */
export interface Chase {
  heading: number
  distance: number
  height: number
  ready: boolean
}

export const CHASE_NEAR = { distance: 5.6, height: 1.55 }
export const newChase = (): Chase => ({ heading: 0, distance: CHASE_NEAR.distance, height: CHASE_NEAR.height, ready: false })

/**
 * Follows the car's compass heading with a lag that shortens with speed (so a slide shows the car turning under the
 * camera), and draws back with speed: 5.6 m behind when parked, about 7 m at 50 km/h, 9 m from 140 km/h.
 */
export function chaseStep(c: Chase, heading: number, speed: number, dt: number) {
  const kmh = Math.min(140, Math.abs(speed) * 3.6)
  if (!c.ready) {
    c.heading = heading
    c.ready = true
  }
  const k = 1 - Math.exp(-dt * (1.6 + 0.06 * Math.abs(speed)))
  c.heading = wrapTurn(c.heading + wrapAngle(heading - c.heading) * k)
  const want = CHASE_NEAR.distance + 0.025 * kmh
  c.distance += (want - c.distance) * (1 - Math.exp(-dt * 1.2))
  c.height = CHASE_NEAR.height + 0.12 * (c.distance - CHASE_NEAR.distance)
  return c
}

/**
 * Direction the chase camera looks, in the drawn scene (the car faces +Z, the island turned under it): for a camera
 * heading `cam` and the car's `car` heading, both compass, the unit vector (x, z) on the ground.
 */
export function sceneDirection(cam: number, car: number, out: { x: number; z: number }) {
  const d = car - cam
  out.x = Math.sin(d)
  out.z = Math.cos(d)
  return out
}

/**
 * Trackside camera (TEST_DRIVE 5.1): a fixed point beside the road ahead, which turns to follow the car past it.
 * When the car is past it (or too far from it) the camera hops to a new point ahead, on the other side: about two
 * seconds ahead along the way the car is going, 7 m to the side and 1.7 m above the ground there.
 */
export interface Trackside {
  /** World point (simulation axes: x east, y north, z up). */
  x: number
  y: number
  z: number
  /** Which side the last point was on (1 left, −1 right). */
  side: number
  ready: boolean
}

export const TRACKSIDE = { ahead: { min: 22, max: 70, seconds: 2.2 }, side: 7, verge: 3, height: 1.7, behind: 18, far: 110 }
export const newTrackside = (): Trackside => ({ x: 0, y: 0, z: 0, side: 1, ready: false })

/** A road's centre line near a point: where, which way (simulation heading) and its half width. */
export type RoadNear = (x: number, y: number, simHeading: number) => { x: number; y: number; heading: number; half: number } | null

/**
 * Moves the trackside point on if it needs to. `car` is the car in the simulation's axes with its simulation
 * heading (radians from +X towards +Y); (vx, vy) its velocity; `ground(x, y)` the height there (NaN at sea).
 * With `road`, while the car is on a road the point stands on that road's verge ahead (clear of the trees, which
 * keep off the roads), `TRACKSIDE.verge` beyond its edge. Returns true when the camera hopped.
 */
export function tracksideStep(t: Trackside, car: { x: number; y: number; z: number; heading: number }, vx: number, vy: number,
  ground: (x: number, y: number) => number, road?: RoadNear): boolean {
  const speed = Math.hypot(vx, vy)
  // The way the car is going: its velocity when moving, else its heading.
  const fx = speed > 2 ? vx / speed : Math.cos(car.heading)
  const fy = speed > 2 ? vy / speed : Math.sin(car.heading)
  if (t.ready) {
    const dx = t.x - car.x
    const dy = t.y - car.y
    const along = dx * fx + dy * fy
    if (along > -TRACKSIDE.behind && Math.hypot(dx, dy) < TRACKSIDE.far) return false
  }
  const a = TRACKSIDE.ahead
  const ahead = Math.min(a.max, Math.max(a.min, speed * a.seconds))
  t.side = -t.side
  let cx = car.x + fx * ahead
  let cy = car.y + fy * ahead
  let gx = fx
  let gy = fy
  let reach = TRACKSIDE.side
  const here = road?.(car.x, car.y, Math.atan2(fy, fx))
  const there = here && road?.(cx, cy, Math.atan2(fy, fx))
  if (there) {
    cx = there.x
    cy = there.y
    gx = Math.cos(there.heading)
    gy = Math.sin(there.heading)
    reach = there.half + TRACKSIDE.verge
  }
  // Left of the way the car is going is (−gy, gx). Try that side, then the other, if the first is at sea.
  for (const side of [t.side, -t.side]) {
    const x = cx - gy * reach * side
    const y = cy + gx * reach * side
    const h = ground(x, y)
    if (!Number.isFinite(h)) continue
    t.x = x
    t.y = y
    t.z = Math.max(h, car.z - 3) + TRACKSIDE.height
    t.side = side
    t.ready = true
    return true
  }
  t.x = car.x + fx * ahead
  t.y = car.y + fy * ahead
  t.z = car.z + TRACKSIDE.height + 2
  t.ready = true
  return true
}

/**
 * A world point (simulation axes) in the drawn scene, where the car sits at the origin facing +Z with the island
 * turned under it: `car` is the car's place, `compass` its compass heading, `originZ` the floating origin's height.
 */
export function worldToScene(x: number, y: number, z: number, car: { x: number; y: number }, compass: number, originZ: number,
  out: { x: number; y: number; z: number }) {
  const dx = x - car.x
  const dy = y - car.y
  const c = Math.cos(compass)
  const s = Math.sin(compass)
  out.x = -dx * c + dy * s
  out.z = dx * s + dy * c
  out.y = z - originZ
  return out
}

/**
 * The height the floating origin follows. The car's own bounce, pitch and roll are drawn on the model, so the
 * world (and the camera, level with it) must not shake with every bump: the height follows the car's with a lag of
 * about a third of a second, led by its smoothed vertical speed so a steady climb has no lag, and never more than
 * `reach` from it.
 */
export interface HeightFollow {
  z: number
  vz: number
  ready: boolean
}

export const newHeightFollow = (): HeightFollow => ({ z: 0, vz: 0, ready: false })

export function followHeight(f: HeightFollow, z: number, vz: number, dt: number, reach = 0.4) {
  if (!f.ready || !Number.isFinite(f.z)) {
    f.z = z
    f.vz = vz
    f.ready = true
    return f.z
  }
  f.vz += (vz - f.vz) * (1 - Math.exp(-dt / 0.6))
  f.z += f.vz * dt
  f.z += (z - f.z) * (1 - Math.exp(-dt / 0.35))
  if (f.z > z + reach) f.z = z + reach
  else if (f.z < z - reach) f.z = z - reach
  return f.z
}

const CORNER_NAMES = ['Front left', 'Front right', 'Rear left', 'Rear right']
const UNDERBODY_NAMES = ['Sump', 'Gearbox', 'Rear beam', 'Rear beam', 'Left sill', 'Right sill']
const BODY_NAMES = [...BODY, ...UPPER].map((p) => p.name)

/** What touched the ground (the six underbody points, then vehicle.ts BODY and UPPER), and what it says about the car's angles. */
function bodyMessage(index: number) {
  if (index < UNDERBODY_NAMES.length) return `${UNDERBODY_NAMES[index]} touched the ground: mind the ground clearance.`
  switch (BODY_NAMES[index - UNDERBODY_NAMES.length]) {
    case 'front bumper': return 'The front bumper touched: the ground rose more steeply than the approach angle.'
    case 'front underside': return 'The underside of the nose touched: mind the approach angle.'
    case 'rear bumper': return 'The rear bumper touched: the ground fell away more steeply than the departure angle.'
    case 'exhaust': return 'The exhaust touched the ground: mind the departure angle.'
    case 'fuel tank': return 'The fuel tank touched the ground: the car hung up on a crest (breakover).'
    case 'sill': return 'A sill touched the ground: the car hung up on a crest (breakover).'
    case 'roof': return 'The roof touched the ground: the car is over.'
    case 'windscreen': return 'The windscreen touched the ground: the car is over.'
    case 'side': return 'The side of the body touched the ground: the car is on its side.'
    case 'lower side': return 'The side of the body touched the ground: the car is on its side.'
    case 'bonnet': return 'The bonnet touched the ground: the car went in nose first.'
    case 'front': return 'The front of the car hit the ground: the car went in nose first.'
    case 'rear': return 'The rear of the car hit the ground: the car went in tail first.'
    case 'tailgate': return 'The tailgate touched the ground: the car went in tail first.'
    default: return 'The floor touched the ground: the car hung up on a crest (breakover).'
  }
}

/** A short message for a simulation event (TEST_DRIVE 6.3), or null for one not worth a message. */
export function eventMessage(e: Pick<TestDriveEvent, 'kind' | 'index' | 'speedKmh' | 'value'>): string | null {
  const kmh = Math.round(Math.abs(e.speedKmh))
  const corner = CORNER_NAMES[e.index] ?? 'A'
  switch (e.kind) {
    case 'bumpStop': return `${corner} bump stop hit at ${kmh} km/h: the spring ran out of travel.`
    case 'reboundStop': return `${corner} wheel hit its rebound stop: the suspension is fully extended.`
    case 'underbody': return bodyMessage(e.index)
    case 'solid': return `Hit something solid at ${kmh} km/h.`
    case 'sea': return 'Into the sea: put back on the last road.'
    case 'righted': return 'The car tipped over and was pushed back onto its wheels.'
    case 'stall': return Math.abs(e.value) >= 3
      ? `Stalled on a ${Math.round(Math.abs(e.value))} % slope: hold the brake, clutch down, then start the engine again.`
      : 'Stalled: clutch down, then start the engine again.'
    case 'wheelInAir': return `${corner} wheel off the ground${e.index < 2 ? ': the open differential lets it spin.' : '.'}`
    case 'wheelspin': return e.value >= 5
      ? `Front wheels spinning on a ${Math.round(e.value)} % climb: weight moved back, off the driven wheels. Ease off.`
      : 'Front wheels spinning: ease off the accelerator.'
    case 'abs': return 'ABS working: the wheels were about to lock.'
    case 'fade': return `Front brakes at ${Math.round(e.value)} °C and fading: use a lower gear downhill.`
    case 'thermostat': return `Thermostat opening at ${Math.round(e.value)} °C: coolant now goes through the radiator.`
    case 'fans': return `Coolant at ${Math.round(e.value)} °C: the fans switched on.`
    case 'revLimiter': return 'On the rev limiter: change up.'
    case 'lugging': return `Engine labouring at ${Math.round(e.value)} rpm: change down.`
    case 'understeer': return `Running wide at ${kmh} km/h: the front tyres are at their grip limit (${Math.round(e.value)}° slip). Slow down before the bend.`
    default: return null
  }
}

/** Seconds a message stays up, and how often the same kind may come again. */
export const MESSAGE_LIFE = 4
export const MESSAGE_REPEAT = 8

/** Seconds a moment with a Replay button stays up (longer, so there is time to press it). */
export const MOMENT_LIFE = 7
/** Seconds of replay before the moment, and the speed it plays at. */
export const MOMENT_LEAD = 2.5
export const MOMENT_REPLAY_SPEED = 0.25

/** A moment's replay: from simulated time `at` (already `MOMENT_LEAD` before the event), through `camera`. */
export interface MomentReplay { at: number; camera: string }

export interface Message {
  id: number
  kind: string
  text: string
  /** Time (s, the store's clock) it goes away. */
  until: number
  replay?: MomentReplay
}

/** Events that are status, not moments: always shown, never switched off, no replay. */
export const STATUS_EVENTS = new Set(['sea', 'righted'])

/**
 * The camera a moment is replayed through (TEST_DRIVE 6.3: "slow, from the right camera"); null for none. Names are
 * the store's camera modes.
 */
export function momentCamera(e: Pick<TestDriveEvent, 'kind' | 'index'>): string | null {
  const corner = e.index === 0 ? 'frontLeft' : e.index === 1 ? 'frontRight' : 'rear'
  switch (e.kind) {
    case 'bumpStop': case 'reboundStop': return corner
    case 'wheelInAir': return e.index < 2 ? 'differential' : 'rear'
    case 'wheelspin': return 'differential'
    case 'underbody': return 'suspension'
    case 'stall': return 'gearbox'
    case 'lugging': case 'revLimiter': return 'engine'
    case 'abs': case 'fade': return 'brakes'
    case 'thermostat': case 'fans': return 'cooling'
    case 'understeer': return 'steering'
    case 'solid': return 'chase'
    default: return null
  }
}

/**
 * The short-lived messages: adds one for an event unless the same kind (or `key`) was shown less than `repeat` s ago,
 * drops those whose time is up, keeps at most `max`. Returns a new list when anything changed, else the same one.
 */
export function updateMessages(list: Message[], now: number,
  add: { kind: string; text: string; key?: string; replay?: MomentReplay } | null,
  lastShown: Map<string, number>, nextId: () => number, max = 3, repeat = MESSAGE_REPEAT): Message[] {
  let out = list
  let expired = false
  for (let i = 0; i < list.length; i++) if (list[i].until <= now) expired = true
  if (expired) out = list.filter((m) => m.until > now)
  if (add) {
    const key = add.key ?? add.kind
    const last = lastShown.get(key)
    if (last === undefined || now - last >= repeat) {
      lastShown.set(key, now)
      const m: Message = { id: nextId(), kind: add.kind, text: add.text, until: now + (add.replay ? MOMENT_LIFE : MESSAGE_LIFE) }
      if (add.replay) m.replay = add.replay
      out = [...out, m].slice(-max)
    }
  }
  return out
}

/** Slow-motion steps the time scale goes through (TEST_DRIVE 4.9): 1 → ¼ → 1/10 → 1. */
export const TIME_SCALES = [1, 0.25, 0.1]
export const nextTimeScale = (now: number) => TIME_SCALES[(TIME_SCALES.indexOf(now) + 1) % TIME_SCALES.length]
