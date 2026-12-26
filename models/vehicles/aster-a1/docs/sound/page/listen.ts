/**
 * The listening test: one moment, one place, and the sounds to choose between, switched without losing the place in the moment.
 * A is the game's sound today (recorded from it, today.ts); B, C and D are worked out here (worker.ts), in parts, so the
 * sliders are real. Loudness is matched (levels.json, ../page.mjs) so that none wins by being louder.
 */
import { RECIPES, STEMS, type Place, type Samples } from '../voice.ts'
import type { Track } from '../track.ts'

interface Clip { aac: string }
interface Data {
  tracks: Track[]
  samples: Record<keyof Samples, string>
  today: Record<string, Clip>
  real: Record<string, Clip>
  levels: Record<string, number>
  worker: string
}
const data = JSON.parse(document.getElementById('data')!.textContent!) as Data
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const SOUNDS = [
  { id: 'today', key: 'A', name: 'Today', what: 'What the game plays now: nearly one pure note' },
  ...RECIPES.map((r) => ({ id: r.id, key: r.name[0], name: r.name.slice(3), what: r.what })),
]
const REAL = { id: 'car', key: 'R', name: 'A real three', what: 'A one-litre Peugeot 107, only to compare: another engine, a microphone close by' }
const SLIDERS = [
  ['exhaust', 'Exhaust', 'The note from the tailpipe, and the crackle in D'],
  ['weight', 'Weight', 'The low push of each firing through the body'],
  ['intake', 'Intake', 'The growl of the air drawn in, with your foot down'],
  ['mech', 'Engine ticking', 'Injectors, tappets, chain and pumps'],
  ['tyres', 'Tyres and road', 'Road, wind, gravel and squeal'],
] as const
type Slider = (typeof SLIDERS)[number][0]

const state = {
  sound: 'real', moment: 'start', place: 'outside' as Place, volume: 80,
  mix: Object.fromEntries(SOUNDS.map((s) => [s.id, { exhaust: 100, weight: 100, intake: 100, mech: 100, tyres: 100 }])) as Record<string, Record<Slider, number>>,
}
const KEEP = 'aster-a1-listening-test'
try {
  const was = JSON.parse(localStorage.getItem(KEEP) ?? 'null') as typeof state | null
  if (was && SOUNDS.some((s) => s.id === was.sound) && data.tracks.some((t) => t.id === was.moment)) {
    state.sound = was.sound
    state.moment = was.moment
    state.place = was.place === 'cab' ? 'cab' : 'outside'
    state.volume = Number(was.volume) || 80
    for (const s of SOUNDS) for (const [k] of SLIDERS) if (Number.isFinite(was.mix?.[s.id]?.[k])) state.mix[s.id][k] = was.mix[s.id][k]
  }
} catch { /* no storage: start fresh */ }
const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify(state)) } catch { /* fine */ } }

// Sound: the graph is made at the first press, as browsers want.
const bytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
let worker: Worker | null = null
const jobs = new Map<string, (x: Float32Array[]) => void>()
function theWorker() {
  if (worker) return worker
  worker = new Worker(URL.createObjectURL(new Blob([data.worker], { type: 'text/javascript' })))
  worker.onmessage = ({ data: m }) => {
    jobs.get(m.job)?.(m.out)
    jobs.delete(m.job)
  }
  worker.onerror = () => say('This browser could not work the sound out. Try Chrome, Edge or Safari, up to date.')
  const samples = Object.fromEntries(Object.entries(data.samples).map(([k, b]) => [k, Float32Array.from(new Int16Array(bytes(b).buffer), (v) => v / 32768)]))
  worker.postMessage({ tracks: data.tracks, samples })
  return worker
}

/** A sound ready to play: one buffer, or one for each stem. */
type Loaded = AudioBuffer[]
const made = new Map<string, Promise<Loaded>>()
const ready = new Set<string>()
const nameOf = (sound: string, moment: string, place: Place) => `${sound} ${moment} ${place}`
function load(ctx: BaseAudioContext, sound: string, moment: string, place: Place): Promise<Loaded> {
  const name = nameOf(sound, moment, place)
  let p = made.get(name)
  if (p) {
    // Used last: dropped last.
    made.delete(name)
    made.set(name, p)
    return p
  }
  const clip = sound === 'today' ? data.today[`${moment} ${place}`] : sound === REAL.id ? data.real[moment] : null
  p = clip
    ? ctx.decodeAudioData(bytes(clip.aac).buffer).then((b) => [b])
    : new Promise<Float32Array[]>((r) => {
      jobs.set(name, r)
      theWorker().postMessage({ job: name, recipe: sound, moment, place, rate: ctx.sampleRate })
    }).then((x) => STEMS.map((_, i) => {
      const b = ctx.createBuffer(2, x[2 * i].length, ctx.sampleRate)
      b.copyToChannel(x[2 * i] as Float32Array<ArrayBuffer>, 0)
      b.copyToChannel(x[2 * i + 1] as Float32Array<ArrayBuffer>, 1)
      return b
    }))
  made.set(name, p)
  void p.then(() => ready.add(name))
  // A phone has little memory: about 20 MB each.
  while (made.size > 9) {
    const old = made.keys().next().value!
    made.delete(old)
    ready.delete(old)
  }
  return p
}

/** The silence an AAC encoder puts first, s. */
const AAC_LEAD = 2112 / 48000

interface Playing { sources: AudioBufferSourceNode[]; out: GainNode; stems: Partial<Record<Slider, GainNode>> }
/** Starts a sound `at` seconds into its moment. The candidates go through the game's own limiter; the recordings already have. */
function start(ctx: BaseAudioContext, to: AudioNode, sound: string, place: Place, bufs: Loaded, at: number, fade = 0.03): Playing {
  const t = ctx.currentTime + (fade ? 0.02 : 0), out = ctx.createGain(), stems: Playing['stems'] = {}
  out.gain.setValueAtTime(0, t)
  out.gain.linearRampToValueAtTime(data.levels[`${sound} ${place}`] ?? 1, t + fade)
  let into: AudioNode = out
  if (bufs.length > 1) {
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.15
    limit.connect(out)
    into = limit
  }
  out.connect(to)
  const sources = bufs.map((b, i) => {
    const s = ctx.createBufferSource()
    s.buffer = b
    s.loop = true
    const k = STEMS[i] as Slider
    if (bufs.length > 1 && k in state.mix[sound]) {
      const g = ctx.createGain()
      g.gain.value = (state.mix[sound][k] / 100) ** 1.5
      s.connect(g).connect(into)
      stems[k] = g
    } else s.connect(into)
    // A recording starts after the encoder's lead-in, and loops over the moment's own length.
    const lead = bufs.length > 1 ? 0 : AAC_LEAD, long = bufs.length > 1 ? b.duration : b.duration - 2 * lead
    s.loopStart = lead
    s.loopEnd = lead + long
    s.start(t, lead + (at % long))
    return s
  })
  return { sources, out, stems }
}

let ctx: AudioContext | null = null, master: GainNode, playing: Playing | null = null
/** When the moment's start was, on the audio clock; or where it stands, paused. */
let zero = 0, paused = 0, wanted = 0
const track = () => data.tracks.find((t) => t.id === state.moment)!
const length = () => track().rpm.length / track().rate
const where = () => (playing && ctx ? Math.max(0, ctx.currentTime - zero) % length() : paused)

function stop(fade = 0.03) {
  if (!playing || !ctx) return
  const { out, sources } = playing, t = ctx.currentTime
  out.gain.cancelScheduledValues(t)
  out.gain.setTargetAtTime(0, t + 0.02, fade / 3)
  for (const s of sources) s.stop(t + 0.25)
  playing = null
}

async function play() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })
    master = ctx.createGain()
    master.gain.value = (state.volume / 100) ** 2
    master.connect(ctx.destination)
  }
  if (ctx.state !== 'running') void ctx.resume()
  const turn = ++wanted, { sound, moment, place } = state, name = nameOf(sound, moment, place)
  if (!ready.has(name)) {
    busy(true)
    show()
  }
  const bufs = await load(ctx, sound, moment, place)
  if (turn !== wanted) return
  busy(false)
  const at = where()
  stop()
  playing = start(ctx, master, sound, place, bufs, at)
  zero = ctx.currentTime + 0.02 - at
  show()
  frame()
  // The others at this moment, so that switching is at once.
  for (const s of SOUNDS) if (turn === wanted) await load(ctx, s.id, moment, place)
}
function pause() {
  wanted++
  paused = where()
  stop()
  busy(false)
  show()
}

// The page.
const FACE = { start: 'Start and rev', away: 'Pull away', pull: 'Full load', shift: 'Gear changes', lift: 'Off the pedal', cruise: 'Cruise', bend: 'Hard bend', gravel: 'Gravel' } as Record<string, string>
$('moments').innerHTML = data.tracks.map((t) => `<button id="m-${t.id}" type="button">${FACE[t.id] ?? t.name}</button>`).join('')
$('sounds').innerHTML = [...SOUNDS, REAL].map((s) => `<button id="s-${s.id}" type="button"><b>${s.key}</b><span><strong>${s.name}</strong><small>${s.what}</small></span></button>`).join('')
$('sliders').innerHTML = SLIDERS.map(([k, n, w]) => `<label for="x-${k}"><span><strong>${n}</strong><output id="o-${k}" for="x-${k}"></output></span><input id="x-${k}" type="range" min="0" max="200" step="5"><small>${w}</small></label>`).join('')
const say = (s: string) => { $('note').textContent = s }
const busy = (on: boolean) => document.body.classList.toggle('busy', on)

const EVENTS: Record<string, string> = { out: 'Out of gear', in: 'In gear', limiter: 'Rev limiter' }
function draw() {
  const t = track(), svg = $('chart'), W = svg.clientWidth || 600, H = svg.clientHeight || 220, n = t.rpm.length
  const top = 62, x = (i: number) => (i / (n - 1)) * W, y = (v: number) => H - 26 - (v / 6600) * (H - 26 - top)
  const line = (a: number[], f: (v: number) => number) => a.reduce((s, v, i) => (i % 3 && i !== n - 1 ? s : `${s}${s ? 'L' : 'M'}${x(i).toFixed(1)} ${f(v).toFixed(1)}`), '')
  const load = t.combustion.map((v) => Math.max(0, v) / 125), slide = t.squeal.map((v) => 0.5 * v)
  const fill = (a: number[]) => `${line(a, (v) => H - 26 - v * (H - 26 - top))}L${W} ${H - 26}L0 ${H - 26}Z`
  const rows = [-1e9, -1e9, -1e9, -1e9]
  const marks: string[] = []
  let last = ''
  for (const [f, e] of t.events) {
    const label = EVENTS[e]
    if (!label || (e === 'limiter' && last === label)) continue
    last = label
    const w = label.length * 7.2 + 14, at = Math.min(x(f), W - w)
    const row = rows.findIndex((r) => r < at)
    if (row < 0) continue
    rows[row] = at + w
    marks.push(`<path class="mark" d="M${x(f).toFixed(1)} ${row * 19 + 8}V${H - 26}"/><text x="${(at + 5).toFixed(1)}" y="${row * 19 + 13}">${label}</text>`)
  }
  const grid = [2000, 4000, 6000].map((v) => `<path class="grid" d="M0 ${y(v).toFixed(1)}H${W}"/><text class="scale" x="${W - 4}" y="${(y(v) - 5).toFixed(1)}" text-anchor="end">${v.toLocaleString('en')} rpm</text>`).join('')
  const secs = Array.from({ length: Math.floor(n / t.rate / 2) + 1 }, (_, i) => `<text class="scale" x="${Math.max(2, Math.min(W - 22, x(i * 2 * t.rate)))}" y="${H - 8}">${i * 2} s</text>`).join('')
  svg.innerHTML = `<path class="load" d="${fill(load)}"/><path class="hold" d="${fill(slide)}"/>${grid}${marks.join('')}<path class="revs" d="${line(t.rpm, y)}"/>${secs}<path id="head" d="M0 0V${H - 26}"/>`
  put()
}
function put() {
  const h = document.getElementById('head'), i = Math.min(track().rpm.length - 1, Math.floor(where() * track().rate)), t = track()
  h?.setAttribute('transform', `translate(${((where() / length()) * $('chart').clientWidth).toFixed(1)} 0)`)
  $('now').textContent = `${Math.round(t.rpm[i]).toLocaleString('en')} rpm, ${t.gear[i] === 'N' ? 'neutral' : `gear ${t.gear[i]}`}, ${Math.round(Math.abs(t.speed[i]) * 3.6)} km/h`
}
let drawing = false
function frame() {
  if (drawing) return
  drawing = true
  const go = () => {
    put()
    if (playing) requestAnimationFrame(go)
    else drawing = false
  }
  go()
}

function pick() {
  const s = SOUNDS.find((v) => v.id === state.sound)
  if (!s) return ''
  const m = state.mix[s.id], turned = SLIDERS.filter(([k]) => m[k] !== 100).map(([k, n]) => `${n.toLowerCase()} ${m[k]} %`)
  return `${s.key}, ${s.name.toLowerCase()}${turned.length ? `, with ${turned.join(', ')}` : ''}`
}
function show() {
  for (const t of data.tracks) $(`m-${t.id}`).setAttribute('aria-pressed', String(t.id === state.moment))
  for (const s of [...SOUNDS, REAL]) $(`s-${s.id}`).setAttribute('aria-pressed', String(s.id === state.sound))
  $<HTMLButtonElement>(`s-${REAL.id}`).disabled = !data.real[state.moment]
  for (const p of ['outside', 'cab']) $(`p-${p}`).setAttribute('aria-pressed', String(p === state.place))
  $('what').textContent = `${track().what}.`
  const on = playing !== null
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
  $('play').classList.toggle('on', on)
  const m = state.mix[state.sound], fixed = !m || state.sound === 'today'
  $<HTMLFieldSetElement>('mixer').disabled = fixed
  $('fixed').textContent = fixed ? 'A recording has no parts to turn up: pick B, C or D.' : `These change ${SOUNDS.find((s) => s.id === state.sound)!.key} only. 100 % is as proposed.`
  for (const [k] of SLIDERS) {
    const v = m?.[k] ?? 100
    $<HTMLInputElement>(`x-${k}`).value = String(v)
    $(`x-${k}`).style.setProperty('--at', `${v / 2}%`)
    $(`o-${k}`).textContent = `${v} %`
  }
  $<HTMLInputElement>('volume').value = String(state.volume)
  $('volume').style.setProperty('--at', `${state.volume}%`)
  $('pick').textContent = pick() || 'Choose A, B, C or D above'
  $<HTMLButtonElement>('copy').disabled = !pick()
}

const again = () => {
  keep()
  if (playing || document.body.classList.contains('busy')) void play()
  else show()
}
const choose = (id: string) => {
  state.sound = id
  keep()
  void play()
}
for (const s of [...SOUNDS, REAL]) $(`s-${s.id}`).onclick = () => choose(s.id)
for (const t of data.tracks) $(`m-${t.id}`).onclick = () => {
  state.moment = t.id
  if (state.sound === REAL.id && !data.real[t.id]) state.sound = 'real'
  paused = 0
  stop()
  keep()
  draw()
  void play()
}
for (const p of ['outside', 'cab'] as Place[]) $(`p-${p}`).onclick = () => {
  state.place = p
  again()
}
$('play').onclick = () => (playing ? pause() : void play())
$('chart').onclick = (e) => {
  const r = $('chart').getBoundingClientRect(), to = ((e.clientX - r.left) / r.width) * length()
  if (playing) {
    stop()
    paused = to
    void play()
  } else {
    paused = to
    put()
  }
}
for (const [k] of SLIDERS) $(`x-${k}`).oninput = (e) => {
  const v = Number((e.target as HTMLInputElement).value)
  state.mix[state.sound][k] = v
  if (ctx) playing?.stems[k]?.gain.setTargetAtTime((v / 100) ** 1.5, ctx.currentTime, 0.02)
  keep()
  show()
}
$('reset').onclick = () => {
  Object.assign(state.mix[state.sound], { exhaust: 100, weight: 100, intake: 100, mech: 100, tyres: 100 })
  if (ctx && playing) for (const g of Object.values(playing.stems)) g.gain.setTargetAtTime(1, ctx.currentTime, 0.02)
  keep()
  show()
}
$('volume').oninput = (e) => {
  state.volume = Number((e.target as HTMLInputElement).value)
  if (ctx) master.gain.setTargetAtTime((state.volume / 100) ** 2, ctx.currentTime, 0.02)
  keep()
  show()
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(`My pick for the A1's sound: ${pick()}`)
    say('Copied. Paste it in the chat.')
  } catch { say('This browser does not let the page copy: write the line above in the chat.') }
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const s = SOUNDS.find((v) => v.key.toLowerCase() === e.key.toLowerCase())
  if (s) choose(s.id)
  else if (e.key === ' ' && !(e.target as HTMLElement).matches('button')) {
    e.preventDefault()
    $('play').click()
  }
})
const sized = new ResizeObserver(draw)
sized.observe($('chart'))
show()

/** For ../page.mjs: one sound, moment and place through the page's own graph, offline. */
Object.assign(globalThis, {
  __mix: async (sound: string, moment: string, place: Place) => {
    const t = data.tracks.find((k) => k.id === moment)!, off = new OfflineAudioContext(2, Math.floor((t.rpm.length / t.rate) * 48000), 48000)
    start(off, off.destination, sound, place, await load(off, sound, moment, place), 0, 0)
    const b = await off.startRendering()
    return [b.getChannelData(0), b.getChannelData(1)]
  },
  /** Loudness as the ear weighs it (ITU-R BS.1770's filter, no gate), LUFS, and the peak. */
  __loud: async (sound: string, moments: string[], place: Place) => {
    let e = 0, n = 0, peak = 0
    for (const m of moments) {
      const [l, r] = await (globalThis as unknown as { __mix: (s: string, m: string, p: Place) => Promise<Float32Array[]> }).__mix(sound, m, place)
      for (const x of [l, r]) for (const v of x) peak = Math.max(peak, Math.abs(v))
      const off = new OfflineAudioContext(2, l.length, 48000), b = off.createBuffer(2, l.length, 48000), s = off.createBufferSource()
      b.copyToChannel(l as Float32Array<ArrayBuffer>, 0)
      b.copyToChannel(r as Float32Array<ArrayBuffer>, 1)
      const shelf = new BiquadFilterNode(off, { type: 'highshelf', frequency: 1500, gain: 4 }), cut = new BiquadFilterNode(off, { type: 'highpass', frequency: 38, Q: -6 })
      s.buffer = b
      s.connect(shelf).connect(cut).connect(off.destination)
      s.start()
      const w = await off.startRendering()
      for (let c = 0; c < 2; c++) for (const v of w.getChannelData(c)) e += v * v
      n += l.length
    }
    return { lufs: -0.69 + 10 * Math.log10(e / n), peak }
  },
})
