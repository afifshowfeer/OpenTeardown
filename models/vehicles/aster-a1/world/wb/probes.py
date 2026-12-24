"""Probes (world step 8b): the height of what is actually drawn, read straight off the built Blender meshes, so the
game's ground model (src/world/terrain.ts) can be tested against it: what the tyre feels must equal what is drawn.

`write(out_dir)` runs after export.write has written roads.json and features.json into `out_dir` (it reads them to
know where to look) and needs the built scene in bpy. It casts rays straight down onto every drivable surface in the
WB_* collections: the terrain at its full 1 m detail, the road ribbons (as the zones rebuilt them), junction discs,
pads, kerbs and pavements, and the zones' drivable meshes (ramp, slabs, run-off, escape lane, lookout, bumps, corner
pavements, rocks, the forest trail's detail). Scatter, solids, signs, paint and drawn-only detail (cracks, patches,
loose stones, standing water) are left out, so a ray finds the top drivable surface.

Samples (about twenty thousand): along every road (centre, lanes, carriageway edges, shoulder edges) every few metres,
densely over every pothole, rock, rut, speed bump and table, the washboard, puddles, the ramp, kerbs, pads,
junctions, the arrester bed; random points on the land, a 10 m grid over the open land away from the roads, and points
on and across the terrain chunks' edges.

probes.json: {"header": {...}, "probes": [{"x", "y", "z", "object", "what"}, ...]} in build axes (X east, Y north,
Z up, metres). `what` names the category the point was chosen for (road, road_edge, shoulder, junction, pothole,
rock, ...); `object` the Blender object the ray hit.
"""

import json
import math
import os
import time

import numpy as np

SEED = 808
TOP = 1000.0  # rays start this high

# Collections whose every mesh is a drivable surface.
WHOLE = ("WB_Terrain", "WB_Roads_Surface", "WB_Roads_Junctions", "WB_Roads_Kerbs")
# Drivable meshes inside the zones' collections (the rest are signs, posts, walls, paint and drawn-only detail).
ZONE_SURFACES = (
    "Forest_TrailDetail", "Town_SpeedBumps", "Town_PavementCorners", "Town_CornerAprons", "Zone_Yard_Slabs",
    "Zone_Yard_Ramp", "Zone_Yard_Apron_Edge", "Zone_SkidPad_Runoff", "Mountain_EscapeLane_Bed",
    "Mountain_EscapeLane_mt_concrete_edge", "Mountain_Lookout_Park", "Mountain_Lookout_mt_concrete_edge",
    "Mountain_Lookout_mt_paving", "RockGarden_field", "Suspension_Humps",
)


# ---------------------------------------------------------------- what to sample

class _Road:
    """A road from roads.json as a continuous frame of arc length (linear between its 1 m samples)."""

    def __init__(self, r):
        p = np.asarray(r["points"], float)
        self.name, self.kind, self.r = r["name"], r["kind"], r
        self.xy, self.z, self.half = p[:, :2], p[:, 2], p[:, 3] / 2
        self.s = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(self.xy, axis=0).T))])
        t = np.gradient(self.xy, axis=0)
        self.t = t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
        self.sh = float(r["shoulder"])

    def at(self, s, o=0.0):
        s = np.asarray(s, float)
        x = np.interp(s, self.s, self.xy[:, 0])
        y = np.interp(s, self.s, self.xy[:, 1])
        tx = np.interp(s, self.s, self.t[:, 0])
        ty = np.interp(s, self.s, self.t[:, 1])
        n = np.maximum(np.hypot(tx, ty), 1e-9)
        lx, ly = -ty / n, tx / n
        return x + lx * o, y + ly * o

    def half_at(self, s):
        return np.interp(s, self.s, self.half)


def _ellipse_grid(c, a, b, yaw, scale, n):
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n))
    u, v = u.ravel() * a * scale, v.ravel() * b * scale
    ca, sa = math.cos(yaw), math.sin(yaw)
    return c[0] + u * ca - v * sa, c[1] + u * sa + v * ca


def _poly_grid(outline, step, rng, n_max=400):
    poly = np.asarray(outline, float)[:, :2]
    lo, hi = poly.min(0), poly.max(0)
    xs = np.arange(lo[0] + step / 2, hi[0], step)
    ys = np.arange(lo[1] + step / 2, hi[1], step)
    X, Y = np.meshgrid(xs, ys)
    X, Y = X.ravel(), Y.ravel()
    inside = np.zeros(X.shape, bool)
    x0, y0 = poly[-1]
    for x1, y1 in poly:
        crosses = (y1 > Y) != (y0 > Y)
        with np.errstate(divide="ignore", invalid="ignore"):
            xc = x0 + (Y - y0) * (x1 - x0) / (y1 - y0)
        inside ^= crosses & (X < xc)
        x0, y0 = x1, y1
    X, Y = X[inside], Y[inside]
    if len(X) > n_max:
        k = rng.choice(len(X), n_max, replace=False)
        X, Y = X[k], Y[k]
    return X, Y


def samples(roads_json, features_json, rng=None):
    """[(x, y, what)]: where to probe."""
    rng = rng or np.random.default_rng(SEED)
    out = []

    def add(x, y, what):
        for a, b in zip(np.ravel(x), np.ravel(y)):
            out.append((float(a), float(b), what))

    roads = {r["name"]: _Road(r) for r in roads_json["roads"]}
    for rd in roads.values():
        # Off the 1 m rows on purpose (every 5.3 m), so interpolation between rows is tested too.
        s = np.arange(1.3, rd.s[-1] - 1.0, 5.3)
        h = rd.half_at(s)
        add(*rd.at(s, 0.0), "road")
        for side in (-1, 1):
            add(*rd.at(s, side * h * 0.5), "road")
            add(*rd.at(s, side * (h - 0.05)), "road_edge")
            if rd.sh > 0:
                add(*rd.at(s, side * (h + rd.sh * 0.85)), "shoulder")
            # The verge apron past the shoulder (roads.APRON): the higher of it and the land.
            for past in (0.15, 0.5, 0.95):
                add(*rd.at(s, side * (h + rd.sh + past)), "verge")
            add(*rd.at(s, side * h * rng.uniform(0, 1, len(s))), "road")

    nodes = roads_json["nodes"]
    at = {}
    for r in roads_json["roads"]:
        at.setdefault(r["from"], []).append(r)
        at.setdefault(r["to"], []).append(r)
    for name, rs in at.items():
        if len(rs) < 2 or name.startswith(("yard_", "pad_")):
            continue
        x, y, _ = nodes[name]
        rad = max(_KIND_W[r["kind"]] / 2 + float(r["shoulder"]) for r in rs) + 1.5
        rr = np.sqrt(rng.uniform(0, 1, 60)) * rad * 0.97
        aa = rng.uniform(0, 2 * math.pi, 60)
        add(x + rr * np.cos(aa), y + rr * np.sin(aa), "junction")

    feats = features_json["features"]
    for f in feats:
        k = f.get("kind")
        if k == "pothole":
            add(*_ellipse_grid(f["centre"], *f["radii"], f["yaw"], 1.2, 7), "pothole")
        elif k == "rock":
            r = f["reach"]
            add(*_ellipse_grid(f["centre"], r, r, 0.0, 1.0, 6), "rock")
        elif k == "rock_field":
            # The rock crawl: all over it, and densely along both lines' wheel tracks.
            t = np.asarray(f["along"], float)
            left = np.array([-t[1], t[0]])
            o0, s0 = f["o0"], f["s0"]
            ni, nj = f["cells"]
            ss = s0 + rng.uniform(0, ni * f["step"], 2500)
            oo = o0 + rng.uniform(0, nj * f["step"], 2500)
            p = np.asarray(f["origin"]) + t * ss[:, None] + left * oo[:, None]
            add(p[:, 0], p[:, 1], "rock_field")
            for pts in f["lines"].values():
                q = np.asarray(pts, float)
                d = np.gradient(q, axis=0)
                n = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
                for side in (-0.765, 0.0, 0.765):
                    w = q + n * side
                    sl = (w - np.asarray(f["origin"])) @ t
                    keep = (sl > s0) & (sl < s0 + ni * f["step"])
                    add(w[keep, 0], w[keep, 1], "rock_line")
        elif k in ("speed_bump", "speed_table"):
            c, ax = np.asarray(f["centre"][:2]), np.asarray(f["axis"])
            lat = np.array([-ax[1], ax[0]])
            d = np.linspace(-f["length"] / 2 - 0.1, f["length"] / 2 + 0.1, 13)
            for o in np.linspace(-f["width"] / 2 + 0.1, f["width"] / 2 - 0.1, 5):
                p = c + np.outer(d, ax) + lat * o
                add(p[:, 0], p[:, 1], k)
        elif k == "rut":
            rd = roads[f["road"]]
            s0, s1 = f["s"]
            for s in np.linspace(s0 + 0.4, s1 - 0.4, 12):
                o = f["offset"] + np.linspace(-1, 1, 11) * (0.95 * f["width"] + f["sway"])  # the groove and its banks
                add(*rd.at(np.full(len(o), s), o), "rut")
        elif k == "washboard":
            rd = roads[f["road"]]
            s = np.arange(f["s_start"] + 0.37, f["s_end"], 0.53)
            add(*rd.at(s, 0.0), "washboard")
            h = rd.half_at(s)
            add(*rd.at(s, 0.6 * h * rng.uniform(-1, 1, len(s))), "washboard")
            add(*rd.at(s[::3], h[::3] + rd.sh * 0.5), "washboard")
        elif k == "puddle":
            add(*_ellipse_grid(f["centre"], *f["radii"], f["yaw"], 1.1, 9), "puddle")
        elif k == "mud":
            X, Y = _poly_grid(f["outline"], 0.8, rng, 40)
            add(X, Y, "mud")
        elif k in ("crest", "dip"):
            rd = roads[f["road"]]
            s = np.linspace(f["s_start"], f["s_end"], 21)
            add(*rd.at(s, 0.0), k)
            add(*rd.at(s, rd.half_at(s) * 0.7), k)
        elif k == "ramp":
            s = np.arange(0.1, f["profile"][-1][0], 0.6)
            ca, sa = math.cos(f["yaw"]), math.sin(f["yaw"])
            inner = f["width"] / 2
            for o in (0.0, -inner * 0.7, inner * 0.7, inner + 0.1, -(inner + 0.1)):
                add(f["origin"][0] + s * ca - o * sa, f["origin"][1] + s * sa + o * ca,
                    "ramp_kerb" if abs(o) > inner else "ramp")
        elif k == "kerb":
            p = np.asarray(f["points"], float)
            step = max(1, len(p) // 25)
            for i in range(0, len(p) - 1, step):
                a, b = p[i, :2], p[i + 1, :2]
                d = b - a
                L = np.hypot(*d)
                if L < 1e-6:
                    continue
                if "pavement_side" in f:
                    n = np.asarray(f["pavement_side"][i], float)
                    widths = (0.08, 0.6, 1.5, 2.3) if f.get("pavement_width") else (0.08,)
                else:
                    n = np.array([-d[1], d[0]]) / L * (1 if f["side"] == "left" else -1)
                    road = roads.get(f.get("road"))
                    widths = (0.08, f["width"] * 0.7)
                    if road is not None and road.kind == "street":
                        widths = (0.08, 0.6, 1.5, 2.3)
                m = (a + b) / 2
                for w in widths:
                    add(m[0] + n[0] * w, m[1] + n[1] * w, "kerb_top" if w <= f["width"] else "pavement")
        elif k == "slab" or (k == "pad" and "outline" in f):
            X, Y = _poly_grid(f["outline"], 1.3, rng, 120)
            add(X, Y, "pad")
        elif k == "arrester_bed":
            X, Y = _poly_grid(f["outline"], 1.1, rng, 300)
            add(X, Y, "arrester_bed")
    # The two pads of layout.PADS (not in features.json): the workshop yard and the skid pad.
    X, Y = rng.uniform(-29.5, 29.5, 150), rng.uniform(-79.5, -40.5, 150)
    add(X, Y, "pad")
    rr, aa = np.sqrt(rng.uniform(0, 1, 150)) * 44.5, rng.uniform(0, 2 * math.pi, 150)
    add(300 + rr * np.cos(aa), -285 + rr * np.sin(aa), "pad")
    rr, aa = rng.uniform(45.3, 55.8, 80), rng.uniform(0, 2 * math.pi, 80)
    add(300 + rr * np.cos(aa), -285 + rr * np.sin(aa), "runoff")

    # The land: random points over the island, and on and across the terrain chunks' 64 m edges.
    add(rng.uniform(-600, 600, 1200), rng.uniform(-600, 600, 1200), "land")
    # The open land off the roads (performance revamp phase 1, where the car fell into the void): a jittered 10 m grid,
    # kept only 10 m or more beyond every road's shoulder, so the hollows the build fills (terrain.way_out) and their
    # funnels are tested too.
    X, Y = np.meshgrid(np.arange(-595.0, 600.0, 10.0), np.arange(-595.0, 600.0, 10.0))
    X, Y = X.ravel() + rng.uniform(-4, 4, X.size), Y.ravel() + rng.uniform(-4, 4, X.size)
    near = np.zeros((240, 240), bool)  # 5 m cells over -600..600 that lie within shoulder + 10 m of a road
    for r in roads_json["roads"]:
        p = np.asarray(r["points"], float)
        reach = int(math.ceil((float(p[:, 3].max()) / 2 + float(r["shoulder"]) + 10.0) / 5.0)) + 1
        ix = np.clip(((p[:, 0] + 600) // 5).astype(int), 0, 239)
        iy = np.clip(((p[:, 1] + 600) // 5).astype(int), 0, 239)
        for dy in range(-reach, reach + 1):
            for dx in range(-reach, reach + 1):
                if dx * dx + dy * dy <= reach * reach:
                    near[np.clip(iy + dy, 0, 239), np.clip(ix + dx, 0, 239)] = True
    far = ~near[np.clip(((Y + 600) // 5).astype(int), 0, 239), np.clip(((X + 600) // 5).astype(int), 0, 239)]
    add(X[far], Y[far], "open_land")
    edges = -768.0 + 64.0 * np.arange(3, 22)
    for e in edges:
        y = rng.uniform(-560, 560, 8)
        for dx in (0.0, -0.03, 0.03):
            add(np.full(8, e + dx), y, "chunk_edge")
            add(y, np.full(8, e + dx), "chunk_edge")
    return out


_KIND_W = {"road": 6.5, "mountain": 6.0, "street": 7.0, "lane": 4.5, "track": 4.5, "straight": 8.0}


# ---------------------------------------------------------------- casting

def _surface_objects():
    import bpy
    objs = []
    for c in bpy.data.collections:
        if not c.name.startswith("WB_") or c.hide_render:
            continue
        whole = c.name in WHOLE
        for o in c.objects:
            if o.type != "MESH" or o.hide_render or o.get("drawn_only"):
                continue
            if whole or o.name in ZONE_SURFACES:
                objs.append(o)
    return objs


def _tree(objs):
    """One BVH over every drivable triangle (Blender's own triangulation), and the object of each triangle."""
    import bpy
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    verts, tris, owner = [], [], []
    base = 0
    for k, obj in enumerate(objs):
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        try:
            nv = len(me.vertices)
            co = np.empty(nv * 3, np.float32)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3).astype(np.float64)
            m = np.array(obj.matrix_world)
            co = co @ m[:3, :3].T + m[:3, 3]
            if obj.users_collection[0].name == "WB_Terrain":
                # The game draws the terrain from bake_terrain's chunks, whose triangles split every 1 m quad along
                # its first diagonal (corner 0 to 2: south-west to north-east). Blender's own triangulation flips
                # that diagonal on strongly twisted quads (rugged rock), so the quads are split here as the chunks are.
                quads = np.empty(len(me.polygons) * 4, np.int32)
                me.polygons.foreach_get("vertices", quads)
                q = quads.reshape(-1, 4)
                tv = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
            else:
                # Roads and zone objects reach the game through bake_objects.mesh_corners: Blender's triangles.
                me.calc_loop_triangles()
                tv = np.empty(len(me.loop_triangles) * 3, np.int32)
                me.loop_triangles.foreach_get("vertices", tv)
                tv = tv.reshape(-1, 3)
            nt = len(tv)
            if nt == 0:
                continue
            verts.append(co)
            tris.append(tv + base)
            owner.append(np.full(nt, k, np.int32))
            base += nv
        finally:
            ev.to_mesh_clear()
    V = np.vstack(verts)
    T = np.vstack(tris)
    return BVHTree.FromPolygons(V.tolist(), T.tolist(), all_triangles=True), np.concatenate(owner)


def write(out_dir, objs=None):
    """Casts the probes onto the built scene and writes out_dir/probes.json. Returns its path."""
    from mathutils import Vector
    t0 = time.time()
    with open(os.path.join(out_dir, "roads.json"), encoding="utf-8") as f:
        roads_json = json.load(f)
    with open(os.path.join(out_dir, "features.json"), encoding="utf-8") as f:
        features_json = json.load(f)
    pts = samples(roads_json, features_json)
    objs = objs or _surface_objects()
    tree, owner = _tree(objs)
    down = Vector((0.0, 0.0, -1.0))
    probes, missed = [], 0
    kinds = {}
    if os.path.exists(os.path.join(out_dir, "scatter.json")):
        with open(os.path.join(out_dir, "scatter.json"), encoding="utf-8") as f:
            kinds = json.load(f)["kinds"]
    from . import low_things
    lying = low_things.Lying(kinds)
    for x, y, what in pts:
        loc, _, idx, _ = tree.ray_cast(Vector((x, y, TOP)), down, 2 * TOP)
        if loc is None:
            missed += 1
            continue
        # A small stone, log or stump may lie there, which a wheel climbs.
        on = lying.over(x, y, loc.z)
        if on and what == "open_land":
            continue  # the low things have their own probes and rule (tests/lowThings.test.ts: steep sides, twigs)
        z, name = on or (loc.z, objs[int(owner[idx])].name)
        probes.append({"x": round(x, 4), "y": round(y, 4), "z": round(z, 4), "object": name, "what": what})
    # And points on many of those themselves.
    low = []
    for x, y, z, kind in low_things.probes(kinds, np.random.default_rng(SEED + 1)):
        under = tree.ray_cast(Vector((x, y, TOP)), down, 2 * TOP)[0]
        if under is not None and z > under.z + 0.01:
            z, name = lying.over(x, y, z + 1e-6) or (z, f"Scatter_{kind}")
            low.append({"x": round(x, 4), "y": round(y, 4), "z": round(z, 4), "object": name, "what": "low_thing"})
    header = {
        "note": "World step 8b (wb/probes.py): heights of the drawn, drivable meshes, ray-cast straight down in "
                "Blender. Test data for src/world/terrain.ts (tests/terrain.test.ts).",
        "axes": "X east, Y north, Z up (Blender); metres",
        "count": len(probes), "missed": missed,
        "objects": sorted({o.name for o in objs}),
        "categories": sorted({p["what"] for p in probes}),
        "seconds": round(time.time() - t0, 1),
    }
    path = os.path.join(out_dir, "probes.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"header": header, "probes": probes, "low_things": low}, f, separators=(",", ":"))
    print(f"[world]   probes: {len(probes)} points on {len(objs)} objects ({missed} missed) "
          f"in {time.time() - t0:.1f} s", flush=True)
    return path
