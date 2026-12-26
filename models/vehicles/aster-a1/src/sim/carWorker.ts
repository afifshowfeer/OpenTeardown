/**
 * The car's physics worker in the browser (perf revamp phase 6): loads the island's ground itself (the same files the
 * page loads, from the browser's cache), builds the `TestDrive` and answers each frame (`carWorkerCore.ts`).
 */

import { loadTerrain } from '@openteardown/drive/world/terrain.ts'
import { CarCore } from './carWorkerCore.ts'
import type { FromWorker, ToWorker } from './carProtocol.ts'
import { TestDrive } from './testDrive.ts'
import type { VehicleGeometry } from './vehicle.ts'

const scope = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null }
let core: CarCore | null = null

scope.onmessage = async (e) => {
  const m = e.data
  if (m.t === 'init') {
    try {
      const ground = await loadTerrain(m.worldUrl!)
      const sim = new TestDrive(m.geometry as VehicleGeometry, ground, { x: m.start.x, y: m.start.y, heading: m.start.heading })
      core = new CarCore(sim, m.start)
      scope.postMessage({ t: 'ready', ...core.sample() })
    } catch (err) {
      scope.postMessage({ t: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  } else if (m.t === 'update' && core) {
    try {
      const words = core.update(m.buf, m.cmds)
      scope.postMessage({ t: 'frame', buf: m.buf, words }, [m.buf.buffer])
      for (const b of core.bugs.splice(0)) scope.postMessage({ t: 'bug', ...b })
    } catch (err) {
      scope.postMessage({ t: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  }
}
