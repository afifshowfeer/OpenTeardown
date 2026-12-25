/**
 * A bench picture of the chassis where it stands (no 3D code, no dependency): an SVG with a side view and a view from behind
 * each axle, drawn from the truck's own contact points (contactPoints.ts, placed as the simulation places them: the frame's
 * rear half twisted, each axle heaved and rolled, the beams tilted), its wheels and the ground under them.
 *
 * Side view: seen from the truck's left, forward to the right, the ground along the left wheels' track (solid) and the
 * right's (dashed). Views from behind: the truck's left on the left, the ground across under the axle, the frame's points
 * within 0.5 m of the axle, the axle's own points, the tyres as their sections rolled with the axle.
 */

import type { Ground } from '../../../../aster-a1/src/world/ground.ts'
import { TYRE } from '../../../src/spec.ts'
import { AXLE } from '../../../src/sim/axle.ts'
import { Body, Chassis } from '../../../src/sim/chassis.ts'
import { AXLES, WHEELS } from '../../../src/sim/contracts.ts'

const INK = '#191919'
const INK2 = '#666666'
const GROUND = '#8a6d3b'
const GROUND_FILL = '#efe6d6'
const FRAME = '#9a9a9a'
const AXLE_INK = '#191919'
const BEAM = ['#257de0', '#f47230']
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const f1 = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1)

export interface PictureOptions {
  title: string
  subtitle?: string
}

export function svgTruckPicture(c: Chassis, ground: Ground, o: PictureOptions): string {
  const W = 1400, H = 760
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`)
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`)
  out.push(`<text x="24" y="32" font-size="18" font-weight="600" fill="${INK}">${esc(o.title)}</text>`)
  if (o.subtitle) out.push(`<text x="24" y="54" font-size="13" fill="${INK2}">${esc(o.subtitle)}</text>`)

  const p = [0, 0, 0]
  c.toWorld(0, 0, 0, p)
  const ox = p[0], oy = p[1]
  const gz0 = ground.height(ox, oy)
  const h = c.heading
  const fx = Math.cos(h), fy = Math.sin(h), lx = -Math.sin(h), ly = Math.cos(h)
  const along = (x: number, y: number) => (x - ox) * fx + (y - oy) * fy
  const lateral = (x: number, y: number) => (x - ox) * lx + (y - oy) * ly

  // Every contact point (rings aside), placed.
  const n = c.pointBody.length
  const pts: { body: number; z: number; x: number; y: number; wz: number }[] = []
  for (let k = 0; k < n; k++) {
    const body = c.pointBody[k]
    if (body === Body.Ring) continue
    c.pointPlace(k, p)
    pts.push({ body, z: c.pointAt[3 * k + 2], x: p[0], y: p[1], wz: p[2] })
  }
  const wheels: number[][] = []
  for (let i = 0; i < WHEELS; i++) wheels.push(c.wheelPlace(i, [0, 0, 0]) as number[])

  // ---- side view
  const sx0 = 24, sy0 = 80, sw = 820, sh = 560
  const a0 = -5.6, a1 = 6.4
  const scale = sw / (a1 - a0)
  let zlo = Infinity
  for (const w of wheels) zlo = Math.min(zlo, w[2] - TYRE.radius - gz0)
  const zTop = zlo + sh / scale - 0.3
  const SX = (a: number) => sx0 + (a - a0) * scale
  const SY = (z: number) => sy0 + (zTop - z) * scale
  out.push(`<text x="${sx0}" y="${sy0 - 6}" font-size="13" font-weight="600" fill="${INK}">From the left, forward to the right</text>`)
  out.push(`<rect x="${sx0}" y="${sy0}" width="${sw}" height="${sh}" fill="none" stroke="#e7e7e7"/>`)
  // The ground along each wheel track.
  for (const side of [1, -1]) {
    const xs: string[] = []
    for (let a = a0; a <= a1 + 1e-9; a += 0.05) {
      const wx = ox + a * fx + side * AXLE.wheelX * lx, wy = oy + a * fy + side * AXLE.wheelX * ly
      xs.push(`${SX(a).toFixed(1)},${SY(ground.height(wx, wy) - gz0).toFixed(1)}`)
    }
    if (side === 1) out.push(`<polygon points="${SX(a0)},${sy0 + sh} ${xs.join(' ')} ${SX(a1)},${sy0 + sh}" fill="${GROUND_FILL}" stroke="none"/>`)
    out.push(`<polyline points="${xs.join(' ')}" fill="none" stroke="${GROUND}" stroke-width="2"${side === -1 ? ' stroke-dasharray="6 4"' : ''}/>`)
  }
  // Points: the frame and ballast grey, the axles black, the beams in their side's colour.
  for (const q of pts) {
    const colour = q.body === Body.BeamL ? BEAM[0] : q.body === Body.BeamR ? BEAM[1] : q.body >= Body.Axle1 && q.body <= Body.Axle4 ? AXLE_INK : FRAME
    out.push(`<circle cx="${SX(along(q.x, q.y)).toFixed(1)}" cy="${SY(q.wz - gz0).toFixed(1)}" r="1.3" fill="${colour}"/>`)
  }
  // Wheels: the left solid, the right dashed; the beams joining axles 3 and 4 on each side.
  for (let i = 0; i < WHEELS; i++) {
    const w = wheels[i]
    const left = (i & 1) === 0
    out.push(`<circle cx="${SX(along(w[0], w[1])).toFixed(1)}" cy="${SY(w[2] - gz0).toFixed(1)}" r="${(TYRE.radius * scale).toFixed(1)}" fill="none" stroke="${left ? INK : INK2}" stroke-width="${left ? 2 : 1.5}"${left ? '' : ' stroke-dasharray="5 4"'}/>`)
  }
  for (const side of [0, 1]) {
    const a = wheels[4 + side], b = wheels[6 + side]
    out.push(`<line x1="${SX(along(a[0], a[1])).toFixed(1)}" y1="${SY(a[2] - gz0).toFixed(1)}" x2="${SX(along(b[0], b[1])).toFixed(1)}" y2="${SY(b[2] - gz0).toFixed(1)}" stroke="${BEAM[side]}" stroke-width="4" stroke-linecap="round"/>`)
  }
  // Legend.
  const ly0 = sy0 + sh + 22
  out.push(`<line x1="${sx0}" y1="${ly0 - 4}" x2="${sx0 + 26}" y2="${ly0 - 4}" stroke="${GROUND}" stroke-width="2"/><text x="${sx0 + 32}" y="${ly0}" font-size="12" fill="${INK2}">ground, left wheels</text>`)
  out.push(`<line x1="${sx0 + 170}" y1="${ly0 - 4}" x2="${sx0 + 196}" y2="${ly0 - 4}" stroke="${GROUND}" stroke-width="2" stroke-dasharray="6 4"/><text x="${sx0 + 202}" y="${ly0}" font-size="12" fill="${INK2}">ground, right wheels</text>`)
  out.push(`<line x1="${sx0 + 350}" y1="${ly0 - 4}" x2="${sx0 + 376}" y2="${ly0 - 4}" stroke="${BEAM[0]}" stroke-width="4"/><text x="${sx0 + 382}" y="${ly0}" font-size="12" fill="${INK2}">left beam</text>`)
  out.push(`<line x1="${sx0 + 460}" y1="${ly0 - 4}" x2="${sx0 + 486}" y2="${ly0 - 4}" stroke="${BEAM[1]}" stroke-width="4"/><text x="${sx0 + 492}" y="${ly0}" font-size="12" fill="${INK2}">right beam</text>`)
  out.push(`<text x="${sx0 + 580}" y="${ly0}" font-size="12" fill="${INK2}">1 m = ${scale.toFixed(0)} px; dots: the truck's contact points</text>`)

  // ---- from behind, one per axle
  const rx0 = 870, ry0 = 80, rw = 250, rh = 270, gap = 16
  const rs = 62 // px per m
  for (let ax = 0; ax < AXLES; ax++) {
    const bx = rx0 + (ax % 2) * (rw + gap), by = ry0 + Math.floor(ax / 2) * (rh + 60)
    const wl = wheels[2 * ax], wr = wheels[2 * ax + 1]
    const mx = (wl[0] + wr[0]) / 2, my = (wl[1] + wr[1]) / 2
    const mz = Math.min(wl[2], wr[2]) - TYRE.radius
    const zAxle = AXLE.z[ax]
    // Truck's left on the picture's left: screen x grows to the truck's right.
    const X = (x: number, y: number) => bx + rw / 2 - ((x - mx) * lx + (y - my) * ly) * rs
    const Y = (z: number) => by + rh - 40 - (z - mz) * rs
    const worldRoll = (Math.atan2(wl[2] - wr[2], Math.hypot(wl[0] - wr[0], wl[1] - wr[1])) * 180) / Math.PI
    out.push(`<text x="${bx}" y="${by - 6}" font-size="13" font-weight="600" fill="${INK}">Axle ${ax + 1} from behind</text>`)
    out.push(`<rect x="${bx}" y="${by}" width="${rw}" height="${rh}" fill="none" stroke="#e7e7e7"/>`)
    out.push(`<clipPath id="c${ax}"><rect x="${bx}" y="${by}" width="${rw}" height="${rh}"/></clipPath><g clip-path="url(#c${ax})">`)
    // Ground across, under the axle.
    const cut: string[] = []
    const ca = along(mx, my)
    for (let s = -2.2; s <= 2.2 + 1e-9; s += 0.04) {
      const wx = ox + ca * fx + (lateral(mx, my) + s) * lx, wy = oy + ca * fy + (lateral(mx, my) + s) * ly
      cut.push(`${X(wx, wy).toFixed(1)},${Y(ground.height(wx, wy)).toFixed(1)}`)
    }
    out.push(`<polygon points="${bx + rw},${by + rh} ${cut.join(' ')} ${bx},${by + rh}" fill="${GROUND_FILL}" stroke="none"/>`)
    out.push(`<polyline points="${cut.join(' ')}" fill="none" stroke="${GROUND}" stroke-width="2"/>`)
    // The frame's points near this axle, and the axle's (and its beams') own.
    for (const q of pts) {
      const own = q.body === Body.Axle1 + ax || (ax >= 2 && (q.body === Body.BeamL || q.body === Body.BeamR))
      const near = (q.body === Body.Frame || q.body === Body.FrameRear) && Math.abs(q.z - zAxle) < 0.5
      if (!own && !near) continue
      const colour = q.body === Body.BeamL ? BEAM[0] : q.body === Body.BeamR ? BEAM[1] : own ? AXLE_INK : FRAME
      out.push(`<circle cx="${X(q.x, q.y).toFixed(1)}" cy="${Y(q.wz).toFixed(1)}" r="1.4" fill="${colour}"/>`)
    }
    // Tyres: their sections (tread wide, the diameter tall), rolled with the axle.
    for (const w of [wl, wr]) {
      const cx = X(w[0], w[1]), cy = Y(w[2])
      out.push(`<rect x="${(cx - (TYRE.width / 2) * rs).toFixed(1)}" y="${(cy - TYRE.radius * rs).toFixed(1)}" width="${(TYRE.width * rs).toFixed(1)}" height="${(2 * TYRE.radius * rs).toFixed(1)}" rx="8" fill="none" stroke="${INK}" stroke-width="2" transform="rotate(${worldRoll.toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`)
    }
    out.push(`<line x1="${X(wl[0], wl[1]).toFixed(1)}" y1="${Y(wl[2]).toFixed(1)}" x2="${X(wr[0], wr[1]).toFixed(1)}" y2="${Y(wr[2]).toFixed(1)}" stroke="${AXLE_INK}" stroke-width="4" stroke-linecap="round"/>`)
    out.push('</g>')
    const rel = (c.roll[ax] * 180) / Math.PI
    out.push(`<text x="${bx}" y="${by + rh + 18}" font-size="12" fill="${INK2}">to the frame ${f1(rel)}°, to level ${f1(worldRoll)}°</text>`)
    out.push(`<text x="${bx}" y="${by + rh + 34}" font-size="12" fill="${INK2}">loads L ${(c.load[2 * ax] / 1000).toFixed(1)} kN, R ${(c.load[2 * ax + 1] / 1000).toFixed(1)} kN</text>`)
  }
  out.push('</svg>')
  return out.join('\n')
}
