"""Collision from the drawn model (task 10 phase 2, PERF_PHYSICS_REVAMP.md decisions 7 and 8).

Run by build.py after the export is written (it needs `height()` as the game has it): every drawn object the kinds table
(docs/collision/kinds.md) calls solid is cut, loose part by loose part, into convex pieces from what is drawn in the car's band
(footprint.py), and those pieces are added to features.json as solids (`shape` "hull" or "cylinder", `fitted` true, `from` the
object). The hand-written solids they now cover are switched off (`solid` false, `fitted_by` "wb/collision.py"); a hand-written
solid with nothing drawn near it is switched off too (`undrawn` true): it was an invisible wall. The sights' still models are
fitted the same way (task 10 phase 3) and their hand-written solids left out; the animals (sheep, deer: they move away from a
car) and the moving parts (a bell, a door's leaf, sails, gulls, swans) keep their hand-written solids.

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
ANIMALS = ("sight_sheep_", "sight_deer_")  # meshes of the sights' animals: not fitted (phase 3 makes them move)
ANIMAL_NEAR = 0.8  # m: a sight's hand-written cylinder (under ANIMAL_R) this near an animal's middle is that animal's
ANIMAL_R = 1.1

THIN = 0.12  # m: a sheet or a thin rail is felt this thick (6 cm each side at most: section 3 allows 10)
POST_MIN = 0.06  # m: the least radius of a round post
ROUND = 1.18  # a piece whose furthest corner is within this of its nearest side, from its middle, is round: a cylinder
ROUND_MOST = 0.6  # m: ... if no wider than this (a round tank or a tower stays a hull)
UNDER = 0.3  # m: a piece standing on the ground reaches this far under it
REPLACE_NEAR = 0.35  # m: a hand-written solid's point this near a fitted piece is covered by it
DRAWN_NEAR = 1.0  # m: a hand-written solid with no drawn solid part this near any of its points has nothing drawn
# Climbing (task 10 phase 3, step 2; *provisional*): steps, plinths, bases and low walls drawn on a sight are ground a tyre
# climbs where each rise from the ground or the top beside it is no more than RISE. The scatter's rounded stones are ground
# up to 0.45 m (lowThings.ts LOW), but a squared step that high stops a tyre dead: the gateway's 4 m lintel and the arches'
# deck, reached that way, stood as ground over the open space under them.
RISE = 0.25  # m
RAISED = 0.05  # m: a top less high than this over the ground is the ground itself
UP = 0.5  # a triangle whose normal points up more than this is a top a car may stand on
NEAR_TOP = 2  # cells: a top joins a climbable one this near (a riser stands in a cell between two treads)
FOOT = 4  # cells each way: the square a tyre stands on (0.36 m; provisional)
TOP_SURFACE = "rock"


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
    (pads, slabs, the ramp, kerbs) the highest felt ground within 10 to 20 cm on its fine grid, as the audit measures it; without
    the sights' climbable tops from the export (solids.ts --bare), which this step makes: with `late` (a collision file of
    tops written by this step, solids.ts --late), with those (the felt ground a car stands on, up on a sight's step too)."""

    def __init__(self, export_dir, scratch, late=None):
        subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(ROOT, "docs", "collision", "solids.ts"),
                        scratch, export_dir, "--bare"] + (["--late", late] if late else []), check=True, cwd=ROOT, capture_output=True)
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


def climb(co, tris, ground, support):
    """Where a car can climb onto what is drawn: {(i, j): z} of the tops it reaches from the ground by rises of no more than
    RISE, and the band's highest point per cell {(i, j): z}. A cell's top is its highest face up over `support` (the cells
    drawn in the band, closed shells filled: solid under it, where the faces of stones buried in a wall lie under the one a
    tyre meets), else its lowest (open under it: a floor under a lintel). A top higher than one rise counts only over
    `support`: a lintel or a bridge's deck has open space under it, not ground."""
    p = co[tris]
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    nz = n[:, 2] / (np.linalg.norm(n, axis=1) + 1e-12)
    ij, z = fp.sample_cells(p[nz > UP], ground, 0.6 * RAISED, 12.0, "min")
    if not len(ij):
        return {}, {}
    if support:
        hi_ij, hi_z = fp.sample_cells(p[nz > UP], ground, 0.6 * RAISED, 12.0, "max")
        highest_up = {(int(a), int(b)): float(zz) for (a, b), zz in zip(hi_ij, hi_z)}
        z = np.array([highest_up.get((int(a), int(b)), zz) if (int(a), int(b)) in support else zz for (a, b), zz in zip(ij, z)])
    g = ground((ij[:, 0] + 0.5) * fp.CELL, (ij[:, 1] + 0.5) * fp.CELL)
    over = {(int(a), int(b)): float(zz - gg) for (a, b), zz, gg in zip(ij, z, g)}
    tops = {(int(a), int(b)): float(zz) for (a, b), zz in zip(ij, z) if over[(int(a), int(b))] <= RISE or (int(a), int(b)) in support}
    tops = footing(tops)
    reach = [k for k in tops if over[k] <= RISE]
    ok = set(reach)
    while reach:
        i, j = reach.pop()
        zi = tops[(i, j)]
        for a in range(-NEAR_TOP, NEAR_TOP + 1):
            for b in range(-NEAR_TOP, NEAR_TOP + 1):
                k = (i + a, j + b)
                if k in tops and k not in ok and abs(tops[k] - zi) <= RISE:
                    ok.add(k)
                    reach.append(k)
    raised = {k: tops[k] for k in ok if over[k] > RAISED}
    hij, hz = fp.sample_cells(p, ground, fp.BAND[0], fp.BAND[1], "max")
    return raised, {(int(a), int(b)): float(zz) for (a, b), zz in zip(hij, hz)}


def footing(tops):
    """The tops a tyre can stand on: those within FOOT cells of which (a square about a tyre's footprint) no top is more than
    RISE from another. A step and its tread pass; a battered wall's face (a little higher every cell) and a roof's eaves do not:
    climbed cell by cell, they took the flood up a hut's walls onto its roof (phase 3)."""
    if not tops:
        return tops
    ij = np.array(list(tops), dtype=np.int64)
    zs = np.array(list(tops.values()))
    i0, j0 = ij.min(axis=0) - FOOT
    w, h = ij.max(axis=0) - (i0, j0) + 1 + FOOT
    hi = np.full((h, w), -np.inf)
    hi[ij[:, 1] - j0, ij[:, 0] - i0] = zs
    lo = np.full((h, w), np.inf)
    lo[ij[:, 1] - j0, ij[:, 0] - i0] = zs

    def slide(m, f):
        for axis in (0, 1):
            out = m.copy()
            for k in range(1, FOOT + 1):
                out = f(out, np.roll(m, k, axis=axis))
                out = f(out, np.roll(m, -k, axis=axis))
            m = out
        return m
    spread = slide(hi, np.maximum) - slide(lo, np.minimum)
    ok = spread[ij[:, 1] - j0, ij[:, 0] - i0] <= RISE
    return {k: z for k, z, o in zip(tops, zs, ok) if o}


def climbed(bc, raised, highest, ground):
    """Which band cells are steps a car climbs (dropped from the solids): those near a climbable top whose highest point is
    no more than RISE over the lowest top or open ground beside them (a riser between two treads, a plinth's edge, a low wall).
    A cell with a higher drop beside it to the open ground stays solid (a stair's side). Looked up all at once by sorted keys."""
    if not raised or not len(bc):
        return np.zeros(len(bc), dtype=bool)
    rij = np.array(list(raised), dtype=np.int64)
    rz = np.array(list(raised.values()), dtype=np.float64)
    o = np.argsort(fp._keys(rij))
    rk, rz = fp._keys(rij)[o], rz[o]
    bk = np.unique(fp._keys(bc))

    def find(sorted_keys, k):
        pos = np.minimum(np.searchsorted(sorted_keys, k), len(sorted_keys) - 1)
        return pos, sorted_keys[pos] == k
    bc = np.asarray(bc, dtype=np.int64)
    near = np.zeros(len(bc), dtype=bool)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            near |= find(rk, fp._keys(bc + (a, b)))[1]
    out = np.zeros(len(bc), dtype=bool)
    sel = np.nonzero(near)[0]
    if not len(sel):
        return out
    c = bc[sel]
    offs = [(a, b) for a in range(-NEAR_TOP, NEAR_TOP + 1) for b in range(-NEAR_TOP, NEAR_TOP + 1)]
    nb = (c[:, None, :] + np.array(offs)[None, :, :]).reshape(-1, 2)
    k = fp._keys(nb)
    pos, is_top = find(rk, k)
    _, in_band = find(bk, k)
    low = np.full(len(k), np.inf)
    low[is_top] = rz[pos[is_top]]
    open_ = ~is_top & ~in_band
    if open_.any():
        low[open_] = ground((nb[open_, 0] + 0.5) * fp.CELL, (nb[open_, 1] + 0.5) * fp.CELL)
    low = low.reshape(len(c), len(offs)).min(axis=1)
    high = np.array([highest.get((int(i), int(j)), math.inf) for i, j in c.tolist()])
    out[sel] = high - low <= RISE
    return out


def top_grid(raised, name):
    """The climbable tops as a grid of heights at the cells' middles (lowThings.ts Top; no top: nothing)."""
    ij = np.array(list(raised), dtype=np.int64)
    i0, j0 = ij.min(axis=0)
    cols, rows = ij.max(axis=0) - (i0, j0) + 1
    z0 = min(raised.values())
    mm = np.full((rows, cols), -32768, dtype=np.int32)
    for (i, j), z in raised.items():
        mm[j - j0, i - i0] = min(32767, int(round((z - z0) * 1000)))
    return {"from": name, "x0": (i0 + 0.5) * fp.CELL, "y0": (j0 + 0.5) * fp.CELL, "z0": z0, "step": fp.CELL,
            "cols": int(cols), "rows": int(rows), "mm": mm}


def climb_object(obj, ground):
    """The first pass for a sight (over the bare ground): what a car climbs on it, {(i, j): z} (climb), with the band's cells
    over that ground as the support."""
    co, tris = tris_of(obj)
    if not len(tris):
        return {}
    label = fp.components(len(co), tris)
    bc, _, _ = fp.band_cells(co, tris, ground, label[tris[:, 0]], fp.BAND)
    raised, _ = climb(co, tris, ground, set(map(tuple, fp.fill_cells(bc).tolist())) if len(bc) else set())
    return raised


def fit_object(obj, ground, movables, raised=None):
    """Pieces for every thing drawn in a solid object (its band cells grouped where they touch: a barrier's rail, posts and
    bolts are one thing), and the cells it has (for telling drawn from undrawn). With `raised` (climb_object's tops, and
    `ground` the felt ground with them), the band stands over the tops where a car climbs, and the steps still in it
    (climbed) are ground, not solid."""
    co, tris = tris_of(obj)
    if not len(tris):
        return [], np.zeros((0, 2))
    label = fp.components(len(co), tris)
    tri_label = label[tris[:, 0]]
    bc, bl, bz = fp.band_cells(co, tris, ground, tri_label, fp.BAND)
    if raised and len(bc):
        hij, hz = fp.sample_cells(co[tris], ground, fp.BAND[0], fp.BAND[1], "max")
        drop = climbed(bc, raised, {(int(a), int(b)): float(z) for (a, b), z in zip(hij, hz)}, ground)
        bc, bl, bz = bc[~drop], bl[~drop], bz[~drop]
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
        return not f.get("fitted") and f.get("solid", True) is not False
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
    features = [f for f in features if not f.get("fitted") and f["kind"] not in ("collision", "collision_late")]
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
    still = bpy.data.collections.get("WB_Sights")
    still = {o.name for o in still.all_objects} if still else set()
    # Their middles (the sights' meshes are made in place: their objects stand at the origin).
    animals = np.array([tris_of(o)[0][:, :2].mean(axis=0) for o in bpy.data.objects
                        if o.name in still and o.data and o.data.name.startswith(ANIMALS)]).reshape(-1, 2)
    fitted, drawn, by_kind, unlisted, per_object, solid = [], [], {}, [], {}, []
    for o in bpy.data.objects:
        if o.type != "MESH" or not any(c.name.startswith("WB_") for c in o.users_collection):
            continue
        if o.name in sight_objs:
            animal = o.data.name.startswith(ANIMALS)
            k = "sight" if o.name in still and not animal else "sight-animal" if animal else "sight-moving"
            by_kind[k] = by_kind.get(k, 0) + 1
            if k == "sight":
                solid.append(o)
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
    # Two passes for the sights: what a car climbs on them over the bare ground, then every object's band over the felt
    # ground with those tops (a car up on a plinth or a deck meets what stands 0.2 to 1.4 m over it, as the audit measures).
    tops, raised_of = [], {}
    for o in solid:
        if o.name in still:
            raised = climb_object(o, ground)
            if raised:
                raised_of[o.name] = raised
                tops.append(top_grid(raised, o.name))
    if tops:
        late = os.path.join(out_dir, ".collision_tops.bin")
        objects = sorted({t["from"] for t in tops})
        with open(late, "wb") as fh:
            fh.write(zlib.compress(encode([], tops, objects), 9))
        with open(late + ".json", "w", encoding="utf-8") as fh:
            json.dump({"kind": "collision_late", "file": os.path.basename(late), "pieces": 0, "tops": len(tops), "unit_xy": XY,
                       "unit_z": Z, "top_z": TOP_Z, "objects": objects}, fh)
        os.makedirs(scratch, exist_ok=True)
        try:
            ground = Ground(os.path.abspath(out_dir), scratch, late)
        finally:
            shutil.rmtree(scratch, ignore_errors=True)
            for f in (late, late + ".json"):
                os.remove(f)
        log(f"collision: {len(tops)} sights' tops, the felt ground with them ({time.time() - t0:.1f} s)")
    for o in solid:
        t1 = time.time()
        feats, cells = fit_object(o, ground, movables, raised_of.get(o.name))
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
        sight = str(f.get("name", "")).startswith("sight_")
        if sight and f.get("shape") == "cylinder" and f["radius"] < ANIMAL_R and len(animals) and \
                np.min(np.hypot(*(animals - np.array(f["centre"][:2])).T)) < ANIMAL_NEAR:
            f["hand"] = True
            kept.append(f.get("name", "sight"))
            continue
        if sight:
            # A still sight's hand-written solids are all covered by its fitted pieces (the boxes typed by hand stand over
            # gaps, doorways and the space under arches: those are open now).
            f["solid"] = False
            f["fitted_by"] = "wb/collision.py"
            replaced.append(f["name"])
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
    doc["features"] = features + write_bin(out_dir, fitted, tops, late=still)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"))
    shapes = {}
    for f in fitted:
        shapes[f["shape"]] = shapes.get(f["shape"], 0) + 1
    report = {
        "note": "wb/collision.py: solids worked out from the drawn model (task 10 phase 2); the hand-written ones they cover are switched off",
        "objects": by_kind, "pieces": len(fitted), "shapes": shapes, "per_object": per_object,
        "tops": {t["from"]: [t["cols"], t["rows"], int((t["mm"] > -32768).sum())] for t in tops},
        "replaced": sorted(replaced), "undrawn": sorted(undrawn), "kept_hand": sorted(kept),
    }
    with open(os.path.join(out_dir, "collision.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    report["scatter"] = fit_scatter(out_dir, log)
    report["tops"]["probes"] = write_top_probes(out_dir, [coarse(t) for t in tops])
    with open(os.path.join(out_dir, "collision.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    world_sizes(out_dir, ("features.json", "scatter.json", BIN, "collision.json"), late=(LATE_BIN,))
    log(f"collision: {len(fitted)} pieces {shapes} from {sum(1 for v in per_object.values() if v)} objects; hand-written "
        f"replaced {len(replaced)}, undrawn {len(undrawn)}, kept {len(kept)} ({time.time() - t0:.1f} s)")
    return report


FLAT = 10  # mm: a probe stands where the tops round it (8 cm each way) are within this of each other (rough stone)


def coarse(t):
    """A top as collision_sights.bin keeps it (every TOP_STEP cells): {from, x0, y0, step, z} with z absolute, NaN where none."""
    mm = t["mm"][::TOP_STEP, ::TOP_STEP]
    return {"from": t["from"], "x0": t["x0"], "y0": t["y0"], "step": t["step"] * TOP_STEP,
            "z": np.where(mm == -32768, np.nan, t["z0"] + mm / 1000)}


def top_probes(obj, t, most=48, seed=0):
    """Drawn = felt on the climbable tops (phase 3, the new probes): rays cast straight down onto the object's own mesh at
    up to `most` grid points of the top `t` (coarse, or decode's) where it is flat (its eight neighbours within FLAT), from
    30 cm over it. [{x, y, z, object}]: z where the ray met an upward face."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    zz = t["z"]
    rows, cols = zz.shape
    if rows < 3 or cols < 3:
        return []
    win = np.array([zz[1 + b:rows - 1 + b, 1 + a:cols - 1 + a] for a in (-1, 0, 1) for b in (-1, 0, 1)])
    with np.errstate(invalid="ignore"):
        flat = ~np.isnan(win).any(axis=0) & (np.nanmax(win, axis=0) - np.nanmin(win, axis=0) <= FLAT / 1000)
    jj, ii = np.nonzero(flat)
    if not len(jj):
        return []
    rng = np.random.default_rng(seed)
    pick = rng.choice(len(jj), min(most, len(jj)), replace=False)
    co, tris = tris_of(obj)
    bvh = BVHTree.FromPolygons([tuple(v) for v in co], [tuple(int(k) for k in tr) for tr in tris])
    out = []
    for k in pick:
        j, i = int(jj[k]) + 1, int(ii[k]) + 1
        x, y = t["x0"] + i * t["step"], t["y0"] + j * t["step"]
        hit, nrm, _, _ = bvh.ray_cast(Vector((x, y, float(zz[j, i]) + 0.3)), Vector((0, 0, -1)), 0.6)
        if hit is not None and nrm.z > UP:
            out.append({"x": round(x, 4), "y": round(y, 4), "z": round(hit.z, 4), "object": t["from"]})
    return out


def write_top_probes(out_dir, tops):
    """probes.json gets `sight_tops` (tests/sightTops.test.ts): top_probes for every top (coarse or decode's). Returns how many."""
    path = os.path.join(out_dir, "probes.json")
    if not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    doc["sight_tops"] = [p for n, t in enumerate(tops) if bpy.data.objects.get(t["from"]) for p in top_probes(bpy.data.objects[t["from"]], t, seed=n)]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, separators=(",", ":"))
    return len(doc["sight_tops"])


def remake_probes(out_dir):
    """The sight tops' probes again from collision_sights.bin as it is (with the built world open): write_top_probes."""
    read_bin(out_dir)
    return write_top_probes(out_dir, read_bin.tops)


BIN = "collision.bin"
LATE_BIN = "collision_sights.bin"  # the sights' pieces and tops, fetched after the first view (phase 3: the phones' first load)
XY, Z = 0.02, 0.01  # m a step in collision.bin: corners to 2 cm, heights to 1 cm
TOP_STEP = 2  # cells: the climbable tops go every 8 cm (4 cm made collision.bin 0.5 MB)
TOP_Z = 0.01  # m a step in the tops' heights


def encode(fitted, tops, objects):
    """One collision file's bytes before deflating (zlib, little-endian), read by src/world/terrain.ts `addCollision`:
    int32 count, then each piece: uint16 object (index into the entry's `objects`), uint8 corners n (+128: the steps below are
    int8), int16 z0 and z1 (cm), int32 x and y of its first corner (2 cm steps; int16 reached only 655 m, short of the sea
    stack), then n - 1 steps dx, dy to the next corner, int8 or int16. Round posts go as twelve-sided hulls round them.
    Then the climbable tops (phase 3): int32 count, each uint16 object, float32 x0, y0, z0, step, uint16 cols, rows, then
    cols x rows int16 row by row: the first of a row its height over z0 in cm, each next the change from the one before it
    (-32768: no top there, and the next counts from 0)."""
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
        d = [(b[0] - a[0], b[1] - a[1]) for a, b in zip(q[:-1], q[1:])]
        small = all(-128 <= u <= 127 and -128 <= v <= 127 for u, v in d)
        out.append(struct.pack("<HBhhii", at[f["from"]], len(q) | (128 if small else 0), int(math.floor(z0 / Z)), int(math.ceil(z1 / Z)), *q[0]))
        out.append(b"".join(struct.pack("<bb" if small else "<hh", u, v) for u, v in d))
    out.append(struct.pack("<i", len(tops)))
    for t in tops:
        mm = t["mm"][::TOP_STEP, ::TOP_STEP]
        rows, cols = mm.shape
        none = mm == -32768
        cm = np.where(none, 0, np.round(mm / (1000 * TOP_Z))).astype(np.int64)
        prev = np.concatenate([np.zeros((rows, 1), dtype=np.int64), cm[:, :-1]], axis=1)
        prev[:, 1:][none[:, :-1]] = 0
        dd = np.clip(cm - prev, -32767, 32767)
        dd[none] = -32768
        out.append(struct.pack("<HffffHH", at[t["from"]], t["x0"], t["y0"], t["z0"], t["step"] * TOP_STEP, cols, rows))
        out.append(dd.astype("<i2").tobytes())
    return b"".join(out)


def write_bin(out_dir, fitted, tops=(), late=()):
    """collision.bin (the pieces of every object not in `late`) and collision_sights.bin (the pieces and tops of those in
    `late`): encode. Returns the features.json entries that name them (kinds "collision" and "collision_late")."""
    entries = []
    for name, kind, ps, ts in ((BIN, "collision", [f for f in fitted if f["from"] not in late], [t for t in tops if t["from"] not in late]),
                               (LATE_BIN, "collision_late", [f for f in fitted if f["from"] in late], [t for t in tops if t["from"] in late])):
        objects = sorted({f["from"] for f in ps} | {t["from"] for t in ts})
        with open(os.path.join(out_dir, name), "wb") as fh:
            fh.write(zlib.compress(encode(ps, ts, objects), 9))
        entries.append({"kind": kind, "file": name, "pieces": len(ps), "tops": len(ts), "unit_xy": XY, "unit_z": Z, "top_z": TOP_Z,
                        "objects": objects, "note": "task 10 phases 2 and 3: collision worked out from the drawn models by wb/collision.py"
                        + ("; the sights', fetched after the first view" if kind == "collision_late" else "")})
    return entries


def decode(b, head):
    """encode's bytes back: (pieces [{'points', 'z0', 'z1', 'from'}], tops [{'from', 'x0', 'y0', 'z0', 'step', 'cols', 'rows', 'z'}])."""
    n, = struct.unpack_from("<i", b, 0)
    o, out = 4, []
    for _ in range(n):
        obj, k, z0, z1, x, y = struct.unpack_from("<HBhhii", b, o)
        o += 15
        small, k = k & 128, k & 127
        pts = [(x, y)]
        for _ in range(k - 1):
            dx, dy = struct.unpack_from("<bb" if small else "<hh", b, o)
            o += 2 if small else 4
            pts.append((pts[-1][0] + dx, pts[-1][1] + dy))
        out.append({"points": [(px * head["unit_xy"], py * head["unit_xy"]) for px, py in pts], "z0": z0 * head["unit_z"],
                    "z1": z1 * head["unit_z"], "from": head["objects"][obj]})
    tops = []
    m, = struct.unpack_from("<i", b, o)
    o += 4
    for _ in range(m):
        obj, x0, y0, z0, step, cols, rows = struct.unpack_from("<HffffHH", b, o)
        o += 22
        dd = np.frombuffer(b, dtype="<i2", count=cols * rows, offset=o).reshape(rows, cols).astype(np.int64)
        o += 2 * cols * rows
        z = np.full((rows, cols), np.nan)
        for j in range(rows):
            run = 0
            for i in range(cols):
                if dd[j, i] == -32768:
                    run = 0
                    continue
                run += dd[j, i]
                z[j, i] = z0 + run * head.get("top_z", TOP_Z)
        tops.append({"from": head["objects"][obj], "x0": x0, "y0": y0, "z0": z0, "step": step, "cols": cols, "rows": rows, "z": z})
    assert o == len(b), "collision file: bytes left over"
    return out, tops


def read_bin(out_dir):
    """Both collision files back as pieces (for check.py); their tops in read_bin.tops."""
    with open(os.path.join(out_dir, "features.json"), encoding="utf-8") as f:
        heads = [f for f in json.load(f)["features"] if f["kind"] in ("collision", "collision_late")]
    out, tops = [], []
    for head in heads:
        with open(os.path.join(out_dir, head["file"]), "rb") as fh:
            p, t = decode(zlib.decompress(fh.read()), head)
        out += p
        tops += t
    read_bin.tops = tops
    return out


def world_sizes(out_dir, names, late=()):
    """world.json's sizes of the files rewritten here, and its totals by as much (`names` load first, `late` after the first
    view)."""
    path = os.path.join(out_dir, "world.json")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        world = json.load(f)
    grow = later = 0
    for n in late:
        files = world.setdefault("files", {})
        if os.path.exists(os.path.join(out_dir, n)):
            size = os.path.getsize(os.path.join(out_dir, n))
            later += size - files.get(n, 0)
            files[n] = size
    for n in names:
        files = world.setdefault("files", {})
        if os.path.exists(os.path.join(out_dir, n)):
            size = os.path.getsize(os.path.join(out_dir, n))
            grow += size - files.get(n, 0)
            files[n] = size
    world["files"] = dict(sorted(world["files"].items()))
    t = world.get("totals")
    if t and later:
        t["bytes"] += later
        t["mb"] = round(t["bytes"] / 1e6, 2)
        if "after_first_view_mb" in t:
            t["after_first_view_mb"] = round(t["after_first_view_mb"] + later / 1e6, 2)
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
