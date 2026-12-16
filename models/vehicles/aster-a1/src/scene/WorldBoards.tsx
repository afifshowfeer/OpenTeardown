import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace, type Group,
} from 'three'
import { useTestDrive } from '../sim/testDriveStore.ts'
import { boardText, type ChallengeSpec } from '../sim/challenges.ts'
import { ATLAS, ATLAS_TILES, atlasUv, boardCorners, boardQuad, wrap } from './boardPlacement.ts'

/**
 * The challenge boards' text (world step 8i): Blender draws each board's frame and a blank face; the game writes
 * `boardText(zone, params)` on a quad on the face plane, so the wording changes without a rebuild. All the boards
 * share one canvas (an atlas, built once), one texture, one material and one mesh: one draw call. The mesh hangs in
 * the island group, so it moves with the floating origin like everything else on the island.
 */
export default function WorldBoards({ island }: { island: Group }) {
  const boards = useTestDrive((s) => s.challenge.boards)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    if (!boards.length) return
    const list = boards.slice(0, ATLAS_TILES)
    const canvas = drawAtlas(list)
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    const material = new MeshStandardMaterial({
      map, roughness: 0.75, metalness: 0,
      // The quad is 2 cm in front of Blender's blank face: enough near by, and the offset keeps it in front far off.
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    })
    const mesh = new Mesh(boardGeometry(list), material)
    mesh.name = 'ChallengeBoardText'
    mesh.receiveShadow = true
    island.add(mesh)
    return () => {
      island.remove(mesh)
      mesh.geometry.dispose()
      material.dispose()
      map.dispose()
    }
  }, [boards, island, gl])
  return null
}

/** One quad per board on its face plane, UVs into its atlas tile. */
function boardGeometry(boards: ChallengeSpec[]) {
  const pos = new Float32Array(boards.length * 12)
  const nor = new Float32Array(boards.length * 12)
  const uv = new Float32Array(boards.length * 8)
  const index = new Uint16Array(boards.length * 6)
  boards.forEach((b, i) => {
    const q = boardQuad(b.board)
    const corners = boardCorners(q)
    const [u0, v0, u1, v1] = atlasUv(i)
    const uvs = [u0, v0, u1, v0, u1, v1, u0, v1]
    for (let k = 0; k < 4; k++) {
      pos.set(corners[k], i * 12 + k * 3)
      nor.set(q.normal, i * 12 + k * 3)
      uv[i * 8 + k * 2] = uvs[k * 2]
      uv[i * 8 + k * 2 + 1] = uvs[k * 2 + 1]
    }
    // Counter-clockwise seen from the front (bottom-left, bottom-right, top-right, top-left).
    index.set([0, 1, 2, 0, 2, 3].map((v) => v + i * 4), i * 6)
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('normal', new BufferAttribute(nor, 3))
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.setIndex(new BufferAttribute(index, 1))
  g.computeBoundingSphere()
  return g
}

const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/** Draws every board's text into one atlas: dark text on the white face, the title large, the lines fitted. */
function drawAtlas(boards: ChallengeSpec[]) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = ATLAS.size
  const ctx = canvas.getContext('2d')!
  boards.forEach((b, i) => {
    const x0 = (i % ATLAS.columns) * ATLAS.tileW
    const y0 = Math.floor(i / ATLAS.columns) * ATLAS.tileH
    drawBoard(ctx, x0, y0, b)
  })
  return canvas
}

function drawBoard(ctx: CanvasRenderingContext2D, x0: number, y0: number, b: ChallengeSpec) {
  const { title, lines } = boardText(b.zone, b.params)
  const W = ATLAS.tileW, H = ATLAS.tileH
  const pad = 16
  ctx.save()
  ctx.beginPath()
  ctx.rect(x0, y0, W, H)
  ctx.clip()
  ctx.fillStyle = '#f4f3ee'
  ctx.fillRect(x0, y0, W, H)
  // The zone's number in an orange disc, then the title.
  const r = 24
  ctx.fillStyle = '#e06a10'
  ctx.beginPath()
  ctx.arc(x0 + pad + r, y0 + pad + r, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 30px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(b.zone), x0 + pad + r, y0 + pad + r + 1)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#14181d'
  let titleSize = 50
  ctx.font = `800 ${titleSize}px ${FONT}`
  const titleX = x0 + pad + 2 * r + 14
  while (ctx.measureText(title).width > W - (titleX - x0) - pad && titleSize > 30) ctx.font = `800 ${--titleSize}px ${FONT}`
  ctx.fillText(title, titleX, y0 + pad + r + titleSize * 0.36)
  const ruleY = y0 + pad + 2 * r + 10
  ctx.fillStyle = '#e06a10'
  ctx.fillRect(x0 + pad, ruleY, W - 2 * pad, 4)

  // The lines: the largest size at which they all fit, each wrapped, a gap between them.
  const top = ruleY + 14, bottom = y0 + H - pad + 4
  const width = W - 2 * pad
  let size = 56
  let laid: string[][] = []
  for (; size >= 18; size--) {
    laid = lines.map((l) => {
      ctx.font = `${l.startsWith('Rule:') ? 800 : 600} ${size}px ${FONT}`
      return wrap(l, width - size * 0.55, (s) => ctx.measureText(s).width)
    })
    const rows = laid.reduce((n, l) => n + l.length, 0)
    if (rows * size * 1.1 + (laid.length - 1) * size * 0.3 <= bottom - top) break
  }
  ctx.fillStyle = '#1d2329'
  ctx.textBaseline = 'top'
  let y = top
  for (const para of laid) {
    // A bullet before each line of the board's own lines; the rule line in bold.
    const rule = para[0]?.startsWith('Rule:')
    ctx.font = `${rule ? 800 : 600} ${size}px ${FONT}`
    para.forEach((row, k) => {
      if (k === 0) {
        ctx.fillStyle = '#e06a10'
        ctx.fillRect(x0 + pad, y + size * 0.36, size * 0.28, size * 0.28)
        ctx.fillStyle = '#1d2329'
      }
      ctx.fillText(row, x0 + pad + size * 0.5, y)
      y += size * 1.1
    })
    y += size * 0.3
  }
  ctx.restore()
}
