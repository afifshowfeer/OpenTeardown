"""Checks the world against its design (docs/TEST_DRIVE.md section 3). Run headless after any change:

    blender --background --factory-startup --python models/vehicles/aster-a1/world/check.py

Exits with an error, listing what failed, if any check does not hold.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

from wb import geom, layout, network, terrain, zones  # noqa: E402

ONLY = sys.argv[sys.argv.index("--") + 1].split(",") if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1 else None

failures = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        failures.append(what)


roads, nodes, problems = network.build(strict=False)
by = {r.name: r for r in roads}
check(not problems, "every road arrives at its junction's height" + (f": {problems}" if problems else ""))

# Zone figures the lessons depend on.
hc = by["hill_climb"]
g = geom.grades(hc.z, hc.s)
check(0.215 <= g.max() <= 0.225, f"hill climb's steepest grade is 22 % ({100 * g.max():.1f} %)")
check(0.075 <= g[:200].min() <= 0.085, f"hill climb starts at 8 % ({100 * g[:200].min():.1f} %)")
check(abs(nodes["summit"][2] - 140) < 0.05, "summit at 140 m")
sw = by["switchbacks"]
check(int(sw.piece.max() + 1) // 2 == 7, "seven hairpins")
r = geom.curvature_radius(sw.xy)
check(11.0 <= np.min(r[np.isfinite(r)]) <= 12.5, f"hairpins of 12 m radius ({np.min(r):.1f} m)")
ls = by["long_straight"]
check(abs(ls.length - 1000) < 1 and np.ptp(ls.z) < 0.01, "long straight is 1 km and flat")
rd = by["ridge_descent"]
gd = geom.grades(rd.z, rd.s)
check(abs(gd.min() + 0.14) < 0.015, f"ridge descent at 14 % ({100 * gd.min():.1f} %)")
for name, r in by.items():
    if name == "switchbacks":
        continue
    rad = geom.curvature_radius(r.xy)
    check(np.min(rad) > 9.0, f"{name}: no bend tighter than 9 m ({np.min(rad):.1f} m)")

# The ground.
ground = terrain.build(roads, nodes)
h = ground.grid.height
check(np.isfinite(h).all(), "ground has no holes")
s = terrain.slope(ground.grid)
check(s.max() < 4.0, f"nothing steeper than 400 % ({100 * s.max():.0f} %)")
for name, r in by.items():
    gz = ground.grid.sample(h, r.xy[:, 0], r.xy[:, 1])
    err = np.abs(gz - (r.z - terrain.UNDER)).max()
    check(err < 0.12, f"{name}: ground right under the road ({err:.2f} m off)")
    check(r.z.min() > 2.0, f"{name}: above the sea ({r.z.min():.1f} m)")
for flat in layout.FLATS:
    cx, cy = flat["centre"]
    # The middle half of the area: its edges blend into the roads leaving it, which climb away.
    pts = np.random.default_rng(1).uniform(-0.25, 0.25, (300, 2)) * flat["rect"] + (cx, cy)
    gz = ground.grid.sample(h, pts[:, 0], pts[:, 1])
    off = ground.grid.sample(ground.road_dist - ground.road_edge, pts[:, 0], pts[:, 1])
    level = (gz - terrain.flat_height(flat, pts[:, 0], pts[:, 1]))[off > 3]
    check(np.ptp(level) < 0.5, f"{flat['name']} follows its plane ({np.ptp(level):.2f} m of variation)")

# The zones' own checks (their ground edits applied first, as build.py does).
zctx = zones.context(roads, nodes, ground)
zones.shape_ground(zctx, ONLY)
zones.checks(zctx, check, ONLY)

# Step 5's own checks (wb/scatter.py, when present): placements worked out without Blender.
import importlib.util  # noqa: E402
scatter = importlib.import_module("wb.scatter") if importlib.util.find_spec("wb.scatter") else None
if scatter is not None and hasattr(scatter, "checks"):
    scatter.checks(zctx, check)

# What the game reads. WB_EXPORT_DIR points the checks at another export (a trial build's --out).
out = os.environ.get("WB_EXPORT_DIR") or os.path.join(HERE, "export")


def game_reads(out):
    head = json.load(open(os.path.join(out, "height.json"), encoding="utf-8"))
    n = head["size"][0] * head["size"][1]
    from wb import export
    with open(os.path.join(out, "height.bin"), "rb") as f:
        got = export.unpacked(f.read(), *head["size"][::-1])
    check(got.size == n and np.abs(head["min"] + got * head["step"] - h).max() <= head["step"] / 2 + 1e-9, "height.bin unpacks to the ground itself, within half a step")
    data = json.load(open(os.path.join(out, "roads.json"), encoding="utf-8"))
    check(len(data["roads"]) == len(roads) and {r["name"] for r in data["roads"]} == set(by),
          "roads.json has every road")
    if not os.path.exists(os.path.join(out, "world.json")):
        print("  skip  world.json not written yet (step 7's bake: run build.py)")
        return
    from wb import bake_gltf, bake_terrain
    world = json.load(open(os.path.join(out, "world.json"), encoding="utf-8"))
    files = world["files"]
    bad = [f for f, size in files.items()
           if not os.path.exists(os.path.join(out, f)) or os.path.getsize(os.path.join(out, f)) != size]
    check(not bad and len(files) > 10, f"world.json: its {len(files)} files exist at their sizes"
                                       + (f" ({bad[:3]})" if bad else ""))
    glbs = [f for f in files if f.endswith(".glb")]
    broken, plain = [], []
    for f in glbs:
        try:
            doc, total = bake_gltf.read_json(os.path.join(out, f))
            if total != files[f] or not doc.get("meshes"):
                broken.append(f)
            if "KHR_draco_mesh_compression" not in doc.get("extensionsRequired", []):
                plain.append(f)
        except (ValueError, OSError, json.JSONDecodeError):
            broken.append(f)
    check(not broken, f"world.json: its {len(glbs)} glb files parse" + (f" ({broken[:3]})" if broken else ""))
    check(not plain, f"glb files Draco-compressed ({len(plain)} not)")

    # The forest trail's dips and crests are in roads.json's heights (and the ground under them).
    fz = [m for m in zones.modules() if m.__name__.endswith(".forest")]
    if fz and (ONLY is None or "forest" in ONLY):
        forest = fz[0]
        tr = by[forest.ROAD]
        pts = np.array(next(r for r in data["roads"] if r["name"] == forest.ROAD)["points"])
        dz = pts[:, 2] - tr.z
        err = np.abs(dz - forest.waves(tr.s)).max()
        check(err < 0.002 and dz.max() > 0.39 and dz.min() < -0.39,
              f"roads.json: forest trail heights carry the dips and crests ({dz.min():+.2f}..{dz.max():+.2f} m, "
              f"{1000 * err:.1f} mm from forest.WAVES)")
        q, head = bake_terrain.load_heights(out)
        hgt = head["min"] + q * head["step"]
        g = terrain.Grid(-head["origin"][0], head["cell"])
        sel = (tr.s > 835) & (tr.s < 985)
        under = g.sample(hgt, pts[sel, 0], pts[sel, 1]) - (pts[sel, 2] - terrain.UNDER)
        check(np.abs(under).max() < 0.12, f"height.bin under the dips and crests: {terrain.UNDER} m below roads.json "
                                          f"({np.abs(under).max():.2f} m off)")
        tm = world.get("roads", {}).get("forest_trail_mesh_check")
        check(tm is not None and tm["max_dev_m"] < 0.005 and tm["rows"] > 50,
              f"forest trail mesh follows roads.json over the dips and crests ({tm})")
    else:
        print("  skip  forest zone not checked: roads.json's dips and crests")

    # Terrain chunks: LOD0 vertices are height.bin samples, seams are covered, the budget holds.
    tw = world["terrain"]
    q, head = bake_terrain.load_heights(out)
    qp = bake_terrain.pad(q, head)
    hp = head["min"] + qp * head["step"]
    chunks = {(c["i"], c["j"]): c for c in tw["chunks"]}
    check(len(chunks) == bake_terrain.N ** 2 and tw["chunk_m"] == bake_terrain.CHUNK,
          f"world.json: {len(chunks)} terrain chunks of {tw['chunk_m']} m")
    sk = np.zeros((bake_terrain.N, bake_terrain.N, 4), np.int64)
    for (i, j), c in chunks.items():
        sk[j, i] = np.rint(np.array(c["skirt"]) / head["step"]).astype(np.int64)
    # (a) Pure: the bake's own vertex arrays for a spread of chunks, placed by the node transforms in the files.
    worst, docs = 0.0, {}
    for (i, j) in [(12, 11), (11, 12), (3, 20), (20, 4), (16, 15), (7, 9), (12, 12)]:
        lod = chunks[(i, j)]["lods"][0]
        if lod["file"] not in docs:
            docs[lod["file"]] = bake_gltf.read_json(os.path.join(out, lod["file"]))[0]
        node = next(nd for nd in docs[lod["file"]]["nodes"] if nd["name"] == lod["node"])
        rows, cols, drop, _ = bake_terrain.chunk_mesh(qp, i, j, bake_terrain.STEPS[0] if not chunks[(i, j)]["flat"]
                                                      else bake_terrain.STEPS[-1], sk)
        pos, base = bake_terrain.local_positions(qp, i, j, rows, cols, drop)
        y = node["translation"][1] + pos[:, 1] * node["scale"][1]
        worst = max(worst, float(np.abs(y + drop * head["step"] - hp[rows, cols]).max()))  # skirts hang by drop
    check(worst < 1e-4, f"LOD0 chunks: vertex heights equal height.bin ({1000 * worst:.3f} mm, 7 chunks, pure arrays)")
    lossless = tw.get("draco_lossless_check") or {}
    check(lossless.get("mismatched_positions") == 0 and lossless.get("files", 0) >= 70,
          f"Draco gave back every terrain position unchanged ({lossless})")
    # (b) Decoded: one LOD0 page imported through Blender's glTF importer (Draco decoder) and compared.
    try:
        import bpy
        page = chunks[(12, 11)]["lods"][0]["file"]
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(out, page))
        got = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
        werr, nv = 0.0, 0
        for o in got:
            co = np.empty(len(o.data.vertices) * 3, np.float32)
            o.data.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3) @ np.array(o.matrix_world)[:3, :3].T + np.array(o.matrix_world)[:3, 3]
            r = np.rint(co[:, 1] + bake_terrain.HALF).astype(int)
            c = np.rint(co[:, 0] + bake_terrain.HALF).astype(int)
            top = np.abs(co[:, 2] - hp[r, c]) < 0.05  # skirt vertices hang below: compare the surface
            werr = max(werr, float(np.abs(co[top, 2] - hp[r[top], c[top]]).max()))
            nv += int(top.sum())
        check(len(got) >= 16 and werr < 5e-4, f"LOD0 page {page} decoded by Blender: {len(got)} chunks, {nv} vertices "
                                              f"within {1000 * werr:.3f} mm of height.bin")
    except (ImportError, RuntimeError, AttributeError) as e:
        print(f"  skip  decoding a terrain page in Blender ({e})")
    grids = bake_terrain.level_grids(qp, bake_terrain.pad(bake_terrain.near_roads(ground), head))
    margin = bake_terrain.seam_margin(grids, sk)
    check(margin > 0, f"terrain seams: every edge's skirt deeper than the largest gap between any two levels "
                      f"({margin * head['step'] * 1000:.0f} mm to spare at the tightest)")
    flat = bake_terrain.flat_chunks(grids)
    tris = bake_terrain.chunk_tris(flat)

    def land(x, y):
        r = np.clip(np.rint(y + bake_terrain.HALF).astype(int), 0, hp.shape[0] - 1)
        c = np.clip(np.rint(x + bake_terrain.HALF).astype(int), 0, hp.shape[1] - 1)
        return hp[r, c] > 0
    wt, wxy, _ = bake_terrain.worst_spot(tris, land)
    st, _, _ = bake_terrain.drawn([nodes["summit"][0]], [nodes["summit"][1]], tris)
    check(wt < bake_terrain.TRI_BUDGET and wt == world["budget"]["worst_spot"]["terrain_triangles"],
          f"terrain drawn from the worst spot {wxy}: {wt} triangles (< {bake_terrain.TRI_BUDGET}; summit {int(st[0])})")
    check(tw["levels"][-1]["band_m"] >= 1000, f"coarsest level drawn to {tw['levels'][-1]['band_m']:.0f} m")

    # Scatter: what was placed is what the plan places.
    sc_path = os.path.join(out, "scatter.json")
    if scatter is not None and os.path.exists(sc_path) and ONLY is None:
        sj = json.load(open(sc_path, encoding="utf-8"))["kinds"]
        p = scatter.plan(zctx)
        diff = {k: (len(p.get(k, [])), sj.get(k, {}).get("count")) for k in set(p) | set(sj)
                if len(p.get(k, [])) != sj.get(k, {}).get("count") or len(sj.get(k, {}).get("placements", [])) != len(p.get(k, []))}
        check(not diff, f"scatter.json: counts equal scatter.plan() in all {len(p)} kinds" + (f" ({diff})" if diff else ""))
        need = ("solid", "draw", "height", "tall", "near", "far")

        def drawn_far(k, v):
            """Past the near mesh: a far mesh, or a middle mesh and then pictures whose files are there."""
            if "impostor" not in v["far"]:
                return v["far"].get("node") == f"Scatter_{k}_far"
            i = v["far"]["impostor"]
            return (v.get("mid", {}).get("node") == f"Scatter_{k}_mid" and v.get("mid_to", 0) > v["draw"][0]
                    and all(os.path.exists(os.path.join(out, i[m])) for m in ("map", "normal")))
        miss = [k for k, v in sj.items() if any(f not in v for f in need)
                or v["near"]["node"] != f"Scatter_{k}" or not drawn_far(k, v)]
        check(not miss, f"scatter.json: every kind has solid, draw, height, tall, its near mesh and what follows it {miss}")
        nodes_in = {n.get("name") for n in bake_gltf.read_json(os.path.join(out, "scatter.glb"))[0]["nodes"]}
        gone = [v[p]["node"] for v in sj.values() for p in ("near", "mid", "far") if "node" in v.get(p, {})
                and v[p]["node"] not in nodes_in]
        check(not gone, f"scatter.glb holds every mesh scatter.json names {gone}")
    else:
        print("  skip  scatter.json against scatter.plan() (only with every zone, and a scatter export)")

    # Collision from the drawn model (task 10 phase 2, wb/collision.py, docs/collision/kinds.md).
    col_path = os.path.join(out, "collision.json")
    check(os.path.exists(col_path), "collision.json: the world build worked out collision from the drawn model")
    if os.path.exists(col_path):
        col = json.load(open(col_path, encoding="utf-8"))
        feats = json.load(open(os.path.join(out, "features.json"), encoding="utf-8"))["features"]
        from wb import collision as wbc
        fitted = wbc.read_bin(out)

        def sound(f):
            pts = np.array(f["points"], dtype=float)
            return len(pts) >= 3 and np.isfinite(pts).all() and np.isfinite([f["z0"], f["z1"]]).all() and f["z1"] > f["z0"] + 0.1
        bad = [f.get("from") for f in fitted if not sound(f)]
        check(len(fitted) == col["pieces"] and not bad, f"collision: {len(fitted)} pieces in collision.bin from {col['objects'].get('solid', 0)} "
              f"solid objects, every one a sound shape" + (f" ({bad[:3]})" if bad else ""))
        # Signs are solid only when they say so; the sights' animals keep their hand-written solids (`hand`, phase 3).
        live_hand = [f.get("name") or f["kind"] for f in feats if not f.get("fitted") and not f.get("hand")
                     and ((f["kind"] in ("solid", "wall", "barrier") and f.get("solid", True) is not False)
                          or (f["kind"] == "sign" and f.get("solid")))]
        # Phase 3: the sights fitted too, and what a car climbs on them as ground (collision.bin's tops).
        tops = getattr(wbc.read_bin, "tops", [])
        n_tops = sum(f.get("tops", 0) for f in feats if f["kind"] in ("collision", "collision_late"))
        sights_fit = sum(1 for f in fitted if not f["from"][0].isupper())
        check(sights_fit > 500 and col["objects"].get("sight", 0) >= 50, f"collision: the sights fitted to their models "
              f"({col['objects'].get('sight', 0)} objects, {sights_fit} pieces)")
        tops_ok = all(t["cols"] >= 1 and t["rows"] >= 1 and np.isfinite(t["z"]).any() and np.isfinite([t["x0"], t["y0"], t["z0"]]).all() for t in tops)
        check(len(tops) == n_tops and len(tops) >= 5 and tops_ok, f"collision: {len(tops)} climbable tops on the sights "
              f"(steps, plinths, bases), every one sound")
        animals = [f for f in feats if f.get("hand") and str(f.get("name", "")).startswith("sight_")]
        check(len(animals) >= 12, f"collision: the sights' {len(animals)} animals keep their own solids")
        check(not live_hand, f"collision: no hand-written solid left beside the fitted ones ({len(col['replaced'])} replaced, "
              f"{len(col['undrawn'])} with nothing drawn switched off)" + (f": {live_hand[:5]}" if live_hand else ""))
        if os.path.exists(sc_path):
            sj = json.load(open(sc_path, encoding="utf-8"))["kinds"]
            unfit = [k for k, v in sj.items() if v.get("solid") and "fit" not in v]
            check(not unfit, f"collision: every solid scatter kind fitted to its model {unfit}")


if os.path.isdir(out) and os.path.exists(os.path.join(out, "height.json")):
    game_reads(out)
else:
    print("  skip  export/ not built yet (run build.py)")

print(f"\n{len(failures)} failed" if failures else "\nall checks passed")
sys.exit(1 if failures else 0)
