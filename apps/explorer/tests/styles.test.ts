import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MODELS } from '../src/models.ts'

// A model's code and styles are loaded when it is first wanted (src/models.ts), so each must bring all the styles it needs: one that
// leans on another's looks right only once that one has been opened, or not at all.

const require = createRequire(import.meta.url)
const packs = MODELS.map(({ id }) => ({ id, folder: dirname(require.resolve(`@openteardown/${id}/card.json`)) }))
const SHARED = ['core', 'drive'].map((name) => fileURLToPath(new URL(`../../../packages/${name}/src`, import.meta.url)))

const texts = (folder: string, ending: RegExp) => readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .filter((file) => ending.test(file) && !/node_modules|^(docs|tests)\b/.test(file)).map((file) => readFileSync(join(folder, file), 'utf8'))

/** Every word in a class name, whatever decides between them. */
const drawn = (folder: string) => texts(folder, /\.tsx?$/).flatMap((code) =>
  [...code.matchAll(/\bclassName=(?:"([^"]*)"|\{((?:[^{}]|\{[^{}]*\})*)\})/g)].flatMap((m) => (m[1] ?? m[2]).match(/[a-zA-Z][\w-]*/g) ?? []))

/** A stylesheet's selectors, with the classes something must have to fit them. */
const selectors = (css: string) => [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
  .flatMap((m) => m[1].trim().startsWith('@') ? [] : m[1].split(/,(?![^()]*\))/))
  .map((s) => ({ selector: s.trim(), classes: [...s.replace(/:not\([^)]*\)/g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]) }))
  .filter((s) => s.classes.length)

const shared = SHARED.flatMap(drawn)

test('no model\'s styles fit what another one draws', () => {
  for (const pack of packs) {
    const words = new Set([...shared, ...drawn(pack.folder)])
    for (const other of packs.filter((p) => p !== pack)) {
      const fit = texts(other.folder, /\.css$/).flatMap(selectors).filter((s) => s.classes.every((c) => words.has(c)))
      assert.deepEqual(fit.map((s) => s.selector), [], `these rules of ${other.id} are for ${pack.id} too: their place is the shared kit.css or touch.css`)
    }
  }
})

test('a model imports the shared styles that its controls need', () => {
  const NEEDS = [[/from '@openteardown\/core\/controls'/, '@openteardown/core/kit.css'], [/from '@openteardown\/drive\/ui\/\w+\.tsx'/, '@openteardown/drive/ui/touch.css']] as const
  for (const { id, folder } of packs) {
    const code = texts(folder, /\.tsx?$/)
    const index = readFileSync(join(folder, 'index.ts'), 'utf8')
    for (const [use, sheet] of NEEDS) if (code.some((text) => use.test(text))) assert.ok(index.includes(`import '${sheet}'`), `${id}: ${sheet}`)
    // Its own come last, to have the last word.
    assert.ok(index.lastIndexOf('import \'./styles.css\'') > index.lastIndexOf('import \'@openteardown'), id)
  }
})
