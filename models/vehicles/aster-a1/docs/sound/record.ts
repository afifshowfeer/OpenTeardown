/**
 * The moments of the listening test, driven in the simulation and written down 60 times a second: everything the car's sound is
 * made from. `node --experimental-strip-types docs/sound/record.ts <out.json>`.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { releaseClutch, type Gear } from '../../src/sim/drivetrain.ts'
import { Effects } from '../../src/sim/effects.ts'
import { soundMix } from '../../src/sim/sound.ts'
import { TestDrive } from '../../src/sim/testDrive.ts'
import { vehicleGeometry } from '../../src/sim/vehicle.ts'
import { ASPHALT, flatGround, type Ground, type SurfaceGrip } from '@openteardown/drive/world/ground.ts'
import type { Track } from './track.ts'

const buffer = readFileSync(new URL('../../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const RATE = 60
const GRAVEL: SurfaceGrip = { id: 5, name: 'gravel', peak: 0.6, slide: 0.5, rolling: 0.03 }

/** A driver: feet that move at a foot's pace, and a gear change in the order a person does it. */
class Hands {
  throttle = 0
  brake = 0
  steer = 0
  /** Accelerator held during a change (a blip on the way down). */
  blip = 0
  private changing = -1
  private to: Gear = 'N'
  private lever = 0
  private readonly car: TestDrive
  private readonly mark: (e: string) => void
  constructor(car: TestDrive, mark: (e: string) => void) {
    this.car = car
    this.mark = mark
  }
  shift(to: Gear, blip = 0) {
    this.to = to
    this.blip = blip
    this.changing = 0
    this.lever = 0
  }
  step(dt: number) {
    const { inputs, drivetrain } = this.car
    const toward = (v: number, to: number, rate: number) => (to > v ? Math.min(to, v + rate * dt) : Math.max(to, v - rate * dt))
    let throttle = this.throttle
    if (this.changing >= 0) {
      const t = (this.changing += dt)
      throttle = t > 0.1 && t < 0.36 ? this.blip : 0
      if (t < 0.4) inputs.clutch = toward(inputs.clutch, 1, 12)
      if (this.lever === 0 && t > 0.13) {
        this.lever = 1
        if (drivetrain.gear !== 'N') this.mark('out')
        this.car.selectGear('N')
      }
      if (this.lever === 1 && t > 0.3) {
        this.lever = 2
        if (!this.car.selectGear(this.to)) throw new Error(`refused gear ${this.to}`)
        this.mark('in')
      }
      if (t > 0.42) this.changing = -1
    } else inputs.clutch = releaseClutch(drivetrain, inputs.clutch, drivetrain.gear === 1 ? 1.5 : 3.6, dt, true)
    inputs.throttle = toward(inputs.throttle, throttle, throttle > inputs.throttle ? 7 : 11)
    inputs.brake = this.brake
    inputs.steer = this.steer
  }
}

/** Nothing is drawn, but the stones must fly for some to hit the arches. */
const SINK = { add: () => {}, clear: () => {} }

type Act = [number, (h: Hands, car: TestDrive) => void]
interface Options { gear?: Gear; kmh?: number; off?: boolean; ground?: Ground; surface?: number; grade?: number; throttle?: number; skip?: number; /** The clutch held down until then, s. */ hold?: number }

function moment(id: string, name: string, what: string, seconds: number, acts: Act[], o: Options = {}): Track {
  const slope = o.grade ?? 0
  const ground: Ground = o.ground ?? (slope ? { ...flatGround(), height: (_x, y) => slope * y } : flatGround(0, ASPHALT))
  const car = new TestDrive(geometry, ground, { heading: Math.PI / 2 })
  const track: Track = {
    id, name, what, rate: RATE, rpm: [], state: [], combustion: [], torque: [], throttle: [], speed: [], input: [], gear: [],
    squeal: [], crunch: [], rattle: [], road: [], wind: [], hits: [], surface: o.surface ?? 1, events: [],
  }
  let f = 0
  const hands = new Hands(car, (e) => { if (f >= 0) track.events.push([f, e]) })
  if (!o.off) {
    car.inputs.clutch = 1
    car.inputs.brake = 1
    car.ignition()
    car.advance(3)
    if (o.gear && o.gear !== 'N') {
      car.selectGear(o.gear)
      car.inputs.clutch = 0
      car.inputs.brake = 0
      car.advance(0.001)
      car.setSpeed((o.kmh ?? 0) / 3.6)
    }
    hands.throttle = o.throttle ?? 0
  }
  const effects = new Effects()
  let next = 0, limited = false
  const r = (v: number, p = 100) => Math.round(v * p) / p
  for (f = -Math.round((o.skip ?? 0.4) * RATE); f < seconds * RATE; f++) {
    while (next < acts.length && acts[next][0] <= f / RATE) acts[next++][1](hands, car)
    car.frame.events.length = 0
    for (let k = 0; k < 4; k++) {
      hands.step(1 / RATE / 4)
      if (f / RATE < (o.hold ?? -1)) car.inputs.clutch = 1
      car.advance(1 / RATE / 4)
    }
    const s = car.frame, m = soundMix(s)
    effects.update(s, SINK, null)
    if (f < 0) continue
    track.rpm.push(r(s.rpm, 1))
    track.state.push(s.engine === 'off' ? 0 : s.engine === 'cranking' ? 1 : 2)
    track.combustion.push(r(car.drivetrain.combustionTorque, 10))
    track.torque.push(r(s.engineTorque, 10))
    track.throttle.push(r(s.pedals.throttle))
    track.speed.push(r(s.speed))
    track.input.push(r(s.inputRpm, 1))
    track.gear.push(String(s.gear))
    for (const k of ['squeal', 'crunch', 'rattle', 'road', 'wind'] as const) track[k].push(r(m[k], 1000))
    track.hits.push(effects.out.hits)
    const cut = s.rpm > 6380
    if (cut && !limited) track.events.push([f, 'limiter'])
    limited = cut || (limited && s.rpm > 6000)
  }
  return track
}

const foot = (v: number): Act[1] => (h) => { h.throttle = v }
const tracks = [
  moment('start', 'Start and rev', 'The starter, a cold idle, then three taps of the accelerator in neutral', 10.5, [
    [0.6, (_h, car) => car.ignition()], [4.2, foot(0.35)], [4.5, foot(0)], [6, foot(0.6)], [6.35, foot(0)], [7.8, foot(1)], [8.3, foot(0)],
  ], { off: true, skip: 0 }),
  moment('away', 'Pulling away', 'First gear, then second and third, as in a town', 10.5, [
    [0.4, (h) => h.shift(1)], [0.6, foot(0.6)], [4.6, (h) => h.shift(2)], [8.4, (h) => h.shift(3)], [8.8, foot(0.5)],
  ]),
  moment('pull', 'Full load', 'Accelerator down in first, from low revs up to the limiter', 7, [[0.5, foot(1)]], { gear: 1, kmh: 11, throttle: 0.15 }),
  moment('shift', 'Quick changes', 'Flat out up through first, second and third', 10, [
    [0, foot(1)], [1.3, (h) => h.shift(2)], [7.2, (h) => h.shift(3)],
  ], { gear: 1, kmh: 40, throttle: 1 }),
  moment('lift', 'Off the accelerator', 'Hard on, off at 4,500 rpm, then down a gear for the engine to slow the car', 9, [
    [0, foot(1)], [1.9, foot(0)], [4.2, (h) => h.shift(2, 0.75)], [4.7, foot(0)],
  ], { gear: 3, kmh: 88, throttle: 1, grade: -0.06 }),
  moment('cruise', 'Cruising', '90 km/h in fifth, a light foot', 7, [], { gear: 5, kmh: 90, throttle: 0.5, skip: 2 }),
  moment('bend', 'A hard bend', 'Too fast into a corner on dry asphalt: the tyres complain', 7, [
    [0.8, (h) => { h.steer = 0.42 }], [2.2, (h) => { h.steer = 0.62 }], [3.8, (h) => { h.steer = 0 }], [4.6, foot(0.8)],
  ], { gear: 2, kmh: 62, throttle: 0.35 }),
  moment('gravel', 'On gravel', 'The clutch dropped on a gravel road: wheels spinning, stones in the arches', 8, [
    [0, (h, car) => { car.inputs.clutch = 1; h.throttle = 1 }], [0.9, (_h, car) => { car.inputs.clutch = 0 }], [3.9, (h) => h.shift(2)],
  ], { gear: 1, kmh: 4, hold: 0.9, throttle: 0.1, ground: flatGround(0, GRAVEL), surface: 5 }),
]
for (const t of tracks) {
  const n = t.rpm.length, at = (i: number) => `${t.gear[i]} ${t.rpm[i]} rpm ${(t.speed[i] * 3.6).toFixed(0)} km/h ${t.combustion[i]} N·m`
  const top = (a: number[]) => Math.max(...a).toFixed(2)
  console.log(`${t.id.padEnd(6)} ${(n / RATE).toFixed(1)} s | ${[0, 0.2, 0.4, 0.6, 0.8, 1].map((q) => at(Math.min(n - 1, Math.floor(q * n)))).join(' | ')}\n       squeal ${top(t.squeal)} crunch ${top(t.crunch)} hits ${t.hits.reduce((a, b) => a + b, 0)} | ${t.events.map(([k, e]) => `${(k / RATE).toFixed(1)}:${e}`).join(' ')}`)
}
writeFileSync(process.argv[2] ?? new URL('data/tracks.json', import.meta.url), JSON.stringify(tracks))
