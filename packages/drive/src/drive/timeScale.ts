/** The time scales a test drive's slow-motion key steps through (shared at the join, TRUCK.md phase 5). */
export const TIME_SCALES = [1, 0.25, 0.1]
export const nextTimeScale = (now: number) => TIME_SCALES[(TIME_SCALES.indexOf(now) + 1) % TIME_SCALES.length]
