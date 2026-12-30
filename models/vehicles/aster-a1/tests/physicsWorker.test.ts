/**
 * The physics in a worker (perf revamp phase 6, PERF_PHYSICS_REVAMP section 8 session 7): the same drive gives the same
 * result to the last digit in the worker as on the page. A drive on the island (a start, the scripted driver along the
 * forest trail, a reset to the long straight, gears, the player's own inputs with the frame time wandering, a pause and
 * slow motion) is run three ways, frame by frame:
 *
 * - a `TestDrive` driven as the store drives it on the page (inputs set, `update(dt)`), for the part with no driver;
 * - the worker's own `CarCore`, here on the test's thread;
 * - `CarLink` (the page's side) to a `CarCore` in a Node worker thread, every frame's numbers carried both ways.
 *
 * Every number of every frame must be equal (Object.is: the same bits, NaN included). And the timing: what the page reads
 * in a frame is always the answer made two frames before, however soon the worker answers (no uneven steps: the view
 * shook on phones when the page read whichever answer had come).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { CarLink, type Port } from '../src/sim/carLink.ts'
import { INPUTS, type CarCommand, type CarStart } from '../src/sim/carProtocol.ts'
import { carOut, carPacker, CarCore } from '../src/sim/carWorkerCore.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const ground = loadTerrainFromDir(EXPORT, false)
const road = (name: string) => {
  const r = ground.roads.find((x) => x.name === name)!
  return { xs: Array.from(r.x), ys: Array.from(r.y) }
}

/** The drive: each frame's time, inputs and commands (frame times wander as a phone's do; a fixed pseudo-random walk). */
function script() {
  const frames: { dt: number; inputs: number[]; cmds?: CarCommand[] }[] = []
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const trail = road('forest_trail'), straight = road('long_straight')
  for (let i = 0; i < 900; i++) {
    const dt = 1 / 60 + (rand() - 0.5) * 0.012 + (i % 97 === 0 ? 0.05 : 0)
    // throttle, brake, clutch, handbrake, steer, abs, timeScale, paused
    let inputs = [0, 0, 0, 0, 0, 1, 1, 0]
    let cmds: CarCommand[] | undefined
    if (i === 0) cmds = [{ c: 'autodrive', ...trail, kmh: 45 }]
    if (i === 400) cmds = [{ c: 'reset', x: straight.xs[10], y: straight.ys[10], heading: along(straight, 10) }]
    if (i === 500) cmds = [{ c: 'gear', gear: 1 }]
    if (i >= 400) {
      const t = i - 400
      inputs = [t > 90 ? Math.min(1, 0.3 + (t - 90) / 80) : 0, t > 700 ? 0.6 : 0, t < 100 ? 1 : Math.max(0, 1 - (t - 100) / 80), 0,
        Math.sin(t / 50) * 0.05, 1, t > 300 && t < 340 ? 0.25 : 1, t > 360 && t < 380 ? 1 : 0]
    }
    if (i === 600) cmds = [{ c: 'gear', gear: 2 }]
    frames.push({ dt, inputs, cmds })
  }
  return frames
}

const along = (r: { xs: number[]; ys: number[] }, i: number) => Math.atan2(r.ys[i + 1] - r.ys[i], r.xs[i + 1] - r.xs[i])
const STRAIGHT = road('long_straight')
/** On the long straight, facing along it (where the second half of the drive is reset to). */
const START: CarStart = { x: STRAIGHT.xs[10], y: STRAIGHT.ys[10], heading: along(STRAIGHT, 10), load: 'driver', bugs: false }

/** A frame's buffer: the inputs at its head, as `CarLink.update` writes them. */
function head(buf: Float64Array, f: ReturnType<typeof script>[number]) {
  buf[INPUTS.dt] = f.dt
  const [throttle, brake, clutch, handbrake, steer, abs, timeScale, paused] = f.inputs
  buf[INPUTS.throttle] = throttle; buf[INPUTS.brake] = brake; buf[INPUTS.clutch] = clutch; buf[INPUTS.handbrake] = handbrake
  buf[INPUTS.steer] = steer; buf[INPUTS.abs] = abs; buf[INPUTS.timeScale] = timeScale; buf[INPUTS.paused] = paused
}

/** Fails where two buffers differ, but for the slot `but` (a time the clock gave). */
function same(a: Float64Array, b: Float64Array, what: string, but = -1) {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) if (i !== but && !Object.is(a[i], b[i])) assert.fail(`${what}: slot ${i} differs, ${a[i]} against ${b[i]}`)
}

test('physics worker: the same drive to the last digit in a worker thread as on this thread', async () => {
  const frames = script()
  const here = new CarCore(new TestDrive(geometry, ground, START), START)
  // The strings' numbers follow the order they were first met: this side meets them as the worker does.
  here.sample()
  const worker = new Worker(new URL('./helpers/carWorkerNode.ts', import.meta.url), { execArgv: ['--experimental-strip-types', '--no-warnings'] })
  let got: Float64Array | null = null
  let wake: (() => void) | null = null
  const port: Port & { onmessage: ((e: { data: unknown }) => void) | null } = {
    onmessage: null,
    postMessage: (m, t) => worker.postMessage(m, t as ArrayBuffer[]),
    terminate: () => { void worker.terminate() },
  }
  worker.on('message', (data: { t: string; buf?: Float64Array }) => {
    // A copy of what came, before the page's side takes the buffer back for its next frame.
    if (data.t === 'frame') got = data.buf!.slice()
    port.onmessage?.({ data })
    wake?.()
  })
  try {
    const link = await CarLink.open(port, geometry, START, EXPORT)
    const send = (c: CarCommand) => {
      if (c.c === 'autodrive') link.autodrive(c.xs, c.ys, c.kmh)
      else if (c.c === 'reset') link.reset(c.x, c.y, c.heading)
      else if (c.c === 'ignition') link.ignition()
      else if (c.c === 'gear') link.selectGear(c.gear)
    }
    const mine = new Float64Array(here.size)
    let events = 0
    // Each frame's result on this thread, and the frames whose commands moved the car.
    const made: { x: number; time: number; throttle: number }[] = []
    const moved: boolean[] = []
    for (let k = 0; k < frames.length; k++) {
      const f = frames[k]
      for (const c of f.cmds ?? []) send(c)
      const [throttle, brake, clutch, handbrake, steer, abs, timeScale, paused] = f.inputs
      Object.assign(link.inputs, { throttle, brake, clutch, handbrake, steer, abs: abs !== 0 })
      link.timeScale = timeScale
      link.paused = paused !== 0
      got = null
      const answered = new Promise<void>((r) => { wake = r })
      link.update(f.dt)
      events += link.frame.events.length
      // What the page reads now is the answer made two frames ago (the start before that).
      if (k >= 2) {
        const then = made[k - 2]
        assert.ok(Object.is(link.frame.position[0], then.x) && Object.is(link.frame.time, then.time), `frame ${k} read`)
        assert.equal(link.frame.pedals.throttle, then.throttle)
      }
      moved[k] = (f.cmds ?? []).some((c) => c.c === 'reset' || c.c === 'autodrive')
      assert.equal(link.behind, moved[k] || (k > 0 && moved[k - 1]), `frame ${k} behind`)
      head(mine, f)
      here.update(mine, f.cmds)
      await answered
      same(got!, mine, `frame ${k}`, INPUTS.physicsMs)
      made[k] = { x: here.sim.frame.position[0], time: here.sim.frame.time, throttle: here.sim.frame.pedals.throttle }
    }
    const fr = here.sim.frame
    assert.ok(fr.time > 12, `drove ${fr.time.toFixed(1)} s`)
    assert.ok(Math.hypot(fr.velocity[0], fr.velocity[1]) > 1, `moving at the end: ${fr.engine}, gear ${fr.gear}, ${fr.speed.toFixed(1)} m/s`)
    assert.ok(events > 0, 'events came through')
    link.close()
  } finally {
    await worker.terminate()
  }
})

test('physics worker: the core runs the car as the store does on the page', () => {
  const plain = new TestDrive(geometry, ground, START)
  const core = new CarCore(new TestDrive(geometry, ground, START), START)
  plain.setLoad(START.load)
  const packer = carPacker(carOut(plain))
  const a = new Float64Array(packer.size), b = new Float64Array(packer.size)
  const corePacker = carPacker(carOut(core.sim))
  const buf = new Float64Array(core.size)
  // The engine started first (in the drive it is still running from the scripted driver's part).
  plain.ignition()
  core.update(buf, [{ c: 'ignition' }])
  plain.update(buf[INPUTS.dt])
  const frames = script().slice(401)
  for (let k = 0; k < frames.length; k++) {
    const f = frames[k]
    for (const c of f.cmds ?? []) if (c.c === 'gear') plain.selectGear(c.gear)
    const [throttle, brake, clutch, handbrake, steer, abs, timeScale, paused] = f.inputs
    Object.assign(plain.inputs, { throttle, brake, clutch, handbrake, steer, abs: abs !== 0 })
    plain.timeScale = timeScale
    plain.paused = paused !== 0
    plain.update(f.dt)
    head(buf, f)
    core.update(buf, f.cmds)
    packer.pack(carOut(plain), a)
    corePacker.pack(carOut(core.sim), b)
    same(a, b, `frame ${k}`)
  }
  assert.ok(plain.frame.engine === 'running' && plain.frame.speed > 1, `driven: ${plain.frame.engine}, ${plain.frame.speed.toFixed(1)} m/s`)
})
