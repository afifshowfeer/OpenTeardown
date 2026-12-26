/**
 * Writes src/spec.ts's figures to blender/spec.json, the numbers blender/build.py builds the model from (TRUCK.md 3.11).
 * Run from the repository root: node --experimental-strip-types models/vehicles/titan/blender/exportSpec.ts
 * tests/model.test.ts checks the file is up to date.
 */

import { writeFileSync } from 'node:fs'
import { TITAN_SPEC } from '../src/spec.ts'

export const specJson = () => JSON.stringify(TITAN_SPEC, null, 1) + '\n'

if (process.argv[1]?.replace(/\\/g, '/').endsWith('blender/exportSpec.ts')) {
  writeFileSync(new URL('./spec.json', import.meta.url), specJson())
  console.log('wrote blender/spec.json')
}
