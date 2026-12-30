import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Something a working view can do from the keyboard. The user can give it another key. */
export interface Action {
  id: string
  /** What it does, as listed in the Keys panel. */
  label: string
  /**
   * Default keys, named by their position (KeyboardEvent.code: 'KeyW', 'ShiftLeft', 'Digit1'), so they stay
   * put on any keyboard layout and while Shift is held. The number pad counts as the number row.
   */
  keys: string[]
  /** Runs once when a key goes down. */
  press?: () => void
  /** Runs again for as long as the key repeats. */
  repeat?: () => void
  /** Runs with true when the first of its keys goes down, and false when the last comes up. */
  hold?: (down: boolean) => void
}

interface Bindings {
  /** Keys the user chose, by view and then action. */
  chosen: Record<string, Record<string, string[]>>
  set: (view: string, keys: Record<string, string[]>) => void
  reset: (view: string) => void
}

const useBindings = create<Bindings>()(
  persist(
    (set) => ({
      chosen: {},
      set: (view, keys) => set((s) => ({ chosen: { ...s.chosen, [view]: { ...s.chosen[view], ...keys } } })),
      reset: (view) => set((s) => ({ chosen: { ...s.chosen, [view]: {} } })),
    }),
    { name: 'openteardown-keys' },
  ),
)

export const normalise = (code: string) => code.replace(/^Numpad(\d)$/, 'Digit$1')

/** Keys that cannot be given to an action: they belong to the browser or close the view. */
export const reserved = (code: string) => /^(Escape|Tab|F\d+|(Control|Alt|Meta|OS)(Left|Right))$/.test(code)

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: 'R Shift',
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Comma: ',',
  Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
}

/** A key as it is printed. */
export const keyName = (code: string) => NAMES[code] ?? code.replace(/^(Key|Digit)/, '')

/**
 * Whether the focus was last moved with the keyboard. Only then do Space and Enter belong to the button that has it: one clicked with
 * the mouse keeps the focus too, and Space would press it again in the middle of a drive instead of pulling the handbrake.
 */
let tabbed = false
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') tabbed = true
  }, true)
  window.addEventListener('pointerdown', () => {
    tabbed = false
  }, true)
}

/** Keys the focused control needs for itself. */
function busy(target: EventTarget | null, code: string) {
  if (tabbed && (code === 'Space' || code === 'Enter') && target instanceof HTMLElement && target.closest('button, a[href], summary')) return true
  if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return true
  if (!(target instanceof HTMLInputElement)) return false
  if (target.type === 'checkbox') return code === 'Space'
  return target.type !== 'range' || code.startsWith('Arrow')
}

export interface Keymap {
  actions: { id: string; label: string; keys: string[] }[]
  /** The first key of an action, as printed, for a hint beside its button. */
  name: (id: string) => string
  /** Gives an action a new key, taking it away from whatever had it. */
  rebind: (id: string, code: string) => void
  reset: () => void
  changed: boolean
}

/** The keyboard for a working view, while it is open, with the user's own keys applied. */
export function useKeys(view: string, actions: Action[]): Keymap {
  const chosen = useBindings((s) => s.chosen[view])
  const bound = actions.map((action) => ({ ...action, keys: chosen?.[action.id] ?? action.keys }))
  const latest = useRef(bound)
  latest.current = bound

  useEffect(() => {
    /** Keys held down, and the action each is holding. */
    const down = new Map<string, string>()
    const letGo = (id: string) => {
      if (![...down.values()].includes(id)) latest.current.find((a) => a.id === id)?.hold?.(false)
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || busy(e.target, e.code)) return
      const code = normalise(e.code)
      const action = latest.current.find((a) => a.keys.includes(code))
      if (!action) return
      e.preventDefault()
      if (action.hold && !down.has(code)) {
        const already = [...down.values()].includes(action.id)
        down.set(code, action.id)
        if (!already) action.hold(true)
      }
      if (e.repeat) action.repeat?.()
      else (action.press ?? action.repeat)?.()
    }
    const onUp = (e: KeyboardEvent) => {
      const code = normalise(e.code)
      const id = down.get(code)
      if (id === undefined) return
      e.preventDefault()
      down.delete(code)
      letGo(id)
    }
    const release = () => {
      const ids = new Set(down.values())
      down.clear()
      ids.forEach(letGo)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', release)
      release()
    }
  }, [])

  return {
    actions: bound.map(({ id, label, keys }) => ({ id, label, keys })),
    name: (id) => {
      const code = bound.find((a) => a.id === id)?.keys[0]
      return code ? keyName(code) : '–'
    },
    rebind: (id, code) => {
      const changes: Record<string, string[]> = {}
      for (const a of bound) if (a.keys.includes(code)) changes[a.id] = a.keys.filter((k) => k !== code)
      changes[id] = [code]
      useBindings.getState().set(view, changes)
    },
    reset: () => useBindings.getState().reset(view),
    changed: Object.keys(chosen ?? {}).length > 0,
  }
}
