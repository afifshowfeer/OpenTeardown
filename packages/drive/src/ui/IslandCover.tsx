import { useEffect, useRef, useState } from 'react'
import { retryView } from '@openteardown/core/open-view'
import type { ViewStore } from '@openteardown/core/views'
import { UPDATED } from '../world/loadFailure.ts'
import { loadReport, timeLeft, watchLoading } from './loadWatch.ts'

watchLoading()

/** Whether the island, or the physics on it, is in: what a drive's store says of each. */
interface Part { state: string; message: string }

/** What stands in the way of driving, in words; empty while nothing does. */
export const failureOf = (world: Part, sim: Part) =>
  world.state === 'missing' || world.state === 'error' ? world.message : sim.state === 'error' ? sim.message : ''

/** False from the opening of the drive until the island and the physics have both been ready once. */
export function useOpened(world: Part, sim: Part) {
  const ready = world.state === 'ready' && sim.state === 'ready'
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (ready) setOpened(true)
  }, [ready])
  return opened || ready
}

/**
 * Over the whole view while a drive opens, which is most of a minute on a slow connection: the island in a picture, what is being
 * done and how much has come in. If something fails it says what, with a button that tries again (and it tries by itself once the
 * device is back online). Nothing is drawn under it until the island can be (World.tsx).
 */
export default function IslandCover({ opened, world, sim, drive }: { opened: boolean; world: Part; sim: Part; drive: ViewStore }) {
  const failed = opened ? '' : failureOf(world, sim)
  const [gone, setGone] = useState(false)
  const [, tick] = useState(0)
  /** When this try began and how much was in by then: its pace says how long the rest takes. */
  const began = useRef<{ at: number; mb: number } | null>(null)
  const step = useRef('')
  useEffect(() => {
    if (opened) {
      // Once it has faded out (cover.css).
      const timer = setTimeout(() => setGone(true), 700)
      return () => clearTimeout(timer)
    }
    const timer = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [opened])
  useEffect(() => {
    if (!failed) return
    const again = () => retryView(drive)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [failed, drive])
  if (gone) return null

  if (failed) {
    began.current = null
    return (
      <div className="island-cover failed" role="alert">
        <div className="island-cover-card">
          <h2>The test drive could not start</h2>
          <p>{failed}</p>
          {failed === UPDATED ? <button onClick={() => location.reload()}>Reload the page</button>
            : <button onClick={() => retryView(drive)}>Try again</button>}
        </div>
      </div>
    )
  }

  const { mb, expectMb } = loadReport()
  const loading = !expectMb || mb < expectMb
  const from = (began.current ??= { at: performance.now(), mb })
  const left = timeLeft(mb, expectMb, mb - from.mb, (performance.now() - from.at) / 1000)
  // It keeps its last words while it fades.
  if (!opened) step.current = world.state !== 'ready' ? world.message || 'Loading the island…' : sim.message || 'Starting the physics…'
  const size = expectMb && loading ? `${mb.toFixed(0)} of about ${expectMb.toFixed(0)} MB` : ''
  return (
    <div className={opened ? 'island-cover leaving' : 'island-cover'}>
      <div className="island-cover-card">
        <p role="status">{step.current}</p>
        <div className={loading ? 'island-cover-bar' : 'island-cover-bar busy'} role="progressbar" aria-label="Island downloaded"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={loading ? Math.round((100 * mb) / (expectMb ?? Infinity)) : undefined} aria-valuetext={size || undefined}>
          <span style={{ width: `${loading ? Math.min(100, (100 * mb) / (expectMb ?? Infinity)) : 100}%` }} />
        </div>
        <p className="island-cover-size">
          {size}{size && left !== null && `, about ${left < 60 ? `${left} s` : `${left / 60} min`} left`}&nbsp;
        </p>
        <p className="island-cover-turn">Turn the phone on its side to drive.</p>
      </div>
    </div>
  )
}
