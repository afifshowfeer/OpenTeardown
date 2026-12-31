import { useRef, useState } from 'react'
import { Icon, tap } from '@openteardown/core/controls'
import SteeringWheel from '@openteardown/drive/ui/SteeringWheel.tsx'
import { SteerChoice, TiltBar, TurnPhone } from '@openteardown/drive/ui/SteerRows.tsx'
import { WHEEL_LOCK } from '@openteardown/drive/ui/steerMath.ts'
import { useTilt } from '@openteardown/drive/ui/tilt.ts'
import SharedClutch from '@openteardown/drive/ui/TouchClutch.tsx'
import TouchFoot from '@openteardown/drive/ui/TouchFoot.tsx'
import { Assist, isManual } from '../sim/assists.ts'
import { clutchEngagement } from '../sim/clutch.ts'
import { currentDriver, useDrive } from '../sim/driveStore.ts'
import { LOCK_TURNS } from '../sim/steering.ts'
import { CLUTCH } from '../spec.ts'
import HGate, { PlusMinus, RangeSplit } from './HGate.tsx'
import Switches from './Switches.tsx'
import { useTouchPrefs } from './touchPrefs.ts'
import { useLive } from './useLive.ts'

/** The truck's own wheel, lock to lock, degrees. */
const REAL_LOCK = 2 * LOCK_TURNS * 360
const BITE = { start: CLUTCH.biteStart, full: CLUTCH.biteStart - CLUTCH.biteSpan }
const steerTouch = (v: number | null) => { currentDriver().touch.steer = v }

/** What the feet, the wheel and the switches do now, for the controls' own drawing. */
const useNow = () => useLive((t, d) => ({
  steer: Math.round(t.drive.steer * 200) / 200, clutch: Math.round(t.clutchPedal * 50) / 50, brake: Math.round(t.drive.brake * 50) / 50,
  throttle: Math.round(t.drive.throttle * 50) / 50, kmh: Math.round(Math.abs(t.speedKmh)), park: d.sw.parkBrake, stalk: d.sw.engineBrake,
  tray: (d.sw.locks ? 1 : 0) + d.sw.frontDrive + (d.sw.handThrottle ? 1 : 0) > 0,
}), { steer: 0, clutch: 0, brake: 0, throttle: 0, kmh: 0, park: 1, stalk: 0, tray: false })

/**
 * The truck on a touch screen (TRUCK_REVAMP.md 4.7), the car's layout with the truck's own buttons on the right: held sideways in
 * two hands. The left thumb has the 900° wheel, with the clutch's strip beside it at Realistic and Ultra Realistic; or, tilting the phone, the clutch
 * alone. The right thumb has the brake and accelerator side by side at the edge, and inside them the H gate with Range and
 * Split above it, + and − beside it (not at Ultra Realistic), and under it the spring brakes, the engine brake and a tray with the rest.
 */
export default function TouchDrive({ help, onHelp }: { help: boolean; onHelp: (open: boolean) => void }) {
  const assist = useDrive((s) => s.assist)
  const realTurns = useDrive((s) => s.realTurns)
  const steer = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const coached = useTouchPrefs((s) => s.coached)
  const asking = useDrive((s) => s.askMode) // the mode first, then how its controls work
  const [tray, setTray] = useState(false)
  const now = useNow()
  const tilt = steer === 'tilt', real = isManual(assist)
  useTilt(tilt, reverse, steerTouch)
  return (
    <div className={`td-touch tk-touch ${tilt ? 'tilt' : 'wheel'}${real ? ' real' : ''}`}>
      <div className="td-touch-left">
        {real && <Clutch value={now.clutch} />}
        {!tilt && <SteeringWheel value={now.steer} onChange={steerTouch} speedKmh={now.kmh} lock={realTurns ? REAL_LOCK : WHEEL_LOCK} />}
        {tilt && !real && <PlusMinus />}
      </div>
      <div className="td-touch-right">
        <div className="tk-lever">
          <RangeSplit />
          <div className="tk-lever-row">
            {(!tilt || real) && <PlusMinus />}
            <HGate size="large" />
          </div>
          <div className="tk-lever-row tk-under">
            <button className="tk-round red" aria-pressed={now.park === 1} aria-label={now.park ? 'Spring brakes on: release them' : 'Spring brakes: park'}
              {...tap(() => currentDriver().togglePark())}><Icon name="parked" /></button>
            <button className="tk-round blue" aria-pressed={now.stalk > 0} aria-label={`Engine brake: ${now.stalk ? `stage ${now.stalk - 1}` : 'off'}. Tap for the next stage`}
              {...tap(() => currentDriver().cycleStalk())}><span>EB<b>{now.stalk ? now.stalk - 1 : 'off'}</b></span></button>
            <button className={`tk-round${now.tray ? ' lit' : ''}`} data-opens="switches" aria-expanded={tray} aria-label="Locks, front drive, hand throttle and horn"
              {...tap(() => setTray((o) => !o))}><Icon name="updown" /></button>
          </div>
        </div>
        <Foot brake={now.brake} throttle={now.throttle} />
      </div>
      {tilt && <TiltBar steer={now.steer} />}
      {tray && <Switches touch onClose={() => setTray(false)} />}
      {!asking && (help || !coached) && <Coach real={real} ultra={assist === Assist.ultra} onClose={() => {
        onHelp(false)
        useTouchPrefs.getState().setCoached(true)
      }} />}
      <TurnPhone />
    </div>
  )
}

function Clutch({ value }: { value: number }) {
  return (
    <SharedClutch value={value} onChange={(v) => { currentDriver().touch.clutch = v }} onRelease={() => currentDriver().letGoClutch()}
      bite={BITE} engagement={clutchEngagement} />
  )
}

function Foot({ brake, throttle }: { brake: number; throttle: number }) {
  return <TouchFoot brake={brake} throttle={throttle} onChange={(p, v) => { currentDriver().touch[p] = v }} />
}

/** Steering, clutch and pedals alone (the mouse's dock on a laptop). */
export function TouchParts() {
  const now = useNow()
  const realTurns = useDrive((s) => s.realTurns)
  return (
    <>
      <Clutch value={now.clutch} />
      <SteeringWheel value={now.steer} onChange={steerTouch} speedKmh={now.kmh} lock={realTurns ? REAL_LOCK : WHEEL_LOCK} />
      <Foot brake={now.brake} throttle={now.throttle} />
    </>
  )
}

/** How to drive: where each thumb is, pulling away and the buttons. Shown once, and from Settings. */
function Coach({ real, ultra, onClose }: { real: boolean; ultra: boolean; onClose: () => void }) {
  const tilt = useTouchPrefs((s) => s.steer) === 'tilt'
  const card = useRef<HTMLDivElement>(null)
  return (
    <div className="td-coach" role="dialog" aria-label="How to drive">
      <div className="td-coach-card" ref={card}>
        <SteerChoice usePrefs={useTouchPrefs} />
        <div className="td-coach-hands">
          <div>
            <h3>Left thumb</h3>
            <p>{tilt ? <>Hold the phone like a wheel; Settings can centre it. </> : <><b>Wheel</b>: turn it round, 450° each way. </>}
              {real ? <><b>Clutch</b>: hold the strip and it is down; slide your thumb <b>down</b> to let it up through the blue band.</>
                : <>The clutch is worked for you.</>}</p>
          </div>
          <div>
            <h3>Right thumb</h3>
            <p><b>Brake | Accelerate</b> side by side: higher up for more, rock across to change. {ultra ? <>Drag the <b>lever</b> in the gate.</>
              : real ? <>Clutch down, then <b>+</b> or <b>−</b>, or drag the lever; set <b>Range</b> to HIGH before 5.</>
              : <><b>+</b> and <b>−</b> change gear, or drag the lever.</>}</p>
          </div>
        </div>
        <p className="td-coach-how">
          <b>Pulling away:</b> tap <Icon name="parked" className="inline" /> to let the spring brakes off, {real
            ? <>clutch down, {ultra ? 'drag the lever to 1' : <>tap <b>+</b></>}, then slide the clutch up slowly with a little accelerator.</>
            : <>tap <b>+</b> for a gear, then accelerate.</>}
        </p>
        <ul className="td-coach-keys">
          <li><b>Range</b> LOW is L and 1 to 4, HIGH is 5 to 8: set it first, it goes over as the lever passes neutral</li>
          <li><b>Split</b> L or H in any gear: set it, then ease off the accelerator (coasting, touch it) and it goes over. No clutch</li>
          <li><b>EB</b> Engine brake, for long hills</li>
          <li><Icon name="updown" className="inline" /> Locks, front drive, hand throttle, horn</li>
          <li><Icon name="power" className="inline" /> Engine</li>
          <li><Icon name="camera" className="inline" /> Cameras, also inside the parts</li>
        </ul>
        <button className="primary" onClick={onClose}>Drive</button>
      </div>
    </div>
  )
}
