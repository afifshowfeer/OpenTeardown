"""Poly Haven models for step 5 (nature and scatter): download them, and turn each into a near and a far mesh.

Models come from polyhaven.com (CC0) as glTF at 1k, cached under world/.cache/polyhaven_models/<id>/ next to the
textures (same generic user agent as wb/materials.py). Poly Haven's trees are 0.4-2 million triangles of single
leaves and twigs, far too many to instance by the thousand, and decimating loose leaves only shreds them. So:

- foliage (any material with an alpha map) becomes cards: the crown's leaf or twig pieces are grouped into cells
  the size of a spray, and each cell gets two crossing cards textured with a large spray from the model's own
  atlas (picked by hand for the fir and the far broadleaf, else the largest part-transparent pieces); or, for
  small plants, a share of the pieces is kept as they are (`keep_tris`), or decimated;
- wood, rock and other solid parts are decimated (edge collapse) after dropping their smallest loose pieces;
- trees and the bush also get a middle version (the same with fewer, bigger cards), and their far version is a set
  of pictures of the near one (impostor.py); other far versions are a few crossed cards (small plants) or a heavier
  decimation (rocks, logs).

`reduce_kind` needs bpy and runs once per kind; its result (arrays plus a material list) is cached as .npz/.json
beside the model, keyed by the recipe, so a normal build never imports a heavy glTF.
"""

import glob
import hashlib
import json
import math
import os
import urllib.request

import numpy as np

from . import impostor

API = "https://api.polyhaven.com"
AGENT = "openteardown-world-build"
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(HERE, ".cache", "polyhaven_models")
VERSION = 5  # bump to rebuild every cached reduction


# ---------------------------------------------------------------- download

def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def _download(url, path, md5):
    if os.path.exists(path):
        with open(path, "rb") as f:
            if hashlib.md5(f.read()).hexdigest() == md5:
                return False
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=600) as r:
        data = r.read()
    if hashlib.md5(data).hexdigest() != md5:
        raise IOError(f"checksum mismatch for {url}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return True


def fetch_model(asset, res="1k"):
    """Downloads (if needed) a model's glTF, its .bin, its textures and its alpha maps. Returns the .gltf path."""
    folder = os.path.join(CACHE, asset, res)
    done = os.path.join(folder, "meta.json")
    if os.path.exists(done):
        with open(done) as f:
            meta = json.load(f)
        if os.path.exists(meta["gltf"]):
            return meta["gltf"]
    files = _get_json(f"{API}/files/{asset}")
    entry = files["gltf"][res]["gltf"]
    path = os.path.join(folder, f"{asset}_{res}.gltf")
    _download(entry["url"], path, entry["md5"])
    for rel, inc in entry.get("include", {}).items():
        _download(inc["url"], os.path.join(folder, *rel.split("/")), inc["md5"])
    # The glTF's colour maps are JPEGs without alpha: foliage cards need the separate alpha maps.
    for key, by_res in files.items():
        if "alpha" in key.lower() and res in by_res and "jpg" in by_res[res]:
            e = by_res[res]["jpg"]
            _download(e["url"], os.path.join(folder, "textures", e["url"].rsplit("/", 1)[-1]), e["md5"])
    with open(done, "w") as f:
        json.dump({"gltf": path, "source": f"https://polyhaven.com/a/{asset}"}, f, indent=1)
    return path


def material_maps(gltf_path):
    """{material name: {"diff", "alpha", "nor", "arm"}: file paths} read from the glTF's own material list."""
    with open(gltf_path, encoding="utf-8") as f:
        g = json.load(f)
    folder = os.path.dirname(gltf_path)
    img = lambda ti: g["images"][g["textures"][ti]["source"]]
    out = {}
    for m in g.get("materials", []):
        maps = {}
        pbr = m.get("pbrMetallicRoughness", {})
        if "baseColorTexture" in pbr:
            im = img(pbr["baseColorTexture"]["index"])
            maps["diff"] = os.path.join(folder, *im["uri"].split("/"))
            if "-" in im.get("name", ""):  # "x_diff-x_alpha": the alpha map Poly Haven packed into the PNG
                alpha = im["name"].split("-", 1)[1]
                hits = glob.glob(os.path.join(folder, "textures", alpha + "_*.jpg"))
                if hits:
                    maps["alpha"] = hits[0]
        if "metallicRoughnessTexture" in pbr:
            maps["arm"] = os.path.join(folder, *img(pbr["metallicRoughnessTexture"]["index"])["uri"].split("/"))
        if "normalTexture" in m:
            maps["nor"] = os.path.join(folder, *img(m["normalTexture"]["index"])["uri"].split("/"))
        if "alpha" not in maps and m.get("alphaMode", "OPAQUE") != "OPAQUE":
            hits = glob.glob(os.path.join(folder, "textures", "*alpha*.jpg"))
            if len(hits) == 1:
                maps["alpha"] = hits[0]
        out[m["name"]] = maps
    return out


# ---------------------------------------------------------------- mesh arithmetic (numpy)

def islands(tri, n_vert):
    """Connected pieces of a triangle list: a label per triangle."""
    lab = np.arange(n_vert)
    for _ in range(1000):
        m = np.minimum(np.minimum(lab[tri[:, 0]], lab[tri[:, 1]]), lab[tri[:, 2]])
        new = lab.copy()
        np.minimum.at(new, tri.ravel(), np.repeat(m, 3))
        new = new[new]
        if (new == lab).all():
            break
        lab = new
    _, out = np.unique(lab[tri[:, 0]], return_inverse=True)
    return out


def tri_area(p):
    """p: T x 3 x 3 corner positions."""
    return 0.5 * np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)


def _alpha_cover(alpha, rect, n=8):
    """Mean of an alpha map (H x W, rows from the bottom as Blender stores them) over UV rectangles (k x 4)."""
    h, w = alpha.shape
    t = (np.arange(n) + 0.5) / n
    u = rect[:, None, 0] + (rect[:, None, 2] - rect[:, None, 0]) * t[None, :]
    v = rect[:, None, 1] + (rect[:, None, 3] - rect[:, None, 1]) * t[None, :]
    cu = np.clip((np.mod(u, 1.0) * w).astype(int), 0, w - 1)
    cv = np.clip((np.mod(v, 1.0) * h).astype(int), 0, h - 1)
    return alpha[cv[:, None, :], cu[:, :, None]].reshape(len(rect), -1).mean(1)


def cluster_cards(pos, uv, label, piece_mat, alphas, spec, rng):
    """Foliage as cards: the crown's leaf or twig pieces are grouped into cells about the size of a spray, and each
    cell gets two crossing cards textured with one of the atlas's largest sprays (a "template": a piece whose
    texture rectangle is big and part-transparent). Conifer sprays lie along the branch, pointing out from the
    trunk and drooping; broadleaf sprays face out from the crown's middle.

    pos (T x 3 x 3), uv (T x 3 x 2), label (T) piece per triangle, piece_mat (pieces) material of each piece,
    alphas {material index: alpha array}. Returns (quads Q x 4 x 3, quad uvs Q x 4 x 2, quad material Q)."""
    n = label.max() + 1
    area = np.bincount(label, tri_area(pos), n)
    cnt = np.bincount(label, None, n)
    c = np.stack([np.bincount(label, pos[:, :, k].mean(1), n) for k in range(3)], 1) / cnt[:, None]
    q = uv.reshape(-1, 2)
    lab3 = np.repeat(label, 3)
    umin = np.full((n, 2), np.inf)
    umax = np.full((n, 2), -np.inf)
    np.minimum.at(umin, lab3, q)
    np.maximum.at(umax, lab3, q)
    rect = np.concatenate([umin, umax], 1)
    cover = np.zeros(n)
    for m, al in alphas.items():
        sel = piece_mat == m
        if sel.any():
            cover[sel] = _alpha_cover(al, rect[sel])
    # Pieces whose rectangle is nearly all opaque are stems drawn on the atlas, not foliage: left out.
    leafy = (cover > 0.04) & (cover < 0.8)
    # Templates: the biggest part-transparent rectangles, not overlapping each other much.
    ruv = (rect[:, 2] - rect[:, 0]) * (rect[:, 3] - rect[:, 1])
    order = np.argsort(-np.where(leafy & (cover > spec.get("min_cover", 0.15)), ruv, -1))
    temps = []
    for i in order[:400]:
        if ruv[i] <= 0 or len(temps) >= spec.get("templates", 4):
            break
        r = rect[i]
        ok = True
        for j in temps:
            o = rect[j]
            iw = max(0.0, min(r[2], o[2]) - max(r[0], o[0]))
            ih = max(0.0, min(r[3], o[3]) - max(r[1], o[1]))
            if iw * ih > 0.3 * min(ruv[i], ruv[j]):
                ok = False
                break
        if ok:
            temps.append(i)
    temps = np.array(temps)
    if spec.get("rects"):  # sprays picked by hand from the atlas: [u0, v0, u1, v1], tip toward +v
        main = np.bincount(piece_mat[leafy]).argmax()
        extra = np.array(spec["rects"], float)
        rect = np.concatenate([rect, extra])
        piece_mat = np.concatenate([piece_mat, np.full(len(extra), main)])
        temps = np.arange(n, n + len(extra))
    # Cells: pick the cell size that gives about the wanted number of clusters.
    cc = c[leafy]
    wa = area[leafy]
    target = spec["clusters"]
    lo, hi = 0.02, 5.0
    for _ in range(30):
        size = math.sqrt(lo * hi)
        keys = np.floor(cc / size).astype(np.int64)
        k = len(np.unique(keys, axis=0))
        if k > target:
            lo = size
        else:
            hi = size
    size = hi
    keys = np.floor(cc / size).astype(np.int64)
    _, cell = np.unique(keys, axis=0, return_inverse=True)
    cell = cell.ravel()
    nc = cell.max() + 1
    wsum = np.bincount(cell, wa, nc)
    mid = np.stack([np.bincount(cell, cc[:, k] * wa, nc) for k in range(3)], 1) / wsum[:, None]
    crown_mid = np.array([0.0, 0.0, np.average(cc[:, 2], weights=wa)])
    style = spec.get("style", "broadleaf")
    length = size * spec.get("card_scale", 1.6) * rng.uniform(0.8, 1.2, nc)
    pick = rng.choice(temps, size=nc)
    quads, quvs, qmat = [], [], []
    for layer in range(spec.get("layers", 2)):
        if layer:
            pick = rng.choice(temps, size=nc)
        tr = rect[pick]
        aspect = (tr[:, 2] - tr[:, 0]) / np.maximum(tr[:, 3] - tr[:, 1], 1e-6)
        if style == "conifer":
            out = mid[:, :2] / np.maximum(np.linalg.norm(mid[:, :2], axis=1, keepdims=True), 1e-6)
            near_trunk = np.linalg.norm(mid[:, :2], axis=1) < 0.25
            ang = rng.uniform(0, 2 * math.pi, nc)
            out = np.where(near_trunk[:, None], np.stack([np.cos(ang), np.sin(ang)], 1), out)
            droop = np.radians(rng.uniform(5, 30, nc))
            along = np.concatenate([out * np.cos(droop)[:, None], -np.sin(droop)[:, None]], 1)
            side = np.stack([-out[:, 1], out[:, 0], np.zeros(nc)], 1)
            roll = np.radians(rng.uniform(-30, 30, nc) + (90.0 if layer else 0.0))
            normal = np.cross(side, along)
            side = side * np.cos(roll)[:, None] + normal * np.sin(roll)[:, None]
            base = mid - along * length[:, None] * 0.35  # the spray starts nearer the trunk
        elif style == "upright":  # small plants far away: standing crossed cards from the ground up
            ang = rng.uniform(0, math.pi, nc) + (math.pi / 2 if layer else 0.0)
            along = np.tile([0.0, 0.0, 1.0], (nc, 1))
            side = np.stack([np.cos(ang), np.sin(ang), np.zeros(nc)], 1)
            base = np.column_stack([mid[:, :2], np.zeros(nc)])
        else:
            nrm = mid - crown_mid
            nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-6)
            nrm = nrm + rng.normal(0, 0.35, (nc, 3))
            nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
            up = np.array([0.0, 0.0, 1.0]) - nrm * nrm[:, 2:3]
            up /= np.maximum(np.linalg.norm(up, axis=1, keepdims=True), 1e-6)
            side = np.cross(up, nrm)
            spin = np.radians(rng.uniform(-70, 70, nc))
            along = up * np.cos(spin)[:, None] + side * np.sin(spin)[:, None]
            side = np.cross(along, nrm)
            if layer:
                side = nrm  # the crossing card: turned 90 degrees about the spray's length
            base = mid - along * length[:, None] * 0.5
        width = length * aspect
        p0 = base - side * width[:, None] / 2
        p1 = base + side * width[:, None] / 2
        p2 = p1 + along * length[:, None]
        p3 = p0 + along * length[:, None]
        quads.append(np.stack([p0, p1, p2, p3], 1))
        quvs.append(np.stack([tr[:, [0, 1]], tr[:, [2, 1]], tr[:, [2, 3]], tr[:, [0, 3]]], 1))
        qmat.append(piece_mat[pick])
    return np.concatenate(quads), np.concatenate(quvs), np.concatenate(qmat)


def quads_to_tris(quad, quv):
    pos = np.concatenate([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
    uv = np.concatenate([quv[:, [0, 1, 2]], quv[:, [0, 2, 3]]])
    return pos, uv


# ---------------------------------------------------------------- reduction (bpy)

def _mesh_from(pos, uv, mat, name):
    import bpy
    t = len(pos)
    me = bpy.data.meshes.new(name)
    me.vertices.add(t * 3)
    me.vertices.foreach_set("co", pos.reshape(-1).astype(np.float32))
    me.loops.add(t * 3)
    me.loops.foreach_set("vertex_index", np.arange(t * 3, dtype=np.int32))
    me.polygons.add(t)
    me.polygons.foreach_set("loop_start", np.arange(0, t * 3, 3, dtype=np.int32))
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.reshape(-1).astype(np.float32))
    me.polygons.foreach_set("material_index", mat.astype(np.int32))
    me.update(calc_edges=True)
    return me


def _tris_of(me, matrix=None):
    """(positions T x 3 x 3, uvs T x 3 x 2, material index T, vertex index T x 3) of a mesh's triangles."""
    me.calc_loop_triangles()
    t = len(me.loop_triangles)
    loops = np.empty(t * 3, np.int32)
    me.loop_triangles.foreach_get("loops", loops)
    vi = np.empty(t * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", vi)
    mi = np.empty(t, np.int32)
    me.loop_triangles.foreach_get("material_index", mi)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(float)
    if matrix is not None:
        m = np.array(matrix)
        co = co @ m[:3, :3].T + m[:3, 3]
    uvl = np.zeros(len(me.loops) * 2, np.float32)
    if me.uv_layers.active:
        me.uv_layers.active.data.foreach_get("uv", uvl)
    uvl = uvl.reshape(-1, 2)
    return co[vi].reshape(t, 3, 3), uvl[loops].reshape(t, 3, 2).astype(float), mi, vi.reshape(t, 3)


def decimate(pos, uv, mat, target, drop_small=0.0):
    """Edge-collapse decimation of a triangle soup (welded first) to about `target` triangles. `drop_small`:
    loose pieces smaller than this share of the largest piece's area are dropped first."""
    import bpy
    if len(pos) == 0:
        return pos, uv, mat
    me = _mesh_from(pos, uv, mat, "WB_tmp_dec")
    obj = bpy.data.objects.new("WB_tmp_dec", me)
    bpy.context.scene.collection.objects.link(obj)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    if drop_small > 0:
        p, u, m, vi = _tris_of(me)
        lab = islands(vi, len(me.vertices))
        area = np.bincount(lab, tri_area(p))
        keep = area[lab] >= drop_small * area.max()
        bpy.data.objects.remove(obj)
        bpy.data.meshes.remove(me)
        p, u, m = p[keep], u[keep], m[keep]
        p2, u2, m2 = decimate(p, u, m, target)
        # Thin twigs collapse into long shards between branches: those lie away from the wood they came from.
        from mathutils.kdtree import KDTree
        pts = np.unique(p.reshape(-1, 3), axis=0)
        tree = KDTree(len(pts))
        for i, q in enumerate(pts):
            tree.insert(q, i)
        tree.balance()
        near = np.array([tree.find(q)[2] <= STRAY for q in p2.mean(1)])
        return p2[near], u2[near], m2[near]
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    if n > target:
        mod = obj.modifiers.new("dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = target / n
        mod.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me2 = ev.to_mesh()
    p, u, m, _ = _tris_of(me2)
    ev.to_mesh_clear()
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(me)
    return p, u, m


def _mean_colour(maps):
    """Linear RGB mean of a material's colour map (where its alpha map says there is something)."""
    import bpy
    if "diff" not in maps:
        return [0.3, 0.3, 0.3]
    img = bpy.data.images.load(maps["diff"], check_existing=True)
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)[:, :3]
    w = np.ones(len(px))
    if "alpha" in maps:
        al = bpy.data.images.load(maps["alpha"], check_existing=True)
        if tuple(al.size) == tuple(img.size):
            pa = np.empty(al.size[0] * al.size[1] * 4, np.float32)
            al.pixels.foreach_get(pa)
            w = (pa.reshape(-1, 4)[:, 0] > 0.5).astype(float)
    srgb = (px * w[:, None]).sum(0) / max(w.sum(), 1)
    lin = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    return [round(float(x), 4) for x in lin]


_IMPORTED = {}


def _import(asset):
    """Imports a model's glTF once per session into a hidden scene; returns {object name: object}."""
    import bpy
    if asset in _IMPORTED and all(o.name in bpy.data.objects for o in _IMPORTED[asset].values()):
        return _IMPORTED[asset]
    path = fetch_model(asset)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
    _IMPORTED[asset] = {o.name.split(".")[0]: o for o in new if o.type == "MESH"}
    return _IMPORTED[asset]


def _cleanup():
    import bpy
    for objs in _IMPORTED.values():
        for o in objs.values():
            me = o.data
            bpy.data.objects.remove(o)
            if me.users == 0:
                bpy.data.meshes.remove(me)
    _IMPORTED.clear()
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for im in list(bpy.data.images):
        if im.users == 0:
            bpy.data.images.remove(im)


RECIPE_KEYS = ("model", "objects", "pivot", "base_scale", "sink", "near", "far")
PAINT = 3  # bump when _painted changes
STRAY = 0.1  # metres: a decimated piece of wood further than this from the original is a shard, and dropped


def _key(name, recipe):
    """Changes only when what the meshes are made from changes (not the placement settings)."""
    r = {k: recipe.get(k) for k in RECIPE_KEYS}
    if "mid" in recipe:
        r["mid"] = recipe["mid"]
        r["dome"], r["tint"] = recipe.get("dome") and [*recipe["dome"], "mounds 2"], recipe.get("tint")
        if "leaves" in recipe:
            r["leaves"] = recipe["leaves"]
        if "box" in recipe:
            r["box"] = [recipe["box"], 1]
        r["stray"] = STRAY
        r["impostor"] = [impostor.VERSION, impostor.VIEWS, impostor.ROWS, impostor.SUPER]
    if "paint" in recipe:
        r["paint"] = [recipe["paint"], PAINT]
    return hashlib.md5(json.dumps([VERSION, name, r], sort_keys=True).encode()).hexdigest()[:10]


def cached(name, recipe):
    """The reduced kind if already made: (arrays dict, meta dict), else None."""
    base = os.path.join(CACHE, recipe["model"], f"scatter_{name}_{_key(name, recipe)}")
    if os.path.exists(base + ".npz") and os.path.exists(base + ".json"):
        with open(base + ".json", encoding="utf-8") as f:
            meta = json.load(f)
        return dict(np.load(base + ".npz")), meta
    return None


def reduce_kind(name, recipe):
    """Near and far meshes of one scatter kind, from its recipe (see scatter.KINDS). Cached; needs bpy."""
    hit = cached(name, recipe)
    if hit:
        return hit
    rng = np.random.default_rng(int(hashlib.md5(name.encode()).hexdigest()[:8], 16))
    objs = _import(recipe["model"])
    maps = material_maps(fetch_model(recipe["model"]))
    pos, uv, mat, lab = [], [], [], []
    names = []
    nlab = 0
    for k, spec in enumerate(recipe["objects"]):
        oname, at = (spec, []) if isinstance(spec, str) else (spec[0], spec[1])
        dx, dy, rot, size, dz, tilt, towards = [*at, *(0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0)[len(at):]]
        o = objs[oname]
        p, u, m, vi = _tris_of(o.data, o.matrix_world)
        # Each object about its own footprint's middle, then moved to its place in the kind.
        lo = p.reshape(-1, 3).min(0)
        hi = p.reshape(-1, 3).max(0)
        base = p.reshape(-1, 3)
        low = base[base[:, 2] < lo[2] + 0.04 * (hi[2] - lo[2]) + 0.02]
        cx, cy = (low[:, :2].mean(0) if recipe.get("pivot") == "base" else (lo[:2] + hi[:2]) / 2)
        p = p - np.array([cx, cy, lo[2]])
        ca, sa = math.cos(rot), math.sin(rot)
        p = np.stack([p[..., 0] * ca - p[..., 1] * sa, p[..., 0] * sa + p[..., 1] * ca, p[..., 2]], -1) * size
        if tilt:  # about its middle, its top going `towards`
            axis = np.array([-math.sin(towards), math.cos(towards), 0.0])
            mid = np.array([0.0, 0.0, p[..., 2].max() / 2])
            q = p - mid
            p = (q * math.cos(tilt) + np.cross(axis, q) * math.sin(tilt)
                 + axis * (q @ axis)[..., None] * (1 - math.cos(tilt)) + mid)
        p = p + np.array([dx, dy, dz])
        mnames = [s.name.split(".")[0] if s else "none" for s in o.data.materials]
        for mn in mnames:
            if mn not in names:
                names.append(mn)
        mat.append(np.array([names.index(mnames[i]) for i in m]))
        lab.append(islands(vi, len(o.data.vertices)) + nlab)
        nlab = lab[-1].max() + 1
        pos.append(p)
        uv.append(u)
    pos, uv, mat, lab = np.concatenate(pos), np.concatenate(uv), np.concatenate(mat), np.concatenate(lab)
    pos = pos * recipe.get("base_scale", 1.0)
    height = float(pos[..., 2].max())
    pos[..., 2] -= recipe.get("sink", 0.0) * height
    if "leaves" in recipe:
        pos, uv, mat, lab = _regrown(pos, uv, mat, lab, recipe["leaves"], names, maps, rng)
    if "paint" in recipe:
        maps = {n: {**m, "diff": _painted(m, recipe["paint"])} if n in names and ("alpha" in m) == (recipe["paint"] == "gorse") else m for n, m in maps.items()}
    if "box" in recipe:
        pos, uv, mat, lab, height = _boxed(pos, uv, mat, lab, recipe["box"], [("alpha" in maps.get(n, {})) for n in names], rng)
    if "dome" in recipe:
        pos, uv, mat, lab, height = _dome(pos, uv, mat, lab, recipe, [("alpha" in maps.get(n, {})) for n in names], rng)
    foliage = np.array([("alpha" in maps.get(n, {})) and n not in recipe.get("solid_mats", []) for n in names])
    leafy = foliage[mat]

    def build_lod(spec):
        P, U, M = [], [], []
        if leafy.any():
            fl = leafy
            if spec.get("cards"):
                # One card list across every foliage material; its material is the piece's own.
                _, l = np.unique(lab[fl], return_inverse=True)
                piece_mat = np.zeros(l.max() + 1, int)
                piece_mat[l] = mat[fl]
                alphas = {i: _alpha_array(maps[nm]["alpha"]) for i, nm in enumerate(names)
                          if "alpha" in maps.get(nm, {})}
                q, quv, qm = cluster_cards(pos[fl], uv[fl], l, piece_mat, alphas, spec, rng)
                p2, u2 = quads_to_tris(q, quv)
                P.append(p2), U.append(u2), M.append(np.concatenate([qm, qm]))
            elif spec.get("keep_tris"):
                _, l = np.unique(lab[fl], return_inverse=True)
                p2, u2, sel = keep_pieces(pos[fl], uv[fl], l, spec["keep_tris"], spec.get("piece_scale", 1.0), rng,
                                          spec.get("outer", 1.0))
                P.append(p2), U.append(u2), M.append(mat[fl][sel])
            elif spec.get("foliage_tris") is not None:
                p2, u2, m2 = decimate(pos[fl], uv[fl], mat[fl], spec["foliage_tris"])
                P.append(p2), U.append(u2), M.append(m2)
            else:  # small enough already: kept as it is
                P.append(pos[fl]), U.append(uv[fl]), M.append(mat[fl])
        solid = ~leafy
        if solid.any() and spec.get("solid_tris", 1) > 0:
            p2, u2, m2 = decimate(pos[solid], uv[solid], mat[solid], spec.get("solid_tris", 10 ** 9),
                                  spec.get("drop_small", 0.0))
            P.append(p2), U.append(u2), M.append(m2)
        return np.concatenate(P), np.concatenate(U), np.concatenate(M)

    if "stones" in recipe:
        build_lod = lambda spec: _stones(recipe["stones"], spec is recipe["near"])
        height = recipe["stones"]["height"] + recipe["stones"]["cope"] - recipe["stones"]["sink"]
    near = build_lod(recipe["near"])
    colours = {n: _mean_colour(maps.get(n, {})) for n in names}
    far_spec = recipe["far"]
    crowned = {}
    # Trees and the bush: the far version is pictures of the near one, so "far" below is the middle one's mesh.
    far = build_lod(recipe.get("mid", far_spec))
    far = (fit_box(far[0], near[0]),) + tuple(far[1:])
    if "mid" in recipe:
        if "grow" in recipe["mid"]:
            far = (_grown(far[0], foliage[far[2]], recipe["mid"]["grow"]),) + tuple(far[1:])
        crowned = _crowned(near, far, foliage, names, maps, far_spec["impostor"], recipe.get("tint"))
    arrays = {"near_pos": near[0].astype(np.float32), "near_uv": near[1].astype(np.float32),
              "near_mat": near[2].astype(np.int16),
              "far_pos": far[0].astype(np.float32), "far_uv": far[1].astype(np.float32),
              "far_mat": far[2].astype(np.int16), **crowned.get("arrays", {})}
    meta = {"model": recipe["model"], "materials": names, "maps": {n: maps.get(n, {}) for n in names},
            "foliage": [n for n, f in zip(names, foliage) if f], "colours": colours,
            "height": height, **crowned.get("meta", {}),
            "source": f"https://polyhaven.com/a/{recipe['model']}",
            "near_tris": int(len(near[0])), "far_tris": int(len(far[0])),
            "near_bbox": bbox(near[0]), "far_bbox": bbox(far[0])}
    base = os.path.join(CACHE, recipe["model"], f"scatter_{name}_{_key(name, recipe)}")
    text = json.dumps(meta, indent=1)  # before the old files go and the new ones open: a failure leaves no half file
    for old in glob.glob(os.path.join(CACHE, recipe["model"], f"scatter_{name}_" + "[0-9a-f]" * 10 + ".*")):
        os.remove(old)
    np.savez_compressed(base + ".npz", **arrays)
    with open(base + ".json", "w", encoding="utf-8") as f:
        f.write(text)
    return arrays, meta


def _grown(pos, leafy, k):
    """Every card made `k` times as big about its own middle: a few big cards squeezed into the near version's box come
    out too small to fill its outline. `quads_to_tris` lists every card's first triangle, then every second one."""
    cards = pos[leafy]
    n = len(cards) // 2
    middle = np.stack([cards[:n], cards[n:]], 1).reshape(n, 6, 3)
    middle = (middle.min(1) + middle.max(1)) / 2
    middle = np.concatenate([middle, middle])[:, None, :]
    out = pos.copy()
    out[leafy] = middle + (cards - middle) * k
    out[..., 2] = np.maximum(out[..., 2], pos[..., 2].min())
    return out


def _regrown(pos, uv, mat, lab, source, names, maps, rng):
    """A tree's wood with another tree's leaves, source = (model, object): a piece of that tree's foliage, picked at
    random, on the middle of each of this one's. `names` and `maps` gain its materials."""
    asset, oname = source
    other = material_maps(fetch_model(asset))
    me = _import(asset)[oname]
    p, u, m, vi = _tris_of(me.data, me.matrix_world)
    mnames = [s.name.split(".")[0] if s else "none" for s in me.data.materials]
    leaf = np.array(["alpha" in other.get(x, {}) for x in mnames])[m]
    for x in mnames:
        if "alpha" in other.get(x, {}) and x not in names:
            names.append(x)
            maps[x] = other[x]
    p, u, m = p[leaf], u[leaf], np.array([names.index(mnames[i]) for i in m[leaf]])
    _, l = np.unique(islands(vi, len(me.data.vertices))[leaf], return_inverse=True)

    def middles(q, k):
        n = k.max() + 1
        return np.stack([np.bincount(k, q[:, :, a].mean(1), n) for a in range(3)], 1) / np.bincount(k, None, n)[:, None]

    own = np.array(["alpha" in maps.get(x, {}) for x in names])[mat]
    _, places = np.unique(lab[own], return_inverse=True)
    to = middles(pos[own], places)
    pieces = l.max() + 1
    to = to[rng.integers(0, len(to), pieces)]
    p = p + (to - middles(p, l))[l][:, None, :]
    wood = ~own
    return (np.concatenate([pos[wood], p]), np.concatenate([uv[wood], u]), np.concatenate([mat[wood], m]),
            np.concatenate([lab[wood], l + lab.max() + 1]))


def _dome(pos, uv, mat, lab, recipe, foliage, rng):
    """A bush out of a tree's leaves: its wood left out, every piece of foliage moved into a clump of overlapping mounds
    standing on the ground, recipe["dome"] = (radius, height) metres of the whole. The mounds lean outwards and differ in
    height, and a tenth of the leaves stick out past them: one smooth dome looked like clipped topiary.
    Returns pos, uv, mat, lab, height."""
    leaf = np.array(foliage)[mat]
    pos, uv, mat = pos[leaf], uv[leaf], mat[leaf]
    _, lab = np.unique(lab[leaf], return_inverse=True)
    n = lab.max() + 1
    c = np.stack([np.bincount(lab, pos[:, :, k].mean(1), n) for k in range(3)], 1) / np.bincount(lab, None, n)[:, None]
    radius, height = recipe["dome"]
    mounds = []  # x, y of the middle on the ground, width, height, lean x, y
    for i in range(6):
        a = i * 2.4 + rng.uniform(-0.4, 0.4)
        out = radius * (0.0 if i == 0 else rng.uniform(0.42, 0.62))
        wide = radius * (0.5 if i == 0 else rng.uniform(0.3, 0.44))
        tall = height * (0.92 if i == 0 else rng.uniform(0.45, 0.8))
        mounds.append((out * math.cos(a), out * math.sin(a), wide, tall, 0.3 * out * math.cos(a), 0.3 * out * math.sin(a)))
    mounds = np.array(mounds)
    size = mounds[:, 2] ** 2 * mounds[:, 3]
    m = mounds[rng.choice(len(mounds), n, p=size / size.sum())]
    d = rng.normal(0, 1, (n, 3))
    d[:, 2] = np.abs(d[:, 2])
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    r = rng.uniform(0.3, 1.0, n) ** (1 / 3)
    r = np.where(rng.random(n) < 0.1, r * rng.uniform(1.0, 1.15, n), r)
    up = d[:, 2] * r
    to = np.stack([m[:, 0] + d[:, 0] * r * m[:, 2] + m[:, 4] * up, m[:, 1] + d[:, 1] * r * m[:, 2] + m[:, 5] * up,
                   0.05 * height + up * m[:, 3] * 0.9], 1)
    return pos + (to - c)[lab][:, None, :], uv, mat, lab, height


def _boxed(pos, uv, mat, lab, size, foliage, rng):
    """A stretch of hedge out of a tree's leaves: every piece of foliage moved into a box (length along x, width, height)
    standing on the ground, most of them near its faces, where they are seen. The top and the sides swell and dip, and
    the two ends meet the next stretch's. Returns pos, uv, mat, lab, height."""
    leaf = np.array(foliage)[mat]
    pos, uv, mat = pos[leaf], uv[leaf], mat[leaf]
    _, lab = np.unique(lab[leaf], return_inverse=True)
    n = lab.max() + 1
    c = np.stack([np.bincount(lab, pos[:, :, k].mean(1), n) for k in range(3)], 1) / np.bincount(lab, None, n)[:, None]
    length, width, height = size
    q = rng.uniform(0, 1, (n, 3))
    out = rng.random(n)
    side = np.sign(q[:, 1] - 0.5)
    skin = rng.uniform(0.0, 0.16, n)
    q[:, 1] = np.where(out < 0.45, 0.5 + side * (0.5 - skin), q[:, 1])
    q[:, 2] = np.where((out >= 0.45) & (out < 0.75), 1 - skin, q[:, 2])
    x = (q[:, 0] - 0.5) * length
    swell = 1 + 0.09 * np.sin(x * 2 * math.pi / length * 2 + 1.0) + 0.06 * np.sin(x * 2 * math.pi / length * 3 + 2.2)
    stray = np.where(rng.random(n) < 0.07, rng.uniform(1.0, 1.16, n), 1.0)
    round_top = 1 - 0.35 * np.clip(q[:, 2] - 0.7, 0, 1) / 0.3
    to = np.stack([x, (q[:, 1] - 0.5) * width * swell * round_top * stray, (0.04 + 0.96 * q[:, 2]) * height * swell * stray], 1)
    return pos + (to - c)[lab][:, None, :], uv, mat, lab, height


# Patches of bare rock on rock_moss_set_02's picture (u0, v0, u1, v1), for blocks made by hand, and a dark crack.
STONE = [(0.112, 0.717, 0.244, 0.844), (0.044, 0.395, 0.161, 0.512), (0.708, 0.873, 0.889, 0.971), (0.366, 0.805, 0.488, 0.961),
         (0.557, 0.482, 0.649, 0.580), (0.703, 0.688, 0.879, 0.785), (0.186, 0.048, 0.313, 0.121), (0.137, 0.190, 0.220, 0.285)]
CRACK = (0.410, 0.765)


def _block(lo, hi, rng, chamfer, skew, top=True):
    """A rough block as (triangles, UVs): a box with its edges cut off and its corners pushed about, every face on one
    patch of rock. Without a chamfer, only the faces a wall shows from afar (both sides, and the `top`)."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    push = rng.uniform(-skew, skew, (2, 2, 2, 3))
    patch = STONE[rng.integers(len(STONE))]
    faces = {}  # (axis, side): its four corners, each `chamfer` in from the edges
    for axis in range(3):
        a, b = [k for k in range(3) if k != axis]
        for side in (0, 1):
            quad = []
            for sa, sb in ((0, 0), (1, 0), (1, 1), (0, 1)):
                at = [0, 0, 0]
                at[axis], at[a], at[b] = side, sa, sb
                q = np.where(at, hi, lo) + push[tuple(at)]
                q[a] += chamfer if sa == 0 else -chamfer
                q[b] += chamfer if sb == 0 else -chamfer
                quad.append((tuple(at), q))
            faces[axis, side] = quad
    tris, uvs = [], []
    centre = (lo + hi) / 2

    def add(points):
        for k in range(1, len(points) - 1):
            t = np.array([points[0], points[k], points[k + 1]])
            n = np.cross(t[1] - t[0], t[2] - t[0])
            if n @ (t.mean(0) - centre) < 0:
                t = t[::-1]
            tris.append(t)
            # The patch laid on from the side the triangle faces most; its long side along the stone's.
            axis = int(np.abs(n).argmax())
            a, b = [c for c in range(3) if c != axis]
            f = np.clip((t[:, [a, b]] - lo[[a, b]]) / (hi - lo)[[a, b]], 0, 1)
            uvs.append(np.stack([patch[0] + f[:, 0] * (patch[2] - patch[0]), patch[1] + f[:, 1] * (patch[3] - patch[1])], 1))

    for (axis, side), quad in faces.items():
        if chamfer or axis == 1 or (top and (axis, side) == (2, 1)):
            add([q for _, q in quad])
    if chamfer:
        corner = {(f, at): q for f, quad in faces.items() for at, q in quad}
        for axis in range(3):  # the strips along the twelve edges, then the eight corners
            a, b = [k for k in range(3) if k != axis]
            for sa in (0, 1):
                for sb in (0, 1):
                    ends = []
                    for s in (0, 1):
                        at = [0, 0, 0]
                        at[axis], at[a], at[b] = s, sa, sb
                        ends.append(tuple(at))
                    add([corner[(a, sa), ends[0]], corner[(a, sa), ends[1]], corner[(b, sb), ends[1]], corner[(b, sb), ends[0]]])
        for at in np.ndindex(2, 2, 2):
            add([corner[(axis, at[axis]), at] for axis in range(3)])
    return tris, uvs


def _stones(spec, near):
    """A stretch of drystone wall along x: courses of blocks through the whole wall, flatter towards the top, joints never
    above each other, each standing out or back a little; stones set on edge along the top; darkness behind the joints.
    The far version has the same stones as plain boxes. Returns pos (T x 3 x 3), uv, mat."""
    rng = np.random.default_rng(41)
    length, n, width = spec["length"], spec["courses"], spec["width"]
    tall = np.linspace(1.25, 0.75, n)
    tall *= spec["height"] / tall.sum()
    tris, uvs = [], []

    def put(lo, hi, chamfer, skew, top=False):
        t, u = _block(lo, hi, rng, chamfer if near else 0.0, skew if near else 0.0, top)
        tris.extend(t), uvs.extend(u)

    z, gap = -spec["sink"], 0.008
    for c in range(n):
        count = 5 if c % 2 else 4
        ends = (np.arange(count + 1) + np.r_[0, rng.uniform(-0.22, 0.22, count - 1), 0]) / count * length - length / 2
        ends += 0.12 * (c % 2)  # into the next stretch, whose courses do the same
        half = width / 2 * (1 - 0.22 * c / n)
        for a, b in zip(ends[:-1], ends[1:]):
            out = rng.uniform(-0.035, 0.03, 2)
            put((a + gap, -half - out[0], z + gap), (b - gap, half + out[1], z + tall[c] - gap), 0.035, 0.016)
        z += tall[c]
    edge = np.linspace(-length / 2, length / 2, 12) + np.r_[0, rng.uniform(-0.04, 0.04, 10), 0]
    for a, b in zip(edge[:-1], edge[1:]):
        half = width / 2 * rng.uniform(0.78, 0.95)
        put((a + gap, -half, z - 0.01), (b - gap, half, z + spec["cope"] * rng.uniform(0.7, 1.0)), 0.04, 0.03, True)
    t, u = _block((-length / 2, -width / 2 + 0.075, -spec["sink"]), (length / 2, width / 2 - 0.075, z), rng, 0.0, 0.0)
    tris.extend(t)
    uvs.extend(np.tile(CRACK, (3, 1)) for _ in u)
    return np.array(tris), np.array(uvs), np.zeros(len(tris), int)


def _painted(maps, how):
    """A foliage picture painted over, kept beside the original. "gorse": fir sprays, darker, with clusters of yellow
    blossom along them."""
    import bpy
    path = os.path.splitext(maps["diff"])[0] + f"_{how}{PAINT}.png"
    if os.path.exists(path):
        return path
    img = bpy.data.images.load(maps["diff"], check_existing=True)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    if how == "pale":
        px[..., :3] = np.clip(px[..., :3] * [1.62, 1.58, 1.62] + 0.02, 0, 0.92)
        return _save(px, path)
    px[..., :3] *= [0.66, 0.92, 0.5]
    rng = np.random.default_rng(77)
    yy, xx = np.mgrid[-11:12, -11:12]
    solid = _alpha_array(maps["alpha"]) > 0.5
    for _ in range(150):
        cy, cx = rng.integers(0, h), rng.integers(0, w)
        for _ in range(60):  # a cluster
            y, x = int(cy + rng.normal(0, 34)) % h, int(cx + rng.normal(0, 34)) % w
            if not solid[y, x]:
                continue
            r = rng.uniform(5.0, 9.0)
            petal = xx ** 2 + yy ** 2 < r * r * (0.7 + 0.3 * np.cos(3 * np.arctan2(yy, xx) + rng.uniform(0, 6)))
            ys, xs = (y + yy[petal]) % h, (x + xx[petal]) % w
            px[ys, xs, :3] = np.array([1.0, 0.88, 0.1]) * rng.uniform(0.85, 1.0) * (1 - 0.22 * (yy[petal] < -r * 0.3))[:, None]
    return _save(px, path)


def _save(px, path):
    """Writes an H x W x 4 picture, rows from the bottom, as a PNG; returns its path."""
    import bpy
    h, w = px.shape[:2]
    out = bpy.data.images.new("WB_tmp_paint", w, h)
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw = path
    out.file_format = "PNG"
    out.save()
    bpy.data.images.remove(out)
    return path


def _crowned(near, mid, foliage, names, maps, size, tint):
    """The crown's rounded normals and inner shade for a tree's near and middle versions, and its far pictures."""
    crown = impostor.Crown(near[0][foliage[near[2]]])
    arrays, versions = {}, []
    for lod, (pos, uv, mat) in (("near", near), ("far", mid)):
        nrm = crown.normals(pos, impostor.smooth_normals(pos), foliage[mat])
        shade = crown.shade(pos)
        arrays[f"{lod}_nrm"], arrays[f"{lod}_shade"] = nrm.astype(np.float32), shade.astype(np.float32)
        versions.append({"pos": pos, "uv": uv, "mat": mat, "nrm": nrm, "shade": shade})
    textures = {i: impostor.Texture(_linear_array(maps[n]["diff"]) * (tint or 1.0), _alpha_array(maps[n]["alpha"]) if foliage[i] else None)
                for i, n in enumerate(names) if "diff" in maps.get(n, {})}
    # The middle version's fewer cards sit further out, so they are shaded less: brought to the near one's brightness.
    for _ in range(2):
        arrays["far_shade"] /= 1 + impostor.match(*versions, textures)[1]
        versions[1]["shade"] = arrays["far_shade"]
    colour, normal, info = impostor.atlas(versions[0], textures, size)
    arrays.update(impostor_colour=colour, impostor_normal=normal)
    return {"arrays": arrays, "meta": {"impostor": info, "mid_match": impostor.match(*versions, textures),
                                       "far_match": impostor.atlas_match(versions[0], colour, info, textures)}}


def _linear_array(path):
    """A colour map's pixels, linear RGB, rows from the bottom."""
    import bpy
    img = bpy.data.images.load(path, check_existing=True)
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(img.size[1], img.size[0], 4)[..., :3]
    return np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)


def _alpha_array(path):
    import bpy
    img = bpy.data.images.load(path, check_existing=True)
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(img.size[1], img.size[0], 4)[:, :, 0]


def bbox(pos):
    """[[xmin, ymin, zmin], [xmax, ymax, zmax]] of triangle corners, rounded to the millimetre."""
    p = np.asarray(pos).reshape(-1, 3)
    return [[round(float(v), 3) for v in p.min(0)], [round(float(v), 3) for v in p.max(0)]]


def fit_box(far, near):
    """Moves and stretches a far version, axis by axis, onto the near version's bounding box: the two then
    share origin, base and size, so a placement looks the same size whichever is drawn (cards are
    built from the crown's shape but their own reach is only approximate)."""
    f = np.asarray(far, float).reshape(-1, 3)
    n = np.asarray(near, float).reshape(-1, 3)
    flo, fhi = f.min(0), f.max(0)
    nlo, nhi = n.min(0), n.max(0)
    k = (nhi - nlo) / np.maximum(fhi - flo, 1e-6)
    return (nlo + (f - flo) * k).reshape(np.shape(far))


def keep_pieces(pos, uv, label, budget, scale, rng, outer=1.0):
    """A share of the foliage pieces kept as they are, up to `budget` triangles: big ones on the outside of the
    crown first (the inner ones are hidden), each scaled by `scale` about its middle so the crown stays full."""
    n = label.max() + 1
    area = np.bincount(label, tri_area(pos), n)
    cnt = np.bincount(label, None, n)
    c = np.stack([np.bincount(label, pos[:, :, k].mean(1), n) for k in range(3)], 1) / cnt[:, None]
    r = np.hypot(c[:, 0], c[:, 1])
    span = max(np.ptp(c[:, 2]), 1e-6)
    zb = np.clip(((c[:, 2] - c[:, 2].min()) / span * 10).astype(int), 0, 9)
    rmax = np.array([np.percentile(r[zb == b], 95) if (zb == b).any() else 1.0 for b in range(10)])
    rel = np.clip(r / np.maximum(rmax[zb], 1e-3), 0, 1.2)
    top = (c[:, 2] - c[:, 2].min()) / span
    score = np.sqrt(area / area.mean()) * (1.0 + outer * (rel ** 2 + 0.3 * top)) * rng.uniform(0.4, 1.6, n)
    order = np.argsort(-score)
    if budget < 200:  # a far version: the few biggest pieces whose own triangles are fewest
        order = np.argsort(-(area / np.maximum(cnt, 1)) * rng.uniform(0.8, 1.2, n))
    chosen = order[np.cumsum(cnt[order]) <= budget]
    if len(chosen) == 0:
        chosen = order[:1]
    sel = np.isin(label, chosen)
    p = pos[sel]
    mid = c[label[sel]][:, None, :]
    return mid + (p - mid) * scale, uv[sel], sel


if __name__ == "__main__":
    import sys
    for a in sys.argv[1:]:
        print(a, fetch_model(a), flush=True)
