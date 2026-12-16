import { BufferAttribute, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three'
import {
  barAngle, CORNERS, cornerPose, newCornerPose, type Bar, type CornerId, type CornerPose, type Rigid, type StrutCorner, type SuspRigData, type V3,
} from '../../sim/suspension.ts'
import type { Corner, SteeringGeometry, SteeringState } from '../../sim/steering.ts'

/**
 * The suspension's moving parts (pulled out of SuspRig so the Suspension view and the test drive share it). For
 * each corner's pose (`cornerPose`): the knuckle, strut body, hub and brake ride on the wheel; the control arm and
 * trailing arm swing about their bushes; springs and dampers shorten and lengthen between their seats and top
 * mounts; drive shafts and tie rods swing to follow; the anti-roll bar and twist beam twist. See
 * docs/SUSPENSION_RIG.md.
 *
 * Everything is worked in the model root's own frame (rest matrices are taken relative to the root, so whatever
 * pose the model is given in the scene does not matter). `pose` moves the parts on top of their current transforms,
 * so call `reset` first each frame; given the steering, the knuckles' and drive shafts' steered transforms are
 * carried up and down too, and the swinging rods aim at the steered points. `pose` and `poseTravel` allocate
 * nothing (the test drive calls them every frame).
 */

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** Parent's matrix at rest relative to the root, and its inverse, so a move in the root's frame can be set locally. */
  parentWorld: Matrix4
  parentInverse: Matrix4
}

interface Twisting {
  bar: Bar
  meshes: { mesh: Mesh; rest: Float32Array; world: Matrix4; inverse: Matrix4 }[]
}

const m = new Matrix4()
const n = new Matrix4()
const local = new Matrix4()
const world = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const scratch = {
  move: new Matrix4(), a: new Matrix4(), b: new Matrix4(), carried: new Matrix4(), from: new Vector3(), to: new Vector3(), pivot: new Vector3(),
  turn: new Quaternion(), p0: new Vector3(), p1: new Vector3(), p2: new Vector3(), p3: new Vector3(), axis: new Vector3(),
}
const set = (out: Vector3, p: V3) => out.set(p[0], p[1], p[2])
/** `suspension.apply` into `out` (which may be `p`). */
const applyInto = (r: Rigid, p: Vector3, out: Vector3) => out.copy(p).sub(r.from).applyQuaternion(r.rotation).add(r.to)
/** `steering.aboutKingpin` into `out`: a knuckle point turned by `angle` about the kingpin. */
function aboutKingpinInto(corner: Corner, point: V3, angle: number, out: Vector3) {
  const k = corner.kingpinPoint
  const axis = set(scratch.axis, corner.kingpinAxis)
  return out.set(point[0] - k[0], point[1] - k[1], point[2] - k[2]).applyAxisAngle(axis, angle).add(set(scratch.pivot, k))
}

/** A rotation by q about `pivot`, as a matrix (moved to `to`). */
function turnAbout(pivot: Vector3, rotation: Quaternion, to = pivot, out = new Matrix4()) {
  return out.makeTranslation(to.x, to.y, to.z)
    .multiply(scratch.a.makeRotationFromQuaternion(rotation))
    .multiply(scratch.b.makeTranslation(-pivot.x, -pivot.y, -pivot.z))
}
const rigidMatrix = (r: Rigid, out: Matrix4) => turnAbout(r.from, r.rotation, r.to, out)
const aim = (from: Vector3, to: Vector3, out = new Quaternion()) =>
  out.setFromUnitVectors(scratch.from.copy(from).normalize(), scratch.to.copy(to).normalize())

/** The steering a pose should follow: geometry and the knuckles' angles. */
export interface SteeringInput {
  geometry: SteeringGeometry
  state: SteeringState
}

export class SuspensionPoser {
  readonly data: SuspRigData
  readonly rests = new Map<string, Rest>()
  readonly arb: Twisting
  readonly beam: Twisting
  /** Pickable: what a hand would grab to push a wheel up. */
  readonly grabbable: { id: CornerId; objects: Object3D[] }[]
  /** The corners' poses `poseTravel` fills. */
  readonly poses = Object.fromEntries(CORNERS.map((id) => [id, newCornerPose()])) as Record<CornerId, CornerPose>

  /** Null when the model has no suspension rig data. */
  static create(root: Object3D) {
    const json = root.getObjectByName('Suspension_Assembly')?.userData.suspRig as string | undefined
    return json ? new SuspensionPoser(root, JSON.parse(json) as SuspRigData) : null
  }

  private constructor(root: Object3D, data: SuspRigData) {
    this.data = data
    root.updateMatrixWorld(true)
    const rootInverse = root.matrixWorld.clone().invert()
    const rest = (name: string) => {
      const object = root.getObjectByName(name)
      if (!object || this.rests.has(name)) return
      const parentWorld = object.parent ? rootInverse.clone().multiply(object.parent.matrixWorld) : new Matrix4()
      this.rests.set(name, {
        object,
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
        parentWorld,
        parentInverse: parentWorld.clone().invert(),
      })
    }
    for (const id of CORNERS) {
      const c = data.corners[id]
      const names = [...c.carried, c.spring.node]
      if (c.type === 'strut') names.push(c.arm, c.rod.node, c.shaft.node, c.tieRod.node)
      else names.push(c.shock.body, c.shock.rod)
      names.forEach(rest)
    }
    const twisting = (bar: Bar): Twisting => {
      const meshes: Twisting['meshes'] = []
      root.getObjectByName(bar.node)?.traverse((object) => {
        if (!(object instanceof Mesh)) return
        object.geometry = object.geometry.clone() // never bend the cached model
        const positions = object.geometry.getAttribute('position') as BufferAttribute
        const world = rootInverse.clone().multiply(object.matrixWorld)
        meshes.push({ mesh: object, rest: Float32Array.from(positions.array as ArrayLike<number>), world, inverse: world.clone().invert() })
      })
      return { bar, meshes }
    }
    this.arb = twisting(data.antiRollBar)
    this.beam = twisting(data.twistBeam)
    this.grabbable = CORNERS.map((id) => ({ id, objects: data.corners[id].carried.map((name) => root.getObjectByName(name)).filter((o): o is Object3D => !!o) }))
  }

  /** Every part back at its rest transform (the bars stay as they are: `restore` straightens them). */
  reset() {
    for (const r of this.rests.values()) {
      r.object.position.copy(r.position)
      r.object.quaternion.copy(r.quaternion)
      r.object.scale.copy(r.scale)
    }
  }

  /** Back at rest, bars straight, and handed back to the explorer's explode animation. */
  restore() {
    this.reset()
    for (const r of this.rests.values()) r.object.userData.rigged = false
    for (const twist of [this.arb, this.beam]) {
      for (const { mesh, rest } of twist.meshes) {
        const positions = mesh.geometry.getAttribute('position') as BufferAttribute
        ;(positions.array as Float32Array).set(rest)
        positions.needsUpdate = true
      }
    }
  }

  /** The explode animation leaves these alone while a view moves them. */
  setRigged() {
    for (const r of this.rests.values()) r.object.userData.rigged = true
  }

  /** Moves a part by `move` (in the root's frame), on top of where it is now. */
  private setWorld(name: string, move: Matrix4) {
    const r = this.rests.get(name)
    if (!r) return
    const o = r.object
    local.compose(o.position, o.quaternion, o.scale)
    n.multiplyMatrices(r.parentInverse, m.multiplyMatrices(move, world.multiplyMatrices(r.parentWorld, local)))
    n.decompose(o.position, o.quaternion, o.scale)
  }

  /** Where a part's origin is now, in the root's frame. */
  private origin(name: string, out: Vector3) {
    const r = this.rests.get(name)
    if (!r) return null
    return out.copy(r.object.position).applyMatrix4(r.parentWorld)
  }

  /**
   * Poses every part with each corner's wheel `travel[i]` metres up (FL, FR, RL, RR; clamped to the stops), through
   * `cornerPose` into `poses`; allocates nothing.
   */
  poseTravel(travel: ArrayLike<number>, steering?: SteeringInput) {
    const { bump, rebound } = this.data.travel
    for (let i = 0; i < 4; i++) {
      const id = CORNERS[i]
      cornerPose(this.data.corners[id], Math.max(-rebound, Math.min(bump, travel[i])), this.poses[id])
    }
    return this.pose(this.poses, steering)
  }

  /**
   * Poses every part for the corners' poses; returns the anti-roll bar's end angles. With `steering`, the drive
   * shafts and tie rods aim at their steered hub and steering arm points (the steering poser ran first).
   */
  pose(poses: Record<CornerId, CornerPose>, steering?: SteeringInput) {
    const data = this.data
    const move = scratch.move
    const { p0, p1, p2, p3 } = scratch
    let arbL = 0
    let arbR = 0
    for (const id of CORNERS) {
      const c = data.corners[id]
      const pose = poses[id]
      const carried = rigidMatrix(pose.carried, scratch.carried)
      for (const name of c.carried) this.setWorld(name, carried)
      // Spring: from its fixed top to its seat, which rides on the wheel's side: turned to follow, and squashed.
      const top = set(p0, c.spring.top)
      const seat0 = set(p1, c.spring.seat)
      const seat = applyInto(pose.carried, seat0, p2).sub(top)
      seat0.sub(top)
      move.makeTranslation(top.x, top.y, top.z)
        .multiply(scratch.a.makeRotationFromQuaternion(aim(seat0, seat, scratch.turn)))
        .multiply(scratch.b.makeScale(1, seat.length() / seat0.length(), 1))
        .multiply(scratch.a.makeTranslation(-top.x, -top.y, -top.z))
      this.setWorld(c.spring.node, move)
      if (c.type === 'strut') {
        this.setWorld(c.arm, turnAbout(set(p0, c.armPoint), pose.armRotation, undefined, move))
        // The piston rod hangs from the top mount and keeps pointing down the strut body.
        const rodTop = set(p0, c.rod.top)
        const end = set(p1, c.rod.end)
        const moved = applyInto(pose.carried, end, p2).sub(rodTop)
        this.setWorld(c.rod.node, turnAbout(rodTop, aim(end.sub(rodTop), moved, scratch.turn), undefined, move))
        // Drive shaft and tie rod swing about their inner joints to follow the hub and the steering arm.
        const corner = steering ? (id === 'FL' ? steering.geometry.left : steering.geometry.right) : null
        const knuckle = steering ? (id === 'FL' ? steering.state.left : steering.state.right) : 0
        for (let k = 0; k < 2; k++) {
          const name = k === 0 ? c.shaft.node : c.tieRod.node
          const rest = k === 0 ? c.shaft.hub : c.tieRod.outer
          const inner = this.origin(name, p3)
          if (!inner) continue
          const point = corner ? aboutKingpinInto(corner, rest, knuckle, p0) : set(p0, rest)
          const after = applyInto(pose.carried, point, p1).sub(inner)
          this.setWorld(name, turnAbout(inner, aim(point.sub(inner), after, scratch.turn), undefined, move))
        }
        const angle = barAngle(data.antiRollBar, c as StrutCorner, pose)
        if (id === 'FL') arbL = angle
        else arbR = angle
      } else {
        // The shock's body hangs from the eye on the arm and points at its top mount; the rod turns with it.
        const eye0 = set(p0, c.shock.eye)
        const eye = applyInto(pose.carried, eye0, p1)
        const shockTop = set(p2, c.shock.top)
        const turn = aim(p3.copy(shockTop).sub(eye0), scratch.to.copy(shockTop).sub(eye), scratch.turn)
        this.setWorld(c.shock.body, turnAbout(eye0, turn, eye, move))
        this.setWorld(c.shock.rod, turnAbout(shockTop, turn, undefined, move))
      }
    }
    twist(this.arb, arbL, arbR)
    twist(this.beam, poses.RL.armAngle, poses.RR.armAngle)
    this.angles.arbL = arbL
    this.angles.arbR = arbR
    return this.angles
  }

  /** What `pose` returns (one object, reused). */
  private readonly angles = { arbL: 0, arbR: 0 }
}

/** Turns each vertex of a bar about its axis by the twist at that point along the bar. */
const twistAxis = new Vector3()
const twistPoint = new Vector3()
function twist({ bar, meshes }: Twisting, left: number, right: number) {
  const axis = set(twistAxis, bar.axis).normalize()
  const point = set(twistPoint, bar.point)
  for (const { mesh, rest, world, inverse } of meshes) {
    const positions = mesh.geometry.getAttribute('position') as BufferAttribute
    const array = positions.array as Float32Array
    for (let i = 0; i < rest.length; i += 3) {
      p.set(rest[i], rest[i + 1], rest[i + 2]).applyMatrix4(world)
      q.setFromAxisAngle(axis, twistAt(bar, p.x, left, right))
      p.sub(point).applyQuaternion(q).add(point).applyMatrix4(inverse)
      array[i] = p.x
      array[i + 1] = p.y
      array[i + 2] = p.z
    }
    positions.needsUpdate = true
    mesh.geometry.computeBoundingSphere()
  }
}

/** How far a point on a twisting bar turns (as suspension.ts `twistAt`, inlined to keep the import list short). */
function twistAt(bar: Bar, x: number, left: number, right: number) {
  if (x >= bar.straight) return left
  if (x <= -bar.straight) return right
  return right + ((x + bar.straight) / (2 * bar.straight)) * (left - right)
}
