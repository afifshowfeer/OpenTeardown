/** The island's files on a built site (worldAssets.ts): a hash of the contents in each name, and the same names in the scripts. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { HASHES } from '@openteardown/drive/world/worldHashes.ts'
import { plainName, worldFile } from '@openteardown/drive/world/worldFiles.ts'
import { worldAssets, worldNames } from '../worldAssets.ts'

const top = fileURLToPath(new URL('../../../', import.meta.url))
const temp = mkdtempSync(join(tmpdir(), 'openteardown-'))
after(() => rmSync(temp, { recursive: true }))

/** A small world export: its list leaves out probes.json. */
function isle(name: string, land: string) {
  const dir = join(temp, name)
  mkdirSync(join(dir, 'terrain'), { recursive: true })
  writeFileSync(join(dir, 'world.json'), JSON.stringify({ files: { 'height.bin': 4, 'terrain/fine_0_0.glb': 4 } }))
  writeFileSync(join(dir, 'height.bin'), 'high')
  writeFileSync(join(dir, 'terrain', 'fine_0_0.glb'), land)
  writeFileSync(join(dir, 'probes.json'), '{}')
  return dir
}

type Hook = (this: void, ...args: unknown[]) => unknown
/** The list of names the build puts into the scripts. */
function namesFor(folders: Record<string, string>) {
  const code = (worldNames(folders).load as Hook)(join(top, 'packages/drive/src/world/worldHashes.ts')) as string
  return JSON.parse(code.replace('export const HASHES = ', '')) as Record<string, string>
}

/** Builds the folders into a new site: the files it has. */
function build(folders: Record<string, string>, site: string) {
  const plugin = worldAssets(folders)
  ;(plugin.configResolved as Hook)({ root: temp, command: 'build', build: { outDir: site } })
  ;(plugin.closeBundle as Hook)()
  const dir = join(temp, site)
  return existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1).split(sep).join('/')).sort() : []
}

test('world files: the built site has them under the names its scripts ask for', () => {
  const folders = { 'worlds/isle': isle('one', 'land') }
  const names = namesFor(folders)
  const files = build(folders, 'site-one')
  const plain = ['worlds/isle/height.bin', 'worlds/isle/terrain/fine_0_0.glb', 'worlds/isle/world.json']
  assert.deepEqual(files, plain.map((f) => worldFile(f, names)).sort())
  for (const f of files) assert.match(f, /\.[0-9a-f]{8}\.\w+$/)
  assert.deepEqual(files.map(plainName), plain)
  assert.equal(readFileSync(join(temp, 'site-one', worldFile(plain[1], names)), 'utf8'), 'land')
})

test('world files: only a file that changed gets a new name', () => {
  const [before, after] = [namesFor({ 'worlds/isle': isle('two', 'land') }), namesFor({ 'worlds/isle': isle('three', 'new land') })]
  assert.deepEqual(Object.keys(before).filter((f) => before[f] !== after[f]), ['isle/terrain/fine_0_0.glb'])
})

test('world files: without an export the site is built all the same', (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.deepEqual(build({ 'worlds/isle': join(temp, 'nowhere') }, 'site-none'), [])
  assert.deepEqual(namesFor({ 'worlds/isle': join(temp, 'nowhere') }), {})
})

test('world files: a name is put in the address wherever the site is, and an unknown file keeps its own', () => {
  const names = { 'isle/height.bin': '1a2b3c4d' }
  assert.equal(worldFile('worlds/isle/height.bin', names), 'worlds/isle/height.1a2b3c4d.bin')
  assert.equal(worldFile('https://site.test/app/worlds/isle/height.bin', names), 'https://site.test/app/worlds/isle/height.1a2b3c4d.bin')
  assert.equal(worldFile('worlds/isle/other.bin', names), 'worlds/isle/other.bin')
  // The dev server and the tests have the files under their own names.
  assert.deepEqual(HASHES, {})
  assert.equal(worldFile('worlds/isle/height.bin'), 'worlds/isle/height.bin')
})

test('world files: the module the build gives the names to is where it looks for it, and it touches no other', () => {
  assert.ok(existsSync(join(top, 'packages/drive/src/world/worldHashes.ts')))
  assert.equal((worldNames({}).load as Hook)(join(top, 'packages/drive/src/world/worldFiles.ts')), undefined)
})

test('world files: no script puts an address together by hand, which would work in dev and find nothing on the built site', () => {
  const byHand: string[] = []
  for (const part of ['packages', 'models']) {
    for (const e of readdirSync(join(top, part), { recursive: true, withFileTypes: true })) {
      const file = join(e.parentPath, e.name)
      if (!/\.tsx?$/.test(e.name) || !file.includes(`${sep}src${sep}`) || file.includes('node_modules')) continue
      for (const line of readFileSync(file, 'utf8').split('\n')) if (/WORLD_URL(\s*\+|\})/.test(line) && !line.includes('worldFile(')) byHand.push(`${file}: ${line.trim()}`)
    }
  }
  assert.deepEqual(byHand, [])
})
