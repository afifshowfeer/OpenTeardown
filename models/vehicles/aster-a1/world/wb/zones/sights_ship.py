"""What the gale of 1961 broke: the coaster Marigold in two halves, the lighthouse, and what lies along the tide line
(the story: docs/WORLD_REVAMP.md, phase 4b). Makers as in sights_ruins.py."""

import math

import numpy as np

from .sights_kit import (BLACK, BLUE, BRASS, CREAM, GLASS, GOLD, GREY_WOOD, M, MIRROR, Pick, RED, ROPE, RUST, STEEL, Shape, TAR, TEAL,
                         WHITE, WOOD, aged, along, ball, bar, box, cloth, coat, fan, grid, grow, join, lathe, lettering, limb, noise,
                         plate, ring, rough, rx, ry, rz, sides, total, tube, THICK, bead, turned)

BEAM, DEPTH = 8.6, 5.2
HULL = BLACK.but((0.030, 0.034, 0.040), rough=0.7, wear=0.85)
BOOT = RED.but((0.20, 0.040, 0.028), rough=0.8, wear=0.8)
HOLD = RUST.but((0.030, 0.017, 0.012), rough=1.0)
DECK = GREY_WOOD.but(k=0.8)
HOUSE = WHITE.but((0.56, 0.54, 0.47), wear=0.7)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


class Half:
    """One half of the ship, its broken end at x = 0 and its own end towards +X, standing on its keel."""

    def __init__(self, bow):
        self.bow, self.L = bow, 20.0 if bow else 17.0

    def high(self, u):
        return DEPTH + (1.5 * np.asarray(u) ** 2 + 1.7 * step(0.5, 0.54, u) if self.bow else 0.9 * np.asarray(u) ** 2)

    def half(self, u, v):
        """Half the breadth, u along (0 at the break), v up (0 keel, 1 rail)."""
        u, v = np.asarray(u, float), np.asarray(v, float)
        if self.bow:
            top, low, p = (1 - u ** 3.2) ** 0.85, (1 - u ** 1.7) ** 1.1, 9 - 7.4 * u ** 0.7
        else:
            top, low, p = (1 - u ** 5.0) ** 0.6, (1 - u ** 1.5) ** 1.2, 9 - 6.5 * u ** 0.9
        mix = v ** (0.9 if self.bow else 1.6 + 1.5 * u)
        return BEAM / 2 * (low * (1 - mix) + top * mix) * (1 - (1 - v) ** p) + 0.03

    def x(self, u, v):
        if self.bow:
            return self.L * u + 1.9 * np.asarray(v) * np.asarray(u) ** 5
        return self.L * u * (0.80 + 0.20 * step(0.35, 0.85, v)) ** (np.asarray(u) ** 2)

    def torn(self, v, side):
        """How far the plating is torn back at the break."""
        return 1.3 + 1.5 * np.sin(v * 9.0 + side) + 0.9 * np.sin(v * 23 + 2 * side) + (2.2 * v if self.bow else 1.2 * (1 - v))

    def skin(self, q):
        us = np.r_[np.linspace(0, 0.42, (6, 4, 2)[q]), np.linspace(0.5, 0.56, (3, 2, 2)[q]), np.linspace(0.64, 1.0, (9, 6, 4)[q])]
        vs = np.array([0, 0.03, 0.08, 0.16, 0.28, 0.34, 0.5, 0.66, 0.82, 0.93, 1.0]) if q == 0 else np.array([0, 0.05, 0.16, 0.34, 0.66, 0.93, 1.0]) if q == 1 else np.array([0, 0.12, 0.34, 1.0])
        boot = int(np.searchsorted(vs, 0.335))
        s = []
        for side in (-1, 1):
            P = np.array([[[self.x(u, v) + self.torn(v, side) * max(0, 1 - u / 0.3) ** 1.5, side * self.half(u, v), self.high(u) * v] for u in us] for v in vs])
            n = len(vs)
            m = Pick((BOOT, HULL, CREAM.but(k=0.7, wear=0.8)), lambda r, c: 0 if r < boot else 2 if r == n - 2 and q < 2 else 1)
            s.append(grid(P, m, flip=(side > 0)))
            s.append(grid(P * (1, 0.975, 1) + (0, 0, 0.02), HOLD, flip=(side < 0)))
        return total(s)

    def deck(self, q):
        us = np.linspace(0.06, 0.985, (14, 8, 5)[q])
        drop = 0.95
        P = np.array([[[self.x(u, 0.85), t * self.half(u, 0.85) * 0.98, float(self.high(u)) - drop] for t in (-1, 0, 1)] for u in us])
        return grid(P, DECK, flip=True) + grid(P - (0, 0, 0.1), HOLD)

    def ribs(self, q):
        """Frames standing bare where the plates are gone."""
        s = []
        for k, (x, tall) in enumerate(((1.6, 1.0), (0.4, 0.92), (-0.9, 0.7), (-2.1, 0.45)) if q < 2 else ((0.4, 0.9), (-1.6, 0.6))):
            for side in (-1, 1):
                vs = np.linspace(0.02, tall * (1 if side > 0 else 0.8), (9, 5, 4)[q])
                s.append(tube([(x - 0.6 * v * v, side * float(self.half(0.0, v)) * 0.96, DEPTH * v) for v in vs], 0.11 * THICK[q], RUST, 4, q))
        for y in (-1.2, 0, 1.2):
            s.append(bar((-2.6, y, 0.12), (3, y, 0.12), 0.12, RUST, 4, q))
        return total(s)

    def named(self, text, high, u0, z, side, m):
        t = lettering(text, high, m, 0.0, 0.19)
        x0 = float(self.x(u0, z / float(self.high(u0))))
        p = t.pos.copy()
        xs = x0 + (p[..., 0] if side < 0 else -p[..., 0])
        us = np.clip(xs / self.L, 0, 1)
        vs = (z + p[..., 2]) / self.high(us)
        for _ in range(6):  # the u whose x is this one
            us = np.clip(us - (self.x(us, vs) - xs) / self.L, 0, 1)
        y = side * (self.half(us, vs) + 0.035)
        out = np.stack([xs, y, z + p[..., 2]], -1)
        n = np.zeros_like(out)
        n[..., 1] = side
        return Shape(out, n, t.col, t.surf)


def ship_bow(q):
    """The bow. Forward +X, keel on z = 0 (sights.py beds it in the sand and lists it)."""
    h = Half(True)
    s = [h.skin(q), h.deck(q), h.ribs(q)]
    top = lambda u: float(h.high(u)) - 0.95
    at = lambda u: float(h.x(u, 0.85))
    # The break of the forecastle, its door; the hold, open.
    w = float(h.half(0.53, 0.9))
    s.append(box((0.1, 2 * w, 2.0), HOUSE, (at(0.525), 0, top(0.45) + 0.9)))
    s.append(box((0.05, 0.8, 1.7), RUST, (at(0.525) - 0.07, -1.4, top(0.45) + 0.85)))
    s.append(box((6.2, 4.6, 0.7), STEEL.but(RUST.rgb), (at(0.26), 0, top(0.26) + 0.3)))
    s.append(box((5.8, 4.2, 0.1), HOLD, (at(0.26), 0, top(0.26) + 0.62)))
    if q < 2:
        for i in range(4):
            s.append(box((1.2, 4.4, 0.1), DECK, (at(0.26) - 2 + 1.1 * i + (0.5 if i > 1 else 0), 0.3 * i - 0.4, top(0.26) + 0.7 + 0.04 * i), rz(0.1 * i - 0.1) @ rx(0.04 * i)))
        s.append(box((1.5, 2.2, 0.7), STEEL, (at(0.74), 0, top(0.74) + 0.35)))  # windlass
        s.append(tube([(at(0.74), -1.4, top(0.74) + 0.75), (at(0.74), 1.4, top(0.74) + 0.75)], 0.32, RUST, 9, q))
        for side in (-1, 1):
            s.append(anchor(1).get("").moved((at(0.86), side * (float(h.half(0.86, 0.7)) + 0.12), 3.1), rz(side * -0.35 + (math.pi if side > 0 else 0)), 0.75))
    # Foremast with its crow's nest and a derrick swung out; its stays.
    mast = np.array([at(0.47), 0, top(0.47)])
    s.append(tube([mast, mast + (-0.3, 0, 7), mast + (-0.5, 0, 12.0)], (0.22, 0.18, 0.1), CREAM.but(wear=0.8), 9, q))
    s.append(bar(mast + (0, 0, 1.2), mast + (-8.4, -3.2, 6.4), 0.11 * THICK[q], CREAM.but(wear=0.8), 7, q))
    s.append(lathe([(0.5, 0), (0.62, 0.9), (0.58, 0.9), (0.46, 0.05)], HOUSE, 10, q).moved(mast + (0, 0, 8.4)))
    if q < 2:
        tip = mast + (-0.45, 0, 11.4)
        for b in ((at(0.97), 0, float(h.high(0.97))), (at(0.36), -4.1, DEPTH), (at(0.36), 4.1, DEPTH), tuple(mast + (-8.3, -3.2, 6.35))):
            s.append(bar(tip, b, 0.028 * THICK[q], STEEL, 3, q))
        s.append(bar(mast + (-8.3, -3.2, 6.3), mast + (-8.3, -3.2, 3.4), 0.022 * THICK[q], STEEL, 3, q))
        us = np.linspace(0.6, 0.99, 9 if q == 0 else 5)
        for side in (-1, 1):
            e = np.array([[float(h.x(u, 1)), side * float(h.half(u, 1)), float(h.high(u))] for u in us])
            s.append(tube(e + (0, 0, 0.55), 0.03 * THICK[q], CREAM, 4, q))
            for p in e:
                s.append(bar(p, p + (0, 0, 0.55), 0.03 * THICK[q], CREAM, 4, q))
    for side in (-1, 1):
        s.append(h.named("MARIGOLD", 0.95, 0.74, 4.6, side, CREAM.but(k=1.15, wear=0.5)))
    return {"": aged(total(s), 0.55, 2.2, 101, 0.3)}


def ship_stern(q):
    """The stern: the deckhouse, the bridge, the funnel with its marigold; rudder and screw bare to the weather."""
    h = Half(False)
    s = [h.skin(q), h.deck(q), h.ribs(q)]
    z0 = DEPTH - 0.95
    # Deckhouse and bridge, the windows dark.
    def house(x, l, w, z, t, glass):
        out = [box((l, w, t), HOUSE, (x, 0, z), base=True), box((l + 0.6, w + 0.7, 0.14), CREAM.but(k=0.8, wear=0.8), (x, 0, z + t), base=True)]
        if q < 2:
            n = int(l / 1.25)
            for side in (-1, 1):
                for i in range(n):
                    out.append(box((0.62, 0.04, 0.6), GLASS, (x + (i - (n - 1) / 2) * 1.25, side * (w / 2 + 0.015), z + t * 0.62)))
            m = int(w / (0.95 if glass else 1.4))
            for i in range(m):
                out.append(box((0.04, 0.72, 0.8 if glass else 0.55), GLASS, (x - l / 2 - 0.015, (i - (m - 1) / 2) * 0.95, z + t * 0.62)))
        return total(out)
    s += [house(8.6, 8.8, 6.0, z0, 2.35, False), house(7.2, 4.4, 5.2, z0 + 2.49, 2.2, True)]
    s.append(box((1.6, 8.4, 0.12), DECK, (5.9, 0, z0 + 2.42)))
    if q < 2:
        for side in (-1, 1):  # bridge wings' rails, a lifeboat's empty davits
            s.append(box((1.6, 0.05, 0.9), HOUSE, (5.9, side * 4.2, z0 + 2.95)))
            for x in (9.9, 12.3):
                s.append(tube([(x, side * 3.2, z0 + 2.4), (x, side * 3.2, z0 + 4.2), (x, side * 3.7, z0 + 4.75), (x, side * 4.4, z0 + 4.6)], 0.08 * THICK[q], CREAM, 5, q))
        boat_ = boat(1)[""].moved((11.1, -3.95, z0 + 2.9), rx(0.35), 0.75)
        s.append(boat_)
    # The funnel: cream, a black top, a red band with a marigold.
    f = (11.0, 0, z0 + 2.45)
    s.append(lathe([(1.05, 0), (1.0, 2.2), (1.0, 2.25), (0.98, 3.3), (0.98, 3.35), (0.95, 4.3), (0.8, 4.3), (0.78, 3.0)],
                   Pick((CREAM, RED, BLACK), lambda r, c: 0 if r < 1 else 1 if r < 3 else 2), 18, q).moved(f, ry(0.10)))
    if q < 2:
        for side in (-1, 1):
            for i in range(8):
                a = i / 8 * 2 * math.pi
                s.append(box((0.22, 0.05, 0.22), GOLD, (f[0] + 0.28 + 0.27 * math.sin(a), side * 1.0, f[2] + 2.78 + 0.27 * math.cos(a)), ry(a)))
            s.append(box((0.24, 0.07, 0.24), BLACK.but((0.09, 0.03, 0.01)), (f[0] + 0.28, side * 1.0, f[2] + 2.78)))
    s.append(tube([(7.4, 0, z0 + 4.8), (7.3, 0, z0 + 10.2)], (0.13 * THICK[q], 0.07 * THICK[q]), CREAM, 7, q))
    s.append(bar((7.35, -1.4, z0 + 8.4), (7.35, 1.4, z0 + 8.4), 0.05 * THICK[q], CREAM, 5, q))
    # Rudder and screw.
    s.append(box((1.5, 0.16, 2.6), BOOT, (14.9, 0, 1.6)))
    s.append(bar((15.3, 0, 2.4), (15.3, 0, 4.0), 0.12, STEEL, 6, q))
    for i in range(4):
        blade = plate([(-0.12, 0.1), (0.12, 0.1), (0.42, 0.8), (0.2, 1.15), (-0.25, 1.1), (-0.35, 0.6)], 0.06, BRASS.but(rough=0.6))
        s.append(blade.moved(turn=rz(0.5)).moved((13.9, 0, 1.45), rx(i * math.pi / 2 + 0.3) @ rz(math.pi / 2)))
    s.append(bead(np.array([13.95, 0, 1.45]), 0.26, BRASS))
    if q < 2:
        us = np.linspace(0.82, 0.99, 6)
        for side in (-1, 1):
            e = np.array([[float(h.x(u, 1)), side * float(h.half(u, 1)), float(h.high(u))] for u in us])
            s.append(tube(e + (0, 0, 0.6), 0.03 * THICK[q], CREAM, 4, q))
            for p in e:
                s.append(bar(p, p + (0, 0, 0.6), 0.03 * THICK[q], CREAM, 4, q))
    for side in (-1, 1):
        s.append(h.named("MARIGOLD", 0.62, 0.80, 4.75, side, CREAM.but(k=1.15, wear=0.5)))
    return {"": aged(total(s), 0.5, 2.0, 103, 0.3)}


# ---------------------------------------------------------------- the lighthouse

LIGHT_LENS = (12.35, 0.0, 2.55)  # where the lens turns, in the fallen tower's axes


def _drum(r0, r1, z0, z1, jag0, jag1, q, seed, bands):
    """A length of tower, broken at either end, with its wall's thickness and its dark inside."""
    n = (34, 18, 9)[q]
    k = np.arange(n)
    rng = np.random.default_rng(seed)
    A = np.repeat(np.arange(n + 1) / n * 2 * math.pi, 2)[1:-1]  # each stone's two ends: the break goes up and down in courses

    def broken(high, turn):
        a = (k + 0.5) / n * 2 * math.pi
        h = high * np.clip(0.48 + 0.46 * np.sin(a + turn) + 0.11 * np.sin(3 * a + turn * 2) + rng.uniform(-0.07, 0.07, n), 0, 1)
        return np.repeat(np.round(h / 0.42) * 0.42, 2)
    cut0, cut1 = z0 + broken(jag0, seed * 2), z1 - broken(jag1, seed * 3)
    edges = [z0 + (z1 - z0) * k / bands for k in range(bands + 1)]
    zs = np.array([np.clip(e, cut0, cut1) for e in edges])
    zs[0], zs[-1] = cut0, cut1
    R = lambda z: r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    P = np.stack([R(zs) * np.cos(A), R(zs) * np.sin(A), zs], -1)
    inner = np.stack([(R(zs) - 0.42) * np.cos(A), (R(zs) - 0.42) * np.sin(A), zs], -1)
    stone = M((0.23, 0.215, 0.19), 0.95, rock=0.3)
    return total([grid(P, Pick((WHITE, RED), lambda r, c: (r + seed) % 2), around=True, smooth=35), grid(inner, stone.but(k=0.35), around=True, flip=True),
                  grid(np.stack([P[-1], inner[-1]]), stone, around=True), grid(np.stack([inner[0], P[0]]), stone, around=True)])


def lighthouse_stump(q):
    """What stands of it, on the footing its builders carried down to the rock."""
    s = [_drum(3.6, 3.1, 0.0, 9.6, 0, 4.2, q, 2, 4)]
    s.append(lathe([(4.6, -6.5), (4.1, -0.15), (4.0, 0.12), (3.5, 0.14)], M((0.23, 0.215, 0.19), 0.95, rock=0.8), 34, q, smooth=30))
    if q < 2:  # the stair that goes up to nothing
        for i in range(26 if q == 0 else 14):
            a = i * (0.36 if q == 0 else 0.67) + 2.0
            r = 2.0
            s.append(box((1.5, 0.42, 0.12), GREY_WOOD.but((0.2, 0.19, 0.17)), (r * math.cos(a), r * math.sin(a), 0.3 + i * (0.22 if q == 0 else 0.41)), rz(a)))
        s.append(box((1.2, 0.5, 2.1), BLUE, (0, -3.42, 1.0)))
        s.append(box((1.6, 0.4, 0.25), WHITE, (0, -3.45, 2.2)))
        rng = np.random.default_rng(3)
        for i in range(16 if q == 0 else 8):
            a, r = rng.uniform(0, 6.28), rng.uniform(3.8, 4.8)
            s.append(box(rng.uniform(0.35, 1.0, 3), (WHITE, RED, M((0.23, 0.215, 0.19), 0.95))[i % 3], (r * math.cos(a), r * math.sin(a), 0.15),
                         rz(rng.uniform(0, 3)) @ rx(rng.uniform(-0.6, 0.6)) @ ry(rng.uniform(-0.6, 0.6))))
    return {"": aged(total(s).moved(scale=1.25), 0.6, 1.6, 111, 0.2)}


KEEPERS_HINGE = (-0.62, -0.02, 0.32)


def keepers_door(q):
    """The front door of the keeper's cottage, which the cliff took with the rest. The frame stood. Nobody has the heart to shut it."""
    stone = WHITE.but((0.50, 0.48, 0.42), rock=0.5, wear=0.5)
    s = [box((0.42, 0.55, 2.75), stone, (x, 0, 1.2)) for x in (-0.88, 0.88)]
    s.append(box((2.5, 0.62, 0.36), stone, (0, 0, 2.72)))
    s.append(box((2.4, 1.1, 0.30), M((0.23, 0.215, 0.19), 0.95, rock=0.6), (0, -0.2, 0.14)))
    if q < 2:
        rng = np.random.default_rng(8)
        for i in range(14 if q == 0 else 8):  # what is left of the wall either side
            k = (-1) ** i
            s.append(box((rng.uniform(0.4, 0.8), 0.5, rng.uniform(0.25, 0.4)), stone, (k * (1.35 + 0.13 * i), rng.uniform(-0.08, 0.08), 0.15 + 0.32 * ((14 - i) // 5) * rng.uniform(0.5, 1)), ry(rng.uniform(-0.07, 0.07))))
        s.append(lettering("KEEPER", 0.17, BLACK, at=(0, -0.325, 2.65)))
    d = [box((1.24, 0.09, 2.2), RED, (0.62, 0, 1.12))]
    if q < 2:
        for x in (0.33, 0.91):
            for z, h in ((0.55, 0.7), (1.55, 0.85)):
                d.append(box((0.42, 0.13, h), RED.but(k=0.75), (x, 0, z)))
        d.append(bead(np.array([1.10, -0.10, 1.08]), 0.055, BRASS))
        d.append(bead(np.array([1.10, 0.10, 1.08]), 0.055, BRASS))
    return {"": aged(total(s), 0.5, 0.5, 77), "leaf": aged(total(d), 0.1, 0.2, 78)}


def lighthouse_top(q):
    """The upper half, lying where it fell: along +X, the lantern at the far end, its lens still turning."""
    lie = ry(math.pi / 2)
    up = (0, 0, 2.55)
    s = [_drum(2.95, 2.25, 0.0, 10.2, 2.6, 0, q, 5, 4).moved(up, lie)]
    gal = lathe([(2.2, 10.0), (3.0, 10.35), (3.05, 10.6), (1.9, 10.62)], BLACK, 22, q, smooth=30)
    s.append(gal.moved(up, lie))
    lantern = []
    n = 10
    for a in turned(n):
        p = np.array([1.65 * math.cos(a), 1.65 * math.sin(a), 0])
        lantern.append(bar(p + (0, 0, 10.6), p + (0, 0, 13.3), 0.07 * THICK[q], BLACK, 5, q))
        if q < 2:
            r = p / 1.65 * 2.95
            lantern.append(bar(r + (0, 0, 10.5), r + (0, 0, 11.5), 0.04 * THICK[q], BLACK, 4, q))
    for z in (10.7, 11.95, 13.25):
        lantern.append(ring(1.65, 0.08 * THICK[q], BLACK, 20, 5, q).moved((0, 0, z)))
    if q < 2:
        lantern.append(ring(2.95, 0.04 * THICK[q], BLACK, 22, 4, q).moved((0, 0, 11.5)))
    lantern.append(lathe([(1.85, 13.3), (1.75, 13.5), (1.2, 14.2), (0.35, 14.75), (0.3, 14.95), (0.35, 15.2), (0.04, 15.4)], RED.but(wear=0.7), 18, q))
    lantern.append(lathe([(0.05, 13.3), (1.85, 13.28)], HOLD, 14, q))
    s.append(total(lantern).moved(up, lie))
    if q < 2:
        for x, a in ((3.4, 0.5), (6.8, 2.2)):  # its windows
            d = np.array([0, math.cos(a), math.sin(a)])
            s.append(box((0.75, 0.6, 0.2), GLASS, np.array([x, 0, 2.55]) + d * (2.95 - 0.07 * x + -0.04), along(d, (1, 0, 0))))
    n = (9, 6, 5)[q]
    prof = [(0.25, -1.0)] + [(0.95 - 0.35 * abs(z) ** 2 + (0.07 if i % 2 else 0), z) for i, z in enumerate(np.linspace(-0.95, 0.95, n))] + [(0.25, 1.0)]
    lens = lathe(prof, Pick((MIRROR.but((0.75, 0.88, 0.84), rough=0.06), BRASS), lambda r, c: 1 if c % 3 == 0 and q < 2 else 0), 12, q, smooth=5)
    return {"": aged(total(s), 0.6, 1.3, 113, 0.2), "lens": lens}


# ---------------------------------------------------------------- along the tide line

def anchor(q):
    """Hanging from its ring at z = 0.2; the flukes at the bottom, facing -Y."""
    k = THICK[q]
    s = [bar((0, 0, 0), (0, 0, -1.9), 0.09 * k, RUST, 6, q), bar((0, -0.75, -0.25), (0, 0.75, -0.25), 0.06 * k, RUST, 5, q),
         ring(0.18, 0.04 * k, RUST, 10, 4, q).moved((0, 0, 0.16), rx(math.pi / 2))]
    t = np.linspace(-1, 1, 9 if q == 0 else 5)
    s.append(tube([(0.95 * math.sin(v * 1.15), 0, -1.0 - 0.95 * math.cos(v * 1.15)) for v in t], 0.085 * k, RUST, 6, q))
    for e in (-1, 1):
        s.append(box((0.36, 0.42, 0.07), RUST, (e * 0.84, 0, -1.36), ry(e * 0.5)))
    return {"": total(s)}


def big_anchor(q):
    """Marigold's spare, stood against a stone."""
    stone = grow(lambda p: ball(p, (0, 0.5, 0.2), (0.9, 0.55, 0.7)) + 0.12 * rough(p, 0.7, 4), (-1.3, -0.4, -0.3), (1.3, 1.4, 1.2), (0.12, 0.24, 0.4)[q], M((0.2, 0.195, 0.18), 0.95, rock=0.9))
    a = anchor(q)[""].moved((0, -0.75, 1.95 * 1.25), rx(-0.42), 1.3)
    return {"": aged(stone + a, 0.8, 0.5, 121)}


def boat(q):
    """A clinker dinghy, 4.6 m, on its keel at z = 0; forward +X."""
    n = (11, 7, 4)[q]
    u = np.linspace(0, 1, n)
    b = 0.86 * (1 - (2 * u - 0.75).clip(0, 2) ** 2.2 / 1.25 ** 2.2) * (0.78 + 0.22 * np.sin(np.clip(u * 2.2, 0, 1.57)))
    z = 0.72 + 0.28 * (2 * u - 0.8) ** 2
    x = (u - 0.5) * 4.6
    rows = ((1.0, 1.0), (0.93, 0.7), (0.78, 0.42), (0.5, 0.17), (0.0, 0.0)) if q < 2 else ((1.0, 1.0), (0.8, 0.4), (0.0, 0.0))
    s = []
    for side in (-1, 1):
        P = np.array([np.stack([x + (0.12 * (f - 1) * (u > 0.9)), side * (b * w + 0.015), z * f], 1) for w, f in rows])
        s.append(grid(P, Pick((RED, CREAM, TEAL), lambda r, c: 0 if r == 0 else 1 if r < 3 else 2), flip=(side < 0)) + grid(P * (1, 0.95, 1) + (0, 0, 0.02), WOOD, flip=(side > 0)))
    e = np.array([np.stack([np.full(2, x[0]), np.array([-1, 1]) * b[0], np.full(2, z[0])], 1), np.stack([np.full(2, x[0]), np.array([-0.35, 0.35]) * b[0], np.full(2, 0.05)], 1)])
    s.append(grid(e, TEAL, flip=True) + grid(e, WOOD))
    s.append(tube(np.stack([x, 0 * x, -0.04 + 0 * x], 1), 0.05, WOOD, 4, q))
    for i in (-0.9, 0.5):
        s.append(box((0.26, 1.12 if i > 0 else 1.2, 0.05), WOOD, (i, 0, 0.5)))
    return {"": total(s)}


def boat_shed(q):
    """Half a ship's boat turned over on a stone wall: somebody keeps tools in it."""
    b = boat(q)[""].moved((0, 0, 2.05), rx(math.pi), (1.15, 1.25, 1.2))
    s = [b]
    rng = np.random.default_rng(8)
    stone = M((0.2, 0.19, 0.17), 0.95, rock=0.5)
    for side in (-1, 1):
        for r in range(2 if q == 2 else 3):
            for i in range(4 if q == 2 else 9):
                w = 4.4 / (4 if q == 2 else 9)
                h = 1.0 / (2 if q == 2 else 3)
                s.append(box((w * rng.uniform(0.9, 1.08), 0.4 * rng.uniform(0.85, 1.15), h * 1.04), stone.but(k=rng.uniform(0.75, 1.2)), (-2.0 + (i + 0.5 * (r % 2)) * w, side * 0.85, h * (r + 0.5)), rz(rng.uniform(-0.08, 0.08))))
    s.append(box((0.08, 1.5, 1.5), TEAL, (-2.15, 0, 0.75)))
    s.append(box((0.1, 0.07, 1.4), BLACK, (-2.2, 0.0, 0.75)))
    return {"": aged(total(s), 0.6, 0.6, 123)}


def _barrel(q, m):
    b = lathe([(0.01, -0.55), (0.29, -0.55), (0.37, -0.2), (0.38, 0.0), (0.37, 0.2), (0.29, 0.55), (0.01, 0.55)], m, 13, q)
    return b + total([lathe([(r, z - 0.035), (r, z + 0.035)], RUST, 13, q) for r, z in ((0.335, -0.42), (0.39, -0.14), (0.39, 0.14), (0.335, 0.42))] if q < 2 else [])


def cargo(q):
    """What the Marigold was carrying: crates and barrels, half under the sand, and a length of her rail."""
    s = []
    rng = np.random.default_rng(5)
    for x, y, w, tilt in ((0, 0, 1.15, 0.25), (1.6, 0.5, 0.95, -0.15), (0.7, 1.4, 0.85, 0.5), (-1.7, 0.9, 1.05, -0.4), (0.15, 0.2, 0.8, 0.1)):
        c = [box((w * 1.3, w, w), GREY_WOOD.but(k=0.75))]
        if q < 2:
            for side in (-1, 1):
                c += [box((w * 1.36, w * 0.08, w * 0.13), GREY_WOOD, (0, side * w * 0.51, z * w)) for z in (-0.42, 0.42)]
                c.append(box((w * 0.1, w * 0.08, w * 0.9), GREY_WOOD, (side * w * 0.55, -w * 0.51, 0)))
        s.append(total(c).moved((x, y, w * 0.28 + (0.95 if w == 0.8 else 0)), rz(rng.uniform(0, 3)) @ rx(tilt) @ ry(tilt * 0.6)))
    for x, y, z, a, t in ((-2.6, -0.2, 0.28, 0.4, 1.45), (2.9, -0.3, 0.45, 0.0, 0.12), (3.2, 0.9, 0.25, 1.9, 1.5)):
        s.append(_barrel(q, WOOD.but(k=rng.uniform(0.8, 1.1))).moved((x, y, z), rz(a) @ rx(t)))
    s.append(tube([(-3.4, 2.1, 0.1), (0.2, 1.9, 0.5), (3.0, 2.4, 0.12)], (0.15, 0.13, 0.08), GREY_WOOD, 7, q))
    return {"": aged(total(s), 0.3, 0.35, 77)}


def boat_ribs(q):
    """A fishing boat older than anyone remembers, down to her ribs: 8 m, the bow to +X."""
    m = M((0.175, 0.155, 0.125), 0.95, wear=0.3)
    s = [tube([(-3.9, 0, 0.12), (0, 0, 0.0), (2.9, 0, 0.12), (3.5, 0, 0.36), (3.9, 0, 0.78), (4.18, 0, 1.32), (4.35, 0, 1.95)], (0.13, 0.14, 0.14, 0.14, 0.13, 0.12, 0.09), m, 6, q),
         bar((-3.9, 0, 0.0), (-4.15, 0, 1.55), 0.12, m, 6, q)]
    n = 11 if q < 2 else 6
    for i in range(n):
        x = -3.3 + 6.4 * i / (n - 1)
        wide = 1.35 * (1 - (abs(x + 0.4) / 4.9) ** 2.2)
        for side in (-1, 1):
            if (i * 7 + side) % 9 == 0:
                continue
            high = (1.35 + 0.1 * abs(x)) * (0.55 if (i * 5 + 3 * side) % 7 == 1 else 1.0)
            v = np.linspace(0, 1, (6, 4, 3)[q])
            s.append(tube(np.stack([x + 0 * v, side * wide * np.sin(v * 1.45), high * v ** 1.7 + 0.08], 1), np.linspace(0.085, 0.05, len(v)) * THICK[q], m.but(k=0.85 + 0.03 * (i % 5)), 5, q))
    for side, z, x0, x1 in ((1, 0.55, -3.2, 1.6), (1, 0.8, -3.0, 0.2), (-1, 0.5, -1.8, 3.0)):  # planks still on
        u = np.linspace(x0, x1, (9, 6, 4)[q])
        w = 1.35 * (1 - (np.abs(u + 0.4) / 4.9) ** 2.2) * math.sin(1.45 * ((z - 0.08) / 1.4) ** (1 / 1.7)) + 0.07
        s.append(grid(np.array([np.stack([u, side * w, np.full(len(u), z - 0.11)], 1), np.stack([u, side * (w + 0.03), np.full(len(u), z + 0.11)], 1)]), m.but(k=1.15), flip=side > 0)
                 + grid(np.array([np.stack([u, side * w, np.full(len(u), z - 0.11)], 1), np.stack([u, side * (w + 0.03), np.full(len(u), z + 0.11)], 1)]), m, flip=side < 0))
    return {"": aged(total(s), 0.35, 0.4, 124)}


def whale(q):
    """Bones on the sand, older than the ship: 21 m, the jaw towards +X."""
    bone = M((0.56, 0.53, 0.45), 0.85, wear=0.05)
    s = []
    n = 13 if q < 2 else 7
    for i in range(n):  # ribs, the near ones fallen
        t = i / (n - 1)
        x = -3.4 + 6.4 * t
        big = math.sin(math.pi * (0.18 + 0.72 * t)) ** 0.8
        for side in (-1, 1):
            if (i, side) in ((3, -1), (4, -1), (9, 1)) and q < 2:
                continue
            a = np.linspace(0.12, 1.0 - 0.12 * ((i * 5) % 3), (8, 5, 4)[q])
            pts = [(x - 0.9 * v * v * big, side * (0.15 + 1.75 * big * math.sin(v * 2.35) ** 0.9), 3.1 * big * (1 - v) ** 0.75 * 1.02 + 0.35 * math.sin(v * 3)) for v in a]
            s.append(tube(pts, np.linspace(0.12, 0.07, len(a)) * THICK[q], bone, 6, q))
    m = 22 if q == 0 else 12 if q == 1 else 6
    for i in range(m):  # the spine, sinking into the sand towards the tail
        t = i / (m - 1)
        x, z = 3.2 - 11.5 * t, 2.9 * max(0.0, 1 - (t / 0.8) ** 1.6) + 0.12
        r = 0.34 * (1 - 0.55 * t)
        s.append(tube([(x - 0.17, 0, z), (x + 0.17, 0, z)], r, bone, 7, q))
        if q < 2:
            s.append(box((0.1, 0.12, 0.75 * (1 - 0.5 * t)), bone, (x, 0, z + r + 0.2), ry(-0.35)))
            s.append(box((0.12, 1.3 * (1 - 0.7 * t), 0.1), bone, (x, 0, z)))
    skull = lambda p: join(join(ball(p, (4.1, 0, 1.0), (0.95, 1.1, 0.8)), limb(p, (4.6, 0, 1.15), (8.2, 0, 0.35), 0.55, 0.16), 0.5),
                           ball(np.c_[p[:, 0], np.abs(p[:, 1]), p[:, 2]], (4.0, 1.05, 0.75), (0.5, 0.35, 0.4)), 0.25) + 0.05 * noise(p, 0.5, 2)
    s.append(grow(skull, (2.9, -1.7, -0.1), (8.8, 1.7, 2.1), (0.16, 0.3, 0.5)[q], bone))
    t = np.linspace(0, 1, (12, 7, 4)[q])
    for side in (-1, 1):
        s.append(tube([(3.9 + 5.2 * v, side * (1.5 + 0.75 * math.sin(v * math.pi) - 1.25 * v), 0.25 + 0.15 * math.sin(v * 3)) for v in t], (0.2 + 0.1 * np.sin(t * 2.5)) * THICK[q], bone, 7, q))
    return {"": aged(total(s).moved(scale=1.35), 0.35, 0.4, 127, 0.15)}


__all__ = [n for n in dir() if not n.startswith("_")]
