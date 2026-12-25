import type { ReactNode } from 'react'

/** The usual dashboard symbols for a truck's lamps, on a 24 by 16 grid, in the colour of the text round them. */
const BOWL = <path d="M13 2.5c5 0 8 2.4 8 5.5s-3 5.5-8 5.5c1.6-3.5 1.6-7.5 0-11z" />
const BOWL_BACK = <path d="M11 2.5C6 2.5 3 4.9 3 8s3 5.5 8 5.5c-1.6-3.5-1.6-7.5 0-11z" />
const SYMBOLS = {
  side: <><path d="M10 4.5a4 4 0 0 0 0 7zM14 4.5a4 4 0 0 1 0 7z" /><path d="M5 4 2 2.5M4.3 8H1M5 12l-3 1.5M19 4l3-1.5M19.7 8H23M19 12l3 1.5" /></>,
  dipped: <>{BOWL}<path d="m10 3-7 2M10.6 6.5l-7 2M10.6 9.5l-7 2M10 13l-7 2" /></>,
  main: <>{BOWL}<path d="M10 3.5H3M10.6 6.5H3M10.6 9.5H3M10 12.5H3" /></>,
  driving: <><circle cx="15.5" cy="8" r="5" /><path d="M8.5 4H2M7.5 8H2M8.5 12H2M15.5 5.5v5M13 8h5" /></>,
  roof: <><path d="M2 14h20M6 14V9.5h12V14" /><circle cx="9" cy="5.5" r="2.6" /><circle cx="15" cy="5.5" r="2.6" /></>,
  fogFront: <>{BOWL}<path d="M10.5 4 3 6M10.5 8 3 10M10.5 12 3 14M6.5 3c-1.2 2 1.2 4 0 6s1.2 4 0 6" /></>,
  fogRear: <>{BOWL_BACK}<path d="M13.5 4H21M13.5 8H21M13.5 12H21M17 2c-1.2 2 1.2 4 0 6s1.2 4 0 6" /></>,
  work: <><path d="M4 2.5h7l3.5 4-6 5L4 7z" /><path d="m16 8.5 5 1M14.5 11l4 3M11 12.5l1 2.5" /></>,
  beacon: <><path d="M7.5 12V8a4.5 4.5 0 0 1 9 0v4zM5.5 14.5h13" /><path d="M4 6 1.5 5M20 6l2.5-1M12 1.5V.5" /></>,
  cab: <><path d="M6 6.5a6 6 0 0 1 12 0zM12 9v4M7.5 9 5.5 12.5M16.5 9l2 3.5" /></>,
  arrowL: <path d="M2 8l9-6v3.7h10v4.6H11V14z" />,
  arrowR: <path d="M22 8l-9-6v3.7H3v4.6h10V14z" />,
  hazard: <path d="M12 1.5 21.5 14.5h-19zM12 5.8l4.6 6.4H7.4z" />,
} satisfies Record<string, ReactNode>

export type LampSymbolId = keyof typeof SYMBOLS

export function LampSymbol({ id }: { id: LampSymbolId }) {
  return <svg className="lamp-symbol" viewBox="0 0 24 16" aria-hidden focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{SYMBOLS[id]}</svg>
}
