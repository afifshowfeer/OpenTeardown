import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Mesh, MeshDepthMaterial, OrthographicCamera, PlaneGeometry, ShaderMaterial, WebGLRenderTarget, type Scene, type WebGLRenderer } from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js'
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js'
import type { Size } from '../views.ts'

/** Texels a side, how soft it is, how high above the floor what casts may be (m), and how dark it lies. */
const TEXELS = 512
const BLUR = 2.4
const HEIGHT = 2
const DARK = 0.55
/** While parts are on the move it is drawn again at most this often, ms: it is the whole model once more. */
const EVERY = 100

/** The model seen from under the floor, blurred: what the shadow is made with, and the picture it leaves (`target`). */
class Picture {
  readonly target = new WebGLRenderTarget(TEXELS, TEXELS, { depthBuffer: false })
  private readonly between = new WebGLRenderTarget(TEXELS, TEXELS, { depthBuffer: false })
  private readonly across = new ShaderMaterial({ ...HorizontalBlurShader, uniforms: { tDiffuse: { value: null }, h: { value: 0 } }, depthTest: false })
  private readonly along = new ShaderMaterial({ ...VerticalBlurShader, uniforms: { tDiffuse: { value: null }, v: { value: 0 } }, depthTest: false })
  private readonly depth = new MeshDepthMaterial({ depthTest: false, depthWrite: false })
  /** Fills a picture with another one: where the model stands is nothing to the blur. */
  private readonly whole = new FullScreenQuad(this.across)

  constructor(private readonly eye: OrthographicCamera) {
    this.target.texture.generateMipmaps = this.between.texture.generateMipmaps = false
    // Black, the denser the nearer the floor.
    this.depth.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'vec4( vec3( 0.0 ), 1.0 - fragCoordZ );')
    }
  }

  draw(gl: WebGLRenderer, scene: Scene) {
    const { background, overrideMaterial } = scene
    scene.background = null
    scene.overrideMaterial = this.depth
    gl.setRenderTarget(this.target)
    gl.render(scene, this.eye)
    scene.overrideMaterial = overrideMaterial
    scene.background = background
    this.blur(gl, BLUR)
    this.blur(gl, BLUR * 0.4)
    gl.setRenderTarget(null)
  }

  private blur(gl: WebGLRenderer, by: number) {
    this.across.uniforms.tDiffuse.value = this.target.texture
    this.across.uniforms.h.value = by / 256
    this.whole.material = this.across
    gl.setRenderTarget(this.between)
    this.whole.render(gl)
    this.along.uniforms.tDiffuse.value = this.between.texture
    this.along.uniforms.v.value = by / 256
    this.whole.material = this.along
    gl.setRenderTarget(this.target)
    this.whole.render(gl)
  }

  dispose() {
    for (const thing of [this.target, this.between, this.across, this.along, this.depth]) thing.dispose()
  }
}

/**
 * The model's soft shadow on the studio floor. Drei's ContactShadows, which made it before, drew the whole model again for it each time
 * the viewer rendered (every move of the mouse) and never for parts on the move, and blurred a model that does not stand in the middle
 * (the truck) out of its place. This one is drawn when parts have moved: `moves` counts the frames in which some did (ModelView).
 * `held` keeps the last one while the model crosses the floor with it.
 */
export default function FloorShadow({ size, held, moves }: { size: Size; held: boolean; moves: RefObject<number> }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const across = 9 * size.scale
  const sheet = useRef<Mesh>(null)
  const plane = useMemo(() => new PlaneGeometry(across, across).rotateX(Math.PI / 2), [across])
  const eye = useMemo(() => new OrthographicCamera(-across / 2, across / 2, across / 2, -across / 2, 0, HEIGHT), [across])
  const picture = useMemo(() => new Picture(eye), [eye])
  useEffect(() => () => {
    plane.dispose()
    picture.dispose()
  }, [plane, picture])
  const last = useRef({ picture: null as Picture | null, drawn: -1, seen: -1, at: 0 })
  useEffect(() => invalidate(), [picture, held, invalidate])

  useFrame(() => {
    const s = last.current, now = moves.current
    if (s.picture !== picture) Object.assign(s, { picture, drawn: -1, seen: -1 })
    if (s.drawn === now || (held && s.drawn >= 0)) return
    const moving = s.seen !== now, t = performance.now()
    s.seen = now
    // Soon enough again, or in the frame after the last move.
    if (s.drawn >= 0 && moving && t - s.at < EVERY) return invalidate()
    s.drawn = now
    s.at = t
    sheet.current!.visible = false
    picture.draw(gl, scene)
    sheet.current!.visible = true
  })

  return (
    <group position={[0, 0, size.middle]} rotation-x={Math.PI / 2}>
      <mesh ref={sheet} geometry={plane} scale={[1, -1, 1]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <meshBasicMaterial transparent map={picture.target.texture} opacity={DARK} depthWrite={false} />
      </mesh>
      <primitive object={eye} />
    </group>
  )
}
