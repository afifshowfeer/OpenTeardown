/**
 * The truck's physics worker as a Node worker thread (tests/truckWorker.test.ts): the same `TruckCore` the browser's
 * worker runs (src/sim/truckWorker.ts), on the island loaded from the export folder instead of over fetch.
 */
import { parentPort } from 'node:worker_threads'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { TruckCore } from '../../src/sim/truckWorkerCore.ts'
import type { FromWorker, ToWorker } from '../../src/sim/truckProtocol.ts'

const port = parentPort!
const post = (m: FromWorker, t: ArrayBuffer[] = []) => port.postMessage(m, t)
let core: TruckCore | null = null
port.on('message', (m: ToWorker) => {
  if (m.t === 'init') {
    core = new TruckCore(loadTerrainFromDir(m.worldUrl!), m.options)
    post({ t: 'ready', size: core.size })
  } else if (m.t === 'update' && core) {
    const { words, said } = core.update(m.buf, m.cmds)
    post({ t: 'frame', buf: m.buf, words, said }, [m.buf.buffer as ArrayBuffer])
  }
})
