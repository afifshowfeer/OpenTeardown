/**
 * The car's simulation as the physics worker runs it (perf revamp phase 6), whatever carries the messages: the browser's
 * Web Worker (`carWorker.ts`) or, in the tests, a Node worker thread. It owns the `TestDrive`, takes each frame's inputs
 * and commands from the page, runs the frame and packs what the page reads (`CarOut`) into the buffer the inputs came in.
 * The scripted driver (`autodrive.ts`), the bug recorder and its watchdog run here too, beside the simulation they watch.
 *
 * Decision 13 (PERF_PHYSICS_REVAMP.md): what is the car's own is kept to this file and `carLink.ts` (the page's side);
 * `framePack.ts` and the message shapes below carry nothing of the car, so the truck's simulation joins the worker
 * through the same two kinds of file.
 */

import { AutoDrive, makePath } from './autodrive.ts'
import { Recorder, type Recording } from './bugRecorder.ts'
import type { Gear } from './drivetrain.ts'
import { FramePacker } from '@openteardown/drive/sim/framePack.ts'
import type { TestDrive } from './testDrive.ts'
import { Watchdog, type WatchEvent } from './watchdog.ts'
import { INPUTS, MOVES, type CarCommand, type CarStart } from './carProtocol.ts'

/** Events kept from one frame (more are dropped: a frame holds a handful at most). */
const MAX_EVENTS = 32
const EVENT = { kind: '', index: 0, time: 0, speedKmh: 0, value: 0 }

/** The shape of what the page reads each frame, made over a simulation (its getters read it as it is packed). */
export function carOut(sim: TestDrive) {
  return {
    done: 0,
    moves: 0,
    frame: sim.frame,
    contactPoint: sim.vehicle.contactPoint,
    place: sim.movables.place,
    moved: sim.movables.moved,
    hits: 0,
    drivetrain: { state: sim.drivetrain.state as string, gear: sim.drivetrain.gear as Gear, rpm: 0, input: 0 },
  }
}
export type CarOut = ReturnType<typeof carOut>

export function carPacker(sample: object) {
  return new FramePacker(sample, { 'frame.events': { max: MAX_EVENTS, template: EVENT } })
}

export class CarCore {
  readonly sim: TestDrive
  readonly packer: FramePacker
  /** Commands done so far, and of them the ones that put the car somewhere new (the page counts the ones it sent). */
  done = 0
  moves = 0
  private readonly out: CarOut
  private driver: AutoDrive | null = null
  private recorder: Recorder | null = null
  private dog: Watchdog | null = null
  /** When each kind of watchdog event was last sent (simulated seconds): one a kind every 30 s. */
  private readonly sentAt: Record<string, number> = {}
  /** Recordings to hand to the page (the watchdog's, and asked-for ones). */
  readonly bugs: { rec: Recording; event?: WatchEvent; asked: boolean }[] = []

  constructor(sim: TestDrive, start: CarStart) {
    this.sim = sim
    sim.setLoad(start.load)
    this.out = carOut(sim)
    this.packer = carPacker(this.out)
    if (start.bugs) {
      this.recorder = new Recorder(sim)
      this.dog = new Watchdog(sim)
    }
  }

  /** What the page builds its copy from: the shape (a plain copy) and the strings known so far. */
  sample() {
    this.refresh()
    this.packer.pack(this.out, new Float64Array(this.size), INPUTS.size)
    const m = this.sim.movables
    return { sample: structuredClone(this.out) as object, size: this.size, words: this.packer.dict.taken() ?? [], specs: m.specs, home: m.home }
  }

  get size() { return INPUTS.size + this.packer.size }

  command(cmd: CarCommand) {
    const sim = this.sim
    switch (cmd.c) {
      case 'reset': sim.reset(cmd.x, cmd.y, cmd.heading); this.driver = null; break
      case 'ignition': sim.ignition(); break
      case 'gear': sim.selectGear(cmd.gear); break
      case 'load': sim.setLoad(cmd.load); break
      case 'autodrive': {
        const d = new AutoDrive(sim, makePath(cmd.xs, cmd.ys, -1.5), { speedKmh: cmd.kmh })
        d.rollingStart(0, Math.min(cmd.kmh, 30), cmd.kmh > 40 ? 2 : 1)
        this.driver = d
        break
      }
      case 'autodriveStop': this.driver = null; break
      case 'bug':
        if (this.recorder && this.recorder.seconds > 0) this.bugs.push({ rec: this.recorder.take(cmd.kind, cmd.extra as Parameters<Recorder['take']>[1]), asked: true })
        break
    }
    this.done++
    if (MOVES.has(cmd.c)) this.moves++
  }

  /** One frame: the commands, the inputs from `buf`'s head, the simulation; then the frame packed into `buf`. */
  update(buf: Float64Array, cmds?: CarCommand[]) {
    if (cmds) for (const c of cmds) this.command(c)
    const sim = this.sim
    const i = sim.inputs
    i.throttle = buf[INPUTS.throttle]
    i.brake = buf[INPUTS.brake]
    i.clutch = buf[INPUTS.clutch]
    i.handbrake = buf[INPUTS.handbrake]
    i.steer = buf[INPUTS.steer]
    i.abs = buf[INPUTS.abs] !== 0
    sim.timeScale = buf[INPUTS.timeScale]
    sim.paused = buf[INPUTS.paused] !== 0
    const dt = buf[INPUTS.dt], from = performance.now()
    if (this.driver) {
      i.handbrake = 0
      this.driver.step(dt)
    } else sim.update(dt)
    buf[INPUTS.physicsMs] = performance.now() - from
    if (this.dog?.check()) {
      const e = this.dog.events[this.dog.events.length - 1]
      if (sim.time - (this.sentAt[e.kind] ?? -Infinity) > 30) {
        this.sentAt[e.kind] = sim.time
        this.bugs.push({ rec: this.recorder!.take(e.kind, { ground: 'island', event: { ...e } }), event: e, asked: false })
      }
    }
    this.refresh()
    this.packer.pack(this.out, buf, INPUTS.size)
    return this.packer.dict.taken()
  }

  /** The figures `carOut` keeps as plain numbers. */
  private refresh() {
    const o = this.out, d = this.sim.drivetrain
    o.done = this.done
    o.moves = this.moves
    o.hits = this.sim.movables.hits
    o.drivetrain.state = d.state
    o.drivetrain.gear = d.gear
    o.drivetrain.rpm = d.rpm
    o.drivetrain.input = d.input
  }
}
