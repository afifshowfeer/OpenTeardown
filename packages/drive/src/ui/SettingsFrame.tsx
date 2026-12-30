import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, useEscape, type IconName } from '@openteardown/core/controls'

export type MenuTab = 'driving' | 'camera' | 'world' | 'display' | 'controls'

/** The menu's pages, in the order a player looks for them: how it drives, what is seen, where and when, how it looks and sounds, the keys. */
const TABS: { id: MenuTab; label: string; icon: IconName }[] = [
  { id: 'driving', label: 'Driving', icon: 'wheel' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'world', label: 'World', icon: 'map' },
  { id: 'display', label: 'Display & sound', icon: 'display' },
  { id: 'controls', label: 'Controls', icon: 'gamepad' },
]

let opened: MenuTab = 'driving'
/** The page the menu was last left on, this visit. */
export const lastTab = () => opened

/**
 * A test drive's settings as a game's options menu: a rail of pages at the left, each a column of settings with the name at
 * the left and the control at the right (`children`: the page of `tab`); pause or resume, and on a phone how to drive, at the
 * top. The same menu on a laptop (over the middle of the view) and a phone (filling the height). Shared by the A1 and the
 * Titan (task 13 phase 8).
 */
export default function SettingsFrame({ tab, onTab, onClose, touch, paused, onPause, pauseKey, onHelp, children }: {
  tab: MenuTab
  onTab: (tab: MenuTab) => void
  onClose: () => void
  touch?: boolean
  paused: boolean
  onPause: () => void
  pauseKey?: string
  onHelp?: () => void
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    opened = tab
  }, [tab])
  // The focus goes into the menu, so the keyboard works it straight away, and back to where it was afterwards.
  useEffect(() => {
    const before = document.activeElement
    panel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  // Escape shuts the menu; the drive goes on.
  useEscape(true, onClose)
  const onTabKey = (e: ReactKeyboardEvent) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = (TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length
    onTab(TABS[i].id)
    panel.current?.querySelector<HTMLElement>(`#td-tab-${TABS[i].id}`)?.focus()
  }

  // At the top of the page, over everything (the explorer's own buttons included); in full screen too, since the
  // whole page is.
  return createPortal(
    <div className={touch ? 'td-menu-backdrop touch' : 'td-menu-backdrop'} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="td-menu" role="dialog" aria-modal="true" aria-label="Settings" ref={panel}>
        <header className="td-menu-head">
          <Icon name="settings" />
          <h2>Settings</h2>
          <span className="td-menu-crumb">{TABS.find((t) => t.id === tab)?.label}</span>
          <span className="td-menu-spacer" />
          <button className="td-menu-action" aria-pressed={paused} onClick={onPause}>
            <Icon name={paused ? 'play' : 'pause'} />{paused ? 'Resume' : 'Pause'}{pauseKey && <kbd>{pauseKey}</kbd>}
          </button>
          {onHelp && (
            <button className="td-menu-action" onClick={onHelp} aria-label="How to drive"><Icon name="help" /><span className="label-long">How to drive</span></button>
          )}
          <button className="icon-button td-menu-close" aria-label="Close settings" title="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="td-menu-tabs" role="tablist" aria-orientation="vertical" aria-label="Settings pages" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button key={t.id} id={`td-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="td-tab-page"
              tabIndex={tab === t.id ? 0 : -1} onClick={() => onTab(t.id)} title={t.label}>
              <Icon name={t.icon} /><span>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="td-menu-page" id="td-tab-page" role="tabpanel" aria-labelledby={`td-tab-${tab}`} key={tab}>
          {children}
        </div>
      </div>
    </div>
  , document.body)
}
