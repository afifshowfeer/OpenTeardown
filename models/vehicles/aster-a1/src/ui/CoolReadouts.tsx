import { useCool, type CoolReadout } from '../sim/coolStore.ts'
import { COOLANT_LEGEND, coolantColour } from '../sim/coolView.ts'
import { temperatureColour } from '../sim/acView.ts'
import { CAP_PRESSURE, FAN_OFF, FAN_ON, OPEN_FULL, OPEN_START } from '../sim/cooling.ts'

const css = (celsius: number) => coolantColour(celsius).getStyle()
const deg = (celsius: number) => `${celsius.toFixed(0)} °C`
const litres = (kgs: number) => `${((kgs / 1.05) * 60).toFixed(0)} l/min`
const kw = (w: number) => `${Math.abs(w) < 50 ? '0.0' : (w / 1000).toFixed(1)} kW`
/** Pipe width in the diagram for a flow, kg/s: nothing flowing is drawn thin and dashed. */
const width = (kgs: number) => (kgs < 1e-3 ? 1.5 : 2.5 + Math.min(5, kgs * 4))

/** The dashboard gauge: cold to hot, with the needle near the middle once the engine is warm. */
function Gauge({ celsius }: { celsius: number }) {
  const t = Math.min(1, Math.max(0, (celsius - 40) / 90)) // 40 to 130 °C across the dial
  const angle = Math.PI * (1 - t)
  return (
    <svg className="cool-gauge" viewBox="0 0 120 70" role="img" aria-label={`Coolant temperature ${deg(celsius)}`}>
      <path d="M 12 62 A 48 48 0 0 1 108 62" className="dial" />
      <path d="M 87 22 A 48 48 0 0 1 108 62" className="dial hot" />
      <text x={8} y={68} className="label">C</text>
      <text x={112} y={68} className="label">H</text>
      <line x1={60} y1={62} x2={60 + 42 * Math.cos(angle)} y2={62 - 42 * Math.sin(angle)} className="needle" />
      <circle cx={60} cy={62} r={4} className="hub" />
      <text x={60} y={44} className="label value">{deg(celsius)}</text>
    </svg>
  )
}

/** The circuit as a diagram: each stretch coloured by its temperature, and as wide as its flow. */
function Circuit({ r }: { r: CoolReadout }) {
  const s = r.sections
  const hot = css(s.engine)
  const valve = r.opening
  return (
    <svg className="cool-diagram" viewBox="0 0 300 200" role="img"
      aria-label={`Cooling circuit: engine ${deg(r.engine)}, thermostat ${Math.round(r.opening * 100)}% open`}>
      <defs>
        <linearGradient id="radiator-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={css(r.engine)} />
          <stop offset="1" stopColor={css(r.radiator)} />
        </linearGradient>
      </defs>
      {/* pipes */}
      <path d="M 66 168 V 132" className="pipe" stroke={css(s.lower)} strokeWidth={width(r.pumpFlow)} />
      <path d="M 112 62 H 128" className="pipe" stroke={hot} strokeWidth={width(r.pumpFlow)} />
      <path d="M 144 62 H 172 V 36 H 222" className={r.radiatorFlow < 1e-3 ? 'pipe idle' : 'pipe'} stroke={hot}
        strokeWidth={width(r.radiatorFlow)} />
      <path d="M 250 160 V 180 H 66 V 176" className={r.radiatorFlow + r.heaterFlow < 1e-3 ? 'pipe idle' : 'pipe'} stroke={css(s.lower)}
        strokeWidth={width(r.radiatorFlow + r.heaterFlow)} />
      <path d="M 122 70 V 150 H 78" className={r.bypassFlow < 1e-3 ? 'pipe idle' : 'pipe'} stroke={hot} strokeWidth={width(r.bypassFlow)} />
      <path d="M 136 54 V 18 H 186 V 112" className={r.heaterFlow < 1e-3 ? 'pipe idle' : 'pipe'} stroke={hot} strokeWidth={width(r.heaterFlow)} />
      <path d="M 186 150 V 180" className={r.heaterFlow < 1e-3 ? 'pipe idle' : 'pipe'} stroke={css(s.heaterOut)}
        strokeWidth={width(r.heaterFlow)} />
      {/* engine, pump, thermostat */}
      <rect x={18} y={36} width={94} height={96} rx={6} fill={css(r.engine)} className="box" />
      <text x={65} y={78} className="label dark">engine</text>
      <text x={65} y={92} className="label dark">{deg(r.engine)}</text>
      <circle cx={66} cy={160} r={12} className={r.rpm > 0 ? 'pump on' : 'pump'} />
      <text x={66} y={163} className="label tiny">pump</text>
      <path d={`M 128 ${62 - 8} L 144 ${62 + 8} L 144 ${62 - 8} L 128 ${62 + 8} Z`} className="valve" />
      <rect x={128} y={62 - 8 * valve} width={16} height={16 * valve} className="valve-open" />
      <text x={136} y={84} className="label tiny">{Math.round(r.opening * 100)}%</text>
      <text x={150} y={52} className="label start tiny">thermostat</text>
      <text x={126} y={146} className="label start tiny">bypass</text>
      {/* radiator and fans */}
      <rect x={222} y={26} width={56} height={134} rx={3} fill="url(#radiator-fill)" className="box" />
      {[44, 62, 80, 98, 116, 134].map((y) => <line key={y} x1={226} y1={y} x2={274} y2={y} className="fins" />)}
      <text x={250} y={20} className="label">radiator</text>
      <text x={250} y={48} className="label dark">{deg(r.engine)}</text>
      <text x={250} y={154} className="label dark">{deg(r.radiator)}</text>
      <g className={r.fan ? 'fan on' : 'fan'} transform="translate(290 93)">
        <circle r={8} />
        <path d="M 0 -7 L 2 0 L 0 7 L -2 0 Z M -7 0 L 0 2 L 7 0 L 0 -2 Z" />
      </g>
      <text x={290} y={112} className="label tiny">{r.fan ? 'fans ON' : 'fans'}</text>
      {/* heater core */}
      <rect x={166} y={112} width={40} height={38} rx={3} fill={css((r.engine + r.heater) / 2)} className="box" />
      <text x={186} y={128} className="label dark">heater</text>
      <text x={186} y={140} className="label dark">core</text>
      {/* air through the radiator */}
      <text x={250} y={194} className="label tiny" fill={temperatureColour(r.outside).getStyle()}>
        air {deg(r.outside)} → {deg(r.airOut)}
      </text>
    </svg>
  )
}

function explain(r: CoolReadout) {
  if (r.rpm === 0) {
    return 'The engine is off, so the belt and the water pump stand still and nothing flows. The coolant cools slowly where it is. Choose idling or a drive to start it.'
  }
  if (r.engine >= r.boilingPoint) {
    return `Boiling! At ${r.pressure.toFixed(1)} bar the coolant boils at ${deg(r.boilingPoint)}: steam pockets stop it carrying heat. Stop and let it cool.`
  }
  const parts: string[] = []
  if (r.opening < 0.02) {
    parts.push(`The engine is warming up. Below ${OPEN_START} °C the thermostat stays shut, so the pump sends the coolant round the engine and straight back through the bypass: the engine warms quickly and evenly, and the radiator stays cold.`)
  } else {
    parts.push(`The thermostat is ${Math.round(r.opening * 100)}% open. Its wax has melted and swollen, pushing the valve off its seat, so ${litres(r.radiatorFlow)} of hot coolant goes to the radiator while the rest takes the bypass. It opens just far enough to hold the engine near 90 °C, fully by ${OPEN_FULL} °C.`)
    parts.push(r.speed > 0
      ? `The car's speed pushes ${r.air.toFixed(1)} kg of air a second through the radiator, warming it from ${deg(r.outside)} to ${deg(r.airOut)}.`
      : `Standing still, little air passes through the radiator, warming it from ${deg(r.outside)} to ${deg(r.airOut)}.`)
  }
  if (r.fan) parts.push(`At ${FAN_ON} °C the fans switched on to pull more air through; they stop again below ${FAN_OFF} °C.`)
  if (r.heatHeater > 50) parts.push(`The heater core takes ${kw(r.heatHeater)} from the coolant to warm the cabin.`)
  else parts.push('A little coolant always runs through the heater core; with the heater off, the blend door sends the cabin air past it.')
  if (r.engine > 105) parts.push('The engine is running hot: everything the radiator and fans can do is not quite enough.')
  return parts.join(' ')
}

export default function CoolReadouts() {
  const r = useCool((s) => s.readout)
  const timeScale = useCool((s) => s.timeScale)
  if (!r) return <div className="drive-readouts"><h2>Engine cooling</h2></div>
  const minutes = Math.floor(r.time / 60)
  const rows: [string, string][] = [
    ['Coolant leaving the engine', `${r.engine.toFixed(1)} °C`],
    ['Thermostat', `${Math.round(r.opening * 100)}% open`],
    ['Fans', r.fan ? 'on' : 'off'],
    ['Water pump', r.rpm > 0 ? `${litres(r.pumpFlow)} at ${r.rpm} rpm` : 'stopped'],
    ['Through the radiator', litres(r.radiatorFlow)],
    ['Through the bypass', litres(r.bypassFlow)],
    ['Through the heater core', litres(r.heaterFlow)],
    ['Radiator, in / out', `${deg(r.engine)} / ${deg(r.radiator)}`],
    ['Air through the radiator', `${r.air.toFixed(2)} kg/s, ${deg(r.outside)} → ${deg(r.airOut)}`],
    ['Heat from the engine', kw(r.heatIn)],
    ['Heat to the air', kw(r.heatRadiator)],
    ['Heat to the cabin', kw(r.heatHeater)],
    ['Pressure', `${r.pressure.toFixed(2)} bar (cap ${CAP_PRESSURE} bar)`],
    ['Boils at', deg(r.boilingPoint)],
    ['Time since a cold start', `${minutes} min ${Math.floor(r.time % 60)} s`],
  ]
  return (
    <div className="drive-readouts">
      <h2>Engine cooling</h2>
      <p className="muted">
        Pick what the car is doing (<kbd>0</kbd>–<kbd>4</kbd>) and watch the engine warm up from cold. <kbd>H</kbd> turns the
        heater on. Colours show the coolant's temperature:
      </p>
      <div className="legend" aria-hidden="true">
        {COOLANT_LEGEND.map(({ t, css: c }) => <span key={t} style={{ background: c }}>{t}°</span>)}
      </div>
      <Gauge celsius={r.engine} />
      <Circuit r={r} />
      <p className="explain">{explain(r)}</p>
      <dl className="shafts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong></dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Coolant: half water, half glycol. {timeScale > 1 ? `The clock runs ${timeScale}× faster than real time; ` : ''}spinning
        parts and the flow are drawn slowed down. All figures are illustrative: this is a fictional car.
      </p>
    </div>
  )
}
