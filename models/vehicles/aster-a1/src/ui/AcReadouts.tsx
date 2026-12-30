import { useAc, type AcReadout } from '../sim/acStore.ts'
import { temperatureColour } from '../sim/acView.ts'
import { CUT_IN, CUT_OUT } from '../sim/aircon.ts'
import { coolantColour } from '../sim/coolView.ts'

const css = (celsius: number) => temperatureColour(celsius).getStyle()
const deg = (celsius: number) => `${celsius.toFixed(0)} °C`
/** Kilowatts, without a minus sign on a value that rounds to nothing. */
const kw = (w: number) => `${Math.abs(w) < 50 ? '0.0' : (w / 1000).toFixed(1)} kW`
const pct = (share: number) => `${Math.round(share * 100)}%`

/**
 * The refrigeration loop as a diagram: compressor, condenser, receiver-drier, expansion valve and
 * evaporator, each pipe coloured by the refrigerant's temperature, with the high and low sides marked.
 */
function Loop({ r }: { r: AcReadout }) {
  const s = r.sections
  return (
    <svg className="ac-diagram" viewBox="0 0 300 190" role="img"
      aria-label={`Refrigerant loop: high side ${r.high.toFixed(1)} bar, low side ${r.low.toFixed(1)} bar`}>
      <rect x={2} y={2} width={296} height={80} rx={6} className="side high" />
      <rect x={2} y={96} width={296} height={92} rx={6} className="side low" />
      <text x={8} y={14} className="label start">high side {r.high.toFixed(1)} bar, condensing at {deg(r.condensing)}</text>
      <text x={8} y={182} className="label start">low side {r.low.toFixed(1)} bar, boiling at {deg(r.boiling)}</text>
      {/* pipes */}
      <path d="M 40 112 V 48 H 92" className="pipe" stroke={css(s.discharge)} />
      <path d="M 208 48 H 252 V 72" className="pipe" stroke={css(s.liquid)} />
      <path d="M 252 108 V 140 H 208" className="pipe" stroke={css(s.evaporator)} />
      <path d="M 92 140 H 40 V 128" className="pipe thick" stroke={css(s.suction)} />
      {/* condenser and evaporator */}
      <rect x={92} y={30} width={116} height={36} rx={3} fill={css(s.condenser)} className="box" />
      <text x={150} y={52} className="label dark">condenser: heat out</text>
      <rect x={92} y={122} width={116} height={36} rx={3} fill={css(s.evaporator)} className="box" />
      <text x={150} y={144} className="label dark">evaporator: heat in</text>
      {/* expansion valve and compressor */}
      <path d="M 240 72 L 264 72 L 252 90 Z M 240 108 L 264 108 L 252 90 Z" className="valve" />
      <text x={258} y={93} className="label start tiny">valve</text>
      <circle cx={40} cy={120} r={13} className={r.clutch ? 'compressor on' : 'compressor'} />
      <text x={40} y={123} className="label tiny">{r.clutch ? 'ON' : 'OFF'}</text>
      <text x={60} y={110} className="label start tiny">compressor</text>
      {/* temperatures along the loop */}
      <text x={46} y={42} className="label start tiny">{deg(s.discharge)}</text>
      <text x={214} y={42} className="label start tiny">{deg(s.liquid)}</text>
      <text x={214} y={168} className="label start tiny">{deg(s.evaporator)}</text>
      <text x={46} y={168} className="label start tiny">{deg(s.suction)}</text>
    </svg>
  )
}

/** The heater side: coolant from the engine through the core, and the blend door deciding how much air
 * goes through it. */
function Heater({ r }: { r: AcReadout }) {
  const coolant = coolantColour(r.coolant).getStyle()
  const core = coolantColour((r.coolant + r.core) / 2).getStyle()
  const share = Math.round(r.blend * 100)
  return (
    <svg className="ac-diagram" viewBox="0 0 300 118" role="img"
      aria-label={`Heater: coolant ${deg(r.coolant)}, ${share}% of the air through the heater core, vents ${deg(r.vent)}`}>
      <text x={8} y={12} className="label start">heater: coolant from the engine at {deg(r.coolant)}</text>
      <path d="M 18 52 H 60" className="pipe" stroke={css(r.afterEvap)} />
      <text x={8} y={32} className="label start tiny">evaporator</text>
      <text x={8} y={45} className="label start tiny">{deg(r.afterEvap)}</text>
      <path d="M 60 52 V 38 H 200 V 52" className={r.blend > 0.97 ? 'pipe idle' : 'pipe'} stroke={css(r.afterEvap)} />
      <text x={134} y={32} className="label tiny">over the core: {100 - share}%</text>
      <path d="M 60 52 V 74 H 86" className={r.blend < 0.03 ? 'pipe idle' : 'pipe'} stroke={css(r.afterEvap)} />
      <rect x={86} y={62} width={72} height={24} rx={3} fill={core} className="box" />
      <text x={122} y={78} className="label dark">heater core</text>
      <path d="M 158 74 H 200 V 52" className={r.blend < 0.03 ? 'pipe idle' : 'pipe'} stroke={css(r.heaterOut)} />
      <text x={150} y={100} className="label start tiny">through: {share}%, {deg(r.heaterOut)}</text>
      <path d="M 200 52 H 282" className="pipe thick" stroke={css(r.vent)} />
      <text x={250} y={44} className="label tiny">vents {deg(r.vent)}</text>
      <path d="M 104 100 V 86 M 140 86 V 100" className="pipe" stroke={coolant} />
      <text x={122} y={113} className="label tiny">coolant</text>
    </svg>
  )
}

function heaterText(r: AcReadout) {
  if (r.blend < 0.03) return 'The temperature knob is at full cold: the blend door covers the heater core, so all the air goes over it.'
  if (r.engineRpm === 0 && r.core < 35) return 'The heater gets its heat from the engine’s coolant, and the engine is off and cold.'
  if (r.core < 35) {
    return `The knob is turned towards hot, so the blend door sends ${Math.round(r.blend * 100)}% of the air through the heater core, but the engine is still cold (coolant ${deg(r.coolant)}): there is no heat to give yet. The heater warms as the engine does.`
  }
  const both = r.clutch && r.blend > 0.3 ? ' With A/C and heat together the air is first cooled, which dries it, then warmed again: this is how a car clears misted windows.' : ''
  return `The blend door sends ${Math.round(r.blend * 100)}% of the air through the heater core, where coolant at ${deg(r.coolant)} from the engine warms it to ${deg(r.heaterOut)}, giving the cabin ${kw(r.heating)}. It mixes with the air that went over the core, at ${deg(r.afterEvap)}, on the way to the vents.${both}`
}

/** What the engine gives for it (beltEngine.ts). */
function engineText(r: AcReadout) {
  if (!r.clutch || r.engineRpm === 0) return ''
  const caught = r.fall > 10
    ? ` When the clutch pulled it in, the revs fell by ${r.fall.toFixed(0)} rpm before the throttle caught them.` : ''
  return ` The engine pays for all this: the compressor's belt holds the crankshaft back with ${r.drag.toFixed(0)} N·m, which takes ${kw(r.power)}, so the throttle stands ${pct(r.throttle)} open instead of ${pct(r.throttleFree)}.${caught}`
}

function explain(r: AcReadout) {
  return `${acText(r)}${engineText(r)} ${heaterText(r)}`
}

function acText(r: AcReadout) {
  if (r.engineRpm === 0) return 'The engine is off, so the belt is still and the compressor cannot turn. Start the engine to have air conditioning.'
  if (!r.wanted) {
    return r.high - r.low > 1
      ? 'Switched off: the clutch has let go, so the pulley spins on its bearing but the shaft and pistons stop. The pressures are evening out through the expansion valve.'
      : 'A/C off. The pulley turns with the belt all the time, but the clutch is open, so the compressor shaft is still and the refrigerant sits at one pressure. Press A/C (and have the fan on) to start cooling.'
  }
  if (r.stopped === 'cold') {
    return `Cycled off: the evaporator reached ${CUT_OUT} °C, and any colder the moisture on its fins would freeze and block the air. The thermostat let the clutch go; it pulls in again above ${CUT_IN} °C. This on-off cycling is normal.`
  }
  if (r.stopped === 'pressure') return 'The high-side pressure switch stopped the compressor: the condenser cannot get rid of the heat fast enough.'
  return [
    `The clutch is in, so the compressor turns at ${r.compressorRpm.toFixed(0)} rpm and squeezes the refrigerant gas to ${r.high.toFixed(1)} bar. Squeezing heats it, to about ${deg(r.sections.discharge)}, hotter than the ${deg(r.outside)} outside air.`,
    `In the condenser the outside air cools it until it condenses to a liquid at ${deg(r.condensing)}. The liquid goes back to the expansion valve, where a small opening drops the pressure to ${r.low.toFixed(1)} bar.`,
    `At that pressure it boils at ${deg(r.boiling)}. Boiling needs heat, which it takes from the air the blower pushes through the evaporator: in at ${deg(r.intake)}, out at ${deg(r.afterEvap)}. The cool gas returns to the compressor, and round it goes.`,
  ].join(' ')
}

export default function AcReadouts() {
  const r = useAc((s) => s.readout)
  const timeScale = useAc((s) => s.timeScale)
  if (!r) return <div className="drive-readouts"><h2>AC &amp; heater</h2></div>
  const minutes = Math.floor(r.time / 60)
  const rows: [string, string][] = [
    ['Engine', r.engineRpm > 0 ? `${r.engineRpm.toFixed(0)} rpm, throttle ${pct(r.throttle)}` : 'off'],
    ['Compressor', r.clutch ? `clutch in, ${r.compressorRpm.toFixed(0)} rpm` : r.stopped === 'cold' ? 'cycled off' : 'clutch out'],
    ['High side', `${r.high.toFixed(1)} bar`],
    ['Low side', `${r.low.toFixed(1)} bar`],
    ['Evaporator', deg(r.evaporator)],
    ['Blend door', `${Math.round(r.blend * 100)}% through the heater core`],
    ['Heater core / engine coolant', `${deg(r.core)} / ${deg(r.coolant)}`],
    ['Air in / out of the vents', `${deg(r.intake)} / ${deg(r.vent)}`],
    ['Cabin', `${r.cabin.toFixed(1)} °C`],
    ['Outside', deg(r.outside)],
    ['Heat taken from the air', kw(r.cooling)],
    ['Heat from the heater core', kw(r.heating)],
    ['Power from the engine', r.drag < 0.5 ? kw(0) : `${kw(r.power)}, ${r.drag.toFixed(0)} N·m at the crankshaft`],
    ['Clutch cycles', `${r.cycles}`],
    ['Time', `${minutes} min ${Math.floor(r.time % 60)} s`],
  ]
  return (
    <div className="drive-readouts">
      <h2>AC &amp; heater</h2>
      <p className="muted">
        The car has stood outside with the engine cold. Turn the temperature knob, switch the A/C on, and set the fan and recirculation. Colours show temperature:
        blue cold, red hot.
      </p>
      <Loop r={r} />
      <Heater r={r} />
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
        Refrigerant R134a. {timeScale > 1 ? `The clock runs ${timeScale}× faster than real time; spinning` : 'Spinning'} parts and the
        flow are drawn slowed down. All figures are illustrative: this is a fictional car.
      </p>
    </div>
  )
}
