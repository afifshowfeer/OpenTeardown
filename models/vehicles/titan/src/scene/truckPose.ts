import { Color, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3, type Material } from 'three'
import { AXLES, WHEELS } from '../sim/contracts.ts'
import type { Truck } from '../sim/truck.ts'
import { AXLE_Z, CHASSIS, VALVE_GEAR } from '../spec.ts'
import { SteeringLinkage } from '../sim/linkage.ts'
import { headAt, LAMP, newLevels, truckLevels, type LampKind } from '../sim/lamps.ts'
import { truckNight } from './truckNight.ts'
import { cabFacesOf } from './cabFaces.ts'
import { DIAL_IDS, dialShare, dialValue } from '../sim/dash.ts'
import { Lock } from '../sim/driveline.ts'
import { rodStroke, TOUCH_BAR } from '../sim/brakes.ts'
import { CYLINDERS, phaseOf, pinX, pinY, pistonPin, type Cylinder } from '../sim/crank.ts'
import { MAIN_GEARS } from '../sim/gearbox.ts'
import { camLift, valveLift } from '../sim/valves.ts'
import { PROP_SHAFT, Trains } from './trains.ts'

/**
 * Poses the Titan's model from the truck's state (TRUCK.md phase 9: drawn = felt). The rigs are the ones phase 8 put in the
 * model's glTF extras (TRUCK.md "Phase 8 notes"; blender/build.py `pose` is the reference for how they move together):
 *
 * - axles in heave and roll, knuckles steered, wheels spun (chassis readouts); the bogie's beams pivot and their leaves bend
 *   from the rear axles' seats, the front springs bend with their seats (shape keys Bump and Rebound);
 * - links, dampers and the halves of each propshaft re-aimed between their end nodes each frame, the propshafts spun at
 *   their pinions' speed; the steering linkage solved from the road wheels (sim/linkage.ts), so every link meets its joints;
 * - the gear lever in its gate (shifter.ts), the range switch and splitter button, the pedals as the parts feel them, the
 *   two stalks, every switch on the dash, the spring brake valve, the steering wheel, the dial needles (sim/dash.ts), the seats on their air springs;
 * - every shaft and gear of the drive by its tooth counts (scene/trains.ts), collars and forks at their stations; the engine's
 *   pistons, rods and valve gear at the crank's angle (sim/crank.ts, sim/valves.ts), its fuel burning; the clutch's release;
 * - in the brakes, each chamber's rod, slack adjuster and cam, shoes and springs; in the steering box, the worm and the piston;
 * - the lamps lit (their own copies of the lamp materials, put back on close);
 * - the ballast at its setting; the cab moving a little on its mounts with the frame's acceleration (drawn only, *provisional*).
 *
 * Everything is set from the rest pose each frame, so nothing drifts. Plain three.js; allocates nothing per frame.
 */

const DEG = Math.PI / 180
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)

interface Rest { node: Object3D; position: Vector3; quaternion: Quaternion; scale: Vector3 }
interface Aim { node: Object3D; a: Object3D; c: Object3D; pa0: Vector3; pc0: Vector3; m0: Matrix4; spin: number; stretch: boolean; sense: number }
/** A part turned by one or two shafts of the drive: its angle about `axis` is the sum of their angles times its turns for each. */
interface Spinner { rest: Rest; axis: Vector3; shafts: number[]; turns: number[] }
interface EnginePart { rest: Rest; kind: string; cylinder: Cylinder; valve: 'exhaust' | 'intake'; axis: Vector3; turn: number; length: number; stretch: Matrix4 }
interface BrakePart { rest: Rest; kind: string; wheel: number; axis: Vector3; turn: number; length: number }
/** A part that slides `travel` when its control is fully worked. */
interface Travel { rest: Rest; axis: Vector3; travel: number }
interface Slide { rest: Rest; axis: Vector3; stations: Record<string, number>; at: number }

const KNUCKLES = ['Knuckle_1L', 'Knuckle_1R', 'Knuckle_2L', 'Knuckle_2R']

/** The slack adjusters' lever, from the cam's shaft to the chamber's rod, m; a shoe's swing out to the drum, rad; the steering
 *  sector's radius to its piston's rack, m (as blender/driveparts.py draws them). */
const SLACK_ARM = 0.115
const SHOE_SWING = 0.35 * DEG
const SECTOR_RADIUS = 0.046
/** The main box's collars and forks: every gear is a station of one of them, the other two stand in neutral. */
const MAIN_COLLARS = ['34', '12', 'LR'].flatMap((k) => [`CollarMain_${k}`, `ShiftFork_${k}`])

const NEEDLE = Object.fromEntries(DIAL_IDS.map((id) => [id, `Needle_${id}`])) as Record<(typeof DIAL_IDS)[number], string>
/** The rocker switches that work a lamp. */
const ROCKERS: [string, number][] = [['Switch_driving', LAMP.driving], ['Switch_roof', LAMP.roof], ['Switch_fog', LAMP.fog], ['Switch_rearFog', LAMP.rearFog],
  ['Switch_work', LAMP.work], ['Switch_hazard', LAMP.hazards], ['Switch_beacon', LAMP.beacon], ['Switch_cab', LAMP.cab]]
/** The air springs' height in the seats, m (blender/cabinside.py). */
const SEAT_AIR = 0.28

export class TruckPoser {
  private readonly rest = new Map<string, Rest>()
  private readonly aims: Aim[] = []
  private readonly spinners: Spinner[] = []
  private readonly engineParts: EnginePart[] = []
  private readonly brakeParts: BrakePart[] = []
  private readonly travels = new Map<string, Travel>()
  private readonly burns: { cylinder: Cylinder; mesh: Mesh; original: Material | Material[]; own: MeshStandardMaterial }[] = []
  /** Every shaft's angle. */
  readonly trains = new Trains()
  private readonly slides = new Map<string, Slide>()
  private readonly morphs = new Map<string, { mesh: Mesh; bump: number; rebound: number; travelBump: number; travelRebound: number }>()
  private readonly lamps: { mesh: Mesh; kind: LampKind; original: Material | Material[]; own: MeshStandardMaterial }[] = []
  /** The differentials' housings and the transfer case's collars, lit amber while their lock (or the front drive) is in. */
  private readonly lockLit: { mesh: Mesh; lock: number; original: Material | Material[]; own: MeshStandardMaterial }[] = []
  private readonly rootInv = new Matrix4()
  private readonly linkage = new SteeringLinkage()
  private readonly needlePivots = new Map<string, Vector3>()
  private readonly ballast: { node: Object3D; full: number } | null
  /** Seat X of each axle (the model's extras), m. */
  private readonly seatX: number[] = []
  /** The cab's drawn pitch and roll on its mounts and their rates; the frame's last velocity (truck axes). */
  private readonly cab = { pitch: 0, roll: 0, pitchRate: 0, rollRate: 0, vx: 0, vz: 0, fresh: true }
  /** Positions in root space of nodes the cameras use (the driver's eye, the gearbox, the engine, each axle's centre). */
  readonly eye = new Vector3()
  /** The driver's eyes in the cab's own axes (the cab camera rides with the cab). */
  readonly eyeInCab = new Vector3()
  readonly gearbox = new Vector3()
  readonly engine = new Vector3()
  readonly axleAt = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
  readonly cabNode: Object3D | null
  /** The faces drawn in the cab (cabFaces.ts), if the model has them. */
  private readonly faces: ReturnType<typeof cabFacesOf>
  /** The seats' place on their air springs, m, its rate, and the frame's last vertical speed. */
  private readonly seat = { at: 0, rate: 0, vy: 0, fresh: true }
  /** The steering wheel's axis, in its own axes. */
  private readonly column: Vector3

  // Scratch.
  private readonly q = new Quaternion()
  private readonly q2 = new Quaternion()
  private readonly v = new Vector3()
  private readonly v2 = new Vector3()
  private readonly v3 = new Vector3()
  private readonly m = new Matrix4()
  private readonly m2 = new Matrix4()
  private readonly m3 = new Matrix4()

  private readonly root: Object3D

  constructor(root: Object3D) {
    this.root = root
    // From every part's own place (the viewer's `home`): one picked just before still stands out of its assembly, and would stay there.
    root.traverse((o) => { if (o.userData.home) o.position.copy(o.userData.home as Vector3) })
    root.updateMatrixWorld(true)
    this.rootInv.copy(root.matrixWorld).invert()
    const extras = (o: Object3D) => o.userData as Record<string, unknown>
    // Every node with a rig, and every one the aims and cameras need, keeps its rest.
    root.traverse((o) => {
      const e = extras(o)
      if (e.rig || /^(Axle_|Knuckle_|Wheel_|Beam_|Prop_|Cab$|Ballast$|GearLever$)/.test(o.name)) this.keep(o)
    })
    this.column = axisOf(extras(this.node('SteeringWheel') ?? root).axis)
    for (let a = 0; a < AXLES; a++) this.seatX[a] = Number(extras(this.node(`Axle_${a + 1}`) ?? root).seatX ?? 0.5)
    // Links and dampers: each from its first end, aimed at its second.
    root.traverse((o) => {
      const e = extras(o)
      if ((e.rig === 'link' || e.rig === 'damper') && Array.isArray(e.ends)) this.addAim(o, String(e.ends[0]), String(e.ends[1]), -1)
      if (e.rig === 'prop' && Array.isArray(e.ends)) {
        const k = Number(o.name.slice(5)) - 1
        const front = this.node(`${o.name}_Front`), rear = this.node(`${o.name}_Rear`)
        if (front) this.addAim(front, String(e.ends[0]), String(e.ends[1]), k)
        if (rear) this.addAim(rear, String(e.ends[1]), String(e.ends[0]), k)
      }
    })
    // Parts the shafts turn, sliding collars, and the engine's, clutch's and brakes' own rigs.
    root.traverse((o) => {
      const e = extras(o)
      const axis = axisOf(e.axis)
      if (e.rig === 'spin' && Array.isArray(e.by)) {
        this.spinners.push({ rest: this.keep(o), axis, shafts: e.by.map((n) => this.trains.shaft(String(n))), turns: (e.turns as number[]).map(Number) })
      } else if (e.rig === 'slide' && e.stations) {
        this.slides.set(o.name, { rest: this.keep(o), axis, stations: e.stations as Record<string, number>, at: 0 })
      } else if (e.rig === 'slide' && e.travel) this.travels.set(o.name, { rest: this.keep(o), axis, travel: Number(e.travel) })
      else if (e.cylinder) {
        const cylinder = CYLINDERS[Number(e.cylinder) - 1]
        const part: EnginePart = { rest: this.keep(o), kind: String(e.rig), cylinder, valve: e.kind === 'intake' ? 'intake' : 'exhaust', axis,
          turn: Number(e.turn ?? 1), length: Number(e.length ?? 1), stretch: new Matrix4() }
        if (part.kind === 'burn') {
          const mesh = o as Mesh, base = [mesh.material].flat()[0] as MeshStandardMaterial
          const own = base.clone()
          this.burns.push({ cylinder, mesh, original: mesh.material, own })
          mesh.material = own
        } else this.engineParts.push(part)
      } else if (e.wheel !== undefined) {
        this.brakeParts.push({ rest: this.keep(o), kind: String(e.rig), wheel: Number(e.wheel), axis, turn: Number(e.turn ?? 1), length: Number(e.length ?? 1) })
      }
    })
    // Shape keys: the front springs and the beams' leaves.
    root.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh || !mesh.morphTargetDictionary) return
      const dict = mesh.morphTargetDictionary
      // A mesh's node may be a group holding primitives: the travel is on the node with the rig.
      const owner = /^(Spring_|BeamSpring_)/.test(o.name) ? o : o.parent
      if (!owner || !/^(Spring_|BeamSpring_)/.test(owner.name) || dict.Bump === undefined) return
      const beam = owner.name.startsWith('Beam')
      const keys = (extras(beam ? owner.parent! : owner).shapeKeys ?? {}) as Record<string, number>
      this.morphs.set(owner.name + (o === owner ? '' : `#${o.uuid}`), {
        mesh, bump: dict.Bump, rebound: dict.Rebound ?? -1, travelBump: keys.Bump ?? 0.12, travelRebound: keys.Rebound ?? 0.12,
      })
    })
    // Lamps: their own copies of their materials, so lighting one lights no other part.
    root.traverse((o) => {
      const mesh = o as Mesh
      const lamp = extras(o).lamp ?? (o.parent && extras(o.parent).lamp)
      if (!mesh.isMesh || !lamp) return
      const base = [mesh.material].flat()[0] as MeshStandardMaterial
      if (!base?.isMeshStandardMaterial) return
      const own = base.clone()
      if (!(String(lamp) in LAMP_LOOK)) return
      this.lamps.push({ mesh, kind: String(lamp) as LampKind, original: mesh.material, own })
      mesh.material = own
    })
    // Locks lit: each axle's housing for its cross-axle lock, the centre lock's collar, the front drive's collar (−1).
    const lit: [string, number][] = [['AxleHousing_1', Lock.axle1], ['AxleHousing_2', Lock.axle2], ['AxleHousing_3', Lock.axle3],
      ['AxleHousing_4', Lock.axle4], ['CollarCentreLock', Lock.centre], ['CollarFrontDrive', -1]]
    for (const [name, lock] of lit) {
      const mesh = this.node(name) as Mesh | null
      const base = mesh?.isMesh ? ([mesh.material].flat()[0] as MeshStandardMaterial) : null
      if (!mesh || !base?.isMeshStandardMaterial) continue
      const own = base.clone()
      this.lockLit.push({ mesh, lock, original: mesh.material, own })
      mesh.material = own
    }
    const ballast = this.node('Ballast')
    this.ballast = ballast ? { node: ballast, full: Number(((extras(ballast).heights ?? {}) as Record<string, number>).full ?? 1) } : null
    this.cabNode = this.node('Cab')
    this.faces = cabFacesOf(root)
    this.measure()
  }

  /** Puts the model back as it was built (and the lamps' own materials away). */
  dispose() {
    for (const r of this.rest.values()) {
      r.node.position.copy(r.position)
      r.node.quaternion.copy(r.quaternion)
      r.node.scale.copy(r.scale)
      r.node.visible = true
      r.node.matrixAutoUpdate = true
      delete r.node.userData.rigged
    }
    for (const m of this.morphs.values()) if (m.mesh.morphTargetInfluences) m.mesh.morphTargetInfluences.fill(0)
    for (const l of [...this.lamps, ...this.lockLit, ...this.burns]) {
      l.mesh.material = l.original
      l.own.dispose()
    }
    this.faces?.rest()
  }

  private node(name: string) {
    return this.root.getObjectByName(name) ?? null
  }

  private keep(o: Object3D): Rest {
    let r = this.rest.get(o.name)
    if (!r) {
      r = { node: o, position: o.position.clone(), quaternion: o.quaternion.clone(), scale: o.scale.clone() }
      this.rest.set(o.name, r)
      o.userData.rigged = true
    }
    return r
  }

  private rootPos(o: Object3D, out: Vector3) {
    return out.setFromMatrixPosition(o.matrixWorld).applyMatrix4(this.rootInv)
  }

  private addAim(o: Object3D, aName: string, cName: string, spin: number) {
    const a = this.node(aName), c = this.node(cName)
    if (!a || !c) return
    this.keep(o)
    const m0 = new Matrix4().multiplyMatrices(this.rootInv, o.matrixWorld)
    const pa0 = this.rootPos(a, new Vector3()), pc0 = this.rootPos(c, new Vector3())
    // A propshaft's halves are aimed from opposite ends: `sense` turns both the crank's way.
    this.aims.push({ node: o, a, c, pa0, pc0, m0, spin, stretch: !!o.userData.stretch, sense: pc0.z < pa0.z ? 1 : -1 })
  }

  /** The places the cameras use, in root space at rest. */
  private measure() {
    const wheel = this.node('SteeringWheel'), seat = this.node('Seat_Driver')
    if (wheel) {
      this.rootPos(wheel, this.eye)
      // The driver's eyes: behind the wheel and above it, over the seat.
      const s = seat ? this.rootPos(seat, this.v) : this.v.copy(this.eye)
      this.eye.set(s.x, this.eye.y + 0.6, this.eye.z - 0.6)
    }
    const cab = this.node('Cab')
    this.eyeInCab.copy(this.eye)
    this.root.localToWorld(this.eyeInCab)
    if (cab) cab.worldToLocal(this.eyeInCab)
    const g = this.node('Gearbox'), e = this.node('Engine')
    if (g) this.rootPos(g, this.gearbox)
    if (e) this.rootPos(e, this.engine)
    for (let a = 0; a < AXLES; a++) {
      const n = this.node(`Axle_${a + 1}`)
      if (n) this.rootPos(n, this.axleAt[a])
    }
  }

  private set(name: string, fn: (r: Rest, n: Object3D) => void) {
    const r = this.rest.get(name)
    if (!r) return
    r.node.position.copy(r.position)
    r.node.quaternion.copy(r.quaternion)
    r.node.scale.copy(r.scale)
    fn(r, r.node)
  }

  private turn(name: string, axis: Vector3, angle: number) {
    this.set(name, (_, n) => n.quaternion.multiply(this.q.setFromAxisAngle(axis, angle)))
  }

  /**
   * Turns a node by `angle` about `axis` through `pivot` (both in its own axes at rest). Many of the model's meshes keep their
   * vertices in the truck's frame, their origins far from their shafts: they turn about their own middle, not their origin.
   */
  private turnAbout(name: string, axis: Vector3, angle: number, pivot: Vector3) {
    this.set(name, (r, n) => {
      this.q.setFromAxisAngle(axis, angle)
      n.quaternion.multiply(this.q)
      // position = rest + R_rest · (c − Rot·c)
      this.v.copy(pivot).applyQuaternion(this.q).sub(pivot).negate().multiply(r.scale).applyQuaternion(r.quaternion)
      n.position.add(this.v)
    })
  }

  /**
   * Poses everything for the truck now; `dt` is the simulated time since the last pose (0 when paused), for the spinning
   * parts' angles and the cab's mounts; `ballast` 0, 1 or 2; `dark` outside (left out, as the island has it).
   */
  pose(t: Truck, dt: number, ballast: number, dark?: boolean) {
    const ch = t.chassis, line = t.driveline, box = t.gearbox, d = t.drive
    // Axles: heave along the frame's up, roll about their own forward axis (left side up positive).
    const seat = this.v3
    const rise = (a: number, side: number) => ch.axles.heave[a] + side * this.seatX[a] * Math.tan(ch.axles.roll[a])
    for (let a = 0; a < AXLES; a++) {
      this.set(`Axle_${a + 1}`, (r, n) => {
        n.position.y = r.position.y + ch.axles.heave[a]
        n.quaternion.multiply(this.q.setFromAxisAngle(Z, ch.axles.roll[a]))
      })
    }
    void seat
    // Steering: the linkage from the road wheels and the front axles' places; the handwheel about its column (the axis in the
    // model's extras: the column leans, so none of the truck's own axes will do).
    const link = this.linkage
    link.solve(ch.steerAngle, ch.axles.heave[0], ch.axles.roll[0], ch.axles.heave[1], ch.axles.roll[1])
    for (let i = 0; i < 4; i++) this.turn(KNUCKLES[i], Y, link.knuckle[i])
    this.turn('PitmanArm', X, link.pitman)
    this.turn('RelayLever', X, link.relay)
    this.turn('SteeringWheel', this.column, ch.handwheel * 2 * Math.PI)
    // Wheels: spun about their axles (each wheel's own sense: rollForward).
    for (let i = 0; i < WHEELS; i++) {
      const name = `Wheel_${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`
      const forward = Number(this.rest.get(name)?.node.userData.rollForward ?? (i & 1 ? -1 : 1))
      this.turn(name, X, ch.spin[i] * forward)
    }
    // Front springs follow their seats; the bogie's beams pivot on the trunnion, their leaves bend with it.
    const springRise: Record<string, number> = {
      '1L': rise(0, 1), '1R': rise(0, -1), '2L': rise(1, 1), '2R': rise(1, -1),
    }
    const half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    for (const side of ['L', 'R'] as const) {
      const sgn = side === 'L' ? 1 : -1
      const s3 = rise(2, sgn), s4 = rise(3, sgn)
      const angle = Math.atan((s3 - s4) / (2 * half))
      this.turn(`Beam_${side}`, X, -angle)
      springRise[`B${side}`] = (s3 + s4) / 2
      // The front springs' load-sharing rocker on this side rocks with its two seats' difference (a stand-in, as build.py's).
      const { travel, drawnAngle } = CHASSIS.frontRocker
      const tilt = Math.max(-1, Math.min(1, (springRise[`1${side}`] - springRise[`2${side}`]) / travel))
      this.turn(`Rocker_${side}`, X, -tilt * drawnAngle * DEG)
    }
    for (const [key, m] of this.morphs) {
      const inf = m.mesh.morphTargetInfluences
      if (!inf) continue
      const beam = key.startsWith('BeamSpring_')
      const k = beam ? `B${key[11]}` : key.slice(7, 9)
      const r = springRise[k] ?? 0
      inf[m.bump] = Math.max(0, Math.min(1, r / m.travelBump))
      if (m.rebound >= 0) inf[m.rebound] = Math.max(0, Math.min(1, -r / m.travelRebound))
    }
    // The cab on its mounts (before the links: none hangs from it).
    this.cabStep(t, dt)
    // The ballast at its setting.
    if (this.ballast) {
      const heights = [0, 0.4831, 0.9662]
      const h = heights[ballast] ?? 0
      this.set('Ballast', (r, n) => {
        n.visible = h > 0
        n.scale.y = r.scale.y * Math.max(0.01, h / this.ballast!.full)
      })
    }
    // Controls in the cab: what the parts feel (the assists' feet and hand included).
    this.turn('Pedal_Accelerator', X, d.throttle * 22 * DEG)
    this.turn('Pedal_Brake', X, d.brake * 22 * DEG)
    this.turn('Pedal_Clutch', X, t.clutchPedal * 22 * DEG)
    this.set('GearLever', (_, n) => {
      n.quaternion.multiply(this.q.setFromAxisAngle(Z, t.shifter.x * 12 * DEG)).multiply(this.q2.setFromAxisAngle(X, t.shifter.y * 14 * DEG))
    })
    this.slideTo('RangeSwitch', d.range ? 'high' : 'low', 1)
    this.slideTo('SplitterButton', d.split ? 'hi' : 'lo', 1)
    this.turn('EngineBrakeStalk', X, [0, 10, 20, 30][Math.round(d.engineBrake)] * DEG)
    this.turn('FrontDriveSwitch', X, (d.frontDrive ? 7 : -7) * DEG)
    this.turn('LockSwitch', Z, -40 * Math.round(d.locks) * DEG)
    this.turn('HandValve', X, -d.parkBrake * 60 * DEG)
    this.turn('HeadSwitch', Z, [-40, 0, 40, 80][headAt(d.lamps)] * DEG)
    for (const [name, bit] of ROCKERS) this.turn(name, X, ((d.lamps & bit) !== 0 ? 7 : -7) * DEG)
    // The left stalk: up for right, down for left; pushed away for main beam, pulled to flash.
    this.set('LampStalk', (_, n) => {
      const side = d.lamps & LAMP.right ? 1 : d.lamps & LAMP.left ? -1 : 0, push = d.lamps & LAMP.flash ? 1 : d.lamps & LAMP.main ? -1 : 0
      n.quaternion.multiply(this.q.setFromAxisAngle(Z, side * 9 * DEG)).multiply(this.q2.setFromAxisAngle(Y, push * 7 * DEG))
    })
    this.seats(t, dt)
    // Dials: a sweep of 260° from their rest (zero).
    const sweep = (name: string, frac: number) => {
      const r = this.rest.get(name)
      if (!r) return
      let c = this.needlePivots.get(name)
      if (!c) this.needlePivots.set(name, (c = parentOrigin(r)))
      this.turnAbout(name, Z, Math.max(0, Math.min(1, frac)) * 260 * DEG, c)
    }
    for (const id of DIAL_IDS) sweep(NEEDLE[id], dialShare(id, dialValue(id, t)))
    // The drive: every shaft at its angle and every part it turns.
    const trains = this.trains, angle = trains.angle
    trains.update(t, dt)
    for (const p of this.spinners) {
      let a = 0
      for (let k = 0; k < p.shafts.length; k++) a += angle[p.shafts[k]] * p.turns[k]
      p.rest.node.quaternion.copy(p.rest.quaternion).multiply(this.q.setFromAxisAngle(p.axis, a))
    }
    this.engineNow(t)
    this.brakesNow(t)
    const ease = Math.min(1, dt * 25)
    // Collars stand on their shafts; one in a gear has its fork with it.
    const gear = box.main.engaged ? String(MAIN_GEARS[box.main.gear]) : 'N'
    for (const c of MAIN_COLLARS) this.slideTo(c, this.slides.get(c)?.stations[gear] === undefined ? 'N' : gear, ease)
    const splitAt = box.split.actual ? 'hi' : 'lo', rangeAt = box.range.actual ? 'high' : 'low'
    this.slideTo('SplitCylinderPiston', splitAt, ease)
    this.slideTo('RangeCylinderPiston', rangeAt, ease)
    this.slideTo('CollarSplit', splitAt, ease)
    this.slideTo('CollarRange', rangeAt, ease)
    this.slideTo('CollarCentreLock', line.lockIn(Lock.centre) ? 'locked' : 'open', ease)
    this.slideTo('CollarFrontDrive', line.frontIn ? '8x8' : '8x4', ease)
    for (let x = 1; x <= AXLES; x++) this.slideTo(`LockCollar_${x}`, line.lockIn(Lock.axle1 + x - 1) ? 'locked' : 'open', ease)
    // The clutch let go by its pedal: the fork pushes the bearing onto the diaphragm's fingers, which draws the plates apart.
    for (const n of ['ClutchPressure', 'ClutchCentre', 'ReleaseBearing']) this.travelTo(n, t.clutchPedal)
    this.turn('ReleaseFork', X, t.clutchPedal * 9 * DEG)
    for (const n of ['FootValvePiston_Front', 'FootValvePiston_Rear', 'FootValvePlunger']) this.travelTo(n, d.brake)
    // The steering box: the pitman arm's sector and the ball nut's rack move together.
    this.set('SteeringPiston', (_, n) => { n.position.z += SECTOR_RADIUS * link.pitman })
    // Links, dampers and propshafts last, from where their ends are now in the model: its own tilt is the pose's, and would turn them about
    // their length.
    this.root.updateMatrixWorld(true)
    this.rootInv.copy(this.root.matrixWorld).invert()
    for (const a of this.aims) {
      if (a.spin >= 0) {
        a.node.userData.angle = angle[PROP_SHAFT[a.spin]]
      }
      this.aim(a)
    }
    // Lamps, and the locks that are in.
    this.light(t, dark ?? truckNight.dark)
    this.set('Guards', (_, n) => { n.visible = t.chassis.guards })
    for (const l of this.lockLit) {
      const on = l.lock < 0 ? line.frontIn : line.lockIn(l.lock)
      l.own.emissive.setRGB(1, 0.55, 0.05)
      l.own.emissiveIntensity = on ? 0.9 : 0
    }
  }

  /** The engine's pistons, rods, valve gear and burning fuel at the crank's angle. */
  private engineNow(t: Truck) {
    const crank = t.engine.crank
    const stage = t.engine.brakeActive ? Math.round(t.drive.engineBrake) : 0
    for (const p of this.engineParts) {
      const n = p.rest.node, c = p.cylinder
      n.position.copy(p.rest.position)
      if (p.kind === 'piston') {
        const up = pistonPin(c, crank) - pistonPin(c, 0)
        n.position.x += up * Math.sin(c.lean)
        n.position.y += up * Math.cos(c.lean)
      } else if (p.kind === 'rod') {
        // From its crank pin (the node's origin) to its piston's pin on the cylinder's line.
        const x = pinX(c.throw, crank), y = pinY(c.throw, crank)
        n.position.x += x - pinX(c.throw, 0)
        n.position.y += y - pinY(c.throw, 0)
        n.quaternion.copy(p.rest.quaternion).premultiply(this.q.setFromAxisAngle(Z, rodAngle(c, 0) - rodAngle(c, crank)))
      } else if (p.kind === 'valve') n.position.addScaledVector(p.axis, valveLift(c, p.valve, crank, stage))
      else if (p.kind === 'pushrod') n.position.addScaledVector(p.axis, camLift(c, p.valve, crank) / VALVE_GEAR.rocker)
      else if (p.kind === 'rockerarm') {
        n.quaternion.copy(p.rest.quaternion).premultiply(this.q.setFromAxisAngle(p.axis, (p.turn * camLift(c, p.valve, crank)) / VALVE_GEAR.valveArm))
      } else if (p.kind === 'vspring') {
        // Squeezed along the bank's lean, which none of the node's own axes follows: 1 + (k − 1) a aᵀ, set as a matrix.
        const k = -valveLift(c, p.valve, crank, stage) / p.length, a = p.axis, r = p.rest.position
        n.matrixAutoUpdate = false
        n.matrix.set(1 + k * a.x * a.x, k * a.x * a.y, k * a.x * a.z, r.x, k * a.y * a.x, 1 + k * a.y * a.y, k * a.y * a.z, r.y,
          k * a.z * a.x, k * a.z * a.y, 1 + k * a.z * a.z, r.z, 0, 0, 0, 1)
        n.matrixWorldNeedsUpdate = true
      }
    }
    // Fuel burning from the top of the firing stroke for about 70° of the crank, as bright as the engine is working.
    const load = t.engine.running ? Math.min(1, Math.max(0.12, t.engine.combustion / 2300)) : 0
    for (const b of this.burns) {
      const p = phaseOf(b.cylinder, crank)
      const glow = p < 1.22 ? Math.sin((Math.PI * p) / 1.22) * load : 0
      // Drawn away to nothing between firings; whether it shows at all is the view's choice (`visible`).
      b.mesh.scale.setScalar(glow > 0.01 ? 0.5 + 0.5 * Math.min(1, p / 0.4) : 1e-4)
      b.own.emissiveIntensity = 3.5 * glow
    }
  }

  /** The brakes: each chamber's rod and springs, its slack adjuster and cam, and the shoes the cam spreads. */
  private brakesNow(t: Truck) {
    if (!this.brakeParts.length) return
    for (const p of this.brakeParts) {
      const n = p.rest.node, stroke = t.brakes.stroke(p.wheel)
      if (p.kind === 'rod_push') n.position.copy(p.rest.position).addScaledVector(p.axis, stroke)
      else if (p.kind === 'scam') n.quaternion.copy(p.rest.quaternion).multiply(this.q.setFromAxisAngle(p.axis, (p.turn * stroke) / SLACK_ARM))
      else if (p.kind === 'shoe') {
        n.quaternion.copy(p.rest.quaternion).multiply(this.q.setFromAxisAngle(p.axis, p.turn * SHOE_SWING * Math.min(1, stroke / rodStroke(TOUCH_BAR))))
      } else if (p.kind === 'rod_spring') n.scale.z = p.rest.scale.z * (1 - stroke / p.length)
      else if (p.kind === 'park_spring') n.scale.z = p.rest.scale.z * (1 + (t.brakes.springOut(p.wheel) * rodStroke(12)) / p.length)
    }
  }

  /** Slides a part its travel times `share` (0 to 1) along its axis. */
  private travelTo(name: string, share: number) {
    const s = this.travels.get(name)
    if (!s) return
    s.rest.node.position.copy(s.rest.position).addScaledVector(this.v.copy(s.axis).applyQuaternion(s.rest.quaternion), s.travel * share)
  }

  /** Slides a collar or button to a station (eased by `k`, 0 to 1). */
  private slideTo(name: string, station: string, k: number) {
    const s = this.slides.get(name)
    if (!s) return
    const goal = s.stations[station] ?? s.at
    s.at += (goal - s.at) * k
    this.set(name, (r, n) => n.position.copy(r.position).addScaledVector(this.v.copy(s.axis).applyQuaternion(r.quaternion), s.at))
  }

  /** Points a link (or a propshaft's half) from its first end to its second, spun about that line for a propshaft. */
  private aim(a: Aim) {
    const pa = this.rootPos(a.a, this.v), pc = this.rootPos(a.c, this.v2)
    const d0 = this.v3.subVectors(a.pc0, a.pa0).normalize()
    const dir = pc.sub(pa)
    const long = a.stretch ? dir.length() / a.pa0.distanceTo(a.pc0) : 1
    dir.normalize()
    this.q.setFromUnitVectors(d0, dir)
    if (a.spin >= 0) this.q.premultiply(this.q2.setFromAxisAngle(dir, a.sense * Number(a.node.userData.angle ?? 0)))
    // M = T(pa) · R · T(−pa0) · M0, in root space; then into the node's parent's space.
    this.m.makeTranslation(-a.pa0.x, -a.pa0.y, -a.pa0.z).premultiply(this.m2.makeRotationFromQuaternion(this.q))
    this.m.premultiply(this.m2.makeTranslation(pa.x, pa.y, pa.z)).multiply(a.m0)
    const parent = a.node.parent!
    this.m3.multiplyMatrices(this.rootInv, parent.matrixWorld).invert()
    this.m.premultiply(this.m3)
    this.m.decompose(a.node.position, a.node.quaternion, a.node.scale)
    // A link drawn as long as its ends are apart (the relay link): its own Y runs along it from its first end.
    if (a.stretch) a.node.scale.y *= long
    a.node.updateMatrixWorld(true)
  }

  /**
   * The cab rocks on its mounts with the frame's acceleration: nose down under braking, leaning out in a bend, a little
   * bounce (a damped spring, about 1.6 Hz). Drawn only, *provisional*: under 2°.
   */
  private cabStep(t: Truck, dt: number) {
    const c = this.cab
    const ch = t.chassis, R = ch.R
    // The frame's velocity in its own axes: X left, Z forward.
    const vx = ch.vel[0] * R[0] + ch.vel[1] * R[3] + ch.vel[2] * R[6]
    const vz = ch.vel[0] * R[2] + ch.vel[1] * R[5] + ch.vel[2] * R[8]
    if (dt > 0) {
      if (c.fresh) { c.vx = vx; c.vz = vz; c.fresh = false }
      // Turning adds the centripetal part (the velocity's own frame turns with the yaw rate).
      const ax = (vx - c.vx) / dt + ch.omega[1] * vz
      const az = (vz - c.vz) / dt
      c.vx = vx; c.vz = vz
      const w = 2 * Math.PI * 1.6, zeta = 0.35, k = 0.22 * DEG
      const pitchGoal = clamp(-k * az, 2 * DEG), rollGoal = clamp(k * ax, 2 * DEG)
      const steps = Math.max(1, Math.ceil(dt / 0.004))
      const h = dt / steps
      for (let s = 0; s < steps; s++) {
        c.pitchRate += (w * w * (pitchGoal - c.pitch) - 2 * zeta * w * c.pitchRate) * h
        c.rollRate += (w * w * (rollGoal - c.roll) - 2 * zeta * w * c.rollRate) * h
        c.pitch += c.pitchRate * h
        c.roll += c.rollRate * h
      }
    }
    this.set('Cab', (_, n) => n.quaternion.multiply(this.q.setFromAxisAngle(X, c.pitch)).multiply(this.q2.setFromAxisAngle(Z, c.roll)))
  }

  /**
   * The seats on their air springs: each sinks and rises with the frame's heave (a damped spring, about 1.2 Hz, ±6 cm), its bellows
   * squeezed as much. The driver's weighs more than the empty one's, which stands higher. Drawn only, *provisional*.
   */
  private seats(t: Truck, dt: number) {
    const s = this.seat, vy = t.chassis.vel[1]
    if (dt > 0) {
      if (s.fresh) { s.vy = vy; s.fresh = false }
      const push = clamp((vy - s.vy) / dt, 30), w = 2 * Math.PI * 1.2, steps = Math.max(1, Math.ceil(dt / 0.004)), h = dt / steps
      s.vy = vy
      for (let k = 0; k < steps; k++) {
        s.rate += (-w * w * s.at - 2 * 0.35 * w * s.rate - push) * h
        s.at = clamp(s.at + s.rate * h, 0.06)
      }
    }
    for (const [side, rest] of [['Driver', -0.02], ['Passenger', 0.02]] as const) {
      const at = rest + s.at * (side === 'Driver' ? 1 : 0.8)
      this.set(`SeatTop_${side}`, (_, n) => { n.position.y += at })
      this.set(`SeatAir_${side}`, (_, n) => { n.scale.y *= 1 + at / SEAT_AIR })
    }
  }

  /** The cab's drawn pitch and roll now, rad (for the cab camera). */
  get cabTilt() { return this.cab }

  /** Every lamp's level now (sim/lamps.ts). */
  readonly levels = newLevels()

  /** Lights the lamps as the truck's switches, pedal and gear have them; `dark` outside, for Auto and for how strong they look. */
  private light(t: Truck, dark: boolean) {
    truckLevels(t, dark, this.levels)
    this.faces?.update(t, this.levels)
    for (const l of this.lamps) {
      const look = LAMP_LOOK[l.kind]
      l.own.emissive.copy(look.colour)
      l.own.emissiveIntensity = this.levels[l.kind] * look.strength * truckNight.boost
    }
  }
}

/** Which way a rod points, rad from straight up (positive to the truck's left): from its crank pin to its piston's. */
function rodAngle(c: Cylinder, crank: number) {
  const up = pistonPin(c, crank)
  return Math.atan2(up * Math.sin(c.lean) - pinX(c.throw, crank), up * Math.cos(c.lean) - pinY(c.throw, crank))
}

/** Its parent's origin in a node's own axes at rest (a needle turns about its gauge's middle). */
function parentOrigin(r: Rest) {
  return new Vector3().sub(r.position).applyQuaternion(r.quaternion.clone().invert()).divide(r.scale)
}

/** Each lamp's light and how strongly its face shines (the tone mapping washes strong reds and ambers out). */
const WHITE = new Color(0.95, 0.97, 1), RED = new Color(1, 0.01, 0.01), AMBER = new Color(1, 0.24, 0), WARM = new Color(1, 0.86, 0.66)
const LAMP_LOOK: Record<LampKind, { colour: Color; strength: number }> = {
  position: { colour: WHITE, strength: 5 }, dipped: { colour: WHITE, strength: 7 }, main: { colour: WHITE, strength: 9 },
  driving: { colour: WHITE, strength: 9 }, roof: { colour: WHITE, strength: 9 }, fog: { colour: WHITE, strength: 6 },
  turnL: { colour: AMBER, strength: 2.2 }, turnR: { colour: AMBER, strength: 2.2 }, sideL: { colour: AMBER, strength: 1.8 }, sideR: { colour: AMBER, strength: 1.8 },
  marker: { colour: WHITE, strength: 2.5 }, tail: { colour: RED, strength: 1.6 }, brake: { colour: RED, strength: 4 }, rearFog: { colour: RED, strength: 3.2 },
  reverse: { colour: WHITE, strength: 6 }, plate: { colour: WARM, strength: 3 }, work: { colour: WHITE, strength: 8 }, beacon: { colour: AMBER, strength: 3.5 },
  cab: { colour: WARM, strength: 3 },
}

const axisOf = (a: unknown) => (Array.isArray(a) && a.length === 3 ? new Vector3(Number(a[0]), Number(a[1]), Number(a[2])) : Z.clone())
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v))
