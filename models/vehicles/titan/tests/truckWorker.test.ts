/**
 * The truck in task 10's physics worker (TRUCK.md phase 5, the join: "both vehicles in task 10's worker, to the last
 * digit"). A drive on the island (the hill climb on Automatic, a reset to the rock crawl on Helped, a new truck with full
 * ballast put on the long straight, the key off and on at the end; frame times wandering as a phone's do) is run three ways,
 * frame by frame:
 *
 * - as the test drive runs it on the page (driveStore.ts `tick`: the controls in, the body steps, the sounds and the
 *   messages after each step);
 * - the worker's own `TruckCore`, on the test's thread;
 * - `TruckLink` (the page's side) to a `TruckCore` in a Node worker thread, every frame's numbers carried both ways.
 *
 * Every number of every frame must be equal (Object.is), and the messages and sounds the same. The page's truck must read
 * as the worker's in every field the page can read (truckFrame.ts `WORKER_ONLY` apart), the page reads the answer made
 * two frames before, and the replay recorded on the page from the worker's frames plays back to the last digit.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'
import type { Port } from '@openteardown/drive/sim/workerPort.ts'
import { Truck, type StartOptions, type TruckOptions } from '../src/sim/truck.ts'
import { BODY_STEP, CONTROL_KEYS, packControls, unpackControls } from '../src/sim/contracts.ts'
import { Assist } from '../src/sim/assists.ts'
import { stepsFor } from '../src/sim/driveHand.ts'
import { Recording } from '../src/sim/driveRecord.ts'
import { readout } from '../src/sim/driveStore.ts'
import { SOUND_KEYS, SoundEvents } from '../src/sim/truckSound.ts'
import { TruckMessages } from '../src/sim/truckMessages.ts'
import { ownSurfaces, truckPacker, truckView, WORKER_ONLY } from '../src/sim/truckFrame.ts'
import { TruckCore } from '../src/sim/truckWorkerCore.ts'
import { TruckLink } from '../src/sim/truckLink.ts'
import { FRAME_AT, HEAD, SOUNDS_AT, type TruckCommand } from '../src/sim/truckProtocol.ts'
import { island, TERRAIN_DIR } from './bench/islandDrives.ts'
import { jobs } from './bench/proofDrives.ts'
import { lineAt, Pilot } from './bench/lib/pilot.ts'

const T = island()
const OPTIONS: TruckOptions = { ballast: 0, startCold: false }

interface Frame { steps: number; controls: Float64Array; cmds?: TruckCommand[] }
interface Reference { frames: Frame[]; states: Float64Array[]; said: string[][]; sounds: Float64Array[]; times: number[] }

/** Where a job's line starts, facing along it. */
function startOf(name: string, level: number) {
  const j = jobs(level).find((x) => x.name === name)
  assert.ok(j, `no drive called ${name}`)
  const a = lineAt(j.line, 1), b = lineAt(j.line, 6)
  return { j, x: a[0], y: a[1], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) }
}

/**
 * The drive, as the store runs it on the page: each frame's steps (from a wandering frame time), the pilot's controls
 * (made from the truck as it stands, as the page's driver makes them) and the commands; the truck after each frame.
 */
function reference(): Reference {
  const out: Reference = { frames: [], states: [], said: [], sounds: [], times: [] }
  let seed = 11
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const carry = { t: 0 }
  const sounds = new SoundEvents(), messages = new TruckMessages()
  let t = new Truck(OPTIONS)
  let pilot: Pilot | null = null
  const legs = [
    { at: 0, name: 'hill_climb', level: Assist.automatic, build: null as TruckOptions | null },
    { at: 420, name: 'rock crawl, easy line', level: Assist.helped, build: null },
    { at: 800, name: 'long_straight', level: Assist.automatic, build: { ballast: 2, startCold: false } },
  ]
  for (let i = 0; i < 1100; i++) {
    const cmds: TruckCommand[] = []
    const leg = legs.find((l) => l.at === i)
    if (leg) {
      if (leg.build) {
        cmds.push({ c: 'build', options: leg.build })
        t = new Truck(leg.build)
        sounds.reset(t)
        messages.reset(t)
      }
      const s = startOf(leg.name, leg.level)
      const o: StartOptions = { assist: leg.level, frontDrive: s.j.o.frontDrive ?? 0 }
      cmds.push({ c: 'reset', x: s.x, y: s.y, heading: s.heading, o })
      t.reset(T, s.x, s.y, s.heading, o)
      sounds.reset(t)
      messages.reset(t)
      t.controls.frontDrive = s.j.o.frontDrive ?? 0
      t.controls.locks = s.j.o.locks ?? 0
      pilot = new Pilot(t, s.j.line, { kmh: s.j.o.kmh, startGear: s.j.o.startGear ?? 0, topGear: s.j.o.topGear ?? 18, lateral: s.j.o.lateral ?? 1.8 })
    }
    const dt = 1 / 60 + (rand() - 0.5) * 0.012 + (i % 97 === 0 ? 0.05 : 0)
    const steps = Math.min(100, stepsFor(dt, carry))
    pilot!.drive(steps * BODY_STEP)
    // Things to be told: a lock in on the crawl; the key off near the end, then held to start again.
    if (i >= 600 && i < 800) t.controls.locks = 2
    if (i >= 1000 && i < 1030) t.controls.key = 0
    else if (i >= 1030 && i < 1060) t.controls.key = 2
    const controls = new Float64Array(CONTROL_KEYS.length)
    packControls(t.controls, controls)
    sounds.clear()
    const said: string[] = []
    for (let k = 0; k < steps; k++) {
      t.step(T)
      sounds.take(t)
      messages.after(t, (s) => said.push(s))
    }
    const sb = new Float64Array(SOUND_KEYS.length)
    sounds.pack(sb, 0)
    out.frames.push({ steps, controls, cmds: cmds.length ? cmds : undefined })
    out.states.push(t.buffer.slice())
    out.said.push(said)
    out.sounds.push(sb)
    out.times.push(t.time)
  }
  return out
}

function same(a: Float64Array, b: Float64Array, what: string, skip = -1) {
  assert.equal(a.length, b.length, `${what}: lengths`)
  for (let i = 0; i < a.length; i++) if (i !== skip && !Object.is(a[i], b[i])) assert.fail(`${what}: slot ${i} differs, ${a[i]} against ${b[i]}`)
}

/** Every field of `a` (a truck) that `b` reads differently, outside `WORKER_ONLY`. */
function differences(a: unknown, b: unknown): string[] {
  const seen = new Set<unknown>()
  const out: string[] = []
  const skip = (p: string) => WORKER_ONLY.some((r) => r.test(p))
  const walk = (x: unknown, y: unknown, path: string, depth: number) => {
    if (depth > 6 || x === null || typeof x !== 'object' || seen.has(x) || x === T) return
    seen.add(x)
    if (ArrayBuffer.isView(x)) {
      const xa = x as unknown as ArrayLike<number>, ya = y as ArrayLike<number> | undefined
      for (let i = 0; i < xa.length; i++) if (!Object.is(xa[i], ya?.[i])) return void out.push(`${path}[${i}] ${xa[i]} against ${ya?.[i]}`)
      return
    }
    for (const k of Object.keys(x)) {
      const p = path ? `${path}.${k}` : k
      if (skip(p)) continue
      const v = (x as Record<string, unknown>)[k], w = (y as Record<string, unknown> | undefined)?.[k]
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
        if (!Object.is(v, w)) out.push(`${p} ${v} against ${w}`)
      } else if (typeof v === 'object') walk(v, w, p, depth + 1)
    }
  }
  walk(a, b, '', 0)
  return out
}

const REF = reference()

test('truck worker: the core runs the truck as the store does on the page, and the page reads it whole', () => {
  const core = new TruckCore(T, OPTIONS)
  const pageTruck = (o: TruckOptions) => {
    const p = new Truck(o)
    ownSurfaces(p)
    return p
  }
  let page = pageTruck(OPTIONS)
  let pageView = truckView(page)
  const unpack = truckPacker(pageView)
  let unpacker = unpack
  const words: string[] = []
  let checked = 0
  for (let k = 0; k < REF.frames.length; k++) {
    const f = REF.frames[k]
    const before = core.truck
    // The commands first: a new truck's frame is longer (truckLink.ts makes its frame after its own new truck).
    for (const c of f.cmds ?? []) core.command(c)
    const buf = new Float64Array(core.size)
    buf[HEAD.steps] = f.steps
    buf.set(f.controls, HEAD.size)
    const { words: w, said } = core.update(buf)
    if (w) words.push(...w)
    same(core.truck.buffer, REF.states[k], `frame ${k}`)
    assert.deepEqual(said ?? [], REF.said[k], `frame ${k} said`)
    same(buf.subarray(SOUNDS_AT, SOUNDS_AT + SOUND_KEYS.length), REF.sounds[k], `frame ${k} sounds`)
    // A new truck (the ballast): the page makes one too, its packer on the same dictionary (truckLink.ts does the same).
    if (core.truck !== before) {
      page = pageTruck({ ballast: 2, startCold: false })
      pageView = truckView(page)
      unpacker = truckPacker(pageView, unpack.dict)
    }
    // Every 25th frame into the page's truck, which must then read as the worker's in every field.
    if (k % 25 === 0) {
      unpacker.dict.add(words.splice(0))
      unpacker.unpack(buf, pageView, FRAME_AT)
      page.restored()
      assert.deepEqual(differences(core.truck, page), [], `frame ${k}: the page's truck reads as the worker's`)
      assert.deepEqual(readout(page), readout(core.truck), `frame ${k} readout`)
      checked++
    }
  }
  assert.ok(checked >= 40)
  const said = REF.said.flat(), heard = REF.sounds.reduce((n, b) => n + b.reduce((a, v) => a + (v > 0 ? 1 : 0), 0), 0)
  assert.ok(said.length >= 2, `said: ${said.join(' / ')}`)
  assert.ok(heard >= 20, `${heard} sounds`)
  assert.ok(core.truck.speedKmh > 5, `driving at the end: ${core.truck.speedKmh.toFixed(1)} km/h`)
})

test('truck worker: the same drive to the last digit in a worker thread, read two frames behind, replayed on the page', async () => {
  const core = new TruckCore(T, OPTIONS)
  const worker = new Worker(new URL('./helpers/truckWorkerNode.ts', import.meta.url), { execArgv: ['--experimental-strip-types', '--no-warnings'] })
  let got: Float64Array | null = null
  let gotSaid: string[] | null = null
  let wake: (() => void) | null = null
  const port: Port & { onmessage: ((e: { data: unknown }) => void) | null } = {
    onmessage: null,
    postMessage: (m, tr) => worker.postMessage(m, tr as ArrayBuffer[]),
    terminate: () => { void worker.terminate() },
  }
  worker.on('message', (data: { t: string; buf?: Float64Array; said?: string[] | null }) => {
    if (data.t === 'frame') {
      got = data.buf!.slice()
      gotSaid = data.said ?? null
    }
    port.onmessage?.({ data })
    wake?.()
  })
  try {
    const link = await TruckLink.open(port, OPTIONS, TERRAIN_DIR)
    // The page's replay, recorded from the frames as the page reads them (driveStore.ts does the same).
    let recording = new Recording(link.truck.buffer.length)
    const pageSounds = new SoundEvents()
    let pageSaid: string[] = []
    link.sink = {
      sounds: pageSounds,
      before: (t) => recording.before(t),
      after: (t, from, steps, said, record) => {
        if (record) recording.add(from, steps, t.controls)
        if (said) pageSaid.push(...said)
      },
    }
    let lastMove = -1
    for (let k = 0; k < REF.frames.length; k++) {
      const f = REF.frames[k]
      for (const c of f.cmds ?? []) {
        if (c.c === 'build') {
          link.build(c.options)
          recording = new Recording(link.truck.buffer.length)
        } else if (c.c === 'reset') {
          link.reset(T, c.x, c.y, c.heading, c.o)
          recording.clear()
        }
        lastMove = k
      }
      unpackControls(f.controls, 0, link.controls)
      got = null
      const answered = new Promise<void>((r) => { wake = r })
      link.update(f.steps)
      // What the page reads now is the answer to the frame two before (none from before a move).
      if (k - 2 >= 0 && k - 2 >= lastMove) same(link.truck.buffer, REF.states[k - 2], `frame ${k}: the page reads frame ${k - 2}`)
      await answered
      for (const c of f.cmds ?? []) core.command(c)
      const mine = new Float64Array(core.size)
      mine[HEAD.steps] = f.steps
      mine.set(f.controls, HEAD.size)
      const { said } = core.update(mine)
      same(got!, mine, `frame ${k}: the worker's frame`, HEAD.physicsMs)
      assert.deepEqual(gotSaid, said, `frame ${k}: said`)
    }
    // The last answers read, then a replay on the page's truck back to 2 s after the last new truck: frame for frame as driven.
    link.update(0)
    await new Promise((r) => setTimeout(r, 50))
    link.flush()
    const end = REF.frames.length - 1
    same(link.truck.buffer, REF.states[end], 'the page holds the last frame')
    const j = lastMove + 120
    assert.ok(j > lastMove + 2)
    recording.seek(link.truck, T, REF.times[j])
    // All but the step the chassis last gathered the solids near it (`solidsAt`): a snapshot put back gathers them again
    // at the next step, on the main thread as here (chassis.ts `restored`), with the same solids and the same physics.
    const solidsAt = (link.truck.chassis as unknown as { scalars: Float64Array }).scalars.byteOffset / 8 + 2
    same(link.truck.buffer, REF.states[j], `the page's replay at frame ${j}`, solidsAt)
    const expected = REF.said.slice(lastMove).flat()
    assert.deepEqual(pageSaid.slice(-expected.length), expected, 'the page was told what the worker said')
    link.close()
  } finally {
    await worker.terminate()
  }
})

test('truck worker: a frame carries the truck in about 28,000 numbers', () => {
  const core = new TruckCore(T, OPTIONS)
  const page = new Truck(OPTIONS)
  assert.equal(core.size, FRAME_AT + truckPacker(truckView(page)).size)
  assert.ok(core.size - FRAME_AT - page.buffer.length < 2000, `${core.size - FRAME_AT - page.buffer.length} beside the state buffer`)
})
