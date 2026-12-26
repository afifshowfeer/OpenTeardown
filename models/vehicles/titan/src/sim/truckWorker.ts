/**
 * The truck's physics worker in the browser (TRUCK.md phase 5): loads the island's ground itself (the same files the
 * page loads, from the browser's cache), builds the truck and answers each frame (truckWorkerCore.ts). The car's is
 * aster-a1 carWorker.ts.
 */

import { loadTerrain } from '@openteardown/drive/world/terrain.ts'
import { TruckCore } from './truckWorkerCore.ts'
import type { FromWorker, ToWorker } from './truckProtocol.ts'

const scope = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null }
let core: TruckCore | null = null

const fail = (err: unknown) => scope.postMessage({ t: 'error', message: err instanceof Error ? err.message : String(err) })

scope.onmessage = async (e) => {
  const m = e.data
  if (m.t === 'init') {
    try {
      core = new TruckCore(await loadTerrain(m.worldUrl!), m.options)
      scope.postMessage({ t: 'ready', size: core.size })
    } catch (err) {
      fail(err)
    }
  } else if (m.t === 'update' && core) {
    try {
      const { words, said } = core.update(m.buf, m.cmds)
      scope.postMessage({ t: 'frame', buf: m.buf, words, said }, [m.buf.buffer])
    } catch (err) {
      fail(err)
    }
  }
}
