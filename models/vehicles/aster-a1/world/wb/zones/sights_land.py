"""The living and the old: deer, sheep, birds, rock the sea has worked, and what the islanders tend (the story:
docs/WORLD_REVAMP.md, phase 4b). Makers as in sights_ruins.py."""

import math

import numpy as np

from .sights_kit import (BLACK, CLOTH, GOLD, GREY_WOOD, M, ROCK, STRAW, THICK, WHITE, WOOD, aged, along, ball, bar, bead, box, cloth, coat, cut, grow, join,
                         lathe, limb, noise, rough, rx, ry, rz, soup, total, tube)

step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
TURF = np.array([0.075, 0.095, 0.028])


# ---------------------------------------------------------------- beasts and birds

def sheep(q, pose=0, dark=False):
    """0 grazes, 1 looks up, 2 lies down. Forward +X."""
    fleece = M((0.50, 0.46, 0.37), 0.98, wear=0.0) if not dark else M((0.062, 0.043, 0.030), 0.98, wear=0.0)
    face = M((0.030, 0.026, 0.024), 0.9, wear=0.0)
    down = 0.36 if pose == 2 else 0.0
    head = ((0.61, 0.70), (0.76, 0.46)) if pose == 0 else ((0.62, 1.02 - down), (0.86, 0.96 - down))

    def field(p):
        b = ball(p, (0, 0, 0.72 - down), (0.58, 0.32, 0.31))
        b = join(b, ball(p, (0.36, 0, 0.78 - down), (0.28, 0.25, 0.26)), 0.1)
        b = join(b, limb(p, (0.45, 0, 0.82 - down), (head[0][0] - 0.04, 0, head[0][1] - 0.02), 0.19, 0.13), 0.08)
        b = b + 0.030 * noise(p, 0.095, 3)
        b = join(b, limb(p, (-0.56, 0, 0.82 - down), (-0.64, 0, 0.56 - down * 0.6), 0.07, 0.05), 0.04)
        h = limb(p, (head[0][0], 0, head[0][1]), (head[1][0], 0, head[1][1]), 0.088, 0.056)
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


def deer(q, pose=0, antlers=False):
    """Red deer, 1.25 m at the shoulder: 0 looks up at the car, 1 grazes. Forward +X."""
    hide, pale = M((0.118, 0.063, 0.032), 0.95, wear=0.0), M((0.33, 0.26, 0.17), 0.95, wear=0.0)
    poll, nose, neck = ((0.98, 1.78), (1.27, 1.63), (0.80, 1.40)) if pose == 0 else ((1.16, 0.55), (1.22, 0.20), (0.95, 0.92))
    P3 = lambda p, y=0.0: (p[0], y, p[1])

    def field(p):
        d = limb(p, (-0.55, 0, 1.03), (0.40, 0, 0.98), 0.225, 0.26)
        d = join(d, ball(p, (-0.62, 0, 1.04), (0.27, 0.215, 0.26)), 0.1)
        d = join(d, ball(p, (0.46, 0, 0.98), (0.25, 0.20, 0.30)), 0.1)
        d = join(d, limb(p, (0.50, 0, 1.10), P3(neck), 0.18, 0.12), 0.1)
        d = join(d, limb(p, P3(neck), P3(poll), 0.12, 0.085), 0.05)
        d = join(d, limb(p, P3(poll), P3(nose), 0.092, 0.045), 0.04)
        for e in (-1, 1):
            d = join(d, limb(p, (poll[0] - 0.03, e * 0.06, poll[1] + 0.03), (poll[0] - 0.10, e * 0.23, poll[1] + 0.12), 0.035, 0.018), 0.02)
            for (a, b, c, f), top in ((((0.46, 0.92), (0.48 + 0.05 * e, 0.52), (0.46 + 0.05 * e, 0.12), (0.50 + 0.05 * e, 0.0)), 0.095), (((-0.64, 1.0), (-0.58 - 0.07 * e, 0.60), (-0.76 - 0.07 * e, 0.36), (-0.70 - 0.07 * e, 0.0)), 0.135)):
                d = join(d, limb(p, P3(a, e * 0.11), P3(b, e * 0.12), top, 0.048), 0.05)
                d = join(d, limb(p, P3(b, e * 0.12), P3(c, e * 0.12), 0.046, 0.032), 0.02)
                d = join(d, limb(p, P3(c, e * 0.12), P3(f, e * 0.12), 0.032, 0.034), 0.02)
        return join(d, limb(p, (-0.84, 0, 1.12), (-0.93, 0, 0.94), 0.05, 0.03), 0.03)

    def paint(p, n):
        rump = np.clip(1.4 - np.linalg.norm((p - (-0.90, 0, 1.04)) / (0.14, 0.2, 0.24), axis=1), 0, 1)
        belly = np.clip(-n[:, 2] - 0.2, 0, 1) * (p[:, 2] > 0.55) * 0.8
        mane_ = np.clip(1.2 - np.abs(p[:, 0] - 0.72) / 0.25, 0, 1) * (p[:, 2] > 0.95) * (0.65 if antlers else 0.0)
        hoof = (p[:, 2] < 0.07) | (np.linalg.norm(p - np.array(P3(nose)), axis=1) < 0.062)
        return coat(p, hide, (hide.but(k=0.6), np.clip(noise(p, 0.3, 4), 0, 1) * 0.5), (hide.but((0.075, 0.042, 0.022)), mane_), (pale, np.maximum(rump, belly)), (BLACK, hoof * 1.0))
    lo, hi = ((-1.1, -0.36, -0.05), (1.42, 0.36, 2.0)) if pose == 0 else ((-1.1, -0.36, -0.05), (1.42, 0.36, 1.45))
    s = grow(field, lo, hi, (0.034, 0.07, 0.125)[q], paint)
    if antlers:
        horn = M((0.26, 0.20, 0.13), 0.8, wear=0.0)
        k = THICK[q]
        for e in (-1, 1):
            at = np.array([poll[0] - 0.02, e * 0.05, poll[1] + 0.06])
            beam = [at, at + (-0.14, e * 0.18, 0.22), at + (-0.18, e * 0.34, 0.48), at + (-0.05, e * 0.40, 0.78)]
            s += tube(beam, np.array([0.026, 0.022, 0.018, 0.009]) * k, horn, 5, q)
            for b, t in ((beam[0], (0.22, e * 0.06, 0.14)), (beam[1], (0.24, e * 0.07, 0.13)), (beam[2], (0.20, e * 0.06, 0.15)), (beam[2], (-0.13, e * 0.10, 0.24))):
                s += bar(b, b + np.array(t), 0.013 * k, horn, 4, q)
    return {"": s}


def swan(q):
    """A mute swan, its waterline at z = 0; forward is +X."""
    neck = [(0.50, 0.16), (0.72, 0.36), (0.70, 0.62), (0.58, 0.84), (0.62, 1.02), (0.76, 1.07)]

    def field(p):
        d = ball(p, (0, 0, 0.10), (0.74, 0.36, 0.27))
        d = join(d, limb(p, (-0.55, 0, 0.18), (-0.92, 0, 0.36), 0.13, 0.03), 0.12)
        for i, (a, b) in enumerate(zip(neck[:-1], neck[1:])):
            d = join(d, limb(p, (a[0], 0, a[1]), (b[0], 0, b[1]), 0.115 - 0.013 * i, 0.103 - 0.013 * i), 0.05)
        d = join(d, ball(p, (0.79, 0, 1.06), (0.105, 0.058, 0.065)), 0.03)
        d = join(d, limb(p, (0.86, 0, 1.04), (1.02, 0, 0.98), 0.035, 0.018), 0.015)
        wing = ball(np.c_[p[:, 0], np.abs(p[:, 1]), p[:, 2]], (-0.18, 0.27, 0.30), (0.62, 0.13, 0.22)) - 0.012 * np.sin(p[:, 0] * 26 + p[:, 2] * 9)
        return np.maximum(join(d, wing, 0.06), -0.2 - p[:, 2])

    def paint(p, n):
        beak = (p[:, 0] > 0.885) & (p[:, 2] > 0.9)
        mask = (np.hypot(p[:, 0] - 0.865, p[:, 2] - 1.06) < 0.036) & (p[:, 2] > 0.95)
        return coat(p, WHITE.but((0.72, 0.71, 0.67), rough=0.8, wear=0.0), (GOLD.but((0.55, 0.17, 0.02), wear=0.0), beak * 1.0), (BLACK, mask * 1.0), (M((0.20, 0.19, 0.15), 0.9, wear=0.0), np.clip((0.06 - p[:, 2]) / 0.1, 0, 1) * 0.6))
    return {"": grow(field, (-1.05, -0.5, -0.25), (1.12, 0.5, 1.25), (0.032, 0.06, 0.11)[q], paint)}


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
    """Everyone who walks up adds one."""
    rng = np.random.default_rng(12)
    s = []
    z = -0.75  # (the hill falls away under it)
    stone = M((0.19, 0.172, 0.145), 0.95, rock=1.0)
    for i, r in enumerate((1.2, 1.2, 1.16, 1.1, 1.06, 1.0, 0.93, 0.85, 0.76, 0.67, 0.58, 0.49, 0.4, 0.3, 0.22)):
        h = 0.13 + 0.03 * rng.random()
        n_ = max(1, int(r * 7))
        for k in range(n_):
            a = k / n_ * 6.283 + i
            rr = r - 0.22 if r > 0.4 else 0
            c, size = (rr * math.cos(a), rr * math.sin(a), z + h * 0.9), (rng.uniform(0.26, 0.40), rng.uniform(0.24, 0.36), h)
            prof = [(0.05, -1), (0.8, -0.75), (1.0, -0.1), (0.85, 0.65), (0.05, 0.95)] if q < 2 else [(0.1, -1), (1, 0), (0.1, 1)]
            st = lathe(prof, stone.but(k=rng.uniform(0.6, 1.3)), (8, 6, 5)[q], 0, smooth=70)
            st.pos = st.pos * (1 + 0.16 * noise(st.pos.reshape(-1, 3) + c[0] * 7, 0.8, 4).reshape(-1, 3, 1))
            s.append(st.moved(c, rz(a), size))
        z += h * 1.62
    s.append(lathe([(1.02, -0.8), (0.95, 0.2), (0.5, 1.6), (0.12, 2.5)], stone.but(k=0.45), 9, q))  # what you see between them
    return {"": aged(total(s), 0.5, 0.5, 135)}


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


def wind_thorn(q):
    """A thorn that has leant away from the west wind all its life."""
    rng = np.random.default_rng(23)
    bark = M((0.12, 0.105, 0.085), 0.97, wear=0.0)
    s, tips = [], []

    def limb_(p, d, r, n):
        pts = [p]
        for _ in range(3):
            d = d + rng.normal(0, 0.16, 3) + np.array([0.16, 0, 0.02])
            d /= np.linalg.norm(d)
            pts.append(pts[-1] + d * max(r, 0.05) * (3.2 if n > 2 else 4.6))
        s.append(tube(pts, np.linspace(r, r * 0.66, 4), bark, 6 if r > 0.06 else 4, q, caps=False))
        if n == 0:
            tips.append(pts[-1])
            return
        if n == 1:
            tips.append(pts[2])
        for _ in range(2 if rng.random() < 0.75 else 3):
            limb_(pts[-1], d + rng.normal(0, 0.55, 3) * (1, 1, 0.55), r * 0.66, n - 1)
    limb_(np.array([0.0, 0, -0.3]), np.array([0.1, 0.05, 1.0]), 0.21, 4)
    each, size = ((95, 0.075), (30, 0.13), (9, 0.24))[q]
    T = np.repeat(np.array(tips), each, 0)
    c = T + rng.normal(0, 1, T.shape) * (0.36, 0.33, 0.17) + (0.10, 0, 0.05)
    n = rng.normal(0, 0.6, c.shape) + (0, 0, 0.9)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    x = np.cross(n, rng.normal(0, 1, c.shape))
    x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-9)
    y, z = np.cross(n, x), size * rng.uniform(0.7, 1.3, len(c))[:, None]
    quad = np.stack([c - y * z, c + x * z * 0.7, c + y * z, c - x * z * 0.7], 1)
    tri = np.concatenate([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
    tri = np.concatenate([tri, tri[:, ::-1]])
    col = np.repeat((np.array([0.062, 0.080, 0.024]) * rng.uniform(0.6, 1.4, len(c))[:, None])[None], 4, 0).reshape(-1, 3)
    nn = np.repeat(n[None], 4, 0).reshape(-1, 3)
    s.append(soup(tri, np.repeat(nn[:, None], 3, 1), np.repeat(col[:, None], 3, 1), np.broadcast_to(M((0, 0, 0), 0.85, wear=0.0, sway=0.05).surf, (len(tri), 3, 4))))
    return {"": total(s)}


def hives(q):
    """Four beehives out of grey boards."""
    s = []
    for i, (x, y, a) in enumerate(((0, 0, 0.1), (1.5, 0.3, -0.15), (3.0, -0.1, 0.2), (4.4, 0.4, 0.0))):
        h = [box((0.6, 0.6, 0.16), WOOD, (0, 0, 0.0), base=True)]
        z = 0.16
        for k in range((3, 2, 4, 2)[i]):
            h.append(box((0.62 - 0.03 * k, 0.62 - 0.03 * k, 0.26), GREY_WOOD.but(k=(1.0, 1.25, 0.85, 1.1)[(i + k) % 4]), (0, 0, z), base=True))
            z += 0.27
        h += [box((0.42, 0.80, 0.05), WOOD.but(k=0.8), (e * 0.18, 0, z + 0.10), ry(e * 0.42)) for e in (-1, 1)]
        h.append(box((0.5, 0.56, 0.12), WOOD, (0, 0, z), base=True))
        h.append(box((0.3, 0.02, 0.05), BLACK, (0, -0.315, 0.24)))
        s.append(total(h).moved((x, y, 0), rz(a)))
    return {"": aged(total(s), 0.5, 0.4, 141)}


def beacon(q):
    """Driftwood and spars, stacked on the summit every autumn and lit on the night of the wreck."""
    rng = np.random.default_rng(31)
    s = []
    for i in range((34, 20, 11)[q]):
        a = i * 2.4
        layer = (i % 3) / 3
        lo, hi = 2.2 - 0.9 * layer, 0.22 + 0.2 * layer
        p = np.array([lo * math.cos(a), lo * math.sin(a), 0.0])
        top = np.array([-hi * math.cos(a + 0.5), -hi * math.sin(a + 0.5), 4.1 + rng.uniform(-0.7, 0.9)])
        m = (GREY_WOOD, WOOD, GREY_WOOD.but(k=0.8), WOOD.but(k=0.75), GREY_WOOD, GREY_WOOD.but(k=1.2))[i % 6]
        r = rng.uniform(0.07, 0.13) * THICK[q]
        if i % 3 == 2:
            d = top - p
            s.append(box((0.24, 0.06, np.linalg.norm(d)), m, (p + top) / 2, along(d, (math.cos(a), math.sin(a), 0))))
        else:
            s.append(bar(p, top, r, m, 5, q))
    return {"": aged(total(s), 0.4, 0.5, 145)}


def scarecrow(q):
    """An old coat and a straw hat, keeping the crows off. They know him by now."""
    coat_ = CLOTH.but((0.095, 0.080, 0.058))
    s = [bar((0, 0, 0), (0, 0, 1.9), 0.04, GREY_WOOD, 5, q), bar((-0.85, 0, 1.5), (0.85, 0.03, 1.55), 0.035, GREY_WOOD, 5, q)]
    s.append(lathe([(0.17, 1.0), (0.23, 1.2), (0.25, 1.42), (0.2, 1.6), (0.08, 1.68)], coat_, 10, q).moved(scale=(1, 0.65, 1)))
    s.append(lathe([(0.3, 0.55), (0.2, 1.05)], coat_.but(k=0.85, sway=0.05), 10, q).moved(scale=(1, 0.7, 1)))
    for e in (-1, 1):
        s.append(tube([(e * 0.18, 0, 1.56), (e * 0.5, 0, 1.53), (e * 0.74, 0, 1.5)], (0.1, 0.08, 0.1), coat_, 8, q))
        s.append(lathe([(0.09, 0), (0.05, 0.1), (0.12, 0.26)], STRAW, 6, q).moved((e * 0.72, 0, 1.5), ry(e * 1.5)))
    s.append(lathe([(0.05, 1.66), (0.13, 1.76), (0.14, 1.88), (0.1, 1.98), (0.02, 2.0)], CLOTH, 10, q))
    s.append(lathe([(0.34, 1.90), (0.33, 1.92), (0.135, 1.97), (0.12, 2.12), (0.01, 2.15)], STRAW, 12, q, smooth=30).moved((-0.25, 0, 0.0), ry(0.12)))
    for e, x in ((1, 0.55), (-1, -0.4)):
        s += [bead(np.array([x, 0, 1.68]), 0.09, BLACK), bead(np.array([x - 0.1 * e, 0, 1.78]), 0.055, BLACK), bar((x, 0, 1.67), (x + 0.2 * e, 0, 1.62), 0.035, BLACK, 4, q)]
    return {"": total(s)}


__all__ = [n for n in dir() if not n.startswith("_")]
