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
 *   chassis phase 6, on free-rolling wheels: the static loads at each ballast against the table, one wheel at a time on a
 *          block and the bogie on a step, the tilt table, the turning circle, the drops, leaf friction's damping against
 *          the damper's, a pull at the coupling, a ridge, and the rock crawl's easy line on the real island with pictures
 *          of the axles at its most twisted
 *   truck  phase 7, the whole truck: the crawl, the run-up and the limiter (Helped and Automatic), the hill starts, the stop
 *          from 80 km/h, the engine brake on the road, the locks on a split slope and in a circle, the same drive twice,
 *          then scripted drives on the real island (the long straight, the hill climb empty and laden, the rock crawl's easy
 *          line, the forest mud, the switchbacks both ways, the slalom, the town lap) with pictures, the places where the
 *          truck does not fit (truck-misfits.md), and the cost of a step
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
import { AIR, BRAKES, BALLAST, SUSPENSION } from '../../src/spec.ts'
import { loadTerrainFromDir } from '../../../aster-a1/src/world/terrainNode.ts'
import {
  DAMPER_EQUIVALENT, blockLimit, bogieStep, crawl, crawlLines, drop, leafDamping, pull, rampOver, staticLoads, tilt, truckLine,
  turningCircle, wheelOnBlock, type Attitude,
} from './chassisBench.ts'
import { axleLoads } from './handCalc.ts'
import { svgTruckPicture } from './lib/truckPicture.ts'
import { Chassis } from '../../src/sim/chassis.ts'
import { ENGINE, ENGINE_BRAKE, TARGETS, CLUTCH } from '../../src/spec.ts'
import { Assist } from '../../src/sim/assists.ts'
import { Truck } from '../../src/sim/truck.ts'
import * as TB from './truckBench.ts'
import * as ID from './islandDrives.ts'
import { flatGround } from '../../../aster-a1/src/world/ground.ts'
import { UPHILL } from './lib/truckGround.ts'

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

  chassis() {
    const WHEEL_NAMES = ['1L', '1R', '2L', '2R', '3L', '3R', '4L', '4R']
    // ---- Static loads at each ballast setting, against 2.1's table.
    const settings = BALLAST.mass.map((_, b) => b)
    const statics = settings.map((b) => staticLoads(b))
    const tables = settings.map((b) => axleLoads(b))
    const SETTING = ['empty', 'half ballast', 'full ballast']
    save('chassis-static-loads.svg', svgBars({
      title: 'Static axle loads on the flat, parked: the simulation against the spec\'s table (2.1)',
      subtitle: `Eight wheel loads over the weight: ${statics.map((s) => s.ratio.toFixed(4)).join(', ')}; each axle within ${Math.max(...statics.flatMap((s, b) => s.axles.map((v, a) => (100 * Math.abs(v - tables[b][a])) / tables[b][a]))).toFixed(1)} % of the table (target 2 %)`,
      xLabel: 'axle', yLabel: 'load, kg', groups: ['axle 1', 'axle 2', 'axle 3', 'axle 4'],
      series: settings.flatMap((b) => [
        { name: `${SETTING[b]}, simulated`, values: statics[b].axles },
        { name: `${SETTING[b]}, table`, values: tables[b] },
      ]),
    }))

    // ---- Articulation: one wheel at a time on a 0.5 m block; the bogie on a 0.3 m step.
    const blocks = WHEEL_NAMES.map((_, i) => wheelOnBlock(i, 0.5))
    const limits = [0, 1, 2, 3].map((i) => blockLimit(i))
    save('chassis-articulation.svg', svgBars({
      title: 'One wheel at a time on a 0.5 m block: the least share of its static load any other wheel keeps',
      subtitle: `Target 0.30. Rear wheels pass; a front wheel lifts its same-side partner. Front wheels manage ${Math.min(...limits).toFixed(2)} to ${Math.max(...limits).toFixed(2)} m`,
      xLabel: 'wheel on the block', yLabel: 'least share of static load', groups: WHEEL_NAMES, yRange: [0, 1],
      series: [{ name: 'least other wheel', values: blocks.map((b) => b.least) }],
    }))
    const step = bogieStep(0.3)
    saveCsv('chassis-bogie-step', step.rec)
    const st = step.rec.column('t')
    const pair = (a: number, b: number) => step.rec.column(`share${a}`).map((v, k) => (v + step.rec.column(`share${b}`)[k]) / 2)
    save('chassis-bogie-step.svg', svgPlot({
      title: 'Axle 3 driven up a 0.3 m step at 0.1 m/s: the walking beams share the rear load',
      subtitle: `Held at 0.3 m: axle 3 ${step.axle3.toFixed(0)} kg, axle 4 ${step.axle4.toFixed(0)} kg, ${(100 * step.difference).toFixed(1)} % apart (target within 10 %)`,
      xLabel: 'time, s', yLabel: 'share of static load',
      series: [
        { name: 'axle 3', x: st, y: pair(4, 5) },
        { name: 'axle 4', x: st, y: pair(6, 7) },
        { name: 'step height, m', x: st, y: step.rec.column('lift'), dashed: true },
      ],
    }))

    // ---- Tilt table.
    const tl = tilt(0)
    saveCsv('chassis-tilt', tl.rec)
    const ta = tl.rec.column('angle')
    save('chassis-tilt.svg', svgPlot({
      title: 'Tilt table, empty: the left (uphill) wheels\' share of their static load as the table tilts 1°/s',
      subtitle: `Every left wheel off the deck at ${tl.angle.toFixed(1)}° (target at least 33°); the tyres slid ${(100 * Math.abs(tl.slid)).toFixed(0)} cm down the deck on the way`,
      xLabel: 'table angle, °', yLabel: 'share of static load',
      series: [0, 2, 4, 6].map((i) => ({ name: `wheel ${WHEEL_NAMES[i]}`, x: ta, y: tl.rec.column(`share${i}`) })),
      marks: [{ y: 0, label: 'lifted' }],
    }))

    // ---- Turning circle.
    const left = turningCircle(1), right = turningCircle(-1)
    saveCsv('chassis-turning', left.rec)
    const xs = left.rec.column('x'), ys = left.rec.column('y')
    save('chassis-turning.svg', svgPlot({
      title: 'Full left lock at 2 m/s on the flat: the path of the centre of mass',
      subtitle: `Wall to wall ${left.wall.toFixed(2)} m left, ${right.wall.toFixed(2)} m right (target 20 to 23); kerb ${left.kerb.toFixed(2)} m; bogie scrub ${left.scrub.map((a) => a.toFixed(1)).join('° and ')}°`,
      xLabel: 'east, m', yLabel: 'north, m', width: 700, height: 640,
      series: [{ name: 'centre of mass', x: xs, y: ys }],
    }))

    // ---- Drops.
    const heights = [0.5, 1, 2]
    const attitudes: Attitude[] = ['flat', 'nose', 'side']
    const drops = attitudes.map((a) => heights.map((h) => drop(h, a)))
    save('chassis-drops-bounce.svg', svgBars({
      title: 'Drops onto flat ground: how high it bounces, as a share of the drop',
      subtitle: `Target under 15 %. Deepest body or axle point ${(100 * Math.max(...drops.flat().map((d) => d.deepest))).toFixed(1)} cm (target 3); rescues ${drops.flat().reduce((n, d) => n + d.rescues, 0)}`,
      xLabel: 'drop height', yLabel: 'bounce, % of the drop', groups: heights.map((h) => `${h} m`),
      series: attitudes.map((a, k) => ({ name: a === 'nose' ? 'nose down' : a === 'side' ? 'on one side' : 'flat', values: drops[k].map((d) => 100 * d.bounce) })),
    }))
    save('chassis-drops-settle.svg', svgBars({
      title: 'Drops onto flat ground: time to settle once every tyre is down',
      subtitle: 'Target 2 s: within 1 cm of rest and under 5 cm/s from then on',
      xLabel: 'drop height', yLabel: 'settles in, s', groups: heights.map((h) => `${h} m`),
      series: attitudes.map((a, k) => ({ name: a === 'nose' ? 'nose down' : a === 'side' ? 'on one side' : 'flat', values: drops[k].map((d) => d.settle) })),
    }))
    const d2 = drops[0][2]
    saveCsv('chassis-drop-2m-flat', d2.rec)
    save('chassis-drop-2m.svg', svgPlot({
      title: 'Dropped flat from 2 m: the centre of mass and the axles',
      subtitle: `Bounce ${(100 * d2.bounce).toFixed(1)} % of the drop, settled ${d2.settle.toFixed(2)} s after every tyre was down`,
      xLabel: 'time, s', yLabel: 'height, m',
      series: [
        { name: 'centre of mass', x: d2.rec.column('t'), y: d2.rec.column('z') },
        { name: 'lowest tyre', x: d2.rec.column('t'), y: d2.rec.column('lowestTyre') },
      ],
    }))

    // ---- Leaf friction against a damper.
    const c0 = new Chassis()
    const amps = Array.from({ length: 40 }, (_, k) => 0.0005 * 1.17 ** k).filter((x) => x <= 0.1)
    const seat = c0.preload[0], trunnion = c0.trunnionPreload[0]
    const curves = [
      { name: `front seat ${(seat / 1000).toFixed(1)} kN, 1.5 Hz`, y: leafDamping(seat, 1.5, amps) },
      { name: `front seat, 10 Hz`, y: leafDamping(seat, 10, amps) },
      { name: `rear trunnion ${(trunnion / 1000).toFixed(1)} kN, 1.5 Hz`, y: leafDamping(trunnion, 1.5, amps) },
    ]
    save('chassis-leaf-damping.svg', svgPlot({
      title: 'Leaf friction as damping: the damper that would take the same energy per cycle',
      subtitle: `Seat stroked ±X; friction ${(100 * SUSPENSION.leafFriction).toFixed(0)} % of the load. The leaves hold within 2 mm of give, then fade as 1/X; the damper does most of the work`,
      xLabel: 'stroke amplitude X, mm', yLabel: 'equivalent damping, kN·s/m', yRange: [0, 50],
      series: [
        ...curves.map((cv) => ({ name: cv.name, x: amps.map((a) => 1000 * a), y: cv.y.map((v) => v / 1000) })),
        { name: 'front damper', x: amps.map((a) => 1000 * a), y: amps.map(() => DAMPER_EQUIVALENT / 1000), dashed: true },
      ],
    }))

    // ---- A pull at the coupling (3.12), and a ridge.
    const pl = pull(10000)
    const ramp = rampOver(0.5)
    saveCsv('chassis-ramp', ramp.rec)
    save('chassis-ramp.svg', svgPlot({
      title: 'Pushed at 1.5 m/s over a 0.5 m ridge with 1 in 3 sides: each axle\'s heave',
      subtitle: `Over it: ${ramp.passed ? 'yes' : 'no'}; the most any body point pressed on it ${(ramp.body / 1000).toFixed(1)} kN; deepest ${(100 * ramp.deepest).toFixed(1)} cm`,
      xLabel: 'north, m', yLabel: 'heave, m',
      series: [1, 2, 3, 4].map((a) => ({ name: `axle ${a}`, x: ramp.rec.column('y'), y: ramp.rec.column(`heave${a}`) })),
    }))

    // ---- The rock crawl's easy line, on the real island.
    const terrainDir = join(pack, '..', 'aster-a1', 'world', 'export')
    const terrain = loadTerrainFromDir(terrainDir)
    const line = truckLine(terrain, crawlLines(terrainDir).easy)
    const cr = crawl(terrain, line.line, Infinity, 240, 4)
    saveCsv('chassis-crawl', cr.rec)
    const cs = cr.rec.column('s')
    save('chassis-crawl.svg', svgPlot({
      title: 'The rock crawl\'s easy line, pushed by a steady force: each axle\'s roll against the frame',
      subtitle: `${cr.reached.toFixed(1)} of ${cr.end.toFixed(1)} m in ${cr.time.toFixed(0)} s; at most ${cr.lifted} wheels off at once; deepest ${(100 * cr.deepest).toFixed(1)} cm; rescues ${cr.rescues}. The truck's line (see section 8)`,
      xLabel: 'along the line, m', yLabel: 'roll to the frame, °',
      series: [
        ...[1, 2, 3, 4].map((a) => ({ name: `axle ${a}`, x: cs, y: cr.rec.column(`roll${a}`) })),
        { name: 'frame twist', x: cs, y: cr.rec.column('twist'), dashed: true },
      ],
    }))
    cr.pictures.forEach((pic, k) => {
      cr.chassis.restore(pic.state)
      cr.chassis.contact(terrain)
      save(`chassis-crawl-${k + 1}.svg`, svgTruckPicture(cr.chassis, terrain, {
        title: `Rock crawl, easy line: ${pic.s.toFixed(1)} m along, ${pic.t.toFixed(1)} s`,
        subtitle: `The axles' roll to the frame differs by ${pic.twist.toFixed(1)}° (the most within its 4 m); the frame's rear half twisted ${((cr.chassis.twist[0] * 180) / Math.PI).toFixed(1)}°`,
      }))
    })

    console.log(`  static: ${statics.map((s, b) => `${SETTING[b]} ${s.axles.map((v) => v.toFixed(0)).join('/')} (table ${tables[b].map((v) => v.toFixed(0)).join('/')}), sum ${s.ratio.toFixed(5)}`).join('; ')}`)
    console.log(`  blocks 0.5 m, least other share: ${blocks.map((b, i) => `${WHEEL_NAMES[i]} ${b.least.toFixed(2)}`).join(' ')}; front limits ${limits.map((h) => h.toFixed(2)).join(' ')} m`)
    console.log(`  bogie step 0.3 m: ${step.axle3.toFixed(0)} / ${step.axle4.toFixed(0)} kg, ${(100 * step.difference).toFixed(1)} %`)
    console.log(`  tilt ${tl.angle.toFixed(1)}°; turning wall ${left.wall.toFixed(2)} / ${right.wall.toFixed(2)} m, kerb ${left.kerb.toFixed(2)} m, scrub ${left.scrub.map((a) => a.toFixed(1)).join(' ')}°`)
    for (const row of drops) for (const d of row) console.log(`  drop ${d.height} m ${d.attitude}: bounce ${(100 * d.bounce).toFixed(1)} %, settle ${d.settle.toFixed(2)} s (${d.settleFromTouch.toFixed(2)} from touch), deepest ${(100 * d.deepest).toFixed(1)} cm, rescues ${d.rescues}`)
    console.log(`  pull 10 kN: ${pl.accel.toFixed(3)} m/s² against ${pl.expected.toFixed(3)}; axle load changes ${pl.change.map((v) => v.toFixed(0)).join(' ')} kg`)
    console.log(`  ramp 0.5 m: over ${ramp.passed}, body ${ramp.body.toFixed(0)} N, deepest ${ramp.deepest.toFixed(3)}`)
    console.log(`  crawl: ${cr.reached.toFixed(1)} / ${cr.end.toFixed(1)} m in ${cr.time.toFixed(1)} s, lifted ${cr.lifted}, deepest ${cr.deepest.toFixed(3)}, rescues ${cr.rescues}; pictures at ${cr.pictures.map((p) => `${p.s.toFixed(1)} m (${p.twist.toFixed(1)}°)`).join(', ')}`)
  },
  truck() {
    const LADEN = 2
    const f2 = (v: number) => v.toFixed(2)

    // ---- Crawl and run-up.
    const cw = TB.crawl()
    saveCsv('truck-crawl', cw.rec)
    const helped = TB.runUp(Assist.helped), auto = TB.runUp(Assist.automatic)
    saveCsv('truck-runup-helped', helped.rec)
    saveCsv('truck-runup-automatic', auto.rec)
    save('truck-runup-speed.svg', svgPlot({
      title: 'Run-up, empty, 8x4, dry asphalt, full accelerator: speed',
      subtitle: `0 to 60 km/h in ${f2(helped.t60)} s Helped, ${f2(auto.t60)} s Automatic (target 20 to 30); top ${f2(helped.top)} km/h on the limiter (90)`,
      xLabel: 'time, s', yLabel: 'km/h',
      series: [
        { name: 'Helped', x: helped.rec.column('t'), y: helped.rec.column('kmh') },
        { name: 'Automatic', x: auto.rec.column('t'), y: auto.rec.column('kmh') },
      ],
      marks: [{ y: 60, label: '60 km/h' }, { y: TARGETS.topKmh, label: 'limiter' }],
    }))
    save('truck-runup-rpm.svg', svgPlot({
      title: 'Run-up, Helped: engine speed and gear',
      subtitle: `Gears ${helped.shifts.join(' ')}`,
      xLabel: 'time, s', yLabel: 'rpm / gear × 100',
      series: [
        { name: 'rpm', x: helped.rec.column('t'), y: helped.rec.column('rpm') },
        { name: 'gear × 100', x: helped.rec.column('t'), y: helped.rec.column('gear').map((g) => 100 * g), dashed: true },
      ],
    }))

    // ---- Hill starts and spring brakes.
    const hEmpty = TB.hillStart(TARGETS.hillEmpty, 0, 1), hLaden = TB.hillStart(TARGETS.hillLaden, LADEN, 1)
    saveCsv('truck-hill40-empty', hEmpty.rec)
    saveCsv('truck-hill25-laden', hLaden.rec)
    save('truck-hill-starts.svg', svgPlot({
      title: 'Hill starts from rest in L, 8x8, Helped: distance climbed',
      subtitle: `40 % empty ${f2(hEmpty.climbed)} m, rolled back ${(100 * hEmpty.back).toFixed(1)} cm; 25 % laden ${f2(hLaden.climbed)} m, back ${(100 * hLaden.back).toFixed(1)} cm; clutch ${hEmpty.clutchC.toFixed(1)} / ${hLaden.clutchC.toFixed(1)} °C`,
      xLabel: 'time, s', yLabel: 'up the slope, m',
      series: [
        { name: '40 % empty', x: hEmpty.rec.column('t'), y: hEmpty.rec.column('y') },
        { name: '25 % laden', x: hLaden.rec.column('t'), y: hLaden.rec.column('y') },
      ],
    }))
    const holds = [
      TB.springHold(TARGETS.springHoldUp, true), TB.springHold(TARGETS.springHoldDown, false),
      TB.springHold(TARGETS.springHoldLaden, true, LADEN), TB.springHold(TARGETS.springHoldLaden, false, LADEN),
    ]

    // ---- Stop from 80.
    const st = TB.stop(80, 0, true), stNo = TB.stop(80, 0, false)
    saveCsv('truck-stop80', st.rec)
    save('truck-stop80.svg', svgPlot({
      title: 'Stop from 80 km/h, empty, dry asphalt, every brake through the whole truck',
      subtitle: `ABS ${f2(st.distance)} m in ${f2(st.seconds)} s, ${(100 * st.off).toFixed(0)} cm off the line (target 45 m, 0.5 m); without ABS ${f2(stNo.distance)} m; chambers 90 % in ${st.chamberFull.toFixed(2)} s`,
      xLabel: 'time, s', yLabel: 'km/h',
      series: [
        { name: 'ABS', x: st.rec.column('t'), y: st.rec.column('kmh') },
        { name: 'no ABS', x: stNo.rec.column('t'), y: stNo.rec.column('kmh') },
      ],
    }))

    // ---- Engine brake on the road.
    const ebL = TB.engineBrakeRoad(TARGETS.engineBrakeLaden, LADEN, 3)
    const ebE = TB.engineBrakeRoad(TARGETS.engineBrakeEmpty, 0, 1)
    const ebOff = TB.engineBrakeRoad(TARGETS.engineBrakeLaden, LADEN, 0)
    save('truck-engine-brake.svg', svgPlot({
      title: 'The engine brake on the road from 60 km/h in gear 14, no pedal',
      subtitle: `Laden 8 % stage 2: at most ${f2(ebL.most)} km/h; empty 6 % stage 0: ${f2(ebE.most)}; laden 8 % off: ${f2(ebOff.end)} after 90 s`,
      xLabel: 'time, s', yLabel: 'km/h', yRange: [0, 120],
      series: [
        { name: 'laden 8 %, stage 2', x: ebL.rec.column('t'), y: ebL.rec.column('kmh') },
        { name: 'empty 6 %, stage 0', x: ebE.rec.column('t'), y: ebE.rec.column('kmh') },
        { name: 'laden 8 %, off', x: ebOff.rec.column('t'), y: ebOff.rec.column('kmh'), dashed: true },
      ],
      marks: [{ y: 60, label: '60 km/h' }],
    }))

    // ---- Locks.
    const splits = [0, 1, 2, 3].map((p) => TB.splitSlope(p))
    save('truck-split-slope.svg', svgPlot({
      title: 'Split slope, 10 %, the left side on ice, 8x8, L: up the slope at each lock position',
      subtitle: splits.map((r, p) => `position ${p}: ${f2(r.moved)} m`).join('; '),
      xLabel: 'time, s', yLabel: 'up the slope, m',
      series: splits.map((r, p) => ({ name: `position ${p}`, x: r.rec.column('t'), y: r.rec.column('y') })),
    }))
    const circles = [0, 3].map((p) => TB.lockCircle(p))

    // ---- Same drive twice.
    const FLAT = flatGround(0)
    const a = TB.scriptedDrive(FLAT, 60, [0, 0, UPHILL], 25000), b = TB.scriptedDrive(FLAT, 60)
    const resumed = TB.resumeDrive(FLAT, 60, a.snap!, a.snapControls, 25000)
    const firstDiff = (x: Float64Array, y: Float64Array) => x.findIndex((v, i) => !Object.is(v, y[i]))

    // ---- The island.
    const T = ID.island()
    const pictures: { name: string; state: Float64Array; s: number; tilt: number; ballast: number }[] = []
    const keeper = (name: string, ballast = 0) => (t: Truck, s: number) => pictures.push({ name, state: t.snapshot(), s, tilt: (t.chassis.tilt * 180) / Math.PI, ballast })
    const drives = [
      ID.longStraight(T),
      ID.driveLine(T, 'hill climb', ID.roadLine(T, 'hill_climb'), { kmh: 50, level: Assist.automatic }, keeper('hill climb')),
      ID.hillClimb(T, LADEN),
      ID.rockCrawl(T),
      ID.forestMud(T),
      ID.roadDrive(T, 'switchbacks', false), ID.roadDrive(T, 'switchbacks', true),
      ID.roadDrive(T, 'slalom', false),
      ID.townLap(T),
    ]
    const rows = drives.map((d) => `| ${d.name} | ${d.done ? 'yes' : `no, ${d.metres.toFixed(0)} m`} | ${d.seconds.toFixed(0)} | ${d.kmhMean.toFixed(1)} | ${d.kmhMost.toFixed(1)} | ${d.offMost.toFixed(2)} | ${d.tiltMost.toFixed(1)} | ${d.wheelMost.toFixed(2)} | ${d.cornerMost.toFixed(2)} | ${d.leastShare.toFixed(2)} | ${d.liftedMost} | ${d.stalls} | ${d.rescues} | ${d.sea + d.rightings} |`)
    for (const d of drives) saveCsv(`truck-island-${d.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`, d.rec)
    const climb = drives[1]
    save('truck-island-hill-climb.svg', svgPlot({
      title: 'The hill climb on the island, empty, 8x4, Automatic: speed and gear along the road',
      subtitle: `Done in ${climb.seconds.toFixed(0)} s, mean ${climb.kmhMean.toFixed(1)} km/h; at most ${climb.offMost.toFixed(2)} m off the line and ${climb.tiltMost.toFixed(1)}° from upright`,
      xLabel: 'along the road, m', yLabel: 'km/h / gear',
      series: [
        { name: 'km/h', x: climb.rec.column('s'), y: climb.rec.column('kmh') },
        { name: 'gear', x: climb.rec.column('s'), y: climb.rec.column('gear'), dashed: true },
      ],
    }))
    const shown = pictures.filter((p) => p.name === 'hill climb').sort((x, y) => y.tilt - x.tilt).slice(0, 2)
    shown.forEach((pic, k) => {
      const t = new Truck({ ballast: pic.ballast })
      t.restore(pic.state)
      t.chassis.contact(T)
      save(`truck-island-${k + 1}.svg`, svgTruckPicture(t.chassis, T, {
        title: `The hill climb, empty: ${pic.s.toFixed(0)} m along, ${t.speedKmh.toFixed(1)} km/h`,
        subtitle: `${pic.tilt.toFixed(1)}° from upright; gear ${t.gearbox.gear}`,
      }))
    })

    // ---- Misfits.
    const mis = ID.misfits(T)
    save('truck-misfits.md', [
      '# Where the truck does not fit on the island (phase 7, written by `npm run bench -w @openteardown/titan -- truck`)',
      '', '| Where | At (x, y) | What |', '|---|---|---|',
      ...mis.map((m) => `| ${m.where} | ${m.at.map((v) => v.toFixed(0)).join(', ')} | ${m.what} |`),
      '', '## The drives', '',
      '| Drive | Done | s | mean km/h | most km/h | off line m | tilt ° | wheels from centre m | corners from centre m | least wheel share | most wheels off | stalls | rescues | sea, righted |',
      '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
      ...rows, '',
    ].join('\n'))

    // ---- Cost.
    const flatCost = TB.cost(FLAT, [0, 0, UPHILL])
    const hc = ID.roadLine(T, 'hill_climb')
    const climbCost = TB.cost(T, [hc.x[0], hc.y[0], Math.atan2(hc.y[5] - hc.y[0], hc.x[5] - hc.x[0])])

    console.log(`  crawl ${cw.mean.toFixed(3)} km/h (${cw.min.toFixed(3)} to ${cw.max.toFixed(3)}), stalled ${cw.stalled}`)
    console.log(`  run-up Helped: 0-40 ${f2(helped.t40)} s, 0-60 ${f2(helped.t60)} s, top ${f2(helped.top)} km/h, gears ${helped.shifts.join(' ')}`)
    console.log(`  run-up Automatic: 0-40 ${f2(auto.t40)} s, 0-60 ${f2(auto.t60)} s, top ${f2(auto.top)} km/h, gears ${auto.shifts.join(' ')}`)
    console.log(`  hill 40 % empty ${f2(hEmpty.climbed)} m back ${hEmpty.back.toFixed(3)} stalled ${hEmpty.stalled}; 25 % laden ${f2(hLaden.climbed)} m back ${hLaden.back.toFixed(3)} stalled ${hLaden.stalled}`)
    console.log(`  spring holds (empty up 25, empty down 18, laden up 18, laden down 18): ${holds.map((v) => v.toFixed(4)).join(' ')} m`)
    console.log(`  stop 80 ABS ${f2(st.distance)} m ${f2(st.seconds)} s off ${st.off.toFixed(3)} chambers ${st.chamberFull.toFixed(3)} s; no ABS ${f2(stNo.distance)} m`)
    console.log(`  engine brake: laden 8 % stage 2 most ${f2(ebL.most)} end ${f2(ebL.end)}; empty 6 % stage 0 most ${f2(ebE.most)} end ${f2(ebE.end)}; off end ${f2(ebOff.end)}`)
    console.log(`  split slope: ${splits.map((r) => f2(r.moved)).join(' / ')} m`)
    console.log(`  lock circle 0: Fy ${circles[0].fy.toFixed(0)} steered ${circles[0].steeredFy.toFixed(0)} wind ${circles[0].wind.toFixed(0)}; 3: Fy ${circles[1].fy.toFixed(0)} steered ${circles[1].steeredFy.toFixed(0)} wind ${circles[1].wind.toFixed(0)}`)
    console.log(`  same drive twice: first difference ${firstDiff(a.state, b.state)}; resumed ${firstDiff(a.state, resumed)} (−1: none)`)
    console.log(`  coupling pull 10 kN: ${TB.couplingPull().toFixed(4)} m/s²`)
    for (const r of rows) console.log(`  ${r}`)
    console.log(`  misfits: ${mis.length}`)
    console.log(`  cost: flat ${flatCost.stepMs.toFixed(4)} ms a step (${flatCost.frameMs.toFixed(2)} ms a frame); hill climb ${climbCost.stepMs.toFixed(4)} (${climbCost.frameMs.toFixed(2)}); budget ${TARGETS.physicsMs} ms a frame`)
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
