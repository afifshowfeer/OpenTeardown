"""What came ashore from the Marlowes' travelling fair (the story: docs/WORLD_REVAMP.md, phase 4b).

Every maker takes the quality q (0 near, 1 middle, 2 far) and gives {part: Shape}; "" is the part that stands still, the others
move as sights.py says. A shape stands on z = 0 and faces -Y.
"""

import math

import numpy as np

from .sights_kit import (BLACK, BLUE, BRASS, CLOTH, CREAM, GLASS, GOLD, GREY_WOOD, M, MIRROR, Pick, RED, ROPE, RUST, STEEL, STRAW,
                         Shape, TEAL, WHITE, WOOD, aged, along, ball, bar, box, cloth, coat, fan, grid, grow, join, lathe, lettering,
                         limb, plate, ring, rx, ry, rz, sides, soup, total, tube)

THICK = (1.0, 1.25, 1.9)  # thin bars grow with distance, or they break up into dots


def _turned(n):
    return [k / n * 2 * math.pi for k in range(n)]


# ---------------------------------------------------------------- the big wheel

WHEEL = {"R": 10.5, "H": 12.4, "half": 0.95, "cars": 12, "lost": (4, 9)}


def wheel_frame(q):
    H, k = WHEEL["H"], THICK[q]
    s = []
    for y in (-1, 1):
        top = np.array([0, y * 1.55, H])
        feet = [np.array([x, y * 2.5, 0.0]) for x in (-6.2, 6.2)]
        for f in feet:
            d = top - f
            s.append(box((0.34 * k, 0.3 * k, np.linalg.norm(d)), CREAM, f + d / 2, along(d, (0, 1, 0))))
        for t, m in ((0.2, RED), (0.45, RED), (0.7, RED)):
            a, b = (f + (top - f) * t for f in feet)
            s.append(box((np.linalg.norm(b - a) + 0.2, 0.16 * k, 0.22 * k), m, (a + b) / 2))
        if q < 2:
            for t0, t1 in ((0.2, 0.45), (0.45, 0.7)):
                a, b = (f + (top - f) * t0 for f in feet)
                c, d = (f + (top - f) * t1 for f in feet)
                s += [bar(a, d, 0.035 * k, STEEL, 5, q), bar(b, c, 0.035 * k, STEEL, 5, q)]
        s.append(box((14.2, 0.42, 0.4), WOOD, (0, y * 2.5, 0.1)))
        s.append(box((0.9, 0.5, 0.9), STEEL, top))
    for x in (-6.2, 6.2):
        s.append(box((0.42, 6.6, 0.36), WOOD, (x, 0, 0.16)))
    if q < 2:  # the platform where the islanders still climb in, and its steps
        s.append(box((3.4, 2.6, 0.14), GREY_WOOD, (0, 0, 0.95)))
        for x in (-1.5, 1.5):
            for y in (-1.1, 1.1):
                s.append(box((0.14, 0.14, 0.95), GREY_WOOD, (x, y, 0), base=True))
        for i in range(4):
            s.append(box((0.3, 1.1, 0.07), GREY_WOOD, (1.95 + 0.3 * i, 0, 0.8 - 0.22 * i)))
        for a, b in (((-6.2, -2.5), (-10, -6)), ((6.2, -2.5), (10, -6)), ((-6.2, 2.5), (-10, 6)), ((6.2, 2.5), (10, 6))):
            s.append(bar((a[0] * 0.2, a[1] * 0.75, H * 0.95), (*b, 0), 0.018 * k, STEEL, 4, q))
    return total(s)


def wheel_rotor(q):
    """Turns about the Y axis through the origin. Canvas on every other bay catches the wind."""
    R, half, k, n = WHEEL["R"], WHEEL["half"], THICK[q], WHEEL["cars"]
    s = []
    at = lambda r, a, y: np.array([r * math.sin(a), y, r * math.cos(a)])
    A = _turned(n)
    for y in (-half, half):
        for r, w, m in ((R, 0.075, RED), (R * 0.56, 0.05, GOLD)):
            s.append(tube([at(r, a, y) for a in A], w * k, m, 6, q, around=True))
        for a in A:
            s.append(bar(at(0.6, a, y * 1.1), at(R, a, y), 0.05 * k, CREAM, 5, q))
        if q == 0:
            for a in A:  # crossed wires between the spokes, and the lamps that have not worked since the ship
                b = a + 2 * math.pi / n
                s += [bar(at(R * 0.56, a, y), at(R, b, y), 0.014, STEEL, 3), bar(at(R * 0.56, b, y), at(R, a, y), 0.014, STEEL, 3)]
                for t in (0.2, 0.5, 0.8):
                    p = at(R, a, y) * (1 - t) + at(R, b, y) * t
                    s.append(_bead(p + (0, math.copysign(0.12, y), 0), 0.07, CREAM))
        # The star at the middle.
        star = []
        for i in range(24):
            rr = 2.5 if i % 2 == 0 else 1.2
            star.append((rr * math.sin(i / 24 * 2 * math.pi), rr * math.cos(i / 24 * 2 * math.pi)))
        side = math.copysign(half + 0.2, y)
        s.append(plate(star, 0.06, RED).moved((0, side, 0)))
        s.append(plate([(1.15 * math.sin(a), 1.15 * math.cos(a)) for a in _turned(12)], 0.1, GOLD).moved((0, side * 1.05, 0)))
    for a in A:
        s.append(bar(at(R, a, -half), at(R, a, half), 0.06 * k, STEEL, 5, q))
    s.append(tube([(0, -1.7, 0), (0, 1.7, 0)], 0.22, STEEL, 10, q))
    for i in range(0, n, 2):
        a, b = A[i] + 0.05, A[i] + 2 * math.pi / n - 0.05
        if i == 6:
            b = (a + b) / 2  # torn
        rows = 2 if q == 2 else 5
        P = np.array([[at(R * (0.57 + 0.41 * u), a + (b - a) * v, -0.8 + 1.6 * v + 0.35 * math.sin(math.pi * v) * math.sin(math.pi * u))
                       for v in np.linspace(0, 1, rows)] for u in np.linspace(0, 1, rows)])
        m = CLOTH if i % 4 else CLOTH.but(RED.rgb * 1.1)
        s.append(cloth(P, m))
    return total(s)


def _bead(p, r, m):
    v = np.array([[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float) * r + p
    f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
    return soup(v[np.array(f)], None, m.rgb, m.surf, 89)


def wheel_car(q, m=TEAL):
    """A gondola, hanging from the origin."""
    n = 12
    s = [lathe([(0.15, -1.95), (0.72, -1.9), (0.82, -1.65), (0.86, -1.2)], m, n, q),
         lathe([(0.80, -1.2), (0.7, -1.6), (0.02, -1.7)], WOOD, n, q),
         lathe([(0.98, -0.22), (0.9, -0.18), (0.04, 0.12)], Pick((CREAM, RED), lambda r, c: c % 2), n, q, smooth=20)]
    if q < 2:
        s.append(lathe([(0.04, 0.10), (0.9, -0.2), (0.98, -0.24)], CREAM.but(k=0.5), n, q))
        s.append(ring(0.86, 0.035, GOLD, n, 5, q).moved((0, 0, -1.2)))
        for x in (-0.8, 0.8):
            s.append(bar((x, 0, -1.2), (x, 0, -0.2), 0.025, BRASS, 5, q))
    s.append(bar((0, 0, -1.7), (0, 0, 0.1), 0.035, STEEL, 5, q))
    return total(s)


def big_wheel(q):
    return {"": aged(wheel_frame(q), 0.35, 2.0), "rotor": aged(wheel_rotor(q), 0.0), "car_a": wheel_car(q, TEAL), "car_b": wheel_car(q, RED)}


# ---------------------------------------------------------------- the carousel in the wood

def carousel(q):
    """Empty: its horses went their own way. The wood has come up through its roof (a tree from the scatter stands at
    CAROUSEL_TREE)."""
    s = []
    n, R = 12, 5.4
    A = _turned(n)
    rim = lambda r, z, a0=0.0: np.array([[r * math.cos(a + a0), r * math.sin(a + a0), z] for a in A])
    # The platform: boards in wedges, some gone.
    for i in range(n):
        if i in (3, 4):
            continue
        a, b = A[i], A[i] + 2 * math.pi / n
        w = np.array([[0, 0], [R * math.cos(a), R * math.sin(a)], [R * math.cos(b), R * math.sin(b)]])
        n_ = 6 if q == 0 else 1
        for j in range(n_):  # boards, laid across the wedge
            r0, r1 = 1.4 + (R - 1.4) * j / n_, 1.4 + (R - 1.4) * (j + 0.97) / n_
            top = np.array([[[r * math.cos(v), r * math.sin(v), 0.62 - 0.02 * ((i * 5 + j * 3) % 4 == 0)] for v in (a + 0.01, b - 0.01)] for r in (r0, r1)])
            s.append(grid(top, GREY_WOOD.but(k=0.75 + 0.15 * ((i * 7 + j * 5) % 4)), flip=True))
        edge = np.array([[*w[1], 0.2], [*w[2], 0.2]]), np.array([[*w[1], 0.64], [*w[2], 0.64]])
        s.append(grid(np.stack(edge), (RED, CREAM)[i % 2]))
    # The drum: mirrors and painted panels by turns.
    drum = lambda z0, z1, r, m: grid(np.stack([rim(r, z0), rim(r, z1)]), m, around=True, smooth=10)
    s.append(drum(0.6, 1.2, 1.55, (RED, TEAL)))
    s.append(drum(1.2, 3.3, 1.5, (MIRROR, CREAM)))
    s.append(drum(3.3, 3.7, 1.65, (GOLD, GOLD)))
    if q < 2:
        for p in rim(1.53, 0):
            s.append(box((0.09, 0.09, 2.5), GOLD, (p[0], p[1], 2.2)))
    # The roof: ribs, canvas over most of them, the painted boards round its edge.
    eave, peak = 4.05, 6.5
    for i in range(n):
        a, b = A[i], A[i] + 2 * math.pi / n
        pa, pb = np.array([5.7 * math.cos(a), 5.7 * math.sin(a), eave]), np.array([5.7 * math.cos(b), 5.7 * math.sin(b), eave])
        tip = np.array([0.35 * math.cos((a + b) / 2), 0.35 * math.sin((a + b) / 2), peak])
        s.append(bar(pa, (0, 0, peak), 0.05 * THICK[q], WOOD, 4, q))
        if i not in (2, 3, 4, 8):
            rows = np.linspace(0, 1, 2 if q else 5)
            P = np.array([[pa * (1 - t) + tip * t - (0, 0, 0.22 * math.sin(math.pi * t)), pb * (1 - t) + tip * t - (0, 0, 0.22 * math.sin(math.pi * t))]
                          for t in rows])
            s.append(cloth(P, (RED, CREAM)[i % 2].but(sway=0.0, wear=0.05), CLOTH.but(k=0.45)))
        elif q == 0:  # what is left of the canvas hangs from its rib
            t = np.linspace(0.1, 0.8, 5)
            P = np.array([[pa * (1 - x) + tip * x, pa * (1 - x) + tip * x - (0, 0, 0.35 + 0.5 * math.sin(9 * x + i) ** 2)] for x in t])
            s.append(cloth(P, CLOTH.but(k=0.8, sway=0.05)))
        if i == 3:
            continue  # this board fell
        out = np.array([math.cos((a + b) / 2), math.sin((a + b) / 2), 0])
        drop = 0.12 if i == 5 else 0.0
        o = [(-1.45, -0.35), (-0.95, -0.62), (-0.5, -0.4), (0, -0.7), (0.5, -0.4), (0.95, -0.62), (1.45, -0.35), (1.45, 0.45), (0, 0.72), (-1.45, 0.45)]
        turn = rz((a + b) / 2 + math.pi / 2) @ ry(drop)
        s.append(plate(o, 0.06, (TEAL, RED)[i % 2], GOLD).moved(out * 5.62 + (0, 0, eave + 0.02 - drop), turn))
        if q < 2:
            s.append(plate([(0.36 * math.cos(x), 0.3 * math.sin(x)) for x in _turned(10)], 0.03, MIRROR, GOLD).moved(out * 5.68 + (0, 0, eave), turn))
            for x in (-0.95, 0.95):
                s.append(plate([(0.17 * math.cos(v), 0.17 * math.sin(v)) for v in _turned(6)], 0.03, GOLD).moved(out * 5.67 + turn @ (x, 0, 0) + (0, 0, eave), turn))
    for i, p in enumerate(rim(4.9, 0, 0.13)):  # the poles, with nothing on them
        if i in (3, 9):
            continue
        s.append(bar((p[0], p[1], 0.6), (p[0], p[1], eave + 0.15), 0.03 * THICK[q], BRASS, 6, q))
        if q < 2:
            r = p * (3.3 / 4.9)
            s.append(bar((r[0], r[1], 0.6), (r[0], r[1], 4.6), 0.026 * THICK[q], BRASS, 6, q))
    s.append(lathe([(0.5, peak - 0.1), (0.34, peak + 0.3), (0.1, peak + 0.5), (0.22, peak + 0.75), (0.02, peak + 1.0)], GOLD, 10, q))
    whole = total(s).moved((0, 0, -0.12), ry(0.045) @ rx(-0.03))  # sunk on one side
    if q < 2:  # the board that fell leans on the edge
        o = [(-1.45, -0.35), (-0.95, -0.62), (-0.5, -0.4), (0, -0.7), (0.5, -0.4), (0.95, -0.62), (1.45, -0.35), (1.45, 0.45), (0, 0.72), (-1.45, 0.45)]
        a = A[3] + math.pi / n
        whole += plate(o, 0.06, RED, GOLD).moved((6.0 * math.cos(a), 6.0 * math.sin(a), 0.42), rz(a + math.pi / 2) @ rx(0.75))
    return {"": aged(whole, 0.85, 0.9, 11)}


CAROUSEL_TREE = (-0.4, 3.4)  # where the tree stands, in the carousel's own axes (through the missing boards)


# ---------------------------------------------------------------- the helter-skelter

def helter_skelter(q):
    s = []
    n, H = 8, 11.0
    r = lambda z: 2.35 - 0.95 * z / H
    face = lambda k: RED if k % 2 else CREAM
    zs = [0, 2.2, 4.4, 6.6, 8.8, H]
    oct_ = lambda z, e=0.0: np.array([[(r(z) + e) * math.cos(a + math.pi / 8), (r(z) + e) * math.sin(a + math.pi / 8), z] for a in _turned(n)])
    s.append(grid(np.stack([oct_(z) for z in zs]), Pick((CREAM, RED), lambda row, c: (row + c) % 2), around=True, smooth=10))
    if q < 2:
        for a in range(n):  # corner posts
            s.append(tube([oct_(z, 0.03)[a] for z in (0, H)], 0.07, WOOD, 5, q))
        s.append(box((1.0, 0.1, 1.9), BLACK, (0, -2.02, 0.95)))
        s.append(box((1.3, 0.1, 0.16), GOLD, (0, -2.08, 1.98)))
    # The top: a deck, its rail, a pointed roof on posts, a flag.
    s.append(lathe([(r(H), H - 0.25), (1.95, H), (1.95, H + 0.12), (0.02, H + 0.12)], GOLD, 16, q, smooth=20))
    for a in _turned(8):
        p = np.array([1.8 * math.cos(a), 1.8 * math.sin(a), H])
        s.append(bar(p, p * (0.8, 0.8, 1) + (0, 0, 2.3), 0.05 * THICK[q], CREAM, 5, q))
    s.append(ring(1.75, 0.04 * THICK[q], RED, 16, 5, q).moved((0, 0, H + 0.95)))
    roof = [(2.05, H + 2.15), (1.95, H + 2.35), (1.1, H + 2.9), (0.5, H + 3.7), (0.12, H + 4.6)]
    s.append(lathe(roof, Pick((RED, CREAM), lambda row, c: c % 2), 16, q, smooth=30))
    s.append(lathe([(0.1, H + 2.6), (2.05, H + 2.15)], CREAM.but(k=0.5), 16, q))
    s.append(_bead(np.array([0, 0, H + 4.7]), 0.16, GOLD))
    s.append(bar((0, 0, H + 4.6), (0, 0, H + 6.3), 0.035 * THICK[q], STEEL, 5, q))
    u, v = np.linspace(0, 1, 6 if q == 0 else 3), np.linspace(0, 1, 3)
    for k in range(len(u) - 1):  # each strip of the flag swings further
        P = np.array([[[0.04 + 1.5 * x, 0, H + 6.25 - 0.95 * y * (1 - 0.35 * x)] for x in u[k:k + 2]] for y in v])
        s.append(cloth(P, RED.but(sway=0.05 + 0.18 * u[k + 1], wear=0.0)))
    # The slide: two and a half turns, sunlit on its outer wall.
    turns, steps = 2.6, (72, 30, 16)[q]
    P0, P1, P2, P3 = [], [], [], []
    for t in np.linspace(0, 1, steps + 1):
        z = H * 0.97 * (1 - t) ** 1.02 + 0.35
        a = 0.9 + turns * 2 * math.pi * t
        e = np.array([math.cos(a), math.sin(a), 0])
        ri, ro = r(z) + 0.02, r(z) + 0.98
        P0.append(e * ri + (0, 0, z + 0.1))
        P1.append(e * ro + (0, 0, z))
        P2.append(e * (ro + 0.06) + (0, 0, z + 0.52))
        P3.append(e * (ro - 0.1) + (0, 0, z - 0.16))
    bed = WOOD.but((0.42, 0.30, 0.15), rough=0.4)
    P0, P1, P2, P3 = (np.array(p) for p in (P0, P1, P2, P3))
    s.append(grid(np.stack([P0, P1], 1), bed, flip=True, smooth=70))
    s.append(grid(np.stack([P1, P2], 1), BLUE.but(k=1.4), flip=True, smooth=70))
    s.append(grid(np.stack([P1, P2], 1) * (1.012, 1.012, 1), Pick((GOLD, BLUE.but(k=1.6)), lambda row, c: (row // max(1, steps // 36)) % 2), smooth=70))
    s.append(grid(np.stack([P0 - (0, 0, 0.12), P3, P1], 1), WOOD.but(k=0.6), smooth=30))
    if q == 0:
        for k in range(4, steps - 4, 6):
            s.append(bar(P3[k], P0[k] * (0.97, 0.97, 1) - (0, 0, 0.75), 0.04, WOOD, 4))
        s.append(box((1.5, 1.1, 0.12), CLOTH.but(k=0.5), tuple(P1[-1] * 1.12 - (0, 0, 0.3))))
    if q < 2:
        s.append(box((3.1, 0.07, 0.66), BLUE, (0, -2.5, 2.62)) + box((3.24, 0.05, 0.8), GOLD, (0, -2.46, 2.62)))
        s.append(lettering("MARLOWE'S", 0.38, CREAM, 0.03, 0.2, (0, -2.53, 2.43), None))
    return {"": aged(total(s).moved(turn=rx(0.02) @ ry(-0.035)), 0.3, 1.2, 5)}


# ---------------------------------------------------------------- the showman's engine

def _spoked(R, width, m, rim, q, spokes):
    """A traction engine's wheel about the Y axis, with its strakes."""
    s = [lathe([(R, -width / 2), (R, width / 2)], rim, 28, q).moved(turn=rx(math.pi / 2)),
         lathe([(R - 0.07, width / 2), (R - 0.07, -width / 2)], rim.but(k=0.7), 28, q).moved(turn=rx(math.pi / 2)),
         lathe([(R * 0.2, -width * 0.6), (R * 0.22, 0), (R * 0.2, width * 0.6)], m, 12, q).moved(turn=rx(math.pi / 2)),
         ]
    for y in (-1, 1):
        s.append(lathe([(R * 0.2, 0), (0.02, 0.06)], m, 12, q).moved((0, y * width * 0.6, 0), rx(-y * math.pi / 2)))
        w = np.array([[[r * math.cos(a), y * width / 2, r * math.sin(a)] for a in np.linspace(0, 2 * math.pi, sides(28, q) + 1)] for r in (R - 0.07, R)])
        s.append(grid(w, rim, flip=(y < 0)))
    n = spokes if q < 2 else spokes // 2
    for k, a in enumerate(_turned(n)):
        y = width * 0.36 * (1 if k % 2 else -1)
        d = np.array([math.cos(a), 0, math.sin(a)])
        s.append(box((0.07 * THICK[q], 0.03, R * 0.78), m, d * R * 0.57 + (0, y * 0.8, 0), along(d, (0, 1, 0))))
    if q == 0 and width > 0.3:
        for k, a in enumerate(_turned(22)):
            d = np.array([math.cos(a), 0, math.sin(a)])
            s.append(box((width * 1.02, 0.07, 0.03), rim.but(k=0.8), d * (R + 0.012), along(d, (0, 1, 0)) @ rz(math.pi / 2 + 0.35)))
    return total(s)


def showmans_engine(q):
    """The traction engine that hauled the fair up from the beach; it got this far. Forward is +X."""
    maroon = M((0.17, 0.018, 0.022), 0.45, wear=0.6)
    yellow = GOLD.but((0.55, 0.33, 0.05))
    black = BLACK.but(wear=0.75, rough=0.6)
    s = []
    lie = ry(math.pi / 2)  # lathe's axis to +X
    s.append(lathe([(0.56, -0.2), (0.56, 2.1)], maroon, 24, q).moved((0, 0, 1.75), lie))
    s.append(lathe([(0.60, 2.1), (0.60, 2.85), (0.56, 2.9), (0.3, 2.97), (0.02, 2.99)], black, 24, q, smooth=30).moved((0, 0, 1.75), lie))
    for x in (0.1, 0.75, 1.4, 2.05):
        s.append(lathe([(0.575, x), (0.575, x + 0.07)], BRASS, 24, q).moved((0, 0, 1.75), lie))
    s.append(box((1.15, 1.16, 1.55), maroon, (-0.7, 0, 1.45)))  # firebox and tender
    s.append(box((1.35, 1.5, 0.95), maroon, (-1.95, 0, 1.25)))
    s.append(box((1.2, 1.34, 0.2), BLACK.but((0.012, 0.012, 0.012), rough=1.0), (-1.95, 0, 1.75)))
    s.append(box((1.9, 0.8, 0.5), maroon.but(k=0.8), (0.95, 0, 0.82)))  # belly tank
    s.append(lathe([(0.25, 0), (0.17, 0.25), (0.15, 1.5), (0.2, 1.62), (0.29, 1.78), (0.22, 1.86), (0.15, 1.86)], Pick((black, BRASS), lambda r, c: r >= 3), 14, q).moved((2.45, 0, 2.25)))
    s.append(box((0.75, 0.5, 0.42), black, (1.35, 0, 2.45)))  # cylinder block
    s.append(tube([(1.7, 0, 2.45), (1.78, 0, 2.45)], 0.2, BRASS, 12, q))
    if q < 2:
        s.append(bar((0.95, 0.12, 2.5), (-0.45, 0.12, 2.55), 0.035, STEEL, 6, q))
        s.append(bar((0.95, -0.12, 2.5), (-0.45, -0.12, 2.48), 0.03, STEEL, 6, q))
        s.append(bar((-0.45, -0.75, 2.5), (-0.45, 0.95, 2.5), 0.05, STEEL, 8, q))
        s.append(lathe([(0.05, 0), (0.1, 0.05), (0.06, 0.3), (0.12, 0.34), (0.02, 0.42)], BRASS, 10, q).moved((1.2, 0.12, 2.65)))
        s.append(tube([(-1.0, 0.3, 2.2), (-1.35, 0.3, 2.35)], 0.03, STEEL, 6, q))
        s.append(ring(0.27, 0.025, STEEL, 16, 5, q).moved((-1.42, 0.3, 2.4), ry(1.2)))
        for y in (-0.62, 0.62):
            s.append(box((0.62, 0.03, 0.3), yellow, (-0.7, y * 0.96, 1.9)))
    s.append(_spoked(0.72, 0.16, black, STEEL, q, 6).moved((-0.45, 0.95, 2.5)))  # flywheel
    for y in (-1, 1):
        if y > 0:
            s.append(_spoked(1.02, 0.5, yellow, RUST, q, 14).moved((-1.2, y * 1.02, 1.02)))
        s.append(_spoked(0.66, 0.3, yellow, RUST, q, 10).moved((2.35, y * 0.72, 0.66)))
    s.append(bar((-1.2, -1.3, 1.02), (-1.2, 1.2, 1.02), 0.08, STEEL, 8, q))
    for i in range(6 if q < 2 else 2):  # its off hind wheel has gone down the lane without it: it stands on sleepers
        h = 0.155 if q < 2 else 0.46
        s.append(box((0.95, 0.24, h - 0.015) if i % 2 else (0.26, 0.9, h - 0.015), GREY_WOOD.but(k=0.8), (-1.2 + (0 if i % 2 else 0.1), -1.0, 0.1 + h * (i + 0.5)), rz(0.1 * math.sin(i * 5))))
    s.append(bar((2.35, -0.8, 0.66), (2.35, 0.8, 0.66), 0.07, STEEL, 8, q))
    s.append(box((0.5, 0.5, 0.5), black, (2.35, 0, 1.0)))
    # The dynamo on its bracket, and the canopy on twisted brass.
    s.append(box((0.6, 0.7, 0.08), black, (3.2, 0, 1.6)))
    s.append(lathe([(0.02, -0.33), (0.3, -0.3), (0.3, 0.3), (0.02, 0.33)], TEAL, 14, q, smooth=30).moved((3.25, 0, 1.95), rx(math.pi / 2)))
    for x in (-2.35, -0.2, 2.0):
        for y in (-0.78, 0.78):
            if (x, y) == (2.0, 0.78):
                continue  # gone: the canopy sags at that corner
            t = np.linspace(0, 1, 13 if q == 0 else 2)
            s.append(tube([(x + 0.022 * math.cos(16 * v), y + 0.022 * math.sin(16 * v), 1.6 + 1.5 * v) for v in t], 0.03 * THICK[q], BRASS, 5, q))
    u, v = np.linspace(-2.9, 2.75, 2 if q else 6), np.linspace(-1, 1, 3 if q else 7)
    roof = np.array([[[x, 1.0 * y, 3.22 - 0.16 * y * y - (0.28 * max(0, (x + y * 2 - 2.0) / 2.6) if y > 0 else 0)] for y in v] for x in u])
    s.append(grid(roof, CREAM.but(k=0.75, wear=0.8), flip=False) + grid(roof - (0, 0, 0.05), WOOD.but(k=0.6), flip=True))
    for j, y in ((0, -1), (-1, 1)):
        e = roof[:, j]
        s.append(cloth(np.stack([e, e - (0, 0, 0.3)]), maroon))
        if q < 2 and y < 0:
            s.append(lettering("MARLOWE'S FAIR", 0.2, yellow, 0.02, 0.24, (-0.05, -1.02, 2.83)))
    body = total(s).moved((0, 0, -0.2), ry(-0.05) @ rx(0.06))
    return {"": aged(body, 0.6, 1.0, 17, 0.3)}


# ---------------------------------------------------------------- smaller rides

def dodgem(q, m=RED):
    s = []
    n = sides(28, q)
    A = np.arange(n) / n * 2 * math.pi
    sup = lambda a, b, p=2.6: np.stack([a * np.sign(np.cos(A)) * np.abs(np.cos(A)) ** (2 / p), b * np.sign(np.sin(A)) * np.abs(np.sin(A)) ** (2 / p)], 1)
    lay = lambda a, b, z, dx=0.0: np.c_[sup(a, b) + (dx, 0), np.broadcast_to(z, n)]
    nose = 0.16 * np.clip(np.cos(A), -0.6, 1)
    s.append(grid(np.stack([lay(0.90, 0.55, 0.10), lay(1.0, 0.64, 0.14), lay(1.03, 0.67, 0.24), lay(1.0, 0.64, 0.34)]), BLACK.but(rough=0.9), around=True))
    hull = np.stack([lay(0.96, 0.6, 0.34), lay(0.94, 0.58, 0.5), lay(0.82, 0.5, 0.64 + nose), lay(0.6, 0.42, 0.68 + nose, -0.05)])
    s.append(grid(hull, m, around=True))
    s.append(grid(np.stack([lay(0.6, 0.42, 0.68 + nose, -0.05), lay(0.54, 0.38, 0.36, -0.08)]), BLACK, around=True) + fan(lay(0.54, 0.38, 0.36, -0.08), BLACK))
    s.append(box((0.16, 0.74, 0.5), m.but(k=0.6), (-0.52, 0, 0.72), ry(-0.22)))
    if q < 2:
        s.append(box((0.42, 0.7, 0.14), BLACK.but((0.06, 0.02, 0.015)), (-0.3, 0, 0.5)))
        s.append(bar((0.35, 0, 0.6), (0.1, 0, 0.92), 0.025, STEEL, 5, q) + ring(0.17, 0.02, BLACK, 14, 5, q).moved((0.08, 0, 0.94), ry(-0.9)))
        for y in (-0.3, 0.3):
            s.append(lathe([(0.1, 0), (0.07, 0.05), (0.01, 0.07)], GLASS, 10, q).moved((0.83, y, 0.68), ry(1.0)))
        s.append(lettering("7", 0.3, CREAM, 0.012, 0.2, (0.15, -0.605, 0.36)))
    s.append(tube([(-0.85, 0, 0.3), (-0.88, 0, 1.4), (-1.05, 0, 2.2)], 0.03 * THICK[q], STEEL, 5, q))
    return {"": aged(total(s), 0.9, 0.5, 23)}


def swan(q):
    """A swan to sit in and pedal. Floats with its waterline at z = 0; forward is +X."""
    neck = [(0.95, 0.35), (1.28, 0.75), (1.22, 1.25), (0.98, 1.65), (1.02, 1.98), (1.28, 2.08)]

    def field(p):
        d = ball(p, (0, 0, 0.18), (1.35, 0.78, 0.5))
        d = join(d, ball(p, (-1.15, 0, 0.5), (0.5, 0.3, 0.2)), 0.3)  # tail
        for a, b in zip(neck[:-1], neck[1:]):
            i = neck.index(a)
            d = join(d, limb(p, (a[0], 0, a[1]), (b[0], 0, b[1]), 0.27 - 0.028 * i, 0.245 - 0.028 * i), 0.12)
        d = join(d, ball(p, (1.36, 0, 2.07), (0.24, 0.13, 0.15)), 0.06)
        d = join(d, limb(p, (1.5, 0, 2.04), (1.82, 0, 1.94), 0.085, 0.035), 0.04)
        w = np.abs(p[:, 1])
        wing = ball(np.c_[p[:, 0], w, p[:, 2]], (-0.15, 0.72, 0.62), (0.95, 0.16, 0.42)) - 0.02 * np.sin(p[:, 0] * 13 + p[:, 2] * 5)
        d = join(d, wing, 0.1)
        seat = ball(p, (-0.15, 0, 0.9), (0.72, 0.52, 0.62))
        return np.maximum(join(-join(-d, seat, 0.05), seat * 0 + 9, 0.01), -0.35 - p[:, 2])

    def paint(p, n):
        beak = (p[:, 0] > 1.52) & (p[:, 2] > 1.8)
        mask = (np.hypot(p[:, 0] - 1.5, p[:, 2] - 2.07) < 0.1) & (p[:, 2] > 1.85)
        seat = (np.abs(p[:, 1]) < 0.5) & (p[:, 0] > -0.9) & (p[:, 0] < 0.6) & (n[:, 2] > 0.3) & (p[:, 2] < 0.62)
        green = np.clip((0.16 - p[:, 2]) / 0.16, 0, 1)
        return coat(p, WHITE.but((0.74, 0.73, 0.69), rough=0.45, wear=0.12), (GOLD.but((0.62, 0.22, 0.02)), beak * 1.0), (BLACK, mask * 1.0),
                    (TEAL, seat * 1.0), (M((0.05, 0.07, 0.03), 0.9), green * 0.8))
    return {"": grow(field, (-1.75, -1.05, -0.4), (1.95, 1.05, 2.35), (0.062, 0.11, 0.2)[q], paint)}


def teacup(q, m=RED):
    """From the teacup ride. The sheep drink from it."""
    stripes = Pick((CREAM, CREAM, m, GOLD), lambda r, c: 3 if r == 4 else 2 if r == 3 else 0)
    s = [lathe([(0.05, 0.0), (1.05, 0.04), (1.45, 0.16), (1.46, 0.2), (1.0, 0.12), (0.3, 0.1)], Pick((CREAM, m), lambda r, c: r == 2), 24, q, smooth=30),
         lathe([(0.42, 0.1), (0.5, 0.18), (0.82, 0.55), (0.94, 0.85), (0.97, 1.02), (0.98, 1.06)], stripes, 24, q),
         lathe([(0.98, 1.06), (0.92, 1.04), (0.86, 0.85)], CREAM, 24, q),
         lathe([(0.88, 0.86), (0.01, 0.861)], M((0.02, 0.028, 0.025), 0.06, wear=0.0), 24, q)]
    s.append(tube([(0.93, 0, 0.9), (1.25, 0, 0.95), (1.36, 0, 0.75), (1.18, 0, 0.5), (0.8, 0, 0.45)], 0.06, CREAM, 8, q))
    return {"": aged(total(s), 0.5, 0.35, 29)}


def high_striker(q):
    """Test your strength: the bell at the top, the puck stuck half way up."""
    s = [box((1.0, 0.12, 5.6), CREAM, (0, 0, 0.3), base=True), box((0.16, 0.16, 5.9), RED, (-0.52, 0, 0.2), base=True), box((0.16, 0.16, 5.9), RED, (0.52, 0, 0.2), base=True),
         box((0.14, 0.06, 5.2), STEEL, (0, -0.09, 0.5), base=True), box((0.24, 0.12, 0.2), RED, (0, -0.14, 2.6)),
         plate([(-0.75, 5.75), (0.75, 5.75), (0.6, 6.35), (0, 6.75), (-0.6, 6.35)], 0.14, RED, GOLD),
         lathe([(0.34, 0), (0.3, 0.12), (0.2, 0.27), (0.05, 0.33)], BRASS, 14, q).moved((0, -0.22, 5.85)),
         box((1.5, 1.6, 0.3), WOOD, (0, -0.5, 0), base=True), tube([(0, -1.0, 0.3), (0, -1.0, 0.46)], 0.22, BLACK, 10, q),
         box((0.14, 1.9, 0.14), WOOD, (-0.45, 0.9, 1.4), rx(-0.75)), box((0.14, 1.9, 0.14), WOOD, (0.45, 0.9, 1.4), rx(-0.75))]
    for i in range(7):
        z, m = 0.95 + 0.7 * i, (BLUE, TEAL, GOLD, RED)[i % 4]
        s.append(box((0.84, 0.13, 0.5 if q else 0.46), m, (0, -0.008, z)))
        if q == 0:
            s.append(box((0.2, 0.15, 0.1), CREAM, (-0.26, -0.012, z)))
            s.append(box((0.2, 0.15, 0.1), CREAM, (0.26, -0.012, z)))
    return {"": aged(total(s), 0.6, 0.8, 31)}


def crooked_mirror(q, kind=0):
    """From the hall of mirrors: nothing in the heather but the sky, bent."""
    h, w = 2.7, 1.15
    n = (14, 8, 4)[q]
    z = np.linspace(0.35, h, n)
    bow = (lambda t: 0.10 * np.sin(t * 7.0)) if kind == 0 else (lambda t: 0.16 * np.sin(math.pi * t)) if kind == 1 else (lambda t: -0.14 * np.sin(math.pi * t) + 0.05 * np.sin(t * 13))
    half = w / 2 - 0.08
    top = lambda t: half * np.sqrt(np.clip(1 - np.clip((t - 0.78) / 0.24, 0, 1) ** 2, 0.02, 1))
    t = (z - z[0]) / (h - z[0])
    P = np.array([[[x * top(tt), -0.07 + float(bow(tt)) * (1 - 0.3 * x * x / half ** 2), zz] for x in np.linspace(-1, 1, 5)] for tt, zz in zip(t, z)])
    s = [grid(P, MIRROR.but((0.72, 0.76, 0.78), rough=0.05), smooth=89)]
    back = P.copy()
    back[..., 1] = 0.12
    s.append(grid(back, GREY_WOOD, flip=True))
    edge = np.concatenate([P[:, 0], P[::-1, -1]])
    s.append(tube(edge * (1.05, 1, 1) + (0, 0.03, 0), 0.075, GOLD, 6, q, around=False))
    s += [box((1.4, 0.55, 0.14), WOOD, (0, 0.05, 0), base=True), box((1.25, 0.16, 0.3), GOLD, (0, 0, 0.1), base=True)]
    s.append(bar((0, 0.15, 2.0), (0, 1.2, 0.0), 0.05, GREY_WOOD, 5, q))
    return {"": aged(total(s), 0.35, 0.7, 37 + kind)}


def swing_boat(q):
    """A swing-boat in its frame, rocking in the wind: the part "boat" swings about the bar at height 3."""
    s = []
    for y in (-0.95, 0.95):
        for x in (-1.5, 1.5):
            s.append(box((0.14, 0.14, 3.4), RED, (x / 2, y, 1.55), along((-x, 0, 3.1), (0, 1, 0))))
        s.append(box((1.4, 0.1, 0.12), CREAM, (0, y, 1.3)))
    s.append(bar((0, -1.2, 3.1), (0, 1.2, 3.1), 0.07, STEEL, 7, q))
    n = (13, 7, 4)[q]
    x = np.linspace(-1.35, 1.35, n)
    keel, gun = -2.55 + 0.75 * np.abs(x / 1.35) ** 2.4, -1.75 + 0.5 * np.abs(x / 1.35) ** 2
    wide = 0.48 * (1 - np.abs(x / 1.36) ** 2.2) + 0.02
    P = np.stack([np.stack([x, -wide, gun], 1), np.stack([x, -wide * 0.75, (keel + gun) / 2 - 0.1], 1), np.stack([x, 0 * x, keel], 1),
                  np.stack([x, wide * 0.75, (keel + gun) / 2 - 0.1], 1), np.stack([x, wide, gun], 1)], 1)
    boat = [grid(P, (BLUE, CREAM, CREAM, BLUE), flip=True) + grid(P * (1, 0.93, 1) + (0, 0, 0.03), WOOD)]
    for y in (-0.3, 0.3):
        boat += [bar((0, y, 0), (-0.95, y * 0.6, -1.6), 0.025 * THICK[q], STEEL, 5, q), bar((0, y, 0), (0.95, y * 0.6, -1.6), 0.025 * THICK[q], STEEL, 5, q)]
    for x0 in (-0.7, 0.7):
        boat.append(box((0.28, 0.6, 0.05), WOOD, (x0, 0, -2.0)))
    boat += [_bead(np.array([e * 1.4, 0, -1.2]), 0.12, GOLD) for e in (-1, 1)]
    return {"": aged(total(s), 0.5, 0.8, 41), "boat": aged(total(boat), 0.0, 0.5, 42)}


def booth(q):
    """The pay booth, gone over on one side."""
    n = 8
    ngon = lambda r, z: np.array([[r * math.cos(a + math.pi / 8), r * math.sin(a + math.pi / 8), z] for a in _turned(n)])
    s = [grid(np.stack([ngon(0.85, 0), ngon(0.85, 1.05)]), (RED, CREAM), around=True, smooth=10),
         grid(np.stack([ngon(0.95, 1.05), ngon(0.95, 1.13)]), GOLD, around=True, smooth=10),
         grid(np.stack([ngon(0.78, 1.1), ngon(0.78, 1.95)]), BLACK, around=True, smooth=10),
         grid(np.stack([ngon(0.9, 1.95), ngon(0.92, 2.3)]), (TEAL, TEAL), around=True, smooth=10),
         grid(np.stack([ngon(1.12, 2.28), ngon(0.6, 2.75), ngon(0.06, 3.3)]), (CREAM, RED), around=True, smooth=10),
         fan(ngon(1.12, 2.28), WOOD, True), _bead(np.array([0, 0, 3.36]), 0.1, GOLD)]
    for p in ngon(0.86, 0):
        s.append(bar((p[0], p[1], 0), (p[0], p[1], 2.3), 0.045, CREAM, 4, q))
    if q < 2:
        s.append(lettering("PAY", 0.2, CREAM, 0.02, 0.2, (0, -0.86, 2.03)))
    return {"": aged(total(s).moved((0, 0, -0.1), ry(0.13) @ rx(0.05)), 0.8, 0.9, 43)}


def big_letter(q, ch="H", m=RED):
    """One letter of the fair's sign, five metres high, propped from behind; its lamps long gone."""
    from .sights_kit import letters
    quads, width = letters(ch, 5.0, m, 0.2)
    s = []
    for i, (o, _) in enumerate(quads):
        o = o - (width / 2, 0)
        t = 0.02 * (i % 3)
        s.append(plate(o, 0.5 - t, m, CREAM))
        if q == 0:
            a, b = o[[0, 3]].mean(0), o[[1, 2]].mean(0)
            L = np.linalg.norm(b - a)
            for v in np.arange(0.35, L - 0.2, 0.55):
                p = a + (b - a) * v / L
                s.append(_bead(np.array([p[0], -0.27, p[1]]), 0.1, CREAM if int(v * 9) % 4 else BLACK))
    for x in (-width * 0.3, width * 0.3):
        s.append(box((0.16, 0.16, 4.6), GREY_WOOD, (x, 1.35, 1.75), along((0, -2.2, 3.9), (1, 0, 0))))
        s.append(box((0.2, 3.0, 0.2), GREY_WOOD, (x, 1.2, 0.05)))
    return {"": aged(total(s), 0.4, 1.0, 50 + ord(ch))}


# ---------------------------------------------------------------- what the islanders made of it

def gondola_stop(q):
    """One of the wheel's lost gondolas, set down by the road for a shelter, a bench across it."""
    car = wheel_car(q, TEAL).moved((0, 0, 2.02), None, (1.35, 1.35, 1.15))
    s = [car, box((1.5, 0.4, 0.06), WOOD, (0, 0.25, 0.72)), box((2.6, 2.4, 0.16), GREY_WOOD, (0, 0, 0.0)),
         bar((1.7, 0.1, 0), (1.7, 0.1, 2.5), 0.045, STEEL, 6, q),
         plate([(0.3 * math.cos(a), 0.3 * math.sin(a)) for a in _turned(12 if q == 0 else 6)], 0.03, RED, CREAM).moved((1.7, 0.02, 2.45))]
    return {"": aged(total(s), 0.5, 0.7, 61)}


def lost_wheel(q):
    """The showman's engine's, two bends further on, where it stopped."""
    return {"": aged(_spoked(1.02, 0.5, GOLD.but((0.55, 0.33, 0.05)), RUST, q, 14).moved((0, 0, 0.93), rx(-0.24)), 0.8, 0.8, 41, 0.3)}


def ice_cream(q):
    """The sign of the ice-cream van, 5 m: it came down point first."""
    wafer = M((0.42, 0.20, 0.055), 0.8, wear=0.15)
    n = sides(32, q)
    rows = (19, 10, 5)[q]
    z = np.linspace(0, 1, rows)
    s = []
    P = np.array([[((0.10 + 1.02 * t) * (1 + (0.03 * math.sin(a * 12 + t * 16) * math.sin(a * 12 - t * 16) if q == 0 else 0)) * math.cos(a),
                    (0.10 + 1.02 * t) * (1 + (0.03 * math.sin(a * 12 + t * 16) * math.sin(a * 12 - t * 16) if q == 0 else 0)) * math.sin(a), 3.1 * t) for a in np.linspace(0, 2 * math.pi, n + 1)] for t in z])
    cone = grid(P, wafer)
    s.append(cone.painted(lambda p, c, nr: c * (1 - 0.55 * np.clip(6 * (np.maximum(np.cos(np.arctan2(p[:, 1], p[:, 0]) * 6 + p[:, 2] * 4.4), np.cos(np.arctan2(p[:, 1], p[:, 0]) * 6 - p[:, 2] * 4.4)) - 0.86), 0, 1))[:, None]) if q < 2 else cone)
    s.append(lathe([(1.10, 3.0), (1.24, 3.06), (1.24, 3.34), (1.12, 3.38)], wafer.but(k=0.8), 32, q, smooth=30))

    def field(p):
        swirl = 0.07 * np.sin(p[:, 2] * 9 + np.arctan2(p[:, 1], p[:, 0]))
        d = join(ball(p, (0, 0, 3.75), (1.22, 1.22, 0.85)), ball(p, (0.06, 0, 4.55), (0.86, 0.86, 0.68)), 0.12)
        d = join(d, limb(p, (0.1, 0, 5.0), (0.2, 0.05, 5.65), 0.42, 0.06), 0.2)
        for a, h in ((0.4, 2.75), (2.3, 2.95), (3.9, 2.6), (5.2, 2.9)):  # where it ran
            d = join(d, limb(p, (1.16 * math.cos(a), 1.16 * math.sin(a), 3.5), (1.13 * math.cos(a), 1.13 * math.sin(a), h), 0.17, 0.12), 0.12)
        return d + swirl

    def paint(p, nr):
        sauce = np.clip((p[:, 2] - 4.35 - 0.28 * np.sin(np.arctan2(p[:, 1], p[:, 0]) * 5)) * 8, 0, 1)
        return coat(p, CREAM.but((0.78, 0.70, 0.54), rough=0.5, wear=0.2), (RED.but((0.45, 0.035, 0.06), rough=0.35), sauce * (p[:, 2] < 5.15)))
    s.append(grow(field, (-1.5, -1.5, 2.3), (1.5, 1.5, 5.9), (0.085, 0.16, 0.3)[q], paint))
    s.append(box((0.42, 0.42, 1.9), M((0.11, 0.045, 0.02), 0.85, wear=0.3), (-0.62, 0.1, 5.1), ry(-0.42) @ rz(0.5)))
    return {"": aged(total(s).moved((0, 0, -0.75), rx(0.10) @ ry(0.17)), 0.35, 1.2, 43)}


def duck(q):
    """The yellow duck off the roof of the hook-a-duck stall, 6 m high, riding at its moorings. Waterline z = 0; forward +X."""
    def field(p):
        d = ball(p, (0, 0, 0.9), (3.3, 2.35, 1.9))
        d = join(d, limb(p, (-2.4, 0, 1.5), (-3.7, 0, 2.7), 0.95, 0.15), 0.8)
        d = join(d, ball(p, (1.5, 0, 4.1), (1.55, 1.45, 1.5)), 0.75)
        d = join(d, ball(p, (3.15, 0, 3.75), (0.95, 0.8, 0.24)), 0.12)
        w = np.abs(p[:, 1])
        return np.maximum(join(d, ball(np.c_[p[:, 0], w, p[:, 2]], (-0.7, 2.15, 1.5), (1.75, 0.42, 0.95)), 0.18), -0.9 - p[:, 2])

    def paint(p, n):
        yellow = M((0.78, 0.42, 0.012), 0.35, wear=0.12)
        beak = np.clip((ball(p, (3.2, 0, 3.75), (1.02, 0.86, 0.32))) * -12 + 0.2, 0, 1) * (p[:, 0] > 2.5)
        eye = lambda r: ((np.hypot(p[:, 0] - 2.35, p[:, 2] - 4.62) < r) & (np.abs(p[:, 1]) > 0.5)) * 1.0
        wet = np.clip((0.35 - p[:, 2]) / 0.3, 0, 1)
        return coat(p, yellow, (M((0.74, 0.15, 0.012), 0.4, wear=0.1), beak), (WHITE, eye(0.40)), (BLACK.but(rough=0.2), eye(0.23)), (M((0.07, 0.075, 0.02), 0.8), wet * 0.75))
    return {"": grow(field, (-4.2, -2.9, -1.0), (4.4, 2.9, 5.9), (0.17, 0.32, 0.58)[q], paint)}


def barbell(q):
    """Strong Marlowe's, 4 m long, lying where it stopped rolling. It is hollow; the number on it is not true."""
    iron = BLACK.but((0.035, 0.037, 0.042), rough=0.45, wear=0.55)
    s = [bar((-1.6, 0, 1.0), (1.6, 0, 1.0), 0.13 * min(THICK[q], 1.6), STEEL, 10, q)]
    for x in (-1.55, 1.55):
        s.append(lathe([(max(0.02, math.sin(a)), -math.cos(a)) for a in np.linspace(0, math.pi, (13, 8, 5)[q])], iron, 26, q, smooth=60).moved((x, 0, 1.0), ry(math.pi / 2)))
        s.append(lathe([(0.24, -0.1), (0.3, 0), (0.24, 0.1)], BRASS, 14, q).moved((x - math.copysign(1.0, x), 0, 1.0), ry(math.pi / 2)))
        if q < 2:
            n = lettering("IOOO", 0.40, WHITE, 0.01, 0.22).moved((0, 0, -0.2))
            n.pos[..., 1] -= np.sqrt(1 - np.minimum(n.pos[..., 0] ** 2 + n.pos[..., 2] ** 2, 0.9))
            s.append(n.moved((x, 0, 1.0)))
    return {"": aged(total(s).moved((0, 0, 0), ry(0.03)), 0.7, 0.6, 47)}


def deckchair(q):
    """From the photographer's pitch, for six to sit in at once. Turned to the sea."""
    s = []
    r = 0.075 * THICK[q]
    for x in (-1.15, 1.15):
        s.append(bar((x, -1.55, 0.05), (x, 1.35, 3.1), r, WOOD, 6, q))
        s.append(bar((x * 0.93, 1.25, 0.05), (x * 0.93, -1.25, 1.55), r, WOOD, 6, q))
        s.append(bar((x * 0.95, 1.0, 0.22), (x, 0.35, 2.02), r * 0.8, WOOD, 5, q))
    for y, z in ((-1.5, 0.10), (1.35, 3.1), (1.2, 0.10), (-1.25, 1.55)):
        s.append(bar((-1.25, y, z), (1.25, y, z), r, WOOD, 6, q))
    n, rows = 10, (15, 8, 4)[q]
    t = np.linspace(0, 1, rows)
    y = -1.25 + 2.6 * t
    z = 1.55 + 1.55 * t - 0.95 * np.sin(math.pi * t ** 0.85)
    P = np.array([[(-1.02 + 2.04 * k / n, b, c - 0.05 * math.sin(math.pi * k / n)) for k in range(n + 1)] for b, c in zip(y, z)])
    s.append(cloth(P, Pick((RED, CREAM), lambda r, c: c % 2)))
    return {"": aged(total(s), 0.5, 0.6, 53)}


def scarecrow(q):
    """The ringmaster, keeping the crows off. They know him by now."""
    coat_ = RED.but((0.33, 0.03, 0.03), rough=0.95, wear=0.0)
    s = [bar((0, 0, 0), (0, 0, 1.9), 0.04, GREY_WOOD, 5, q), bar((-0.85, 0, 1.5), (0.85, 0.03, 1.55), 0.035, GREY_WOOD, 5, q)]
    body = [(0.17, 1.0), (0.23, 1.2), (0.25, 1.42), (0.2, 1.6), (0.08, 1.68)]
    s.append(lathe(body, coat_, 10, q).moved(scale=(1, 0.65, 1)))
    s.append(lathe([(0.3, 0.55), (0.2, 1.05)], Pick((coat_.but(sway=0.05), coat_.but(k=0.8, sway=0.05)), lambda r, c: c % 2), 10, q).moved(scale=(1, 0.7, 1)))
    for e in (-1, 1):
        s.append(tube([(e * 0.18, 0, 1.56), (e * 0.5, 0, 1.53), (e * 0.74, 0, 1.5)], (0.1, 0.08, 0.1), coat_, 8, q))
        s.append(lathe([(0.09, 0), (0.05, 0.1), (0.12, 0.26)], STRAW, 6, q).moved((e * 0.72, 0, 1.5), ry(e * 1.5)))
        tail = np.array([[[e * x, 0.12 + 0.03 * z, 1.05 - 0.75 * z] for x in (0.03, 0.2)] for z in np.linspace(0, 1, 3)])
        s.append(cloth(tail, coat_.but(sway=0.12)))
    s.append(box((0.07, 0.02, 0.42), CREAM, (0, -0.17, 1.4)))
    s += [_bead(np.array([0, -0.18, z]), 0.028, BRASS) for z in (1.15, 1.3, 1.45)]
    s.append(lathe([(0.05, 1.66), (0.13, 1.76), (0.14, 1.88), (0.1, 1.98), (0.02, 2.0)], CLOTH, 10, q))
    s.append(lathe([(0.25, 1.95), (0.24, 1.97), (0.135, 1.97), (0.15, 2.3), (0.01, 2.31)], BLACK.but(rough=0.8), 12, q, smooth=30).moved((0, 0, 0.02), ry(0.12)))
    for e, x in ((1, 0.55), (-1, -0.4)):
        crow = [_bead(np.array([x, 0, 1.68]), 0.09, BLACK).moved(), _bead(np.array([x - 0.1 * e, 0, 1.78]), 0.055, BLACK), bar((x, 0, 1.67), (x + 0.2 * e, 0, 1.62), 0.035, BLACK, 4, q)]
        s += crow
    return {"": total(s)}


def bunting(q, spans=3, span=6.0):
    """Posts in a row along +X with a line of pennants between them, moving in the wind."""
    s = []
    for i in range(spans + 1):
        s.append(bar((i * span, 0, 0), (i * span, 0, 2.9), 0.05, (RED, CREAM)[i % 2], 6, q))
        s.append(_bead(np.array([i * span, 0, 2.95]), 0.09, GOLD))
    for i in range(spans):
        t = np.linspace(0, 1, (19, 10, 6)[q])
        line = np.stack([(i + t) * span, 0 * t, 2.82 - 0.65 * 4 * t * (1 - t)], 1)
        if q < 2:
            s.append(tube(line, 0.012 * THICK[q], ROPE, 3, 0, caps=False))
        for k in range(len(t) - 1):
            a, b = line[k] * 0.92 + line[k + 1] * 0.08, line[k] * 0.08 + line[k + 1] * 0.92
            tip = (a + b) / 2 - (0, 0, 0.42)
            m = (RED, CREAM, TEAL, GOLD, BLUE)[(k + i) % 5].but(k=1.1, rough=0.95, wear=0.0, sway=0.14)
            tri = np.array([[a, tip, b]])
            hung = soup(tri, None, m.rgb, m.surf)
            hung.surf[:, [0, 2], 3] = 0.5  # tied at the line
            s += [hung, Shape(hung.pos[:, ::-1], -hung.nrm, hung.col[:, ::-1], hung.surf[:, ::-1])]
    return {"": total(s)}


def fair_arch(q):
    """The way in: two posts by a field gate and the board between them."""
    s = []
    for x in (-2.3, 2.3):
        s.append(grid(np.stack([np.array([[x + 0.16 * math.cos(a), 0.16 * math.sin(a), z] for a in _turned(8)]) for z in np.linspace(0, 3.6, 9)]),
                      Pick((RED, CREAM), lambda r, c: (r + c // 2) % 2), around=True))
        s.append(_bead(np.array([x, 0, 3.75]), 0.22, GOLD))
    t = np.linspace(-1, 1, 13 if q == 0 else 7)
    o = [(2.5 * v, 2.75 + 0.35 * (1 - v * v)) for v in t] + [(2.5 * v, 3.45 + 0.6 * (1 - v * v)) for v in t[::-1]]
    f = np.array([[[2.5 * v, -0.06, z0 + k * (1 - v * v)] for v in t] for z0, k in ((2.75, 0.35), (3.45, 0.6))])
    s.append(grid(f, TEAL) + grid(f + (0, 0.12, 0), WOOD, flip=True) + grid(np.stack([f[1], f[1] + (0, 0.12, 0)]), GOLD) + grid(np.stack([f[0] + (0, 0.12, 0), f[0]]), GOLD))
    if q < 2:
        s.append(lettering("THE FAIR", 0.46, CREAM, 0.03, 0.2, (0, -0.07, 3.16)))
    return {"": aged(total(s).moved(turn=ry(0.03)), 0.5, 0.8, 71)}


def piece_heap(q):
    """Crates and a spar from the ship, half under the sand; a length of the fair's painted fence."""
    s = []
    rng = np.random.default_rng(5)
    for i, (x, y, w, tilt) in enumerate(((0, 0, 1.1, 0.25), (1.5, 0.5, 0.9, -0.15), (0.7, 1.3, 0.8, 0.5), (-1.6, 0.9, 1.0, -0.4))):
        R = rz(rng.uniform(0, 3)) @ rx(tilt) @ ry(tilt * 0.6)
        c = [box((w * 1.3, w, w), GREY_WOOD.but(k=0.75))]
        if q < 2:
            for ax in ((-1, 0), (1, 0)):
                for zz in (-0.42, 0.42):
                    c.append(box((w * 1.36, w * 0.08, w * 0.13), GREY_WOOD, (0, ax[0] * w * 0.51, zz * w)))
                c.append(box((w * 0.1, w * 0.08, w * 0.9), GREY_WOOD, (ax[0] * w * 0.55, -w * 0.51, 0)))
        if i == 0 and q < 2:
            c.append(lettering("FAIR", 0.3, BLACK, 0.012, 0.18, (0, -w * 0.505, -0.15)))
        s.append(total(c).moved((x, y, w * 0.28), R))
    s.append(tube([(-3.4, 2.1, 0.1), (0.2, 1.9, 0.5), (3.0, 2.4, 0.12)], (0.15, 0.13, 0.08), GREY_WOOD, 7, q))
    for i in range(5):
        s.append(box((0.2, 0.05, 1.2), (RED, CREAM)[i % 2], (2.6 + 0.24 * i, 1.6, 0.22 + 0.02 * i), rx(0.5) @ ry(0.2 + 0.04 * i)))
    # The laughing face off the front of the fun house, set up against the crates to see the road.
    n = sides(26, q)
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    skin, f = CREAM.but((0.62, 0.50, 0.38), wear=0.5), []
    f.append(plate(np.stack([1.15 * np.cos(a), 1.3 * np.sin(a)], 1), 0.09, skin, RED))
    for k in (-1, 1):
        f.append(lathe([(0.02, -0.5), (0.46, -0.3), (0.5, 0.1), (0.3, 0.42), (0.02, 0.5)], TEAL, 12, q).moved((k * 1.12, 0.02, 0.55), None, (1, 0.3, 1.2)))
        f.append(_disc(0.30, 0.36, WHITE, q).moved((k * 0.42, -0.06, 0.38)))
        f.append(_disc(0.13, 0.17, BLUE, q).moved((k * 0.38, -0.085, 0.33)))
        f.append(_disc(0.20, 0.13, RED.but((0.55, 0.16, 0.12)), q).moved((k * 0.72, -0.055, -0.22)))
    f.append(lathe([(0.21 * math.sin(b), -0.21 * math.cos(b)) for b in np.linspace(0.05, math.pi - 0.05, (8, 5, 4)[q])], RED, 14, q, smooth=70).moved((0, -0.14, 0.05)))
    t = np.linspace(-1, 1, (13, 7, 4)[q])
    lip = lambda drop: np.stack([0.78 * t, np.full(len(t), -0.062), -0.34 - drop * (1 - t * t)], 1)
    f.append(grid(np.stack([lip(0.12), lip(0.80)]), RED, flip=True) + grid(np.stack([lip(0.20), lip(0.42)]) - (0, 0.012, 0), WHITE, flip=True))
    s.append(total(f).moved((0.1, -0.72, 1.32), rz(-0.12) @ rx(-0.30) @ ry(0.14)))
    return {"": aged(total(s), 0.25, 0.35, 77)}


def _disc(rx_, rz_, m, q):
    a = np.linspace(0, 2 * math.pi, sides(16, q), endpoint=False)
    return fan(np.stack([rx_ * np.cos(a), 0 * a, rz_ * np.sin(a)], 1), m)


__all__ = [n for n in dir() if not n.startswith("_")]
