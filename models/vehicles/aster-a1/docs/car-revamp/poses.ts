/**
 * The hand checks of CAR_REVAMP.md section 11, part one: where each wheel goes at full lock and full bump, worked by the
 * app's own steering and suspension code (src/sim/steering.ts, src/sim/suspension.ts), so the check sees exactly what
 * the test drive and the Steer and Suspension views show. Writes one line of JSON: every corner at each travel from
 * full rebound to full bump, the front ones also at each steering angle from full lock left to full lock right.
 * clearance.py reads it and moves the real tyres.
 *
 *     node --experimental-strip-types docs/car-revamp/poses.ts model.glb > poses.json
 *
 * Points and axes are glTF's (X to the car's left, Y up, Z forward).
 */
import { readFileSync } from 'node:fs'
import { geometryFrom, steer } from '../../src/sim/steering.ts'
import { CORNERS, cornerPose, type SuspRigData } from '../../src/sim/suspension.ts'

const buffer = readFileSync(process.argv[2] ?? 'model.glb')
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const extras = (name: string) => nodes.find((n) => n.name === name)!.extras!
const rig: SuspRigData = JSON.parse(extras('Suspension_Assembly').suspRig as string)
const geometry = geometryFrom(extras('Steering_Assembly'))
const lock = geometry.maxTurns * 2 * Math.PI
const { bump, rebound } = rig.travel

// Everything the rig moves, which the tyres are not measured against (they move with them, or swing out of the way).
const moving = new Set<string>([rig.antiRollBar.node, rig.twistBeam.node])
for (const id of CORNERS) {
  const c = rig.corners[id]
  for (const name of [...c.carried, c.spring.node]) moving.add(name)
  if (c.type === 'strut') for (const name of [c.arm, c.rod.node, c.shaft.node, c.tieRod.node]) moving.add(name)
  else for (const name of [c.shock.body, c.shock.rod]) moving.add(name)
}

const travels = [-rebound, -rebound / 2, 0, bump / 2, bump]
const turns = [-1, -0.5, 0, 0.5, 1].map((k) => k * lock)
const poses = []
for (const id of CORNERS) {
  const front = id === 'FL' || id === 'FR'
  const corner = id === 'FL' ? geometry.left : geometry.right
  for (const travel of travels) {
    const p = cornerPose(rig.corners[id], travel)
    const carried = { from: p.carried.from.toArray(), to: p.carried.to.toArray(), rotation: p.carried.rotation.toArray() }
    for (const wheelAngle of front ? turns : [0]) {
      const state = steer(geometry, wheelAngle)
      poses.push({
        id, travel, wheelAngle, carried,
        knuckle: front ? (id === 'FL' ? state.left : state.right) : 0,
        kingpinPoint: front ? corner.kingpinPoint : null, kingpinAxis: front ? corner.kingpinAxis : null,
      })
    }
  }
}
console.log(JSON.stringify({ bump, rebound, lock, moving: [...moving], poses }))
