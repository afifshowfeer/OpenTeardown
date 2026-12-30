import type { Path } from '../sim/paths.ts'
import './readouts.css'

/**
 * The way through a machine (sim/paths.ts) as a list: a station to each line, joined to the next where something gets through, with its
 * figures as words and bars. The bars repeat the words, so a screen reader hears only the words.
 */
export function PathList({ label, path }: { label: string; path: Path }) {
  return (
    <>
      <ol className="path" role="list" aria-label={label}>
        {path.stations.map((s) => (
          <li key={s.name} className={s.passes ? 'on' : undefined}>
            <span className="path-name"><strong>{s.name}</strong> <span className="muted">{s.how}</span></span>
            <span className="path-figures">
              {s.figures.map((f, i) => (
                <span key={i}>
                  {f.text}{' '}
                  {f.share !== undefined && (
                    <span className={f.value < 0 ? `path-bar ${f.kind} back` : `path-bar ${f.kind}`} aria-hidden="true">
                      <span style={{ width: `${(f.share * 100).toFixed(1)}%`, backgroundColor: f.colour }} />
                    </span>
                  )}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <p className="path-note">{path.note}</p>
    </>
  )
}
