import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useEscape } from './escape.ts'
import Icon, { type IconName } from './Icon.tsx'
import type { Keymap } from './keys.ts'
import KeysPanel from './KeysPanel.tsx'

/**
 * A working view's controls as one slim bar along the bottom of the 3D view (2026-12-23, second take): the look of the
 * test drive's top bar, so the views and the drive read alike. Small symbol buttons in pills, the key's letter in a
 * corner, the words on hover and for screen readers; slim sliders with a symbol and their value; the camera, the
 * view's options and its keys each behind one button at the end, opening upwards. The 3D view keeps the room.
 */

const SHORT: Record<string, string> = { Backspace: '⌫', Space: '␣', Enter: '↵', Tab: '⇥', Home: '⇱', End: '⇲', Escape: 'Esc', Delete: 'Del' }
/** A key's name short enough for a button's corner. */
const shortKey = (name: string) => SHORT[name] ?? (name.length > 3 ? name.slice(0, 3) : name)

export type Tone = 'orange' | 'green' | 'blue' | 'amber' | 'red'

/**
 * One button in the bar. Shows `icon`, `symbol` (any small drawing) or `text` (where the car itself prints words: the
 * wiper stalk's INT, an engine speed). `label` is its words, on hover and for screen readers. `pressed` lights it in
 * `tone`, a tell-tale's colour. `onHold` makes it work while held, by a pointer or by Space or Enter (a flash of the main beam, the
 * brake pedal).
 */
export function ViewButton({ icon, symbol, text, label, hotkey, pressed, tone = 'orange', disabled, onClick, onHold, className, children }: {
  icon?: IconName
  symbol?: ReactNode
  text?: ReactNode
  label: string
  hotkey?: string
  pressed?: boolean
  tone?: Tone
  disabled?: boolean
  onClick?: () => void
  onHold?: (down: boolean) => void
  className?: string
  children?: ReactNode
}) {
  const held = useRef(false)
  const setHeld = (down: boolean) => {
    if (held.current === down) return
    held.current = down
    onHold?.(down)
  }
  const letGo = () => setHeld(false)
  const presses = (e: KeyboardEvent) => e.key === 'Enter' || e.key === ' '
  const hold = onHold
    ? {
        onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setHeld(true)
        },
        onPointerUp: letGo,
        onPointerCancel: letGo,
        onLostPointerCapture: letGo,
        onKeyDown: (e: KeyboardEvent) => {
          if (!presses(e)) return
          e.preventDefault()
          setHeld(true)
        },
        onKeyUp: (e: KeyboardEvent) => {
          if (presses(e)) letGo()
        },
        onBlur: letGo,
      }
    : {}
  return (
    <button className={`vb-button tone-${tone}${text !== undefined ? ' text' : ''}${className ? ` ${className}` : ''}`}
      aria-label={label} title={hotkey ? `${label} (${hotkey})` : label} aria-pressed={pressed} disabled={disabled} onClick={onClick} {...hold}>
      {icon ? <Icon name={icon} /> : symbol}
      {text !== undefined && <span className="vb-text">{text}</span>}
      {children}
      {hotkey && <kbd className="vb-key" aria-hidden>{shortKey(hotkey)}</kbd>}
    </button>
  )
}

/** Buttons that belong together, in one pill. `label` names the group for screen readers. */
export function Pill({ label, lead, children, className }: { label: string; lead?: IconName; children: ReactNode; className?: string }) {
  return (
    <div className={className ? `vb-pill ${className}` : 'vb-pill'} role="group" aria-label={label}>
      {lead && <Icon name={lead} className="vb-lead" />}
      {children}
    </div>
  )
}

/** One choice of several as buttons in a pill: the chosen one lit. `lead` is a faint symbol naming the group (a fan). */
export function Choices<T extends string | number>({ label, lead, value, options, onChange, className }: {
  label: string
  lead?: IconName
  value: T | null
  options: { value: T; label: string; icon?: IconName; symbol?: ReactNode; text?: ReactNode; hotkey?: string }[]
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={className ? `vb-pill ${className}` : 'vb-pill'} role="radiogroup" aria-label={label}>
      {lead && <Icon name={lead} className="vb-lead" />}
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={value === o.value} aria-label={o.label}
          title={o.hotkey ? `${o.label} (${o.hotkey})` : o.label} onClick={() => onChange(o.value)}
          className={`vb-button tone-orange${o.text !== undefined ? ' text' : ''}`}>
          {o.icon ? <Icon name={o.icon} /> : o.symbol}
          {o.text !== undefined && <span className="vb-text">{o.text}</span>}
          {o.hotkey && <kbd className="vb-key" aria-hidden>{shortKey(o.hotkey)}</kbd>}
        </button>
      ))}
    </div>
  )
}

/**
 * A slim slider in a pill: a symbol, the track, the value. `marks` are places to jump to, drawn as ticks on the track
 * and clickable (the brake's light, firm and emergency stops). `className` styles the track (a cold-to-hot fill).
 */
export function Slider({ icon, symbol, label, value, min, max, step, show, onChange, marks, hotkeys, className, width, children }: {
  icon?: IconName
  symbol?: ReactNode
  label: string
  value: number
  min: number
  max: number
  step: number
  /** The value as words beside the track ("50 km/h"). */
  show: ReactNode
  onChange: (value: number) => void
  marks?: { value: number; label: string; hotkey?: string }[]
  /** Keys that move it, shown after the value: [down, up]. */
  hotkeys?: [string, string]
  className?: string
  /** The track's width, CSS (default 6.5rem). */
  width?: string
  /** Buttons after the value, in the same pill (let go, centre). */
  children?: ReactNode
}) {
  const at = (v: number) => `${((v - min) / (max - min)) * 100}%`
  return (
    <div className={className ? `vb-pill vb-slider ${className}` : 'vb-pill vb-slider'} title={hotkeys ? `${label} (${hotkeys.join(' ')})` : label}>
      {icon ? <Icon name={icon} /> : symbol}
      <span className="vb-track" style={width ? { width } : undefined}>
        <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
        {marks?.map((m) => (
          <button key={m.value} className="vb-mark" style={{ left: at(m.value) }} aria-label={m.label}
            title={m.hotkey ? `${m.label} (${m.hotkey})` : m.label} onClick={() => onChange(m.value)} />
        ))}
      </span>
      <span className="vb-value">{show}</span>
      {children}
    </div>
  )
}

/** The bar's end: the camera positions, the view's options and its keys, each a button opening a small menu upwards. */
function Tools<L extends string>({ looks, settings, keys, note, noKeys }: {
  looks?: { looks: Record<L, { label: string }>; value: L; onChange: (look: L) => void }
  settings?: ReactNode
  keys: Keymap
  note?: string
  noKeys?: boolean
}) {
  const [open, setOpen] = useState<'camera' | 'settings' | 'keys' | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(null)
    }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  useEscape(open !== null, () => setOpen(null))
  const toggle = (name: 'camera' | 'settings' | 'keys') => setOpen((now) => (now === name ? null : name))
  const current = looks ? looks.looks[looks.value]?.label : undefined
  return (
    <div className="vb-pill vb-tools" ref={box} role="group" aria-label="View">
      {looks && (
        <button className="vb-button tone-orange" aria-label={`Camera: ${current}`} title={`Camera: ${current}`} aria-haspopup="menu"
          aria-expanded={open === 'camera'} onClick={() => toggle('camera')}>
          <Icon name="camera" />
        </button>
      )}
      {settings && (
        <button className="vb-button tone-orange" aria-label="Options" title="Options for this view" aria-haspopup="dialog"
          aria-expanded={open === 'settings'} onClick={() => toggle('settings')}>
          <Icon name="settings" />
        </button>
      )}
      {!noKeys && (
        <button className="vb-button tone-orange vb-keys-tool" aria-label="Keys" title="The keys, and changing them" aria-haspopup="dialog"
          aria-expanded={open === 'keys'} onClick={() => toggle('keys')}>
          <Icon name="keyboard" />
        </button>
      )}
      {open === 'camera' && looks && (
        <div className="vb-pop" role="menu" aria-label="Camera">
          <h4>Camera</h4>
          {(Object.keys(looks.looks) as L[]).map((name) => (
            <button key={name} role="menuitemradio" aria-checked={looks.value === name} onClick={() => {
              looks.onChange(name)
              setOpen(null)
            }}>{looks.looks[name].label}</button>
          ))}
        </div>
      )}
      {open === 'settings' && (
        <div className="vb-pop vb-form" role="dialog" aria-label="Options">
          <h4>Options</h4>
          {settings}
        </div>
      )}
      {open === 'keys' && (
        <div className="vb-pop vb-keys">
          <KeysPanel keymap={keys} note={note} />
        </div>
      )}
    </div>
  )
}

/**
 * The bar itself, along the bottom of the 3D view, centred: the view's pills, then the tools. `aside` puts larger
 * controls at the sides, faint until used (the engine's clutch, gear lever and stick), as the test drive's folded
 * dock does; on a touch screen they stay clear, as they are the thumbs' controls there.
 */
export default function ViewBar<L extends string = string>({ children, looks, settings, keys, note, noKeys, aside, status }: {
  children: ReactNode
  looks?: { looks: Record<L, { label: string }>; value: L; onChange: (look: L) => void }
  settings?: ReactNode
  keys: Keymap
  note?: string
  noKeys?: boolean
  aside?: [ReactNode, ReactNode]
  /** A line over the bar (a warning from the view). */
  status?: ReactNode
}) {
  return (
    <div className="vb-dock">
      {aside && (
        <div className="vb-aside">
          <div>{aside[0]}</div>
          <div>{aside[1]}</div>
        </div>
      )}
      {status && <div className="vb-status" role="status">{status}</div>}
      <div className="vb">
        {children}
        <Tools looks={looks} settings={settings} keys={keys} note={note} noKeys={noKeys} />
      </div>
    </div>
  )
}
