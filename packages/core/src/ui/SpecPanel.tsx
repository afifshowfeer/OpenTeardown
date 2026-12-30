import type { ReactNode } from 'react'
import type { Index } from '../data/hierarchy.ts'
import type { Spec, ModelFile } from '../data/schema.ts'
import { useStore } from '../store.ts'
import Share from './Share.tsx'

const STATUS_LABEL: Record<Spec['status'], string> = {
  verified: 'Verified',
  secondary: 'Secondary source',
  estimated: 'Estimated',
  illustrative: 'Illustrative',
  unavailable: 'Unavailable',
}

/**
 * The side panel: the picked part's specifications, or `intro` while nothing is picked. Over a table with invented figures a line says
 * so; the badges are for the rest (verified, estimated, unavailable).
 */
export default function SpecPanel({ index, model, sources, intro }: {
  index: Index
  model: ModelFile['model']
  sources: ModelFile['sources']
  intro?: ReactNode
}) {
  const { selectedId, select } = useStore()
  const component = selectedId ? index.byId.get(selectedId) : null

  if (!component) {
    return intro ?? <p className="muted">Select a part on the model or in the list to see its specifications.</p>
  }

  return (
    <>
      <p className="category">{component.category}</p>
      <h2>{component.name}</h2>
      <p>{component.description}</p>
      <Share key={component.id} />

      {component.specs.some((s) => s.status === 'illustrative') && (
        <p className="spec-note">Illustrative figures{model.fictional ? ` for a fictional ${model.kind}` : ''}</p>
      )}
      {component.specs.length > 0 && (
        <dl>
          {component.specs.map((spec) => {
            const source = spec.sourceId ? sources[spec.sourceId] : null
            return (
              <div key={spec.label} className="spec">
                <dt>{spec.label}</dt>
                <dd>
                  {spec.value === null ? (
                    <span className="muted">Not publicly verified</span>
                  ) : (
                    <strong>
                      {spec.value}
                      {spec.unit ? ` ${spec.unit}` : ''}
                    </strong>
                  )}
                  {spec.status !== 'illustrative' && <span className={`badge ${spec.status}`}>{STATUS_LABEL[spec.status]}</span>}
                  {source && (
                    <span className="source">
                      {source.url ? (
                        <a href={source.url} target="_blank" rel="noreferrer">
                          {source.title}
                        </a>
                      ) : (
                        source.title
                      )}
                      {spec.reference ? `, ${spec.reference}` : ''}
                    </span>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      )}

      {component.documents && (
        <>
          <h3>Documents</h3>
          <ul>
            {component.documents.map((d) => (
              <li key={d.url}>
                <a href={d.url} target="_blank" rel="noreferrer">
                  {d.label}
                </a>
                {d.page ? ` (${d.page})` : ''}
              </li>
            ))}
          </ul>
        </>
      )}

      {component.related && (
        <>
          <h3>Related parts</h3>
          <ul className="related">
            {component.related.map((id) => (
              <li key={id}>
                <button onClick={() => select(index, id)}>{index.byId.get(id)?.name}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
