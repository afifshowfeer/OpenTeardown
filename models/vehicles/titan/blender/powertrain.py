"""The Titan's V6, clutch and gearbox, outside and in (task 13 phase 3). Called by build.py, whose module is passed as `B`.

Layout along the truck (Z, m), from the front: fan 3.05, damper 2.77, timing gears 2.60 to 2.69, the V6's cylinders 2.47 to
2.15, its rear face 2.03 (spec ENGINE_LAYOUT.backZ), flywheel and clutch to 1.86, the bell housing to 1.62, the gearbox's
front box to 1.175, its back box (splitter and range) to 0.90, the output flange 0.84. All *provisional*.

Moving nodes carry what the page turns them by (src/scene/trains.ts): `by` a list of [shaft, turns of this part about its
`axis` for a turn of that shaft], from the tooth counts in spec.ts (GEAR_TEETH, DRIVE_TEETH), or, in the engine, `rig` and
`cylinder` (src/sim/crank.ts, src/sim/valves.ts).
"""

import math

import bmesh
from mathutils import Matrix, Vector

import gears as G
import shapes as S

DEG = math.pi / 180
CAS, DARK, STEEL, RUB = 0, 1, 2, 3


def moving(B, b, name, bm, mat, parent, at, **props):
    """A part whose origin is at truck point `at` (its axis): built in place, moved to its own origin."""
    m = B.about(bm, at)
    return b.mesh_object(name, bm, mat, parent, at=m, smooth=30, **props)


class V6:
    """The engine's geometry from the spec, as src/sim/crank.ts works it out."""

    def __init__(self, spec):
        E, L = spec["ENGINE"], spec["ENGINE_LAYOUT"]
        self.y = L["crankY"]
        self.back = L["backZ"]
        self.r = E["stroke"] / 2
        self.rod = E["rod"]
        self.bore = E["bore"]
        self.deck = L["deck"]
        self.pitch = L["pitch"]
        self.offset = L["bankOffset"]
        self.throws = [t * DEG for t in E["throws"]]
        self.lean = E["bankAngle"] / 2 * DEG
        self.cyl = []
        for i in range(6):
            side, k = (-1 if i < 3 else 1), i % 3
            self.cyl.append({"n": i + 1, "side": side, "k": k, "z": self.back + L["firstZ"] + (2 - k) * self.pitch + (self.offset if side > 0 else 0)})
        last = -1e-6
        for n in E["firingOrder"]:
            c = self.cyl[n - 1]
            top = c["side"] * self.lean - self.throws[c["k"]]
            c["fires"] = top + 2 * math.pi * math.ceil((last - top) / (2 * math.pi) - 1e-9)
            last = c["fires"] + 1e-6

    def at(self, side, a, u, z):
        """A point in a bank's axes (a: across, away from the other bank; u: up the cylinders) in the truck's frame."""
        c, s = math.cos(self.lean), math.sin(self.lean)
        return (side * (a * c + u * s), self.y - a * s + u * c, z)

    def up(self, side):
        return (side * math.sin(self.lean), math.cos(self.lean), 0)

    def out(self, side):
        return (side * math.cos(self.lean), -math.sin(self.lean), 0)

    def pin(self, k, crank=0.0):
        a = self.throws[k] + crank
        return self.r * math.sin(a), self.y + self.r * math.cos(a)

    def piston(self, c, crank=0.0):
        a = self.throws[c["k"]] + crank - c["side"] * self.lean
        s = self.r * math.sin(a)
        return self.r * math.cos(a) + math.sqrt(self.rod ** 2 - s * s)


def lift(event, phase_deg):
    """A valve's lift, m, `phase_deg` crank degrees after its cylinder fires (src/sim/valves.ts has the same)."""
    span = event["closes"] - event["opens"]
    u = ((phase_deg - event["opens"]) % 720) / span
    return event["lift"] * math.sin(math.pi * u) ** 2 if u < 1 else 0.0


def bank_box(e, side, a0, a1, u0, u1, z0, z1, r=0.01, segments=2):
    """A rounded box in a bank's axes."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((a1 - a0, u1 - u0, z1 - z0, 1)))
    if r:
        S.bevel(bm, min(r, (a1 - a0) / 2.05, (u1 - u0) / 2.05, (z1 - z0) / 2.05), segments)
    X, Y, Z = (S.TD(*e.out(side)), S.TD(*e.up(side)), S.TD(0, 0, 1))
    m = Matrix((X, Y, Z)).transposed().to_4x4()
    m.translation = S.T(*e.at(side, (a0 + a1) / 2, (u0 + u1) / 2, (z0 + z1) / 2))
    S.transform(bm, m)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


TIMING_Z = 2.635  # the timing gears' plane


def timing(spec):
    """The timing gears about the crank's centre line: name -> (x, y from the crank, teeth, phase). 4 mm module."""
    m, cam_y = 0.004, spec["VALVE_GEAR"]["camY"]
    crank = (0.0, 0.0, 32, 0.1)
    out = {"crank": crank, "cam": (0.0, cam_y, 64, G.mesh_phase((0, 0), 32, 0.1, (0, cam_y), 64))}
    a = math.radians(-8.7)
    for side, tag in ((1, "compressor"), (-1, "pump")):
        d1, d2 = (32 + 52) * m / 2, (52 + 28) * m / 2
        i = (side * d1 * math.cos(a), d1 * math.sin(a))
        c = (side * (d1 + d2) * math.cos(a), (d1 + d2) * math.sin(a))
        pi_ = G.mesh_phase((0, 0), 32, 0.1, i, 52)
        out[f"{tag}_idler"] = (*i, 52, pi_)
        out[tag] = (*c, 28, G.mesh_phase(i, 52, pi_, c, 28))
    o = (0.0, -(32 + 24) * m / 2)
    out["oil"] = (*o, 24, G.mesh_phase((0, 0), 32, 0.1, o, 24))
    return out


def engine(B):
    """The V6: block, heads, covers, sump and timing case (the casing), what hangs on it, and everything that turns or slides
    inside; the fan on its hydraulic motor and the cooling package ahead of it."""
    b = B.Builder("engine")
    m = b.m
    spec = B.SPEC
    e = V6(spec)
    y, back = e.y, e.back
    dt = b.empty("Drivetrain", B.T(0, 0, 0), B.root(), size=0.3)
    eng = b.empty("Engine", B.T(0, y, 2.31), dt, size=0.3, note="the engine's mounts; its crank turns the flywheel (node Flywheel)")
    z0, z1 = back, back + 0.56  # the block
    zm = (z0 + z1) / 2
    gearsat = timing(spec)

    # ---- The casing: crankcase, banks, heads, covers, sump, timing case, flywheel housing.
    prof = [(-0.2, -0.16), (0.2, -0.16), (0.215, -0.1), (0.215, 0.05), (0.19, 0.13), (0.08, 0.24), (-0.08, 0.24), (-0.19, 0.13), (-0.215, 0.05), (-0.215, -0.1)]
    bm = S.plate(prof, z1 - z0, S.frame_at((0, y, zm), (1, 0, 0), (0, 1, 0)))
    S.bevel(bm, 0.008, 1)
    for s in (1, -1):
        S.box(0.012, 0.03, z1 - z0 - 0.02, (s * 0.219, y - 0.135, zm), bm)  # the sump's rail
        for k in range(5):  # ribs down the crankcase's sides
            S.box(0.012, 0.15, 0.016, (s * 0.219, y - 0.03, z0 + 0.06 + k * 0.11), bm)
    pts_steel = []
    for side in (1, -1):
        zz = [c["z"] for c in e.cyl if c["side"] == side]
        lo, hi = min(zz) - 0.078, max(zz) + 0.078
        S.join(bm, bank_box(e, side, -0.1, 0.105, 0.14, 0.426, lo, hi, r=0.012))
        for zc in zz:  # a head to each cylinder, with its bolts, under one cover
            S.join(bm, bank_box(e, side, -0.118, 0.118, 0.43, 0.54, zc - 0.074, zc + 0.074, r=0.01))
            S.join(bm, bank_box(e, side, 0.1, 0.112, 0.2, 0.4, zc - 0.045, zc + 0.045, r=0.006, segments=1))  # core plates
            for a, dz in ((-0.105, 0.06), (-0.105, -0.06), (0.105, 0.06), (0.105, -0.06)):
                pts_steel.append((e.at(side, a, 0.54, zc + dz), e.up(side)))
        S.join(bm, S.set_material(bank_box(e, side, -0.108, 0.086, 0.541, 0.556, lo + 0.008, hi - 0.008, r=0.004, segments=1), DARK))
        cover = bank_box(e, side, -0.1, 0.078, 0.55, 0.62, lo + 0.018, hi - 0.018, r=0.022, segments=3)
        for k in range(3):
            S.join(cover, bank_box(e, side, -0.055 + k * 0.04, -0.047 + k * 0.04, 0.615, 0.626, lo + 0.05, hi - 0.05, r=0.003, segments=1))
        S.join(bm, S.set_material(cover, DARK))
        for k in range(5):
            zz_ = lo + 0.03 + k * (hi - lo - 0.06) / 4
            for a in (-0.104, 0.082):
                pts_steel.append((e.at(side, a, 0.556, zz_), e.up(side)))
    for p, d in pts_steel:
        S.join(bm, S.set_material(B.bolt_heads([p], d, scale=0.6), STEEL))
    filler = e.at(-1, -0.01, 0.62, 2.42)
    S.join(bm, S.set_material(S.cylinder(filler, e.at(-1, -0.01, 0.645, 2.42), 0.028, 14), STEEL))
    # Sump, deep under the middle, a flange and drain plug; the timing case; the flywheel housing.
    S.rounded_box(0.4, 0.14, 0.5, (0, y - 0.225, 2.33), r=0.03, segments=2, bm=bm)
    S.rounded_box(0.36, 0.18, 0.34, (0, y - 0.37, 2.38), r=0.04, segments=3, bm=bm)
    S.join(bm, S.set_material(S.cylinder((0.17, y - 0.43, 2.4), (0.19, y - 0.43, 2.4), 0.014, 6), STEEL))
    case = [(-0.38, -0.12), (-0.25, -0.17), (0.25, -0.17), (0.38, -0.12), (0.39, -0.02), (0.36, 0.03), (0.2, 0.17), (0.14, 0.32), (-0.14, 0.32),
            (-0.2, 0.17), (-0.36, 0.03), (-0.39, -0.02)]
    tc = S.plate(case, 0.075, S.frame_at((0, y, z1 + 0.0385), (1, 0, 0), (0, 1, 0)))
    S.bevel(tc, 0.01, 2)
    S.join(bm, tc)
    cx = [case[i] for i in range(len(case))]
    for i in range(len(cx)):  # bolts round the timing case
        p, q = cx[i], cx[(i + 1) % len(cx)]
        for t in (0.25, 0.75):
            S.join(bm, S.set_material(B.bolt_heads([((p[0] + (q[0] - p[0]) * t) * 0.95, y + 0.05 + (p[1] + (q[1] - p[1]) * t - 0.05) * 0.93, z1 + 0.076)], (0, 0, 1), scale=0.5), STEEL))
    S.revolve([(0.15, 0.0), (0.3, 0.0), (0.33, 0.012), (0.33, 0.066), (0.342, 0.07), (0.342, 0.085), (0.318, 0.085), (0.318, 0.014), (0.15, 0.014), (0.15, 0.0)], 40,
              S.axis_matrix((0, y, back), (0, 0, -1)), bm)
    # Front end: the crank's damper and pulley, water pump, alternator low on the right, one belt.
    bz = 2.765
    S.join(bm, S.set_material(S.revolve([(0.0, 0.0), (0.05, 0.0), (0.05, 0.012), (0.125, 0.016), (0.13, 0.024), (0.13, 0.05), (0.095, 0.054), (0.095, 0.07),
                                         (0.045, 0.074), (0.0, 0.074)], 36, S.axis_matrix((0, y, z1 + 0.077), (0, 0, 1))), DARK))
    wp, alt = (0.08, y + 0.235, 0.06), (-0.33, y + 0.13, 0.036)
    S.revolve([(0.0, 0.0), (0.075, 0.0), (0.075, 0.03), (0.045, 0.045), (0.03, 0.1), (0.0, 0.1)], 20, S.axis_matrix((wp[0], wp[1], z1 + 0.07), (0, 0, 1)), bm)
    S.join(bm, S.set_material(S.cylinder((wp[0], wp[1], bz - 0.013), (wp[0], wp[1], bz + 0.013), wp[2], 24), DARK))
    body = S.cylinder((alt[0], alt[1], 2.6), (alt[0], alt[1], 2.735), 0.058, 20)
    for k in range(4):
        S.torus(0.059, 0.005, S.axis_matrix((alt[0], alt[1], 2.625 + k * 0.028), (0, 0, 1)), 20, 4, body)
    S.cylinder((alt[0], alt[1], 2.73), (alt[0], alt[1], bz), 0.011, 8, body)
    S.join(bm, S.set_material(body, STEEL))
    S.join(bm, S.set_material(S.cylinder((alt[0], alt[1], bz - 0.013), (alt[0], alt[1], bz + 0.013), alt[2], 20), DARK))
    S.join(bm, S.set_material(B.belt([(0, y, 0.1), wp, alt], bz), RUB))
    # Starter on the right of the flywheel housing; oil and fuel filters hanging on the right of the crankcase.
    st = S.cylinder((-0.275, y - 0.19, back - 0.01), (-0.275, y - 0.19, back + 0.2), 0.045, 16)
    S.cylinder((-0.275, y - 0.125, back + 0.03), (-0.275, y - 0.125, back + 0.15), 0.022, 12, st)
    S.join(bm, S.set_material(st, DARK))
    for fz in (2.3, 2.395):
        S.join(bm, S.set_material(S.capsule_tank((-0.275, y - 0.05, fz), (-0.275, y - 0.24, fz), 0.042, 16, 0.25), DARK))
        S.box(0.08, 0.03, 0.085, (-0.25, y - 0.04, fz), bm)
    # Mounts: brackets from the timing case and the flywheel housing to the rails, rubber between.
    for s in (1, -1):
        for mz, yy, x0 in ((z1 + 0.035, y - 0.07, 0.37), (back - 0.045, y - 0.04, 0.315)):
            w = 0.392 - x0
            S.box(max(0.02, w), 0.07, 0.06, (s * (x0 + w / 2 - 0.004), yy, mz), bm)
            S.join(bm, S.set_material(S.rounded_box(0.018, 0.1, 0.09, (s * 0.4, yy, mz), r=0.006), RUB))
    b.mesh_object("EngineBlock", bm, [m["casing"], m["dark"], m["steel"], m["rubber"]], eng, smooth=True, role="casing")

    # ---- Exhaust: a log along each bank's inner side, both into the turbine's twin entry; the turbo in the valley.
    ty, tz = y + 0.545, 2.155
    bme = bmesh.new()
    for side in (1, -1):
        zz = [c["z"] for c in e.cyl if c["side"] == side]
        log = e.at(side, -0.185, 0.44, 0)
        for zc in zz:
            S.tube_path([e.at(side, -0.118, 0.485, zc - 0.03), e.at(side, -0.155, 0.475, zc - 0.03), (log[0], log[1], zc - 0.035)], 0.023, 10, bme)
        S.cylinder((log[0], log[1], min(zz) - 0.05), (log[0], log[1], max(zz) + 0.0), 0.032, 12, bme)
        S.tube_path([(log[0], log[1], min(zz) - 0.05), (side * 0.085, y + 0.44, min(zz) - 0.055), (side * 0.035, ty - 0.075, tz)], 0.03, 12, bme)
    b.mesh_object("ExhaustManifold", bme, m["dark"], eng, smooth=True)
    T = lambda z: S.axis_matrix((0, ty, z), (0, 0, 1))
    bmt = bmesh.new()
    for z, r0, tube, hand in ((tz, 0.072, 0.028, 1), (tz + 0.155, 0.078, 0.03, -1)):  # the two volutes, growing round
        n, k_ = 28, 10
        rows = []
        for i in range(n + 1):
            f = i / n
            a = hand * (f * 2 * math.pi) - math.pi / 2
            t_ = tube * (0.45 + 0.55 * f)
            R = r0 * 0.72 + t_
            rows.append([bmt.verts.new(S.T((R + t_ * math.cos(q)) * math.cos(a), ty + (R + t_ * math.cos(q)) * math.sin(a), z + t_ * math.sin(q)))
                         for q in (2 * math.pi * j / k_ for j in range(k_))])
        for p, q in zip(rows, rows[1:]):
            for j in range(k_):
                bmt.faces.new((p[j], q[j], q[(j + 1) % k_], p[(j + 1) % k_]))
        bmt.faces.new(rows[0])
        bmt.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bmt, faces=bmt.faces[:])
    S.revolve([(0.045, -0.05), (0.052, -0.05), (0.058, 0.0), (0.05, 0.04), (0.03, 0.05), (0.03, 0.105), (0.055, 0.115), (0.062, 0.155), (0.05, 0.2), (0.043, 0.2)],
              24, T(tz), bmt)
    S.torus(0.055, 0.008, T(tz - 0.045), 24, 6, bmt)
    S.box(0.1, 0.05, 0.05, (0, ty - 0.1, tz + 0.08), bmt)  # its pedestal, with the oil's way in and out
    S.cylinder((0, ty - 0.03, tz + 0.08), (0, y + 0.26, tz + 0.08), 0.014, 10, bmt)
    b.mesh_object("Turbo", bmt, m["steel"], eng, smooth=True, role="casing", note="the housings; the wheels are TurboWheels")
    # The wheels on their shaft: twelve bent blades each.
    tw = S.cylinder((0, ty, tz - 0.03), (0, ty, tz + 0.185), 0.008, 12)
    for z, d, r_ in ((tz - 0.012, 1, 0.044), (tz + 0.165, -1, 0.047)):
        S.revolve([(0.0, -0.02), (0.012, -0.02), (0.016, 0.0), (r_, 0.018), (r_, 0.022), (0.0, 0.022)], 24, S.axis_matrix((0, ty, z), (0, 0, d)), tw)
        for k in range(12):
            a = 2 * math.pi * k / 12
            q = lambda r, da, w: tw.verts.new(S.T(r * math.cos(a + da), ty + r * math.sin(a + da), z + d * w))
            v = [q(0.013, 0.5, -0.02), q(r_ * 0.8, 0.5, -0.02), q(r_, 0.0, 0.004), q(r_, 0.0, 0.018), q(0.017, 0.0, 0.0)]
            tw.faces.new(v)
            tw.faces.new([tw.verts.new(x.co + Vector((0.0006, 0.0006, 0.0006))) for x in reversed(v)])
    moving(B, b, "TurboWheels", tw, m["gear"], eng, (0, ty, tz + 0.08), rig="spin", axis=[0, 0, 1], by=[["turbo", -1]], glow="turbine")

    # ---- Intake: a manifold outside each bank, fed from the intercooler; the boost pipe out to it.
    bmi = bmesh.new()
    for side in (1, -1):
        zz = [c["z"] for c in e.cyl if c["side"] == side]
        S.join(bmi, bank_box(e, side, 0.132, 0.168, 0.447, 0.533, min(zz) - 0.06, max(zz) + 0.06, r=0.014))
        for zc in zz:
            S.cylinder(e.at(side, 0.118, 0.485, zc + 0.03), e.at(side, 0.14, 0.487, zc + 0.03), 0.026, 10, bmi)
        end = e.at(side, 0.15, 0.49, max(zz) + 0.05)
        S.tube_path([end, e.at(side, 0.14, 0.5, 2.64), (side * 0.33, y + 0.42, 2.74), (side * 0.2, y + 0.47, 2.79)], 0.03, 12, bmi)
    S.tube_path([(0.2, y + 0.47, 2.79), (-0.2, y + 0.47, 2.79), (-0.3, 1.64, 2.95), (-0.32, 1.64, 3.2), (-0.3, 1.40, 3.58), (-0.3, 1.38, 3.68)], 0.035, 12, bmi)
    S.tube_path([(0.095, ty - 0.02, tz + 0.155), (0.13, ty - 0.005, 2.42), (0.14, y + 0.42, 2.62), (0.24, y + 0.47, 2.86), (0.32, 1.64, 2.98), (0.32, 1.64, 3.2), (0.3, 1.40, 3.58), (0.3, 1.38, 3.68)], 0.033, 12, bmi)
    b.mesh_object("IntakeManifold", bmi, m["dark"], eng, smooth=True)

    # ---- Air compressor (air.ts's) low on the left, gear-driven: finned barrel and head, its delivery.
    cx_, cy_ = gearsat["compressor"][0], y + gearsat["compressor"][1]
    bmc = S.cylinder((cx_, cy_, z1 - 0.01), (cx_, cy_, z1 - 0.2), 0.055, 18)
    S.cylinder((cx_, cy_ + 0.03, z1 - 0.12), (cx_, cy_ + 0.105, z1 - 0.12), 0.043, 16, bmc)
    for k in range(4):
        S.torus(0.045, 0.006, S.axis_matrix((cx_, cy_ + 0.06 + k * 0.013, z1 - 0.12), (0, 1, 0)), 18, 4, bmc)
    S.rounded_box(0.1, 0.03, 0.1, (cx_, cy_ + 0.12, z1 - 0.12), r=0.008, bm=bmc)
    S.tube_path([(cx_ + 0.03, cy_ + 0.12, z1 - 0.17), (cx_ + 0.03, cy_ + 0.12, z1 - 0.24), (cx_ + 0.05, cy_ + 0.17, z1 - 0.3)], 0.011, 8, bmc)
    b.mesh_object("AirCompressor", bmc, m["casing"], eng, smooth=True)
    px_, py_ = gearsat["pump"][0], y + gearsat["pump"][1]
    bmp = S.cylinder((px_, py_, z1 - 0.01), (px_, py_, z1 - 0.13), 0.045, 16)
    S.rounded_box(0.09, 0.1, 0.07, (px_, py_ + 0.03, z1 - 0.08), r=0.01, bm=bmp)
    b.mesh_object("FuelPump", bmp, m["steel"], eng, smooth=True)

    # ---- Fan on a hydraulic motor (the V6 stands 20 cm behind it), the shroud's struts carrying the motor; the cooling package.
    F, fz = 2.9, 3.05
    fc = (0, y + 0.13, fz)  # clear of axle 1 on its bump stops
    axis = S.axis_matrix((fc[0], fc[1], fz + 0.03), (0, 0, 1))
    bmf = S.revolve([(0.0, -0.05), (0.06, -0.05), (0.09, -0.03), (0.09, 0.03), (0.06, 0.05), (0.0, 0.05)], 24, axis)
    for k in range(9):
        blade = S.plate([(0.085, -0.05), (0.2, -0.075), (0.315, -0.082), (0.32, 0.072), (0.2, 0.065), (0.085, 0.05)], 0.005, Matrix.Identity(4))
        S.transform(blade, axis @ Matrix.Rotation(2 * math.pi * k / 9, 4, "Z") @ Matrix.Rotation(math.radians(26), 4, "X"))
        S.join(bmf, blade)
    moving(B, b, "Fan", bmf, m["dark"], eng, fc, rig="spin", axis=[0, 0, 1], by=[["fan", -1]], note="origin on its axis")
    fr = B.node("Frame")
    bmr = bmesh.new()
    ry = 1.075
    for cz, cw, ch, cd in ((3.85, 0.8, 0.71, 0.12), (3.72, 0.76, 0.66, 0.08)):
        mf = S.frame_at((0, ry, cz), (1, 0, 0), (0, 1, 0))
        S.frame_ring(S.rounded_rect(cw, ch, 0.02), S.rounded_rect(cw - 0.08, ch - 0.14, 0.01), cd, mf, bmr)
        S.join(bmr, S.set_material(S.plate(S.rounded_rect(cw - 0.08, ch - 0.14, 0.01), cd - 0.02, mf), 1))
        for k in range(17):  # the tubes between the tanks, standing off the core
            S.box(0.006, ch - 0.14, cd - 0.012, (-(cw - 0.1) / 2 + k * (cw - 0.1) / 16, ry, cz), bmr)
        for v in (1, -1):
            S.rounded_box(cw - 0.06, 0.06, cd + 0.02, (0, ry + v * (ch / 2 - 0.035), cz), r=0.015, bm=bmr)
    S.cylinder((fc[0], fc[1], fz - 0.03), (fc[0], fc[1], fz + 0.13), 0.33, 40, bmr, cap=False)
    S.torus(0.33, 0.012, S.axis_matrix((fc[0], fc[1], fz + 0.13), (0, 0, 1)), 40, 6, bmr)
    for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
        S.cylinder((sx * 0.24, fc[1] + sy * 0.24, fz + 0.13), (sx * 0.34, ry + sy * 0.28, 3.67), 0.012, 6, bmr)
        S.cylinder((sx * 0.233, fc[1] + sy * 0.233, fz - 0.03), (sx * 0.05, fc[1] + sy * 0.05, fz - 0.09), 0.012, 8, bmr)  # the motor's struts
    S.cylinder((fc[0], fc[1], fz - 0.02), (fc[0], fc[1], fz - 0.13), 0.055, 18, bmr)  # the hydraulic motor
    S.tube_path([(0.04, fc[1] + 0.05, fz - 0.1), (0.2, fc[1] + 0.12, fz - 0.12), (0.4, fc[1] + 0.1, fz - 0.05)], 0.012, 8, bmr)
    S.tube_path([(0.36, y + 0.32, 2.72), (0.42, 1.47, 2.95), (0.42, 1.46, 3.5), (0.34, 1.38, 3.79)], 0.028, 10, bmr)  # top hose
    S.tube_path([(0.08, y + 0.17, 2.72), (-0.1, 1.08, 2.84), (-0.365, 1.03, 2.96), (-0.365, 1.02, 3.36), (-0.32, 0.79, 3.72)], 0.028, 10, bmr)  # bottom hose, over axle 1
    b.mesh_object("CoolingPack", bmr, [m["dark"], m["mesh"]], fr, smooth=True)

    engine_inside(B, b, e, eng, gearsat, z0, z1)
    return b


def engine_inside(B, b, e, eng, gearsat, z0, z1):
    """Crank, rods, pistons, liners, camshaft, followers, pushrods, rockers, valves, injectors, timing gears, oil pump."""
    m, spec, y = b.m, B.SPEC, e.y
    VG = spec["VALVE_GEAR"]
    # Crankshaft: five-part drawing in one: mains, three pins between webs with counterweights, the nose and the flange.
    ck = bmesh.new()
    main_r, pin_r, web, pin_len = 0.05, 0.045, 0.024, 0.078
    zp = [e.back + 0.115 + (2 - k) * e.pitch + e.offset / 2 for k in range(3)]
    edges = [z0 - 0.03]
    for k in (2, 1, 0):
        lo, hi = zp[k] - pin_len / 2, zp[k] + pin_len / 2
        S.cylinder((0, y, edges[-1]), (0, y, lo - web + 0.001), main_r, 28, ck)
        px, py = e.pin(k)
        S.cylinder((px, py, lo - 0.001), (px, py, hi + 0.001), pin_r, 24, ck)
        d = (px / e.r, (py - y) / e.r)
        n = (-d[1], d[0])
        shape = []  # a web: round the pin at one end, a counterweight's arc at the other
        for i in range(11):
            a = -math.pi / 2 + math.pi * i / 10
            shape.append((e.r + 0.058 * math.cos(a), 0.058 * math.sin(a)))
        for i in range(17):
            a = math.radians(112 + 136 * i / 16)
            shape.append((0.128 * math.cos(a), 0.128 * math.sin(a)))
        for zw in (lo - web / 2, hi + web / 2):
            S.join(ck, S.plate(shape, web, S.frame_at((0, y, zw), (d[0], d[1], 0), (n[0], n[1], 0))))
        edges.append(hi + web - 0.001)
    S.cylinder((0, y, edges[-1]), (0, y, z1 + 0.15), 0.042, 24, ck)
    S.cylinder((0, y, z0 - 0.03), (0, y, z0 - 0.045), 0.085, 28, ck)
    S.bolt_ring(8, 0.066, 0.007, 0.006, S.axis_matrix((0, y, z0 - 0.045), (0, 0, -1)), ck)
    moving(B, b, "Crankshaft", ck, m["steel"], eng, (0, y, zp[1]), rig="spin", axis=[0, 0, 1], by=[["crank", -1]])

    lin, heads = bmesh.new(), bmesh.new()
    piston_mesh = None
    for c in e.cyl:
        n, side, z = c["n"], c["side"], c["z"]
        h = e.piston(c)
        pin = e.at(side, 0, h, z)
        up, out = e.up(side), e.out(side)
        # Piston: a crown with its bowl, three rings, a skirt cut away over the pin, the pin's ends.
        P = S.axis_matrix(pin, up)
        r = e.bore / 2 - 0.0006
        bmp = S.revolve([(0.0, 0.074), (0.02, 0.071), (0.036, 0.066), (0.044, 0.074), (0.046, 0.085), (r - 0.002, 0.085), (r, 0.083), (r, 0.074), (r - 0.004, 0.073),
                         (r - 0.004, 0.069), (r, 0.068), (r, 0.061), (r - 0.004, 0.06), (r - 0.004, 0.056), (r, 0.055), (r, 0.048), (r - 0.004, 0.047), (r - 0.004, 0.042),
                         (r, 0.041), (r, -0.043), (r - 0.008, -0.043), (r - 0.008, 0.03), (0.0, 0.038)], 36, P)
        for s_ in (1, -1):
            S.cylinder((pin[0], pin[1], pin[2] + s_ * 0.022), (pin[0], pin[1], pin[2] + s_ * 0.058), 0.034, 16, bmp)
        S.join(bmp, S.set_material(S.cylinder((pin[0], pin[1], pin[2] - 0.056), (pin[0], pin[1], pin[2] + 0.056), 0.024, 16), 1))
        moving(B, b, f"Piston_{n}", bmp, [m["gear"], m["steel"]], eng, pin, rig="piston", cylinder=n)
        # Rod: forged I-beam, split big end with its cap and bolts; origin at the crank pin.
        cx, cy = e.pin(c["k"])
        A = Vector((cx, cy, z))
        d = (Vector(pin) - A).normalized()
        t = Vector((-d.y, d.x, 0))
        rod = S.revolve([(0.0465, -0.017), (0.066, -0.017), (0.066, 0.017), (0.0465, 0.017), (0.0465, -0.017)], 28, S.axis_matrix(tuple(A), (0, 0, 1)))
        S.revolve([(0.0245, -0.018), (0.036, -0.018), (0.036, 0.018), (0.0245, 0.018), (0.0245, -0.018)], 22, S.axis_matrix(pin, (0, 0, 1)), rod)
        beam = lambda w0, w1, dep: S.plate([(0.058, -w0), (e.rod - 0.03, -w1), (e.rod - 0.03, w1), (0.058, w0)], dep, S.frame_at(tuple(A), tuple(d), tuple(t)))
        S.join(rod, beam(0.03, 0.019, 0.01))
        for s_ in (1, -1):
            S.join(rod, S.plate([(0.055, s_ * 0.036), (e.rod - 0.03, s_ * 0.022), (e.rod - 0.03, s_ * 0.014), (0.055, s_ * 0.026)], 0.026, S.frame_at(tuple(A), tuple(d), tuple(t))))
            lug = A + t * s_ * 0.062
            S.join(rod, S.plate([(-0.032, -0.012), (0.028, -0.012), (0.028, 0.012), (-0.032, 0.012)], 0.032, S.frame_at(tuple(lug), tuple(d), tuple(t))))
            q = lug - d * 0.032
            S.join(rod, S.set_material(S.cylinder(tuple(q), tuple(q - d * 0.01), 0.008, 6), 1))
        moving(B, b, f"Rod_{n}", rod, [m["steel"], m["dark"]], eng, tuple(A), rig="rod", cylinder=n)
        # Liner: cut open on the side the camera looks from (outward and forward), with its flange.
        q = bmesh.new()
        ri, ro, u0, u1 = e.bore / 2, e.bore / 2 + 0.009, 0.205, e.deck
        rows = []
        for i in range(25):
            a = math.radians(75 + 270 * i / 24)  # open for a quarter turn about `out`
            rows.append([q.verts.new(S.T(*(pin_at(e, side, rr * math.cos(a), uu, z + rr * math.sin(a))))) for rr, uu in ((ri, u0), (ro, u0), (ro, u1 - 0.012), (ro + 0.006, u1 - 0.012), (ro + 0.006, u1), (ri, u1))])
        for p_, q_ in zip(rows, rows[1:]):
            for j in range(6):
                q.faces.new((p_[j], q_[j], q_[(j + 1) % 6], p_[(j + 1) % 6]))
        q.faces.new(rows[0])
        q.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(q, faces=q.faces[:])
        S.join(lin, q)
        # The burn: a flattened ball in the bowl, lit by the page through the firing stroke.
        burn = bmesh.new()
        bmesh.ops.create_uvsphere(burn, u_segments=16, v_segments=8, radius=1.0, matrix=S.axis_matrix(e.at(side, 0, e.deck - 0.006, z), up) @ Matrix.Diagonal((0.05, 0.05, 0.014, 1)))
        moving(B, b, f"Burn_{n}", burn, m["burn"], eng, e.at(side, 0, e.deck - 0.006, z), rig="burn", cylinder=n)
        # Injector down the middle, its pipe from the rail (drawn with the rails below).
        inj = S.set_material(S.cylinder(e.at(side, 0, 0.426, z), e.at(side, 0, 0.455, z), 0.0045, 10), 1)
        S.cylinder(e.at(side, 0, 0.455, z), e.at(side, 0, 0.51, z), 0.011, 12, inj)
        S.cylinder(e.at(side, 0, 0.51, z), e.at(side, 0, 0.56, z), 0.0085, 12, inj)
        S.cylinder(e.at(side, 0, 0.56, z), e.at(side, 0, 0.585, z), 0.012, 12, inj)
        S.join(heads, inj)
        # Valve gear: for each kind a pair of valves with its bridge, springs, a rocker, and a pushrod on its follower.
        for kind, dz, lobe in (("exhaust", -VG["pairZ"], 0), ("intake", VG["pairZ"], 1)):
            tag = f"{n}{kind[0].upper()}"
            zv = z + dz
            vb = bmesh.new()
            for a in (-VG["valveX"], VG["valveX"]):
                S.revolve([(0.0, 0.0), (0.019, 0.0), (0.02, 0.002), (0.0055, 0.014), (0.0045, 0.02), (0.0045, 0.118), (0.0, 0.118)], 18, S.axis_matrix(e.at(side, a, e.deck + 0.001, zv), up), vb)
                S.revolve([(0.0045, 0.0), (0.014, 0.0), (0.012, 0.004), (0.0045, 0.004)], 14, S.axis_matrix(e.at(side, a, e.deck + 0.106, zv), up), vb)
            S.join(vb, S.set_material(bank_box(e, side, -VG["valveX"] - 0.009, VG["valveX"] + 0.009, e.deck + 0.119, e.deck + 0.129, zv - 0.007, zv + 0.007, r=0.002, segments=1), 1))
            valve_at = e.at(side, 0, e.deck + 0.129, zv)
            moving(B, b, f"Valves_{tag}", vb, [m["gear"], m["dark"]], eng, valve_at, rig="valve", cylinder=n, kind=kind, axis=[round(-v, 6) for v in up])
            sp = bmesh.new()
            for a in (-VG["valveX"], VG["valveX"]):
                G.helix(e.at(side, a, e.deck + 0.05, zv), e.at(side, a, e.deck + 0.106, zv), 0.0105, 0.0017, 5, 8, 4, sp)
            moving(B, b, f"ValveSpring_{tag}", sp, m["spring"], eng, e.at(side, 0, e.deck + 0.05, zv), rig="vspring", cylinder=n, kind=kind, axis=[round(v, 6) for v in up], length=0.056)
            # The cam's lobe is at zl; the follower's line runs from the camshaft to the rocker's end.
            zl = z + VG["lobes"]["right" if side < 0 else "left"][lobe]
            arm = VG["valveArm"]
            pivot = e.at(side, -arm, e.deck + 0.139, zv)
            tip = e.at(side, -arm - arm / VG["rocker"], e.deck + 0.133, zl)
            cam = Vector((0, y + VG["camY"], zl))
            line = (Vector((tip[0], tip[1], zl)) - cam).normalized()
            foot = cam + line * (VG["camBase"] + VG["roller"])
            pr = S.cylinder((foot.x, foot.y, zl - 0.008), (foot.x, foot.y, zl + 0.008), VG["roller"], 16)
            S.join(pr, S.cylinder(tuple(foot + line * 0.004), tuple(foot + line * 0.045), 0.0125, 14))
            S.join(pr, S.cylinder(tuple(foot + line * 0.04), tip, 0.0052, 10))
            B.bm_sphere(tip, 0.0075, pr, 10, 6)
            moving(B, b, f"Pushrod_{tag}", pr, m["gear"], eng, tuple(foot), rig="pushrod", cylinder=n, kind=kind, axis=[round(v, 6) for v in line])
            nose = e.at(side, 0, e.deck + 0.135, zv)
            rk = S.cylinder((pivot[0], pivot[1], min(zl, zv) - 0.011), (pivot[0], pivot[1], max(zl, zv) + 0.011), 0.013, 16)
            S.cylinder((pivot[0], pivot[1], zv), nose, 0.0105, 10, rk, r1=0.007)
            S.cylinder((pivot[0], pivot[1], zl), tip, 0.0105, 10, rk, r1=0.0075)
            B.bm_sphere(nose, 0.0075, rk, 10, 6)
            moving(B, b, f"RockerArm_{tag}", rk, m["steel"], eng, pivot, rig="rockerarm", cylinder=n, kind=kind, axis=[0, 0, 1], turn=-side)
    for side in (1, -1):  # rocker shafts and the fuel rails, a pipe to each injector
        zz = [c["z"] for c in e.cyl if c["side"] == side]
        arm = VG["valveArm"]
        a0, a1 = e.at(side, -arm, e.deck + 0.139, min(zz) - 0.065), e.at(side, -arm, e.deck + 0.139, max(zz) + 0.065)
        S.cylinder(a0, a1, 0.0085, 12, heads)
        rail = lambda z_: e.at(side, 0.105, 0.565, z_)
        S.join(heads, S.set_material(S.cylinder(rail(min(zz) - 0.05), rail(max(zz) + 0.07), 0.011, 12), 2))
        for zc in zz:
            S.join(heads, S.set_material(S.tube_path([rail(zc), e.at(side, 0.06, 0.6, zc), e.at(side, 0.0, 0.585, zc)], 0.0035, 6), 2))
    b.mesh_object("Injectors", heads, [m["steel"], m["dark"], m["fuel"]], eng, smooth=True, note="injectors, fuel rails and rocker shafts")
    b.mesh_object("Liners", lin, m["casing"], eng, smooth=30, note="the wet liners, cut open")

    # Camshaft: journals, twelve lobes ground from the valves' lifts, its gear on the front.
    cam_y = y + VG["camY"]
    cs = S.cylinder((0, cam_y, z0 + 0.01), (0, cam_y, z1 + 0.06), 0.017, 18)
    for zj in (z0 + 0.035, *[(a_ + b_) / 2 + 0.002 for a_, b_ in zip(sorted(zp)[:-1], sorted(zp)[1:])], z1 - 0.02):
        S.cylinder((0, cam_y, zj - 0.008), (0, cam_y, zj + 0.008), 0.03, 24, cs)
    for c in e.cyl:
        side = c["side"]
        for kind, i in (("exhaust", 0), ("intake", 1)):
            zl = c["z"] + VG["lobes"]["right" if side < 0 else "left"][i]
            arm = VG["valveArm"]
            tip = e.at(side, -arm - arm / VG["rocker"], e.deck + 0.133, zl)
            psi = math.atan2(tip[1] - cam_y, tip[0])
            # The roller's centre rides at base + roller + lift along the follower's line; the lobe is its envelope, a roller's radius in.
            pitch = []
            for i_ in range(72):
                beta = 2 * math.pi * i_ / 72
                crank = 2 * (psi - beta)
                rr = VG["camBase"] + VG["roller"] + lift(VG[kind], math.degrees(crank - c["fires"])) / VG["rocker"]
                pitch.append(Vector((rr * math.cos(beta), rr * math.sin(beta))))
            outl = []
            for i_ in range(72):
                tan = (pitch[(i_ + 1) % 72] - pitch[i_ - 1]).normalized()
                p = pitch[i_] - Vector((tan.y, -tan.x)) * VG["roller"]
                outl.append((p.x, p.y))
            S.join(cs, S.plate(outl, 0.018, S.frame_at((0, cam_y, zl), (1, 0, 0), (0, 1, 0))))
    g = gearsat["cam"]
    G.spur((0, cam_y, TIMING_Z), g[2], 0.004, 0.026, g[3], bore=0.017, hub=0.035, bm=cs)
    moving(B, b, "Camshaft", cs, m["gear"], eng, (0, cam_y, zp[1]), rig="spin", axis=[0, 0, 1], by=[["crank", 0.5]],
           note="half the crank's speed, turning against it")
    # Timing gears, each on its own shaft: the crank's, an idler to the air compressor and one to the fuel pump, the oil pump's.
    ratio = {"crank": -1, "compressor_idler": 32 / 52, "pump_idler": 32 / 52, "compressor": -32 / 28, "pump": -32 / 28, "oil": 32 / 24}
    for tag, r_ in ratio.items():
        gx, gy, teeth, phase = gearsat[tag]
        at = (gx, y + gy, TIMING_Z)
        gb_ = G.spur(at, teeth, 0.004, 0.024, phase, bore=0.012 if tag != "crank" else 0.042)
        if tag in ("compressor", "pump"):
            S.cylinder((gx, y + gy, TIMING_Z), (gx, y + gy, z1 - 0.02), 0.012, 12, gb_)
        name = "Timing_" + "".join(w.capitalize() for w in tag.split("_"))
        moving(B, b, name, gb_, m["gear"], eng, at, rig="spin", axis=[0, 0, 1], by=[["crank", r_]])
    # Oil pump body behind its gear, the pickup down to the strainer in the sump.
    ox, oy = gearsat["oil"][0], y + gearsat["oil"][1]
    op = S.rounded_box(0.12, 0.08, 0.05, (ox, oy, TIMING_Z - 0.045), r=0.01)
    S.tube_path([(ox, oy - 0.03, TIMING_Z - 0.05), (0.0, y - 0.2, 2.52), (0.0, y - 0.38, 2.42), (0.0, y - 0.425, 2.38)], 0.014, 10, op)
    S.cylinder((0, y - 0.425, 2.38), (0, y - 0.44, 2.38), 0.045, 18, op)
    b.mesh_object("OilPump", op, m["steel"], eng, smooth=True)


def pin_at(e, side, a, u, z):
    return e.at(side, a, u, z)


# ---- Clutch and gearbox -----------------------------------------------------------------------------------------------------

BELL_BACK = 1.62
CASE_BACK = 0.9
# The front box's gears and collars, front to back; and the back box's.
STATION = {"input": 1.575, "4": 1.52, "3": 1.45, "2": 1.40, "1": 1.33, "L": 1.28, "R": 1.21}
COLLAR = {"34": 1.485, "12": 1.365, "LR": 1.245}
AUX = {"splitter": 1.125, "drive": 1.05, "reduction": 0.955}
AUX_COLLAR = {"split": 1.0875, "range": 1.0025}
GEAR_W = 0.032


def gearbox(B):
    """The clutch (twin plates, pressure plate, diaphragm, release bearing and fork, clutch brake) and the 18-speed: input
    shaft, two countershafts, the floating mainshaft with its gears and three collars on their forks and rails; behind it the
    splitter and range on two shorter countershafts; the cases round them."""
    b = B.Builder("gearbox")
    m = b.m
    spec = B.SPEC
    GT = spec["GEAR_TEETH"]
    mod, C, CA = GT["module"], GT["centres"], GT["auxCentres"]
    dt = B.node("Drivetrain")
    y = B.CRANK_Y
    gb = b.empty("Gearbox", B.T(0, y, 1.26), dt, size=0.25, ratios={k: spec["GEARBOX"][k] for k in ("main", "range", "split")})
    Z = [0, 0, 1]
    face = 1.945  # the flywheel's friction face
    # Flywheel with its ring gear and the clutch's cover; the plates; the pressure plate pulled off by the diaphragm.
    fw = b.empty("Flywheel", B.T(0, y, 1.965), B.node("Engine"), size=0.1, rig="spin", axis=Z, by=[["crank", -1]], note="turns with the crank")
    disc = S.revolve([(0.0, 0.0), (0.235, 0.0), (0.235, 0.012), (0.24, 0.012), (0.24, 0.038), (0.0, 0.038)], 56, S.axis_matrix((0, y, face + 0.038), (0, 0, -1)))
    G.spur((0, y, face + 0.02), 122, 0.004, 0.014, 0.0, bore=0.232, web=False, bm=disc)
    b.mesh_object("FlywheelDisc", disc, m["steel"], fw, smooth=30)
    r = spec["CLUTCH"]["diameter"] / 2
    cover = S.revolve([(r + 0.012, 0.0), (r + 0.03, 0.0), (r + 0.03, 0.006), (r + 0.018, 0.01), (r + 0.016, 0.068), (r - 0.02, 0.078), (0.13, 0.078), (0.13, 0.072), (r - 0.02, 0.07),
                       (r + 0.01, 0.062), (r + 0.012, 0.0)], 48, S.axis_matrix((0, y, face), (0, 0, -1)))
    S.bolt_ring(12, r + 0.022, 0.006, 0.006, S.axis_matrix((0, y, face - 0.006), (0, 0, -1)), cover)
    b.mesh_object("ClutchCover", cover, m["dark"], fw, smooth=30, role="casing")
    dia = bmesh.new()  # the diaphragm spring's fingers
    for k in range(18):
        a = 2 * math.pi * k / 18
        ca, sa = math.cos(a), math.sin(a)
        S.join(dia, S.plate([(0.05, -0.007), (0.16, -0.021), (0.16, 0.021), (0.05, 0.007)], 0.004,
                            S.frame_at((0, y, face - 0.082), (ca, sa, 0.05), (-sa, ca, 0))))
    b.mesh_object("ClutchDiaphragm", dia, m["spring"], fw, smooth=30)
    cl = b.empty("Clutch", B.T(0, y, face - 0.025), gb, size=0.1, rig="spin", axis=Z, by=[["input", -1]],
                 note="the driven plates turn with the input shaft; `ClutchPressure` with the flywheel, freed as the pedal goes down")
    plates = bmesh.new()
    for zp in (face - 0.006, face - 0.034):
        S.join(plates, S.set_material(S.revolve([(0.14, -0.0045), (r, -0.0045), (r, 0.0045), (0.14, 0.0045), (0.14, -0.0045)], 48, S.axis_matrix((0, y, zp), (0, 0, 1))), 0))
        S.join(plates, S.set_material(S.revolve([(0.034, -0.012), (0.055, -0.012), (0.055, -0.002), (0.145, -0.002), (0.145, 0.002), (0.055, 0.002), (0.055, 0.012), (0.034, 0.012), (0.034, -0.012)], 32, S.axis_matrix((0, y, zp), (0, 0, 1))), 1))
        for k in range(6):  # torsion springs in the hub
            a = 2 * math.pi * k / 6
            p = (0.095 * math.cos(a), y + 0.095 * math.sin(a), zp)
            t = (-math.sin(a), math.cos(a))
            S.join(plates, S.set_material(S.cylinder((p[0] - t[0] * 0.022, p[1] - t[1] * 0.022, zp), (p[0] + t[0] * 0.022, p[1] + t[1] * 0.022, zp), 0.0105, 10), 2))
    b.mesh_object("ClutchPlates", plates, [m["trim"], m["steel"], m["collar"]], cl, smooth=30)
    press = S.revolve([(0.135, 0.0), (r + 0.006, 0.0), (r + 0.006, 0.014), (0.135, 0.014), (0.135, 0.0)], 48, S.axis_matrix((0, y, face - 0.013), (0, 0, -1)))
    b.mesh_object("ClutchCentre", press, m["steel"], fw, rig="slide", axis=[0, 0, -1], travel=0.003, smooth=30)
    press = S.revolve([(0.135, 0.0), (r + 0.006, 0.0), (r + 0.006, 0.02), (0.16, 0.03), (0.135, 0.024), (0.135, 0.0)], 48, S.axis_matrix((0, y, face - 0.041), (0, 0, -1)))
    b.mesh_object("ClutchPressure", press, m["steel"], fw, rig="slide", axis=[0, 0, -1], travel=0.006, smooth=30)
    rel = S.revolve([(0.04, 0.0), (0.066, 0.0), (0.066, 0.016), (0.055, 0.02), (0.055, 0.04), (0.04, 0.04), (0.04, 0.0)], 28, S.axis_matrix((0, y, face - 0.092), (0, 0, -1)))
    b.mesh_object("ReleaseBearing", rel, m["collar"], gb, rig="slide", axis=[0, 0, 1], travel=0.012, smooth=30)
    fork = S.cylinder((-0.25, y - 0.075, face - 0.135), (0.27, y - 0.075, face - 0.135), 0.014, 12)
    for s in (1, -1):
        S.cylinder((s * 0.06, y - 0.075, face - 0.135), (s * 0.06, y, face - 0.115), 0.011, 10, fork)
    S.cylinder((0.27, y - 0.075, face - 0.135), (0.27, y - 0.2, face - 0.125), 0.013, 10, fork, r1=0.01)
    moving(B, b, "ReleaseFork", fork, m["steel"], gb, (0, y - 0.075, face - 0.135), rig="hinge", axis=[1, 0, 0], limitsDeg=[0, 9], note="turned by the clutch's air servo")
    servo = S.capsule_tank((0.27, y - 0.2, face - 0.21), (0.27, y - 0.2, face - 0.32), 0.036, 18, 0.2)
    S.cylinder((0.27, y - 0.2, face - 0.21), (0.27, y - 0.2, face - 0.13), 0.007, 8, servo)
    b.mesh_object("ClutchServo", servo, m["casing"], gb, smooth=True)
    b.mesh_object("ClutchBrake", S.revolve([(0.034, 0.0), (0.062, 0.0), (0.062, 0.01), (0.034, 0.01), (0.034, 0.0)], 28, S.axis_matrix((0, y, BELL_BACK + 0.045), (0, 0, -1))), m["trim"], gb, rig="fixed",
                  note="squeezes the input shaft in the pedal's last 5 %", smooth=30)

    # ---- The case: bell, front box over its three shafts, back box; ribs, PTO cover, bolts, the shift tower on top.
    case = S.revolve([(0.318, 0.0), (0.342, 0.0), (0.342, 0.016), (0.325, 0.02), (0.29, 0.2), (0.24, 0.27), (0.24, 0.29), (0.07, 0.29), (0.07, 0.278), (0.23, 0.278), (0.23, 0.262), (0.28, 0.19), (0.315, 0.02), (0.318, 0.0)], 44,
                     S.axis_matrix((0, y, 1.944), (0, 0, -1)))
    pts = [(0.334 * math.cos(2 * math.pi * (k + 0.5) / 16), y + 0.334 * math.sin(2 * math.pi * (k + 0.5) / 16), 1.928) for k in range(16)]
    S.join(case, S.set_material(B.bolt_heads(pts, (0, 0, -1), scale=0.7), 1))
    outline = [(-0.24, -0.075), (-0.16, -0.125), (0.16, -0.125), (0.24, -0.075), (0.24, 0.075), (0.16, 0.13), (-0.16, 0.13), (-0.24, 0.075)]
    def box_(z_a, z_b, k=1.0, wall=0.012):
        o = S.plate([(u * k, v * k) for u, v in outline], z_a - z_b, S.frame_at((0, y, (z_a + z_b) / 2), (1, 0, 0), (0, 1, 0)))
        S.bevel(o, 0.02, 2)
        return o
    S.join(case, box_(BELL_BACK + 0.035, 1.17))
    S.join(case, box_(1.178, 1.162, 1.05))
    S.join(case, box_(1.166, CASE_BACK, 0.99))
    for z in (1.55, 1.47, 1.39, 1.31, 1.23, 1.08, 1.0):
        for s in (1, -1):
            S.box(0.012, 0.15, 0.012, (s * 0.243, y, z), case)
            S.box(0.26, 0.012, 0.012, (0, y - 0.129, z), case)
    pts = [(u * 1.0, y + v * 1.0, 1.162) for i in range(8) for t in (0.2, 0.8) for u, v in [(outline[i][0] + (outline[(i + 1) % 8][0] - outline[i][0]) * t, outline[i][1] + (outline[(i + 1) % 8][1] - outline[i][1]) * t)]]
    S.join(case, S.set_material(B.bolt_heads(pts, (0, 0, -1), scale=0.55), 1))
    S.rounded_box(0.22, 0.07, 0.36, (0.0, y + 0.16, 1.36), r=0.015, bm=case)  # the shift bars' housing
    S.cylinder((0.0, y + 0.19, 1.4), (0.0, y + 0.235, 1.4), 0.055, 20, case)
    S.revolve([(0.0, 0.0), (0.085, 0.0), (0.09, 0.012), (0.075, 0.03), (0.06, 0.035), (0.0, 0.035)], 24, S.axis_matrix((0, y, CASE_BACK), (0, 0, -1)), case)
    b.mesh_object("GearboxCase", case, [m["casing"], m["steel"]], gb, role="casing", smooth=True)

    # ---- Front box. The input gear's teeth start at angle 0; every other phase follows from it, so both countershafts mesh.
    left, right = (C, y), (-C, y)
    n_in, n_ci = GT["input"]
    phase_in = 0.0
    ph = {1: G.mesh_phase((0, y), n_in, phase_in, left, n_ci), -1: G.mesh_phase((0, y), n_in, phase_in, right, n_ci)}
    zi = STATION["input"]
    inp = G.spur((0, y, zi), n_in, mod, GEAR_W, phase_in, bore=0.012, web=False)
    G.shaft([(1.93, 0.016), (1.905, 0.016), (1.905, 0.0315), (BELL_BACK, 0.0315), (BELL_BACK, 0.036), (zi, 0.036)], at=(0, y, 0), bm=inp)
    G.splined((0, y, face - 0.02), 0.034, 0.075, 20, bm=inp)
    moving(B, b, "InputShaft", inp, m["gear"], gb, (0, y, zi), rig="spin", axis=Z, by=[["input", -1]])
    counter = n_in / n_ci  # a countershaft's turns for one of the input's, the other way
    order = ("4", "3", "2", "1", "L", "R")
    fit = {g: 2 * C / sum(GT["main"][g]) if g != "R" else mod for g in order}  # a pair a tooth over or under is cut to fit the centres
    # Reverse runs through an idler either side of the mainshaft, below the line of centres on the left, above it on the right;
    # the phases go round the loop: left countershaft, its idler, the gear, the right idler, the right countershaft.
    n_r, n_cr, n_i = *GT["main"]["R"], GT["idler"]
    d1, d2 = (n_r + n_i) * mod / 2, (n_cr + n_i) * mod / 2
    along = (C * C + d1 * d1 - d2 * d2) / (2 * C)
    up = math.sqrt(d1 * d1 - along * along)
    idler = {s: (s * along, y - s * up) for s in (1, -1)}
    cph, iph = {1: 0.3}, {}
    iph[1] = G.mesh_phase(left, n_cr, cph[1], idler[1], n_i)
    phase_r = G.mesh_phase(idler[1], n_i, iph[1], (0, y), n_r)
    iph[-1] = G.mesh_phase((0, y), n_r, phase_r, idler[-1], n_i)
    cph[-1] = G.mesh_phase(idler[-1], n_i, iph[-1], right, n_cr)
    for s, tag in ((1, "Countershaft"), (-1, "Countershaft_R")):
        at = (s * C, y)
        cs = G.shaft([(BELL_BACK - 0.01, 0.02), (1.6, 0.024), (1.19, 0.024), (1.182, 0.02), (1.172, 0.02)], at=(at[0], y, 0))
        G.spur((*at, zi), n_ci, mod, GEAR_W, ph[s], bore=0.022, hub=0.034, bm=cs)
        for g in order:
            n_m, n_c = GT["main"][g]
            if g == "R":
                phase = cph[s]
            else:
                phase = G.mesh_phase((0, y), n_m, 0.0, at, n_c)
            G.spur((*at, STATION[g]), n_c, fit[g], GEAR_W, phase, bore=0.022, hub=0.034, bm=cs)
        moving(B, b, tag, cs, m["gear"], gb, (*at, 1.4), rig="spin", axis=Z, by=[["input", counter]],
               note="turns against the input; the two share the load, so the mainshaft floats between them")
    for g in order:
        n_m, n_c = GT["main"][g]
        at = (0, y, STATION[g])
        if g != "R":
            wheel = G.spur(at, n_m, fit[g], GEAR_W, 0.0, bore=0.0335, hub=0.047)
            turns = -counter * n_c / n_m
        else:
            for s, tag in ((1, "ReverseIdler"), (-1, "ReverseIdler_R")):
                p = idler[s]
                idl = G.spur((*p, STATION["R"]), n_i, mod, GEAR_W, iph[s], bore=0.01, web=False)
                S.cylinder((*p, STATION["R"] + 0.03), (*p, STATION["R"] - 0.03), 0.0095, 12, idl)
                moving(B, b, tag, idl, m["gear"], gb, (*p, STATION["R"]), rig="spin", axis=Z, by=[["input", -counter * n_c / n_i]])
            wheel = G.spur(at, n_m, mod, GEAR_W, phase_r, bore=0.0335, hub=0.047)
            turns = counter * n_c / n_m
        # Its dog teeth, on the side its collar comes from.
        cz = next(z for k, z in COLLAR.items() if g in k)
        side = 1 if cz > STATION[g] else -1
        G.splined((0, y, STATION[g] + side * (GEAR_W / 2 + 0.003)), 0.047, 0.007, 24, depth=0.005, bm=wheel)
        moving(B, b, f"MainGear_{g}", wheel, m["gear"], gb, at, rig="spin", axis=Z, by=[["input", turns]],
               note="rides free on the mainshaft until its collar joins it")
    ms = G.shaft([(1.553, 0.02), (1.54, 0.02), (1.54, 0.032), (1.17, 0.032), (1.17, 0.03), (1.092, 0.03)], at=(0, y, 0))
    for z in COLLAR.values():
        G.splined((0, y, z), 0.0405, 0.026, 24, bm=ms)
    G.splined((0, y, AUX_COLLAR["split"]), 0.0385, 0.022, 24, bm=ms)
    ms_ = moving(B, b, "Mainshaft", ms, m["gear"], gb, (0, y, 1.35), rig="spin", axis=Z, by=[["main", -1]])
    # The three collars turn with the mainshaft; each on its fork, the forks on their rails above.
    throw = 0.0145
    for k, z in COLLAR.items():
        fwd, aft = {"34": ("4", "3"), "12": ("2", "1"), "LR": ("L", "R")}[k]
        col = G.collar((0, y, z), 0.041, 0.056, 0.026)
        moving(B, b, f"CollarMain_{k}", col, m["collar"], ms_, (0, y, z), rig="slide", axis=Z, stations={fwd: throw, "N": 0.0, aft: -throw},
               note=f"joins gear {fwd} (forward) or {aft} (back) to the mainshaft")
        x = {"34": 0.045, "12": 0.0, "LR": -0.045}[k]
        fk = S.revolve([(0.0495, -0.0038), (0.066, -0.005), (0.066, 0.005), (0.0495, 0.0038), (0.0495, -0.0038)], 30, S.axis_matrix((0, y, z), (0, 0, 1)))
        bmesh.ops.delete(fk, geom=[v for v in fk.verts if v.co.z < y - 0.01], context="VERTS")
        S.cylinder((x * 0.8, y + 0.058, z), (x, y + 0.15, z), 0.009, 10, fk)
        S.cylinder((x, y + 0.15, 1.53), (x, y + 0.15, 1.19), 0.008, 12, fk)  # its rail
        S.box(0.022, 0.026, 0.02, (x, y + 0.15, z), fk)
        S.box(0.012, 0.022, 0.03, (x, y + 0.168, 1.4), fk)  # the gate the lever's finger sits in
        moving(B, b, f"ShiftFork_{k}", fk, m["steel"], gb, (x, y + 0.15, z), rig="slide", axis=Z, stations={fwd: throw, "N": 0.0, aft: -throw})

    # ---- Back box: splitter gear, drive gear and reduction gear over two short countershafts.
    A = {k: GT[k] for k in ("splitter", "drive", "reduction")}
    for s, tag in ((1, "AuxCounter"), (-1, "AuxCounter_R")):
        at = (s * CA, y)
        cs = G.shaft([(1.155, 0.018), (1.145, 0.022), (0.925, 0.022), (0.915, 0.018), (0.908, 0.018)], at=(at[0], y, 0))
        for g, (n_m, n_c) in A.items():
            G.spur((*at, AUX[g]), n_c, 2 * CA / (n_m + n_c), 0.03 if g != "reduction" else 0.038, G.mesh_phase((0, y), n_m, 0.0, at, n_c), bore=0.02, hub=0.032, bm=cs)
        moving(B, b, tag, cs, m["gear"], gb, (*at, 1.04), rig="spin", axis=Z, by=[["aux", 1]])
    for g, name, dogs in (("splitter", "SplitterGear", (-1,)), ("drive", "DriveGear", (1, -1)), ("reduction", "ReductionGear", (1,))):
        n_m, n_c = A[g]
        w = 0.03 if g != "reduction" else 0.038
        wheel = G.spur((0, y, AUX[g]), n_m, 2 * CA / (n_m + n_c), w, 0.0, bore=0.0335, hub=0.042 if n_m < 30 else 0.047)
        for d in dogs:
            big = g != "splitter" and not (g == "drive" and d == 1)
            G.splined((0, y, AUX[g] + d * (w / 2 + 0.003)), 0.047 if big else 0.044, 0.007, 24, depth=0.005, bm=wheel)
        moving(B, b, name, wheel, m["gear"], gb, (0, y, AUX[g]), rig="spin", axis=Z, by=[["aux", -n_c / n_m]])
    sp = G.collar((0, y, AUX_COLLAR["split"]), 0.039, 0.052, 0.02)
    moving(B, b, "CollarSplit", sp, m["collar"], ms_, (0, y, AUX_COLLAR["split"]), rig="slide", axis=Z, stations={"lo": -0.0075, "hi": 0.0075},
           note="air-shifted: back joins the mainshaft to the drive gear (direct), forward to the splitter gear (overdrive)")
    out = G.shaft([(1.03, 0.026), (1.02, 0.03), (0.9, 0.032), (0.87, 0.032)], at=(0, y, 0))
    G.splined((0, y, AUX_COLLAR["range"]), 0.0405, 0.03, 24, bm=out)
    out_ = moving(B, b, "OutputShaft", out, m["gear"], gb, (0, y, 0.95), rig="spin", axis=Z, by=[["out", -1]])
    rc = G.collar((0, y, AUX_COLLAR["range"]), 0.041, 0.06, 0.028)
    for s in (1, -1):  # the synchroniser's blocker rings either side
        S.join(rc, S.set_material(S.revolve([(0.046, 0.0), (0.056, 0.0), (0.054, 0.005), (0.046, 0.005), (0.046, 0.0)], 32, S.axis_matrix((0, y, AUX_COLLAR["range"] + s * 0.0155), (0, 0, s))), 1))
    moving(B, b, "CollarRange", rc, [m["collar"], m["brass"]], out_, (0, y, AUX_COLLAR["range"]), rig="slide", axis=Z, stations={"low": -0.008, "high": 0.008},
           note="air-shifted and synchronised: back joins the output to the reduction gear (low), forward to the drive gear (high)")
    for name, z, stations in (("RangeCylinder", AUX_COLLAR["range"], {"low": -0.008, "high": 0.008}), ("SplitCylinder", AUX_COLLAR["split"], {"lo": -0.0075, "hi": 0.0075})):
        x = 0.05 if name[0] == "R" else -0.05
        fk = S.revolve([(0.0535 if name[0] == "R" else 0.0455, -0.003), (0.07, -0.004), (0.07, 0.004), (0.0535 if name[0] == "R" else 0.0455, 0.003), (0.0535 if name[0] == "R" else 0.0455, -0.003)], 30, S.axis_matrix((0, y, z), (0, 0, 1)))
        bmesh.ops.delete(fk, geom=[v for v in fk.verts if v.co.z < y - 0.005], context="VERTS")
        S.cylinder((x * 0.9, y + 0.058, z), (x, y + 0.105, z), 0.009, 10, fk)
        S.cylinder((x, y + 0.105, z + 0.02), (x, y + 0.105, 0.86), 0.007, 12, fk)
        S.cylinder((x, y + 0.105, 0.868), (x, y + 0.105, 0.856), 0.027, 18, fk)  # its piston
        moving(B, b, f"{name}Piston", fk, m["steel"], gb, (x, y + 0.105, z), rig="slide", axis=Z, stations=stations)
        cyl = S.capsule_tank((x, y + 0.105, 0.895), (x, y + 0.105, 0.83), 0.032, 20, 0.12)
        b.mesh_object(name, cyl, m["casing"], gb, smooth=True, role="casing")
    fl = S.revolve([(0.0, 0.0), (0.055, 0.0), (0.055, 0.014), (0.04, 0.018), (0.04, 0.04), (0.0, 0.04)], 24, S.axis_matrix((0, y, 0.84), (0, 0, 1)))
    S.bolt_ring(4, 0.046, 0.006, 0.006, S.axis_matrix((0, y, 0.854), (0, 0, 1)), fl, start=0.78)
    moving(B, b, "OutputFlange", fl, m["steel"], gb, (0, y, 0.86), rig="spin", axis=Z, by=[["prop1", -1]])
    b.empty("GearboxOut", B.T(0, y, 0.84), gb, size=0.06, role="propshaft joint")
    return b
