"""Building blocks for the sights along the roads (sights.py): shapes as plain numpy triangles, each corner with a colour,
a roughness and a way to weather, so that every sight on the island is drawn with one material and no texture of its own.

A `Shape` is added to another with +. Shapes are made at a quality `q`: 0 near, 1 middle, 2 far. Round things take fewer
sides and small things are left out as it rises (`sides`, `Shape.none`), which keeps thin parts whole where an edge
collapse would shred them; what is grown rather than built (animals, rock) is a field of distances (`grow`), read
on a coarser grid.

Corner data, as the game's shader reads it (src/scene/worldSights.ts):
  colour  linear RGB, and how open to the sky the place is (worked out in bake_sights.py)
  surf    roughness, metalness, wear, sway
          wear: 0 none; to 0.5 how far paint has gone to rust and bare wood; over 0.5 rock, 1 fully
          sway: 0.5 still; over it a cloth, how far (2 m a unit) the wind moves it; under it a wing, how hard it beats
"""

import math

import numpy as np


class M:
    """A material: linear colour, roughness, metalness, wear (0..1), rock (0..1), sway (m), flap (0..1)."""

    def __init__(self, rgb, rough=0.6, metal=0.0, wear=0.25, rock=0.0, sway=0.0, flap=0.0):
        self.rgb = np.array(rgb, float)
        code = 0.5 + 0.5 * rock if rock else 0.48 * wear
        self.surf = np.array([rough, metal, code, 0.5 + sway / 2 - flap / 2], float)

    def but(self, rgb=None, k=1.0, **kw):
        m = M.__new__(M)
        m.rgb = (self.rgb if rgb is None else np.array(rgb, float)) * k
        m.surf = self.surf.copy()
        if "rough" in kw:
            m.surf[0] = kw["rough"]
        if "wear" in kw:
            m.surf[2] = 0.48 * kw["wear"]
        if "sway" in kw:
            m.surf[3] = 0.5 + kw["sway"] / 2
        return m


# Paint that has seen thirty winters, and what the islanders had to hand.
RED = M((0.36, 0.035, 0.022), 0.5, wear=0.45)
CREAM = M((0.62, 0.53, 0.37), 0.55, wear=0.4)
GOLD = M((0.50, 0.27, 0.045), 0.42, wear=0.4)
TEAL = M((0.025, 0.19, 0.19), 0.5, wear=0.45)
BLUE = M((0.035, 0.10, 0.27), 0.5, wear=0.45)
WHITE = M((0.66, 0.65, 0.60), 0.6, wear=0.35)
BLACK = M((0.018, 0.018, 0.02), 0.5, wear=0.3)
STEEL = M((0.17, 0.155, 0.14), 0.55, wear=0.7)
RUST = M((0.135, 0.052, 0.022), 0.9, wear=0.9)
BRASS = M((0.50, 0.32, 0.10), 0.35, metal=0.85, wear=0.1)
MIRROR = M((0.80, 0.84, 0.86), 0.04, metal=1.0, wear=0.0)
GLASS = M((0.05, 0.07, 0.075), 0.08, wear=0.0)
WOOD = M((0.20, 0.145, 0.09), 0.85, wear=0.2)
GREY_WOOD = M((0.25, 0.23, 0.195), 0.9, wear=0.1)
TAR = M((0.035, 0.032, 0.03), 0.7, wear=0.3)
CLOTH = M((0.60, 0.52, 0.38), 0.95, wear=0.0)
ROPE = M((0.28, 0.21, 0.12), 0.95, wear=0.0)
ROCK = M((0.145, 0.14, 0.128), 0.95, rock=1.0)
STRAW = M((0.42, 0.31, 0.12), 0.95, wear=0.0)


class Shape:
    """Triangles: pos and nrm (n, 3, 3), col (n, 3, 3), surf (n, 3, 4)."""

    def __init__(self, pos, nrm, col, surf):
        self.pos, self.nrm, self.col, self.surf = pos, nrm, col, surf

    @staticmethod
    def none():
        return Shape(np.zeros((0, 3, 3)), np.zeros((0, 3, 3)), np.zeros((0, 3, 3)), np.zeros((0, 3, 4)))

    def __len__(self):
        return len(self.pos)

    def __add__(self, o):
        return Shape(*(np.concatenate([getattr(self, k), getattr(o, k)]) for k in ("pos", "nrm", "col", "surf")))

    def moved(self, at=(0, 0, 0), turn=None, scale=1.0):
        """Scaled (a number or three), turned (a 3 x 3 matrix), then moved."""
        s = np.broadcast_to(np.asarray(scale, float), 3)
        R = np.eye(3) if turn is None else turn
        n = self.nrm / s
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)
        out = Shape((self.pos * s) @ R.T + np.asarray(at, float), n @ R.T, self.col, self.surf)
        if np.prod(s) < 0:
            out.pos, out.nrm, out.col, out.surf = (a[:, ::-1] for a in (out.pos, out.nrm, out.col, out.surf))
        return out

    def bent(self, f):
        """Every corner moved by f(points) -> points; normals worked out again from the triangles round each place."""
        return soup(f(self.pos.reshape(-1, 3)).reshape(-1, 3, 3), None, self.col, self.surf, smooth=40.0)

    def painted(self, f):
        """Colours changed by f(points, colours, normals) -> colours."""
        c = f(self.pos.reshape(-1, 3), self.col.reshape(-1, 3), self.nrm.reshape(-1, 3))
        return Shape(self.pos, self.nrm, np.clip(c, 0, 1).reshape(-1, 3, 3), self.surf)

    def box(self):
        p = self.pos.reshape(-1, 3)
        return p.min(0), p.max(0)


def total(shapes):
    shapes = [s for s in shapes if len(s)]
    if not shapes:
        return Shape.none()
    return Shape(*(np.concatenate([getattr(s, k) for s in shapes]) for k in ("pos", "nrm", "col", "surf")))


# ---------------------------------------------------------------- turns

def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], float)


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], float)


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], float)


def along(d, up=(0, 0, 1)):
    """A turn taking +Z to the direction d."""
    z = np.asarray(d, float) / np.linalg.norm(d)
    u = np.asarray(up, float)
    if abs(z @ u) > 0.98:
        u = np.array([1.0, 0, 0])
    x = np.cross(u, z)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(z, x), z], 1)


def sides(n, q):
    """How many sides a round thing has at quality q."""
    return max(3, int(round(n * (1.0, 0.5, 0.3)[q])))


# ---------------------------------------------------------------- triangles

def soup(tri, nrm, col, surf, smooth=None):
    """A Shape from triangles; normals as given, or flat, or (smooth, degrees) shared between triangles that meet at
    less than that angle."""
    tri = np.asarray(tri, float).reshape(-1, 3, 3)
    face = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    area = np.linalg.norm(face, axis=1)
    keep = area > 1e-9
    tri, face = tri[keep], face[keep]
    unit = face / area[keep][:, None]
    n = len(tri)
    col = np.broadcast_to(col, (len(keep), 3, 3))[keep] if np.ndim(col) == 3 else np.broadcast_to(col, (n, 3, 3))
    surf = np.broadcast_to(surf, (len(keep), 3, 4))[keep] if np.ndim(surf) == 3 else np.broadcast_to(surf, (n, 3, 4))
    if nrm is not None:
        nrm = np.asarray(nrm, float).reshape(-1, 3, 3)[keep]
    elif smooth is None:
        nrm = np.repeat(unit[:, None], 3, 1)
    else:
        key = np.round(tri.reshape(-1, 3) * 2000).astype(np.int64)
        _, at = np.unique(key, axis=0, return_inverse=True)
        at = at.reshape(-1)
        order = np.argsort(at, kind="stable")
        corner_face = np.repeat(face, 3, 0)
        corner_unit = np.repeat(unit, 3, 0)
        nrm = np.zeros((3 * n, 3))
        starts = np.flatnonzero(np.r_[True, np.diff(at[order]) > 0])
        ends = np.r_[starts[1:], len(order)]
        limit = math.cos(math.radians(smooth))
        for k in np.unique(ends - starts):
            rows = np.flatnonzero(ends - starts == k)
            for part in np.array_split(rows, max(1, len(rows) * k * k // 2_000_000 + 1)):
                group = order[starts[part][:, None] + np.arange(k)]
                u, f = corner_unit[group], corner_face[group]
                near = np.einsum("aik,ajk->aij", u, u) > limit
                nrm[group] = np.einsum("aij,ajk->aik", near, f)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
        nrm = nrm.reshape(-1, 3, 3)
    return Shape(tri, np.array(nrm), np.array(col, float), np.array(surf, float))


def grid(P, m, around=False, smooth=40.0, flip=False):
    """A sheet through P[rows, columns, 3], joined at its sides when `around`. m: an M, or one for each column's strip."""
    P = np.asarray(P, float)
    if around:
        P = np.concatenate([P, P[:, :1]], 1)
    a, b, c, d = P[:-1, :-1], P[:-1, 1:], P[1:, 1:], P[1:, :-1]
    t = np.stack([np.stack([a, b, c], -2), np.stack([a, c, d], -2)], 2)  # rows, cols, 2, 3, 3
    if flip:
        t = t[..., ::-1, :]
    rows, cols = t.shape[:2]
    if isinstance(m, M):
        col, surf = m.rgb, m.surf
        return soup(t.reshape(-1, 3, 3), None, np.broadcast_to(col, (rows * cols * 2, 3, 3)),
                    np.broadcast_to(surf, (rows * cols * 2, 3, 4)), smooth)
    pick = np.array([[int(m(r, k)) for k in range(cols)] for r in range(rows)]) if callable(m) \
        else np.broadcast_to(np.arange(cols) % len(m), (rows, cols))
    mats = m.mats if callable(m) else m
    C = np.array([x.rgb for x in mats])[pick]
    S = np.array([x.surf for x in mats])[pick]
    C = np.repeat(C.reshape(-1, 3), 2, 0)[:, None]
    S = np.repeat(S.reshape(-1, 4), 2, 0)[:, None]
    n = rows * cols * 2
    return soup(t.reshape(-1, 3, 3), None, np.broadcast_to(C, (n, 3, 3)), np.broadcast_to(S, (n, 3, 4)), smooth)


class Pick:
    """Which of `mats` a sheet's cell (row, column) takes."""

    def __init__(self, mats, f):
        self.mats, self.f = mats, f

    def __call__(self, r, c):
        return self.f(r, c)


def box(size, m, at=(0, 0, 0), turn=None, base=False):
    """A block, centred at `at` (standing on it when `base`)."""
    x, y, z = np.asarray(size, float) / 2
    v = np.array([[sx * x, sy * y, sz * z] for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)])
    if base:
        v[:, 2] += z
    q = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    t = np.array([[a, b, c] for a, b, c, d in q] + [[a, c, d] for a, b, c, d in q])
    return soup(v[t], None, m.rgb, m.surf).moved(at, turn)


def tube(path, r, m, n=8, q=0, caps=True, around=False):
    """A round bar along the points of `path`; r a number or one for each point."""
    P = np.asarray(path, float)
    r = np.broadcast_to(np.asarray(r, float), len(P))
    k = sides(n, q)
    d = np.gradient(P, axis=0) if not around else np.roll(P, -1, 0) - np.roll(P, 1, 0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-12)
    x = np.cross(d[0], (0, 0, 1) if abs(d[0][2]) < 0.9 else (1, 0, 0))
    rings = []
    for p, t, rad in zip(P, d, r):  # the frame carried along without twisting
        x = x - (x @ t) * t
        x /= np.linalg.norm(x)
        y = np.cross(t, x)
        a = np.arange(k) / k * 2 * math.pi
        rings.append(p + rad * (np.cos(a)[:, None] * x + np.sin(a)[:, None] * y))
    if around:
        rings.append(rings[0])
    s = grid(rings, m, around=True, smooth=75.0)
    if caps and not around:
        for ring, p, flip in ((rings[0], P[0], True), (rings[-1], P[-1], False)):
            if np.linalg.norm(ring[0] - p) > 1e-4:
                s += fan(ring, m, flip)
    return s


def bar(a, b, r, m, n=6, q=0):
    return tube([a, b], r, m, n, q)


def fan(ring, m, flip=False):
    """A flat (or coned) lid over a ring of points."""
    ring = np.asarray(ring, float)
    c = np.broadcast_to(ring.mean(0), ring.shape)
    t = np.stack([c, ring, np.roll(ring, -1, 0)], 1)
    return soup(t[:, ::-1] if flip else t, None, m.rgb, m.surf)


def lathe(profile, m, n=24, q=0, smooth=40.0, arc=(0.0, 2 * math.pi)):
    """A profile of (radius, height) turned round the Z axis, from the bottom up for an outside surface."""
    p = np.asarray(profile, float)
    full = arc[1] - arc[0] > 6.28
    k = sides(n, q)
    a = np.linspace(arc[0], arc[1], k, endpoint=False) if full else np.linspace(arc[0], arc[1], k + 1)
    P = np.stack([p[:, 0:1] * np.cos(a), p[:, 0:1] * np.sin(a), np.broadcast_to(p[:, 1:2], (len(p), len(a)))], -1)
    return grid(P, m, around=full, smooth=smooth)


def ring(R, r, m, n=32, k=6, q=0):
    """A hoop of radius R lying flat, its bar's radius r."""
    a = np.arange(sides(n, q)) / sides(n, q) * 2 * math.pi
    return tube(np.stack([R * np.cos(a), R * np.sin(a), 0 * a], 1), r, m, k, q, around=True)


def plate(outline, thick, m, edge=None):
    """A flat piece cut to an outline in the X-Z plane (convex, or star-shaped about its middle), `thick` along Y."""
    o = np.asarray(outline, float)
    if 0.5 * np.sum(o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1]) < 0:
        o = o[::-1]
    f = np.stack([o[:, 0], np.full(len(o), -thick / 2), o[:, 1]], 1)
    b = f + (0, thick, 0)
    return fan(f, m) + fan(b, m, True) + grid(np.stack([b, f]), edge or m, around=True, smooth=30.0, flip=True)


def cloth(P, m, back=None):
    """A sheet seen from both sides."""
    return grid(P, m, smooth=60.0) + grid(P, back or m, smooth=60.0, flip=True)


THICK = (1.0, 1.25, 1.9)  # thin bars grow with distance, or they break up into dots


def turned(n):
    return [k / n * 2 * math.pi for k in range(n)]


def bead(p, r, m):
    v = np.array([[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float) * r + p
    f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
    return soup(v[np.array(f)], None, m.rgb, m.surf, 89)


# ---------------------------------------------------------------- grown shapes: fields of distances

def ball(p, c, r):
    """Distance to an ellipsoid (its radii r; near enough)."""
    r = np.broadcast_to(np.asarray(r, float), 3)
    d = (p - np.asarray(c, float)) / r
    k = np.linalg.norm(d, axis=-1)
    return (k - 1) * r.min() if np.ptp(r) < 1e-9 else k * (k - 1) / np.maximum(np.linalg.norm(d / r, axis=-1), 1e-9)


def limb(p, a, b, ra, rb=None):
    """Distance to a bar from a to b, its radius going from ra to rb."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    rb = ra if rb is None else rb
    d = b - a
    t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)


def join(a, b, k):
    """Two fields run together, filleted over k."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cut(a, b, k=0.02):
    """a without b."""
    return -join(-a, b, k)


def _hash(i, j, k, seed):
    h = (i * 374761393 + j * 668265263 + k * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def noise(p, size, seed=0):
    """Smooth noise in space, -1 to 1, its lumps `size` m across."""
    q = np.asarray(p, float) / size
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out * 2 - 1


def rough(p, size, seed=0, octaves=3):
    """Noise on noise."""
    return sum(noise(p, size / 2 ** k, seed + k * 7) / 2 ** k for k in range(octaves))


def grow(field, lo, hi, cell, paint, smooth=None):
    """The surface where `field(points)` is zero, inside the box lo..hi, on a grid of `cell` m (surface nets: one corner in
    each cell the surface crosses, at the mean of its crossings). paint: an M, or f(points, normals) -> (colours, surf)."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.maximum(np.ceil((hi - lo) / cell).astype(int), 2) + 1
    axes = [lo[k] + np.arange(n[k]) * cell for k in range(3)]
    v = np.empty(n)
    for i in range(n[0]):  # slice by slice: big fields stay small in memory
        Y, Z = np.meshgrid(axes[1], axes[2], indexing="ij")
        v[i] = field(np.stack([np.full(Y.shape, axes[0][i]), Y, Z], -1).reshape(-1, 3)).reshape(Y.shape)
    inside = v < 0
    total_, count = np.zeros((*(n - 1), 3)), np.zeros(n - 1)
    corner = [(a, b, c) for a in (0, 1) for b in (0, 1) for c in (0, 1)]
    cut_ = lambda o: tuple(slice(o[k], n[k] - 1 + o[k]) for k in range(3))
    for a in corner:
        for k in range(3):
            if a[k]:
                continue
            b = tuple(1 if j == k else a[j] for j in range(3))
            va, vb = v[cut_(a)], v[cut_(b)]
            hit = (va < 0) != (vb < 0)
            t = np.where(hit, va / np.where(hit, va - vb, 1), 0)
            for j in range(3):
                total_[..., j] += hit * (a[j] + (t if j == k else 0))
            count += hit
    has = count > 0
    ids = np.full(n - 1, -1)
    ids[has] = np.arange(has.sum())
    at = np.stack(np.nonzero(has), 1)
    verts = lo + (at + total_[has] / count[has][:, None]) * cell
    quads = []
    for k in range(3):
        u, w = (k + 1) % 3, (k + 2) % 3
        s0, s1 = [slice(1, n[j] - 1) for j in range(3)], [slice(1, n[j] - 1) for j in range(3)]
        s0[k], s1[k] = slice(0, n[k] - 1), slice(1, n[k])
        a, b = inside[tuple(s0)], inside[tuple(s1)]
        for swap in (False, True):
            e = np.stack(np.nonzero(a & ~b if not swap else b & ~a), 1)
            e = e + np.array([0 if j == k else 1 for j in range(3)])
            if not len(e):
                continue
            off = lambda du, dw: ids[tuple((e - np.eye(3, dtype=int)[u] * du - np.eye(3, dtype=int)[w] * dw).T)]
            c = np.stack([off(0, 0), off(1, 0), off(1, 1), off(0, 1)], 1)
            quads.append(c[:, ::-1] if swap else c)
    quads = np.concatenate(quads)
    quads = quads[(quads >= 0).all(1)]
    # Split along the shorter way across, which keeps ridges.
    d1 = np.linalg.norm(verts[quads[:, 0]] - verts[quads[:, 2]], axis=1)
    d2 = np.linalg.norm(verts[quads[:, 1]] - verts[quads[:, 3]], axis=1)
    short = d1 <= d2
    tri = np.concatenate([quads[short][:, [0, 1, 2]], quads[short][:, [0, 2, 3]],
                          quads[~short][:, [0, 1, 3]], quads[~short][:, [1, 2, 3]]])
    e = cell * 0.35
    g = np.stack([field(verts + e * d) - field(verts - e * d) for d in np.eye(3)], 1)
    g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12)
    if isinstance(paint, M):
        C, S = np.broadcast_to(paint.rgb, (len(verts), 3)), np.broadcast_to(paint.surf, (len(verts), 4))
    else:
        C, S = paint(verts, g)
    return soup(verts[tri], None if smooth else g[tri], np.asarray(C)[tri], np.asarray(S)[tri], smooth)


def coat(points, *layers):
    """Colours and surf for `grow`: the first M everywhere, then (M, weight 0..1) laid over it."""
    first, *rest = layers
    C = np.broadcast_to(first.rgb, (len(points), 3)).copy()
    S = np.broadcast_to(first.surf, (len(points), 4)).copy()
    for m, w in rest:
        w = np.clip(w, 0, 1)[:, None]
        C = C * (1 - w) + m.rgb * w
        S = np.where(w > 0.5, m.surf, S)
    return C, S


# ---------------------------------------------------------------- age

MOSS = np.array([0.055, 0.075, 0.022])


def aged(shape, moss=0.5, reach=0.5, seed=3, tone=0.22):
    """Uneven tone all over; moss and dirt creeping up from the ground (z 0) and lying on what faces the sky."""
    def f(p, c, n):
        c = c * (1 + tone * rough(p, 0.9, seed, 3))[:, None]
        low = np.clip(1 - p[:, 2] / reach, 0, 1) ** 1.3
        up = np.clip((n[:, 2] - 0.55) / 0.45, 0, 1)
        w = np.clip((0.75 * low + 0.45 * up * (0.5 + 0.8 * noise(p, 0.7, seed + 9))) * moss * 1.3, 0, 0.9)[:, None]
        return c * (1 - w) + MOSS * w
    return shape.painted(f)


def letters(text, high, m, bold=0.24):
    """Text as flat pieces in the X-Z plane (each stroke a bar), centred on x, standing on z = 0. A sign painter's capitals."""
    strokes = {
        "A": ["0,0 .5,1 1,0", ".22,.36 .78,.36"], "B": ["0,0 0,1 .7,1 .85,.78 .7,.54 0,.54", ".7,.54 .95,.28 .75,0 0,0"],
        "C": ["1,.82 .75,1 .25,1 0,.75 0,.25 .25,0 .75,0 1,.18"], "D": ["0,0 0,1 .65,1 1,.7 1,.3 .65,0 0,0"],
        "E": ["1,1 0,1 0,0 1,0", "0,.52 .8,.52"], "F": ["1,1 0,1 0,0", "0,.52 .8,.52"],
        "G": ["1,.82 .75,1 .25,1 0,.75 0,.25 .25,0 .75,0 1,.2 1,.48 .6,.48"], "H": ["0,0 0,1", "1,0 1,1", "0,.5 1,.5"],
        "I": [".5,0 .5,1"], "J": ["1,1 1,.25 .75,0 .25,0 0,.25"], "K": ["0,0 0,1", "1,1 0,.42", ".3,.6 1,0"],
        "L": ["0,1 0,0 1,0"], "M": ["0,0 0,1 .5,.3 1,1 1,0"], "N": ["0,0 0,1 1,0 1,1"],
        "O": [".25,0 0,.25 0,.75 .25,1 .75,1 1,.75 1,.25 .75,0 .25,0"], "P": ["0,0 0,1 .75,1 1,.78 .75,.48 0,.48"],
        "Q": [".25,0 0,.25 0,.75 .25,1 .75,1 1,.75 1,.25 .75,0 .25,0", ".6,.3 1,-.05"],
        "R": ["0,0 0,1 .75,1 1,.78 .75,.48 0,.48", ".5,.48 1,0"],
        "S": ["1,.84 .78,1 .22,1 0,.8 .12,.58 .88,.42 1,.2 .78,0 .22,0 0,.16"], "T": ["0,1 1,1", ".5,1 .5,0"],
        "U": ["0,1 0,.25 .25,0 .75,0 1,.25 1,1"], "V": ["0,1 .5,0 1,1"], "W": ["0,1 .25,0 .5,.7 .75,0 1,1"],
        "X": ["0,0 1,1", "0,1 1,0"], "Y": ["0,1 .5,.5 1,1", ".5,.5 .5,0"], "Z": ["0,1 1,1 0,0 1,0"],
        "'": [".5,1 .4,.75"], "7": ["0,1 1,1 .4,0"], "1": [".2,.8 .55,1 .55,0"], "4": [".75,0 .75,1 0,.35 1,.35"], " ": [],
    }
    wide = high * 0.62
    gap = high * 0.30
    w = bold * high
    out, x = [], 0.0
    for ch in text:
        span = wide * (0.35 if ch in "I'" else 1.15 if ch in "MW" else 1.0)
        for s in strokes[ch]:
            p = np.array([[float(v) for v in c.split(",")] for c in s.split()]) * (span, high - w) + (x, w / 2)
            for a, b in zip(p[:-1], p[1:]):
                d = b - a
                L = math.hypot(*d)
                d = d / L
                e, f = d * w / 2 * 0.8, np.array([-d[1], d[0]]) * w / 2
                quad = np.array([a - e - f, b + e - f, b + e + f, a - e + f])
                out.append((quad, m))
        x += span + gap
    return out, x - gap


def lettering(text, high, m, thick=0.02, bold=0.2, at=(0, 0, 0), turn=None, two=False):
    """`letters` as thin plates facing -Y."""
    quads, width = letters(text, high, m, bold)
    s = []
    for i, (o, mat) in enumerate(quads):
        o = o - (width / 2, 0)
        t = thick + 0.0015 * (i % 3)  # strokes that cross do not fight
        if two:
            s.append(plate(o, t, mat))
        else:
            f = np.stack([o[:, 0], np.full(4, -t), o[:, 1]], 1)
            s.append(soup(np.stack([f[[0, 1, 2]], f[[0, 2, 3]]]), None, mat.rgb, mat.surf))
    return total(s).moved(at, turn)
