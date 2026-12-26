import { useDrive } from '../sim/driveStore.ts'
import { shareReport, stopLap, useLap, type WorldStats } from './truckLap.ts'

/**
 * What a frame costs, over the drive (Menu, Drive, "Show performance"): for measuring on a real phone, where the browser's
 * own tools are out of reach. From the world's own figures and the truck's physics time. While the phone report's lap runs
 * (truckLap.ts) it says how far it has got, then the lap's figures and whether the laptop has them; where no laptop takes
 * them (a hosted copy), Share report hands them to the phone's share menu. A copy of the car's `Performance.tsx`, shared at
 * the join (TRUCK.md phase 5).
 */
export default function TruckPerformance() {
  const lap = useLap()
  const s = useDrive((state) => (lap.show ? (state.world.stats as WorldStats | undefined) : undefined))
  const physics = useDrive((state) => (lap.show ? state.readout?.physicsMs : undefined))
  if (!lap.show || !s || s.frameMs === undefined) return null
  const r = lap.report
  return (
    <>
      <output className="tk-performance" aria-label="Performance">
        <b>{s.frameMs.toFixed(1)} ms</b> ({Math.round(1000 / s.frameMs)} a second), worst {s.worstMs} ms<br />
        processor {s.busyMs} ms{physics !== undefined && !lap.running && `, physics ${physics.toFixed(2)} ms`}<br />
        {s.calls} draws, {((s.triangles ?? 0) / 1e6).toFixed(2)} M triangles<br />
        {s.pixels?.join(' × ')} pixels, {s.level}{s.chip && <><br />{s.chip}</>}
        {lap.running && <><br /><b>Lap: {Math.round(lap.progress * 100)} %</b> {lap.road.replace(/_/g, ' ')}</>}
        {!lap.running && r && (
          <><br /><b>Lap: {r.whole.mean.toFixed(1)} ms</b>, 99 % within {r.whole.p99.toFixed(0)}, worst {r.whole.worst.toFixed(0)}
            <br />{lap.saved === 'shared' ? 'Shared.' : lap.saved === 'downloaded' ? 'Saved to the phone\u2019s downloads.' : lap.saved ? 'Sent to the computer.' : lap.error ? `Not sent: ${lap.error}` : 'Sending\u2026'}</>
        )}
        {!lap.running && r && (lap.error || lap.saved === 'shared' || lap.saved === 'downloaded') && (
          <button className="tk-lap-share" onClick={shareReport}>Share report</button>
        )}
      </output>
      {lap.running && <button className="tk-lap-stop" onClick={stopLap}>Stop the lap</button>}
    </>
  )
}
