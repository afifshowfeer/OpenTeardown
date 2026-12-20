"""What the island's people left (the story: docs/WORLD_REVAMP.md, phase 4b): standing stones, crofts, a chapel, a keep, a mill;
nobody has mended any of it for a long time.

Every maker takes the quality q (0 near, 1 middle, 2 far) and gives {part: Shape}; "" is the part that stands still, the others
move as sights.py says. A shape stands on z = 0 and faces -Y. Walls are laid stone by stone (`wall`), bent round for towers
(`rounded`), broken off along a line (`top`), and grown over (`ivy`).
"""

import math

import numpy as np

from .sights_kit import (BRASS, GREY_WOOD, M, ROCK, RUST, THICK, WOOD, aged, along, ball, bar, box, grid, grow, coat, lathe, limb, noise, plate, ring,
                         rough, rx, ry, rz, sides, soup, total, tube)

STONE = M((0.205, 0.172, 0.125), 0.95, rock=0.6)
PALE = M((0.255, 0.213, 0.150), 0.95, rock=0.6)
GRANITE = M((0.168, 0.152, 0.126), 0.95, rock=1.0)
LEAF = np.array([0.040, 0.072, 0.016])
BRONZE = M((0.085, 0.130, 0.095), 0.6, metal=0.35, wear=0.35)
SLATE = M((0.085, 0.090, 0.095), 0.85, rock=0.5)

step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


# ---------------------------------------------------------------- how a ruin is built

def _half(hole, z):
    """Half the width of an opening at height z, or 0: (middle, width, sill, where its arch springs, the arch's rise, how round)."""
    _, wide, sill, spring, rise, *power = hole
    if not sill <= z <= spring + rise:
        return 0.0
    return wide / 2 if z <= spring else wide / 2 * math.sqrt(max(0.0, 1 - ((z - spring) / rise) ** (power[0] if power else 1.4)))


def wall(q, L, high, thick, seed=1, top=None, holes=(), stone=(0.8, 0.42), m=STONE, foot=0.5):
    """A wall along X from 0 to L, its face to -Y, stone by stone. top(u): where it is broken off, m; holes: see `_half`."""
    rng = np.random.default_rng(seed)
    top = top or (lambda u: high)
    k = (1.0, 1.7, 2.8)[q]
    rows = max(2, round((high + foot) / (stone[1] * k)))
    h = (high + foot) / rows
    out = []
    for r in range(rows):
        z = -foot + (r + 0.5) * h
        spans, a = [], 0.0
        for c, half in sorted((o[0], _half(o, z)) for o in holes):
            if half > 0:
                spans.append((a, c - half))
                a = c + half
        spans.append((a, L))
        for a, b in spans:
            if b - a < 0.08:
                continue
            n = max(1, round((b - a) / (stone[0] * k)))
            w = (b - a) / n
            e = a + w * (np.arange(n + 1) if r % 2 or n == 1 else np.r_[0, np.arange(n) + 0.5, n])
            e[1:-1] += rng.uniform(-0.13, 0.13, len(e) - 2) * w
            for u0, u1 in zip(e[:-1], e[1:]):
                u, fat, tone, turn = (u0 + u1) / 2, rng.uniform(0.95, 1.05), rng.uniform(0.72, 1.24), rng.normal(0, 0.012)
                if z + 0.2 * h < top(u):
                    out.append(box(((u1 - u0) * 1.01, thick * fat, h * 1.01), m.but(k=tone), (u, 0, z), rz(turn)))
    if q < 2:  # the arches' own stones, a little proud
        for o in holes:
            c, wide, sill, spring, rise = o[:5]
            if rise <= 0:
                continue
            zs = spring + rise * np.sin(np.linspace(0, math.pi / 2, (8, 5)[q]))
            for side in (-1, 1):
                pts = np.array([(c + side * _half(o, z - 1e-6), z) for z in zs])
                for (x0, z0), (x1, z1) in zip(pts[:-1], pts[1:]):
                    d = np.array([x1 - x0, z1 - z0])
                    n = np.array([d[1], -d[0]]) * side / np.hypot(*d)
                    mid = np.array([(x0 + x1) / 2, (z0 + z1) / 2]) + n * 0.17
                    if mid[1] + 0.15 < top(mid[0]):
                        out.append(box((0.36, thick * 1.13, np.hypot(*d) * 1.05), PALE.but(k=rng.uniform(0.8, 1.1)), (mid[0], 0, mid[1]), along((d[0], 0, d[1]), (0, 1, 0)) @ rz(math.pi / 2)))
    return weathered(total(out), seed, stone[1])


def weathered(s, seed, size):
    """No course runs dead level and no stone is square any more; what touched still touches."""
    p = s.pos.reshape(-1, 3)
    by = np.stack([noise(p + 17 * i, size * 1.5, seed + i) for i in range(3)], 1) * (0.16, 0.10, 0.17) * size
    return soup((p + by).reshape(-1, 3, 3), None, s.col, s.surf)


def rounded(s, R, at=None):
    """A `wall` of length 2 pi R bent round into a tower about Z; at(z): its radius there. The wall's start lies to the front."""
    p = s.pos
    a = -math.pi / 2 + p[..., 0] / R
    r = (R if at is None else at(p[..., 2])) - p[..., 1]
    return soup(np.stack([r * np.cos(a), r * np.sin(a), p[..., 2]], -1), None, s.col, s.surf)


def ragged(seed, *points, by=0.35):
    """A broken edge through (u, height), roughened."""
    u, h = np.array(points, float).T
    return lambda x: float(np.interp(x, u, h) + by * noise(np.array([[x, seed * 3.7, 0.0]]), 1.3, seed)[0] + 0.5 * by * noise(np.array([[x, seed, 5.0]]), 0.5, seed)[0])


def ivy(s, q, n, seed, most=99.0, bias=0.0):
    """Leaves on the upright faces of a shape, in patches, thicker low down; n near, fewer and larger further off."""
    rng = np.random.default_rng(seed)
    face = np.cross(s.pos[:, 1] - s.pos[:, 0], s.pos[:, 2] - s.pos[:, 0])
    area = np.linalg.norm(face, axis=1)
    unit = face / np.maximum(area, 1e-9)[:, None]
    w = area * (np.abs(unit[:, 2]) < 0.6)
    n = round(n * 2.2)
    i = rng.choice(len(w), 5 * n, p=w / w.sum())
    b = rng.dirichlet((1, 1, 1), len(i))
    p = np.einsum("ij,ijk->ik", b, s.pos[i])
    keep = (noise(p, 2.6, seed) + 0.35 * noise(p, 0.8, seed + 1) + bias + rng.normal(0, 0.05, len(p)) - 0.35 * p[:, 2] / max(1.0, min(most, s.box()[1][2])) > 0.06) & (p[:, 2] < most) & (p[:, 2] > -0.1)
    p, nn = p[keep][:n], unit[i][keep][:n]
    take = (1, 3, 9)[q]
    p, nn = p[::take], nn[::take]
    size = (0.088, 0.165, 0.31)[q] * rng.uniform(0.7, 1.3, len(p))
    nn = nn + rng.normal(0, 0.38, nn.shape) + (0, 0, 0.30)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    x = np.cross((0, 0, 1.0), nn)
    x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-9)
    y = np.cross(nn, x)
    a = rng.uniform(-0.9, 0.9, len(p))[:, None]
    x, y = x * np.cos(a) + y * np.sin(a), y * np.cos(a) - x * np.sin(a)
    c = p + nn * 0.07
    z = size[:, None]
    quad = np.stack([c - y * z, c + x * z * 0.8, c + y * z, c - x * z * 0.8], 1)
    tri = np.concatenate([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
    col = LEAF * (rng.uniform(0.5, 1.6, len(p)))[:, None]
    col = np.repeat(np.concatenate([col, col])[:, None], 3, 1)
    surf = np.broadcast_to(M((0, 0, 0), 0.75, wear=0.0, sway=0.015).surf, (len(tri), 3, 4))
    return s + soup(tri, np.repeat(np.concatenate([nn, nn])[:, None], 3, 1), col, surf)


def rubble(q, seed, n, x, y, m=STONE, size=0.5):
    """Fallen stones, lying in the grass between x[0]..x[1] and y[0]..y[1]: never knee high."""
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        at, dim, turn, tone = (rng.uniform(*x), rng.uniform(*y)), rng.uniform(0.5, 1.2, 3) * (size, size * 0.75, size * 0.5), rng.uniform(-1, 1, 3), rng.uniform(0.7, 1.2)
        if i % (1, 2, 4)[q] == 0:
            out.append(box(dim, m.but(k=tone), (*at, 0.06), rz(turn[0] * 3) @ rx(turn[1] * 0.35) @ ry(turn[2] * 0.35)))
    return total(out)


def _lichened(seed, m=GRANITE):
    def paint(p, n):
        grey = np.clip(noise(p, 0.45, seed) * 1.6 + 0.4 * n[:, 2] - 0.45, 0, 0.75)
        return coat(p, m, (M((0.36, 0.36, 0.29), 0.95, rock=0.9), grey), (M((0.40, 0.21, 0.035), 0.95, rock=0.9), np.clip(noise(p, 0.3, seed + 5) * 3 - 1.7, 0, 0.75)))
    return paint


# ---------------------------------------------------------------- the oldest: stones set up

def menhir(q, kind=0):
    """A stone stood on end, 3 m and a half of it above the ground; each kind another stone."""
    H, w, d, lean, cut_ = ((3.5, 0.62, 0.36, 0.05, 0.5), (2.9, 0.78, 0.34, -0.09, -0.35), (3.9, 0.50, 0.42, 0.03, 0.9), (2.5, 0.70, 0.45, 0.14, 0.2), (3.2, 0.86, 0.30, -0.04, -0.7))[kind]

    def field(p):
        z = p[:, 2]
        x = p[:, 0] - lean * z
        t = np.clip(z / H, 0, 1)
        a, b = w * (1.0 - 0.38 * t ** 1.6 + 0.10 * np.sin(z * 1.7 + kind)), d * (1.05 - 0.35 * t)
        side = ((np.abs(x) / a) ** 3.2 + (np.abs(p[:, 1]) / b) ** 3.2) ** (1 / 3.2)
        return np.maximum((side - 1) * d, (z - H + 0.45 * cut_ * x / w * 1.2) * 0.8) + 0.085 * rough(p, 0.9, 40 + kind)
    return {"": aged(grow(field, (-1.5, -0.8, -0.7), (1.5, 0.8, H + 0.8), (0.095, 0.17, 0.30)[q], _lichened(kind + 3)), 0.6, 0.7, 150 + kind)}


def dolmen(q):
    """Four uprights and a capstone: somebody's grave, once under a mound."""
    def field(p):
        d = np.full(len(p), 9.0)
        for x, y, h, w, lean in ((-1.25, -0.5, 1.55, 0.42, 0.06), (1.15, -0.55, 1.5, 0.46, -0.08), (-0.9, 0.85, 1.6, 0.40, 0.0), (1.0, 0.8, 1.45, 0.40, -0.05)):
            u = p[:, 0] - x - lean * p[:, 2]
            s = ((np.abs(u) / w) ** 3 + (np.abs(p[:, 1] - y) / 0.27) ** 3) ** (1 / 3)
            d = np.minimum(d, np.maximum((s - 1) * 0.27, p[:, 2] - h))
        z = p[:, 2] - 1.82 - 0.09 * p[:, 0]
        cap = ((np.abs(p[:, 0]) / 2.05) ** 2.6 + (np.abs(p[:, 1] - 0.1) / 1.45) ** 2.6 + (np.abs(z) / 0.40) ** 2.6) ** (1 / 2.6)
        return np.minimum(d, (cap - 1) * 0.40) + 0.075 * rough(p, 0.8, 61)
    return {"": aged(grow(field, (-2.5, -1.8, -0.6), (2.5, 1.9, 2.7), (0.10, 0.18, 0.32)[q], _lichened(8)), 0.8, 0.6, 161)}


def carved_stone(q, kind=0):
    """A slab with its rings and spirals still to be read when the sun is low."""
    H = (2.5, 2.0, 2.2)[kind]

    def field(p):
        z = p[:, 2] - H * 0.42
        s = ((np.abs(p[:, 0]) / (0.72 - 0.05 * p[:, 2])) ** 3.4 + (np.abs(z) / (H * 0.6)) ** 3.4) ** (1 / 3.4)
        return np.maximum((s - 1) * 0.6, np.abs(p[:, 1]) - 0.20) + 0.045 * rough(p, 0.8, 70 + kind)
    s = [grow(field, (-1.0, -0.5, -0.7), (1.0, 0.5, H + 0.5), (0.075, 0.14, 0.26)[q], _lichened(kind + 11, STONE))]
    if q < 2:
        line = PALE.but(k=1.35)
        n = (46, 22)[q]
        if kind == 0:
            for c, way in (((-0.0, 1.75), 1), ((0.0, 0.85), -1)):
                t = np.linspace(0, 1, n)
                a = way * t * 6 * math.pi
                s.append(tube(np.stack([c[0] + 0.38 * t * np.cos(a), np.full(n, -0.215), c[1] + 0.38 * t * np.sin(a)], 1), 0.022, line, 4, q))
        elif kind == 1:
            s += [ring(r, 0.022, line, 22, 4, q).moved((0, -0.215, 1.2), rx(math.pi / 2)) for r in (0.14, 0.28, 0.42)]
        else:
            s += [tube([(-0.36, -0.215, z), (0, -0.215, z + 0.26), (0.36, -0.215, z)], 0.022, line, 4, q) for z in (0.6, 0.85, 1.1, 1.35, 1.6)]
    return {"": aged(total(s), 0.5, 0.5, 170 + kind)}


# ---------------------------------------------------------------- the keep, the chapel, the mill, the arches

def keep(q):
    """A tower on the cliff's brow: one corner stands to its battlements, the opposite one is down to the first floor."""
    X, Y, H, T = 5.2, 4.4, 17.5, 1.5

    def broken(x, y):
        t = float(step(-5.5, 4.5, -0.75 * x + 0.65 * y))
        h = 5.2 + (H - 5.2) * t + 1.1 * float(noise(np.array([[x, y, 0.0]]), 2.3, 4)[0]) * (0.3 < t * 1.2 < 1.1)
        return min(h, H) + (0.95 if h > H - 0.5 and int((x + y + 40) / 1.15) % 2 else 0.0)
    st = (1.05, 0.55)
    slit = lambda c, z: (c, 0.5, z, z + 1.5, 0.3)
    s = [wall(q, 2 * X, H + 1, T, 1, lambda u: broken(u - X, -Y), [(X + 0.6, 1.9, -1, 1.9, 1.0), (3.0, 1.1, 7.2, 8.7, 0.7), slit(3.0, 12.0), slit(7.8, 5.6)], st).moved((-X, -Y, 0)),
         wall(q, 2 * X, H + 1, T, 2, lambda u: broken(X - u, Y), [(X, 1.1, 7.2, 8.7, 0.7), slit(7.6, 12.0)], st).moved((X, Y, 0), rz(math.pi)),
         wall(q, 2 * Y, H + 1, T, 3, lambda u: broken(X, u - Y), [slit(4.4, 3.2)], st).moved((X, -Y, 0), rz(math.pi / 2)),
         wall(q, 2 * Y, H + 1, T, 4, lambda u: broken(-X, Y - u), [(Y, 1.1, 7.2, 8.7, 0.7), slit(Y, 12.2)], st).moved((-X, Y, 0), rz(-math.pi / 2))]
    s.append(wall(q, 9.0, 4.4, 1.2, 5, ragged(5, (0, 4.3), (3, 3.2), (5, 3.4), (9, 0.6)), stone=st).moved((X + 0.4, -Y + 0.4, 0), rz(0.25)))
    if q < 2:  # the beams of the floors still in their sockets
        s += [bar((-X + 0.4, y, 6.6), (-X + 3.4 + 0.5 * y, y, 6.3), 0.16, GREY_WOOD, 5, q) for y in (-1.5, 0.4, 2.3)]
    s = aged(total(s), 0.6, 1.6, 181)
    return {"": ivy(s, q, 2600, 5, 9.0, -0.05) + rubble(q, 6, 34, (2, 9), (-9, -5.4), size=0.8)}


CHAPEL_TREE = (-1.6, 0.3)  # where the tree stands that came up through the nave


def chapel(q):
    """Roofless in the wood, a tree where the altar was; the gable with its window stands whole."""
    X, Y, H = 5.8, 3.4, 4.6
    lancet = lambda c: (c, 0.85, 1.5, 2.8, 0.95)
    gable = lambda u: H + (1 - abs(u - Y) / Y) * 4.7
    s = [wall(q, 2 * Y, 9.4, 0.85, 1, gable, [(Y, 2.5, 1.9, 4.1, 2.5)], (0.7, 0.38)).moved((X, -Y, 0), rz(math.pi / 2)),
         wall(q, 2 * Y, 9.4, 0.85, 2, lambda u: min(gable(u), ragged(8, (0, 4.8), (1.6, 5.2), (3.2, 3.4), (2 * Y, 1.6))(u)), [(Y, 1.5, -1, 1.7, 1.2)], (0.7, 0.38)).moved((-X, Y, 0), rz(-math.pi / 2)),
         wall(q, 2 * X, H, 0.8, 3, ragged(3, (0, 1.5), (2.6, 2.0), (4.2, 3.6), (6, 4.3), (12, 4.6)), [lancet(3.1), lancet(5.9), lancet(8.8)], (0.7, 0.38)).moved((-X, -Y, 0)),
         wall(q, 2 * X, H, 0.8, 4, ragged(4, (0, 4.6), (5, 4.4), (7, 2.6), (9, 3.4), (12, 2.4)), [lancet(2.8), lancet(5.7), lancet(8.5)], (0.7, 0.38)).moved((X, Y, 0), rz(math.pi))]
    for x, y in ((X + 0.3, -Y - 0.3), (X + 0.3, Y + 0.3)):  # buttresses
        s.append(wall(q, 1.1, 3.6, 1.1, 9, None, (), (0.7, 0.38)).moved((x - 0.55, y, 0)))
    if q < 2:
        s.append(box((0.2, 0.2, 2.4), PALE, (X, 0, 2.9)))  # the window's middle post
        s.append(box((0.22, 0.2, 1.0), PALE, (X, 0, 9.6)) + box((0.2, 0.62, 0.2), PALE, (X, 0, 9.75)))
    s = aged(total(s), 0.8, 1.2, 182)
    return {"": ivy(s, q, 2800, 11, 7.0, 0.1) + rubble(q, 12, 30, (-5, 4.5), (-2.6, 2.6), size=0.55) + rubble(q, 13, 12, (-8, -6.3), (-3, 3), size=0.55)}


MILL_AXLE = (0.0, -3.35, 8.6)


def windmill(q):
    """The corn mill at the end of the straight: its cap gone, two sails left and a half, and the wind still trying them."""
    R = 3.5
    L = 2 * math.pi * R
    t = wall(q, L, 10.4, 0.7, 1, ragged(6, (0, 10.2), (5, 10.4), (9, 8.6), (13, 7.6), (17, 9.6), (L, 10.2), by=0.5),
             [(0.16 * L, 0.9, 4.6, 5.6, 0.45), (0.40 * L, 0.9, 2.4, 3.4, 0.45), (0.94 * L, 1.35, -1, 1.7, 0.7), (0.70 * L, 0.9, 5.6, 6.6, 0.45)], (0.75, 0.42), PALE)
    s = [rounded(t, R, lambda z: R - 0.085 * np.clip(z, 0, 20))]
    s.append(bar((0, 1.6, 8.75), (0, -3.6, 8.6), 0.2, WOOD, 8, q))
    s.append(box((3.6, 0.3, 0.34), GREY_WOOD, (0, -1.9, 8.3)))
    if q < 2:  # what is left of the cap
        for a in (-0.9, -0.35, 0.3, 0.95):
            s.append(bar((2.5 * math.sin(a), -2.4 * math.cos(a) + 0.2, 9.9), (0.5 * math.sin(a), 0.2, 12.0 - abs(a)), 0.08, GREY_WOOD, 4, q))
    s = ivy(aged(total(s), 0.6, 1.2, 183), q, 1000, 21, 6.0, -0.12) + rubble(q, 22, 18, (-5.2, 5.2), (-5.4, -3.9), PALE)
    w = []
    k = THICK[q]
    for i, long in enumerate((6.9, 6.5, 2.4, 6.7)):
        a = []
        a.append(box((0.2 * k, 0.16 * k, long), WOOD, (0, 0, long / 2)))
        if i != 2:
            n = (13, 8, 5)[q]
            gone = {0: (), 1: (0.45, 0.75), 3: (0.62, 1.1)}[i]
            rungs = [z for z in np.linspace(1.3, long - 0.15, n) if not (gone and gone[0] < z / long < gone[1])]
            a += [box((1.5, 0.05 * k, 0.07 * k), GREY_WOOD, (0.62, -0.05, z)) for z in rungs]
            for x in (0.68, 1.32):
                a.append(box((0.06 * k, 0.05 * k, rungs[-1] - 1.3), GREY_WOOD, (x, -0.06, (1.3 + rungs[-1]) / 2)))
        w.append(total(a).moved(turn=ry(i * math.pi / 2 + 0.5)))
    w.append(lathe([(0.34, -0.3), (0.34, 0.3), (0.02, 0.34)], RUST, 9, q).moved(turn=rx(math.pi / 2)))
    return {"": s, "sails": total(w)}


def arches(q):
    """What is left of the bridge that brought the hill's water to the town: three arches and the spring of a fourth."""
    L, H, half = 23.0, 8.6, 11.5
    hole = lambda c: (c, 4.3, -2, 3.9, 2.15, 2.0)
    s = wall(q, L, H, 1.7, 1, ragged(7, (0, 5.0), (1.2, 8.3), (4, 8.6), (13, 8.5), (16.5, 8.0), (18, 6.9), (19.6, 5.6), (20.6, 4.2), (L, 2.6), by=0.4),
             [hole(4.15), hole(9.95), hole(15.75), hole(21.55)], (0.95, 0.5), PALE, foot=1.6).moved((-half, 0, 0))
    if q < 2:
        for i in range(5):  # each pier on its plinth
            s += box((1.9, 2.2, 1.1), STONE, (-half + 1.25 + 5.8 * i if i else -half + 0.95, 0, 0.0))
    s = aged(s, 0.6, 1.3, 184)
    return {"": ivy(s, q, 1700, 31, 8.0, 0.0) + rubble(q, 32, 26, (6, 12.5), (-3.4, 3.4), PALE, 0.75)}


# ---------------------------------------------------------------- the small ones

def gateway(q):
    """The gate of a house that is not there."""
    s = wall(q, 5.6, 4.3, 0.8, 1, ragged(9, (0, 1.7), (0.9, 3.4), (1.6, 4.3), (4.3, 4.3), (4.9, 2.6), (5.6, 0.9)), [(2.8, 2.2, -1, 2.0, 1.25)], (0.62, 0.34)).moved((-2.8, 0, 0))
    return {"": ivy(aged(s, 0.6, 0.8, 190), q, 900, 41, bias=0.1) + rubble(q, 42, 8, (1.6, 3.0), (-1.0, 1.0), size=0.4)}


def well(q):
    """A stone well, two posts and a windlass with no rope."""
    s = [rounded(wall(q, 2 * math.pi * 0.95, 0.9, 0.34, 2, stone=(0.5, 0.26)), 0.95)]
    s.append(ring(0.95, 0.19, PALE, 18, 5, q).moved((0, 0, 0.92), None, (1, 1, 0.45)))
    s.append(lathe([(0.8, 0.35), (0.01, 0.35)], M((0.01, 0.012, 0.012), 0.2, wear=0.0), 12, q))
    for x in (-1.0, 1.0):
        s.append(box((0.17, 0.17, 2.4), GREY_WOOD, (x, 0, 1.1), ry(0.03 * x)))
    s.append(bar((-1.1, 0, 1.6), (1.15, 0, 1.6), 0.10, WOOD, 7, q))
    s.append(bar((1.15, 0, 1.6), (1.15, 0.0, 1.25), 0.03 * THICK[q], RUST, 4, q))
    for side in (-1, 1):  # half its roof
        n = 6 if side < 0 else 3
        for i in range(n if q < 2 else n // 2):
            s.append(box((0.38 if q < 2 else 0.76, 1.0, 0.05), SLATE if i % 2 else SLATE.but(k=1.25), (-1.05 + (0.4 if q < 2 else 0.8) * i, side * 0.42, 2.45), rx(-side * 0.62)))
    return {"": aged(total(s), 0.7, 0.5, 191)}


def high_cross(q, lean=0.07):
    """The cross where the path to the chapel began."""
    s = [box((1.7, 1.3, 0.5), STONE, (0, 0, 0.05)), box((1.2, 0.95, 0.4), STONE.but(k=0.9), (0, 0, 0.45))]
    s.append(plate([(-0.34, 0.6), (0.34, 0.6), (0.23, 3.0), (0.23, 4.5), (-0.23, 4.5), (-0.23, 3.0)], 0.34, PALE))
    s.append(plate([(-0.92, 3.28), (-0.92, 3.72), (0.92, 3.72), (0.92, 3.28)], 0.33, PALE))
    s.append(ring(0.66, 0.10 * (1 if q < 2 else 1.3), PALE, 22, 5, q).moved((0, 0, 3.5), rx(math.pi / 2)))
    if q == 0:
        s += [lathe([(0.17, 0), (0.12, 0.06), (0.01, 0.08)], PALE.but(k=1.1), 10, q).moved((0, -0.165, 3.5), rx(math.pi / 2))]
    return {"": aged(total(s).moved(turn=ry(lean)), 0.7, 0.9, 192)}


def stair(q):
    """Ten steps up to a door in the air."""
    s = []
    n = 10
    for i in range(n):
        h = 0.27 * (i + 1)
        s.append(box((0.42, 1.25, h + 0.5), STONE.but(k=0.85 + 0.05 * (i * 7 % 5)), (-2.0 + 0.40 * i, 0, h / 2 - 0.25)))
    s.append(wall(q, 2.5, 5.0, 0.55, 3, ragged(13, (0, 3.2), (0.7, 4.7), (1.9, 5.0), (2.5, 3.6)), [(1.25, 1.1, 2.7, 4.0, 0.6)], (0.55, 0.32)).moved((2.1, -1.25, 0), rz(math.pi / 2)))
    return {"": ivy(aged(total(s), 0.8, 0.8, 193), q, 700, 51, 4.6, 0.08) + rubble(q, 52, 7, (-1.5, 1.5), (0.9, 1.5), size=0.4)}


def headstones(q):
    """The chapel's own people."""
    s = []
    for i, (x, y, h, a, t) in enumerate(((-2.0, 0.2, 0.95, 0.1, 0.10), (-1.1, -0.3, 1.15, -0.15, -0.13), (-0.2, 0.3, 0.85, 0.05, 0.2), (0.8, -0.2, 1.25, 0.2, -0.05), (1.8, 0.3, 0.95, -0.1, -0.22),
                                         (-1.6, 1.5, 1.05, 0.0, 0.07), (-0.5, 1.7, 0.9, 0.2, -0.16), (0.6, 1.4, 1.1, -0.1, 0.12), (1.7, 1.7, 0.8, 0.1, 0.03))):
        w = 0.33 + 0.04 * (i % 3)
        a_ = np.linspace(0, math.pi, (9, 6, 4)[q])
        o = [(-w, -0.4), (w, -0.4)] + [(w * math.cos(b), h - w * 0.7 + w * 0.7 * math.sin(b)) for b in a_]
        s.append(plate(o, 0.14, (STONE, SLATE.but(k=1.6), PALE)[i % 3]).moved((x, y, 0), rz(a) @ rx(t) @ ry(0.5 * t)))
    return {"": aged(total(s), 0.9, 0.7, 194)}


def lime_kiln(q):
    """Built into the bank to burn shell for the fields; cold since the horses went."""
    s = [wall(q, 4.4, 3.5, 0.9, 1, ragged(15, (0, 2.6), (1, 3.4), (3.4, 3.5), (4.4, 2.9), by=0.2), [(2.2, 1.7, -1, 1.1, 0.95, 2.0)], (0.6, 0.33)).moved((-2.2, -0.9, 0))]
    for x, t in ((-1.85, math.pi / 2), (1.85, math.pi / 2)):
        s.append(wall(q, 2.2, 3.1, 0.7, 2, ragged(16, (0, 3.0), (2.2, 2.0), by=0.2), (), (0.6, 0.33)).moved((x, -0.7, 0), rz(t)))
    s.append(box((3.2, 1.3, 2.9), M((0.018, 0.016, 0.014), 1.0, wear=0.0), (0, 0.65, 1.2)))
    s.append(box((3.4, 2.0, 0.4), M((0.075, 0.095, 0.028), 0.98, wear=0.0), (0, 0.4, 2.75)))  # turf on its top
    return {"": ivy(aged(total(s), 0.7, 0.8, 195), q, 600, 61)}


def window_wall(q):
    """One wall of a house, and its window with the wood in it."""
    s = wall(q, 5.0, 4.0, 0.65, 1, ragged(17, (0, 0.9), (1.0, 2.7), (1.7, 3.9), (3.4, 3.8), (4.2, 1.9), (5.0, 0.7)), [(2.5, 1.2, 1.2, 2.3, 0.85)], (0.58, 0.32)).moved((-2.5, 0, 0))
    return {"": ivy(aged(s, 0.8, 0.8, 196), q, 900, 71, bias=0.15) + rubble(q, 72, 8, (-2.5, 2.5), (-1.1, -0.5), size=0.4)}


def hut(q):
    """A hermit's hut of stones laid inwards till they meet. It has kept the rain out for a thousand years."""
    R, H = 1.75, 2.9
    s = rounded(wall(q, 2 * math.pi * R, H, 0.45, 2, None, [(0.5, 0.95, -1, 1.25, 0.12)], (0.55, 0.22)), R, lambda z: 0.16 + (R - 0.16) * np.sqrt(np.clip(1 - (np.clip(z, 0, H) / (H + 0.05)) ** 2.1, 0, 1)))
    s += lathe([(1.35, 0.0), (1.2, 1.4), (0.5, 2.5), (0.01, 2.6)], M((0.012, 0.011, 0.01), 1.0, wear=0.0), 12, q)
    return {"": aged(s, 0.8, 0.8, 197) + rubble(q, 82, 7, (-2.2, 2.2), (-2.4, -2.0), size=0.35)}


def croft(q):
    """Two rooms, a chimney and no roof."""
    X, Y = 3.3, 2.1
    g = lambda u: 2.3 + (1 - abs(u - Y) / Y) * 1.7
    st = (0.55, 0.30)
    s = [wall(q, 2 * Y, 4.1, 0.6, 1, lambda u: max(g(u), 4.9 if abs(u - Y) < 0.5 else 0), (), st).moved((X, -Y, 0), rz(math.pi / 2)),
         wall(q, 2 * Y, 4.1, 0.6, 2, lambda u: min(g(u), ragged(18, (0, 1.4), (2.6, 2.8), (4.2, 2.4))(u)), (), st).moved((-X, Y, 0), rz(-math.pi / 2)),
         wall(q, 2 * X, 2.4, 0.6, 3, ragged(19, (0, 1.3), (2, 2.2), (6.6, 2.4), by=0.2), [(3.3, 1.0, -1, 2.6, 0), (5.1, 0.8, 0.9, 1.7, 0)], st).moved((-X, -Y, 0)),
         wall(q, 2 * X, 2.4, 0.6, 4, ragged(20, (0, 2.4), (3, 1.2), (6.6, 1.8)), (), st).moved((X, Y, 0), rz(math.pi)),
         box((0.72, 1.06, 1.5), STONE.but(k=0.95), (X, 0, 4.0))]
    if q < 2:
        s.append(box((1.5, 0.64, 0.22), PALE, (0, -Y, 2.35)))
        s += [bar((X, y, 3.1), (-0.4 + 0.5 * y, y * 1.3, 0.2), 0.09, GREY_WOOD, 5, q) for y in (-0.7, 0.8)]
    return {"": ivy(aged(total(s), 0.7, 0.7, 198), q, 900, 91) + rubble(q, 92, 14, (-4.4, -2.0), (-2.9, 2.9), size=0.4)}


def sheepfold(q):
    """A ring of field stones, down on one side."""
    R = 2.7
    L = 2 * math.pi * R
    s = rounded(wall(q, L, 1.25, 0.5, 2, ragged(21, (0, 0.3), (1.5, 0.5), (3, 1.2), (12, 1.25), (15, 0.9), (L, 0.35), by=0.2), (), (0.5, 0.24)), R)
    return {"": aged(s, 0.7, 0.5, 199) + rubble(q, 93, 9, (-1.4, 1.4), (-3.3, -2.4), size=0.36)}


def millstones(q):
    """Cut for the mill and never fetched."""
    def stone(r, h):
        return lathe([(0.14, -h / 2), (r, -h / 2), (r, h / 2), (0.14, h / 2), (0.14, -h / 2)], PALE, 20, q, smooth=25)
    s = [stone(0.95, 0.30).moved((0.0, 0.0, 0.85), rx(math.pi / 2 - 0.28)), stone(0.9, 0.28).moved((1.5, -0.3, 0.12), rx(0.06)),
         wall(q, 2.0, 1.2, 0.6, 2, ragged(22, (0, 1.1), (2.0, 0.6), by=0.2), (), (0.5, 0.3)).moved((-1.0, 0.65, 0))]
    return {"": aged(total(s), 0.7, 0.5, 200)}


def watch_corner(q):
    """Two walls of the lookout's hut."""
    st = (0.55, 0.32)
    s = [wall(q, 4.2, 3.7, 0.6, 1, ragged(23, (0, 3.6), (1.5, 3.5), (2.8, 2.0), (4.2, 0.6)), [(1.8, 0.7, 1.3, 2.1, 0.45)], st).moved((-1.8, -0.8, 0)),
         wall(q, 2.8, 3.7, 0.6, 2, ragged(24, (0, 0.8), (1.4, 2.2), (2.8, 3.6)), (), st).moved((-1.8, 2.0, 0), rz(-math.pi / 2))]
    return {"": ivy(aged(total(s), 0.6, 0.7, 201), q, 500, 95) + rubble(q, 96, 8, (0.5, 2.6), (-0.3, 1.2), size=0.4)}


BELL = (0.0, 0.0, 4.35)


def bellcote(q):
    """The bell that was rung for boats in fog. The wind rings it now."""
    s = wall(q, 3.0, 5.6, 0.75, 1, lambda u: 5.6 - 0.75 * abs(u - 1.5), [(1.5, 1.25, 2.9, 4.2, 0.65, 2.0)], (0.6, 0.34)).moved((-1.5, 0, 0))
    s += box((3.5, 1.2, 0.5), STONE, (0, 0, 0.1)) + bar((-0.75, 0, 4.4), (0.75, 0, 4.4), 0.07 * THICK[q], GREY_WOOD, 5, q)
    b = lathe([(0.40, -0.92), (0.33, -0.80), (0.24, -0.45), (0.20, -0.2), (0.10, -0.08), (0.01, -0.06)], BRONZE, 14, q, smooth=60)
    b += lathe([(0.02, -0.5), (0.36, -0.90)], BRONZE.but(k=0.3), 14, q).moved() + bar((0, 0, 0), (0, 0, -0.1), 0.05, RUST, 4, q)
    b += bar((0, 0, -0.3), (0, 0, -1.0), 0.035 * THICK[q], RUST, 4, q)
    return {"": ivy(aged(s, 0.6, 0.8, 202), q, 500, 97, 3.4), "bell": b}


def sea_cross(q, kind=0):
    """Two pieces of driftwood for one of the seven the Marigold did not give back; they look out to sea."""
    m = M((0.33, 0.30, 0.25), 0.9, wear=0.3)
    s = [tube([(0.04, 0.02, -0.4), (0.0, 0.0, 1.0), (0.05 * (kind - 1), 0.0, 2.15 + 0.12 * kind)], 0.085, m, (7, 5, 3)[q]),
         tube([(-0.56, -0.06, 1.60 + 0.05 * kind), (0.0, -0.10, 1.66), (0.58, -0.06, 1.63 - 0.04 * kind)], 0.07, m.but(k=0.85), (6, 5, 3)[q])]
    if q < 2:
        s += [ring(0.12, 0.03, M((0.28, 0.21, 0.12), 0.95), 9, 4, q).moved((0, -0.02, 1.63), rx(math.pi / 2))]
    return {"": aged(total(s), 0.4, 0.4, 203 + kind) + rubble(q, 98 + kind, 5, (-0.4, 0.4), (-0.3, 0.3), size=0.3)}


def field_wall(q):
    """A boundary nobody argues over any more: 17 m, one gap."""
    s = wall(q, 17.0, 1.45, 0.55, 3, ragged(25, (0, 0.5), (2, 1.35), (7, 1.4), (8.2, 0.3), (10, 0.25), (11.4, 1.3), (15, 1.2), (17, 0.4), by=0.25), (), (0.55, 0.27), foot=1.0)
    return {"": aged(s, 0.8, 0.5, 210) + rubble(q, 99, 10, (7.6, 10.8), (-1.1, 1.1), size=0.4)}


__all__ = [n for n in dir() if not n.startswith("_")]
