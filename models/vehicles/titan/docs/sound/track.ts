/** One moment of the listening test, as the simulation drove it (record.ts): each list has one figure a frame, `rate` a second. */
export interface Track {
  id: string
  name: string
  what: string
  rate: number
  rpm: number[]
  /** The torque burning makes, N·m; boost, bar; accelerator 0 to 1; the engine brake's torque, N·m, and its stalk 0 to 3. */
  combustion: number[]
  boost: number[]
  throttle: number[]
  brakeTorque: number[]
  stalk: number[]
  /** Road speed, m/s; the gearbox's input shaft, rpm; the gear's name. */
  speed: number[]
  input: number[]
  gear: string[]
  /** Mean wheel load, N. */
  load: number[]
  /** The mechanisms' sounds (SoundEvents), at their frame. */
  events: [number, Record<string, number>][]
}
