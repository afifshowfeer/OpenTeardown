/** Phase 0: the bench runs headless and gives the car's driveline sensible results on each kind of road. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { carRunUp } from './bench/carRunUp.ts'
import { PointMassRoad, flat, rollingRoad, slope, splitGrip } from './bench/lib/road.ts'
import { Recorder } from './bench/lib/record.ts'
import { svgPlot } from './bench/lib/plot.ts'

test('the car pulls away and changes up through its gears on the flat', () => {
  const run = carRunUp(flat(), { untilKmh: 100, seconds: 30 })
  assert.equal(run.state, 'running')
  assert.ok(run.kmh >= 100, `reached ${run.kmh.toFixed(1)} km/h in ${run.time.toFixed(1)} s`)
  assert.ok(run.time < 25, `0 to 100 km/h took ${run.time.toFixed(1)} s`)
  // First gear runs out near 50 km/h at 6,000 rpm (final drive 4.06: 54 km/h at the limiter).
  const second = run.shifts.find((s) => s.gear === 2)
  assert.ok(second && second.kmh > 44 && second.kmh < 54, `changed into second at ${second?.kmh.toFixed(1)} km/h`)
  // Speed never falls by more than a little during a change.
  const v = run.rec.column('kmh')
  for (let i = 1; i < v.length; i++) assert.ok(v[i] > v[i - 1] - 0.2, `speed dropped at ${run.rec.column('t')[i].toFixed(2)} s`)
})

test('a hill start on 15 % pulls away without rolling back far or stalling', () => {
  const run = carRunUp(slope(0.15), { untilKmh: 20, seconds: 12, topGear: 1 })
  assert.equal(run.state, 'running')
  assert.ok(run.kmh >= 20, `${run.kmh.toFixed(1)} km/h`)
  const lowest = Math.min(...run.rec.column('kmh'))
  assert.ok(lowest > -2, `rolled back at ${lowest.toFixed(2)} km/h`)
})

test('with one wheel on ice the open differential spins it and the car barely moves', () => {
  const run = carRunUp(splitGrip([0.1, 1]), { untilKmh: 30, seconds: 6, topGear: 1 })
  const left = run.rec.last('wheelL')
  const right = run.rec.last('wheelR')
  assert.ok(left > 10 * right, `left ${left.toFixed(1)} rad/s, right ${right.toFixed(1)} rad/s`)
  assert.ok(run.kmh < 10)
})

test('the point-mass road: rolling resistance holds at rest, a slope steeper than it does not', () => {
  const vehicle = { mass: 1000, wheelLoads: [5000], radius: 0.3, rolling: 0.012, cda: 0 }
  const t = [0]
  const s = [0]
  const held = new PointMassRoad(slope(0.01), vehicle)
  const rolls = new PointMassRoad(slope(0.05), vehicle)
  for (let i = 0; i < 4000; i++) {
    for (const road of [held, rolls]) {
      // A free-rolling wheel at road speed: no tyre force.
      road.tyre(0, road.speed / vehicle.radius, t, s)
      road.advance(1 / 4000)
    }
  }
  assert.equal(held.speed, 0)
  assert.ok(rolls.speed < -0.3)
  // A rolling road has no grade and no air.
  const rr = new PointMassRoad(rollingRoad(1000), { ...vehicle, cda: 5 })
  rr.speed = 20
  rr.tyre(0, rr.speed / vehicle.radius, t, s)
  rr.advance(0.1)
  assert.ok(Math.abs(rr.speed - (20 - (0.012 * 1000 * 9.81 * 0.1) / 1000)) < 1e-9)
})

test('CSV and SVG come out well formed', () => {
  const rec = new Recorder(['t', 'x'])
  rec.push(0, 1)
  rec.push(0.5, 2.25)
  assert.equal(rec.toCsv(), 't,x\n0,1\n0.5,2.25\n')
  assert.throws(() => rec.push(1), /values/)
  const svg = svgPlot({ title: 'A & B', xLabel: 't', yLabel: 'x', series: [{ name: 'x', x: rec.column('t'), y: rec.column('x') }, { name: 'y', x: [0, 1], y: [3, 4] }] })
  assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.equal((svg.match(/<polyline/g) ?? []).length, 2)
  assert.match(svg, /A &amp; B/)
  assert.ok(svg.endsWith('</svg>'))
})
