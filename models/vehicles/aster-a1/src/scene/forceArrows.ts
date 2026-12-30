import { ArrowHelper, Color, Object3D, Vector3, type Material } from 'three'
import { TYRE } from '../sim/tyre.ts'

/**
 * Force arrows (TEST_DRIVE 6.2) at each tyre's contact patch, drawn over everything with the test drive's suspension and
 * steering cameras and in the Suspension view: up, the load on the tyre; flat, the force the tyre makes on the car (along and
 * across the wheel, turned with its steering), orange while the tyre slides (slip over 0.25 or slip angle over 8°). 1 m is 5 kN.
 *
 * The arrows hang in `parent` (the car's pose group), placed from each corner's hub. Model axes: X left, Y up, Z
 * forward. Allocates nothing per frame.
 */

export const NEWTONS_PER_METRE = 5000
/** What the arrows show, for front left, front right, rear left and rear right: a test drive's frame has it, a view works it out. */
export type TyreForces = Record<'load' | 'wheelSteer' | 'forceAlong' | 'forceAcross' | 'slip' | 'slipAngle', ArrayLike<number>>
const CORNERS = ['FL', 'FR', 'RL', 'RR']
const LOAD = new Color('#5aa9ff')
const GRIP = new Color('#7ee081')
const SLIDE = new Color('#ff8a1f')
const UP = new Vector3(0, 1, 0)
const hub = new Vector3()
const dir = new Vector3()

export class ForceArrows {
  private readonly load: ArrowHelper[] = []
  private readonly force: ArrowHelper[] = []
  private readonly hubs: (Object3D | undefined)[]
  private readonly group = new Object3D()
  private readonly root: Object3D
  private readonly parent: Object3D

  constructor(root: Object3D, parent: Object3D) {
    this.root = root
    this.parent = parent
    this.hubs = CORNERS.map((c) => root.getObjectByName(`${c}_Hub`))
    for (let i = 0; i < 4; i++) {
      this.load.push(arrow(LOAD))
      this.force.push(arrow(GRIP))
      this.group.add(this.load[i], this.force[i])
    }
    this.group.name = 'TestDrive_ForceArrows'
    this.group.visible = false
    parent.add(this.group)
  }

  /** Shows the forces, or hides the arrows (`f` null). */
  update(f: TyreForces | null) {
    this.group.visible = !!f
    if (!f) return
    this.root.updateMatrixWorld()
    for (let i = 0; i < 4; i++) {
      const h = this.hubs[i]
      const load = this.load[i]
      const force = this.force[i]
      if (!h) {
        load.visible = force.visible = false
        continue
      }
      // The contact patch: under the hub by the tyre's loaded radius, in the pose group's frame.
      this.parent.worldToLocal(h.getWorldPosition(hub))
      hub.y -= TYRE.radius - Math.max(0, f.load[i]) / TYRE.stiffness
      const n = f.load[i]
      load.visible = n > 50
      if (load.visible) {
        load.position.copy(hub)
        load.setDirection(UP)
        setLength(load, n / NEWTONS_PER_METRE)
      }
      // Along the wheel (forward turned by its steer angle, + to the left) and across it (+ to the left).
      const d = f.wheelSteer[i]
      const fx = f.forceAlong[i]
      const fy = f.forceAcross[i]
      dir.set(fx * Math.sin(d) + fy * Math.cos(d), 0, fx * Math.cos(d) - fy * Math.sin(d))
      const size = dir.length()
      force.visible = size > 50
      if (force.visible) {
        force.position.copy(hub)
        force.setDirection(dir.divideScalar(size))
        setLength(force, size / NEWTONS_PER_METRE)
        const sliding = Math.abs(f.slip[i]) > 0.25 || Math.abs(f.slipAngle[i]) > (8 * Math.PI) / 180
        colour(force, sliding ? SLIDE : GRIP)
      }
    }
  }

  dispose() {
    this.parent.remove(this.group)
    for (const a of [...this.load, ...this.force]) a.dispose()
  }
}

function arrow(color: Color) {
  const a = new ArrowHelper(UP, new Vector3(), 1, color, 0.12, 0.07)
  // Over everything, so the arrows show through the see-through body and the ground.
  for (const part of [a.line, a.cone]) {
    const m = part.material as Material
    m.depthTest = false
    m.depthWrite = false
    m.transparent = true
    part.renderOrder = 10
    part.raycast = () => {}
  }
  return a
}

function setLength(a: ArrowHelper, length: number) {
  const l = Math.min(Math.max(length, 0.05), 3)
  a.setLength(l, Math.min(0.12, l * 0.4), Math.min(0.07, l * 0.25))
}

function colour(a: ArrowHelper, c: Color) {
  ;(a.line.material as unknown as { color: Color }).color.copy(c)
  ;(a.cone.material as unknown as { color: Color }).color.copy(c)
}
