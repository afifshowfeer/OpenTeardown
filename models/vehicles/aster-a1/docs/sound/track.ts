/** One moment of the listening test, as the simulation drove it (record.ts): each list has one figure a frame, `rate` a second. */
export interface Track {
  id: string
  name: string
  what: string
  rate: number
  rpm: number[]
  /** 0 off, 1 turning over on the starter, 2 running. */
  state: number[]
  /** The torque burning makes and what the crank gets after friction, N·m; accelerator 0 to 1. */
  combustion: number[]
  torque: number[]
  throttle: number[]
  /** Road speed, m/s; the gearbox's input shaft, rpm; the gear's name. */
  speed: number[]
  input: number[]
  gear: string[]
  /** The tyres, 0 to 1 (sim/sound.ts): squeal, loose ground, gravel's rattle, road roar, wind; stones that hit the arches. */
  squeal: number[]
  crunch: number[]
  rattle: number[]
  road: number[]
  wind: number[]
  hits: number[]
  /** Surface under the wheels (world/export/surface.json). */
  surface: number
  /** What happened, at its frame: `out` and `in` the gear lever, `limiter`. */
  events: [number, string][]
}
