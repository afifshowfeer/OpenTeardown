"""World step 7: bake and export what the game draws (docs/TEST_DRIVE.md 3.5, 3.6 step 7, 8.4).

Called by export.write after height.bin, surface.png, roads.json, features.json and atmosphere.json are written.
Adds to the export folder:

  terrain/lod{0,1}_<pi>_<pj>.glb   terrain chunks, finest two levels, in 256 m pages (bake_terrain.py)
  terrain/lod{2,3,4}.glb           coarser levels, whole island; terrain/lod4_pages.glb: the coarsest by page
  textures/*.ktx2                  every texture, shared by name between ground, objects and scatter (compressed
                                   for the graphics chip, with mipmaps); textures/half/*.ktx2: half size, for phones
  objects.glb                      roads, zone objects and the sea, merged by material and 256 m tile
  scatter.glb, scatter.json        every scatter kind's near and far mesh; the placements per kind
  sights.json, sights_*.glb        what stands along the roads (bake_sights.py)
  world.json                       the manifest: files and sizes, chunk index, axes, LOD bands, draw distances,
                                   budget (triangles and draw calls from the worst spot), atmosphere reference

Meshes are Draco-compressed by bake_compress.mjs (task 1's gltf-transform pipeline), textures made by
bake_textures.mjs (Basis Universal in WebAssembly, `npm install` brings it). The bake needs Node.
"""

import importlib
import json
import os
import shutil
import subprocess
import time

import numpy as np

from . import bake_gltf, bake_terrain

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # world/
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
COMPRESS = os.path.join(HERE, "bake_compress.mjs")
TEXTURES = os.path.join(HERE, "bake_textures.mjs")
# Draco settings. Terrain: lossless (see bake_terrain). Objects: 20 bits over a tile of about 256 m is 0.25 mm,
# well under road paint's 4 mm lift and the signs' 1-2 mm layers. Scatter sources are small: 14 bits as task 1.
# The pieces on the ground are one material, so a tile of them holds everything from a street to a bed of stones: smaller
# tiles, so that less is drawn that is out of sight.
GROUND_TILE = 128.0
OBJECT_BITS = {"POSITION": 20, "NORMAL": 10, "TEXCOORD": 16, "COLOR": 8, "GENERIC": 14}
FAR_BITS = {"POSITION": 13, "NORMAL": 7, "TEXCOORD": 11, "COLOR": 8, "GENERIC": 11}  # seen from 30 m and more
SCATTER_BITS = {"POSITION": 14, "NORMAL": 10, "TEXCOORD": 12, "COLOR": 8, "GENERIC": 12}
SCATTER_RES = 512
GROUND_FILE = "scatter_ground.bin"
GROUND_STEP, GROUND_LEVELS = 0.05, (2, 4, 8)  # m a unit; the terrain levels (their steps in metres) it is written for
FAR_FILE = "objects_far.glb"  # thinned copies, for the Light level only (bake_far.py)
OBJECT_DRAW = 1000.0  # objects are drawn as far as the coarsest terrain
CAR_PACK_MB = 3.0  # task 1's model.glb after Draco, for the download total (an assumption, not measured here)


def _log(msg):
    print(f"[world]   bake: {msg}", flush=True)


# ---------------------------------------------------------------- the forest trail's dips and crests

def road_waves(roads, features):
    """{road name: dz per centreline point} from the dip and crest features (forest.WAVES: raised-cosine bumps,
    20 m, +-0.4 m), which move the forest trail's surface: the rebuilt trail mesh carries them, so roads.json must
    too. The features are marked as already in roads.json (they were to be added by the game before step 7).
    Nothing changes when the forest zone was not built (no such features)."""
    by = {r.name: r for r in roads}
    out = {}
    for f in features:
        if f.get("kind") not in ("dip", "crest") or f.get("road") not in by or f.get("profile") != "raised_cosine":
            continue
        r = by[f["road"]]
        t = np.clip(np.abs(r.s - f["s_centre"]) / (f["length"] / 2), 0, 1)
        out[r.name] = out.get(r.name, 0.0) + f["dz"] * (0.5 + 0.5 * np.cos(np.pi * t))
        f["in_roads_json"] = True
        f["formula"] = ("dz(s) = dz * (1 + cos(2*pi*(s - s_centre)/length))/2 for |s - s_centre| <= length/2; "
                        "ALREADY INCLUDED in roads.json's heights (step 7): do not add it again")
    return out


# ---------------------------------------------------------------- objects and scatter (Blender)

def _default_material():
    return {"name": "WB_default", "base": np.array([0.8, 0.8, 0.8]), "rough": 0.5, "metal": 0.0, "images": {},
            "coord": "UV", "scale": 1.0, "box": False, "attr": None, "alpha": None, "emissive": None,
            "double": False, "surface": None}


def _objects(out_dir, pieces):
    """objects.glb: every mesh of WB_Roads_*, WB_Zone_* and WB_Sea, merged by glTF material and 256 m tile.
    What lies on the ground (surfaces.PIECES: roads, shoulders, junctions) is one material, WB_ground, drawn by the
    game's ground shader from its own attributes (bake_ground.py), in tiles of GROUND_TILE; loose stones and rocks of it are WB_ground_standing.
    Plain-colour Blender materials (no texture, no emission) share one glTF material, or one for metal (the game
    gives metal another sky map), their colours carried by COLOR_0 and their roughness and metalness by _SURF:
    dozens of sign and paint colours cost one draw per tile."""
    import bpy
    from . import bake_far, bake_ground, bake_objects as bo, surfaces
    try:
        storey = importlib.import_module("wb.zones.town").STOREY
    except (ModuleNotFoundError, AttributeError):
        storey = None
    glb = bake_gltf.Glb()
    groups, seen, read = {}, set(), {}
    colls = [c for c in bpy.data.collections
             if (c.name.startswith("WB_Roads") or c.name.startswith("WB_Zone_") or c.name == "WB_Sea")
             and not c.hide_render]

    def describe(mat):
        name = mat.name if mat else "WB_default"
        if name not in read:
            d = bo.read_material(mat) if mat else _default_material()
            facade = bool(storey) and name.startswith("WB_town_facade")
            plain = not d["images"] and d["alpha"] is None and d["attr"] is None and d["emissive"] is None \
                and not facade
            key = ("WB_plain_metal" if d["metal"] > 0.3 else "WB_plain") if plain else name
            read[name] = (d, key, plain)
        return read[name]

    for coll in sorted(colls, key=lambda c: c.name):
        for obj in coll.objects:
            if obj.type != "MESH" or obj.hide_render or obj.name in seen:
                continue
            seen.add(obj.name)
            c = bo.mesh_corners(obj)
            if c is None:
                continue
            cen = c["pos"].reshape(-1, 3, 3).mean(1)
            tx = np.floor((cen[:, 0] + bake_terrain.HALF) / bo.TILE).astype(int)
            ty = np.floor((cen[:, 1] + bake_terrain.HALF) / bo.TILE).astype(int)
            sea = coll.name == "WB_Sea"
            on_ground = None
            if any(m is not None and m.name in surfaces.PIECES for m in c["slots"]):
                on_ground = pieces.attributes(obj, c)
            if sea:  # the sea is one node of its own, whatever its size
                tx[:], ty[:] = -99, -99
            for mi in np.unique(c["mat"]):
                mat = c["slots"][mi] if mi < len(c["slots"]) else None
                d, key, plain = describe(mat)
                if sea:
                    key, plain = d["name"], False
                lies = d["name"] in surfaces.PIECES
                if lies:
                    rough = "WB_ground_rough" if obj.name.startswith(surfaces.ROUGH) else "WB_ground"
                    key, plain = "WB_ground_standing" if d["name"] in surfaces.STANDING else rough, False
                px, py = (np.floor((cen[:, :2] + bake_terrain.HALF) / GROUND_TILE).astype(int).T if lies or key == "WB_plain" else (tx, ty))
                for t in set(zip(px[c["mat"] == mi].tolist(), py[c["mat"] == mi].tolist())):
                    sel = (c["mat"] == mi) & (px == t[0]) & (py == t[1])
                    corner = np.repeat(sel, 3)
                    n = int(corner.sum())
                    cols = {k: v[corner] for k, v in c["cols"].items()}
                    if plain:
                        cols["__base"] = np.tile(np.r_[np.clip(d["base"], 0, 1), 1.0], (n, 1))
                        cols["__surf"] = np.tile([float(np.clip(d["rough"], 0, 1)), float(d["metal"])], (n, 1))
                    part = {"pos": c["pos"][corner], "nrm": c["nrm"][corner], "local": c["local"][corner],
                            "uv": None if c["uv"] is None else c["uv"][corner], "cols": cols}
                    if lies:
                        part.update(zip(("road", "along", "kind"), (a[corner] for a in on_ground)))
                        if key != "WB_ground":
                            part["detail"] = on_ground[3][corner]
                    g = groups.setdefault((key, t), {"parts": [], "objects": set(), "collections": set(),
                                                     "materials": set(), "d": d, "plain": plain, "ground": lies})
                    g["parts"].append(part)
                    g["objects"].add(obj.name)
                    g["collections"].add(coll.name)
                    g["materials"].add(d["name"])
    made = {}
    nodes = []
    tris = 0
    far, heavy, far_tris = bake_gltf.Glb(), [], 0
    for (key, t), g in sorted(groups.items()):
        if key not in made:
            if g["ground"]:
                idx = glb.material(key, {"pbrMetallicRoughness": {"baseColorFactor": [0.15, 0.14, 0.12, 1],
                                                                  "metallicFactor": 0.0, "roughnessFactor": 0.95},
                                         "extras": {"ground": "drawn by the game's ground shader: see world.json ground"}})
                made[key] = (idx, None, None, None, None, None)
            elif g["plain"]:
                d = dict(g["d"], name=key, base=np.ones(3), attr="__base", surface=None)
                idx = glb.material(key, {"pbrMetallicRoughness": {
                    "baseColorFactor": [1, 1, 1, 1], "metallicFactor": float(d["metal"]),
                    "roughnessFactor": float(np.clip(d["rough"], 0, 1))},
                    "extras": {"vertex_colour": "COLOR_0 is the colour of each merged Blender material",
                               "vertex_surface": "_SURF is its roughness and metalness"}})
                made[key] = (idx, (1.0, 1.0), "UV", False, "__base", False)
            else:
                d = g["d"]
                idx, uvscale, coord, box = bo.gltf_material(glb, d, storey)
                textured = bool(d["images"]) or (bool(storey) and key.startswith("WB_town_facade"))
                made[key] = (idx, uvscale, coord, box, d["attr"], textured)
        idx, uvscale, coord, box, attr, textured = made[key]
        if g["ground"]:
            attrs, ind = bake_ground.primitive(g["parts"])
        else:
            attrs, ind = bo.build_primitive(g["parts"], uvscale, coord, box, attr, textured,
                                            "__surf" if g["plain"] else None)
        name = f"{key}|{t[0]}_{t[1]}" if t != (-99, -99) else "Sea"
        mesh = glb.mesh(name, [{"attributes": attrs, "indices": ind, "material": idx}])
        lo, hi = attrs["POSITION"].min(0), attrs["POSITION"].max(0)
        glb.node(name, mesh, extras={"tile": list(t), "tile_m": GROUND_TILE if g["ground"] or key == "WB_plain" else bo.TILE, "collections": sorted(g["collections"]),
                                     "materials": sorted(g["materials"]), "objects": sorted(g["objects"])})
        nodes.append({"name": name, "material": key, "tris": int(len(ind)),
                      "bounds_gltf": [[round(float(x), 2) for x in lo], [round(float(x), 2) for x in hi]]})
        tris += len(ind)
        if key in bake_far.KEEP and len(ind) > bake_far.LEAST:
            heavy.append((name, key, (attrs, ind, bake_far.KEEP[key])))
    for (name, key, _), (a2, i2) in zip(heavy, bake_far.thin_all([h[2] for h in heavy])):
        far_made = far.material(key, {})  # the game draws it with the whole one's material
        far.node(name, far.mesh(name, [{"attributes": a2, "indices": i2, "material": far_made}]))
        far_tris += len(i2)
    path = os.path.join(out_dir, "objects.glb")
    glb.write(path)
    far.write(os.path.join(out_dir, FAR_FILE))
    return path, {"far": {"file": FAR_FILE, "triangles": int(far_tris)}, "nodes": nodes, "triangles": int(tris), "materials": len(made), "draws": len(nodes),
                  "blender_materials": len(read), "objects": len(seen)}


def _standing(kinds, hp, grids, step, lo):
    """How far the ground the game draws lies above (+) or below each placement at terrain levels 1 to 3, as signed bytes:
    coarse levels cut corners, and stones on a steep slope hung in the air by a metre. [kind's placements][level]."""
    out = []
    for e in kinds.values():
        p = np.array([r[:2] for r in e["placements"]]).reshape(-1, 2) + bake_terrain.HALF
        for_kind = []
        for s in GROUND_LEVELS:
            q = np.clip(p / s, 0, (hp.shape[0] - 1) / s - 1e-6)
            i, (a, b) = q.astype(int), (q % 1.0).T
            g = lambda dx, dy: lo + step * grids[s][(i[:, 1] + dy) * s, (i[:, 0] + dx) * s]
            drawn = (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b
            q1 = np.clip(p, 0, hp.shape[0] - 1 - 1e-6)
            i, (a, b) = q1.astype(int), (q1 % 1.0).T
            h = lambda dx, dy: hp[i[:, 1] + dy, i[:, 0] + dx]
            true = (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b
            for_kind.append(drawn - true)
        out.append(np.stack(for_kind, 1))
    return np.clip(np.rint(np.concatenate(out) / GROUND_STEP), -127, 127).astype(np.int8)


def _scatter(out_dir, placements):
    import bpy
    from . import bake_objects as bo, low_things
    importlib.reload(low_things)
    scatter = importlib.import_module("wb.scatter")
    from . import scatter_assets
    glb = bake_gltf.Glb()
    kinds = {}
    for k, rows in placements.items():
        recipe = scatter.KINDS[k]
        entry = {"count": len(rows), "solid": recipe["solid"], "draw": list(recipe["draw"]),
                 "height": recipe["height"], "tall": recipe["tall"], "crown": recipe["crown"]}
        if "mid_to" in recipe:
            entry["mid_to"] = recipe["mid_to"]
            arrays, meta = scatter_assets.cached(k, recipe)
            entry["far"] = {"triangles": 2, "materials": 1, "impostor": {
                **meta["impostor"],
                "map": bo.store(f"impostor_{k}", arrays["impostor_colour"][::-1] / 255.0, "cutout"),
                "normal": bo.store(f"impostor_{k}_nor", arrays["impostor_normal"][::-1] / 255.0, "data")}}
        for lod, oname in (("near", f"Scatter_{k}"), ("mid", f"Scatter_{k}_mid"), ("far", f"Scatter_{k}_far")):
            obj = bpy.data.objects.get(oname)
            if obj is None:
                continue
            c = bo.mesh_corners(obj, world=False)
            prims, t = [], 0
            for mi in np.unique(c["mat"]):
                mat = c["slots"][mi]
                d = bo.read_material(mat)
                # Scatter textures: foliage cards' colour and alpha at 1k, every other map at 512 (a tree is a
                # few hundred pixels tall on screen within its 60 m near distance; a rock much less).
                d["res_base"] = 1024 if d["alpha"] is not None else SCATTER_RES
                d["res_maps"] = SCATTER_RES
                idx, uvscale, coord, box = bo.gltf_material(glb, d)
                corner = np.repeat(c["mat"] == mi, 3)
                part = {"pos": c["pos"][corner], "nrm": c["nrm"][corner], "local": c["local"][corner],
                        "uv": None if c["uv"] is None else c["uv"][corner],
                        "cols": {n: v[corner] for n, v in c["cols"].items()}}
                # A crown's inner shade (impostor.Crown) goes out as the vertex colour.
                attr = "wb_shade" if "wb_shade" in c["cols"] else None
                attrs, ind = bo.build_primitive([part], uvscale, coord, box, attr, bool(d["images"]))
                prims.append({"attributes": attrs, "indices": ind, "material": idx})
                t += len(ind)
            mesh = glb.mesh(oname, prims)
            glb.node(oname, mesh, extras={"kind": k, "lod": lod, "triangles": t})
            entry[lod] = {"node": oname, "triangles": t, "materials": len(prims)}
        entry["placements"] = [[round(float(r[0]), 2), round(float(r[1]), 2), round(float(r[2]), 2),
                                round(float(r[3]), 2), round(float(r[4]), 2),
                                *(round(float(v), 2) for v in r[5:] if abs(r[5]) + abs(r[6]) > 1e-3)] for r in rows]
        top = low_things.top(k, bpy.data.objects[f"Scatter_{k}"])
        if top:
            entry["top"] = top
        kinds[k] = entry
    path = os.path.join(out_dir, "scatter.glb")
    glb.write(path)
    data = {
        "axes": "X east, Y north, Z up (Blender); metres",
        "placement": "[x, y, z, yaw, scale] or [.., ux, uy], the up axis leant over that way (a wall along a slope, a tree "
                     "bent by the wind): build axes; yaw in radians about +Z (in glTF axes: about +Y by the same "
                     "angle); uniform scale. The mesh's origin goes at (x, y, z).",
        "meshes": "scatter.glb: node Scatter_<kind> (near), Scatter_<kind>_mid (trees and the bush) and "
                  "Scatter_<kind>_far (the rest), each at the origin, glTF axes",
        "draw": "[near, far]: draw the near mesh within draw[0] m of the camera, the far version out to draw[1] m; with "
                "mid_to, the middle mesh from draw[0] to mid_to",
        "impostor": "far.impostor: an upright rectangle turned to the camera, half_width by half_height / cos(rows_deg[-1]) "
                    "either side of `middle` up the axis. map and normal hold `views` pictures across (picture k seen from "
                    "azimuth k * 360 / views, from +X towards +Y) and one row per entry of rows_deg (degrees above the "
                    "horizon); normals are object space, glTF axes (wb/impostor.py)",
        "solid": "collision shape at scale 1 (multiply by the placement's scale), build axes, rotated by yaw; None: "
                 "drive through it (docs/TEST_DRIVE.md 4.7)",
        "top": "kinds some of which are under low_m high: those are ground to a tyre, not solids. mm: the near mesh's height "
               "over its origin at scale 1, size[0] points along its x by size[1] along y, step metres apart from origin "
               "(wb/low_things.py)",
        "materials": "foliage is alpha-tested (alphaMode MASK, cutoff 0.5, double-sided); extras.crown: leaves whose "
                     "normals are the crown's, the same from both sides, with the inner shade in COLOR_0",
        "kinds": kinds,
    }
    with open(os.path.join(out_dir, "scatter.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))
    return path, kinds


def _trail_mesh_check(roads, features):
    """The rebuilt forest trail mesh against roads.json's new heights: its middle column, row by row, over the
    dips and crests (the carriageway's crown is a constant offset there, taken out)."""
    import bpy
    waves = road_waves(roads, [dict(f) for f in features])
    if not waves:
        return None
    name = next(iter(waves))
    road = next(r for r in roads if r.name == name)
    obj = bpy.data.objects.get(f"Road_{name}")
    if obj is None or len(obj.data.vertices) % len(road.xy):
        return None
    n = len(road.xy)
    cols = len(obj.data.vertices) // n
    co = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(n, cols, 3) @ np.array(obj.matrix_world)[:3, :3].T + np.array(obj.matrix_world)[:3, 3]
    mid = co[:, cols // 2]
    sel = np.flatnonzero(np.abs(waves[name]) > 1e-6)
    want = road.z[sel] + waves[name][sel]
    off = mid[sel, 2] - want
    across = np.hypot(*(mid[sel, :2] - road.xy[sel]).T).max()
    return {"road": name, "rows": int(len(sel)), "crown_m": round(float(np.median(off)), 4),
            "max_dev_m": round(float(np.abs(off - np.median(off)).max()), 4), "centre_offset_m": round(float(across), 3),
            "dz_range_m": [round(float(waves[name].min()), 3), round(float(waves[name].max()), 3)]}


# ---------------------------------------------------------------- compression

def _node(script, out_dir, jobs):
    """Runs a Node step on `jobs`; returns its report, or None if it failed."""
    node = shutil.which("node")
    if node is None:
        _log(f"node not found: {os.path.basename(script)} not run")
        return None
    tmp = os.path.join(out_dir, "_bake_jobs.json")
    rep = os.path.join(out_dir, "_bake_report.json")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"jobs": jobs}, f)
    try:
        r = subprocess.run([node, script, tmp, rep], cwd=REPO, capture_output=True, text=True, timeout=1800)
        if r.returncode != 0:
            _log(f"{os.path.basename(script)} failed: " + (r.stderr or r.stdout)[-2000:])
            return None
        _log(r.stdout.strip())
        with open(rep, encoding="utf-8") as f:
            return json.load(f)
    finally:
        for p in (tmp, rep):
            if os.path.exists(p):
                os.remove(p)


# ---------------------------------------------------------------- budget

def budget(index, tris, objects, kinds, spots):
    """Triangles and draw calls from each spot: terrain (per chunk, LOD4 pages merged where a whole page is past
    BANDS[-2]), objects within OBJECT_DRAW, scatter (one instanced draw per kind, version and material)."""
    out = {}
    pages = index["pages"]
    for name, (x, y) in spots.items():
        t, c, per = bake_terrain.drawn([x], [y], tris)
        # Pages: a page wholly past BANDS[-2] and within the last band is one draw instead of 16.
        page_draws, chunk_draws = 0, int(c[0])
        for p in pages:
            x0, y0, x1, y1 = p["bounds"]
            d = np.hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1))
            if bake_terrain.BANDS[-2] < d <= bake_terrain.BANDS[-1]:
                page_draws += 1
                chunk_draws -= len(p["chunks"])
        obj_draws = 0
        for n in objects["nodes"]:
            (ax, _, az), (bx, _, bz) = n["bounds_gltf"]
            d = np.hypot(max(ax - x, 0, x - bx), max(-bz - y, 0, y + az))  # glTF z = -y
            obj_draws += d <= OBJECT_DRAW
        sc_draws = sum(v[lod]["materials"] for v in kinds.values() for lod in ("near", "mid", "far") if lod in v)
        out[name] = {"terrain_triangles": int(t[0]), "terrain_chunks": int(c[0]),
                     "terrain_chunks_per_lod": [int(v) for v in per[0]],
                     "terrain_draws": chunk_draws + page_draws, "terrain_draws_unmerged": int(c[0]),
                     "object_draws": int(obj_draws), "scatter_draws": int(sc_draws),
                     "draw_calls": int(chunk_draws + page_draws + obj_draws + sc_draws)}
    return out


# ---------------------------------------------------------------- the whole step

def heights(q, head):
    """height.bin's units as metres."""
    return head["min"] + q * head["step"]


def run(out_dir, ground, roads, nodes, features, scatter, stones=None):
    t0 = time.time()
    from . import atmosphere, bake_ground, bake_objects, cover, island_map
    importlib.reload(bake_gltf)
    importlib.reload(bake_terrain)
    importlib.reload(bake_objects)
    importlib.reload(bake_ground)
    importlib.reload(island_map)
    for sub in ("terrain", "textures"):
        shutil.rmtree(os.path.join(out_dir, sub), ignore_errors=True)

    # Terrain.
    layers = bake_ground.layers()
    q, head = bake_terrain.load_heights(out_dir)
    ao = atmosphere._STATE.get("ao")
    if ao is None or ao.shape != q.shape:
        ao = np.ones(q.shape)
    index, jobs, tris = bake_terrain.write(out_dir, q, head, bake_terrain.near_roads(ground))
    _log(f"terrain: {len(index['chunks'])} chunks, {len(jobs)} files ({time.time() - t0:.1f} s)")

    # Roads and zones, then scatter.
    obj_path, objects = _objects(out_dir, bake_ground.Pieces(roads, nodes))
    jobs.append({"path": obj_path, "bits": OBJECT_BITS, "volume": "mesh", "exact": False})
    jobs.append({"path": os.path.join(out_dir, FAR_FILE), "bits": FAR_BITS, "volume": "mesh", "exact": False})
    _log(f"objects: {objects['draws']} nodes, {objects['triangles']} triangles ({time.time() - t0:.1f} s)")
    kinds = {}
    if scatter:
        sc_path, kinds = _scatter(out_dir, scatter)
        qp, near = bake_terrain.pad(q, head), bake_terrain.pad(bake_terrain.near_roads(ground), head)
        _standing(kinds, head["min"] + qp * head["step"], bake_terrain.level_grids(qp, near), head["step"],
                  head["min"]).tofile(os.path.join(out_dir, GROUND_FILE))
        jobs.append({"path": sc_path, "bits": SCATTER_BITS, "volume": "mesh", "exact": False})
    elif os.path.exists(os.path.join(out_dir, "scatter.json")):
        for n in ("scatter.json", "scatter.glb"):
            os.remove(os.path.join(out_dir, n))

    from . import bake_sights, stones as loose, zones
    stone_info = loose.write(out_dir, stones)[0] if stones is not None else None
    sight_jobs, sight_info = bake_sights.write(out_dir, zones.context(roads, nodes, ground))
    jobs += sight_jobs
    _log(f"sights: {sight_info['things']} things of {sight_info['geometries']} kinds, {sight_info['triangles']} triangles ({time.time() - t0:.1f} s)")

    island, _ = island_map.write(out_dir, heights(q, head), head["origin"], ground, ao, atmosphere.sun_vector(), scatter, importlib.import_module("wb.scatter").KINDS)
    covered, _ = cover.write(out_dir, ground)
    water = bake_objects.store("water_nor", island_map.water_normals(), "normal")
    _log(f"island map: {100 * island['shaded_share']:.0f} % of the land in shadow ({time.time() - t0:.1f} s)")

    trail = _trail_mesh_check(roads, features)
    raw = {j["path"]: os.path.getsize(j["path"]) for j in jobs}
    report = _node(COMPRESS, out_dir, jobs)
    bake_terrain.finish_files([j["path"] for j in jobs if j["exact"]])
    exact = None
    if report:
        bake_sights.counted(out_dir, report)
        exact = {"files": sum(1 for r in report if "exact" in r),
                 "mismatched_positions": sum(r["exact"]["extra"] + r["exact"]["missing"] for r in report if "exact" in r)}
    _log(f"compressed ({time.time() - t0:.1f} s)")
    textures = _node(TEXTURES, out_dir, {"out": out_dir, "cache": os.path.join(HERE, ".cache", "ktx2"),
                                         "textures": bake_objects.texture_jobs()})
    bake_objects.clean_up()
    if textures is None:
        raise RuntimeError("the textures were not made: run `npm install` in the repository, with Node on the PATH")
    _log(f"textures: {textures['count']} files, {textures['bytes'] / 1e6:.1f} MB, half size "
         f"{textures['half_bytes'] / 1e6:.1f} MB; on the graphics chip {textures['gpu_mb']:.0f} MB, half "
         f"{textures['gpu_half_mb']:.0f} MB ({time.time() - t0:.1f} s)")

    # The budget, from the worst spot on land and the named spots.
    lo = head["min"]
    hp = lo + q * head["step"]

    def land(x, y):
        r = np.clip(np.rint(y - head["origin"][1]).astype(int), 0, q.shape[0] - 1)
        c = np.clip(np.rint(x - head["origin"][0]).astype(int), 0, q.shape[1] - 1)
        return hp[r, c] > 0

    worst_t, worst_xy, _ = bake_terrain.worst_spot(tris, land)
    spots = {"worst": worst_xy, "island centre": (0.0, 0.0), "summit lookout": tuple(nodes["summit"][:2]),
             "yard": (0.0, -60.0)}
    views = budget(index, tris, objects, kinds, spots)
    worst_draw = max(views, key=lambda n: views[n]["draw_calls"])

    atm = atmosphere.web_settings()
    files = {}
    for dirpath, _, names in os.walk(out_dir):
        for n in names:
            rel = os.path.relpath(os.path.join(dirpath, n), out_dir).replace("\\", "/")
            if rel not in ("world.json", "probes.json") and not rel.startswith("_"):  # probes.json: test data only
                files[rel] = os.path.getsize(os.path.join(dirpath, n))
    total = sum(files.values())
    paged = ("terrain/lod0_", "terrain/lod1_")
    small = ("textures/half/", "sky_half", "island_half", "ground_half")  # phones load these instead of the whole ones
    half = sum(v for k, v in files.items() if k.startswith(small))
    whole = sum(v for k, v in files.items() if k.startswith(("textures/", "sky", "island", "ground"))) - half
    later = (*(n for n in bake_sights.FILES if n not in bake_sights.FIRST), loose.FILE)  # fetched after the first view
    later = tuple(n for n in later if n in files)
    first = sum(v for k, v in files.items() if not k.startswith((*paged, FAR_FILE, *later))) - half
    levels = [{"lod": k, "step_m": s, "band_m": bake_terrain.BANDS[k], "triangles_per_chunk": bake_terrain.triangles(s),
               "triangles_all_chunks": int(tris[..., k].sum()),
               "files": f"terrain/lod{k}_<pi>_<pj>.glb (pi, pj = i // 4, j // 4)" if k < 2 else f"terrain/lod{k}.glb",
               "node": f"T_<i>_<j>_L{k}"}
              for k, s in enumerate(bake_terrain.STEPS)]
    world = {
        "note": "World step 7 manifest (wb/bake.py). Rebuilt by world/build.py; do not edit.",
        "axes": {"build": "X east, Y north, Z up, metres (height.bin, roads.json, features.json, scatter.json)",
                 "gltf": "X east, Y up, Z south: (x, y, z)build -> (x, z, -y)gltf; every .glb is in glTF axes"},
        "files": dict(sorted(files.items())),
        "terrain": {
            "chunk_m": bake_terrain.CHUNK, "extent_m": [-bake_terrain.HALF, bake_terrain.HALF],
            "grid": [bake_terrain.N, bake_terrain.N], "page_chunks": bake_terrain.PAGE,
            "levels": levels,
            "lod_rule": "draw a chunk at the first level whose band_m is >= the horizontal distance from the camera "
                        "to the chunk's nearest point; past the last band, not at all. A LOD4 page (pages[]) whose "
                        "nearest point is past levels[3].band_m (and within levels[4].band_m) may be drawn as one "
                        "mesh instead of its 16 chunks. Keep a few metres of hysteresis when switching.",
            "positions": "chunk nodes carry translation and scale (0.0025): the mesh holds whole 2.5 mm units, so "
                         "Draco (16 bits, fixed volume 0..65535) is lossless and LOD0 vertices equal height.bin. "
                         "Coarser levels sample height.bin at their vertices, except within "
                         f"{bake_terrain.ROAD_NEAR:.0f} m of a road, where they take the lowest sample within one "
                         "cell, so they never cut through a road's shoulder",
            "draco_lossless_check": exact,
            "seams": f"vertical skirts on every chunk edge, {index['skirt_m'][0]}-{index['skirt_m'][1]} m deep: deeper "
                     f"than the largest gap between any two levels on that edge (smallest spare "
                     f"{index['seam_margin_m']} m)",
            "beyond_grid": "height.bin covers +-620 m; past it the chunks repeat its edge (the sea floor), as a "
                           "clamped height lookup does",
            "chunks": index["chunks"], "pages": index["pages"],
        },
        "objects": {"file": "objects.glb", "draw_m": OBJECT_DRAW, **{k: v for k, v in objects.items() if k != "nodes"},
                    "nodes": objects["nodes"],
                    "note": "node <material>|<tile x>_<tile y> (256 m tiles from -768 m, WB_ground and WB_plain 128 m; the sea is one node, Sea); extras lists the Blender "
                            "objects, collections and materials merged into it (TEST_DRIVE 3.6 names). Materials carry "
                            "extras.surface and extras.maps (their textures); WB_ground's are in \"ground\"; WB_plain and WB_plain_metal take their "
                            "colour from COLOR_0, roughness and metalness from _SURF."},
        "textures": {"half": "textures/half/ holds every texture again at half size, for phones", **textures},
        "scatter": {"file": "scatter.json", "meshes": "scatter.glb",
                    "ground": {"file": GROUND_FILE, "step_m": GROUND_STEP, "levels": len(GROUND_LEVELS),
                               "note": "signed bytes, for every placement (scatter.json's kinds in order) and terrain level "
                                       "1 to 3: how far the ground drawn at that level lies above it"},
                    "draw_m": {k: v["draw"] for k, v in kinds.items()},
                    "counts": {k: v["count"] for k, v in kinds.items()},
                    "triangles": {k: [v[lod]["triangles"] for lod in ("near", "mid", "far") if lod in v]
                                  for k, v in kinds.items()}},
        "atmosphere": {"file": "atmosphere.json", "fog": atm.get("fog")},
        "sights": sight_info,
        "stones": stone_info,
        "island_map": island,
        "cover_map": covered,
        "ground": {"layers": layers,
                   "note": "The land (terrain) and what lies on it (WB_ground in objects.glb) are drawn by one shader "
                           "(src/scene/worldGround.ts) from these layers, stacked in two texture arrays: colour with the "
                           "bumps' height in alpha, normal with the roughness in alpha. What the land is made of is in "
                           "ground.png (island_map.py); a piece's own attributes are in wb/bake_ground.py. mean: the "
                           "colour's linear mean, for far away; size_m: metres a texture covers"},
        "sea": {"normal": water, "node": "Sea in objects.glb"},
        "roads": {"file": "roads.json", "forest_trail": "heights include the dips and crests (forest.WAVES)",
                  "forest_trail_mesh_check": trail},
        "budget": {
            "terrain_triangles_max": bake_terrain.TRI_BUDGET,
            "worst_spot": {"xy": [round(c, 1) for c in worst_xy], "terrain_triangles": worst_t},
            "views": views, "worst_draw_calls": {"spot": worst_draw, **views[worst_draw]},
            "triangles_per_lod_all_chunks": [int(tris[..., k].sum()) for k in range(len(bake_terrain.STEPS))],
        },
        "totals": {"bytes": total, "mb": round(total / 1e6, 2),
                   "first_load_mb": round(first / 1e6, 2),
                   "first_load_light_mb": round((first - whole + half + files.get(FAR_FILE, 0)) / 1e6, 2),
                   "streamed_mb": round(sum(v for k, v in files.items() if k.startswith(paged)) / 1e6, 2),
                   "after_first_view_mb": round(sum(files[n] for n in later) / 1e6, 2),
                   "car_pack_mb_assumed": CAR_PACK_MB,
                   "note": "first load: everything but the terrain's LOD0/LOD1 pages, which are fetched as the car "
                           "nears them (about 0.5 MB a page), and the sights' near and middle versions, fetched after the first view",
                   "raw_glb_mb": round(sum(raw.values()) / 1e6, 2),
                   "compressed": report is not None},
    }
    with open(os.path.join(out_dir, "world.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(world, f, separators=(",", ":"))
    _log(f"terrain from the worst spot {worst_xy}: {worst_t} triangles (< {bake_terrain.TRI_BUDGET}); "
         f"summit {views['summit lookout']['terrain_triangles']}, centre {views['island centre']['terrain_triangles']}")
    _log(f"draw calls, worst view ({worst_draw}): {views[worst_draw]['draw_calls']} = terrain "
         f"{views[worst_draw]['terrain_draws']} + objects {views[worst_draw]['object_draws']} + scatter "
         f"{views[worst_draw]['scatter_draws']}")
    _log(f"export total {total / 1e6:.1f} MB (first load {first / 1e6:.1f} MB, plus the car ~{CAR_PACK_MB} MB); "
         f"done in {time.time() - t0:.1f} s")
    return world
