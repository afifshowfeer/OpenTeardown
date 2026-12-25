/**
 * Packs a state object of a fixed shape into a Float64Array and unpacks it into another object of the same shape, in
 * place (perf revamp phase 6: the simulation's frame crosses from its worker to the page this way, every frame, with
 * nothing made on either side). The shape is read once from a sample:
 *
 * - numbers, booleans, strings, null and undefined: two slots each, a tag and the value (a string goes as its place in a
 *   dictionary both sides keep: new strings travel beside the buffer, rarely; a field may change type, as a gear that is
 *   a number or 'N');
 * - typed arrays: their values, at the sample's length;
 * - plain objects: their fields, recursively, in the sample's order;
 * - arrays of objects (`lists`, by path): a count and up to `max` items of the template's shape.
 *
 * Numbers are copied exactly (Float64), so what is unpacked is what was packed to the last digit.
 *
 * Moved from the car's pack at the join (TRUCK.md phase 5): it carries nothing of either vehicle. The car's worker
 * (aster-a1 carWorkerCore.ts) and the truck's (titan truckWorkerCore.ts) both pack their frames with it.
 */

type Tagged = number | boolean | string | null | undefined
type Slot =
  | { kind: 'scalar'; path: string[]; at: number }
  | { kind: 'typed'; path: string[]; at: number; length: number }
  | { kind: 'list'; path: string[]; at: number; max: number; item: FramePacker }

const T_NUMBER = 0, T_FALSE = 1, T_TRUE = 2, T_STRING = 3, T_NULL = 4, T_UNDEFINED = 5

const isTyped = (v: unknown): v is Float64Array | Float32Array | Int32Array | Int8Array | Uint8Array | Uint16Array | Int16Array | Uint32Array =>
  ArrayBuffer.isView(v) && !(v instanceof DataView)

/** The strings both sides know, by number; the packing side adds to it and hands over what is new. */
export class Dictionary {
  readonly words: string[] = []
  private readonly ids = new Map<string, number>()
  /** Words added since the last `taken()`. */
  private sent = 0
  id(word: string) {
    let id = this.ids.get(word)
    if (id === undefined) {
      id = this.words.length
      this.words.push(word)
      this.ids.set(word, id)
    }
    return id
  }
  /** The words added since last asked (null when none): they go with the buffer. */
  taken(): string[] | null {
    if (this.sent === this.words.length) return null
    const out = this.words.slice(this.sent)
    this.sent = this.words.length
    return out
  }
  /** The unpacking side: the words that came with a buffer. */
  add(words: string[]) {
    for (const w of words) this.id(w)
    this.sent = this.words.length
  }
}

export class FramePacker {
  readonly slots: Slot[] = []
  /** Float64 values a packed object takes. */
  readonly size: number
  readonly dict: Dictionary

  /**
   * `sample`: an object of the shape to pack. `lists`: the arrays of objects in it, by dotted path, with the most items
   * kept and an item of their shape (`template`).
   */
  constructor(sample: object, lists: Record<string, { max: number; template: object }> = {}, dict = new Dictionary()) {
    this.dict = dict
    let at = 0
    const walk = (o: Record<string, unknown>, path: string[]) => {
      for (const key of Object.keys(o)) {
        const v = o[key]
        const p = [...path, key]
        const list = lists[p.join('.')]
        if (list) {
          const item = new FramePacker(list.template, {}, dict)
          this.slots.push({ kind: 'list', path: p, at, max: list.max, item })
          at += 1 + list.max * item.size
        } else if (isTyped(v)) {
          this.slots.push({ kind: 'typed', path: p, at, length: v.length })
          at += v.length
        } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
          walk(v as Record<string, unknown>, p)
        } else if (typeof v === 'function') {
          continue
        } else if (Array.isArray(v)) {
          throw new Error(`framePack: ${p.join('.')} is an array: name it in lists`)
        } else {
          this.slots.push({ kind: 'scalar', path: p, at })
          at += 2
        }
      }
    }
    walk(sample as Record<string, unknown>, [])
    this.size = at
  }

  /** Writes `o` into `out` from `offset`. */
  pack(o: object, out: Float64Array, offset = 0) {
    for (const s of this.slots) {
      const v = get(o, s.path)
      const at = offset + s.at
      if (s.kind === 'scalar') this.packScalar(v as Tagged, out, at)
      else if (s.kind === 'typed') {
        const a = v as ArrayLike<number>
        for (let i = 0; i < s.length; i++) out[at + i] = a[i]
      } else {
        const a = v as object[]
        const n = Math.min(a.length, s.max)
        out[at] = n
        for (let i = 0; i < n; i++) s.item.pack(a[i], out, at + 1 + i * s.item.size)
        // The unused items cleared, so a buffer holds the same numbers whatever it held before (buffers go round).
        out.fill(0, at + 1 + n * s.item.size, at + 1 + s.max * s.item.size)
      }
    }
  }

  /**
   * Writes what `src` holds from `offset` into `o`, in place (list items are reused objects of the template's shape;
   * `lists` false leaves the lists alone, for a reader that takes them with `appendList`).
   */
  unpack(src: Float64Array, o: object, offset = 0, lists = true) {
    for (const s of this.slots) {
      const at = offset + s.at
      if (s.kind === 'scalar') set(o, s.path, this.unpackScalar(src, at))
      else if (s.kind === 'typed') {
        const a = get(o, s.path) as { [i: number]: number }
        for (let i = 0; i < s.length; i++) a[i] = src[at + i]
      } else if (lists) {
        const a = get(o, s.path) as object[]
        const n = src[at]
        a.length = 0
        const pool = (this.pools ??= new Map()).get(s) ?? []
        this.pools.set(s, pool)
        for (let i = 0; i < n; i++) {
          const item = (pool[i] ??= s.item.blank())
          s.item.unpack(src, item, at + 1 + i * s.item.size)
          a.push(item)
        }
      }
    }
  }

  /** Reads the list at `path` from `src` and appends its items to `into` as new objects (for events kept across frames). */
  appendList(src: Float64Array, path: string, into: object[], offset = 0) {
    const s = this.slots.find((x) => x.kind === 'list' && x.path.join('.') === path) as Extract<Slot, { kind: 'list' }> | undefined
    if (!s) return
    const at = offset + s.at
    for (let i = 0; i < src[at]; i++) {
      const item = s.item.blank()
      s.item.unpack(src, item, at + 1 + i * s.item.size)
      into.push(item)
    }
  }

  private pools?: Map<Slot, object[]>

  /** An object of this shape with every value empty. */
  blank(): Record<string, unknown> {
    const o: Record<string, unknown> = {}
    for (const s of this.slots) {
      const v = s.kind === 'typed' ? new Float64Array(s.length) : s.kind === 'list' ? [] : 0
      let at = o
      for (let i = 0; i < s.path.length - 1; i++) at = (at[s.path[i]] ??= {}) as Record<string, unknown>
      at[s.path[s.path.length - 1]] = v
    }
    return o
  }

  private packScalar(v: Tagged, out: Float64Array, at: number) {
    if (typeof v === 'number') { out[at] = T_NUMBER; out[at + 1] = v }
    else if (typeof v === 'string') { out[at] = T_STRING; out[at + 1] = this.dict.id(v) }
    else if (v === true) { out[at] = T_TRUE; out[at + 1] = 0 }
    else if (v === false) { out[at] = T_FALSE; out[at + 1] = 0 }
    else if (v === null) { out[at] = T_NULL; out[at + 1] = 0 }
    else { out[at] = T_UNDEFINED; out[at + 1] = 0 }
  }

  private unpackScalar(src: Float64Array, at: number): Tagged {
    switch (src[at]) {
      case T_NUMBER: return src[at + 1]
      case T_STRING: return this.dict.words[src[at + 1]]
      case T_TRUE: return true
      case T_FALSE: return false
      case T_NULL: return null
      default: return undefined
    }
  }
}

function get(o: object, path: string[]): unknown {
  let v: unknown = o
  for (const k of path) v = (v as Record<string, unknown>)[k]
  return v
}

function set(o: object, path: string[], value: unknown) {
  let at = o as Record<string, unknown>
  for (let i = 0; i < path.length - 1; i++) at = at[path[i]] as Record<string, unknown>
  at[path[path.length - 1]] = value
}
