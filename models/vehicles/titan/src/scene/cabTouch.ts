import { Vector3, type Camera, type Mesh, type Object3D } from 'three'
import type { Driver } from '../sim/driveHand.ts'
import { HEAD_SWITCH, headAt, LAMP } from '../sim/lamps.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * The cab's own switches, worked by hand (TRUCK_REVAMP.md 4.5): from the driver's seat a click or a tap on one does what its
 * key does. The nearest switch to the finger is taken, from where it stands on the screen, so a small one is still easy to hit.
 */

export interface CabSwitch {
  node: string
  label: string
  /** Works it, and says what it now is. */
  work: (d: Driver, t: Truck) => string
}

const lamp = (node: string, label: string, bit: number): CabSwitch => ({
  node, label,
  work: (d) => {
    d.toggleLamp(bit)
    return `${label} ${d.sw.lamps & bit ? 'on' : 'off'}`
  },
})

export const CAB_SWITCHES: CabSwitch[] = [
  lamp('Switch_driving', 'Driving lamps', LAMP.driving), lamp('Switch_roof', 'Roof lamps', LAMP.roof), lamp('Switch_fog', 'Front fog lamps', LAMP.fog),
  lamp('Switch_rearFog', 'Rear fog lamps', LAMP.rearFog), lamp('Switch_work', 'Work lamp', LAMP.work), lamp('Switch_hazard', 'Hazard lamps', LAMP.hazards),
  lamp('Switch_beacon', 'Beacons', LAMP.beacon), lamp('Switch_cab', 'Cab lamp', LAMP.cab), lamp('LampStalk', 'Main beam', LAMP.main),
  { node: 'FrontDriveSwitch', label: 'Front drive', work: (d) => (d.toggleFront(), `Front drive ${d.sw.frontDrive ? 'on: 8x8' : 'off: 8x4'}`) },
  { node: 'HeadSwitch', label: 'Headlamp switch', work: (d) => (d.cycleLamps(), `Headlamps: ${HEAD_SWITCH[headAt(d.sw.lamps)].label}`) },
  { node: 'LockSwitch', label: 'Lock switch', work: (d) => (d.cycleLocks(), `Locks: ${LOCKS[d.sw.locks]}`) },
  { node: 'EngineBrakeStalk', label: 'Engine brake', work: (d) => (d.cycleStalk(), `Engine brake: ${d.sw.engineBrake ? `stage ${d.sw.engineBrake}` : 'off'}`) },
  { node: 'HandValve', label: 'Spring brake', work: (d) => (d.togglePark(), d.sw.parkBrake ? 'Spring brake on: parked' : 'Spring brake released') },
  { node: 'RangeSwitch', label: 'Range switch', work: (d, t) => (d.toggleRange(t), `Range: ${d.sw.range ? 'high' : 'low'}`) },
  { node: 'SplitterButton', label: 'Splitter', work: (d) => (d.toggleSplit(), `Split: ${d.sw.split ? 'high' : 'low'}`) },
]
const LOCKS = ['off', 'centre and inter-axle', 'the rear axles too', 'the front axles too']

/** How near a switch the pointer has to be, px. */
export const REACH = { mouse: 24, touch: 34 }

export class CabTouch {
  private readonly at: { what: CabSwitch; mesh: Mesh; middle: Vector3 }[] = []
  private readonly v = new Vector3()

  constructor(root: Object3D) {
    for (const what of CAB_SWITCHES) {
      let mesh: Mesh | null = null
      root.getObjectByName(what.node)?.traverse((o) => { if (!mesh && (o as Mesh).isMesh) mesh = o as Mesh })
      if (!mesh) continue
      const m = mesh as Mesh
      m.geometry.computeBoundingBox()
      this.at.push({ what, mesh: m, middle: m.geometry.boundingBox!.getCenter(new Vector3()) })
    }
  }

  /** The switch under (x, y), px from the picture's top left, or null. */
  near(x: number, y: number, w: number, h: number, camera: Camera, reach: number): CabSwitch | null {
    let best: CabSwitch | null = null, least = reach
    for (const s of this.at) {
      const v = this.v.copy(s.middle).applyMatrix4(s.mesh.matrixWorld).project(camera)
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue
      const d = Math.hypot((v.x * 0.5 + 0.5) * w - x, (0.5 - v.y * 0.5) * h - y)
      if (d < least) {
        least = d
        best = s.what
      }
    }
    return best
  }
}
