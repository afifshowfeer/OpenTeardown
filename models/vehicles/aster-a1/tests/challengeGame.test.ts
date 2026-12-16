import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '../src/world/ground.ts'
import type { Feature } from '../src/world/terrainTypes.ts'
import {
  attachGeometry, CARD_PAUSE, challengeWatcher, setGroundLoader, SPOTS, tick, useTestDrive, whenReady,
} from '../src/sim/testDriveStore.ts'
import { ATLAS, ATLAS_TILES, atlasUv, boardCorners, boardQuad, wrap } from '../src/scene/boardPlacement.ts'

// World step 8i: the challenges in the test drive's store (a run starts and ends through `tick`, the card follows
// after a pause, a jump ends a run without a result) and the board text quads' placement. Pure: no DOM, no WebGL.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol

const board = { centre: [3, -40, 11.8], normal: [-1, 0], width: 2, height: 1.2 }
/** A timed lane north of the yard spot (0, −60), facing north: lines run west (a) to east (b). */
const LANE: Feature = {
  kind: 'challenge', zone: 3, name: 'potholes', title: 'Pothole lane', rule: 'no_bump_stop', params: { max_bump_stop_hits: 0 },
  road: null, start: { a: [-3, -50, 10], b: [3, -50, 10] }, finish: { a: [-3, -20, 10], b: [3, -20, 10] }, area: null, board,
}

test('store: a run starts and ends through tick, the HUD shows it, the card follows the pause; a jump ends a run', async () => {
  setGroundLoader(async () => Object.assign(flatGround(10), { features: [LANE] }))
  attachGeometry(geometry)
  const store = useTestDrive.getState()
  store.open()
  const sim = (await whenReady())!
  assert.ok(challengeWatcher(), 'challenges built from the ground\'s features')
  assert.equal(useTestDrive.getState().challenge.boards.length, 1)
  assert.ok(near(sim.frame.position[1], SPOTS.yard.y, 0.05))

  // Coast north through both lines at about 36 km/h.
  sim.setSpeed(10)
  let sawRun = false, frames = 0
  while (useTestDrive.getState().challenge.results.length === 0 && frames < 600) {
    tick(1 / 60)
    frames++
    const run = useTestDrive.getState().challenge.run
    if (run) {
      sawRun = true
      assert.equal(run.title, 'Pothole lane')
      assert.ok(run.elapsed >= 0 && run.elapsed < 10)
    }
  }
  const ch = useTestDrive.getState().challenge
  assert.ok(sawRun, 'the HUD line showed the run')
  assert.equal(ch.results.length, 1)
  const result = ch.results[0]
  assert.ok(result.passed, result.reason)
  assert.equal(result.link, 'suspension')
  assert.ok(result.time > 2 && result.time < 5, `${result.time} s for 30 m`)
  assert.equal(ch.finished, result, 'shown as finished during the pause')
  assert.equal(ch.card, null, 'no card yet')
  for (let t = 0; t < CARD_PAUSE - 0.2; t += 1 / 60) tick(1 / 60)
  assert.equal(useTestDrive.getState().challenge.card, null)
  for (let t = 0; t < 0.4; t += 1 / 60) tick(1 / 60)
  // No card over the road while driving (2026-12-16): the HUD line goes, the result waits for the end of the drive.
  assert.equal(useTestDrive.getState().challenge.card, null, 'no card while driving')
  assert.equal(useTestDrive.getState().challenge.finished, null, 'the HUD line has gone')
  assert.equal(useTestDrive.getState().challenge.results.length, 1, 'the session keeps it')
  // Leave: the summary first (the view stays open), and its result opens the card.
  assert.equal(useTestDrive.getState().beforeLeave(), false, 'Leave shows the summary first')
  assert.equal(useTestDrive.getState().summary, true)
  assert.equal(useTestDrive.getState().paused, true, 'the drive waits behind the summary')
  useTestDrive.getState().showCard(0)
  assert.equal(useTestDrive.getState().challenge.card, result)
  useTestDrive.getState().dismissCard()
  assert.equal(useTestDrive.getState().beforeLeave(), true, 'Leave again leaves')
  useTestDrive.getState().dismissSummary()
  assert.equal(useTestDrive.getState().paused, false, 'keep driving')

  // A second run, cut short by a jump: no result, and the HUD clears.
  store.jumpTo('yard')
  sim.setSpeed(10)
  for (let i = 0; i < 90 && !useTestDrive.getState().challenge.run; i++) tick(1 / 60)
  for (let i = 0; i < 12; i++) tick(1 / 60)
  assert.ok(useTestDrive.getState().challenge.run, 'a second run started')
  store.recover()
  tick(1 / 60)
  assert.equal(useTestDrive.getState().challenge.run, null)
  assert.equal(challengeWatcher()!.status(), null)
  for (let i = 0; i < 300; i++) tick(1 / 60)
  assert.equal(useTestDrive.getState().challenge.results.length, 1, 'no result from the aborted run')
  store.close()
})

test('store: the challenges\' update is cheap next to the 3 ms physics budget', async () => {
  const store = useTestDrive.getState()
  store.open()
  const sim = (await whenReady())!
  sim.setSpeed(3)
  for (let i = 0; i < 60; i++) tick(1 / 60)
  const c = challengeWatcher()!
  const t0 = performance.now()
  for (let i = 0; i < 300; i++) c.update(sim.frame, sim.vehicle.contactPoint)
  const ms = (performance.now() - t0) / 300
  store.close()
  assert.ok(ms < 0.1, `${ms.toFixed(4)} ms a frame for the challenges`)
})

test('board quad: on the face plane, facing out along its normal, in glTF axes (x, z, −y)', () => {
  // Facing north (+Y build) is −Z in glTF; the reader looks south, so their right is west (−X).
  const q = boardQuad({ centre: [10, 20, 5], normal: [0, 1], width: 2, height: 1.2 })
  assert.deepEqual(q.position, [10, 5, -20])
  assert.ok(near(q.normal[0], 0) && near(q.normal[1], 0) && near(q.normal[2], -1))
  assert.ok(near(q.right[0], -1) && near(q.right[2], 0))
  // three's PlaneGeometry faces +Z with +X its right: rotated by `yaw` about +Y it must match normal and right.
  for (const n of [[0, 1], [1, 0], [-0.9848, 0.1736], [0.4671, -0.8842], [-0.6105, 0.792]]) {
    const b = boardQuad({ centre: [0, 0, 0], normal: n, width: 2, height: 1.2 })
    const s = Math.sin(b.yaw), c = Math.cos(b.yaw)
    assert.ok(near(s, b.normal[0], 1e-4) && near(c, b.normal[2], 1e-4), `normal for ${n}`)
    assert.ok(near(c, b.right[0], 1e-4) && near(-s, b.right[2], 1e-4), `right for ${n}`)
    // Right × up = the normal (counter-clockwise winding faces the reader).
    const [rx, , rz] = b.right
    assert.ok(near(-rz, b.normal[0], 1e-4) && near(rx, b.normal[2], 1e-4))
  }
  // Corners: 2 m wide, 1.2 m tall, all on the plane through the centre.
  const k = boardCorners(boardQuad({ centre: [-460, -487.357, 5.678], normal: [-0.9848, 0.1736], width: 2, height: 1.2 }))
  const p = boardQuad({ centre: [-460, -487.357, 5.678], normal: [-0.9848, 0.1736], width: 2, height: 1.2 })
  assert.ok(near(Math.hypot(k[1][0] - k[0][0], k[1][2] - k[0][2]), 2, 1e-9))
  assert.ok(near(k[3][1] - k[0][1], 1.2, 1e-9))
  for (const v of k) {
    const d = (v[0] - p.position[0]) * p.normal[0] + (v[1] - p.position[1]) * p.normal[1] + (v[2] - p.position[2]) * p.normal[2]
    assert.ok(near(d, 0, 1e-9))
  }
  // Seen from in front (along the normal), bottom-left to bottom-right goes to the reader's right.
  assert.ok((k[1][0] - k[0][0]) * p.right[0] + (k[1][2] - k[0][2]) * p.right[2] > 0)
})

test('board quad: every board of the export sits on its face plane and faces its approach', () => {
  const url = new URL('../world/export/features.json', import.meta.url)
  let features: Feature[]
  try { features = JSON.parse(readFileSync(url, 'utf8')).features } catch { return }
  const boards = features.filter((f) => f.kind === 'challenge')
  assert.ok(boards.length <= ATLAS_TILES, `${boards.length} boards fit the atlas`)
  for (const f of boards) {
    const q = boardQuad(f.board)
    assert.deepEqual(q.position, [f.board.centre[0], f.board.centre[2], -f.board.centre[1]])
    assert.ok(near(Math.hypot(...q.normal), 1, 1e-9))
    // The face plane is 2 cm in front of Blender's blank face and 1.5 cm behind the frame's lip: no shared depth.
    assert.ok(f.board.width === 2 && f.board.height === 1.2)
  }
})

test('board atlas: tiles keep the face\'s 5:3 shape, do not overlap, and fit; wrapping keeps words whole', () => {
  assert.ok(near(ATLAS.tileW / ATLAS.tileH, 2 / 1.2, 0.01))
  assert.ok(ATLAS_TILES >= 10)
  const seen: number[][] = []
  for (let i = 0; i < ATLAS_TILES; i++) {
    const [u0, v0, u1, v1] = atlasUv(i)
    assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0)
    for (const [a0, b0, a1, b1] of seen) assert.ok(u1 <= a0 + 1e-9 || u0 >= a1 - 1e-9 || v1 <= b0 + 1e-9 || v0 >= b1 - 1e-9, `tile ${i} overlaps`)
    seen.push([u0, v0, u1, v1])
  }
  const rows = wrap('The open differential spins the light wheel: low gear, gentle clutch.', 30, (s) => s.length)
  assert.ok(rows.length === 3 && rows.every((r) => r.length <= 30), rows.join('|'))
  assert.equal(rows.join(' '), 'The open differential spins the light wheel: low gear, gentle clutch.')
})
