/**
 * The six moments of the listening test (TRUCK_REVAMP.md 4.8), driven in the simulation and written down 60 times a second:
 * everything the truck's sound is made from. `node --experimental-strip-types docs/sound/record.ts <out.json>`.
 */

import { writeFileSync } from 'node:fs'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { ENGINE_RUNNING } from '../../src/sim/engine.ts'
import { Assist } from '../../src/sim/assists.ts'
import { BODY_STEP } from '../../src/sim/contracts.ts'
import { Driver, gearName, stepsFor } from '../../src/sim/driveHand.ts'
import { Truck } from '../../src/sim/truck.ts'
import { SOUND_KEYS, SoundEvents } from '../../src/sim/truckSound.ts'
import { DOWNHILL, slopeGround } from '../../tests/bench/lib/truckGround.ts'
import type { Track } from './track.ts'

const RATE = 60
type Act = [number, (d: Driver, t: Truck) => void]
type Start = Parameters<Truck['reset']>[4]

function moment(id: string, name: string, what: string, seconds: number, start: Start, acts: Act[], opts: { heading?: number; skip?: number; slope?: number; ballast?: 0 | 1 | 2; until?: (t: Truck) => boolean } = {}): Track {
  const ground = opts.slope ? slopeGround(opts.slope) : flatGround(0)
  const t = new Truck({ ballast: opts.ballast ?? 0 })
  t.reset(ground, 0, 0, opts.heading ?? 1.57, start)
  const d = new Driver(start!.assist ?? Assist.ultra)
  d.takeFrom(t)
  const events = new SoundEvents()
  events.reset(t)
  const carry = { t: 0 }
  const track: Track = { id, name, what, rate: RATE, rpm: [], combustion: [], boost: [], throttle: [], brakeTorque: [], stalk: [], speed: [], input: [], gear: [], load: [], events: [] }
  const skip = Math.round((opts.skip ?? 0) * RATE), frames = Math.round(seconds * RATE)
  let next = 0
  for (let f = -skip; f < frames; f++) {
    while (next < acts.length && acts[next][0] <= f / RATE) acts[next++][1](d, t)
    const n = stepsFor(1 / RATE, carry)
    d.write(n * BODY_STEP, t, t.controls)
    for (let k = 0; k < n; k++) {
      t.step(ground)
      events.take(t)
    }
    if (f < 0) {
      events.clear()
      continue
    }
    const r = (v: number, p = 100) => Math.round(v * p) / p
    track.rpm.push(r(t.rpm, 10))
    track.combustion.push(r(t.engine.mode === ENGINE_RUNNING ? t.engine.combustion : 0, 1))
    track.boost.push(r(t.engine.turbo.boost, 1000))
    track.throttle.push(r(t.drive.throttle))
    track.brakeTorque.push(r(t.engine.brakeTorque, 1))
    track.stalk.push(t.brakes.stalk)
    track.speed.push(r(t.speed))
    track.input.push(r(t.gearbox.input, 10))
    track.gear.push(gearName(t.gearbox.gear))
    track.load.push(Math.round(t.chassis.load.reduce((a, b) => a + b, 0) / 8))
    const now: Record<string, number> = {}
    for (const k of SOUND_KEYS) if (events[k] > 0) now[k] = r(events[k], 1000)
    if (Object.keys(now).length) track.events.push([f, now])
    events.clear()
    if (opts.until?.(t)) break
  }
  return track
}

const key = (k: 'throttle' | 'clutch' | 'brake', on: boolean) => (d: Driver) => { d.keys[k] = on }
const pedal = (v: number) => (d: Driver) => { d.touch.throttle = v }

const tracks = [
  moment('idle', 'Idle', 'Standing, 600 rpm, then the dryer spits', 7, { gear: 0, running: true, parked: true, assist: Assist.ultra }, []),
  moment('blip', 'A blip', 'Two taps of the accelerator in neutral', 7, { gear: 0, running: true, parked: true, assist: Assist.ultra },
    [[1, key('throttle', true)], [1.45, key('throttle', false)], [3.8, key('throttle', true)], [4.6, key('throttle', false)]]),
  moment('away', 'Pulling away in 1L', 'Spring brakes off, then 1L and away, half loaded', 9, { gear: 0, running: true, parked: true, assist: Assist.helped },
    [[0.5, (d) => d.togglePark()], [1.4, (d, t) => d.slot(2, t)], [2.6, pedal(0.6)], [6.2, pedal(0)]], { skip: 0.5, ballast: 1 }),
  moment('pull', 'Full load', 'Accelerator down in 6H from 1,000 to 1,800 rpm, 30 t', 14, { gear: 14, kmh: 27.5, running: true, parked: false, assist: Assist.ultra },
    [[0, key('throttle', true)]], { ballast: 2, until: (t) => t.rpm > 1850 }),
  moment('shift', 'An upshift', '4H, up through the range change into 5L', 7, { gear: 10, kmh: 22, running: true, parked: false, assist: Assist.helped },
    [[0, key('throttle', true)], [1.7, (d, t) => d.shift(1, t)], [5.6, key('throttle', false)]], { ballast: 1 }),
  moment('brake', 'Engine brake downhill', 'Off the accelerator on an 8 % hill, the stalk to 1, then to 2', 9, { gear: 13, kmh: 47, running: true, parked: false, assist: Assist.ultra },
    [[1.2, (d) => d.stalk(1)], [1.5, (d) => d.stalk(1)], [4.5, (d) => d.stalk(1)]], { slope: 0.08, heading: DOWNHILL, ballast: 1 }),
]
// The compressor would take a minute to reach the governor's cut-out: the dryer's purge at idle is put in by hand.
tracks[0].events.push([4.6 * RATE, { purge: 1 }])
for (const t of tracks) {
  const n = t.rpm.length, at = (i: number) => `${t.gear[i]} ${Math.round(t.rpm[i])} rpm ${(t.speed[i] * 3.6).toFixed(0)} km/h ${t.combustion[i]} N·m boost ${t.boost[i].toFixed(1)}`
  console.log(`${t.id.padEnd(6)} ${(n / RATE).toFixed(1)} s | ${at(0)} | ${at(n >> 1)} | ${at(n - 1)} | ${t.events.map(([f, e]) => `${(f / RATE).toFixed(1)}:${Object.keys(e).join('+')}`).join(' ').slice(0, 230)}`)
}
writeFileSync(process.argv[2] ?? 'docs/sound/tracks.json', JSON.stringify(tracks))
