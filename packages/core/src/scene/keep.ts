import type { Camera, Fog, FogExp2, Object3D, PerspectiveCamera, Quaternion, Scene, ToneMapping, ShadowMapType, Vector3 } from 'three'

/**
 * Saving and putting back what a working view may change outside the model: the camera (when the view moves it
 * itself, or sets its far plane), the scene's backdrop (when it brings a world) and the model's pose. Plain three.js
 * with no rendering, so it is tested under node.
 */

const lensOf = (camera: Camera) => ('isPerspectiveCamera' in camera ? (camera as PerspectiveCamera) : null)

export interface SavedCamera {
  position: Vector3
  quaternion: Quaternion
  up: Vector3
  near: number
  far: number
  fov: number | null
  zoom: number | null
  /** The orbit target, if there are orbit controls. */
  target: Vector3 | null
}

export function saveCamera(camera: Camera, target?: Vector3 | null): SavedCamera {
  const lens = lensOf(camera)
  const near = (camera as { near?: number }).near ?? 0
  const far = (camera as { far?: number }).far ?? 0
  return {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    up: camera.up.clone(),
    near,
    far,
    fov: lens ? lens.fov : null,
    zoom: lens ? lens.zoom : null,
    target: target ? target.clone() : null,
  }
}

/**
 * Puts the camera back. `whole` restores where it was and which way it looked as well as its lens; without it only
 * the near and far planes go back (a view that set the far plane but left the camera to the explorer).
 */
export function restoreCamera(camera: Camera, saved: SavedCamera, whole: boolean, target?: Vector3 | null) {
  const planes = camera as { near?: number; far?: number }
  if (planes.near !== undefined) planes.near = saved.near
  if (planes.far !== undefined) planes.far = saved.far
  const lens = lensOf(camera)
  if (whole) {
    camera.position.copy(saved.position)
    camera.quaternion.copy(saved.quaternion)
    camera.up.copy(saved.up)
    if (lens && saved.fov !== null) lens.fov = saved.fov
    if (lens && saved.zoom !== null) lens.zoom = saved.zoom
    if (target && saved.target) target.copy(saved.target)
    camera.updateMatrixWorld(true)
  }
  if (lens) lens.updateProjectionMatrix()
}

/** The renderer settings a world commonly changes (a subset of WebGLRenderer, so tests can pass a plain object). */
export interface RendererLike {
  shadowMap: { enabled: boolean; type: ShadowMapType }
  toneMapping: ToneMapping
  toneMappingExposure: number
}

export interface SavedRenderer {
  shadows: boolean
  shadowType: ShadowMapType
  toneMapping: ToneMapping
  exposure: number
}

export const saveRenderer = (gl: RendererLike): SavedRenderer => ({
  shadows: gl.shadowMap.enabled,
  shadowType: gl.shadowMap.type,
  toneMapping: gl.toneMapping,
  exposure: gl.toneMappingExposure,
})

export function restoreRenderer(gl: RendererLike, saved: SavedRenderer) {
  gl.shadowMap.enabled = saved.shadows
  gl.shadowMap.type = saved.shadowType
  gl.toneMapping = saved.toneMapping
  gl.toneMappingExposure = saved.exposure
}

/** Leaving a world: its sky, fog and image-based light go with it. */
export function clearWorld(scene: Pick<Scene, 'background' | 'environment'> & { fog: Fog | FogExp2 | null }) {
  scene.background = null
  scene.fog = null
  scene.environment = null
}

/** The model's pose back to where the explorer keeps it: at the origin, unturned. */
export function resetPose(pose: Object3D) {
  pose.position.set(0, 0, 0)
  pose.quaternion.identity()
  pose.scale.set(1, 1, 1)
  pose.updateMatrixWorld(true)
}
