import { viewPath, type Index } from '../data/hierarchy.ts'
import { useStore } from '../store.ts'

export default function Breadcrumb({ index, modelName }: { index: Index; modelName: string }) {
  const { focusId, selectedId, select, reset } = useStore()
  return (
    <div className="breadcrumb">
      <button onClick={reset}>{modelName}</button>
      {viewPath(index, focusId, selectedId).map((c) => (
        <span key={c.id}>
          › <button onClick={() => select(index, c.id)}>{c.name}</button>
        </span>
      ))}
    </div>
  )
}
