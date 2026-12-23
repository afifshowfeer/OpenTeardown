import type { ReactNode } from 'react'

/**
 * Building blocks for a working view's dock (2026-12-23), so every view reads the same way: the panel is split into
 * titled sections in the order a driver meets them; an on/off control is a Switch; one choice of several is a
 * Segmented row. A key's letter sits in the button's corner (kit.css), not in its words.
 */

/** One titled part of the dock: "Headlamps", "Fan", "Try a stop". */
export function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={className ? `dock-section ${className}` : 'dock-section'} aria-label={title}>
      <h3 className="dock-section-title">{title}</h3>
      <div className="dock-section-body">{children}</div>
    </section>
  )
}

/**
 * An on/off control with a symbol and a lamp, lit in the colour the car's own tell-tale would use (`tone`: blue for
 * main beam or A/C, amber for fog, red for hazards, green for a running engine, orange otherwise).
 */
export function Switch({ on, label, icon, hotkey, tone = 'orange', title, disabled, onToggle, className }: {
  on: boolean
  label: ReactNode
  icon?: ReactNode
  hotkey?: string
  tone?: 'orange' | 'blue' | 'amber' | 'red' | 'green'
  title?: string
  disabled?: boolean
  onToggle: () => void
  className?: string
}) {
  return (
    <button className={`switch tone-${tone}${className ? ` ${className}` : ''}`} aria-pressed={on} title={title} disabled={disabled} onClick={onToggle}>
      {icon}
      <span className="switch-label">{label}</span>
      <span className="switch-lamp" aria-hidden="true" />
      {hotkey && <kbd>{hotkey}</kbd>}
    </button>
  )
}

export interface Choice<T> {
  value: T
  label: ReactNode
  /** Smaller words under the label (the wiper switch's "Intermittent" under INT). */
  note?: ReactNode
  hotkey?: string
  title?: string
}

/** One choice of several, as a row (or with `column`, a list) of joined buttons. */
export function Segmented<T extends string | number>({ label, value, choices, onChange, column, className }: {
  /** For screen readers: what is being chosen. */
  label: string
  value: T | null
  choices: Choice<T>[]
  onChange: (value: T) => void
  column?: boolean
  className?: string
}) {
  return (
    <div className={`segmented${column ? ' column' : ''}${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label}>
      {choices.map((c) => (
        <button key={String(c.value)} role="radio" aria-checked={value === c.value} title={c.title} onClick={() => onChange(c.value)}>
          <span className="segmented-label">{c.label}</span>
          {c.note && <span className="segmented-note">{c.note}</span>}
          {/* A key that only repeats the label (the fan's 1 to 4) is left out. */}
          {c.hotkey && c.hotkey !== c.label && <kbd>{c.hotkey}</kbd>}
        </button>
      ))}
    </div>
  )
}
