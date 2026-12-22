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
