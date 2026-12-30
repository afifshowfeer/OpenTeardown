/**
 * The page's side of the truck's physics worker (TRUCK.md phase 5, the join; the car's is aster-a1 carLink.ts). The page
 * keeps a truck of its own (`truck`) that never steps while driving: each answered frame is copied into it (its state
 * buffer and what a step leaves outside it, truckFrame.ts), so everything on the page that reads the truck (the pose, the
 * dashboard, the gate, the sound, the readouts, the replay) reads it as before. The driver's controls go the other way
 * (`controls`, written by the page's driver each frame).
 *
 * Timing, as the car's: `update` sends this frame's steps and controls and returns at once; what the page reads is the
 * answer two frames back (the same every frame while the worker answers within two frames; the car's view shook on
 * phones when the page read whichever answer had come). A command that puts the truck somewhere new is done on the page's
 * truck at once (so it is drawn there) and sent; the worker's answers to frames sent before it are dropped.
 *
 * A worker that has fallen behind is not given a message for every frame (packages/drive frameDebt.ts): the frame's steps go
 * along with the next. A command, or a change of a switch or button, always goes at once, so none is missed.
 *
 * Each answered frame goes to `sink` as it is read: `before` with the page's truck as it stood (the replay's snapshot),
 * then `after` with the truck as the worker left it, the steps run, what was said and whether the frame may be recorded
 * (not the first after a move: the page's truck stood where the page put it, not exactly where the worker did).
 */

import { FrameDebt } from '@openteardown/drive/sim/frameDebt.ts'
import { Dictionary, type FramePacker } from '@openteardown/drive/sim/framePack.ts'
import { START_LIMIT_MS, type Port } from '@openteardown/drive/sim/workerPort.ts'
import { newControls, packControls, type Controls } from './contracts.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'
import { Truck, type StartOptions, type TruckOptions } from './truck.ts'
import type { SoundEvents } from './truckSound.ts'
import { ownSurfaces, truckPacker, truckView, type TruckView } from './truckFrame.ts'
import { CONTROLS_AT, FRAME_AT, HEAD, SOUNDS_AT, type FromWorker, type ToWorker, type TruckCommand } from './truckProtocol.ts'

export interface LinkSink {
  /** The frame's sounds are added here. */
  sounds: SoundEvents | null
  before(t: Truck): void
  after(t: Truck, from: number, steps: number, said: string[] | null, record: boolean): void
}

interface Answer { buf: Float64Array; words: string[] | null; said: string[] | null }

/** The most body steps one frame runs, as on the page (driveStore.ts `MOST_STEPS`). */
const MOST_STEPS = 100
/** The controls that are switches and buttons: a change of one is a press, which must not be missed. */
const SWITCHES = [
  'range', 'split', 'engineBrake', 'parkBrake', 'locks', 'frontDrive', 'handThrottle', 'key', 'horn', 'lamps', 'assist', 'autoShift',
  'autoHold', 'antiStall',
] as const satisfies readonly (keyof Controls)[]

export class TruckLink {
  /** The page's truck: what the worker's frames are copied into; and how it was built. */
  truck: Truck
  options: TruckOptions
  /** What the page's driver writes each frame; sent with it. */
  readonly controls: Controls = newControls()
  /** The worker's steps' time a frame, ms (as it sends it). */
  physicsMs = 0
  /** Time from sending a frame to its answer, ms (an average over the last second or so). */
  roundTripMs = 0
  sink: LinkSink | null = null
  onError: ((message: string) => void) | null = null
  failed = false

  private readonly port: Port
  /** A frame's length: the truck's buffer changes with its ballast. */
  private size: number
  private readonly dict = new Dictionary()
  private packer: FramePacker
  private view: TruckView
  private readonly spare: Float64Array[] = []
  private queue: TruckCommand[] = []
  /** Commands sent that put the truck somewhere new, and the ones the page has seen done. */
  private movesSent = 0
  private movesRead = 0
  private readonly sentAt: number[] = []
  private readonly arrived: Answer[] = []
  /** Body steps not sent yet, while the worker is behind. */
  private readonly debt = new FrameDebt(MOST_STEPS, true)
  /** The switches as last sent. */
  private readonly sent = new Float64Array(SWITCHES.length).fill(NaN)
  /**
   * How long the worker has left the page without an answer, ms: counted a frame at a time, a long one as a tenth of a
   * second, so a page that stood still itself (put away, or busy for seconds) does not take its worker for dead.
   */
  quietMs = 0
  private frameAt = 0

  private constructor(port: Port, size: number, options: TruckOptions) {
    this.port = port
    this.size = size
    this.options = options
    this.truck = this.makeTruck(options)
    this.view = truckView(this.truck)
    this.packer = truckPacker(this.view, this.dict)
    if (FRAME_AT + this.packer.size !== size) throw new Error(`the worker's frame is ${size} long, the page's ${FRAME_AT + this.packer.size}`)
    port.onmessage = (e) => this.receive(e.data as FromWorker)
    if (port.onerror !== undefined) {
      port.onerror = (e) => {
        this.failed = true
        this.onError?.(e.message ?? 'the worker failed')
      }
    }
    this.spare.push(new Float64Array(size), new Float64Array(size))
  }

  /**
   * Starts the truck in the worker behind `port`; resolves when it is ready. Rejects, and stops the worker, if it reports
   * an error, its script fails, or it has not answered within `limitMs`: the store then runs the truck on the page.
   */
  static open(port: Port, options: TruckOptions, worldUrl?: string, limitMs = START_LIMIT_MS): Promise<TruckLink> {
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
          try {
            resolve(new TruckLink(port, m.size, options))
          } catch (err) {
            port.terminate?.()
            reject(err)
          }
        } else if (m.t === 'error') fail(m.message)
      }
      if (port.onerror !== undefined) port.onerror = (e) => fail(e.message ?? 'the worker script failed')
      const init: ToWorker = { t: 'init', options, worldUrl }
      port.postMessage(init)
    })
  }

  /** True from a command that moves the truck until the worker's frame after it is read. */
  get behind() { return this.movesRead < this.movesSent }

  /** One page frame: reads the answers up to two frames back, then sends this frame's steps and controls. */
  update(steps: number) {
    const now = performance.now(), since = now - this.frameAt
    this.quietMs = this.sentAt.length ? this.quietMs + Math.min(100, since) : 0
    this.frameAt = now
    const arrived = this.arrived
    while (arrived.length > 0 && arrived.length + this.sentAt.length > 1) this.read(arrived.shift()!)
    let switched = false
    for (let i = 0; i < SWITCHES.length; i++) if (this.controls[SWITCHES[i]] !== this.sent[i]) switched = true
    if (!switched && !this.queue.length && this.debt.behind(this.sentAt, now)) {
      this.debt.keep(steps)
      return
    }
    for (let i = 0; i < SWITCHES.length; i++) this.sent[i] = this.controls[SWITCHES[i]]
    const buf = this.spare.pop() ?? new Float64Array(this.size)
    buf[HEAD.steps] = steps + this.debt.along(steps, since)
    packControls(this.controls, buf, CONTROLS_AT)
    let cmds: TruckCommand[] | undefined
    if (this.queue.length) {
      cmds = this.queue
      this.queue = []
    }
    const m: ToWorker = { t: 'update', buf, cmds }
    this.sentAt.push(now)
    this.port.postMessage(m, [buf.buffer])
  }

  /** Reads every answer already in (before a replay takes the page's truck). */
  flush() {
    while (this.arrived.length) this.read(this.arrived.shift()!)
  }

  /** A new truck (ballast, cold start): on the page at once, in the worker with the next frame. */
  build(options: TruckOptions) {
    this.options = options
    this.truck = this.makeTruck(options)
    this.view = truckView(this.truck)
    this.packer = truckPacker(this.view, this.dict)
    this.size = FRAME_AT + this.packer.size
    this.spare.length = 0
    this.send({ c: 'build', options })
  }

  /** The truck put at (x, y) facing `heading` (the sim's): on the page at once, in the worker with the next frame. */
  reset(ground: Ground, x: number, y: number, heading: number, o: StartOptions) {
    this.truck.reset(ground, x, y, heading, o)
    this.send({ c: 'reset', x, y, heading, o: { ...o } })
  }

  /** Takes over a truck of the same build that the page has driven until now, as it stands or drives (its snapshot). */
  goOn(state: Float64Array) {
    this.truck.restore(state)
    this.queue.push({ c: 'goOn', state })
  }

  close() {
    this.port.onmessage = null
    this.port.terminate?.()
  }

  private makeTruck(options: TruckOptions) {
    const t = new Truck(options)
    ownSurfaces(t)
    return t
  }

  private send(c: TruckCommand) {
    this.debt.clear()
    this.queue.push(c)
    this.movesSent++
  }

  /** Takes an answered frame into the page's truck (or drops it, if it was made before the latest move). */
  private read(a: Answer) {
    const buf = a.buf
    if (a.words) this.dict.add(a.words)
    const moves = buf[HEAD.moves]
    if (moves < this.movesSent) {
      if (buf.length === this.size) this.spare.push(buf)
      return
    }
    const first = moves > this.movesRead
    this.movesRead = moves
    const t = this.truck, sink = this.sink
    if (sink && !first) sink.before(t)
    const from = t.time
    this.packer.unpack(buf, this.view, FRAME_AT)
    t.restored()
    this.physicsMs = buf[HEAD.physicsMs]
    this.debt.took(buf[HEAD.steps], this.physicsMs)
    sink?.sounds?.addFrom(buf, SOUNDS_AT)
    sink?.after(t, from, buf[HEAD.steps], a.said, !first)
    this.spare.push(buf)
  }

  private receive(m: FromWorker) {
    if (m.t === 'frame') {
      this.arrived.push({ buf: m.buf, words: m.words, said: m.said })
      this.quietMs = 0
      const sent = this.sentAt.shift()
      if (sent !== undefined) this.roundTripMs += (performance.now() - sent - this.roundTripMs) * 0.05
    } else if (m.t === 'error') {
      this.failed = true
      this.onError?.(m.message)
    }
  }
}
