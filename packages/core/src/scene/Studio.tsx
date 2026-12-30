import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, ShaderMaterial } from 'three'
import type { Size } from '../views.ts'

/** A glowing panel of the studio: where it is, its size (m) and its brightness (1 is white). */
interface Panel { at: [number, number, number]; size: [number, number, number]; light: number; colour?: string }

/**
 * A photographer's studio, as a car is lit for a brochure: a long soft box overhead that draws one clean highlight
 * along the roof and bonnet, a strip down each side that follows the shoulder, and a pale band at the horizon. Seen from
 * standing height the doors mirror the floor, so it is mid grey, going dark under the car itself.
 */
const ROOM = { wall: '#414b58', floor: '#8f9aa8' }
const PANELS: Panel[] = [
  { at: [0, 6, 0], size: [2.6, 0.1, 10], light: 3.6 },
  { at: [8, 2.9, 0.5], size: [0.1, 1.5, 11], light: 4.5, colour: '#f2f6ff' },
  { at: [-8, 3.4, -0.5], size: [0.1, 1.0, 10], light: 3, colour: '#fff4e6' },
  { at: [0, 2.6, 10], size: [9, 2, 0.1], light: 4 },
  { at: [0, 2.8, -10], size: [9, 1.6, 0.1], light: 3.5 },
  // The floor darkens towards the car.
  { at: [0, -0.42, 0], size: [9, 0.04, 12], light: 1, colour: '#4a525d' },
  { at: [0, -0.39, 0], size: [4.6, 0.04, 7], light: 1, colour: '#1d2127' },
  // The horizon.
  ...([[0, 9.8, 19.6, 0.1], [0, -9.8, 19.6, 0.1], [9.8, 0, 0.1, 19.6], [-9.8, 0, 0.1, 19.6]] as const)
    .map(([x, z, w, d]): Panel => ({ at: [x, 0.55, z], size: [w, 1.1, d], light: 0.8, colour: '#b9c8dc' })),
]

/** Gives everything in the scene the studio to mirror, made once on the graphics card (nothing to download). */
export default function Studio({ intensity = 1 }: { intensity?: number }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const room = new Scene()
    const box = new BoxGeometry(1, 1, 1)
    const add = (material: MeshBasicMaterial, at: readonly number[], size: readonly number[]) => {
      const mesh = new Mesh(box, material)
      mesh.position.set(at[0], at[1], at[2])
      mesh.scale.set(size[0], size[1], size[2])
      room.add(mesh)
    }
    add(new MeshBasicMaterial({ color: ROOM.wall, side: BackSide }), [0, 5, 0], [20, 12, 20.4])
    add(new MeshBasicMaterial({ color: ROOM.floor }), [0, -0.5, 0], [20, 0.1, 20])
    for (const p of PANELS) {
      add(new MeshBasicMaterial({ color: new Color(p.colour ?? '#ffffff').multiplyScalar(p.light) }), p.at, p.size)
    }
    const maker = new PMREMGenerator(gl)
    const made = maker.fromScene(room, 0.02, 0.1, 60)
    maker.dispose()
    room.traverse((o) => ((o as Mesh).material as MeshBasicMaterial | undefined)?.dispose())
    box.dispose()
    scene.environment = made.texture
    invalidate()
    return () => {
      if (scene.environment === made.texture) scene.environment = null
      made.dispose()
    }
  }, [gl, scene, invalidate])
  useEffect(() => {
    scene.environmentIntensity = intensity
    invalidate()
    return () => void (scene.environmentIntensity = 1)
  }, [scene, intensity, invalidate])
  return null
}

/** A pool of light on the studio floor, fading into the background, so the model stands on something. */
export function Floor({ size }: { size: Size }) {
  const material = useMemo(() => new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    // Half a step of noise, or the fade shows rings.
    fragmentShader: `varying vec2 vAt;
void main() {
  float fade = 1.0 - smoothstep( 0.0, 1.0, length( vAt ) );
  float noise = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
  gl_FragColor = vec4( vec3( 0.30, 0.35, 0.43 ), 0.62 * fade * fade + noise / 160.0 );
}`,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh material={material} rotation-x={-Math.PI / 2} position={[0, -0.004 * size.scale, size.middle]} scale={size.scale} renderOrder={-1} raycast={() => null}>
      <circleGeometry args={[7, 64]} />
    </mesh>
  )
}
