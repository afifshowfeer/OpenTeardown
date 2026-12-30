import type { ReactNode } from 'react'

/** A gear wheel's outline: `teeth` teeth between radii `inner` and `outer`, round (12, 12). */
function cog(teeth: number, inner: number, outer: number) {
  const step = (Math.PI * 2) / teeth
  const pts: string[] = []
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    for (const [da, r] of [[-0.3, inner], [-0.16, outer], [0.16, outer], [0.3, inner]] as const) {
      const t = a + da * step * 1.5
      pts.push(`${(12 + r * Math.cos(t)).toFixed(2)} ${(12 + r * Math.sin(t)).toFixed(2)}`)
    }
  }
  return `M${pts.join('L')}Z`
}

/**
 * Line symbols on a 24 by 24 grid, drawn in the text's colour (2026-12-22, the test drive's symbol buttons). Each is
 * paths only, so a button's colour (lit, pressed, warning) carries to its symbol.
 */
const PATHS = {
  close: <path d="M6 6l12 12M18 6 6 18" />,
  fullscreen: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  readouts: <path d="M5 20v-8M10 20V5M15 20v-6M20 20V9M3 20h18" />,
  settings: <><path d={cog(8, 7.2, 9.6)} /><circle cx="12" cy="12" r="3" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.6M12 17.2v.1" /></>,
  pause: <path d="M8.5 5v14M15.5 5v14" />,
  play: <path d="M7.5 5v14l11-7z" />,
  power: <path d="M12 3v8M6.4 6.6a8 8 0 1 0 11.2 0" />,
  hazard: <path d="M12 3.5 21.5 20h-19zM12 9.5l4.3 7.3H7.7z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z" />,
  camera: <path d="M3 7.5h11.5v9H3zM14.5 10.5 21 7v10l-6.5-3.5" />,
  pip: <><path d="M3 5h18v14H3z" /><path d="M12.5 11.5h6v5h-6z" fill="currentColor" /></>,
  replay: <path d="M11 6.5 4 12l7 5.5zM20 6.5 13 12l7 5.5z" />,
  reset: <path d="M4 4.5v5h5M4.6 9.5A8 8 0 1 1 4 13.5" />,
  keyboard: <path d="M2.5 6.5h19v11h-19zM6 10h.01M9.3 10h.01M12.6 10h.01M15.9 10h.01M19 10h.01M7 14h10" />,
  slow: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5v3.5" /></>,
  wheel: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.3" /><path d="M3.3 10.5h6.5M14.2 10.5h6.5M12 14.3V21" /></>,
  map: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  display: <path d="M3 4.5h18v11.5H3zM8.5 20h7M12 16v4" />,
  gamepad: <path d="M7 8h10a4.5 4.5 0 0 1 4.4 5.4l-.5 2.4a2.7 2.7 0 0 1-4.6 1.3L14.6 15H9.4l-1.7 2.1a2.7 2.7 0 0 1-4.6-1.3l-.5-2.4A4.5 4.5 0 0 1 7 8zM8 10.5v3M6.5 12h3M15.5 11h.01M17.5 13h.01" />,
  handbrake: <><circle cx="12" cy="12" r="6.5" /><path d="M10.3 15.2V8.8h2.4a2.1 2.1 0 0 1 0 4.2h-2.4M4.5 6.5a9 9 0 0 0 0 11M19.5 6.5a9 9 0 0 1 0 11" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  sound: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />,
  mute: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5" />,
  pedals: <path d="M5 4.5h5v10H5zM14 7.5h5v7h-5zM7.5 14.5v5M16.5 14.5v5M4 19.5h16" />,
  car: <><path d="M3.5 16.5v-3.2l2.1-5.3h12.8l2.1 5.3v3.2zM3.5 13.3h17" /><circle cx="7.5" cy="16.5" r="1.8" /><circle cx="16.5" cy="16.5" r="1.8" /></>,
  swap: <path d="M4 8.5h14l-3.5-3.5M20 15.5H6l3.5 3.5" />,
  flag: <path d="M5 21V4M5 4.5h12l-2.5 4 2.5 4H5" />,
  // The explorer's own page (2026-12-23): header, view tools, and a symbol for each kind of working view.
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  forward: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  parts: <path d="M9.5 6.5h11M9.5 12h11M9.5 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.1" /></>,
  share: <path d="M12 14.5v-11M7.8 7.7 12 3.5l4.2 4.2M8 10.5H5.5v10h13v-10H16" />,
  install: <path d="M12 3.5v11M7.5 10 12 14.5l4.5-4.5M5 19.5h14" />,
  explode: <path d="M9.5 9.5h5v5h-5zM7 7 3.5 3.5M3.5 7V3.5H7M17 7l3.5-3.5M17 3.5h3.5V7M7 17l-3.5 3.5M3.5 17v3.5H7M17 17l3.5 3.5M20.5 17v3.5H17" />,
  assemble: <path d="M9.5 9.5h5v5h-5zM3.5 3.5 7 7M7 3.8V7H3.8M20.5 3.5 17 7M17 3.8V7h3.2M3.5 20.5 7 17M7 20.2V17H3.8M20.5 20.5 17 17M17 20.2V17h3.2" />,
  drawing: <path d="M4.5 19.5l1-4.2L16 4.8l3.2 3.2L8.7 18.5zM13.8 7l3.2 3.2M4 21h16" />,
  rotate: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15" />,
  pointer: <path d="M6 3.5 18 10.6l-5.2 1.4 3 6.1-2.4 1.2-3-6.2L6 17z" />,
  road: <path d="M8.5 3.5 4 20.5M15.5 3.5l4.5 17M12 4.5v2.5M12 10.5v3M12 17v3.5" />,
  engine: <path d="M6 10h10l2 2h1.5v-1.5H21v7h-1.5V16H18l-2.5 2.5H9L6 16zM6 13H3.5M3.5 10.5v5M8.5 7.5h6M11.5 7.5V10" />,
  cooling: <><path d="M10 14.2V5.5a2 2 0 0 1 4 0v8.7a3.8 3.8 0 1 1-4 0z" /><path d="M12 9.5v6.5M17 7.5c1-.7 2-.7 3 0M17 11c1-.7 2-.7 3 0" /></>,
  suspension: <path d="M6.5 3.5h11M6.5 20.5h11M12 3.5v2L8 7l8 2.5-8 2.5 8 2.5-8 2.5 4 1.5v2" />,
  brakes: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.4" /><path d="M14.3 2.7a9.5 9.5 0 0 1 7 7l-3.2.8a6.3 6.3 0 0 0-4.6-4.6z" fill="currentColor" /></>,
  lights: <path d="M10.5 6C7 6 4.5 8.7 4.5 12s2.5 6 6 6zM14 8h6.5M14 12h6.5M14 16h6.5" />,
  wipers: <path d="M3.5 18.5 6 6h12l2.5 12.5zM9.5 17.5 6.8 9.5M15.5 17.5l-2.7-8" />,
  climate: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" />,
  // The working views' docks (2026-12-23): after the car's own tell-tales where there is one.
  dipped: <path d="M10.5 6C7 6 4.5 8.7 4.5 12s2.5 6 6 6zM14 7.5l6.5 2M14 11.5l6.5 2M14 15.5l6.5 2" />,
  fog: <path d="M13.5 6c3.5 0 6 2.7 6 6s-2.5 6-6 6zM3.5 8h7M3.5 12h7M3.5 16h7M7 5.5c-1.2 2 1.2 4.3 0 6.5s1.2 4.5 0 6.5" />,
  heat: <path d="M8 19.5c-1.6-2 1.6-4 0-6s1.6-4 0-6M12 19.5c-1.6-2 1.6-4 0-6s1.6-4 0-6M16 19.5c-1.6-2 1.6-4 0-6s1.6-4 0-6M6 4.5h12" />,
  recirculate: <path d="M3.5 18.5h17M5 18.5l2.2-6.5h9.6l2.2 6.5M9 9.5a3.6 3.6 0 1 1 6.6 2M15.8 8.6v3h-3" />,
  fan: <><circle cx="12" cy="12" r="1.8" /><path d="M12 10.2c-.4-3.4.8-6.2 3.2-6.2 2.6 0 2.5 3.6-1.6 6.6M13.7 12.8c3 1.3 4.9 3.8 3.7 5.9-1.3 2.2-4.3.4-4.8-4.6M10.4 12.9c-2.7 2-5.8 2.3-7-.2-1.1-2.3 2.2-3.9 6.5-1.9" /></>,
  abs: <><circle cx="12" cy="12" r="9.5" /><text x="12" y="14.6" fontSize="7.2" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">ABS</text></>,
  cabin: <path d="M5 13.5h14M7 13.5a5 5 0 0 1 10 0M12 16.5v3M7.5 16l-1.5 2.5M16.5 16l1.5 2.5" />,
  reverse: <><rect x="4" y="4" width="16" height="16" rx="3.5" /><text x="12" y="16.2" fontSize="11" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">R</text></>,
  centre: <><circle cx="12" cy="12" r="3" /><path d="M12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21" /></>,
  'turn-left': <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4.5H9" />,
  key: <><circle cx="8" cy="12" r="3.8" /><path d="M11.8 12H21M17.5 12v3M20.3 12v2.6" /></>,
  // The views' slim bars (2026-12-23, second take): roads, what the car is doing, gauges.
  brake: <><circle cx="12" cy="12" r="6" /><path d="M4 6.5a9 9 0 0 0 0 11M20 6.5a9 9 0 0 1 0 11M12 8.8v3.8M12 15.2v.1" /></>,
  hump: <path d="M2.5 17h5c2.2 0 2.4-7 4.5-7s2.3 7 4.5 7h5" />,
  pothole: <path d="M2.5 9.5h6c1.3 0 1.4 6 3.5 6s2.2-6 3.5-6h6" />,
  corner: <path d="M5.5 20.5V14a6.5 6.5 0 0 1 6.5-6.5h7.5M16.5 4.5l3 3-3 3" />,
  rough: <path d="M2.5 15l2.4-3 2.3 3 2.4-3.5 2.4 3.5 2.3-3 2.4 3.5 2.3-3.5 2.5 3" />,
  parked: <><rect x="4" y="4" width="16" height="16" rx="3.5" /><path d="M10 17V8h3a2.6 2.6 0 0 1 0 5.2h-3" /></>,
  town: <path d="M3.5 20.5h17M5 20.5V10h4.5v10.5M9.5 20.5v-15h6v15M15.5 20.5V12H19v8.5M11.8 8.5h1.4M11.8 11.5h1.4M11.8 14.5h1.4" />,
  hill: <path d="M3 19.5h18V8.5zM8 14.5l5.5-3.2M13.5 11.3l-2.8-.4M13.5 11.3l-1.2 2.5" />,
  thermo: <path d="M10 14.2V5.5a2 2 0 0 1 4 0v8.7a3.8 3.8 0 1 1-4 0zM12 9.5v6.5" />,
  speed: <path d="M4 16.5a8 8 0 1 1 16 0M12 16.5l4-5M12 16.5h.01M6.5 11.2l1.1.6M12 7v1.2M17.5 11.2l-1.1.6" />,
  updown: <path d="M12 3.5v17M8 7.2l4-3.7 4 3.7M8 16.8l4 3.7 4-3.7" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

/** One symbol, sized by the text (1.25em). Decorative: the button around it carries the words, in aria-label. */
export default function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className ? `icon ${className}` : 'icon'} viewBox="0 0 24 24" aria-hidden focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  )
}
