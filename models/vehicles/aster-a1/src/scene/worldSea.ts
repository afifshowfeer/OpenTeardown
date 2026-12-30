import { MeshStandardMaterial, type Euler, type IUniform, type Texture } from 'three'
import { replace } from './shaderPatch.ts'
import type { IslandMap } from './worldIsland.ts'

/**
 * The sea: two layers of small waves sliding over each other (one normal map, world/wb/island_map.py), the sky
 * mirrored more the flatter it is looked along, water that darkens with its depth (the island map's green) and lets
 * the sand through at the edge, and a line of foam that runs up the beach. Phones get one layer and a plain line.
 */
export function seaMaterial(normals: Texture, island: IslandMap, sky: Texture, turn: Euler, detailed: boolean) {
  const time: IUniform<number> = { value: 0 }
  const material = new MeshStandardMaterial({ roughness: 0.1, metalness: 0, envMap: sky, transparent: true, depthWrite: false })
  material.name = 'WB_water'
  material.envMapRotation = turn
  material.onBeforeCompile = (shader) => {
    island.shade(shader)
    // Its triangles are too large to have the hills' shade at their corners.
    shader.vertexShader = replace(shader.vertexShader, 'vHill = hillSun( vIsland );', 'vHill = 1.0;')
    Object.assign(shader.uniforms, { seaNormals: { value: normals }, seaTime: time })
    let f = replace(shader.fragmentShader, '#include <map_pars_fragment>', `#include <map_pars_fragment>
uniform sampler2D seaNormals;
uniform float seaTime;
uniform mat3 normalMatrix;
vec2 ripples(vec2 at) { return texture2D(seaNormals, at).xy * 2.0 - 1.0; }`)
    f = replace(f, '#include <map_fragment>', `vec2 sea = vec2(vIsland.x, -vIsland.z);
// Past the map's edge (some 600 m from the middle) it is open sea.
vec2 edge = abs(islandUv(vIsland) - 0.5);
float g = mix(islandAt(vIsland).g, 1.0, smoothstep(0.46, 0.49, max(edge.x, edge.y)));
float depth = g * g * 10.0;
float away = length(vViewPosition);
vec2 wave = ripples(sea / 13.0 + seaTime * vec2(0.018, 0.011)) * 0.6;
${detailed ? `wave += ripples(vec2(sea.y, -sea.x) / 4.7 + seaTime * vec2(-0.025, 0.031)) * 0.45;
wave += ripples(sea / 71.0 - seaTime * vec2(0.004, 0.006)) * 0.5;` : ''}
wave *= smoothstep(0.0, 0.9, depth) * 0.75 + 0.25;
// Looked along, far waves hide their own backs: flatter and blurrier.
wave *= 1.0 / (1.0 + away * 0.0035);
// Waves run in: the edge of the foam breathes with them.
float run = sin(seaTime * 0.55 + (sea.x + sea.y) * 0.035 + wave.x * 2.5);
float shore = depth + run * 0.07;
${detailed ? `float lace = 0.5 + 0.5 * (ripples(sea / 3.1 + wave * 0.12 + seaTime * 0.02).x + ripples(sea.yx / 1.3 - seaTime * 0.03).y);
float foam = smoothstep(0.34, 0.0, shore) * smoothstep(0.36, 0.62, lace + (0.2 - shore) * 0.9);
foam = max(foam, smoothstep(0.1, 0.02, abs(shore - 0.55 - run * 0.16)) * smoothstep(0.46, 0.66, lace) * 0.7);` : `float foam = smoothstep(0.26, 0.05, shore) * 0.75;`}
foam *= smoothstep(-0.06, 0.03, shore);
vec3 water = mix(vec3(0.045, 0.2, 0.19), vec3(0.006, 0.045, 0.075), 1.0 - exp(-depth * 0.42));
diffuseColor.rgb = mix(water, vec3(0.82, 0.86, 0.87), foam);
diffuseColor.a = max(1.0 - exp(-max(shore, 0.0) * 1.5), foam);`)
    f = replace(f, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor + 0.22 * smoothstep(40.0, 900.0, away), 0.9, foam);`)
    f = replace(f, '#include <normal_fragment_maps>', 'normal = normalize(normalMatrix * vec3(wave.x, 1.0, -wave.y));')
    // A mirror does not let the sand through: the more sky it shows, the less.
    f = replace(f, '#include <opaque_fragment>', `float mirror = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
diffuseColor.a = mix(diffuseColor.a, 1.0, mirror * smoothstep(0.0, 0.15, shore));
#include <opaque_fragment>`)
    shader.fragmentShader = f
  }
  material.customProgramCacheKey = () => `world-sea-${detailed ? 1 : 0}`
  return { material, time }
}
