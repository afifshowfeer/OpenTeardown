/**
 * Where the game draws a challenge board's text (world step 8i): a quad on the board's face plane. Blender draws the
 * board's frame and a blank face 0.02 m behind that plane, with the frame's lip 0.015 m in front of it
 * (world/wb/zones/challenge_kit.py), so a quad exactly on the plane sits between the two and never shares a depth
 * with either. Pure numbers, no 3D code: tested under node.
 *
 * Build axes (X east, Y north, Z up) in, glTF axes (x, z, −y) out, in the island group's own frame.
 */

export interface BoardSpec {
  /** The face plane's centre, build axes. */
  centre: ArrayLike<number>
  /** The face's outward normal in the ground plane (2D, build axes). */
  normal: ArrayLike<number>
  width: number
  height: number
}

export interface BoardQuad {
  /** The quad's centre, glTF axes. */
  position: [number, number, number]
  /** Its outward normal (towards the reader), glTF axes, unit length. */
  normal: [number, number, number]
  /** The reader's right along the face, glTF axes, unit length (the text's +u). */
  right: [number, number, number]
  /** Rotation about glTF +Y that turns a quad facing +Z (three's PlaneGeometry) to face `normal`. */
  yaw: number
  width: number
  height: number
}

/** The text quad of a board. */
export function boardQuad(b: BoardSpec): BoardQuad {
  const len = Math.hypot(b.normal[0], b.normal[1]) || 1
  const nx = b.normal[0] / len, ny = b.normal[1] / len
  // Reader faces −n; their right in build axes is (−ny, nx) (challenge_kit.board_at's `r`).
  const rx = -ny, ry = nx
  return {
    position: [b.centre[0], b.centre[2], -b.centre[1]],
    normal: [nx, 0, -ny],
    right: [rx, 0, -ry],
    // Ry(θ)·(0, 0, 1) = (sin θ, 0, cos θ) = (nx, 0, −ny).
    yaw: Math.atan2(nx, -ny),
    width: b.width,
    height: b.height,
  }
}

/** The quad's four corners (glTF axes) in the order bottom-left, bottom-right, top-right, top-left as the reader sees it. */
export function boardCorners(q: BoardQuad): [number, number, number][] {
  const hw = q.width / 2, hh = q.height / 2
  const at = (u: number, v: number): [number, number, number] =>
    [q.position[0] + q.right[0] * u, q.position[1] + v, q.position[2] + q.right[2] * u]
  return [at(-hw, -hh), at(hw, -hh), at(hw, hh), at(-hw, hh)]
}

/** The atlas all board texts share: one canvas, tiles of the board's 5:3 shape, laid out in rows. */
export const ATLAS = { size: 2048, tileW: 680, tileH: 408, columns: 3 } as const

/** A tile's UV rectangle [u0, v0, u1, v1] (v up, as three's flipY canvas textures have it). */
export function atlasUv(index: number): [number, number, number, number] {
  const col = index % ATLAS.columns, row = Math.floor(index / ATLAS.columns)
  const x0 = col * ATLAS.tileW, y0 = row * ATLAS.tileH
  const s = ATLAS.size
  return [x0 / s, 1 - (y0 + ATLAS.tileH) / s, (x0 + ATLAS.tileW) / s, 1 - y0 / s]
}

/** How many tiles fit. */
export const ATLAS_TILES = ATLAS.columns * Math.floor(ATLAS.size / ATLAS.tileH)

/**
 * Wraps `text` to lines no wider than `width` with the given measure (canvas `measureText` in the browser, a
 * character count in tests).
 */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    if (!word) continue
    const next = line ? `${line} ${word}` : word
    if (line && measure(next) > width) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}
