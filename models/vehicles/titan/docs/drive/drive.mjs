/**
 * Drives the truck's test drive in a headless Chrome, for its pictures and the drives of TRUCK.md phase 9 step 7: open it
 * at a place and size, press and hold keys, touch the screen, read the truck, save pictures. No packages needed.
 *
 *   const d = await session({ site: 5397, query: 'drive=yard&assist=1', size: [1280, 720, 1] })
 *   await d.key('Space'); await d.hold('KeyW', 5); await d.shot('out/start.png'); await d.close()
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { openChrome, sleep } from './chrome.mjs'

const KEYS = {
  Space: [' ', 32], ShiftLeft: ['Shift', 16], Backspace: ['Backspace', 8], BracketLeft: ['[', 219], BracketRight: [']', 221],
  Comma: [',', 188], Period: ['.', 190], Slash: ['/', 191], Equal: ['=', 187], Minus: ['-', 189], Home: ['Home', 36],
  ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
}
const keyOf = (code) => KEYS[code] ?? (code.startsWith('Key') ? [code.slice(3).toLowerCase(), code.charCodeAt(3)]
  : code.startsWith('Digit') ? [code.slice(5), code.charCodeAt(5)] : [code, 0])

export async function session({ site = 5397, query = 'drive=yard', size, phone = false, wait = 3 } = {}) {
  const c = await openChrome({ phone, size })
  await c.open(`http://127.0.0.1:${site}/?model=titan&${query}`, query)
  // The truck ready and a few frames drawn.
  for (let i = 0; i < 100; i++) {
    if (await c.js(`globalThis.__truckDrive?.useDrive.getState().sim.state === 'ready'`)) break
    await sleep(300)
  }
  await sleep(wait * 1000)
  const down = (code) => {
    const [key, kc] = keyOf(code)
    return c.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: kc })
  }
  const up = (code) => {
    const [key, kc] = keyOf(code)
    return c.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: kc })
  }
  const d = {
    ...c,
    down, up,
    /** A tap of a key. */
    key: async (code) => { await down(code); await sleep(60); await up(code); await sleep(100) },
    /** A key held for `s` seconds (others may be held meanwhile with `down`). */
    hold: async (code, s) => { await down(code); await sleep(s * 1000); await up(code) },
    /** The truck now. */
    state: () => c.js(`(() => { const D = globalThis.__truckDrive, t = D.truck(), s = D.useDrive.getState(); return t && {
      kmh: +t.speedKmh.toFixed(2), rpm: Math.round(t.rpm), gear: t.gearbox.gear, main: t.gearbox.main.gear, engaged: t.gearbox.main.engaged,
      range: t.gearbox.range.actual, split: t.gearbox.split.actual, lever: [+t.shifter.x.toFixed(2), +t.shifter.y.toFixed(2)],
      park: t.drive.parkBrake, clutch: +t.clutchPedal.toFixed(2), throttle: +t.drive.throttle.toFixed(2), brake: +t.drive.brake.toFixed(2),
      steer: +t.drive.steer.toFixed(2), locks: t.driveline.lockLamps, front: t.driveline.frontIn, running: t.engine.running,
      air: [+t.air.frontService.toFixed(1), +t.air.rearService.toFixed(1)], phase: t.assists.phase, time: +t.time.toFixed(2),
      place: s.place, camera: s.camera.mode, assist: s.assist, messages: s.messages.map((m) => m.text) } })()`),
    /** A picture of the page. */
    shot: async (file) => {
      const r = await c.send('Page.captureScreenshot', { format: 'png' })
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, Buffer.from(r.result.data, 'base64'))
    },
    /** A touch at (x, y) CSS pixels held `s` seconds, optionally sliding to (x2, y2). */
    touch: async (x, y, s = 0.2, x2 = x, y2 = y) => {
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
      const n = Math.max(1, Math.round(s / 0.05))
      for (let i = 1; i <= n; i++) {
        await sleep(50)
        await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + ((x2 - x) * i) / n, y: y + ((y2 - y) * i) / n, id: 1 }] })
      }
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
    /** Several fingers at once (two thumbs): each `{ x, y, x2, y2 }`, held `s` seconds while sliding to (x2, y2). */
    touches: async (fingers, s = 0.2) => {
      const at = (f) => fingers.map((p, id) => ({ x: p.x + ((p.x2 ?? p.x) - p.x) * f, y: p.y + ((p.y2 ?? p.y) - p.y) * f, id: id + 1 }))
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
      const n = Math.max(1, Math.round(s / 0.05))
      for (let i = 1; i <= n; i++) {
        await sleep(50)
        await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / n) })
      }
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
    /** The centre of the first element matching a selector, CSS pixels. */
    where: (sel) => c.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, b.width, b.height] })()`),
    sleep,
  }
  return d
}
