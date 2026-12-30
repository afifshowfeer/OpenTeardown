/**
 * The truck's simulation as the physics worker runs it (TRUCK.md phase 5, the join), whatever carries the messages: the
 * browser's Web Worker (truckWorker.ts) or, in the tests, a Node worker thread. The truck's own side of task 10's worker,
 * beside the car's (aster-a1 carWorkerCore.ts): it owns the truck and the ground, takes each frame's body steps and
 * controls from the page, runs them as the test drive does on the page (driveStore.ts `tick`: the steps, the sounds and
 * the messages after each) and packs the truck into the buffer the controls came in.
 */

import type { Ground } from '@openteardown/drive/world/ground.ts'
import { Dictionary, type FramePacker } from '@openteardown/drive/sim/framePack.ts'
import { unpackControls } from './contracts.ts'
import { Truck, type TruckOptions } from './truck.ts'
import { SoundEvents } from './truckSound.ts'
import { TruckMessages } from './truckMessages.ts'
import { truckPacker, truckView, type TruckView } from './truckFrame.ts'
import { CONTROLS_AT, FRAME_AT, HEAD, SOUNDS_AT, type TruckCommand } from './truckProtocol.ts'

export class TruckCore {
  readonly ground: Ground
  truck!: Truck
  /** Commands done so far, and of them the ones that put the truck somewhere new. */
  done = 0
  moves = 0
  readonly sounds = new SoundEvents()
  readonly messages = new TruckMessages()
  readonly dict = new Dictionary()
  private packer!: FramePacker
  private view!: TruckView
  private said: string[] = []
  private readonly say = (s: string) => { this.said.push(s) }

  constructor(ground: Ground, options: TruckOptions) {
    this.ground = ground
    this.build(options)
  }

  get size() { return FRAME_AT + this.packer.size }

  private build(options: TruckOptions) {
    this.truck = new Truck(options)
    this.view = truckView(this.truck)
    this.packer = truckPacker(this.view, this.dict)
    this.sounds.reset(this.truck)
    this.messages.reset(this.truck)
  }

  command(cmd: TruckCommand) {
    if (cmd.c === 'build') this.build(cmd.options)
    else {
      if (cmd.c === 'goOn') this.truck.restore(cmd.state)
      else this.truck.reset(this.ground, cmd.x, cmd.y, cmd.heading, cmd.o)
      this.sounds.reset(this.truck)
      this.messages.reset(this.truck)
    }
    this.done++
    if (cmd.c !== 'goOn') this.moves++
  }

  /**
   * One frame: the commands, the controls from `buf`, the body steps; then the truck packed into `buf`. Returns the new
   * strings for the page's dictionary and what was said (null for none).
   */
  update(buf: Float64Array, cmds?: TruckCommand[]) {
    if (cmds) for (const c of cmds) this.command(c)
    const t = this.truck, g = this.ground
    unpackControls(buf, CONTROLS_AT, t.controls)
    const n = buf[HEAD.steps]
    this.sounds.clear()
    this.said = []
    const p0 = performance.now()
    for (let k = 0; k < n; k++) {
      t.step(g)
      this.sounds.take(t)
      this.messages.after(t, this.say)
    }
    buf[HEAD.physicsMs] = performance.now() - p0
    buf[HEAD.done] = this.done
    buf[HEAD.moves] = this.moves
    this.sounds.pack(buf, SOUNDS_AT)
    this.packer.pack(this.view, buf, FRAME_AT)
    return { words: this.dict.taken(), said: this.said.length ? this.said : null }
  }
}
