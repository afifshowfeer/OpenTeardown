/**
 * The roads as the tyre meets them: each road of world/export/roads.json rebuilt as the ribbon wb/roads.py draws
 * (one row per 1 m sample, columns across at fractions of the half width, a shoulder, a 5 cm skirt), with the
 * kerbs, pavements and the zone features cut into or laid on the road surface (potholes, ruts, bumps, tables,
 * washboard, puddles, rough gravel and dirt). Pure numbers, no allocation per query: results land in `RoadHit`.
 *
 * How a point finds its place on a ribbon: between rows i and i+1 the mesh's vertices are P + L·half·u (u from -1
 * to 1 across the carriageway) and P + L·(half + e)·side beyond it (e from 0 out over the shoulder), with P, L and
 * half linear from row to row. Solving that bilinear map for (t, u) or (t, e) gives the same point of the same quad
 * the drawn mesh has, so the height is the mesh's own (to the quad's tiny twist).
 */

import { gritAt, roughAt, type Rough } from './roughness.ts'
import type { Feature, RoadJson } from './terrainTypes.ts'
import { length2 } from './lengths.ts'

export const SKIRT = 0.35 // wb/roads.py SKIRT: the ribbon's edge drops this far, 5 cm beyond the verge apron
/**
 * wb/roads.py VERGE: past the shoulder a verge apron rolls over and slopes down before the skirt, so a car off the road
 * drives back up a ramp instead of meeting a lip (the land beside a road is up to 15 cm lower). Pairs: metres past the
 * shoulder's edge, the fall from it.
 */
export const VERGE = [0, 0, 0.3, 0.045, 0.7, 0.17, 1.1, 0.33]
export const APRON = VERGE[VERGE.length - 2]
/** wb/roads.py BACK: how a pavement's back edge slopes down, straight: as far out, so deep. */
export const BACK = [0.8, 0.28]
const SKIRT_W = 0.05
export const OUTER = APRON + SKIRT_W // the skirt's foot sits this far beyond the shoulder's edge
/** layout.KINDS widths: the columns across a carriageway are max(4, ceil(width / 0.5)) (wb/roads.carriageway). */
export const KIND_WIDTH: Record<string, number> = { road: 6.5, mountain: 6.0, street: 7.0, lane: 4.5, track: 4.5, straight: 8.0 }
/** wb/surfaces.SHOULDER: what a road's shoulder is made of. */
export const SHOULDER: Record<string, string> = {
  asphalt: 'gravel', asphalt_worn: 'gravel', broken_asphalt: 'dirt', gravel: 'dirt', dirt: 'dirt',
}
/**
 * Roads the zones rebuilt with their own columns (wb/zones): the pothole lane (12 columns) and the rock garden (a
 * column at the crown) have one on the crown line; the forest trail's rebuilt stretches have [s from, s to, columns]
 * (forest.SECTIONS, snapped to the trail's 1 m rows). A road with an odd column count has no vertex on its crown:
 * its middle column pair is flat, |u| < 1/columns (a few mm lower than the crown formula).
 */
const REBUILT_EVEN = new Set(['pothole_lane', 'rock_garden'])
const SECTIONS: Record<string, [number, number, number][]> = {
  forest_trail: [[100, 190, 36], [420, 500, 9], [555, 605, 18], [686, 722, 36], [1100, 1170, 36]],
}

// Kerb cross-sections (offset beyond the carriageway edge, height over it), as wb/roads._kerb_mesh and
// wb/zones/town.PROFILE draw them; the last point drops to the skirt (a vertical face).
const HAIRPIN_KERB = [0, 0, 0.12, 0.12, 0.30, 0.12]
const STREET_KERB = [0, 0, 0.02, 0.12, 0.15, 0.12, 2.55, 0.168, 2.55 + BACK[0], 0.168 - BACK[1]]

export const ModKind = { Pothole: 0, Rut: 1, Bump: 2, Table: 3, Washboard: 4, Puddle: 5, Mud: 6, Rough: 7 } as const

export interface Mod {
  kind: number
  s0: number
  s1: number
  // shape (meaning by kind)
  cx: number; cy: number; ca: number; sa: number; a: number; b: number
  depth: number; k: number; off: number; width: number; fade: number; length: number; height: number
  ramp: number; amp: number; wave: number; lip: number; sway: number; phase: number; sStart: number; sEnd: number
  poly: Float64Array | null
  rough: Rough | null
  surface: number
}

export interface Kerb { side: number; i0: number; i1: number; prof: number[]; topSurface: number; paveSurface: number; kerbWidth: number }

export interface RoadModel {
  name: string
  kind: string
  index: number
  /** Indices (Terrain's discs) of the junction discs at this road's ends: inside one the disc is the surface, and the
   * road counts only near the rim (wb/roads.carriageway sinks the road's vertices further in under the disc). */
  junctionDiscs?: number[]
  surface: number
  shoulderSurface: number
  cam: number
  sh: number
  n: number
  x: Float64Array; y: Float64Array; z: Float64Array; h: Float64Array; s: Float64Array; lx: Float64Array; ly: Float64Array
  /** Per segment: the flat crown's half extent in u (1/columns when the columns are odd, else 0). */
  chop: Float64Array
  kerbs: Kerb[]
  mods: Mod[]
  /** What its loose shoulders feel like (null: smooth). */
  grit: Rough | null
  from: string
  to: string
  /** The zone the road belongs to (roads.json), or null for the linking roads. */
  zone: number | null
  /** Per segment, a box round its whole ribbon (min x, max x, min y, max y), made on first use: see segmentBoxes. */
  box?: Float64Array
}

/** How far past a segment's corners its box reaches, m: covers the solver's tolerance on t (1e-7 of a segment). */
const BOX_MARGIN = 1e-3

/**
 * A box round each segment's ribbon (carriageway, shoulder, apron and skirt), so evalSegment can turn a point away
 * with four comparisons before solving the bilinear patch (performance: a wheel samples the ground 21 times a step,
 * and most segments in a 4 m grid cell are not under the point). Both of the ribbon's patches are bilinear in their
 * parameters, so they lie within the hull of their corners: the centre line ± the cross vector times the half width
 * plus the shoulder and the skirt, at both rows. Exact: no point the patch would accept is outside.
 */
export function segmentBoxes(r: RoadModel): Float64Array {
  const box = new Float64Array(Math.max(0, r.n - 1) * 4)
  const reach = r.sh + OUTER + 1e-9
  for (let i = 0; i + 1 < r.n; i++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let j = i; j <= i + 1; j++) {
      const w = r.h[j] + reach
      for (const side of [-1, 1]) {
        const x = r.x[j] + side * r.lx[j] * w, y = r.y[j] + side * r.ly[j] * w
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
    box[i * 4] = x0 - BOX_MARGIN
    box[i * 4 + 1] = x1 + BOX_MARGIN
    box[i * 4 + 2] = y0 - BOX_MARGIN
    box[i * 4 + 3] = y1 + BOX_MARGIN
  }
  return box
}

/** Where a query landed on a road (written by evalSegment / roadFormula). */
/** evalSegment's answer. `verge`: the point is on the apron or skirt past the shoulder, not on the road itself. */
export const RoadHit = { z: 0, surface: 0, s: 0, o: 0, t: 0, inside: false, verge: false }
/** Set false while only heights are asked for: what is only a change of surface (mud's outline) is then not looked at. */
export const Ask = { surface: true }

/** invBilinear's answer: t along (rows), w across. */
export const IBR = { t: 0, w: 0 }

/** Solves q = t·B + w·(C + t·D) for (t, w) (the inverse of a bilinear quad map); the root with t nearest [0, 1]. */
export function invBilinear(qx: number, qy: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const a2 = bx * dy - by * dx
  const a1 = bx * cy - by * cx - (qx * dy - qy * dx)
  const a0 = -(qx * cy - qy * cx)
  let t: number
  if (a2 === 0) {
    if (a1 === 0) return false
    t = -a0 / a1
  } else {
    const disc = a1 * a1 - 4 * a2 * a0
    if (disc < 0) return false
    const sq = Math.sqrt(disc)
    const qq = -0.5 * (a1 + (a1 >= 0 ? sq : -sq))
    const t1 = qq / a2
    const t2 = qq !== 0 ? a0 / qq : t1
    const d1 = t1 < 0 ? -t1 : t1 > 1 ? t1 - 1 : 0
    const d2 = t2 < 0 ? -t2 : t2 > 1 ? t2 - 1 : 0
    t = d1 <= d2 ? t1 : t2
  }
  const ex = cx + t * dx, ey = cy + t * dy
  const den = ex * ex + ey * ey
  if (den === 0) return false
  IBR.t = t
  IBR.w = ((qx - t * bx) * ex + (qy - t * by) * ey) / den
  return true
}

export function smoothstep(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return c * c * (3 - 2 * c)
}

function cosFade(s: number, s0: number, s1: number, len: number): number {
  let a = (s - s0) / len, b = (s1 - s) / len
  a = a < 0 ? 0 : a > 1 ? 1 : a
  b = b < 0 ? 0 : b > 1 ? 1 : b
  return (0.5 - 0.5 * Math.cos(Math.PI * a)) * (0.5 - 0.5 * Math.cos(Math.PI * b))
}

export function insidePoly(p: Float64Array, x: number, y: number): boolean {
  let inside = false
  const n = p.length / 2
  let x0 = p[2 * n - 2], y0 = p[2 * n - 1]
  for (let i = 0; i < n; i++) {
    const x1 = p[2 * i], y1 = p[2 * i + 1]
    if ((y1 > y) !== (y0 > y) && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) inside = !inside
    x0 = x1
    y0 = y1
  }
  return inside
}

function emptyMod(kind: number, s0: number, s1: number): Mod {
  return {
    kind, s0, s1, cx: 0, cy: 0, ca: 1, sa: 0, a: 1, b: 1, depth: 0, k: 0, off: 0, width: 0, fade: 1, length: 0,
    height: 0, ramp: 0, amp: 0, wave: 1, lip: 0, sway: 0, phase: 0, sStart: 0, sEnd: 0, poly: null, rough: null, surface: -1,
  }
}

const num = (v: unknown): number => Number(v)

/** Builds one road's model from roads.json (and its kerbs and road features from features.json). */
export function buildRoad(json: RoadJson, index: number, surfaceId: (name: string) => number): RoadModel {
  const pts = json.points
  const n = pts.length
  const x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n), h = new Float64Array(n)
  const s = new Float64Array(n), lx = new Float64Array(n), ly = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    x[i] = pts[i][0]; y[i] = pts[i][1]; z[i] = pts[i][2]; h[i] = pts[i][3] / 2
    if (i > 0) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])
  }
  // Tangents as numpy.gradient: one-sided at the ends, central inside.
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? 0 : i === n - 1 ? n - 2 : i - 1
    const b = i === 0 ? 1 : i === n - 1 ? n - 1 : i + 1
    const k = i === 0 || i === n - 1 ? 1 : 0.5
    const tx = (x[b] - x[a]) * k, ty = (y[b] - y[a]) * k
    const len = Math.max(Math.hypot(tx, ty), 1e-9)
    lx[i] = -ty / len
    ly[i] = tx / len
  }
  const cols = Math.max(4, Math.ceil(KIND_WIDTH[json.kind] / 0.5))
  const chop = new Float64Array(Math.max(n - 1, 1))
  const base = REBUILT_EVEN.has(json.name) || cols % 2 === 0 ? 0 : 1 / cols
  chop.fill(base)
  for (const [a, b, c] of SECTIONS[json.name] ?? []) {
    // Snap to the nearest rows, as forest._section_grid does.
    let ia = 0, ib = 0
    for (let i = 0; i < n; i++) {
      if (Math.abs(s[i] - a) < Math.abs(s[ia] - a)) ia = i
      if (Math.abs(s[i] - b) < Math.abs(s[ib] - b)) ib = i
    }
    for (let i = ia; i < ib; i++) chop[i] = c % 2 === 0 ? 0 : 1 / c
  }
  return {
    name: json.name, kind: json.kind, index, surface: surfaceId(json.surface),
    shoulderSurface: surfaceId(SHOULDER[json.surface] ?? 'dirt'), cam: num(json.camber), sh: num(json.shoulder), n,
    x, y, z, h, s, lx, ly, chop, kerbs: [], mods: [], grit: null, from: json.from, to: json.to,
    zone: json.zone === null || json.zone === undefined || json.zone === '' ? null : Number(json.zone),
  }
}

/** The row of `r` nearest to (px, py) as the kerb's inner edge on `side`. */
function kerbRow(r: RoadModel, side: number, px: number, py: number): number {
  let best = 0, bd = Infinity
  for (let i = 0; i < r.n; i++) {
    const ex = r.x[i] + r.lx[i] * r.h[i] * side, ey = r.y[i] + r.ly[i] * r.h[i] * side
    const d = (ex - px) ** 2 + (ey - py) ** 2
    if (d < bd) { bd = d; best = i }
  }
  return best
}

/** A road's kerb from its feature (wb/roads.hairpin_kerbs, street_edges): consecutive rows on one side. */
export function addKerb(r: RoadModel, f: Feature, surfaceId: (name: string) => number): void {
  const side = f.side === 'left' ? 1 : -1
  const pts = f.points as number[][]
  const i0 = kerbRow(r, side, pts[0][0], pts[0][1])
  const i1 = Math.min(i0 + pts.length - 1, r.n - 1)
  const street = r.kind === 'street'
  r.kerbs.push({
    side, i0, i1, prof: street ? STREET_KERB : HAIRPIN_KERB, kerbWidth: num(f.width),
    topSurface: surfaceId('concrete'), paveSurface: surfaceId('pavement'),
  })
}

/** A zone feature that changes the road's surface (or only what it is made of). Null if not one. */
export function roadMod(r: RoadModel, f: Feature, surfaceId: (name: string) => number): Mod | null {
  const k = f.kind
  if (k === 'pothole') {
    const m = emptyMod(ModKind.Pothole, num(f.s) - f.radii[0] * 1.5 - 1, num(f.s) + f.radii[0] * 1.5 + 1)
    m.cx = f.centre[0]; m.cy = f.centre[1]; m.ca = Math.cos(f.yaw); m.sa = Math.sin(f.yaw)
    m.a = f.radii[0]; m.b = f.radii[1]; m.depth = f.depth; m.k = f.floor_scale
    m.surface = surfaceId(f.floor_surface ?? 'gravel')
    return m
  }
  if (k === 'rut') {
    const [s0, s1] = f.s as unknown as [number, number]
    const m = emptyMod(ModKind.Rut, s0, s1)
    m.sStart = s0; m.sEnd = s1
    m.off = f.offset; m.width = f.width; m.depth = f.depth; m.fade = f.fade
    m.lip = f.lip; m.sway = f.sway; m.phase = f.phase
    return m
  }
  if (k === 'speed_bump' || k === 'speed_table') {
    const m = emptyMod(k === 'speed_bump' ? ModKind.Bump : ModKind.Table, num(f.s) - f.length / 2 - 1, num(f.s) + f.length / 2 + 1)
    m.cx = f.centre[0]; m.cy = f.centre[1]; m.ca = f.axis[0]; m.sa = f.axis[1]
    m.length = f.length; m.height = f.height; m.width = f.width
    m.a = f.radius ?? 0 // the arc's radius (bump)
    m.ramp = f.ramp ?? 0
    return m
  }
  if (k === 'washboard') {
    const m = emptyMod(ModKind.Washboard, f.s_start, f.s_end)
    m.sStart = f.s_start; m.sEnd = f.s_end; m.amp = f.amplitude; m.wave = f.wavelength; m.fade = f.fade
    return m
  }
  if (k === 'puddle') {
    const reach = Math.max(f.radii[0], f.radii[1]) * 1.2 + 1
    const m = emptyMod(ModKind.Puddle, num(f.s) - reach, num(f.s) + reach)
    m.cx = f.centre[0]; m.cy = f.centre[1]; m.ca = Math.cos(f.yaw); m.sa = Math.sin(f.yaw)
    m.a = f.radii[0]; m.b = f.radii[1]; m.depth = f.depth
    m.surface = surfaceId(f.floor_surface ?? 'mud')
    return m
  }
  if (k === 'mud') {
    const reach = Math.max(f.radii[0], f.radii[1]) * 1.4 + 1
    const m = emptyMod(ModKind.Mud, num(f.s) - reach, num(f.s) + reach)
    const out = f.outline as number[][]
    m.poly = new Float64Array(out.length * 2)
    out.forEach((p, i) => { m.poly![2 * i] = p[0]; m.poly![2 * i + 1] = p[1] })
    m.surface = surfaceId('mud')
    return m
  }
  return null
}

/** A stretch of rough ground on the road (roughness.ts). */
export function roughMod(r: Rough): Mod {
  const m = emptyMod(ModKind.Rough, r.s0, r.s1)
  m.rough = r
  return m
}

const bump = (t: number) => (t > -1 && t < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * t) : 0)

/** A rut's change of height at (s, o): wb/ruts.py `dz`, a soft groove about a wandering middle, a low bank each side. */
export function rutShape(m: Pick<Mod, 'sStart' | 'sEnd' | 'off' | 'width' | 'depth' | 'fade' | 'lip' | 'sway' | 'phase'>, s: number, o: number): number {
  // Well clear of it (the two sines add up to 1.4): most of the road.
  const reach = 0.925 * m.width + 1.4 * m.sway
  if (o - m.off > reach || m.off - o > reach) return 0
  const a = 2 * Math.PI * s
  const middle = m.off + m.sway * (Math.sin(a / 19 + m.phase) + 0.4 * Math.sin(a / 7.3 + 2.1 * m.phase))
  const e = Math.abs(o - middle) / (m.width / 2)
  if (e >= 1.85) return 0
  const f = smoothstep((s - m.sStart) / m.fade) * smoothstep((m.sEnd - s) / m.fade) * (0.85 + 0.15 * Math.sin(a / 5.3 + 3 * m.phase))
  return f * (m.lip * bump((e - 1.3) / 0.55) - m.depth * bump(e))
}

/** Adds the road's features at (s, o; x, y) to RoadHit.z (and may change RoadHit.surface). */
function applyMods(r: RoadModel, s: number, o: number, half: number, px: number, py: number): void {
  const mods = r.mods
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i]
    if (s < m.s0 || s > m.s1) continue
    switch (m.kind) {
      case ModKind.Pothole: {
        const dx = px - m.cx, dy = py - m.cy
        const u = dx * m.ca + dy * m.sa, v = -dx * m.sa + dy * m.ca
        const rho = length2(u / m.a, v / m.b)
        if (rho < 1) {
          const q = (1 - rho) / (1 - m.k)
          RoadHit.z -= m.depth * (q > 1 ? 1 : q)
          RoadHit.surface = m.surface
        }
        break
      }
      case ModKind.Rut:
        RoadHit.z += rutShape(m, s, o)
        break
      case ModKind.Bump:
      case ModKind.Table: {
        const dx = px - m.cx, dy = py - m.cy
        const d = Math.abs(dx * m.ca + dy * m.sa)
        const l = Math.abs(-dx * m.sa + dy * m.ca)
        if (d <= m.length / 2 && l <= m.width / 2) {
          if (m.kind === ModKind.Bump) RoadHit.z += Math.sqrt(Math.max(m.a * m.a - d * d, 0)) - (m.a - m.height)
          else {
            const top = m.length / 2 - m.ramp
            RoadHit.z += d <= top ? m.height : (m.height * (m.length / 2 - d)) / m.ramp
          }
        }
        break
      }
      case ModKind.Washboard: {
        if (s >= m.sStart && s <= m.sEnd) {
          let g = (half + r.sh - Math.abs(o)) / r.sh
          g = g < 0 ? 0 : g > 1 ? 1 : g
          RoadHit.z += m.amp * Math.sin((2 * Math.PI * (s - m.sStart)) / m.wave) * cosFade(s, m.sStart, m.sEnd, m.fade) * g
        }
        break
      }
      case ModKind.Rough: {
        const g = (half + r.sh - Math.abs(o)) / r.sh
        if (g > 0) RoadHit.z += roughAt(m.rough!, s, o) * (g < 1 ? g : 1)
        break
      }
      case ModKind.Puddle: {
        const dx = px - m.cx, dy = py - m.cy
        const u = dx * m.ca + dy * m.sa, v = -dx * m.sa + dy * m.ca
        const rho = length2(u / m.a, v / m.b)
        if (rho < 1) {
          RoadHit.z -= (m.depth * (1 + Math.cos(Math.PI * rho))) / 2
          RoadHit.surface = m.surface
        }
        break
      }
      case ModKind.Mud:
        if (Ask.surface && insidePoly(m.poly!, px, py)) RoadHit.surface = m.surface
        break
    }
  }
}

/** Kerb cross-section height at e (beyond the carriageway edge), or -Infinity past its outer face. */
function kerbProfile(prof: number[], e: number): number {
  const last = prof.length - 2
  if (e > prof[last] + 1e-6) return -Infinity
  for (let j = 2; j <= last; j += 2) {
    if (e <= prof[j]) {
      const e0 = prof[j - 2], e1 = prof[j]
      return e1 > e0 ? prof[j - 1] + ((prof[j + 1] - prof[j - 1]) * (e - e0)) / (e1 - e0) : prof[j + 1]
    }
  }
  return prof[last + 1]
}

/**
 * The drawn surface of road `r`'s segment i (rows i, i+1) at (px, py), with its kerbs and features. Returns false
 * when the point is not on that segment's ribbon (carriageway, shoulder and skirt).
 */
export function evalSegment(r: RoadModel, i: number, px: number, py: number): boolean {
  const box = (r.box ??= segmentBoxes(r))
  const b = i * 4
  if (px < box[b] || px > box[b + 1] || py < box[b + 2] || py > box[b + 3]) return false
  const x0 = r.x[i], y0 = r.y[i], x1 = r.x[i + 1], y1 = r.y[i + 1]
  const lx0 = r.lx[i], ly0 = r.ly[i], lx1 = r.lx[i + 1], ly1 = r.ly[i + 1]
  const h0 = r.h[i], h1 = r.h[i + 1]
  const bx = x1 - x0, by = y1 - y0
  const cx = lx0 * h0, cy = ly0 * h0
  if (!invBilinear(px - x0, py - y0, bx, by, cx, cy, lx1 * h1 - cx, ly1 * h1 - cy)) return false
  let t = IBR.t
  const u = IBR.w
  if (t < -1e-7 || t > 1 + 1e-7) return false
  let e = 0
  let side = 0
  if (u > 1 || u < -1) {
    side = u > 0 ? 1 : -1
    const ax = x0 + lx0 * h0 * side, ay = y0 + ly0 * h0 * side
    const ex = x1 + lx1 * h1 * side - ax, ey = y1 + ly1 * h1 * side - ay
    if (!invBilinear(px - ax, py - ay, ex, ey, lx0 * side, ly0 * side, (lx1 - lx0) * side, (ly1 - ly0) * side)) return false
    t = IBR.t
    e = IBR.w
    if (t < -1e-7 || t > 1 + 1e-7 || e > r.sh + OUTER + 1e-9) return false
    if (e < 0) e = 0
  }
  const zc = r.z[i] + t * (r.z[i + 1] - r.z[i])
  const half = h0 + t * (h1 - h0)
  const zEdge = zc - r.cam * half
  let z: number
  let surf: number
  if (side === 0) {
    const au = u < 0 ? -u : u
    const ch = r.chop[i]
    z = zc - r.cam * half * (au > ch ? au : ch)
    surf = r.surface
  } else {
    const sh = r.sh
    const fall = 0.02 + 0.04 * sh
    if (sh > 0 && e <= sh) z = zEdge - (fall * e) / sh
    else {
      const zIn = sh > 0 ? zEdge - fall : zEdge
      const a = e - sh
      if (a > APRON) z = zIn - VERGE[VERGE.length - 1] - (SKIRT * (a - APRON)) / SKIRT_W
      else {
        let k = 2
        while (a > VERGE[k]) k += 2
        z = zIn - VERGE[k - 1] - ((VERGE[k + 1] - VERGE[k - 1]) * (a - VERGE[k - 2])) / (VERGE[k] - VERGE[k - 2])
      }
    }
    surf = r.shoulderSurface
    for (let k = 0; k < r.kerbs.length; k++) {
      const kb = r.kerbs[k]
      if (kb.side !== side || i < kb.i0 || i >= kb.i1) continue
      const dz = kerbProfile(kb.prof, e)
      if (dz !== -Infinity && zEdge + dz >= z) {
        z = zEdge + dz
        surf = e <= kb.kerbWidth ? kb.topSurface : kb.paveSurface
      }
    }
  }
  const s = r.s[i] + t * (r.s[i + 1] - r.s[i])
  const o = side === 0 ? u * half : side * (half + e)
  if (side !== 0 && r.grit && e < r.sh && surf === r.shoulderSurface) z += gritAt(r.grit, s, r.s[r.n - 1], side, e, r.sh)
  RoadHit.z = z
  RoadHit.surface = surf
  RoadHit.s = s
  RoadHit.o = o
  RoadHit.t = t
  RoadHit.inside = true
  RoadHit.verge = side !== 0 && e > r.sh
  if (r.mods.length) applyMods(r, s, o, half, px, py)
  return true
}

/**
 * The road's surface formula (wb/roads._surface_z, with its features) at (px, py), wherever the point is: projected
 * on segment i's centreline. For things built on the road's formula beyond its ribbon (the rock garden's rocks).
 */
export function roadFormula(r: RoadModel, i: number, px: number, py: number): void {
  const x0 = r.x[i], y0 = r.y[i]
  const bx = r.x[i + 1] - x0, by = r.y[i + 1] - y0
  const L2 = bx * bx + by * by
  let t = ((px - x0) * bx + (py - y0) * by) / L2
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const lx = r.lx[i] + t * (r.lx[i + 1] - r.lx[i]), ly = r.ly[i] + t * (r.ly[i + 1] - r.ly[i])
  const ll = length2(lx, ly)
  const o = ((px - x0 - t * bx) * lx + (py - y0 - t * by) * ly) / ll
  const half = r.h[i] + t * (r.h[i + 1] - r.h[i])
  const zc = r.z[i] + t * (r.z[i + 1] - r.z[i])
  const ao = Math.abs(o)
  const beyond = ao - half
  RoadHit.z = zc - r.cam * Math.min(ao, half) - (beyond > 0 ? 0.02 + 0.04 * beyond : 0)
  RoadHit.surface = r.surface
  RoadHit.s = r.s[i] + t * (r.s[i + 1] - r.s[i])
  RoadHit.o = o
  RoadHit.t = t
  RoadHit.inside = beyond <= r.sh + OUTER
  if (r.mods.length) applyMods(r, RoadHit.s, o, half, px, py)
}
