/** The usual dashboard symbols, as line drawings on a 24 by 16 grid (stroke 1.5, round ends): one source for the page's buttons
 *  (lampSymbols.tsx) and for the ones in the cab, which are drawn on a canvas (scene/cabFaces.ts). */
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const BOWL = 'M13 2.5c5 0 8 2.4 8 5.5s-3 5.5-8 5.5c1.6-3.5 1.6-7.5 0-11z'
const BOWL_BACK = 'M11 2.5C6 2.5 3 4.9 3 8s3 5.5 8 5.5c-1.6-3.5-1.6-7.5 0-11z'

export const SYMBOL_PATHS = {
  side: 'M10 4.5a4 4 0 0 0 0 7zM14 4.5a4 4 0 0 1 0 7zM5 4 2 2.5M4.3 8H1M5 12l-3 1.5M19 4l3-1.5M19.7 8H23M19 12l3 1.5',
  dipped: `${BOWL}M10 3l-7 2M10.6 6.5l-7 2M10.6 9.5l-7 2M10 13l-7 2`,
  main: `${BOWL}M10 3.5H3M10.6 6.5H3M10.6 9.5H3M10 12.5H3`,
  driving: `${ring(15.5, 8, 5)}M8.5 4H2M7.5 8H2M8.5 12H2M15.5 5.5v5M13 8h5`,
  roof: `M2 14h20M6 14V9.5h12V14${ring(9, 5.5, 2.6)}${ring(15, 5.5, 2.6)}`,
  fogFront: `${BOWL}M10.5 4 3 6M10.5 8 3 10M10.5 12 3 14M6.5 3c-1.2 2 1.2 4 0 6s1.2 4 0 6`,
  fogRear: `${BOWL_BACK}M13.5 4H21M13.5 8H21M13.5 12H21M17 2c-1.2 2 1.2 4 0 6s1.2 4 0 6`,
  work: 'M4 2.5h7l3.5 4-6 5L4 7zM16 8.5l5 1M14.5 11l4 3M11 12.5l1 2.5',
  beacon: 'M7.5 12V8a4.5 4.5 0 0 1 9 0v4zM5.5 14.5h13M4 6 1.5 5M20 6l2.5-1M12 1.5V.5',
  cab: 'M6 6.5a6 6 0 0 1 12 0zM12 9v4M7.5 9 5.5 12.5M16.5 9l2 3.5',
  arrowL: 'M2 8l9-6v3.7h10v4.6H11V14z',
  arrowR: 'M22 8l-9-6v3.7H3v4.6h10V14z',
  hazard: 'M12 1.5 21.5 14.5h-19zM12 5.8l4.6 6.4H7.4z',
  park: `${ring(12, 8, 5)}M5.2 2.5a8.5 8.5 0 0 0 0 11M18.8 2.5a8.5 8.5 0 0 1 0 11M10.6 10.8V5.4h1.9a1.6 1.6 0 0 1 0 3.2h-1.9`,
  airLow: `${ring(12, 8, 5)}M5.2 2.5a8.5 8.5 0 0 0 0 11M18.8 2.5a8.5 8.5 0 0 1 0 11M12 5.2v3.4M12 10.7v.1`,
  oil: 'M3 6l3 .8 1.5-1.3h7l1.7 1.8L21 5.5l-3.6 7H7V9.6L4 9zM9.5 5.3V3.4h3v1.9M22 9.5v1',
  charge: 'M3.5 5h17v8.5h-17zM6 5V3.2h3V5M15 5V3.2h3V5M6 9h3.2M14.8 9H18M16.4 7.4v3.2',
  locks: `M8 4H3.5M8 12H3.5M20.5 4H16M20.5 12H16M5.7 4v8M18.3 4v8M5.7 8h3.8M14.5 8h3.8M9.5 5.7l5 4.6M14.5 5.7l-5 4.6`,
  frontDrive: 'M5 2.5v3.6M19 2.5v3.6M5 4.3h14M5 9.9v3.6M19 9.9v3.6M5 11.7h14M12 4.3v7.4M10.2 6.2 12 4.3l1.8 1.9',
  engineBrake: `${ring(12, 8, 3.4)}M12 1.2v2M12 12.8v2M5.2 8h2M16.8 8h2M5 2.7a9 9 0 0 0-2 5.3 9 9 0 0 0 2 5.3M19 2.7A9 9 0 0 1 21 8a9 9 0 0 1-2 5.3`,
  abs: `${ring(12, 8, 6.3)}M7.9 9.8 9 6l1.1 3.8M8.3 8.8h1.4M11.2 6v3.8h.9a.95.95 0 0 0 0-1.9h-.9M12.1 7.9a.95.95 0 0 0 0-1.9h-.9M16.2 6.5c-.4-.6-1.9-.7-1.9.4 0 1.2 2.1.7 2.1 2 0 1.2-1.8 1.2-2.2.4`,
} as const

export type SymbolId = keyof typeof SYMBOL_PATHS
