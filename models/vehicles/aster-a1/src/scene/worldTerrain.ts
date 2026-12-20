import { BatchedMesh, Group, Matrix4, Mesh, type BufferGeometry, type Material } from 'three'
import { loadGlb, type Chunk, type WorldManifest } from './worldData.ts'
import { inView, type View } from './worldScatter.ts'

/**
 * The island's ground: 576 chunks of 64 m, each drawn at one of five levels of detail by its distance from the
 * camera (world.json terrain.lod_rule), with ONE BatchedMesh per level, so the terrain costs about five draw calls
 * however many chunks are shown.
 *
 * Levels 2-4 (4, 8, 16 m) come in three files loaded at the start and stay in their batches; a chunk's level is
 * a visibility switch. Levels 0 and 1 (1 and 2 m) come in pages of 4 x 4 chunks, fetched as the camera nears them
 * (Draco is decoded in the loader's web workers) and kept in a few reusable slots of their batches. A chunk is never
 * switched to a finer level before that level's page is in: until then it stays at the finest level that is.
 * Positions are in the chunk's 2.5 mm units; each instance's matrix carries the node's translation and scale.
 */

/** Metres past a band before a chunk drops to a coarser level, so it does not flicker on the edge. */
const HYSTERESIS = 4
/** The levels are chosen again each time the camera has gone this far, m. */
const STEP = 1
/** Pages are fetched this far ahead of their band, so they are in before they are needed. */
const PREFETCH = 40
/** Chunks drawn at once at levels 0 and 1, at most (a 24 m band touches 4 chunks, a 96 m band about 24). */
const SLOTS = [12, 40]
/** Pages kept decoded in memory per level. */
const KEEP_PAGES = 12
/** Pages fetched at once. */
const PARALLEL = 2

interface Slot { geometry: number; instance: number; node: string | null }
interface Page { state: 'loading' | 'ready' | 'failed'; nodes: Map<string, { geometry: BufferGeometry; matrix: Matrix4 }>; used: number }
interface ChunkState {
  chunk: Chunk
  /** Batch level of each of its five levels (a flat chunk is drawn from level 4's file at every level). */
  batchOf: number[]
  /** The level the band rule asks for (0-4; 5 = not drawn), kept for the hysteresis. */
  want: number
  /** What is drawn now: batch level and node, or none. */
  drawn: { batch: number; node: string } | null
}

export interface TerrainStats {
  triangles: number
  chunksPerLevel: number[]
  pagesLoaded: number
  pagesLoading: number
}

const batchOfNode = (node: string) => Number(node.slice(node.lastIndexOf('_L') + 2))

export class Terrain {
  readonly group = new Group()
  readonly batches: (BatchedMesh | null)[] = [null, null, null, null, null]
  /** Instance of each node in the static batches (levels 2-4). */
  private instances = new Map<string, number>()
  private slots: Slot[][] = [[], []]
  private pages: Map<string, Page>[] = [new Map(), new Map()]
  private queue: { level: number; file: string }[] = []
  private loading = 0
  private chunks: ChunkState[]
  private bands: number[]
  private frame = 0
  private disposed = false
  stats: TerrainStats = { triangles: 0, chunksPerLevel: [0, 0, 0, 0, 0], pagesLoaded: 0, pagesLoading: 0 }
  /** True once the coarse levels are in (the island can be drawn). */
  ready = false

  constructor(private manifest: WorldManifest, private material: Material) {
    this.group.name = 'Terrain'
    this.bands = manifest.terrain.levels.map((l) => l.band_m)
    this.chunks = manifest.terrain.chunks.map((chunk) => ({
      chunk,
      batchOf: chunk.lods.map((l) => batchOfNode(l.node)),
      want: 5,
      drawn: null,
    }))
  }

  /** Loads levels 2-4 and makes the batches. */
  async load() {
    const files = ['terrain/lod2.glb', 'terrain/lod3.glb', 'terrain/lod4.glb']
    const gltfs = await Promise.all(files.map(loadGlb))
    if (this.disposed) return
    gltfs.forEach((gltf, k) => {
      const level = k + 2
      const meshes: Mesh[] = []
      gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh) })
      let vertices = 0
      let indices = 0
      for (const m of meshes) {
        vertices += m.geometry.attributes.position.count
        indices += m.geometry.index!.count
      }
      const batch = this.makeBatch(level, meshes.length, vertices, indices)
      for (const m of meshes) {
        m.updateMatrix()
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
    return batch
  }

  /** Goes up whenever a chunk changes what it draws. */
  changes = 0

  /** The level of the ground drawn at build (x, y), 0 to 4. */
  levelAt(x: number, y: number) {
    const { grid: [across], chunk_m, extent_m } = this.manifest.terrain
    const c = this.chunks[Math.floor((y - extent_m[0]) / chunk_m) * across + Math.floor((x - extent_m[0]) / chunk_m)]
    return c?.drawn?.batch ?? 4
  }

  /** Where the levels were last chosen, and whether a page has come in (or a slot was missing) since. */
  private at = { x: Infinity, y: Infinity }
  private stale = true

  /**
   * Chooses every chunk's level for a camera at build (x, y), fetches pages, and swaps what is ready. The bands are tens
   * of metres wide, so nothing is worked out again until the camera has gone STEP m.
   */
  update(x: number, y: number) {
    if (!this.ready || (!this.stale && Math.hypot(x - this.at.x, y - this.at.y) < STEP)) return
    this.at.x = x
    this.at.y = y
    this.stale = false
    this.culled.stale = true
    this.frame++
    const bands = this.bands
    const neededPages: Set<string>[] = [new Set(), new Set()]
    const tris = [0, 0, 0, 0, 0]
    let triangles = 0

    for (const c of this.chunks) {
      const [x0, y0, x1, y1] = c.chunk.bounds
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
      let want = bands.findIndex((b) => b >= d)
      if (want < 0) want = 5
      // Dropping to a coarser level waits a few metres past the band.
      if (want > c.want && c.want < 5 && d <= bands[c.want] + HYSTERESIS) want = c.want
      c.want = want
      // Pages to have in hand: those this chunk needs now or soon.
      for (let level = 0; level < 2; level++) {
        if (c.batchOf[level] === level && d <= bands[level] + PREFETCH) neededPages[level].add(c.chunk.lods[level].file)
      }
    }
    for (let level = 0; level < 2; level++) {
      for (const file of neededPages[level]) this.request(level, file)
      this.evict(level, neededPages[level])
    }

    // Free the dynamic slots of chunks that leave them, before handing slots out.
    const targets = this.chunks.map((c) => this.target(c))
    this.chunks.forEach((c, k) => {
      const t = targets[k]
      if (c.drawn && (!t || t.batch !== c.drawn.batch || t.node !== c.drawn.node)) this.hide(c.drawn)
    })
    this.chunks.forEach((c, k) => {
      let t = targets[k]
      // No free slot (rare): the next coarser level that can be drawn.
      while (t && t.batch < 2 && !this.showDynamic(t.batch, t.node)) t = this.target(c, t.batch + 1)
      if (t && t.batch >= 2) this.batches[t.batch]!.setVisibleAt(this.instances.get(t.node)!, true)
      if (t?.batch !== c.drawn?.batch) this.changes++
      c.drawn = t
      if (t) {
        const lod = c.chunk.lods.find((l) => l.node === t!.node)!
        tris[t.batch]++
        triangles += lod.tris
      }
    })
    this.stats = {
      triangles,
      chunksPerLevel: tris,
      pagesLoaded: [...this.pages[0].values(), ...this.pages[1].values()].filter((p) => p.state === 'ready').length,
      pagesLoading: this.loading + this.queue.length,
    }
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
  private target(c: ChunkState, from = c.want): { batch: number; node: string } | null {
    for (let level = from; level < 5; level++) {
      const lod = c.chunk.lods[level]
      const batch = c.batchOf[level]
      if (batch >= 2) return this.instances.has(lod.node) ? { batch, node: lod.node } : null
      const page = this.pages[batch].get(lod.file)
      if (page?.state === 'ready' && page.nodes.has(lod.node)) return { batch, node: lod.node }
    }
    return null
  }

  private hide(drawn: { batch: number; node: string }) {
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
  private showDynamic(level: number, node: string) {
    const slots = this.slots[level]
    if (slots.some((s) => s.node === node)) return true
    const batch = this.batches[level]!
    const page = [...this.pages[level].values()].find((p) => p.nodes.has(node))
    const source = page?.nodes.get(node)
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

  private request(level: number, file: string) {
    const pages = this.pages[level]
    const page = pages.get(file)
    if (page) {
      page.used = this.frame
      return
    }
    pages.set(file, { state: 'loading', nodes: new Map(), used: this.frame })
    this.queue.push({ level, file })
    this.pump()
  }

  /** Fetches queued pages, a few at a time, nearest-needed first (level 0 before level 1). */
  private pump() {
    this.queue.sort((a, b) => a.level - b.level)
    while (this.loading < PARALLEL && this.queue.length) {
      const { level, file } = this.queue.shift()!
      this.loading++
      loadGlb(file)
        .then((gltf) => {
          const page = this.pages[level].get(file)
          if (!page || this.disposed) return
          gltf.scene.traverse((o) => {
            const m = o as Mesh
            if (!m.isMesh) return
            m.updateMatrix()
            m.geometry.computeBoundingSphere()
            m.geometry.computeBoundingBox()
            page.nodes.set(m.name, { geometry: m.geometry, matrix: m.matrix.clone() })
          })
          page.state = 'ready'
          this.stale = true
        })
        .catch((e) => {
          console.warn('terrain page', file, e)
          const page = this.pages[level].get(file)
          if (page) page.state = 'failed'
        })
        .finally(() => {
          this.loading--
          this.stale = true
          this.pump()
        })
    }
  }

  /** Forgets decoded pages not needed lately (slots keep their copy on the GPU). */
  private evict(level: number, needed: Set<string>) {
    const pages = this.pages[level]
    if (pages.size <= KEEP_PAGES) return
    const old = [...pages.entries()]
      .filter(([file, p]) => !needed.has(file) && p.state !== 'loading')
      .sort((a, b) => a[1].used - b[1].used)
    for (const [file] of old.slice(0, pages.size - KEEP_PAGES)) {
      // A page whose chunks sit in slots can go: the slot keeps the data, and a new fetch brings it back if needed.
      pages.get(file)!.nodes.forEach((n) => n.geometry.dispose())
      pages.delete(file)
    }
  }

  /** True when nothing is being fetched. */
  get settled() {
    return this.loading === 0 && this.queue.length === 0
  }

  dispose() {
    this.disposed = true
    for (const b of this.batches) b?.dispose()
    for (const pages of this.pages) for (const p of pages.values()) p.nodes.forEach((n) => n.geometry.dispose())
  }
}
