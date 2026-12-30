import { BEND } from '../sim/cornering.ts'
import { PICKED, useSusp, type SuspReadout } from '../sim/suspStore.ts'
import { RATES, type CornerId } from '../sim/suspension.ts'
import './readouts.css'

const mm = (m: number) => `${m >= 0 ? '+' : '−'}${Math.abs(m * 1000).toFixed(0)} mm`
const kn = (n: number) => `${(n / 1000).toFixed(2)} kN`
const deg = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}°`
const NAMES: Record<CornerId, string> = { FL: 'Front left', FR: 'Front right', RL: 'Rear left', RR: 'Rear right' }

type P = [number, number]
/** Draws a coil spring between two points. */
function coil(a: P, b: P, width: number, turns = 6) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = Math.hypot(dx, dy)
  const nx = -dy / length
  const ny = dx / length
  const points = [a]
  for (let i = 1; i < turns * 2; i++) {
    const t = i / (turns * 2)
    const side = i % 2 ? width : -width
    points.push([a[0] + dx * t + nx * side, a[1] + dy * t + ny * side])
  }
  points.push(b)
  return points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
}

/**
 * The front axle seen head on: control arms, struts, springs and wheels, live. The car's left is on the
 * right of the picture, as it is when facing the car.
 */
function FrontView({ r }: { r: SuspReadout }) {
  const scale = 150
  const X = (x: number) => 150 + x * scale
  const Y = (y: number) => 165 - y * scale
  const pt = (p: P): P => [X(p[0]), Y(p[1])]
  // The road under both tyres: level at rest, and tilted against a leaning body.
  const [left, right] = [r.front.FL.wheel, r.front.FR.wheel]
  const road = (x: number) => right[1] - 0.31 + ((left[1] - right[1]) / (left[0] - right[0])) * (x - right[0])
  const twisted = Math.abs(r.frontTwist) > 0.3
  return (
    <svg className="susp-diagram" viewBox="0 0 300 185" role="img"
      aria-label={`Front suspension from the front: left wheel ${mm(r.corners.FL.travel)}, right wheel ${mm(r.corners.FR.travel)}${r.corner ? `, the body leaning ${r.corner.lean.toFixed(1)}° to its left` : ''}`}>
      <text x={150} y={10} className="label">from the front, looking at the car</text>
      {r.corner && <line x1={0} y1={Y(road(-1))} x2={300} y2={Y(road(1))} className="road" />}
      <line x1={X(-0.36)} y1={Y(0.25)} x2={X(0.36)} y2={Y(0.25)} className={!r.bar ? 'bar unhooked' : twisted ? 'bar twisted' : 'bar'} />
      <text x={150} y={Y(0.25) - 5} className="label tiny">
        anti-roll bar{!r.bar ? ', unhooked' : twisted ? ` twisted ${Math.abs(r.frontTwist).toFixed(1)}°` : ''}
      </text>
      {(['FL', 'FR'] as const).map((id) => {
        const f = r.front[id]
        const c = r.corners[id]
        const [ax, ay] = pt(f.arm)
        const [bx, by] = pt(f.ball)
        const [tx, ty] = pt(f.top)
        const [wx, wy] = pt(f.wheel)
        // The strut's body is the lower part of the line from the ball joint towards the top mount.
        const body: P = [bx + (tx - bx) * 0.45, by + (ty - by) * 0.45]
        const seat: P = [bx + (tx - bx) * 0.55, by + (ty - by) * 0.55]
        // Leaning out is clockwise on the car's left (the right of the picture), anticlockwise on its right.
        const lean = c.camber * Math.sign(f.wheel[0])
        return (
          <g key={id}>
            <rect x={wx - 0.0975 * scale} y={wy - 0.31 * scale} width={0.195 * scale} height={0.62 * scale} rx={7} className="tyre"
              transform={`rotate(${lean.toFixed(2)} ${wx} ${wy})`} />
            <line x1={ax} y1={ay} x2={bx} y2={by} className="arm" />
            <line x1={bx} y1={by} x2={body[0]} y2={body[1]} className="strut" />
            <line x1={body[0]} y1={body[1]} x2={tx} y2={ty} className="rod" />
            <path d={coil(seat, [tx, ty - 4], 6)} className={c.spring > 0.002 ? 'spring squeezed' : c.spring < -0.002 ? 'spring stretched' : 'spring'} />
            <line x1={bx} y1={by} x2={wx} y2={wy} className="knuckle" />
            <circle cx={ax} cy={ay} r={3.5} className="fixed" />
            <circle cx={tx} cy={ty} r={3.5} className="fixed" />
            <circle cx={bx} cy={by} r={2.5} className="joint" />
            <text x={id === 'FL' ? 296 : 4} y={181} className={id === 'FL' ? 'label end' : 'label start'}>{id === 'FL' ? 'left' : 'right'} {mm(c.travel)}</text>
          </g>
        )
      })}
      <line x1={X(-0.45)} y1={Y(0.80)} x2={X(0.45)} y2={Y(0.80)} className="body" />
      <text x={150} y={Y(0.80) - 7} className="label tiny">
        body (held still){r.corner ? `, leaning ${r.corner.lean.toFixed(1)}° against the road` : ''}
      </text>
    </svg>
  )
}

/** The rear left trailing arm from the side, front of the car to the right. */
function RearView({ r, id }: { r: SuspReadout; id: 'RL' | 'RR' }) {
  const f = r.rear[id]
  const c = r.corners[id]
  // Centred on the wheel at rest, and larger than the front view: the arm is short.
  const scale = 250
  const X = (z: number) => 120 + (z + 1.275) * scale
  const Y = (y: number) => 180 - y * scale
  const pt = (p: P): P => [X(p[0]), Y(p[1])]
  const [px, py] = pt(f.pivot)
  const [wx, wy] = pt(f.wheel)
  const seat = pt(f.seat)
  const springTop = pt(f.springTop)
  const eye = pt(f.eye)
  const shockTop = pt(f.shockTop)
  const mid: P = [eye[0] + (shockTop[0] - eye[0]) * 0.55, eye[1] + (shockTop[1] - eye[1]) * 0.55]
  return (
    <svg className="susp-diagram" viewBox="0 0 300 185" role="img"
      aria-label={`${NAMES[id]} trailing arm from the side, wheel ${mm(c.travel)}`}>
      <text x={6} y={10} className="label start">{NAMES[id].toLowerCase()}, from the side</text>
      <text x={294} y={10} className="label end">front →</text>
      <circle cx={wx} cy={wy} r={0.31 * scale} className="tyre outline" />
      <line x1={px} y1={py} x2={wx} y2={wy} className="arm" />
      <line x1={seat[0]} y1={seat[1]} x2={wx} y2={wy} className="arm thin" />
      <path d={coil(seat, springTop, 7, 5)} className={c.spring > 0.002 ? 'spring squeezed' : c.spring < -0.002 ? 'spring stretched' : 'spring'} />
      <line x1={eye[0]} y1={eye[1]} x2={mid[0]} y2={mid[1]} className="strut" />
      <line x1={mid[0]} y1={mid[1]} x2={shockTop[0]} y2={shockTop[1]} className="rod" />
      <circle cx={px} cy={py} r={4} className="fixed" />
      <circle cx={springTop[0]} cy={springTop[1]} r={3} className="fixed" />
      <circle cx={shockTop[0]} cy={shockTop[1]} r={3} className="fixed" />
      <circle cx={wx} cy={wy} r={3} className="joint" />
      <text x={px} y={py + 16} className="label tiny">bush</text>
      <text x={294} y={181} className="label end">wheel {mm(c.travel)}</text>
    </svg>
  )
}

/** All four wheels from above, each bar as long as its travel. */
function Corners({ r, picked }: { r: SuspReadout; picked: CornerId[] }) {
  const at: Record<CornerId, [number, number]> = { FL: [40, 30], FR: [260, 30], RL: [40, 100], RR: [260, 100] }
  return (
    <svg className="susp-diagram" viewBox="0 0 300 130" role="img" aria-label="Travel at each wheel">
      <rect x={128} y={16} width={44} height={98} rx={12} className="car" />
      <text x={150} y={34} className="label tiny">front</text>
      {(Object.keys(at) as CornerId[]).map((id) => {
        const [x, y] = at[id]
        const c = r.corners[id]
        const h = (c.travel / Math.max(r.bump, r.rebound)) * 24
        return (
          <g key={id}>
            <line x1={x - 22} y1={y} x2={x + 22} y2={y} className="rest" />
            <rect x={x - 9} y={h >= 0 ? y - h : y} width={18} height={Math.abs(h)} className={c.bumpStop ? 'travel stop' : 'travel'} />
            <rect x={x - 12} y={y - 26} width={24} height={52} rx={4} className={picked.includes(id) ? 'wheel picked' : 'wheel'} />
            <text x={x + (x < 150 ? 32 : -32)} y={y - 4} className={x < 150 ? 'label start' : 'label end'}>{NAMES[id]}</text>
            <text x={x + (x < 150 ? 32 : -32)} y={y + 9} className={x < 150 ? 'label start value' : 'label end value'}>
              {mm(c.travel)}{c.bumpStop ? ' stop' : ''}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** Why the body leans, and by how much (cornering.ts). */
function cornerText(r: SuspReadout, corner: NonNullable<SuspReadout['corner']>) {
  const { withBar, without } = corner
  const [now, other] = r.bar ? [withBar, without] : [without, withBar]
  const moved = (r.corners.FL.load + r.corners.RL.load - r.corners.FR.load - r.corners.RR.load) / 2
  return [
    `Going round a ${BEND.radius} m bend to the right at ${(BEND.speed * 3.6).toFixed(0)} km/h, the tyres push the car sideways at the road, now with ${corner.force.toFixed(2)} g, and its weight, half a metre up, wants to go straight on. So the body leans out of the corner: seen from the body, the left wheels rise and the right ones drop.`,
    r.bar
      ? `The springs, the twisted anti-roll bar and the twist beam push back until it holds at ${now.toFixed(1)}°. Without the anti-roll bar it would lean ${other.toFixed(1)}°.`
      : `With the anti-roll bar unhooked the springs and the twist beam hold it alone, so it leans ${now.toFixed(1)}° instead of ${other.toFixed(1)}°.`,
    `${kn(moved)} of load has moved to the left wheels. The lean does not change how much, but the bar has the front axle take more of it.`,
  ].join(' ')
}

function explain(r: SuspReadout, picked: CornerId[]) {
  const id = picked[0]
  const c = r.corners[id]
  const front = id[0] === 'F'
  const parts: string[] = []
  if (r.scenario === 'hump') parts.push('Driving over a speed hump at 10 km/h: the front wheels ride up it first, the rear ones a wheelbase later. The springs take the shock and the dampers stop the car bouncing on afterwards.')
  if (r.scenario === 'pothole') parts.push('A pothole on the left: the springs push the left wheels down into it so the tyres stay on the road, then the wheels climb back out.')
  if (r.corner) parts.push(cornerText(r, r.corner))
  if (r.scenario === 'rough') parts.push('A rough road: each wheel follows the bumps on its own, so the body can stay steady.')
  if (Math.abs(c.travel) < 0.002 && !r.scenario) {
    parts.push(front
      ? 'At rest, the spring carries the weight on this wheel. The front is a MacPherson strut: the damper inside the coil spring is also what holds the wheel upright, and the whole strut turns with the steering. Drag a wheel, or use the slider, to push it up into the arch.'
      : 'At rest. The rear is a twist beam: two trailing arms swing about bushes at their front ends, joined by a cross beam. Drag a wheel, or use the slider, to push it up.')
    return parts.join(' ')
  }
  if (!r.scenario) {
    parts.push(c.travel > 0
      ? `The ${NAMES[id].toLowerCase()} wheel is ${(c.travel * 1000).toFixed(0)} mm up, as if it had hit a bump. The spring is squeezed ${(c.spring * 1000).toFixed(0)} mm, pushing ${kn(Math.abs(c.springLoad))} more onto the tyre.`
      : `The ${NAMES[id].toLowerCase()} wheel is ${(-c.travel * 1000).toFixed(0)} mm down, as if it had dropped into a dip. The spring has stretched ${(-c.spring * 1000).toFixed(0)} mm, so it presses ${kn(Math.abs(c.springLoad))} less on the tyre.`)
  }
  if (front && !r.scenario) {
    parts.push(`The lower control arm swings about its two bushes and the strut slides on its piston rod, so the wheel moves on an arc: the camber is now ${deg(c.camber)} and the tyre has moved ${Math.abs(c.scrub * 1000).toFixed(0)} mm ${c.scrub >= 0 ? 'out' : 'in'}. The drive shaft and tie rod swing with it.`)
  } else if (!r.scenario) {
    parts.push('The trailing arm swings about its bush and carries the wheel, hub and drum brake with it; the wheel stays upright.')
  }
  if (!r.bar && !r.corner && Math.abs(r.corners.FL.travel - r.corners.FR.travel) > 0.004) {
    parts.push('The front wheels are at different heights, but the anti-roll bar is unhooked on the left: it swings with the right arm, twists nothing and moves no load.')
  }
  if (Math.abs(r.frontTwist) > 0.3) parts.push(`The front wheels are at different heights, so the anti-roll bar is twisted ${Math.abs(r.frontTwist).toFixed(1)}° and moves ${kn(Math.abs(r.corners.FL.barLoad))} of load from the lower wheel onto the higher one.`)
  if (Math.abs(r.rearTwist) > 0.3) parts.push(`The twist beam is twisted ${Math.abs(r.rearTwist).toFixed(1)}°, acting as the rear's anti-roll bar.`)
  if (c.bumpStop) parts.push(c.travel > 0 ? 'The wheel has reached the bump stop, a rubber block on the piston rod that keeps the tyre out of the arch.' : 'The wheel is fully down: the damper is at full length.')
  if (Math.abs(c.damperSpeed) > 0.03) parts.push(`The damper is ${c.damperSpeed > 0 ? 'closing' : 'opening'} at ${Math.abs(c.damperSpeed).toFixed(2)} m/s and resisting with ${kn(Math.abs(c.damperForce))}; it resists opening harder than closing.`)
  return parts.join(' ')
}

export default function SuspReadouts() {
  const r = useSusp((s) => s.readout)
  const pick = useSusp((s) => s.pick)
  const bar = useSusp((s) => s.bar)
  const setBar = useSusp((s) => s.setBar)
  const forces = useSusp((s) => s.forces)
  const setForces = useSusp((s) => s.setForces)
  if (!r) return <div className="drive-readouts"><h2>Suspension</h2></div>
  const picked = PICKED[pick]
  const id = picked[0]
  const c = r.corners[id]
  const rearSide = picked.includes('RL') ? 'RL' : 'RR'
  const rows: [string, string][] = [
    ['Wheel travel', `${mm(c.travel)} (${(r.bump * 1000).toFixed(0)} up, ${(r.rebound * 1000).toFixed(0)} down to the stops)`],
    ['Spring', `${c.spring >= 0 ? 'squeezed' : 'stretched'} ${Math.abs(c.spring * 1000).toFixed(0)} mm`],
    ['Spring rate, at the spring', `${((id[0] === 'F' ? RATES.spring.front : RATES.spring.rear) / 1000).toFixed(0)} N/mm`],
    ['Spring moves per mm of wheel', c.motionRatio.toFixed(2)],
    ['Damper', `${c.damper >= 0 ? 'shorter' : 'longer'} by ${Math.abs(c.damper * 1000).toFixed(0)} mm`],
    ['Damper speed and force', `${(Math.abs(c.damperSpeed) < 0.005 ? 0 : c.damperSpeed).toFixed(2)} m/s, ${kn(Math.abs(c.damperForce))}`],
    ['Camber', deg(c.camber)],
    ['Tyre load', `${kn(c.load)} (spring ${c.springLoad >= 0 ? '+' : '−'}${kn(Math.abs(c.springLoad))}, bar ${c.barLoad >= 0 ? '+' : '−'}${kn(Math.abs(c.barLoad))})`],
    ['Anti-roll bar twist', r.bar ? `${Math.abs(r.frontTwist).toFixed(1)}°` : 'none, unhooked'],
    ['Twist beam twist', `${Math.abs(r.rearTwist).toFixed(1)}°`],
  ]
  if (r.corner) {
    rows.unshift(['Sideways force', `${r.corner.force.toFixed(2)} g`], ['The body leans', `${Math.abs(r.corner.lean).toFixed(1)}°`],
      ['This tyre pushes sideways', kn(c.push)])
  }
  return (
    <div className="drive-readouts">
      <h2>Suspension</h2>
      <p className="muted">
        The body is held still and the road pushes the wheels: drag a wheel, use the slider, pick
        wheels below, or drive over something.
      </p>
      <Corners r={r} picked={picked} />
      {id[0] === 'F' || picked.length > 2 ? <FrontView r={r} /> : null}
      {id[0] === 'R' || picked.length > 2 ? <RearView r={r} id={rearSide} /> : null}
      <p className="explain">{explain(r, picked)}</p>
      {forces && (
        <p className="path-key muted small">
          <span>Arrows at the tyres, 1 m for 5 kN:</span>
          <span><i className="load" />the road carries the car</span>
          <span><i className="push" />and pushes it round the bend</span>
        </p>
      )}
      <div className="readout-switches">
        <button type="button" onClick={() => setBar(!bar)}>{bar ? 'Unhook the anti-roll bar' : 'Hook the anti-roll bar up again'}</button>
        <button type="button" onClick={() => setForces(!forces)}>{forces ? 'Hide the arrows' : 'Show the forces as arrows'}</button>
      </div>
      <h3 className="small">{picked.length === 1 ? NAMES[id] : `${NAMES[id]} (of the wheels picked)`}</h3>
      <dl className="shafts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong></dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Front: MacPherson struts with a lower control arm and an anti-roll bar. Rear: a twist beam with separate springs and
        dampers. Movements are to scale; the lean follows from the forces. Forces and rates are illustrative, as this is a
        fictional car.
      </p>
    </div>
  )
}
