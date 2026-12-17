import type { ReactNode } from 'react'
import type { ModelPack } from '@openteardown/core'

const KINDS: Record<string, string> = { vehicle: 'Vehicles', bike: 'Bikes', electronics: 'Electronics', machine: 'Machines' }

/** The home page: every model, grouped by kind. */
export default function ModelPicker({ models, onOpen, extra }: { models: ModelPack[]; onOpen: (id: string) => void; extra?: ReactNode }) {
  const kinds = [...new Set(models.map((m) => m.kind))]
  return (
    <div className="picker">
      <header>
        <h1>OpenTeardown</h1>
        <p>Take machines apart in 3D, and watch them work.</p>
        {extra && <div className="picker-extra">{extra}</div>}
      </header>
      {kinds.map((kind) => (
        <section key={kind}>
          <h2 className="group">{KINDS[kind] ?? kind}</h2>
          <ul>
            {models.filter((m) => m.kind === kind).map((m) => (
              <li key={m.id}>
                <button onClick={() => onOpen(m.id)}>
                  <strong>{m.name}</strong>
                  <span className="muted">{m.summary}</span>
                  {m.views.length > 0 && <span className="small">{m.views.map((v) => v.label).join(' · ')}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
