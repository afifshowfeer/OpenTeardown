"""Zone 2's meshes and physics features, from the plan in skid_pad.py. Uses bpy; called from skid_pad.build()."""

import importlib
import math

import numpy as np

from .. import scene
from . import skid_pad as P
from . import yard_kit as kit

importlib.reload(kit)

RNG_SEED = 52
PAINT = 0.004


def _r3(p):
    return [round(float(v), 3) for v in p]


def _ground(ctx, x, y):
    g = ctx.ground.grid
    return float(g.sample(g.height, x, y))


def _ring(buf, r_in, r_out, z, a0=0.0, a1=2 * math.pi, n=256, mat=0):
    a = np.linspace(a0, a1, n + 1)
    for k in range(n):
        q = [[P.C[0] + rr * math.cos(t), P.C[1] + rr * math.sin(t), z] for rr, t in
             ((r_in, a[k]), (r_out, a[k]), (r_out, a[k + 1]), (r_in, a[k + 1]))]
        buf.add(q, [[0, 1, 2, 3]], mat)


# ---------------------------------------------------------------- cones

def cone_parts(buf, c, yaw=0.0):
    """A traffic cone standing on c: black square base, orange body with a white reflective band."""
    k = P.CONE
    v, f = kit.box(c, (k["base"], k["base"], 0.03), yaw)
    buf.add(v, f, 2)
    h, rb, rt = k["height"], k["radius_bottom"], k["radius_top"]
    r_at = lambda z: rb + (rt - rb) * (z - 0.03) / (h - 0.03)
    for z0, z1, m in ((0.03, 0.36, 0), (0.36, 0.50, 1), (0.50, h, 0)):
        v, f = kit.lathe([(r_at(z0), z0), (r_at(z1), z1)], c, 16, close=(z1 == h))
        buf.add(v, f, m)


def cone_feature(c, group):
    k = P.CONE
    return {"kind": "cone", "zone": P.ZONE, "group": group, "position": _r3(c), "height": k["height"],
            "base": k["base"], "radius_bottom": k["radius_bottom"], "radius_top": k["radius_top"], "mass": k["mass"],
            "movable": True, "note": "light: the car may knock it over or push it along"}


# ---------------------------------------------------------------- the pad

def pad(ctx, coll):
    m = ctx.mats
    zs = P.Z + P.PAD_LIFT + PAINT
    white, dark = kit.Buf(), kit.Buf()
    _ring(white, P.CIRCLE_R - P.CIRCLE_LINE / 2, P.CIRCLE_R + P.CIRCLE_LINE / 2, zs, n=320)
    # A thin edge line round the pad, a centre spot and the circle's size.
    _ring(white, P.R - 0.6, P.R - 0.48, zs, n=320)
    _ring(white, 0.0, 0.25, zs, n=24)
    v, f = kit.place_text("80 m", 2.2, (P.C[0], P.C[1] - 6.0, zs), (1, 0, 0), (0, 1, 0))
    white.add(v, f)
    v, f = kit.place_text("SKID PAD", 1.6, (P.C[0], P.C[1] + 6.0, zs), (1, 0, 0), (0, 1, 0))
    white.add(v, f)
    # The timing line across the circle: a chequered band, two rows of 0.3 m squares.
    a = P.TIMING_ANGLE
    u = np.array([math.cos(a), math.sin(a)])
    n = np.array([-u[1], u[0]])
    for i, rr in enumerate(np.arange(P.CIRCLE_R - 4.0, P.CIRCLE_R + 4.0, 0.3)):
        for j in (0, 1):
            if (i + j) % 2:
                continue
            p = P.C + u * rr + n * (j * 0.3 - 0.3)
            q = [p, p + u * 0.3, p + u * 0.3 + n * 0.3, p + n * 0.3]
            white.add([[*x, zs + 0.0005] for x in q], [[0, 1, 2, 3]])
    white.object("Zone_SkidPad_Paint", coll, [m["yk_paint_white"]])

    # Tyre marks: dark arcs left by cars circling at the limit, in pairs a track apart.
    rng = np.random.default_rng(RNG_SEED)
    for k in range(7):
        r0 = P.CIRCLE_R + rng.uniform(-1.6, 1.4)
        a0 = rng.uniform(0, 2 * math.pi)
        a1 = a0 + rng.uniform(0.5, 1.4)
        drift = rng.uniform(-0.6, 0.6)
        for side in (-0.765, 0.765):
            aa = np.linspace(a0, a1, 60)
            rr = r0 + side + drift * np.sin(np.linspace(0, math.pi, 60))
            w = 0.15 * np.sin(np.linspace(0.05, math.pi - 0.05, 60)) ** 0.5
            for i in range(59):
                q = [[P.C[0] + (rr[i + di] + sgn * w[i + di] / 2) * math.cos(aa[i + di]),
                      P.C[1] + (rr[i + di] + sgn * w[i + di] / 2) * math.sin(aa[i + di]), zs - 0.001]
                     for sgn, di in ((-1, 0), (1, 0), (1, 1), (-1, 1))]
                dark.add(q, [[0, 1, 2, 3]])
    dark.object("Zone_SkidPad_TyreMarks", coll, [m["yk_tyre_mark"]])

    features = [{"kind": "marking", "zone": P.ZONE, "name": "skid_pad_circle", "centre": _r3(P.C),
                 "radius": P.CIRCLE_R, "line_width": P.CIRCLE_LINE}]
    cones = kit.Buf()
    for c in P.circle_cones():
        cone_parts(cones, (c[0], c[1], P.Z + P.PAD_LIFT))
        features.append(cone_feature((c[0], c[1], P.Z + P.PAD_LIFT), "circle"))
    # Photocell stands at each end of the circle's timing line.
    for rr in (P.CIRCLE_R - 4.4, P.CIRCLE_R + 4.4):
        p = P.C + u * rr
        zc = P.Z + P.PAD_LIFT
        v, f = kit.lathe([(0.22, 0.0), (0.04, 0.05), (0.025, 0.05), (0.025, 0.9)], (p[0], p[1], zc), 10)
        cones.add(v, f, 3)
        v, f = kit.box((p[0], p[1], zc + 0.9), (0.12, 0.12, 0.16), a)
        cones.add(v, f, 4)
        features.append({"kind": "prop", "zone": P.ZONE, "name": "photocell_stand", "position": _r3((*p, zc)),
                         "radius": 0.22, "height": 1.06, "mass": 4.0, "movable": True})
    features.append({"kind": "timing_gate", "zone": P.ZONE, "name": "skid_pad_line",
                     "a": _r3((*(P.C + u * (P.CIRCLE_R - 4.0)), zs)), "b": _r3((*(P.C + u * (P.CIRCLE_R + 4.0)), zs)),
                     "note": "a lap of the circle starts and ends here"})
    return cones, features


# ---------------------------------------------------------------- run-off

def runoff(ctx, coll):
    """The gravel ring, draped on the levelled ground, broken where the roads cross it."""
    g = ctx.ground
    r = np.arange(P.RUNOFF[0] + 0.05, P.RUNOFF[1] + 0.01, 0.5)
    a = np.linspace(0, 2 * math.pi, 400, endpoint=False)
    rr, aa = np.meshgrid(r, a, indexing="ij")
    x = P.C[0] + rr * np.cos(aa)
    y = P.C[1] + rr * np.sin(aa)
    z = g.grid.sample(g.grid.height, x, y) + 0.03
    z[-1] -= 0.08  # the outer edge tucks into the grass
    nr, na = rr.shape
    verts = np.column_stack([x.ravel(), y.ravel(), z.ravel()])
    i, j = np.meshgrid(np.arange(nr - 1), np.arange(na), indexing="ij")
    a0 = (i * na + j).ravel()
    a1 = (i * na + (j + 1) % na).ravel()
    faces = np.column_stack([a0, a1, a1 + na, a0 + na])
    cx, cy = verts[faces].mean(axis=1)[:, 0], verts[faces].mean(axis=1)[:, 1]
    off = g.grid.sample(g.road_dist - g.road_edge, cx, cy)
    near_road = g.grid.sample((g.road_index >= 0).astype(float), cx, cy) > 0.01
    keep = ~(near_road & (off < 0.3))
    faces = faces[keep]
    me = scene.make_mesh("skid_pad_runoff", verts, faces, scene.loop_values(verts[:, :2], faces))
    scene.add_object("Zone_SkidPad_Runoff", me, coll, [ctx.mats["gravel"]])
    return [{"kind": "surface_area", "zone": P.ZONE, "name": "skid_pad_runoff", "surface": "gravel",
             "shape": "annulus", "centre": _r3(P.C), "r_inner": P.RUNOFF[0], "r_outer": P.RUNOFF[1],
             "except": "road carriageways and shoulders crossing it (roads.json)",
             "note": "height is the exported ground grid (levelled here); this only sets the surface"}]


# ---------------------------------------------------------------- the slalom

def slalom(ctx, coll, cones):
    road = ctx.by_name[P.SLALOM_ROAD]
    s_cones, gates = P.slalom_plan(road)
    features = []
    for s in s_cones:
        c, _ = P.on_road(road, s)
        cone_parts(cones, (c[0], c[1], c[2] + 0.004))
        features.append(cone_feature((c[0], c[1], c[2] + 0.004), "slalom"))
    half = road.kind["width"] / 2
    post_o = half + road.kind["shoulder"] + 0.8
    g = kit.Buf()
    paint = kit.Buf()
    # words: (seen heading away from the pad, seen heading towards it); a run starts at either end.
    for name, s, words in (("slalom_pad_end", gates[0], ("START", "FINISH")),
                           ("slalom_yard_end", gates[1], ("FINISH", "START"))):
        centre, left = P.on_road(road, s)
        t = np.array([left[1], -left[0]])  # forward along the road (from the pad towards the yard)
        tops = []
        for side in (-1, 1):
            p = centre[:2] + left * side * post_o
            zg = _ground(ctx, *p)
            v, f = kit.box((*p, zg - 0.4), (0.25, 0.25, centre[2] + 5.3 - zg + 0.4), math.atan2(t[1], t[0]))
            g.add(v, f, 0)
            # Photocell and reflector at bumper height on the posts' inner faces.
            q = centre[:2] + left * side * (post_o - 0.2)
            v, f = kit.box((*q, centre[2] + 0.45), (0.14, 0.14, 0.2), math.atan2(t[1], t[0]))
            g.add(v, f, 3)
            tops.append((*p, centre[2] + 5.0))
            features.append({"kind": "solid", "zone": P.ZONE, "name": "timing_gantry_post", "shape": "box",
                             "centre": _r3((*p, (zg + centre[2] + 5.3) / 2)), "size": [0.25, 0.25,
                             round(centre[2] + 5.3 - zg, 3)], "yaw": round(math.atan2(t[1], t[0]), 4)})
        v, f = kit.beam(tops[0], tops[1], 0.3, 0.5)
        g.add(v, f, 0)
        # The banner below the beam, its words facing each way.
        v, f = kit.beam((*centre[:2] + left * -3.2, centre[2] + 4.45), (*centre[:2] + left * 3.2, centre[2] + 4.45),
                        0.06, 0.6)
        g.add(v, f, 1)
        for sign, word in ((-1, words[0]), (1, words[1])):
            # The +t face is read by a driver heading towards the pad, whose right is +left.
            o = np.array([*centre[:2] + t * sign * 0.035, centre[2] + 4.45])
            right = np.array([*(left * sign), 0.0])
            v, f = kit.place_text(word, 0.42, o, right, (0, 0, 1))
            g.add(v, f, 2)
        # Chequered line across the road under the gate.
        for k, o in enumerate(np.arange(-half, half - 0.01, 0.325)):
            for row in (0, 1):
                if (k + row) % 2:
                    continue
                pts = []
                for oo, ss in ((o, s + (row - 1) * 0.325), (o + 0.325, s + (row - 1) * 0.325),
                               (o + 0.325, s + row * 0.325), (o, s + row * 0.325)):
                    pp, _ = P.on_road(road, ss, oo)
                    pts.append([pp[0], pp[1], pp[2] + PAINT])
                paint.add(pts, [[0, 1, 2, 3]])
        a, _ = P.on_road(road, s, -half)
        b, _ = P.on_road(road, s, half)
        features.append({"kind": "timing_gate", "zone": P.ZONE, "name": name, "road": road.name, "s": round(float(s), 2),
                         "a": _r3(a), "b": _r3(b)})
    m = ctx.mats
    g.object("Zone_SkidPad_TimingGates", coll, [m["yk_dark_steel"], m["yk_sign_white"], m["yk_paint_black"],
                                                m["yk_orange"]], uv="box")
    paint.object("Zone_SkidPad_SlalomLines", coll, [m["yk_paint_white"]])
    return features


def info_board(ctx, coll):
    """The zone's name board beside the pad, facing the slalom road's arrival."""
    b = kit.Buf()
    ang = math.radians(150)
    p = P.C + (P.RUNOFF[1] + 3.0) * np.array([math.cos(ang), math.sin(ang)])
    zg = _ground(ctx, *p)
    face = P.C - p
    face /= np.linalg.norm(face)
    right = np.array([face[1], -face[0]])  # a reader facing the board (looking along -face) has this on the right
    right = -right
    for side in (-1.2, 1.2):
        q = p + right * side
        v, f = kit.box((*q, zg - 0.4), (0.09, 0.09, 3.0))
        b.add(v, f, 2)
    v, f = kit.box((*p, zg + 1.2), (2.8, 0.05, 1.4), math.atan2(right[1], right[0]))
    b.add(v, f, 0)
    for txt, dz, size in (("SKID PAD  &  SLALOM", 0.3, 0.26), ("ZONE 2   80 m CIRCLE   CONES 18 m", -0.2, 0.15)):
        o = np.array([*(p + face * 0.03), zg + 1.9 + dz])
        v, f = kit.place_text(txt, size, o, (*right, 0.0), (0, 0, 1))
        b.add(v, f, 1)
    b.object("Zone_SkidPad_Board", coll, [ctx.mats["yk_blue"], ctx.mats["yk_sign_white"], ctx.mats["yk_steel"]], uv="box")
    return [{"kind": "solid", "zone": P.ZONE, "name": "info_board", "shape": "box", "centre": _r3((*p, zg + 1.0)),
             "size": [2.6, 0.1, 2.0], "yaw": round(math.atan2(right[1], right[0]), 4)}]


def build(ctx):
    kit.library(ctx)
    coll = ctx.coll("SkidPad")
    cones, features = pad(ctx, coll)
    features += slalom(ctx, coll, cones)
    cones.object("Zone_SkidPad_Cones", coll, [ctx.mats["yk_orange"], ctx.mats["yk_sign_white"], ctx.mats["yk_rubber"],
                                              ctx.mats["yk_dark_steel"], ctx.mats["yk_paint_black"]], smooth=False)
    features += runoff(ctx, coll)
    features += info_board(ctx, coll)
    return features
