"""Step 5: nature and scatter (docs/TEST_DRIVE.md 3.5, 3.6 step 5). Trees, bushes, gorse, ferns, rocks,
hedges, field walls, fallen trunks over the island, kept off everything a car drives on. The grass is the game's own
(src/scene/worldGrass.ts, from cover.py's maps); Blender shows tufts along the roads in its place.

    plan(ctx)            -> {kind: [[x, y, z, yaw, scale], ...]}   pure numpy, deterministic: THE placements
    build(ctx, features) -> the same, after making the source meshes and showing the placements in Blender
    checks(ctx, check)   the rules, checked from plan() alone (no Blender objects, no features)
    credits()            CREDITS.md lines for the Poly Haven models

Axes as the build: X east, Y north, Z up, metres; yaw in radians about Z; z is the ground under the base.
The kinds, their models, sizes and collision shapes are in scatter_kinds.KINDS (step 7 writes them to
scatter.json); the models are reduced to near and far versions by scatter_assets.

Where things may grow is worked out from what ctx holds (the roads, the height grid and its masks after the
zones' ground edits) and the zone modules' own numbers and pure functions, never from Blender objects, so the
build and check.py see the same placements. The rules, each kind's own on top:
- roads and pads: nothing on a carriageway or shoulder; trees' trunks at least TREE_CLEAR beyond the shoulder's
  edge (past the ditch) and their low branches CROWN_MARGIN clear of it; ground cover may come to the edge;
- zones: the yard and its ramp apron, the skid pad with its run-off, the rock garden's apron and bypass, the
  summit lookout (and the view from it), the escape lane, the town's buildings, the straight's gantries and
  boards are kept clear (see `zone_clear`);
- sight: nothing tall on the inside of a bend tighter than SIGHT_RADIUS (hairpins wholly), or near a junction;
- forest trail: forest.tree_clear decides for everything solid within FOREST_REACH of the trail;
- land: nothing in the sea or on the waterline, nothing on ground steeper than each kind's limit; trees on grass
  and forest floor, rocks on rock, beach things on the sand.
"""

import importlib
import math

import numpy as np

from . import fields, layout, scatter_kinds, terrain
from .scatter_kinds import KINDS

importlib.reload(scatter_kinds)
KINDS = scatter_kinds.KINDS  # noqa: F811 (re-read after a reload in a live Blender)

SEED = 5505
TREES = ("fir", "fir_young", "broadleaf", "broadleaf_b")
WIND = np.array([0.83, 0.56])  # blows from the south-west sea (worldGrass.ts too)
LINES = ("hedge", "wall")  # laid along roads and fields: their long side never points at the road
COVER = ("fern", "flowers")  # low ground cover: may come up to a road's edge
TREE_CLEAR = 2.5  # trunks at least this far beyond the shoulder's edge (forest trail: forest.TRUNK_CLEAR)
DITCH = 1.9  # the ditch beside a road in a cutting ends this far beyond the shoulder (terrain.py: 1.1 + 0.8)
CROWN_MARGIN = {"forest_trail": 0.3}  # low branches this far clear of the shoulder's edge (default below)
CROWN_MARGIN_DEFAULT = 1.0
COVER_EDGE = 0.3  # ground cover's middle at least this far beyond the shoulder's edge, plus 0.6 of its reach
SIGHT_RADIUS = 80.0  # bends tighter than this keep their inside clear of anything tall...
SIGHT_DISTANCE = 60.0  # ...so this much road ahead can be seen (chord rule: middle ordinate of the arc)
SIGHT_DEPTH = (4.0, 25.0)  # and that clear band is never thinner or wider than these, beyond the road's edge
JUNCTION_TALL = 22.0  # nothing tall this near a junction
JUNCTION_ANY = 10.0  # nothing but ground cover this near one
COAST = -3.0  # nothing closer to the sea than this (signed coast distance, negative on land)
SEA_Z = 0.35  # nor on ground lower than this
FOREST_REACH = 60.0
SLOPE_MAX = {"fir": 0.85, "fir_young": 0.85, "broadleaf": 0.7, "broadleaf_b": 0.6, "bush": 0.9, "gorse": 1.0, "hedge": 0.45, "wall": 0.45,
             "outcrop": 1.1, "fallen_trunk": 0.4,
             "fern": 0.9, "flowers": 0.6, "rock_s": 1.2, "rock_m": 1.3, "rock_l": 1.6,
             "beach_rock": 1.2, "driftwood": 0.35, "stump": 0.7}
YARD_MARGIN, APRON_MARGIN, SKID_CLEAR = 10.0, 6.0, 61.0
ROCK_GARDEN_CLEAR = 17.0  # from the rock garden's centreline: its 9 m apron, 4 m blend, bypass ruts, posts
LOOKOUT_MARGIN, LOOKOUT_VIEW = 6.0, (25.0, 110.0, 65.0)  # paved area margin; view: from u, to u, half angle (deg)
LANE_CLEAR = (-10.0, 117.0, 11.0)  # escape lane: from d, to d (past its bund), half width
BUILDING_MARGIN = 2.5
POST_CLEAR = 2.5  # around the straight's gantry legs and boards


# ---------------------------------------------------------------- small helpers

def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _zones():
    from .zones import forest, mountain, rock_garden, skid_pad, straight, town, yard
    return forest, mountain, rock_garden, skid_pad, straight, town, yard


def _cells(grid, x, y):
    r = np.clip(np.round((np.asarray(y) + grid.half) / grid.cell).astype(int), 0, grid.n - 1)
    c = np.clip(np.round((np.asarray(x) + grid.half) / grid.cell).astype(int), 0, grid.n - 1)
    return r, c


def _stamp(grid, mask, pts, radius, side=None):
    """Sets cells of `mask` within `radius` (scalar or per point) of each point; `side` (per point unit vectors)
    keeps only the half-disc in that direction."""
    pts = np.asarray(pts, float).reshape(-1, 2)
    rad = np.broadcast_to(np.asarray(radius, float), (len(pts),))
    for k, (px, py) in enumerate(pts):
        r = rad[k]
        r0, c0 = _cells(grid, px - r, py - r)
        r1, c1 = _cells(grid, px + r, py + r)
        win = (slice(r0, r1 + 1), slice(c0, c1 + 1))
        dx, dy = grid.x[win] - px, grid.y[win] - py
        m = dx * dx + dy * dy <= r * r
        if side is not None:
            m &= dx * side[k][0] + dy * side[k][1] > 0
        mask[win] |= m


def road_edges(ctx, x, y):
    """Exact metres from points to each road's shoulder edge, as {road name: array} (negative on the road), and
    to the pads (yard, skid pad). Brute force over the roads' 1 m samples, so independent of the height grid."""
    pts = np.column_stack([np.ravel(x), np.ravel(y)])
    out = {}
    for r in ctx.roads:
        edge = r.width_at() / 2 + r.kind["shoulder"]
        lo, hi = r.xy.min(0) - 60, r.xy.max(0) + 60
        near = np.all((pts >= lo) & (pts <= hi), axis=1)
        best = np.full(len(pts), np.inf)
        idx = np.nonzero(near)[0]
        for a in range(0, len(idx), 1500):
            sel = idx[a:a + 1500]
            d = np.sqrt(((pts[sel, None, :] - r.xy[None, :, :]) ** 2).sum(-1)) - edge[None, :]
            best[sel] = d.min(1)
        out[r.name] = best
    for pad in layout.PADS:
        cx, cy = pad["centre"]
        if "rect" in pad:
            qx = np.abs(pts[:, 0] - cx) - pad["rect"][0] / 2
            qy = np.abs(pts[:, 1] - cy) - pad["rect"][1] / 2
            sd = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
        else:
            sd = np.hypot(pts[:, 0] - cx, pts[:, 1] - cy) - pad["circle"]
        out["pad_" + pad["name"]] = sd
    return out


def _tight_bends(ctx):
    """Samples on bends tighter than SIGHT_RADIUS: (points, inward unit normals, reach from the centreline)."""
    from . import geom
    pts, ins, reach = [], [], []
    for r in ctx.roads:
        rad = geom.curvature_radius(r.xy)
        tight = np.isfinite(rad) & (rad < SIGHT_RADIUS)
        if not tight.any():
            continue
        t = r.tangents()
        turn = np.sign(np.cross(np.roll(t, 1, 0), np.roll(t, -1, 0)))
        left = np.column_stack([-t[:, 1], t[:, 0]])
        half = r.width_at() / 2 + r.kind["shoulder"]
        rr = np.where(tight, rad, SIGHT_RADIUS)
        ang = np.minimum(SIGHT_DISTANCE / (2 * rr), math.pi)
        depth = np.clip(rr * (1 - np.cos(ang)), *SIGHT_DEPTH)
        sel = tight & (turn != 0)
        pts.append(r.xy[sel])
        ins.append(left[sel] * turn[sel, None])
        reach.append(half[sel] + depth[sel])
    return np.concatenate(pts), np.concatenate(ins), np.concatenate(reach)


def on_bend_inside(ctx, x, y, bends=None):
    """True for points on the inside of a tight bend, within its sight band (the rule `plan` keeps tall things
    out of), evaluated point by point."""
    bp, bn, br = bends or _tight_bends(ctx)
    pts = np.column_stack([np.ravel(x), np.ravel(y)])
    out = np.zeros(len(pts), bool)
    for a in range(0, len(pts), 2000):
        d = pts[a:a + 2000, None, :] - bp[None, :, :]
        dist = np.sqrt((d ** 2).sum(-1))
        inward = (d * bn[None, :, :]).sum(-1) > 0
        out[a:a + 2000] = (inward & (dist <= br[None, :])).any(1)
    return out


# ---------------------------------------------------------------- where things may not go

def _challenge_spots(ctx):
    """(x, y, r) round every challenge gantry post and board, from the zones' own plans; made once per build."""
    if not hasattr(ctx, "_scatter_challenge"):
        from .zones import challenge_kit, forest, mountain, potholes, rock_garden, skid_pad, straight, town, yard
        plans = [yard.challenge(ctx), skid_pad.challenge(ctx), potholes.challenge(ctx), rock_garden.challenge(ctx),
                 *mountain.challenges(ctx), straight.challenge(ctx), town.challenge(ctx), forest.challenge(ctx)]
        ctx._scatter_challenge = [s for p in plans for s in challenge_kit.keep_clear(p)]
    return ctx._scatter_challenge


def zone_clear(ctx, x, y, sights=True):
    """Per point, from the zones' own numbers: (blocked for everything, blocked for anything tall). Exact
    shape tests, used by plan() and by checks(). `sights`: with what stands along the roads (zones/sights.py), which itself
    asks without."""
    forest, mountain, rock_garden, skid_pad, straight, town, yard = _zones()
    x = np.ravel(np.asarray(x, float))
    y = np.ravel(np.asarray(y, float))
    block = np.zeros(len(x), bool)
    tall = np.zeros(len(x), bool)
    # The yard (pad, fence, shed, tyre stacks) and the ramp's apron east of it.
    px, py = yard.PAD["centre"]
    hx, hy = yard.PAD["rect"][0] / 2 + YARD_MARGIN, yard.PAD["rect"][1] / 2 + YARD_MARGIN
    block |= (np.abs(x - px) < hx) & (np.abs(y - py) < hy)
    a0, a1, b0, b1 = yard.APRON
    block |= (x > a0 - APRON_MARGIN) & (x < a1 + APRON_MARGIN) & (y > b0 - APRON_MARGIN) & (y < b1 + APRON_MARGIN)
    # The skid pad and its gravel run-off ring.
    block |= np.hypot(x - skid_pad.C[0], y - skid_pad.C[1]) < SKID_CLEAR
    # The slalom's cones and gates must be seen from the pad: nothing tall within 8 m of the slalom road's edge.
    sl = ctx.by_name[skid_pad.SLALOM_ROAD]
    tall |= _near_polyline(sl.xy, x, y, sl.kind["width"] / 2 + sl.kind["shoulder"] + 8.0)
    # The rock garden: track, apron, bypass, posts and gauge.
    rg = ctx.by_name[rock_garden.ROAD]
    block |= _near_polyline(rg.xy, x, y, ROCK_GARDEN_CLEAR)
    # The summit lookout, and the view out over its terrace.
    lk = mountain.lookout(ctx)
    block |= mountain.look_sd(lk, x, y) < LOOKOUT_MARGIN
    u, v = mountain.look_uv(lk, x, y)
    u0, u1, half_ang = LOOKOUT_VIEW
    tall |= (u > u0) & (u < u1) & (np.abs(v) < u * math.tan(math.radians(half_ang)))
    # The escape lane, its bed, bund and run-out.
    ln = mountain.lane(ctx)
    d, v = mountain.lane_dv(ln, x, y)
    block |= (d > LANE_CLEAR[0]) & (d < LANE_CLEAR[1]) & (np.abs(v) < LANE_CLEAR[2])
    # The town's buildings (the streets, kerbs and pavements are roads: the road rule keeps them clear).
    for b in _buildings(ctx):
        x0, y0, x1, y1 = b["rect"]
        m = BUILDING_MARGIN
        block |= (x > x0 - m) & (x < x1 + m) & (y > y0 - m) & (y < y1 + m)
    # The straight's gantry legs and boards.
    for p in _posts(ctx):
        block |= np.hypot(x - p[0], y - p[1]) < POST_CLEAR
    # Every zone's challenge gantry posts and board (step 8g).
    for cx, cy, r in _challenge_spots(ctx):
        block |= np.hypot(x - cx, y - cy) < r + POST_CLEAR
    # Junctions.
    for name, (nx, ny, _) in ctx.nodes.items():
        dist = np.hypot(x - nx, y - ny)
        tall |= dist < JUNCTION_TALL
    if sights:
        from .zones import sights as along
        block |= along.blocks(ctx, x, y)
        tall |= along.hides(ctx, x, y)
    return block, tall


def _junction_near(ctx, x, y):
    out = np.zeros(np.size(x), bool)
    for name, (nx, ny, _) in ctx.nodes.items():
        out |= np.hypot(np.ravel(x) - nx, np.ravel(y) - ny) < JUNCTION_ANY
    return out


def _near_polyline(xy, x, y, r):
    lo, hi = xy.min(0) - r, xy.max(0) + r
    out = np.zeros(len(x), bool)
    idx = np.nonzero((x > lo[0]) & (x < hi[0]) & (y > lo[1]) & (y < hi[1]))[0]
    for a in range(0, len(idx), 2000):
        sel = idx[a:a + 2000]
        d = (x[sel, None] - xy[None, :, 0]) ** 2 + (y[sel, None] - xy[None, :, 1]) ** 2
        out[sel] = d.min(1) < r * r
    return out


def _buildings(ctx):
    if not hasattr(ctx, "_scatter_buildings"):
        from .zones import town
        ctx._scatter_buildings = town._buildings(ctx)
    return ctx._scatter_buildings


def _posts(ctx):
    from .zones import straight
    out = [b["xy"] for b in straight.boards(ctx)]
    for g in straight.gantries(ctx):
        out += [leg["xy"] for leg in g["legs"]]
    return np.array(out, float)


# ---------------------------------------------------------------- the plan

def _fields(ctx):
    """Grids the plan samples: land, slope, masks, distance beyond the nearest road's edge, and the zone and
    sight keep-outs rasterised (a quick first cut; every survivor is then tested exactly)."""
    if hasattr(ctx, "_scatter_fields"):
        return ctx._scatter_fields
    g = ctx.ground.grid
    G = ctx.ground
    f = {"grid": g, "h": g.height, "slope": terrain.slope(g), "coast": G.coast, "masks": G.masks}
    off = G.road_dist - G.road_edge
    f["off"] = np.where(np.isfinite(off), off, 999.0)
    tall = np.zeros(g.height.shape, bool)
    bp, bn, br = _tight_bends(ctx)
    _stamp(g, tall, bp, br, side=bn)
    f["bend"] = tall
    f["bends"] = (bp, bn, br)
    ctx._scatter_fields = f
    return f


def _candidates(rng, cell, extent=600.0):
    """One jittered point per cell over the island's square."""
    axis = np.arange(-extent, extent, cell)
    gx, gy = np.meshgrid(axis, axis)
    x = gx.ravel() + rng.uniform(0, cell, gx.size)
    y = gy.ravel() + rng.uniform(0, cell, gx.size)
    return x, y


def _sample(f, name, x, y):
    r, c = _cells(f["grid"], x, y)
    return f[name][r, c]


def _mask(f, name, x, y):
    r, c = _cells(f["grid"], x, y)
    return f["masks"][name][r, c]


def _need_tree(kind, scale, edges):
    """True where a tree of this kind and scale keeps its trunk and low branches clear of every road."""
    k = KINDS[kind]
    ok = np.ones(len(scale), bool)
    for name, d in edges.items():
        trunk = TREE_CLEAR if name != "forest_trail" else 2.0
        if name.startswith("pad_"):
            trunk = 4.0
        margin = CROWN_MARGIN.get(name, CROWN_MARGIN_DEFAULT)
        ok &= (d >= trunk) & (d >= k["crown"] * scale + margin)
        if name not in ("forest_trail",) and not name.startswith("pad_"):
            ok &= d >= DITCH + 0.3  # never in a ditch
    return ok


def _need(kind, scale, edges):
    """True where a placement of this kind keeps clear of every road and pad."""
    if kind in TREES or kind in ("bush", "gorse"):
        return _need_tree(kind, scale, edges)
    k = KINDS[kind]
    reach = k["crown"] * scale
    if kind in COVER:
        need = COVER_EDGE + 0.6 * reach
    elif kind in LINES:
        need = 2.6 + 0.6 * scale
    elif kind in ("rock_s", "stump", "driftwood"):
        need = 2.5 + reach
    else:  # big rocks: well back, they are solid
        need = 4.0 + reach
    ok = np.ones(len(scale), bool)
    for d in edges.values():
        ok &= d >= need
    return ok


def _fall(grid, h, x, y, r=3.0):
    """The land's slope east and north at points, over a few metres."""
    return ((grid.sample(h, x + r, y) - grid.sample(h, x - r, y)) / (2 * r),
            (grid.sample(h, x, y + r) - grid.sample(h, x, y - r)) / (2 * r))


def _laid(grid, h, x, y, yaw, scale, half):
    """Placements of something long lying on the ground: its ends (`half` metres out) on the land, so it leans along it."""
    dx, dy = np.cos(yaw), np.sin(yaw)
    a, b = grid.sample(h, x + dx * half, y + dy * half), grid.sample(h, x - dx * half, y - dy * half)
    rise = (a - b) / (2 * half)
    n = np.sqrt(1 + rise ** 2)
    z = np.minimum((a + b) / 2, grid.sample(h, x, y))
    yaw = (yaw + math.pi) % (2 * math.pi) - math.pi
    return np.round(np.column_stack([x, y, z, yaw, scale, -rise * dx / n, -rise * dy / n]), 3)


def plan(ctx):
    """{kind: N x 5 array [x, y, z, yaw, scale]} for every kind, deterministic. Cached on ctx. Firs, walls, hedges and
    fallen trunks have two more columns: how far their up axis leans east and north (a unit vector's parts)."""
    if hasattr(ctx, "_scatter_plan"):
        return ctx._scatter_plan
    forest = _zones()[0]
    f = _fields(ctx)
    g = f["grid"]
    seed = layout.SEED + SEED
    out = {}
    occupied = np.zeros(g.height.shape, bool)  # trunks and rocks: undergrowth and other rocks keep off
    G = ctx.ground
    trail = ctx.by_name[forest.ROAD]
    tlo, thi = trail.xy.min(0) - FOREST_REACH, trail.xy.max(0) + FOREST_REACH

    def common(kind, x, y, scale, need_land=True):
        """The rules every kind shares; returns the mask of survivors."""
        h = g.sample(f["h"], x, y)
        ok = (g.sample(f["coast"], x, y) < COAST) & (h > SEA_Z)
        ok &= g.sample(f["slope"], x, y) < SLOPE_MAX[kind]
        ok &= _sample(f, "off", x, y) > -1.0  # quick cut; exact test below
        idx = np.nonzero(ok)[0]
        if len(idx) == 0:
            return ok
        ok[idx] &= ~_sample(f, "bend", x[idx], y[idx]) | ~np.array([KINDS[kind]["tall"]] * len(idx))
        idx = np.nonzero(ok)[0]
        block, tall = zone_clear(ctx, x[idx], y[idx])
        keep = ~block
        if KINDS[kind]["tall"]:
            keep &= ~tall
        if kind not in COVER:
            keep &= ~_junction_near(ctx, x[idx], y[idx])
        ok[idx] = keep
        idx = np.nonzero(ok)[0]
        # Exact road clearance only where the grid says a road is near.
        near = _sample(f, "off", x[idx], y[idx]) < 40
        if near.any():
            j = idx[near]
            edges = road_edges(ctx, x[j], y[j])
            ok[j] = _need(kind, scale[j], edges)
        idx = np.nonzero(ok)[0]
        if KINDS[kind]["tall"] and len(idx):
            ok[idx] = ~on_bend_inside(ctx, x[idx], y[idx], f["bends"])
        idx = np.nonzero(ok)[0]
        # The forest trail's own mask, for everything but ground cover.
        if kind not in COVER and len(idx):
            box = (x[idx] > tlo[0]) & (x[idx] < thi[0]) & (y[idx] > tlo[1]) & (y[idx] < thi[1])
            j = idx[box]
            if len(j):
                ok[j] = forest.tree_clear(ctx, x[j], y[j])
        return ok

    def finish(kind, x, y, scale, rng, sink_r=0.0):
        z = g.sample(f["h"], x, y)
        if sink_r > 0:  # on a slope a trunk stands on the lowest of its footprint, not floating
            for a in (0.0, 0.5 * math.pi, math.pi, 1.5 * math.pi):
                z = np.minimum(z, g.sample(f["h"], x + sink_r * math.cos(a), y + sink_r * math.sin(a)))
        yaw = rng.uniform(-math.pi, math.pi, len(x))
        out[kind] = np.round(np.column_stack([x, y, z, yaw, scale]), 3)

    def free(x, y):
        r, c = _cells(g, x, y)
        return ~occupied[r, c]

    def occupy(x, y, radius):
        _stamp(g, occupied, np.column_stack([x, y]), radius)

    def at(name, x, y):
        r, c = _cells(g, x, y)
        return G.areas[name][r, c]

    def grassy(x, y):
        return np.clip(1 - _mask(f, "sand", x, y) - _mask(f, "rock", x, y) - _mask(f, "dirt", x, y), 0, 1)

    def roadside(x, y, a, b):
        o = _sample(f, "off", x, y)
        return _smooth((o - a) / 1.5) * _smooth((b - o) / 4.0)

    noise = lambda x, y, k, s: terrain.fbm(x / s, y / s, seed + k, octaves=3)

    # ---- hedges and walls round the town's fields and along its lanes (fields.py), and the trees in the hedges.
    lines = fields.boundaries(ctx)
    for kind in ("hedge", "wall"):
        rng = np.random.default_rng(seed + (31 if kind == "hedge" else 32))
        x, y, yaw = lines[kind].T
        lo, hi = KINDS[kind]["scale"]
        sc = rng.uniform(lo, hi, len(x))
        ok = common(kind, x, y, sc) & free(x, y)
        x, y, yaw, sc = x[ok], y[ok], yaw[ok], sc[ok]
        if kind == "wall":  # two walls never alike: half of the stretches stand the other way round
            yaw = yaw + math.pi * (rng.random(len(yaw)) < 0.5)
        out[kind] = _laid(g, f["h"], x, y, yaw, sc, 1.2)
        occupy(x, y, 1.3)

    # ---- outcrops: where rock comes near the surface on a slope, and the stones that lie below them.
    rng = np.random.default_rng(seed + 33)
    x, y = _candidates(rng, 13.0)
    rock, high = _mask(f, "rock", x, y), at("heath", x, y) + at("alpine", x, y)
    steep = _sample(f, "slope", x, y)
    density = (0.5 * high * _smooth((rock - 0.05) / 0.2) * (1 - _smooth((rock - 0.6) / 0.3))
               + 0.34 * high * _smooth((noise(x, y, 34, 45.0) - 0.05) / 0.12) * _smooth((steep - 0.12) / 0.2)
               + 0.05 * (at("wood", x, y) + at("meadow", x, y)) * _smooth((steep - 0.15) / 0.2))
    keep = rng.random(len(x)) < density
    x, y = x[keep], y[keep]
    lo, hi = KINDS["outcrop"]["scale"]
    sc = lo + (hi - lo) * rng.random(len(x)) ** 1.4
    ok = common("outcrop", x, y, sc) & free(x, y)
    x, y, sc = x[ok], y[ok], sc[ok]
    # The beds run along the slope, so every outcrop of a hillside lies the same way.
    gx, gy = _fall(g, f["h"], x, y)
    finish("outcrop", x, y, sc, rng, sink_r=1.5)
    out["outcrop"][:, 3] = np.round(np.arctan2(gy, gx) + math.pi / 2 + rng.normal(0, 0.25, len(x)), 3)
    occupy(x, y, 3.2)
    below = []
    for k in range(9):  # fallen from it: most of them close, down the slope
        d = 2.2 + 7.5 * rng.random(len(x)) ** 1.7
        a = np.arctan2(-gy, -gx) + rng.normal(0, 0.75, len(x))
        below.append(np.column_stack([x + np.cos(a) * d * sc, y + np.sin(a) * d * sc]))
    below = np.concatenate(below) if below else np.zeros((0, 2))

    # ---- trees: one jittered grid; how thick and which, by area. Woods follow the forest mask with its clearings.
    rng = np.random.default_rng(seed)
    x, y = _candidates(rng, 5.0)
    fm, sand, rock, h = (_mask(f, "forest", x, y), _mask(f, "sand", x, y), _mask(f, "rock", x, y), _sample(f, "h", x, y))
    wood, meadow, heath, alpine, farm, dunes = (at(n, x, y) for n in ("wood", "meadow", "heath", "alpine", "farm", "dunes"))
    pasture = np.clip(1 - wood - meadow - heath - alpine - farm - dunes, 0, 1)
    copses = _smooth((noise(x, y, 1, 88.0) - 0.15) / 0.06)  # small woods with a hard edge, open land between
    density = np.maximum(0.95 * _smooth((fm - 0.3) / 0.35), 0.012 * wood)
    density = np.maximum(density, pasture * (0.8 * copses + 0.007) + meadow * (0.5 * copses * (noise(x, y, 2, 60.0) > 0.0) + 0.011))
    density = np.maximum(density, heath * (0.012 + 0.22 * _smooth((noise(x, y, 3, 40.0) - 0.22) / 0.08)))
    density = np.maximum(density, alpine * (0.02 + 0.32 * _smooth((noise(x, y, 4, 26.0) - 0.12) / 0.1)))
    density *= (1 - _smooth((sand - 0.2) / 0.4)) * (1 - 0.8 * rock) * (1 - dunes)
    # Thinning out toward the shore, in patches: the coast is open ground, dunes and scrub.
    density *= _smooth((-_sample(f, "coast", x, y) - 45.0) / 70.0 + 0.9 * noise(x, y, 5, 70.0))
    keep = rng.random(len(x)) < density
    x, y, fm, h, alpine, heath, wood = (v[keep] for v in (x, y, fm, h, alpine, heath, wood))
    # Firs in the wood and up high; broadleaves low down, at the wood's edges and standing alone.
    p_con = np.clip(0.06 + (h - 22.0) / 60.0, 0.04, 0.6) + 0.5 * heath + alpine
    p_con = np.where(wood > 0.4, 0.16 + 0.78 * _smooth((fm - 0.35) / 0.4), p_con)
    young = np.where(alpine > 0.4, 0.9, np.where(fm > 0.3, 0.25 + 0.45 * _smooth((0.75 - fm) / 0.3), 0.35))
    u = rng.random(len(x))
    v = rng.random(len(x))
    species = np.where(u < p_con, np.where(v < young, "fir_young", "fir"),
                       np.where(v < np.where(h < 15, 0.45, 0.25), "broadleaf_b", "broadleaf"))
    hx, hy = lines["tree"].T
    more = np.where(rng.random(len(hx)) < 0.3, "broadleaf_b", "broadleaf")
    x, y, species = np.concatenate([x, hx]), np.concatenate([y, hy]), np.concatenate([species, more])
    alpine = np.concatenate([alpine, np.zeros(len(hx))])
    hedged = np.concatenate([np.zeros(len(x) - len(hx), bool), np.ones(len(hx), bool)])
    for kind in TREES:
        sel = species == kind
        kx, ky, bare = x[sel], y[sel], alpine[sel]
        lo, hi = KINDS[kind]["scale"]
        sc = lo + (hi - lo) * rng.random(len(kx)) ** 1.3
        sc *= 1 - 0.42 * bare  # the wind keeps them low
        ok = common(kind, kx, ky, sc) & (free(kx, ky) | hedged[sel])
        finish(kind, kx[ok], ky[ok], sc[ok], rng, sink_r=0.6)
        if kind.startswith("fir"):
            lean = _smooth((bare[ok] - 0.25) / 0.5) * rng.uniform(0.1, 0.34, ok.sum())
            out[kind] = np.column_stack([out[kind], np.round(lean[:, None] * WIND, 3)])
        occupy(kx[ok], ky[ok], 1.6)

    def scatter(kind, cell, density_fn, seed_k, occupy_r=0.0, use_free=True, also=None, size=None):
        rng = np.random.default_rng(seed + seed_k)
        x, y = _candidates(rng, cell)
        p = density_fn(x, y)
        keep = rng.random(len(x)) < p
        x, y = x[keep], y[keep]
        if also is not None:
            x, y = np.concatenate([x, also[:, 0]]), np.concatenate([y, also[:, 1]])
        lo, hi = KINDS[kind]["scale"]
        sc = lo + (hi - lo) * rng.random(len(x)) ** (size or 1.0)
        ok = common(kind, x, y, sc)
        if use_free:
            ok &= free(x, y)
        x, y, sc = x[ok], y[ok], sc[ok]
        if kind == "fallen_trunk":
            out[kind] = _laid(g, f["h"], x, y, rng.uniform(-math.pi, math.pi, len(x)), sc, 2.6)
        else:
            finish(kind, x, y, sc, rng, sink_r=0.3 if kind in ("bush", "stump", "gorse") else 0.0)
        if occupy_r:
            occupy(x, y, occupy_r)

    # ---- rocks: big ones on rocky slopes, the rest gathered below outcrops and crags, few anywhere else.
    scatter("rock_l", 14.0, lambda x, y: 0.5 * _smooth((_mask(f, "rock", x, y) - 0.35) / 0.4)
            + 0.02 * _smooth((_mask(f, "forest", x, y) - 0.3) / 0.4), 11, occupy_r=3.5)
    scatter("beach_rock", 9.0, lambda x, y: 0.4 * _smooth((_mask(f, "sand", x, y) - 0.4) / 0.4)
            * _smooth((noise(x, y, 12, 60.0) + 0.05) / 0.2) * (_sample(f, "coast", x, y) > -45), 12, occupy_r=3.0)
    strewn = lambda x, y: _smooth((_mask(f, "scree", x, y) - 0.3) / 0.35)
    gentle = lambda x, y, at_most: 1 - _smooth((_sample(f, "slope", x, y) - at_most) / 0.2)
    scatter("fallen_trunk", 9.0, lambda x, y: gentle(x, y, 0.2) * 0.15 * _smooth((_mask(f, "forest", x, y) - 0.35) / 0.3), 35, occupy_r=2.6)
    scatter("rock_m", 7.0, lambda x, y: 0.24 * strewn(x, y) * _smooth((noise(x, y, 13, 18.0) + 0.05) / 0.15)
            + 0.05 * at("wood", x, y) + 0.06 * at("heath", x, y) * _smooth(noise(x, y, 13, 18.0) / 0.1),
            13, occupy_r=1.3, also=below[::2], size=1.5)
    scatter("rock_s", 4.2, lambda x, y: 0.3 * strewn(x, y) * _smooth((noise(x, y, 14, 14.0) + 0.05) / 0.15)
            + 0.04 * at("heath", x, y) + 0.12 * at("alpine", x, y) + 0.012 * roadside(x, y, 3.0, 12.0) + 0.03 * at("wood", x, y),
            14, occupy_r=0.6, also=below, size=1.4)
    for kind, (x, y, sc) in ((k, v.T) for k, v in _zones()[2].boulders(ctx).items()):
        rows = np.column_stack([x, y, g.sample(f["h"], x, y), np.random.default_rng(seed + 40).uniform(-math.pi, math.pi, len(x)), sc])
        out[kind] = np.vstack([out[kind], np.round(rows, 3)])
        occupy(x, y, 0.9)
    scatter("driftwood", 9.0, lambda x, y: 0.28 * _smooth((_mask(f, "sand", x, y) - 0.5) / 0.3)
            * (_sample(f, "coast", x, y) > -30), 15, occupy_r=2.0)
    scatter("stump", 9.0, lambda x, y: 0.2 * _smooth((_mask(f, "forest", x, y) - 0.3) / 0.4)
            + 0.05 * at("wood", x, y), 16, occupy_r=1.0)
    # ---- undergrowth: gorse in thickets on the heath; bushes along the woods' edges and beside copses; ferns under trees.
    scatter("gorse", 3.1, lambda x, y: grassy(x, y) * (
        0.62 * at("heath", x, y) * _smooth((noise(x, y, 36, 30.0) - 0.03) / 0.1)
        + 0.12 * np.clip(1 - sum(at(n, x, y) for n in G.areas), 0, 1) * _smooth((noise(x, y, 37, 34.0) - 0.2) / 0.08)
        + 0.1 * at("dunes", x, y) * _smooth((-_sample(f, "coast", x, y) - 45.0) / 15.0)), 36, occupy_r=0.8)

    def edges(x, y):
        fm = _mask(f, "forest", x, y)
        near = noise(x, y, 1, 88.0)
        return np.maximum(_smooth((fm - 0.06) / 0.16) * (1 - _smooth((fm - 0.45) / 0.25)),
                          _smooth((near - 0.1) / 0.05) * (1 - _smooth((near - 0.22) / 0.05))
                          * np.clip(1 - sum(at(n, x, y) for n in ("wood", "heath", "alpine", "farm", "dunes")), 0, 1))
    scatter("bush", 4.4, lambda x, y: grassy(x, y) * (0.42 * edges(x, y) + 0.02 * (1 - at("farm", x, y)) * (1 - at("alpine", x, y))
            + 0.1 * at("farm", x, y) * (noise(x, y, 17, 24.0) > 0.3)), 17, occupy_r=1.2)
    scatter("fern", 2.7, lambda x, y: gentle(x, y, 0.35) * np.clip(1 - _mask(f, "rock", x, y) - _mask(f, "dirt", x, y), 0, 1) * (
            0.85 * _smooth((_mask(f, "forest", x, y) - 0.2) / 0.3)
            * _smooth((noise(x, y, 18, 17.0) + 0.12) / 0.16) + 0.25 * edges(x, y) * at("wood", x, y)
            + 0.12 * at("heath", x, y) * _smooth((noise(x, y, 18, 17.0) - 0.15) / 0.1)), 18)
    scatter("flowers", 4.0, lambda x, y: 0.4 * grassy(x, y) * at("wood", x, y) * _smooth((noise(x, y, 20, 22.0) - 0.04) / 0.1)
            * (1 - _smooth((_mask(f, "forest", x, y) - 0.4) / 0.3)), 20)
    from .zones import sights
    more = [[x, y, float(g.sample(f["h"], x, y)), yaw, scale] for x, y, yaw, scale in sights.trees(ctx)]
    out["broadleaf"] = np.vstack([out["broadleaf"], np.round(np.array(more), 3)])
    ctx._scatter_plan = out
    return out


def stand_in(ctx):
    """{kind: N x 5}: tufts along the roads and on the dunes for Blender alone, where the game draws its grass blade by
    blade (src/scene/worldGrass.ts). Not exported."""
    f = _fields(ctx)
    g = f["grid"]
    rng = np.random.default_rng(SEED + 99)
    x, y = _candidates(rng, 1.9)
    off = _sample(f, "off", x, y)
    grow = np.clip(1 - sum(_mask(f, n, x, y) for n in ("sand", "rock", "dirt")) - 0.7 * _mask(f, "forest", x, y), 0, 1)
    from . import cover
    r, c = _cells(g, x, y)
    tall = cover.maps(ctx.ground)["tall"][r, c]
    sandy = _mask(f, "sand", x, y)
    rows = np.column_stack([x, y, g.sample(f["h"], x, y), rng.uniform(-math.pi, math.pi, len(x)), 0.4 + 1.2 * tall])
    luck, clear = rng.random(len(x)), ~zone_clear(ctx, x, y)[0]
    verge = clear & (off > 1.5) & (off < 14.0) & (luck < 0.8 * grow)
    dune = clear & (off > 1.5) & (sandy > 0.4) & (tall > 0.3) & (luck < 0.15)
    return {"grass": rows[verge], "dune_grass": rows[dune]}


def as_lists(placements):
    """The contract's form: {kind: [[x, y, z, yaw, scale], ...]} of plain floats."""
    return {k: np.asarray(v, float).tolist() for k, v in placements.items()}


# ---------------------------------------------------------------- Blender

def build(ctx, features):
    """Makes the source meshes (WB_Scatter_Sources: Scatter_<kind>, Scatter_<kind>_far) and shows the placements
    instanced (WB_Scatter). `features` are not needed: plan() already keeps clear of every zone."""
    from . import impostor, scatter_assets, scatter_blend
    for module in (impostor, scatter_assets, scatter_blend):
        importlib.reload(module)
    p = plan(ctx)
    stand = stand_in(ctx)
    srcs = scatter_blend.sources({**KINDS, **scatter_kinds.STAND_IN})
    scatter_blend.show({**p, **stand}, srcs)
    for k in stand:
        srcs.pop(k)
    total = sum(len(v) for v in p.values())
    for k, v in p.items():
        near, far, meta = srcs[k]
        print(f"[world]   scatter {k}: {len(v)} (near {len(near.data.polygons)} tris, far {len(far.data.polygons)})")
    print(f"[world]   scatter: {total} placements in {len(p)} kinds")
    bad = []
    for k, (near, far, meta) in srcs.items():
        nb, fb = meta["near_bbox"], meta["far_bbox"]
        size = lambda b: tuple(round(b[1][i] - b[0][i], 2) for i in range(3))
        m = lod_mismatch(meta)
        print(f"[world]   scatter {k}: near box {size(nb)} m, far box {size(fb)} m, mismatch {100 * m:.1f} %")
        if m > 0.15:
            bad.append(k)
    if bad:
        raise RuntimeError(f"scatter: far or middle versions do not match their near versions: {bad}")
    return as_lists(p)


def lod_mismatch(meta):
    """Largest difference between a kind's near and far bounding boxes, as a share of the near box's size on
    that axis (0 = identical). Read from the reduced model's cached meta, so no Blender is needed."""
    n = np.array(meta["near_bbox"], float)
    f = np.array(meta["far_bbox"], float)
    size = np.maximum(n[1] - n[0], 0.05)
    return float((np.abs(f - n) / size).max())


def triangles():
    """{kind: (near, middle or None, far)} triangles of each version, from the model cache (None if not made yet)."""
    from . import scatter_assets
    out = {}
    for k, recipe in KINDS.items():
        hit = scatter_assets.cached(k, recipe)
        if hit is None:
            return None
        near, other = hit[1]["near_tris"], hit[1]["far_tris"]
        out[k] = (near, other, 2) if "impostor" in hit[1] else (near, None, other)
    return out


def budget(placements, tris, spots):
    """Drawn triangles and instances seen from each spot (x, y): every kind's near version within its draw[0],
    middle one to mid_to, far version out to draw[1], nothing culled by the view direction (so a worst case: all round)."""
    out = {}
    for name, (cx, cy) in spots.items():
        near = far = inst = 0
        for k, v in placements.items():
            v = np.asarray(v)
            d = np.hypot(v[:, 0] - cx, v[:, 1] - cy)
            nr, fr = KINDS[k]["draw"]
            a = int((d < nr).sum())
            b = int(((d >= nr) & (d < KINDS[k].get("mid_to", nr))).sum())
            c = int((d < fr).sum()) - a - b
            near += a * tris[k][0] + b * (tris[k][1] or 0)
            far += c * tris[k][2]
            inst += a + b + c
        out[name] = (near, far, inst)
    return out


def budget_spots(ctx):
    """Where the scatter is heaviest to draw: the summit lookout, along the forest trail, the yard, the town."""
    trail = ctx.by_name["forest_trail"]
    spots = {"summit": tuple(ctx.nodes["summit"][:2]), "yard": (0.0, -60.0), "town": (-380.0, -330.0)}
    for s in (150, 300, 500, 700, 900, 1100):
        i = int(np.argmin(np.abs(trail.s - s)))
        spots[f"forest s{s}"] = tuple(trail.xy[i])
    return spots


def credits():
    """CREDITS.md lines: the Poly Haven models step 5 uses."""
    models = sorted({k["model"] for k in KINDS.values()})
    return [f"- `{m}` (model): https://polyhaven.com/a/{m} (CC0)" for m in models]


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    for attr in ("_scatter_plan", "_scatter_fields"):
        if hasattr(ctx, attr):
            delattr(ctx, attr)
    p = plan(ctx)
    del ctx._scatter_plan
    again = plan(ctx)
    check(all(np.array_equal(p[k], again[k]) for k in p) and p.keys() == again.keys(),
          "scatter: plan is deterministic (two runs equal)")
    total = sum(len(v) for v in p.values())
    for k, (lo, hi) in ((k, KINDS[k]["count"]) for k in KINDS):
        n = len(p.get(k, []))
        check(lo <= n <= hi, f"scatter: {k} count {n} within {lo}..{hi}")
    check(10_000 <= total <= 120_000, f"scatter: {total} placements in all")
    allp = np.concatenate([np.column_stack([v[:, :5], np.full(len(v), i)]) for i, v in enumerate(p.values())])
    names = list(p.keys())
    x, y, z, sc, kind_i = allp[:, 0], allp[:, 1], allp[:, 2], allp[:, 4], allp[:, 5].astype(int)
    kind = np.array(names)[kind_i]
    edges = road_edges(ctx, x, y)
    nearest = np.min(np.stack(list(edges.values())), axis=0)
    # The blocks cleared off the rock garden's track lie close beside it on purpose; every other road keeps its distance.
    garden = _zones()[2]
    heaps = np.concatenate(list(garden.boulders(ctx).values()))
    cleared = np.hypot(x[:, None] - heaps[:, 0], y[:, None] - heaps[:, 1]).min(1) < 0.01
    reach = np.array([max(KINDS[k]["solid"]["radii"][:2]) if k in ("rock_m", "rock_s") else 0.0 for k in names])[kind_i] * sc
    free = (edges[garden.ROAD] - reach)[cleared].min()
    check(cleared.sum() == len(heaps) and free >= 1.0,
          f"scatter: the rock garden's {len(heaps)} blocks leave {free:.2f} m free beside its shoulder")
    edges[garden.ROAD] = np.where(cleared, np.inf, edges[garden.ROAD])
    check(nearest.min() > 0, f"scatter: nothing on a carriageway, shoulder or pad ({nearest.min():.2f} m from the nearest edge)")
    worst = []
    for k in names:
        sel = kind == k
        e = {n: d[sel] for n, d in edges.items()}
        ok = _need(k, sc[sel], e)
        worst.append(f"{k} {nearest[sel].min():.1f}")
        check(ok.all(), f"scatter: {k} keeps its clearance from every road ({(~ok).sum()} too close)")
    print("        nearest road edge per kind (m): " + ", ".join(worst))
    trees = np.isin(kind, TREES)
    check((nearest[trees] >= TREE_CLEAR - 0.5).all(), f"scatter: tree trunks at least 2 m beyond every shoulder ({nearest[trees].min():.1f} m)")
    block, tall = zone_clear(ctx, x, y)
    from .zones import sights as along
    for tx, ty, *_ in along.trees(ctx):  # the tree through the carousel's roof is meant to stand there
        own = np.hypot(x - tx, y - ty) < 0.05
        block, tall = block & ~own, tall & ~own
    # And so are the blocks cleared off the rock garden's track.
    frame = garden.ps.Frame(ctx.by_name[garden.ROAD])
    s, o = ((heaps[:, :2] - frame.point(0, 0)) @ np.column_stack([frame.at(0.0)[2], frame.at(0.0)[3]])).T
    check((np.abs(o - garden.bypass_offset(s)) > 1.9).all(),
          f"scatter: the rock garden's {len(heaps)} blocks stand beside the way round it")
    block &= ~cleared
    check(not block.any(), f"scatter: nothing in the yard, apron, skid pad, rock garden, lookout, escape lane, "
                           f"buildings or posts ({block.sum()} in)")
    is_tall = np.array([KINDS[k]["tall"] for k in kind])
    check(not (tall & is_tall).any(), f"scatter: nothing tall near junctions, the slalom or in the lookout's view "
                                      f"({(tall & is_tall).sum()})")
    check(not (_junction_near(ctx, x, y) & ~np.isin(kind, COVER)).any(), "scatter: junctions clear of all but ground cover")
    inside = on_bend_inside(ctx, x[is_tall], y[is_tall])
    check(not inside.any(), f"scatter: nothing tall on the inside of bends under {SIGHT_RADIUS:.0f} m ({inside.sum()})")
    # The hairpins on their own: nothing tall between a hairpin's legs within 25 m of its apex.
    sw = ctx.by_name["switchbacks"]
    from .zones import mountain_kit as kit
    apex = []
    for a, b in kit.runs(sw.piece % 2 == 1):
        apex.append(sw.xy[(a + b) // 2])
    apex = np.array(apex)
    tall_xy = np.column_stack([x[is_tall], y[is_tall]])
    dmin = np.sqrt(((tall_xy[:, None, :] - apex[None, :, :]) ** 2).sum(-1)).min()
    check(dmin > 12.0 + 3.0, f"scatter: hairpin apexes clear of anything tall ({dmin:.1f} m to the nearest)")
    # Land, sea and slopes.
    g = ctx.ground.grid
    coast = g.sample(ctx.ground.coast, x, y)
    check((coast < COAST + 0.5).all() and (z > SEA_Z - 0.3).all(),
          f"scatter: nothing in the sea ({coast.max():.1f} m from the coast at the most, lowest base {z.min():.2f} m)")
    slope = g.sample(terrain.slope(g), x, y)
    lim = np.array([SLOPE_MAX[k] for k in kind])
    check((slope < lim + 0.15).all(), f"scatter: nothing on ground steeper than its kind allows "
                                     f"({(slope >= lim + 0.15).sum()} over)")
    # The forest trail's mask, for everything solid near the trail.
    forest = _zones()[0]
    trail = ctx.by_name[forest.ROAD]
    solidish = ~np.isin(kind, COVER)
    near_trail = solidish & (edges[forest.ROAD] < FOREST_REACH)
    ok = forest.tree_clear(ctx, x[near_trail], y[near_trail])
    check(ok.all(), f"scatter: everything near the forest trail passes forest.tree_clear ({(~ok).sum()} fail)")
    # The trail reads as a forest: trees within 15 m of its shoulder along most of its length.
    tree_xy = np.column_stack([x[trees], y[trees]])
    sample = trail.xy[::10]
    d = np.sqrt(((sample[:, None, :] - tree_xy[None, :, :]) ** 2).sum(-1))
    within = (d < 15.0 + trail.kind["width"] / 2).sum(1)
    share = (within >= 3).mean()
    check(share > 0.7, f"scatter: forest trail lined with trees ({100 * share:.0f} % of it has 3+ trees within 15 m)")
    # The drawing budget (TEST_DRIVE 8.4), as information: see budget().
    tris = triangles()
    if tris:
        b = budget(p, tris, budget_spots(ctx))
        worst = max(b, key=lambda n: b[n][0] + b[n][1])
        for n, (a, f, i) in b.items():
            print(f"        draw from {n}: near and middle {a / 1e6:.2f} M + far {f / 1e6:.2f} M triangles, {i} instances")
        a, f, i = b[worst]
        check(a + f < 2.5e6, f"scatter: worst view ({worst}) draws {(a + f) / 1e6:.2f} M scatter triangles (< 2.5 M)")
    # Near and far (for trees, middle) versions the same size and on the same origin (from the model cache; skipped if not made).
    from . import scatter_assets
    metas = {k: scatter_assets.cached(k, KINDS[k]) for k in KINDS}
    if all(metas.values()):
        worst = {k: lod_mismatch(m[1]) for k, m in metas.items()}
        k = max(worst, key=worst.get)
        check(worst[k] <= 0.10, f"scatter: far versions match their near versions' boxes (worst {k}, {100 * worst[k]:.1f} %)")
        low = {k: m[1]["far_bbox"][0][2] - m[1]["near_bbox"][0][2] for k, m in metas.items()}
        check(all(abs(v) < 0.02 for v in low.values()), "scatter: far versions stand on the same base as near ones")
        for what, key in (("middle versions", "mid_match"), ("far pictures", "far_match")):
            off = {k: max(abs(v) for v in m[1][key]) for k, m in metas.items() if key in m[1]}
            k = max(off, key=off.get)
            check(off[k] <= 0.10, f"scatter: trees' {what} keep their near version's silhouette and brightness "
                                  f"(worst {k}, {100 * off[k]:.1f} %)")
    else:
        print("  skip  scatter: near/far boxes (models not reduced yet: run build.py)")
    # Collision sizes for everything solid; draw distances for every kind.
    check(all(KINDS[k]["solid"] is None or KINDS[k]["solid"]["shape"] in ("cylinder", "ellipsoid", "box")
              for k in KINDS) and all(KINDS[k]["solid"] for k in TREES), "scatter: trees and rocks carry a collision shape")
