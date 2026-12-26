import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  BLADE_DIMMED, CIRCUITS, CRANK_SAG, FUSES, Lights, newOutput, packLamps, TAIL_GLOW, TELLTALES, telltales, unpackLamps, type LampOutput,
  type LightInputs,
} from '../src/sim/lights.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { attachGeometry, lampOutput, replayRecording, setGroundLoader, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'

// The car's working lights (docs/CAR_REVAMP.md section 8).

const DEG = Math.PI / 180
const KMH = 1 / 3.6

/** A car standing by day with the engine running, its lamps worked at 60 frames a second. */
function rig(start: Partial<LightInputs> = {}) {
  const lights = new Lights()
  const now: LightInputs = { time: 0, brake: 0, gear: 'N', engine: 'running', steeringWheel: 0, speed: 0, night: false, ...start }
  lights.update(now)
  const run = (seconds: number, each?: (t: number, o: LampOutput) => void, fps = 60) => {
    const n = Math.round(seconds * fps)
    for (let i = 0; i < n; i++) {
      now.time += 1 / fps
      each?.(now.time, lights.update(now))
      if (!each) lights.update(now)
    }
    return lights.out
  }
  const set = (change: Partial<LightInputs>) => {
    Object.assign(now, change)
    return lights.update(now)
  }
  return { lights, now, run, set }
}
const litOf = (o: LampOutput) => CIRCUITS.filter((c) => o[c] > 0)

test('brake lamps: past 2% of the pedal, with the key on or off', () => {
  const { set } = rig({ engine: 'off' })
  assert.deepEqual(litOf(set({ brake: 0.01 })), [])
  assert.deepEqual(litOf(set({ brake: 0.05 })), ['LitBrake', 'LitBrakeHigh'])
  assert.equal(set({ engine: 'running' }).LitBrake, 1)
  assert.equal(set({ brake: 0 }).LitBrake, 0)
})

test('with the tail lamps on the brake lamps glow, then go to full on the pedal; the high brake light only on the pedal', () => {
  const { lights, set } = rig({ engine: 'off' })
  lights.setHead('side')
  let o = set({})
  assert.deepEqual([o.LitTail, o.LitBrake, o.LitBrakeHigh], [1, TAIL_GLOW, 0])
  o = set({ brake: 0.5 })
  assert.deepEqual([o.LitTail, o.LitBrake, o.LitBrakeHigh], [1, 1, 1])
  // At night by Auto too, and out again with the tail lamps.
  lights.setHead('auto')
  o = set({ brake: 0, engine: 'running', night: true })
  assert.deepEqual([o.LitDipped, o.LitBrake, o.LitBrakeHigh], [1, TAIL_GLOW, 0])
  o = set({ night: false })
  assert.deepEqual([o.LitTail, o.LitBrake], [0, 0])
  // Each strength has its own fuse: the glow the side lamps', full light the brake lamps'.
  lights.setHead('side')
  lights.pulled.add('F08')
  o = set({ brake: 1 })
  assert.deepEqual([o.LitBrake, o.LitBrakeHigh], [TAIL_GLOW, 0])
  lights.pulled.clear()
  lights.pulled.add('F06')
  assert.equal(set({ brake: 0 }).LitBrake, 0)
  assert.equal(set({ brake: 1 }).LitBrake, 1)
})

test('the stop signal flashes the brake lamps between full and their glow with the tail lamps on', () => {
  const r = rig({ speed: 60 * KMH, night: true })
  const seen = new Set<string>()
  r.set({ brake: 1 })
  r.run(1.5, (t, o) => {
    r.now.speed = Math.max(0, 60 * KMH - 8 * t)
    seen.add(`${o.LitBrake} ${o.LitBrakeHigh}`)
  })
  assert.ok(r.lights.stopSignal || r.lights.autoHazards)
  assert.deepEqual([...seen].sort(), [`${TAIL_GLOW} 0`, '1 1'])
})

test('reversing lamps: only in reverse with the key on', () => {
  const { set } = rig()
  for (const gear of ['N', 1, 2, 3, 4, 5] as const) assert.equal(set({ gear }).LitReverse, 0)
  assert.equal(set({ gear: 'R' }).LitReverse, 1)
  assert.equal(set({ engine: 'cranking' }).LitReverse, 1)
  assert.equal(set({ engine: 'off' }).LitReverse, 0)
})

test('daytime blades: full with the engine running, dimmed with the side lamps, out while cranking, amber on one side only', () => {
  const { lights, set, run } = rig({ engine: 'off' })
  assert.equal(lights.out.LitBladeL, 0)
  assert.equal(set({ engine: 'cranking' }).LitBladeL, 0)
  const o = set({ engine: 'running' })
  assert.deepEqual([o.LitBladeL, o.LitBladeR, o.LitTail], [1, 1, 0])
  lights.setHead('side')
  set({})
  assert.deepEqual([o.LitBladeL, o.LitBladeR, o.LitTail, o.LitPlate, o.LitDipped], [BLADE_DIMMED, BLADE_DIMMED, 1, 1, 0])
  lights.setHead('auto')
  lights.indicate('left')
  // From the first flash to the last the left blade is amber or out, never white; the right one stays white.
  const left = new Set<string>()
  run(3, (_, out) => {
    left.add(out.amberL ? `amber ${out.LitBladeL}` : `white ${out.LitBladeL}`)
    assert.ok(out.LitBladeR === 1 && !out.amberR && out.LitTurnR === 0)
    assert.equal(out.LitTurnL, out.amberL ? 1 : 0)
  })
  assert.deepEqual([...left].sort(), ['amber 1', 'white 0'])
  // Switched off while lit: white again half a second after the flash.
  while (!lights.out.amberL) run(1 / 60)
  lights.indicate('left')
  let dark = 0
  run(1, (_, out) => { if (out.LitBladeL === 0) dark += 1 / 60 })
  assert.ok(Math.abs(dark - 0.5) < 0.04, `dark for ${dark.toFixed(2)} s`)
  assert.equal(lights.out.LitBladeL, 1)
})

test('headlamps: the switch, Auto at night, the key, and the battery sagging while cranking', () => {
  const { lights, set } = rig()
  assert.equal(lights.out.LitDipped, 0)
  const o = set({ night: true })
  assert.deepEqual([o.LitDipped, o.LitTail, o.LitBladeL], [1, 1, BLADE_DIMMED])
  set({ night: false })
  lights.setHead('dipped')
  assert.equal(set({}).LitDipped, 1)
  assert.equal(set({ engine: 'cranking' }).LitDipped, CRANK_SAG)
  // With the key off the headlamps go out and the side lamps stay.
  set({ engine: 'off' })
  assert.deepEqual([o.LitDipped, o.LitTail, o.LitPlate, o.LitBladeL], [0, 1, 1, BLADE_DIMMED])
})

test('main beam needs dipped, the flash does not; the fog lamp needs dipped and stays off afterwards', () => {
  const { lights, set } = rig()
  assert.equal(lights.setMain(true), false)
  assert.equal(lights.setFog(true), false)
  assert.equal(set({}).LitMain, 0)
  lights.switches.flash = true
  const o = set({})
  // A flash is a warning: neither the side lamps nor the daytime blades change with it.
  assert.deepEqual([o.LitMain, o.LitDipped, o.LitTail, o.LitBladeL], [1, 0, 0, 1])
  lights.switches.flash = false
  lights.setHead('dipped')
  set({})
  assert.ok(lights.setMain(true) && lights.setFog(true))
  set({})
  assert.deepEqual([o.LitMain, o.LitDipped, o.LitFog], [1, 1, 1])
  lights.setHead('off')
  assert.deepEqual(litOf(set({})), ['LitBladeL', 'LitBladeR'])
  lights.setHead('dipped')
  set({})
  assert.deepEqual([o.LitDipped, o.LitMain, o.LitFog], [1, 0, 0])
})

test('indicators: 90 flashes a minute from lit, at any frame rate and in slow motion; the clock is the simulation\'s', () => {
  for (const [fps, scale] of [[144, 1], [60, 1], [24, 1], [60, 0.25], [60, 0.1]]) {
    const { lights, now, run } = rig()
    lights.indicate('right')
    lights.update(now)
    assert.equal(lights.out.LitTurnR, 1, 'starts lit')
    let flashes = 1
    let on = 0
    let was = 1
    const per = fps / scale
    run(60, (_, o) => {
      if (o.LitTurnR && !was) flashes++
      was = o.LitTurnR
      on += o.LitTurnR / per
    }, per)
    // The next flash begins just as the minute ends.
    assert.ok(flashes === 90 || flashes === 91, `${flashes} flashes a minute at ${fps} frames, ${scale} speed`)
    assert.ok(Math.abs(on - 30) < 1.6, `lit ${on.toFixed(1)} s of 60`)
  }
  // Paused: nothing moves.
  const { lights, now } = rig()
  lights.indicate('left')
  for (let i = 0; i < 500; i++) assert.equal(lights.update(now).LitTurnL, 1)
})

test('indicators cancel themselves after a turn that way, both ways; they need the key', () => {
  for (const [side, sign] of [['left', 1], ['right', -1]] as const) {
    const { lights, set } = rig()
    const on = () => lights.switches.indicator
    lights.indicate(side)
    // A nudge, or a turn the other way, does not cancel.
    for (const wheel of [80, 0, -200, 0]) set({ steeringWheel: sign * wheel * DEG })
    assert.equal(on(), side)
    set({ steeringWheel: sign * 120 * DEG })
    set({ steeringWheel: sign * 30 * DEG })
    assert.equal(on(), side, 'not yet straight')
    set({ steeringWheel: sign * 15 * DEG })
    assert.equal(on(), null)
  }
  const { lights, set } = rig({ engine: 'off' })
  lights.indicate('left')
  assert.equal(set({}).LitTurnL, 0)
  assert.equal(set({ engine: 'running' }).LitTurnL, 1)
})

test('hazards beat an indicator, flash both sides in step, and work with the key off', () => {
  const { lights, set, run } = rig()
  lights.indicate('left')
  run(0.4)
  lights.toggleHazards()
  const o = set({})
  assert.deepEqual([o.LitTurnL, o.LitTurnR, o.amberL, o.amberR], [1, 1, true, true])
  let seen = 0
  run(2, (_, out) => {
    assert.equal(out.LitTurnL, out.LitTurnR)
    seen += out.LitTurnL
  })
  assert.ok(seen > 50 && seen < 70)
  set({ engine: 'off' })
  assert.ok(litOf(run(0.7)).length >= 0)
  let off = 0
  run(1, (_, out) => (off += out.LitTurnR))
  assert.ok(off > 20, 'still flashing with the key off')
  set({ engine: 'running' })
  lights.toggleHazards()
  set({})
  assert.deepEqual([o.LitTurnL, o.LitTurnR], [1, 0], 'back to the left indicator')
})

/** Brakes at `decel` m/s² from `kmh` to a stop; returns the brake lamps' flashes a second and the lights. */
function stop(kmh: number, decel: number, fps = 60) {
  const r = rig({ speed: kmh * KMH })
  r.run(0.5)
  r.set({ brake: 0.9 })
  let edges = 0
  let was = 1
  let signal = 0
  const step = 1 / fps
  while (r.now.speed > 0) {
    r.now.speed = Math.max(0, r.now.speed - decel * step)
    r.run(step, undefined, fps)
    const on = r.lights.out.LitBrake
    if (r.lights.stopSignal) signal += step
    if (on && !was) edges++
    was = on
  }
  r.run(step, undefined, fps)
  return { ...r, hz: edges / Math.max(signal, 1e-9), signal, edges }
}

test('emergency stop signal: from 60 km/h and not from 40, 4 flashes a second, then hazards until the car moves off', () => {
  for (const fps of [30, 60, 144]) {
    const hard = stop(60, 8, fps)
    assert.ok(hard.signal > 1.5, `flashed ${hard.signal.toFixed(2)} s at ${fps} fps`)
    assert.ok(hard.hz > 3 && hard.hz < 5, `${hard.hz.toFixed(1)} Hz`)
    assert.ok(hard.lights.autoHazards && hard.lights.out.amberL && hard.lights.out.amberR)
    assert.equal(hard.lights.out.LitBrake, 1, 'steady again at rest')
    hard.run(5)
    assert.ok(hard.lights.autoHazards, 'and they stay')
    hard.set({ brake: 0, speed: 3 })
    hard.run(1)
    assert.equal(hard.lights.autoHazards, false)
    assert.equal(hard.lights.out.LitTurnL, 0)
  }
  const slow = stop(40, 8)
  assert.ok(slow.signal === 0 && slow.edges === 0 && !slow.lights.autoHazards)
  const gentle = stop(90, 4)
  assert.ok(gentle.signal === 0 && !gentle.lights.autoHazards, 'ordinary braking only lights them')
  // The button puts them out at once, and a car put down elsewhere is not a car that braked.
  const again = stop(60, 8)
  again.lights.toggleHazards()
  again.set({})
  assert.ok(!again.lights.hazards && again.lights.out.LitTurnL === 0)
  const jump = rig({ speed: 30, brake: 0.5 })
  jump.run(1)
  jump.lights.moved()
  jump.set({ speed: 0 })
  jump.run(1)
  assert.ok(!jump.lights.autoHazards)
})

test('faults: a pulled fuse puts out its lamps and no others; a failed lamp doubles that side\'s rate', () => {
  const { lights, set, run } = rig({ brake: 1, gear: 'R' })
  lights.setHead('dipped')
  set({})
  lights.setMain(true)
  lights.setFog(true)
  lights.toggleHazards()
  lights.switches.cabin = true
  const all = litOf(set({}))
  assert.deepEqual(all, [...CIRCUITS], 'everything at once')
  for (const [id, f] of Object.entries(FUSES)) {
    lights.pulled.add(id as keyof typeof FUSES)
    const gone = all.filter((c) => !litOf(set({})).includes(c))
    // The amber of the blades hangs on the indicators' fuse, their white on the side lamps'.
    // The brake lamps still glow from the side lamps' fuse.
    const want = id === 'F07' ? ['LitBladeL', 'LitBladeR', ...f.circuits] : id === 'F08' ? ['LitBrakeHigh'] : f.circuits.filter((c) => !/Blade/.test(c))
    assert.deepEqual(gone, want, id)
    if (id === 'F08') assert.equal(lights.out.LitBrake, TAIL_GLOW)
    lights.pulled.clear()
  }
  lights.toggleHazards()
  lights.indicate('left')
  lights.failed = 'left'
  let flashes = 0
  let was = 0
  run(10, (_, o) => {
    if (o.LitTurnL && !was) flashes++
    was = o.LitTurnL
  })
  assert.ok(flashes >= 29 && flashes <= 31, `${flashes} in 10 s`)
})

test('a replay\'s number gives every lamp back', () => {
  const { lights, set } = rig()
  const back = newOutput()
  const same = () => assert.deepEqual(unpackLamps(packLamps(set({})), back), lights.out)
  same()
  lights.indicate('right')
  same()
  lights.setHead('side')
  same()
  set({ engine: 'cranking', brake: 1 })
  lights.setHead('dipped')
  set({})
  lights.setMain(true)
  same()
  set({ engine: 'off', gear: 'R' })
  same()
  // The brake lamps' glow, full, and the glow from a stop signal's dark half.
  set({ brake: 0 })
  assert.equal(lights.out.LitBrake, TAIL_GLOW)
  same()
  lights.setHead('off')
  set({ brake: 1 })
  same()
})

// The lamps in the model.
const buffer = readFileSync(new URL('../model.glb', import.meta.url))
interface Gltf {
  nodes: { name: string; mesh?: number; extras?: Record<string, unknown> }[]
  meshes: { primitives: { material: number }[] }[]
  materials: { name: string; emissiveFactor?: number[] }[]
}
const gltf: Gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))

test('telltales: the arrows flash with their lamps, the beams and fog show their circuit, the handbrake\'s needs the key', () => {
  const { lights, set, run } = rig({ night: true })
  set({})
  lights.setHead('dipped')
  lights.indicate('left')
  const seen = { on: 0, off: 0 }
  run(2, (_, o) => {
    const t = telltales(o, 0, true)
    assert.equal(t.TurnL, o.LitTurnL > 0 ? 1 : 0)
    assert.equal(t.TurnR, 0)
    seen[t.TurnL ? 'on' : 'off']++
  })
  assert.ok(seen.on > 30 && seen.off > 30, 'the left arrow flashes')
  let t = telltales(lights.out, 0, true)
  assert.deepEqual([t.Dipped, t.Main, t.Fog, t.Handbrake], [1, 0, 0, 0])
  lights.setMain(true)
  lights.setFog(true)
  t = telltales(set({}), 0.5, true)
  assert.deepEqual([t.Dipped, t.Main, t.Fog, t.Handbrake], [1, 1, 1, 1])
  assert.equal(telltales(lights.out, 0.5, false).Handbrake, 0, 'no warning with the key off')
  assert.equal(telltales(lights.out, 0.02, true).Handbrake, 0, 'nor with the lever barely touched')
})

test('cabin: the stalk follows the indicator switch, the hazard button only the hand, not hazards that came by themselves', () => {
  const { lights, set } = rig()
  assert.deepEqual(lights.cabin(0), { indicator: null, hazards: false, telltales: telltales(lights.out, 0, true) })
  lights.indicate('right')
  set({})
  assert.equal(lights.cabin(0).indicator, 'right')
  lights.toggleHazards()
  assert.equal(lights.cabin(0).hazards, true)
  lights.toggleHazards()
  lights.autoHazards = true
  assert.equal(lights.cabin(0).hazards, false)
})

test('model: every circuit has its lamps, in the panels that should have them and nowhere else', () => {
  const where: Record<string, string[]> = {}
  for (const n of gltf.nodes) {
    if (n.mesh === undefined) continue
    for (const p of gltf.meshes[n.mesh].primitives) {
      const name = gltf.materials[p.material]?.name ?? ''
      if (name.startsWith('Lit')) (where[name] ??= []).push(n.name)
    }
  }
  for (const list of Object.values(where)) list.sort()
  assert.deepEqual(where, {
    LitBladeL: ['Headlight_L'],
    LitBladeR: ['Headlight_R'],
    LitTurnL: ['Mirror_L', 'TailLight_L'],
    LitTurnR: ['Mirror_R', 'TailLight_R'],
    LitDipped: ['Headlight_L', 'Headlight_R'],
    LitMain: ['Headlight_L', 'Headlight_R'],
    LitTail: ['Panel_Tailgate_Skin', 'TailLight_L', 'TailLight_R'],
    LitBrake: ['TailLight_L', 'TailLight_R'],
    LitBrakeHigh: ['Panel_Tailgate_Skin'],
    LitReverse: ['Panel_Tailgate_Skin'],
    LitFog: ['Panel_RearBumper_Skin'],
    LitPlate: ['Panel_Tailgate_Skin'],
    LitCabin: ['Int_BootTrim', 'Int_Headliner'],
  })
  assert.deepEqual(Object.keys(where).sort(), [...CIRCUITS].sort())
  // Only the blades and the tail guides glow in the model itself; the code lights the rest.
  const glowing = gltf.materials.filter((m) => m.name.startsWith('Lit') && m.emissiveFactor?.some((x) => x > 0)).map((m) => m.name).sort()
  assert.deepEqual(glowing, ['LitBladeL', 'LitBladeR', 'LitTail'])
})

test('model: the telltales share one material with texture coordinates, in the instruments only; the stalk and the hazard button carry their motion', () => {
  const where: Record<string, string[]> = {}
  for (const n of gltf.nodes) {
    if (n.mesh === undefined) continue
    for (const p of gltf.meshes[n.mesh].primitives) {
      const name = gltf.materials[p.material]?.name ?? ''
      if (name.startsWith('Telltale')) {
        (where[name] ??= []).push(n.name)
        // Which symbol a face is, is its texture coordinate (telltaleShader.ts).
        assert.ok((p as { attributes?: Record<string, number> }).attributes?.TEXCOORD_0 !== undefined, `${n.name} has no texture coordinates`)
      }
    }
  }
  assert.deepEqual(where, { Telltale: ['Int_Cluster'] })
  assert.equal(TELLTALES.length, 6)
  const stalk = gltf.nodes.find((n) => n.name === 'Int_IndicatorStalk')?.extras
  assert.equal(stalk?.cabinMotion, 'indicator')
  assert.ok(Math.abs((stalk?.maxAngle as number) - 6 * DEG) < 1e-6)
  const button = gltf.nodes.find((n) => n.name === 'Int_HazardButton')?.extras
  assert.equal(button?.cabinMotion, 'press')
  assert.ok(Math.abs((button?.travel as number) - 0.002) < 1e-9)
})

/** One scripted drive through the store: away in first and second, a bend, a hard stop. `work` uses the lights. */
async function drive(work: boolean) {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(vehicleGeometry((name) => gltf.nodes.find((n) => n.name === name)?.extras))
  const s = () => useTestDrive.getState()
  // Nothing of an earlier drive is still held down.
  s().close()
  s().open()
  const sim = (await whenReady())!
  const seen = new Map<number, number>()
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      tick(1 / 60)
      seen.set(sim.frame.time, packLamps(lampOutput()))
    }
  }
  s().ignition()
  run(1.5)
  if (work) {
    s().setHeadlamps('dipped')
    run(1 / 60)
    s().setMainBeam(true)
    s().setFogLamp(true)
    s().indicate('left')
  } else run(1 / 60)
  s().hold('clutch', true)
  run(0.4)
  s().selectGear(1)
  s().setPointer('throttle', 0.7)
  s().hold('clutch', false)
  run(4)
  if (work) s().flashMain(true)
  s().hold('left', true)
  run(1.5)
  s().hold('left', false)
  if (work) s().flashMain(false)
  run(1)
  s().setPointer('throttle', 0)
  if (work) s().toggleHazards()
  s().setPointer('brake', 1)
  run(3)
  return { sim, seen, s }
}

test('the same drive with the lights worked and without ends in exactly the same place; a replay shows what was recorded', async () => {
  const dark = await drive(false)
  const end = (r: typeof dark) => [...r.sim.frame.position, ...r.sim.frame.quaternion, ...r.sim.frame.travel, ...r.sim.frame.wheelAngle, r.sim.frame.rpm, r.sim.frame.coolant, r.sim.frame.fuelUsed]
  const without = end(dark)
  assert.ok(Math.hypot(without[0], without[1] + 60) > 10, 'it did drive')
  const worked = await drive(true)
  assert.deepEqual(end(worked), without)

  const { s, seen } = worked
  const rec = replayRecording()
  s().startReplay()
  const lamps = new Set<number>()
  for (const [time, bits] of seen) {
    if (time < rec.start || time > rec.end) continue
    s().scrubReplay(time)
    tick(0)
    assert.equal(packLamps(lampOutput()), bits, `at ${time.toFixed(3)} s`)
    lamps.add(bits)
  }
  assert.ok(lamps.size >= 5, `${lamps.size} different states replayed`)
  s().stopReplay()
  assert.equal(packLamps(lampOutput()), [...seen.values()].pop())
  // And the panel's copy follows it.
  tick(1 / 60)
  assert.equal(s().lights.bits, packLamps(lampOutput()))
})

test('handbrake: lights no lamp outside', async () => {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(vehicleGeometry((name) => gltf.nodes.find((n) => n.name === name)?.extras))
  const s = () => useTestDrive.getState()
  s().open()
  const sim = (await whenReady())!
  tick(1 / 60)
  s().hold('handbrake', true)
  for (let i = 0; i < 60; i++) tick(1 / 60)
  assert.ok(sim.frame.pedals.handbrake > 0.9)
  assert.deepEqual(litOf(lampOutput()), [])
})
