import { useEffect, useRef } from 'react'
import { currentTruck, MATCH_GRIND, MATCH_WINDOW, useDrive } from '../sim/driveStore.ts'
import { ENGINE, AIR } from '../spec.ts'
import { Lock } from '../sim/driveline.ts'
import { Assist } from '../sim/assists.ts'
import { TransState, transmission, transState, transText } from '../sim/transmission.ts'
import { gearName } from '../sim/driveHand.ts'
import type { LampLevels } from '../sim/lamps.ts'
import type { Truck } from '../sim/truck.ts'
import { LampSymbol, type LampSymbolId } from './lampSymbols.tsx'
import { useLive } from './useLive.ts'

/**
 * The truck's dashboard over the road (TRUCK.md phase 9 step 3): the rev counter with its green band, the speed, the gear
 * (LL, LH, 1L … 8H, N), the range and the splitter (preselected shown apart from engaged), what the
 * transmission is doing (transmission.ts), the clutch pedal, the two air gauges, boost, the engine brake's stage, the lock lamps, the front drive lamp, the low air lamp (its buzzer is in scene/truckSound.ts), the
 * spring brake lamp and ABS. On a phone the same, smaller. Read from the truck every frame and written straight into the
 * page (no React render per frame).
 */

const RPM_MAX = 2500

/**
 * Whether the match meter shows: while the lever heads for a gear that is not in; never at Realistic, which matches it, and at Ultra
 * Realistic only with its diagnostics on.
 */
function meterShown(t: Truck) {
  const aim = t.shifter.heading, main = t.gearbox.main, level = t.drive.assist
  if (level === Assist.real || (level === Assist.ultra && !useDrive.getState().diagnostics)) return false
  return aim !== 0 && !(main.engaged && main.gear === aim)
}
const ARC = 240
/** A point on the rev counter's arc for an rpm, on a circle of radius r centred at (50, 50). */
function arcPoint(rpm: number, r: number) {
  const a = ((-ARC / 2 + (ARC * Math.min(RPM_MAX, Math.max(0, rpm))) / RPM_MAX) * Math.PI) / 180
  return [50 + r * Math.sin(a), 50 - r * Math.cos(a)]
}
function arcPath(from: number, to: number, r: number) {
  const [x0, y0] = arcPoint(from, r), [x1, y1] = arcPoint(to, r)
  const large = ((to - from) / RPM_MAX) * ARC > 180 ? 1 : 0
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

const LOCK_LAMPS: [number, string, string][] = [
  [Lock.centre, 'C', 'Centre differential lock'],
  [Lock.interAxleFront, '12', 'Inter-axle lock, axles 1 and 2'],
  [Lock.interAxleRear, '34', 'Inter-axle lock, axles 3 and 4'],
  [Lock.axle1, '1', 'Axle 1 lock'],
  [Lock.axle2, '2', 'Axle 2 lock'],
  [Lock.axle3, '3', 'Axle 3 lock'],
  [Lock.axle4, '4', 'Axle 4 lock'],
]

export default function Hud({ compact = false }: { compact?: boolean }) {
  const el = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = el.current!
    const q = <T extends Element>(s: string) => root.querySelector(s) as T
    const needle = q<SVGLineElement>('.tk-rev-needle')
    const rpmText = q<HTMLElement>('.tk-rpm')
    const speed = q<HTMLElement>('.tk-speed b')
    const gear = q<HTMLElement>('.tk-gear b')
    const range = q<HTMLElement>('.tk-range')
    const split = q<HTMLElement>('.tk-split')
    const state = q<HTMLElement>('.tk-state')
    const clutch = q<HTMLElement>('.tk-clutch i'), clutchT = q<HTMLElement>('.tk-clutch b')
    const airF = q<HTMLElement>('.tk-air-front i'), airR = q<HTMLElement>('.tk-air-rear i')
    const airFt = q<HTMLElement>('.tk-air-front b'), airRt = q<HTMLElement>('.tk-air-rear b')
    const boost = q<HTMLElement>('.tk-boost i'), boostT = q<HTMLElement>('.tk-boost b')
    const eb = q<HTMLElement>('.tk-eb')
    const locks = [...root.querySelectorAll<HTMLElement>('.tk-lock')]
    const front = q<HTMLElement>('.tk-front'), lowAir = q<HTMLElement>('.tk-lowair'), spring = q<HTMLElement>('.tk-spring')
    const abs = q<HTMLElement>('.tk-abs'), match = q<HTMLElement>('.tk-match'), matchDot = q<HTMLElement>('.tk-match i')
    const hand = q<HTMLElement>('.tk-hand'), hold = q<HTMLElement>('.tk-hold')
    let raf = 0
    const lampOn = (e: HTMLElement | null, on: boolean) => e && e.classList.toggle('on', on)
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const t = currentTruck()
      if (!t) return
      draw(t)
    }
    const draw = (t: Truck) => {
      const rpm = t.rpm
      const a = -ARC / 2 + (ARC * Math.min(RPM_MAX, Math.max(0, rpm))) / RPM_MAX
      needle.setAttribute('transform', `rotate(${a.toFixed(1)} 50 50)`)
      rpmText.textContent = String(Math.round(rpm / 10) * 10)
      speed.textContent = String(Math.round(Math.abs(t.speedKmh)))
      const box = t.gearbox, d = t.drive
      gear.textContent = gearName(box.gear)
      // Range and split: engaged, and the preselection apart while it waits.
      const r = box.range.actual, rp = d.range, s = box.split.actual, sp = t.controls.assist === Assist.automatic ? d.split : t.controls.split
      range.textContent = r ? 'HIGH' : 'LOW'
      range.dataset.pre = rp !== r ? (rp ? '▸ HIGH' : '▸ LOW') : ''
      split.textContent = s ? 'H' : 'L'
      split.dataset.pre = sp !== s ? (sp ? '▸ H' : '▸ L') : ''
      const now = transmission(t)
      const text = transText(now)
      if (state.textContent !== text) {
        state.textContent = text
        state.dataset.state = transState(now) === TransState.neutral ? 'neutral' : transState(now) === TransState.engaged ? 'engaged' : 'shifting'
      }
      const pedal = Math.round(t.clutchPedal * 100)
      clutch.style.width = `${pedal}%`
      clutchT.textContent = `${pedal}%`
      const air = (v: number) => `${Math.max(0, Math.min(100, (v / 12) * 100)).toFixed(0)}%`
      airF.style.width = air(t.air.frontService)
      airR.style.width = air(t.air.rearService)
      airFt.textContent = t.air.frontService.toFixed(1)
      airRt.textContent = t.air.rearService.toFixed(1)
      airF.classList.toggle('low', t.air.frontService < AIR.lowWarning)
      airR.classList.toggle('low', t.air.rearService < AIR.lowWarning)
      const b = t.engine.turbo.boost
      boost.style.width = `${Math.max(0, Math.min(100, (b / 2.6) * 100)).toFixed(0)}%`
      boostT.textContent = b.toFixed(1)
      const stage = Math.round(t.brakes.stalk)
      eb.textContent = stage === 0 ? 'EB off' : stage === 1 ? 'EB 0' : `EB ${stage - 1}`
      eb.classList.toggle('on', stage > 0)
      eb.classList.toggle('working', t.engine.brakeActive)
      const lamps = t.driveline.lockLamps
      for (let k = 0; k < locks.length; k++) {
        const lock = LOCK_LAMPS[k][0]
        lampOn(locks[k], (lamps & (1 << lock)) !== 0)
        locks[k].classList.toggle('moving', t.driveline.lockPhase(lock) === 1 || t.driveline.lockPhase(lock) === 2)
      }
      lampOn(front, t.driveline.frontIn)
      front.classList.toggle('moving', t.driveline.frontShifting)
      lampOn(lowAir, t.air.lowWarning)
      lampOn(spring, t.brakes.springLamp)
      lampOn(abs, t.brakes.absActive)
      lampOn(hand, d.handThrottle > 0)
      hand.textContent = d.handThrottle > 0 ? `HT ${d.handThrottle}` : 'HT'
      lampOn(hold, d.assist === Assist.automatic && d.autoHold > 0)
      // The match meter: the speed across the teeth of the gear the lever heads for, while it heads for one.
      const m = box.match
      const heading = meterShown(t)
      match.classList.toggle('on', heading)
      if (heading) {
        const x = Math.max(-1, Math.min(1, m / (2 * MATCH_GRIND)))
        matchDot.style.left = `${(50 + x * 50).toFixed(1)}%`
        match.dataset.state = Math.abs(m) < MATCH_WINDOW ? 'clean' : Math.abs(m) < MATCH_GRIND ? 'grind' : 'far'
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
    }
  }, [])

  const [g0, g1] = ENGINE.greenBand
  return (
    <div ref={el} className={compact ? 'tk-hud compact' : 'tk-hud'} role="group" aria-label="Dashboard">
      <div className="tk-dial">
        <svg viewBox="0 0 100 78" aria-hidden>
          <path d={arcPath(0, RPM_MAX, 44)} className="tk-rev-track" />
          <path d={arcPath(g0, g1, 44)} className="tk-rev-green" />
          <path d={arcPath(ENGINE.governorStart, RPM_MAX, 44)} className="tk-rev-red" />
          {[0, 1000, 2000].map((r) => {
            const [x, y] = arcPoint(r, 30)
            return <text key={r} x={x} y={y + 5} className="tk-rev-label">{r / 100}</text>
          })}
          <line x1="50" y1="50" x2="50" y2="12" className="tk-rev-needle" />
          <circle cx="50" cy="50" r="3.5" className="tk-rev-hub" />
        </svg>
        <span className="tk-rpm" aria-label="Engine speed, rpm">0</span>
      </div>
      <div className="tk-mid">
        <div className="tk-speed" aria-label="Speed, km/h"><b>0</b><span>km/h</span></div>
        <div className="tk-gear" aria-label="Gear"><b>N</b>
          <span className="tk-gearline">
            <span className="tk-range" title="Range: engaged (▸ preselected)">LOW</span>
            <span className="tk-split" title="Splitter: engaged (▸ preselected)">L</span></span>
        </div>
        <span className="tk-state" title="Transmission">Neutral</span>
        <div className="tk-match" title={`Match meter: speed across the teeth of the gear the lever heads for (in within ${MATCH_WINDOW} rpm)`}>
          <span className="tk-match-window" /><i />
        </div>
      </div>
      <div className="tk-gauges">
        <div className="tk-bar tk-air-front" title="Air, front service circuit, bar"><span>Air 1</span><em><i /></em><b>0</b></div>
        <div className="tk-bar tk-air-rear" title="Air, rear service circuit, bar"><span>Air 2</span><em><i /></em><b>0</b></div>
        <div className="tk-bar tk-boost" title="Boost, bar"><span>Boost</span><em><i /></em><b>0</b></div>
        <div className="tk-bar tk-clutch" title="Clutch pedal: 100 % is on the floor"><span>Clutch</span><em><i /></em><b>0%</b></div>
      </div>
      <div className="tk-lamps">
        <span className="tk-lamp-row">
          {LOCK_LAMPS.map(([k, label, title]) => <span key={k} className="tk-lamp tk-lock amber" title={title}>{label}</span>)}
        </span>
        <span className="tk-lamp-row">
          <span className="tk-lamp tk-front green" title="Front drive in (8x8)">8x8</span>
          <span className="tk-lamp tk-eb blue" title="Engine brake stalk: stage">EB off</span>
          <span className="tk-lamp tk-spring red" title="Spring brakes on">(P)</span>
          <span className="tk-lamp tk-lowair red" title="Low air: stop and let the tanks fill">AIR</span>
        </span>
        <span className="tk-lamp-row">
          <span className="tk-lamp tk-abs amber" title="ABS working">ABS</span>
          <span className="tk-lamp tk-hand green" title="Hand throttle">HT</span>
          <span className="tk-lamp tk-hold green" title="Automatic: gear held">HOLD</span>
        </span>
      </div>
    </div>
  )
}

const LAMP_TELLS: [keyof LampLevels, LampSymbolId, string, string][] = [
  ['dipped', 'dipped', '#5fd38d', 'Dipped headlamps on'], ['main', 'main', '#5aa9ff', 'Main beam on'], ['driving', 'driving', '#5aa9ff', 'Driving lamps on'],
  ['roof', 'roof', '#5aa9ff', 'Roof lamps on'], ['fog', 'fogFront', '#5fd38d', 'Front fog lamps on'], ['rearFog', 'fogRear', '#ffb02e', 'Rear fog lamps on'],
  ['work', 'work', '#ffb02e', 'Work lamps on'],
]

/**
 * Under the speed: a symbol for each lamp that is lit, and on a phone (which has no dashboard) a chip for each warning and
 * switch that is on, with the match meter while the lever heads for a gear.
 */
export function Tells({ touch, lit }: { touch?: boolean; lit: Record<keyof LampLevels, boolean> }) {
  const now = useLive((t) => {
    const heading = meterShown(t)
    const m = t.gearbox.match, now = transmission(t)
    return {
      moving: transState(now) === TransState.shifting ? transText(now) : '',
      spring: t.brakes.springLamp, air: t.air.lowWarning ? Math.min(t.air.frontService, t.air.rearService).toFixed(1) : '', abs: t.brakes.absActive,
      eb: Math.round(t.brakes.stalk), locks: LOCK_LAMPS.filter(([k]) => (t.driveline.lockLamps & (1 << k)) !== 0).map(([, l]) => l).join(' '),
      front: t.driveline.frontIn, hand: t.drive.handThrottle, hold: t.drive.assist === Assist.automatic && t.drive.autoHold > 0,
      match: heading ? Math.round(Math.max(-1, Math.min(1, m / (2 * MATCH_GRIND))) * 25) : 99, state: Math.abs(m) < MATCH_WINDOW ? 'clean' : Math.abs(m) < MATCH_GRIND ? 'grind' : 'far',
    }
  }, { moving: '', spring: false, air: '', abs: false, eb: 0, locks: '', front: false, hand: 0, hold: false, match: 99, state: 'far' })
  const chip = (on: boolean, tone: string, text: string, title: string) => on && <span className={`tk-lamp on ${tone}`} title={title} role="img" aria-label={title}>{text}</span>
  return (
    <span className="telltales">
      {LAMP_TELLS.filter(([k]) => lit[k]).map(([k, symbol, color, label]) => (
        <span key={k} className="telltale on" role="img" aria-label={label} style={{ color }}><LampSymbol id={symbol} /></span>
      ))}
      {touch && (
        <>
          {chip(now.moving !== '', 'amber', now.moving.replace('Shifting: ', ''), now.moving)}
          {chip(now.spring, 'red', '(P)', 'Spring brakes on')}
          {chip(now.air !== '', 'red', `AIR ${now.air}`, 'Low air, bar: stop and let the tanks fill')}
          {chip(now.eb > 0, 'blue', `EB ${now.eb - 1}`, 'Engine brake stage')}
          {chip(now.locks !== '', 'amber', `LOCK ${now.locks}`, 'Differential locks in')}
          {chip(now.front, 'green', '8x8', 'Front drive in')}
          {chip(now.abs, 'amber', 'ABS', 'ABS working')}
          {chip(now.hand > 0, 'green', `HT ${now.hand}`, 'Hand throttle, rpm')}
          {chip(now.hold, 'green', 'HOLD', 'Automatic: gear held')}
          {now.match !== 99 && (
            <span className="tk-match on" data-state={now.state} title="Match meter: in its green window the gear slides in">
              <span className="tk-match-window" /><i style={{ left: `${50 + now.match * 2}%` }} /></span>
          )}
        </>
      )}
    </span>
  )
}
