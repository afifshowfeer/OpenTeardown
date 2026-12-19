"""The town's fields (world revamp, phase 4.2): which field a point lies in, and the hedges and drystone walls round them
and along the roads. Pure numpy; scatter.py places the pieces, cover.py gives each field its own grass.
"""

import math

import numpy as np

from . import layout

SIZE = (66.0, 47.0)  # metres
TURN = math.radians(14.0)
PIECE = {"hedge": 2.6, "wall": 2.4}  # metres from one piece to the next (the meshes are a little longer)
ROADSIDE = 4.6  # metres beyond a shoulder's edge
LANES = ("town_link", "pothole_lane", "straight_link_W")


def _hash(*k):
    """0..1 from whole numbers, the same everywhere."""
    v = 0
    for i, n in enumerate(k):
        v = (v * 73856093 ^ (int(n) + 1000) * (19349663 + 2 * i)) & 0xFFFFFFFF
    v = (v ^ (v >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((v ^ (v >> 16)) & 0xFFFFFF) / 0x1000000


def _warp(u, v):
    """Old fields are not square: their lines wander by a few metres."""
    from .terrain import fbm
    return (u + 9.0 * fbm(u / 90.0, v / 90.0, layout.SEED + 301, octaves=2),
            v + 9.0 * fbm(u / 90.0, v / 90.0, layout.SEED + 302, octaves=2))


def which(x, y):
    """The field each point lies in, as two whole numbers."""
    c, s = math.cos(TURN), math.sin(TURN)
    u, v = _warp(x * c + y * s, -x * s + y * c)
    return np.floor(u / SIZE[0]).astype(int), np.floor(v / SIZE[1]).astype(int)


def crop(x, y):
    """0..1, one number a field: what is done with it (low: grazed short; high: hay)."""
    i, j = which(x, y)
    keys, back = np.unique(np.stack([i.ravel(), j.ravel()], 1), axis=0, return_inverse=True)
    return np.array([_hash(a, b, 7) for a, b in keys])[back.ravel()].reshape(np.shape(x))


def _unwarp(p):
    """World points of field coordinates (the warp undone by a few steps)."""
    q = p.copy()
    for _ in range(6):
        u, v = _warp(q[:, 0], q[:, 1])
        q += p - np.stack([u, v], 1)
    c, s = math.cos(TURN), math.sin(TURN)
    return np.stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c], 1)


def _walk(line, step):
    """Points every `step` metres along a polyline, and the direction at each."""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    at = np.arange(step / 2, d[-1], step)
    xy = np.stack([np.interp(at, d, line[:, k]) for k in (0, 1)], 1)
    ahead = np.stack([np.interp(at + 0.5, d, line[:, k]) for k in (0, 1)], 1) - np.stack(
        [np.interp(at - 0.5, d, line[:, k]) for k in (0, 1)], 1)
    return xy, np.arctan2(ahead[:, 1], ahead[:, 0]), at


def boundaries(ctx):
    """{"hedge": N x 3, "wall": N x 3} of [x, y, yaw], and "tree": N x 2, the trees standing in the hedges. Only where
    the land is the farm's; scatter's own rules (roads, zones, bends) come on top."""
    g = ctx.ground.grid
    farm = ctx.ground.areas["farm"]
    off = np.where(np.isfinite(ctx.ground.road_dist), ctx.ground.road_dist - ctx.ground.road_edge, 999.0)
    out = {"hedge": [], "wall": [], "tree": []}

    def lay(kind, line, gate, clear, trees=0.0):
        xy, yaw, at = _walk(line, PIECE[kind])
        ok = (g.sample(farm, xy[:, 0], xy[:, 1]) > 0.5) & (g.sample(off, xy[:, 0], xy[:, 1]) > clear)
        if gate is not None:
            ok &= np.abs(at - gate * at[-1]) > 2.6
        for p, a, i in zip(xy[ok], yaw[ok], np.flatnonzero(ok)):
            out[kind].append((p[0], p[1], a))
            if trees and _hash(p[0] * 10, p[1] * 10, 5) < trees:
                out["tree"].append((p[0], p[1]))

    c, s = math.cos(TURN), math.sin(TURN)
    ok = farm > 0.3
    u, v = (g.x * c + g.y * s)[ok], (-g.x * s + g.y * c)[ok]
    for i in range(int(u.min() // SIZE[0]) - 1, int(u.max() // SIZE[0]) + 2):
        for j in range(int(v.min() // SIZE[1]) - 1, int(v.max() // SIZE[1]) + 2):
            a = np.array([i * SIZE[0], j * SIZE[1]])
            for side, b in ((0, a + [SIZE[0], 0]), (1, a + [0, SIZE[1]])):
                pick = _hash(i, j, side)
                if pick > 0.86:
                    continue  # two fields thrown into one
                line = _unwarp(a + (b - a) * np.linspace(0, 1, 24)[:, None])
                lay("hedge" if pick < 0.56 else "wall", line, 0.25 + 0.5 * _hash(i, j, side, 3), ROADSIDE + 2.0, 0.07)
    for road in ctx.roads:
        if road.name not in LANES:
            continue
        t = road.tangents()
        left = np.stack([-t[:, 1], t[:, 0]], 1)
        edge = road.width_at() / 2 + road.kind["shoulder"] + ROADSIDE
        for side in (-1, 1):
            line = road.xy + left * (side * edge)[:, None]
            start, k = 8, 0
            while start < len(line) - 12:
                run = int(38 + 45 * _hash(start, side, len(line)))
                kind = "wall" if _hash(start, side, 11) < 0.6 else "hedge"
                lay(kind, line[start:start + run], None, ROADSIDE - 1.2, 0.05)
                start += run + int(5 + 22 * _hash(start, side, 13))
                k += 1
    return {k: np.array(v, float).reshape(-1, 2 if k == "tree" else 3) for k, v in out.items()}
