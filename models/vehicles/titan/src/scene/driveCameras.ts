import { Object3D, PerspectiveCamera, Quaternion, Vector3, type Camera } from 'three'
import type { TruckPoser } from './truckPose.ts'
import type { CameraState } from '../sim/driveStore.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'

/**
 * The test drive's cameras (TRUCK.md phase 9 step 5). The truck is drawn at the scene's origin facing +Z (the car's World
 * turns the island under it), so each camera is placed round the truck in its own axes:
 *
 * - **chase:** further back and higher than the car's (15 m behind, 5 m up), swinging behind the truck a moment after it turns;
 * - **cab:** the driver's eyes, moving with the cab on its mounts; dragging looks round;
 * - **orbit:** round the truck, dragged;
 * - **axle 1 to 4:** each axle from the left side, level with it, following its heave;
 * - **under:** low beside the gap between axles 2 and 3, looking up at the transfer case and propshafts (casings see-through,
 *   the locks that are in lit);
 * - **gearbox:** close to the gearbox from above and behind, clear of the tyres, its case see-through; **engine**, **steering**, **brakes**: the car's
 *   system cameras where the truck has them.
 *
 * Every camera stays above the ground. Plain three.js; allocates nothing per frame.
 *
 * The truck's own copy of the car's test drive pattern (shared at the join, TRUCK.md phase 5 and section 8).
 */

const v = new Vector3()
const target = new Vector3()
const offset = new Vector3()
const up = new Vector3(0, 1, 0)
const XAXIS = new Vector3(1, 0, 0)
const q = new Quaternion()
const q2 = new Quaternion()
const YAW_LAG = 0.7

/** Kept between frames: the chase camera's lag behind the truck's heading, and the last heading. */
export const chaseLag = { yaw: 0, heading: NaN, smooth: new Vector3(), fresh: true }

export interface CameraInputs {
  camera: Camera
  root: Object3D
  pose: Object3D
  poser: TruckPoser
  state: CameraState
  /** The truck's place (build axes, compass heading): where the world is drawn round. */
  place: { x: number; y: number; z: number; heading: number }
  ground: Ground | null
  dt: number
}

const FOV: Record<string, number> = { cab: 68, gearbox: 55, engine: 50, under: 60 }

export function placeCamera(i: CameraInputs) {
  const { camera, root, poser, state, place, dt } = i
  const lens = camera as PerspectiveCamera
  const mode = state.mode
  const fov = FOV[mode] ?? 50
  const near = mode === 'cab' || mode === 'gearbox' || mode === 'brakes' ? 0.05 : 0.2
  if (lens.isPerspectiveCamera && (lens.fov !== fov || lens.near !== near)) {
    lens.fov = fov
    lens.near = near
    lens.updateProjectionMatrix()
  }
  // The chase's lag: the truck turned by the heading's change; the camera follows over YAW_LAG s.
  if (Number.isFinite(chaseLag.heading)) {
    let d = place.heading - chaseLag.heading
    d = Math.atan2(Math.sin(d), Math.cos(d))
    // A jump (a reset, a new place) is not swung through.
    chaseLag.yaw = Math.abs(d) > 0.5 ? 0 : chaseLag.yaw - d
  }
  chaseLag.heading = place.heading
  chaseLag.yaw *= Math.exp(-dt / YAW_LAG)
  const zoom = state.zoom
  const at = (p: Vector3) => root.localToWorld(p)
  switch (mode) {
    case 'chase': {
      target.set(0, 2.4, 1.0)
      offset.set(0, 5.2 * zoom, -15 * zoom).applyAxisAngle(up, chaseLag.yaw + state.yaw)
      offset.y += state.pitch * 10 * zoom
      lookFrom(camera, target, offset, i)
      break
    }
    case 'orbit': {
      target.set(0, 1.6, 0)
      const pitch = Math.max(-0.1, Math.min(1.4, 0.35 + state.pitch))
      offset.set(0, 0, -16 * zoom).applyAxisAngle(XAXIS, -pitch).applyAxisAngle(up, 0.7 + state.yaw)
      lookFrom(camera, target, offset, i)
      break
    }
    case 'cab': {
      const cab = poser.cabNode
      // The eye moves with the cab on its mounts.
      camera.position.copy(poser.eyeInCab)
      if (cab) {
        cab.localToWorld(camera.position)
        cab.getWorldQuaternion(q)
      } else {
        root.localToWorld(camera.position)
        i.pose.getWorldQuaternion(q)
      }
      // Looking forward (+Z): the camera looks down its −Z.
      q.multiply(q2.setFromAxisAngle(up, Math.PI + state.yaw))
      q.multiply(q2.setFromAxisAngle(XAXIS, -0.12 + state.pitch))
      camera.quaternion.copy(q)
      break
    }
    case 'axle1':
    case 'axle2':
    case 'axle3':
    case 'axle4': {
      const a = Number(mode[4]) - 1
      const n = root.getObjectByName(`Axle_${a + 1}`)
      if (n) n.getWorldPosition(target)
      else at(target.copy(poser.axleAt[a]))
      offset.set(5.2 * zoom, 0.25 + state.pitch * 4, 0).applyAxisAngle(up, state.yaw)
      lookFrom(camera, target, offset, i)
      break
    }
    case 'under': {
      target.set(0, 0.8, -0.1)
      offset.set(3.0 * zoom, -0.5, 0).applyAxisAngle(up, state.yaw)
      offset.y += state.pitch * 3
      lookFrom(camera, target, offset, i)
      break
    }
    case 'gearbox': {
      at(target.copy(poser.gearbox))
      offset.set(1.05 * zoom, 0.4, -0.95 * zoom).applyAxisAngle(up, state.yaw)
      offset.y += state.pitch * 2
      lookFrom(camera, target, offset, i)
      break
    }
    case 'engine': {
      at(target.copy(poser.engine))
      offset.set(1.6 * zoom, 0.95, 1.1 * zoom).applyAxisAngle(up, state.yaw)
      offset.y += state.pitch * 3
      lookFrom(camera, target, offset, i)
      break
    }
    case 'steering': {
      target.set(0, 0.75, 2.3)
      offset.set(2.8 * zoom, 0.1, 3.4 * zoom).applyAxisAngle(up, state.yaw)
      offset.y += state.pitch * 3
      lookFrom(camera, target, offset, i)
      break
    }
    case 'brakes': {
      const w = root.getObjectByName('Wheel_1L')
      if (w) w.getWorldPosition(target)
      offset.set(1.7 * zoom, 0.35, 1.2 * zoom).applyAxisAngle(up, state.yaw)
      offset.y += state.pitch * 2
      lookFrom(camera, target, offset, i)
      break
    }
  }
  camera.updateMatrixWorld()
}

/** The camera at `target + offset`, kept above the ground, looking at the target. */
function lookFrom(camera: Camera, at: Vector3, off: Vector3, i: CameraInputs) {
  camera.position.copy(at).add(off)
  const floor = groundY(camera.position.x, camera.position.z, i)
  if (camera.position.y < floor + 0.25) camera.position.y = floor + 0.25
  camera.up.set(0, 1, 0)
  camera.lookAt(at)
}

const turn = new Quaternion()
const local = new Vector3()

/** The ground's height (scene y) under a scene point: the island is turned by the heading and moved by the place. */
export function groundY(sx: number, sz: number, i: Pick<CameraInputs, 'place' | 'ground'>) {
  const { place, ground } = i
  if (!ground) return -Infinity
  turn.setFromAxisAngle(up, place.heading - Math.PI).invert()
  local.set(sx, 0, sz).applyQuaternion(turn)
  // glTF (x, y, z) = build (x, z, −y).
  const bx = local.x + place.x, by = -(local.z - place.y)
  const h = ground.height(bx, by)
  return Number.isFinite(h) ? h - place.z : -Infinity
}
