/**
 * The Lights view's truck (bench.ts `lampsOnly`): once nothing on it moves only its lamps are run, and they are lit, moment by
 * moment, as on a truck whose every part is run.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Assist } from '../src/sim/assists.ts'
import { Bench } from '../src/sim/bench.ts'
import { MAIN_R } from '../src/sim/gearbox.ts'
import { LAMP, LAMP_KINDS, newLevels, truckLevels, type LampLevels } from '../src/sim/lamps.ts'
import { lightsView } from '../src/sim/viewStores.ts'

const setup = { assist: Assist.helped, gear: 0, parked: true }
/** No whole number: a frame would end on each whole second then, just where a flash begins. */
const FPS = 59.7

type Act = (b: Bench) => void
/** What the visitor does, and when, s: every lamp's switch, then the pedal, the gear and the key among them. */
const SCRIPT: [number, Act][] = [
  [4, (b) => b.driver.toggleLamp(LAMP.left)],
  [6, (b) => b.driver.toggleLamp(LAMP.right)],
  [8, (b) => b.driver.toggleLamp(LAMP.hazards)],
  [10, (b) => { b.driver.toggleLamp(LAMP.hazards); b.driver.toggleLamp(LAMP.right) }],
  [11, (b) => b.driver.toggleLamp(LAMP.main)],
  [12, (b) => b.driver.toggleLamp(LAMP.roof)],
  [13, (b) => { b.driver.toggleLamp(LAMP.main); b.driver.flash(true) }],
  [13.6, (b) => b.driver.flash(false)],
  [14, (b) => b.driver.toggleLamp(LAMP.beacon)],
  [15, (b) => { b.driver.keys.brake = true }],
  [20, (b) => { b.driver.keys.brake = false }],
  [26, (b) => b.driver.slot(MAIN_R, b.truck)],
  [33, (b) => b.driver.toggleLamp(LAMP.left)],
  [35, (b) => b.driver.slot(0, b.truck)],
  [41, (b) => b.driver.startStop(b.truck.engine.running)],
  [48, (b) => b.driver.setHead(1)],
  [50, (b) => b.driver.setHead(2)],
  [51, (b) => b.driver.startStop(b.truck.engine.running)],
  [60, (b) => b.driver.setHead(3)],
  [61, (b) => b.driver.toggleLamp(LAMP.rearFog)],
]

/** Runs the script for `seconds`; the lamps after each frame. */
function play(b: Bench, script: [number, Act][], seconds: number) {
  const seen: LampLevels[] = []
  let next = 0
  for (let k = 0; k < seconds * FPS; k++) {
    while (next < script.length && script[next][0] <= k / FPS) script[next++][1](b)
    b.step(1 / FPS)
    seen.push(truckLevels(b.truck, true, newLevels()))
  }
  return seen
}

test('the lamps are lit as on a truck that is run whole, through every switch, the pedal, reverse and the key', () => {
  const whole = new Bench(setup), stands = new Bench({ ...setup, lampsOnly: true })
  const want = play(whole, SCRIPT, 66), got = play(stands, SCRIPT, 66)
  // A flash's edge can fall on either side of a frame's end, the two clocks being sums of different numbers of steps: one frame at most.
  let frames = 0
  for (let k = 1; k < got.length - 1; k++) {
    const off = LAMP_KINDS.filter((kind) => got[k][kind] !== want[k][kind])
    if (off.length) frames++
    for (const kind of off) {
      assert.ok(got[k][kind] === want[k - 1][kind] || got[k][kind] === want[k + 1][kind], `${kind} at ${(k / FPS).toFixed(2)} s: ${got[k][kind]}, whole ${want[k][kind]}`)
    }
  }
  assert.ok(frames < 0.003 * got.length, `${frames} of ${got.length} frames`)
  // The script did light what it is about.
  for (const kind of ['turnL', 'turnR', 'main', 'roof', 'beacon', 'brake', 'reverse', 'position', 'rearFog'] as const) {
    assert.ok(want.some((l) => l[kind] > 0) && want.some((l) => l[kind] < 0.1), kind)
  }
  assert.ok(whole.truck.engine.running && stands.truck.engine.running, 'and the engine was started again')
  assert.ok(stands.truck.time < 0.75 * whole.truck.time)
})

test('switching lamps alone runs none of the truck: three seconds of it in a minute, at the start', () => {
  const lamps = SCRIPT.filter(([at]) => at < 15)
  const b = new Bench({ ...setup, lampsOnly: true })
  play(b, lamps, 60)
  assert.ok(b.truck.time > 2.9 && b.truck.time < 3.2, `${b.truck.time.toFixed(2)} s`)
  assert.ok(b.truck.drive.lamps & LAMP.beacon, 'the cab\'s switches follow')
})

test('the Lights view stands its truck like that, the other views run theirs whole', () => {
  const s = () => lightsView.useStore.getState()
  s().open()
  for (let k = 0; k < FPS * 8; k++) lightsView.bench()!.step(1 / FPS)
  assert.ok(lightsView.bench()!.truck.time < 3.2)
  // Guards off starts a new truck, which settles again.
  s().setOption('guards', false)
  lightsView.bench()!.step(1 / FPS)
  assert.ok(lightsView.bench()!.truck.time > 0)
  s().close()
  const b = new Bench(setup)
  for (let k = 0; k < FPS * 8; k++) b.step(1 / FPS)
  assert.ok(Math.abs(b.truck.time - 8) < 0.01)
})
