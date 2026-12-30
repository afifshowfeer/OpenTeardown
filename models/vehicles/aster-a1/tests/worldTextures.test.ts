import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CompressedArrayTexture, CompressedTexture, RGBA_BPTC_Format, type CompressedTextureMipmap, type Texture, type WebGLRenderer } from 'three'
import { textureFile, WorldTextures } from '../src/scene/worldTextures.ts'

// A first drive starts on half-size textures and gets the full ones behind it (src/scene/worldTextures.ts, audit finding M4).

const page = globalThis as { document?: unknown }
const before = page.document
page.document = { baseURI: 'http://localhost/' }
after(() => { page.document = before })

const address = (name: string) => `http://localhost/worlds/aster-a1/textures/${name}.ktx2`
const file = (name: string) => `textures/${name}.ktx2`
/** Which layers went to the graphics card, one list for each time it was sent some. */
const sent: number[][] = []
const gl = {
  initTexture: (t: CompressedArrayTexture) => {
    sent.push([...t.layerUpdates])
    t.clearLayerUpdates()
  },
} as unknown as WebGLRenderer
const wide = (t: Texture) => (t.image as { width: number }).width

/** In place of ktx2.ts: textures 8 texels wide, 4 in the half-size set, and a list of what was asked for. */
function server(missing: string[] = []) {
  const asked: string[] = []
  const fetch = async (url: string, _gl: WebGLRenderer, _workers = 2, behind = false) => {
    const name = url.replace(/^.*?textures\//, '').replace('.ktx2', '')
    asked.push(behind ? `${name}, behind` : name)
    if (missing.includes(name)) throw new Error('404')
    const size = name.startsWith('half/') ? 4 : 8
    const level = (w: number): CompressedTextureMipmap => ({ data: new Uint8Array((w / 4) ** 2 * 16).fill(name.charCodeAt(name.length - 1)), width: w, height: w })
    return new CompressedTexture(size === 8 ? [level(8), level(4)] : [level(4)], size, size, RGBA_BPTC_Format)
  }
  return { asked, fetch }
}

test('a first drive starts on the half-size set, and whatever draws with it gets the full size behind the drive', async () => {
  const { asked, fetch } = server()
  const textures = new WorldTextures(gl, { half: false, anisotropy: 4, kept: Promise.resolve(new Set<string>()), fetch })
  const sand = await textures.load(file('sand'), true)
  const land = await textures.stack([file('a'), file('b')], false)
  assert.deepEqual(asked, ['half/sand', 'half/a', 'half/b'])
  assert.equal(wide(sand), 4)
  const first = land.value
  assert.deepEqual(first.image, { width: 4, height: 4, depth: 2 })
  // The old size's room on the graphics card is given back.
  let given = 0
  for (const t of [sand, first]) t.addEventListener('dispose', () => given++)
  const was = sand.version
  await textures.sharpen()
  assert.deepEqual(asked.slice(3), ['sand, behind', 'a, behind', 'b, behind'])
  assert.equal(given, 2)
  // The same texture with more in it, and another array in the same uniform, sent a layer at a time.
  assert.equal(await textures.load(file('sand'), true), sand)
  assert.equal(wide(sand), 8)
  assert.ok(sand.version > was)
  assert.notEqual(land.value, first)
  assert.deepEqual(land.value.image, { width: 8, height: 8, depth: 2 })
  assert.equal(land.value.mipmaps!.length, 2)
  assert.equal(land.value.anisotropy, 4)
  const blocks = land.value.mipmaps![0].data as Uint8Array
  assert.deepEqual([...new Set(blocks.subarray(0, 64)), ...new Set(blocks.subarray(64))], ['a'.charCodeAt(0), 'b'.charCodeAt(0)])
  assert.deepEqual(sent.splice(0), [[0], [1]])
  await textures.sharpen()
  assert.equal(asked.length, 6, 'nothing is asked for twice')
  let gone = 0
  for (const t of [sand, land.value]) t.addEventListener('dispose', () => gone++)
  textures.dispose()
  await new Promise((done) => setTimeout(done))
  assert.equal(gone, 2)
})

test('a later drive starts on what is on the device: all layers of a stack, or none', async () => {
  const { asked, fetch } = server()
  const kept = Promise.resolve(new Set(['sand', 'a'].map(address)))
  const textures = new WorldTextures(gl, { half: false, anisotropy: 1, kept, fetch })
  await textures.load(file('sand'), true)
  await textures.stack([file('a'), file('b')], true)
  assert.deepEqual(asked, ['sand', 'half/a', 'half/b'])
  await textures.sharpen()
  assert.deepEqual(asked.slice(3), ['a, behind', 'b, behind'])
})

test('Light keeps to the half-size set, and where the full one is at hand nothing comes later', async () => {
  const light = server()
  const phone = new WorldTextures(gl, { half: true, anisotropy: 1, kept: Promise.resolve(new Set<string>()), fetch: light.fetch })
  await phone.load(file('sand'), true)
  await phone.sharpen()
  assert.deepEqual(light.asked, ['half/sand'])
  const local = server()
  const dev = new WorldTextures(gl, { half: false, anisotropy: 1, fetch: local.fetch })
  await dev.load(file('sand'), true)
  await dev.sharpen()
  assert.deepEqual(local.asked, ['sand'])
  assert.equal(await dev.later({ [file('sand')]: 100, [file('half/sand')]: 25 }), 0)
})

test('one that does not come stays at half its size and the others go on; closing the island stops the rest', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const { asked, fetch } = server(['sand', 'b'])
  const textures = new WorldTextures(gl, { half: false, anisotropy: 1, kept: Promise.resolve(new Set<string>()), fetch })
  const [sand, rock] = await Promise.all([textures.load(file('sand'), true), textures.load(file('rock'), true)])
  await textures.sharpen()
  assert.deepEqual([wide(sand), wide(rock)], [4, 8])
  // Of a stack, all or nothing.
  const land = await textures.stack([file('a'), file('b')], true)
  const first = land.value
  await textures.sharpen()
  assert.equal(land.value, first)
  await textures.load(file('mud'), true)
  await textures.load(file('worn'), true)
  const rest = textures.sharpen()
  textures.dispose()
  await rest
  assert.deepEqual(asked.slice(-1), ['mud, behind'])
})

test("what comes behind the drive is counted from world.json's sizes: more than a third of a first load", async () => {
  const { files, totals } = JSON.parse(readFileSync(new URL('../world/export/world.json', import.meta.url), 'utf8')) as { files: Record<string, number>; totals: { first_load_mb: number } }
  for (const f of Object.keys(files)) if (f.startsWith('textures/') && !f.startsWith('textures/half/')) assert.ok(textureFile(f, true) in files, `${f} has a half-size twin`)
  const first = new WorldTextures(gl, { half: false, anisotropy: 1, kept: Promise.resolve(new Set<string>()) })
  const later = await first.later(files)
  assert.ok(later > totals.first_load_mb / 3 && later < totals.first_load_mb / 2, `${later.toFixed(1)} of ${totals.first_load_mb} MB`)
})
