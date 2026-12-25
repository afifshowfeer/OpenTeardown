import BarButton from '@openteardown/drive/ui/BarButton.tsx'
import { momentReplayable, replaySessionMoment, sessionLog, useTestDrive } from '../sim/testDriveStore.ts'

const td = () => useTestDrive.getState()

/**
 * Off the course: far from the roads, or stuck. One line pointing at the small Reset button, which is always on
 * screen (2026-12-17); the button glows while this shows.
 */
export function OffCourse() {
  const off = useTestDrive((s) => s.offCourse)
  const replay = useTestDrive((s) => !!s.replay)
  if (!off || replay) return null
  return (
    <p className="td-offcourse" role="status">
      {off === 'stuck' ? 'Stuck? ↺ Reset frees the car.' : 'Off the course: ↺ Reset takes you to the nearest road.'}
    </p>
  )
}

/** The small Reset button, always on screen: on a road it stays where it is; off the course, to the nearest road. It glows while off. */
export function ResetButton({ hotkey, className = '' }: { hotkey?: string; className?: string }) {
  const off = useTestDrive((s) => !!s.offCourse)
  return (
    <BarButton icon="reset" hotkey={hotkey} className={`td-reset ${off ? 'attention' : ''} ${className}`} onClick={() => td().recover()}
      label={off ? 'Reset: to the nearest road' : 'Reset: back on its wheels where it is'} />
  )
}

/** The small Replay button: the newest moment, slowly from its camera (a dot says there is one); else the last 12 s. */
export function ReplayButton({ hotkey, className = '' }: { hotkey?: string; className?: string }) {
  const replay = useTestDrive((s) => !!s.replay)
  const fresh = useTestDrive((s) => s.lastMoment)
  return (
    <BarButton icon={replay ? 'play' : 'replay'} hotkey={hotkey} pressed={replay} className={`td-replay-button ${fresh ? 'fresh' : ''} ${className}`}
      onClick={() => td().replayRecent()} label={replay ? 'Drive on' : fresh ? `Replay: ${fresh.text}` : 'Replay the last 12 s'} />
  )
}

/**
 * What the car did this drive (the moments, TEST_DRIVE 6.3), for the Readouts panel: each kind once with how often
 * it happened. They are not shown over the road while driving (2026-12-16).
 */
export function DriveMoments() {
  useTestDrive((s) => s.momentCount)
  const moments = sessionLog().moments
  if (!moments.length) return null
  return (
    <>
      <h3>What the car did</h3>
      <ul className="td-moments">
        {moments.map((m) => (
          <li key={m.key}>
            {m.text}{m.count > 1 && <span className="muted"> ×{m.count}</span>}
            {momentReplayable(m) && <button className="td-moment-replay" onClick={() => replaySessionMoment(m)}>Replay</button>}
          </li>
        ))}
      </ul>
    </>
  )
}
