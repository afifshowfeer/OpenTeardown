/**
 * The truck as the page reads it, for the physics worker (TRUCK.md phase 5, the join: "both vehicles in task 10's worker,
 * to the last digit"). The truck's state is one flat buffer (contracts.ts), but a body step also leaves figures outside
 * it that the page reads: each wheel's load, deflection, contact point and slip, the surface under it, the controls as the
 * assists left them, the gearbox's events and so on. The worker sends both.
 *
 * `truckView` makes, over one truck, a tree of plain objects whose fields read and write that truck's figures where they
 * stand now (accessors: a wheel's surface is a different object after each step). Task 10's `FramePacker` (packages/drive)
 * packs the tree into a buffer on the worker's side and unpacks it into the page's truck on the other, in place. The tree
 * is made by walking the truck's own objects in their fields' order, so the same class gives the same tree on both sides.
 *
 * What goes is named below (`CARRIED`): the figures a step leaves outside the buffer, found by comparing a truck with a copy
 * of its buffer put into another (tests/truckWorker.test.ts makes that comparison after every frame it checks, and
 * nothing may differ but `WORKER_ONLY`). Left out: the contact solver's working arrays (each step makes them again from
 * the state), the shaft solver's matrices, the solids gathered near the truck (gathered again when next wanted), the
 * contact points' places in the world (read by nothing on the page) and the step's events (the worker turns those into
 * the driver's messages, truckWorkerCore.ts).
 *
 * The surfaces under the wheels are the ground's own objects on the worker's side; on the page each wheel has its own
 * copy (`ownSurfaces`), so unpacking never writes into the ground's table.
 */

import { Dictionary, FramePacker } from '@openteardown/drive/sim/framePack.ts'
import type { Truck } from './truck.ts'

/** The figures carried beside the buffer, by path from the truck (objects whole: every number and typed array in them). */
export const CARRIED = [
  'gearEvents', 'groundSpeed', 'omega', 'controls', 'inputs', 'brakeInputs', 'loads', 'out', 'reactions', 'assists.out',
  ...[
    'steerAngle', 'turnRadius', 'load', 'deflection', 'contactPoint', 'normal', 'along', 'across', 'vx', 'vy', 'surface',
    'grip', 'fx', 'fy', 'sumFx', 'sumFy', 'tyre', 'slip', 'patch', 'seats', 'subs', 'prevStop', 'axleForce', 'axleTorque',
    'axleY', 'beamShare', 'cosRoll', 'sinRoll', 'twistTorque', 'wheelAxle', 'wheelCentre', 'wheelFwd', 'wheelUp', 'steps',
    'bodyForce', 'solidForce', 'deepest', 'deepestGround', 'deepestSolid', 'F', 'b', 'bv', 'wp', 'wr', 'wv', 'wx', 'wy', 'wz',
  ].map((k) => `chassis.${k}`),
] as const

/**
 * What may differ between the worker's truck and the page's after a frame (working figures the page never reads), as
 * patterns over paths: the contact solver's arrays are `chassis.cBody`, `chassis.cN` and so on.
 */
export const WORKER_ONLY = [
  /^driveline\.sys\./, /^driveline\.lossRate$/, /^chassis\.solids/, /^chassis\.near/, /^chassis\.pointWorld$/, /^chassis\.pointLoad$/, /^chassis\.c[A-Z]\w*$/, /^chassis\.(now|inverse|turn|spun|axlePull)\b/,
]

type Obj = Record<string, unknown>
export type TruckView = Obj
type View = TruckView

const isTyped = (v: unknown): v is Float64Array => ArrayBuffer.isView(v) && !(v instanceof DataView)
const isScalar = (v: unknown) => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'

/** Defines `key` on `view` to stand for whatever is at `at()[key]` now: a scalar or typed array read through, an object walked. */
function carry(view: View, at: () => Obj, key: string) {
  const v = at()[key]
  if (isScalar(v)) Object.defineProperty(view, key, { enumerable: true, get: () => at()[key], set: (x) => { at()[key] = x } })
  else if (isTyped(v)) Object.defineProperty(view, key, { enumerable: true, get: () => at()[key] })
  else if (v !== null && typeof v === 'object') {
    const inner: View = {}
    const here = () => at()[key] as Obj
    for (const k of Array.isArray(v) ? v.map((_, i) => String(i)) : Object.keys(v)) carry(inner, here, k)
    view[key] = inner
  }
}

/** The tree of the truck's figures: its buffer first (`state`), then `CARRIED`. */
export function truckView(t: Truck): View {
  const view: View = { state: t.buffer }
  for (const path of CARRIED) {
    const parts = path.split('.')
    let node = view
    let at = () => t as unknown as Obj
    for (const p of parts.slice(0, -1)) {
      node = (node[p] ??= {}) as View
      const up = at
      at = () => up()[p] as Obj
    }
    carry(node, at, parts[parts.length - 1])
  }
  return view
}

/** Each wheel's surface its own object on the page's truck (unpacking writes into it, never into the ground's table). */
export function ownSurfaces(t: Truck) {
  const s = t.chassis.surface
  for (let i = 0; i < s.length; i++) s[i] = { ...s[i] }
}

/** The paths a view carries, for a look at what goes (tests). */
export function viewPaths(view: View): string[] {
  return new FramePacker(view).slots.map((s) => s.path.join('.'))
}

/** The packer for a view; one dictionary for a link's whole life (the surfaces' names), across new trucks. */
export const truckPacker = (view: View, dict = new Dictionary()) => new FramePacker(view, {}, dict)
