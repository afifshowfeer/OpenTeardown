"""Poly Haven models for step 5 (nature and scatter): download them, and turn each into a near and a far mesh.

Models come from polyhaven.com (CC0) as glTF at 1k, cached under world/.cache/polyhaven_models/<id>/ next to the
textures (same generic user agent as wb/materials.py). Poly Haven's trees are 0.4-2 million triangles of single
leaves and twigs, far too many to instance by the thousand, and decimating loose leaves only shreds them. So:

- foliage (any material with an alpha map) becomes cards: the crown's leaf or twig pieces are grouped into cells
  the size of a spray, and each cell gets two crossing cards textured with a large spray from the model's own
  atlas (picked by hand for the fir and the far broadleaf, else the largest part-transparent pieces); or, for
  small plants and the bush, a share of the pieces is kept as they are (`keep_tris`), or decimated;
- wood, rock and other solid parts are decimated (edge collapse) after dropping their smallest loose pieces;
- far versions are the same with far fewer, bigger cards (trees), a lathe hull in the crown's flat colour
  (island_tree_02, whose atlas has only single leaves, and the bush), a few pieces (small plants), or a heavier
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


def lathe(prof, sides, rng, wobble=0.12, phase=0.0):
    """A closed hull round the Z axis: prof is [(z, r), ...] from the bottom up; r = 0 ends close to a point.
    Returns triangle corner positions (T x 3 x 3)."""
    ang = phase + np.arange(sides) * 2 * math.pi / sides
    rings = []
    for z, r in prof:
        rr = r * (1 + wobble * rng.uniform(-1, 1, sides)) if r > 0 else np.zeros(sides)
        rings.append(np.stack([rr * np.cos(ang), rr * np.sin(ang), np.full(sides, z)], 1))
    tris = []
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(sides):
            j2 = (j + 1) % sides
            if prof[i][1] > 0:
                tris.append([a[j], a[j2], b[j2]] if prof[i + 1][1] > 0 else [a[j], a[j2], b[0]])
            if prof[i + 1][1] > 0:
                tris.append([a[j], b[j2], b[j]] if prof[i][1] > 0 else [a[0], b[j2], b[j]])
    if prof[0][1] > 0:  # bottom cap
        z = prof[0][0]
        for j in range(sides):
            tris.append([np.array([0, 0, z]), rings[0][(j + 1) % sides], rings[0][j]])
    return np.array(tris, float)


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
        return decimate(p[keep], u[keep], m[keep], target)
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


def _key(name, recipe):
    """Changes only when what the meshes are made from changes (not the placement settings)."""
    r = {k: recipe.get(k) for k in RECIPE_KEYS}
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
        oname, (dx, dy, rot) = (spec, (0.0, 0.0, 0.0)) if isinstance(spec, str) else (spec[0], spec[1])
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
        p = np.stack([p[..., 0] * ca - p[..., 1] * sa + dx, p[..., 0] * sa + p[..., 1] * ca + dy, p[..., 2]], -1)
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

    near = build_lod(recipe["near"])
    colours = {n: _mean_colour(maps.get(n, {})) for n in names}
    far_spec = recipe["far"]
    if far_spec.get("hull"):
        far = _hull(pos, leafy, mat, names, colours, far_spec, rng)
    else:
        far = build_lod(far_spec)
    far = (fit_box(far[0], near[0]),) + tuple(far[1:])
    arrays = {"near_pos": near[0].astype(np.float32), "near_uv": near[1].astype(np.float32),
              "near_mat": near[2].astype(np.int16),
              "far_pos": far[0].astype(np.float32), "far_uv": far[1].astype(np.float32),
              "far_mat": far[2].astype(np.int16)}
    meta = {"model": recipe["model"], "materials": names, "maps": {n: maps.get(n, {}) for n in names},
            "foliage": [n for n, f in zip(names, foliage) if f], "colours": colours,
            "far_flat": bool(far_spec.get("hull")), "height": height,
            "source": f"https://polyhaven.com/a/{recipe['model']}",
            "near_tris": int(len(near[0])), "far_tris": int(len(far[0])),
            "near_bbox": bbox(near[0]), "far_bbox": bbox(far[0])}
    if far_spec.get("hull"):
        meta["far_materials"] = far[3]
    base = os.path.join(CACHE, recipe["model"], f"scatter_{name}_{_key(name, recipe)}")
    for old in glob.glob(os.path.join(CACHE, recipe["model"], f"scatter_{name}_*")):
        os.remove(old)
    np.savez_compressed(base + ".npz", **arrays)
    with open(base + ".json", "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    return arrays, meta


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
    share origin, base and size, so a placement looks the same size whichever is drawn (cards and hulls are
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


def _hull(pos, leafy, mat, names, colours, spec, rng):
    """Far version of a tree or bush: a lathe hull round its crown (flat crown colour) on a slim trunk."""
    pts = pos[leafy].reshape(-1, 3) if leafy.any() else pos.reshape(-1, 3)
    z0, z1 = np.percentile(pts[:, 2], 1), pts[:, 2].max()
    r = np.hypot(pts[:, 0], pts[:, 1])
    rings = spec.get("rings", 4)
    zs = np.linspace(z0, z1, rings + 2)[:-1]
    prof = []
    for i, z in enumerate(zs):
        band = np.abs(pts[:, 2] - z) < (z1 - z0) / (rings + 1)
        rr = float(np.percentile(r[band], 80)) if band.sum() > 10 else 0.2
        prof.append((float(z), max(rr, 0.15)))
    top = spec.get("top", 0.0)  # 0: a point (conifer); >0: a rounded top of that share of the widest radius
    if top > 0:
        prof.append((float(z1 - 0.05 * (z1 - z0)), top * max(p[1] for p in prof)))
    prof.append((float(z1), 0.0))
    if spec.get("profile"):  # a given shape, (share of height, share of the widest reach); fitted to the box later
        rmax = max(p[1] for p in prof)
        prof = [(float(z0 + a * (z1 - z0)), b * rmax) for a, b in spec["profile"]]
    crown = lathe(prof, spec.get("sides", 6), rng, spec.get("wobble", 0.12), rng.uniform(0, math.pi))
    parts = [crown]
    mats = [np.zeros(len(crown), int)]
    trunk_r = spec.get("trunk", 0.0)
    if trunk_r > 0 and z0 > 0.3:
        t = lathe([(0.0, trunk_r), (float(z0) + 0.3, trunk_r * 0.7), (float(z0) + 0.31, 0.0)], 4, rng, 0.0)
        parts.append(t)
        mats.append(np.ones(len(t), int))
    p = np.concatenate(parts)
    m = np.concatenate(mats)
    fol_c = np.mean([colours[n] for n, lf in zip(names, _leafy_names(names, leafy, mat)) if lf], 0) \
        if leafy.any() else np.mean(list(colours.values()), 0)
    wood = [colours[n] for n, lf in zip(names, _leafy_names(names, leafy, mat)) if not lf]
    wood_c = np.mean(wood, 0) if wood else np.array([0.08, 0.06, 0.045])
    shade = spec.get("shade", 0.8)  # a crown is darker than one leaf in full light: self-shadowing
    if spec.get("colour"):  # the colour map's mean is off when the atlas is mostly twigs (the bush)
        fol_c, shade = np.array(spec["colour"], float), 1.0
    far_mats = [{"name": "crown", "colour": [round(float(x) * shade, 4) for x in fol_c]},
                {"name": "trunk", "colour": [round(float(x), 4) for x in wood_c]}]
    return p, np.zeros((len(p), 3, 2)), m, far_mats


def _leafy_names(names, leafy, mat):
    """Per material name: is it used by foliage triangles?"""
    used = set(mat[leafy].tolist())
    return [i in used for i in range(len(names))]


if __name__ == "__main__":
    import sys
    for a in sys.argv[1:]:
        print(a, fetch_model(a), flush=True)
