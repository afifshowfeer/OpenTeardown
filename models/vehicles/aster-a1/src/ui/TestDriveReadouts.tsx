import { useTestDrive, CAMERA_LABELS } from '../sim/testDriveStore.ts'
import { ChallengeResults } from './ChallengeCard.tsx'
import { DriveMoments } from './OffCourse.tsx'
import { FoundCount } from './FoundCard.tsx'

const CORNERS = ['FL', 'FR', 'RL', 'RR']
const deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`

function Bar({ value, className = '' }: { value: number; className?: string }) {
  return (
    <span className={`bar ${className}`}>
      <span style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </span>
  )
}

/** The test drive's side panel (TEST_DRIVE 6.1, a first cut): driving figures, suspension, heat, and the costs. */
export default function TestDriveReadouts() {
  const r = useTestDrive((s) => s.readout)
  const car = useTestDrive((s) => s.car)
  const world = useTestDrive((s) => s.world)
  const sim = useTestDrive((s) => s.sim)
  const mode = useTestDrive((s) => s.camera.mode)
  const timeScale = useTestDrive((s) => s.timeScale)
  const paused = useTestDrive((s) => s.paused)
  const abs = useTestDrive((s) => s.abs)
  const s = world.stats
  const x = r?.x ?? car.x
  const y = r?.y ?? car.y
  return (
    <div className="testdrive-readouts">
      <h2>Test drive</h2>
      {sim.state !== 'ready' && <p className="muted" role="status">{sim.message || 'Waiting for the model…'}</p>}
      {world.message && <p role="status">{world.message}</p>}
      <ChallengeResults />
      {r && (
        <>
          <dl>
            <div><dt>Speed</dt><dd><strong>{Math.abs(r.speedKmh).toFixed(0)}</strong> km/h</dd></div>
            <div><dt>Engine</dt><dd>{Math.round(r.rpm)} rpm, {r.engine}</dd></div>
            <div><dt>Gear</dt><dd>{r.gear === 'N' ? 'neutral' : r.gear === 'R' ? 'reverse' : r.gear} (clutch {r.clutch})</dd></div>
            <div><dt>Pedals</dt><dd>
              accel <Bar value={r.pedals.throttle} className="throttle" /> brake <Bar value={r.pedals.brake} className="brake" />{' '}
              clutch <Bar value={r.pedals.clutch} className="clutch" />{r.pedals.handbrake > 0.5 ? ' handbrake on' : ''}
            </dd></div>
            <div><dt>Steering</dt><dd>wheel {r.steeringWheel.toFixed(0)}°, road wheels {r.roadWheels[0].toFixed(1)}° / {r.roadWheels[1].toFixed(1)}°</dd></div>
            <div><dt>Slope</dt><dd>{r.slope.toFixed(1)} % (pitch {r.pitch.toFixed(1)}°, roll {r.roll.toFixed(1)}°)</dd></div>
            <div><dt>ABS</dt><dd>{abs ? `on (front ${r.abs.front}, rear ${r.abs.rear})` : 'off'}</dd></div>
          </dl>
          <h3>Corners</h3>
          <table className="td-corners">
            <thead><tr><th /><th>travel</th><th>load</th><th>weight</th><th>surface</th><th>brake</th></tr></thead>
            <tbody>
              {CORNERS.map((c, i) => (
                <tr key={c} className={r.atStop[i] ? 'warn' : ''}>
                  <th>{c}</th>
                  <td>{(r.travel[i] * 1000).toFixed(0)} mm{r.atStop[i] > 0 ? ' bump stop' : r.atStop[i] < 0 ? ' rebound' : ''}</td>
                  <td>{r.load[i] > 0 ? `${(r.load[i] / 1000).toFixed(1)} kN` : 'in the air'}</td>
                  <td>{r.load[i] > 0 ? `${Math.round(r.load[i] / 9.81)} kg` : ''}</td>
                  <td>{r.surface[i]}</td>
                  <td>{r.brakeTemp[i].toFixed(0)} °C</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl>
            <div><dt>Car</dt><dd>{Math.round(r.mass)} kg with fuel and people
              ({Math.round(r.load.reduce((a, b) => a + b, 0) / 9.81)} kg on the wheels now,{' '}
              {Math.round((100 * (r.load[0] + r.load[1])) / Math.max(1, r.load.reduce((a, b) => a + b, 0)))} % front)</dd></div>
          </dl>
          <h3>Heat</h3>
          <dl>
            <div><dt>Coolant</dt><dd>{r.coolant.toFixed(1)} °C (radiator {r.radiator.toFixed(1)} °C)</dd></div>
            <div><dt>Thermostat</dt><dd>{Math.round(r.thermostat * 100)} % open{r.fan ? ', fans on' : ''}</dd></div>
            <div><dt>Clutch</dt><dd><Bar value={r.clutchHeat} className="clutch" /></dd></div>
            <div><dt>Fuel used</dt><dd>{r.fuelUsed.toFixed(0)} g</dd></div>
          </dl>
        </>
      )}
      <DriveMoments />
      <h3>Where</h3>
      <dl>
        <div><dt>Car at</dt><dd>{x.toFixed(0)} m E, {y.toFixed(0)} m N, {(r?.z ?? car.z).toFixed(1)} m up</dd></div>
        <div><dt>Heading</dt><dd>{deg(r?.heading ?? car.heading)}{r?.road ? `, on ${r.road.replace(/_/g, ' ')}` : ''}</dd></div>
        <div><dt>Camera</dt><dd>{CAMERA_LABELS[mode]}</dd></div>
        <FoundCount />
        <div><dt>Time</dt><dd>{paused ? 'paused' : timeScale === 1 ? 'real speed' : `${timeScale}× (slow motion)`}</dd></div>
        {r && <div><dt>Physics</dt><dd>{r.physicsMs.toFixed(2)} ms a frame</dd></div>}
        {s && (
          <>
            <div><dt>Frame</dt><dd>{s.frameMs} ms</dd></div>
            <div><dt>Draw calls</dt><dd>{s.calls} (terrain {s.terrainDraws})</dd></div>
            <div><dt>Triangles</dt><dd>{(s.triangles / 1000).toFixed(0)}k (terrain {(s.terrainTriangles / 1000).toFixed(0)}k)</dd></div>
            <div><dt>Chunks by level</dt><dd>{s.chunksPerLevel.join(' / ')}</dd></div>
          </>
        )}
      </dl>
    </div>
  )
}
