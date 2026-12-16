"""Terrain chunks with levels of detail (world step 7, docs/TEST_DRIVE.md 3.5 and 8.4). Pure numpy: check.py
rebuilds the same arrays from export/height.bin to prove what the game draws is what the physics reads.

Layout: 64 m square chunks over +-768 m (24 x 24), so the drawn land reaches past layout.WORLD_HALF (760 m): the
1 m height grid covers +-620 m and is extended outwards with its edge values (the sea floor), which is also what a
clamped lookup into height.bin gives. Chunk (i, j) spans x -768 + 64 i .. + 64, y -768 + 64 j .. + 64.

Levels: LOD k samples the grid every STEPS[k] metres (1, 2, 4, 8, 16 m); every vertex of every level sits exactly on
a height.bin sample. Neighbours drawn at different levels meet with a crack along their shared edge (the coarse edge
is straight between its samples); every edge carries a vertical skirt deep enough for the worst pair of levels on
that edge (computed exactly: two piecewise-linear edges differ most at a 1 m sample).

Positions are written in 2.5 mm units (height.bin's step), relative to the chunk's corner, with the node scaled by
STEP: every coordinate is a whole number below 65 536, so Draco with 16 bits over a fixed 0..65535 volume is
lossless. Heights equal height.bin exactly, not to within a quantisation error.
"""

import json
import math
import os

import numpy as np

CHUNK = 64  # metres (TEST_DRIVE 3.5)
HALF = 768.0  # chunk grid covers +-HALF (24 chunks a side), past layout.WORLD_HALF = 760 m
N = int(2 * HALF / CHUNK)
STEPS = (1, 2, 4, 8, 16)  # metres between vertices, LOD0..LOD4
# Drawn at LOD k while the chunk's nearest point is within BANDS[k] metres (horizontally) of the camera; beyond the
# last band the chunk is not drawn. Tuned so the worst spot on the island draws under 150 000 triangles (8.4), and
# the coarsest level reaches about 1 km (decided 2026-12-15: the summit keeps the island's far side).
BANDS = (24.0, 96.0, 240.0, 480.0, 1000.0)
TRI_BUDGET = 150_000
SKIRT_MARGIN = 0.05  # metres added below the worst gap on an edge
SKIRT_MIN = 0.10
UNITS = 65535  # Draco quantisation volume 0..UNITS with 16 bits: one unit per step, lossless
VOLUME = "_quantisation_volume"  # a helper node, present only while compressing
PAGE = 4  # LOD0 and LOD1 are stored in pages of PAGE x PAGE chunks (256 m); coarser levels in one file each


def load_heights(out_dir):
    """height.bin as integer units (rows south to north) and its header."""
    with open(os.path.join(out_dir, "height.json"), encoding="utf-8") as f:
        head = json.load(f)
    w, h = head["size"]
    q = np.fromfile(os.path.join(out_dir, "height.bin"), dtype="<u2").reshape(h, w).astype(np.int64)
    return q, head


def pad(field, head):
    """A height.bin-shaped field extended to +-HALF with its edge values (cell 1 m)."""
    assert head["cell"] == 1.0
    p = int(round(head["origin"][0] + HALF))
    return np.pad(field, [(p, p), (p, p)] + [(0, 0)] * (field.ndim - 2), mode="edge")


ROAD_NEAR = 12.0  # metres beyond a road's or pad's edge (shoulder, ditch, bank) where coarse levels are lowered


def near_roads(ground):
    """Where coarse levels must stay under the fine ground: within ROAD_NEAR of any road or pad edge."""
    return (ground.road_dist - ground.road_edge) < ROAD_NEAR


def _shift_min(a, r, axis):
    p = np.pad(a, [(r, r) if k == axis else (0, 0) for k in range(a.ndim)], mode="edge")
    n = a.shape[axis]
    out = a.copy()
    for d in range(2 * r + 1):
        out = np.minimum(out, np.take(p, np.arange(d, d + n), axis=axis))
    return out


def level_grids(qp, near):
    """The heights (units) each level samples, {step: grid}. LOD0 is height.bin itself. Coarser levels take the
    1 m sample at their vertex, lowered to the lowest near-road sample within one cell of it (`near`: within
    ROAD_NEAR of a road or pad). A coarse triangle is then never above the fine ground anywhere near a road (each of
    its vertices is at most the fine height at any near-road point of the triangle), so it cannot cut through a
    road's shoulder or bank; ground further off (a cliff foot) does not pull it down. Things standing beside a road
    may show up to a bank's relief of air under them, from 24 m on."""
    grids = {STEPS[0]: qp}
    big = np.iinfo(np.int64).max // 2
    masked = np.where(near, qp, big)
    for s in STEPS[1:]:
        grids[s] = np.minimum(qp, _shift_min(_shift_min(masked, s, 0), s, 1))
    return grids


def flat_chunks(grids):
    """True where a chunk's heights are all the same at every level (open sea floor): it is drawn at its
    coarsest level only."""
    out = np.ones((N, N), bool)
    for g in grids.values():
        for j in range(N):
            for i in range(N):
                win = g[j * CHUNK:(j + 1) * CHUNK + 1, i * CHUNK:(i + 1) * CHUNK + 1]
                out[j, i] &= win.min() == win.max()
    return out


def _edge_gap(grids, sl):
    """The largest height difference, in units, between any two levels' versions of one 65-sample edge (`sl`
    indexes the edge in the padded grid)."""
    t = np.arange(CHUNK + 1)
    lines = [np.interp(t, t[::s], grids[s][sl][::s]) for s in STEPS]
    worst = 0.0
    for a in lines:
        for b in lines:
            worst = max(worst, float((a - b).max()))
    return worst


def skirts(grids, step=0.0025):
    """Skirt depth in units for every chunk edge: (N, N, 4) for south, east, north, west. Both chunks on an edge
    get the same depth."""
    horiz = np.zeros((N + 1, N))  # edge along x at row line j, chunk column i
    vert = np.zeros((N, N + 1))  # edge along y at column line i, chunk row j
    for j in range(N + 1):
        for i in range(N):
            horiz[j, i] = _edge_gap(grids, np.s_[j * CHUNK, i * CHUNK:(i + 1) * CHUNK + 1])
    for j in range(N):
        for i in range(N + 1):
            vert[j, i] = _edge_gap(grids, np.s_[j * CHUNK:(j + 1) * CHUNK + 1, i * CHUNK])

    def depth(g):
        return np.maximum(np.ceil(g + SKIRT_MARGIN / step), math.ceil(SKIRT_MIN / step)).astype(np.int64)

    horiz, vert = depth(horiz), depth(vert)
    out = np.zeros((N, N, 4), np.int64)
    out[:, :, 0] = horiz[:-1, :]
    out[:, :, 2] = horiz[1:, :]
    out[:, :, 1] = vert[:, 1:]
    out[:, :, 3] = vert[:, :-1]
    return out


def seam_margin(grids, skirt):
    """Proof that no neighbours at any pair of levels leave a gap: the smallest (skirt depth - gap) over every
    edge, both sides, in units. Must be > 0."""
    worst = np.inf
    for j in range(N):
        for i in range(N):
            r0, c0 = j * CHUNK, i * CHUNK
            edges = [np.s_[r0, c0:c0 + CHUNK + 1], np.s_[r0:r0 + CHUNK + 1, c0 + CHUNK],
                     np.s_[r0 + CHUNK, c0:c0 + CHUNK + 1], np.s_[r0:r0 + CHUNK + 1, c0]]
            for k, e in enumerate(edges):
                worst = min(worst, skirt[j, i, k] - _edge_gap(grids, e))
    return worst


def lod_grid(i, j, s):
    """Rows and columns (padded grid) of LOD step s's top vertices for chunk (i, j), and its triangles."""
    n = CHUNK // s + 1
    a, b = np.meshgrid(np.arange(n), np.arange(n), indexing="ij")  # a: row (north), b: column (east)
    rows = (j * CHUNK + a * s).ravel()
    cols = (i * CHUNK + b * s).ravel()
    v = (a * n + b)[:-1, :-1].ravel()
    tris = np.concatenate([np.stack([v, v + 1, v + n + 1], 1), np.stack([v, v + n + 1, v + n], 1)])
    # Edges ordered so the outside is on the right seen from above: south W->E, east S->N, north E->W, west N->S.
    k = np.arange(n)
    edges = [k, k * n + (n - 1), (n - 1) * n + k[::-1], (k * n)[::-1]]
    return rows, cols, tris, edges


def chunk_mesh(qp, i, j, s, skirt):
    """One chunk at one level: grid rows/cols per vertex, drop (units, skirt vertices) and triangles."""
    rows, cols, tris, edges = lod_grid(i, j, s)
    nv = len(rows)
    r_all, c_all, drop = [rows], [cols], [np.zeros(nv, np.int64)]
    tri_all = [tris]
    base = nv
    for k, e in enumerate(edges):
        m = len(e)
        r_all.append(rows[e])
        c_all.append(cols[e])
        drop.append(np.full(m, skirt[j, i, k]))
        sb = base + np.arange(m)
        t0, t1, s0, s1 = e[:-1], e[1:], sb[:-1], sb[1:]
        tri_all.append(np.concatenate([np.stack([s0, s1, t1], 1), np.stack([s0, t1, t0], 1)]))
        base += m
    return np.concatenate(r_all), np.concatenate(c_all), np.concatenate(drop), np.concatenate(tri_all)


def local_positions(qp, i, j, rows, cols, drop):
    """glTF-axis positions in units, relative to the chunk's north-west corner and its base height, and that
    base (units). X east, Y up, Z south: all whole numbers in 0..UNITS."""
    q = qp[rows, cols] - drop
    base = int(q.min())
    lx = (cols - i * CHUNK) * 400
    ly = q - base
    lz = ((j + 1) * CHUNK - rows) * 400
    assert ly.max() <= UNITS, "chunk taller than the quantisation volume"
    return np.column_stack([lx, ly, lz]).astype(np.float32), base


def triangles(s):
    n = CHUNK // s
    return 2 * n * n + 4 * 2 * n


def chunk_bounds(i, j):
    """Build axes [x0, y0, x1, y1] of chunk (i, j)."""
    x0, y0 = -HALF + CHUNK * i, -HALF + CHUNK * j
    return [x0, y0, x0 + CHUNK, y0 + CHUNK]


def chunk_tris(flat):
    """(N, N, levels) triangles drawn for each chunk at each level (flat chunks always draw their coarsest)."""
    t = np.array([triangles(s) for s in STEPS])
    out = np.broadcast_to(t, (N, N, len(STEPS))).copy()
    out[flat] = t[-1]
    return out


def drawn(x, y, tris, bands=BANDS):
    """Triangles and chunks drawn from spots (arrays x, y): each chunk at the level whose band holds the distance
    from the spot to the chunk's nearest point; nothing past the last band."""
    x, y = np.atleast_1d(x).astype(float), np.atleast_1d(y).astype(float)
    lo = -HALF + CHUNK * np.arange(N)
    cx0, cy0 = np.meshgrid(lo, lo)  # [j, i]
    dx = np.maximum(np.maximum(cx0[None] - x[:, None, None], x[:, None, None] - (cx0[None] + CHUNK)), 0)
    dy = np.maximum(np.maximum(cy0[None] - y[:, None, None], y[:, None, None] - (cy0[None] + CHUNK)), 0)
    d = np.hypot(dx, dy)
    level = np.searchsorted(np.asarray(bands), d, side="left")  # first band >= d
    shown = level < len(bands)
    lv = np.minimum(level, len(bands) - 1)
    t = np.take_along_axis(np.broadcast_to(tris, (len(x),) + tris.shape), lv[..., None], axis=-1)[..., 0]
    per_level = np.stack([((lv == k) & shown).sum((1, 2)) for k in range(len(bands))], 1)
    return (t * shown).sum((1, 2)), shown.sum((1, 2)), per_level


def worst_spot(tris, land, step=8.0, extent=616.0):
    """The spot on land (bool fn of x, y arrays) where the most terrain triangles are drawn. The scan grid holds
    every chunk corner (the worst places: four chunks at LOD0)."""
    ax = np.arange(-extent, extent + 1e-9, step)
    gx, gy = np.meshgrid(ax, ax)
    gx, gy = gx.ravel(), gy.ravel()
    ok = land(gx, gy)
    gx, gy = gx[ok], gy[ok]
    best = (-1, None, None)
    for a in range(0, len(gx), 2000):
        t, c, _ = drawn(gx[a:a + 2000], gy[a:a + 2000], tris)
        k = int(np.argmax(t))
        if t[k] > best[0]:
            best = (int(t[k]), (float(gx[a + k]), float(gy[a + k])), int(c[k]))
    return best


# ---------------------------------------------------------------- writing the chunks

GROUND = ("grass", "forest", "dirt", "sand", "rock")  # blend order of materials.terrain_material
MASKS = ("rock", "sand", "forest", "dirt")  # _MASKS channels, as the Blender mesh's wb_masks colour


def vertex_data(hp, mp, ap, albedo, rows, cols, s):
    """Normals (glTF axes), COLOR_0 (RGB: the ground's mean albedo blended by the masks, times the baked AO; A: AO)
    and _MASKS (rock, sand, forest, dirt) for grid vertices. Normals from central differences s metres apart, so
    a coarse level is shaded like the land it stands for, and neighbours at one level share edge normals."""
    n = hp.shape[0] - 1
    rp, rm = np.minimum(rows + s, n), np.maximum(rows - s, 0)
    cp, cm = np.minimum(cols + s, n), np.maximum(cols - s, 0)
    dzdx = (hp[rows, cp] - hp[rows, cm]) / np.maximum(cp - cm, 1)
    dzdy = (hp[rp, cols] - hp[rm, cols]) / np.maximum(rp - rm, 1)
    nb = np.column_stack([-dzdx, -dzdy, np.ones_like(dzdx)])
    nb /= np.linalg.norm(nb, axis=1, keepdims=True)
    normal = np.column_stack([nb[:, 0], nb[:, 2], -nb[:, 1]]).astype(np.float32)
    m = mp[rows, cols]  # (k, 4): rock, sand, forest, dirt
    w = {"rock": m[:, 0], "sand": m[:, 1], "forest": m[:, 2], "dirt": m[:, 3]}
    col = np.broadcast_to(np.asarray(albedo["grass"], float), (len(rows), 3)).copy()
    for name in GROUND[1:]:
        t = np.clip(w[name], 0, 1)[:, None]
        col = col * (1 - t) + np.asarray(albedo[name], float) * t
    ao = ap[rows, cols]
    colour = np.column_stack([col * ao[:, None], ao])
    to8 = lambda a: np.clip(np.rint(a * 255), 0, 255).astype(np.uint8)
    return normal, to8(colour), to8(np.clip(m, 0, 1))


def material():
    """The terrain's glTF material. The game shades it itself (see world.json "terrain.shading"); this is what a
    plain glTF viewer shows: vertex colour (albedo x AO), rough, not metallic."""
    return {"pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.0, "roughnessFactor": 0.95},
            "extras": {"surface": "terrain"}}


def write(out_dir, q, head, masks, ao, albedo, near, sub="terrain"):
    """Writes every chunk at every level into `out_dir/sub/*.glb` (uncompressed: bake_compress.mjs follows).
    Returns (index dict for world.json, [glb paths with their Draco settings])."""
    from .bake_gltf import Glb
    step, lo = head["step"], head["min"]
    os.makedirs(os.path.join(out_dir, sub), exist_ok=True)
    qp = pad(q, head)
    hp = lo + qp * step
    mp, ap = pad(masks, head), pad(ao, head)
    grids = level_grids(qp, pad(near, head))
    flat = flat_chunks(grids)
    skirt = skirts(grids, step)
    tris = chunk_tris(flat)
    files = {}

    def glb(name):
        if name not in files:
            files[name] = Glb()
            files[name].material("WB_terrain", material())
        return files[name]

    last = len(STEPS) - 1
    chunks = []
    for j in range(N):
        for i in range(N):
            entry = {"id": f"T_{i}_{j}", "i": i, "j": j, "bounds": chunk_bounds(i, j), "flat": bool(flat[j, i]),
                     "skirt": [round(float(d) * step, 4) for d in skirt[j, i]], "lods": []}
            win = qp[j * CHUNK:(j + 1) * CHUNK + 1, i * CHUNK:(i + 1) * CHUNK + 1]
            entry["z"] = [round(lo + float(win.min()) * step, 4), round(lo + float(win.max()) * step, 4)]
            for k, s in enumerate(STEPS):
                if k < 2:
                    fname = f"{sub}/lod{k}_{i // PAGE}_{j // PAGE}.glb"
                else:
                    fname = f"{sub}/lod{k}.glb"
                if flat[j, i] and k < last:
                    entry["lods"].append(None)  # filled with the coarsest below
                    continue
                rows, cols, drop, tri = chunk_mesh(qp, i, j, s, skirt)
                pos, base = local_positions(grids[s], i, j, rows, cols, drop)
                normal, colour, mask = vertex_data(hp, mp, ap, albedo, rows, cols, s)
                g = glb(fname)
                node = f"T_{i}_{j}_L{k}"
                mesh = g.mesh(node, [{"attributes": {"POSITION": pos, "NORMAL": normal, "COLOR_0": (colour, True),
                                                     "_MASKS": (mask, True)},
                                      "indices": tri.astype(np.uint32), "material": 0}])
                x0, y0 = entry["bounds"][:2]
                # The transform goes on after compression (finish_files): Draco's "scene" quantisation volume is
                # measured with node transforms, and must be exactly 0..UNITS in the units written here.
                g.node(node, mesh, extras={"translation": [x0, lo + base * step, -(y0 + CHUNK)],
                                           "scale": [step, step, step]})
                entry["lods"].append({"file": fname, "node": node, "tris": int(len(tri))})
            entry["lods"] = [e if e is not None else entry["lods"][-1] for e in entry["lods"]]
            chunks.append(entry)

    # The coarsest level again, merged by page (PAGE x PAGE chunks, one draw each) for pages wholly past
    # BANDS[-2]. Lossy-quantised (16 bits over 256 m: a few mm), which is nothing at 480 m.
    pages = []
    gp = Glb()
    gp.material("WB_terrain", material())
    s = STEPS[-1]
    for pj in range(N // PAGE):
        for pi in range(N // PAGE):
            pos_all, nrm_all, col_all, msk_all, tri_all, base = [], [], [], [], [], 0
            ids = []
            for j in range(pj * PAGE, (pj + 1) * PAGE):
                for i in range(pi * PAGE, (pi + 1) * PAGE):
                    rows, cols, drop, tri = chunk_mesh(qp, i, j, s, skirt)
                    q_v = grids[s][rows, cols] - drop
                    x = -HALF + cols
                    y = -HALF + rows
                    pos_all.append(np.column_stack([x, lo + q_v * step, -y]))
                    nrm, colour, mask = vertex_data(hp, mp, ap, albedo, rows, cols, s)
                    nrm_all.append(nrm)
                    col_all.append(colour)
                    msk_all.append(mask)
                    tri_all.append(tri + base)
                    base += len(rows)
                    ids.append(f"T_{i}_{j}")
            pos = np.concatenate(pos_all)
            origin = np.array([-HALF + pi * PAGE * CHUNK, 0.0, -(-HALF + (pj + 1) * PAGE * CHUNK)])
            node = f"TP_{pi}_{pj}_L{last}"
            mesh = gp.mesh(node, [{"attributes": {"POSITION": (pos - origin).astype(np.float32),
                                                  "NORMAL": np.concatenate(nrm_all),
                                                  "COLOR_0": (np.concatenate(col_all), True),
                                                  "_MASKS": (np.concatenate(msk_all), True)},
                                   "indices": np.concatenate(tri_all).astype(np.uint32), "material": 0}])
            gp.node(node, mesh, translation=origin)
            x0, y0 = -HALF + pi * PAGE * CHUNK, -HALF + pj * PAGE * CHUNK
            pages.append({"id": f"TP_{pi}_{pj}", "bounds": [x0, y0, x0 + PAGE * CHUNK, y0 + PAGE * CHUNK],
                          "file": f"{sub}/lod{last}_pages.glb", "node": node,
                          "tris": int(sum(len(t) for t in tri_all)), "chunks": ids})
    files[f"{sub}/lod{last}_pages.glb"] = gp

    jobs = []
    for name, g in sorted(files.items()):
        path = os.path.join(out_dir, *name.split("/"))
        exact = not name.endswith("_pages.glb")
        if exact:  # pins the quantisation volume to 0..UNITS (removed again by finish_files)
            tri = np.array([[0, 0, 0], [UNITS, UNITS, UNITS], [0, UNITS, 0]], np.float32)
            g.node(VOLUME, g.mesh(VOLUME, [{"attributes": {"POSITION": tri}, "indices": np.arange(3)}]))
        g.write(path)
        jobs.append({"path": path, "bits": {"POSITION": 16, "NORMAL": 10, "COLOR": 8, "GENERIC": 8},
                     "volume": "scene" if exact else "mesh", "exact": exact})
    index = {"chunks": chunks, "pages": pages, "flat": int(flat.sum()),
             "skirt_m": [round(float(skirt.min()) * step, 3), round(float(skirt.max()) * step, 3)],
             "seam_margin_m": round(float(seam_margin(grids, skirt)) * step, 4)}
    return index, jobs, tris


def finish_files(paths):
    """After Draco: puts each chunk node's transform (kept in its extras while compressing) on the node and drops
    the quantisation-volume helper. Edits the glb's JSON chunk only; the binary chunk is kept as it is."""
    import struct
    from .bake_gltf import read_json
    for path in paths:
        doc, _ = read_json(path)
        with open(path, "rb") as f:
            raw = f.read()
        clen = struct.unpack("<I", raw[12:16])[0]
        binary = raw[20 + clen:]
        nodes = doc["nodes"]
        drop = [k for k, n in enumerate(nodes) if n.get("name") == VOLUME]
        if not drop and not any("translation" in n.get("extras", {}) for n in nodes):
            continue
        for n in nodes:
            ex = n.get("extras", {})
            for key in ("translation", "scale"):
                if key in ex:
                    n[key] = ex.pop(key)
            if "extras" in n and not n["extras"]:
                del n["extras"]
        for k in sorted(drop, reverse=True):
            assert k == len(nodes) - 1, "the helper node is written last"
            mesh = nodes.pop(k).get("mesh")
            for sc in doc["scenes"]:
                sc["nodes"] = [x for x in sc["nodes"] if x != k]
            if mesh is not None and mesh == len(doc["meshes"]) - 1:
                doc["meshes"].pop()
        text = json.dumps(doc, separators=(",", ":")).encode("utf-8")
        text += b" " * ((-len(text)) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(text) + len(binary)))
            f.write(struct.pack("<II", len(text), 0x4E4F534A))
            f.write(text)
            f.write(binary)
