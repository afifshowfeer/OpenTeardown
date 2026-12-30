import {
  Box2, Camera, DepthFormat, DepthTexture, GreaterEqualCompare, LessEqualCompare, LinearFilter, Matrix4, UnsignedIntType, Vector2, Vector3,
  WebGLRenderTarget, type DirectionalLight, type Quaternion, type Scene, type WebGLRenderer,
} from 'three'
import { drawnCar } from './carProxy.ts'
import { shadowBox, STATIC_LAYER, type ShadowBox } from './worldScatter.ts'

/**
 * The sun's shadows, drawn once (perf revamp phase 7, decision 14). The sun never moves, and nothing on the island moves but the
 * car, the moving sights and what the car knocks over, so the land's casters (the objects' meshes and the plants' shadow-only
 * copies) are drawn into a map of their own only when something there changes: the car has gone far enough, a caster has come
 * or gone, a movable has moved. Each frame the window of that map round the car is copied into the sun's (a depth blit, no
 * shader) and only the car, its real parts and the sights are drawn on top of it.
 *
 * The cached map reaches `room` metres further than the sun's each way, in whole texels of the same size, so the car can move
 * that far before it must be drawn again. The sun's map is as before: the same size, the same texels, the same reach round the
 * car, its window placed on the cached map's grid, a whole number of texels from where that was drawn (so it lies within half a
 * texel of the car: the shadows no longer crawl as the car moves). With the car where the cached map was drawn it is the plain
 * map to the texel, and a car at rest is shadowed to the pixel as before.
 */

/** Casters on the cameras' layers that are drawn every frame (the sights). */
export const LIVE_LAYER = 6
/** The sun alone, for the pass that draws the cached map: a camera on this layer draws no object. */
const LIGHTS_LAYER = 7

/** Layers the car's casters are on (carProxy.ts: the copy's shadow on 1, the real parts on 3). */
const CAR_LAYERS = (1 << 1) | (1 << 3)
const STATIC_MASK = 1 << STATIC_LAYER
const LIVE_MASK = CAR_LAYERS | (1 << LIVE_LAYER)
/** Everything, as before the cache (layer 0: the objects and the sights). */
const ALL_MASK = 1 | STATIC_MASK | LIVE_MASK

/** How far the car may go from where the cached map was drawn, about, m. */
export const ROOM = 4

/**
 * The margin for a plain map of `map` texels over `across` m: whole texels on each side, about `room` m, in fours: the fading
 * plants' 4x4 dither (worldScatter.ts, bayer4) is laid on the map's texels, and so falls on the cached map's as on the plain
 * one's. The cached map is `size` texels and reaches `room` m further each way than the plain one.
 */
export function shadowMargin(map: number, across: number, room = ROOM) {
  const texel = across / map
  const texels = Math.max(0, 4 * Math.round(room / texel / 4))
  return { texels, room: texels * texel, size: map + 2 * texels }
}

/**
 * Whether the car, (dx, dy, dz) from where the map was drawn (build axes), is further from it across the sun than `room`:
 * the plain box round the car no longer fits inside the cached one. Along the sun it may go anywhere.
 */
export function outOfRoom(b: Pick<ShadowBox, 'e1' | 'e2'>, dx: number, dy: number, dz: number, room: number) {
  const u = dx * b.e1[0] + dy * b.e1[1] + dz * b.e1[2]
  const v = dx * b.e2[0] + dy * b.e2[1] + dz * b.e2[2]
  return Math.abs(u) > room || Math.abs(v) > room
}

/**
 * The sun's window in the cached map: whole texels (`u` across, `v` up the shadow camera's picture) from the cached map's middle
 * to the car's nearest texel corner, `x` and `y` m along the shadow camera's own axes, at most `texels` each way.
 */
export function windowAt(x: number, y: number, texel: number, texels: number) {
  const clamp = (n: number) => Math.max(-texels, Math.min(texels, n))
  return { u: clamp(Math.round(x / texel)), v: clamp(Math.round(y / texel)) }
}

/**
 * (x, y, z) (build axes) moved across the sun to the nearest corner of a grid of `texel` m squares fixed to the island, on
 * the box's cross axes; along the sun it stays. A map drawn from there has its texels where every other such map has them,
 * so the shadows' edges stay put as the car goes on (they crawled before, the map following the car by fractions of a texel).
 */
export function onGrid(b: Pick<ShadowBox, 'e1' | 'e2'>, x: number, y: number, z: number, texel: number, out = { x: 0, y: 0, z: 0 }) {
  const u = x * b.e1[0] + y * b.e1[1] + z * b.e1[2]
  const v = x * b.e2[0] + y * b.e2[1] + z * b.e2[2]
  const du = Math.round(u / texel) * texel - u, dv = Math.round(v / texel) * texel - v
  out.x = x + du * b.e1[0] + dv * b.e2[0]
  out.y = y + du * b.e1[1] + dv * b.e2[1]
  out.z = z + du * b.e1[2] + dv * b.e2[2]
  return out
}

/** The sun's shadow camera: so far from what it looks at, and what it sees from there, m. */
const AWAY = 150, NEAR = 1, FAR = 400

/**
 * Where a point of the scene is in a shadow map drawn from the sun over `at`, `reach` m each way: across and up the map and the depth,
 * each 0 to 1. `across`, `up` and `towards` (the sun) are the shadow camera's axes. What three.js works out for the light that a map
 * was drawn with, for a map drawn some frames ago.
 */
export function inMap(at: Vector3, across: Vector3, up: Vector3, towards: Vector3, reach: number, reversed: boolean, out = new Matrix4()) {
  const k = 1 / (2 * reach), d = (reversed ? -1 : 1) / (FAR - NEAR), z0 = (AWAY - NEAR + at.dot(towards)) * d + (reversed ? 1 : 0)
  return out.set(
    across.x * k, across.y * k, across.z * k, 0.5 - at.dot(across) * k,
    up.x * k, up.y * k, up.z * k, 0.5 - at.dot(up) * k,
    -towards.x * d, -towards.y * d, -towards.z * d, z0,
    0, 0, 0, 1)
}

/** Frames the car must stand still before the map is drawn again exactly where it stands, and what counts as still, m a frame. */
const STILL_FRAMES = 30
const STILL = 1e-4
/**
 * Off by less than this, m, a car at rest keeps the map it has (a hundredth of a millimetre: nothing shows to the eye, though a
 * settling car's few microns move a shadow's edge by a pixel or two here and there: `?shadows=exact` draws it again for any
 * offset at all, for pictures that must match the plain map's to the pixel).
 */
const AT_REST = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shadows') === 'exact' ? 0 : 1e-5
const UP = new Vector3(0, 1, 0)

export class SunShadow {
  /** Whether the land's shadows are cached: on, unless the page's address has `shadows=live`. */
  readonly cached: boolean
  /** Where the cached map was drawn (build axes) and its box, `room` further than the plain one: the scatter's shadow lists. */
  readonly anchor = { x: 0, y: 0, z: 0 }
  readonly box: ShadowBox
  room = 0
  /** Times the cached map has been drawn (a debug figure). */
  redraws = 0
  /** The land's shadows alone, for the vehicle that stands in them (vehicleShade.ts): the map, its size (0: none), where in it a place is. */
  readonly land = { landShadow: { value: null as DepthTexture | null }, landShadowSize: { value: new Vector2() }, landShadowAt: { value: new Matrix4() } }
  private readonly gl: WebGLRenderer
  private readonly sun: DirectionalLight
  private cache: WebGLRenderTarget | null = null
  private live: WebGLRenderTarget | null = null
  private readonly tiny = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  private readonly lights = new Camera()
  /** The plain map: texels a side, half its width (m), one texel (m); the margin, texels. */
  private map = 1024
  private half = 21
  private texel = 42 / 1024
  private texels = 0
  /** Where the cached map was drawn and the sun's window, in the scene; the shadow camera's axes and the sun's way there. */
  private readonly drawnAt = new Vector3()
  private readonly windowAt = new Vector3()
  private readonly across = new Vector3()
  private readonly up = new Vector3()
  private readonly towards = new Vector3()
  private readonly region = new Box2()
  private readonly corner = new Vector2()
  private dirty = true
  private placed = false
  private still = 0
  private readonly last = { x: NaN, y: NaN, z: NaN }
  /** The next clear of the sun's map is skipped: it holds the land's shadows, just copied in. */
  private keep = false
  /** The cached map's middle is the plain map, drawn for the car at rest where it stands (a debug figure too). */
  exact = false
  private readonly clear: WebGLRenderer['clear']
  /** The renderer's own render, as it was before World wrapped it (made before World's effects run). */
  private readonly render: WebGLRenderer['render']

  constructor(gl: WebGLRenderer, sun: DirectionalLight, direction: [number, number, number], cached = true) {
    this.gl = gl
    this.sun = sun
    this.cached = cached
    this.box = shadowBox(direction, 42)
    this.lights.layers.set(LIGHTS_LAYER)
    sun.layers.enable(LIGHTS_LAYER)
    sun.shadow.camera.layers.mask = ALL_MASK
    this.render = gl.render
    const clear = (this.clear = gl.clear)
    const self = this
    gl.clear = function (this: WebGLRenderer, color?: boolean, depth?: boolean, stencil?: boolean) {
      if (self.keep && self.live !== null && this.getRenderTarget() === self.live) {
        self.keep = false
        return
      }
      return clear.call(this, color, depth, stencil)
    }
  }

  /** The sun's direction (build axes, towards it): the box's axes. */
  aim(direction: [number, number, number]) {
    shadowBox(direction, this.box.half * 2, this.box)
    this.dirty = true
  }

  /** The sun's map, `map` texels over `across` m round the car; the cached one adds its margin. */
  size(map: number, across: number) {
    const { texels, room, size } = shadowMargin(map, across)
    this.map = map
    this.half = across / 2
    this.texel = across / map
    this.texels = this.cached ? texels : 0
    this.room = this.cached ? room : 0
    this.box.half = this.half + this.room
    const shadow = this.sun.shadow
    this.frustum(this.half, map)
    if (this.cached) {
      if (this.live?.width !== map || this.cache?.width !== size) {
        this.cache?.dispose()
        this.live?.dispose()
        this.cache = this.target(size)
        this.live = this.target(map)
      }
      // The one three.js made by itself for frames before this.
      if (shadow.map !== this.live) shadow.map?.dispose()
      shadow.map = this.live
    } else if (shadow.map && shadow.map.width !== map) {
      shadow.map.dispose()
      shadow.map = null
    }
    this.dirty = true
  }

  /** The shadow camera's reach, m each way, and the map's size, texels. */
  private frustum(reach: number, size: number) {
    const shadow = this.sun.shadow
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: NEAR, far: FAR })
    shadow.camera.updateProjectionMatrix()
    shadow.mapSize.set(size, size)
  }

  private get reversed() {
    return this.gl.state.buffers.depth.getReversed()
  }

  /** A render target as three.js makes for the sun's shadow map (WebGLShadowMap), made ready for the copy. */
  private target(size: number) {
    const t = new WebGLRenderTarget(size, size)
    const depth = new DepthTexture(size, size, UnsignedIntType)
    depth.format = DepthFormat
    depth.compareFunction = this.reversed ? GreaterEqualCompare : LessEqualCompare
    depth.minFilter = depth.magFilter = LinearFilter
    // As three.js names the sun's (light.name + '.shadowMap'), so the counting tools see the pass.
    depth.name = '.shadowMap'
    t.depthTexture = depth
    this.gl.initRenderTarget(t)
    return t
  }

  /**
   * The car is at (x, y, z) (build axes): moves the cached map's place when the car has gone far enough, or has come to rest
   * somewhere else. Before the scatter's update, which lists the shadow copies for `box`.
   */
  follow(x: number, y: number, z: number) {
    const moved = Math.hypot(x - this.last.x, y - this.last.y, z - this.last.z)
    this.last.x = x
    this.last.y = y
    this.last.z = z
    this.still = moved < STILL ? this.still + 1 : 0
    const dx = x - this.anchor.x, dy = y - this.anchor.y, dz = z - this.anchor.z
    const atRest = this.still >= STILL_FRAMES
    const move = !this.cached || !this.placed || outOfRoom(this.box, dx, dy, dz, this.room) || (atRest && Math.hypot(dx, dy, dz) > AT_REST)
    if (!move) return
    if (this.cached) this.dirty = true
    this.placed = true
    // On the island's grid while the car moves; exactly where it stands once at rest (the plain map, to the pixel).
    if (this.cached && !atRest) onGrid(this.box, x, y, z, this.texel, this.anchor)
    else {
      this.anchor.x = x
      this.anchor.y = y
      this.anchor.z = z
    }
    this.box.x = this.anchor.x
    this.box.y = this.anchor.y
    this.box.z = this.anchor.z
  }

  /**
   * Puts the sun and its shadow camera over the sun's window. `turn` is the island's turn (World: the car's heading), `towards`
   * the sun's direction in the scene, `car` the car's place: the island hangs at minus the car's place, turned.
   */
  place(turn: Quaternion, towards: Vector3, car: { x: number; y: number; z: number }) {
    const { anchor, drawnAt, windowAt } = this
    this.towards.copy(towards)
    // Build axes to glTF: (x, y, z) to (x, z, -y), then turned with the island. Exactly 0 where the car is the place.
    drawnAt.set(anchor.x - car.x, anchor.z - car.z, car.y - anchor.y).applyQuaternion(turn)
    windowAt.copy(drawnAt)
    if (this.texels > 0) {
      // The shadow camera's own axes, as three.js's lookAt makes them (up the scene's y).
      this.across.crossVectors(UP, towards).normalize()
      this.up.crossVectors(towards, this.across)
      // The car (at the scene's origin) from where the map was drawn, along them; the window's middle the nearest texel corner.
      const { u, v } = this.window(-drawnAt.dot(this.across), -drawnAt.dot(this.up))
      windowAt.addScaledVector(this.across, u * this.texel).addScaledVector(this.up, v * this.texel)
    }
    this.aimAt(windowAt)
  }

  private window(x: number, y: number) {
    return windowAt(x, y, this.texel, this.texels)
  }

  /** The sun and its target over `at` (the scene). */
  private aimAt(at: Vector3) {
    const { sun } = this
    sun.target.position.copy(at)
    sun.position.copy(this.towards).multiplyScalar(AWAY).add(at)
    sun.target.updateMatrixWorld()
    sun.updateMatrixWorld()
  }

  /** Something the cached map holds has changed (a caster came or went, a movable moved): it is drawn again. */
  changed() {
    this.dirty = true
  }

  /** While the island warms up every caster is drawn into the sun's map, so every depth shader is made then. */
  warm() {
    if (!this.cached) return
    this.sun.shadow.camera.layers.mask = ALL_MASK
    this.gl.shadowMap.autoUpdate = true
    this.dirty = true
  }

  /**
   * Before the frame's render: draws the cached map if it must, copies its window into the sun's and has only the moving casters
   * drawn on top of it in the render's own shadow pass. Nothing at all where the shadows are not cached.
   */
  frame(scene: Scene) {
    const { gl, cache, live } = this
    if (!this.cached || !cache || !live) return
    const shadow = this.sun.shadow
    gl.shadowMap.autoUpdate = false
    let { u, v } = this.window(-this.drawnAt.dot(this.across), -this.drawnAt.dot(this.up))
    // The map drawn for a car at rest has no margin worth the name: once the window leaves it, it is drawn again whole.
    if (this.exact && (u !== 0 || v !== 0)) this.dirty = true
    if (this.dirty) {
      // A car at rest where the map is drawn gets the plain map itself, drawn as the sun's always was (to the pixel: a map
      // reaching further puts some edges a rounding's width elsewhere); it goes into the cached map's middle.
      this.exact = this.still >= STILL_FRAMES && u === 0 && v === 0
      if (this.exact) this.draw(scene, live, this.half, this.map)
      else this.draw(scene, cache, this.half + this.room, cache.width)
      if (this.exact) {
        this.corner.set(this.texels, this.texels)
        gl.copyTextureToTexture(live.depthTexture!, cache.depthTexture!, null, this.corner)
      }
      this.dirty = false
      this.redraws++
      ;({ u, v } = this.window(-this.drawnAt.dot(this.across), -this.drawnAt.dot(this.up)))
    }
    const { landShadow, landShadowSize, landShadowAt } = this.land
    landShadow.value = cache.depthTexture
    landShadowSize.value.setScalar(cache.width)
    inMap(this.drawnAt, this.across, this.up, this.towards, this.half + this.room, this.reversed, landShadowAt.value)
    // The window: from the cached map's corner, the margin and the window's own offset. A blit obeys the scissor test.
    this.corner.set(this.texels + u, this.texels + v)
    this.region.min.copy(this.corner)
    this.region.max.set(this.corner.x + this.map, this.corner.y + this.map)
    const scissor = gl.getScissorTest()
    gl.setScissorTest(false)
    gl.copyTextureToTexture(cache.depthTexture!, live.depthTexture!, this.region)
    gl.setScissorTest(scissor)
    shadow.camera.layers.mask = LIVE_MASK
    gl.shadowMap.needsUpdate = true
    this.keep = true
  }

  /** Draws the land's casters into `target`, `reach` m each way round where the cached map is drawn, `size` texels a side. */
  private draw(scene: Scene, target: WebGLRenderTarget, reach: number, size: number) {
    const { gl } = this
    const shadow = this.sun.shadow
    shadow.map = target
    // Cleared first, whatever the last frame left.
    this.keep = false
    shadow.camera.layers.mask = STATIC_MASK
    this.frustum(reach, size)
    this.aimAt(this.drawnAt)
    gl.shadowMap.needsUpdate = true
    const was = gl.getRenderTarget()
    const scissor = gl.getScissorTest()
    gl.setRenderTarget(this.tiny)
    // The car's hidden parts are out of the tree, as in World's render.
    drawnCar.now?.leaveOut()
    try {
      this.render.call(gl, scene, this.lights)
    } finally {
      drawnCar.now?.putBack()
      gl.setRenderTarget(was)
      gl.setScissorTest(scissor)
      shadow.map = this.live
      this.frustum(this.half, this.map)
      this.aimAt(this.windowAt)
    }
  }

  dispose() {
    this.gl.clear = this.clear
    if (this.sun.shadow.map === this.live) this.sun.shadow.map = null
    this.land.landShadow.value = null
    this.cache?.dispose()
    this.live?.dispose()
    this.tiny.dispose()
    this.sun.layers.disable(LIGHTS_LAYER)
  }
}

/** Whether the shadows are cached: `?shadows=live` turns it off, to compare (`?shadows=exact`: cached, see AT_REST). */
export const cachedShadows = () => typeof location === 'undefined' || new URLSearchParams(location.search).get('shadows') !== 'live'
