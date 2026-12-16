import { useEffect, useRef, useState } from 'react'
import {
  ANALOGUE, ANALOGUE_LABELS, captureStep, inputName, inputValue, newCapture, RAMPABLE, type Capture,
} from '../sim/padBindings.ts'
import { activePad, buttonValues } from './gamepad.ts'
import { usePadBindings } from './padStore.ts'
import { ACTIONS } from './testDriveActions.ts'

/** Every control and action a controller can be given, in the order listed. */
const ROWS: { id: string; label: string }[] = [
  ...ANALOGUE.map((id) => ({ id, label: ANALOGUE_LABELS[id] })),
  ...ACTIONS.filter((a) => a.press).map((a) => ({ id: a.id, label: a.label })),
]

/**
 * The controller's bindings, under Settings (TEST_DRIVE 7). Click a control, then press the button, or push the
 * pedal, stick or wheel all the way and let go: that both picks the input and measures its travel. The pedals and
 * steering can be analogue or on/off; each row shows how far its input is pressed now. Esc cancels.
 */
export default function PadPanel() {
  const map = usePadBindings((s) => s.map)
  const learning = usePadBindings((s) => s.learning)
  const { learn, bind, setRamp, clear, reset } = usePadBindings.getState()
  const [pad, setPadInfo] = useState<{ id: string; standard: boolean } | null>(null)
  const [live, setLive] = useState<Record<string, number>>({})
  const capture = useRef<Capture | null>(null)

  // Watch the controller: its name, each binding's value now, and (while learning) the input being chosen.
  useEffect(() => {
    let frame = 0
    let last = performance.now()
    let shown = 0
    const step = (now: number) => {
      frame = requestAnimationFrame(step)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const gp = activePad()
      const { learning: id, map: m } = usePadBindings.getState()
      if (!gp) {
        capture.current = null
        setPadInfo((p) => (p ? null : p))
        return
      }
      setPadInfo((p) => (p && p.id === gp.id ? p : { id: gp.id, standard: gp.mapping === 'standard' }))
      const buttons = buttonValues(gp)
      if (id) {
        capture.current ??= newCapture(gp.axes, buttons)
        const input = captureStep(capture.current, gp.axes, buttons, dt)
        if (input) {
          capture.current = null
          bind(id, input)
        }
      } else capture.current = null
      if (now - shown > 60) {
        shown = now
        const values: Record<string, number> = {}
        for (const [k, b] of Object.entries(m)) if (b) values[k] = inputValue(b.input, gp.axes, buttons)
        setLive(values)
      }
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [bind])

  // Esc cancels learning (ahead of the view's own Esc, which would close it).
  useEffect(() => {
    if (!learning) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      learn(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [learning, learn])
  useEffect(() => () => usePadBindings.getState().learn(null), [])

  const standard = pad?.standard ?? true
  return (
    <div className="dock-keys td-pad">
      <p>
        {pad ? <>Controller: <strong>{pad.id}</strong></> : 'No controller seen yet: connect one and press any button.'}
        {' '}Click a control, then press its button, or push the pedal, stick or wheel all the way and let go. Esc cancels.
      </p>
      <dl>
        {ROWS.map(({ id, label }) => {
          const b = map[id]
          const waiting = learning === id
          return (
            <div key={id}>
              <dt>{label}</dt>
              <dd>
                {b && <span className="td-pad-meter" aria-hidden><span style={{ width: `${(live[id] ?? 0) * 100}%` }} /></span>}
                {b && RAMPABLE.has(id) && (
                  <button className="td-pad-mode" aria-pressed={!b.ramp} title="Analogue follows how far it is pressed; on/off moves the control at the keys' rate"
                    onClick={() => setRamp(id, !b.ramp)}>{b.ramp ? 'on/off' : 'analogue'}</button>
                )}
                <button className={waiting ? 'waiting' : ''} aria-label={`Change the controller input for ${label}`}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    learn(waiting ? null : id)
                  }}>
                  {waiting ? 'press or move…' : b ? inputName(b.input, standard) : 'none'}
                </button>
                {b && <button className="td-pad-clear" aria-label={`Clear the controller input for ${label}`} onClick={() => clear(id)}>✕</button>}
              </dd>
            </div>
          )
        })}
      </dl>
      <button onClick={reset}>Reset controller to defaults</button>
    </div>
  )
}
