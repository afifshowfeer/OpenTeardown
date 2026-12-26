/**
 * Piecewise-linear lookup in a table of points (spec.ts's curves), clamped at both ends. No allocation.
 * `xs` must rise.
 */
export function lookup(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length
  if (x <= xs[0]) return ys[0]
  if (x >= xs[n - 1]) return ys[n - 1]
  let i = 1
  while (xs[i] < x) i++
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1])
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t
}

export const RPM = 60 / (2 * Math.PI)
