import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import { Object3D, Quaternion, Vector3 } from 'three'
import { liftAt, linkageFrom, pose, WiperMotor, type P2 } from '../sim/wipers.ts'
import { useWipers } from '../sim/wiperStore.ts'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  /** An arm's lean on its hinge or a blade's rock on its saddle, through the sweep (build.py `wiper_lift`). */
  lift?: Lift
}

/**
 * How an arm leans towards the glass on its hinge, or its blade rocks on the arm's tip, so the rubber follows the
 * windscreen's curve while the spindle turns it flat: radians every `step` of the sweep from parked, about `axis` (the
 * arm's frame), the arm's hinge `hinge` out along its spindle from the arm's origin.
 */
interface Lift {
  step: number
  axis: Vector3
  hinge: Vector3
  values: number[]
}

function liftFrom(json: unknown): Lift | undefined {
  if (typeof json !== 'string') return undefined
  const data = JSON.parse(json) as { step: number; axis: number[]; hinge: number[]; lean?: number[]; rock?: number[] }
  const values = data.lean ?? data.rock
  if (!values?.length) return undefined
  return { step: data.step, axis: new Vector3().fromArray(data.axis), hinge: new Vector3().fromArray(data.hinge), values }
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const lean = new Quaternion()
const axis = new Vector3()
const hinge = new Vector3()
const a = new Vector3()
const b = new Vector3()
const RPM = 60 / (2 * Math.PI)

/**
 * Runs the wipers while the wipers view is open: the motor turns the worm, the worm wheel turns the
 * crank, and the four-bar linkage swings both spindles and their arms. Positions come from solving
 * the linkage in its plane, then placing the result in the model.
 */
export default function WiperRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const json = root.getObjectByName('Wiper_Assembly')?.userData.wiperLinkage as string | undefined
    const parts: Rest[] = []
    root.traverse((object) => {
      if (object.userData.wiperMotion) {
        parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone(), lift: liftFrom(object.userData.wiperLift) })
      }
    })
    if (!json) return null
    const linkage = linkageFrom(json)
    const origin = new Vector3(...linkage.origin)
    const s = new Vector3(...linkage.s)
    const t = new Vector3(...linkage.t)
    const n = new Vector3(...linkage.n)
    /** A point of the linkage plane, at depth d along the spindles, in model coordinates. */
    const place = (p: P2, d: number, out: Vector3) => out.copy(origin).addScaledVector(s, p[0]).addScaledVector(t, p[1]).addScaledVector(n, d)
    return { linkage, parts, n, place }
  }, [root])

  const motor = useRef(new WiperMotor())
  const theta = useRef<number | undefined>(undefined)
  const worm = useRef(0)
  const published = useRef(0)
  const running = useRef(false)

  useFrame((state, delta) => {
    if (!rig) return
    const wipers = useWipers.getState()
    if (!wipers.active) {
      if (running.current) {
        for (const part of rig.parts) {
          part.object.position.copy(part.position)
          part.object.quaternion.copy(part.quaternion)
        }
        motor.current = new WiperMotor()
        theta.current = undefined
      }
      running.current = false
      return
    }
    running.current = true
    const { linkage, place } = rig
    const dt = frameStep(delta) / wipers.slowMotion
    motor.current.update(dt, wipers.mode)
    worm.current += motor.current.speed * linkage.wormRatio * dt
    const phi = linkage.phiPark + motor.current.angle
    const p = pose(linkage, phi, theta.current)
    theta.current = p.theta

    for (const { object, position, quaternion, lift } of rig.parts) {
      const data = object.userData
      switch (data.wiperMotion) {
        case 'crank':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(rig.n, motor.current.angle), quaternion)
          break
        case 'worm':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), worm.current), quaternion)
          break
        case 'spindle':
          turn.setFromAxisAngle(rig.n, p.sweep)
          if (lift) {
            // An arm: turned with its spindle, and leant about its hinge (on the spindle's axis) towards the glass.
            lean.setFromAxisAngle(lift.axis, liftAt(lift, p.sweep))
            hinge.copy(lift.hinge).sub(axis.copy(lift.hinge).applyQuaternion(lean)).applyQuaternion(turn)
            object.position.copy(position).add(hinge)
            object.quaternion.multiplyQuaternions(turn, lean).multiply(quaternion)
          } else {
            object.quaternion.multiplyQuaternions(turn, quaternion)
          }
          break
        case 'blade':
          // On its arm, rocking about the saddle at the arm's tip, its origin.
          if (lift) object.quaternion.multiplyQuaternions(lean.setFromAxisAngle(lift.axis, liftAt(lift, p.sweep)), quaternion)
          break
        case 'rod':
        case 'link': {
          // Each link sits between its two ball joints.
          const [from, to, depth] = data.wiperMotion === 'rod'
            ? [p.pin, p.driverEnd, linkage.crankDepth]
            : [p.driverEnd, p.passengerEnd, linkage.linkDepth]
          place(from, depth, a)
          place(to, depth, b)
          object.position.copy(a)
          object.quaternion.setFromUnitVectors(X, b.sub(a).normalize())
          break
        }
      }
    }

    if (state.clock.elapsedTime - published.current > 0.05) {
      published.current = state.clock.elapsedTime
      const m = motor.current
      wipers.publish({
        mode: wipers.mode,
        parking: wipers.mode === 'off' && !m.parked,
        pausing: wipers.mode === 'int' && m.parked && m.pause > 0,
        crankRpm: m.speed * RPM,
        motorRpm: m.speed * RPM * linkage.wormRatio,
        sweep: (p.sweep * 180) / Math.PI,
        wipes: m.wipes,
        pin: p.pin,
        driverEnd: p.driverEnd,
        passengerEnd: p.passengerEnd,
        theta: p.theta,
      })
    }
  })

  return null
}
