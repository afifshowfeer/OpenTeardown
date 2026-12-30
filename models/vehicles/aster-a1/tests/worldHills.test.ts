import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { unpackHeights } from '@openteardown/drive/world/terrainPng.ts'
import { DataUtils, Material, MeshStandardMaterial, ShaderChunk, ShaderLib, type IUniform } from 'three'
import { hillMap, hillShade, underHills, type LandHeights } from '../src/scene/worldHills.ts'
import { vehicleShade } from '../src/scene/vehicleShade.ts'

// The hills' shade round the vehicle, and the vehicle in the land's shade.

/** A flat land with one ridge across it, along x or y. */
function ridge(along: 'x' | 'y', at: number, high: number, n = 201): LandHeights {
  const data = new Uint16Array(n * n)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if ((along === 'x' ? r : c) === at) data[r * n + c] = high * 100
  return { data, origin: [-100, -100], size: [n, n], min: 0, step: 0.01 }
}
const sunAt = (azimuth: number, elevation: number) => {
  const a = (azimuth * Math.PI) / 180, e = (elevation * Math.PI) / 180
  return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]
}

test('hills: a ridge shades the land behind it as far as the sun is low, whichever way the sun stands', () => {
  // A ridge 20 m high; the sun 30 degrees up: its shade is 20 / tan 30 = 34.6 m long, straight away from the sun.
  for (const [azimuth, along] of [[90, 'y'], [270, 'y'], [0, 'x'], [180, 'x'], [60, 'y'], [30, 'x']] as const) {
    const land = ridge(along, 100, 20), sun = sunAt(azimuth, 30)
    const { shade, columns } = hillShade(land, sun, 1)
    // Straight across the ridge from its middle, away from the sun.
    const across = along === 'y' ? sun[0] : sun[1], way = -Math.sign(across), reach = (20 / sun[2]) * Math.abs(across)
    for (const [d, dark] of [[reach * 0.5, true], [reach - 1.5, true], [reach + 1.5, false], [-5, false]] as const) {
      const k = 100 + Math.round(way * d)
      const s = shade[along === 'y' ? 100 * columns + k : k * columns + 100]
      assert.equal(s > 0, dark, `sun at ${azimuth}: ${d.toFixed(1)} m behind the ridge the shade is ${s.toFixed(2)} m high`)
    }
    // Half way along, it reaches half as high as the ridge.
    const half = 100 + Math.round((way * reach) / 2)
    assert.ok(Math.abs(shade[along === 'y' ? 100 * columns + half : half * columns + 100] - 10) < 0.6)
  }
})

test('hills: open land and slopes that the sun reaches are lit, those steeper than the sun is high are not', () => {
  const n = 101, sun = sunAt(90, 40)
  for (const [grade, dark] of [[0, false], [0.7, false], [-0.7, false], [0.95, true]] as const) {
    // The land falls away from the sun by `grade` metres a metre.
    const data = Uint16Array.from({ length: n * n }, (_, i) => 20000 + Math.round((i % n) * grade * 100))
    const { shade } = hillShade({ data, origin: [0, 0], size: [n, n], min: 0, step: 0.01 }, sun, 1)
    const at = 50 * n + 50, above = shade[at] - data[at] * 0.01
    assert.equal(above > 0, dark, `grade ${grade}: ${above.toFixed(2)} m`)
  }
})

test('hills: the map holds every second point, and the shaders find each at its place', () => {
  const land = ridge('y', 100, 20), sun = sunAt(90, 30)
  const { texture, place } = hillMap(land, sun)
  const { data, width, height } = texture.image as unknown as { data: Uint16Array; width: number; height: number }
  assert.deepEqual([width, height], [101, 101])
  // As `hillSun` looks it up: 10 m west of the ridge (x = 0), 6 m south.
  const u = (-10 + place[0]) * place[2] * width - 0.5, v = (place[1] - 6) * place[3] * height - 0.5
  assert.ok(Math.abs(u - 45) < 1e-9 && Math.abs(v - 47) < 1e-9)
  assert.ok(Math.abs(DataUtils.fromHalfFloat(data[47 * width + 45]) - (20 - 10 * Math.tan(Math.PI / 6))) < 0.1)
})

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
test('hills: on the island 3 to 6 % of the land lies in their shade', { skip: existsSync(`${EXPORT}/height.bin`) ? false : 'no world export' }, () => {
  const head = JSON.parse(readFileSync(`${EXPORT}/height.json`, 'utf8')) as Omit<LandHeights, 'data'>
  const land = { ...head, data: unpackHeights(new Uint8Array(inflateSync(readFileSync(`${EXPORT}/height.bin`))), ...head.size) }
  const sun = JSON.parse(readFileSync(`${EXPORT}/atmosphere.json`, 'utf8')).sun.direction_build as number[]
  const { shade, columns, rows } = hillShade(land, sun)
  let dry = 0, dark = 0
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const z = land.min + land.step * land.data[(r * land.size[0] + c) * 2]
    if (z < 0.3) continue
    dry++
    if (shade[r * columns + c] > z) dark++
  }
  const share = (100 * dark) / dry
  assert.ok(share > 3 && share < 6, `${share.toFixed(1)} %`)
})

test('trees and finds under a hill: the sun is dimmed once, also where a patch before has put the lights in', () => {
  const uniforms: Record<string, IUniform> = { hillMap: { value: null }, hillPlace: { value: null }, islandMap: { value: null } }
  const { vertexShader, fragmentShader } = ShaderLib.physical
  for (const lights of [fragmentShader, fragmentShader.replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin)]) {
    const shader = { uniforms: {} as Record<string, IUniform>, vertexShader, fragmentShader: lights }
    underHills(shader, uniforms)
    assert.equal(shader.fragmentShader.split('directLight.color *= vHill;').length, 2)
    assert.ok(shader.vertexShader.includes('vHill = hillSun( p.xyz );'))
    assert.deepEqual(Object.keys(shader.uniforms), ['hillMap', 'hillPlace'], 'and not the shade of its own leaves')
  }
})

test('the vehicle in the shade: materials that shared a shader still do, and all is as before when the island closes', () => {
  const uniforms: Record<string, IUniform> = { landShadow: { value: null } }, shade = vehicleShade(uniforms, true)
  const plain = [new MeshStandardMaterial(), new MeshStandardMaterial()], glass = new MeshStandardMaterial(), cab = new MeshStandardMaterial()
  let calls = 0
  const patch: MeshStandardMaterial['onBeforeCompile'] = (shader) => { calls++; shader.uniforms.own = { value: 1 } }, key = () => 'cab'
  Object.assign(cab, { onBeforeCompile: patch, customProgramCacheKey: key })
  const other: MeshStandardMaterial['onBeforeCompile'] = () => {}
  glass.onBeforeCompile = other
  const undo = [...plain, glass, cab].map(shade)
  assert.equal(plain[0].onBeforeCompile, plain[1].onBeforeCompile, 'batches.ts compares them')
  const keys = [...plain, glass, cab].map((m) => m.customProgramCacheKey())
  assert.equal(new Set(keys).size, 3)
  assert.equal(keys[0], keys[1])
  // A copy that carries three's own functions as its own (core's samples.ts, which has the shaders made ahead) names the same shader.
  const copy = new MeshStandardMaterial()
  Object.assign(copy, { onBeforeCompile: copy.onBeforeCompile, customProgramCacheKey: copy.customProgramCacheKey })
  undo.push(shade(copy))
  assert.equal(copy.customProgramCacheKey(), keys[0])
  // The patch of its own comes first; three's shader has every place that this one needs.
  const { vertexShader, fragmentShader } = ShaderLib.physical, shader = { uniforms: {} as Record<string, IUniform>, vertexShader, fragmentShader }
  cab.onBeforeCompile(shader as never, null as never)
  assert.equal(calls, 1)
  assert.ok(shader.uniforms.own && shader.uniforms.landShadow === uniforms.landShadow)
  assert.ok(shader.fragmentShader.includes('directLight.color *= landSun();') && shader.vertexShader.includes('vHill = hillSun('))
  // A screen that came in meanwhile keeps its own.
  const screen: MeshStandardMaterial['onBeforeCompile'] = () => {}
  glass.onBeforeCompile = screen
  undo.forEach((off) => off())
  assert.equal(plain[0].onBeforeCompile, Material.prototype.onBeforeCompile)
  assert.ok(cab.onBeforeCompile === patch && cab.customProgramCacheKey === key && glass.onBeforeCompile === screen)
})
