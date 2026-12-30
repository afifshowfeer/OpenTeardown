import assert from 'node:assert/strict'
import { sleep } from './browser.mjs'

/** The checks of the two test drives. They draw the island, so they need a graphics chip. */

const SHOWN = (pattern) => `Number((document.querySelector('.app.immersive')?.innerText ?? '').replace(',', '').match(${pattern})?.[1] ?? 0)`
const SPEED = SHOWN('/(\\d+)\\s*km\\/h/i'), REVS = SHOWN('/(\\d+)\\s*rpm/i')

const CAR = {
  name: 'car', id: 'aster-a1', at: '/?testdrive=yard',
  /** The clutch down, first gear, some accelerator, the clutch up: as the card for beginners says. */
  async off(page) {
    if (!(await page.js(`${REVS} > 300`))) await page.key('KeyI')
    await page.until(`${REVS} > 600`, 'the car\'s engine', 10)
    await page.hold('ShiftLeft')
    await sleep(1200)
    await page.key('KeyE')
    await sleep(700)
    await page.hold('KeyW')
    await sleep(900)
    await page.release('ShiftLeft')
  },
}
const TRUCK = {
  name: 'truck', id: 'titan', at: '/?model=titan&drive=yard&assist=2',
  /** The gearbox that shifts itself, the brakes let go, the lever to drive. */
  async off(page) {
    if (await page.js(`!!document.querySelector('.tk-mode')`)) await page.press('.tk-mode', 'Automatic')
    await sleep(500)
    await page.key('Space')
    await sleep(1200)
    await page.key('KeyE')
    await sleep(1200)
    await page.hold('KeyW')
  },
}
/** The island is there and the cover gone. */
const ready = (page) => page.until(`!!window.__worldStats && !document.querySelector('.island-cover')`, 'the island', 120)

export const drive = [
  ...[CAR, TRUCK].map((v) => [`The ${v.name} drives off, and again on a second drive; then it stands as it stood before`, async ({ open }) => {
    const page = await open()
    await page.go(`/${v.id}/?stats`)
    await page.settled()
    const before = await page.view()
    const kept = []
    let longest = 0
    for (const n of [1, 2]) {
      await page.js('__seen.worst = 0')
      await page.press('.system.featured')
      await ready(page)
      longest ||= await page.js('__seen.worst')
      await v.off(page)
      await page.until(`${SPEED} >= 8`, `the ${v.name} at 8 km/h on drive ${n}`, 25)
      await page.release('KeyW')
      await page.js('void (window.__gl = __three.gl)')
      await page.press('[aria-label^="Leave"]')
      await page.until(`!document.querySelector('.app.immersive')`, 'the way back')
      await page.settled()
      kept.push(await page.js('__gl.info.memory.textures + __gl.info.memory.geometries'))
    }
    const changed = await page.difference(before, await page.view())
    assert.ok(changed < 0.01, `${(100 * changed).toFixed(1)} % of the picture is not as it was before the drives`)
    assert.ok(kept[1] <= kept[0] * 1.1, `the graphics card holds ${kept[0]} things after one drive and ${kept[1]} after two`)
    assert.ok(longest < 5000, `the picture stood still for ${Math.round(longest)} ms as the drive opened`)
    return `longest standstill ${Math.round(longest)} ms, ${kept.join(' and ')} things kept`
  }]),

  ...[CAR, TRUCK].map((v) => [`In the ${v.name}'s drive Tab goes from button to button, and Escape closes the settings only`, async ({ open }) => {
    const page = await open()
    await page.go(v.at)
    await page.until(`!!document.querySelector('[aria-label="Settings"]') && !document.querySelector('.island-cover')`, 'the drive', 120)
    const held = new Set()
    for (let i = 0; i < 5; i++) {
      await page.key('Tab')
      held.add(await page.js(`(document.activeElement.getAttribute('aria-label') || document.activeElement.innerText || document.activeElement.tagName).trim()`))
    }
    assert.equal(held.size, 5, `five times Tab reached only ${[...held].join(', ')}`)
    await page.press('[aria-label="Settings"]')
    await page.until(`!!document.querySelector('[role=dialog][aria-label="Settings"]')`, 'the settings')
    await page.key('Escape')
    await page.until(`!document.querySelector('[role=dialog]')`, 'the settings closed')
    await sleep(800)
    assert.ok(await page.js(`!!document.querySelector('.app.immersive')`), 'Escape left the drive as well')
  }]),

  ['Another graphics quality keeps the grass on the island, and the picture as it was', async ({ open }) => {
    const page = await open()
    const choose = async (quality) => {
      await page.press('[aria-label="Settings"]')
      await page.press('#td-tab-display')
      await page.press('[aria-label="Graphics quality"] button', quality)
      await page.key('Escape')
      await page.until(`!document.querySelector('[role=dialog]') && __worldStats?.level === '${quality.toLowerCase()}'`, `the ${quality} level`)
      await sleep(4000)
    }
    await page.go('/?testdrive=yard')
    await ready(page)
    await choose('Full')
    const before = await page.view()
    await choose('Light')
    await choose('Full')
    const loose = await page.js(`(() => {
      const on = (o) => !!o && (o.name === 'Island' || on(o.parent)), out = []
      __three.scene.traverse((o) => { if (/^(Grass|Wild)/.test(o.name) && !on(o)) out.push(o.name) })
      return __three.scene.getObjectByName('Grass blades') ? out : ['no grass at all'] })()`)
    assert.deepEqual(loose, [], 'grass that is not on the island')
    const changed = await page.difference(before, await page.view())
    assert.ok(changed < 0.1, `${(100 * changed).toFixed(1)} % of the picture is not as it was`)
    return `${(100 * changed).toFixed(1)} % of the picture is different, for the wind`
  }],

  ['A piece of land that did not come is asked for again', async ({ open }) => {
    const page = await open('computer', { expected: /Failed to load|lod1_/ })
    await page.refuse(/terrain\/lod1_/)
    await page.go('/?testdrive=yard')
    await ready(page)
    assert.ok(!(await page.js('__worldStats.chunksPerLevel[1]')), 'the land came although it was refused')
    await page.refuse(null)
    await page.until('__worldStats.chunksPerLevel[1] > 0', 'the finer land')
  }],

  ['Beside the switchbacks the truck goes as fast as real time', async ({ open }) => {
    const page = await open()
    await page.go('/?model=titan&drive=yard&assist=2&camera=chase')
    await ready(page)
    // On the road beside the many rocks, facing along it.
    await page.js(`(() => {
      const D = __truckDrive, [x, y] = [-189, 483]
      let near = Infinity, heading = 0
      for (const r of D.ground().roads) for (let i = 0; i < r.n - 1; i++) {
        const d = Math.hypot(r.x[i] - x, r.y[i] - y)
        if (d < near) { near = d; heading = Math.atan2(r.y[i + 1] - r.y[i], r.x[i + 1] - r.x[i]) }
      }
      D.truck().reset(D.ground(), x, y, heading, { gear: 0, running: true, parked: true, assist: 2 })
      D.useDrive.getState().recover() })()`)
    await sleep(500)
    const place = () => page.js('[...__truckDrive.truck().chassis.pos]')
    await TRUCK.off(page)
    const from = await place()
    const [pictures, share] = await page.js(`new Promise((done) => {
      const time = () => __truckDrive.truck().time, from = performance.now(), sim = time()
      let n = 0
      const frame = (now) => { n++; if (now - from < 8000) return requestAnimationFrame(frame); done([n / ((now - from) / 1000), (time() - sim) / ((now - from) / 1000)]) }
      requestAnimationFrame(frame) })`)
    const to = await place(), way = Math.hypot(to[0] - from[0], to[1] - from[1])
    assert.ok(way > 3, `the truck went only ${way.toFixed(1)} m in 8 s`)
    assert.ok(share > 0.9, `the truck ran at ${share.toFixed(2)} of real time`)
    return `${Math.round(pictures)} pictures a second, ${share.toFixed(2)} of real time, ${way.toFixed(1)} m on the way`
  }],

  ['A look through the truck\'s casings leaves it as lit as before', async ({ open }) => {
    const page = await open()
    await page.go('/?model=titan&drive=yard&assist=2&camera=chase')
    await ready(page)
    const look = async (camera) => {
      await page.js(`__truckDrive.useDrive.getState().setCamera({ mode: '${camera}' })`)
      await sleep(2500)
    }
    await look('chase')
    const before = await page.view()
    await page.js('__seen.worst = 0')
    for (const camera of ['under', 'gearbox', 'chase']) await look(camera)
    const longest = await page.js('__seen.worst')
    const changed = await page.difference(before, await page.view())
    assert.ok(changed < 0.02, `${(100 * changed).toFixed(1)} % of the picture is not as it was`)
    assert.ok(longest < 1500, `the picture stood still for ${Math.round(longest)} ms`)
    return `${(100 * changed).toFixed(1)} % of the picture is different, for the wind; longest standstill ${Math.round(longest)} ms`
  }],

  ['On a phone every button of both drives takes a thumb', async ({ open }) => {
    for (const v of [CAR, TRUCK]) {
      const page = await open('turned')
      await page.go(v.at)
      await page.until(`!!document.querySelector('.td-bar button') && !document.querySelector('.island-cover')`, `the ${v.name}'s drive`, 120)
      await sleep(1000)
      if (await page.js(`!!document.querySelector('.td-coach button.primary')`)) await page.press('.td-coach button.primary')
      await sleep(500)
      assert.deepEqual(await page.cramped(), [], `the ${v.name}'s drive`)
    }
  }],
]
