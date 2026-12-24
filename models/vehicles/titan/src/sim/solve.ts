/**
 * The truck's shaft solver (TRUCK.md 3.4): any tree of shafts joined by gears, open differentials, locks and dog collars,
 * with torsional give between some of them, stepped implicitly with no allocation.
 *
 * **Bodies** are things that turn, each with its inertia and a speed (state, in the truck's buffer). Each step its owner
 * gives every body an outside torque at the old speed and that torque's stiffness (contracts.ts `WheelLoads`: a tyre, a
 * brake, friction), treated implicitly.
 *
 * **Rows** are linear joints among up to three bodies, `ka·ω_a + kb·ω_b + kc·ω_c = 0`, each switched on or off:
 * - a gear pair, `ω_a − r·ω_b = 0` (a turns r times as fast as b): torque λ on a, −r·λ on b;
 * - an open differential, `ω_c − f·ω_a − (1 − f)·ω_b = 0` (carrier c, f the share of its torque to side a): torque λ on the
 *   carrier, −f·λ and −(1 − f)·λ on the sides, so the carrier's torque −λ splits f : (1 − f) whatever the sides' speeds;
 * - a lock or an engaged dog collar, `ω_a − ω_b = 0` (or a gear while it is in): switched on only while it is in.
 * The active rows are reduced (Gauss-Jordan) to pick each joined body's speed as a sum of free ones: ω = G·q. That is redone
 * only when a row is switched or its ratio changes; the speeds are then projected onto the new joints keeping their momentum
 * (a lock or collar going in is a perfectly inelastic joining, and that impulse is not a carried torque).
 *
 * **Couplings** act between two bodies through their relative speed `u = ω_a − r·ω_b`, with a torque linear in the new
 * speeds, `T = T0 + D·u_new` (−T on a, +r·T on b). A propshaft's give is a spring and damper (T0 = k·θ, D = h·k + c, the owner
 * keeping the twist θ); a synchroniser's cone is its friction linearised about now. Both stiff, so both implicit.
 *
 * **The step** solves, for the change of the free speeds Δq,
 *   (Gᵀ·J·G / h + Gᵀ·S·G + Σ D·w·wᵀ)·Δq = Gᵀ·τ − Σ w·(T0 + D·w·q)
 * (S the bodies' stiffnesses, w = G_a − r·G_b each coupling's direction): implicit Euler in everything stiff, as the car's
 * `stepWheels` is, whose two wheels and open differential are the smallest case (tests/solve.test.ts matches it to 1e-9).
 * Afterwards it gives each row's torque λ (from what each body's torques leave over its own acceleration) and each
 * coupling's torque, so the owners can tell what a collar, a lock or a differential carries.
 *
 * Sizes are fixed when the system is sealed; a step allocates nothing. Same inputs, same results, to the last digit.
 */

import type { StateLayout, StateSlice } from './contracts.ts'

/** Below this a column has no pivot (its body is free). Coefficients are ratios, about 0.1 to 20. */
const PIVOT_EPS = 1e-9
/** Entries of G smaller than this are dropped from its sparse rows. */
const G_EPS = 1e-14

export class ShaftSystem {
  readonly name: string
  private nb = 0
  private nr = 0
  private nc = 0
  private sealed = false
  // Structure, filled while building (arrays grow until sealed; after that nothing is allocated).
  private J0: number[] = []
  private rows: { b: [number, number, number]; k: [number, number, number]; on: boolean }[] = []
  private coup: { a: number; b: number; r: number }[] = []
  readonly bodyNames: string[] = []
  readonly rowNames: string[] = []
  readonly couplingNames: string[] = []

  // Sealed structure.
  J = new Float64Array(0)
  private rowB = new Int32Array(0)
  private rowK = new Float64Array(0)
  private rowOn = new Uint8Array(0)
  private cA = new Int32Array(0)
  private cB = new Int32Array(0)
  /** Each coupling's ratio r, its torque at no relative speed T0 and its rate D (set by the owner each step). */
  cR = new Float64Array(0)
  cT0 = new Float64Array(0)
  cD = new Float64Array(0)

  /** Outside torque on each body at its old speed, N·m, and its stiffness d(−torque)/dω ≥ 0: set by the owners each step. */
  torque = new Float64Array(0)
  stiff = new Float64Array(0)

  /** Results of the last step: each row's torque λ (0 when off), each coupling's torque, each body's joint torque. */
  lambda = new Float64Array(0)
  couplingTorque = new Float64Array(0)
  jointTorque = new Float64Array(0)

  /** Speeds, rad/s: a view into the truck's buffer once bound. */
  slice: StateSlice | null = null
  omega: Float64Array = new Float64Array(0)
  /** The speeds at the start of the last step, brought onto its joints: (omega − omegaStart) / h is each body's acceleration. */
  omegaStart = new Float64Array(0)

  // Topology, rebuilt when a row changes.
  private dirty = true
  private m = 0
  private rank = 0
  private nq = 0
  private activeRow = new Int32Array(0)
  private C = new Float64Array(0) // rows × bodies, reduced in place
  private E = new Float64Array(0) // rows × rows, the row operations
  private eLen = new Int32Array(0)
  private eIdx = new Int32Array(0) // E's columns, sparse (rows × rows)
  private eVal = new Float64Array(0)
  private pivotCol = new Int32Array(0)
  private isPivot = new Int8Array(0)
  private freeCol = new Int32Array(0)
  private G = new Float64Array(0) // bodies × nq (stride nb)
  private gLen = new Int32Array(0)
  private gIdx = new Int32Array(0) // bodies × nb
  private gVal = new Float64Array(0)
  private L = new Float64Array(0) // Cholesky factor of Gᵀ·J·G (stride nb)
  private Mq = new Float64Array(0) // Gᵀ·J·G (stride nb)
  // Step scratch.
  private A = new Float64Array(0)
  private rhs = new Float64Array(0)
  private q = new Float64Array(0)
  private dq = new Float64Array(0)
  private wv = new Float64Array(0) // couplings × nb: each coupling's direction in q
  private wLen = new Int32Array(0)
  private wIdx = new Int32Array(0)
  private prev = new Float64Array(0)
  private mu = new Float64Array(0)
  private vtmp = new Float64Array(0)

  constructor(name: string) {
    this.name = name
  }

  get bodies() { return this.nb }
  get rowCount() { return this.nr }
  get couplings() { return this.nc }
  /** How many speeds are free with the rows now on (after the last rebuild). */
  get freeSpeeds() { return this.nq }

  // ---- Building ---------------------------------------------------------------------------------------------------

  addBody(name: string, inertia: number): number {
    this.open()
    if (!(inertia > 0)) throw new Error(`${this.name}: body "${name}" needs an inertia above 0`)
    this.J0.push(inertia)
    this.bodyNames.push(name)
    return this.nb++
  }

  /** A joint `ka·ω_a + kb·ω_b + kc·ω_c = 0` (c = −1 for two bodies). */
  addRow(name: string, a: number, ka: number, b: number, kb: number, c = -1, kc = 0, on = true): number {
    this.open()
    this.rows.push({ b: [a, b, c], k: [ka, kb, c < 0 ? 0 : kc], on })
    this.rowNames.push(name)
    return this.nr++
  }

  /** Gear pair: `ω_a = r·ω_b`. */
  addGear(name: string, a: number, b: number, r: number, on = true) {
    return this.addRow(name, a, 1, b, -r, -1, 0, on)
  }

  /** Open differential: carrier c, sides a and b, a share f of the carrier's torque to side a. */
  addDiff(name: string, c: number, a: number, b: number, f: number) {
    return this.addRow(name, c, 1, a, -f, b, -(1 - f))
  }

  addCoupling(name: string, a: number, b: number, r = 1): number {
    this.open()
    this.coup.push({ a, b, r })
    this.couplingNames.push(name)
    return this.nc++
  }

  private open() {
    if (this.sealed) throw new Error(`${this.name} is sealed: build it before seal()`)
  }

  /** Fixes the sizes, reserves the speeds in the truck's state and allocates every scratch array. */
  seal(layout: StateLayout) {
    this.open()
    this.sealed = true
    const nb = this.nb, nr = this.nr, nc = this.nc
    this.J = Float64Array.from(this.J0)
    this.rowB = new Int32Array(nr * 3)
    this.rowK = new Float64Array(nr * 3)
    this.rowOn = new Uint8Array(nr)
    this.rows.forEach((r, i) => {
      for (let j = 0; j < 3; j++) {
        this.rowB[i * 3 + j] = r.b[j]
        this.rowK[i * 3 + j] = r.k[j]
      }
      this.rowOn[i] = r.on ? 1 : 0
    })
    this.cA = Int32Array.from(this.coup.map((c) => c.a))
    this.cB = Int32Array.from(this.coup.map((c) => c.b))
    this.cR = Float64Array.from(this.coup.map((c) => c.r))
    this.cT0 = new Float64Array(nc)
    this.cD = new Float64Array(nc)
    this.torque = new Float64Array(nb)
    this.stiff = new Float64Array(nb)
    this.lambda = new Float64Array(nr)
    this.couplingTorque = new Float64Array(nc)
    this.jointTorque = new Float64Array(nb)
    this.slice = layout.reserve(this.name, nb)
    this.omega = new Float64Array(nb)
    const mr = Math.max(1, nr)
    this.activeRow = new Int32Array(mr)
    this.C = new Float64Array(mr * nb)
    this.E = new Float64Array(mr * mr)
    this.eLen = new Int32Array(mr)
    this.eIdx = new Int32Array(mr * mr)
    this.eVal = new Float64Array(mr * mr)
    this.pivotCol = new Int32Array(mr)
    this.isPivot = new Int8Array(nb)
    this.freeCol = new Int32Array(nb)
    this.G = new Float64Array(nb * nb)
    this.gLen = new Int32Array(nb)
    this.gIdx = new Int32Array(nb * nb)
    this.gVal = new Float64Array(nb * nb)
    this.L = new Float64Array(nb * nb)
    this.Mq = new Float64Array(nb * nb)
    this.A = new Float64Array(nb * nb)
    this.rhs = new Float64Array(nb)
    this.q = new Float64Array(nb)
    this.dq = new Float64Array(nb)
    this.wv = new Float64Array(Math.max(1, nc) * nb)
    this.wLen = new Int32Array(Math.max(1, nc))
    this.wIdx = new Int32Array(Math.max(1, nc) * nb)
    this.prev = new Float64Array(nb)
    this.omegaStart = new Float64Array(nb)
    this.mu = new Float64Array(mr)
    this.vtmp = new Float64Array(nb)
    this.J0 = []
    this.rows = []
    this.coup = []
    this.dirty = true
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    if (!this.slice) throw new Error(`${this.name}: seal() before bind()`)
    this.omega = layout.view(buffer, this.slice)
    this.dirty = true
  }

  // ---- Changing joints ----------------------------------------------------------------------------------------------

  setActive(row: number, on: boolean) {
    const v = on ? 1 : 0
    if (this.rowOn[row] !== v) {
      this.rowOn[row] = v
      this.dirty = true
    }
  }

  isActive(row: number) { return this.rowOn[row] === 1 }

  /** A gear row's ratio (`ω_a = r·ω_b`). */
  setRatio(row: number, r: number) {
    const k = -r
    if (this.rowK[row * 3 + 1] !== k) {
      this.rowK[row * 3 + 1] = k
      this.dirty = true
    }
  }

  setInertia(body: number, inertia: number) {
    if (!(inertia > 0)) throw new Error(`${this.name}: inertia must be above 0`)
    if (!this.sealed) {
      this.J0[body] = inertia
      return
    }
    if (this.J[body] !== inertia) {
      this.J[body] = inertia
      this.dirty = true
    }
  }

  /** A coupling for this step: `T = T0 + D·(ω_a − r·ω_b)` at the new speeds. D ≥ 0. */
  setCoupling(i: number, r: number, T0: number, D: number) {
    this.cR[i] = r
    this.cT0[i] = T0
    this.cD[i] = D
  }

  /** Clears every body's torque and stiffness and every coupling (D = 0, T0 = 0) before the owners add theirs. */
  clearLoads() {
    this.torque.fill(0)
    this.stiff.fill(0)
    this.cT0.fill(0)
    this.cD.fill(0)
  }

  /** Adds friction of `capacity` N·m to a body, as contracts.ts `addFriction` does for a wheel. */
  addFriction(body: number, capacity: number, hold: number) {
    const w = this.omega[body]
    const rate = capacity / Math.max(Math.abs(w), hold)
    this.torque[body] -= rate * w
    this.stiff[body] += rate
  }

  /** Forces a rebuild (after the speeds were set by hand, a reset or a restored snapshot). */
  invalidate() { this.dirty = true }

  // ---- Topology -----------------------------------------------------------------------------------------------------

  private rebuild() {
    const nb = this.nb, mr = Math.max(1, this.nr)
    const C = this.C, E = this.E
    let m = 0
    for (let r = 0; r < this.nr; r++) if (this.rowOn[r]) this.activeRow[m++] = r
    this.m = m
    C.fill(0)
    E.fill(0)
    for (let i = 0; i < m; i++) {
      const r = this.activeRow[i]
      for (let j = 0; j < 3; j++) {
        const b = this.rowB[r * 3 + j]
        if (b >= 0) C[i * nb + b] += this.rowK[r * 3 + j]
      }
      E[i * mr + i] = 1
    }
    // Gauss-Jordan with partial pivoting, columns in body order (owners list bodies from the engine end towards the
    // wheels, so the free speeds are the wheels' and the shafts' between springs).
    this.isPivot.fill(-1)
    let rank = 0
    for (let j = 0; j < nb && rank < m; j++) {
      let best = -1
      let bestAbs = PIVOT_EPS
      for (let p = rank; p < m; p++) {
        const a = Math.abs(C[p * nb + j])
        if (a > bestAbs) {
          bestAbs = a
          best = p
        }
      }
      if (best < 0) continue
      if (best !== rank) {
        for (let k = 0; k < nb; k++) {
          const t = C[rank * nb + k]
          C[rank * nb + k] = C[best * nb + k]
          C[best * nb + k] = t
        }
        for (let k = 0; k < m; k++) {
          const t = E[rank * mr + k]
          E[rank * mr + k] = E[best * mr + k]
          E[best * mr + k] = t
        }
      }
      const inv = 1 / C[rank * nb + j]
      for (let k = 0; k < nb; k++) C[rank * nb + k] *= inv
      for (let k = 0; k < m; k++) E[rank * mr + k] *= inv
      C[rank * nb + j] = 1
      for (let p = 0; p < m; p++) {
        if (p === rank) continue
        const f = C[p * nb + j]
        if (f === 0) continue
        for (let k = 0; k < nb; k++) C[p * nb + k] -= f * C[rank * nb + k]
        for (let k = 0; k < m; k++) E[p * mr + k] -= f * E[rank * mr + k]
        C[p * nb + j] = 0
      }
      this.pivotCol[rank] = j
      this.isPivot[j] = rank
      rank++
    }
    this.rank = rank
    let nq = 0
    for (let j = 0; j < nb; j++) if (this.isPivot[j] < 0) this.freeCol[nq++] = j
    this.nq = nq
    // The free speeds' basis: a free body follows its own q; a pivot body follows −(its row's entries in free columns).
    const G = this.G
    G.fill(0)
    for (let k = 0; k < nq; k++) G[this.freeCol[k] * nb + k] = 1
    for (let r = 0; r < rank; r++) {
      const p = this.pivotCol[r]
      for (let k = 0; k < nq; k++) G[p * nb + k] = -C[r * nb + this.freeCol[k]]
    }
    for (let i = 0; i < nb; i++) {
      let n = 0
      for (let k = 0; k < nq; k++) {
        const v = G[i * nb + k]
        if (Math.abs(v) > G_EPS) {
          this.gIdx[i * nb + n] = k
          this.gVal[i * nb + n] = v
          n++
        }
      }
      this.gLen[i] = n
    }
    // Gᵀ·J·G and its factor.
    const M = this.Mq
    M.fill(0)
    for (let i = 0; i < nb; i++) {
      const Ji = this.J[i], n = this.gLen[i], o = i * nb
      for (let x = 0; x < n; x++) {
        const kx = this.gIdx[o + x], vx = Ji * this.gVal[o + x]
        for (let y = 0; y < n; y++) M[kx * nb + this.gIdx[o + y]] += vx * this.gVal[o + y]
      }
    }
    for (let i = 0; i < nq * nb; i++) this.L[i] = M[i]
    cholesky(this.L, nq, nb)
    // E's columns, sparse (a tree's row operations touch few rows), for the row torques λ = Eᵀ·μ.
    for (let k = 0; k < m; k++) {
      let n = 0
      for (let r = 0; r < rank; r++) {
        const v = E[r * mr + k]
        if (v !== 0) {
          this.eIdx[k * mr + n] = r
          this.eVal[k * mr + n] = v
          n++
        }
      }
      this.eLen[k] = n
    }
    this.dirty = false
  }

  private ensure() {
    if (this.dirty) this.rebuild()
  }

  /** q = (Gᵀ·J·G)⁻¹·Gᵀ·J·ω: the free speeds that keep the bodies' momentum (into `this.q`). */
  private projectQ() {
    const nb = this.nb, nq = this.nq, q = this.q
    for (let k = 0; k < nq; k++) q[k] = 0
    for (let i = 0; i < nb; i++) {
      const p = this.J[i] * this.omega[i], n = this.gLen[i], o = i * nb
      if (p === 0) continue
      for (let x = 0; x < n; x++) q[this.gIdx[o + x]] += p * this.gVal[o + x]
    }
    cholSolve(this.L, q, nq, nb)
  }

  private speedsFrom(q: Float64Array, out: Float64Array) {
    const nb = this.nb
    for (let i = 0; i < nb; i++) {
      let v = 0
      const n = this.gLen[i], o = i * nb
      for (let x = 0; x < n; x++) v += this.gVal[o + x] * q[this.gIdx[o + x]]
      out[i] = v
    }
  }

  /** Brings the speeds onto the joints now on, keeping momentum (a collar or lock going in). */
  project() {
    this.ensure()
    this.projectQ()
    this.speedsFrom(this.q, this.omega)
  }

  /**
   * How much the relative speed `u = ka·ω_a + kb·ω_b` changes per unit impulse along it (N·m·s), with every joint now on:
   * 1 / the effective inertia across it.
   */
  mobility(a: number, ka: number, b: number, kb: number): number {
    this.ensure()
    const v = this.vtmp
    this.direction(a, ka, b, kb, v)
    const nq = this.nq, t = this.dq
    for (let k = 0; k < nq; k++) t[k] = v[k]
    cholSolve(this.L, t, nq, this.nb)
    let s = 0
    for (let k = 0; k < nq; k++) s += v[k] * t[k]
    return s
  }

  /** An impulse P (N·m·s) along `u = ka·ω_a + kb·ω_b`: P·ka on a and P·kb on b, shared through every joint now on. */
  impulse(a: number, ka: number, b: number, kb: number, P: number) {
    this.project()
    const v = this.vtmp
    this.direction(a, ka, b, kb, v)
    const nq = this.nq, t = this.dq
    for (let k = 0; k < nq; k++) t[k] = P * v[k]
    cholSolve(this.L, t, nq, this.nb)
    for (let k = 0; k < nq; k++) this.q[k] += t[k]
    this.speedsFrom(this.q, this.omega)
  }

  /** Gᵀ·(ka·e_a + kb·e_b) into v. */
  private direction(a: number, ka: number, b: number, kb: number, v: Float64Array) {
    const nb = this.nb
    for (let k = 0; k < this.nq; k++) v[k] = 0
    for (let x = 0; x < this.gLen[a]; x++) v[this.gIdx[a * nb + x]] += ka * this.gVal[a * nb + x]
    if (b >= 0) for (let x = 0; x < this.gLen[b]; x++) v[this.gIdx[b * nb + x]] += kb * this.gVal[b * nb + x]
  }

  // ---- The step -----------------------------------------------------------------------------------------------------

  solve(h: number) {
    this.ensure()
    const nb = this.nb, nq = this.nq, nc = this.nc
    const om = this.omega, prev = this.prev, proj = this.omegaStart, q = this.q, dq = this.dq
    const A = this.A, rhs = this.rhs, M = this.Mq
    const J = this.J, tau = this.torque, S = this.stiff
    for (let i = 0; i < nb; i++) prev[i] = om[i]
    // Old speeds on the joints (a collar or lock just in shares momentum here).
    this.projectQ()
    this.speedsFrom(q, proj)

    // Matrix: Gᵀ·J·G / h + Gᵀ·S·G + Σ D·w·wᵀ; right side: Gᵀ·τ' − Σ w·(T0 + D·w·q).
    const ih = 1 / h
    for (let r = 0; r < nq; r++) {
      const o = r * nb
      for (let c = 0; c < nq; c++) A[o + c] = M[o + c] * ih
      rhs[r] = 0
    }
    for (let i = 0; i < nb; i++) {
      const n = this.gLen[i], o = i * nb
      if (n === 0) continue
      const s = S[i]
      // The torque was taken at the body's own old speed; carry it to the projected one.
      const t = tau[i] - s * (proj[i] - prev[i])
      for (let x = 0; x < n; x++) {
        const kx = this.gIdx[o + x], vx = this.gVal[o + x]
        rhs[kx] += t * vx
        if (s !== 0) for (let y = 0; y < n; y++) A[kx * nb + this.gIdx[o + y]] += s * vx * this.gVal[o + y]
      }
    }
    for (let c = 0; c < nc; c++) {
      const a = this.cA[c], b = this.cB[c], r = this.cR[c], D = this.cD[c], T0 = this.cT0[c]
      const w = this.wv, wo = c * nb
      for (let k = 0; k < nq; k++) w[wo + k] = 0
      for (let x = 0; x < this.gLen[a]; x++) w[wo + this.gIdx[a * nb + x]] += this.gVal[a * nb + x]
      for (let x = 0; x < this.gLen[b]; x++) w[wo + this.gIdx[b * nb + x]] -= r * this.gVal[b * nb + x]
      let n = 0
      let u = 0
      for (let k = 0; k < nq; k++) {
        const v = w[wo + k]
        if (v !== 0) {
          this.wIdx[wo + n++] = k
          u += v * q[k]
        }
      }
      this.wLen[c] = n
      const f = T0 + D * u
      for (let x = 0; x < n; x++) {
        const kx = this.wIdx[wo + x], vx = w[wo + kx]
        rhs[kx] -= vx * f
        if (D !== 0) for (let y = 0; y < n; y++) {
          const ky = this.wIdx[wo + y]
          A[kx * nb + ky] += D * vx * w[wo + ky]
        }
      }
    }
    for (let k = 0; k < nq; k++) dq[k] = rhs[k]
    cholesky(A, nq, nb)
    cholSolve(A, dq, nq, nb)
    for (let k = 0; k < nq; k++) q[k] += dq[k]
    this.speedsFrom(q, om)

    // Couplings' torques at the new speeds, and what each body's torques leave over its acceleration: the joints' share.
    const jt = this.jointTorque
    for (let i = 0; i < nb; i++) jt[i] = (J[i] * (om[i] - proj[i])) * ih - (tau[i] - S[i] * (om[i] - prev[i]))
    for (let c = 0; c < nc; c++) {
      const a = this.cA[c], b = this.cB[c], r = this.cR[c], wo = c * nb
      let u = 0
      for (let x = 0; x < this.wLen[c]; x++) {
        const k = this.wIdx[wo + x]
        u += this.wv[wo + k] * q[k]
      }
      const T = this.cT0[c] + this.cD[c] * u
      this.couplingTorque[c] = T
      jt[a] += T
      jt[b] -= r * T
    }
    // Row torques: the reduced rows have unit pivots, so μ_r is the joint torque at row r's pivot body; λ = Eᵀ·μ.
    const m = this.m, mr = Math.max(1, this.nr), mu = this.mu
    for (let r = 0; r < m; r++) mu[r] = r < this.rank ? jt[this.pivotCol[r]] : 0
    this.lambda.fill(0)
    for (let k = 0; k < m; k++) {
      let v = 0
      const n = this.eLen[k], o = k * mr
      for (let x = 0; x < n; x++) v += this.eVal[o + x] * mu[this.eIdx[o + x]]
      this.lambda[this.activeRow[k]] = v
    }
  }
}

/** In-place Cholesky of the leading n × n block of a (stride s); lower triangle holds L. */
function cholesky(a: Float64Array, n: number, s: number) {
  for (let j = 0; j < n; j++) {
    let d = a[j * s + j]
    for (let k = 0; k < j; k++) d -= a[j * s + k] * a[j * s + k]
    if (!(d > 0)) throw new Error(`ShaftSystem: matrix not positive definite at ${j} (${d})`)
    d = Math.sqrt(d)
    a[j * s + j] = d
    for (let i = j + 1; i < n; i++) {
      let v = a[i * s + j]
      for (let k = 0; k < j; k++) v -= a[i * s + k] * a[j * s + k]
      a[i * s + j] = v / d
    }
  }
}

/** Solves L·Lᵀ·x = b in place (x into b). */
function cholSolve(L: Float64Array, b: Float64Array, n: number, s: number) {
  for (let i = 0; i < n; i++) {
    let v = b[i]
    for (let k = 0; k < i; k++) v -= L[i * s + k] * b[k]
    b[i] = v / L[i * s + i]
  }
  for (let i = n - 1; i >= 0; i--) {
    let v = b[i]
    for (let k = i + 1; k < n; k++) v -= L[k * s + i] * b[k]
    b[i] = v / L[i * s + i]
  }
}
