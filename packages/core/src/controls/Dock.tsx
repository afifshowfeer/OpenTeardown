import { useState, type ReactNode } from 'react'
import type { Keymap } from './keys.ts'
import KeysPanel from './KeysPanel.tsx'

/**
 * The control bar every working view shares, along the bottom of the 3D view. The controls used all the
 * time sit in the bar; camera looks and options are in a Settings drawer, and the keys are listed under Keys.
 */
export default function Dock({ children, settings, keys, note }: {
  children: ReactNode
  settings?: ReactNode
  keys: Keymap
  /** Anything else worth knowing, shown under the keys. */
  note?: string
}) {
  const [open, setOpen] = useState<'settings' | 'keys' | null>(null)
  const toggle = (name: 'settings' | 'keys') => setOpen((now) => (now === name ? null : name))
  return (
    <div className="dock">
      {open === 'settings' && <div className="dock-drawer">{settings}</div>}
      {open === 'keys' && <KeysPanel keymap={keys} note={note} />}
      <div className="dock-tools">
        {settings && (
          <button aria-expanded={open === 'settings'} onClick={() => toggle('settings')}>
            ⚙ Settings
          </button>
        )}
        <button className="keys-tool" aria-expanded={open === 'keys'} onClick={() => toggle('keys')}>
          ⌨ Keys
        </button>
      </div>
      <div className="dock-main">{children}</div>
    </div>
  )
}
