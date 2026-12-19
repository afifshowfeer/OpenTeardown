"""The living and the old: the carousel's horses, sheep, birds, rock the sea has worked, and what the islanders tend
(the story: docs/WORLD_REVAMP.md, phase 4b). Makers as in sights_fair.py."""

import math

import numpy as np

from .sights_kit import (BLACK, BLUE, BRASS, CLOTH, CREAM, GLASS, GOLD, GREY_WOOD, M, MIRROR, Pick, RED, ROCK, ROPE, RUST, STEEL, STRAW,
                         Shape, TEAL, WHITE, WOOD, aged, along, ball, bar, box, cloth, coat, cut, fan, grid, grow, join, lathe, limb, noise,
                         plate, ring, rough, rx, ry, rz, sides, total, tube)
from .sights_fair import THICK, _bead, _turned

step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
TURF = np.array([0.075, 0.095, 0.028])


# ---------------------------------------------------------------- the horses

COATS = {"grey": (0.52, 0.50, 0.46), "bay": (0.21, 0.075, 0.03), "black": (0.032, 0.030, 0.034), "cream": (0.60, 0.47, 0.28), "dapple": (0.33, 0.33, 0.34)}
TACK = {"red": RED, "blue": BLUE, "teal": TEAL, "gold": GOLD}


def horse(q, coat_="grey", tack="red", pose=0):
    """A carousel horse in full flight, its belly 1 m over z = 0; forward +X. pose 1 rears, pose 2 stands and grazes."""
    body_, trim = M(COATS[coat_], 0.42, wear=0.22), TACK[tack]
    mane_ = M((0.55, 0.50, 0.40) if coat_ in ("bay", "black") else (0.10, 0.085, 0.07), 0.6, wear=0.1)
    # Legs: hip or shoulder, knee, fetlock, hoof; each side its own step.
    if pose == 2:
        fore = [((0.50, 1.0), (0.54, 0.62), (0.52, 0.18), (0.58, 0.04)), ((0.50, 1.0), (0.66, 0.64), (0.62, 0.18), (0.68, 0.04))]
        hind = [((-0.58, 1.05), (-0.50, 0.68), (-0.68, 0.24), (-0.60, 0.04)), ((-0.58, 1.05), (-0.62, 0.66), (-0.84, 0.24), (-0.76, 0.04))]
        poll, nose, neck = (1.28, 0.88), (1.36, 0.34), (0.98, 1.16)
    else:
        fore = [((0.50, 0.98), (0.96, 1.02), (1.02, 0.62), (0.88, 0.50)), ((0.50, 0.98), (0.90, 0.78), (0.72, 0.46), (0.56, 0.46))]
        hind = [((-0.58, 1.05), (-0.70, 0.66), (-1.08, 0.50), (-1.24, 0.36)), ((-0.58, 1.05), (-0.46, 0.64), (-0.82, 0.38), (-0.94, 0.22))]
        poll, nose, neck = (1.12, 1.98), (1.42, 1.60), (0.86, 1.62)

    P3 = lambda p, y: (p[0], y, p[1])

    def field(p):
        d = limb(p, (-0.48, 0, 1.16), (0.42, 0, 1.14), 0.275, 0.28)
        d = join(d, ball(p, (-0.60, 0, 1.18), (0.33, 0.285, 0.30)), 0.12)
        d = join(d, ball(p, (0.50, 0, 1.12), (0.28, 0.25, 0.31)), 0.12)
        d = join(d, limb(p, (0.52, 0, 1.24), P3(neck, 0), 0.235, 0.165), 0.14)
        d = join(d, limb(p, P3(neck, 0), P3(poll, 0), 0.165, 0.105), 0.08)
        d = join(d, limb(p, P3(poll, 0), P3(nose, 0), 0.118, 0.068), 0.06)
        jaw = np.array(poll) * 0.72 + np.array(nose) * 0.28
        d = join(d, ball(p, (jaw[0] - 0.03, 0, jaw[1] - 0.06), (0.12, 0.075, 0.12)), 0.05)
        for e in (-1, 1):
            d = join(d, limb(p, (poll[0] - 0.01, e * 0.055, poll[1] + 0.06), (poll[0] + 0.02, e * 0.075, poll[1] + 0.2), 0.035, 0.008), 0.025)
        for legs, top in ((fore, 0.115), (hind, 0.16)):
            for e, (a, b, c, f) in zip((-1, 1), legs):
                y = e * 0.155
                d = join(d, limb(p, P3(a, y * 0.9), P3(b, y), top, 0.066), 0.07)
                d = join(d, limb(p, P3(b, y), P3(c, y), 0.062, 0.043), 0.03)
                d = join(d, limb(p, P3(c, y), P3(f, y), 0.044, 0.062), 0.025)
        # Tail and mane, carved in locks.
        tl = (-0.88, 1.30), ((-1.28, 1.34), (-1.55, 1.02)) if pose != 2 else ((-0.98, 1.0), (-0.96, 0.5))
        w = 0.016 * np.sin(p[:, 2] * 34 + p[:, 0] * 22)
        d = join(d, limb(p, P3(tl[0], 0), P3(tl[1][0], 0), 0.06, 0.115) + w, 0.05)
        d = join(d, limb(p, P3(tl[1][0], 0), P3(tl[1][1], 0), 0.115, 0.03) + w, 0.05)
        m0, m1 = (0.50, 1.50) if pose != 2 else (0.55, 1.42), (poll[0] - 0.06, poll[1] + 0.07)
        mid = (neck[0] - 0.15, neck[1] + 0.04) if pose != 2 else (neck[0], neck[1] + 0.17)
        d = join(d, np.minimum(limb(p, P3(m0, -0.05), P3(mid, -0.07), 0.055, 0.075), limb(p, P3(mid, -0.07), P3(m1, -0.02), 0.075, 0.05)) + 1.3 * w, 0.03)
        # The saddle, cut proud of the back.
        d = join(d, np.maximum(ball(p, (-0.04, 0, 1.2), (0.30, 0.325, 0.30)), 1.12 - p[:, 2] - 0.0), 0.015)
        return d

    def paint(p, n):
        x, y, z = p.T
        saddle = (np.abs(x + 0.04) < 0.27) & (z > 1.13)
        seat = (np.abs(x + 0.04) < 0.19) & (z > 1.36)
        cloth_ = (np.abs(x + 0.06) < 0.34) & (z > 1.0) & (z < 1.36) & ~saddle
        girth = (np.abs(x - 0.10) < 0.05) & (z < 1.15) & (z > 0.75)
        breast = (np.abs((z - 1.12) - 0.32 * (x - 0.5)) < 0.045) & (x > 0.2) & (z < 1.5)
        crup = (np.abs((z - 1.24) + 0.20 * (x + 0.5)) < 0.04) & (x < -0.22) & (x > -0.95) & (np.abs(y) > 0.05)
        d = np.array(nose) - np.array(poll)
        along_ = ((x - poll[0]) * d[0] + (z - poll[1]) * d[1]) / (d @ d)
        bridle = ((np.abs(along_ - 0.30) < 0.06) | (np.abs(along_ - 0.74) < 0.055)) & (np.hypot(x - poll[0], z - poll[1]) < 0.62) & (x > neck[0] + 0.05)
        eye = (np.hypot(along_ - 0.36, 0) < 0.06) & (np.abs(y) > 0.085) & (x > neck[0] + 0.1) & (np.abs((x - poll[0]) * d[1] - (z - poll[1]) * d[0]) < 0.018)
        mz = limb(p, P3((0.50, 1.50) if pose != 2 else (0.55, 1.42), -0.05), P3((poll[0] - 0.06, poll[1] + 0.07), -0.02), 0.03) < 0.085 if pose == 2 else \
            np.minimum(limb(p, (0.50, -0.05, 1.50), (neck[0] - 0.15, -0.07, neck[1] + 0.04), 0.055, 0.075), limb(p, (neck[0] - 0.15, -0.07, neck[1] + 0.04), (poll[0] - 0.06, -0.02, poll[1] + 0.07), 0.075, 0.05)) < 0.03
        tail = x < -0.93 if pose != 2 else (x < -0.9) & (z > 0.35)
        tail &= z > (0.9 if pose != 2 else 0.35)
        hoof = np.zeros(len(p), bool)
        for legs in (fore, hind):
            for e, (_, _, c, f) in zip((-1, 1), legs):
                hoof |= np.linalg.norm(p - np.array([f[0], e * 0.155, f[1]]), axis=1) < 0.085
        dap = np.clip(noise(p, 0.13, 5) * 2.2, 0, 0.5) * (coat_ == "dapple")
        return coat(p, body_, (WHITE, dap), (mane_, (mz | tail) * 1.0), (trim, (cloth_ | girth | breast | crup | bridle) * 1.0), (GOLD, saddle * 1.0),
                    (WOOD.but((0.16, 0.05, 0.02), rough=0.4), seat * 1.0), (BLACK, (hoof | eye) * 1.0))

    if pose == 2:
        lo, hi = (-1.2, -0.42, -0.06), (1.6, 0.42, 1.65)
    else:
        lo, hi = (-1.72, -0.42, 0.1), (1.56, 0.42, 2.28)
    s = grow(field, lo, hi, (0.036, 0.075, 0.14)[q], paint)
    if pose == 1:
        s = s.moved((-0.2, 0, 0.35), ry(-0.75))
    return {"": s}


def fair_horse(q, coat_="grey", tack="red"):
    """Set up on its own brass pole, which goes down into the heather; it rises and falls on it."""
    h = horse(q, coat_, tack)[""].moved((0, 0, -0.1), None, 1.3)
    n = (19, 9, 2)[q]
    z = np.linspace(1.75, 3.7, n)
    top = tube(np.stack([0.018 * np.cos(z * 9), 0.018 * np.sin(z * 9), z], 1), 0.034 * THICK[q], BRASS, 6, q) + _bead(np.array([0, 0, 3.75]), 0.085, GOLD)
    z = np.linspace(-1.0, 1.1, n)
    low = tube(np.stack([0.018 * np.cos(z * 9), 0.018 * np.sin(z * 9), z], 1), 0.034 * THICK[q], BRASS, 6, q)
    return {"": h + top + low}


# ---------------------------------------------------------------- beasts and birds

def sheep(q, pose=0, dark=False):
    """0 grazes, 1 looks up, 2 lies down. Forward +X."""
    fleece = M((0.50, 0.46, 0.37), 0.98, wear=0.0) if not dark else M((0.075, 0.06, 0.05), 0.98, wear=0.0)
    face = M((0.045, 0.038, 0.034), 0.9, wear=0.0)
    down = 0.36 if pose == 2 else 0.0
    head = ((0.62, 0.80), (0.80, 0.36)) if pose == 0 else ((0.62, 1.02 - down), (0.86, 0.96 - down))

    def field(p):
        b = ball(p, (0, 0, 0.72 - down), (0.58, 0.32, 0.31))
        b = join(b, ball(p, (0.36, 0, 0.78 - down), (0.28, 0.25, 0.26)), 0.1)
        b = join(b, limb(p, (0.45, 0, 0.82 - down), (head[0][0] - 0.04, 0, head[0][1] - 0.02), 0.17, 0.125), 0.08)
        b = b + 0.022 * noise(p, 0.085, 3)
        b = join(b, limb(p, (-0.56, 0, 0.82 - down), (-0.64, 0, 0.56 - down * 0.6), 0.07, 0.05), 0.04)
        h = limb(p, (head[0][0], 0, head[0][1]), (head[1][0], 0, head[1][1]), 0.098, 0.055)
        for e in (-1, 1):
            h = np.minimum(h, limb(p, (head[0][0] - 0.02, e * 0.08, head[0][1] + 0.05), (head[0][0] - 0.05, e * 0.2, head[0][1] + 0.02), 0.032, 0.018))
            if pose == 2:
                h = np.minimum(h, limb(p, (0.3, e * 0.16, 0.1), (0.62, e * 0.15, 0.06), 0.05, 0.04))
            else:
                for x in (-0.34, 0.33):
                    h = np.minimum(h, limb(p, (x, e * 0.15, 0.55), (x + 0.02 * e, e * 0.15, 0.0), 0.055, 0.036))
        return join(b, h, 0.02)

    def paint(p, n):
        d = np.minimum(limb(p, (head[0][0] + 0.03, 0, head[0][1] - 0.02), (head[1][0], 0, head[1][1]), 0.12, 0.07), (p[:, 2] - 0.42) if pose != 2 else (p[:, 2] - 0.13))
        ear = (np.abs(p[:, 1]) > 0.1) & (p[:, 0] > head[0][0] - 0.12) & (p[:, 2] > head[0][1] - 0.08)
        return coat(p, fleece, (fleece.but(k=0.55), np.clip(0.5 - noise(p, 0.085, 3), 0, 1) * 0.6), (face, ((d < 0.01) | ear) * 1.0))
    return {"": grow(field, (-0.75, -0.42, -0.04), (1.0, 0.42, 1.2), (0.05, 0.09, 0.16)[q], paint)}


def gull(q):
    """On the wing, at the origin, flying towards +X; the span 1.5 m (drawn half as big again, to be seen)."""
    w, g, k = WHITE.but(wear=0.0), M((0.30, 0.32, 0.34), 0.8, wear=0.0), BLACK.but(wear=0.0)
    s = [lathe([(0.01, -0.42), (0.05, -0.36), (0.1, -0.1), (0.11, 0.1), (0.075, 0.26), (0.07, 0.34), (0.02, 0.42)], w, 7, q).moved(turn=ry(math.pi / 2)),
         lathe([(0.025, 0.4), (0.002, 0.52)], GOLD, 4, q).moved(turn=ry(math.pi / 2))]
    tail = np.array([[(-0.36, -0.05, 0.0), (-0.36, 0.05, 0.0)], [(-0.6, -0.13, 0.02), (-0.6, 0.13, 0.02)]])
    s.append(cloth(tail, w))
    # Wings: how hard each place beats grows outwards.
    u = np.array([0.0, 0.42, 0.8, 1.0])
    y, lead, trail, z = np.array([0.06, 0.42, 0.78, 1.0]), np.array([0.15, 0.24, 0.10, -0.12]), np.array([-0.17, -0.1, -0.12, -0.2]), np.array([0.04, 0.17, 0.15, 0.09])
    for e in (-1, 1):
        for i in range(3):
            P = np.array([[(lead[j], e * y[j], z[j]), (trail[j], e * y[j], z[j])] for j in (i, i + 1)])
            part = cloth(P, g if i < 2 else k, w if i < 2 else k)
            part.surf[..., 3] = 0.5 - 0.5 * np.clip(np.abs(part.pos[..., 1]) - 0.06, 0, 1)
            s.append(part)
    return {"": total(s).moved(scale=1.5)}


# ---------------------------------------------------------------- rock

def _strata(p, seed):
    """Beds of hard and soft rock, dipping a little, and blocks broken out of them."""
    z = p[:, 2] + 0.10 * p[:, 0] + 0.5 * noise(p, 14, seed)
    beds = noise(np.c_[z * 0 + 3.3, z * 0 + seed, z], 1.7, seed) * 0.75 + noise(np.c_[z * 0 + 9.1, z * 0 + seed, z], 0.7, seed + 1) * 0.35
    return beds + 1.1 * rough(p, 5.0, seed + 2, 3)


def _cliff_paint(seed, turf_from, warm=(0.20, 0.145, 0.105)):
    def paint(p, n):
        z = p[:, 2] + 0.10 * p[:, 0] + 0.5 * noise(p, 14, seed)
        band = noise(np.c_[z * 0 + 3.3, z * 0 + seed, z], 1.1, seed + 5)
        c = np.array(warm) * (1 + 0.28 * band + 0.22 * rough(p, 2.5, seed + 6, 2))[:, None]
        low = step(3.2, 0.6, p[:, 2] + 0.8 * noise(p, 3, seed + 7))[:, None]  # dark where the tide reaches
        c = c * (1 - low) + np.array([0.045, 0.048, 0.034]) * low
        lime = (step(0.4, 0.9, n[:, 2]) * step(turf_from - 6, turf_from, p[:, 2]) * step(0.1, 0.5, noise(p, 2.2, seed + 8)))[:, None] * 0.55
        c = c * (1 - lime) + np.array([0.5, 0.49, 0.44]) * lime  # the birds
        turf = (step(0.62, 0.82, n[:, 2] + 0.15 * noise(p, 1.5, seed + 9)) * step(turf_from, turf_from + 1.5, p[:, 2]))[:, None]
        c = c * (1 - turf) + TURF * (1 + 0.3 * noise(p, 2.0, seed + 10))[:, None] * turf
        S = np.broadcast_to(ROCK.surf, (len(p), 4)).copy()
        S[turf[:, 0] > 0.5] = M((0, 0, 0), 0.98, wear=0.0).surf
        return c, S
    return paint


def sea_arch(q):
    """An arm of the cliff the sea has gone through: 46 m long, 25 m high, the hole 14 m wide and 17 high."""
    def field(p):
        x, y, z = p.T
        body = ball(p, (2, 0, 4), (23, 7.6, 20.5))
        body = join(body, ball(p, (-15, 0.5, 5), (10, 8.5, 18.5)), 3.0)
        body = np.maximum(body, z - 21.5 - 0.6 * noise(p, 9, 3))
        hole = np.minimum(limb(p, (4.6, -14, 2.0), (5.2, 14, 2.0), 7.6), limb(p, (5.2, -14, 10.5), (5.8, 14, 10.5), 6.6))
        slit = limb(p, (-12.5, -14, -1), (-11.5, 14, 1.0), 2.1)
        return cut(cut(body, hole, 1.2), slit, 0.6) + _strata(p, 3)
    return {"": grow(field, (-30, -13, -2), (29, 13, 25), (0.62, 1.15, 2.1)[q], _cliff_paint(3, 14))}


def sea_stack(q, seed=1, high=19.0, wide=4.6):
    def field(p):
        z = p[:, 2]
        r = wide * (1.0 + 0.42 * np.clip(1 - z / (0.35 * high), 0, 1) ** 1.5 - 0.28 * step(0.1 * high, 0.45 * high, z) + 0.16 * step(0.5 * high, 0.85 * high, z))
        lean = np.c_[0.07 * z, 0.03 * z]
        d = np.hypot(p[:, 0] - lean[:, 0], (p[:, 1] - lean[:, 1]) * 1.25) - r
        return np.maximum(d * 0.8, z - high) + _strata(p, seed)
    e = wide * 1.9 + 1
    return {"": grow(field, (-e, -e, -2), (e + 1.5, e, high + 3), (0.55, 1.0, 1.8)[q], _cliff_paint(seed, high * 0.7))}


def rocking_stone(q):
    """A granite tor beside the causeway, 10 m, and on its top one boulder left standing on another by the ice."""
    warm = M((0.165, 0.155, 0.135), 0.95, rock=1.0)

    def field(p):
        low = ball(p, (0.35, 0.05, 8.35), (2.35, 1.75, 1.72))
        for x, y, z, rx, ry, rz in ((0.0, 0.0, 5.6, 2.5, 1.9, 1.25), (-0.3, 0.2, 3.6, 3.1, 2.3, 1.35), (0.3, -0.1, 1.4, 3.6, 2.8, 1.55), (-0.2, 0.2, -0.6, 4.3, 3.3, 1.5)):
            q4 = np.sqrt(np.sqrt(((p[:, 0] - x) / rx) ** 4 + ((p[:, 1] - y) / ry) ** 4 + ((p[:, 2] - z) / rz) ** 4))
            low = np.minimum(low, (q4 - 1) * rz)
        return low + 0.30 * rough(p, 1.9, 21)

    def paint(p, n):
        lichen = np.clip(noise(p, 0.5, 3) * 1.6 + 0.4 * n[:, 2] - 0.5, 0, 0.75)
        return coat(p, warm, (M((0.36, 0.36, 0.29), 0.95, rock=0.9), lichen), (M((0.40, 0.21, 0.035), 0.95, rock=0.9), np.clip(noise(p, 0.35, 8) * 3 - 1.5, 0, 0.8)))
    return {"": aged(grow(field, (-5.0, -4.0, -1.5), (5.0, 4.0, 10.6), (0.25, 0.45, 0.8)[q], paint), 0.6, 1.4, 131)}


def ammonite(q):
    """The islanders' oldest neighbour: 2.6 m across, in a slab stood on end; facing -Y."""
    slab = M((0.185, 0.175, 0.155), 0.95, rock=1.0)
    shell = M((0.30, 0.235, 0.15), 0.75, rock=0.6)

    def field(p):
        o = (np.abs(p[:, 0]) ** 3 + np.abs((p[:, 2] - 1.6) * 0.98) ** 3) ** (1 / 3) - 1.72
        return np.maximum(o, np.abs(p[:, 1]) - 0.34 + 0.12 * p[:, 2] / 3) + 0.10 * rough(p, 0.9, 33)
    s = [grow(field, (-2.1, -0.7, -0.4), (2.1, 0.7, 3.6), (0.14, 0.26, 0.42)[q], slab)]
    turns, n = 3.1, (110, 52, 26)[q]
    t = np.linspace(0, 1, n)
    a = -turns * 2 * math.pi * t + 0.6
    r = 1.12 * np.exp(-0.235 * turns * 2 * math.pi * (1 - t) * 0.62)
    w = r * 0.30 * (1 + (0.10 * np.sin(t * turns * 2 * math.pi * 11) if q == 0 else 0))
    s.append(tube(np.stack([r * np.cos(a), -0.30 - 0.10 * (1 - t), 1.62 + r * np.sin(a)], 1), w, shell, 8, q))
    return {"": aged(total(s).moved(turn=rx(0.14)), 0.6, 0.5, 133)}


def cairn(q):
    """Everyone who walks up adds one. A toy windmill on top, from the fair."""
    rng = np.random.default_rng(12)
    stones = []
    z = 0.0
    for i, r in enumerate((1.1, 1.06, 1.0, 0.93, 0.85, 0.76, 0.67, 0.58, 0.49, 0.4, 0.3)):
        h = 0.13 + 0.03 * rng.random()
        n_ = max(1, int(r * 7))
        for k in range(n_):
            a = k / n_ * 6.283 + i
            rr = r - 0.22 if r > 0.4 else 0
            stones.append(((rr * math.cos(a), rr * math.sin(a), z + h * 0.9), (rng.uniform(0.26, 0.40), rng.uniform(0.24, 0.36), h), a, rng.uniform(0.6, 1.3)))
        z += h * 1.62
    s = []
    for c, r, a, k in stones:
        n = (8, 6, 5)[q]
        prof = [(0.05, -1), (0.8, -0.75), (1.0, -0.1), (0.85, 0.65), (0.05, 0.95)] if q < 2 else [(0.1, -1), (1, 0), (0.1, 1)]
        st = lathe(prof, M((0.19, 0.18, 0.16), 0.95, rock=1.0).but(k=k), n, 0, smooth=70)
        st.pos = st.pos * (1 + 0.16 * noise(st.pos.reshape(-1, 3) + c[0] * 7, 0.8, 4).reshape(-1, 3, 1))
        s.append(st.moved(c, rz(a), r))
    s.append(bar((0, 0, z), (0.05, 0, z + 1.0), 0.02 * THICK[q], GREY_WOOD, 4, q))
    return {"": aged(total(s), 0.5, 0.5, 135), "mill": pinwheel(q)[""].moved((0, 0, 0))}


CAIRN_MILL = (0.05, -0.08, 3.55)


def pinwheel(q, r=0.55):
    """Turns about the Y axis."""
    s = []
    for i in range(6):
        a = i / 6 * 2 * math.pi
        P = np.array([[(0, 0, 0), (0.15 * r, 0.0, 0.12 * r)], [(0.08 * r, -0.16 * r, 0.75 * r), (0.5 * r, 0.1 * r, 0.8 * r)], [(0.02, -0.1 * r, r), (0.42 * r, 0.0, 0.95 * r)]])
        s.append(cloth(P, (RED, CREAM, TEAL, GOLD, CREAM, BLUE)[i].but(k=1.2, wear=0.1)).moved(turn=ry(a)))
    s.append(_bead(np.zeros(3), 0.09 * r * 2, GOLD))
    return {"": total(s)}


SOUL_MILL = (0.0, -0.16, 2.35)


def soul(q):
    """One of the seven pinwheels on the cliff's edge, one for each hand of the Marigold, all saved: a driftwood post, and the wheel."""
    post = tube([(0.05, 0.02, -0.4), (0.0, 0.0, 1.2), (0.03, 0.0, 2.45)], 0.075, M((0.33, 0.30, 0.25), 0.9, wear=0.3), (7, 5, 3)[q])
    return {"": aged(total([post]), 0.3, 0.3, 17), "mill": pinwheel(q, 0.82)[""]}


def hollow_trunk(q):
    """A tree the gale threw down: big enough to walk through, ferns at its door."""
    bark = M((0.085, 0.062, 0.042), 0.97, rock=0.35)

    def field(p):
        x = p[:, 0]
        a = np.arctan2(p[:, 2] - 1.0, p[:, 1])
        r = np.hypot(p[:, 1], p[:, 2] - 1.0)
        out = r - (1.05 + 0.09 * np.sin(a * 9 + 0.8 * np.sin(x)) + 0.06 * np.sin(a * 17 + x) + 0.35 * step(2.9, 5.0, x) * (0.6 + 0.4 * np.sin(a * 5)))
        wall = np.maximum(out, 0.80 + 0.06 * np.sin(a * 4 + x * 1.3) + 0.3 * step(3, 5, x) - r)
        ends = np.abs(x) - 4.5 + 0.55 * np.sin(a * 3 + (x > 0) * 2) + 0.28 * np.sin(a * 8)
        gap = ball(p, (-0.9, -0.5, 2.1), (1.5, 0.75, 0.55))
        return np.maximum(np.maximum(wall, ends), -gap)

    def paint(p, n):
        r = np.hypot(p[:, 1], p[:, 2] - 1.0)
        inner = r < 0.93
        moss = np.clip(n[:, 2] * 1.2 + noise(p, 0.8, 4) - 0.2, 0, 1) * ~inner
        return coat(p, bark, (M((0.16, 0.095, 0.05), 0.97), inner * 0.8), (M((0.07, 0.11, 0.022), 0.98, wear=0.0), moss * 0.9))
    s = grow(field, (-5.2, -1.8, -0.5), (5.6, 1.8, 2.8), (0.15, 0.24, 0.38)[q], paint)
    for i, (x, y, z) in enumerate(((2.0, 0.6, 1.8), (3.4, -0.9, 1.3), (-2.6, 0.5, 1.9))):
        s += tube([(x, y, z), (x + 0.5, y * 1.8, z + 0.9), (x + 1.3, y * 2.2, z + 1.3)], (0.16, 0.1, 0.03), bark, 6, q)
    return {"": s}


def toadstools(q):
    """A ring of them, knee high at most, where the carousel's music is said to have soaked in."""
    rng = np.random.default_rng(17)
    s = []
    for i in range(17 if q < 2 else 9):
        a = i / (17 if q < 2 else 9) * 6.283 + rng.uniform(-0.1, 0.1)
        k = rng.uniform(0.6, 1.25)
        st = lathe([(0.07, 0), (0.045, 0.22), (0.05, 0.34)], WHITE.but(wear=0.0), 7, q)
        cap = lathe([(0.04, 0.30), (0.24, 0.30), (0.25, 0.34), (0.18, 0.45), (0.02, 0.50)], Pick((WHITE.but(k=0.7, wear=0.0), RED.but(k=1.1, rough=0.35, wear=0.0)), lambda r, c: int(r > 0)), 11, q, smooth=60)
        if q == 0:
            for j in range(7):
                b, t = rng.uniform(0, 6.28), rng.uniform(0.3, 0.9)
                cap += _bead(np.array([0.235 * t * math.cos(b), 0.235 * t * math.sin(b), 0.50 - 0.16 * t ** 2.2]), 0.028, WHITE.but(wear=0.0))
        s.append((st + cap).moved((2.4 * math.cos(a) * rng.uniform(0.95, 1.05), 2.4 * math.sin(a), 0), rx(rng.uniform(-0.2, 0.2)), k * 1.35))
    return {"": total(s)}


def ribbon_thorn(q):
    """A thorn bent by the west wind; a ribbon for everyone who came off the ship."""
    rng = np.random.default_rng(23)
    bark = M((0.12, 0.105, 0.085), 0.97, wear=0.0)
    s, tips = [], []

    def limb_(p, d, r, n):
        pts = [p]
        for _ in range(3):
            d = d + rng.normal(0, 0.16, 3) + np.array([0.16, 0, 0.02])
            d /= np.linalg.norm(d)
            pts.append(pts[-1] + d * r * 5.2)
        s.append(tube(pts, np.linspace(r, r * 0.66, 4), bark, 6 if r > 0.06 else 4, q, caps=False))
        if n == 0:
            tips.append(pts[-1])
            return
        if n == 1:
            tips.append(pts[2])
        for _ in range(2 if rng.random() < 0.75 else 3):
            limb_(pts[-1], d + rng.normal(0, 0.55, 3) * (1, 1, 0.55), r * 0.66, n - 1)
    limb_(np.array([0.0, 0, -0.1]), np.array([0.1, 0.05, 1.0]), 0.21, 4 if q < 2 else 3)
    cols = [RED, CREAM, TEAL, GOLD, BLUE, WHITE]
    for i, t in enumerate(tips):
        for k in range(2 if q < 2 else 1):
            L, w = rng.uniform(0.5, 1.15), 0.05 * THICK[q]
            at = t + rng.normal(0, 0.12, 3)
            P = np.array([[at + (-w, 0, -L * v), at + (w, 0.02, -L * v)] for v in (0, 0.5, 1.0)])
            c = cloth(P, cols[(i * 2 + k) % 6].but(k=1.25, wear=0.0))
            c.surf[..., 3] = 0.5 + 0.10 * np.clip((at[2] - c.pos[..., 2]) / L, 0, 1)
            s.append(c)
    return {"": total(s)}


def hives(q):
    """Beehives knocked up from the fair's boards."""
    s = []
    for i, (x, y, a) in enumerate(((0, 0, 0.1), (1.5, 0.3, -0.15), (3.0, -0.1, 0.2), (4.4, 0.4, 0.0))):
        m = (TEAL, CREAM, RED, GOLD)[i]
        h = [box((0.6, 0.6, 0.16), GREY_WOOD, (0, 0, 0.0), base=True)]
        z = 0.16
        for k in range((3, 2, 4, 2)[i]):
            h.append(box((0.62 - 0.03 * k, 0.62 - 0.03 * k, 0.26), m if k % 2 == 0 else WHITE, (0, 0, z), base=True))
            z += 0.27
        h.append(grid(np.array([[(-0.38, -0.38, z), (0.38, -0.38, z)], [(-0.38, 0, z + 0.24), (0.38, 0, z + 0.24)], [(-0.38, 0.38, z), (0.38, 0.38, z)]]), STEEL, flip=False, smooth=10))
        h.append(box((0.58, 0.58, 0.12), WOOD, (0, 0, z), base=True))
        h.append(box((0.3, 0.02, 0.05), BLACK, (0, -0.315, 0.24)))
        s.append(total(h).moved((x, y, 0), rz(a)))
    return {"": aged(total(s), 0.5, 0.4, 141)}


def organ(q):
    """The fairground organ. On a windy day it still has a note or two."""
    s = [box((3.6, 1.1, 2.3), TEAL, (0, 0.3, 0.45), base=True), box((4.0, 1.5, 0.3), GOLD, (0, 0.2, 0.2), base=True)]
    for x in (-1.4, 1.4):
        for y in (-0.2, 0.8):
            s.append(_wheel(q, 0.38).moved((x, y - 0.1, 0.38)))
    n = (17, 9, 6)[q]
    t = np.linspace(-1, 1, n)
    o = [(-2.0, 2.6), (2.0, 2.6)] + [(2.0 * v, 3.2 + 0.85 * math.cos(v * 1.57) + 0.12 * math.cos(v * 12)) for v in t[::-1]]
    s.append(plate(o, 0.16, RED, GOLD).moved((0, -0.32, 0)))
    for x in (-1.85, -0.72, 0.72, 1.85):
        s.append(lathe([(0.13, 0), (0.09, 0.1), (0.085, 1.9), (0.14, 2.05), (0.14, 2.12)], Pick((CREAM, GOLD), lambda r, c: c % 2), 10, q).moved((x, -0.36, 0.5)))
    k = 13 if q == 0 else 7 if q == 1 else 0
    for i in range(k):  # the pipes
        x = (i - (k - 1) / 2) * (1.1 / k)
        h = 1.15 + 0.55 * abs(x) / 0.55
        s.append(tube([(x, -0.34, 0.95), (x, -0.34, 0.95 + h)], 0.036 * (13 / k), BRASS, 6, q))
    for x in (-1.28, 1.28):
        s.append(box((0.85, 0.06, 1.5), CREAM, (x, -0.28, 1.6)))
        if q < 2:
            s.append(lathe([(0.34, -0.12), (0.34, 0.12), (0.32, 0.121), (0.01, 0.122)], Pick((RED, GOLD, CREAM), lambda r, c: min(r, 2)), 16, q).moved((x, -0.42, 1.35), rx(math.pi / 2)))
    if q < 2:  # the bandmaster, his arm still up
        b = [lathe([(0.02, 0), (0.16, 0.02), (0.13, 0.35), (0.17, 0.6), (0.06, 0.7)], BLUE, 9, q), _bead(np.array([0, 0, 0.82]), 0.12, M((0.5, 0.33, 0.24), 0.5, wear=0.2)),
             lathe([(0.1, 0.88), (0.11, 1.0), (0.01, 1.02)], RED, 8, q), bar((0.14, 0, 0.58), (0.42, -0.1, 0.8), 0.04, BLUE, 5, q), bar((0.42, -0.1, 0.8), (0.62, -0.2, 1.05), 0.012, WHITE, 3, q)]
        s.append(total(b).moved((0, -0.55, 2.62)))
    return {"": aged(total(s), 0.6, 0.6, 143)}


def _wheel(q, r):
    s = [tube([(r * math.cos(a), 0, r * math.sin(a)) for a in _turned(sides(18, q))], 0.045, WOOD, 4, 0, around=True), tube([(0, -0.08, 0), (0, 0.08, 0)], 0.07, STEEL, 7, q)]
    for a in _turned(8 if q < 2 else 4):
        s.append(bar((0, 0, 0), (r * math.cos(a), 0, r * math.sin(a)), 0.028, RED, 4, q))
    return total(s)


def beacon(q):
    """Driftwood and spars, stacked on the summit every autumn and lit on the night of the wreck."""
    rng = np.random.default_rng(31)
    s = []
    n = (34, 20, 11)[q]
    for i in range(n):
        a = i * 2.4
        layer = (i % 3) / 3
        lo, hi = 2.2 - 0.9 * layer, 0.22 + 0.2 * layer
        p = np.array([lo * math.cos(a), lo * math.sin(a), 0.0])
        top = np.array([-hi * math.cos(a + 0.5), -hi * math.sin(a + 0.5), 4.1 + rng.uniform(-0.7, 0.9)])
        m = (GREY_WOOD, WOOD, GREY_WOOD.but(k=0.8), RED.but(k=0.8), GREY_WOOD, CREAM.but(k=0.8))[i % 6]
        r = rng.uniform(0.07, 0.13) * THICK[q]
        if i % 3 == 2:
            d = top - p
            s.append(box((0.24, 0.06, np.linalg.norm(d)), m, (p + top) / 2, along(d, (math.cos(a), math.sin(a), 0))))
        else:
            s.append(bar(p, top, r, m, 5, q))
    s.append(box((1.7, 0.06, 1.0), TEAL, (0.3, -1.45, 0.9), rx(-0.5) @ ry(0.2)))
    return {"": aged(total(s), 0.4, 0.5, 145)}


__all__ = [n for n in dir() if not n.startswith("_")]
