/**
 * The bug recorder (task 10, phase 0; PERF_PHYSICS_REVAMP decision 3): keeps what is needed to play the last 15 s or more
 * of a drive back exactly, so any fall through the ground, launch or NaN the player meets can become a test.
 *
 * It wraps a `TestDrive`'s own methods (`update`, `advance`, `reset`, `ignition`, `selectGear`, `setSpeed`), so whoever
 * drives it (the store, the fuzz driver, a test) is recorded without knowing: each call goes into a log with the inputs,
 * time scale and pause as they were when it was made. Every `SNAPSHOT_EVERY` seconds of simulated time it takes a
 * snapshot of the whole simulation's state (every number in it, private ones too); the log is kept from the oldest
 * snapshot held. A recording is that snapshot, the log since, and a snapshot of the end, so playing it back can check that
 * it came out the same to the last digit (`play`). It holds plain numbers and arrays only: `JSON.stringify` it to save,
 * `revive` it after `JSON.parse`.
 *
 * What is not the simulation's own state is left out of a snapshot: the ground, the car's geometry and the tables made
 * from it, the published frame and the movables' specs (all fixed, or rewritten from the state each step). No 3D code.
 */

import type { DriveInputs, TestDrive } from './testDrive.ts'

/** Seconds of simulated time between snapshots, and how many are kept (so 15 to 20 s are always held). */
export const SNAPSHOT_EVERY = 5
export const SNAPSHOTS_KEPT = 4

/**
 * Properties that are not state: shared with the world or the model, or worked out again from the state (the car's body
 * shell and axles, mass.ts, from the model; three of the cooling system's figures, cooling.ts, in every step). `points` is
 * the body's outline (the model's), except on a solid (a wall's points are its shape: kept).
 */
const SKIP = new Set(['ground', 'geometry', 'tables', 'frame', 'points', 'specs', 'shell', 'axles', 'fansTurn', 'airIn', 'heatLost'])
const skip = (obj: object, key: string) => SKIP.has(key) && !(key === 'points' && 'shape' in obj)

/** A number, string or boolean; a typed array; an array or object of those. Non-finite numbers are kept as `{ $n }`. */
export type Packed = number | string | boolean | null | { $t: string; v: (number | string)[] } | { $n: string } | Packed[] | { [k: string]: Packed }

type Entry =
  | { k: 'u'; dt: number; i: number[]; s: number; p: boolean }
  | { k: 'a'; dt: number; i: number[]; s: number; p: boolean }
  | { k: 'reset'; a: number[] }
  | { k: 'ignition'; i: number[] }
  | { k: 'gear'; g: string | number; i: number[] }
  | { k: 'speed'; a: number[] }

export interface Recording {
  kind: string
  version: 1
  /** When, and anything the saver wants to say (where on the island, the watchdog's event, the device). */
  date: string
  note: Record<string, Packed>
  start: Packed
  log: Entry[]
  end: Packed
}

/** Packs a value (and everything in it) into plain numbers and arrays. */
export function pack(value: unknown, depth = 0): Packed {
  if (depth > 12) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : { $n: String(value) }
  if (typeof value === 'string' || typeof value === 'boolean' || value === null || value === undefined) return value ?? null
  if (ArrayBuffer.isView(value)) {
    const a = value as unknown as ArrayLike<number> & { constructor: { name: string } }
    const v: (number | string)[] = new Array(a.length)
    for (let i = 0; i < a.length; i++) v[i] = Number.isFinite(a[i]) ? a[i] : String(a[i])
    return { $t: a.constructor.name, v }
  }
  if (Array.isArray(value)) return value.map((x) => pack(x, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, Packed> = {}
    for (const key of Object.keys(value)) {
      if (skip(value, key)) continue
      const x = (value as Record<string, unknown>)[key]
      if (typeof x === 'function') continue
      out[key] = pack(x, depth + 1)
    }
    return out
  }
  return null
}

const num = (x: number | string) => (typeof x === 'number' ? x : Number(x))
const isTyped = (p: unknown): p is { $t: string; v: (number | string)[] } => !!p && typeof p === 'object' && '$t' in p
const isOdd = (p: unknown): p is { $n: string } => !!p && typeof p === 'object' && '$n' in p

/** A packed value back as fresh numbers, arrays and objects (typed arrays as their own kind). */
export function unpack(p: Packed): unknown {
  if (p === null || typeof p !== 'object') return p
  if (isOdd(p)) return Number(p.$n)
  if (isTyped(p)) {
    const make = TYPED[p.$t] ?? Float64Array
    return make.from(p.v, num)
  }
  if (Array.isArray(p)) return p.map(unpack)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) out[k] = unpack(v)
  return out
}

const TYPED: Record<string, { from(a: ArrayLike<number | string>, f: (x: number | string) => number): ArrayLike<number> }> = {
  Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray,
}

/**
 * Writes a packed state back into the live object it was taken from: numbers and strings assigned, typed arrays filled in
 * place, objects walked. An array of objects is filled with fresh copies (so a list the simulation holds of the world's
 * solids gets copies, never writes into the world's own).
 */
export function restore(target: Record<string, unknown>, p: Packed) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || isTyped(p) || isOdd(p)) return
  for (const [key, v] of Object.entries(p)) {
    const cur = target[key]
    if (ArrayBuffer.isView(cur) && isTyped(v)) {
      const a = cur as unknown as { [i: number]: number; length: number }
      for (let i = 0; i < a.length && i < v.v.length; i++) a[i] = num(v.v[i])
    } else if (Array.isArray(cur) && Array.isArray(v)) {
      const plain = v.every((x) => x === null || typeof x !== 'object' || isOdd(x))
      if (plain || cur.length !== v.length || cur.some((x) => x === null || typeof x !== 'object' || ArrayBuffer.isView(x))) {
        cur.length = 0
        for (const x of v) cur.push(unpack(x))
      } else {
        for (let i = 0; i < v.length; i++) {
          const fresh = unpack(v[i])
          cur[i] = fresh
        }
      }
    } else if (cur && typeof cur === 'object' && !ArrayBuffer.isView(cur) && v && typeof v === 'object' && !isTyped(v) && !isOdd(v) && !Array.isArray(v)) {
      restore(cur as Record<string, unknown>, v)
    } else if (v === null || typeof v !== 'object' || isOdd(v)) {
      target[key] = unpack(v)
    } else {
      target[key] = unpack(v)
    }
  }
}

/** The whole simulation's state. */
export const snapshot = (td: TestDrive): Packed => pack(td)

/** The inputs as a row: throttle, brake, clutch, handbrake, steer, abs. */
const row = (i: DriveInputs) => [i.throttle, i.brake, i.clutch, i.handbrake, i.steer, i.abs ? 1 : 0]
const setRow = (i: DriveInputs, r: number[]) => {
  i.throttle = r[0]; i.brake = r[1]; i.clutch = r[2]; i.handbrake = r[3]; i.steer = r[4]; i.abs = r[5] === 1
}

/** Records a `TestDrive` from now on. One recorder a simulation. */
export class Recorder {
  readonly td: TestDrive
  private shots: { time: number; state: Packed; at: number }[] = []
  private log: Entry[] = []
  /** Log entries dropped from the front so far (so `at` in `shots` stays an index into the whole drive's log). */
  private dropped = 0
  private nextShot = 0
  private depth = 0

  constructor(td: TestDrive) {
    this.td = td
    const t = td as unknown as Record<string, (...a: unknown[]) => unknown>
    const wrap = (name: string, entry: (...a: unknown[]) => Entry) => {
      const own = t[name].bind(td)
      t[name] = (...a: unknown[]) => {
        // Only the outermost call is the caller's: `update` runs `advance`, `setSpeed` may be inside a rolling start.
        if (this.depth === 0) {
          if (name === 'update' || name === 'advance') this.maybeShoot()
          this.log.push(entry(...a))
        }
        this.depth++
        try {
          return own(...a)
        } finally {
          this.depth--
        }
      }
    }
    wrap('update', (dt) => ({ k: 'u', dt: dt as number, i: row(td.inputs), s: td.timeScale, p: td.paused }))
    wrap('advance', (dt) => ({ k: 'a', dt: dt as number, i: row(td.inputs), s: td.timeScale, p: td.paused }))
    wrap('reset', (x, y, h) => ({ k: 'reset', a: [x as number, y as number, h as number] }))
    wrap('ignition', () => ({ k: 'ignition', i: row(td.inputs) }))
    wrap('selectGear', (g) => ({ k: 'gear', g: g as string | number, i: row(td.inputs) }))
    wrap('setSpeed', (v) => ({ k: 'speed', a: [v as number] }))
    this.maybeShoot()
  }

  /** A snapshot now and then, before a step; older ones and the log before them are let go. */
  private maybeShoot() {
    if (this.td.time < this.nextShot) return
    this.nextShot = this.td.time + SNAPSHOT_EVERY
    this.shots.push({ time: this.td.time, state: snapshot(this.td), at: this.dropped + this.log.length })
    if (this.shots.length > SNAPSHOTS_KEPT) {
      this.shots.shift()
      const keep = this.shots[0].at - this.dropped
      this.log.splice(0, keep)
      this.dropped += keep
    }
  }

  /** Seconds of the drive held now. */
  get seconds() {
    return this.shots.length ? this.td.time - this.shots[0].time : 0
  }

  /** The drive held, from the oldest snapshot to now, with the state now to check the playback against. */
  take(kind: string, note: Record<string, Packed> = {}): Recording {
    const first = this.shots[0]
    return {
      kind,
      version: 1,
      date: new Date().toISOString(),
      note: { ...note, seconds: this.seconds },
      start: first.state,
      log: this.log.slice(first.at - this.dropped),
      end: snapshot(this.td),
    }
  }
}

/** Puts a recording's start into `td` (made on the same ground and geometry) and runs its log. Returns `td`. */
export function play(rec: Recording, td: TestDrive, each?: (td: TestDrive, index: number) => void) {
  restore(td as unknown as Record<string, unknown>, rec.start)
  for (let n = 0; n < rec.log.length; n++) {
    const e = rec.log[n]
    switch (e.k) {
      case 'u':
      case 'a':
        setRow(td.inputs, e.i)
        td.timeScale = e.s
        td.paused = e.p
        if (e.k === 'u') td.update(e.dt)
        else td.advance(e.dt)
        break
      case 'reset': td.reset(e.a[0], e.a[1], e.a[2]); break
      case 'ignition': setRow(td.inputs, e.i); td.ignition(); break
      case 'gear': setRow(td.inputs, e.i); td.selectGear(e.g as never); break
      case 'speed': td.setSpeed(e.a[0]); break
    }
    each?.(td, n)
  }
  return td
}

/**
 * Where two packed states differ: the first few paths and values, empty when they are the same to the last digit.
 * `end` of a recording against `snapshot(td)` after `play`.
 */
export function differences(a: Packed, b: Packed, path = '', out: string[] = [], most = 8): string[] {
  if (out.length >= most) return out
  if (a === b) return out
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    if (!(typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b))) out.push(`${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
    return out
  }
  if (isTyped(a) && isTyped(b)) {
    for (let i = 0; i < Math.max(a.v.length, b.v.length) && out.length < most; i++) {
      if (a.v[i] !== b.v[i]) out.push(`${path}[${i}]: ${a.v[i]} vs ${b.v[i]}`)
    }
    return out
  }
  if (isOdd(a) && isOdd(b)) return a.$n === b.$n ? out : (out.push(`${path}: ${a.$n} vs ${b.$n}`), out)
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) differences((a as Record<string, Packed>)[k] ?? null, (b as Record<string, Packed>)[k] ?? null, `${path}.${k}`, out, most)
  return out
}
