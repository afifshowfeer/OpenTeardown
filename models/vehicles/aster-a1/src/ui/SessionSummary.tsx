import { useStore } from '@openteardown/core/store'
import { sessionLog, useTestDrive } from '../sim/testDriveStore.ts'

const td = () => useTestDrive.getState()

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const time = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`)

/**
 * The end of a drive (2026-12-16): Leave first shows what happened, instead of cards and moments popping up over the
 * road while driving. The drive's time, distance and top speed, its challenge results (each opens its card) and its
 * moments (what each event meant, and how often it happened). Leave again, or drive on.
 */
export default function SessionSummary() {
  const open = useTestDrive((s) => s.summary)
  const results = useTestDrive((s) => s.challenge.results)
  if (!open) return null
  const log = sessionLog()
  return (
    <section className="td-summary" role="dialog" aria-label="Your drive">
      <header>
        <h2>Your drive</h2>
        <button className="td-card-close" aria-label="Keep driving" onClick={() => td().dismissSummary()}>×</button>
      </header>
      <dl className="td-card-figures">
        <div><dt>Time</dt><dd>{clock(log.seconds)}</dd></div>
        <div><dt>Distance</dt><dd>{(log.distance / 1000).toFixed(2)} km</dd></div>
        <div><dt>Top speed</dt><dd>{Math.round(log.topKmh)} km/h</dd></div>
      </dl>
      {results.length > 0 && (
        <>
          <h3>Challenges</h3>
          <ol className="td-results">
            {results.map((r, i) => (
              <li key={i}>
                <button onClick={() => td().showCard(i)}>
                  <span className={r.passed ? 'pass' : 'fail'}>{r.passed ? 'Pass' : 'Fail'}</span> {r.title}, {time(r.time)}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {log.moments.length > 0 && (
        <>
          <h3>What the car did</h3>
          <ul className="td-moments">
            {log.moments.map((m) => (
              <li key={m.key}>{m.text}{m.count > 1 && <span className="muted"> ×{m.count}</span>}</li>
            ))}
          </ul>
        </>
      )}
      <footer>
        <button className="td-card-link" onClick={() => {
          useStore.getState().reset()
          td().close()
        }}>Leave test drive</button>
        <button onClick={() => td().dismissSummary()}>Keep driving</button>
      </footer>
    </section>
  )
}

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
