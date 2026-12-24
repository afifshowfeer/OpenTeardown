/**
 * Task 10, phase 1: the fuzz driver's own findings, played again from their seeds (docs/physics/fuzz.ts `playEpisode`, the
 * real island) to a little past what happened, with the watchdog looking. Each failed before its fix (PERF_PHYSICS_REVAMP
 * section 7, "Phase 1 findings"); the cause beside it.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { playEpisode, type Mode } from '../docs/physics/fuzz.ts'

const EXPORT = fileURLToPath(new URL('../world/export', import.meta.url))
const skip = !existsSync(`${EXPORT}/height.bin`) && 'no world export'

/** Seed, mode, play to (s), where, and what it was. */
const FOUND: [number, Mode, number, string][] = [
  [700521038, 'road', 55, '(40, -77) the side of the ramp taken for ground under the body; a post through the side: 3 nets, 13 falls'],
  [700121015, 'road', 40, '(276, 498) a tipped car on a stump, pushed out past its middle: 4 nets'],
  [700221112, 'land', 5, '(-397, -36) the start set the car down over a boulder: 3 nets'],
  [700721021, 'land', 17, '(-244, -381) one bench into the next, sent out through its far side: 2 nets'],
  [701021031, 'land', 14, '(-250, -367) the same benches: 2 nets'],
  [701121074, 'road', 36, '(-506, -322) 2 nets and a launch'],
  [700621079, 'land', 16, '(526, -240) a net and a launch'],
  [701221070, 'land', 16, '(-586, 391) a launch'],
  [700221007, 'land', 9, '(-234, -174) a net'],
  [700421063, 'sight', 13, '(-162, 206) a net'],
  [700621038, 'road', 22, '(-314, -412) a net'],
  [700621050, 'road', 8, '(-456, -403) a net'],
  [700821026, 'road', 21, '(-294, -187) a net'],
  [701021081, 'land', 4, '(503, -454) a net'],
  [701021113, 'sea', 17, '(-302, -254) a net'],
  [701221065, 'road', 21, 'a net'],
  [701121075, 'sight', 6, '(-194, 329) a small boulder slipped between the side points: 3 nets'],
  [701021065, 'land', 6, '(-420, 107) a small boulder between the side points: a net'],
  [701321108, 'land', 15, '(-466, 88) two small boulders between the side points: a net'],
  [700321076, 'sight', 5, '(-180, 141) a net'],
  [701221082, 'land', 5, '(-61, 457) a stump under the car, met by its side from below: a net and a launch'],
  // The 2,000 km fuzz of 2026-12-24 (docs/physics/fuzz/2026-12-24).
  [1101233419, 'road', 36, '(-413, -51) a car on its side against a boulder, nothing above the hull to meet it: 48 nets'],
  [1100033717, 'land', 40, '(84, 266) the tail of a car whose rear half came down over a boulder, sent out through it: a net'],
  [1100433457, 'land', 25, '(208, 277) the same, among the big boulders: a net'],
  [1100933346, 'land', 12, '(206, 279) the same: a net'],
  [1100633067, 'land', 74, '(8, 273) the same: a net'],
  [1100633517, 'road', 12, '(-471, -35) the same: a net'],
  [1100933828, 'land', 11, '(281, 326) the same, a trunk: a net'],
  [1100133840, 'land', 95, '(439, 111) the same, a trunk: 2 nets'],
  [1101233824, 'land', 16, '(-476, 422) the same, the nose: a net'],
  [1100533370, 'land', 18, "(-331, 18) a corner 4 cm into a small boulder, the spinning car's centre swung past it: 2 nets"],
  [1100833567, 'road', 38, "(-31, -40) a corner come off the end of the yard wall, claimed by the wall's other side: 2 nets"],
  [1101133930, 'road', 29, "(-579, 380) off the sea cliff into the face below at 31 m/s, the wheels' own motion uncounted: a launch"],
  [1101333487, 'sight', 17, "(-467, 483) the bonnet up under the lighthouse's top, whose solid floated 3.5 m over the slope: 3 nets"],
  // The 500 km fuzz of 2026-12-24, after those fixes (docs/physics/fuzz/2026-12-24-seed12).
  [1200836104, 'land', 6, "(29, -42) a 1 m post under the car's middle, which nothing under the floor met, 0.77 m up into the body: a net"],
  // The 500 km fuzz after that (docs/physics/fuzz/2026-12-24-seed13).
  [1301139288, 'sight', 4, "(-437, 306) nose first down the north-west cliffs, a tyre's push tipped along the face by 'level in between': a launch"],
  [1301139040, 'road', 21, "(-529, 484) spun to 21 rad/s by a nose strike off the cliffs, the turning's coupling making energy in the air: a launch"],
  // The 500 km fuzz after that (docs/physics/fuzz/2026-12-24-final).
  [1400042205, 'land', 96, "(94, 215) stuck on its floor in fifth at full throttle, the engine on its limiter counted as giving nothing: 2 launches"],
]

for (const [seed, mode, until, what] of FOUND) {
  test(`phase 1: fuzz seed ${seed} (${mode}): ${what}; now none`, { skip }, () => {
    const r = playEpisode(seed, mode, until)
    const bad = r.events.filter((e) => e.kind === 'fall' || e.kind === 'launch' || e.kind === 'nan' || (e.kind === 'reset' && e.what === 'net'))
    assert.equal(r.rescues, 0, `safety net ${r.rescues} times: ${JSON.stringify(bad[0])}`)
    assert.deepEqual(bad.map((e) => `${e.kind} ${e.what} at ${e.at}`), [])
  })
}
