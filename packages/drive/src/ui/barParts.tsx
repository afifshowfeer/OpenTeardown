import { useEffect, useRef, useState, type ReactNode } from 'react'
import { tap, useEscape, type IconName } from '@openteardown/core/controls'
import BarButton from './BarButton.tsx'
import { SCALE_NAMES } from './settingsParts.tsx'

/** The test drives' bar buttons that any vehicle has (task 13 phase 8): they show what they are told and say what was pressed. */

/** How long a press on the main-beam button lasts before it is a flash (held) rather than the switch (a tap). */
const FLASH_MS = 350

/** Start or stop the engine: grey while off, amber while cranking, green while running. */
export function EngineButton({ engine, hotkey, onClick }: { engine: string; hotkey?: string; onClick: () => void }) {
  return (
    <BarButton icon="power" className={`engine ${engine}`} hotkey={hotkey} pressed={engine !== 'off'} onClick={onClick}
      label={engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Starting the engine' : 'Stop engine'} />
  )
}

/**
 * The headlamp switch as one button: each tap turns it on a click (Auto, Off, Side, Dipped, as the H key does). It
 * shows the switch's place, green while those lamps are lit; Auto has an A.
 */
export function HeadlampButton({ head, lit, symbol, label, next, hotkey, onClick }: {
  head: string
  lit: boolean
  symbol: ReactNode
  label: string
  next: string
  hotkey?: string
  onClick: () => void
}) {
  return (
    <BarButton symbol={symbol} hotkey={hotkey}
      className={`lamp head-${head}${lit ? ' lit' : ''}`} onClick={onClick}
      label={`Headlamps: ${label}. Tap for ${next}`}>
      {head === 'auto' && <span className="lamp-badge" aria-hidden>A</span>}
      {head === 'off' && <span className="lamp-slash" aria-hidden />}
    </BarButton>
  )
}

/** Main beam: a tap is the switch; held, it flashes while held. Blue while lit. */
export function MainBeamButton({ main, flash, lit, symbol, hotkey, onToggle, onFlash }: {
  main: boolean
  flash: boolean
  lit: boolean
  symbol: ReactNode
  hotkey?: string
  onToggle: () => void
  onFlash: (down: boolean) => void
}) {
  const timer = useRef<number | null>(null)
  const flashing = useRef(false)
  const end = (tap: boolean) => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    if (flashing.current) onFlash(false)
    else if (tap) onToggle()
    flashing.current = false
  }
  return (
    <BarButton symbol={symbol} hotkey={hotkey} className={`lamp main${lit ? ' lit' : ''}`} pressed={main || flash}
      label={main ? 'Main beam on. Tap: off; hold: flash' : 'Main beam. Tap: on; hold: flash'}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        timer.current = window.setTimeout(() => {
          flashing.current = true
          onFlash(true)
        }, FLASH_MS)
      }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)} onLostPointerCapture={() => end(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggle()
        }
      }} />
  )
}

export function HazardButton({ on, lit, hotkey, onClick }: { on: boolean; lit: boolean; hotkey?: string; onClick: () => void }) {
  return (
    <BarButton icon="hazard" hotkey={hotkey} pressed={on} className={`hazard${on ? ' on' : ''}${on && lit ? ' lit' : ''}`}
      label={on ? 'Hazard lamps off' : 'Hazard lamps'} onClick={onClick} />
  )
}

export function DayNightButton({ night, onClick }: { night: boolean; onClick: () => void }) {
  return (
    <BarButton icon={night ? 'moon' : 'sun'} className={night ? 'night' : 'day'}
      label={night ? 'Night: tap for day' : 'Day: tap for night'} onClick={onClick} />
  )
}

export function TimeScaleButton({ scale, hotkey, onClick }: { scale: number; hotkey?: string; onClick: () => void }) {
  return (
    <BarButton icon="slow" className="slow" hotkey={hotkey} pressed={scale !== 1} onClick={onClick}
      label={`Game speed: ${SCALE_NAMES[scale] ?? `${scale}×`}. Tap for slower`}>
      {scale !== 1 && <span className="lamp-badge wide" aria-hidden>{scale === 0.25 ? '¼' : '⅒'}</span>}
    </BarButton>
  )
}

/** A button that opens a panel under it; a press anywhere else, or Escape, shuts it. `children` gets the function that shuts it. */
export function BarPop({ icon, symbol, label, title, hotkey, className, buttonClass, children }: {
  icon?: IconName
  symbol?: ReactNode
  /** The button's words, and the panel's name. */
  label: string
  title: string
  hotkey?: string
  className?: string
  buttonClass?: string
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  useEscape(open, () => setOpen(false))
  return (
    <div className="bar-pop-anchor" ref={box}>
      <BarButton icon={icon} symbol={symbol} hotkey={hotkey} expanded={open} aria-haspopup="menu" className={buttonClass} onClick={() => setOpen(!open)}
        label={label} />
      {open && (
        <div className={className ? `bar-pop ${className}` : 'bar-pop'} role="menu" aria-label={title}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** The camera: a button opening the list of cameras, the driving ones and the parts seen through the body. */
export function CameraButton<C extends string>({ mode, labels, driving, parts, onPick, hotkey }: {
  mode: C
  labels: Record<C, string>
  driving: readonly C[]
  parts: readonly C[]
  onPick: (c: C) => void
  hotkey?: string
}) {
  return (
    <BarPop icon="camera" hotkey={hotkey} label={`Camera: ${labels[mode]}`} title="Camera">
      {(close) => {
        const item = (c: C) => (
          <button key={c} role="menuitemradio" aria-checked={mode === c} {...tap(() => {
            onPick(c)
            close()
          })}>{labels[c]}</button>
        )
        return (
          <>
            <h4>Driving</h4>
            <div className="bar-pop-grid">{driving.map(item)}</div>
            <h4>Parts, through the body</h4>
            <div className="bar-pop-grid">{parts.map(item)}</div>
          </>
        )
      }}
    </BarPop>
  )
}

/** An indicator's arrow: a button that moves the stalk, green while that side's lamps are lit. */
export function TurnArrow({ side, lit, set, onPress, hotkey }: { side: 'left' | 'right'; lit: boolean; set: boolean; onPress: () => void; hotkey?: string }) {
  return (
    <button className={`turn-arrow ${side}${lit ? ' lit' : ''}`} aria-pressed={set} aria-label={`Indicate ${side}`} title={`Indicate ${side}`} {...tap(onPress)}>
      <svg viewBox="0 0 20 16" aria-hidden><path d="M1 8 10 1v4h9v6h-9v4z" /></svg>
      {hotkey && <kbd>{hotkey}</kbd>}
    </button>
  )
}

/** The speed, gear and revs in the middle of the bar. */
export function Hud({ speed, gear, rpm, touch }: { speed: number; gear: string | number; rpm: number; touch?: boolean }) {
  return (
    <span className={touch ? 'td-hud touch' : 'td-hud'} role="group" aria-label="Speed, revs and gear">
      <span className="td-hud-speed"><strong>{speed}</strong><small>km/h</small></span>
      <span className="td-hud-gear" aria-label={`Gear ${gear}`}>{gear}</span>
      <span className="td-hud-rpm"><strong>{rpm.toLocaleString('en-GB')}</strong><small>rpm</small></span>
    </span>
  )
}
