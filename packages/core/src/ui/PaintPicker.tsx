import { useAway } from '../controls/away.ts'
import { useEscape } from '../controls/escape.ts'
import { currentPaint, usePaint } from '../paint.ts'
import type { ModelPack } from '../views.ts'

/** The view tools' Paint button: the colour in use as its symbol. */
export function PaintButton({ pack, open, onToggle }: { pack: ModelPack; open: boolean; onToggle: () => void }) {
  const picked = usePaint((s) => s.paint[pack.id])
  if (!pack.paints) return null
  const paint = currentPaint(pack.paints, picked)
  return (
    <button className="tool" data-tool="paint" aria-expanded={open} aria-haspopup="dialog" aria-controls="paint-panel" onClick={onToggle}
      title={`Paint: ${paint.name}. Pick another colour`}>
      <span className="paint-dot" style={{ background: paint.colour }} aria-hidden="true" />
      <span>Paint</span>
    </button>
  )
}

/** The swatches and the roof switch, over the toolbar. */
export function PaintPanel({ pack, onClose }: { pack: ModelPack; onClose: () => void }) {
  const picked = usePaint((s) => s.paint[pack.id])
  const roof = usePaint((s) => !!s.roof[pack.id])
  const { pick, setRoof } = usePaint.getState()
  const paints = pack.paints
  // Escape, or a press outside, shuts the panel and leaves the car as it is.
  useEscape(true, onClose)
  useAway(true, '#paint-panel, [data-tool="paint"]', onClose)
  if (!paints) return null
  const current = currentPaint(paints, picked)
  return (
    <div id="paint-panel" className="paint-panel" role="dialog" aria-label="Paint">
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
