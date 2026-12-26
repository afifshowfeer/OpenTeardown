/** Lengths for the physics' inner loops: Math.hypot guards against numbers too large to square, at many times the cost. */
export const length2 = (x: number, y: number) => Math.sqrt(x * x + y * y)
export const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z)
