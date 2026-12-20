"""The Aster's skin as mathematics: no meshes here, only where the body and the cabin are.

Blender's axes, in metres: the car faces -Y, its left is +X, Z is up.

The body is a run of cross-sections from nose to tail. A point on it has two numbers:

- p, the station along the car. Between the rounded ends it is simply y. Over the last ROUND metres at each end the
  section shrinks on a quarter ellipse, so the sides and the bonnet turn smoothly into the flat of the nose and tail;
- v, round the right half of the section, from 0 (floor centre) to 9 (top centre). Lamps, doors and trim are placed by v.

Three things shape it after that:

- `warp` slides points along the car: the nose and tail are bowed in plan, and lean;
- `sculpt_side` moves the sides in or out: the shoulder crease, the hollow in the doors, the haunch over the rear wheel;
- `sculpt_top` lifts the bonnet between its two creases.

Every curve has a continuous second derivative, so reflections run over the body without a kink.
"""
import math
from functools import lru_cache

import numpy as np
from mathutils import Vector

NOSE_END, TAIL_END = -2.055, 2.026  # the stations where the flat of the nose and tail begins


class Curve:
    """A cubic spline through (xs, ys), straight at its ends."""

    def __init__(self, xs, ys):
        self.xs, self.ys = xs, ys
        n = len(xs)
        h = [b - a for a, b in zip(xs, xs[1:])]
        diag, rhs, upper = [1.0] * n, [0.0] * n, [0.0] * n
        for i in range(1, n - 1):
            lower = h[i - 1]
            full = 2 * (h[i - 1] + h[i])
            r = 6 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1])
            diag[i] = full - lower * upper[i - 1]
            upper[i] = h[i] / diag[i]
            rhs[i] = (r - lower * rhs[i - 1]) / diag[i]
        self.m = [0.0] * n
        for i in range(n - 2, 0, -1):
            self.m[i] = rhs[i] - upper[i] * self.m[i + 1]

    def __call__(self, x):
        xs, ys, m = self.xs, self.ys, self.m
        x = min(max(x, xs[0]), xs[-1])
        i = 0
        while i < len(xs) - 2 and x > xs[i + 1]:
            i += 1
        h = xs[i + 1] - xs[i]
        a, b = (xs[i + 1] - x) / h, (x - xs[i]) / h
        return a * ys[i] + b * ys[i + 1] + ((a**3 - a) * m[i] + (b**3 - b) * m[i + 1]) * h * h / 6


def ease(a, b, x):
    """0 below a, 1 above b, and smooth to the second derivative between them."""
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * t * (t * (6 * t - 15) + 10)


def solve(function, low, high, target):
    """Bisection for a function that is monotonic between low and high."""
    rising = function(high) > function(low)
    for _ in range(30):
        mid = (low + high) / 2
        if (function(mid) < target) == rising:
            low = mid
        else:
            high = mid
    return (low + high) / 2


# --- body sections ----------------------------------------------------------------------------

# station        nose                                                         tail
BODY_Y =        [-2.055, -1.85, -1.45, -0.90, 0.00, 0.90, 1.45, 1.85, 2.026]
BODY_W = Curve(BODY_Y, [0.862, 0.870, 0.877, 0.880, 0.877, 0.880, 0.880, 0.873, 0.860])  # half width
BODY_TOP = Curve(BODY_Y, [0.918, 0.938, 0.968, 0.992, 1.005, 1.028, 1.040, 1.040, 1.030])
BODY_SHOULDER = Curve(BODY_Y, [0.872, 0.888, 0.916, 0.940, 0.957, 0.980, 0.995, 1.000, 0.992])
BODY_BOTTOM = Curve(BODY_Y, [0.235, 0.212, 0.210, 0.210, 0.210, 0.210, 0.225, 0.270, 0.310])
BODY_V = 9  # the top centre

# How far the section has shrunk where it meets the flat of the nose or tail, and over what length.
ROUND = {"length": (0.160, 0.105), "side": (0.098, 0.064), "top": (0.040, 0.030), "bottom": (0.045, 0.040)}


def _end(p):
    """Which end p is rounded at (0 nose, 1 tail, None between), and the angle round the quarter ellipse: 0 at the
    flat, 90 degrees where the rounding is over."""
    for end, inside in enumerate((p - NOSE_END, TAIL_END - p)):
        length = ROUND["length"][end]
        if inside < length:
            return end, max(inside, 0.0) / length * math.pi / 2
    return None, 0.0


def along(p):
    """The section's place along the car, before the warp."""
    end, angle = _end(p)
    if end is None:
        return p
    length = ROUND["length"][end]
    return NOSE_END + length * (1 - math.cos(angle)) if end == 0 else TAIL_END - length * (1 - math.cos(angle))


def _inverse(n, level_start, level_end):
    """The inverse of the spline's matrix for n points on a section, level or straight at each end."""
    rows = np.zeros((n, n))
    for i in range(1, n - 1):
        rows[i, i - 1:i + 2] = (1, 4, 1)
    rows[0, :2] = (2, 1) if level_start else (1, 0)
    rows[-1, -2:] = (1, 2) if level_end else (0, 1)
    return np.linalg.inv(rows).tolist()


_SOLVED = {(n, a, b): _inverse(n, a, b) for n in (5, 10) for a in (False, True) for b in (False, True)}


def _fit(points, level_start):
    """Second derivatives of a smooth curve through a section's points. It is level where it crosses the centre line:
    the two halves meet there without a crease."""
    n = len(points)
    out = []
    for axis, (start, end) in enumerate(((False, False), (level_start, True))):
        c = [p[axis] for p in points]
        d = [0.0] + [6 * (c[i + 1] - 2 * c[i] + c[i - 1]) for i in range(1, n - 1)] + [0.0]
        if start:
            d[0] = 6 * (c[1] - c[0])
        if end:
            d[-1] = 6 * (c[-2] - c[-1])
        out.append([sum(a * b for a, b in zip(row, d)) for row in _SOLVED[n, start, end]])
    return out


def _at(points, second, v):
    n = len(points)
    v = min(max(v, 0.0), n - 1.0)
    i = min(int(v), n - 2)
    b = v - i
    a = 1 - b
    return tuple(a * points[i][k] + b * points[i + 1][k]
                 + ((a**3 - a) * second[k][i] + (b**3 - b) * second[k][i + 1]) / 6 for k in (0, 1))


@lru_cache(maxsize=65536)
def _section(p):
    end, angle = _end(p)
    y = along(p)
    w, top, shoulder, bottom = BODY_W(y), BODY_TOP(y), BODY_SHOULDER(y), BODY_BOTTOM(y)
    if end is not None:
        shrink = 1 - math.sin(angle)
        w -= ROUND["side"][end] * shrink
        top -= ROUND["top"][end] * shrink
        shoulder -= ROUND["top"][end] * shrink
        bottom += ROUND["bottom"][end] * shrink
    height, crown = shoulder - bottom, top - shoulder
    points = [
        (0.0, bottom), (0.80 * w, bottom), (0.955 * w, bottom + 0.06 * height / 0.65),
        (0.993 * w, bottom + 0.34 * height), (w, bottom + 0.63 * height),
        (0.974 * w, shoulder - 0.08 * height), (0.915 * w, shoulder),
        (0.76 * w, shoulder + 0.62 * crown), (0.45 * w, shoulder + 0.92 * crown), (0.0, top),
    ]
    return points, _fit(points, True)


def body_section(p, v):
    """The bare section, before the warp and the sculpting: (half width, height)."""
    return _at(*_section(p), v)


# --- shape along the car: the bowed nose and tail -----------------------------------------------

def _above(d, radius):
    """d where it is positive and 0 where it is not, with the corner rounded."""
    return (d + math.sqrt(d * d + radius * radius)) / 2


def nose_back(x, z):
    """How far the nose's face lies behind its foremost point: nearly flat in the middle and swept back at the corners;
    a bumper that stands out, with the light band and the bonnet's edge set back above it."""
    a = abs(x) / 0.80
    plan = 0.024 * a**2 + 0.078 * a**6
    shelf = 0.020 * ease(0.690, 0.735, z) * (1 - ease(0.48, 0.74, abs(x)))  # it dies away before the corner
    lean = 0.060 * _above(z - 0.52, 0.05) + 0.14 * _above(z - 0.735, 0.02)
    tuck = 0.35 * _above(0.35 - z, 0.03)  # in again under the bumper
    return plan + shelf + lean + tuck


TAIL_CREASE = 0.78  # the crease across the tailgate


def tail_back(x, z):
    """How far the tail's face lies ahead of its rearmost point: a bumper, then the tailgate 24 mm in from it, out to a
    crease, and leaning forward above that."""
    plan = 0.048 * (abs(x) / 0.80) ** 2.4
    step = 0.024 * ease(0.585, 0.625, z) - 0.010 * ease(0.625, TAIL_CREASE, z)
    bumper = step * (1 - 0.8 * ease(0.60, 0.80, abs(x)))
    lean = 0.17 * _above(z - TAIL_CREASE, 0.006)
    tuck = 0.30 * _above(0.40 - z, 0.03)
    return plan + bumper + lean + tuck


NOSE_FADE, TAIL_FADE = (-2.0, -1.66), (1.66, 1.98)  # where the bow and lean run out


def warp(p, x, z):
    if p < NOSE_FADE[1]:
        return nose_back(x, z) * (1 - ease(*NOSE_FADE, p))
    if p > TAIL_FADE[0]:
        return -tail_back(x, z) * ease(*TAIL_FADE, p)
    return 0.0


# --- sculpting -------------------------------------------------------------------------------

def crease_z(p):
    """Height of the shoulder crease, from the headlamp up to the tail lamp."""
    return _CREASE(p)


_CREASE = Curve([-2.055, -1.45, -0.50, 0.60, 1.50, 2.026], [0.812, 0.842, 0.874, 0.900, 0.920, 0.924])


def _ridge(d, below, above, radius):
    """A ridge 1 high at d = 0: it rises over `below` metres, falls over `above`, and its top has a small radius."""
    r = math.sqrt(d * d + radius * radius)
    up, down = (r - d) / 2, (r + d) / 2  # distance below and above the line, rounded at the line
    return math.exp(-up / below - down / above)


def sculpt_side(p, z):
    """How far the side stands out (or in, negative) from the bare section."""
    ends = ease(NOSE_END, NOSE_END + 0.16, p) * (1 - ease(TAIL_END - 0.10, TAIL_END, p))
    crease = 0.0205 * ends * _ridge(z - crease_z(p), 0.066, 0.050, 0.004)
    doors = ease(-1.00, -0.40, p) * (1 - ease(0.40, 0.98, p))
    hollow = -0.0100 * doors * math.exp(-(((z - 0.590 - 0.05 * p) / 0.115) ** 2))  # rises towards the rear
    haunch = 0.0080 * math.exp(-(((p - 1.31) / 0.34) ** 2)) * math.exp(-(((z - 0.74) / 0.13) ** 2))
    return crease + hollow + haunch


def bonnet_crease_x(p):
    """The bonnet's creases run from the windscreen's corners forward and out to the ends of the light band."""
    return 0.455 + 0.075 * min(max((-0.9 - p) / 1.15, 0.0), 1.0)


def sculpt_top(p, x):
    """The bonnet is raised between its two creases."""
    if p > -0.5:
        return 0.0
    d = abs(x) - bonnet_crease_x(p)
    fade = 1 - ease(-0.86, -0.55, p)
    fade *= ease(NOSE_END, NOSE_END + 0.16, p)
    return 0.0090 * fade * _ridge(d, 0.16, 0.032, 0.004)


# --- points on the body ------------------------------------------------------------------------

def body_point(p, v, side=1):
    x, z = body_section(p, v)
    if 1.0 < v < 7.0:
        x += sculpt_side(p, z) * ease(1.0, 2.2, v) * (1 - ease(6.0, 7.0, v))
    if v > 6.0:
        z += sculpt_top(p, x) * ease(6.0, 6.8, v)
    return Vector((side * x, along(p) + warp(p, x, z), z))


def _station(y, x, z):
    """The station whose point at (x, z) lies at y along the car."""
    if NOSE_FADE[1] < y < TAIL_FADE[0]:
        return y
    low, high = (NOSE_END, NOSE_FADE[1]) if y < 0 else (TAIL_FADE[0], TAIL_END)
    return solve(lambda p: along(p) + warp(p, x, z), low, high, y)


@lru_cache(maxsize=65536)
def v_at_z(p, z):
    """Section parameter on the body side at height z."""
    if z <= body_section(p, 1.0)[1]:
        return 1.0
    return solve(lambda v: body_section(p, v)[1], 1.0, 6.0, z)


@lru_cache(maxsize=65536)
def v_at_x(p, x):
    """Section parameter on the upper surface at half width x."""
    return solve(lambda v: body_section(p, v)[0], 6.0, BODY_V, x)


def top_z(y, x):
    """Height of the body's upper surface at (x, y)."""
    p = _station(y, abs(x), BODY_TOP(y))
    return body_point(p, v_at_x(p, abs(x))).z


def station_at(y, z):
    """The station whose point on the side at height z lies at y along the car."""
    return _station(y, BODY_W(y), z)


def side_x(y, z):
    """Half width of the body side at height z."""
    p = _station(y, BODY_W(y), z)
    return body_point(p, v_at_z(p, z)).x


# --- the flat of the nose and tail ---------------------------------------------------------------

def face_y(end, x, z):
    """Where the nose (0) or tail (1) face is at (x, z)."""
    return NOSE_END + nose_back(x, z) if end == 0 else TAIL_END - tail_back(x, z)


def face_point(end, x, z, side=1):
    return Vector((side * x, face_y(end, x, z), z))


def face_rim(end, v):
    """The edge of the face, where it meets the rounded end of the body: (half width, height)."""
    q = body_point((NOSE_END, TAIL_END)[end], v)
    return q.x, q.z


def face_half(end, z):
    """Half width of the face at height z."""
    return face_rim(end, v_at_z((NOSE_END, TAIL_END)[end], z))[0]


def face_top(end, x):
    """Height of the face's upper edge at half width x."""
    p = (NOSE_END, TAIL_END)[end]
    return face_rim(end, v_at_x(p, min(abs(x), body_section(p, 6.0)[0])))[1]


def rim_levels(end, low_x, bottom, top):
    """Where the rows of the panels round the face meet its edge, as shares of the face's own width or height: along its
    bottom, up its sides, along its top."""
    p = (NOSE_END, TAIL_END)[end]
    top_x = face_rim(end, 6.0)[0]
    levels = [0.2 * i for i in range(46)]
    down = [face_rim(end, v)[0] / low_x for v in levels if 1.0 <= v < 2.0]
    up = [(body_section(p, v)[1] - bottom) / (top - bottom) for v in levels if 2.0 < v < 6.0]
    over = [face_rim(end, v)[0] / top_x for v in levels if v > 6.0]
    return down, [u for u in up if 0 < u < 1], over


# --- cabin -----------------------------------------------------------------------------------

CABIN_END = 1.945  # the foot of the rear window
CABIN_Y =             [-0.90, -0.55, -0.20, 0.25, 0.85, 1.35, 1.70, CABIN_END]
CABIN_BASE_W = Curve(CABIN_Y, [0.775, 0.786, 0.795, 0.801, 0.801, 0.792, 0.770, 0.740])
CABIN_ROOF_W = Curve(CABIN_Y, [0.735, 0.675, 0.632, 0.618, 0.618, 0.616, 0.618, 0.650])
CABIN_V = 4  # v = 0 is the belt line, v = 2 the roof edge, v = 4 the roof centre


def _lower(a, b, blend):
    """The lower of two lines, running smoothly from one to the other."""
    return (a + b - math.sqrt((a - b) ** 2 + blend * blend)) / 2


def cabin_roof(y):
    """The car's outline along its centre line: windscreen, roof, rear window."""
    d = y + 0.90
    screen = 0.992 + 0.665 * d - 0.062 * d * d
    roof = 1.540 - 0.026 * (y - 0.25) ** 2
    rear = 1.068 + 1.50 * (CABIN_END - y)
    return _lower(_lower(screen, roof, 0.07), rear, 0.05)


@lru_cache(maxsize=65536)
def _cabin_section(y):
    base_w, roof_w, roof = CABIN_BASE_W(y), CABIN_ROOF_W(y), cabin_roof(y)
    base = BODY_SHOULDER(y) - 0.015
    rise = max(roof - base, 0.02)
    points = [
        (base_w, base), (base_w + (roof_w - base_w) * 0.45, base + 0.52 * rise),
        (roof_w, base + 0.910 * rise), (roof_w * 0.72, base + 0.980 * rise), (0.0, base + rise),
    ]
    return points, _fit(points, False)


def cabin_point(y, v, side=1):
    """A point on the cabin. The rear window is bowed, like the tail under it: its edges lie ahead of its middle."""
    x, z = _at(*_cabin_section(y), v)
    return Vector((side * x, y - 0.055 * (x / 0.72) ** 2 * ease(1.30, CABIN_END, y), z))
