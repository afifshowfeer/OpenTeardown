import { useRef, type PointerEvent } from 'react'
import { Dock, Looks, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { useSteer } from '../sim/steerStore.ts'
import { STEER_LOOKS } from '../sim/steerView.ts'

const RAD = Math.PI / 180

const hold = (side: 'left' | 'right') => (down: boolean) => useSteer.getState().hold(side, down)

const ACTIONS: Action[] = [
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: hold('left') },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: hold('right') },
  { id: 'centre', label: 'Centre', keys: ['KeyC', 'Home'], press: () => useSteer.getState().setTarget(0) },
]

/** A steering wheel to drag round, with buttons for full lock and centre. */
export default function SteerControls() {
  const wheel = useSteer((s) => s.readout.wheel)
  const max = useSteer((s) => s.readout.maxDegrees)
  const setTarget = useSteer((s) => s.setTarget)
  const look = useSteer((s) => s.look)
  const setLook = useSteer((s) => s.setLook)
  const xray = useSteer((s) => s.xray)
  const setXray = useSteer((s) => s.setXray)
  const drag = useRef(0)
  const lock = max * RAD
  const clamp = (a: number) => Math.max(-lock, Math.min(lock, a))
  const keys = useKeys('steer', ACTIONS)

  /** Screen angle of the pointer about the wheel's centre; anticlockwise on screen is a left turn. */
  const pointerAngle = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return -Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2))
  }

  return (
    <Dock
      settings={
        <>
          <Looks looks={STEER_LOOKS} value={look} onChange={setLook} />
          <Toggle label="See-through rack and column" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
    >
      <button onClick={() => setTarget(lock)}>Full left</button>
      <svg
        className="steer-wheel"
        viewBox="-60 -60 120 120"
        role="slider"
        aria-label="Steering wheel"
        aria-valuemin={-Math.round(max)}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(wheel)}
        aria-valuetext={`${Math.abs(Math.round(wheel))} degrees ${wheel > 0.5 ? 'left' : wheel < -0.5 ? 'right' : 'straight'}`}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = pointerAngle(e)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const angle = pointerAngle(e)
          let step = angle - drag.current
          if (step > Math.PI) step -= 2 * Math.PI // unwrap across the ±180° line
          if (step < -Math.PI) step += 2 * Math.PI
          drag.current = angle
          setTarget(clamp(useSteer.getState().target + step))
        }}
        onDoubleClick={() => setTarget(0)}
      >
        <g style={{ transform: `rotate(${-wheel}deg)` }}>
          <circle r={50} className="rim" />
          <circle r={13} className="hub" />
          <path d="M -50 0 L -13 0 M 13 0 L 50 0 M 0 13 L 0 50" className="spoke" />
          <rect x={-3} y={-56} width={6} height={10} rx={2} className="mark" />
        </g>
      </svg>
      <button onClick={() => setTarget(-lock)}>Full right</button>
      <button onClick={() => setTarget(0)}>
        Centre <kbd>{keys.name('centre')}</kbd>
      </button>
    </Dock>
  )
}
