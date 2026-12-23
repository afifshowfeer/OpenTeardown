import { useState, type ReactNode } from 'react'
import type { Keymap } from './keys.ts'
import Icon from './Icon.tsx'
import KeysPanel from './KeysPanel.tsx'

/** Whether a folding dock was last left open, by its `fold` name (folded until the player opens it). */
function readOpen(name: string) {
  try {
    return localStorage.getItem(`dock-open:${name}`) === '1'
  } catch {
    return false
  }
}

function saveOpen(name: string, open: boolean) {
  try {
    localStorage.setItem(`dock-open:${name}`, open ? '1' : '0')
  } catch {
    // Private windows may refuse: the choice then lasts until the page closes.
  }
}

/**
 * The control bar every working view shares, along the bottom of the 3D view. The controls used all the
 * time sit in the bar; camera looks and options are in a Settings drawer, and the keys are listed under Keys.
 *
 * With `fold` the bar starts folded away (2026-12-22: on a laptop the test drive is driven from the keyboard, and the
 * full bar covered a third of the view): only `summary` shows, beside the Settings and Keys buttons and a small
 * Controls button that opens it; `folded` keeps a control or two faint at the sides. Whether it was left open is remembered under that name.
 * `foldIcon` makes that button a symbol; `noKeys` leaves the Keys button out, for a view that lists its keys elsewhere.
 *
 * `looks` (2026-12-23): the view's camera positions, a row of their own over the panel beside Settings and Keys, one
 * tap away rather than inside Settings, since they are what a visitor changes most.
 */
export default function Dock<L extends string = string>({ children, settings, keys, note, fold, summary, folded, foldIcon, noKeys, looks }: {
  children: ReactNode
  settings?: ReactNode
  keys: Keymap
  /** Anything else worth knowing, shown under the keys. */
  note?: string
  /** Starts folded away, remembered under this name. */
  fold?: string
  /** What stays on show while folded (the speed, say). */
  summary?: ReactNode
  /** Controls kept at the sides while folded, faint until the pointer is over them: [left, right]. */
  folded?: [ReactNode, ReactNode]
  /** The fold button as a symbol (an Icon), its words on hover. */
  foldIcon?: ReactNode
  /** No Keys button: the view lists its keys itself. */
  noKeys?: boolean
  /** The camera positions to pick from, over the panel. */
  looks?: { looks: Record<L, { label: string }>; value: L; onChange: (look: L) => void }
}) {
  const [open, setOpen] = useState<'settings' | 'keys' | null>(null)
  const [shown, setShown] = useState(() => (fold ? readOpen(fold) : true))
  const toggle = (name: 'settings' | 'keys') => setOpen((now) => (now === name ? null : name))
  const show = (on: boolean) => {
    setShown(on)
    if (fold) saveOpen(fold, on)
  }
  return (
    <div className={shown ? 'dock' : 'dock folded'}>
      {open === 'settings' && <div className="dock-drawer">{settings}</div>}
      {open === 'keys' && <KeysPanel keymap={keys} note={note} />}
      <div className="dock-tools">
        {!shown && summary && <span className="dock-summary">{summary}</span>}
        {fold && (foldIcon ? (
          <button className="dock-fold icon-button" aria-expanded={shown} onClick={() => show(!shown)}
            aria-label={shown ? 'Hide the controls' : 'Show the controls'} title={shown ? 'Hide the on-screen controls' : 'On-screen controls'}>
            {foldIcon}
          </button>
        ) : (
          <button className="dock-fold" aria-expanded={shown} onClick={() => show(!shown)}
            title={shown ? 'Fold the controls away' : 'Show the controls'}>
            {shown ? '▾ Hide controls' : '▴ Controls'}
          </button>
        ))}
        {looks && (
          <div className="dock-looks" role="radiogroup" aria-label="Camera">
            <Icon name="camera" className="dock-looks-icon" />
            {(Object.keys(looks.looks) as L[]).map((name) => (
              <button key={name} role="radio" aria-checked={looks.value === name} onClick={() => looks.onChange(name)}>
                {looks.looks[name].label}
              </button>
            ))}
          </div>
        )}
        {settings && (
          <button className="dock-tool" aria-expanded={open === 'settings'} onClick={() => toggle('settings')} title="Options for this view">
            <Icon name="settings" />
            <span>Settings</span>
          </button>
        )}
        {!noKeys && (
          <button className="dock-tool keys-tool" aria-expanded={open === 'keys'} onClick={() => toggle('keys')} title="The keys, and changing them">
            <Icon name="keyboard" />
            <span>Keys</span>
          </button>
        )}
      </div>
      {shown && <div className="dock-main">{children}</div>}
      {!shown && folded && (
        <div className="dock-aside">
          <div>{folded[0]}</div>
          <div>{folded[1]}</div>
        </div>
      )}
    </div>
  )
}
