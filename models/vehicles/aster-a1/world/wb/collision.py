"""Collision from the drawn model (task 10 phase 2, PERF_PHYSICS_REVAMP.md decisions 7 and 8).

Run by build.py after the export is written (it needs `height()` as the game has it): every drawn object the kinds table
(docs/collision/kinds.md) calls solid is cut, loose part by loose part, into convex pieces from what is drawn in the car's band
(footprint.py), and those pieces are added to features.json as solids (`shape` "hull" or "cylinder", `fitted` true, `from` the
object). The hand-written solids they now cover are switched off (`solid` false, `fitted_by` "wb/collision.py"); a hand-written
solid with nothing drawn near it is switched off too (`undrawn` true): it was an invisible wall. The sights' solids are phase 3's
and stay as they are.

    run(out_dir)                -> the report, also written to out_dir/collision.json
"""

import fnmatch
import json
import math
import os
import re
import shutil
import struct
import subprocess
import time
import zlib

import bpy
import numpy as np

from . import footprint as fp

HERE = os.path.dirname(os.path.abspath(__file__))
WORLD = os.path.dirname(HERE)
ROOT = os.path.dirname(WORLD)  # models/vehicles/aster-a1
KINDS_MD = os.path.join(ROOT, "docs", "collision", "kinds.md")
SIGHT_COLLECTIONS = ("WB_Sights", "WB_Moving_sights")

THIN = 0.12  # m: a sheet or a thin rail is felt this thick (6 cm each side at most: section 3 allows 10)
POST_MIN = 0.06  # m: the least radius of a round post
ROUND = 1.18  # a piece whose furthest corner is within this of its nearest side, from its middle, is round: a cylinder
ROUND_MOST = 0.6  # m: ... if no wider than this (a round tank or a tower stays a hull)
UNDER = 0.3  # m: a piece standing on the ground reaches this far under it
REPLACE_NEAR = 0.35  # m: a hand-written solid's point this near a fitted piece is covered by it
DRAWN_NEAR = 1.0  # m: a hand-written solid with no drawn solid part this near any of its points has nothing drawn


def kinds():
    """The kinds table: [(pattern, kind)] in order."""
    rows = []
    with open(KINDS_MD, encoding="utf-8") as f:
        for line in f:
            m = re.match(r"^\|\s*`([^`]+)`\s*\|\s*([a-z-]+)\s*\|", line)
            if m:
                rows.append((m.group(1), m.group(2)))
    return rows


def kind_of(name, table):
    for pat, kind in table:
        if fnmatch.fnmatchcase(name, pat):
            return kind
    return None


class Ground:
    """height() from the game's own code (docs/collision/solids.ts): bilinear on its 1 m grid, and over the shapes with steps
    (pads, slabs, the ramp, kerbs) the highest felt ground within 10 to 20 cm on its fine grid, as the audit measures it."""

    def __init__(self, export_dir, scratch):
        subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(ROOT, "docs", "collision", "solids.ts"),
                        scratch, export_dir], check=True, cwd=ROOT, capture_output=True)
        with open(os.path.join(scratch, "solids.json"), encoding="utf8") as f:
            doc = json.load(f)
        self.head = doc["ground"]
        n = self.head["size"]
        self.g = np.fromfile(os.path.join(scratch, "ground.f32"), dtype="<f4").reshape(n[1], n[0]).astype(np.float64)
        fine = doc.get("fine") or {"step": 0.1, "windows": []}
        self.step = fine["step"]
        self.windows = [(w["origin"], w["size"], w["offset"]) for w in fine["windows"]]
        self.fine = np.fromfile(os.path.join(scratch, "fine.f32"), dtype="<f4").astype(np.float64) if self.windows else None
        # The 1 m cells some window touches: only points there are looked up again.
        self.cover = np.zeros_like(self.g, dtype=bool)
        for (x0, y0), (nx, ny), _ in self.windows:
            i0, j0 = int(x0 - self.head["origin"][0]), int(y0 - self.head["origin"][1])
            self.cover[max(0, j0):j0 + int(ny * self.step) + 2, max(0, i0):i0 + int(nx * self.step) + 2] = True

    def __call__(self, x, y):
        h = self.head
        x = np.asarray(x, dtype=np.float64)
        y = np.asarray(y, dtype=np.float64)
        u = np.clip(x - h["origin"][0], 0, h["size"][0] - 1.001)
        v = np.clip(y - h["origin"][1], 0, h["size"][1] - 1.001)
        i, j = np.floor(u).astype(np.int64), np.floor(v).astype(np.int64)
        fu, fv = u - i, v - j
        g = self.g
        out = g[j, i] * (1 - fu) * (1 - fv) + g[j, i + 1] * fu * (1 - fv) + g[j + 1, i] * (1 - fu) * fv + g[j + 1, i + 1] * fu * fv
        if not self.windows:
            return out
        shape = np.shape(out)
        at = np.nonzero(np.broadcast_to(self.cover[j, i], shape).reshape(-1))[0]
        if not len(at):
            return out
        xf, yf = np.broadcast_to(x, shape).reshape(-1)[at], np.broadcast_to(y, shape).reshape(-1)[at]
        of = np.array(out, dtype=np.float64).reshape(-1)
        st = self.step
        for (x0, y0), (nx, ny), off in self.windows:
            m = (xf >= x0) & (xf <= x0 + (nx - 1) * st) & (yf >= y0) & (yf <= y0 + (ny - 1) * st)
            if not m.any():
                continue
            ii = np.clip(np.floor((xf[m] - x0) / st).astype(np.int64), 0, nx - 2)
            jj = np.clip(np.floor((yf[m] - y0) / st).astype(np.int64), 0, ny - 2)
            w = self.fine[off:off + nx * ny].reshape(ny, nx)
            of[at[m]] = np.max([w[np.clip(jj + b, 0, w.shape[0] - 1), np.clip(ii + a, 0, w.shape[1] - 1)] for a in (-1, 0, 1, 2) for b in (-1, 0, 1, 2)], axis=0)
        return of.reshape(shape) if shape else float(of[0])


def tris_of(obj):
    m = obj.data
    m.calc_loop_triangles()
    nv, nt = len(m.vertices), len(m.loop_triangles)
    co = np.empty(nv * 3)
    m.vertices.foreach_get("co", co)
    co = co.reshape(nv, 3)
    t = np.empty(nt * 3, dtype=np.int64)
    m.loop_triangles.foreach_get("vertices", t)
    M = np.array(obj.matrix_world)
    return co @ M[:3, :3].T + M[:3, 3], t.reshape(nt, 3)


def piece_feature(poly, z0, z1, name):
    """A solid feature for one piece: a cylinder when round and small, else a hull."""
    poly = fp.simplify(poly, 16)
    centre, r_eq, ratio = fp.roundness(poly)
    if ratio < ROUND and r_eq < ROUND_MOST:
        r = max(POST_MIN, r_eq)
        return {"kind": "solid", "shape": "cylinder", "centre": [round(float(centre[0]), 3), round(float(centre[1]), 3), round((z0 + z1) / 2, 3)],
                "radius": round(r, 3), "height": round(z1 - z0, 3), "fitted": True, "from": name}
    poly = fp.widen(poly, THIN)
    return {"kind": "solid", "shape": "hull", "points": [[round(float(p[0]), 3), round(float(p[1]), 3)] for p in poly],
            "z0": round(z0, 3), "z1": round(z1, 3), "fitted": True, "from": name}


def thing_pieces(cells, top_of, zlow, ground, name, z0_fixed=None):
    """Pieces for one thing's cells in a band (`top_of(cells)` the top of what is drawn over some of them, `zlow` the lowest
    point drawn in the band)."""
    whole = top_of(cells)
    cells = fp.fill_cells(cells)
    major = (cells.max(axis=0) - cells.min(axis=0)).max() * fp.CELL
    most = max(32, int(major / 0.25))  # a safety stop: pieces stop being cut when each fits what is drawn
    out = []
    for poly, pc in fp.pieces(cells, most=most):
        if len(poly) < 3:
            continue
        g = ground(poly[:, 0], poly[:, 1])
        if z0_fixed is not None:
            # A piece at the roof's height starts there over all the ground under it (on a slope its lowest point may be a
            # little under the band's top as measured from the lower side).
            z0 = max(z0_fixed, float(g.max()) + fp.BAND[1] + 0.01)
        elif zlow - g.min() < fp.BAND[0] + UNDER:
            z0 = float(g.min()) - UNDER
        else:
            z0 = zlow
        top = top_of(pc)
        if not math.isfinite(top):
            top = whole  # filled cells inside a closed shell: the thing's own top
        if not math.isfinite(top) or top < z0 + 0.1:
            continue
        out.append(piece_feature(poly, float(z0), float(top), name))
    return out


def fit_object(obj, ground, movables):
    """Pieces for every thing drawn in a solid object (its band cells grouped where they touch: a barrier's rail, posts and
    bolts are one thing), and the cells it has (for telling drawn from undrawn)."""
    co, tris = tris_of(obj)
    if not len(tris):
        return [], np.zeros((0, 2))
    label = fp.components(len(co), tris)
    tri_label = label[tris[:, 0]]
    bc, bl, bz = fp.band_cells(co, tris, ground, tri_label, fp.BAND)
    rc, rl, rz = fp.band_cells(co, tris, ground, tri_label, fp.ROOF)
    # The movables drawn in the same object (photocell stands among gate posts) are not cut: they are movables.
    if len(movables):
        def free(ij):
            if not len(ij):
                return np.ones(0, dtype=bool)
            xy = (ij + 0.5) * fp.CELL
            d = np.min((xy[:, None, 0] - movables[None, :, 0]) ** 2 + (xy[:, None, 1] - movables[None, :, 1]) ** 2, axis=1)
            return d > (movables[:, 2].max() + 0.15) ** 2
        kb, kr = free(bc), free(rc)
        bc, bl, bz, rc, rl, rz = bc[kb], bl[kb], bz[kb], rc[kr], rl[kr], rz[kr]
    zmax = np.full(label.max() + 1, -np.inf)
    np.maximum.at(zmax, label, co[:, 2])

    def tops(rows_ij, rows_l):
        """top_of(cells): the highest top of the parts drawn over those cells."""
        key = (rows_ij[:, 0] + (1 << 20)) << 21 | (rows_ij[:, 1] + (1 << 20))
        o = np.argsort(key)
        sk, st = key[o], zmax[rows_l[o]]

        def top_of(c):
            k = (c[:, 0] + (1 << 20)) << 21 | (c[:, 1] + (1 << 20))
            lo, hi = np.searchsorted(sk, k, 'left'), np.searchsorted(sk, k, 'right')
            best = -np.inf
            for a, b in zip(lo[lo < hi], hi[lo < hi]):
                best = max(best, st[a:b].max())
            return best
        return top_of
    feats = []
    if len(bc):
        u, inv = np.unique(bc, axis=0, return_inverse=True)
        zl = np.full(len(u), np.inf)
        np.minimum.at(zl, inv.ravel(), bz)
        lab = fp.clusters(u)
        top_of = tops(bc, bl)
        for t in np.unique(lab):
            sel = lab == t
            if sel.sum() >= 1:  # even a bolt standing alone in the band is drawn: a thin post
                feats += thing_pieces(u[sel], top_of, float(zl[sel].min()), ground, obj.name)
    # Reaching further at the roof's height than in the band (a board over the road, a beam): its own pieces from there up.
    if len(rc):
        near = set(map(tuple, bc)) if len(bc) else set()
        keep = np.array([not any((i + a, j + b) in near for a in (-1, 0, 1) for b in (-1, 0, 1)) for i, j in rc]) if near else np.ones(len(rc), bool)
        rc2, rl2, rz2 = rc[keep], rl[keep], rz[keep]
        if len(rc2):
            u, inv = np.unique(rc2, axis=0, return_inverse=True)
            zl = np.full(len(u), np.inf)
            np.minimum.at(zl, inv.ravel(), rz2)
            lab = fp.clusters(u)
            top_of = tops(rc2, rl2)
            for t in np.unique(lab):
                sel = lab == t
                if sel.sum() >= 12:
                    feats += thing_pieces(u[sel], top_of, float(zl[sel].min()), ground, obj.name, z0_fixed=float(zl[sel].min()))
    cells = np.concatenate([bc, rc]) if len(bc) or len(rc) else np.zeros((0, 2), dtype=np.int64)
    return feats, (cells + 0.5) * fp.CELL


# ------------------------------------------------------------------ hand-written solids

def hand_points(f):
    """Points that stand for a hand-written solid's footprint."""
    k = f["kind"]
    if k == "solid":
        if f.get("shape") == "cylinder":
            return [f["centre"][:2]]
        if f.get("shape") == "box":
            cx, cy = f["centre"][:2]
            sx, sy = f["size"][:2]
            c, s = math.cos(f.get("yaw", 0)), math.sin(f.get("yaw", 0))
            out = [[cx, cy]]
            for u, v in ((-0.35, -0.35), (0.35, -0.35), (0.35, 0.35), (-0.35, 0.35)):
                out.append([cx + c * u * sx - s * v * sy, cy + s * u * sx + c * v * sy])
            return out
        return []
    if k in ("wall", "barrier"):
        pts = f["points"]
        out = []
        for a, b in zip(pts[:-1], pts[1:]):
            n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5))
            out += [[a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n] for t in range(n)]
        out.append(pts[-1][:2])
        return out
    if k == "sign":
        if isinstance(f.get("posts"), list):
            return [p[:2] for p in f["posts"]]
        return [f["position"][:2]]
    return []


def is_hand_solid(f):
    if f["kind"] == "solid":
        return not str(f.get("name", "")).startswith("sight_") and not f.get("fitted") and f.get("solid", True) is not False
    if f["kind"] == "wall":
        return f.get("solid", True) is not False
    if f["kind"] == "barrier":
        return f.get("solid", True) is not False
    if f["kind"] == "sign":
        return bool(f.get("solid"))
    return False


class PieceIndex:
    """Fitted pieces in 2 m buckets, for distance from a point."""

    def __init__(self, feats):
        self.cells = {}
        self.polys = []
        for f in feats:
            if f["shape"] == "cylinder":
                cx, cy = f["centre"][:2]
                r = f["radius"]
                poly = np.array([[cx + r * math.cos(a), cy + r * math.sin(a)] for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)])
            else:
                poly = np.array(f["points"])
            k = len(self.polys)
            self.polys.append(poly)
            lo, hi = np.floor(poly.min(axis=0) / 2).astype(int), np.floor(poly.max(axis=0) / 2).astype(int)
            for i in range(lo[0], hi[0] + 1):
                for j in range(lo[1], hi[1] + 1):
                    self.cells.setdefault((i, j), []).append(k)

    def near(self, x, y, d):
        i, j = int(math.floor(x / 2)), int(math.floor(y / 2))
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for k in self.cells.get((i + a, j + b), ()):
                    if poly_distance(self.polys[k], x, y) <= d:
                        return True
        return False


def poly_distance(poly, x, y):
    """Distance from (x, y) to a convex polygon (0 inside)."""
    n = len(poly)
    inside = True
    best = math.inf
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]
        if ex * (y - a[1]) - ey * (x - a[0]) < 0:
            inside = False
        l2 = ex * ex + ey * ey or 1e-12
        t = max(0.0, min(1.0, ((x - a[0]) * ex + (y - a[1]) * ey) / l2))
        best = min(best, math.hypot(x - a[0] - t * ex, y - a[1] - t * ey))
    return 0.0 if inside else best


# ------------------------------------------------------------------ the step

def run(out_dir, log=print):
    t0 = time.time()
    table = kinds()
    path = os.path.join(out_dir, "features.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    features = doc["features"]
    # A rebuild of collision alone (on an export that has it already) starts from the hand-written ones.
    features = [f for f in features if not f.get("fitted") and f["kind"] != "collision"]
    for f in features:
        if f.pop("fitted_by", None) or f.pop("undrawn", None):
            f.pop("solid", None) if f["kind"] in ("solid", "wall") else f.__setitem__("solid", True)
        f.pop("undrawn", None)
    scratch = os.path.join(out_dir, ".collision")
    os.makedirs(scratch, exist_ok=True)
    try:
        ground = Ground(os.path.abspath(out_dir), scratch)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    movables = np.array([[*f["position"][:2], f.get("radius", f.get("base", 0.4) / 2)] for f in features if f.get("movable")]).reshape(-1, 3)

    sight_objs = {o.name for c in SIGHT_COLLECTIONS if bpy.data.collections.get(c) for o in bpy.data.collections[c].all_objects}
    fitted, drawn, by_kind, unlisted, per_object, solid = [], [], {}, [], {}, []
    for o in bpy.data.objects:
        if o.type != "MESH" or not any(c.name.startswith("WB_") for c in o.users_collection):
            continue
        if o.name in sight_objs:
            by_kind["sight"] = by_kind.get("sight", 0) + 1
            continue
        k = kind_of(o.name, table)
        if k is None:
            unlisted.append(o.name)
            continue
        by_kind[k] = by_kind.get(k, 0) + 1
        if k == "solid":
            solid.append(o)
    if unlisted:
        raise RuntimeError(f"collision: objects no row of docs/collision/kinds.md matches: {sorted(unlisted)[:30]}")
    for o in solid:
        t1 = time.time()
        feats, cells = fit_object(o, ground, movables)
        per_object[o.name] = len(feats)
        fitted += feats
        if len(cells):
            drawn.append(cells)
        if time.time() - t1 > 2:
            log(f"collision:   {o.name}: {len(feats)} pieces, {time.time() - t1:.1f} s")

    index = PieceIndex(fitted)
    drawn_cells = set()
    for c in drawn:
        drawn_cells.update(map(tuple, np.floor(c / DRAWN_NEAR).astype(np.int64)))
    replaced, undrawn, kept = [], [], []
    for f in features:
        if not is_hand_solid(f):
            continue
        pts = hand_points(f)
        if not pts:
            continue
        cover = sum(index.near(x, y, REPLACE_NEAR) for x, y in pts) / len(pts)
        name = f.get("name") or f.get("what") or f.get("type") or f["kind"]
        if cover >= 0.6:
            f["solid"] = False
            f["fitted_by"] = "wb/collision.py"
            replaced.append(name)
        elif not any((int(math.floor(x / DRAWN_NEAR)) + a, int(math.floor(y / DRAWN_NEAR)) + b) in drawn_cells
                     for x, y in pts for a in (-1, 0, 1) for b in (-1, 0, 1)) and f["kind"] != "sign":
            f["solid"] = False
            f["undrawn"] = True
            undrawn.append(name)
        else:
            f["hand"] = True
            kept.append(name)
    # The hand-written solids, walls and barriers the pieces replace are only collision: left out of the export (signs stay,
    # switched off: their boards are named for other uses).
    features = [f for f in features if not (f.get("fitted_by") and f["kind"] in ("solid", "wall", "barrier"))]
    doc["features"] = features + [write_bin(out_dir, fitted)]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"))
    shapes = {}
    for f in fitted:
        shapes[f["shape"]] = shapes.get(f["shape"], 0) + 1
    report = {
        "note": "wb/collision.py: solids worked out from the drawn model (task 10 phase 2); the hand-written ones they cover are switched off",
        "objects": by_kind, "pieces": len(fitted), "shapes": shapes, "per_object": per_object,
        "replaced": sorted(replaced), "undrawn": sorted(undrawn), "kept_hand": sorted(kept),
    }
    with open(os.path.join(out_dir, "collision.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    report["scatter"] = fit_scatter(out_dir, log)
    with open(os.path.join(out_dir, "collision.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    world_sizes(out_dir, ("features.json", "scatter.json", BIN))
    log(f"collision: {len(fitted)} pieces {shapes} from {sum(1 for v in per_object.values() if v)} objects; hand-written "
        f"replaced {len(replaced)}, undrawn {len(undrawn)}, kept {len(kept)} ({time.time() - t0:.1f} s)")
    return report


BIN = "collision.bin"
XY, Z = 0.02, 0.01  # m a step in collision.bin: corners to 2 cm, heights to 1 cm


def write_bin(out_dir, fitted):
    """The fitted pieces as collision.bin (zlib, little-endian), read by src/world/terrain.ts `addFitted`: int32 count, then
    each piece: uint16 object (index into the feature's `objects`), uint8 corners n, int16 z0 and z1 (cm), int16 x and y of
    its first corner (2 cm steps), then n - 1 x int16 dx, dy to the next. Round posts go as twelve-sided hulls round them.
    Returns the features.json entry that names it (kind "collision")."""
    objects = sorted({f["from"] for f in fitted})
    at = {n: i for i, n in enumerate(objects)}
    out = [struct.pack("<i", len(fitted))]
    for f in fitted:
        if f["shape"] == "cylinder":
            cx, cy, cz = f["centre"]
            r = f["radius"] / math.cos(math.pi / 12)
            pts = [(cx + r * math.cos(a * math.pi / 6), cy + r * math.sin(a * math.pi / 6)) for a in range(12)]
            z0, z1 = cz - f["height"] / 2, cz + f["height"] / 2
        else:
            pts, z0, z1 = f["points"], f["z0"], f["z1"]
        q = [(int(round(x / XY)), int(round(y / XY))) for x, y in pts]
        q = [p for i, p in enumerate(q) if p != q[i - 1]] or q[:1]
        out.append(struct.pack("<HBhhhh", at[f["from"]], len(q), int(math.floor(z0 / Z)), int(math.ceil(z1 / Z)), *q[0]))
        out.append(b"".join(struct.pack("<hh", b[0] - a[0], b[1] - a[1]) for a, b in zip(q[:-1], q[1:])))
    with open(os.path.join(out_dir, BIN), "wb") as fh:
        fh.write(zlib.compress(b"".join(out), 9))
    return {"kind": "collision", "file": BIN, "pieces": len(fitted), "unit_xy": XY, "unit_z": Z, "objects": objects,
            "note": "task 10 phase 2: every solid drawn object's collision, worked out from its mesh by wb/collision.py"}


def read_bin(out_dir):
    """collision.bin back as pieces: [{'points', 'z0', 'z1', 'from'}] (for check.py)."""
    with open(os.path.join(out_dir, "features.json"), encoding="utf-8") as f:
        head = next((f for f in json.load(f)["features"] if f["kind"] == "collision"), None)
    if head is None:
        return []
    with open(os.path.join(out_dir, head["file"]), "rb") as fh:
        b = zlib.decompress(fh.read())
    n, = struct.unpack_from("<i", b, 0)
    o, out = 4, []
    for _ in range(n):
        obj, k, z0, z1, x, y = struct.unpack_from("<HBhhhh", b, o)
        o += 11
        pts = [(x, y)]
        for _ in range(k - 1):
            dx, dy = struct.unpack_from("<hh", b, o)
            o += 4
            pts.append((pts[-1][0] + dx, pts[-1][1] + dy))
        out.append({"points": [(px * head["unit_xy"], py * head["unit_xy"]) for px, py in pts], "z0": z0 * head["unit_z"],
                    "z1": z1 * head["unit_z"], "from": head["objects"][obj]})
    assert o == len(b), "collision.bin: bytes left over"
    return out


def world_sizes(out_dir, names):
    """world.json's sizes of the files rewritten here, and its totals by as much (both files load first)."""
    path = os.path.join(out_dir, "world.json")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        world = json.load(f)
    grow = 0
    for n in names:
        files = world.setdefault("files", {})
        if os.path.exists(os.path.join(out_dir, n)):
            size = os.path.getsize(os.path.join(out_dir, n))
            grow += size - files.get(n, 0)
            files[n] = size
    world["files"] = dict(sorted(world["files"].items()))
    t = world.get("totals")
    if t and grow:
        t["bytes"] += grow
        t["mb"] = round(t["bytes"] / 1e6, 2)
        for k in ("first_load_mb", "first_load_light_mb"):
            if k in t:
                t[k] = round(t[k] + grow / 1e6, 2)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(world, f, separators=(",", ":"))


# ------------------------------------------------------------------ the scatter's kinds

TREES = ("fir", "fir_young", "broadleaf", "broadleaf_b")
ROCKS = ("outcrop", "rock_l", "rock_m", "beach_rock")
TRUNK = (0.2, 0.3)  # m: a tree's trunk below its lowest branches (as the audit measures it)
CARDS = ("twigs", "leaves")  # a tree's needles and leaves: the car brushes through them


def flat(x, y):
    return np.zeros(np.shape(x))


def scatter_pieces(cells, most):
    hulls = []
    for poly, _ in fp.pieces(cells, most=most):
        if len(poly) >= 3:
            hulls.append([[round(float(x), 3), round(float(y), 3)] for x, y in fp.widen(fp.simplify(poly, 16), THIN)])
    return hulls


def fit_scatter(out_dir, log=print):
    """Each solid scatter kind's shape fitted to its near model, at scale 1 in its own axes, as `fit` beside the recipe's `solid`
    in scatter.json (the recipe's height still says which placements are low enough to be ground). Trees: a cylinder round the
    trunk at its foot (its middle may be off the origin), or the trunk's band footprint as pieces when it leans or forks there.
    Rocks, logs, driftwood and stumps: their footprint's pieces, from under the ground to the recipe's height."""
    path = os.path.join(out_dir, "scatter.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    fits = {}
    for kind, k in doc["kinds"].items():
        k.pop("fit", None)
        sol = k.get("solid")
        o = bpy.data.objects.get(f"Scatter_{kind}")
        if not sol or o is None or o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        nv, nt = len(me.vertices), len(me.loop_triangles)
        co = np.empty(nv * 3)
        me.vertices.foreach_get("co", co)
        co = co.reshape(nv, 3)
        t = np.empty(nt * 3, dtype=np.int64)
        me.loop_triangles.foreach_get("vertices", t)
        t = t.reshape(nt, 3)
        mi = np.empty(nt, dtype=np.int64)
        me.loop_triangles.foreach_get("material_index", mi)
        height = sol["radii"][2] if sol["shape"] == "ellipsoid" else sol["size"][2] if sol["shape"] == "box" else sol["height"]
        if kind in TREES:
            names = [m.name if m else "" for m in me.materials]
            trunk = np.array([not any(w in n for w in CARDS) for n in names])
            t = t[trunk[mi]]
            ij, _, _ = fp.band_cells(co, t, flat, np.zeros(len(t), dtype=np.int64), TRUNK)
            if not len(ij):
                continue
            lab = fp.clusters(ij, gap=0)
            xy = (ij + 0.5) * fp.CELL
            foot = lab[np.argmin(np.einsum("ij,ij->i", xy, xy))]
            c = ij[lab == foot]
            m = (c + 0.5).mean(axis=0) * fp.CELL
            r = max(POST_MIN, math.sqrt(len(c) * fp.CELL ** 2 / math.pi))
            k["fit"] = {"shape": "cylinder", "radius": round(r, 3), "height": height, "offset": [round(float(m[0]), 3), round(float(m[1]), 3)]}
            # A trunk that forks at its foot (broadleaf_b's stems): the stems' footprint as pieces when one round post misses them.
            lab1 = fp.clusters(ij, gap=1)
            stems = ij[lab1 == lab1[np.argmin(np.einsum("ij,ij->i", xy, xy))]]
            sxy = (stems + 0.5) * fp.CELL
            if np.mean(np.hypot(*(sxy - m).T) <= r + fp.CELL) < 0.9:
                hulls = scatter_pieces(fp.fill_cells(stems), 6)
                if hulls:
                    k["fit"] = {"shape": "hull", "pieces": hulls, "z0": -UNDER, "height": height}
        else:
            ij, _, _ = fp.band_cells(co, t, flat, np.zeros(len(t), dtype=np.int64), fp.BAND)
            if len(ij) < 8:
                continue
            # Rocks, logs, driftwood and stumps: their footprint's pieces (provisional: rocks were ellipsoids, whose round
            # outline left up to half a metre of drawn rock unfelt on the irregular ones).
            hulls = scatter_pieces(fp.fill_cells(ij), 64 if kind in ROCKS else 32)  # safety stops: cutting ends when every piece fits
            if hulls:
                k["fit"] = {"shape": "hull", "pieces": hulls, "z0": -UNDER, "height": height}
        if "fit" in k:
            fits[kind] = k["fit"]["shape"]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"))
    log(f"collision: scatter kinds fitted to their models: {fits}")
    return fits
