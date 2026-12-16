import { sessionLog, useTestDrive } from '../sim/testDriveStore.ts'

const td = () => useTestDrive.getState()

/** Off the course: far from the roads, or stuck. One line with Reset (it puts the car on the nearest road). */
export function OffCourse() {
  const off = useTestDrive((s) => s.offCourse)
  const replay = useTestDrive((s) => !!s.replay)
  if (!off || replay) return null
  return (
    <p className="td-offcourse" role="status">
      {off === 'stuck' ? 'Stuck? ' : 'Off the course. '}
      <button className="primary" onClick={() => td().recover()}>↺ Reset to the road</button>
    </p>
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
          <li key={m.key}>{m.text}{m.count > 1 && <span className="muted"> ×{m.count}</span>}</li>
        ))}
      </ul>
    </>
  )
}
