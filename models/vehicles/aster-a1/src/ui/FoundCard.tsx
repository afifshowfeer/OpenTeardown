import { useEffect } from 'react'
import { CARD_SECONDS, useFound } from '../sim/found.ts'

/**
 * A sight found for the first time (task 10 phase 3, *provisional*): its one line in the corner for a few seconds, and how
 * many have been found.
 */
export function FoundCard() {
  const card = useFound((s) => s.card)
  const count = useFound((s) => s.seen.length)
  const total = useFound((s) => s.sights.length)
  useEffect(() => {
    if (!card) return
    const left = CARD_SECONDS * 1000 - (performance.now() - card.at)
    const t = setTimeout(() => useFound.getState().dismiss(), Math.max(0, left))
    return () => clearTimeout(t)
  }, [card])
  if (!card) return null
  return (
    <p className="td-found" role="status">
      <strong>Found</strong> {card.sight.view || card.sight.name.replace(/_/g, ' ')}
      <span className="muted"> · {count} of {total}</span>
    </p>
  )
}

/** For Readouts: how many sights have been found. */
export function FoundCount() {
  const count = useFound((s) => s.seen.length)
  const total = useFound((s) => s.sights.length)
  if (!total) return null
  return <div><dt>Sights found</dt><dd>{count} of {total}</dd></div>
}
