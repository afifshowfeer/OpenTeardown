import { useEffect, useState } from 'react'
import { useEscape } from './escape.ts'
import { keyName, normalise, reserved, type Keymap } from './keys.ts'

/** The list of keys. Click an action's key, then press the key you want instead. */
export default function KeysPanel({ keymap, note }: { keymap: Keymap; note?: string }) {
  const [waiting, setWaiting] = useState<string | null>(null)

  useEffect(() => {
    if (!waiting) return
    // Ahead of everything else, so the key being chosen does not work the car.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (reserved(e.code)) return
      keymap.rebind(waiting, normalise(e.code))
      setWaiting(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [waiting, keymap])
  useEscape(waiting !== null, () => setWaiting(null))

  return (
    <div className="dock-drawer dock-keys">
      <p>Click a key to change it, then press the new one. Esc cancels.</p>
      <dl>
        {keymap.actions.map(({ id, label, keys }) => (
          <div key={id}>
            <dt>{label}</dt>
            <dd>
              <button
                className={waiting === id ? 'waiting' : ''}
                aria-label={`Change the key for ${label}`}
                onClick={(e) => {
                  e.currentTarget.blur()
                  setWaiting(waiting === id ? null : id)
                }}
              >
                {waiting === id ? 'press a key…' : keys.length ? keys.map((k) => <kbd key={k}>{keyName(k)}</kbd>) : 'none'}
              </button>
            </dd>
          </div>
        ))}
      </dl>
      {note && <p>{note}</p>}
      <button disabled={!keymap.changed} onClick={keymap.reset}>Reset to defaults</button>
    </div>
  )
}
