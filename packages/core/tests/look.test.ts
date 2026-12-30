import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

/** What every page keeps to: words that follow the visitor's text size and never fall under 11 px, 44 px for a finger, and sliders that take keys. */

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path: string) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')
const SHEETS = [
  'packages/core/src/styles.css', 'packages/core/src/kit.css', 'packages/drive/src/ui/touch.css',
  'models/vehicles/aster-a1/styles.css', 'models/vehicles/titan/styles.css', 'models/vehicles/titan/src/views.css',
]
/** 11 px at the root size of 87.5 % (14 px in a browser left as it is). */
const LEAST_REM = 11 / 14
/** Words in a drawing are sized in the drawing's own units: how many of them make 11 px where the drawing is smallest, on a phone
 *  (measured in a browser). A new drawing is measured first, then gets its line here. */
const DRAWN: [RegExp, number][] = [
  [/\.(plan|(brake|wiper|ac|cool|susp|light)-diagram)\b.*\.label/, 12], // 300 units on 275 px
  [/\.tacho text/, 10],
  [/\.cool-gauge \.label/, 9],
  [/\.td-chart text/, 10.6], // 320 units on 334 px
  [/\.shifter text/, 12],
  [/\.tk-(matchmeter|driveline) \.lbl/, 4.4], // 100 units on 252 px
  [/\.tk-rev-label/, 14.2],
  [/\.tk-gate-label/, 11],
]

/** Every rule of a stylesheet: its selector and its declarations (rules inside @media and @container too). */
function rules(css: string) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))
}

test('the root size follows the browser’s own text size', () => {
  assert.match(read(SHEETS[0]), /^:root \{[^}]*font-size: 87\.5%/)
  for (const sheet of SHEETS.slice(1)) assert.doesNotMatch(read(sheet), /(^|\n)\s*(html|:root)[^{]*\{[^}]*font-size/, sheet)
})

test('no words under 11 px at the browser’s own size', () => {
  for (const sheet of SHEETS) {
    for (const { selector, body } of rules(read(sheet))) {
      for (const [, value] of body.matchAll(/(?:^|;|\s)font(?:-size)?:\s*([^;]+)/g)) {
        const size = /(?:^|\s|\()([\d.]+)(rem|em|px)\b/.exec(value)
        if (!size) continue // inherited, a variable, or a word such as `inherit`
        const n = Number(size[1])
        const least = size[2] === 'px' ? DRAWN.find(([drawing]) => drawing.test(selector))?.[1] ?? 11 : LEAST_REM
        assert.ok(n >= least, `${sheet}: ${selector} { ${value.trim()} }, at least ${least}${size[2]}`)
      }
    }
  }
})

test('on a touch screen the bars, the lists and the header give a finger 44 px', () => {
  const [core, kit, drive] = SHEETS.map(read)
  assert.match(core, /#parts-list :is\(button, input\)[^{]*\{ min-height: 44px; \}/)
  assert.match(core, /#parts-list button\.drop[^{]*\{ min-width: 44px; \}/)
  assert.match(core, /\.tool \{ min-height: 44px; \}/)
  assert.match(kit, /\.vb \{[^}]*--btn: 44px;/)
  assert.match(drive, /\.td-bar\.touch \.td-bar-group[^{]*\{ --btn: 44px;/)
  assert.match(drive, /\.app\.immersive:has\(\.td-bar\) \{ --icon-button: 44px; \}/)
  assert.match(drive, /\.td-menu, \.td-coach\) button:not\(\.td-switch\)[^{]*\{ min-width: 44px; min-height: 44px; \}/)
})

/** Every component of the packages and the vehicles. */
function components() {
  const out: string[] = []
  const walk = (folder: string) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      if (entry.isDirectory()) walk(`${folder}/${entry.name}`)
      else if (entry.name.endsWith('.tsx')) out.push(`${folder}/${entry.name}`)
    }
  }
  walk('packages')
  walk('models')
  return out
}

test('whatever calls itself a slider takes the keys of one', () => {
  const sliders = components().filter((path) => read(path).includes('role="slider"'))
  assert.ok(sliders.some((path) => path.endsWith('/Pedal.tsx')))
  for (const path of sliders) assert.match(read(path), /onKeyDown/, path)
})
