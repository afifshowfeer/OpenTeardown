import { useEffect, useRef, useState } from 'react'
import type { Keymap } from '@openteardown/core/controls'
import BarButton from './BarButton.tsx'
import { CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive, type CameraMode } from '../sim/testDriveStore.ts'
import { HEAD_LABELS, HEAD_SWITCH } from '../sim/lights.ts'
import { Cluster, LampSymbol, useLitLamps } from './TestDriveLights.tsx'
import { ReplayButton, ResetButton } from './OffCourse.tsx'
import { PipButton } from './PipControls.tsx'
import SettingsMenu, { lastTab, type MenuTab } from './SettingsMenu.tsx'
import { SCALE_NAMES } from './settingsParts.tsx'
import { useTouchPrefs } from './touchPrefs.ts'
import { tap } from './tap.ts'

const td = () => useTestDrive.getState()

/** How long a press on the main-beam button lasts before it is a flash (held) rather than the switch (a tap). */
const FLASH_MS = 350

/** Start or stop the engine: grey while off, amber while cranking, green while running. */
function EngineButton({ hotkey }: { hotkey?: string }) {
  const engine = useTestDrive((s) => s.readout?.engine ?? 'off')
  return (
    <BarButton icon="power" className={`engine ${engine}`} hotkey={hotkey} pressed={engine !== 'off'} onClick={() => td().ignition()}
      label={engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Starting the engine' : 'Stop engine'} />
  )
}

/**
 * The headlamp switch as one button: each tap turns it on a click (Auto, Off, Side, Dipped, as the H key does). It
 * shows the switch's place, green while those lamps are lit; Auto has an A.
 */
function HeadlampButton({ hotkey }: { hotkey?: string }) {
  const head = useTestDrive((s) => s.lights.head)
  const lit = useLitLamps()
  const next = HEAD_SWITCH[(HEAD_SWITCH.indexOf(head) + 1) % HEAD_SWITCH.length]
  const on = head === 'side' ? lit.LitTail > 0 : lit.LitDipped > 0 || (head === 'auto' && lit.LitTail > 0)
  return (
    <BarButton symbol={<LampSymbol id={head === 'side' ? 'side' : 'dipped'} />} hotkey={hotkey}
      className={`lamp head-${head}${on ? ' lit' : ''}`} onClick={() => td().setHeadlamps(next)}
      label={`Headlamps: ${HEAD_LABELS[head]}. Tap for ${HEAD_LABELS[next]}`}>
      {head === 'auto' && <span className="lamp-badge" aria-hidden>A</span>}
      {head === 'off' && <span className="lamp-slash" aria-hidden />}
    </BarButton>
  )
}

/** Main beam: a tap is the switch; held, it flashes while held. Blue while lit. */
function MainBeamButton({ hotkey }: { hotkey?: string }) {
  const main = useTestDrive((s) => s.lights.main)
  const flash = useTestDrive((s) => s.lights.flash)
  const lit = useLitLamps().LitMain > 0
  const timer = useRef<number | null>(null)
  const flashing = useRef(false)
  const end = (tap: boolean) => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    if (flashing.current) td().flashMain(false)
    else if (tap) td().setMainBeam(!td().lights.main)
    flashing.current = false
  }
  return (
    <BarButton symbol={<LampSymbol id="main" />} hotkey={hotkey} className={`lamp main${lit ? ' lit' : ''}`} pressed={main || flash}
      label={main ? 'Main beam on. Tap: off; hold: flash' : 'Main beam. Tap: on; hold: flash'}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        timer.current = window.setTimeout(() => {
          flashing.current = true
          td().flashMain(true)
        }, FLASH_MS)
      }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)} onLostPointerCapture={() => end(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          td().setMainBeam(!td().lights.main)
        }
      }} />
  )
}

function HazardButton({ hotkey }: { hotkey?: string }) {
  const on = useTestDrive((s) => s.lights.hazards)
  const lit = useLitLamps()
  return (
    <BarButton icon="hazard" hotkey={hotkey} pressed={on} className={`hazard${on ? ' on' : ''}${on && lit.LitTurnL > 0 ? ' lit' : ''}`}
      label={on ? 'Hazard lamps off' : 'Hazard lamps'} onClick={() => td().toggleHazards()} />
  )
}

function FogButton() {
  const on = useTestDrive((s) => s.lights.fog)
  const lit = useLitLamps().LitFog > 0
  return (
    <BarButton symbol={<LampSymbol id="fog" />} pressed={on} className={`lamp fog${lit ? ' lit' : ''}`}
      label={on ? 'Rear fog lamp off' : 'Rear fog lamp'} onClick={() => td().setFogLamp(!td().lights.fog)} />
  )
}

function DayNightButton() {
  const night = useTestDrive((s) => s.night)
  return (
    <BarButton icon={night ? 'moon' : 'sun'} className={night ? 'night' : 'day'}
      label={night ? 'Night: tap for day' : 'Day: tap for night'} onClick={() => td().setNight(!night)} />
  )
}

function TimeScaleButton({ hotkey }: { hotkey?: string }) {
  const scale = useTestDrive((s) => s.timeScale)
  return (
    <BarButton icon="slow" hotkey={hotkey} pressed={scale !== 1} onClick={() => td().cycleTimeScale()}
      label={`Game speed: ${SCALE_NAMES[scale] ?? `${scale}×`}. Tap for slower`}>
      {scale !== 1 && <span className="lamp-badge wide" aria-hidden>{scale === 0.25 ? '¼' : '⅒'}</span>}
    </BarButton>
  )
}

/** The camera: a button opening the list of cameras, the driving ones and the parts seen through the body. */
function CameraButton({ hotkey }: { hotkey?: string }) {
  const mode = useTestDrive((s) => s.camera.mode)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  const pick = (c: CameraMode) => {
    td().pickCamera(c)
    setOpen(false)
  }
  const item = (c: CameraMode) => (
    <button key={c} role="menuitemradio" aria-checked={mode === c} {...tap(() => pick(c))}>{CAMERA_LABELS[c]}</button>
  )
  return (
    <div className="bar-pop-anchor" ref={box}>
      <BarButton icon="camera" hotkey={hotkey} expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}
        label={`Camera: ${CAMERA_LABELS[mode]}`} />
      {open && (
        <div className="bar-pop" role="menu" aria-label="Camera">
          <h4>Driving</h4>
          <div className="bar-pop-grid">{DRIVING_CAMERAS.map(item)}</div>
          <h4>Parts, through the body</h4>
          <div className="bar-pop-grid">{SYSTEM_CAMERAS.map(item)}</div>
        </div>
      )}
    </div>
  )
}

/** The speed and gear (and revs) between the indicator arrows, with the lit lamps' telltales under them. */
function Hud({ touch, keys }: { touch?: boolean; keys?: Keymap }) {
  const gear = useTestDrive((s) => s.readout?.gear ?? 'N')
  const speed = useTestDrive((s) => Math.abs(Math.round(s.readout?.speedKmh ?? 0)))
  const rpm = useTestDrive((s) => Math.round((s.readout?.rpm ?? 0) / 100) * 100)
  return (
    <Cluster touch hotkeys={keys ? [keys.name('indicateLeft'), keys.name('indicateRight')] : undefined}>
      <span className={touch ? 'td-hud touch' : 'td-hud'} role="group" aria-label="Speed, revs and gear">
        <span className="td-hud-speed"><strong>{speed}</strong><small>km/h</small></span>
        <span className="td-hud-gear" aria-label={`Gear ${gear}`}>{gear}</span>
        <span className="td-hud-rpm"><strong>{rpm.toLocaleString('en-GB')}</strong><small>rpm</small></span>
      </span>
    </Cluster>
  )
}

/**
 * The test drive's top bar (2026-12-22), the same on a phone and a laptop, in groups that each sit in their own pill:
 * the menu (settings; on a laptop also pause and the keys), the speed and gear between the indicator arrows, the car
 * (engine and every lamp, each one tap), and the view (camera, corner window, slow motion, replay, reset). Symbols,
 * their words on hover and for screen readers; a laptop shows each one's key in its corner.
 */
export default function TestDriveBar({ touch, keys, onHelp }: { touch?: boolean; keys?: Keymap; onHelp?: () => void }) {
  const paused = useTestDrive((s) => s.paused)
  const [menu, setMenu] = useState<MenuTab | null>(null)
  const k = (id: string) => keys?.name(id)
  // On a phone the help card's first showing is a menu in itself: keep the menu shut under it.
  const coached = useTouchPrefs((s) => s.coached)
  return (
    <>
      <div className={touch ? 'td-bar touch' : 'td-bar'} role="toolbar" aria-label="Test drive">
        <div className="td-bar-group" role="group" aria-label="Menu">
          <BarButton icon="settings" label="Settings" expanded={!!menu} onClick={() => setMenu(menu ? null : lastTab())} />
          {!touch && <BarButton icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} hotkey={k('pause')} pressed={paused}
            onClick={() => td().togglePause()} />}
          {!touch && <BarButton icon="keyboard" label="Keys and controller" expanded={menu === 'controls'}
            onClick={() => setMenu(menu === 'controls' ? null : 'controls')} />}
        </div>
        <div className="td-bar-hud"><Hud touch={touch} keys={keys} /></div>
        <div className="td-bar-group" role="group" aria-label="Engine and lamps">
          <EngineButton hotkey={k('ignition')} />
          <HeadlampButton hotkey={k('headlamps')} />
          <MainBeamButton hotkey={k('mainBeam')} />
          <HazardButton hotkey={k('hazards')} />
          <FogButton />
          <DayNightButton />
        </div>
        <div className="td-bar-group" role="group" aria-label="View and replay">
          <CameraButton hotkey={keys ? k('driving') : undefined} />
          <PipButton hotkey={k('pip')} />
          {!touch && <TimeScaleButton hotkey={k('slow')} />}
          <ReplayButton hotkey={k('replay')} />
          <ResetButton hotkey={k('recover')} />
        </div>
      </div>
      {menu && (!touch || coached) && (
        <SettingsMenu tab={menu} onTab={setMenu} onClose={() => setMenu(null)} touch={touch} keys={keys}
          onHelp={onHelp && (() => {
            setMenu(null)
            onHelp()
          })} />
      )}
    </>
  )
}
