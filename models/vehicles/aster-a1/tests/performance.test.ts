import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { BoxGeometry, Euler, Frustum, Matrix4, MeshStandardMaterial, PerspectiveCamera, Sphere, Vector3 } from 'three'
import { fileURLToPath } from 'node:url'
import {
  AIM, autoLevel, autoStart, chipOf, CPU_SHARE, DynamicResolution, GRAPHICS, KEEP, levelBelow, LEVELS, Lowering, plainName, ScreenRate, sharpness, softLeaves, withLearned,
} from '../src/scene/graphics.ts'
import { rungIndex } from '../src/scene/quality.ts'
import { farBatches } from '../src/scene/worldFar.ts'
import {
  bayer4, DRAW_ORDER, drawDistances, FADE, farWeight, inShadowBox, inView, keptFraction, nearestFirst, nearWeight, shadowBox, shadowInView, TURN, viewOf,
} from '../src/scene/worldScatter.ts'
import { impostorViews } from '../src/scene/worldImpostor.ts'
import { evalSegment, segmentBoxes } from '@openteardown/drive/world/terrainRoads.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// Phone performance (2026-12-16): the graphics levels, dynamic resolution, the scatter's near/far cross-fade and
// thinning, and the road segments' boxes the ground queries turn points away with.

test('graphics: phones and tablets get the light level, a desktop the full one', () => {
  assert.equal(autoLevel({ touch: true, cores: 8, memoryGb: 8 }), 'light')
  assert.equal(autoLevel({ touch: false, cores: 8, memoryGb: 16, chip: CARD }), 'full')
  assert.equal(autoLevel({ touch: false, cores: 2, chip: CARD }), 'light')
  assert.equal(autoLevel({ touch: false, memoryGb: 2, chip: CARD }), 'light')
  // Light changes to the cheaper versions sooner and draws less far.
  assert.ok(drawDistances([60, 600], GRAPHICS.light)[0] < 60)
  assert.ok(drawDistances([60, 600], GRAPHICS.light)[2] < 600)
  assert.deepEqual(drawDistances([60, 600], GRAPHICS.full), [60, 60, 600])
  assert.ok(GRAPHICS.light.shadowMap < GRAPHICS.full.shadowMap && GRAPHICS.light.maxDpr < GRAPHICS.full.maxDpr)
})

const CARD = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028A0) Direct3D11 vs_5_0 ps_5_0, D3D11)'
const BUILT_IN = 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)'

test('graphics: a chip built into the processor gets the medium level, a graphics card the full one', () => {
  for (const name of [CARD, 'ANGLE (AMD, AMD Radeon RX 7600 (0x7480) Direct3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics)', 'Apple M2', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)']) {
    assert.equal(autoLevel({ touch: false, chip: name }), 'full', name)
  }
  for (const name of [BUILT_IN, 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x5917) Direct3D11)', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)', 'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics)', 'ANGLE (AMD, AMD Radeon 780M Graphics)', 'Intel(R) Arc(TM) Graphics']) {
    assert.equal(autoLevel({ touch: false, chip: name }), 'medium', name)
  }
  // Safari's name for all of them, a browser that keeps it to itself, and a chip newer than this list.
  for (const name of ['Apple GPU', '', 'Mozilla', 'Some New Chip 9000']) {
    assert.equal(chipOf(name), 'unknown', name)
    assert.equal(autoLevel({ touch: false, chip: name }), 'medium', name)
  }
  assert.equal(chipOf('Google SwiftShader'), 'none')
  assert.equal(autoLevel({ touch: false, chip: 'Google SwiftShader' }), 'light')
  assert.equal(autoLevel({ touch: true, chip: 'Adreno (TM) 740' }), 'light')
  assert.equal(plainName(BUILT_IN), 'AMD Radeon Graphics')
  assert.equal(plainName(CARD), 'NVIDIA GeForce RTX 4060 Laptop GPU')
  assert.equal(plainName('Adreno (TM) 740'), 'Adreno 740')
})

test('graphics: a first visit starts by how fast the chip is measured to be, whatever it is called', () => {
  const start = (speed: number | null, chip = '', more = {}) => autoStart({ touch: false, chip, speed, ...more }).rung
  assert.equal(start(4.4, ''), 'full', 'a fast chip whose name is kept secret')
  assert.equal(start(0.05, 'ANGLE (NVIDIA, NVIDIA GeForce GT 710 Direct3D11)'), 'floor', 'an old card')
  assert.equal(start(0.84, BUILT_IN), 'medium')
  assert.equal(start(0.01, 'Google SwiftShader'), 'floor')
  assert.equal(start(null, CARD), 'full', 'not measured: by its name')
  const rungs = [0, 0.01, 0.1, 0.15, 0.25, 0.5, 1, 2, 20].map((s) => rungIndex(start(s)))
  assert.deepEqual(rungs, [...rungs].sort((a, b) => a - b), 'faster never starts lower')
  assert.ok(rungs.every((r) => r >= 0), 'each is a rung of the ladder')
  // Phones and small computers have little memory: Light's textures, whatever the chip.
  for (const more of [{ touch: true }, { memoryGb: 2 }, { cores: 2 }]) assert.equal(autoStart({ touch: false, chip: CARD, speed: 5, ...more }).level, 'light')
})

test('graphics: each level draws no more than the one above it, and only a card or a phone softens its leaves', () => {
  for (const [more, less] of [[GRAPHICS.full, GRAPHICS.medium], [GRAPHICS.medium, GRAPHICS.light]] as const) {
    for (const k of ['maxDpr', 'shadowMap', 'shadowSize', 'near', 'mid', 'far', 'plants', 'thinFrom', 'thinTo', 'details', 'thinObjects'] as const) assert.ok(less[k] <= more[k], k)
  }
  assert.deepEqual([softLeaves('full', false), softLeaves('medium', false), softLeaves('light', false), softLeaves('light', true)], [true, false, false, true])
})

test('graphics: what a chip turned out to manage holds Auto down, on that chip, for a week', () => {
  const learned = { chip: CARD, level: 'medium' as const, on: 1000 }
  assert.equal(withLearned('full', learned, CARD, 2000), 'medium')
  assert.equal(withLearned('light', learned, CARD, 2000), 'light', 'never up')
  assert.equal(withLearned('full', learned, BUILT_IN, 2000), 'full', 'another chip')
  assert.equal(withLearned('full', learned, CARD, 1000 + KEEP), 'full', 'long ago')
  assert.equal(withLearned('full', null, CARD, 2000), 'full')
  const climbed = { ...learned, level: 'full' as const, rung: 'full' }
  assert.equal(withLearned('medium', climbed, CARD, 2000, true), 'full', 'and up, where the governor climbed')
  assert.equal(withLearned('light', climbed, CARD, 2000), 'light', 'but not on a phone')
  assert.deepEqual(LEVELS.map(levelBelow), ['medium', 'light', null])
})

/** Runs `seconds` of frames of `ms` each, `cpu` of it on the main thread; returns the pixel ratio after. */
function run(r: DynamicResolution, seconds: number, ms: number, cpu: number) {
  for (let t = 0; t < seconds * 1000; t += ms) r.frame(ms, cpu)
  return r.dpr
}

test('dynamic resolution: steps down when the graphics chip is slow, by two steps when it is far off', () => {
  const r = new DynamicResolution(1, 1.5)
  assert.equal(run(r, 0.5, 21, 4), 1.5, 'no step within the first second')
  assert.equal(run(r, 1.2, 21, 4), 1.375, '47 a second is slow too, though it was let be before')
  assert.equal(run(r, 10, 21, 4), 1, 'never below the minimum')
  const far = new DynamicResolution(0.75, 1.5)
  assert.equal(run(far, 1.5, 33, 4), 1.25)
  const hopeless = new DynamicResolution(0.6, 1.5)
  assert.ok(run(hopeless, 1.5, 100, 4) <= 0.75, 'at once, where it is far too slow')
})

test('dynamic resolution: comes back on a 60 a second screen, where frames are never quicker than that', () => {
  const r = new DynamicResolution(1, 1.5)
  run(r, 10, 33, 4)
  assert.equal(r.dpr, 1)
  assert.equal(run(r, 3, 1000 / 60, 4), 1, 'some seconds on time first')
  assert.ok(run(r, 60, 1000 / 60, 4) === 1.5, 'and all the way, step by step')
})

test('dynamic resolution: settles on what the chip can do instead of going up and down', () => {
  // A chip that holds 60 at a pixel ratio of 1.25 and not above.
  const r = new DynamicResolution(0.75, 1.5)
  let changes = 0, late = 0, frames = 0
  for (let t = 0; t < 300_000;) {
    const ms = r.dpr > 1.25 ? 21 : 1000 / 60
    if (r.frame(ms, 4) && t > 60_000) changes++
    if (t > 60_000) { frames++; if (ms > 17) late++ }
    t += ms
  }
  assert.ok(r.dpr === 1.25 || r.dpr === 1.375)
  assert.ok(changes <= 12, `${changes} changes in four minutes`)
  assert.ok(late / frames < 0.06, `${late} of ${frames} late`)
})

test('dynamic resolution: a slow frame held up by the main thread keeps its sharpness', () => {
  const r = new DynamicResolution(1, 1.5)
  assert.equal(run(r, 10, 33, 33 * (CPU_SHARE + 0.1)), 1.5)
  assert.ok(r.struggling, 'but it is late all the same')
  // A hidden tab's gap is not a slow frame.
  assert.equal(r.frame(2000, 0), false)
  assert.equal(r.dpr, 1.5)
})

test('dynamic resolution: aims for the screen\'s own rate where that is under 60', () => {
  const rate = (ms: number, n = 60) => { const s = new ScreenRate(); for (let k = 0; k < n; k++) s.frame(k % 4 ? ms : ms * 2); return s.aim }
  assert.equal(rate(20), 20, '50 a second')
  assert.ok(Math.abs(rate(33.3) - 33.3) < 0.1, 'a phone saving its battery')
  assert.equal(rate(1000 / 144), AIM, 'a quick screen: 60 is enough')
  assert.equal(rate(33, 5), AIM, 'too few to tell')
  const r = new DynamicResolution(0.75, 1.5)
  r.aim = rate(20)
  assert.equal(run(r, 30, 20, 4), 1.5, 'nothing given up for a rate the screen does not have')
})

test('lowering: after six seconds late with nothing left to give, not for a short bad patch', () => {
  const l = new Lowering()
  const go = (seconds: number, bad: boolean) => { let n = 0; for (let t = 0; t < seconds * 1000; t += 25) if (l.frame(25, bad)) n++; return n }
  assert.equal(go(4, true), 0)
  assert.equal(go(3, false), 0)
  assert.equal(go(4, true), 0)
  assert.equal(go(4, true), 1)
})

test('scatter: drawn nearest first', () => {
  const away = Float32Array.from([40, 3.2, 700, 3.9, 0, 12, 599.9])
  const out = new Int32Array(7)
  nearestFirst(away, 7, out, new Uint32Array(1300))
  assert.deepEqual([...out], [4, 1, 3, 5, 0, 6, 2])
  assert.ok(DRAW_ORDER.near < DRAW_ORDER.mid && DRAW_ORDER.mid < 0 && DRAW_ORDER.far > 1, 'the land (1) before the far pictures')
})

test('scatter: a tree behind the camera whose shadow falls into the view keeps it, one whose shadow falls away does not', () => {
  // The camera looks north, 40 degrees to each side; the sun stands south at 40 degrees up, so shadows point north.
  const half = (40 * Math.PI) / 180
  const w = { x: 0, y: 1, sin: Math.sin(half), cos: Math.cos(half) }
  const sun = { d: [0, -Math.cos(half), Math.sin(half)] as [number, number, number] }
  assert.ok(!inView(w, 0, -12, 3), 'the tree itself is not seen')
  assert.ok(shadowInView(w, sun, 0, -12, 10, 3), 'its shadow is')
  const north = { d: [0, Math.cos(half), Math.sin(half)] as [number, number, number] }
  assert.ok(!shadowInView(w, north, 0, -12, 10, 3))
  // Never leaves out the shadow of a tree that is seen itself.
  for (let k = 0; k < 200; k++) {
    const dx = ((k * 37) % 100) - 50, dy = ((k * 61) % 100) - 50
    if (inView(w, dx, dy, 3)) assert.ok(shadowInView(w, north, dx, dy, 10, 3))
  }
})

test('far copies: tiles of one material share one draw, each shown by itself, with a material of its own', () => {
  const tile = (n: number) => new BoxGeometry(n, 1, 1)
  const a = new MeshStandardMaterial(), b = new MeshStandardMaterial()
  a.customProgramCacheKey = () => 'mine'
  a.envMapRotation = new Euler(0, 1, 0)
  const { batches, pieces } = farBatches([
    { geometry: tile(1), material: a, name: 'WB_ground|1_1' }, { geometry: tile(2), material: b, name: 'WB_plain|1_1' }, { geometry: tile(3), material: a, name: 'WB_ground|1_2' },
  ])
  assert.deepEqual(batches.map((m) => m.name), ['WB_ground:far', 'WB_plain:far'])
  assert.ok(pieces[0].batch === pieces[2].batch && pieces[0].id !== pieces[2].id && pieces[1].batch !== pieces[0].batch)
  pieces[0].batch.setVisibleAt(pieces[0].id, false)
  assert.equal(pieces[2].batch.getVisibleAt(pieces[2].id), true)
  const twin = batches[0].material as MeshStandardMaterial
  assert.ok(twin !== a && twin.customProgramCacheKey() === 'mine' && twin.envMapRotation === a.envMapRotation)
})

test('scatter: one version fades in before the other fades out, so a tree is never see-through', () => {
  const near = 60
  assert.equal(nearWeight(near - FADE, near), 1)
  assert.equal(nearWeight(near + FADE, near), 0)
  assert.equal(farWeight(near - FADE / 2, near), 0)
  assert.equal(farWeight(near + FADE, near), 1)
  let last = 1
  let lastFar = 0
  for (let d = near - FADE / 2; d <= near + FADE / 2; d += 0.25) {
    const w = nearWeight(d, near)
    assert.ok(w <= last + 1e-12 && w >= 0 && w <= 1, `falls smoothly at ${d}`)
    last = w
    const f = farWeight(d, near)
    assert.ok(f >= lastFar - 1e-12 && f <= 1, `the next one comes in smoothly at ${d}`)
    lastFar = f
    assert.equal(Math.max(w, f), 1, `one of the two whole at ${d}`)
  }
})

test('scatter: each version ends where the next begins, with room for both fades, and phones change sooner', () => {
  for (const g of [GRAPHICS.full, GRAPHICS.medium, GRAPHICS.light]) {
    for (const [draw, midTo] of [[[35, 600], 75], [[30, 400], 60], [[40, 200], undefined], [[45, 70], undefined]] as const) {
      const [near, mid, far] = drawDistances([...draw], g, midTo)
      if (midTo === undefined) assert.equal(mid, near)
      else assert.ok(mid >= near + FADE, `${midTo} m: the middle version fades in before it fades out`)
      assert.ok(far >= mid + FADE)
    }
  }
  assert.ok(drawDistances([35, 600], GRAPHICS.light, 75)[0] < 23)
})

test('scatter: a far tree shows the pictures taken nearest to the way it is seen', () => {
  // Pictures are taken every 45 degrees from +X towards build +Y, which is glTF -Z.
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + 0.01
    assert.deepEqual(impostorViews(Math.cos(a), -Math.sin(a), 8), [k, 0])
  }
  const a = Math.PI / 8
  const [k, mix] = impostorViews(Math.cos(a), -Math.sin(a), 8)
  assert.equal(k, 0)
  assert.ok(Math.abs(mix - 0.5) < 1e-9, 'half and half between two')
  assert.equal(impostorViews(Math.cos(-0.1), -Math.sin(-0.1), 8)[0], 7, 'just before the first is the last')
})

test('scatter: the 4x4 dither uses every threshold once, neighbours far apart', () => {
  const seen = new Set<number>()
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) seen.add(bayer4(x, y))
  assert.equal(seen.size, 16)
  assert.deepEqual([0, 1, 2, 3].map((x) => bayer4(x, 0)), [0, 8, 2, 10])
  assert.equal(bayer4(4, 4), bayer4(0, 0))
  assert.ok(Math.abs(bayer4(0, 0) - bayer4(1, 0)) >= 4 && Math.abs(bayer4(0, 0) - bayer4(0, 1)) >= 4)
})

test('scatter: light thins far placements to a third by the far end, none near', () => {
  const g = GRAPHICS.light
  assert.equal(keptFraction(100, 480, g), 1)
  assert.equal(keptFraction(g.thinFrom, 480, g), 1)
  assert.ok(Math.abs(keptFraction(480, 480, g) - g.thinTo) < 1e-12)
  assert.ok(keptFraction(300, 480, g) < 1 && keptFraction(300, 480, g) > g.thinTo)
  assert.equal(keptFraction(480, 480, GRAPHICS.full), 1)
  // Plants (far end within 100 m) never reach thinFrom.
  const [, , plantFar] = drawDistances([45, 70], g)
  assert.ok(plantFar < g.thinFrom)
})

test('scatter: the shadow box keeps the trees whose shadow can reach it, along the sun, and no others', () => {
  // A sun in the north-east at 34 degrees up, as the island's was first built (it is at 40 now; any will do).
  const sun: [number, number, number] = [0.58622, 0.58622, 0.55919]
  const b = shadowBox(sun, 60)
  b.x = 100; b.y = 200; b.z = 10
  const dot = (a: number[], c: number[]) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2]
  for (const [a, c] of [[b.d, b.e1], [b.d, b.e2], [b.e1, b.e2]]) assert.ok(Math.abs(dot(a, c)) < 1e-12, 'axes square to each other')
  for (const a of [b.d, b.e1, b.e2]) assert.ok(Math.abs(dot(a, a) - 1) < 1e-12, 'unit axes')
  assert.equal(b.e1[2], 0, 'one cross axis level')
  const tree = (dx: number, dy: number, h = 10, crown = 3) => inShadowBox(b, b.x + dx, b.y + dy, b.z, h, crown)
  assert.ok(tree(0, 0), 'a tree at the car')
  // The box's footprint on the ground runs ±30 / sin 34° = ±54 m along the sun. Towards the sun a tall tree past it
  // still throws its shadow in (15 m tall: 22 m long); a bush there does not; across the sun nothing past 30 m does.
  const toSun = Math.hypot(sun[0], sun[1])
  const along = (m: number): [number, number] => [(sun[0] / toSun) * m, (sun[1] / toSun) * m]
  assert.ok(tree(...along(50), 1, 0.5), 'up-sun 50 m, inside the footprint')
  assert.ok(tree(...along(70), 15), 'up-sun 70 m, 15 m tall: its shadow falls in the box')
  assert.ok(!tree(...along(70), 1, 0.5), 'a low bush there does not reach')
  assert.ok(!tree(...along(-70), 15), 'down-sun 70 m: its shadow falls away from the box')
  assert.ok(!tree(b.e1[0] * 40, b.e1[1] * 40, 15, 3), 'across the sun, 40 m out: never')
  assert.ok(tree(b.e1[0] * 32, b.e1[1] * 32, 15, 3), 'across the sun, its crown over the edge')
})

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const HAVE = existsSync(join(EXPORT, 'height.bin')) && existsSync(join(EXPORT, 'roads.json'))
let cached: Terrain | null = null
const terrain = (): Terrain => (cached ??= loadTerrainFromDir(EXPORT, false))

test('scatter: nothing that a camera can see is left out of its view, also after it has turned by the margin', () => {
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let seen = 0, left = 0, views = 0
  for (let n = 0; n < 60; n++) {
    const camera = new PerspectiveCamera(35 + 40 * rnd(), 0.6 + 1.6 * rnd(), 0.1, 2000)
    // z up here, as in the build's axes.
    camera.up.set(0, 0, 1)
    const yaw = rnd() * 2 * Math.PI, pitch = (rnd() - 0.6) * 1.1
    const look = (a: number) => {
      camera.lookAt(Math.cos(a) * Math.cos(pitch), Math.sin(a) * Math.cos(pitch), Math.sin(pitch))
      camera.updateMatrixWorld()
      camera.updateProjectionMatrix()
    }
    look(yaw)
    const p = camera.projectionMatrix.elements
    const view = viewOf(camera.getWorldDirection(new Vector3()).toArray(), new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).toArray(), 1 / p[0], 1 / p[5])
    if (!view) continue
    views++
    look(yaw + (rnd() - 0.5) * 1.98 * TURN)
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (let i = 0; i < 400; i++) {
      const d = 10 + 300 * rnd(), a = rnd() * 2 * Math.PI, r = 4 * rnd()
      const at = new Vector3(Math.cos(a) * d, Math.sin(a) * d, (rnd() - 0.5) * 60)
      const kept = inView(view, at.x, at.y, r)
      if (frustum.intersectsSphere(new Sphere(at, r * 0.7))) {
        seen++
        assert.ok(kept, `${at.toArray()} is in the picture`)
      } else if (!kept) left++
    }
  }
  assert.ok(views > 40 && seen > 1000 && left > 5000, `${views} views, ${seen} seen, ${left} left out`)
  // Looking straight down there is no way it looks: all round.
  assert.equal(viewOf([0, 0.05, -1], [1, 0, 0], 0.8, 0.5), null)
})

test('road segment boxes: every point a segment takes is inside its box', { skip: HAVE ? false : `no world export at ${EXPORT}` }, () => {
  const roads = (terrain() as unknown as { roads: Parameters<typeof segmentBoxes>[0][] }).roads
  let taken = 0
  for (const r of roads) {
    const box = segmentBoxes(r)
    // A box that takes everything: the answer without the early turn-away.
    const open = new Float64Array(box.length).map((_, k) => (k % 2 ? Infinity : -Infinity))
    // Points across and along each segment (every 7th, to keep it quick), out past the skirt.
    for (let i = 0; i + 1 < r.n; i += 7) {
      const w = r.h[i] + r.sh + 3
      for (let a = -1; a <= 1.0001; a += 0.125) {
        for (let t = -0.05; t <= 1.05; t += 0.1) {
          const x = r.x[i] + t * (r.x[i + 1] - r.x[i]) + a * w * r.lx[i]
          const y = r.y[i] + t * (r.y[i + 1] - r.y[i]) + a * w * r.ly[i]
          r.box = open
          const takes = evalSegment(r, i, x, y)
          r.box = box
          if (!takes) continue
          taken++
          assert.ok(x >= box[i * 4] && x <= box[i * 4 + 1] && y >= box[i * 4 + 2] && y <= box[i * 4 + 3], `${r.name} ${i} (${x}, ${y})`)
          assert.equal(evalSegment(r, i, x, y), true)
        }
      }
    }
  }
  assert.ok(taken > 10000, `${taken} points tested`)
})

test('sharpness: finer than the screen only at Full on a fast chip, never coarser than before, and no more than a 4K picture', () => {
  const full = GRAPHICS.full, laptop = 1536 * 864
  assert.deepEqual(sharpness(full, 1, 4.5, laptop), { min: 0.75, max: 1.5 })
  assert.equal(sharpness(full, 1.25, 4.5, laptop).max, 1.875)
  assert.equal(sharpness(full, 2, 4.5, laptop).max, 2, 'a dense screen as it was')
  assert.equal(sharpness(full, 1, 4.5, 3840 * 2160).max, 1, 'a 4K screen too')
  for (const [g, speed] of [[full, 1], [full, null], [GRAPHICS.medium, 4.5], [GRAPHICS.light, 4.5]] as const) assert.equal(sharpness(g, 1, speed, laptop).max, 1)
})
