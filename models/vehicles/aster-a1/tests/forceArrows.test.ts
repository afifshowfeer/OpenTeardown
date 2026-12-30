/** The force arrows (scene/forceArrows.ts), which the test drive and the Suspension view share: where they stand, where they point, how long they are. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArrowHelper, Object3D, Vector3 } from 'three'
import { ForceArrows, NEWTONS_PER_METRE, type TyreForces } from '../src/scene/forceArrows.ts'
import { TYRE } from '../src/sim/tyre.ts'

const SPOTS = { FL: [0.765, 1.275], FR: [-0.765, 1.275], RL: [0.765, -1.275], RR: [-0.765, -1.275] }

function car() {
  const root = new Object3D()
  for (const [id, [x, z]] of Object.entries(SPOTS)) {
    const hub = new Object3D()
    hub.name = `${id}_Hub`
    hub.position.set(x, TYRE.radius, z)
    root.add(hub)
  }
  return root
}
const four = (...values: number[]) => values
const forces = (f: Partial<TyreForces>): TyreForces => ({
  load: four(0, 0, 0, 0), wheelSteer: four(0, 0, 0, 0), forceAlong: four(0, 0, 0, 0), forceAcross: four(0, 0, 0, 0), slip: four(0, 0, 0, 0), slipAngle: four(0, 0, 0, 0), ...f,
})
/** The arrows drawn: where each stands, where it points and how long it is, m. */
function drawn(parent: Object3D) {
  const [group] = parent.children
  if (!group?.visible) return []
  return (group.children as ArrowHelper[]).filter((a) => a.visible).map((a) => ({
    at: a.position.clone(), to: new Vector3(0, 1, 0).applyQuaternion(a.quaternion), long: a.line.scale.y + a.cone.scale.y,
  }))
}

test('up from each tyre\'s foot for what it carries, and flat for how it pushes the car, 1 m for 5 kN', () => {
  const root = car(), parent = new Object3D()
  const arrows = new ForceArrows(root, parent)
  assert.deepEqual(drawn(parent), [], 'none before there are forces')

  arrows.update(forces({ load: four(4600, 2400, 2700, 1600) }))
  const up = drawn(parent)
  assert.equal(up.length, 4, 'nothing pushes sideways')
  up.forEach((a, i) => {
    const [x, z] = Object.values(SPOTS)[i]
    assert.ok(a.at.distanceTo(new Vector3(x, 0, z)) < 0.03, 'on the road under the hub')
    assert.ok(a.to.y > 0.999)
    assert.ok(Math.abs(a.long - [4600, 2400, 2700, 1600][i] / NEWTONS_PER_METRE) < 0.02, `${a.long.toFixed(2)} m`)
  })

  // Round a bend to the right, the car's right being -X: every tyre pushes that way.
  arrows.update(forces({ forceAcross: four(-3600, -1900, -2100, -1200) }))
  const side = drawn(parent)
  assert.equal(side.length, 4)
  for (const a of side) assert.ok(a.to.x < -0.999)

  arrows.update(null)
  assert.deepEqual(drawn(parent), [])
  arrows.dispose()
  assert.equal(parent.children.length, 0, 'and nothing is left behind')
})
