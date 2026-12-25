import { useTestDrive } from '../sim/testDriveStore.ts'
import { useGraphicsPrefs } from '../scene/graphics.ts'
import { shareReport, stopLap, useLap } from './phoneLap.ts'

/**
 * What a frame costs, over the drive (Settings, Show performance): for measuring on a real phone, where the browser's
 * own tools are out of reach. Twice a second, from the world's own figures. While the phone report's lap runs
 * (phoneLap.ts) it says how far it has got, then the lap's figures and whether the laptop has them; where
 * no laptop takes them (a hosted copy), a Share report button hands them to the phone's share menu.
 */
export function Performance() {
  const show = useGraphicsPrefs((s) => s.showPerformance)
  const s = useTestDrive((state) => (show ? state.world.stats : null))
  const physics = useTestDrive((state) => (show ? state.readout?.physicsMs : undefined))
  const lap = useLap()
  if (!show || !s) return null
  const r = lap.report
  return (
    <>
      <output className="td-performance" aria-label="Performance">
        <b>{s.frameMs.toFixed(1)} ms</b> ({Math.round(1000 / s.frameMs)} a second), worst {s.worstMs} ms<br />
        processor {s.busyMs} ms{physics !== undefined && `, physics ${physics.toFixed(1)} ms`}<br />
        {s.calls} draws, {(s.triangles / 1e6).toFixed(2)} M triangles<br />
        {s.pixels?.join(' × ')} pixels, {s.rung ?? s.level}{s.chip && <><br />{s.chip}</>}
        {s.auto && <><br />{s.auto}</>}
        {lap.running && <><br /><b>Lap: {Math.round(lap.progress * 100)} %</b> {lap.road.replace(/_/g, ' ')}</>}
        {!lap.running && r && (
          <><br /><b>Lap: {r.whole.mean.toFixed(1)} ms</b>, 99 % within {r.whole.p99.toFixed(0)}, worst {r.whole.worst.toFixed(0)}
            <br />{lap.saved === 'shared' ? 'Shared.' : lap.saved === 'downloaded' ? 'Saved to the phone\u2019s downloads.' : lap.saved ? 'Sent to the computer.' : lap.error ? `Not sent: ${lap.error}` : 'Sending\u2026'}</>
        )}
        {!lap.running && r && (lap.error || lap.saved === 'shared' || lap.saved === 'downloaded') && (
          <button className="td-lap-share" onClick={shareReport}>Share report</button>
        )}
      </output>
      {lap.running && <button className="td-lap-stop" onClick={stopLap}>Stop the lap</button>}
    </>
  )
}
