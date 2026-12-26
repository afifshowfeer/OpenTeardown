import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Effects, PARTICLE, SURFACE, TRACK, TRACKS, type EffectsFrame, type ParticleSink, type TrackSink } from '../src/sim/effects.ts'
import { TYRE } from '../src/sim/tyre.ts'
import { Replay } from '../src/sim/replay.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { readFileSync } from 'node:fs'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const loadGeometry = async () => vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

// What the car throws up and leaves behind (WORLD_REVAMP.md phase 7), from the frame alone.

/** A car driving east along y = 0 at `speed` m/s on `surface`, its wheels turning `spin` m/s faster than the ground. */
function frame(surface: number, speed: number, o: { spin?: number; slipAngle?: number; slip?: number; time?: number } = {}): EffectsFrame {
  const t = o.time ?? 0
  const x = speed * t
  const contact = new Float64Array(12)
  const at = [[1.275, 0.765], [1.275, -0.765], [-1.275, 0.765], [-1.275, -0.765]]
  at.forEach(([ax, ay], i) => contact.set([x + ax, ay, 0], 3 * i))
  const w = (speed + (o.spin ?? 0)) / TYRE.radius
  return {
    time: t, heading: 0, speed, velocity: [speed, 0, 0], wheelSpeed: [w, w, w, w], slip: Array(4).fill(o.slip ?? 0),
    slipAngle: Array(4).fill(o.slipAngle ?? 0), load: [3200, 3200, 2400, 2400], surface: Array(4).fill(surface), contact,
    underbody: [0, 0, 0],
  }
}

/** Counts what is thrown, by kind, and the track pieces laid. */
function sinks() {
  const count = [0, 0, 0, 0, 0]
  const pieces: { wheel: number; length: number; strength: number; kind: number; time: number }[] = []
  let cleared = 0
  const particles: ParticleSink = {
    add: (kind, x, y, z, vx, vy, vz, size, life) => {
      assert.ok([x, y, z, vx, vy, vz, size, life].every(Number.isFinite))
      assert.ok(size > 0 && life > 0)
      count[kind]++
    },
    clear: () => { cleared++ },
  }
  const tracks: TrackSink = {
    lay: (wheel, ax, ay, _az, bx, by, _bz, _width, strength, kind, time) => pieces.push({ wheel, length: Math.hypot(bx - ax, by - ay), strength, kind, time }),
  }
  return { count, pieces, particles, tracks, cleared: () => cleared }
}

/** Drives `seconds` of simulated time in frames of `step` s. */
function drive(e: Effects, s: ReturnType<typeof sinks>, surface: number, speed: number, seconds: number, step = 1 / 60, o: Parameters<typeof frame>[2] = {}) {
  for (let t = 0; t <= seconds + 1e-9; t += step) e.update(frame(surface, speed, { ...o, time: t }), s.particles, s.tracks)
}

test('asphalt at a steady speed: nothing thrown, no tracks', () => {
  const e = new Effects()
  const s = sinks()
  drive(e, s, SURFACE.asphalt, 20, 3)
  assert.deepEqual(s.count, [0, 0, 0, 0, 0])
  assert.equal(s.pieces.length, 0)
  assert.equal(e.out.dust, 0)
})

test('dry dirt at 50 km/h: a cloud of dust and pressed tracks, a piece every metre or so', () => {
  const e = new Effects()
  const s = sinks()
  drive(e, s, SURFACE.dirt, 14, 2)
  const dust = s.count[PARTICLE.dust]
  assert.ok(dust > 80 && dust < 250, `dust ${dust}`)
  assert.equal(s.count[PARTICLE.drop], 0)
  assert.ok(s.pieces.length > 60, `${s.pieces.length} pieces`)
  for (const p of s.pieces) {
    assert.equal(p.kind, TRACK.dirt)
    assert.ok(p.length >= TRACKS.step && p.length < 1.3, `piece ${p.length} m`)
  }
  // Slower, less dust; standing still, none.
  const slow = sinks()
  drive(new Effects(), slow, SURFACE.dirt, 4, 2)
  assert.ok(slow.count[PARTICLE.dust] < dust / 4)
  const still = sinks()
  drive(new Effects(), still, SURFACE.dirt, 0, 2)
  assert.equal(still.count[PARTICLE.dust], 0)
  assert.equal(still.pieces.length, 0)
})

test('the same simulated second throws the same, whatever the frame rate; a paused frame throws nothing', () => {
  const at60 = sinks()
  drive(new Effects(), at60, SURFACE.gravel, 12, 2, 1 / 60)
  const at240 = sinks()
  drive(new Effects(), at240, SURFACE.gravel, 12, 2, 1 / 240)
  const a = at60.count[PARTICLE.dust], b = at240.count[PARTICLE.dust]
  assert.ok(Math.abs(a - b) <= 8, `${a} against ${b}`)
  // Paused: the same time again and again.
  const e = new Effects()
  const s = sinks()
  for (let k = 0; k < 120; k++) e.update(frame(SURFACE.gravel, 12, { time: 5 }), s.particles, s.tracks)
  assert.deepEqual(s.count, [0, 0, 0, 0, 0])
})

test('spinning wheels on gravel throw stones that rattle the arches; rolling gently throws few', () => {
  const e = new Effects()
  const s = sinks()
  let hits = 0
  for (let t = 0; t <= 1; t += 1 / 60) {
    e.update(frame(SURFACE.gravel, 3, { spin: 8, time: t }), s.particles, s.tracks)
    hits += e.out.hits
  }
  assert.ok(s.count[PARTICLE.stone] > 80, `stones ${s.count[PARTICLE.stone]}`)
  assert.ok(hits > 10, `hits ${hits}`)
  const gentle = sinks()
  drive(new Effects(), gentle, SURFACE.gravel, 3, 1)
  assert.ok(gentle.count[PARTICLE.stone] < 10)
})

test('rubber on asphalt only from real slip: locked wheels and a slide, not a firm corner', () => {
  const locked = sinks()
  drive(new Effects(), locked, SURFACE.asphalt, 15, 1, 1 / 60, { spin: -15, slip: -1 })
  assert.ok(locked.pieces.length > 20 && locked.pieces.every((p) => p.kind === TRACK.rubber && p.strength > 0.5))
  const corner = sinks()
  drive(new Effects(), corner, SURFACE.asphalt, 15, 1, 1 / 60, { slipAngle: 0.06 })
  assert.equal(corner.pieces.length, 0)
  const slide = sinks()
  drive(new Effects(), slide, SURFACE.asphalt, 15, 1, 1 / 60, { slipAngle: 0.35 })
  assert.ok(slide.pieces.length > 20)
})

test('mud throws clods; a puddle splashes once on the way in, then sprays while wading', () => {
  const mud = sinks()
  drive(new Effects(), mud, SURFACE.mud, 6, 1, 1 / 60, { spin: 4 })
  assert.ok(mud.count[PARTICLE.clod] > 30)
  assert.equal(mud.count[PARTICLE.dust], 0)
  // Water 6 cm deep for x between 10 and 14 m.
  const e = new Effects({ water: (x) => (x > 10 && x < 14 ? 0.06 : 0) })
  const s = sinks()
  const splashes: number[] = []
  for (let t = 0; t <= 3; t += 1 / 60) {
    e.update(frame(SURFACE.mud, 8, { time: t }), s.particles, s.tracks)
    if (e.out.splash > 0) splashes.push(t)
  }
  // One splash per axle going in.
  assert.ok(splashes.length >= 1 && splashes.length <= 4, `${splashes.length} splashes`)
  assert.ok(s.count[PARTICLE.drop] > 40 && s.count[PARTICLE.spray] > 5)
})

test('time going back (a replay starts) clears the particles in the air and throws again from there', () => {
  const e = new Effects()
  const s = sinks()
  drive(e, s, SURFACE.dirt, 12, 1)
  assert.equal(s.cleared(), 0)
  e.update(frame(SURFACE.dirt, 12, { time: 0.2 }), s.particles, null)
  assert.equal(s.cleared(), 1)
  const before = s.count[PARTICLE.dust]
  for (let t = 0.2; t < 0.7; t += 1 / 60) e.update(frame(SURFACE.dirt, 12, { time: t }), s.particles, null)
  assert.ok(s.count[PARTICLE.dust] > before)
})

test('a quarter of the particles on Light', () => {
  const full = sinks()
  drive(new Effects(), full, SURFACE.dirt, 14, 3)
  const light = sinks()
  drive(new Effects({ share: 0.25 }), light, SURFACE.dirt, 14, 3)
  const k = light.count[PARTICLE.dust] / full.count[PARTICLE.dust]
  assert.ok(k > 0.2 && k < 0.3, `share ${k}`)
})

test('dirt: dust over distance on dirt, mud quickly in mud, none in a replay, and Reset cleans', () => {
  const e = new Effects()
  const s = sinks()
  drive(e, s, SURFACE.dirt, 11, 90, 1 / 30) // about a kilometre
  assert.ok(e.out.dust > 0.4 && e.out.dust < 0.8, `dust ${e.out.dust}`)
  assert.ok(e.out.mud < 0.05)
  const m = new Effects()
  drive(m, sinks(), SURFACE.mud, 6, 10, 1 / 30, { spin: 2 })
  assert.ok(m.out.mud > 0.4, `mud ${m.out.mud}`)
  const kept = m.out.mud
  for (let t = 0; t < 5; t += 1 / 30) m.update(frame(SURFACE.mud, 6, { time: 20 + t }), null, null, false)
  assert.equal(m.out.mud, kept)
  m.clean()
  assert.equal(m.out.mud, 0)
  assert.equal(m.out.dust, 0)
})

test('the frame and the replay carry what the effects need: contact points, surfaces, velocity, the underside', async () => {
  const sim = new TestDrive(await loadGeometry(), flatGround(0, { id: SURFACE.gravel, name: 'gravel', peak: 0.6, slide: 0.5, rolling: 0.03 }), { heading: 0 })
  sim.setSpeed(10)
  sim.update(0.5)
  const f = sim.frame
  assert.ok(Math.abs(f.contact[2]) < 0.02, `contact z ${f.contact[2]}`)
  assert.ok(f.contact[0] > f.contact[6], 'front ahead of rear')
  assert.deepEqual([...f.surface], [SURFACE.gravel, SURFACE.gravel, SURFACE.gravel, SURFACE.gravel])
  const r = new Replay()
  const car = { x: 0, y: 0, z: 0, heading: 0, lift: 0 }
  r.record(f, car)
  sim.update(0.1)
  r.record(sim.frame, car)
  const out = { ...f, contact: new Float64Array(12), surface: new Int32Array(4), velocity: new Float64Array(3), grounded: new Uint8Array(4),
    underbody: new Float64Array(f.underbody.length), position: f.position.slice(), quaternion: f.quaternion.slice(),
    gltfQuaternion: f.gltfQuaternion.slice(), travel: new Float64Array(4), wheelAngle: new Float64Array(4), wheelSteer: new Float64Array(4),
    brakeTemp: new Float64Array(4), wheelSpeed: new Float64Array(4), load: new Float64Array(4), forceAlong: new Float64Array(4),
    forceAcross: new Float64Array(4), slip: new Float64Array(4), slipAngle: new Float64Array(4), steering: { ...f.steering },
    pedals: { ...f.pedals }, pressure: { ...f.pressure }, abs: { ...f.abs }, events: [] }
  assert.ok(r.sample(r.end, out, { ...car }))
  assert.deepEqual([...out.surface], [...sim.frame.surface])
  assert.deepEqual([...out.grounded], [1, 1, 1, 1])
  for (let i = 0; i < 12; i++) assert.ok(Math.abs(out.contact[i] - sim.frame.contact[i]) < 1e-9)
  assert.ok(Math.abs(out.velocity[0] - sim.frame.velocity[0]) < 1e-9)
})
