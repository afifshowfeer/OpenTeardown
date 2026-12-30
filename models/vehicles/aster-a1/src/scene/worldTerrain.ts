import { BatchedMesh, BufferAttribute, Group, Matrix4, Mesh, type BufferGeometry, type DataTexture, type Material } from 'three'
import { loadGlb, type Chunk, type WorldManifest } from './worldData.ts'
import { Retries } from './retries.ts'
import { inView, type View } from './worldScatter.ts'
import { arrival, drawnBands, morphBands, morphTargets, morphWeight, Surface, type ChunkMesh, type MorphBand, type MorphTargets } from './terrainMorph.ts'

/**
 * The island's ground: 576 chunks of 64 m, each drawn at one of five levels of detail by its distance from the
 * camera (world.json terrain.lod_rule), with ONE BatchedMesh per level, so the terrain costs about five draw calls
 * however many chunks are shown.
 *
 * Levels 2-4 (4, 8, 16 m) come in three files loaded at the start and stay in their batches; a chunk's level is
 * a visibility switch. Levels 0 and 1 (1 and 2 m) come in pages of 4 x 4 chunks and are kept in a few reusable slots of
 * their batches. A chunk is never switched to a finer level before that level's page is in: until then it stays at the
 * finest level that is. Positions are in the chunk's 2.5 mm units; each instance's matrix carries the node's translation
 * and scale.
 *
 * Nothing is seen building (perf revamp phase 5):
 * - **Levels blend** (terrainMorph.ts): past its band's edge a chunk slides as a whole towards its next coarser level, and
 *   switches once it is drawn exactly as that level; coming back it takes the finer level `LEAD` m further out, where both
 *   look the same. Inside its band a chunk is drawn as it always was. How far each chunk has gone goes to the shader as its
 *   batch colour's red.
 * - **Pages come by time, not distance:** each is asked for when the camera, going as it goes, will need it within `AHEAD`
 *   seconds (or is within `PREFETCH` m of needing it), soonest first, so a fast car asks earlier. The start's pages are in
 *   before the loading screen goes (`startReady`).
 * - **Work is spread:** a page's blend targets are worked out a chunk at a time within a few milliseconds a frame (`tick`).
 * - Decoded pages are kept by how recently they were used, as many as the device's memory allows; the service worker keeps
 *   the files, so a road driven twice is not downloaded twice.
 */

/** Metres past a band before a chunk drops to a coarser level, so it does not flicker on the edge. */
const HYSTERESIS = 4
/** A chunk takes the finer level this far before the band's edge, m (more than STEP: never drawn coarse inside its band). */
const LEAD = 3
/**
 * The levels are chosen again each time the camera has gone this far, m: less than LEAD, so a chunk still takes the finer level
 * before its band. The blends are worked out every frame (`blend`), so this does not make them move in steps.
 */
const STEP = 2
/** Pages are fetched when the camera will need them within this many seconds at its speed and heading. */
const AHEAD = 4
/** ...or when it is this close to needing them, m, whatever its speed (turning round, starting off). */
const PREFETCH = 40
/** Chunks drawn at once at levels 0 and 1, at most (a 24 m band touches 4 chunks, a 96 m band about 24). */
const SLOTS = [12, 40]
/** Pages fetched at once. */
const PARALLEL = 3
/** Time a frame spent on working out blend targets, ms. */
const BUDGET_MS = 2

/** Decoded pages kept per level, by the device's memory (GB): a level 0 page is about 4 MB decoded. */
export function keptPages(memoryGB: number | undefined) {
  const gb = memoryGB ?? 4
  return gb >= 8 ? 32 : gb >= 4 ? 20 : 12
}

interface Slot { geometry: number; instance: number; node: string | null }
interface PageNode { geometry: BufferGeometry; matrix: Matrix4; mesh: ChunkMesh }
interface Page {
  /** loading: being fetched; decoded: in, blend targets being worked out; ready: can be drawn. */
  state: 'loading' | 'decoded' | 'ready'
  nodes: Map<string, PageNode>
  /** Each chunk's top surface, for the finer level's blend targets (level 1 pages). */
  surfaces: Map<string, Surface>
  used: number
  /** Nodes whose blend targets are still to be worked out. */
  todo: string[]
}
interface ChunkState {
  chunk: Chunk
  /** Batch level of each of its five levels (a flat chunk is drawn from level 4's file at every level). */
  batchOf: number[]
  /** The level the band rule asks for (0-4; 5 = not drawn), kept for the hysteresis. */
  want: number
  /** What is drawn now, or none. */
  drawn: Drawn | null
  /** Its blend into the next level (0 to 1), and the node it was given to (the shader's copy is set again on a new node). */
  k: number
  kNode: string | null
}

export interface TerrainStats {
  triangles: number
  chunksPerLevel: number[]
  pagesLoaded: number
  pagesLoading: number
}

const batchOfNode = (node: string) => Number(node.slice(node.lastIndexOf('_L') + 2))

/** How far (px, py) is from a chunk's bounds [x0, y0, x1, y1], m (0 inside). */
const awayFrom = (b: number[], px: number, py: number) => Math.hypot(Math.max(b[0] - px, 0, px - b[2]), Math.max(b[1] - py, 0, py - b[3]))

/** What a chunk draws: the batch, the node, and the level and file it comes from. */
interface Drawn { batch: number; node: string; level: number; file: string }

/** A mesh's arrays and place, as the blend needs them. */
const chunkMesh = (geometry: BufferGeometry, matrix: Matrix4): ChunkMesh => ({
  position: geometry.attributes.position.array,
  normal: geometry.attributes.normal.array,
  index: geometry.index!.array,
  at: [matrix.elements[12], matrix.elements[13], matrix.elements[14]],
  scale: matrix.elements[0],
})

/** Puts the blend targets on a chunk's geometry (all chunks of a batch must have the same attributes). */
function setMorph(geometry: BufferGeometry, t: MorphTargets) {
  geometry.setAttribute('_mz', new BufferAttribute(t.mz, 1))
  geometry.setAttribute('_mn', new BufferAttribute(t.mn, 3, true))
}

/** The batch's per-instance colours, where each chunk's blend goes (red). */
type Colours = { _colorsTexture: DataTexture | null; _initColorsTexture(): void }

/** Gives a batch its colours from the start, all 0 (unblended), so every batch compiles the same shader once. */
function initBlends(batch: BatchedMesh) {
  const b = batch as unknown as Colours
  b._initColorsTexture()
  ;(b._colorsTexture!.image.data as Float32Array).fill(0)
}

/** Sets one instance's blend (its colour's red). */
function setBlend(batch: BatchedMesh, id: number, k: number) {
  const t = (batch as unknown as Colours)._colorsTexture!
  ;(t.image.data as Float32Array)[id * 4] = k
  t.needsUpdate = true
}

export class Terrain {
  readonly group = new Group()
  readonly batches: (BatchedMesh | null)[] = [null, null, null, null, null]
  /** Instance of each node in the static batches (levels 2-4). */
  private instances = new Map<string, number>()
  private slots: Slot[][] = [[], []]
  private pages: Map<string, Page>[] = [new Map(), new Map()]
  /** Pages wanted and not yet asked for, with how soon each is needed (s), soonest first. */
  private queue: { level: number; file: string; soon: number }[] = []
  private readonly retries = new Retries()
  private loading = 0
  private chunks: ChunkState[]
  private byNode = new Map<string, ChunkState>()
  /** Where each level is drawn to, m: the band and its blend (`drawnBands`). */
  private bands: number[]
  private blends: MorphBand[]
  /** Top surfaces of the static levels' nodes (2-4). */
  private surfaces = new Map<string, Surface>()
  private frame = 0
  private disposed = false
  private keep = keptPages((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory)
  stats: TerrainStats = { triangles: 0, chunksPerLevel: [0, 0, 0, 0, 0], pagesLoaded: 0, pagesLoading: 0 }
  /** True once the coarse levels are in (the island can be drawn). */
  ready = false

  constructor(private manifest: WorldManifest, private material: Material) {
    this.group.name = 'Terrain'
    // The coarsest level to the island's far corners (2.2 km): from the summit the air is thin enough that the far side shows,
    // and past 1 km it was left out, the sea showing where land should be (perf revamp phase 5). 576 chunks at 64 triangles.
    const bands = manifest.terrain.levels.map((l, i, all) => (i === all.length - 1 ? Infinity : l.band_m))
    this.blends = morphBands(bands)
    this.bands = drawnBands(bands)
    this.chunks = manifest.terrain.chunks.map((chunk) => ({
      chunk,
      batchOf: chunk.lods.map((l) => batchOfNode(l.node)),
      want: 5,
      drawn: null,
      k: 0,
      kNode: null,
    }))
    for (const c of this.chunks) c.chunk.lods.forEach((l, level) => { if (c.batchOf[level] === level) this.byNode.set(l.node, c) })
  }

  private cells(level: number) {
    return this.manifest.terrain.chunk_m / this.manifest.terrain.levels[level].step_m
  }

  /** The surface a node of `level` blends into: its chunk's next level (null where there is none, or not in yet). */
  private coarser(node: string, level: number): Surface | null {
    const c = this.byNode.get(node)
    if (!c || level >= 4) return null
    const lod = c.chunk.lods[level + 1]
    if (lod.node === node) return null
    return c.batchOf[level + 1] >= 2 ? this.surfaces.get(lod.node) ?? null : this.pages[1].get(lod.file)?.surfaces.get(lod.node) ?? null
  }

  /** Loads levels 2-4 and makes the batches. */
  async load() {
    const files = ['terrain/lod2.glb', 'terrain/lod3.glb', 'terrain/lod4.glb']
    const gltfs = await Promise.all(files.map(loadGlb))
    if (this.disposed) return
    const perLevel = gltfs.map((gltf) => {
      const meshes: Mesh[] = []
      gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh) })
      for (const m of meshes) m.updateMatrix()
      return meshes
    })
    // The top surfaces first (the blend targets read the coarser levels'), then each node's targets.
    perLevel.forEach((meshes, k) => {
      for (const m of meshes) this.surfaces.set(m.name, new Surface(chunkMesh(m.geometry, m.matrix), this.cells(k + 2)))
    })
    perLevel.forEach((meshes, k) => {
      const level = k + 2
      for (const m of meshes) {
        setMorph(m.geometry, morphTargets(chunkMesh(m.geometry, m.matrix), this.surfaces.get(m.name)!, this.coarser(m.name, level)))
      }
      let vertices = 0
      let indices = 0
      for (const m of meshes) {
        vertices += m.geometry.attributes.position.count
        indices += m.geometry.index!.count
      }
      const batch = this.makeBatch(level, meshes.length, vertices, indices)
      for (const m of meshes) {
        m.geometry.computeBoundingSphere()
        m.geometry.computeBoundingBox()
        const id = batch.addInstance(batch.addGeometry(m.geometry))
        batch.setMatrixAt(id, m.matrix)
        batch.setVisibleAt(id, false)
        this.instances.set(m.name, id)
        m.geometry.dispose()
      }
    })
    const per = this.manifest.terrain.levels
    for (let level = 0; level < 2; level++) {
      const tris = per[level].triangles_per_chunk
      // Room for the largest chunk of the level: a grid of (64 / step + 1)^2 vertices plus its skirts.
      const verts = Math.ceil(tris * 0.55) + 64
      this.makeBatch(level, SLOTS[level], verts * SLOTS[level], tris * 3 * SLOTS[level], verts, tris * 3)
    }
    this.ready = true
  }

  private makeBatch(level: number, count: number, vertices: number, indices: number, slotVerts = 0, slotIndices = 0) {
    const batch = new BatchedMesh(count, vertices, indices, this.material)
    batch.name = `Terrain_L${level}`
    batch.receiveShadow = true
    batch.castShadow = false
    // After everything that stands or lies on it, so the ground hidden under roads and trees is not shaded.
    batch.renderOrder = 1
    // The batch's own bounds change as chunks come and go: cull chunk by chunk instead.
    batch.frustumCulled = false
    batch.perObjectFrustumCulled = true
    batch.sortObjects = true
    this.batches[level] = batch
    this.group.add(batch)
    if (slotVerts) (batch.userData as { slot: number[] }).slot = [slotVerts, slotIndices]
    initBlends(batch)
    return batch
  }

  /** Goes up whenever a chunk changes what it draws. */
  changes = 0

  /**
   * The level of the ground drawn at build (x, y), 0 to 4, with its blend: 0.4 is level 0 four tenths of the way to level 1
   * (the scatter stands its plants on what is drawn: worldScatter.ts standOff).
   */
  levelAt(x: number, y: number) {
    const { grid: [across], chunk_m, extent_m } = this.manifest.terrain
    const c = this.chunks[Math.floor((y - extent_m[0]) / chunk_m) * across + Math.floor((x - extent_m[0]) / chunk_m)]
    return c?.drawn ? c.drawn.batch + c.k : 4
  }

  /** Where the levels were last chosen, and whether a page has come in (or a slot was missing) since. */
  private at = { x: Infinity, y: Infinity }
  private stale = true
  /** The camera's last place and time, and its velocity (m/s, smoothed), for asking for pages in time. */
  private motion = { x: NaN, y: NaN, t: 0, vx: 0, vy: 0 }

  /** Follows the camera's velocity, smoothed over about a third of a second; a jump (a reset, a new spot) starts again. */
  private follow(x: number, y: number) {
    const m = this.motion
    const t = performance.now() / 1000
    const dt = t - m.t
    if (Number.isFinite(m.x) && dt > 1e-3 && dt < 0.5) {
      const vx = (x - m.x) / dt, vy = (y - m.y) / dt
      if (Math.hypot(vx, vy) > 120) {
        m.vx = m.vy = 0
      } else {
        const k = Math.min(1, dt / 0.3)
        m.vx += (vx - m.vx) * k
        m.vy += (vy - m.vy) * k
      }
    } else if (dt >= 0.5) {
      m.vx = m.vy = 0
    }
    if (dt > 1e-3 || !Number.isFinite(m.x)) Object.assign(m, { x, y, t })
  }

  /**
   * Chooses every chunk's level for a camera at build (x, y), fetches pages, and swaps what is ready. The bands are tens
   * of metres wide, so nothing is worked out again until the camera has gone STEP m. Call every frame.
   */
  update(x: number, y: number) {
    this.follow(x, y)
    if (!this.ready) return
    if (this.stale || Math.hypot(x - this.at.x, y - this.at.y) >= STEP) this.choose(x, y)
    this.blend(x, y)
  }

  /**
   * Each drawn chunk's blend into its next level, by its nearest point's distance from a camera at build (x, y), every frame
   * (a blend is a few metres wide: chosen every STEP m it would move in steps). Sent to the shader only when it changes.
   */
  private blend(x: number, y: number) {
    for (const c of this.chunks) {
      const drawn = c.drawn
      if (!drawn) continue
      const [x0, y0, x1, y1] = c.chunk.bounds
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
      const k = morphWeight(this.blends[drawn.batch], d)
      if (c.kNode === drawn.node && Math.abs(k - c.k) < 0.002 && (k > 0 || c.k === 0) && (k < 1 || c.k === 1)) continue
      const id = drawn.batch >= 2 ? this.instances.get(drawn.node) : this.slots[drawn.batch].find((s) => s.node === drawn.node)?.instance
      if (id === undefined) continue
      setBlend(this.batches[drawn.batch]!, id, k)
      c.k = k
      c.kNode = drawn.node
    }
  }

  /** Chooses every chunk's level, fetches pages, and swaps what is ready. */
  private choose(x: number, y: number) {
    this.at.x = x
    this.at.y = y
    this.stale = false
    this.culled.stale = true
    this.frame++
    const bands = this.bands
    const soon: Map<string, number>[] = [new Map(), new Map()]
    const tris = [0, 0, 0, 0, 0]
    let triangles = 0
    const { vx, vy } = this.motion
    const speed = Math.hypot(vx, vy)
    const moving = speed > 1
    // Further than this past a page's edge, the camera cannot reach it within AHEAD s at its speed: nothing to sample.
    const reach = speed * AHEAD

    for (const c of this.chunks) {
      const b = c.chunk.bounds
      const d = awayFrom(b, x, y)
      let want = 0
      while (want < 5 && bands[want] + LEAD < d) want++
      // Dropping to a coarser level waits a few metres past the band.
      if (want > c.want && c.want < 5 && d <= bands[c.want] + LEAD + HYSTERESIS) want = c.want
      c.want = want
      // Pages to have in hand, and how soon each is needed (s): now, by where the camera is going, or by being near.
      for (let level = 0; level < 2; level++) {
        if (c.batchOf[level] !== level) continue
        const edge = bands[level] + LEAD + 2
        let when = d <= edge ? 0 : Infinity
        if (when > 0 && moving && d - edge <= reach) when = arrival(b, edge, x, y, vx, vy, AHEAD)
        // Near enough whatever the heading: after anything on the way.
        if (when === Infinity && d <= bands[level] + PREFETCH) when = AHEAD + (d - edge) / 10
        if (when === Infinity) continue
        const file = c.chunk.lods[level].file
        const was = soon[level].get(file)
        if (was === undefined || when < was) soon[level].set(file, when)
      }
    }
    // A level 0 page is blended into level 1's: that page comes first.
    for (const [file, when] of soon[0]) {
      const page1 = file.replace('lod0_', 'lod1_')
      soon[1].set(page1, Math.min(soon[1].get(page1) ?? Infinity, when - 0.01))
    }
    this.queue = []
    for (let level = 0; level < 2; level++) {
      for (const [file, when] of soon[level]) this.request(level, file, when)
      this.evict(level, soon[level])
    }
    this.queue.sort((a, b) => a.soon - b.soon)
    this.pump()

    // Free the dynamic slots of chunks that leave them, before handing slots out.
    const targets = this.chunks.map((c) => this.target(c))
    this.chunks.forEach((c, k) => {
      const t = targets[k]
      if (c.drawn && (!t || t.batch !== c.drawn.batch || t.node !== c.drawn.node)) {
        this.hide(c.drawn)
        c.kNode = null
      }
    })
    this.chunks.forEach((c, k) => {
      let t = targets[k]
      // No free slot (rare): the next coarser level that can be drawn.
      while (t && t.batch < 2 && !this.showDynamic(t)) t = this.target(c, t.level + 1)
      if (t && t.batch >= 2) this.batches[t.batch]!.setVisibleAt(this.instances.get(t.node)!, true)
      if (t?.batch !== c.drawn?.batch) this.changes++
      c.drawn = t
      if (t) {
        tris[t.batch]++
        triangles += c.chunk.lods[t.level].tris
      }
    })
    this.stats = {
      triangles,
      chunksPerLevel: tris,
      pagesLoaded: [...this.pages[0].values(), ...this.pages[1].values()].filter((p) => p.state === 'ready').length,
      pagesLoading: this.loading + this.queue.length,
    }
  }

  /**
   * Works out blend targets of pages that have come in, a chunk at a time, for at most `budgetMs`. Call every frame. A level 0
   * page waits for its level 1 page, whose surfaces it blends into.
   */
  tick(budgetMs = BUDGET_MS) {
    const start = performance.now()
    for (let level = 1; level >= 0; level--) {
      for (const [file, page] of this.pages[level]) {
        if (page.state !== 'decoded') continue
        while (page.todo.length) {
          if (performance.now() - start > budgetMs) return
          const node = page.todo[page.todo.length - 1]
          const next = this.coarser(node, level)
          if (level === 0 && !next && this.byNode.get(node)?.chunk.lods[1].node !== node) {
            // Its level 1 page is not in yet (or was let go): ask for it, and wait.
            const page1 = file.replace('lod0_', 'lod1_')
            if (!this.pages[1].has(page1)) {
              this.request(1, page1, 0)
              this.pump()
            }
            break
          }
          const n = page.nodes.get(node)!
          const own = new Surface(n.mesh, this.cells(level))
          if (level === 1) page.surfaces.set(node, own)
          setMorph(n.geometry, morphTargets(n.mesh, own, next))
          page.todo.pop()
        }
        if (!page.todo.length) {
          page.state = 'ready'
          this.stale = true
        }
      }
    }
  }

  /**
   * True once the land round a camera at build (x, y) is drawn as it should be: every chunk within level 1's band at its
   * level. The loading screen waits for it (World.tsx).
   */
  startReady(x: number, y: number) {
    if (!this.ready) return false
    for (const c of this.chunks) {
      const [x0, y0, x1, y1] = c.chunk.bounds
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
      if (d > this.bands[1] + LEAD) continue
      const want = this.bands.findIndex((b) => b + LEAD >= d)
      if (!c.drawn || c.drawn.batch > c.batchOf[want]) return false
    }
    return true
  }

  private culled = { x: Infinity, y: Infinity, view: null as View | null, stale: true }

  /**
   * Leaves out the chunks that a camera at build (x, y) cannot see. `view`: what it sees, with viewOf's margin; null for all
   * round. three.js would test every chunk in every frame; with the margin this holds until the camera has turned or moved
   * a little, and so does the order three.js sorted them in (nearest first).
   */
  cull(x: number, y: number, view: View | null) {
    if (!this.ready) return
    const last = this.culled, was = last.view
    const same = !last.stale && (view && was ? was.x * view.x + was.y * view.y > 0.97 && view.sin < was.sin + 0.02 : view === was)
      && Math.hypot(x - last.x, y - last.y) < STEP * 2
    for (const b of this.batches) {
      if (!b) continue
      b.perObjectFrustumCulled = !view
      b.sortObjects = !view || !same
    }
    if (same) return
    this.culled = { x, y, view, stale: false }
    const half = this.manifest.terrain.chunk_m / 2
    for (const c of this.chunks) {
      if (!c.drawn) continue
      const { batch, node } = c.drawn
      const [x0, y0, x1, y1] = c.chunk.bounds
      const on = !view || inView(view, (x0 + x1) / 2 - x, (y0 + y1) / 2 - y, half * Math.SQRT2 + STEP * 2)
      const id = batch >= 2 ? this.instances.get(node) : this.slots[batch].find((s) => s.node === node)?.instance
      if (id !== undefined) this.batches[batch]!.setVisibleAt(id, on)
    }
  }

  /** The finest level at or above `from` that can be drawn now: its batch, and the node to draw. */
  private target(c: ChunkState, from = c.want): Drawn | null {
    for (let level = from; level < 5; level++) {
      const lod = c.chunk.lods[level]
      const batch = c.batchOf[level]
      // Still what is drawn: the same object, so nothing is made anew every metre.
      if (c.drawn?.node === lod.node && (batch >= 2 || this.pages[batch].get(lod.file)?.state === 'ready')) return c.drawn
      if (batch >= 2) return this.instances.has(lod.node) ? { batch, node: lod.node, level, file: lod.file } : null
      const page = this.pages[batch].get(lod.file)
      if (page?.state === 'ready' && page.nodes.has(lod.node)) return { batch, node: lod.node, level, file: lod.file }
    }
    return null
  }

  private hide(drawn: Drawn) {
    if (drawn.batch >= 2) {
      this.batches[drawn.batch]!.setVisibleAt(this.instances.get(drawn.node)!, false)
      return
    }
    const slot = this.slots[drawn.batch].find((s) => s.node === drawn.node)
    if (slot) {
      this.batches[drawn.batch]!.setVisibleAt(slot.instance, false)
      slot.node = null
    }
  }

  /** Puts a level 0/1 chunk in a slot of its batch (or keeps it there). False if there is no room. */
  private showDynamic({ batch: level, node, file }: Drawn) {
    const slots = this.slots[level]
    if (slots.some((s) => s.node === node)) return true
    const batch = this.batches[level]!
    const page = this.pages[level].get(file)
    const source = page?.state === 'ready' ? page.nodes.get(node) : undefined
    if (!source) return false
    page!.used = this.frame
    let slot = slots.find((s) => s.node === null)
    try {
      if (!slot) {
        if (slots.length >= SLOTS[level]) return false
        const [verts, indices] = (batch.userData as { slot: number[] }).slot
        const geometry = batch.addGeometry(source.geometry, verts, indices)
        slot = { geometry, instance: batch.addInstance(geometry), node: null }
        slots.push(slot)
      } else {
        batch.setGeometryAt(slot.geometry, source.geometry)
      }
    } catch (e) {
      // A chunk larger than the slots: leave it at the coarser level.
      console.warn('terrain:', node, (e as Error).message)
      return false
    }
    batch.setMatrixAt(slot.instance, source.matrix)
    batch.setVisibleAt(slot.instance, true)
    slot.node = node
    return true
  }

  /** Wants a page `soon` s from now: marks it used if it is in or on its way, else queues it. */
  private request(level: number, file: string, soon: number) {
    const page = this.pages[level].get(file)
    if (page) {
      page.used = this.frame
      return
    }
    const queued = this.queue.find((q) => q.file === file)
    if (queued) queued.soon = Math.min(queued.soon, soon)
    else this.queue.push({ level, file, soon })
  }

  /** Fetches queued pages, a few at a time, soonest needed first (update sorts the queue). */
  private pump() {
    while (this.loading < PARALLEL && this.queue.length) {
      const { level, file } = this.queue.shift()!
      if (this.pages[level].has(file) || this.retries.waits(file, performance.now())) continue
      const page: Page = { state: 'loading', nodes: new Map(), surfaces: new Map(), used: this.frame, todo: [] }
      this.pages[level].set(file, page)
      this.loading++
      loadGlb(file)
        .then((gltf) => {
          if (this.pages[level].get(file) !== page || this.disposed) return
          gltf.scene.traverse((o) => {
            const m = o as Mesh
            if (!m.isMesh) return
            m.updateMatrix()
            m.geometry.computeBoundingSphere()
            m.geometry.computeBoundingBox()
            const matrix = m.matrix.clone()
            page.nodes.set(m.name, { geometry: m.geometry, matrix, mesh: chunkMesh(m.geometry, matrix) })
            page.todo.push(m.name)
          })
          page.state = 'decoded'
          this.retries.came(file)
        })
        .catch((e) => {
          // Forgotten, so it is asked for again while the land there is wanted.
          this.pages[level].delete(file)
          const wait = this.retries.fail(file, performance.now())
          console.warn(`terrain page ${file}: tried again in ${wait / 1000} s`, e)
          setTimeout(() => { this.stale = true }, wait + 1)
        })
        .finally(() => {
          this.loading--
          this.stale = true
          this.pump()
        })
    }
  }

  /** Forgets decoded pages not needed lately (slots keep their copy on the GPU), keeping as many as the memory allows. */
  private evict(level: number, needed: Map<string, number>) {
    const pages = this.pages[level]
    if (pages.size <= this.keep) return
    const old = [...pages.entries()]
      .filter(([file, p]) => !needed.has(file) && p.state !== 'loading')
      .sort((a, b) => a[1].used - b[1].used)
    for (const [file] of old.slice(0, pages.size - this.keep)) {
      // A page whose chunks sit in slots can go: the slot keeps the data, and a new fetch brings it back if needed.
      pages.get(file)!.nodes.forEach((n) => n.geometry.dispose())
      pages.delete(file)
    }
  }

  /** True when nothing is being fetched or worked out. */
  get settled() {
    return this.loading === 0 && this.queue.length === 0 && this.pages.every((p) => [...p.values()].every((q) => q.state !== 'decoded'))
  }

  dispose() {
    this.disposed = true
    for (const b of this.batches) b?.dispose()
    for (const pages of this.pages) for (const p of pages.values()) p.nodes.forEach((n) => n.geometry.dispose())
  }
}
