import { Box3, Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3, type Camera } from 'three'
import { chaseStep, newChase, sceneDirection } from '../sim/testDriveLogic.ts'
import { type CameraState, type SystemCamera } from '../sim/testDriveStore.ts'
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
 * - **Orbit:** round the moving car with the mouse or a finger (drag to turn, wheel or pinch to zoom).
 * - **System cameras:** fixed to the body, each framing one system's parts (the bench views' own `LOOKS` where one
 *   exists, so they follow the model), with the body see-through; the mouse nudges them round their aim point.
 */

export const LENS = { fov: 55, near: 0.3 }
/** Where the driving cameras look: the middle of the car, a little ahead (car frame, glTF axes). */
const AIM = new Vector3(0, 0.9, 1.5)
/** How far below a system camera's aim point it looks, per metre of its distance. */
const LIFT = 0.12
/**
 * Bonnet camera: just ahead of the windscreen's foot (z 0.89), 0.14 m over the bonnet's back edge (y 0.92), looking
 * 10° down: the bonnet's front edge (z 1.92, y 0.74, 18.5° down from the eye) crosses the picture 8.5° below its
 * middle, about 70 % of the way down and above the on-screen controls, with the horizon a fifth of the way up.
 */
const BONNET_PITCH = (10 * Math.PI) / 180
const BONNET = { eye: new Vector3(0, 1.06, 0.95), target: new Vector3(0, 1.06 - 13.05 * Math.tan(BONNET_PITCH), 14) }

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

interface Aim { centre: Vector3; from: Vector3; distance: number }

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
    out[id] = { centre: box.getCenter(new Vector3()), from: new Vector3(...f.from).normalize(), distance: Math.max(0.6, distance) }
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
}

/** Moves the camera for the current mode. Allocates nothing. */
export class TestDriveCameras {
  private readonly chase = newChase()
  private readonly aims: Record<SystemCamera, Aim>

  constructor(root: Object3D) {
    this.aims = systemAims(root)
  }

  /** The chase camera starts again behind the car (after a jump). */
  snap() {
    this.chase.ready = false
  }

  update(c: CameraState, ctx: CameraContext) {
    const camera = ctx.camera
    camera.up.copy(Y)
    switch (c.mode) {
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
      case 'orbit': {
        this.chase.ready = false
        // Yaw 0 is straight behind the car (−Z), positive round to its left (+X).
        const { yaw, pitch, distance } = c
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
        // Aimed a little below the parts, so they sit in the upper part of the picture, clear of the controls.
        w.copy(aim.centre)
        w.y -= LIFT * v.length()
        camera.lookAt(w.applyMatrix4(ctx.body))
      }
    }
  }

  /** Keeps a driving camera `clearance` m above the ground under it. */
  private aboveGround(ctx: CameraContext, clearance: number) {
    const p = ctx.camera.position
    const h = ctx.groundAt(p.x, p.z)
    if (Number.isFinite(h) && p.y < h + clearance) p.y = h + clearance
  }
}

/** Sets the lens the world needs (wider, and a near plane far enough out for depth precision at 2.5 km). */
export function setLens(camera: Camera) {
  if (!(camera instanceof PerspectiveCamera)) return
  camera.fov = LENS.fov
  camera.near = LENS.near
  camera.updateProjectionMatrix()
}
