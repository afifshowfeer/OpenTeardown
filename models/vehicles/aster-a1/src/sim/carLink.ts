/**
 * The page's side of the car's physics worker (perf revamp phase 6): stands in for the `TestDrive` the store drives
 * (`CarSim`, the part of it the page uses), sends each frame's inputs and commands, and keeps a copy of what the worker
 * sends back (the frame, the contact points, the movables, the drivetrain's figures).
 *
 * Timing: `update` sends this frame's inputs and returns at once; what the page reads is the newest frame the worker has
 * answered, normally the previous one (one frame more between a key and the picture than with the physics on the page;
 * PERF_PHYSICS_REVAMP.md asks for no more). Events from every answered frame are kept until the next `update`, so none
 * is lost when two answers come between frames. A command that puts the car somewhere new is counted (`movesSent`)
 * and the worker's frames say how many it has done (`movesSeen`): until then they still show the old place, as they
 * should; the store restarts its chase camera when the frame from the new place is in.
 *
 * A worker that has fallen behind is not given a message for every frame (packages/drive frameDebt.ts): the frame's time goes
 * along with the next. A command, or a change of the switches, always goes at once, so none is missed.
 */

import { FrameDebt } from '@openteardown/drive/sim/frameDebt.ts'
import { Dictionary, FramePacker } from '@openteardown/drive/sim/framePack.ts'
import { START_LIMIT_MS, type Port } from '@openteardown/drive/sim/workerPort.ts'
import { INPUTS, MOVES, type CarCommand, type CarStart, type FromWorker, type ToWorker } from './carProtocol.ts'
import type { Recording } from './bugRecorder.ts'
import type { DriveInputs, TestDriveEvent, TestDriveFrame } from './testDrive.ts'
import type { EngineState, Gear } from './drivetrain.ts'
import type { Load } from './mass.ts'
import type { MovableSpec } from '@openteardown/drive/world/ground.ts'
import type { WatchEvent } from './watchdog.ts'

/** The movables as the page reads them (movables.ts's `Movables`, or the worker's copy). */
export interface MovablesView {
  readonly specs: MovableSpec[]
  readonly count: number
  readonly home: Float64Array
  readonly place: Float64Array
  readonly moved: Uint8Array
  readonly hits: number
}

/** The simulation as the store uses it: a `TestDrive` on the page, or a `CarLink` to one in the worker. */
export interface CarSim {
  readonly frame: TestDriveFrame
  readonly inputs: DriveInputs
  timeScale: number
  paused: boolean
  readonly vehicle: { readonly contactPoint: Float64Array }
  readonly movables: MovablesView
  readonly drivetrain: { readonly state: EngineState; readonly gear: Gear; readonly rpm: number; readonly input: number }
  update(dt: number): void
  reset(x: number, y: number, heading: number): void
  ignition(): void
  selectGear(gear: Gear): unknown
  setLoad(load: Load): void
}

/** The most simulated time one frame may run, s: what the simulation itself allows (testDrive.ts `maxStep`). */
export const MOST_FRAME = 0.1

/** What carries the messages, and how long the worker may take to start (both shared at the join: packages/drive). */
export type { Port }
export { START_LIMIT_MS }

interface Mirror {
  done: number
  moves: number
  frame: TestDriveFrame
  contactPoint: Float64Array
  place: Float64Array
  moved: Uint8Array
  hits: number
  drivetrain: { state: EngineState; gear: Gear; rpm: number; input: number }
}

export class CarLink implements CarSim {
  readonly inputs: DriveInputs = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0, abs: true }
  timeScale = 1
  paused = false
  readonly frame: TestDriveFrame
  readonly vehicle: { readonly contactPoint: Float64Array }
  readonly movables: MovablesView
  /** Recordings from the worker's bug recorder (its watchdog's, and the ones asked for with `takeBug`). */
  onBug: ((rec: Recording, event: WatchEvent | undefined, asked: boolean) => void) | null = null
  /** Set when the worker fails after it started. */
  onError: ((message: string) => void) | null = null
  /** The worker reported an error, or its script failed, after it started. */
  failed = false

  private readonly port: Port
  private readonly mirror: Mirror
  private readonly packer: FramePacker
  private readonly size: number
  private readonly spare: Float64Array[] = []
  private queue: CarCommand[] = []
  /** Commands sent, and the count when the latest one that moves the car went. */
  private issued = 0
  private lastMove = 0
  /** Commands sent that put the car somewhere new. */
  movesSent = 0
  /** Time from sending a frame's inputs to its answer, ms (an average over the last second or so). */
  roundTripMs = 0
  /** Simulated time not sent yet, while the worker is behind. */
  private readonly debt = new FrameDebt(MOST_FRAME)
  /** The switches as last sent. */
  private readonly sent = { abs: true, timeScale: 1, paused: false }
  /**
   * How long the worker has left the page without an answer, ms: counted a frame at a time, a long one as a tenth of a
   * second, so a page that stood still itself (put away, or busy for seconds) does not take its worker for dead.
   */
  quietMs = 0
  private frameAt = 0
  private readonly sentAt: number[] = []
  private readonly pending: TestDriveEvent[] = []
  /** Frames answered and not read yet: the page reads them at a steady two frames behind (see `update`). */
  private readonly arrived: { buf: Float64Array; words: string[] | null }[] = []

  private constructor(port: Port, ready: Extract<FromWorker, { t: 'ready' }>) {
    this.port = port
    this.mirror = ready.sample as Mirror
    this.size = ready.size
    const dict = new Dictionary()
    dict.add(ready.words)
    this.packer = new FramePacker(ready.sample, { 'frame.events': { max: 32, template: { kind: '', index: 0, time: 0, speedKmh: 0, value: 0 } } }, dict)
    this.frame = this.mirror.frame
    this.frame.events.length = 0
    this.vehicle = { contactPoint: this.mirror.contactPoint }
    const m = this.mirror
    this.movables = { specs: ready.specs, count: ready.specs.length, home: ready.home, place: m.place, moved: m.moved, get hits() { return m.hits } }
    port.onmessage = (e) => this.receive(e.data as FromWorker)
    // A browser worker starts with onerror null; the tests' stand-in has none.
    if (port.onerror !== undefined) {
      port.onerror = (e) => {
        this.failed = true
        this.onError?.(e.message ?? 'the worker failed')
      }
    }
    // Two buffers go back and forth (one with the worker, one here), a third if the worker falls behind.
    this.spare.push(new Float64Array(this.size), new Float64Array(this.size))
  }

  /**
   * Starts the simulation in the worker behind `port`; resolves when it has answered with its first frame. Rejects, and
   * stops the worker, if it reports an error, its script fails to load, or it has not answered within `limitMs` (a
   * phone that ran short of memory can drop a worker without a word): the store then runs the physics on the page, so
   * the loading screen never waits for ever.
   */
  static open(port: Port, geometry: unknown, start: CarStart, worldUrl?: string, limitMs = START_LIMIT_MS): Promise<CarLink> {
    return new Promise((resolve, reject) => {
      let settled = false
      const fail = (why: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        port.onmessage = null
        if (port.onerror !== undefined) port.onerror = null
        port.terminate?.()
        reject(new Error(why))
      }
      const timer = setTimeout(() => fail(`no answer within ${limitMs / 1000} s`), limitMs)
      port.onmessage = (e) => {
        const m = e.data as FromWorker
        if (m.t === 'ready' && !settled) {
          settled = true
          clearTimeout(timer)
          resolve(new CarLink(port, m))
        } else if (m.t === 'error') fail(m.message)
      }
      if (port.onerror !== undefined) {
        port.onerror = (e) => fail(e.message ?? 'the worker script failed')
      }
      const init: ToWorker = { t: 'init', geometry, start, worldUrl }
      port.postMessage(init)
    })
  }

  get drivetrain() { return this.mirror.drivetrain }

  /** True from a command that moves the car until the worker's frame after it is in. */
  get behind() { return this.mirror.done < this.lastMove }
  /** Commands that put the car somewhere new done in the frame now held. */
  get movesSeen() { return this.mirror.moves }

  /**
   * One page frame: reads the worker's answers up to two frames back, then sends this frame's inputs. The answer to the
   * last frame comes back after about a frame (13 ms or more on a phone), sometimes before the next frame starts and
   * sometimes after; reading the newest answer made the car and the camera move in uneven steps (none, then two at
   * once), seen as the view shaking. Two frames back is the same every frame while the worker answers within two
   * frames, at the cost of one frame more lag (*provisional*).
   */
  update(dt: number) {
    const now = performance.now(), since = now - this.frameAt
    this.quietMs = this.sentAt.length ? this.quietMs + Math.min(100, since) : 0
    this.frameAt = now
    const arrived = this.arrived
    while (arrived.length > 0 && arrived.length + this.sentAt.length > 1) this.read(arrived.shift()!)
    const events = this.frame.events
    events.length = 0
    for (let i = 0; i < this.pending.length; i++) events.push(this.pending[i])
    this.pending.length = 0
    const i = this.inputs, sent = this.sent
    const own = this.paused || !(dt > 0) ? 0 : Math.min(MOST_FRAME, dt * this.timeScale)
    const switched = i.abs !== sent.abs || this.timeScale !== sent.timeScale || this.paused !== sent.paused
    if (!switched && !this.queue.length && this.debt.behind(this.sentAt, now)) {
      this.debt.keep(own)
      return
    }
    sent.abs = i.abs
    sent.timeScale = this.timeScale
    sent.paused = this.paused
    const more = this.debt.along(own, since)
    const buf = this.spare.pop() ?? new Float64Array(this.size)
    buf[INPUTS.dt] = more > 0 ? dt + more / this.timeScale : dt
    buf[INPUTS.throttle] = i.throttle
    buf[INPUTS.brake] = i.brake
    buf[INPUTS.clutch] = i.clutch
    buf[INPUTS.handbrake] = i.handbrake
    buf[INPUTS.steer] = i.steer
    buf[INPUTS.abs] = i.abs ? 1 : 0
    buf[INPUTS.timeScale] = this.timeScale
    buf[INPUTS.paused] = this.paused ? 1 : 0
    let cmds: CarCommand[] | undefined
    if (this.queue.length) {
      cmds = this.queue
      this.queue = []
    }
    const m: ToWorker = { t: 'update', buf, cmds }
    this.sentAt.push(now)
    this.port.postMessage(m, [buf.buffer])
  }

  reset(x: number, y: number, heading: number) { this.send({ c: 'reset', x, y, heading }) }
  ignition() { this.send({ c: 'ignition' }) }
  selectGear(gear: Gear) { this.send({ c: 'gear', gear }); return true }
  setLoad(load: Load) { this.send({ c: 'load', load }) }
  /** The scripted driver (timing runs): along the line through (xs, ys) at `kmh`; null stops it. */
  autodrive(xs: number[] | null, ys: number[] = [], kmh = 50) { this.send(xs ? { c: 'autodrive', xs, ys, kmh } : { c: 'autodriveStop' }) }
  /** Asks the worker's bug recorder for what it holds ("Report a bug"); it comes back through `onBug`. */
  takeBug(kind: string, extra: Record<string, unknown>) { this.send({ c: 'bug', kind, extra }) }

  close() {
    this.port.onmessage = null
    this.port.terminate?.()
  }

  private send(c: CarCommand) {
    this.queue.push(c)
    this.issued++
    if (MOVES.has(c.c)) {
      this.debt.clear()
      this.lastMove = this.issued
      this.movesSent++
    }
  }

  /** Takes an answered frame into the mirror the page reads. */
  private read(a: { buf: Float64Array; words: string[] | null }) {
    if (a.words) this.packer.dict.add(a.words)
    if (!a.buf[INPUTS.paused]) this.debt.took(Math.min(MOST_FRAME, a.buf[INPUTS.dt] * a.buf[INPUTS.timeScale]), a.buf[INPUTS.physicsMs])
    this.packer.unpack(a.buf, this.mirror, INPUTS.size, false)
    this.packer.appendList(a.buf, 'frame.events', this.pending, INPUTS.size)
    this.spare.push(a.buf)
  }

  private receive(m: FromWorker) {
    if (m.t === 'frame') {
      this.arrived.push({ buf: m.buf, words: m.words })
      this.quietMs = 0
      const sent = this.sentAt.shift()
      if (sent !== undefined) this.roundTripMs += (performance.now() - sent - this.roundTripMs) * 0.05
    } else if (m.t === 'bug') this.onBug?.(m.rec, m.event, m.asked)
    else if (m.t === 'error') {
      this.failed = true
      this.onError?.(m.message)
    }
  }
}
