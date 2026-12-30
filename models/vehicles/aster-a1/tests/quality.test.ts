/**
 * Auto that fits each device (perf revamp phase 7b): the ladder and the governor's rules (src/scene/quality.ts) on made-up
 * frame times, no browser.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GRAPHICS, type Learned } from '../src/scene/graphics.ts'
import { currentRung, describe, Governor, LongFrames, RUNGS, rungIndex, rungOf, type FrameIn } from '../src/scene/quality.ts'

const AIM = 1000 / 60
/** `seconds` of frames from `frame(rung)`; the rungs it changed to, with when. */
function run(g: Governor, seconds: number, frame: (rung: number) => Partial<FrameIn>) {
  const changes: { at: number; to: number }[] = []
  let t = 0
  while (t < seconds) {
    const f = { ms: AIM, cpuMs: 4, aim: AIM, sharpAtTop: true, struggling: false, ...frame(g.rung) }
    t += f.ms / 1000
    const r = g.frame(f)
    if (r !== null) changes.push({ at: t, to: r })
  }
  return changes
}

test('quality: the ladder runs from a floor below Light to Full, each setting no lower than the rung below', () => {
  assert.equal(RUNGS[0].name, 'floor')
  assert.equal(RUNGS[rungOf('light')].shadowMap, GRAPHICS.light.shadowMap)
  assert.deepEqual({ ...RUNGS[rungOf('medium')], name: undefined }, { ...GRAPHICS.medium, name: undefined })
  assert.deepEqual({ ...RUNGS.at(-1)!, name: undefined }, { ...GRAPHICS.full, name: undefined }, 'Full unchanged')
  const blades = (i: number) => RUNGS[i].grass.squares.reduce((n, [c]) => n + c * RUNGS[i].grass.blades, 0)
  for (let i = 1; i < RUNGS.length; i++) {
    const a = RUNGS[i - 1], b = RUNGS[i]
    for (const k of ['shadowMap', 'shadowSize', 'near', 'mid', 'far', 'plants', 'details'] as const) assert.ok(b[k] >= a[k], `${b.name} ${k}`)
    assert.ok(b.maxDpr >= a.maxDpr && blades(i) >= blades(i - 1), b.name)
  }
})

test('quality: a device with room to spare climbs one rung at a time to the top, never two changes within a second', () => {
  const g = new Governor(rungOf('light'))
  const changes = run(g, 120, () => ({ ms: AIM, cpuMs: 4 }))
  assert.equal(g.rung, RUNGS.length - 1)
  assert.deepEqual(changes.map((c) => c.to), [2, 3, 4, 5])
  assert.ok(changes[0].at < 3.5, `the start-up test climbs within ${changes[0].at.toFixed(1)} s`)
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i].at - changes[i - 1].at >= 1)
  assert.equal(g.reason, 'the top rung holds')
})

test('quality: a rung that makes frames late is undone and not tried again for a while, then later tried with a longer wait', () => {
  const g = new Governor(rungOf('light'))
  // The chip holds 60 up to 'light, shadows'; the rung above takes 22 ms a frame.
  const cost = (rung: number) => ({ ms: rung >= 3 ? 22 : AIM, cpuMs: 4, sharpAtTop: rung < 3 })
  const changes = run(g, 60, cost)
  assert.equal(g.rung, 2)
  const ups = changes.filter((c) => c.to === 3)
  assert.ok(ups.length >= 1 && ups.length <= 3, `tried ${ups.length} times in a minute`)
  for (let i = 1; i < ups.length; i++) assert.ok(ups[i].at - ups[i - 1].at > 8, 'waits longer each time')
  assert.match(g.reason, /too much for the graphics chip|holds/)
  // Never back and forth faster than once a second.
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i].at - changes[i - 1].at >= 1)
})

test('quality: late frames with no sharpness left step down gently, to the floor and no further', () => {
  const g = new Governor(rungOf('medium'))
  const changes = run(g, 60, () => ({ ms: 22, cpuMs: 18, sharpAtTop: false, struggling: true }))
  assert.equal(g.rung, 0)
  assert.equal(changes.length, rungOf('medium'))
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i].at - changes[i - 1].at >= 5.9, 'one step per 6 s of late frames')
  assert.match(g.reason, /processor limits/)
})

test('quality: a start far too high is left at once, not a rung every six seconds', () => {
  const g = new Governor(rungOf('full'))
  const changes = run(g, 8, () => ({ ms: 80, cpuMs: 4, sharpAtTop: false, struggling: true }))
  assert.equal(g.rung, 0)
  assert.ok(changes.at(-1)!.at < 6, `on the floor after ${changes.at(-1)!.at.toFixed(1)} s`)
})

test('quality: frames that all take over a quarter of a second count; a single one, or a hidden tab, does not', () => {
  const l = new LongFrames()
  assert.deepEqual([400, 16, 400, 400, 400, 400, 16, 60_000].map((ms) => l.take(ms)), [400, 16, 400, 400, 250, 250, 16, 60_000])
})

test('quality: a processor-bound device does not climb (more to draw would not help)', () => {
  const g = new Governor(rungOf('light'))
  run(g, 30, () => ({ ms: AIM, cpuMs: 14 }))
  assert.equal(g.rung, rungOf('light'))
})

test('quality: a chosen level is its own rung; Auto starts where this chip was last, else where the device says', () => {
  assert.equal(currentRung('medium', null, 'X').name, 'medium')
  const learned: Learned = { chip: 'Adreno 740', level: 'light', rung: 'light, shadows, trees', on: 1000 }
  assert.equal(currentRung('auto', learned, 'Adreno 740', 2000).name, 'light, shadows, trees')
  assert.notEqual(rungIndex(currentRung('auto', learned, 'Mali-G57', 2000).name), rungIndex('light, shadows, trees'))
  const line = describe(RUNGS[2], 60, 'the top rung holds')
  assert.match(line, /^Auto: light, shadows, 60 a second; .*shadows 1536, grass/)
})
