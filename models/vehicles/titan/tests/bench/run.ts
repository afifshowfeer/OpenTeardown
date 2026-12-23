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
 * Later phases add theirs here (engine, clutch, gearbox, driveline, air and brakes, chassis, the whole truck).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handCalc, toMarkdown } from './handCalc.ts'
import { carRunUp } from './carRunUp.ts'
import { flat, slope, splitGrip } from './lib/road.ts'
import { svgPlot } from './lib/plot.ts'
import type { Recorder } from './lib/record.ts'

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
