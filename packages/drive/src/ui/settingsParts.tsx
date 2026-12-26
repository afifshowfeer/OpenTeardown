import type { ReactNode } from 'react'
import { tap } from '@openteardown/core/controls'

/** The game speeds by name. */
export const SCALE_NAMES: Record<number, string> = { 1: 'real speed', 0.25: '¼ speed', 0.1: '1/10 speed' }

/**
 * One setting in the menu: its name (and a line on what it does) at the left, its control at the right, as in a
 * game's options screen. `hotkey` is the key that does the same while driving.
 */
export function Row({ label, hint, hotkey, children, wide }: {
  label: string
  hint?: ReactNode
  hotkey?: string
  children: ReactNode
  /** The control under the words, the full width (a long list of choices). */
  wide?: boolean
}) {
  return (
    <div className={wide ? 'td-opt wide' : 'td-opt'}>
      <div className="td-opt-text">
        <span>{label}{hotkey && <kbd>{hotkey}</kbd>}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="td-opt-control">{children}</div>
    </div>
  )
}

/** An on/off switch. */
export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <button className="td-switch" role="switch" aria-checked={checked} aria-label={label} {...tap(() => onChange(!checked))}>
      <span aria-hidden />
    </button>
  )
}

/** One choice of a few, side by side. */
export function Segmented<T extends string | number | boolean>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, ReactNode])[]
  onChange: (value: T) => void
}) {
  return (
    <div className="td-segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, name]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} {...tap(() => onChange(v))}>{name}</button>
      ))}
    </div>
  )
}
