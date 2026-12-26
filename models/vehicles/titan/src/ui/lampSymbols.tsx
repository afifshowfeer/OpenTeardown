import { SYMBOL_PATHS, type SymbolId } from './symbolPaths.ts'

export type LampSymbolId = SymbolId

/** A dashboard symbol in the colour of the text round it. */
export function LampSymbol({ id }: { id: LampSymbolId }) {
  return (
    <svg className="lamp-symbol" viewBox="0 0 24 16" aria-hidden focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={SYMBOL_PATHS[id]} />
    </svg>
  )
}
