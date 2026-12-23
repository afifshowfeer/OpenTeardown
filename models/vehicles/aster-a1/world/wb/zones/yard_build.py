"""Zone 1's meshes and physics features, from the plan in yard.py. Uses bpy; called from yard.build()."""

import importlib
import math

import numpy as np

from .. import scene
from . import yard as Y
from . import yard_kit as kit

importlib.reload(kit)

RNG_SEED = 41


def _z(x, y):
    return float(Y.surface_z(x, y))


def _r3(p):
    return [round(float(v), 3) for v in p]


# ---------------------------------------------------------------- concrete slabs and joints

def _slab_lines():
    """Joint positions: the yard in 5 m slabs, the apron continuing the same grid."""
    yard = (np.arange(Y.X0, Y.X1 + 0.1, 5.0), np.arange(Y.Y0, Y.Y1 + 0.1, 5.0))
    ax0, ax1, ay0, ay1 = Y.APRON
    apron = (np.arange(ax0, ax1 + 0.1, 5.0), np.array([ay0, -75.0, -70.0, -65.0, ay1]))
    return [yard, apron]


def slabs(ctx, coll):
    rng = np.random.default_rng(RNG_SEED)
    verts, faces, tones = [], [], []
    for xs, ys in _slab_lines():
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                x0, x1, y0, y1 = xs[i], xs[i + 1], ys[j], ys[j + 1]
                q = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
                z = Y.surface_z(q[:, 0], q[:, 1]) + Y.SLAB
                base = len(verts) * 4
                verts.append(np.column_stack([q, z]))
                faces.append([base, base + 1, base + 2, base + 3])
                # Each slab was poured on its own day: a slightly different tone, a few clearly darker.
                t = rng.uniform(0.72, 0.92) * (0.8 if rng.random() < 0.1 else 1.0)
                warm = rng.uniform(-0.02, 0.02)
                tones.append([[t + warm, t, t - warm, 1.0]] * 4)
    v = np.vstack(verts)
    f = np.array(faces)
    me = scene.make_mesh("yard_slabs", v, f, scene.loop_values(v[:, :2], f), smooth=False)
    scene.point_color(me, "wb_tone", np.vstack(tones))
    scene.add_object("Zone_Yard_Slabs", me, coll, [ctx.mats["yk_slab"]])

    # Sawn joints: 2 cm dark lines on every slab edge, split where the yard's fall changes (its middle line).
    jb = kit.Buf()
    w = 0.012
    for xs, ys in _slab_lines():
        for x in xs:
            for a, b in zip(ys[:-1], ys[1:]):
                jb.add(_flat_strip((x, a), (x, b), w, Y.SLAB + 0.0015), [[0, 1, 2, 3]])
        for y in ys:
            jb.add(_flat_strip((xs[0], y), (xs[-1], y), w, Y.SLAB + 0.0015), [[0, 1, 2, 3]])
    jb.object("Zone_Yard_Joints", coll, [ctx.mats["yk_joint"]])

    # The apron's outer edges, tucked under the ground like the pad's.
    ax0, ax1, ay0, ay1 = Y.APRON
    sk = kit.Buf()
    for a, b in (((ax0, ay1), (ax1, ay1)), ((ax1, ay1), (ax1, ay0)), ((ax1, ay0), (ax0, ay0))):
        za, zb = _z(*a) + Y.SLAB, _z(*b) + Y.SLAB
        sk.add([[*a, za], [*b, zb], [*b, zb - 0.35], [*a, za - 0.35]], [[0, 1, 2, 3]])
    sk.object("Zone_Yard_Apron_Edge", coll, [ctx.mats["concrete"]], uv="box")


def _flat_strip(a, b, w, lift):
    """A strip from a to b, w wide, lying on the yard's concrete `lift` above its surface."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    n = np.array([-d[1], d[0]]) * w / 2
    q = np.array([a - n, b - n, b + n, a + n])
    return np.column_stack([q, Y.surface_z(q[:, 0], q[:, 1]) + lift])


# ---------------------------------------------------------------- paint

def paint(ctx, coll, circle):
    yel, wht = kit.Buf(), kit.Buf()
    lift = Y.SLAB + Y.PAINT
    # The turning circle: its line's middle on the full-lock diameter, a centre cross and its size.
    cx, cy = Y.TURN_CENTRE
    r = circle / 2
    n = 96
    a = np.linspace(0, 2 * math.pi, n + 1)
    for r_in, r_out in ((r - 0.05, r + 0.05),):
        for k in range(n):
            q = np.array([[cx + rr * math.cos(t), cy + rr * math.sin(t)] for rr, t in
                          ((r_in, a[k]), (r_out, a[k]), (r_out, a[k + 1]), (r_in, a[k + 1]))])
            yel.add(np.column_stack([q, Y.surface_z(q[:, 0], q[:, 1]) + lift]), [[0, 1, 2, 3]])
    for d in ((0.6, 0), (0, 0.6)):
        yel.add(_flat_strip((cx - d[0], cy - d[1]), (cx + d[0], cy + d[1]), 0.08, lift), [[0, 1, 2, 3]])
    for txt, dy, size in ((f"FULL LOCK  {circle:.1f} m", -r - 0.9, 0.42),):
        v, f = kit.place_text(txt, size, (cx, cy + dy, _z(cx, cy + dy) + lift), (1, 0, 0), (0, 1, 0))
        yel.add(v, f)
    # The start bay: corner marks of a 2.6 x 5.2 m box round the car, and START behind it.
    sx, sy = Y.START
    hw, hl, m = 1.3, 2.6, 0.8
    for ex in (-1, 1):
        for ey in (-1, 1):
            c = (sx + ex * hw, sy + ey * hl)
            wht.add(_flat_strip(c, (c[0] - ex * m, c[1]), 0.1, lift), [[0, 1, 2, 3]])
            wht.add(_flat_strip((c[0], c[1] - ey * m), c, 0.1, lift), [[0, 1, 2, 3]])
    v, f = kit.place_text("START", 0.7, (sx, sy - hl - 0.9, _z(sx, sy - 3.5) + lift), (1, 0, 0), (0, 1, 0))
    wht.add(v, f)
    # Keep clear box in front of the roller door, hatched.
    d0, d1, _ = Y.WORKSHOP["door"]
    y0 = Y.WORKSHOP["y"][0]
    box = [(d0 - 0.5, y0 - 0.1), (d1 + 0.5, y0 - 0.1), (d1 + 0.5, y0 - 5.0), (d0 - 0.5, y0 - 5.0)]
    for i in range(4):
        yel.add(_flat_strip(box[i], box[(i + 1) % 4], 0.1, lift), [[0, 1, 2, 3]])
    for k in range(1, 9):
        x = d0 - 0.5 + k * (d1 - d0 + 1.0) / 9
        yel.add(_flat_strip((x - 0.9, y0 - 4.9), (x + 0.4, y0 - 0.2), 0.08, lift), [[0, 1, 2, 3]])
    v, f = kit.place_text("KEEP CLEAR", 0.45, ((d0 + d1) / 2, y0 - 5.6, _z(0, y0 - 5.6) + lift), (1, 0, 0), (0, 1, 0))
    yel.add(v, f)
    # Lane arrows on the apron: up the ramp, and back along its north side.
    for (x, y), ang in (((27.0, -74.0), 0.0), ((60.0, -67.0), math.pi), ((90.0, -67.0), math.pi)):
        d = np.array([math.cos(ang), math.sin(ang)])
        nrm = np.array([-d[1], d[0]])
        p = np.array([x, y])
        tri = [p + d * 1.2, p - nrm * 0.6 + d * 0.2, p + nrm * 0.6 + d * 0.2]
        yel.add(np.column_stack([tri, [_z(*q) + lift for q in tri]]), [[0, 1, 2]])
        yel.add(_flat_strip(p - d * 1.6, p + d * 0.25, 0.25, lift), [[0, 1, 2, 3]])
    v, f = kit.place_text("15 %", 0.9, (32.2, -74.0, _z(32, -74) + lift), (0, -1, 0), (1, 0, 0))
    yel.add(v, f)
    yel.object("Zone_Yard_Paint_Yellow", coll, [ctx.mats["yk_paint_yellow"]])
    wht.object("Zone_Yard_Paint_White", coll, [ctx.mats["yk_paint_white_c"]])


# ---------------------------------------------------------------- the hill-start ramp

def ramp(ctx, coll):
    s, zr = Y.ramp_profile(0.25)
    base = Y.ramp_base()
    top = base + zr
    kw, kh = Y.RAMP_KERB
    half = Y.RAMP_WIDTH / 2
    inner = half - kw
    # The kerbs rise from nothing over the first and last metre.
    k = kh * np.clip(np.minimum(s, s[-1] - s) / 1.0, 0, 1)
    cols = [(half, -0.3, None), (half, 0, k), (inner, 0, k), (inner, 0, 0), (-inner, 0, 0), (-inner, 0, k),
            (-half, 0, k), (-half, -0.3, None)]
    rows = len(s)
    v = np.zeros((rows, len(cols), 3))
    for j, (o, dz, kk) in enumerate(cols):
        v[:, j, :2] = Y.ramp_world(s, o)
        v[:, j, 2] = (base - 0.3) if kk is None else top + dz + kk
    v[:, 1, 2] = np.maximum(v[:, 1, 2], v[:, 0, 2])
    mats_per_col = [0, 1, 0, 2, 0, 1, 0]
    flat = v.reshape(-1, 3)
    nc = len(cols)
    # One block of vertices, faces per column: walls, kerb tops, kerb faces, the deck.
    b = kit.Buf()
    b.verts.append(flat)
    b.n = len(flat)
    for j in range(nc - 1):
        for i in range(rows - 1):
            b.faces.append([i * nc + j, (i + 1) * nc + j, (i + 1) * nc + j + 1, i * nc + j + 1])
            b.mat.append(mats_per_col[j])
    # Ends: the wall's face where the ramp meets the apron is below ground; close the far ends anyway.
    for i in (0, rows - 1):
        ring = [i * nc + j for j in range(nc)]
        b.faces.append(ring if i else ring[::-1])
        b.mat.append(0)
    b.object("Zone_Yard_Ramp", coll, [ctx.mats["yk_wall"], ctx.mats["yk_paint_yellow"], ctx.mats["concrete"]],
             uv="box")

    # Stop line part-way up, where the hill start is made, and the crash barrier along both sides.
    p = kit.Buf()
    for s0 in (11.0,):
        ss = np.array([s0 - 0.15, s0 + 0.15])
        zz = base + np.interp(ss, s, zr) + 0.004
        a, c = Y.ramp_world(ss, -inner), Y.ramp_world(ss, inner)
        p.add([[*a[0], zz[0]], [*a[1], zz[1]], [*c[1], zz[1]], [*c[0], zz[0]]], [[0, 1, 2, 3]])
    p.object("Zone_Yard_Ramp_Line", coll, [ctx.mats["yk_paint_white_c"]])

    bar = kit.Buf()
    features = []
    sb = np.arange(2.0, s[-1] - 1.0, 1.0)
    zb = base + np.interp(sb, s, zr)
    high = np.interp(sb, s, zr) > 0.2
    sb, zb = sb[high], zb[high]
    for side in (-1, 1):
        rail = Y.ramp_world(sb, side * (inner + 0.06))
        posts = Y.ramp_world(sb, side * (inner + 0.13))
        for i in range(len(sb)):
            if i % 2 == 0:
                v_, f_ = kit.box((*posts[i], zb[i] + kh - 0.05), (0.1, 0.1, 0.8))
                bar.add(v_, f_, 1)
            if i + 1 < len(sb):
                v_, f_ = kit.beam((*rail[i], zb[i] + kh + 0.55), (*rail[i + 1], zb[i + 1] + kh + 0.55), 0.05, 0.3)
                bar.add(v_, f_, 0)
        features.append({"kind": "wall", "zone": Y.ZONE, "name": f"ramp_barrier_{'left' if side > 0 else 'right'}",
                         "points": [_r3((*q, z + kh)) for q, z in zip(rail, zb)], "height": 0.72, "thickness": 0.1,
                         "note": "steel crash barrier on the ramp's kerb; height above the kerb top"})
    bar.object("Zone_Yard_Ramp_Barrier", coll, [ctx.mats["yk_steel"], ctx.mats["yk_dark_steel"]])

    # Sign at the foot of the ramp, facing the cars coming to it.
    sg = kit.Buf()
    sx, sy = Y.RAMP_ORIGIN[0] - 2.7, Y.RAMP_ORIGIN[1] - half - 1.3
    z0 = _z(sx, sy)
    for dy in (-0.6, 0.6):
        v_, f_ = kit.box((sx, sy + dy, z0 - 0.3), (0.07, 0.07, 2.6))
        sg.add(v_, f_, 2)
    v_, f_ = kit.box((sx - 0.06, sy, z0 + 1.2), (0.04, 1.5, 1.1))
    sg.add(v_, f_, 0)
    for txt, dz, size in (("HILL START", 0.32, 0.22), ("15 %  20 m", -0.12, 0.3)):
        v_, f_ = kit.place_text(txt, size, (sx - 0.085, sy, z0 + 1.75 + dz), (0, -1, 0), (0, 0, 1))
        sg.add(v_, f_, 1)
    sg.object("Zone_Yard_Ramp_Sign", coll, [ctx.mats["yk_blue"], ctx.mats["yk_sign_white"], ctx.mats["yk_steel"]],
              uv="box")
    features.append(_solid_cyl("ramp_sign_posts", (sx, sy, z0), 0.75, 2.3))

    o = Y.ramp_world([0.0])[0]
    features.insert(0, {
        "kind": "ramp", "zone": Y.ZONE, "name": "hill_start_ramp", "surface": "concrete",
        "origin": _r3((*o, base)), "yaw": round(Y.RAMP_YAW, 6),
        "width": round(2 * inner, 3), "overall_width": Y.RAMP_WIDTH,
        "kerb": {"width": kw, "height": kh, "taper": 1.0},
        "grade": Y.RAMP_GRADE, "grade_length": 20.0, "landing_length": 5.0,
        "profile": np.round(np.column_stack([s, zr]), 4).tolist(),
        "profile_note": "[distance along from origin in the yaw direction, height above origin]; between the "
                        "kerbs the top is flat across. The sides are vertical walls down to the apron: solid.",
        "solid_box": {"centre": _r3((*Y.ramp_world([s[-1] / 2])[0], base + zr.max() / 2)),
                      "size": [round(float(s[-1]), 3), Y.RAMP_WIDTH, round(float(zr.max()), 3)],
                      "yaw": round(Y.RAMP_YAW, 6)},
    })
    return features


# ---------------------------------------------------------------- the workshop

FLOOD_HEIGHT = 4.4  # the floodlight's lens above the workshop's floor (worldLamps.ts LAMPS.WB_yk_flood.drop)

def workshop(ctx, coll):
    ws = Y.WORKSHOP
    x0, x1 = ws["x"]
    y0, y1 = ws["y"]
    ym = (y0 + y1) / 2
    zb = _z((x0 + x1) / 2, ym) + Y.SLAB
    ze, zr = zb + ws["eaves"], zb + ws["ridge"]
    M = {"clad": 0, "clad_y": 1, "roof": 2, "roller": 3, "trim": 4, "glass": 5, "steel": 6, "dark": 7, "conc": 8,
         "white": 9, "black": 10, "lamp": 11, "flood": 12}
    b = kit.Buf()
    # Plinth and walls (the gables reach the ridge).
    v, f = kit.box(((x0 + x1) / 2, ym, zb - 0.35), (x1 - x0 + 0.12, y1 - y0 + 0.12, 0.6))
    b.add(v, f, M["conc"])
    b.add([[x0, y0, zb], [x1, y0, zb], [x1, y0, ze], [x0, y0, ze]], [[0, 1, 2, 3]], M["clad"])
    b.add([[x1, y1, zb], [x0, y1, zb], [x0, y1, ze], [x1, y1, ze]], [[0, 1, 2, 3]], M["clad"])
    b.add([[x1, y0, zb], [x1, y1, zb], [x1, y1, ze], [x1, ym, zr], [x1, y0, ze]], [[0, 1, 2, 3, 4]], M["clad_y"])
    b.add([[x0, y1, zb], [x0, y0, zb], [x0, y0, ze], [x0, ym, zr], [x0, y1, ze]], [[0, 1, 2, 3, 4]], M["clad_y"])
    # Roof: two sheets with overhangs, a ridge cap, gutters and downpipes.
    slope = (zr - ze) / (ym - y0)
    oh, og, t = 0.35, 0.3, 0.12
    for side in (-1, 1):
        ye = y0 - oh if side < 0 else y1 + oh
        zeo = ze - oh * slope
        top = np.array([[x0 - og, ye, zeo], [x1 + og, ye, zeo], [x1 + og, ym, zr], [x0 - og, ym, zr]])
        if side > 0:
            top = np.array([[x0 - og, ym, zr], [x1 + og, ym, zr], [x1 + og, ye, zeo], [x0 - og, ye, zeo]])
        b.add(np.vstack([top - [0, 0, t], top]), kit.BOX_FACES, M["roof"])
        v, f = kit.beam((x0 - og, ye + side * 0.07, zeo - 0.08), (x1 + og, ye + side * 0.07, zeo - 0.08), 0.14, 0.12)
        b.add(v, f, M["trim"])
        for x in (x0 + 0.25, x1 - 0.25):
            v, f = kit.box((x, ye + side * 0.07, zb), (0.09, 0.09, zeo - zb - 0.05))
            b.add(v, f, M["trim"])
    v, f = kit.beam((x0 - og, ym, zr + 0.02), (x1 + og, ym, zr + 0.02), 0.4, 0.1)
    b.add(v, f, M["trim"])
    # Roller door in the south wall: slats, guides and the drum housing above it.
    d0, d1, dh = ws["door"]
    v, f = kit.box(((d0 + d1) / 2, y0 - 0.03, zb), (d1 - d0, 0.06, dh))
    b.add(v, f, M["roller"])
    for x in (d0 - 0.07, d1 + 0.07):
        v, f = kit.box((x, y0 - 0.06, zb), (0.14, 0.12, dh + 0.05))
        b.add(v, f, M["dark"])
    v, f = kit.box(((d0 + d1) / 2, y0 - 0.28, zb + dh), (d1 - d0 + 0.5, 0.56, 0.5))
    b.add(v, f, M["trim"])
    v, f = kit.box(((d0 + d1) / 2, y0 - 0.07, zb + 0.02), (d1 - d0, 0.04, 0.12))  # bottom rail
    b.add(v, f, M["dark"])
    # Side door, its lamp, windows.
    v, f = kit.box((-16.4, y0 - 0.03, zb), (1.0, 0.06, 2.1))
    b.add(v, f, M["dark"])
    v, f = kit.box((-16.4, y0 - 0.02, zb), (1.2, 0.03, 2.25))
    b.add(v, f, M["trim"])
    v, f = kit.box((-16.4, y0 - 0.15, zb + 2.5), (0.3, 0.25, 0.18))
    b.add(v, f, M["lamp"])
    for wx in ((-28.3, -26.3), (-14.9, -13.6)):
        v, f = kit.box(((wx[0] + wx[1]) / 2, y0 - 0.025, zb + 1.3), (wx[1] - wx[0] + 0.12, 0.04, 1.12))
        b.add(v, f, M["trim"])
        v, f = kit.box(((wx[0] + wx[1]) / 2, y0 - 0.045, zb + 1.36), (wx[1] - wx[0], 0.03, 1.0))
        b.add(v, f, M["glass"])
    for wy in ((-48.6, -47.0), (-44.0, -42.4)):
        v, f = kit.box((x1 + 0.025, (wy[0] + wy[1]) / 2, zb + 1.3), (0.04, wy[1] - wy[0] + 0.12, 1.12))
        b.add(v, f, M["trim"])
        v, f = kit.box((x1 + 0.045, (wy[0] + wy[1]) / 2, zb + 1.36), (0.03, wy[1] - wy[0], 1.0))
        b.add(v, f, M["glass"])
    # Name board on the east gable, facing the yard.
    v, f = kit.box((x1 + 0.04, ym, zb + 2.9), (0.05, 5.2, 1.0))
    b.add(v, f, M["white"])
    v, f = kit.place_text("WORKSHOP", 0.72, (x1 + 0.07, ym, zb + 3.38), (0, 1, 0), (0, 0, 1))
    b.add(v, f, M["black"])
    # The yard's floodlight, under the gable's eaves, over the name board: it lights the yard by night (worldLamps.ts).
    fx, fz = x1 + 0.5, zb + FLOOD_HEIGHT
    v, f = kit.beam((x1, ym, fz + 0.12), (fx, ym, fz + 0.12), 0.08, 0.08)
    b.add(v, f, M["dark"])
    v, f = kit.box((fx, ym, fz), (0.5, 0.7, 0.24))
    b.add(v, f, M["dark"])
    v, f = kit.box((fx, ym, fz - 0.02), (0.42, 0.6, 0.03))
    b.add(v, f, M["flood"])
    m = ctx.mats
    b.object("Zone_Yard_Workshop", coll, [m["yk_cladding"], m["yk_cladding_y"], m["yk_roof"], m["yk_roller"], m["yk_trim"],
                                         m["yk_glass"], m["yk_steel"], m["yk_dark_steel"], m["yk_concrete_box"],
                                         m["yk_sign_white"], m["yk_paint_black"], m["yk_lamp"], m["yk_flood"]], uv="box")
    return [{"kind": "solid", "zone": Y.ZONE, "name": "workshop", "shape": "box",
             "centre": _r3(((x0 + x1) / 2, ym, zb + ws["ridge"] / 2)),
             "size": [round(x1 - x0 + 0.12, 3), round(y1 - y0 + 0.12, 3), ws["ridge"]], "yaw": 0.0}]


# ---------------------------------------------------------------- fence, gate, signs, tyres

def _solid_cyl(name, c, r, h):
    return {"kind": "solid", "zone": Y.ZONE, "name": name, "shape": "cylinder", "centre": _r3((c[0], c[1], c[2] + h / 2)),
            "radius": r, "height": h}


def fence(ctx, coll):
    b = kit.Buf()
    features = []
    for line in Y.FENCE:
        pts = []
        for a, c in zip(line[:-1], line[1:]):
            a, c = np.asarray(a, float), np.asarray(c, float)
            n = max(1, int(math.ceil(np.linalg.norm(c - a) / 2.5)))
            for k in range(n):
                pts.append(a + (c - a) * k / n)
        pts.append(np.asarray(line[-1], float))
        pts = np.array(pts)
        z = Y.surface_z(pts[:, 0], pts[:, 1]) + Y.SLAB
        for p, zz in zip(pts, z):
            v, f = kit.box((*p, zz - 0.3), (0.07, 0.07, Y.FENCE_HEIGHT + 0.3))
            b.add(v, f, 0)
        for i in range(len(pts) - 1):
            for hgt in (0.55, 1.08):
                v, f = kit.beam((*pts[i], z[i] + hgt), (*pts[i + 1], z[i + 1] + hgt), 0.04, 0.06)
                b.add(v, f, 0)
            # Mesh panels between the rails, as a thin dark plane.
            q = [(*pts[i], z[i] + 0.12), (*pts[i + 1], z[i + 1] + 0.12), (*pts[i + 1], z[i + 1] + 1.15),
                 (*pts[i], z[i] + 1.15)]
            b.add(q, [[0, 1, 2, 3]], 1)
        features.append({"kind": "wall", "zone": Y.ZONE, "name": "yard_fence", "points": [_r3(p) for p in
                         np.column_stack([pts, z])], "height": Y.FENCE_HEIGHT, "thickness": 0.07,
                         "note": "post-and-rail fence with mesh panels, base on the concrete"})
    # The north gate: two concrete pillars and the two leaves swung open against the fence inside.
    (gx0, gy), (gx1, _) = Y.GATE_N
    zg = _z(0, gy) + Y.SLAB
    for x in (gx0 - 0.25, gx1 + 0.25):
        v, f = kit.box((x, gy, zg - 0.2), (0.5, 0.5, 2.1))
        b.add(v, f, 2)
        v, f = kit.box((x, gy, zg + 1.9), (0.6, 0.6, 0.08))
        b.add(v, f, 3)
        features.append({"kind": "solid", "zone": Y.ZONE, "name": "gate_pillar", "shape": "box",
                         "centre": _r3((x, gy, zg + 0.95)), "size": [0.5, 0.5, 1.9], "yaw": 0.0})
    for side in (-1, 1):
        x_h = gx0 if side < 0 else gx1
        y_l = gy - 0.45
        a, c = np.array([x_h, y_l]), np.array([x_h + side * 4.6, y_l])
        for hgt in (0.12, 0.8, 1.45):
            v, f = kit.beam((*a, zg + hgt), (*c, zg + hgt), 0.05, 0.05)
            b.add(v, f, 4)
        for k in range(0, 24):
            p = a + (c - a) * k / 23
            v, f = kit.box((*p, zg + 0.1), (0.03, 0.03, 1.38))
            b.add(v, f, 4)
        features.append({"kind": "wall", "zone": Y.ZONE, "name": "gate_leaf_open",
                         "points": [_r3((*a, zg)), _r3((*c, zg))], "height": 1.5, "thickness": 0.05})
    b.object("Zone_Yard_Fence", coll, [ctx.mats["yk_steel"], ctx.mats["yk_dark_steel"], ctx.mats["yk_concrete_box"],
                                       ctx.mats["yk_dark_steel"], ctx.mats["yk_green"]], uv="box")
    return features


def fingerposts(ctx, coll):
    """Fingerposts by the gates, an arm for each zone pointing straight at it (layout's positions)."""
    b = kit.Buf()
    features = []
    for at in Y.SIGNPOSTS:
        z0 = _z(*at) + Y.SLAB
        v, f = kit.cylinder((at[0], at[1], z0 - 0.3), 0.055, 3.55, 12)
        b.add(v, f, 2)
        v, f = kit.lathe([(0.07, 0.0), (0.0, 0.08)], (at[0], at[1], z0 + 3.25), 12)
        b.add(v, f, 2)
        bear = Y.zone_bearings(ctx.roads, at)
        for i, zone in enumerate(sorted(bear)):
            ang, dist = bear[zone]
            d = np.array([math.cos(ang), math.sin(ang), 0.0])
            n = np.array([-d[1], d[0], 0.0])
            zc = z0 + 3.05 - 0.25 * i
            L, h, t = 1.75, 0.21, 0.035
            outline = [(0.07, -h / 2), (L - 0.16, -h / 2), (L, 0.0), (L - 0.16, h / 2), (0.07, h / 2)]
            base = np.array([at[0], at[1], zc])
            ring = [base + d * u + np.array([0, 0, w]) for u, w in outline]
            verts = [p - n * t / 2 for p in ring] + [p + n * t / 2 for p in ring]
            faces = [[0, 1, 2, 3, 4], [9, 8, 7, 6, 5]] + [[k, k + 5, (k + 1) % 5 + 5, (k + 1) % 5] for k in range(5)]
            b.add(verts, faces, 0)
            label = f"{zone}  {Y.ZONE_NAMES[zone]}"
            for side in (-1, 1):
                o = base + d * (L / 2 - 0.05) + n * side * (t / 2 + 0.003)
                v, f = kit.place_text(label, 0.11, o, -side * d, (0, 0, 1))
                b.add(v, f, 1)
        features.append(_solid_cyl("signpost", (at[0], at[1], z0), 0.06, 3.3))
    b.object("Zone_Yard_Fingerposts", coll, [ctx.mats["yk_green"], ctx.mats["yk_sign_white"], ctx.mats["yk_steel"]],
             uv="box")
    # The yard's own name board outside the north gate, facing cars arriving from the hill.
    gb = kit.Buf()
    sx, sy = -9.0, -38.6
    g = ctx.ground.grid
    zg = float(g.sample(g.height, sx, sy))
    for dx in (-1.1, 1.1):
        v, f = kit.box((sx + dx, sy, zg - 0.4), (0.08, 0.08, 2.9))
        gb.add(v, f, 2)
    v, f = kit.box((sx, sy - 0.05, zg + 1.3), (2.6, 0.04, 1.2))
    gb.add(v, f, 0)
    for txt, dz, size in (("WORKSHOP YARD", 0.2, 0.3), ("ZONE 1   START", -0.25, 0.22)):
        v, f = kit.place_text(txt, size, (sx, sy - 0.02, zg + 1.9 + dz), (-1, 0, 0), (0, 0, 1))
        gb.add(v, f, 1)
    gb.object("Zone_Yard_Gate_Board", coll, [ctx.mats["yk_green"], ctx.mats["yk_sign_white"], ctx.mats["yk_steel"]],
              uv="box")
    features.append({"kind": "solid", "zone": Y.ZONE, "name": "gate_board", "shape": "box",
                     "centre": _r3((sx, sy, zg + 1.0)), "size": [2.4, 0.1, 2.0], "yaw": 0.0})
    return features


def tyres(ctx, coll):
    rng = np.random.default_rng(RNG_SEED + 1)
    T = Y.TYRE
    ro, ri, w = T["r_out"], T["r_in"], T["width"]
    prof = [(ri + 0.01, 0.0), (ro - 0.03, 0.0), (ro, 0.035), (ro, w - 0.035), (ro - 0.03, w), (ri + 0.01, w),
            (ri, w - 0.04), (ri, 0.04), (ri + 0.01, 0.0)]
    b = kit.Buf()
    features = []
    for p in Y.TYRE_STACKS:
        z0 = _z(*p) + Y.SLAB
        for k in range(T["per_stack"]):
            j = rng.normal(0, 0.025, 2)
            v, f = kit.lathe(prof, (p[0] + j[0], p[1] + j[1], z0 + k * w), 20, close=False)
            b.add(v, f, 0)
        features.append(_solid_cyl("tyre_stack", (p[0], p[1], z0), ro + 0.02, w * T["per_stack"]))
    b.object("Zone_Yard_Tyres", coll, [ctx.mats["yk_rubber"]], smooth=True)
    return features


def build(ctx):
    kit.library(ctx)
    coll = ctx.coll("Yard")
    circle, how = Y.turning_circle()
    slabs(ctx, coll)
    paint(ctx, coll, circle)
    features = []
    ax0, ax1, ay0, ay1 = Y.APRON
    features.append({"kind": "slab", "zone": Y.ZONE, "name": "ramp_apron", "surface": "concrete",
                     "outline": [[ax0, ay0], [ax1, ay0], [ax1, ay1], [ax0, ay1]],
                     "plane": {"z_middle": round(Y.PAD["z"] + Y.PAD_LIFT, 4), "middle_y": Y.CY, "fall": Y.FALL,
                               "formula": "z = z_middle - fall * |y - middle_y| (the yard pad's own plane)"},
                     "note": "same plane as the yard pad; ground under it is 0.25 m lower"})
    features += ramp(ctx, coll)
    features += workshop(ctx, coll)
    features += fence(ctx, coll)
    features += fingerposts(ctx, coll)
    features += tyres(ctx, coll)
    features.append({"kind": "marking", "zone": Y.ZONE, "name": "turning_circle", "centre": list(Y.TURN_CENTRE),
                     "diameter": round(circle, 3), "line_width": 0.1, "source": f"turningCircle() at full lock ({how})"})
    features.append({"kind": "start", "zone": Y.ZONE, "name": "car_start", "position": _r3((*Y.START, _z(*Y.START))),
                     "heading_deg": 0.0, "clear_radius": Y.START_CLEAR})
    return features
