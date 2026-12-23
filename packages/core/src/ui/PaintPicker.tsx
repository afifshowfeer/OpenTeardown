import { currentPaint, usePaint } from '../paint.ts'
import type { ModelPack } from '../views.ts'

/** The toolbar's Paint button: the colour in use as a dot. */
export function PaintButton({ pack, open, onToggle }: { pack: ModelPack; open: boolean; onToggle: () => void }) {
  const picked = usePaint((s) => s.paint[pack.id])
  if (!pack.paints) return null
  const paint = currentPaint(pack.paints, picked)
  return (
    <button aria-expanded={open} aria-haspopup="true" onClick={onToggle} title={`Paint: ${paint.name}`}>
      <span className="paint-dot" style={{ background: paint.colour }} aria-hidden="true" />
      Paint
    </button>
  )
}

/** The swatches and the roof switch, over the toolbar. */
export function PaintPanel({ pack, onClose }: { pack: ModelPack; onClose: () => void }) {
  const picked = usePaint((s) => s.paint[pack.id])
  const roof = usePaint((s) => !!s.roof[pack.id])
  const { pick, setRoof } = usePaint.getState()
  const paints = pack.paints
  if (!paints) return null
  const current = currentPaint(paints, picked)
  return (
    <div className="paint-panel" role="dialog" aria-label="Paint" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="paint-swatches" role="radiogroup" aria-label="Colour">
        {paints.choices.map((p) => (
          <button key={p.name} role="radio" aria-checked={p === current} aria-label={p.name} title={p.name}
            className="paint-swatch" style={{ background: p.colour }} onClick={() => pick(pack.id, p.name)} />
        ))}
      </div>
      <span className="paint-name">{current.name}{current.metalness > 0.5 ? ', metallic' : ''}</span>
      {paints.roof && (
        <label className="paint-roof">
          <input type="checkbox" checked={roof} onChange={(e) => setRoof(pack.id, e.target.checked)} />
          {paints.roof.label}
        </label>
      )}
    </div>
  )
}
