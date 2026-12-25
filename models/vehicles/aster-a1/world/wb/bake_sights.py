"""The sights along the roads for the game (world revamp, phase 4b; what stands where: zones/sights.py). Writes

  sights.json       the geometries (size, triangles at each level) and everything that stands or moves, placed
  sights_far.glb    every geometry's far version, and the waterfall: in the first load, so that the island is whole from the first view
  sights_mid.glb    the middle versions, sights_near.glb the near ones: fetched after the first view (phones: the middle only)

One material, no texture: each corner has a colour (square root of linear, 8 bits) with how open it is to the sky in alpha,
and _SURF (roughness, metalness, wear, sway: zones/sights_kit.py). The game draws the lot as one batch (src/scene/worldSights.ts).
"""

import json
import math
import os

import numpy as np

from . import bake_gltf

FILES = ("sights_near.glb", "sights_mid.glb", "sights_far.glb")
FIRST = ("sights.json", "sights_far.glb")  # in the first load; the rest comes after the first view
BITS = [{"POSITION": 13, "NORMAL": 8, "TEXCOORD": 10, "COLOR": 8, "GENERIC": 8}, {"POSITION": 12, "NORMAL": 8, "TEXCOORD": 10, "COLOR": 8, "GENERIC": 8},
        {"POSITION": 11, "NORMAL": 7, "TEXCOORD": 10, "COLOR": 8, "GENERIC": 8}]
RAYS = (20, 14, 8)
C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # build axes to glTF's


def open_to_sky(sh, n, ground):
    """0..1 for each corner: the share of rays over its normal that meet nothing of the same thing (or the ground it stands on)
    within a few metres."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    p, nrm = sh.pos.reshape(-1, 3), sh.nrm.reshape(-1, 3)
    tri = sh.pos
    if ground:
        tri = np.concatenate([tri, np.array([[[-60, -60, 0], [60, -60, 0], [60, 60, 0]], [[-60, -60, 0], [60, 60, 0], [-60, 60, 0]]], float)])
    tree = BVHTree.FromPolygons(tri.reshape(-1, 3).tolist(), np.arange(len(tri) * 3).reshape(-1, 3).tolist())
    lo, hi = sh.box()
    reach = float(np.clip(np.linalg.norm(hi - lo) * 0.3, 0.4, 5.0))
    k = np.arange(n) + 0.5
    z, a = np.sqrt(1 - k / n), k * math.pi * (1 + 5 ** 0.5)
    fan = np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z], 1)  # cosine-weighted
    key = np.unique(np.round(np.c_[p * 500, nrm * 20]).astype(int), axis=0, return_index=True, return_inverse=True)
    out = np.empty(len(key[1]))
    within = np.repeat(sh.pos.mean(1), 3, 0)  # looked at from a little inside its face: its corner may be in the stone next to it
    for i, v in enumerate(key[1]):
        zz = nrm[v]
        xx = np.cross(zz, (0, 0, 1) if abs(zz[2]) < 0.9 else (1, 0, 0))
        xx = xx / np.linalg.norm(xx)
        d = fan @ np.stack([xx, np.cross(zz, xx), zz])
        o = Vector(p[v] + (within[v] - p[v]) * 0.05 + zz * 0.01 * max(reach, 1))
        free = 0.0
        for r in d:
            hit = tree.ray_cast(o, Vector(r), reach)
            free += 1.0 if hit[0] is None else 0.65 * (hit[3] / reach) ** 1.0
        out[i] = free / n
    return out[key[2].reshape(-1)]


def primitive(sh, ao):
    """Shared corners: (attributes, indices)."""
    col = np.c_[np.sqrt(np.clip(sh.col.reshape(-1, 3), 0, 1)), ao]
    rows = np.c_[np.round(sh.pos.reshape(-1, 3) * 2000), np.round(sh.nrm.reshape(-1, 3) * 60), np.round(col * 255), np.round(sh.surf.reshape(-1, 4) * 255)].astype(np.int32)
    _, first, back = np.unique(rows, axis=0, return_index=True, return_inverse=True)
    pos = bake_gltf.to_gltf(sh.pos.reshape(-1, 3)[first]).astype(np.float32)
    nrm = bake_gltf.to_gltf(sh.nrm.reshape(-1, 3)[first]).astype(np.float32)
    ind = back.reshape(-1, 3)
    ind = ind[(ind[:, 0] != ind[:, 1]) & (ind[:, 1] != ind[:, 2]) & (ind[:, 2] != ind[:, 0])]
    return {"POSITION": pos, "NORMAL": nrm, "COLOR_0": (rows[first, 6:10].astype(np.uint8), True), "_SURF": (rows[first, 10:14].astype(np.uint8), True)}, ind


def _move(m):
    """A part's movement in glTF axes."""
    if not m:
        return None
    out = {k: (round(float(v), 4) if isinstance(v, (int, float)) else v) for k, v in m.items() if k not in ("at", "axis", "r")}
    for k in ("at", "axis"):
        if k in m:
            out[k] = [round(float(v), 4) + 0.0 for v in C @ np.array(m[k], float)]
    if "r" in m:
        out["r"] = [round(float(v), 3) for v in m["r"]] if isinstance(m["r"], tuple) else round(float(m["r"]), 3)
    return out


def write(out_dir, ctx):
    """The four files; returns the compression jobs and what world.json says of them."""
    from .zones import sights
    all_ = sights.things(ctx)
    makes = {}
    for t in all_:
        makes.setdefault(sights.key(t["make"]) + ("-" + t["part"] if t["part"] else ""), (t["make"], t["part"], t["move"]))
    geometries, jobs = {}, []
    for q, file in enumerate(FILES):
        glb = bake_gltf.Glb("world bake")
        mat = glb.material("WB_sights", {})
        for name, (make, part, move) in makes.items():
            sh = sights.made(make, q)[part]
            attrs, ind = primitive(sh, open_to_sky(sh, RAYS[q], ground=not move and make[0].__module__.rsplit(".", 1)[-1] != "x"))
            glb.node(name, glb.mesh(name, [{"attributes": attrs, "indices": ind, "material": mat}]))
            lo, hi = sh.box()
            g = geometries.setdefault(name, {"radius": round(float(np.linalg.norm(hi - lo)) / 2, 2), "triangles": [], "vertices": []})
            g["triangles"].append(int(len(ind)))
            g["vertices"].append(int(len(attrs["POSITION"])))
        if q == 2:
            w = sights.falling_water(ctx)
            n = len(w["pos"])
            surf = np.round(np.c_[w["kind"] / 2, np.clip(w["edge"], 0, 1), np.zeros((n, 2))] * 255).astype(np.uint8)
            glb.node("waterfall", glb.mesh("waterfall", [{"attributes": {
                "POSITION": bake_gltf.to_gltf(w["pos"]).astype(np.float32), "NORMAL": np.tile(np.float32([0, 0.5, 0.866]), (n, 1)),
                "TEXCOORD_0": w["uv"].astype(np.float32), "_SURF": (surf, True)}, "indices": w["tri"], "material": mat}]))
        path = os.path.join(out_dir, file)
        glb.write(path)
        jobs.append({"path": path, "bits": BITS[q], "volume": "mesh", "exact": False, "count": True})
    placed = []
    for t in all_:
        name = sights.key(t["make"]) + ("-" + t["part"] if t["part"] else "")
        R = C @ t["turn"] @ C.T
        place = t["place"] + t["turn"] @ np.array(t["offset"], float)
        row = {"g": name, "sight": t["sight"], "m": [round(float(v), 5) + 0.0 for v in R.T.ravel()], "p": [round(float(v), 3) + 0.0 for v in C @ place]}
        if t["move"]:
            row["move"] = _move(t["move"])
        placed.append(row)
    # Each sight once, for being found (task 10 phase 3, step 4): its line, where it is (build axes) and how near counts.
    found = []
    for s in sights.PLAN:
        x, y, _ = sights.spot(ctx, s)
        found.append({"name": s["name"], "view": s.get("view", ""), "large": bool(s.get("large")), "at": [round(x, 1), round(y, 1)],
                      "reach": 60.0 if s.get("fall") else round(float(s["pond"][0]) + 12, 1) if s.get("pond") else
                      round(float(s.get("keep", 3)) + (12 if s.get("large") else 8), 1)})  # the waterfall is seen from below
    head = {"note": "The sights along the roads (wb/bake_sights.py). m: a turn, column by column; p: the place; both in glTF axes. move: zones/sights.py. "
                    "sights: each one's line, place (build axes) and the distance within which the car finds it",
            "files": {"near": FILES[0], "mid": FILES[1], "far": FILES[2]}, "geometries": geometries, "things": placed, "sights": found}
    with open(os.path.join(out_dir, "sights.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(head, f, separators=(",", ":"))
    tri = [sum(g["triangles"][q] for g in geometries.values()) for q in range(3)]
    return jobs, {"file": "sights.json", "geometries": len(geometries), "things": len(placed), "triangles": tri}


def counted(out_dir, report):
    """The vertices of every version as the game decodes them, into sights.json: the game sets its one batch's size by them."""
    path = os.path.join(out_dir, "sights.json")
    data = json.load(open(path, encoding="utf-8"))
    for q, file in enumerate(FILES):
        got = next(r for r in report if os.path.basename(r["path"]) == file)["vertices"]
        for name, g in data["geometries"].items():
            g["vertices"][q] = got[name]
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))


def alone(out_dir, ctx):
    """The sights of an export rebuilt by themselves (build.py --sights): their files, their solids and their lines in world.json. The ground and the
    plants stay as they were, so run the whole build once the plan is settled."""
    from . import bake
    from .zones import sights
    jobs, info = write(out_dir, ctx)
    counted(out_dir, bake._node(bake.COMPRESS, out_dir, jobs))
    path = os.path.join(out_dir, "features.json")
    data = json.load(open(path, encoding="utf-8"))
    data["features"] = [f for f in data["features"] if not str(f.get("name", "")).startswith("sight_")] + sights.features(ctx)
    with open(path, "w", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))
    path = os.path.join(out_dir, "world.json")
    world = json.load(open(path, encoding="utf-8"))
    for n in ("sights.json", *FILES, "features.json"):
        world["files"][n] = os.path.getsize(os.path.join(out_dir, n))
    world["sights"] = info
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(world, f, separators=(",", ":"))
    print("[world]   sights:", info, {n: os.path.getsize(os.path.join(out_dir, n)) // 1024 for n in ("sights.json", *FILES)}, "KB", flush=True)
