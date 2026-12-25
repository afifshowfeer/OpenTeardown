import { create } from 'zustand'
import { carryTo, currentGround, currentTruck, useDrive, type CameraState } from '../sim/driveStore.ts'

/**
 * The phone report for the truck (TRUCK.md phase 12 step 3): task 10's lap (aster-a1 `src/ui/phoneLap.ts`) run in the
 * truck's test drive, on whatever device the page is open on. **A copy, shared at the join (TRUCK.md phase 5).** The truck is
 * carried at 30 m/s along every road's centre line in turn, set on the ground every frame with the physics paused (so the
 * drawing and the streaming are measured), in the chase camera, and every frame's time is kept; the first second on each road
 * (loading what is there) is kept apart. The report is posted to the dev server on the laptop (`__report/phone`, local network
 * only), which writes it to `docs/performance/phone/`; on a hosted copy, Share report hands it to the phone's share menu.
 * The same report as the car's, with `vehicle: 'titan'`. Menu, Drive: "Show performance" and "Run the lap".
 */

export const LAP_SPEED = 30

export interface FrameStats { frames: number; mean: number; p50: number; p95: number; p99: number; worst: number; over33: number; over50: number }
export interface LapReport {
  kind: 'phone-lap'
  version: 1
  vehicle: 'titan'
  date: string
  device: { name: string; model: string; userAgent: string; platform: string; cores: number | null; memoryGb: number | null; screen: [number, number]; pixelRatio: number; touch: boolean; chip: string }
  graphics: { level: string; canvas: [number, number] | null; dpr: number | null; calls: number | null; triangles: number | null }
  speed: number
  whole: FrameStats
  /** Main-thread time per frame round the render (the world's own figure), mean, ms. */
  busy: number | null
  roads: { name: string; stats: FrameStats; firstSecondWorst: number }[]
  seconds: number
}

interface LapState {
  running: boolean
  road: string
  progress: number
  report: LapReport | null
  saved: string | null
  error: string | null
  /** The performance figures shown over the drive. */
  show: boolean
}

export const useLap = create<LapState>(() => ({ running: false, road: '', progress: 0, report: null, saved: null, error: null, show: false }))

/** The world's own figures (World.tsx, through the seam's `setWorld`). */
export interface WorldStats { frameMs?: number; worstMs?: number; calls?: number; triangles?: number; busyMs?: number; dpr?: number; pixels?: [number, number]; level?: string; chip?: string }
export const worldStats = () => useDrive.getState().world.stats as WorldStats | undefined

export function frameStats(times: number[]): FrameStats {
  const s = [...times].sort((a, b) => a - b)
  const n = s.length
  const at = (q: number) => s[Math.min(n - 1, Math.floor(n * q))] ?? 0
  return {
    frames: n, mean: round(s.reduce((a, b) => a + b, 0) / Math.max(1, n)), p50: round(at(0.5)), p95: round(at(0.95)), p99: round(at(0.99)),
    worst: round(s[n - 1] ?? 0), over33: s.filter((t) => t > 33.4).length, over50: s.filter((t) => t > 50).length,
  }
}

const round = (x: number) => Math.round(x * 100) / 100

let stop = false
/** Stops a lap that is running (the report is still made from what was driven). */
export const stopLap = () => { stop = true }

/** Runs the lap once round every road, then sends the report. */
export async function runLap() {
  const truck = currentTruck()
  const ground = currentGround() as { roads?: { name: string; n: number; x: Float64Array; y: Float64Array; s: Float64Array }[] } | null
  if (!truck || !ground?.roads?.length || useLap.getState().running) return
  stop = false
  useLap.setState({ running: true, road: '', progress: 0, report: null, saved: null, error: null, show: true })
  const D = useDrive
  const before: { paused: boolean; camera: CameraState; state: Float64Array } = { paused: D.getState().paused, camera: { ...D.getState().camera }, state: truck.snapshot() }
  D.getState().setCamera({ mode: 'chase', yaw: 0, pitch: 0, zoom: 1 })
  D.setState({ paused: true })
  const roads = ground.roads
  const total = roads.reduce((a, r) => a + r.s[r.n - 1], 0)
  const all: number[] = [], busy: number[] = []
  const perRoad = new Map<string, { times: number[]; first: number }>()
  const t0 = performance.now()
  let driven = 0
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
  try {
    for (const road of roads) {
      if (stop) break
      const L = road.s[road.n - 1]
      const mine = { times: [] as number[], first: 0 }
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
            const b = worldStats()?.busyMs
            if (typeof b === 'number') busy.push(b)
          }
        }
        k++
        at += Math.min(0.1, dt / 1000) * LAP_SPEED
        while (i < road.n - 2 && road.s[i + 1] < at) i++
        const u = Math.min(1, (at - road.s[i]) / Math.max(1e-6, road.s[i + 1] - road.s[i]))
        carryTo(road.x[i] + u * (road.x[i + 1] - road.x[i]), road.y[i] + u * (road.y[i + 1] - road.y[i]), Math.atan2(road.y[i + 1] - road.y[i], road.x[i + 1] - road.x[i]))
        if (k % 15 === 0) useLap.setState({ road: road.name, progress: Math.min(1, (driven + at) / total) })
      }
      driven += L
    }
  } finally {
    truck.restore(before.state)
    D.setState({ paused: before.paused })
    D.getState().setCamera(before.camera)
  }
  const report = await makeReport(all, busy, perRoad, (performance.now() - t0) / 1000)
  useLap.setState({ running: false, report, progress: 1 })
  await send(report)
}

async function makeReport(all: number[], busy: number[], perRoad: Map<string, { times: number[]; first: number }>, seconds: number): Promise<LapReport> {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; getHighEntropyValues?(h: string[]): Promise<{ model?: string }> } }
  let model = ''
  try {
    model = (await nav.userAgentData?.getHighEntropyValues?.(['model']))?.model ?? ''
  } catch { /* not offered */ }
  const ua = nav.userAgent
  model ||= /Android [^;]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/.exec(ua)?.[1]?.trim() ?? ''
  const touch = matchMedia('(pointer: coarse)').matches
  const name = model || (/iPhone|iPad/.test(ua) ? (/iPad/.test(ua) ? 'iPad' : 'iPhone') : touch ? 'phone' : 'computer')
  const w = worldStats()
  return {
    kind: 'phone-lap', version: 1, vehicle: 'titan', date: new Date().toISOString(),
    device: {
      name, model, userAgent: ua, platform: nav.userAgentData?.platform ?? nav.platform ?? '', cores: nav.hardwareConcurrency ?? null,
      memoryGb: nav.deviceMemory ?? null, screen: [screen.width, screen.height], pixelRatio: devicePixelRatio, touch, chip: w?.chip ?? '',
    },
    graphics: { level: w?.level ?? '', canvas: w?.pixels ?? null, dpr: w?.dpr ?? null, calls: w?.calls ?? null, triangles: w?.triangles ?? null },
    speed: LAP_SPEED,
    whole: frameStats(all),
    busy: busy.length ? round(busy.reduce((a, b) => a + b, 0) / busy.length) : null,
    roads: [...perRoad].map(([n, r]) => ({ name: n, stats: frameStats(r.times), firstSecondWorst: round(r.first) })),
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

/** Hands the report to the phone's share menu as a JSON file, or downloads it where there is none. */
export async function shareReport() {
  const report = useLap.getState().report
  if (!report) return
  const stamp = report.date.replace(/[:]/g, '-').replace(/\..+/, '')
  const name = `${stamp}-titan-${report.device.name.replace(/[^a-z0-9._-]+/gi, '-')}.json`
  const file = new File([JSON.stringify(report, null, 2)], name, { type: 'application/json' })
  const nav = navigator as Navigator & { canShare?(data: ShareData): boolean }
  try {
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'Phone report', text: `Phone report (Titan): ${report.device.name}` })
      useLap.setState({ saved: 'shared', error: null })
      return
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  useLap.setState({ saved: 'downloaded', error: null })
}
