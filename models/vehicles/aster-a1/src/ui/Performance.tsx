import { useTestDrive } from '../sim/testDriveStore.ts'
import { useGraphicsPrefs } from '../scene/graphics.ts'

/**
 * What a frame costs, over the drive (Settings, Show performance): for measuring on a real phone, where the browser's
 * own tools are out of reach. Twice a second, from the world's own figures.
 */
export function Performance() {
  const show = useGraphicsPrefs((s) => s.showPerformance)
  const s = useTestDrive((state) => (show ? state.world.stats : null))
  const physics = useTestDrive((state) => (show ? state.readout?.physicsMs : undefined))
  if (!show || !s) return null
  return (
    <output className="td-performance" aria-label="Performance">
      <b>{s.frameMs.toFixed(1)} ms</b> ({Math.round(1000 / s.frameMs)} a second), worst {s.worstMs} ms<br />
      processor {s.busyMs} ms{physics !== undefined && `, physics ${physics.toFixed(1)} ms`}<br />
      {s.calls} draws, {(s.triangles / 1e6).toFixed(2)} M triangles<br />
      {s.pixels?.join(' × ')} pixels, {s.level}{s.chip && <><br />{s.chip}</>}
    </output>
  )
}
