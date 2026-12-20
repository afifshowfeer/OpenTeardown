"""Zone 8, the forest trail (world step 4g, docs/TEST_DRIVE.md sections 3.2 and 3.4).

The 1.2 km gravel track from the switchbacks to the yard gets what a front-wheel-drive hatchback is meant to
struggle with:
- a washboard section, `0.018 · sin(2π s / 0.7)` faded in and out over 5 m (the damper working fast);
- long-wave dips and crests, raised-cosine bumps 20 m long, ± 0.4 m (body pitch and heave);
- ruts where wheels have worn the gravel, puddles standing in them, and mud patches (surface "mud", grip 0.35).

Every one is a feature with parameters (returned by build), and the meshes are made from those same parameters:
where a feature is, the trail's step-3 mesh (1 m rows) is cut out and replaced by a finer one that carries the
feature's exact shape. Dips and crests move the trail's surface itself; roads.json does not know that, so the
physics must add the "dip"/"crest" features to the road height (see the report in this step's notes), and
shape_ground moves the ground under and beside them so it stays the usual 0.25 m under the surface.

Trees (step 5) must stay out of the trail's clearance: see `tree_clear`.
"""

import importlib
import math

import numpy as np

from .. import roads, roughness, ruts as rut_shape, terrain
from . import town_kit

importlib.reload(town_kit)
importlib.reload(rut_shape)
importlib.reload(roughness)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)
from .town_kit import Buf, frame_at, surface_z, nearest_s  # noqa: E402

NAME = "forest"
ZONE = 8
ROAD = "forest_trail"
SKIRT = 0.35

# Design figures (docs/TEST_DRIVE.md 3.4).
WASH = {"s_start": 420.0, "s_end": 500.0, "amplitude": 0.018, "wavelength": 0.7, "fade": 5.0}
WAVE_LENGTH = 20.0
# (centre s, height): crest, dip, crest, dip, crest on the straight, gently falling run below the hairpin bend.
WAVES = [(850.0, 0.4), (880.0, -0.4), (910.0, 0.4), (940.0, -0.4), (970.0, 0.4)]
# Rebuilt stretches of the trail: (name, s from, s to, row spacing along, columns across the carriageway).
SECTIONS = [("upper", 100.0, 190.0, 0.25, 36), ("washboard", 420.0, 500.0, 0.0875, 9), ("mid", 555.0, 605.0, 0.5, 18),
            ("bend", 686.0, 722.0, 0.25, 36), ("lower", 1100.0, 1170.0, 0.25, 36)]
# Gravel you can feel (wb/roughness.py) between them, clear of the junctions, the gates, every feature above and the
# run-up to the washboard, where the car must arrive settled. Rows 0.5 m apart, so the mesh shows it within 1 cm.
ROUGH = [(34.0, 100.0), (190.0, 372.0), (510.0, 555.0), (605.0, 686.0), (722.0, 838.0), (982.0, 1100.0), (1170.0, 1193.0)]
ROUGH_FADE = 8.0
SECTIONS += [(f"rough {k + 1}", a, b, 0.5, 9) for k, (a, b) in enumerate(ROUGH)]
TRACK = 1.53  # the car's track: ruts are worn where its wheels run
# Ruts (wb/ruts.py): one under each wheel; the two of a pair neither start nor end together.
RUTS = [rut_shape.rut(s0 + (0.0 if side < 0 else 2.5), s1 - (3.5 if side < 0 else 0.0), side * TRACK / 2, w, d, fade, lip, 0.06,
                      1.7 * k + 0.9 * side) for k, (s0, s1, w, d, fade, lip) in
        enumerate(((101.0, 189.0, 0.60, 0.05, 9.0, 0.014), (687.0, 721.0, 0.62, 0.06, 7.0, 0.016),
                   (1101.0, 1169.0, 0.64, 0.07, 9.0, 0.018))) for side in (-1, 1)]
# Mud: (s, offset, half length along, half width across). Ragged outlines from a fixed seed.
MUD = [(150.0, 0.3, 4.5, 2.3), (580.0, 0.0, 6.0, 2.8), (704.0, 0.2, 7.0, 2.6), (1120.0, -0.3, 5.0, 2.4),
       (1150.0, 0.5, 3.5, 2.0)]
# Puddles: (s, offset, half length, half width, depth of the hollow): two in a rut, two across the track.
PUDDLES = [(125.0, -TRACK / 2, 1.1, 0.5, 0.07), (170.0, 0.2, 1.3, 1.7, 0.11), (1125.0, TRACK / 2, 1.2, 0.5, 0.07),
           (1158.0, -0.2, 1.5, 1.8, 0.11)]
# Step 5: tree trunks at least this far beyond the trail's shoulder edge, nothing lower than CANOPY over it, and
# the inside of bends tighter than SIGHT_RADIUS kept open for SIGHT_DEPTH metres so the way ahead can be seen.
TRUNK_CLEAR, CANOPY, SIGHT_RADIUS, SIGHT_DEPTH = 2.0, 4.5, 80.0, 12.0


# ---------------------------------------------------------------- the shapes (numpy only)

def _cos_bump(t):
    """1 at t = 0 falling to 0 at |t| = 1 (raised cosine)."""
    t = np.clip(np.abs(t), 0, 1)
    return 0.5 + 0.5 * np.cos(np.pi * t)


def waves(s):
    s = np.asarray(s, float)
    out = np.zeros_like(s)
    for c, h in WAVES:
        out += h * _cos_bump((s - c) / (WAVE_LENGTH / 2))
    return out


def _fade(s, s0, s1, length):
    """0 outside [s0, s1], rising to 1 over `length` at each end (cosine)."""
    a = np.clip((s - s0) / length, 0, 1)
    b = np.clip((s1 - s) / length, 0, 1)
    return (0.5 - 0.5 * np.cos(np.pi * a)) * (0.5 - 0.5 * np.cos(np.pi * b))


def washboard(s):
    s = np.asarray(s, float)
    w = WASH
    return w["amplitude"] * np.sin(2 * np.pi * (s - w["s_start"]) / w["wavelength"]) * _fade(s, w["s_start"], w["s_end"], w["fade"])


def ruts(s, o):
    return rut_shape.total(RUTS, s, o)


def line(s):
    """The middle of the two lines the wheels take, metres left of the trail's: they wander, but for where the ruts are."""
    s = np.asarray(s, float)
    free = np.ones_like(s)
    for r in RUTS:
        free = np.minimum(free, np.clip(np.maximum(r["s0"] - s, s - r["s1"]) / 12.0, 0, 1))
    free = free * free * (3 - 2 * free)
    return free * (0.26 * np.sin(2 * np.pi * s / 47.0 + 0.6) + 0.13 * np.sin(2 * np.pi * s / 21.0 + 2.0))


def wetness(road, s, o):
    """0..1: how far inside a mud patch or a puddle, about."""
    out = np.zeros(np.shape(s))
    for c, oc, a, b, *_ in MUD + PUDDLES:
        out = np.maximum(out, np.clip((1.25 - np.hypot((s - c) / a, (o - oc) / b)) / 0.3, 0, 1))
    return out


def detail(road, p, s, o, x, y, z):
    """What the game's shader needs to know at points of the trail (bake_ground.py _DETAIL): metres under standing water, how
    worn or hollow, metres outside the mud (less than nothing in it), the middle of the wheels' lines."""
    out = np.column_stack([np.full(np.size(s), -0.1), np.zeros(np.size(s)), np.full(np.size(s), 0.6), line(np.ravel(s))])
    s, o, x, y, z = (np.ravel(v) for v in (s, o, x, y, z))
    out[:, 1] = 0.85 * rut_shape.worn(RUTS, s, o)
    w = WASH
    ripple = _fade(s, w["s_start"], w["s_end"], w["fade"])
    out[:, 1] = np.maximum(out[:, 1], 0.9 * ripple * (0.5 - 0.5 * np.sin(2 * np.pi * (s - w["s_start"]) / w["wavelength"])))
    # The deepest of the ruts hold water where they cross mud.
    wet = wetness(road, s, o)
    depth = -np.minimum(ruts(s, o), 0)
    out[:, 0] = np.where(wet > 0, depth - 0.034 - 0.05 * (1 - wet), out[:, 0])
    for q in p["puddles"]:
        rho = _rho(x, y, q["centre"], q["yaw"], q["radii"])
        near = rho < 1.5
        out[near, 0] = np.maximum(out[near, 0], water_level(road, q) - z[near] - 0.05 * np.clip(rho[near] - 1, 0, 1))
        out[near, 1] = np.maximum(out[near, 1], _cos_bump(rho[near]))
        out[:, 2] = np.minimum(out[:, 2], (rho - 1.05) * min(q["radii"]))
    for m in p["mud"]:
        out[:, 2] = np.minimum(out[:, 2], _outside(m["outline"], x, y))
    out[:, 0] = np.clip(out[:, 0], -0.1, 0.1)
    out[:, 2] = np.clip(out[:, 2], -0.6, 0.6)
    return out


_rough = {}


def rough(road):
    """The gravel's roughness (wb/roughness.py), the same every time."""
    key = round(road.length, 3)
    if key not in _rough:
        _rough[key] = roughness.make("C", 8008, road.length, float(road.width_at().max()) / 2, ROUGH, ROUGH_FADE)
    return _rough[key]


def _ellipse(road, s, offset, a, b):
    xy, z, t, left, half = frame_at(road, s)
    c = xy[0] + left[0] * offset
    return c, math.atan2(t[0][1], t[0][0])


def puddle_shapes(road):
    out = []
    for s, o, a, b, depth in PUDDLES:
        c, yaw = _ellipse(road, s, o, a, b)
        out.append({"s": s, "offset": o, "centre": c, "yaw": yaw, "radii": (a, b), "depth": depth})
    return out


def _rho(x, y, c, yaw, radii):
    dx, dy = np.asarray(x) - c[0], np.asarray(y) - c[1]
    ca, sa = math.cos(yaw), math.sin(yaw)
    u = dx * ca + dy * sa
    v = -dx * sa + dy * ca
    return np.hypot(u / radii[0], v / radii[1])


def puddles(road, x, y, shapes=None):
    out = np.zeros(np.shape(x))
    for p in shapes or puddle_shapes(road):
        out -= p["depth"] * _cos_bump(_rho(x, y, p["centre"], p["yaw"], p["radii"]))
    return out


def mud_shapes(road):
    rng = np.random.default_rng(808)
    out = []
    for s, o, a, b in MUD:
        c, yaw = _ellipse(road, s, o, a, b)
        th = np.linspace(0, 2 * np.pi, 28, endpoint=False)
        ph = rng.uniform(0, 2 * np.pi, 3)
        r = 1 + 0.16 * np.sin(3 * th + ph[0]) + 0.09 * np.sin(5 * th + ph[1]) + 0.05 * np.sin(8 * th + ph[2])
        u, v = a * r * np.cos(th), b * r * np.sin(th)
        ca, sa = math.cos(yaw), math.sin(yaw)
        outline = np.column_stack([c[0] + u * ca - v * sa, c[1] + u * sa + v * ca])
        out.append({"s": s, "offset": o, "centre": c, "yaw": yaw, "radii": (a, b), "outline": outline})
    return out


def _inside(poly, x, y):
    """Even-odd point in polygon, vectorised over points."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    inside = np.zeros(x.shape, bool)
    px, py = poly[:, 0], poly[:, 1]
    qx, qy = np.roll(px, 1), np.roll(py, 1)
    for x0, y0, x1, y1 in zip(px, py, qx, qy):
        cond = (y0 > y) != (y1 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            xi = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
        inside ^= cond & (x < xi)
    return inside


def _outside(poly, x, y):
    """Metres from points to an outline: less than nothing inside it."""
    q = np.column_stack([x, y])
    a = np.asarray(poly, float)[:, :2]
    ab = np.roll(a, -1, axis=0) - a
    t = np.clip(((q[:, None] - a) * ab).sum(-1) / np.maximum((ab ** 2).sum(-1), 1e-9), 0, 1)
    d = np.sqrt(((q[:, None] - a - t[..., None] * ab) ** 2).sum(-1)).min(1)
    return np.where(_inside(a, q[:, 0], q[:, 1]), -d, d)


def height(road, s, o, x, y, pshapes=None):
    """The trail's surface with every feature on it, at arc length s and lateral offset o (world x, y)."""
    _, _, _, _, half = frame_at(road, np.ravel(s))
    half = half.reshape(np.shape(s))
    # Full on the carriageway, fading to nothing across the shoulder so the trail still meets the ground cleanly.
    sh = road.kind["shoulder"]
    on = np.clip((half + sh - np.abs(o)) / sh, 0.0, 1.0)
    base = surface_z(road, np.ravel(s), np.ravel(o)).reshape(np.shape(s))
    return (base + waves(s) + washboard(s) * on + ruts(s, o) + puddles(road, x, y, pshapes)
            + roughness.drawn(rough(road), s, o, half, sh))


def water_level(road, p):
    """Water fills a puddle's hollow up to the lowest point of its rim."""
    th = np.linspace(0, 2 * np.pi, 64, endpoint=False)
    a, b = p["radii"]
    ca, sa = math.cos(p["yaw"]), math.sin(p["yaw"])
    x = p["centre"][0] + a * np.cos(th) * ca - b * np.sin(th) * sa
    y = p["centre"][1] + a * np.cos(th) * sa + b * np.sin(th) * ca
    s, o = nearest_s(road, x, y)
    return float(height(road, s, o, x, y).min()) - 0.005


def _section_grid(road, s0, s1, ds, n_across):
    """Rows of a rebuilt stretch: s from s0 to s1 (snapped to the trail's own rows) and the offsets across,
    including the trail mesh's own columns so the cut edges meet."""
    i0 = int(np.argmin(np.abs(road.s - s0)))
    i1 = int(np.argmin(np.abs(road.s - s1)))
    a, b = float(road.s[i0]), float(road.s[i1])
    s = np.linspace(a, b, int(round((b - a) / ds)) + 1)
    return i0, i1, s, np.linspace(-1, 1, n_across + 1)


def plan(ctx):
    road = ctx.by_name[ROAD]
    return {"road": road, "puddles": puddle_shapes(road), "mud": mud_shapes(road)}


def features(ctx, p=None):
    p = p or plan(ctx)
    road = p["road"]
    out = []

    def line(s):
        xy, z, _, _, _ = frame_at(road, s)
        return np.round(np.column_stack([xy, z + waves(s)]), 3).tolist()

    w = WASH
    out.append({"kind": "washboard", "zone": ZONE, "road": ROAD, "s_start": w["s_start"], "s_end": w["s_end"],
                "amplitude": w["amplitude"], "wavelength": w["wavelength"], "fade": w["fade"], "fade_shape": "cosine",
                "across": "full on the carriageway (|o| <= half width), falling linearly to 0 across the shoulder",
                "formula": "dz(s) = amplitude * sin(2*pi*(s - s_start)/wavelength) * f(s), f rising 0->1 as "
                           "(1-cos(pi*t))/2 over `fade` metres at each end; times g(o) = clip((half + shoulder - |o|)"
                           "/shoulder, 0, 1) across; s = arc length along roads.json points",
                "centreline": line(np.arange(w["s_start"], w["s_end"] + 0.5, 1.0))})
    for c, h in WAVES:
        xy, z, _, _, _ = frame_at(road, c)
        out.append({"kind": "crest" if h > 0 else "dip", "zone": ZONE, "road": ROAD, "s_centre": c,
                    "s_start": c - WAVE_LENGTH / 2, "s_end": c + WAVE_LENGTH / 2, "length": WAVE_LENGTH, "dz": h,
                    "profile": "raised_cosine", "across": "whole road width, shoulders and skirt",
                    "formula": "dz(s) = dz * (1 + cos(2*pi*(s - s_centre)/length))/2 for |s - s_centre| <= length/2; "
                               "add to the road's height from roads.json",
                    "centre": np.round([*xy[0], z[0] + h], 3).tolist()})
    for r in RUTS:
        ss = np.arange(r["s0"], r["s1"] + 0.5, 1.0)
        xy, _, _, left, _ = frame_at(road, ss)
        oc = rut_shape.middle(r, ss)
        out.append(rut_shape.feature(r, ROAD, ZONE, np.column_stack([xy + left * oc[:, None], surface_z(road, ss, oc)])))
    for m in p["mud"]:
        out.append({"kind": "mud", "zone": ZONE, "road": ROAD, "surface": "mud", "s": m["s"],
                    "centre": np.round(m["centre"], 3).tolist(), "yaw": round(m["yaw"], 4),
                    "radii": list(m["radii"]), "outline": np.round(m["outline"], 3).tolist(),
                    "note": "surface override inside the outline (grip 0.35, rolling 0.08); no height change"})
    for q in p["puddles"]:
        out.append({"kind": "puddle", "zone": ZONE, "road": ROAD, "s": q["s"],
                    "centre": np.round(q["centre"], 3).tolist(), "yaw": round(q["yaw"], 4), "radii": list(q["radii"]),
                    "depth": q["depth"], "profile": "raised_cosine",
                    "formula": "dz = -depth * (1 + cos(pi*rho))/2, rho = elliptic distance from centre (1 at the rim)",
                    "water_level": round(water_level(road, q), 4), "floor_surface": "mud"})
    out.append(roughness.feature(rough(road), ROAD, ZONE))
    return out


def tree_clear(ctx, x, y):
    """Step 5's mask: True where a tree may stand without blocking the trail or the view round its bends."""
    road = ctx.by_name[ROAD]
    s, o = nearest_s(road, x, y)
    _, _, _, _, half = frame_at(road, np.clip(s, 0, road.length))
    ok = np.abs(o) >= half + road.kind["shoulder"] + TRUNK_CLEAR
    from .. import geom
    r = geom.curvature_radius(road.xy)
    t = road.tangents()
    turn = np.sign(np.cross(np.roll(t, 1, 0), np.roll(t, -1, 0)))  # +1 turning left
    i = np.clip(np.round(np.interp(s, road.s, np.arange(len(road.s)))).astype(int), 0, len(road.s) - 1)
    tight = r[i] < SIGHT_RADIUS
    inside = np.sign(o) == turn[i]
    ok &= ~(tight & inside & (np.abs(o) < half + SIGHT_DEPTH))
    return ok


# ---------------------------------------------------------------- the ground under the dips and crests

def shape_ground(ctx):
    """Dips and crests move the trail's surface: move the ground under it with them, fading out over 10 m beside."""
    road = ctx.by_name[ROAD]
    k = next(i for i, r in enumerate(ctx.roads) if r.name == ROAD)
    g = ctx.ground.grid
    lo = min(c for c, _ in WAVES) - WAVE_LENGTH / 2 - 15
    hi = max(c for c, _ in WAVES) + WAVE_LENGTH / 2 + 15
    sel = (road.s >= lo) & (road.s <= hi)
    pts = road.xy[sel]
    x0, y0 = pts.min(axis=0) - 25
    x1, y1 = pts.max(axis=0) + 25
    r0, c0 = (int(math.floor(v)) for v in g.index(x0, y0))
    r1, c1 = (int(math.ceil(v)) for v in g.index(x1, y1))
    win = (slice(max(r0, 0), r1 + 1), slice(max(c0, 0), c1 + 1))
    gx, gy = g.x[win], g.y[win]
    s, o = nearest_s(road, gx.ravel(), gy.ravel(), rows=(road.s >= lo - 40) & (road.s <= hi + 40))
    s, o = s.reshape(gx.shape), o.reshape(gx.shape)
    _, _, _, _, half = frame_at(road, np.clip(s.ravel(), 0, road.length))
    off = np.abs(o) - half.reshape(gx.shape) - road.kind["shoulder"]
    w = 1 - terrain.smoothstep(off / 10.0)
    mine = ctx.ground.road_index[win] == k
    g.height[win] += waves(s) * w * mine


# ---------------------------------------------------------------- meshes

def _sections_mesh(ctx, p, mats, coll):
    road = p["road"]
    sh = road.kind["shoulder"]
    buf = Buf()
    cuts, made = [], []
    for name, s0, s1, ds, n in SECTIONS:
        i0, i1, s, unit = _section_grid(road, s0, s1, ds, n)
        cuts.append((i0, i1))
        xy, _, t, left, half = frame_at(road, s)
        # Close columns round each rut and the puddles in it, so the drawn ruts match the physics within 1 cm
        # (step 8b's probes). Ruts fade out before a section's ends, so its end rows still meet the trail mesh.
        extra = rut_shape.columns([r for r in RUTS if r["s0"] < s1 and r["s1"] > s0]) / float(half.mean())
        if len(extra):
            extra = extra[np.abs(extra) < 0.999]
            # Of the plain columns only those beside the ruts' own.
            unit = unit[[np.abs(extra - u).min() > 0.02 or abs(u) in (0.0, 1.0) for u in unit]]
            unit = np.unique(np.round(np.concatenate([unit, extra]), 6))
        offs = half[:, None] * unit[None, :]
        edge = (half + sh)[:, None]
        lo_cols, hi_cols = roads.verge_offsets(edge)
        offs = np.hstack(lo_cols + [-edge, offs, edge] + hi_cols)
        S = np.repeat(s[:, None], offs.shape[1], 1)
        X = xy[:, None, 0] + left[:, None, 0] * offs
        Y = xy[:, None, 1] + left[:, None, 1] * offs
        Z = height(road, S, offs, X, Y, p["puddles"])
        roads.verge_z(Z)
        verts = np.stack([X, Y, Z], axis=-1)
        cols = offs.shape[1]
        col = np.tile(np.arange(cols - 1), (len(s) - 1, 1))
        mat = np.where((col > roads.SIDE) & (col < cols - 2 - roads.SIDE), 0, 1)
        # Mud where a face's middle is inside a mud outline or a puddle's hollow.
        cx = (X[:-1, :-1] + X[1:, 1:]) / 2
        cy = (Y[:-1, :-1] + Y[1:, 1:]) / 2
        wet = np.zeros(cx.shape, bool)
        for m in p["mud"]:
            wet |= _inside(m["outline"], cx, cy)
        for q in p["puddles"]:
            wet |= _rho(cx, cy, q["centre"], q["yaw"], q["radii"]) < 1.05
        mat = np.where(wet, 2, mat)
        uvs = np.stack([offs, S], axis=-1)
        # Same winding as the trail's own mesh (grid_faces with flip=True, columns right to left).
        buf.grid(verts, mat, uvs, flip=True)
        made.append(detail(road, p, S, offs, X, Y, Z))
    obj = buf.object("Forest_TrailDetail", coll, [mats["gravel"], mats["dirt"], _mud_material()], smooth=True)
    from .. import scene
    scene.point_color(obj.data, "wb_detail", np.concatenate(made))
    return obj, cuts


def _mud_material():
    """Wet mud (surfaces.GROUND grades Poly Haven's dry sample dark, so a patch reads from the car)."""
    from .. import materials
    mat = materials.pbr("mud", name="WB_forest_mud", variation=0.15)
    return mat


def _retrofit_trail(road, cuts):
    """The step-3 trail mesh: lift its rows by the dips and crests, and cut out the stretches rebuilt here."""
    import bmesh
    import bpy
    obj = bpy.data.objects.get(f"Road_{ROAD}")
    if obj is None:
        return False
    me = obj.data
    n = len(road.xy)
    cols = len(me.vertices) // n
    if cols * n != len(me.vertices):
        return False
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    dz = waves(road.s)
    for v in bm.verts:
        v.co.z += dz[v.index // cols]
    gone = []
    for f in bm.faces:
        row = f.index // (cols - 1)
        if any(i0 <= row < i1 for i0, i1 in cuts):
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context="FACES_ONLY")
    bm.to_mesh(me)
    bm.free()
    me.update()
    from .. import scene
    at = np.tile([-0.1, 0.0, 0.6, 0.0], (len(me.vertices), 1))
    at[:, 3] = np.repeat(line(road.s), cols)
    scene.point_color(me, "wb_detail", at)
    obj["features"] = "dips/crests applied; washboard, rut, mud, puddle and rough stretches cut out (Forest_TrailDetail)"
    return True


def build(ctx):
    coll = ctx.coll(NAME)
    p = plan(ctx)
    obj, cuts = _sections_mesh(ctx, p, ctx.mats, coll)
    if not _retrofit_trail(p["road"], cuts):
        print("[world]   forest: could not find the trail mesh to cut; the detail mesh lies over it")
    for o in coll.objects:
        o["zone"] = ZONE
    return features(ctx, p) + ck.build(ctx, challenge(ctx))


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

# Board (past the bend out of the junction) and start gantry from the switchbacks' end; finish gantry from the
# yard's end.
CHALLENGE_S = (16.0, 26.0, 30.0)
TARGET_KMH = 35.0


def challenge(ctx):
    """A lap under a target time: start near the switchbacks' foot, finish short of the yard's east gate; the
    target is the distance between the gates at TARGET_KMH, rounded to 5 s."""
    L = ctx.by_name[ROAD].length
    b, s0, s1 = CHALLENGE_S
    gates = [ck.gate(ctx, ROAD, s0, "start"), ck.gate(ctx, ROAD, L - s1, "finish")]
    dist = L - s1 - s0
    return ck.plan(ZONE, NAME, "Forest trail", "target_time",
                   {"target_s": ck.target_time(dist, TARGET_KMH), "distance_m": round(dist, 1), "at_kmh": TARGET_KMH},
                   ROAD, gates, ck.board(ctx, ROAD, b))


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    road = ctx.by_name[ROAD]
    check(1150 <= road.length <= 1300, f"forest: trail is about 1.2 km ({road.length:.0f} m)")
    check(road.surface == "gravel", "forest: trail is gravel")
    feats = features(ctx)
    wb = [f for f in feats if f["kind"] == "washboard"]
    check(len(wb) == 1 and wb[0]["amplitude"] == 0.018 and wb[0]["wavelength"] == 0.7 and wb[0]["fade"] == 5.0,
          "forest: washboard is 0.018 * sin(2 pi s / 0.7), faded over 5 m")
    s = np.arange(WASH["s_start"], WASH["s_end"], 0.005)
    w = washboard(s)
    mid = (s > WASH["s_start"] + 5) & (s < WASH["s_end"] - 5)
    check(abs(np.abs(w[mid]).max() - 0.018) < 2e-4 and abs(w[0]) < 1e-9 and np.abs(w[s < WASH["s_start"] + 0.3]).max() < 1e-3,
          f"forest: washboard reaches 1.8 cm and starts from nothing ({1000 * np.abs(w[mid]).max():.1f} mm)")
    crossings = np.nonzero(np.diff(np.sign(w[mid])) > 0)[0]
    period = np.diff(s[mid][crossings]).mean()
    check(abs(period - 0.7) < 0.01, f"forest: washboard ripples every 0.7 m ({period:.3f} m)")
    check(WASH["s_end"] - WASH["s_start"] >= 60, "forest: washboard section at least 60 m long")
    dips = [f for f in feats if f["kind"] in ("dip", "crest")]
    check(len(dips) >= 4 and {f["kind"] for f in dips} == {"dip", "crest"},
          f"forest: dips and crests ({len(dips)})")
    check(all(f["length"] == 20.0 and abs(abs(f["dz"]) - 0.4) < 1e-9 for f in dips),
          "forest: dips and crests are 20 m long, +/- 0.4 m")
    ss = np.arange(800, 1020, 0.1)
    wv = waves(ss)
    check(abs(wv.max() - 0.4) < 1e-3 and abs(wv.min() + 0.4) < 1e-3, f"forest: wave profile reaches +/- 0.4 m")
    mud = [f for f in feats if f["kind"] == "mud"]
    check(len(mud) >= 3 and all(f["surface"] == "mud" for f in mud), f"forest: mud patches with surface mud ({len(mud)})")
    _, _, _, _, half = frame_at(road, [m["s"] for m in mud])
    check(all(abs(MUD[i][1]) < half[i] for i in range(len(mud))), "forest: mud patches lie on the trail")
    pud = [f for f in feats if f["kind"] == "puddle"]
    p = plan(ctx)
    depth = []
    for q in p["puddles"]:
        # Deepest water: the level less the lowest point of the hollow.
        u, v = np.meshgrid(np.linspace(-1, 1, 41), np.linspace(-1, 1, 41))
        keep = np.hypot(u, v) < 1
        u, v = u[keep] * q["radii"][0], v[keep] * q["radii"][1]
        ca, sa = math.cos(q["yaw"]), math.sin(q["yaw"])
        x, y = q["centre"][0] + u * ca - v * sa, q["centre"][1] + u * sa + v * ca
        sq, oq = nearest_s(road, x, y)
        depth.append(water_level(road, q) - float(height(road, sq, oq, x, y).min()))
    check(len(pud) >= 3 and min(depth) >= 0.02, f"forest: puddles hold water ({100 * min(depth):.1f} cm deep or more)")
    ruts = [f for f in feats if f["kind"] == "rut"]
    check(len(ruts) >= 4 and all(abs(abs(f["offset"]) - TRACK / 2) < 1e-6 for f in ruts),
          f"forest: ruts under the car's wheels ({len(ruts)})")
    check(max(f["depth"] for f in ruts) < 0.15 - 0.05, "forest: ruts leave the car's 15 cm of ground clearance a margin")
    # Features stay inside their rebuilt stretches (else the step-3 mesh would hide them).
    spans = [(a, b) for _, a, b, _, _ in SECTIONS]
    inside = lambda a, b: any(a >= x - 1e-6 and b <= y + 1e-6 for x, y in spans)
    ok = inside(WASH["s_start"], WASH["s_end"]) and all(inside(r["s0"], r["s1"]) for r in RUTS)
    ok &= all(inside(m[0] - m[2] * 1.3, m[0] + m[2] * 1.3) for m in MUD)
    ok &= all(inside(q[0] - q[2], q[0] + q[2]) for q in PUDDLES)
    check(ok, "forest: every washboard, rut, mud patch and puddle lies in a rebuilt stretch")
    r = rough(road)
    ss, oo = np.meshgrid(np.arange(0, road.length, 0.1), np.linspace(-2.2, 2.2, 23), indexing="ij")
    full = roughness.strength(r, ss, oo, 2.25, 0.5) > 0.999
    rms = roughness.felt(r, ss, oo, 2.25, 0.5)[full].std()
    check(0.004 < rms < 0.006, f"forest: rough gravel is class C ({1000 * rms:.1f} mm rms over {full[:, 11].mean() * road.length:.0f} m of trail)")
    quiet = [(0, 32), (road.length - 32, road.length), (380, 505)] + [(a, b) for n, a, b, _, _ in SECTIONS if not n.startswith("rough")]
    quiet += [(c - 11, c + 11) for c, _ in WAVES]
    check(all(roughness.strength(r, ss[(ss[:, 0] >= a) & (ss[:, 0] <= b)], 0.0, 2.25, 0.5).max() < 1e-9 for a, b in quiet),
          "forest: none of it at the junctions, the gates, the features or before the washboard")
    check(all(not any(a - 1 <= c <= b + 1 for _, a, b, _, _ in SECTIONS) for c, _ in WAVES),
          "forest: dips and crests are clear of the rebuilt stretches")
    # The ground follows the dips and crests (shape_ground has run): still 0.25 m under the surface.
    sel = (road.s > 835) & (road.s < 985)
    gz = ctx.ground.grid.sample(ctx.ground.grid.height, road.xy[sel, 0], road.xy[sel, 1])
    err = np.abs(gz - (road.z[sel] + waves(road.s[sel]) - terrain.UNDER)).max()
    check(err < 0.12, f"forest: ground under the dips and crests ({err:.2f} m off)")
    # Trees: the mask keeps the trail and its shoulders clear.
    xy, _, _, left, half = frame_at(road, np.arange(5, road.length - 5, 7.0))
    on = xy + left * (half + road.kind["shoulder"])[:, None] * 0.9
    check(not tree_clear(ctx, on[:, 0], on[:, 1]).any(), "forest: tree mask keeps the trail clear")
