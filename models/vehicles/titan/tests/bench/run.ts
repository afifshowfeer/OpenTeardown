/**
 * The bench's runner: runs named cases headless under Node, faster than real time, and writes CSV and SVG plots to
 * docs/bench/. No browser, no dependency.
 *
 *   npm run bench -w @openteardown/titan                 every case
 *   npm run bench -w @openteardown/titan -- spec car     only these
 *
 * Cases:
 *   spec   phase 0's hand calculations, written into docs/SPEC.md between its calc markers
 *   car    the car's own driveline on the bench: a run-up through the gears on the flat, a hill start on 15 %, and a
 *          pull-away with one front wheel on ice (the open differential)
 *   engine phase 1: full-load torque and power, turbo spool, the governor's droop and a free-revving snap, the engine
 *          brake's stages and its cut, the descents at each stalk position, idle under a load step
 *   clutch phase 1: a laden hill start on 25 % in L, gently and badly
 *   gearbox phase 2: each kind of shift, and the good driver through all 18 gears and back
 *   driveline phase 3: torque per wheel in each lock position on a split surface (and the climbs), a lifted wheel, an
 *          axle on ice, the rollers, wind-up in a circle and its release, 60 s with every lock in, lock engagement
 *          waiting for matching speeds, and the front drive switch
 *   air    phase 4: the pressures through a hard stop (ABS, the chambers' lag), the same stop without ABS and laden, ABS
 *          on a split surface, a long descent laden with and without the engine brake (drums and fade), a cold start
 *          (the circuits filling in order, the spring brakes letting go), pumping the brakes down to the warning
 * Later phases add theirs here (chassis, the whole truck).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handCalc, toMarkdown } from './handCalc.ts'
import { carRunUp } from './carRunUp.ts'
import { flat, slope, splitGrip } from './lib/road.ts'
import { svgBars, svgPlot } from './lib/plot.ts'
import type { Recorder } from './lib/record.ts'
import {
  EMPTY, LADEN, brakeCut, brakeStages, descent, droop, fullLoadSweep, hillStart, idleStep, snap, spool,
} from './engineBench.ts'
import { allGears, shifts } from './gearboxBench.ts'
import {
  COLUMNS as DRIVE_COLUMNS, SPEED_COLUMNS, WHEEL_COLUMNS, allLocksCircle, axleOnIce, frontDrive, lifted, lockWaits, rollers, shares,
  splitSlope, tailMean, windUp,
} from './drivelineBench.ts'
import { LOCK_NAMES, PROP_NAMES } from '../../src/sim/driveline.ts'
import { LEFT_ON_ICE as SPLIT_ICE, coldStart, longDescent, pumpDown, stop } from './brakesBench.ts'
import { AIR, BRAKES } from '../../src/spec.ts'
import { ENGINE, ENGINE_BRAKE, TARGETS, CLUTCH } from '../../src/spec.ts'

const here = dirname(fileURLToPath(import.meta.url))
const pack = join(here, '..', '..')
export const BENCH_DIR = join(pack, 'docs', 'bench')
const SPEC_MD = join(pack, 'docs', 'SPEC.md')
export const CALC_BEGIN = '<!-- calc:begin (written by `npm run bench -w @openteardown/titan -- spec`; do not edit by hand) -->'
export const CALC_END = '<!-- calc:end -->'

function save(name: string, text: string) {
  mkdirSync(BENCH_DIR, { recursive: true })
  writeFileSync(join(BENCH_DIR, name), text)
  console.log(`  wrote docs/bench/${name}`)
}

function saveCsv(name: string, rec: Recorder) {
  save(`${name}.csv`, rec.toCsv())
}

const cases: Record<string, () => void> = {
  spec() {
    const calc = handCalc()
    const md = readFileSync(SPEC_MD, 'utf8')
    const a = md.indexOf(CALC_BEGIN)
    const b = md.indexOf(CALC_END)
    if (a < 0 || b < a) throw new Error('docs/SPEC.md has no calc markers')
    writeFileSync(SPEC_MD, md.slice(0, a + CALC_BEGIN.length) + '\n\n' + toMarkdown(calc) + '\n' + md.slice(b))
    console.log('  wrote docs/SPEC.md (calculations)')
    save('spec-figures.json', JSON.stringify(calc.fig, (_, v) => (typeof v === 'number' ? +v.toPrecision(6) : v), 2) + '\n')
  },

  car() {
    const run = carRunUp(flat(), { untilKmh: 150, seconds: 40 })
    saveCsv('car-runup', run.rec)
    const t = run.rec.column('t')
    const shiftNote = run.shifts.map((s) => `${s.gear} at ${s.t.toFixed(1)} s`).join(', ')
    save('car-runup-speed.svg', svgPlot({
      title: 'The car on the bench: run-up through the gears, flat asphalt',
      subtitle: `Aster A1 drivetrain.ts (open differential), point-mass road; gears ${shiftNote}`,
      xLabel: 'time, s', yLabel: 'road speed, km/h', series: [{ name: 'speed', x: t, y: run.rec.column('kmh') }],
    }))
    save('car-runup-rpm.svg', svgPlot({
      title: 'The car on the bench: engine and gearbox input through each change',
      subtitle: 'The clutch dips, the input shaft is brought to the next gear\'s speed, the engine follows as the clutch comes up',
      xLabel: 'time, s', yLabel: 'rpm',
      series: [{ name: 'engine', x: t, y: run.rec.column('rpm') }, { name: 'gearbox input', x: t, y: run.rec.column('inputRpm') }],
      marks: [{ y: 6000, label: 'change up' }],
    }))
    console.log(`  car run-up: ${run.kmh.toFixed(1)} km/h after ${run.time.toFixed(1)} s, in gear ${run.gear}, engine ${run.state}`)

    const hill = carRunUp(slope(0.15), { untilKmh: 30, seconds: 12, topGear: 2 })
    saveCsv('car-hill15', hill.rec)
    save('car-hill15.svg', svgPlot({
      title: 'The car on the bench: hill start on 15 %',
      subtitle: 'First gear, the clutch brought up over 1.5 s with about 2,500 rpm held',
      xLabel: 'time, s', yLabel: 'road speed, km/h', series: [{ name: 'speed', x: hill.rec.column('t'), y: hill.rec.column('kmh') }],
    }))
    console.log(`  car hill 15 %: ${hill.kmh.toFixed(1)} km/h after ${hill.time.toFixed(1)} s, engine ${hill.state}`)

    const split = carRunUp(splitGrip([0.1, 1]), { untilKmh: 30, seconds: 8, topGear: 1 })
    saveCsv('car-split', split.rec)
    const st = split.rec.column('t')
    save('car-split.svg', svgPlot({
      title: 'The car on the bench: pulling away with the left front wheel on ice',
      subtitle: 'Left wheel on grip 0.1, right on 1.0: the open differential gives both the ice\'s torque, so the left spins and the car barely moves',
      xLabel: 'time, s', yLabel: 'wheel speed, rad/s',
      series: [{ name: 'left (ice)', x: st, y: split.rec.column('wheelL') }, { name: 'right (asphalt)', x: st, y: split.rec.column('wheelR') }],
    }))
    console.log(`  car split grip: ${split.kmh.toFixed(1)} km/h after ${split.time.toFixed(1)} s`)
  },

  engine() {
    const sweep = fullLoadSweep()
    saveCsv('engine-full-load', sweep)
    const rpm = sweep.column('rpm')
    const peak = sweep.column('kw').reduce((a, b, i, k) => (b > k[a] ? i : a), 0)
    save('engine-torque.svg', svgPlot({
      title: 'Full-load torque at the flywheel',
      subtitle: `Steady on the dyno, full boost; the governor fades it from ${ENGINE.governorStart} rpm to nothing at ${ENGINE.cutRpm} with no load. Dashed: spec table`,
      xLabel: 'engine speed, rpm', yLabel: 'torque, N·m', yRange: [0, 2500],
      series: [{ name: 'measured', x: rpm, y: sweep.column('torque') }, { name: 'table', x: rpm, y: sweep.column('table'), dashed: true }],
    }))
    save('engine-power.svg', svgPlot({
      title: 'Full-load power at the flywheel',
      subtitle: `Peak ${sweep.column('kw')[peak].toFixed(0)} kW at ${rpm[peak]} rpm; the green band (1,000 to 1,500 rpm) is where the torque is`,
      xLabel: 'engine speed, rpm', yLabel: 'power, kW', yRange: [0, 400],
      series: [{ name: 'power', x: rpm, y: sweep.column('kw') }],
    }))
    console.log(`  full load: ${sweep.column('torque')[rpm.indexOf(1200)].toFixed(0)} N·m at 1,200 rpm, peak ${sweep.column('kw')[peak].toFixed(0)} kW at ${rpm[peak]} rpm`)

    const s1000 = spool(1000)
    const s1500 = spool(1500)
    saveCsv('turbo-spool-1000', s1000)
    saveCsv('turbo-spool-1500', s1500)
    save('turbo-boost.svg', svgPlot({
      title: 'Turbo spool: boost after flooring it from a closed accelerator',
      subtitle: 'Held at 1,000 and 1,500 rpm on the dyno; less exhaust at 1,000 rpm, so it spools more slowly',
      xLabel: 'time after flooring, s', yLabel: 'boost, bar',
      series: [{ name: 'at 1,000 rpm', x: s1000.column('t'), y: s1000.column('boost') }, { name: 'at 1,500 rpm', x: s1500.column('t'), y: s1500.column('boost') }],
    }))
    const lagAt = (r: Recorder) => r.column('t')[r.column('share').findIndex((x) => x >= 0.9)]
    save('turbo-torque.svg', svgPlot({
      title: 'Turbo lag: torque after flooring it',
      subtitle: `Without boost only 45 % of full fuel can burn (the smoke limit). 90 % of full torque after ${lagAt(s1000).toFixed(2)} s at 1,000 rpm, ${lagAt(s1500).toFixed(2)} s at 1,500 (target ${TARGETS.turboLag[0]} to ${TARGETS.turboLag[1]} s at 1,000)`,
      xLabel: 'time after flooring, s', yLabel: 'share of full-load torque', yRange: [0, 1.1],
      series: [{ name: 'at 1,000 rpm', x: s1000.column('t'), y: s1000.column('share') }, { name: 'at 1,500 rpm', x: s1500.column('t'), y: s1500.column('share') }],
      marks: [{ y: 0.9, label: '90 %' }],
    }))
    console.log(`  turbo lag to 90 %: ${lagAt(s1000).toFixed(2)} s at 1,000 rpm, ${lagAt(s1500).toFixed(2)} s at 1,500`)

    const d = droop()
    saveCsv('governor-droop', d)
    save('governor-droop.svg', svgPlot({
      title: "The high-speed governor's droop",
      subtitle: 'Accelerator floored against a steady load on the crank: the more load, the further the speed sags below the no-load cut-off',
      xLabel: 'engine speed, rpm', yLabel: 'load on the crank, N·m', xRange: [1800, 2200],
      series: [{ name: 'steady speed', x: d.column('rpm'), y: d.column('load') }],
      marks: [{ y: 0, label: `no load: ${d.column('rpm')[0].toFixed(0)} rpm` }],
    }))
    const sn = snap()
    saveCsv('engine-snap', sn)
    save('engine-snap.svg', svgPlot({
      title: 'Free-revving snap: floored from idle with no load, held 4 s, let go',
      subtitle: `Climbs to the governor's ${ENGINE.cutRpm} rpm (the turbo hardly spools with no load), falls back to ${ENGINE.idleRpm} on friction and pumping alone`,
      xLabel: 'time, s', yLabel: 'engine speed, rpm', yRange: [0, 2400],
      series: [{ name: 'engine', x: sn.column('t'), y: sn.column('rpm') }],
    }))
    console.log(`  no-load cut-off ${d.column('rpm')[0].toFixed(0)} rpm`)

    const st = brakeStages()
    saveCsv('engine-brake-stages', st)
    const sr = st.column('rpm')
    save('engine-brake-stages.svg', svgPlot({
      title: "The engine brake's retarding torque against rpm",
      subtitle: `On the dyno, accelerator off, clutch up. Off: friction and pumping only. Stage 0 the exhaust flap; stages 1 and 2 add compression release on 3 and 6 cylinders. None below ${ENGINE_BRAKE.minRpm} rpm`,
      xLabel: 'engine speed, rpm', yLabel: 'retarding torque, N·m',
      series: [
        { name: 'off', x: sr, y: st.column('off') }, { name: 'stage 0', x: sr, y: st.column('stage0') },
        { name: 'stage 1', x: sr, y: st.column('stage1') }, { name: 'stage 2', x: sr, y: st.column('stage2') },
      ],
    }))
    const cut = brakeCut()
    saveCsv('engine-brake-cut', cut)
    save('engine-brake-cut.svg', svgPlot({
      title: 'The engine brake cuts and comes back',
      subtitle: 'Stage 2 on a laden 8 % descent at 60 km/h: accelerator touched at 2 s, clutch pressed at 4 s, each for 0.6 s',
      xLabel: 'time, s', yLabel: 'retarding torque, N·m', yRange: [0, 1800],
      series: [{ name: 'engine brake', x: cut.column('t'), y: cut.column('brake') }],
    }))

    const stalks = ['off', 'stage 0', 'stage 1', 'stage 2']
    for (const [name, mass, grade, label] of [
      ['laden', LADEN, TARGETS.engineBrakeLaden, `laden ${(LADEN / 1000).toFixed(1)} t`],
      ['empty', EMPTY, TARGETS.engineBrakeEmpty, `empty ${(EMPTY / 1000).toFixed(1)} t`],
    ] as const) {
      const runs = stalks.map((_, stalk) => descent(mass, grade, stalk))
      runs.forEach((r, stalk) => saveCsv(`descent-${name}-stalk${stalk}`, r))
      const pct = `${(grade * 100).toFixed(0)} %`
      save(`descent-${name}-speed.svg`, svgPlot({
        title: `Descent, ${label}, ${pct} downhill: road speed at each stalk position`,
        subtitle: 'From 60 km/h in gear 14, no pedal. Runs that over-rev the engine stop at 2,600 rpm (the driver would brake)',
        xLabel: 'time, s', yLabel: 'road speed, km/h', yRange: [0, 100],
        series: runs.map((r, i) => ({ name: stalks[i], x: r.column('t'), y: r.column('kmh') })),
      }))
      save(`descent-${name}-rpm.svg`, svgPlot({
        title: `Descent, ${label}, ${pct} downhill: engine speed at each stalk position`,
        subtitle: 'Gear 14 held: the engine turns with the road. The brake fades as the rpm falls, so the truck settles where it holds',
        xLabel: 'time, s', yLabel: 'engine speed, rpm', yRange: [0, 2800],
        series: runs.map((r, i) => ({ name: stalks[i], x: r.column('t'), y: r.column('rpm') })),
      }))
      console.log(`  descent ${name} ${pct}: ` + runs.map((r, i) => `${stalks[i]} ${Math.max(...r.column('kmh')).toFixed(1)} max, ${r.last('kmh').toFixed(1)} at ${r.last('t').toFixed(0)} s`).join('; '))
    }

    const steps = [200, 350, 500, 700].map((load) => ({ load, ...idleStep(load) }))
    steps.forEach((s) => saveCsv(`idle-step-${s.load}`, s.rec))
    save('idle-load-step.svg', svgPlot({
      title: 'Idle under a load step',
      subtitle: `A pump on the crank switched on at 1 s, off at 5 s; the idle governor holds ${ENGINE.idleRpm} rpm. ` +
        steps.filter((s) => s.stalled).map((s) => `${s.load} N·m is more than the idle can take before the turbo helps: it stalls`).join('; '),
      xLabel: 'time, s', yLabel: 'engine speed, rpm', yRange: [0, 800],
      series: steps.map((s) => ({ name: `${s.load} N·m`, x: s.rec.column('t'), y: s.rec.column('rpm') })),
    }))
    console.log('  idle step: ' + steps.map((s) => `${s.load} N·m min ${Math.min(...s.rec.column('rpm')).toFixed(0)} rpm${s.stalled ? ' (stalled)' : ''}`).join(', '))
  },

  clutch() {
    const good = hillStart(3, 0, 12, 1, 900)
    const bad = hillStart(10, 0.8, 20, 4)
    saveCsv('clutch-hill-good', good.rec)
    saveCsv('clutch-hill-slipped', bad.rec)
    save('clutch-hill-heat.svg', svgPlot({
      title: 'Clutch heat on a laden hill start, 25 %',
      subtitle: `${(LADEN / 1000).toFixed(1)} t. Gentle: in L, clutch up over 3 s, hand throttle at 900 rpm. Slipped: in gear 4, over 10 s at 80 % accelerator (it makes it, at a cost). Warning at ${CLUTCH.warnC} °C`,
      xLabel: 'time, s', yLabel: 'clutch plates, °C',
      series: [{ name: 'gentle', x: good.rec.column('t'), y: good.rec.column('clutchC') }, { name: 'slipped', x: bad.rec.column('t'), y: bad.rec.column('clutchC') }],
    }))
    save('clutch-hill-speeds.svg', svgPlot({
      title: 'The gentle laden hill start: engine and gearbox input',
      subtitle: 'The service brakes hold until the clutch takes the load; the input comes up to the engine and they lock together',
      xLabel: 'time, s', yLabel: 'rpm', yRange: [0, 1200],
      series: [{ name: 'engine', x: good.rec.column('t'), y: good.rec.column('rpm') }, { name: 'gearbox input', x: good.rec.column('t'), y: good.rec.column('inputRpm') }],
    }))
    for (const [n, r] of [['gentle', good], ['slipped', bad]] as const) {
      console.log(`  hill start ${n}: ${r.rec.last('kmh').toFixed(2)} km/h, plates ${Math.max(...r.rec.column('clutchC')).toFixed(1)} °C max, engine ${r.p.engine.running ? 'running' : 'stalled'}`)
    }
  },

  gearbox() {
    const titles: Record<keyof typeof shifts, [string, string]> = {
      upshift: ['Double-clutched upshift, 8 to 9', 'Clutch down, lever to neutral, clutch up: the engine and input fall to the new gear\'s speed; clutch down, lever in, clutch up'],
      downshift: ['Double-clutched downshift with a blip, 9 to 8', 'In neutral with the clutch up the accelerator lifts the engine and input above the lower gear\'s speed; they fall onto it as the lever goes in'],
      float: ['Float shift, 12 to 13: no clutch', 'Eased to zero torque the lever comes out; the accelerator brings the engine down to the new gear\'s speed and the collar slides in'],
      range: ['Range change, 10 to 11 (4 low to 5 = 1 high)', 'The switch is flicked first; as the lever crosses neutral the range\'s cone drags the mainshaft from low to high ratio in 0.4 s'],
      split: ['Split, 13 to 14', 'Button, lift: the torque breaks and the splitter leaves; the engine brake, left on, brings the revs to the overdrive\'s speed, the cone matches the rest, it goes in, back on'],
      grind: ['The clumsy driver: 15 to 14 with no blip, clutch held down', 'The input coasts too slow for the lower gear: the collar grinds, each knock bringing the speeds 10 % closer, until it can go in'],
    }
    for (const name of Object.keys(shifts) as (keyof typeof shifts)[]) {
      const { rec, log } = shifts[name]()
      saveCsv(`shift-${name}`, rec)
      const t = rec.column('t')
      const [title, sub] = titles[name]
      const extra = name === 'grind' ? ` (${log.knocks} knocks)` : ''
      save(`shift-${name}.svg`, svgPlot({
        title, subtitle: sub + extra,
        xLabel: 'time from the start of the shift, s', yLabel: 'shaft speed, rpm',
        series: [
          { name: 'engine', x: t, y: rec.column('rpm'), dashed: true },
          { name: 'input', x: t, y: rec.column('input') },
          { name: 'mainshaft', x: t, y: rec.column('mainshaft') },
          { name: 'output', x: t, y: rec.column('output') },
        ],
      }))
      console.log(`  ${name}: ${log.from} → ${log.to} ${log.ok ? 'in' : 'NOT in'}, ${(log.end - log.start).toFixed(2)} s, gap ${(log.in - log.out).toFixed(2)} s, ${log.knocks} knocks, ${log.refusals} refusals`)
    }
    const run = allGears()
    saveCsv('gearbox-all-gears', run.rec)
    const t = run.rec.column('t')
    save('gearbox-all-gears-speed.svg', svgPlot({
      title: 'The good driver through all 18 gears and back, empty, flat',
      subtitle: `From a standstill in 1 up to 18, then braking down through every gear to 1: ${run.log.length} shifts, no grind`,
      xLabel: 'time, s', yLabel: 'road speed, km/h', series: [{ name: 'speed', x: t, y: run.rec.column('kmh') }],
    }))
    save('gearbox-all-gears-rpm.svg', svgPlot({
      title: 'Engine speed through all 18 gears and back',
      subtitle: 'Up at 1,500 rpm, a 17 % drop each shift; down at 1,050 rpm, blipped back up onto each lower gear',
      xLabel: 'time, s', yLabel: 'engine speed, rpm', yRange: [0, 2000],
      series: [{ name: 'engine', x: t, y: run.rec.column('rpm') }],
    }))
    const head = 'kind,from,to,ok,start_s,whole_s,gap_s,range_s,split_s,knocks,refusals,stuck'
    const rows = run.log.map((l) => [l.kind, l.from, l.to, l.ok, l.start.toFixed(3), (l.end - l.start).toFixed(3), (l.in - l.out).toFixed(3),
      Number.isNaN(l.rangeTime) ? '' : l.rangeTime.toFixed(3), Number.isNaN(l.splitTime) ? '' : l.splitTime.toFixed(3), l.knocks, l.refusals, l.stuck].join(','))
    save('gearbox-driver-log.csv', [head, ...rows].join('\n') + '\n')
    const bad = run.log.filter((l) => !l.ok || l.knocks || l.refusals || l.stuck).length
    console.log(`  all gears: ${run.log.length} shifts, ${bad} with a fault, ${run.rec.last('t').toFixed(1)} s`)
  },

  driveline() {
    const wheels = WHEEL_COLUMNS.map((c) => c.slice(1))
    const position = ['0 open', '1 longitudinal', '2 + rear cross-axle', '3 all']
    // Split surface: left wheels on ice, 10 %, each lock position.
    const split = [0, 1, 2, 3].map((p) => splitSlope(p))
    const means: number[][] = split.map((r) => WHEEL_COLUMNS.map((c) => tailMean(r.rec, c, 2)))
    split.forEach((r, p) => {
      saveCsv(`driveline-split-p${p}`, r.rec)
      const t = r.rec.column('t')
      save(`driveline-split-p${p}.svg`, svgPlot({
        title: `Split surface, 10 %, lock switch at ${position[p]}: torque into each wheel`,
        subtitle: [
          'Open: every wheel gets what the spinning ice wheels can take, so nothing climbs',
          'Centre and inter-axle locks: each axle still gets twice its ice wheel\'s torque; it rolls back',
          'Axles 3 and 4 locked across: their grippy right wheels pull; axles 1 and 2 still spin their left wheels',
          'Every lock in: the right wheels take most of the torque; it climbs',
        ][p],
        xLabel: 'time, s', yLabel: 'torque into the wheel, N·m',
        series: WHEEL_COLUMNS.map((c, i) => ({ name: wheels[i], x: t, y: r.rec.column(c) })),
      }))
    })
    save('driveline-split-wheel-torque.csv', ['wheel,' + position.join(','), ...wheels.map((w, i) => [w, ...means.map((m) => m[i].toFixed(1))].join(','))].join('\n') + '\n')
    save('driveline-split-wheel-torque.svg', svgBars({
      title: 'Torque into each wheel by lock position: left side on ice (grip 0.1), 10 % slope, L, 70 % throttle',
      subtitle: 'Mean over the last 2 s of each pull-away. L: on ice; R: on asphalt. Positions 0 and 1 roll back; 2 and 3 climb',
      xLabel: 'wheel (axle and side)', yLabel: 'torque into the wheel, N·m',
      groups: wheels, series: position.map((name, p) => ({ name: `position ${name.split(' ')[0]}`, label: name.split(' ')[0], values: means[p] })),
    }))
    save('driveline-split-climb.svg', svgPlot({
      title: 'Split surface, 10 %: distance up the slope at each lock position',
      subtitle: 'Below zero it rolls back. Positions 0 and 1 cannot hold it; 2 climbs slowly, 3 at the gear\'s speed',
      xLabel: 'time, s', yLabel: 'distance up the slope, m',
      series: split.map((r, p) => ({ name: position[p], x: r.rec.column('t'), y: r.rec.column('x') })),
    }))
    for (const [p, r] of split.entries()) console.log(`  split p${p}: ${r.rec.last('x').toFixed(1)} m, ${r.rig.speedKmh.toFixed(2)} km/h; wheel torque ${means[p].map((x) => x.toFixed(0)).join(' ')} N·m`)

    // One axle on ice both sides.
    const ice = [0, 1].map((p) => axleOnIce(p))
    save('driveline-axle-on-ice.svg', svgPlot({
      title: 'Axle 2 on ice both sides, 10 %: distance up the slope',
      subtitle: 'Open, the inter-axle and centre differentials give every axle the ice axle\'s little torque; the longitudinal locks let axles 1, 3 and 4 pull',
      xLabel: 'time, s', yLabel: 'distance up the slope, m',
      series: ice.map((r, p) => ({ name: position[p], x: r.rec.column('t'), y: r.rec.column('x') })),
    }))
    for (const [p, r] of ice.entries()) console.log(`  axle 2 on ice p${p}: ${r.rec.last('x').toFixed(1)} m`)

    // A lifted wheel.
    const lift = [0, 1, 3].map((p) => lifted(p))
    save('driveline-lifted-wheel-torque.svg', svgBars({
      title: 'Wheel 1L lifted, flat, L: torque into each wheel by lock position',
      subtitle: 'Mean over the last second. Open: every wheel gets what the free wheel takes to spin up. Position 1: axle 1 drives nothing. Position 3: all but 1L',
      xLabel: 'wheel (axle and side)', yLabel: 'torque into the wheel, N·m',
      groups: wheels, series: lift.map((r, k) => ({ name: `position ${[0, 1, 3][k]}`, label: `${[0, 1, 3][k]}`, values: WHEEL_COLUMNS.map((c) => tailMean(r.rec, c, 1)) })),
    }))
    for (const [k, r] of lift.entries()) console.log(`  lifted p${[0, 1, 3][k]}: ${r.rec.last('x').toFixed(1)} m, 1L at ${r.rig.driveline.wheelSpeed(0).toFixed(1)} rad/s`)

    // Rollers.
    const roll = [0, 3].map((p) => rollers(p))
    save('driveline-rollers.svg', svgBars({
      title: 'On rollers, front rollers loaded three times the rear: each wheel\'s share of the torque',
      subtitle: 'Open: 10 % to each front wheel and 15 % to each rear whatever their speeds. Every lock in: all turn together and the share follows the load',
      xLabel: 'wheel (axle and side)', yLabel: 'share of the torque, %',
      groups: wheels, series: roll.map((r, k) => ({ name: k ? 'every lock in' : 'open', label: k ? 'locked' : 'open', values: shares(r.rec, 1).map((x) => 100 * x) })),
    }))

    // Wind-up in a circle and its release.
    const wind = windUp(1)
    saveCsv('driveline-windup', wind.rec)
    save('driveline-windup.svg', svgPlot({
      title: 'Wind-up: a 10 m circle in L with the longitudinal locks in, stopped, switched off, rolled back',
      subtitle: `Built by ${wind.marks.built.toFixed(0)} s; stopped and brakes off (the tyres keep the twist); switch to 0 at ${wind.marks.held.toFixed(0)} s (held in); rolled back from ${wind.marks.switchedOff.toFixed(0)} s: released`,
      xLabel: 'time, s', yLabel: 'propshaft torque, N·m',
      series: PROP_NAMES.map((n, k) => ({ name: n, x: wind.rec.column('t'), y: wind.rec.column(`prop${k + 1}`) })),
    }))
    // Every lock in for 60 s.
    const circle = allLocksCircle(60)
    saveCsv('driveline-all-locks-60s', circle.rec)
    save('driveline-all-locks-60s.svg', svgPlot({
      title: 'Every lock in, 60 s round a 10 m circle at a crawl (hand throttle 1,000 rpm, L)',
      subtitle: 'The wind-up settles where the tyres scrub, then holds steady: axle 1, on the widest arc, is held back (its shaft negative); the rest push',
      xLabel: 'time, s', yLabel: 'propshaft torque, N·m',
      series: PROP_NAMES.map((n, k) => ({ name: n, x: circle.rec.column('t'), y: circle.rec.column(`prop${k + 1}`) })),
    }))
    // Lock engagement waiting for matching speeds.
    const waits = lockWaits()
    saveCsv('driveline-lock-waits', waits.rec)
    save('driveline-lock-waits.svg', svgPlot({
      title: 'Locks asked for while the ice wheels spin: they wait, then go in when the speeds meet',
      subtitle: `Left side on ice, 10 %. Switch to 3 at ${waits.marks.asked.toFixed(1)} s; lifted (clutch down, brakes) at ${waits.marks.lifted.toFixed(1)} s; all in ${(waits.inAt - waits.marks.lifted).toFixed(2)} s later; away again on the locks`,
      xLabel: 'time, s', yLabel: 'wheel speed, rad/s',
      series: ['w3L', 'w3R', 'w1L', 'w1R'].map((c) => ({ name: c.slice(1), x: waits.rec.column('t'), y: waits.rec.column(c) })),
    }))
    // Front drive.
    const fd = frontDrive()
    saveCsv('driveline-front-drive', fd.rec)
    const t = fd.rec.column('t')
    const sumOf = (cols: string[]) => t.map((_, i) => cols.reduce((a, c) => a + fd.rec.column(c)[i], 0))
    save('driveline-front-drive.svg', svgPlot({
      title: 'Front drive, 10 % in L: 8x4, asked for 8x8 under load (held), stopped to let it in, then back to 8x4',
      subtitle: `8x8 in ${(fd.times.in8x8 - fd.marks.stopped).toFixed(2)} s after stopping (the cone matches the side gear); 8x4 in ${(fd.times.in8x4 - fd.marks.stoppedBack).toFixed(2)} s; in 8x8 the front takes 40 %`,
      xLabel: 'time, s', yLabel: 'torque into the wheels, N·m',
      series: [
        { name: 'front axles (1, 2)', x: t, y: sumOf(WHEEL_COLUMNS.slice(0, 4)) },
        { name: 'rear axles (3, 4)', x: t, y: sumOf(WHEEL_COLUMNS.slice(4)) },
      ],
    }))
    console.log(`  wind-up: built ${wind.rec.column('prop2')[wind.rec.column('t').findIndex((x) => x >= wind.marks.built)].toFixed(0)} N·m on the front prop; lamps at the end ${wind.rig.driveline.lockLamps}`)
    console.log(`  60 s all locks: ${circle.rig.speedKmh.toFixed(2)} km/h; lock waits: in ${(waits.inAt - waits.marks.lifted).toFixed(2)} s; front drive: 8x8 ${(fd.times.in8x8 - fd.marks.stopped).toFixed(2)} s, 8x4 ${(fd.times.in8x4 - fd.marks.stoppedBack).toFixed(2)} s`)
    void DRIVE_COLUMNS, SPEED_COLUMNS, LOCK_NAMES
  },

  air() {
    // A hard stop from 80 km/h, empty, dry asphalt, with ABS; the same without ABS; laden.
    const hard = stop({ kmh: 80, abs: true })
    const locked = stop({ kmh: 80, abs: false })
    const laden = stop({ kmh: 80, abs: true, ballast: 2 })
    saveCsv('air-stop80-abs', hard.rec)
    saveCsv('air-stop80-noabs', locked.rec)
    saveCsv('air-stop80-laden', laden.rec)
    const ht = hard.rec.column('t')
    const until = (r: Recorder, s: number) => r.column('t').findIndex((x) => x > s)
    const n2 = until(hard.rec, 2.2)
    // The slip and speed plots end a second after the slowest stop (the runs go on to show the tanks refilling).
    const stopEnd = Math.ceil(0.2 + Math.max(hard.time, locked.time, laden.time) + 1)
    const cut = (a: number[], n: number) => a.slice(0, n)
    save('air-stop80-chambers.svg', svgPlot({
      title: 'Hard stop from 80 km/h, empty, ABS: the foot valve and the chambers',
      subtitle: `Pedal floored at 0.2 s. Each chamber chases the valve with a 0.1 s lag (95 % in 0.3 s); ABS vents and reapplies each wheel on its own (${hard.rig.brakes!.absCycles} releases in all)`,
      xLabel: 'time, s', yLabel: 'pressure, bar',
      series: [
        { name: 'foot valve, front', x: cut(ht, n2), y: cut(hard.rec.column('demandF'), n2), dashed: true },
        { name: 'chamber, wheel 1L', x: cut(ht, n2), y: cut(hard.rec.column('chFront'), n2) },
        { name: 'chamber, wheel 3L', x: cut(ht, n2), y: cut(hard.rec.column('chRear'), n2) },
      ],
    }))
    save('air-stop80-speed.svg', svgPlot({
      title: 'Hard stop from 80 km/h on dry asphalt: speed',
      subtitle: `Empty with ABS ${hard.distance.toFixed(1)} m (target ≤ ${TARGETS.stop80} m); empty, wheels locked ${locked.distance.toFixed(1)} m; full ballast with ABS ${laden.distance.toFixed(1)} m`,
      xLabel: 'time, s', yLabel: 'speed, km/h', xRange: [0, stopEnd],
      series: [
        { name: 'empty, ABS', x: ht, y: hard.rec.column('kmh') },
        { name: 'empty, no ABS', x: locked.rec.column('t'), y: locked.rec.column('kmh') },
        { name: 'full ballast, ABS', x: laden.rec.column('t'), y: laden.rec.column('kmh') },
      ],
    }))
    save('air-stop80-slip.svg', svgPlot({
      title: 'Hard stop from 80 km/h, empty: wheel slip with and without ABS',
      subtitle: `ABS lets a chamber go above ${BRAKES.abs.slipRelease * 100} % slip and builds again below ${BRAKES.abs.slipReapply * 100} %; it stands down under ${BRAKES.abs.minSpeed} m/s so the truck can stop`,
      xLabel: 'time, s', yLabel: 'slip', yRange: [0, 1], xRange: [0, stopEnd],
      series: [
        { name: '1L, ABS', x: ht, y: hard.rec.column('slip0') },
        { name: '3L, ABS', x: ht, y: hard.rec.column('slip4') },
        { name: '3L, no ABS', x: locked.rec.column('t'), y: locked.rec.column('slip4'), dashed: true },
      ],
    }))
    save('air-stop80-tanks.svg', svgPlot({
      title: 'Hard stop from 80 km/h, empty, ABS: the service tanks',
      subtitle: 'Each chamber filled takes its litre times the pressure it rises by; every ABS reapply takes more. The compressor, loaded at 7.2 bar, refills',
      xLabel: 'time, s', yLabel: 'pressure, bar',
      series: [{ name: 'front service', x: ht, y: hard.rec.column('pFront') }, { name: 'rear service', x: ht, y: hard.rec.column('pRear') }],
      marks: [{ y: AIR.cutIn, label: 'cut-in' }],
    }))

    // ABS on a split surface.
    const split = stop({ kmh: 60, grip: SPLIT_ICE, abs: true })
    const splitLocked = stop({ kmh: 60, grip: SPLIT_ICE, abs: false })
    saveCsv('air-split-abs', split.rec)
    saveCsv('air-split-noabs', splitLocked.rec)
    save('air-split-slip.svg', svgPlot({
      title: 'Stop from 60 km/h with the left wheels on ice (grip 0.1), right on asphalt: slip',
      subtitle: `ABS ${split.distance.toFixed(1)} m, each wheel near its peak; locked ${splitLocked.distance.toFixed(1)} m. Brakes' yaw moment up to ${(Math.abs(split.yawPeak) / 1000).toFixed(0)} kN·m (steered against in phase 7)`,
      xLabel: 'time, s', yLabel: 'slip', yRange: [0, 1], xRange: [0, Math.ceil(0.2 + Math.max(split.time, splitLocked.time) + 1)],
      series: [
        { name: '1L on ice, ABS', x: split.rec.column('t'), y: split.rec.column('slip0') },
        { name: '1R on asphalt, ABS', x: split.rec.column('t'), y: split.rec.column('slip1') },
        { name: '1L on ice, no ABS', x: splitLocked.rec.column('t'), y: splitLocked.rec.column('slip0'), dashed: true },
      ],
    }))

    // A long descent, laden, with and without the engine brake.
    const hot = longDescent(false)
    const cool = longDescent(true)
    saveCsv('air-descent-service-only', hot.rec)
    saveCsv('air-descent-engine-brake', cool.rec)
    const km = (r: Recorder) => r.column('x').map((x) => x / 1000)
    save('air-descent-drums.svg', svgPlot({
      title: 'Long descent, full ballast, 12 km of 10 % at 60 km/h: drum temperatures',
      subtitle: `Service brakes alone: up to ${hot.maxDrum.toFixed(0)} °C, friction down to ${(hot.fade * 100).toFixed(0)} % (fade from ${BRAKES.fadeStart} °C). Engine brake stage 2: ${cool.maxDrum.toFixed(0)} °C`,
      xLabel: 'distance, km', yLabel: 'drum temperature, °C',
      series: [
        { name: 'service only, axle 1', x: km(hot.rec), y: hot.rec.column('drumFront') },
        { name: 'service only, axle 3', x: km(hot.rec), y: hot.rec.column('drumRear') },
        { name: 'engine brake, axle 1', x: km(cool.rec), y: cool.rec.column('drumFront'), dashed: true },
      ],
      marks: [{ y: BRAKES.fadeStart, label: 'fade starts' }, { y: BRAKES.fadeEnd, label: '70 % friction' }],
    }))
    save('air-descent-pedal.svg', svgPlot({
      title: 'Long descent, full ballast, 10 %: the pedal the driver needs to hold 60 km/h',
      subtitle: 'Service only: as the drums pass 300 °C the same pressure stops less, so the pedal goes further down. With the engine brake the pedal stays up',
      xLabel: 'distance, km', yLabel: 'pedal, 0 to 1',
      series: [
        { name: 'service only', x: km(hot.rec), y: hot.rec.column('pedal') },
        { name: 'engine brake stage 2', x: km(cool.rec), y: cool.rec.column('pedal') },
      ],
    }))

    // A cold start at idle.
    const cold = coldStart(600, 600)
    saveCsv('air-cold-start', cold.rec)
    const min = cold.rec.column('t').map((x) => x / 60)
    save('air-cold-start.svg', svgPlot({
      title: 'Cold start at idle: every tank empty, the compressor filling them',
      subtitle: `The service circuits fill first; parking opens at ${AIR.parkingOpen} bar (${(cold.at.parkingOpens / 60).toFixed(1)} min), auxiliary at ${AIR.auxOpen} (${(cold.at.auxOpens / 60).toFixed(1)} min); spring brakes off at ${(cold.at.released / 60).toFixed(1)} min; cut-out at ${(cold.at.cutOut / 60).toFixed(1)} min`,
      xLabel: 'time, min', yLabel: 'pressure, bar',
      series: [
        { name: 'service (front and rear)', x: min, y: cold.rec.column('pFront') },
        { name: 'parking', x: min, y: cold.rec.column('pPark') },
        { name: 'auxiliary', x: min, y: cold.rec.column('pAux') },
        { name: 'spring chamber', x: min, y: cold.rec.column('springCh'), dashed: true },
      ],
      marks: [{ y: BRAKES.releaseBar, label: 'springs off' }, { y: AIR.lowWarning, label: 'low air' }, { y: AIR.cutOut, label: 'cut-out' }],
    }))
    save('air-cold-start-springs.svg', svgPlot({
      title: 'Cold start at idle: the spring brakes\' torque on each rear wheel',
      subtitle: `All of it (${BRAKES.springTorque / 1000} kN·m) until the parking circuit opens; it falls as the chambers fill and is gone above ${BRAKES.releaseBar} bar`,
      xLabel: 'time, min', yLabel: 'torque, N·m',
      series: [{ name: 'spring brake, wheel 3L', x: min, y: cold.rec.column('springT') }],
    }))

    // Pumping the brakes down, engine off.
    const pump = pumpDown()
    saveCsv('air-pump-down', pump.rec)
    save('air-pump-down.svg', svgPlot({
      title: 'Pumping the brakes, engine off: full applications from cut-out',
      subtitle: `Each takes four 1 l chambers' worth from each 60 l service tank (the first ${(pump.after[0] - pump.after[1]).toFixed(2)} bar, all four tanks sharing above ${AIR.protection.shareAbove}); the low air warning after ${pump.apps} applications`,
      xLabel: 'time, s', yLabel: 'pressure, bar',
      series: [
        { name: 'front service', x: pump.rec.column('t'), y: pump.rec.column('pFront') },
        { name: 'chamber, wheel 1L', x: pump.rec.column('t'), y: pump.rec.column('chFront'), dashed: true },
      ],
      marks: [{ y: AIR.lowWarning, label: 'low air' }],
    }))

    console.log(`  stop 80: empty ABS ${hard.distance.toFixed(1)} m in ${hard.time.toFixed(2)} s, no ABS ${locked.distance.toFixed(1)} m, laden ${laden.distance.toFixed(1)} m`)
    console.log(`  split: ABS ${split.distance.toFixed(1)} m, no ABS ${splitLocked.distance.toFixed(1)} m, yaw ${(split.yawPeak / 1000).toFixed(1)} kN·m`)
    console.log(`  descent: service only ${hot.maxDrum.toFixed(0)} °C fade ${hot.fade.toFixed(3)} pedal ${hot.meanPedal.toFixed(3)} max ${hot.maxKmh.toFixed(1)} km/h; engine brake ${cool.maxDrum.toFixed(0)} °C pedal ${cool.meanPedal.toFixed(3)} end ${cool.endKmh.toFixed(1)} km/h`)
    console.log(`  cold start: parking ${cold.at.parkingOpens.toFixed(0)} s, aux ${cold.at.auxOpens.toFixed(0)} s, springs off ${cold.at.released.toFixed(0)} s, cut-out ${cold.at.cutOut.toFixed(0)} s, warning off ${cold.at.warningOff.toFixed(0)} s`)
    console.log(`  pump down: ${pump.apps} applications; after each: ${pump.after.map((p) => p.toFixed(2)).join(' ')}`)
  },
}

const wanted = process.argv.slice(2)
const names = wanted.length ? wanted : Object.keys(cases)
for (const name of names) {
  const run = cases[name]
  if (!run) throw new Error(`No bench case "${name}"; there are: ${Object.keys(cases).join(', ')}`)
  console.log(`bench: ${name}`)
  const start = performance.now()
  run()
  console.log(`  (${((performance.now() - start) / 1000).toFixed(1)} s)`)
}
