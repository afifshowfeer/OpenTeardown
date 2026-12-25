"""Footprints of drawn things in the car's height band, and convex pieces cut from them (task 10 phase 2).

Pure numpy: used by `collision.py` (the build) and, for the same answers, by `../collision_audit.py`. A footprint is a mask on
a CELL lattice: the drawn triangles between BAND[0] and BAND[1] above the felt ground, seen from above, closed shells filled.
"""

import math

import numpy as np

BAND = (0.2, 1.4)  # m above the felt ground: bumpers, doors, wheel arches (the audit's band; provisional)
ROOF = (1.4, 1.9)  # the roof's height, for things hanging over the road (a board, a beam)
CELL = 0.04


def connect(n, a, b):
    """Connected components of n nodes joined by edges (a, b): a label per node (repeated min and pointer jumping)."""
    parent = np.arange(n)
    while True:
        pa, pb = parent[a], parent[b]
        diff = pa != pb
        if not diff.any():
            break
        m = np.minimum(pa[diff], pb[diff])
        np.minimum.at(parent, pa[diff], m)
        np.minimum.at(parent, pb[diff], m)
        while True:
            p2 = parent[parent]
            if np.array_equal(p2, parent):
                break
            parent = p2
    return parent


def components(n, tris):
    """Loose parts: a label per vertex."""
    return connect(n, np.concatenate([tris[:, 0], tris[:, 1]]), np.concatenate([tris[:, 1], tris[:, 2]]))


def band_samples(co, tris, ground, band=BAND, cell=CELL):
    """Points on the triangles, cell/2 apart, whose height over `ground(x, y)` is within `band`: ((n, 3) x, y, z, (n,) the
    triangle each is on)."""
    p = co[tris]
    h = p[:, :, 2] - ground(p[:, :, 0], p[:, :, 1])
    keep = np.nonzero((h.min(axis=1) <= band[1]) & (h.max(axis=1) >= band[0]))[0]
    if not len(keep):
        return np.zeros((0, 3)), np.zeros(0, dtype=np.int64)
    p = p[keep]
    e = np.maximum(np.maximum(np.linalg.norm(p[:, 1] - p[:, 0], axis=1), np.linalg.norm(p[:, 2] - p[:, 1], axis=1)),
                   np.linalg.norm(p[:, 0] - p[:, 2], axis=1))
    steps = np.clip(np.ceil(e / (cell / 2)).astype(np.int64), 1, 1500)
    out, tri = [], []
    for s in np.unique(steps):
        sel = np.nonzero(steps == s)[0]
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1), indexing='ij')
        ok = (i + j) <= s
        u = (i[ok] / s)[None, :, None]
        v = (j[ok] / s)[None, :, None]
        chunk = max(1, 4_000_000 // u.shape[1])
        for c0 in range(0, len(sel), chunk):
            q = p[sel[c0:c0 + chunk]]
            pts = q[:, 0:1] * (1 - u - v) + q[:, 1:2] * u + q[:, 2:3] * v
            hh = pts[..., 2] - ground(pts[..., 0], pts[..., 1])
            k = np.nonzero((hh >= band[0]) & (hh <= band[1]))
            out.append(pts[k])
            tri.append(keep[sel[c0:c0 + chunk]][k[0]])
    if not out:
        return np.zeros((0, 3)), np.zeros(0, dtype=np.int64)
    return np.concatenate(out), np.concatenate(tri)


def fill_holes(m):
    """Cells not reachable from the border without crossing the drawn: inside a closed shell."""
    pad = np.pad(m, 1)
    free = ~pad
    idx = np.arange(pad.size).reshape(pad.shape)
    h = free[:, :-1] & free[:, 1:]
    v = free[:-1, :] & free[1:, :]
    lab = connect(pad.size, np.concatenate([idx[:, :-1][h], idx[:-1, :][v]]), np.concatenate([idx[:, 1:][h], idx[1:, :][v]]))
    outside = (lab == lab[0]).reshape(pad.shape)
    return ~outside[1:-1, 1:-1]


def raster(xy, cell=CELL):
    """The cells (i, j) the points fall in, holes filled: integer array (n, 2) of cell indices."""
    ij = np.floor(xy / cell).astype(np.int64)
    i0, j0 = ij.min(axis=0)
    w, h = ij.max(axis=0) - (i0, j0) + 1
    m = np.zeros((h, w), dtype=bool)
    m[ij[:, 1] - j0, ij[:, 0] - i0] = True
    if w > 2 and h > 2:
        m = fill_holes(m)
    jj, ii = np.nonzero(m)
    return np.stack([ii + i0, jj + j0], axis=1)


def hull2d(p):
    """Convex hull of 2D points, anticlockwise (Andrew's monotone chain)."""
    p = np.unique(np.round(p, 6), axis=0)
    if len(p) < 3:
        return p
    p = p[np.lexsort((p[:, 1], p[:, 0]))]

    def half(pts):
        out = []
        for q in pts:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (q[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(q)
        return out
    lower, upper = half(p), half(p[::-1])
    return np.array(lower[:-1] + upper[:-1])


def area(poly):
    x, y = poly[:, 0], poly[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) if len(poly) >= 3 else 0.0


def cells_hull(cells, cell=CELL):
    """The hull of a set of cells (their corners), from each row's end cells only."""
    if len(cells) == 0:
        return np.zeros((0, 2))
    o = np.lexsort((cells[:, 0], cells[:, 1]))
    c = cells[o]
    j = c[:, 1]
    first = np.r_[True, j[1:] != j[:-1]]
    last = np.r_[j[1:] != j[:-1], True]
    ends = np.concatenate([c[first], c[last]]).astype(np.float64) * cell
    corners = np.concatenate([ends, ends + (cell, 0), ends + (0, cell), ends + (cell, cell)])
    return hull2d(corners)


def clusters(ij, gap=1):
    """Touching groups of cells (8 neighbours, and `gap` empty cells bridged): a label per cell."""
    n = len(ij)
    if n == 0:
        return np.zeros(0, dtype=np.int64)
    key = (ij[:, 0].astype(np.int64) + (1 << 20)) << 21 | (ij[:, 1].astype(np.int64) + (1 << 20))
    o = np.argsort(key)
    sk = key[o]
    a, b = [], []
    r = gap + 1
    for di in range(0, r + 1):
        for dj in range(-r, r + 1):
            if di == 0 and dj <= 0:
                continue
            want = key + (di << 21) + dj
            pos = np.searchsorted(sk, want)
            pos = np.minimum(pos, n - 1)
            hit = sk[pos] == want
            a.append(np.nonzero(hit)[0])
            b.append(o[pos[hit]])
    return connect(n, np.concatenate(a), np.concatenate(b))


def simplify(poly, most=16):
    """Fewer corners for a convex polygon: drop the corner whose loss changes the area least, down to `most` (stays inside)."""
    poly = [tuple(p) for p in poly]
    while len(poly) > most:
        best, k = None, 0
        for i in range(len(poly)):
            a, b, c = poly[i - 1], poly[i], poly[(i + 1) % len(poly)]
            t = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
            if best is None or t < best:
                best, k = t, i
        poly.pop(k)
    return np.array(poly)


def widen(poly, least):
    """A convex polygon narrower than `least` across, made `least` across its narrowest way by pushing both faces out evenly."""
    n = len(poly)
    best = None
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        e = b - a
        ln = math.hypot(*e)
        if ln < 1e-9:
            continue
        nrm = np.array([e[1], -e[0]]) / ln
        d = (poly - a) @ nrm
        w = d.max() - d.min()
        if best is None or w < best[0]:
            best = (w, nrm, (d.max() + d.min()) / 2 + a @ nrm)
    if best is None:
        return poly
    w, nrm, _ = best
    if w >= least:
        return poly
    # Both faces pushed out by half the shortfall (the polygon swept along its narrowest way): no corner moves further
    # than that, where stretching about the middle threw a thin triangle's far corner out by twice its width.
    d = (least - w) / 2 * nrm
    return hull2d(np.vstack([poly + d, poly - d]))


DEEP = 2  # cells: no part of a piece may lie further than this from what is drawn (8 cm; section 3 allows 10)


def _keys(ij):
    return (ij[:, 0].astype(np.int64) + (1 << 20)) << 21 | (ij[:, 1].astype(np.int64) + (1 << 20))


def near_keys(cells, r=DEEP):
    """Sorted keys of every cell within r cells of `cells`, in the audit's octagonal steps (world/collision_audit.py `reach`: a cross,
    then a square, in turn), so that what passes here is within r cells there too."""
    k = _keys(cells)
    ball = {(0, 0)}
    for step in range(1, r + 1):
        grow = ((1, 0), (-1, 0), (0, 1), (0, -1)) if step % 2 else tuple((a, b) for a in (-1, 0, 1) for b in (-1, 0, 1))
        ball |= {(i + a, j + b) for i, j in ball for a, b in grow}
    out = [k + ((di << 21) + dj) for di, dj in sorted(ball)]
    return np.unique(np.concatenate(out))


def outside(poly, near, cell=CELL):
    """How many cells inside the polygon are not among `near` (sorted keys): felt there would be over DEEP cells from drawn."""
    if len(poly) < 3:
        return 0
    lo = np.floor(poly.min(axis=0) / cell).astype(np.int64)
    hi = np.floor(poly.max(axis=0) / cell).astype(np.int64)
    ii, jj = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    X, Y = (ii.ravel() + 0.5) * cell, (jj.ravel() + 0.5) * cell
    inside = np.ones(len(X), dtype=bool)
    n = len(poly)
    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        inside &= (bx - ax) * (Y - ay) - (by - ay) * (X - ax) >= 0
    k = _keys(np.stack([ii.ravel()[inside], jj.ravel()[inside]], axis=1))
    if not len(k):
        return 0
    pos = np.minimum(np.searchsorted(near, k), len(near) - 1)
    return int(np.count_nonzero(near[pos] != k))


def perimeter(poly):
    return float(np.sum(np.linalg.norm(np.roll(poly, -1, axis=0) - poly, axis=1))) if len(poly) >= 2 else 0.0


def pieces(cells, cell=CELL, fill=0.9, most=8):
    """Cuts a footprint (filled cells) into at most `most` convex pieces, each filling its hull by `fill` or more, and standing out
    of what is drawn nowhere by more than DEEP cells, where it can. Each cut is the one of 2 axes x 7 places that leaves the least hull area; the
    piece with the most hull outside the drawn is cut first. Returns (hull, cells) per piece."""
    near = near_keys(cells)

    def entry(c):
        h = cells_hull(c, cell)
        a = area(h)
        extra = a - len(c) * cell * cell
        # Small pieces need not fill their hull, but no piece may stand out of what is drawn (a dotted line of bolts is not one strip).
        full = (len(c) < 8 or len(c) * cell * cell >= fill * a) and outside(h, near, cell) == 0
        return [extra, c, h, full]
    work = [entry(cells)]
    while len(work) < most:
        open_ = [w for w in work if not w[3]]
        if not open_:
            break
        w = max(open_, key=lambda w: w[0])
        c = w[1]
        xy = c.astype(np.float64)
        m = xy.mean(axis=0)
        _, _, vt = np.linalg.svd(xy - m, full_matrices=False)
        best = None
        for ax in vt:
            t = (xy - m) @ ax
            for q in (0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8):
                cut = np.quantile(t, q)
                a, b = c[t <= cut], c[t > cut]
                if len(a) < 1 or len(b) < 1:
                    continue
                cost = area(cells_hull(a, cell)) + area(cells_hull(b, cell))
                if best is None or cost < best[0]:
                    best = (cost, a, b)
        if best is None:
            w[3] = True
            continue
        work.remove(w)
        work += [entry(best[1]), entry(best[2])]
    return [(w[2], w[1]) for w in work]


def roundness(poly):
    """(centre, radius of equal area, ratio of the furthest corner to the nearest side from the middle)."""
    m = poly.mean(axis=0)
    far = np.max(np.linalg.norm(poly - m, axis=1))
    near = far
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        e = b - a
        ln = math.hypot(*e)
        if ln > 1e-9:
            near = min(near, abs((m - a)[0] * e[1] - (m - a)[1] * e[0]) / ln)
    return m, math.sqrt(area(poly) / math.pi), far / max(near, 1e-6)


def band_cells(co, tris, ground, labels, band=BAND, cell=CELL):
    """The cells the triangles cover between `band` over the ground, per loose part, sampled `cell` apart and reduced as it
    goes (a long wall is millions of points otherwise): ((n, 2) cell i, j; (n,) the part's label; (n,) the lowest height there)."""
    p = co[tris]
    h = p[:, :, 2] - ground(p[:, :, 0], p[:, :, 1])
    keep = np.nonzero((h.min(axis=1) <= band[1]) & (h.max(axis=1) >= band[0]))[0]
    empty = (np.zeros((0, 2), dtype=np.int64), np.zeros(0, dtype=np.int64), np.zeros(0))
    if not len(keep):
        return empty
    p = p[keep]
    lab = labels[keep]
    e = np.maximum(np.maximum(np.linalg.norm(p[:, 1] - p[:, 0], axis=1), np.linalg.norm(p[:, 2] - p[:, 1], axis=1)),
                   np.linalg.norm(p[:, 0] - p[:, 2], axis=1))
    steps = np.clip(np.ceil(e / cell).astype(np.int64), 1, 2000)
    keys, zs = [], []

    def reduce(k, z):
        o = np.lexsort((z, k))
        k, z = k[o], z[o]
        first = np.ones(len(k), dtype=bool)
        first[1:] = k[1:] != k[:-1]
        return k[first], z[first]
    for s in np.unique(steps):
        sel = np.nonzero(steps == s)[0]
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1), indexing='ij')
        ok = (i + j) <= s
        u = (i[ok] / s)[None, :, None]
        v = (j[ok] / s)[None, :, None]
        chunk = max(1, 2_000_000 // u.shape[1])
        for c0 in range(0, len(sel), chunk):
            q = p[sel[c0:c0 + chunk]]
            pts = q[:, 0:1] * (1 - u - v) + q[:, 1:2] * u + q[:, 2:3] * v
            hh = pts[..., 2] - ground(pts[..., 0], pts[..., 1])
            k = np.nonzero((hh >= band[0]) & (hh <= band[1]))
            if not len(k[0]):
                continue
            ci = np.floor(pts[..., 0][k] / cell).astype(np.int64) + (1 << 20)
            cj = np.floor(pts[..., 1][k] / cell).astype(np.int64) + (1 << 20)
            key = (lab[sel[c0:c0 + chunk]][k[0]].astype(np.int64) << 42) | (ci << 21) | cj
            kk, zz = reduce(key, pts[..., 2][k])
            keys.append(kk)
            zs.append(zz)
    if not keys:
        return empty
    kk, zz = reduce(np.concatenate(keys), np.concatenate(zs))
    ci = ((kk >> 21) & ((1 << 21) - 1)) - (1 << 20)
    cj = (kk & ((1 << 21) - 1)) - (1 << 20)
    return np.stack([ci, cj], axis=1), kk >> 42, zz


def fill_cells(ij):
    """A set of cells with the holes inside closed shells filled: (n, 2)."""
    i0, j0 = ij.min(axis=0)
    w, h = ij.max(axis=0) - (i0, j0) + 1
    m = np.zeros((h, w), dtype=bool)
    m[ij[:, 1] - j0, ij[:, 0] - i0] = True
    if w > 2 and h > 2:
        m = fill_holes(m)
    jj, ii = np.nonzero(m)
    return np.stack([ii + i0, jj + j0], axis=1)


def sample_cells(p, ground, lo, hi, how, cell=CELL):
    """Per cell `cell` apart, the lowest (`how` "min") or highest ("max") point of the triangles `p` ((n, 3, 3)) that stands
    between `lo` and `hi` over the ground: ((m, 2) cell i, j; (m,) z). Sampled as band_cells is."""
    empty = (np.zeros((0, 2), dtype=np.int64), np.zeros(0))
    if not len(p):
        return empty
    e = np.maximum(np.maximum(np.linalg.norm(p[:, 1] - p[:, 0], axis=1), np.linalg.norm(p[:, 2] - p[:, 1], axis=1)),
                   np.linalg.norm(p[:, 0] - p[:, 2], axis=1))
    steps = np.clip(np.ceil(e / cell).astype(np.int64), 1, 2000)
    sign = 1.0 if how == "min" else -1.0
    keys, zs = [], []

    def reduce(k, z):
        o = np.lexsort((sign * z, k))
        k, z = k[o], z[o]
        first = np.ones(len(k), dtype=bool)
        first[1:] = k[1:] != k[:-1]
        return k[first], z[first]
    for s in np.unique(steps):
        sel = np.nonzero(steps == s)[0]
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1), indexing='ij')
        ok = (i + j) <= s
        u = (i[ok] / s)[None, :, None]
        v = (j[ok] / s)[None, :, None]
        chunk = max(1, 2_000_000 // u.shape[1])
        for c0 in range(0, len(sel), chunk):
            q = p[sel[c0:c0 + chunk]]
            pts = q[:, 0:1] * (1 - u - v) + q[:, 1:2] * u + q[:, 2:3] * v
            hh = pts[..., 2] - ground(pts[..., 0], pts[..., 1])
            k = np.nonzero((hh >= lo) & (hh <= hi))
            if not len(k[0]):
                continue
            ci = np.floor(pts[..., 0][k] / cell).astype(np.int64) + (1 << 20)
            cj = np.floor(pts[..., 1][k] / cell).astype(np.int64) + (1 << 20)
            kk, zz = reduce((ci << 21) | cj, pts[..., 2][k])
            keys.append(kk)
            zs.append(zz)
    if not keys:
        return empty
    kk, zz = reduce(np.concatenate(keys), np.concatenate(zs))
    ci = (kk >> 21) - (1 << 20)
    cj = (kk & ((1 << 21) - 1)) - (1 << 20)
    return np.stack([ci, cj], axis=1), zz
