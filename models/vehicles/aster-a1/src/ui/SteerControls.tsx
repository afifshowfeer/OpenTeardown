import { useRef, type PointerEvent } from 'react'
import { Slider, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
import { useSteer } from '../sim/steerStore.ts'
import { STEER_LOOKS } from '../sim/steerView.ts'

const RAD = Math.PI / 180

const hold = (side: 'left' | 'right') => (down: boolean) => useSteer.getState().hold(side, down)

const ACTIONS: Action[] = [
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: hold('left') },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: hold('right') },
  { id: 'centre', label: 'Centre', keys: ['KeyC', 'Home'], press: () => useSteer.getState().setTarget(0) },
]

/**
 * Steering as one slim bar (2026-12-23): a small wheel to drag round (double-click centres it), a slider for the same
 * angle with full lock either end and straight ahead in the middle, and Centre.
 */
export default function SteerControls() {
  const wheel = useSteer((s) => s.readout.wheel)
  const max = useSteer((s) => s.readout.maxDegrees)
  const target = useSteer((s) => s.target)
  const setTarget = useSteer((s) => s.setTarget)
  const look = useSteer((s) => s.look)
  const setLook = useSteer((s) => s.setLook)
  const xray = useSteer((s) => s.xray)
  const setXray = useSteer((s) => s.setXray)
  const drag = useRef(0)
  const lock = max * RAD
  const clamp = (a: number) => Math.max(-lock, Math.min(lock, a))
  const keys = useKeys('steer', ACTIONS)
  const degrees = Math.round(wheel)

  /** Screen angle of the pointer about the wheel's centre; anticlockwise on screen is a left turn. */
  const pointerAngle = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return -Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2))
  }

  const steeringWheel = (
    <svg
      className="steer-wheel"
      viewBox="-60 -60 120 120"
      role="img"
      aria-label="Steering wheel: drag it round"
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
      <title>Drag the wheel round; double-click to centre</title>
      <g style={{ transform: `rotate(${-wheel}deg)` }}>
        <circle r={48} className="rim" />
        <circle r={14} className="hub" />
        <path d="M -48 0 L -14 0 M 14 0 L 48 0 M 0 14 L 0 48" className="spoke" />
        <rect x={-5} y={-58} width={10} height={14} rx={3} className="mark" />
      </g>
    </svg>
  )

  return (
    <ViewBar
      looks={{ looks: STEER_LOOKS, value: look, onChange: setLook }}
      settings={<Toggle label="See-through rack and column" checked={xray} onChange={setXray} />}
      keys={keys}
    >
      <Slider symbol={steeringWheel} label={`Steering angle (${keys.name('left')} and ${keys.name('right')} to steer)`}
        value={Math.round(-target / RAD)} min={-Math.round(max)} max={Math.round(max)} step={1} width="9rem"
        show={degrees === 0 ? 'ahead' : <>{Math.abs(degrees)}° {degrees > 0 ? 'L' : 'R'}</>}
        onChange={(v) => setTarget(clamp(-v * RAD))}
        marks={[
          { value: -Math.round(max), label: 'Full lock left' },
          { value: 0, label: 'Straight ahead', hotkey: keys.name('centre') },
          { value: Math.round(max), label: 'Full lock right' },
        ]}>
        <ViewButton icon="centre" label="Straight ahead" hotkey={keys.name('centre')} disabled={target === 0} onClick={() => setTarget(0)} />
      </Slider>
    </ViewBar>
  )
}
