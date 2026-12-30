import { useState } from 'react'
import type { Keymap } from '@openteardown/core/controls'
import BarButton from '@openteardown/drive/ui/BarButton.tsx'
import { CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive } from '../sim/testDriveStore.ts'
import { HEAD_LABELS, HEAD_SWITCH } from '../sim/lights.ts'
import { Cluster, LampSymbol, useLitLamps } from './TestDriveLights.tsx'
import { ReplayButton, ResetButton } from './OffCourse.tsx'
import { PipButton } from './PipControls.tsx'
import { lastTab, type MenuTab } from '@openteardown/drive/ui/SettingsFrame.tsx'
import SettingsMenu from './SettingsMenu.tsx'
import * as Shared from '@openteardown/drive/ui/barParts.tsx'
import { useTouchPrefs } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

function EngineButton({ hotkey }: { hotkey?: string }) {
  const engine = useTestDrive((s) => s.readout?.engine ?? 'off')
  return <Shared.EngineButton engine={engine} hotkey={hotkey} onClick={() => td().ignition()} />
}

function HeadlampButton({ hotkey }: { hotkey?: string }) {
  const head = useTestDrive((s) => s.lights.head)
  const lit = useLitLamps()
  const next = HEAD_SWITCH[(HEAD_SWITCH.indexOf(head) + 1) % HEAD_SWITCH.length]
  const on = head === 'side' ? lit.LitTail > 0 : lit.LitDipped > 0 || (head === 'auto' && lit.LitTail > 0)
  return (
    <Shared.HeadlampButton head={head} lit={on} symbol={<LampSymbol id={head === 'side' ? 'side' : 'dipped'} />} hotkey={hotkey}
      label={HEAD_LABELS[head]} next={HEAD_LABELS[next]} onClick={() => td().setHeadlamps(next)} />
  )
}

function MainBeamButton({ hotkey }: { hotkey?: string }) {
  const main = useTestDrive((s) => s.lights.main)
  const flash = useTestDrive((s) => s.lights.flash)
  const lit = useLitLamps().LitMain > 0
  return (
    <Shared.MainBeamButton main={main} flash={flash} lit={lit} symbol={<LampSymbol id="main" />} hotkey={hotkey}
      onToggle={() => td().setMainBeam(!td().lights.main)} onFlash={(down) => td().flashMain(down)} />
  )
}

function HazardButton({ hotkey }: { hotkey?: string }) {
  const on = useTestDrive((s) => s.lights.hazards)
  const lit = useLitLamps()
  return <Shared.HazardButton on={on} lit={lit.LitTurnL > 0} hotkey={hotkey} onClick={() => td().toggleHazards()} />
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
  return <Shared.DayNightButton night={night} onClick={() => td().setNight(!night)} />
}

function TimeScaleButton({ hotkey }: { hotkey?: string }) {
  const scale = useTestDrive((s) => s.timeScale)
  return <Shared.TimeScaleButton scale={scale} hotkey={hotkey} onClick={() => td().cycleTimeScale()} />
}

function CameraButton({ hotkey }: { hotkey?: string }) {
  const mode = useTestDrive((s) => s.camera.mode)
  return (
    <Shared.CameraButton mode={mode} labels={CAMERA_LABELS} driving={DRIVING_CAMERAS} parts={SYSTEM_CAMERAS} hotkey={hotkey}
      onPick={(c) => td().pickCamera(c)} />
  )
}

/** The speed and gear (and revs) between the indicator arrows, with the lit lamps' telltales under them. */
function Hud({ touch, keys }: { touch?: boolean; keys?: Keymap }) {
  const gear = useTestDrive((s) => s.readout?.gear ?? 'N')
  const speed = useTestDrive((s) => Math.abs(Math.round(s.readout?.speedKmh ?? 0)))
  const rpm = useTestDrive((s) => Math.round((s.readout?.rpm ?? 0) / 100) * 100)
  return (
    <Cluster touch hotkeys={keys ? [keys.name('indicateLeft'), keys.name('indicateRight')] : undefined}>
      <Shared.Hud speed={speed} gear={gear} rpm={rpm} touch={touch} />
    </Cluster>
  )
}

/**
 * The test drive's top bar (2026-12-22), the same on a phone and a laptop, in groups that each sit in their own pill:
 * the menu (settings; on a laptop also pause and the keys), the speed and gear between the indicator arrows, the car
 * (engine and every lamp, each one tap), and the view (camera, corner window, slow motion, replay, reset). Symbols,
 * their words on hover and for screen readers; a laptop shows each one's key at its foot. On a phone each is 44 px, and what is
 * also in Settings gives way as the bar gets narrower (styles.css).
 */
export default function TestDriveBar({ touch, keys, onHelp }: { touch?: boolean; keys?: Keymap; onHelp?: () => void }) {
  const paused = useTestDrive((s) => s.paused)
  const [menu, setMenu] = useState<MenuTab | null>(null)
  const k = (id: string) => keys?.name(id)
  // On a phone the help card's first showing is a menu in itself: keep the menu shut under it.
  const coached = useTouchPrefs((s) => s.coached)
  return (
    <>
      <div className={touch ? 'td-bar a1-tbar touch' : 'td-bar a1-tbar'} role="toolbar" aria-label="Test drive">
        <div className="td-bar-group" role="group" aria-label="Menu">
          <BarButton icon="settings" label="Settings" expanded={!!menu} onClick={() => setMenu(menu ? null : lastTab())} />
          {!touch && <BarButton icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} hotkey={k('pause')} pressed={paused}
            className="pause" onClick={() => td().togglePause()} />}
          {!touch && <BarButton icon="keyboard" label="Keys and controller" expanded={menu === 'controls'} className="keys"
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
