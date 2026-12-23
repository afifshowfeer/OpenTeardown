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
 * Later phases add theirs here (gearbox, driveline, air and brakes, chassis, the whole truck).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handCalc, toMarkdown } from './handCalc.ts'
import { carRunUp } from './carRunUp.ts'
import { flat, slope, splitGrip } from './lib/road.ts'
import { svgPlot } from './lib/plot.ts'
import type { Recorder } from './lib/record.ts'
import {
  EMPTY, LADEN, brakeCut, brakeStages, descent, droop, fullLoadSweep, hillStart, idleStep, snap, spool,
} from './engineBench.ts'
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
