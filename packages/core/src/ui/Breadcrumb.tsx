import { viewPath, type Index } from '../data/hierarchy.ts'
import { useStore } from '../store.ts'

/**
 * Where you are in the model, over the top left of the 3D view: the model, then each assembly opened, then the part.
 * Shown only once something is open (2026-12-23: on its own the model's name was a row of its own with nothing in it).
 */
export default function Breadcrumb({ index, modelName, noun }: { index: Index; modelName: string; noun: string }) {
  const { focusId, selectedId, select, reset } = useStore()
  const path = viewPath(index, focusId, selectedId)
  if (!path.length) return null
  return (
    <nav className="breadcrumb" aria-label="Where you are">
      <button onClick={reset} title={`Back to the whole ${noun}`}>{modelName}</button>
      {path.map((c, i) => (
        <span key={c.id}>
          <span className="breadcrumb-sep" aria-hidden="true">›</span>
          <button aria-current={i === path.length - 1 ? 'location' : undefined} onClick={() => select(index, c.id)}>{c.name}</button>
        </span>
      ))}
    </nav>
  )
}
