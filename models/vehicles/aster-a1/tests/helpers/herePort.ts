/**
 * The physics worker on the test's own thread: a port (packages/drive workerPort.ts) with the worker's `CarCore` behind it.
 * It answers each frame at once, or with `prompt` off when the test says so (`answer`): a worker that falls behind.
 */
import type { Port } from '../../src/sim/carLink.ts'
import type { FromWorker, ToWorker } from '../../src/sim/carProtocol.ts'
import { CarCore } from '../../src/sim/carWorkerCore.ts'
import { TestDrive } from '../../src/sim/testDrive.ts'
import type { VehicleGeometry } from '../../src/sim/vehicle.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'

type Update = Extract<ToWorker, { t: 'update' }>

export class HerePort implements Port {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: { message?: string }) => void) | null = null
  stopped = false
  prompt = true
  core: CarCore | null = null
  /** Frames sent and not answered yet, and every frame sent (a copy of its inputs, and its commands). */
  readonly waiting: Update[] = []
  readonly sent: { head: Float64Array; cmds: Update['cmds'] }[] = []
  private readonly ground: Ground

  constructor(ground: Ground) {
    this.ground = ground
  }

  postMessage(message: unknown, transfer: Transferable[] = []) {
    // As a real port does: the buffer goes over, and the page's side can no longer touch it.
    const m = structuredClone(message, { transfer }) as ToWorker
    if (m.t === 'init') {
      const core = this.core = new CarCore(new TestDrive(m.geometry as VehicleGeometry, this.ground, m.start), m.start)
      queueMicrotask(() => this.say({ t: 'ready', ...core.sample() }))
      return
    }
    this.sent.push({ head: m.buf.slice(0, 12), cmds: m.cmds })
    this.waiting.push(m)
    if (this.prompt) this.answer()
  }

  /** Answers the oldest `n` frames that wait. */
  answer(n = Infinity) {
    for (; n > 0 && this.waiting.length; n--) {
      const { buf, cmds } = this.waiting.shift()!
      const words = this.core!.update(buf, cmds)
      this.say({ t: 'frame', buf, words })
    }
  }

  terminate() {
    this.stopped = true
  }

  private say(data: FromWorker) {
    if (!this.stopped) this.onmessage?.({ data })
  }
}
