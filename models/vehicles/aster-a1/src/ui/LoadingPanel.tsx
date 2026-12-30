import { useEffect, useState } from 'react'
import { useTestDrive, physicsInWorker } from '../sim/testDriveStore.ts'
import { chip, currentGraphics, plainName, useGraphicsPrefs } from '../scene/graphics.ts'
import { loadReport, watchLoading } from '@openteardown/drive/ui/loadWatch.ts'

watchLoading()

/** Seconds of loading before the panel shows (*provisional*: an emulated slow phone on 4G opens in 40 to 60). */
export const SHOW_AFTER_S = 30

/**
 * When the test drive takes long to open (2026-12-25): what is still loading, how much of the island has come in and
 * when the last file came (a slow network keeps them coming; a hang does not), the page's errors and the device, so a
 * screenshot of it says what is stuck; with Reload, and Reload on Light with the physics on the page. Also, loading or
 * not, when something breaks the view without stopping anything (loadWatch.noteProblem: a value that is not a number).
 */
export function LoadingPanel({ busy }: { busy: boolean }) {
  const [since, setSince] = useState<number | null>(null)
  const [, tick] = useState(0)
  const [hidden, setHidden] = useState(false)
  const world = useTestDrive((s) => s.world)
  const sim = useTestDrive((s) => s.sim)
  const choice = useGraphicsPrefs((s) => s.graphics)

  useEffect(() => setSince(busy ? (s) => s ?? performance.now() : null), [busy])
  // Once a second, also after loading: a problem noted later (loadWatch.noteProblem) brings the card up.
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  const waited = since === null ? 0 : (performance.now() - since) / 1000
  const r = loadReport()
  const slow = busy && waited >= SHOW_AFTER_S
  if (hidden || !(slow || r.problem)) return null
  const lastAgo = r.lastAt === null ? null : (performance.now() - r.lastAt) / 1000
  const nav = navigator as Navigator & { deviceMemory?: number }
  const reloadPlain = () => location.reload()
  const reloadLight = () => {
    useGraphicsPrefs.getState().setGraphics('light')
    const url = new URL(location.href)
    url.searchParams.set('physics', 'main')
    location.assign(url)
  }

  return (
    <div className="td-card td-loading" role="status">
      <header>
        <h2>{slow ? `Still loading · ${Math.round(waited)} s` : 'Something went wrong'}</h2>
        <button className="td-card-close" aria-label="Hide" onClick={() => setHidden(true)}>×</button>
      </header>
      <ul>
        <li>
          <strong>Island:</strong> {world.state === 'ready' ? 'ready' : world.message || 'waiting for the car'}
          {' · '}{r.mb.toFixed(1)}{r.expectMb ? ` of about ${r.expectMb.toFixed(0)}` : ''} MB in {r.files} files
          {lastAgo !== null && `, the last ${lastAgo < 1.5 ? 'just now' : `${Math.round(lastAgo)} s ago`}`}
        </li>
        <li>
          <strong>Physics:</strong> {sim.state === 'ready' ? 'ready' : sim.message || 'waiting'}{sim.cause && ` (${sim.cause})`}
          {' · '}{physicsInWorker() ? 'in a worker' : 'on the page'}
        </li>
      </ul>
      {r.errors.length ? (
        <>
          <p className="td-loading-head">Errors</p>
          <ol className="td-loading-errors">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ol>
        </>
      ) : <p className="muted">No errors so far.</p>}
      <p className="td-loading-device">
        Graphics {choice}{currentGraphics().half ? ' (half textures)' : ''} · {plainName(chip()) || 'chip unknown'}
        {nav.deviceMemory ? ` · ${nav.deviceMemory} GB` : ''}{nav.hardwareConcurrency ? ` · ${nav.hardwareConcurrency} cores` : ''}
        <br />{navigator.userAgent}
      </p>
      <div className="td-menu-buttons">
        <button onClick={reloadPlain}>Reload</button>
        <button onClick={reloadLight} title="Sets the graphics to Light (change it back in Settings)">Reload on Light, physics on the page</button>
      </div>
      <p className="muted">A screenshot of this card shows what is stuck.</p>
    </div>
  )
}
