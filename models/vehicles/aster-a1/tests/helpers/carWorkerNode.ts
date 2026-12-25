/**
 * The car's physics worker as a Node worker thread (tests/physicsWorker.test.ts): the same `CarCore` the browser's
 * worker runs (src/sim/carWorker.ts), on the island loaded from the export folder instead of over fetch.
 */
import { parentPort } from 'node:worker_threads'
import { CarCore } from '../../src/sim/carWorkerCore.ts'
import type { FromWorker, ToWorker } from '../../src/sim/carProtocol.ts'
import { TestDrive } from '../../src/sim/testDrive.ts'
import type { VehicleGeometry } from '../../src/sim/vehicle.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const port = parentPort!
const post = (m: FromWorker, t: ArrayBuffer[] = []) => port.postMessage(m, t)
let core: CarCore | null = null
port.on('message', (m: ToWorker) => {
  if (m.t === 'init') {
    const ground = loadTerrainFromDir(m.worldUrl!, false)
    core = new CarCore(new TestDrive(m.geometry as VehicleGeometry, ground, { x: m.start.x, y: m.start.y, heading: m.start.heading }), m.start)
    post({ t: 'ready', ...core.sample() })
  } else if (m.t === 'update' && core) {
    const words = core.update(m.buf, m.cmds)
    post({ t: 'frame', buf: m.buf, words }, [m.buf.buffer as ArrayBuffer])
  }
})
