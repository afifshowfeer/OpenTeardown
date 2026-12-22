import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon, type IconName } from '@openteardown/core/controls'
import { tap } from './tap.ts'

const SHORT: Record<string, string> = { Backspace: '⌫', Space: '␣', Enter: '↵', Tab: '⇥', Home: '⇱', End: '⇲', Escape: 'Esc', Delete: 'Del' }

/** A key's name short enough for a button's corner (the full name is in its words). */
function shortKey(name: string) {
  return SHORT[name] ?? (name.length > 3 ? name.slice(0, 3) : name)
}

/**
 * A symbol button in the test drive's bars: its words in aria-label and on hover (with the key, where there is a
 * keyboard), the key also as a small badge in its corner. `onClick` works from any finger, also while other fingers
 * hold the pedals or the wheel (tap.ts).
 */
export default function BarButton({ icon, symbol, label, hotkey, pressed, expanded, className, onClick, children, ...rest }: {
  icon?: IconName
  /** Something else to draw in place of an Icon (a lamp's symbol). */
  symbol?: ReactNode
  label: string
  hotkey?: string
  pressed?: boolean
  expanded?: boolean
  className?: string
  onClick?: () => void
  children?: ReactNode
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'>) {
  const tapped = onClick ? tap(onClick) : undefined
  const { onPointerUp, ...others } = rest
  return (
    <button className={className ? `bar-button ${className}` : 'bar-button'} aria-label={label} title={hotkey ? `${label} (${hotkey})` : label}
      aria-pressed={pressed} aria-expanded={expanded} {...others} onClick={tapped?.onClick}
      onPointerUp={(e) => {
        onPointerUp?.(e)
        tapped?.onPointerUp(e)
      }}>
      {icon ? <Icon name={icon} /> : symbol}
      {children}
      {hotkey && <kbd className="key-badge" aria-hidden>{shortKey(hotkey)}</kbd>}
    </button>
  )
}
