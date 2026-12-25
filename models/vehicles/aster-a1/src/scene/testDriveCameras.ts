import { Box3, Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3, type Camera } from 'three'
import { chaseStep, newChase, newTrackside, sceneDirection, tracksideStep, worldToScene, type RoadNear } from '../sim/testDriveLogic.ts'
import { type CameraMode, type CameraState, type SystemCamera } from '../sim/testDriveStore.ts'
import { LOOKS } from '../sim/driveView.ts'
import { STEER_LOOKS } from '../sim/steerView.ts'
import { SUSP_LOOKS } from '../sim/suspView.ts'
import { BRAKE_LOOKS } from '../sim/brakeView.ts'
import { COOL_LOOKS } from '../sim/coolView.ts'

/**
 * The test drive's cameras (TEST_DRIVE 5.1, 5.2). The car is drawn at the scene's origin facing +Z, the island
 * turned and moved under it (World.tsx), so every camera is placed in the car's neighbourhood:
 *
 * - **Chase:** behind and above, level with the horizon, following the car's heading with a lag and drawing back
 *   with speed (`chaseStep`); never below the ground under it.
 * - **Bonnet:** low over the bonnet, fixed to the body, looking ahead.
 * - **Driver's seat:** at the driver's eyes, right-hand seat, fixed to the body: the cabin, the instruments and the road.
 *   A drag (or the pad's look stick) turns the driver's head round the cabin; a double tap looks ahead again.
 * - **Orbit:** round the moving car with the mouse or a finger (drag to turn, wheel or pinch to zoom). It follows the
 *   car's heading with the chase camera's lag, so a bend swings the view round smoothly rather than locked to the body.
 * - **Trackside:** a fixed point beside the road ahead that turns to follow the car past it, then hops on
 *   (`tracksideStep`); the lens narrows with distance, so the car keeps about the same size.
 * - **System cameras:** fixed to the body, each framing one system's parts (the bench views' own `LOOKS` where one
 *   exists, so they follow the model), with the body see-through; the mouse nudges them round their aim point.
 */

export const LENS = { fov: 55, near: 0.3 }
/** Where the driving cameras look: the middle of the car, a little ahead (car frame, glTF axes). */
const AIM = new Vector3(0, 0.9, 1.5)
/** How far below a system camera's aim point it looks, per metre of its distance. */
const LIFT = 0.12
/**
 * Bonnet camera: just ahead of the windscreen's foot (z 0.89), 0.21 m over the bonnet's back edge (y 0.99), looking
 * 10° down: high enough that its near plane passes over the bonnet and not through it. The bonnet's front edge (z 1.97,
 * y 0.88, 17° down from the eye) crosses the picture 7° below its middle, about 65 % of the way down and above the
 * on-screen controls, with the horizon a fifth of the way up.
 */
const BONNET_PITCH = (10 * Math.PI) / 180
const BONNET = { eye: new Vector3(0, 1.20, 0.95), target: new Vector3(0, 1.20 - 13.05 * Math.tan(BONNET_PITCH), 14) }
/**
 * Driver's-seat camera: the eyes of a driver of middling height in the right-hand seat (x -0.36), 1.16 m up and 0.38 m
 * behind the front axle's line, as the build's cabin check has them, looking 5° down: the wheel's upper half, the
 * instruments through it, the dashboard and the road over the bonnet. The nearest trim (door card, A pillar) is beyond
 * the near plane in every direction the picture covers.
 */
const DRIVER_PITCH = (5 * Math.PI) / 180
const DRIVER = { eye: new Vector3(-0.36, 1.16, -0.38), target: new Vector3(-0.36, 1.16 - 20.38 * Math.tan(DRIVER_PITCH), 20) }
/**
 * Looking round from the driver's seat: the head turns on the neck, 0.08 m below the eyes and 0.1 m behind them, as far
 * as a seated driver turns it (yaw positive to the car's left: over either shoulder to the rear seats; up to the
 * headlining, down to the footwell). The camera's own yaw and pitch, added to the seat's straight-ahead look.
 */
export const DRIVER_LOOK = { yaw: 2.4, up: 0.5, down: 0.75 }
/**
 * The driver's-seat near plane: the head turned towards the door brings the B pillar and the door card within 0.3 m
 * (the world's near plane, which cut them open); 0.12 m keeps them whole, and the road 500 m off still resolves to
 * 0.1 m of depth.
 */
const DRIVER_NEAR = 0.12
const NECK = new Vector3(0, -0.08, -0.1)
const lookDir = new Vector3()
const headEye = new Vector3()
const turnHead = new Quaternion()
const pitchAxis = new Vector3()

/** The driver's look after turning by (`dYaw`, `dPitch`) radians, held within what a seated driver can turn. */
export const driverLook = (c: Pick<CameraState, 'yaw' | 'pitch'>, dYaw: number, dPitch: number) => ({
  yaw: Math.max(-DRIVER_LOOK.yaw, Math.min(DRIVER_LOOK.yaw, c.yaw + dYaw)),
  pitch: Math.max(-DRIVER_LOOK.down, Math.min(DRIVER_LOOK.up, c.pitch + dPitch)),
})

/** Where the driver's eyes are and the point they look at (car frame), for a head turned by yaw and pitch. */
export const driverEyes = (yaw: number, pitch: number, eye: Vector3, target: Vector3) => {
  lookDir.copy(DRIVER.target).sub(DRIVER.eye)
  headEye.copy(NECK).negate()
  // Up and down first (about the car's left-right axis), then round (about the vertical): the horizon stays level.
  pitchAxis.set(1, 0, 0)
  turnHead.setFromAxisAngle(pitchAxis, -pitch)
  lookDir.applyQuaternion(turnHead)
  headEye.applyQuaternion(turnHead)
  turnHead.setFromAxisAngle(Y, yaw)
  lookDir.applyQuaternion(turnHead)
  headEye.applyQuaternion(turnHead)
  eye.copy(DRIVER.eye).add(NECK).add(headEye)
  target.copy(eye).add(lookDir)
}

type Frame = { frame: string[]; from: [number, number, number]; scale?: number }

/** What each system camera frames and the direction it looks from (car frame). */
export const SYSTEM_FRAMES: Record<SystemCamera, Frame> = {
  // From the left side, a little below the sills, through the body: all four wheels, springs, struts, the beam.
  suspension: { frame: SUSP_LOOKS.side.frame.concat(['RR_Wheel', 'FR_SteerPivot']), from: [1, -0.08, 0.06], scale: 0.85 },
  // Inside each front arch, from behind the wheel: strut, spring, control arm, drive shaft, tie rod.
  frontLeft: { frame: ['Susp_KnuckleL', 'Susp_FrontSpringL', 'Susp_ControlArmL', 'Susp_DamperBodyL'], from: [0.55, 0.3, -1], scale: 1.5 },
  frontRight: { frame: ['Susp_KnuckleR', 'Susp_FrontSpringR', 'Susp_ControlArmR', 'Susp_DamperBodyR'], from: [-0.55, 0.3, -1], scale: 1.5 },
  // Underneath, from behind: twist beam, trailing arms, springs and shocks.
  rear: { frame: SUSP_LOOKS.rear.frame, from: [0, -0.35, -1] },
  // The anti-roll bar from low in front, through the bumper (a camera under the car would be under the ground);
  // the steering from above, through the bonnet.
  antiRollBar: { frame: ['Susp_AntiRollBar', 'Susp_ControlArms'], from: [0.45, 0.12, 1], scale: 0.9 },
  steering: { frame: STEER_LOOKS.top.frame, from: [0.12, 1, 0.3], scale: 0.85 },
  engine: { frame: LOOKS.engine.frame, from: [-0.35, 1, 0.55] },
  gearbox: { frame: LOOKS.gearbox.frame, from: LOOKS.gearbox.from },
  differential: { frame: ['Trans_Differential'], from: [0.9, 0.35, -0.25], scale: 2.2 },
  brakes: { frame: BRAKE_LOOKS.front.frame, from: BRAKE_LOOKS.front.from },
  cooling: { frame: COOL_LOOKS.all.frame, from: COOL_LOOKS.all.from },
}

/** `reach`: how far the framed parts run forward and back of the centre (m, car frame), for the line of sight. */
interface Aim { centre: Vector3; from: Vector3; distance: number; reach: number }

/** Each system camera's aim point, direction and distance, from the model at rest (its root's own frame). */
export function systemAims(root: Object3D): Record<SystemCamera, Aim> {
  root.updateMatrixWorld(true)
  const toRoot = root.matrixWorld.clone().invert()
  const out = {} as Record<SystemCamera, Aim>
  const box = new Box3()
  const part = new Box3()
  for (const [id, f] of Object.entries(SYSTEM_FRAMES) as [SystemCamera, Frame][]) {
    box.makeEmpty()
    for (const name of f.frame) {
      const o = root.getObjectByName(name)
      if (!o) continue
      part.setFromObject(o).applyMatrix4(toRoot)
      if (!part.isEmpty()) box.union(part)
    }
    if (box.isEmpty()) box.set(new Vector3(-1, 0, -2), new Vector3(1, 1.4, 2))
    const radius = box.getSize(new Vector3()).length() / 2
    const distance = (radius / Math.sin(((LENS.fov / 2) * Math.PI) / 180)) * (f.scale ?? 1)
    const reach = box.getSize(new Vector3()).z * 0.4
    out[id] = { centre: box.getCenter(new Vector3()), from: new Vector3(...f.from).normalize(), distance: Math.max(0.6, distance), reach }
  }
  return out
}

const Y = new Vector3(0, 1, 0)
const v = new Vector3()
const w = new Vector3()
const q = new Quaternion()
const dir = { x: 0, z: 1 }
const right = new Vector3()

/** Where the car's root sits in the scene (pose with pitch, roll and bounce), for the cameras fixed to the body. */
export interface CameraContext {
  camera: Camera
  /** The car root's matrix in the scene. */
  body: Matrix4
  /** Compass heading of the car and its speed, m/s. */
  heading: number
  speed: number
  dt: number
  /** Height of the ground under a scene point (x, z), in scene units (the floating origin's height is 0), or NaN. */
  groundAt: (x: number, z: number) => number
  /** The car in the world, for the trackside camera (one object, updated in place). */
  world: WorldPlace
}

/** The car's place in the world (simulation axes) and the ground's height there, for cameras fixed in the world. */
export interface WorldPlace {
  x: number
  y: number
  z: number
  /** Simulation heading (radians from +X towards +Y) and velocity, m/s. */
  heading: number
  vx: number
  vy: number
  /** The floating origin's height. */
  originZ: number
  ground: (x: number, y: number) => number
  /** The road near a point, for the trackside camera's verge. */
  road?: RoadNear
}

export const newWorldPlace = (ground: (x: number, y: number) => number, road?: RoadNear): WorldPlace =>
  ({ x: 0, y: 0, z: 0, heading: 0, vx: 0, vy: 0, originZ: 0, ground, road })

/** Trackside lens: the car (about 4 m long) fills about a quarter of the picture's width, between these fields. */
const TRACKSIDE_FOV = { min: 14, max: LENS.fov, size: 16 }

/** A system camera's line of sight over the ground (`clearView`): where along the line from the aim point to the camera
 * the ground is looked at (from that share of the way out), the clearance kept over it (m), the most it is lifted (m)
 * and how fast it settles back (m/s). */
export const SIGHT = { from: 0.2, samples: 10, clear: 0.08, most: 1.5, settle: 0.8 }

/** Moves the camera for the current mode. Allocates nothing. */
export class TestDriveCameras {
  private readonly chase = newChase()
  /** The orbit camera's own heading follower (the chase's lag; its distance is the orbit's own). */
  private readonly orbitFollow = newChase()
  private readonly trackside = newTrackside()
  private readonly point = { x: 0, y: 0, z: 0 }
  private readonly aims: Record<SystemCamera, Aim>
  /** How far a system camera is lifted to see over the ground (`clearView`), m. */
  private sight = 0
  private sightMode: CameraMode | null = null

  constructor(root: Object3D) {
    this.aims = systemAims(root)
  }

  /** The chase camera starts again behind the car (after a jump). */
  snap() {
    this.chase.ready = false
    this.orbitFollow.ready = false
    this.trackside.ready = false
  }

  /**
   * Starts every follow over (`snap`, and the chase's distance and the system cameras' lift too): their smoothing builds
   * each frame on the last, so one value that is not a number would stay for good and the view draw nothing.
   */
  recover() {
    Object.assign(this.chase, newChase())
    Object.assign(this.orbitFollow, newChase())
    this.trackside.ready = false
    this.sight = 0
  }

  /**
   * `lift`: how far below a system camera's aim point it looks, per metre of distance. The main view looks a little
   * low (parts in the upper picture, clear of the controls); the corner window a little high (clear of its bar).
   */
  update(c: CameraState, ctx: CameraContext, lift = LIFT) {
    const camera = ctx.camera
    camera.up.copy(Y)
    if (c.mode !== this.sightMode) {
      this.sight = 0
      this.sightMode = c.mode
    }
    if (c.mode !== 'trackside') {
      this.trackside.ready = false
      this.lens(camera, LENS.fov, c.mode === 'driver' ? DRIVER_NEAR : LENS.near)
    }
    if (c.mode !== 'orbit') this.orbitFollow.ready = false
    switch (c.mode) {
      case 'trackside': {
        this.chase.ready = false
        const wp = ctx.world
        tracksideStep(this.trackside, wp, wp.vx, wp.vy, wp.ground, wp.road)
        const t = this.trackside
        worldToScene(t.x, t.y, t.z, wp, ctx.heading, wp.originZ, this.point)
        camera.position.set(this.point.x, this.point.y, this.point.z)
        this.aboveGround(ctx, 1)
        const distance = camera.position.distanceTo(AIM)
        const fov = (2 * Math.atan(TRACKSIDE_FOV.size / 2 / Math.max(1, distance)) * 180) / Math.PI
        this.lens(camera, Math.min(TRACKSIDE_FOV.max, Math.max(TRACKSIDE_FOV.min, fov)))
        camera.lookAt(AIM)
        return
      }
      case 'chase': {
        const s = chaseStep(this.chase, ctx.heading, ctx.speed, ctx.dt)
        sceneDirection(s.heading, ctx.heading, dir)
        camera.position.set(-dir.x * s.distance, s.height, -dir.z * s.distance)
        this.aboveGround(ctx, 0.5)
        camera.lookAt(AIM)
        return
      }
      case 'bonnet': {
        this.chase.ready = false
        camera.position.copy(BONNET.eye).applyMatrix4(ctx.body)
        camera.lookAt(v.copy(BONNET.target).applyMatrix4(ctx.body))
        return
      }
      case 'driver': {
        this.chase.ready = false
        driverEyes(c.yaw, c.pitch, camera.position, v)
        camera.position.applyMatrix4(ctx.body)
        camera.lookAt(v.applyMatrix4(ctx.body))
        return
      }
      case 'orbit': {
        this.chase.ready = false
        // Yaw 0 is straight behind the car (−Z), positive round to its left (+X); the lagging heading turns it back
        // by however far the car has turned ahead of it.
        const { pitch, distance } = c
        const f = chaseStep(this.orbitFollow, ctx.heading, ctx.speed, ctx.dt)
        sceneDirection(f.heading, ctx.heading, dir)
        const yaw = c.yaw - Math.atan2(dir.x, dir.z)
        camera.position.set(
          AIM.x + distance * Math.cos(pitch) * Math.sin(yaw),
          AIM.y + distance * Math.sin(pitch),
          AIM.z - distance * Math.cos(pitch) * Math.cos(yaw),
        )
        this.aboveGround(ctx, 0.3)
        camera.lookAt(AIM)
        return
      }
      default: {
        this.chase.ready = false
        const aim = this.aims[c.mode]
        // The mouse turns the view a little round the aim point: yaw about up, pitch about the camera's right.
        v.copy(aim.from)
        q.setFromAxisAngle(Y, c.yaw)
        v.applyQuaternion(q)
        right.crossVectors(Y, v).normalize()
        q.setFromAxisAngle(right, -c.pitch)
        v.applyQuaternion(q).multiplyScalar(aim.distance * (c.distance > 0 ? c.distance : 1))
        camera.position.copy(aim.centre).add(v).applyMatrix4(ctx.body)
        this.aboveGround(ctx, 0.06)
        this.clearView(ctx, aim)
        // Aimed a little below the parts, so they sit in the upper part of the picture, clear of the controls.
        w.copy(aim.centre)
        w.y -= lift * v.length()
        camera.lookAt(w.applyMatrix4(ctx.body))
      }
    }
  }

  /** Sets a perspective camera's field of view when it changes. */
  private lens(camera: Camera, fov: number, near = LENS.near) {
    if (!(camera instanceof PerspectiveCamera) || (Math.abs(camera.fov - fov) < 0.05 && camera.near === near)) return
    camera.fov = fov
    camera.near = near
    camera.updateProjectionMatrix()
  }

  /**
   * Lifts a system camera over ground that stands between it and the parts it frames: rock beside the car hides a
   * camera low at the sills (world revamp phase 11, *provisional*). The ground is looked at along the lines from the
   * framed parts' middle and their two ends (in the scene) to the camera, from a fifth of the way out; the camera rises
   * at once by what clears them all, and settles back slowly once it is clear. Allocates nothing.
   */
  private clearView(ctx: CameraContext, aim: Aim) {
    const p = ctx.camera.position
    let need = 0
    for (let e = -1; e <= 1; e++) {
      const a = w.copy(aim.centre)
      a.z += e * aim.reach
      a.applyMatrix4(ctx.body)
      for (let k = 0; k < SIGHT.samples; k++) {
        const t = SIGHT.from + ((1 - SIGHT.from) * k) / (SIGHT.samples - 1)
        const h = ctx.groundAt(a.x + (p.x - a.x) * t, a.z + (p.z - a.z) * t)
        if (Number.isFinite(h)) need = Math.max(need, (h + SIGHT.clear - (a.y + (p.y - a.y) * t)) / t)
      }
    }
    need = Math.min(need, SIGHT.most)
    this.sight = need >= this.sight ? need : Math.max(need, this.sight - SIGHT.settle * ctx.dt)
    p.y += this.sight
  }

  /** Keeps a driving camera `clearance` m above the ground under it. */
  private aboveGround(ctx: CameraContext, clearance: number) {
    const p = ctx.camera.position
    const h = ctx.groundAt(p.x, p.z)
    if (Number.isFinite(h) && p.y < h + clearance) p.y = h + clearance
  }
}

/**
 * Parts the solid body hides from the cameras outside it (performance, TEST_DRIVE 8.4): the engine, gearbox, clutch
 * and the rest under the bonnet are a third of the car's meshes and a third of the frame's draw calls, and none of
 * them shows from the chase or trackside cameras (checked pixel for pixel: leaving them out saves about 2 ms a frame
 * of 6.7 on a desktop GPU). The bonnet camera keeps them, as its near plane cuts into the bonnet's back edge just
 * under the picture; the orbit camera (which can look under the car) and the system cameras draw them too.
 */
const INSIDE = ['EngineBay_Assembly', 'AC_Assembly']
/** What of those does show: the bonnet itself, what the grille and the wheel arches show, the box behind the dash. */
const SEEN = new Set(['Hood', 'Bay_Radiator', 'Bay_CoolingFans', 'Trans_DriveShafts', 'AC_Condenser', 'AC_HVACBox'])
/**
 * Parts elsewhere that no outside camera sees either (2026-12-16, pixel for pixel at five places in the chase and
 * trackside cameras, phone performance): the pedal box, steering column, wiper motor, and the pump and filter inside
 * and under the fuel tank. 21 meshes and their shadows.
 */
const ENCLOSED = ['Brake_PedalBox', 'Steer_Column', 'Wiper_MotorUnit', 'Fuel_PumpModule', 'Fuel_Filter']
const OUTSIDE = new Set<CameraState['mode']>(['chase', 'trackside'])
/**
 * What the driver cannot see from the seat besides what is under the bonnet (phase 9): the wheels, brakes and suspension
 * under the wings and floor, the steering below the column, fuel, exhaust, the body's underside, the lamps and bumpers
 * at either end. The pedals, the column
 * and the handbrake lever stay, as the cabin shows them. Only hidden from the driver's seat: the outside cameras see them.
 */
const UNSEEN = ['FL_SteerPivot', 'FR_SteerPivot', 'RL_Wheel', 'RR_Wheel', 'Suspension_Assembly', 'ABS_Module', 'ABS_Sensors',
  'Brake_Lines', 'Brake_MasterCylinder', 'Rear_Drums', 'Steer_IntermediateShaft', 'Steer_Rack', 'Steer_TieRods', 'Fuel_Assembly',
  'Exhaust_System', 'Body_Underbody', 'Body_Undertray', 'Body_FrontCrash', 'Body_ArchLiners', 'Body_FrontWheelhouses',
  'Wiper_Linkage', 'Wiper_MotorUnit', 'Headlights', 'Panel_FrontBumper', 'Body_FrontEnd', 'Tail_Lights', 'Panel_RearBumper',
  // and what the outside cameras see of the bay (SEEN), which the dashboard and the bonnet hide from the seat
  'Bay_Radiator', 'Bay_CoolingFans', 'Trans_DriveShafts', 'AC_Condenser', 'AC_HVACBox']

/**
 * What a camera can leave out: everything above (`all`), what the driver cannot see (`driver`: what is under the shut
 * bonnet, and UNSEEN), or nothing.
 */
export type Hidden = 'all' | 'driver' | 'none'
export const hidesInside = (mode: CameraState['mode'], xray: boolean): Hidden =>
  xray ? 'none' : OUTSIDE.has(mode) ? 'all' : mode === 'driver' ? 'driver' : 'none'

/** Whether a camera sees the car from outside as a solid thing, so the cheap copy (carProxy.ts) can stand in for it. */
export const isOutside = (mode: CameraState['mode'], xray: boolean) => !xray && (OUTSIDE.has(mode) || mode === 'orbit')

/** Shows or hides the parts under the bonnet, putting back each one's own visibility when shown again. */
export class InsideParts {
  private readonly parts: Object3D[]
  /** What each state leaves out (made once: the corner window switches state twice a frame). */
  private readonly sets: Record<Hidden, Set<Object3D>>
  /** The visibility of each hidden part before it was hidden. */
  private readonly was = new Map<Object3D, boolean>()
  private state: Hidden = 'none'

  constructor(root: Object3D) {
    this.parts = INSIDE.flatMap((name) => root.getObjectByName(name)?.children ?? []).filter((o) => !SEEN.has(o.name))
    const bay = this.parts.slice()
    for (const name of ENCLOSED) {
      const part = root.getObjectByName(name)
      if (part) this.parts.push(part)
    }
    const unseen = UNSEEN.map((name) => root.getObjectByName(name)).filter((o): o is Object3D => !!o)
    this.sets = { all: new Set(this.parts), driver: new Set(bay.concat(unseen)), none: new Set() }
  }

  /** Whether an object is one of these parts or inside one. */
  has(object: Object3D) {
    for (let o: Object3D | null = object; o; o = o.parent) if (this.parts.includes(o)) return true
    return false
  }

  set(hide: Hidden | boolean) {
    const state: Hidden = hide === true ? 'all' : hide === false ? 'none' : hide
    if (state === this.state) return
    this.state = state
    const off = this.sets[state]
    for (const [o, visible] of this.was) {
      if (off.has(o)) continue
      o.visible = visible
      this.was.delete(o)
    }
    for (const o of off) {
      if (this.was.has(o)) continue
      this.was.set(o, o.visible)
      o.visible = false
    }
  }
}

/** Sets the lens the world needs (wider, and a near plane far enough out for depth precision at 2.5 km). */
export function setLens(camera: Camera) {
  if (!(camera instanceof PerspectiveCamera)) return
  camera.fov = LENS.fov
  camera.near = LENS.near
  camera.updateProjectionMatrix()
}
