import { create } from 'zustand'
import { currentGround, testDrive, useTestDrive } from '../sim/testDriveStore.ts'
import { chip, currentGraphics, plainName, useGraphicsPrefs } from '../scene/graphics.ts'

/**
 * The phone report (task 10, phase 0; PERF_PHYSICS_REVAMP decision 2): the scripted lap of `docs/performance/lap.mjs` run
 * in the page itself, on whatever device the page is open on, then posted back to the dev server on the laptop
 * (`apps/explorer/devReports.ts`, local network only), which writes it to `docs/performance/phone/`. Settings, Display &
 * sound, "Run the lap". Nothing has to be read off the phone's screen.
 *
 * As lap.mjs: the car is carried at 30 m/s along every road's centre line in turn, put down on the ground every frame with
 * the physics paused (so the drawing and the streaming are measured), in the chase camera, and every frame's time is kept.
 * The first second on each road (loading what is there) is kept apart. With `minutes`, the lap is driven again and again
 * for that long and each minute's figures are kept, to see whether the phone slows as it warms (heat soak).
 */

export const LAP_SPEED = 30

export interface FrameStats { frames: number; mean: number; p50: number; p95: number; p99: number; worst: number; over33: number; over50: number }
export interface LapReport {
  kind: 'phone-lap'
  version: 1
  date: string
  device: {
    name: string
    model: string
    userAgent: string
    platform: string
    cores: number | null
    memoryGb: number | null
    screen: [number, number]
    pixelRatio: number
    touch: boolean
    chip: string
  }
  graphics: { choice: string; level: string; rung?: string | null; auto?: string | null; canvas: [number, number] | null; dpr: number | null; calls: number | null; triangles: number | null }
  speed: number
  whole: FrameStats
  /** Main-thread time per frame round the render (the world's own figure), mean, ms. */
  busy: number | null
  roads: { name: string; stats: FrameStats; firstSecondWorst: number }[]
  /** Heat soak: one row a minute. */
  soak: { minute: number; stats: FrameStats }[]
  seconds: number
}

interface LapState {
  running: boolean
  /** What is being driven, and how far through, 0 to 1. */
  road: string
  progress: number
  report: LapReport | null
  /** Where the dev server saved it, or why it could not be sent. */
  saved: string | null
  error: string | null
}

export const useLap = create<LapState>(() => ({ running: false, road: '', progress: 0, report: null, saved: null, error: null }))

export function frameStats(times: number[]): FrameStats {
  const s = [...times].sort((a, b) => a - b)
  const n = s.length
  const at = (q: number) => s[Math.min(n - 1, Math.floor(n * q))] ?? 0
  return {
    frames: n,
    mean: round(s.reduce((a, b) => a + b, 0) / Math.max(1, n)),
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    worst: round(s[n - 1] ?? 0),
    over33: s.filter((t) => t > 33.4).length,
    over50: s.filter((t) => t > 50).length,
  }
}

const round = (x: number) => Math.round(x * 100) / 100

interface WorldStats { calls?: number; triangles?: number; busyMs?: number; dpr?: number; pixels?: [number, number]; level?: string; rung?: string; auto?: string | null }
const worldStats = () => (window as { __worldStats?: WorldStats }).__worldStats

let stop = false
/** Stops a lap that is running (the report is still made from what was driven). */
export const stopLap = () => { stop = true }

/** Runs the lap (and with `minutes`, keeps going that long), then sends the report. */
export async function runLap(minutes = 0) {
  const sim = testDrive()
  const ground = currentGround() as { roads?: { name: string; n: number; x: Float64Array; y: Float64Array; s: Float64Array }[] } | null
  if (!sim || !ground?.roads?.length || useLap.getState().running) return
  stop = false
  useLap.setState({ running: true, road: '', progress: 0, report: null, saved: null, error: null })
  const T = useTestDrive
  const before = { paused: T.getState().paused, camera: T.getState().camera, x: sim.frame.position[0], y: sim.frame.position[1], heading: sim.frame.heading }
  T.getState().pickCamera('chase')
  T.setState({ paused: true })
  const roads = ground.roads
  const total = roads.reduce((a, r) => a + r.s[r.n - 1], 0)
  const all: number[] = []
  const busy: number[] = []
  const perRoad = new Map<string, { times: number[]; first: number }>()
  const soak: { minute: number; stats: FrameStats }[] = []
  let minuteTimes: number[] = []
  const t0 = performance.now()
  let driven = 0
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
  try {
    for (let pass = 0; !stop; pass++) {
      for (const road of roads) {
        if (stop) break
        const L = road.s[road.n - 1]
        const mine = perRoad.get(road.name) ?? { times: [], first: 0 }
        perRoad.set(road.name, mine)
        let at = 0, i = 0, k = 0
        let last = await frame()
        while (at < L && !stop) {
          const now = await frame()
          const dt = now - last
          last = now
          if (k > 0) {
            if (k <= 30) mine.first = Math.max(mine.first, dt)
            else {
              mine.times.push(dt)
              all.push(dt)
              minuteTimes.push(dt)
              const b = worldStats()?.busyMs
              if (typeof b === 'number') busy.push(b)
            }
          }
          k++
          at += Math.min(0.1, dt / 1000) * LAP_SPEED
          while (i < road.n - 2 && road.s[i + 1] < at) i++
          const u = Math.min(1, (at - road.s[i]) / Math.max(1e-6, road.s[i + 1] - road.s[i]))
          const x = road.x[i] + u * (road.x[i + 1] - road.x[i])
          const y = road.y[i] + u * (road.y[i + 1] - road.y[i])
          sim.reset(x, y, Math.atan2(road.y[i + 1] - road.y[i], road.x[i + 1] - road.x[i]))
          const elapsed = (now - t0) / 1000
          if (minutes && elapsed >= 60 * (soak.length + 1)) {
            soak.push({ minute: soak.length + 1, stats: frameStats(minuteTimes) })
            minuteTimes = []
          }
          if (k % 15 === 0) {
            useLap.setState({
              road: road.name,
              progress: minutes ? Math.min(1, elapsed / (60 * minutes)) : Math.min(1, (driven + at) / total),
            })
          }
          if (minutes && elapsed >= 60 * minutes) stop = true
        }
        driven += L
      }
      if (!minutes) break
    }
  } finally {
    sim.reset(before.x, before.y, before.heading)
    T.setState({ paused: before.paused })
    T.getState().setCamera(before.camera)
  }
  if (minuteTimes.length > 60 && minutes) soak.push({ minute: soak.length + 1, stats: frameStats(minuteTimes) })
  const report = await makeReport(all, busy, perRoad, soak, (performance.now() - t0) / 1000)
  useLap.setState({ running: false, report, progress: 1 })
  await send(report)
}

async function makeReport(all: number[], busy: number[], perRoad: Map<string, { times: number[]; first: number }>,
  soak: { minute: number; stats: FrameStats }[], seconds: number): Promise<LapReport> {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; mobile?: boolean; getHighEntropyValues?(h: string[]): Promise<{ model?: string; platformVersion?: string }> } }
  let model = ''
  try {
    model = (await nav.userAgentData?.getHighEntropyValues?.(['model']))?.model ?? ''
  } catch { /* not offered */ }
  const ua = nav.userAgent
  // A phone's model from the browser's description where the browser does not say it outright: "…; CPH2xxx Build/…" or "…; SM-A536B)".
  model ||= /Android [^;]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/.exec(ua)?.[1]?.trim() ?? ''
  const touch = matchMedia('(pointer: coarse)').matches
  const name = model || (/iPhone|iPad/.test(ua) ? (/iPad/.test(ua) ? 'iPad' : 'iPhone') : touch ? 'phone' : 'computer')
  const w = worldStats()
  const choice = useGraphicsPrefs.getState().graphics
  return {
    kind: 'phone-lap',
    version: 1,
    date: new Date().toISOString(),
    device: {
      name,
      model,
      userAgent: ua,
      platform: nav.userAgentData?.platform ?? nav.platform ?? '',
      cores: nav.hardwareConcurrency ?? null,
      memoryGb: nav.deviceMemory ?? null,
      screen: [screen.width, screen.height],
      pixelRatio: devicePixelRatio,
      touch,
      chip: plainName(chip()),
    },
    graphics: {
      choice,
      level: w?.level ?? currentGraphics().level,
      // What Auto chose and why (perf revamp phase 7b).
      rung: w?.rung ?? null,
      auto: w?.auto ?? null,
      canvas: w?.pixels ?? null,
      dpr: w?.dpr ?? null,
      calls: w?.calls ?? null,
      triangles: w?.triangles ?? null,
    },
    speed: LAP_SPEED,
    whole: frameStats(all),
    busy: busy.length ? round(busy.reduce((a, b) => a + b, 0) / busy.length) : null,
    roads: [...perRoad].map(([name, r]) => ({ name, stats: frameStats(r.times), firstSecondWorst: round(r.first) })),
    soak,
    seconds: round(seconds),
  }
}

/** Posts the report to the dev server this page came from; on a site without one, says so (the figures stay on screen). */
async function send(report: LapReport) {
  try {
    const r = await fetch(new URL('__report/phone', location.href), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
    if (!r.ok) throw new Error(r.status === 404 || r.status === 405 ? 'this site keeps no reports, share it instead' : `the laptop answered ${r.status}`)
    const { saved } = await r.json().catch(() => { throw new Error('this site keeps no reports, share it instead') }) as { saved: string }
    useLap.setState({ saved })
  } catch (e) {
    useLap.setState({ error: e instanceof Error ? e.message : String(e) })
  }
}

/**
 * Hands the report to the phone's share menu as a JSON file (WhatsApp, email, Drive...), for a site with no laptop
 * behind it, such as the Vercel preview: named as the dev server would save it, so it can go straight into
 * `docs/performance/phone/`. Without a share menu (plain http, most desktops) the file is downloaded instead.
 */
export async function shareReport() {
  const report = useLap.getState().report
  if (!report) return
  const stamp = report.date.replace(/[:]/g, '-').replace(/\..+/, '')
  const name = `${stamp}-${report.device.name.replace(/[^a-z0-9._-]+/gi, '-')}.json`
  const file = new File([JSON.stringify(report, null, 2)], name, { type: 'application/json' })
  const nav = navigator as Navigator & { canShare?(data: ShareData): boolean }
  try {
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'Phone report', text: `Phone report: ${report.device.name}` })
      useLap.setState({ saved: 'shared', error: null })
      return
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return // closed the share menu
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  useLap.setState({ saved: 'downloaded', error: null })
}
