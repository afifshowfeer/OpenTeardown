/**
 * The truck's physics worker on the test's own thread: a port (packages/drive workerPort.ts) with the worker's `TruckCore`
 * behind it. It answers each frame at once, or with `prompt` off when the test says so (`answer`): a worker that falls behind.
 */
import type { Port } from '@openteardown/drive/sim/workerPort.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'
import { CONTROL_KEYS, newControls, unpackControls, type Controls } from '../../src/sim/contracts.ts'
import { CONTROLS_AT, HEAD, type FromWorker, type ToWorker, type TruckCommand } from '../../src/sim/truckProtocol.ts'
import { TruckCore } from '../../src/sim/truckWorkerCore.ts'

type Update = Extract<ToWorker, { t: 'update' }>

export class HereWorker implements Port {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: { message?: string }) => void) | null = null
  stopped = false
  prompt = true
  /** What a step costs this worker, ms, for a test whose clock stands still while it runs. */
  cost = 0
  core: TruckCore | null = null
  /** Frames sent and not answered yet, and every frame sent: its steps, controls and commands. */
  readonly waiting: Update[] = []
  readonly sent: { steps: number; controls: Controls; cmds: TruckCommand[] | undefined }[] = []
  private readonly ground: Ground

  constructor(ground: Ground) {
    this.ground = ground
  }

  postMessage(message: unknown, transfer: Transferable[] = []) {
    // As a real port does: the buffer goes over, and the page's side can no longer touch it.
    const m = structuredClone(message, { transfer }) as ToWorker
    if (m.t === 'init') {
      const core = this.core = new TruckCore(this.ground, m.options)
      queueMicrotask(() => this.say({ t: 'ready', size: core.size }))
      return
    }
    const controls = newControls()
    unpackControls(m.buf.slice(CONTROLS_AT, CONTROLS_AT + CONTROL_KEYS.length), 0, controls)
    this.sent.push({ steps: m.buf[HEAD.steps], controls, cmds: m.cmds })
    this.waiting.push(m)
    if (this.prompt) this.answer()
  }

  /** Answers the oldest `n` frames that wait. */
  answer(n = Infinity) {
    for (; n > 0 && this.waiting.length; n--) {
      const { buf, cmds } = this.waiting.shift()!
      const answer = this.core!.update(buf, cmds)
      if (this.cost) buf[HEAD.physicsMs] = this.cost * buf[HEAD.steps]
      this.say({ t: 'frame', buf, ...answer })
    }
  }

  terminate() {
    this.stopped = true
  }

  private say(data: FromWorker) {
    if (!this.stopped) this.onmessage?.({ data })
  }
}
