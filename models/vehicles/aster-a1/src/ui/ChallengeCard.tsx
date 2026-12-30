import { useEscape } from '@openteardown/core/controls'
import { useStore } from '@openteardown/core/store'
import type { ViewStore } from '@openteardown/core/views'
import { useTestDrive } from '../sim/testDriveStore.ts'
import type { CardSeries, WorkingView } from '../sim/challenges.ts'
import { useBrake } from '../sim/brakeStore.ts'
import { useCool } from '../sim/coolStore.ts'
import { useDrive } from '../sim/driveStore.ts'
import { useSteer } from '../sim/steerStore.ts'
import { useSusp } from '../sim/suspStore.ts'

/**
 * The challenges in the test drive (TEST_DRIVE 6.4): the HUD line while a run is on, the result card after it, and
 * the session's results for the side panel. The card's link opens the system's own working view the way the
 * explorer's toolbar does (reset the explorer, close the open view, open the other).
 */

const STORES: Record<WorkingView, ViewStore> = { suspension: useSusp, drive: useDrive, brake: useBrake, steer: useSteer, cooling: useCool }

/** Leaves the test drive for a working view. */
export function openWorkingView(id: WorkingView) {
  useTestDrive.getState().dismissCard()
  useStore.getState().reset()
  useTestDrive.getState().close()
  STORES[id].getState().open()
}

const time = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`)

/** One line over the view while a run is on (title, elapsed time, the rule's note), or the result just finished. */
export function ChallengeHud() {
  const run = useTestDrive((s) => s.challenge.run)
  const finished = useTestDrive((s) => s.challenge.finished)
  if (finished) {
    return (
      <p className={`td-challenge done ${finished.passed ? 'pass' : 'fail'}`} role="status">
        <strong>{finished.title}</strong> {finished.passed ? 'passed' : 'failed'} in {time(finished.time)}
        <button onClick={() => {
          const s = useTestDrive.getState()
          s.showCard(s.challenge.results.lastIndexOf(finished))
        }}>Result</button>
      </p>
    )
  }
  if (!run) return null
  return (
    <p className="td-challenge" role="status">
      <strong>{run.title}</strong> <span className="td-challenge-time">{time(run.elapsed)}</span>
      {run.note && <span className="muted"> · {run.note}</span>}
    </p>
  )
}

/** The result card: pass or fail, the reason, the figures, a chart per pair of axes, and the link. */
export function ChallengeCard() {
  const card = useTestDrive((s) => s.challenge.card)
  useEscape(card !== null, () => useTestDrive.getState().dismissCard())
  if (!card) return null
  const charts = groupSeries(card.series)
  return (
    <section className={`td-card ${card.passed ? 'pass' : 'fail'}`} role="dialog" aria-label={`${card.title}: result`}>
      <header>
        <span className="td-card-badge">{card.passed ? 'Pass' : 'Fail'}</span>
        <h2>{card.title}</h2>
        <span className="td-card-time">{time(card.time)}</span>
        <button className="td-card-close" aria-label="Close the card" onClick={() => useTestDrive.getState().dismissCard()}>×</button>
      </header>
      <p className="td-card-reason">{card.reason}</p>
      {card.figures.length > 0 && (
        <dl className="td-card-figures">
          {card.figures.map((f) => (
            <div key={f.label}><dt>{f.label}</dt><dd>{f.value}{f.unit ? ` ${f.unit}` : ''}</dd></div>
          ))}
        </dl>
      )}
      {charts.map((c) => <Chart key={`${c.x} ${c.y}`} {...c} />)}
      <footer>
        <button className="td-card-link" onClick={() => openWorkingView(card.link)}>{card.linkLabel}</button>
        <button onClick={() => useTestDrive.getState().dismissCard()}>Keep driving</button>
      </footer>
    </section>
  )
}

/** The session's results, newest first, for the side panel: each opens its card again. */
export function ChallengeResults() {
  const results = useTestDrive((s) => s.challenge.results)
  if (!results.length) return null
  return (
    <>
      <h3>Challenges</h3>
      <ol className="td-results" reversed>
        {results.map((r, i) => ({ r, i })).reverse().map(({ r, i }) => (
          <li key={i}>
            <button onClick={() => useTestDrive.getState().showCard(i)}>
              <span className={r.passed ? 'pass' : 'fail'}>{r.passed ? 'Pass' : 'Fail'}</span> {r.title}, {time(r.time)}
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

// ------------------------------------------------------------------ charts (plain SVG)

interface ChartData { x: string; y: string; series: CardSeries[] }

/** Series that share their axes go on one chart (the gear chart's ratio lines and the measured points). */
export function groupSeries(series: CardSeries[]): ChartData[] {
  const out: ChartData[] = []
  for (const s of series) {
    if (!s.points.length) continue
    const c = out.find((c) => c.x === s.x && c.y === s.y)
    if (c) c.series.push(s)
    else out.push({ x: s.x, y: s.y, series: [s] })
  }
  return out
}

/** A round step for about five ticks over `span`. */
function tickStep(span: number) {
  const raw = span / 5
  const p = 10 ** Math.floor(Math.log10(raw || 1))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p
}

const COLOURS = ['#4e9bd8', '#e0a040', '#6cc08a', '#d96fa8', '#a18cf0', '#c9c26a']
const W = 320, H = 170, L = 44, R = 8, T = 8, B = 30

function Chart({ x, y, series }: ChartData) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const s of series) for (const [px, py] of s.points) {
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py)
  }
  if (x1 === x0) x1 = x0 + 1
  if (y1 === y0) y1 = y0 + 1
  const xs = tickStep(x1 - x0), ys = tickStep(y1 - y0)
  x0 = Math.floor(x0 / xs) * xs; x1 = Math.ceil(x1 / xs) * xs
  y0 = Math.floor(y0 / ys) * ys; y1 = Math.ceil(y1 / ys) * ys
  const sx = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R)
  const sy = (v: number) => H - B - ((v - y0) / (y1 - y0)) * (H - T - B)
  const xt: number[] = [], yt: number[] = []
  for (let v = x0; v <= x1 + xs / 2; v += xs) xt.push(v)
  for (let v = y0; v <= y1 + ys / 2; v += ys) yt.push(v)
  // Measured points take the colour of their gear's line when the names match ("Gear 2 (1.95:1)" / "Gear 2, measured").
  const lines = series.filter((s) => s.kind === 'line')
  const colour = (s: CardSeries, i: number) => {
    const key = s.name.match(/^Gear \d+/)?.[0]
    const at = key ? lines.findIndex((l) => l.name.startsWith(key)) : -1
    return COLOURS[(at >= 0 ? at : i) % COLOURS.length]
  }
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : String(Math.round(v * 10) / 10))
  return (
    <figure className="td-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${series.map((s) => s.name).join(', ')}: ${y} against ${x}`}>
        {yt.map((v) => <line key={`y${v}`} className="grid" x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} />)}
        {xt.map((v) => <line key={`x${v}`} className="grid" x1={sx(v)} x2={sx(v)} y1={T} y2={H - B} />)}
        {yt.map((v) => <text key={`yl${v}`} x={L - 4} y={sy(v) + 3} textAnchor="end">{fmt(v)}</text>)}
        {xt.map((v) => <text key={`xl${v}`} x={sx(v)} y={H - B + 12} textAnchor="middle">{fmt(v)}</text>)}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" className="axis">{x}</text>
        <text x={10} y={(T + H - B) / 2} textAnchor="middle" className="axis" transform={`rotate(-90 10 ${(T + H - B) / 2})`}>{y}</text>
        {series.map((s, i) =>
          s.kind === 'line'
            ? <polyline key={s.name} fill="none" stroke={colour(s, i)} strokeWidth={1.5} strokeOpacity={series.some((o) => o.kind === 'points') ? 0.55 : 1}
                points={s.points.map(([a, b]) => `${sx(a).toFixed(1)},${sy(b).toFixed(1)}`).join(' ')} />
            : <g key={s.name} fill={colour(s, i)}>{s.points.map(([a, b], k) => <circle key={k} cx={sx(a)} cy={sy(b)} r={2} />)}</g>,
        )}
      </svg>
      <figcaption>
        {series.filter((s) => s.kind === 'points' || !series.some((o) => o.kind === 'points')).map((s, i) => (
          <span key={s.name}><i style={{ background: colour(s, i) }} />{s.name}</span>
        ))}
        {series.some((o) => o.kind === 'points') && lines.length > 0 && <span className="muted">lines: each gear's ratio</span>}
      </figcaption>
    </figure>
  )
}
