/**
 * Rotations for the truck's frame: copies of aster-a1 src/sim/vehicle.ts's quaternion helpers (poseQuaternion, matToQuat,
 * mulAxisAngle, quatToMat, mulAxisAngleSmall), unchanged; shared at the join (TRUCK.md section 8). Quaternions are (w, x, y, z),
 * truck frame to world; matrices row-major. Truck frame X left, Y up, Z forward; world X east, Y north, Z up.
 */

/** The rotation for a truck facing `heading` (radians from +X towards +Y), nose up by `pitch`, left side up by `roll`. */
export function poseQuaternion(out: Float64Array, heading: number, pitch = 0, roll = 0) {
  // Base: truck Z (forward) to (cos h, sin h, 0), truck Y (up) to world Z, truck X (left) to (−sin h, cos h, 0).
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  matToQuat(out, -s, 0, c, c, 0, s, 0, 1, 0)
  // Then pitch about the truck's X (nose up is −angle), then roll about its Z.
  mulAxisAngle(out, 1, 0, 0, -pitch)
  mulAxisAngle(out, 0, 0, 1, roll)
  return out
}

/** q from a rotation matrix given by rows. */
export function matToQuat(q: Float64Array, m00: number, m01: number, m02: number, m10: number, m11: number, m12: number, m20: number, m21: number, m22: number) {
  const tr = m00 + m11 + m22
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    q[0] = 0.25 * s
    q[1] = (m21 - m12) / s
    q[2] = (m02 - m20) / s
    q[3] = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    q[0] = (m21 - m12) / s
    q[1] = 0.25 * s
    q[2] = (m01 + m10) / s
    q[3] = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    q[0] = (m02 - m20) / s
    q[1] = (m01 + m10) / s
    q[2] = 0.25 * s
    q[3] = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    q[0] = (m10 - m01) / s
    q[1] = (m02 + m20) / s
    q[2] = (m12 + m21) / s
    q[3] = 0.25 * s
  }
}

/** q = q ⊗ rotation(axis, angle), the axis in the body frame. */
export function mulAxisAngle(q: Float64Array, ax: number, ay: number, az: number, angle: number) {
  const s = Math.sin(angle / 2)
  const bw = Math.cos(angle / 2)
  const bx = ax * s
  const by = ay * s
  const bz = az * s
  const w = q[0], x = q[1], y = q[2], z = q[3]
  q[0] = w * bw - x * bx - y * by - z * bz
  q[1] = w * bx + x * bw + y * bz - z * by
  q[2] = w * by - x * bz + y * bw + z * bx
  q[3] = w * bz + x * by - y * bx + z * bw
}

/** Row-major rotation matrix of a unit quaternion (w, x, y, z). */
export function quatToMat(m: Float64Array, q: Float64Array) {
  const w = q[0], x = q[1], y = q[2], z = q[3]
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w)
  m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w)
  m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y)
}

/** q turned by the small rotation vector (x, y, z), body frame, and normalised. */
export function mulAxisAngleSmall(q: Float64Array, x: number, y: number, z: number) {
  const angle = Math.sqrt(x * x + y * y + z * z)
  if (angle < 1e-15) return
  mulAxisAngle(q, x / angle, y / angle, z / angle, angle)
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
  q[0] /= l
  q[1] /= l
  q[2] /= l
  q[3] /= l
}
