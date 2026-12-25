"""The Titan's insides behind the gearbox (task 13 phase 4): the transfer case, the axles' differentials and hubs, the drum
brakes, the steering box, and the air system's valves and pipes. Called by build.py, whose module is passed as `B`.

Moving nodes carry `by` as powertrain.py's do. Axle parts hang under their axle (or steered knuckle), so they ride with it.
"""

import math

import bmesh
from mathutils import Matrix, Vector

import gears as G
import shapes as S
from powertrain import moving

Z, X = [0, 0, 1], [1, 0, 0]
TAU = 2 * math.pi


# ---- Transfer case ------------------------------------------------------------------------------------------------------------

TC = {"drop": -0.085, "diff": -0.2, "lock": -0.29, "collar": -0.005, "across": 0.07}


def transfer(B):
    """Three equal drop gears bring the drive down to an epicyclic centre differential: its carrier driven, its ring to the rear
    axles, its sun forward through the front drive's collar and three gears across to the front output."""
    b = B.Builder("transfer")
    m = b.m
    T = B.SPEC["DRIVE_TEETH"]
    dt = B.node("Drivetrain")
    y0, y1 = B.TC_Y
    zf, zb = B.TC_FRONT, B.TC_BACK
    zc = (zf + zb) / 2
    yo, fx = B.TC_OUT_Y, B.FRONT_DIFF_X
    tc = b.empty("TransferCase", B.T(0, (y0 + y1) / 2, zc), dt, size=0.2, frontShare=B.SPEC["DRIVELINE"]["centreFront"])
    yc, h, ln = (y0 + y1) / 2, y1 - y0, zf - zb
    bm = S.rounded_box(0.7, h, ln, (0, yc, zc), r=0.035, segments=2)
    S.rounded_box(0.73, h + 0.03, 0.03, (0, yc, zc), r=0.01, bm=bm)  # the split flange
    for x in (-0.25, 0.0, 0.25):
        for fz_, d in ((zf, 1), (zb, -1)):
            S.box(0.025, h - 0.08, 0.012, (x + 0.12, yc, fz_ + d * 0.006), bm)
    pts = [(x_, y1 + 0.004, zc + 0.015) for x_ in (-0.3, -0.18, -0.06, 0.06, 0.18, 0.3)]
    pts += [(sx * 0.357, yc + dy, zc + 0.015) for sx in (1, -1) for dy in (-0.15, 0.0, 0.15)]
    for p_ in pts:
        S.join(bm, S.set_material(B.bolt_heads([p_], (0, 0, 1), scale=0.7), 1))
    for sx in (1, -1):
        S.box(0.08, 0.1, 0.16, (sx * 0.385, 1.0, zc), bm)
    b.mesh_object("TransferCaseShell", bm, [m["casing"], m["steel"]], tc, role="casing", smooth=True)

    n, mod = T["drop"], 0.005
    yi, ym = 1.0, (1.0 + yo) / 2
    zd = TC["drop"]
    p0 = 0.0
    p1 = G.mesh_phase((0, yi), n, p0, (0, ym), n)
    p2 = G.mesh_phase((0, ym), n, p1, (0, yo), n)
    g = G.spur((0, yi, zd), n, mod, 0.05, p0, bore=0.03, bm=G.shaft([(zf, 0.026), (zd + 0.03, 0.03), (zd - 0.05, 0.03), (zd - 0.055, 0.02), (zd - 0.08, 0.02)], at=(0, yi, 0)))
    moving(B, b, "DropGears", g, m["gear"], tc, (0, yi, zd), rig="spin", axis=Z, by=[["transfer", -1]])
    g = G.spur((0, ym, zd), n, mod, 0.05, p1, bore=0.025, bm=S.cylinder((0, ym, zd - 0.05), (0, ym, zd + 0.05), 0.024, 18))
    moving(B, b, "DropIdler", g, m["gear"], tc, (0, ym, zd), rig="spin", axis=Z, by=[["transfer", 1]])

    # The carrier: the last drop gear, a drum back to two plates with the planets' pins between them; dogs at both ends.
    C = T["centre"]
    ns, np_, nr, k_, cm = C["sun"], C["planet"], C["ring"], C["planets"], 0.0025
    zq = TC["diff"]
    rc = (ns + np_) * cm / 2
    cd = b.empty("CentreDiff", B.T(0, yo, zq), tc, size=0.08, rig="spin", axis=Z, by=[["transfer", -1]], note="the carrier: 40 % of its torque leaves by the sun, 60 % by the ring")
    g = G.spur((0, yo, zd), n, mod, 0.05, p2, bore=0.03, web=True)
    S.revolve([(0.03, zd - 0.02), (0.045, zd - 0.02), (0.045, zq + 0.034), (0.072, zq + 0.03), (0.072, zq + 0.022), (0.03, zq + 0.022), (0.03, zd - 0.02)], 40, S.axis_matrix((0, yo, 0), (0, 0, 1)), g)
    S.revolve([(0.03, zq - 0.03), (0.072, zq - 0.03), (0.072, zq - 0.022), (0.03, zq - 0.022), (0.03, zq - 0.03)], 40, S.axis_matrix((0, yo, 0), (0, 0, 1)), g)
    G.splined((0, yo, zd + 0.033), 0.044, 0.014, 24, depth=0.005, bm=g)
    S.revolve([(0.028, TC["lock"] + 0.03), (0.04, TC["lock"] + 0.03), (0.04, zq - 0.028), (0.028, zq - 0.028), (0.028, TC["lock"] + 0.03)], 32, S.axis_matrix((0, yo, 0), (0, 0, 1)), g)
    G.splined((0, yo, TC["lock"] + 0.035), 0.044, 0.012, 24, depth=0.005, bm=g)
    sun_phase = 0.0
    for k in range(k_):
        a = TAU * k / k_ + math.pi / 2
        S.cylinder((rc * math.cos(a), yo + rc * math.sin(a), zq - 0.028), (rc * math.cos(a), yo + rc * math.sin(a), zq + 0.028), 0.0045, 10, g)
    b.mesh_object("CentreDiffCarrier", g, m["steel"], cd, smooth=30)
    ring_ph = None
    for k in range(k_):
        a = TAU * k / k_ + math.pi / 2
        c = (rc * math.cos(a), yo + rc * math.sin(a))
        pp = G.mesh_phase((0, yo), ns, sun_phase, c, np_)
        if ring_ph is None:
            ring_ph = G.ring_phase((0, yo), nr, c, np_, pp)
        g = G.spur((*c, zq), np_, cm, 0.04, pp, bore=0.005, web=False)
        moving(B, b, f"CentrePlanet_{k + 1}", g, m["gear"], cd, (*c, zq), rig="spin", axis=Z, by=[["front", ns / np_], ["transfer", -ns / np_]])
    sn = G.spur((0, yo, zq), ns, cm, 0.042, sun_phase, bore=0.018, web=False,
                bm=G.shaft([(zf - 0.04, 0.02), (TC["across"] - 0.03, 0.022), (zq + 0.02, 0.022), (zq - 0.022, 0.02)], at=(0, yo, 0)))
    G.splined((0, yo, TC["collar"]), 0.032, 0.05, 20, bm=sn)
    sun = moving(B, b, "CentreSun", sn, m["gear"], tc, (0, yo, zq), rig="spin", axis=Z, by=[["front", -1]])
    rg = G.ring((0, yo, zq), nr, cm, 0.04, nr * cm / 2 + 0.011, ring_ph)
    zr = zq - 0.045
    S.revolve([(0.03, zr - 0.012), (nr * cm / 2 + 0.011, zr - 0.004), (nr * cm / 2 + 0.011, zq - 0.019), (nr * cm / 2 + 0.006, zq - 0.019), (nr * cm / 2 + 0.004, zr + 0.004), (0.045, zr - 0.002),
               (0.03, zr - 0.012)], 48, S.axis_matrix((0, yo, 0), (0, 0, 1)), rg)
    G.shaft([(TC["lock"] + 0.005, 0.024), (zb, 0.026)], at=(0, yo, 0), bm=rg)
    G.splined((0, yo, TC["lock"] - 0.02), 0.034, 0.04, 20, bm=rg)
    ring = moving(B, b, "CentreRing", rg, m["gear"], tc, (0, yo, zq), rig="spin", axis=Z, by=[["rear", -1]])
    moving(B, b, "CollarCentreLock", G.collar((0, yo, TC["lock"] - 0.012), 0.035, 0.056, 0.026), m["collar"], ring, (0, yo, TC["lock"] - 0.012), rig="slide", axis=Z,
           stations={"open": 0.0, "locked": 0.028}, note="forward joins the rear output to the carrier")
    moving(B, b, "CollarFrontDrive", G.collar((0, yo, TC["collar"]), 0.033, 0.054, 0.026), m["collar"], sun, (0, yo, TC["collar"]), rig="slide", axis=Z,
           stations={"8x4": -0.018, "8x8": 0.018}, note="back holds the sun to the carrier (rear drive only), forward joins it to the front output")
    # Across to the front output.
    n, mod = T["across"], 0.005
    za = TC["across"]
    qa = 0.0
    qb = G.mesh_phase((0, yo), n, qa, (fx / 2, yo), n)
    qc = G.mesh_phase((fx / 2, yo), n, qb, (fx, yo), n)
    g = G.spur((0, yo, za), n, mod, 0.036, qa, bore=0.023, web=False)
    G.splined((0, yo, za - 0.027), 0.044, 0.018, 24, depth=0.005, bm=g)
    moving(B, b, "AcrossGear", g, m["gear"], tc, (0, yo, za), rig="spin", axis=Z, by=[["frontOut", -1]])
    g = G.spur((fx / 2, yo, za), n, mod, 0.036, qb, bore=0.02, bm=S.cylinder((fx / 2, yo, za - 0.045), (fx / 2, yo, za + 0.045), 0.019, 16))
    moving(B, b, "AcrossIdler", g, m["gear"], tc, (fx / 2, yo, za), rig="spin", axis=Z, by=[["frontOut", 1]])
    g = G.spur((fx, yo, za), n, mod, 0.036, qc, bore=0.022, bm=S.cylinder((fx, yo, za - 0.045), (fx, yo, zf), 0.022, 18))
    moving(B, b, "FrontOutput", g, m["gear"], tc, (fx, yo, za), rig="spin", axis=Z, by=[["frontOut", -1]])

    b.empty("TransferIn", B.T(0, yi, zf + 0.04), tc, size=0.06, role="propshaft joint")
    b.empty("TransferFront", B.T(fx, yo, zf + 0.04), tc, size=0.06, role="propshaft joint")
    b.empty("TransferRear", B.T(0, yo, zb - 0.04), tc, size=0.06, role="propshaft joint")
    for name, at, by in (("TransferInStub", (0, yi, zf), "transfer"), ("TransferFrontStub", (fx, yo, zf), "frontOut"), ("TransferRearStub", (0, yo, zb), "rear")):
        sgn = 1 if at[2] > 0 else -1
        stub = S.revolve([(0.0, 0.0), (0.06, 0.0), (0.06, 0.012), (0.045, 0.02), (0.045, 0.04), (0.0, 0.04)], 20, S.axis_matrix(at, (0, 0, sgn)))
        bolts = [(at[0] + 0.05 * math.cos(a), at[1] + 0.05 * math.sin(a), at[2] + sgn * 0.012) for a in (0.785, 2.356, 3.927, 5.498)]
        S.join(stub, S.set_material(B.bolt_heads(bolts, (0, 0, sgn), scale=0.5), 1))
        moving(B, b, name, stub, [m["casing"], m["steel"]], tc, at, rig="spin", axis=Z, by=[[by, -1]])
    return b


# ---- Axles: crown wheel and pinion, differential, half shafts, hubs --------------------------------------------------------------

CROWN_IN, CROWN_OUT = 0.092, 0.143


def axle_insides(B):
    b = B.Builder("axleinsides")
    m = b.m
    D, T = B.SPEC["DRIVELINE"], B.SPEC["DRIVE_TEETH"]
    n_c, n_p = D["crownTeeth"]
    slope = n_p / n_c  # the crown wheel's cone; the pinion's is the other way up
    cmod = 2 * CROWN_OUT / n_c
    mean = (CROWN_IN + CROWN_OUT) / 2
    out = b
    for i, za in enumerate(B.AXLE_Z):
        n = i + 1
        ax = B.node(f"Axle_{n}")
        steered = i in B.STEERED
        dx = B.FRONT_DIFF_X if steered else 0.0
        y, py = B.DIFF_Y, B.DIFF_Y - B.PINION_DROP
        s = -1 if steered else 1  # the crown wheel's side of the pinion, and the pinion's side of the axle: behind on 1 and 2, ahead on 3 and 4
        # Where the teeth meet: PINION_DROP below the crown's centre, on the pinion's side.
        zt = s * math.sqrt(mean ** 2 - B.PINION_DROP ** 2)
        # Crown wheel: angles about X from up towards the front. Its teeth face the pinion's line (x = dx), its blank away from it.
        a_c = math.atan2(zt, -B.PINION_DROP)
        phase_c = a_c
        r_p = mean * slope
        a_p = 0.0 if s > 0 else math.pi
        phase_p = a_p + math.pi / n_p
        cx = dx + s * 0.108  # the differential's middle
        car = b.empty(f"DiffCarrier_{n}", B.T(cx, y, za), ax, size=0.08, rig="spin", axis=X, by=[[f"crown{n}", 1]], note="the crown wheel and the differential's case")
        cr = G.bevel(G.about_x((dx, y, za), s), n_c, CROWN_IN, CROWN_OUT, slope, cmod, phase_c, spiral=-s * 0.35 * s, back=0.012, bore=0.07)
        # The differential's case: a flange behind the crown wheel, two ends and four bars between, open so its gears show.
        X_ = lambda at, sg=1: S.axis_matrix(at, (sg, 0, 0))
        xb = dx + s * (slope * CROWN_OUT + 0.012)
        S.revolve([(0.055, 0.0), (0.118, 0.0), (0.118, 0.01), (0.075, 0.014), (0.055, 0.014), (0.055, 0.0)], 40, X_((xb - s * 0.002, y, za), s), cr)
        S.bolt_ring(12, 0.104, 0.006, 0.007, X_((xb + s * 0.008, y, za), s), cr)
        for e in (1, -1):
            S.revolve([(0.029, 0.036), (0.045, 0.036), (0.066, 0.03), (0.069, 0.036), (0.05, 0.046), (0.036, 0.05), (0.036, 0.062), (0.029, 0.062), (0.029, 0.036)], 32, X_((cx, y, za), e), cr)
        for k in range(4):
            a = TAU * (k + 0.5) / 4
            S.join(cr, S.plate(S.rounded_rect(0.07, 0.022, 0.006), 0.008, S.frame_at((cx, y + 0.066 * math.cos(a), za + 0.066 * math.sin(a)), (1, 0, 0), (0, -math.sin(a), math.cos(a)))))
        G.splined((cx + 0.068, y, za), 0.044, 0.012, 20, axis="X", depth=0.005, bm=cr)  # the lock's teeth, on the left
        for k in range(2):  # the spider's cross
            a = TAU * k / 4
            d = Vector((0, math.cos(a), math.sin(a)))
            c_ = Vector((cx, y, za))
            S.cylinder(tuple(c_ - d * 0.066), tuple(c_ + d * 0.066), 0.0085, 12, cr)
        b.mesh_object(f"CrownWheel_{n}", cr, m["gear"], car, smooth=30)
        # Spider gears on the cross, side gears on the half shafts; both sets' cones meet at the differential's middle.
        ng, nq = T["side"], T["spider"]
        rg_, dm = 0.036, 2 * 0.036 / ng
        rs = rg_ * nq / ng
        for k in range(4):
            a = TAU * k / 4
            d, v = (0, math.cos(a), math.sin(a)), (0, -math.sin(a), math.cos(a))
            at = (cx, y, za)
            # Angles from +X towards v; a tooth of the spider faces +X, so the side gear there has a gap.
            place = G.about_dir(at, d, (1, 0, 0), v)
            gb = G.bevel(place, nq, rs * 0.55, rs, ng / nq, dm, 0.0, back=0.006, bore=0.0088)
            axis_ = [0, round(d[1], 6), round(d[2], 6)]
            moving(B, b, f"Spider_{n}{k + 1}", gb, m["gear"], car, at, rig="spin", axis=axis_, by=[[f"half{n}L", -ng / nq], [f"crown{n}", ng / nq]])
        wx = B.HALF_TRACK
        for e, side in ((1, "L"), (-1, "R")):
            half = f"half{n}{side}"
            # Side gears: teeth in line with the four spiders need a gap at each quarter: 16 teeth, so half a pitch round.
            sh = G.bevel(G.about_x((cx, y, za), e), ng, rg_ * 0.5, rg_, nq / ng, dm, math.pi / ng, back=0.008, bore=0.012)
            x_in = cx + e * 0.024
            x_out = e * (B.KINGPIN_X - 0.03) if steered else e * (wx + 0.075)
            G.shaft(sorted([(x_in, 0.021), (cx + e * 0.12, 0.021), (cx + e * 0.125, 0.0235), (x_out - e * 0.04, 0.0235), (x_out - e * 0.035, 0.027), (x_out, 0.027)]), axis="X", at=(0, y, za), bm=sh)
            if e > 0:
                G.splined((cx + 0.095, y, za), 0.033, 0.05, 20, axis="X", bm=sh)
            hub_at = (e * (wx + 0.09), y, za)
            if not steered:
                sun_gear(T, hub_at, sh)
            o = moving(B, b, f"HalfShaft_{n}{side}", sh, m["gear"], ax, (e * 0.5, y, za), rig="spin", axis=X, by=[[half, 1]])
            if e > 0:
                moving(B, b, f"LockCollar_{n}", G.collar((cx + 0.1, y, za), 0.034, 0.056, 0.024, axis="X"), m["collar"], o, (cx + 0.1, y, za), rig="slide", axis=[-1, 0, 0],
                       stations={"open": 0.0, "locked": 0.024}, note="slides in to join the left half shaft to the differential's case")
            kn = B.node(f"Knuckle_{n}{side}") if steered else ax
            if steered:  # the joint at the kingpin: a fork on each side of a cross; the stub shaft beyond turns with the steered hub
                fk = bmesh.new()
                for f in (1, -1):
                    S.box(0.05, 0.012, 0.028, (e * (B.KINGPIN_X - 0.012), y + f * 0.03, za), fk)
                S.cylinder((e * B.KINGPIN_X, y - 0.036, za), (e * B.KINGPIN_X, y + 0.036, za), 0.009, 12, fk)
                moving(B, b, f"JointFork_{n}{side}", fk, m["steel"], ax, (e * B.KINGPIN_X, y, za), rig="spin", axis=X, by=[[half, 1]])
                st = G.shaft(sorted([(e * (B.KINGPIN_X + 0.03), 0.024), (e * (wx + 0.075), 0.024)]), axis="X", at=(0, y, za))
                for f in (1, -1):
                    S.box(0.05, 0.028, 0.012, (e * (B.KINGPIN_X + 0.012), y, za + f * 0.03), st)
                S.cylinder((e * B.KINGPIN_X, y, za - 0.036), (e * B.KINGPIN_X, y, za + 0.036), 0.009, 12, st)
                sun_gear(T, hub_at, st)
                moving(B, b, f"StubShaft_{n}{side}", st, m["gear"], kn, (e * B.KINGPIN_X, y, za), rig="spin", axis=X, by=[[half, 1]])
            hub(B, b, m, T, kn, n, side, e, hub_at)
        # Pinion on its shaft; on axles 2 and 3 hollow, driven by one side of the inter-axle differential, the through shaft inside it.
        inter = i in (1, 2)
        back = -s  # from the teeth towards the propshaft the pinion's shaft runs along s
        # The pinion's cone meets the crown's: radius slope·R at a distance R from the axle's line.
        reach = lambda R: za + s * math.sqrt(max(R * R - B.PINION_DROP ** 2, 0.0004))
        zi, zo = reach(CROWN_IN + 0.006), reach(CROWN_OUT)
        k_ = (CROWN_OUT - CROWN_IN - 0.006) * slope / abs(zo - zi)
        r0, r1 = (CROWN_IN + 0.006) * slope, CROWN_OUT * slope
        pn = pinion(B, (dx, py), n_p, r0, r1, zi, zo, cmod, phase_p, s)
        z_nose = za + s * (B.DIFF_R + 0.1)
        if inter:
            zi_d = za + s * 0.225
            S.revolve([(0.0205, zo), (0.032, zo), (0.032, zi_d - s * 0.03), (0.0205, zi_d - s * 0.03), (0.0205, zo)], 24, S.axis_matrix((dx, py, 0), (0, 0, 1)), pn)
        else:
            G.shaft(sorted([(zo, 0.034), (za + s * 0.2, 0.034), (za + s * 0.205, 0.028), (z_nose, 0.028)]), at=(dx, py, 0), bm=pn)
        p_by = f"pinion{n}"
        if inter:
            ig = 12
            im = 2 * 0.03 / ig
            hand = s
            sg = G.bevel(G.about_z((dx, py, zi_d), -s), ig, 0.021, 0.03, 0.75, im, math.pi / ig, back=0.005, bore=0.0205)
            S.join(pn, sg)
        moving(B, b, f"PinionGear_{n}", pn, m["gear"], ax, (dx, py, za), rig="spin", axis=Z, by=[[p_by, -1]])
        if inter:
            other = f"through{n}"
            th = G.shaft(sorted([(zi_d + s * 0.02, 0.016), (za - s * (B.DIFF_R + 0.08), 0.016)]), at=(dx, py, 0))
            S.join(th, G.bevel(G.about_z((dx, py, zi_d), s), 12, 0.019, 0.03, 0.75, im, math.pi / 12, back=0.005, bore=0.0155))
            moving(B, b, f"ThroughShaft_{n}", th, m["gear"], ax, (dx, py, za), rig="spin", axis=Z, by=[[other, -1]])
            ic = b.empty(f"InterAxle_{n}", B.T(dx, py, zi_d), ax, size=0.05, rig="spin", axis=Z, by=[[f"inter{n}", -1]], note="shares the drive between this axle's pinion and the shaft on to the next")
            cg = S.revolve([(0.036, -0.03), (0.047, -0.03), (0.049, 0.0), (0.047, 0.03), (0.02, 0.036), (0.02, 0.031), (0.042, 0.026), (0.044, 0.0), (0.042, -0.026), (0.036, -0.03)], 30, S.axis_matrix((dx, py, zi_d), (0, 0, s)))
            bmesh.ops.delete(cg, geom=[v for v in cg.verts if abs(math.atan2(v.co.z - py, v.co.x - dx) - 0.9) < 0.55], context="VERTS")  # a window in the case
            G.shaft(sorted([(zi_d + s * 0.03, 0.03), (z_nose, 0.028)]), at=(dx, py, 0), bm=cg)
            for k in range(2):
                a = TAU * k / 4
                S.cylinder((dx - 0.046 * math.cos(a), py - 0.046 * math.sin(a), zi_d), (dx + 0.046 * math.cos(a), py + 0.046 * math.sin(a), zi_d), 0.005, 10, cg)
            b.mesh_object(f"InterAxleCase_{n}", cg, m["steel"], ic, smooth=30)
            for k in range(4):
                a = TAU * k / 4
                d, v = (math.cos(a), math.sin(a), 0), (-math.sin(a), math.cos(a), 0)
                gp = G.bevel(G.about_dir((dx, py, zi_d), d, (0, 0, 1), v), 9, 0.013, 0.0225, 12 / 9, 2 * 0.0225 / 9, 0.0, back=0.004, bore=0.0055)
                # Which side gear is ahead (+Z) and which behind: the pair turn against each other by the spiders.
                ahead = other if s > 0 else p_by
                moving(B, b, f"InterSpider_{n}{k + 1}", gp, m["gear"], ic, (dx, py, zi_d), rig="spin", axis=[round(q, 6) for q in d],
                       by=[[ahead, 12 / 9], [f"inter{n}", -12 / 9]])
    return out


def pinion(B, c, teeth, r0, r1, z0, z1, mod, phase, s):
    """A pinion cone about Z from radius r0 at z0 to r1 at z1, its teeth on a spiral."""
    tmp = bmesh.new()
    rows = []
    step = TAU / teeth
    for j in range(6):
        t = j / 5
        r, z = r0 + (r1 - r0) * t, z0 + (z1 - z0) * t
        mm = mod * (0.7 + 0.3 * t)
        rows.append([tmp.verts.new(S.T(c[0] + (r + h * mm) * math.cos(a), c[1] + (r + h * mm) * math.sin(a), z))
                     for k in range(teeth) for u, h in G.FLANK for a in (phase + (k + u) * step + s * 0.75 * (t - 0.5),)])
    for a, b in zip(rows, rows[1:]):
        G._bridge(tmp, a, b)
    for row, z in ((rows[0], z0), (rows[-1], z1)):
        hub = [tmp.verts.new(S.T(c[0] + 0.0205 * math.cos(phase + (k + 0.5) * step), c[1] + 0.0205 * math.sin(phase + (k + 0.5) * step), z)) for k in range(teeth)]
        for k in range(teeth):
            q = row[4 * k:4 * k + 4]
            tmp.faces.new((*q, hub[k], hub[k - 1]))
            tmp.faces.new((q[3], row[(4 * k + 4) % (4 * teeth)], hub[k]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return tmp


HUB_MODULE = 0.004


def sun_gear(T, at, bm):
    G.spur(at, T["hub"]["sun"], HUB_MODULE, 0.03, 0.0, bore=0.02, axis="X", web=False, bm=bm)


def hub(B, b, m, T, parent, n, side, e, at):
    """The planetary reduction in a wheel's hub: the sun (on the shaft) turns three times for the carrier's one; the ring is held."""
    H = T["hub"]
    ns, np_, nr, k_ = H["sun"], H["planet"], H["ring"], H["planets"]
    w = f"wheel{n}{side}"
    r = (ns + np_) * HUB_MODULE / 2
    ph0 = None
    ca = b.empty(f"HubCarrier_{n}{side}", B.T(*at), parent, size=0.05, rig="spin", axis=X, by=[[w, 1]], note="carries the wheel")
    plate = S.revolve([(0.03, 0.0), (0.09, 0.0), (0.09, 0.006), (0.03, 0.006), (0.03, 0.0)], 36, S.axis_matrix((at[0] + e * 0.018, at[1], at[2]), (e, 0, 0)))
    for k in range(k_):
        a = TAU * k / k_
        c = (at[1] + r * math.cos(a), at[2] + r * math.sin(a))
        pp = G.mesh_phase((at[1], at[2]), ns, 0.0, c, np_)
        if ph0 is None:
            ph0 = G.ring_phase((at[1], at[2]), nr, c, np_, pp)
        g = G.spur((at[0], *c), np_, HUB_MODULE, 0.028, pp, bore=0.009, axis="X", web=False)
        moving(B, b, f"HubPlanet_{n}{side}{k + 1}", g, m["gear"], ca, (at[0], *c), rig="spin", axis=X, by=[[w, -2 * ns / np_]])
        S.cylinder((at[0] - e * 0.016, *c), (at[0] + e * 0.022, *c), 0.0085, 12, plate)
    b.mesh_object(f"HubCarrierPlate_{n}{side}", plate, m["steel"], ca, smooth=30)
    b.mesh_object(f"HubRing_{n}{side}", G.ring(at, nr, HUB_MODULE, 0.03, nr * HUB_MODULE / 2 + 0.0095, ph0, axis="X"), m["steel"], parent, smooth=30, note="held by the axle")


# ---- Drum brakes: shoes, S-cam, slack adjuster, chamber ------------------------------------------------------------------------

SHOE_R = 0.196  # the linings' outside, off
CAM = (-0.095, 0.105)  # the camshaft from the wheel's centre: up, and along towards the chamber


def brakes(B):
    """Each wheel's brake: two shoes on anchor pins, an S-cam turned by a slack adjuster, pushed by the chamber's rod; on axles
    3 and 4 a spring brake chamber behind it. Drawn once for each hand and shared between axles."""
    b = B.Builder("brakes")
    m = b.m
    y = B.BEAM_Y
    shared = {}
    for i, za in enumerate(B.AXLE_Z):
        n = i + 1
        front = i in B.STEERED
        f = 1 if front else -1  # the chamber ahead of the steered axles, behind the others
        for s, side in ((1, "L"), (-1, "R")):
            parent = B.node(f"Knuckle_{n}{side}") if front else B.node(f"Axle_{n}")
            xw = s * (B.HALF_TRACK - 0.14)  # the drum's middle
            key = (front, s)
            cy, cz = y + CAM[0], za + f * CAM[1]
            tag = f"{n}{side}"
            at0 = Matrix.Translation(B.T(xw, y, za))

            def put(name, make, at, mats, **props):
                if (key, name) in shared:
                    return b.instance(f"{name}_{tag}", shared[key, name], parent, Matrix.Translation(B.T(*at)), **props)
                bm = make()
                mm = B.about(bm, at)
                shared[key, name] = o = b.mesh_object(f"{name}_{tag}", bm, mats, parent, at=mm, smooth=30, **props)
                return o

            # The cam sits low towards the chamber; the shoes' anchors opposite. `u`: from the wheel's centre to the cam.
            a_cam = math.atan2(f * CAM[1], CAM[0])  # about X from up towards the front
            for k, name in ((1, "ShoeA"), (-1, "ShoeB")):
                pivot_a = a_cam + math.pi - k * 0.16
                pivot = (xw, y + 0.15 * math.cos(pivot_a), za + 0.15 * math.sin(pivot_a))

                def shoe(k=k, pivot=pivot):
                    bm = bmesh.new()
                    a0, a1 = a_cam + k * math.radians(35), a_cam + k * math.radians(150)
                    arc = lambda r0, r1, w, st=18: arc_solid((xw, y, za), r0, r1, w, a0, a1, st)
                    S.join(bm, S.set_material(arc(SHOE_R - 0.018, SHOE_R, 0.14), 1))
                    S.join(bm, arc(SHOE_R - 0.024, SHOE_R - 0.018, 0.13))
                    for w in (-0.03, 0.03):
                        web = [(xw + w, r_, a_) for r_, a_ in ((SHOE_R - 0.024, a0), (0.135, a0 - k * 0.18))]
                        prof = [(SHOE_R - 0.024, a0 + (a1 - a0) * q / 12) for q in range(13)] + [(0.158, a_cam + math.pi - k * 0.10), (0.142, a_cam + math.pi - k * 0.10)] + \
                               [(0.142, a0 + (a1 - a0) * (12 - q) / 12) for q in range(13)] + [(0.128, a_cam + k * 0.2), (0.142, a_cam + k * 0.17), (0.16, a_cam + k * 0.3)]
                        S.join(bm, S.plate([(r_ * math.cos(a_), r_ * math.sin(a_)) for r_, a_ in prof], 0.009, S.frame_at((xw + w, y, za), (0, 1, 0), (0, 0, 1))))
                    S.cylinder((xw - 0.045, *pivot[1:]), (xw + 0.045, *pivot[1:]), 0.012, 12, bm)
                    c2 = a_cam + k * 0.2
                    S.cylinder((xw - 0.04, y + 0.146 * math.cos(c2), za + 0.146 * math.sin(c2)), (xw + 0.04, y + 0.146 * math.cos(c2), za + 0.146 * math.sin(c2)), 0.0125, 14, bm)  # the cam's roller
                    return bm

                put(name, shoe, pivot, [m["steel"], m["lining"]], rig="shoe", wheel=2 * i + (0 if s > 0 else 1), axis=X, turn=k)

            def cam():
                bm = S.cylinder((s * 0.63, cy, cz), (xw + s * 0.045, cy, cz), 0.0155, 16)
                prof = []
                for q in range(48):  # an S: two arms, each growing over half a turn
                    t = TAU * q / 48
                    arm = (t % math.pi) / math.pi
                    prof.append(((0.0145 + 0.017 * arm) * math.cos(t), (0.0145 + 0.017 * arm) * math.sin(t)))
                S.join(bm, S.plate(prof, 0.05, S.frame_at((xw, cy, cz), (0, math.cos(a_cam), math.sin(a_cam)), (0, -math.sin(a_cam), math.cos(a_cam)))))
                # The slack adjuster on the inner end: a lever up to the rod, a worm across its hub.
                xs = s * 0.64
                S.cylinder((xs - 0.016, cy, cz), (xs + 0.016, cy, cz), 0.034, 20, bm)
                S.cylinder((xs, cy, cz), (xs, y + 0.02, cz), 0.017, 10, bm, r1=0.012)
                S.cylinder((xs, cy - 0.012, cz - 0.045), (xs, cy - 0.012, cz + 0.045), 0.011, 10, bm)
                return bm

            put("SCam", cam, (s * 0.64, cy, cz), m["steel"], rig="scam", wheel=2 * i + (0 if s > 0 else 1), axis=X, turn=-f)
            rx, ry = s * (B.HALF_TRACK - B.TYRE_W / 2 - 0.2), y + 0.02
            z0 = za + f * 0.155  # the chamber's face, as build.brake_chamber puts it

            def rod():
                bm = S.cylinder((rx, ry, cz - f * 0.004), (rx, ry, z0 + f * 0.036), 0.0075, 10)
                S.box(0.036, 0.024, 0.03, (rx, ry, cz), bm)
                S.join(bm, S.set_material(S.revolve([(0.0, 0.0), (0.055, 0.0), (0.066, 0.008), (0.066, 0.012), (0.05, 0.005), (0.0, 0.005)], 28, S.axis_matrix((rx, ry, z0 + f * 0.034), (0, 0, f))), 1))
                return bm

            put("ChamberRod", rod, (rx, ry, cz), [m["steel"], m["rubber"]], rig="rod_push", wheel=2 * i + (0 if s > 0 else 1), axis=[0, 0, -f])
            put("ChamberSpring", lambda: G.helix((rx, ry, z0 + f * 0.004), (rx, ry, z0 + f * 0.033), 0.036, 0.002, 3, 12, 5), (rx, ry, z0 + f * 0.004), m["spring"],
                rig="rod_spring", wheel=2 * i + (0 if s > 0 else 1), axis=[0, 0, f], length=0.029)
            if not front:
                put("ParkSpring", lambda: G.helix((rx, ry, z0 + f * 0.108), (rx, ry, z0 + f * 0.156), 0.045, 0.0055, 3.5, 14, 6), (rx, ry, z0 + f * 0.156), m["collar"],
                    rig="park_spring", wheel=2 * i + (0 if s > 0 else 1), axis=[0, 0, f], length=0.048)
    return b


def arc_solid(at, r0, r1, width, a0, a1, steps):
    """Part of a drum's ring about X, from angle a0 to a1."""
    bm = bmesh.new()
    rows = []
    for i in range(steps + 1):
        a = a0 + (a1 - a0) * i / steps
        rows.append([bm.verts.new(S.T(at[0] + w, at[1] + r * math.cos(a), at[2] + r * math.sin(a))) for r, w in ((r0, -width / 2), (r1, -width / 2), (r1, width / 2), (r0, width / 2))])
    for p, q in zip(rows, rows[1:]):
        for j in range(4):
            bm.faces.new((p[j], q[j], q[(j + 1) % 4], p[(j + 1) % 4]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


# ---- Steering box ---------------------------------------------------------------------------------------------------------------



def steering_insides(B):
    """Inside the box: the worm on the input shaft, the ball nut that is also the hydraulic piston with its rack, the sector on
    the pitman's shaft; the torsion bar and rotary valve on the input."""
    b = B.Builder("steeringinsides")
    m = b.m
    px, py, pz = B.LINKAGE["pitman"]
    fr = B.node("Frame")
    x = 0.455
    HY = B.SPEC["STEERING"]["hydraulics"]
    SECTOR_R, LAND = HY["sector"], HY["piston"]
    ya = py + SECTOR_R + 0.021  # the worm's line, along the truck
    sector = bmesh.new()
    teeth = 5
    pitch = 0.0155
    prof = [(0.018 * math.cos(a), 0.018 * math.sin(a)) for a in (math.radians(q) for q in range(120, 421, 30))]
    fan = []
    step = pitch / SECTOR_R
    for k in range(teeth):
        a0 = math.pi / 2 + (k - (teeth - 1) / 2) * step
        fan += [((SECTOR_R + h * 0.0045) * math.cos(a0 + u * step), (SECTOR_R + h * 0.0045) * math.sin(a0 + u * step)) for u, h in G.FLANK]
    # (local: u along the truck, v up)
    S.join(sector, S.plate(fan + [(-0.018, 0.0), (0.0, -0.02), (0.018, 0.0)], 0.05, S.frame_at((x, py, pz), (0, 0, -1), (0, 1, 0))))
    S.cylinder((x - 0.04, py, pz), (px - 0.03, py, pz), 0.017, 18, sector)
    mv = B.about(sector, (px, py, pz))
    b.mesh_object("SteeringSector", sector, m["gear"], B.node("PitmanArm"), at=mv, smooth=30, note="on the pitman arm's shaft")
    L = 0.115
    nut = S.revolve([(0.0165, -L / 2), (0.032, -L / 2), (0.034, -L / 2 + 0.004), (0.034, L / 2 - 0.004), (0.032, L / 2), (0.0165, L / 2), (0.0165, -L / 2)], 28, S.axis_matrix((x, ya, pz), (0, 0, 1)))
    for e in (1, -1):  # the piston's two lands, each with its seal: oil pushes on one end or the other
        S.revolve([(0.0165, 0.0), (LAND - 0.001, 0.0), (LAND, 0.001), (LAND, 0.005), (LAND - 0.002, 0.0055), (LAND - 0.002, 0.0075), (LAND, 0.008), (LAND, 0.012), (LAND - 0.001, 0.013), (0.0165, 0.013), (0.0165, 0.0)],
                  32, S.axis_matrix((x, ya, pz + e * (L / 2 - 0.0135)), (0, 0, e)), nut)
    rack = []
    for k in range(6):
        c = (k - 2.5) * pitch
        rack += [(c + u * pitch, -h * 0.0045) for u, h in G.FLANK]
    y_r = py + SECTOR_R
    S.join(nut, S.plate([(p, q) for p, q in rack] + [(0.05, 0.012), (-0.05, 0.012)], 0.044, S.frame_at((x, y_r, pz), (0, 0, 1), (0, 1, 0))))
    S.torus(0.034, 0.0022, S.axis_matrix((x, ya, pz + L / 2 - 0.012), (0, 0, 1)), 28, 6, nut)
    S.join(nut, S.set_material(S.tube_path([(x + 0.03, ya + 0.02, pz - 0.03), (x + 0.02, ya + 0.036, pz - 0.02), (x + 0.02, ya + 0.036, pz + 0.02), (x + 0.03, ya + 0.02, pz + 0.03)], 0.005, 8), 1))  # the balls' return
    moving(B, b, "SteeringPiston", nut, [m["steel"], m["brass"]], fr, (x, ya, pz), rig="slide", axis=Z, note="the ball nut and power piston; its rack turns the sector")
    worm = G.shaft([(pz - 0.09, 0.0105), (pz + 0.09, 0.0105), (pz + 0.092, 0.015), (pz + 0.12, 0.015), (pz + 0.122, 0.011), (pz + 0.15, 0.011)], at=(x, ya, 0))
    G.helix((x, ya, pz - 0.085), (x, ya, pz + 0.085), 0.0115, 0.0028, 15, 14, 6, worm)  # 11 mm a turn, right-handed: turned left, the nut goes back
    for k in range(6):  # the rotary valve's lands on the input
        a = TAU * k / 6
        S.box(0.004, 0.004, 0.02, (x + 0.0155 * math.cos(a), ya + 0.0155 * math.sin(a), pz + 0.106), worm)
    moving(B, b, "SteeringWorm", worm, m["gear"], fr, (x, ya, pz), rig="spin", axis=Z, by=[["wheel", 1]])
    bb = bmesh.new()  # the balls showing at the nut's ends
    for k in range(7):
        for e in (1, -1):
            a = TAU * k / 7
            B.bm_sphere((x + 0.014 * math.cos(a), ya + 0.014 * math.sin(a), pz + e * (L / 2 + 0.001)), 0.0032, bb, 8, 6)
    B_at = B.about(bb, (x, ya, pz))
    b.mesh_object("SteeringBalls", bb, m["chrome"], B.node("SteeringPiston"), at=B_at, smooth=True)
    # The reservoir on the frame and the hoses: pump to box (pressure), box to reservoir (return), reservoir to pump.
    rs = S.capsule_tank((0.33, 1.32, 3.3), (0.33, 1.5, 3.3), 0.055, 20, 0.2)
    S.cylinder((0.33, 1.5, 3.3), (0.33, 1.52, 3.3), 0.028, 14, rs)
    b.mesh_object("SteeringReservoir", rs, m["plastic"], fr, smooth=True)
    pump = (0.324, 1.1, 2.74)
    b.mesh_object("SteeringHose_Pressure", S.tube_path([(pump[0], pump[1] + 0.05, pump[2]), (0.38, 1.29, 2.85), (0.38, 1.31, 3.6), (0.43, 1.35, 3.79)], 0.011, 10), m["fluid"], fr, smooth=True)
    b.mesh_object("SteeringHose_Return", S.tube_path([(0.47, 1.41, 3.8), (0.4, 1.44, 3.62), (0.36, 1.42, 3.42), (0.335, 1.4, 3.35)], 0.012, 10), m["fluid_low"], fr, smooth=True)
    b.mesh_object("SteeringHose_Suction", S.tube_path([(0.33, 1.32, 3.3), (0.33, 1.28, 3.24), (0.31, 1.28, 2.85), (0.32, 1.14, 2.76)], 0.014, 10), m["fluid_low"], fr, smooth=True)
    return b


# ---- Air system -------------------------------------------------------------------------------------------------------------------


def air(B):
    """The air from the compressor to the chambers: dryer with its governor, four-circuit protection valve, the pedal's two-part
    foot valve, a relay valve at each end of the truck, the spring brakes' relay, an ABS valve for each wheel, and the pipes,
    one mesh a circuit so the page can colour each by its pressure."""
    b = B.Builder("air")
    m = b.m
    fr = B.node("Frame")
    y, rx = B.BEAM_Y, B.RAIL_X
    top = b.empty("AirSystem", B.T(0, 1, 0), fr, size=0.1)

    def part(name, bm, mats, at=None, **props):
        if at:
            return moving(B, b, name, bm, mats, top, at, **props)
        return b.mesh_object(name, bm, mats, top, smooth=30, **props)

    # Dryer: a cartridge on its valve body, on the left rail behind the front axles' crossmember; the governor on its side.
    dry = (0.3, 1.02, 0.62)
    bm = S.rounded_box(0.12, 0.09, 0.12, dry, r=0.012)
    S.join(bm, S.set_material(S.capsule_tank((dry[0], dry[1] + 0.04, dry[2]), (dry[0], dry[1] + 0.23, dry[2]), 0.066, 28, 0.3), 1))
    S.cylinder((dry[0], dry[1] - 0.045, dry[2]), (dry[0], dry[1] - 0.085, dry[2]), 0.02, 14, bm)
    part("AirDryer", bm, [m["casing"], m["dark"]])
    gov = (dry[0] + 0.0, dry[1] - 0.01, dry[2] - 0.085)
    bm = S.cylinder((gov[0], gov[1], gov[2] + 0.03), (gov[0], gov[1], gov[2] - 0.04), 0.019, 16)
    part("AirGovernor", bm, m["brass"])
    # Four-circuit valve: a block with four caps, one a circuit.
    fc = (0.08, 1.06, 0.62)
    bm = S.rounded_box(0.13, 0.06, 0.1, fc, r=0.01)
    for dx in (-0.035, 0.035):
        for dz in (-0.025, 0.025):
            S.join(bm, S.set_material(S.cylinder((fc[0] + dx, fc[1] + 0.03, fc[2] + dz), (fc[0] + dx, fc[1] + 0.065, fc[2] + dz), 0.02, 16), 1))
    part("ProtectionValve", bm, [m["casing"], m["dark"]])
    # Foot valve under the pedal: two parts in line, each a piston the page moves with its pressure.
    fv = (B.DRIVER_X, 1.36, 4.02)
    body = S.revolve([(0.03, 0.0), (0.038, 0.0), (0.038, 0.13), (0.03, 0.13), (0.03, 0.0)], 28, S.axis_matrix((fv[0], fv[1] - 0.075, fv[2]), (0, 1, 0)))
    bmesh.ops.delete(body, geom=[v for v in body.verts if v.co.x > fv[0] + 0.018], context="VERTS")  # cut open towards the left
    for dy in (-0.045, 0.015):
        S.cylinder((fv[0] - 0.036, fv[1] + dy, fv[2]), (fv[0] - 0.066, fv[1] + dy, fv[2]), 0.0105, 12, body)
    part("FootValve", body, m["casing"])
    for k, name in ((1, "FootValvePiston_Rear"), (0, "FootValvePiston_Front")):
        yy = fv[1] - 0.03 + k * 0.058
        bm = S.revolve([(0.0, -0.007), (0.029, -0.007), (0.029, 0.007), (0.008, 0.009), (0.008, 0.026), (0.0, 0.026)], 24, S.axis_matrix((fv[0], yy, fv[2]), (0, 1, 0)))
        part(name, bm, m["collar"], (fv[0], yy, fv[2]), rig="slide", axis=[0, -1, 0], travel=0.012)
        G_ = G.helix((fv[0], yy - 0.03, fv[2]), (fv[0], yy - 0.007, fv[2]), 0.02, 0.0018, 3, 12, 5)
        part(name.replace("Piston", "Spring"), G_, m["spring"])
    bm = S.cylinder((fv[0], fv[1] + 0.054, fv[2]), (fv[0], fv[1] + 0.12, fv[2] + 0.004), 0.007, 10)
    part("FootValvePlunger", bm, m["steel"], (fv[0], fv[1] + 0.05, fv[2]), rig="slide", axis=[0, -1, 0], travel=0.012)
    # Relay valves: a drum with a piston inside it, on the crossmembers near what they serve.
    relays = {"RelayFront": (0.0, 1.0, 2.76 - 0.9), "RelayRear": (0.13, 0.93, -2.12), "RelaySpring": (-0.13, 0.93, -2.12)}
    relays["RelayFront"] = (0.3, 0.86, 1.9)
    for name, p in relays.items():
        bm = S.revolve([(0.0, -0.05), (0.022, -0.05), (0.028, -0.02), (0.046, -0.005), (0.048, 0.03), (0.036, 0.04), (0.0, 0.042)], 26, S.axis_matrix(p, (0, 1, 0)))
        for a in (0.6, 2.2, 3.8, 5.4):
            q = (p[0] + 0.06 * math.cos(a), p[1] - 0.022, p[2] + 0.06 * math.sin(a))
            S.cylinder((p[0], q[1], p[2]), q, 0.011, 10, bm)
        part(name, bm, m["casing"])
    # ABS valves: one a wheel, on the rail by its axle.
    abs_at = {}
    for i, za in enumerate(B.AXLE_Z):
        for s, side in ((1, "L"), (-1, "R")):
            f = 1 if i in B.STEERED else -1
            p = (s * 0.36, 1.0, za + f * 0.42) if i != 1 else (s * 0.36, 0.88, za + 0.36)
            if i == 0:
                p = (s * 0.36, 1.0, 3.42)
            abs_at[i, s] = p
            bm = S.rounded_box(0.055, 0.075, 0.08, p, r=0.008)
            for dz in (-0.018, 0.018):
                S.join(bm, S.set_material(S.cylinder((p[0], p[1] + 0.035, p[2] + dz), (p[0], p[1] + 0.07, p[2] + dz), 0.015, 14), 1))
            part(f"AbsValve_{i + 1}{side}", bm, [m["casing"], m["dark"]], p, wheel=2 * i + (0 if s > 0 else 1))

    # Pipes. The tanks are build.tanks': service front (0.22) and rear (-0.22) between the rails, parking and auxiliary outside right.
    pipe = lambda pts, r=0.0075, bm=None: S.tube_path(pts, r, 8, bm)
    comp = (0.38, 1.33, 2.29)
    part("Pipe_Supply", pipe([(0.375, 1.27, 2.29), comp, (0.38, 1.30, 1.9), (0.38, 1.30, 0.75), (dry[0] + 0.03, 1.06, 0.68)], 0.0095, pipe([(dry[0] - 0.06, dry[1], dry[2]), (0.15, 1.05, 0.62)], 0.0095)), m["pipe_supply"])
    f_tank, r_tank, p_tank, a_tank = (0.22, 1.0, -0.6), (-0.22, 1.0, -0.6), (-0.62, 0.95, -0.5), (-0.62, 0.95, -0.78)
    bm = pipe([(0.115, 1.13, 0.6), (0.2, 1.17, 0.4), (0.22, 1.17, -0.55), f_tank])
    pipe([(0.22, 0.98, -0.47), (0.33, 1.2, -0.3), (0.35, 1.215, 0.6), (0.35, 1.215, 1.8), (0.33, 0.93, 1.9)], bm=bm)  # to the front relay
    pipe([(0.35, 1.215, 1.8), (0.36, 1.22, 2.5), (0.36, 1.22, 3.72), (0.5, 1.33, 3.95), (fv[0] - 0.066, fv[1] - 0.045, fv[2])], bm=bm)  # and the foot valve
    part("Pipe_Front", bm, m["pipe_front"])
    bm = pipe([(0.045, 1.13, 0.6), (-0.1, 1.19, 0.4), (-0.22, 1.19, -0.55), r_tank])
    pipe([(-0.22, 0.98, -1.28), (-0.2, 1.05, -1.5), (0.1, 1.05, -1.95), (0.1, 0.95, -2.08)], bm=bm)
    pipe([(-0.22, 1.19, -0.5), (-0.34, 1.2, -0.2), (-0.34, 1.215, 3.72), (0.3, 1.24, 3.98), (0.52, 1.36, 4.05), (fv[0] - 0.066, fv[1] + 0.015, fv[2])], bm=bm)
    part("Pipe_Rear", bm, m["pipe_rear"])
    bm = pipe([(0.115, 1.13, 0.645), (0.05, 1.2, 0.35), (-0.3, 1.2, -0.3), (-0.42, 1.27, -0.45), (-0.56, 1.05, -0.5), p_tank])
    pipe([(-0.56, 1.05, -0.5), (-0.36, 1.1, -0.9), (-0.3, 1.05, -1.6), (-0.16, 1.0, -2.0), (-0.13, 0.95, -2.08)], bm=bm)
    part("Pipe_Parking", bm, m["pipe_park"])
    bm = pipe([(0.045, 1.13, 0.645), (0.0, 1.22, 0.35), (-0.28, 1.22, -0.35), (-0.42, 1.28, -0.7), (-0.56, 1.05, -0.78), a_tank])
    pipe([(-0.28, 1.22, -0.35), (-0.1, 1.24, 0.5), (0.06, 1.3, 0.87)], bm=bm)  # to the gearbox's cylinders
    part("Pipe_Aux", bm, m["pipe_aux"])
    # Signals from the foot valve to the relays (thin), then each axle's service pipes to its ABS valves and chambers.
    part("Pipe_SignalFront", pipe([(fv[0] - 0.05, fv[1] - 0.075, fv[2]), (0.46, 1.27, 3.7), (0.32, 1.235, 3.6), (0.32, 1.235, 1.95), (0.3, 0.9, 1.9)], 0.005), m["pipe_front"])
    part("Pipe_SignalRear", pipe([(fv[0] - 0.05, fv[1] + 0.06, fv[2]), (0.44, 1.29, 4.06), (-0.3, 1.24, 3.8), (-0.31, 1.235, 0.0), (-0.28, 1.2, -1.7), (0.13, 1.1, -2.1), (0.13, 0.97, -2.12)], 0.005), m["pipe_rear"])
    for i, za in enumerate(B.AXLE_Z):
        for s, side in ((1, "L"), (-1, "R")):
            w = 2 * i + (0 if s > 0 else 1)
            v = abs_at[i, s]
            f = 1 if i in B.STEERED else -1
            src = relays["RelayFront"] if f > 0 else relays["RelayRear"]
            cx = s * (B.HALF_TRACK - B.TYRE_W / 2 - 0.2)
            port = (cx, y + 0.09, za + f * 0.24)
            mid = (src[0] * 0.4 + v[0] * 0.6, max(v[1], src[1]) - 0.015, (src[2] + v[2]) / 2)
            bm = pipe([(src[0], src[1] - 0.022, src[2]), mid, (v[0], v[1], v[2] - math.copysign(0.04, v[2] - src[2]))])
            pipe([(v[0], v[1] - 0.035, v[2]), (v[0] + s * 0.05, v[1] - 0.12, v[2]), ((v[0] + port[0]) / 2, y + 0.2, (v[2] + port[2]) / 2), port], 0.009, bm)
            part(f"Pipe_Chamber_{i + 1}{side}", bm, m["pipe_front"] if f > 0 else m["pipe_rear"], wheel=w)
            if f < 0:
                src = relays["RelaySpring"]
                port = (cx, y + 0.09, za - 0.34)
                bm = pipe([(src[0], src[1] - 0.022, src[2]), (s * 0.3, 0.88, (src[2] + za) / 2 - 0.12), (s * 0.45, y + 0.2, za - 0.36), port], 0.008)
                part(f"Pipe_Spring_{i + 1}{side}", bm, m["pipe_park"], wheel=w)
    # The rear service chambers' and the hand valve's signal to the spring brakes' relay.
    part("Pipe_SignalPark", pipe([(B.DRIVER_X - 0.42, 1.42, 4.0), (0.12, 1.26, 3.95), (-0.27, 1.25, 3.7), (-0.27, 1.245, 0.0), (-0.3, 1.18, -1.8), (-0.13, 0.97, -2.12)], 0.005), m["pipe_park"])
    return b
