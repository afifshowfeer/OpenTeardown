import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { GrassSpec } from './worldGrass.ts'

/**
 * How much the test drive draws (performance on phones). Two levels, picked by `auto` unless the player chooses one
 * in Settings (Sound and display):
 *
 * - **Full:** everything as built: the canvas up to 2 device pixels per CSS pixel, a 2048 shadow map, every tree out
 *   to its export distance.
 * - **Light** (phones and tablets): what mobile racing games give up first. The canvas sharpness follows the frame
 *   time between 1 and 1.5 device pixels per CSS pixel (dynamic resolution), the sun's shadow map is 1024 over 42 m
 *   (60 on Full), drawn from the rocks' and walls' far versions, trees and
 *   rocks past 150 m thin out to a third by the far end (the fog and the distance hide which ones), and the far end
 *   come in a little. The full trees are drawn to 11 m instead of 32, their middle version to 33. Small things by the
 *   roads end at 300 m; roads and buildings past 30 m are thinned copies; the car's outside copy is thinned to 8 mm
 *   (carProxy.ts). About 12,000 blades of grass to 18 m, where Full has 100,000 to 45 m (worldGrass.ts).
 *
 * Both levels share what costs nothing to look at: every shader, texture and mesh is made ready while the island
 * loads (no stall the first time something comes into view), trees cross-fade from near to far version, and
 * distant leaves keep their density (worldScatter.ts).
 */

export type GraphicsLevel = 'full' | 'light'
export type GraphicsChoice = GraphicsLevel | 'auto'

export interface Graphics {
  level: GraphicsLevel
  /** Device pixels per CSS pixel: the most, the least (dynamic resolution moves between them) and the step. */
  maxDpr: number
  minDpr: number
  /** The sun's shadow map, texels a side. */
  shadowMap: number
  /** How wide a square round the car has live shadows, m, at most; the island's baked ones take over outside it. */
  shadowSize: number
  /** Scatter: the near and middle versions' reach times `near` and `mid`, the far end times `far` (small plants' `plants`). */
  near: number
  mid: number
  far: number
  plants: number
  /** Past this distance (m) trees and rocks thin out, to `thinTo` of them at the far end (1 keeps them all). */
  thinFrom: number
  thinTo: number
  /** How far small things on and by the roads are drawn (barriers, studs, markings, loose stones), m. */
  details: number
  /** Roads, buildings and signs further than this are drawn from thinned copies (world/wb/bake_far.py), m. */
  thinObjects: number
  /** The blades of grass round the camera (worldGrass.ts). */
  grass: GrassSpec
}

export const GRAPHICS: Record<GraphicsLevel, Graphics> = {
  full: {
    level: 'full', maxDpr: 2, minDpr: 1, shadowMap: 2048, shadowSize: 60, near: 1, mid: 1, far: 1, plants: 1, thinFrom: Infinity, thinTo: 1, details: 1000, thinObjects: Infinity,
    grass: { squares: [[9500, 18], [7000, 42], [4500, 95]], flowers: [[1500, 22], [1300, 60]], trail: 18, blades: 5 },
  },
  light: {
    level: 'light', maxDpr: 1.5, minDpr: 1, shadowMap: 1024, shadowSize: 42, near: 0.35, mid: 0.5, far: 0.8, plants: 0.8, thinFrom: 150, thinTo: 0.35, details: 300, thinObjects: 30,
    grass: { squares: [[1700, 14], [1300, 38]], flowers: [[500, 20]], trail: 9, blades: 4 },
  },
}

/** A touch screen with no mouse (as core's TOUCH_SCREEN), or a small, slow device. */
export function autoLevel(env: { touch: boolean; cores?: number; memoryGb?: number }): GraphicsLevel {
  if (env.touch) return 'light'
  if ((env.cores ?? 8) <= 2 || (env.memoryGb ?? 8) <= 2) return 'light'
  return 'full'
}

/** The level for this device now. */
export function currentGraphics(choice: GraphicsChoice = useGraphicsPrefs.getState().graphics): Graphics {
  if (choice !== 'auto') return GRAPHICS[choice]
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number })
  const touch = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches
  return GRAPHICS[autoLevel({ touch, cores: nav?.hardwareConcurrency, memoryGb: nav?.deviceMemory })]
}

interface GraphicsPrefs {
  graphics: GraphicsChoice
  /** Whether the frame time, draw calls, triangles and resolution are shown over the drive. */
  showPerformance: boolean
  /** Whether the driving cameras shake with the body (src/sim/feel.ts); off at first for who asks for less motion. */
  cameraShake: boolean
  setShowPerformance: (show: boolean) => void
  setCameraShake: (shake: boolean) => void
  setGraphics: (graphics: GraphicsChoice) => void
}

/** The player's choice, kept between visits. */
export const useGraphicsPrefs = create<GraphicsPrefs>()(
  persist((set) => ({
    graphics: 'auto',
    setGraphics: (graphics) => set({ graphics }),
    showPerformance: false,
    setShowPerformance: (showPerformance) => set({ showPerformance }),
    cameraShake: !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
    setCameraShake: (cameraShake) => set({ cameraShake }),
  }), { name: 'openteardown-graphics', version: 1 }),
)

/**
 * Dynamic resolution: the canvas's pixel ratio follows the frame time, as console and mobile games do. A frame
 * slower than `slowMs` (on average over the last second) takes a step down; faster than `fastMs` for three seconds
 * takes a step back up. Steps are 0.125 and at most one a second, so the picture never pumps. Pure arithmetic.
 *
 * Fewer pixels only help when the graphics chip is what holds the frame up. When the main thread is busy for most
 * of the frame (`cpuMs`: the physics, the scene and the draw calls, measured round the render), the frame is slow
 * for another reason and the picture keeps its sharpness.
 */
/** Below this share of the frame on the main thread, a slow frame is the graphics chip's. */
export const CPU_SHARE = 0.6

export class DynamicResolution {
  dpr: number
  min: number
  max: number
  private readonly slowMs: number
  private readonly fastMs: number
  private avg = 16.7
  private cpu = 0
  private slowFor = 0
  private fastFor = 0
  private since = 0

  constructor(min: number, max: number, slowMs = 24, fastMs = 15) {
    this.min = min
    this.max = max
    this.slowMs = slowMs
    this.fastMs = fastMs
    this.dpr = max
  }

  /** Sets the range (a new level), starting from its top. */
  range(min: number, max: number) {
    this.min = min
    this.max = max
    this.dpr = Math.max(min, Math.min(max, this.dpr))
  }

  /**
   * Feeds a frame's time and the main thread's busy time in it (ms); returns true if the pixel ratio changed. Long
   * gaps (a hidden tab) are skipped.
   */
  frame(ms: number, cpuMs = 0): boolean {
    if (ms > 250) return false
    this.avg += (ms - this.avg) * 0.1
    this.cpu += (Math.min(cpuMs, ms) - this.cpu) * 0.1
    const s = ms / 1000
    this.since += s
    const gpuBound = this.cpu < CPU_SHARE * this.avg
    this.slowFor = this.avg > this.slowMs && gpuBound ? this.slowFor + s : 0
    this.fastFor = this.avg < this.fastMs ? this.fastFor + s : 0
    if (this.since < 1) return false
    if (this.slowFor >= 1 && this.dpr > this.min) {
      this.dpr = Math.max(this.min, this.dpr - 0.125)
      this.since = this.slowFor = 0
      return true
    }
    if (this.fastFor >= 3 && this.dpr < this.max) {
      this.dpr = Math.min(this.max, this.dpr + 0.125)
      this.since = this.fastFor = 0
      return true
    }
    return false
  }
}
