"""Curves and profiles for the road network. Pure numpy, no bpy: usable in Blender and in tests.

World axes (Blender): X east, Y north, Z up, metres. glTF export turns these into X east, Y up, Z south.
"""

import math

import numpy as np


def catmull_rom(points, spacing=1.0, alpha=0.5):
    """A centripetal Catmull-Rom curve through `points` (N x 2), resampled every `spacing` metres of arc length.

    The curve passes through every control point; centripetal parametrisation never loops or cusps.
    """
    p = np.asarray(points, dtype=float)
    if len(p) < 2:
        raise ValueError("a curve needs at least two points")
    # Phantom end points, mirrored, so the curve starts and ends on the first and last points.
    ext = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    dense = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        t0 = 0.0
        t1 = t0 + max(np.linalg.norm(p1 - p0), 1e-6) ** alpha
        t2 = t1 + max(np.linalg.norm(p2 - p1), 1e-6) ** alpha
        t3 = t2 + max(np.linalg.norm(p3 - p2), 1e-6) ** alpha
        n = max(4, int(np.linalg.norm(p2 - p1) / (spacing * 0.25)))
        t = np.linspace(t1, t2, n, endpoint=False)[:, None]
        a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
        a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
        a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
        b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
        dense.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    dense.append(p[-1:])
    return resample(np.vstack(dense), spacing)


def resample(poly, spacing=1.0):
    """Points every `spacing` metres along a polyline (the last point kept exactly)."""
    poly = np.asarray(poly, dtype=float)
    seg = np.linalg.norm(np.diff(poly, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    total = s[-1]
    n = max(2, int(round(total / spacing)) + 1)
    targets = np.linspace(0.0, total, n)
    return np.column_stack([np.interp(targets, s, poly[:, k]) for k in range(poly.shape[1])])


def arc_lengths(poly):
    return np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(poly[:, :2], axis=0), axis=1))])


def switchbacks(start, along, across, legs, leg_length, radius, spacing=1.0):
    """A zig-zag road: `legs` straight legs of `leg_length` along ±`along`, joined by half-circle hairpins of
    `radius` that each step 2·radius in the `across` direction.

    Returns (points N x 2, piece index per point: even = leg, odd = hairpin).
    """
    u = np.asarray(along, float) / np.linalg.norm(along)
    v = np.asarray(across, float) / np.linalg.norm(across)
    pts, piece = [], []
    pos = np.asarray(start, float)
    direction = 1.0
    for leg in range(legs):
        n = max(2, int(leg_length / spacing))
        for k in range(n):
            pts.append(pos + u * direction * leg_length * k / n)
            piece.append(2 * leg)
        pos = pos + u * direction * leg_length
        if leg == legs - 1:
            pts.append(pos)
            piece.append(2 * leg)
            break
        centre = pos + v * radius
        m = max(6, int(math.pi * radius / spacing))
        for k in range(m):
            a = math.pi * k / m
            # From the leg's end, round the centre, to the next leg's start 2·radius further across.
            pts.append(centre - v * radius * math.cos(a) + u * direction * radius * math.sin(a))
            piece.append(2 * leg + 1)
        pos = pos + v * 2 * radius
        direction = -direction
    pts = np.array(pts)
    # Resample evenly, carrying the piece index along by nearest neighbour in arc length.
    s = arc_lengths(pts)
    even = resample(pts, spacing)
    se = arc_lengths(even)
    idx = np.clip(np.searchsorted(s, se), 0, len(piece) - 1)
    return even, np.asarray(piece)[idx]


def profile_from_grades(s, z0, sections, z1=None):
    """Heights along arc length `s` from a start height and a list of (length, grade) sections.

    A section length of None takes whatever is left. Grade is rise over run (0.08 = 8 %), negative downhill.
    A grade of None (last section only) is worked out so the road ends at height `z1`.
    """
    z = np.empty_like(s)
    bounds = []
    start = 0.0
    rise = 0.0
    for length, grade in sections:
        end = s[-1] if length is None else start + length
        if grade is None:
            if z1 is None or end <= start:
                raise ValueError("an automatic last grade needs the end height and some length left")
            grade = (z1 - z0 - rise) / (end - start)
        rise += (end - start) * grade
        bounds.append((start, end, grade))
        start = end
    for i, si in enumerate(s):
        h = z0
        for a, b, g in bounds:
            if si <= a:
                break
            h += (min(si, b) - a) * g
        z[i] = h
    return z


def profile_fit(s, z0, z1):
    """A smooth (cosine) blend between two heights: for connecting roads whose grade is not the lesson."""
    t = s / s[-1] if s[-1] > 0 else s
    return z0 + (z1 - z0) * (1 - np.cos(np.pi * t)) / 2


def smooth_profile(z, window):
    """Rounds off grade changes with a moving average `window` samples wide, keeping both ends where they are."""
    if window < 3 or len(z) < window:
        return z
    k = np.ones(window) / window
    padded = np.concatenate([np.full(window, z[0]), z, np.full(window, z[-1])])
    out = np.convolve(padded, k, mode="same")[window:-window]
    # Pull the ends back exactly onto their nodes.
    ramp = np.clip(np.minimum(np.arange(len(z)), np.arange(len(z))[::-1]) / window, 0, 1)
    return z * (1 - ramp) + out * ramp


def grades(z, s):
    """Grade per segment, rise over run."""
    return np.diff(z) / np.maximum(np.diff(s), 1e-9)


def curvature_radius(xy):
    """Turning radius at each point, metres (inf on straights), from three-point circles."""
    r = np.full(len(xy), np.inf)
    a, b, c = xy[:-2], xy[1:-1], xy[2:]
    ab = np.linalg.norm(b - a, axis=1)
    bc = np.linalg.norm(c - b, axis=1)
    ca = np.linalg.norm(a - c, axis=1)
    cross = np.abs((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0])
    with np.errstate(divide="ignore", invalid="ignore"):
        r[1:-1] = np.where(cross > 1e-9, ab * bc * ca / (2 * cross), np.inf)
    return r
