/**
 * A small SVG line-plot writer for the bench (no dependency): one y axis per plot (two measures of different scale make
 * two plots), series coloured in a fixed order from the dataviz skill's validated default palette on a white surface,
 * 2 px lines, recessive grid, a legend for two or more series and the series' names at their line ends when there are
 * four or fewer. A static picture for docs/bench/: no hover layer.
 */

export interface Series {
  name: string
  x: ArrayLike<number>
  y: ArrayLike<number>
  /** Draw dashed (a target or a reference line). */
  dashed?: boolean
}

export interface PlotOptions {
  title: string
  subtitle?: string
  xLabel: string
  yLabel: string
  series: Series[]
  width?: number
  height?: number
  /** Fixed ranges; otherwise from the data, rounded out to nice ticks. */
  xRange?: [number, number]
  yRange?: [number, number]
  /** Horizontal reference lines, labelled at the right. */
  marks?: { y: number; label: string }[]
}

/** Categorical slots in order (light surface): blue, orange, aqua, yellow, magenta, green, violet, red. */
export const SERIES_COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const INK = '#191919'
const INK2 = '#666666'
const GRID = '#e7e7e7'
const AXIS = '#c2c2c2'
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

function niceStep(span: number, target: number) {
  const raw = span / Math.max(1, target)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag
}

function niceRange(lo: number, hi: number, target: number): [number, number, number] {
  if (!(hi > lo)) {
    hi = lo + 1
    lo -= 1
  }
  const step = niceStep(hi - lo, target)
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step]
}

function fmt(v: number, step: number) {
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  return v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d })
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function svgPlot(o: PlotOptions): string {
  if (o.series.length > SERIES_COLOURS.length) throw new Error(`At most ${SERIES_COLOURS.length} series in one plot; split it`)
  const W = o.width ?? 900
  const H = o.height ?? 440
  const top = o.subtitle ? 64 : 46
  const legendH = o.series.length >= 2 ? 26 : 0
  const endLabels = o.series.length <= 4
  const left = 70
  const right = endLabels ? 130 : 24
  const bottom = 52 + legendH
  const pw = W - left - right
  const ph = H - top - bottom

  let xlo = Infinity, xhi = -Infinity, ylo = Infinity, yhi = -Infinity
  for (const s of o.series) {
    for (let i = 0; i < s.x.length; i++) {
      const x = s.x[i], y = s.y[i]
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      xlo = Math.min(xlo, x); xhi = Math.max(xhi, x)
      ylo = Math.min(ylo, y); yhi = Math.max(yhi, y)
    }
  }
  for (const m of o.marks ?? []) { ylo = Math.min(ylo, m.y); yhi = Math.max(yhi, m.y) }
  const [x0, x1, xs] = o.xRange ? [...o.xRange, niceStep(o.xRange[1] - o.xRange[0], 8)] : niceRange(xlo, xhi, 8)
  const [y0, y1, ys] = o.yRange ? [...o.yRange, niceStep(o.yRange[1] - o.yRange[0], 6)] : niceRange(ylo, yhi, 6)
  const X = (x: number) => left + ((x - x0) / (x1 - x0)) * pw
  const Y = (y: number) => top + ph - ((y - y0) / (y1 - y0)) * ph

  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`)
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`)
  out.push(`<text x="${left}" y="24" font-size="16" font-weight="600" fill="${INK}">${esc(o.title)}</text>`)
  if (o.subtitle) out.push(`<text x="${left}" y="44" font-size="12" fill="${INK2}">${esc(o.subtitle)}</text>`)

  // Grid and ticks.
  for (let v = y0; v <= y1 + ys * 1e-6; v += ys) {
    const y = Y(v).toFixed(1)
    out.push(`<line x1="${left}" x2="${left + pw}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`)
    out.push(`<text x="${left - 8}" y="${y}" font-size="11" fill="${INK2}" text-anchor="end" dominant-baseline="middle">${fmt(v, ys)}</text>`)
  }
  for (let v = x0; v <= x1 + xs * 1e-6; v += xs) {
    const x = X(v).toFixed(1)
    out.push(`<line x1="${x}" x2="${x}" y1="${top}" y2="${top + ph}" stroke="${GRID}" stroke-width="1"/>`)
    out.push(`<text x="${x}" y="${top + ph + 18}" font-size="11" fill="${INK2}" text-anchor="middle">${fmt(v, xs)}</text>`)
  }
  out.push(`<line x1="${left}" x2="${left + pw}" y1="${Y(Math.max(y0, Math.min(y1, 0))).toFixed(1)}" y2="${Y(Math.max(y0, Math.min(y1, 0))).toFixed(1)}" stroke="${AXIS}" stroke-width="1"/>`)
  out.push(`<text x="${left + pw / 2}" y="${top + ph + 40}" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.xLabel)}</text>`)
  out.push(`<text transform="translate(18 ${top + ph / 2}) rotate(-90)" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.yLabel)}</text>`)

  // Reference lines.
  for (const m of o.marks ?? []) {
    const y = Y(m.y).toFixed(1)
    out.push(`<line x1="${left}" x2="${left + pw}" y1="${y}" y2="${y}" stroke="${INK2}" stroke-width="1" stroke-dasharray="4 4"/>`)
    out.push(`<text x="${left + pw + 6}" y="${y}" font-size="11" fill="${INK2}" dominant-baseline="middle">${esc(m.label)}</text>`)
  }

  // Lines, thinned to about two points a pixel.
  out.push(`<clipPath id="plot"><rect x="${left}" y="${top - 2}" width="${pw}" height="${ph + 4}"/></clipPath>`)
  const ends: { y: number; name: string; colour: string }[] = []
  o.series.forEach((s, k) => {
    const colour = SERIES_COLOURS[k]
    const every = Math.max(1, Math.floor(s.x.length / (pw * 2)))
    const pts: string[] = []
    let last = -1
    for (let i = 0; i < s.x.length; i++) {
      if (i % every !== 0 && i !== s.x.length - 1) continue
      if (!Number.isFinite(s.x[i]) || !Number.isFinite(s.y[i])) continue
      pts.push(`${X(s.x[i]).toFixed(1)},${Y(s.y[i]).toFixed(1)}`)
      last = i
    }
    out.push(`<polyline clip-path="url(#plot)" points="${pts.join(' ')}" fill="none" stroke="${colour}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.dashed ? ' stroke-dasharray="6 4"' : ''}/>`)
    if (last >= 0) ends.push({ y: Math.max(top, Math.min(top + ph, Y(s.y[last]))), name: s.name, colour })
  })

  // End labels, pushed apart so they do not overlap.
  if (endLabels) {
    ends.sort((a, b) => a.y - b.y)
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14
    for (const e of ends) {
      out.push(`<rect x="${left + pw + 6}" y="${(e.y - 1).toFixed(1)}" width="10" height="2" rx="1" fill="${e.colour}"/>`)
      out.push(`<text x="${left + pw + 20}" y="${e.y.toFixed(1)}" font-size="11" fill="${INK}" dominant-baseline="middle">${esc(e.name)}</text>`)
    }
  }

  // Legend.
  if (legendH) {
    let x = left
    const y = H - 16
    o.series.forEach((s, k) => {
      out.push(`<rect x="${x}" y="${y - 5}" width="14" height="3" rx="1.5" fill="${SERIES_COLOURS[k]}"/>`)
      out.push(`<text x="${x + 20}" y="${y - 3}" font-size="12" fill="${INK}" dominant-baseline="middle">${esc(s.name)}</text>`)
      x += 34 + s.name.length * 6.6
    })
  }
  out.push('</svg>')
  return out.join('\n')
}

export interface BarOptions {
  title: string
  subtitle?: string
  xLabel: string
  yLabel: string
  /** The groups along the x axis, in order. */
  groups: string[]
  /** One series per colour, a value for each group (NaN: no column). */
  series: { name: string; values: ArrayLike<number>; /** Printed once above the series' first column (default: the name). */ label?: string }[]
  width?: number
  height?: number
  yRange?: [number, number]
}

/**
 * Grouped columns: one group per x category, one column per series in the fixed colour order, columns at most 24 px
 * wide with a 2 px surface gap between neighbours, rounded 4 px at the data end and square at the baseline (zero), a
 * legend, and each series' short label printed once, above the first column it draws.
 */
export function svgBars(o: BarOptions): string {
  if (o.series.length > SERIES_COLOURS.length) throw new Error(`At most ${SERIES_COLOURS.length} series in one plot; split it`)
  const W = o.width ?? 900
  const H = o.height ?? 440
  const top = (o.subtitle ? 64 : 46) + 16
  const legendH = o.series.length >= 2 ? 26 : 0
  const left = 70
  const right = 24
  const bottom = 52 + legendH
  const pw = W - left - right
  const ph = H - top - bottom
  let lo = 0, hi = 0
  for (const s of o.series) for (let i = 0; i < s.values.length; i++) if (Number.isFinite(s.values[i])) { lo = Math.min(lo, s.values[i]); hi = Math.max(hi, s.values[i]) }
  // A whisker below zero (a column of -0.01) does not open a negative band.
  if (lo > -0.01 * hi) lo = 0
  const labelled = new Array<boolean>(o.series.length).fill(false)
  const [y0, y1, ys] = o.yRange ? [...o.yRange, niceStep(o.yRange[1] - o.yRange[0], 6)] : niceRange(lo, hi, 6)
  const Y = (y: number) => top + ph - ((y - y0) / (y1 - y0)) * ph
  const band = pw / o.groups.length
  const n = o.series.length
  const gap = 2
  const bw = Math.min(24, (band * 0.75 - gap * (n - 1)) / n)
  const groupW = n * bw + (n - 1) * gap

  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`)
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`)
  out.push(`<text x="${left}" y="24" font-size="16" font-weight="600" fill="${INK}">${esc(o.title)}</text>`)
  if (o.subtitle) out.push(`<text x="${left}" y="44" font-size="12" fill="${INK2}">${esc(o.subtitle)}</text>`)
  for (let v = y0; v <= y1 + ys * 1e-6; v += ys) {
    const y = Y(v).toFixed(1)
    out.push(`<line x1="${left}" x2="${left + pw}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`)
    out.push(`<text x="${left - 8}" y="${y}" font-size="11" fill="${INK2}" text-anchor="end" dominant-baseline="middle">${fmt(v, ys)}</text>`)
  }
  const base = Y(Math.max(y0, Math.min(y1, 0)))
  o.groups.forEach((g, gi) => {
    const gx = left + band * gi + (band - groupW) / 2
    out.push(`<text x="${(left + band * (gi + 0.5)).toFixed(1)}" y="${top + ph + 18}" font-size="11" fill="${INK2}" text-anchor="middle">${esc(g)}</text>`)
    o.series.forEach((s, k) => {
      const v = s.values[gi]
      if (!Number.isFinite(v)) return
      const x = gx + k * (bw + gap)
      const yv = Y(v)
      const h = Math.abs(base - yv)
      if (h < 0.5) return
      const r = Math.min(4, h, bw / 2)
      // A path square at the baseline and rounded at the data end (up for positive values, down for negative).
      const up = yv < base
      const yEnd = yv, yBase = base
      const d = up
        ? `M${x.toFixed(1)},${yBase.toFixed(1)} V${(yEnd + r).toFixed(1)} Q${x.toFixed(1)},${yEnd.toFixed(1)} ${(x + r).toFixed(1)},${yEnd.toFixed(1)} H${(x + bw - r).toFixed(1)} Q${(x + bw).toFixed(1)},${yEnd.toFixed(1)} ${(x + bw).toFixed(1)},${(yEnd + r).toFixed(1)} V${yBase.toFixed(1)} Z`
        : `M${x.toFixed(1)},${yBase.toFixed(1)} V${(yEnd - r).toFixed(1)} Q${x.toFixed(1)},${yEnd.toFixed(1)} ${(x + r).toFixed(1)},${yEnd.toFixed(1)} H${(x + bw - r).toFixed(1)} Q${(x + bw).toFixed(1)},${yEnd.toFixed(1)} ${(x + bw).toFixed(1)},${(yEnd - r).toFixed(1)} V${yBase.toFixed(1)} Z`
      out.push(`<path d="${d}" fill="${SERIES_COLOURS[k]}"/>`)
      if (!labelled[k]) {
        labelled[k] = true
        const ty = up ? yv - 6 : base - 6
        out.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${ty.toFixed(1)}" font-size="10" fill="${INK}" text-anchor="middle">${esc(s.label ?? s.name)}</text>`)
      }
    })
  })
  out.push(`<line x1="${left}" x2="${left + pw}" y1="${base.toFixed(1)}" y2="${base.toFixed(1)}" stroke="${AXIS}" stroke-width="1"/>`)
  out.push(`<text x="${left + pw / 2}" y="${top + ph + 40}" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.xLabel)}</text>`)
  out.push(`<text transform="translate(18 ${top + ph / 2}) rotate(-90)" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.yLabel)}</text>`)
  if (legendH) {
    let x = left
    const y = H - 16
    o.series.forEach((s, k) => {
      out.push(`<rect x="${x}" y="${y - 9}" width="10" height="10" rx="2" fill="${SERIES_COLOURS[k]}"/>`)
      out.push(`<text x="${x + 16}" y="${y - 3}" font-size="12" fill="${INK}" dominant-baseline="middle">${esc(s.name)}</text>`)
      x += 30 + s.name.length * 6.6
    })
  }
  out.push('</svg>')
  return out.join('\n')
}
