"""Zone 4's rock crawl (world revamp phase 8A): the rock garden rebuilt as one piece of shaped rock you pick a line through.

Pure numpy (no bpy): `design(zc, outside)` makes the rock as a height field on a 5 cm grid over the zone, `mesh(field)`
turns it into the triangles that are drawn in Blender *and* felt by the tyres (src/world/rockField.ts reads the same
triangles from rock_field.bin), so what is drawn is what is felt, exactly.

The grid lies along the rock_garden road (straight): s along it from its start (descent_end), o to the left of its
centreline, metres. It covers s 21.0 to 97.8 and o -5.6 to 7.2: the track, and the apron on its left, which the rock now
fills. Down the zone, as driven from the descent (downhill, s growing):

    21-29   entry: packed dirt with the first bedrock showing through; the two lines part
    29-41   bedrock slabs: a raised slab, tilted across; the easy line takes its ramp, the hard line a diagonal ledge
    41-50   ledge staircase: three shelves down; 10 cm noses on the easy line, 22 cm square ones on the hard line
    50-61   twisting gully: a channel between rock walls that bends and tilts one way, then the other
    61-71   boulder choke: big boulders with a wide gap (easy) and a narrow one with a rock under a wheel (hard)
    71-81   crest and blind drop: a rounded rock hump; the easy line rolls down a slab, the hard line drops off a ledge
    81-93   diagonal humps: rock humps under one front wheel and the opposite rear one, the open differential's lesson
    93-98   exit: the rock sinks back under the dirt and the track

The car is a low front-wheel-drive hatchback (12 to 16 cm under the floor, approach and departure about 19 degrees, a step
of 15 cm under both front wheels or 20 cm under one is what it climbs: tests/bodyContact.test.ts, rockCrawl.test.ts),
and every size here is set from that. Heights are relative to the base `zc(s) - BASE_DROP` unless said otherwise.
"""

import math

import numpy as np

# ---------------------------------------------------------------- the grid

STEP = 0.05
S0, O0 = 21.0, -5.6
TILE = 128  # cells per mesh tile (6.4 m)
NI, NJ = 12 * TILE, 2 * TILE  # cells along and across: 76.8 x 12.8 m
S1, O1 = S0 + NI * STEP, O0 + NJ * STEP
BASE_DROP = 0.05
LIFT = 0.004  # the whole field stands this far over what is round it, as the roads do (wb/roads.LIFT)
BLEND_S, BLEND_O = 1.5, 0.8  # metres over which it meets the track (at its ends) and the land (at its sides)
SURF_LEG = 4  # cells: triangles over two surfaces are split down to legs of 20 cm
SURF_CELL = 0.1  # the surface map's cell, m
MAX_ERROR = 0.006  # the mesh is within this of the 5 cm field everywhere, m
# Surface codes in the surface map (names in surfaces.SURFACES).
ROCK, DIRT, GRAVEL = "rock", "dirt", "gravel"
SURFACE_CODES = (ROCK, DIRT, GRAVEL)

# The car (vehicle.ts, steering.ts): track, wheelbase, tyre width.
TRACK, WHEELBASE, TYRE_W = 1.53, 2.55, 0.2


def grid():
    s = S0 + STEP * np.arange(NI + 1)
    o = O0 + STEP * np.arange(NJ + 1)
    return np.meshgrid(s, o, indexing="ij")


def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _curve(points):
    """A smooth function through (s, value) points (a Catmull-Rom spline, flat beyond the ends)."""
    ps = np.array([p[0] for p in points], float)
    vs = np.array([p[1] for p in points], float)
    m = np.zeros_like(vs)
    m[1:-1] = (vs[2:] - vs[:-2]) / (ps[2:] - ps[:-2])

    def f(s):
        s = np.asarray(s, float)
        i = np.clip(np.searchsorted(ps, s) - 1, 0, len(ps) - 2)
        h = ps[i + 1] - ps[i]
        t = np.clip((s - ps[i]) / h, 0, 1)
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * vs[i + 1]
                + (t3 - t2) * h * m[i + 1])
    return f


def _window(f, s, reach, op):
    """op (np.minimum or np.maximum) of f over [s - reach, s + reach]."""
    out = f(s)
    for d in np.linspace(-reach, reach, 11):
        out = op(out, f(s + d))
    return out


# ---------------------------------------------------------------- the two lines (the car's centre, o by s)

EASY = _curve([(21.0, 0.0), (27.5, 1.9), (31.0, 2.7), (36.0, 2.9), (41.0, 2.2), (45.5, 1.4), (50.0, 0.8), (53.5, 0.2),
               (56.5, -0.4), (59.5, 0.5), (62.5, 2.0), (66.0, 3.3), (70.0, 2.9), (75.0, 1.5), (80.0, 1.7), (86.0, 2.3),
               (91.0, 1.2), (95.0, 0.2), (97.8, 0.0)])
HARD = _curve([(21.0, 0.0), (27.5, -1.6), (31.0, -2.6), (36.0, -2.7), (41.0, -2.4), (45.5, -2.4), (50.0, -1.1),
               (53.5, 0.2), (56.5, -0.4), (59.5, 0.5), (62.5, -0.6), (66.0, -1.15), (70.0, -0.85), (75.0, -1.9),
               (80.0, -2.3), (86.0, -2.0), (91.0, -1.4), (95.0, -0.2), (97.8, 0.0)])
LINES = {"easy": EASY, "hard": HARD}
# Where the gully makes the two lines one.
GULLY = (50.0, 61.0)


_GULLY = _curve([(48.0, 0.0), (50.0, 0.3), (53.5, 0.2), (56.5, -0.4), (59.5, 0.5), (62.5, 0.8), (64.0, 0.8)])


def gully_centre(s):
    return _GULLY(s)


# ---------------------------------------------------------------- noise (fixed, from a seed)

def _value_noise(S, O, scale, seed):
    """Smooth value noise in -1..1 over (s, o), features about `scale` metres."""
    rng = np.random.default_rng(seed)
    n_s = int((S1 - S0) / scale) + 4
    n_o = int((O1 - O0) / scale) + 4
    g = rng.uniform(-1, 1, (n_s, n_o))
    u = (S - S0) / scale + 1
    v = (O - O0) / scale + 1
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = u - i, v - j
    fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
    a = g[i, j] * (1 - fu) + g[i + 1, j] * fu
    b = g[i, j + 1] * (1 - fu) + g[i + 1, j + 1] * fu
    return a * (1 - fv) + b * fv


def _fbm(S, O, scale, seed, octaves=3):
    out = np.zeros_like(S)
    amp, total = 1.0, 0.0
    for k in range(octaves):
        out += amp * _value_noise(S, O, scale / 2 ** k, seed + 17 * k)
        total += amp
        amp *= 0.5
    return out / total


# ---------------------------------------------------------------- shapes

def _poly_sdf(S, O, poly):
    """Signed distance to a polygon of (s, o) points, positive inside, m."""
    p = np.asarray(poly, float)
    d = np.full(S.shape, np.inf)
    inside = np.zeros(S.shape, bool)
    for k in range(len(p)):
        (as_, ao), (bs, bo) = p[k], p[(k + 1) % len(p)]
        es, eo = bs - as_, bo - ao
        t = np.clip(((S - as_) * es + (O - ao) * eo) / (es * es + eo * eo), 0, 1)
        d = np.minimum(d, np.hypot(S - as_ - t * es, O - ao - t * eo))
        cross = ((ao > O) != (bo > O)) & (S < as_ + (O - ao) * es / (bo - ao + 1e-12))
        inside ^= cross
    return np.where(inside, d, -d)


def _nose(d, height, face):
    """A rock's edge: 0 outside, rising to `height` over `face` metres in from its outline, steep at first and rounding
    over at the top (a worn nose). `face` 0.02 is a square step; `face` = height is a 45 degree chamfer."""
    t = np.clip(d / np.maximum(face, 1e-6), 0, 1)
    return height * np.where(d <= 0, 0.0, np.sqrt(1 - (1 - t) ** 2))


def _boulder(S, O, cs, co, rs, ro, h, yaw=0.0, exp=0.55, lumps=None):
    ca, sa = math.cos(yaw), math.sin(yaw)
    u = ((S - cs) * ca + (O - co) * sa) / rs
    v = (-(S - cs) * sa + (O - co) * ca) / ro
    r2 = u * u + v * v
    if lumps is not None:
        r2 = r2 * (1 + 0.12 * lumps)
    return np.where(r2 < 1, h * np.clip(1 - r2, 0, 1) ** exp, 0.0)


def _hump(S, O, cs, co, rs, ro, h):
    """A smooth rock hump (no steep foot): cos² across both ways."""
    u = np.clip(np.abs(S - cs) / rs, 0, 1)
    v = np.clip(np.abs(O - co) / ro, 0, 1)
    return h * np.cos(0.5 * math.pi * u) ** 2 * np.cos(0.5 * math.pi * v) ** 2


def _band(O, centre, half, soft):
    """1 within `half` of `centre` across, falling to 0 over `soft` metres beyond."""
    return _smooth((half + soft - np.abs(O - centre)) / soft)


# ---------------------------------------------------------------- the relief

def _ledges(h, step, sharp):
    """Slickrock: the smooth height `h` cut into level treads `step` apart, each meeting the next up a riser that takes
    the last `sharp` (0..1) of the way: 1 is no ledge at all (the plain slope), 0.05 a square ledge with a worn nose."""
    q = h / step
    k = np.floor(q)
    f = q - k
    sharp = np.clip(sharp, 0.02, 1.0)
    r = _smooth((f - (1 - sharp)) / sharp)
    return step * (k + r)


def relief(S, O, seed=4410):
    """(rock, dirt, gravel): the rock's height over the base, the dirt's, and where loose stones lie (0..1), on the grid
    (S, O). The surface is the higher of rock and dirt."""
    rng = np.random.default_rng(seed)
    lump = _fbm(S, O, 1.6, seed + 1)
    fine = _fbm(S, O, 0.6, seed + 2)
    big = _fbm(S, O, 4.0, seed + 3, octaves=2)
    # Bent coordinates for outlines, so nothing has a ruler edge.
    Sw = S + 0.55 * _fbm(S, O, 3.0, seed + 6, octaves=2)
    Ow = O + 0.45 * _fbm(S, O, 3.0, seed + 7, octaves=2)
    easy, hard = EASY(S), HARD(S)
    body = TRACK / 2 + 0.2  # a little past the tyres' outer edges
    on_easy = _band(O, easy, body, 0.5)
    on_hard = _band(O, hard, body, 0.5)
    on_line = np.maximum(on_easy, on_hard)
    near_line = np.maximum(_band(O, easy, body + 0.45, 0.7), _band(O, hard, body + 0.45, 0.7))  # body sides' clearance
    ends = _smooth((S - 22.5) / 3.0) * _smooth((96.5 - S) / 2.5)
    # The rock's outer edge is ragged: it gives out to dirt 0.25 to 1.6 m in from the field's sides.
    edge = 0.25 + 1.35 * np.clip(0.5 + 0.9 * _fbm(S, O, 3.5, seed + 24, octaves=2), 0, 1)
    sides = _smooth((O - O0 - edge) / 0.6) * _smooth((O1 - edge - O) / 0.6)

    # ---- the slickrock: one smooth surface over 27-50 (slab up, then a staircase down), cut into ledges.
    u = Sw + 0.42 * Ow  # its contours run diagonally across the track: one front wheel meets each ledge first
    rise = 0.58 * _smooth((u - 27.5) / 6.5)  # up onto the slab (downhill: over the base, the slab is near level)
    fall = 0.55 * _smooth((u - 41.5) / 8.0)  # and down the staircase
    h0 = np.maximum(rise - fall, 0.0) + 0.04 * big
    # Rock masses off the lines: higher, lumpier, so the slab reads as a big outcrop and a wrong line runs into rock.
    mass = (0.32 + 0.22 * big + 0.1 * lump) * (1 - near_line)
    h0 = h0 + np.where(h0 > 0.02, mass * _smooth(h0 / 0.15), 0.0)
    # The easy line's first ledges are worn to ramps: it comes off an 8 % descent into the slab's foot, where a riser
    # would catch the front underside as the springs settle (rockCrawl.test.ts).
    worn = 1 - _smooth((S - 29.5) / 2.5)
    sharp = 0.1 + (0.46 + 0.4 * worn) * on_easy - 0.05 * on_hard
    # Off the lines the terraces are uneven, 11 to 21 cm and wandering, so they read as worn rock, not as stairs.
    off = 1 - near_line
    h0 = h0 + 0.07 * lump * off * _smooth(h0 / 0.1)
    step = 0.16 * (1 + 0.32 * _fbm(S, O, 2.2, seed + 21, octaves=2) * off)
    # Phase 11 (*provisional*): seen from afar the masses off the lines read as stepped pyramids, their ledges rings
    # round each dome. Real slickrock breaks along beds that dip: the ledges are cut from tilted planes (about 3 %
    # along, 2.5 % across), so they run across a mass and die out on its sides; the beds differ in thickness, and some
    # risers are worn back to slopes. None of it reaches the lines or their clearance (`off` is 0 there).
    dip = off * (0.03 * (S - 38.0) + 0.025 * O)
    step = step * (1 + 0.35 * off * _fbm(S, O, 5.0, seed + 25, octaves=2))
    worn_off = np.clip(0.5 + 1.1 * _fbm(S, O, 2.8, seed + 26, octaves=2), 0, 1)
    sharp = sharp + off * (0.08 + 0.6 * worn_off ** 2)
    slick = _ledges(h0 + dip, step, sharp) - dip + 0.012 * fine
    slick *= _smooth((u - 26.5) / 1.0) * _smooth((52.0 - u) / 1.5)
    rock = np.maximum(0.0, slick)

    # The bedrock elsewhere: low, broken rock just breaking through the dirt, more of it away from the lines.
    bed = (0.04 + 0.08 * lump + 0.05 * big) * (1 - 0.8 * on_line)
    rock = np.maximum(rock, bed)

    # ---- 50-61 twisting gully: a channel between ledgy rock walls; it bends, and its floor tilts one way then the other.
    g = gully_centre(S)
    across = O - g
    floor_half = 1.3
    tilt_g = 0.12 * np.sin((S - 50.0) / 11.0 * 2 * math.pi)  # its floor's fall across: about 5 degrees each way
    # Its floor always spans both lines, so they funnel in at its mouth and part again at its exit.
    lo = np.minimum(g - floor_half, np.minimum(_window(EASY, S, 2.5, np.minimum), _window(HARD, S, 2.5, np.minimum)) - body - 0.35)
    hi = np.maximum(g + floor_half, np.maximum(_window(EASY, S, 2.5, np.maximum), _window(HARD, S, 2.5, np.maximum)) + body + 0.35)
    wall_d = np.maximum(lo - O, O - hi) + 0.25 * _fbm(S, O, 1.2, seed + 8)
    # The walls: ridges of rock that rise in ledges from the floor's edge, crest a metre or so out and fall back to the
    # bedrock; their ends are ragged.
    out = np.clip(wall_d, 0, None)
    peak = 1.0 + 0.6 * _fbm(S, O, 2.5, seed + 10, octaves=2)
    ridge = np.where(out < peak, out / peak, np.clip(1 - (out - peak) / (1.8 + 0.8 * big), 0, 1) ** 1.5)
    # Its ledges cut from tilted beds too, away from the lines (phase 11, as the slickrock's).
    dip_w = off * (0.03 * (S - 55.0) - 0.025 * O)
    wall = _ledges(ridge * (0.6 + 0.2 * big) + dip_w, 0.15 * (1 + 0.35 * _fbm(S, O, 1.8, seed + 22, octaves=2)),
                   0.3 + off * 0.45 * worn_off ** 2) - dip_w + 0.04 * lump * (out > 0)
    in_gully = _smooth((Sw - 48.5) / 2.0) * _smooth((62.5 - Sw) / 2.0)
    chan = _smooth(-wall_d / 0.25) * _smooth((S - 49.5) / 1.0) * _smooth((61.5 - S) / 1.0)
    floor = 0.05 + tilt_g * np.clip(across / floor_half, -1, 1) + 0.01 * fine
    rock = rock * (1 - chan) + floor * chan
    rock = np.maximum(rock, np.clip(wall, 0, None) * in_gully * (out > 0))

    # ---- 61-71 boulder choke: big boulders, a 3 m gap on the easy line and a 2.3 m one on the hard line, which puts a
    # 17 cm rock under its right wheels on the way through.
    boulders = [  # (s, o, radius along, across, height, yaw)
        (66.2, 5.75, 1.4, 1.0, 1.05, 0.3), (64.2, 0.55, 0.8, 0.5, 0.7, -0.3), (68.4, 0.95, 1.05, 0.6, 0.9, 0.5),
        (66.4, -3.35, 1.15, 0.72, 1.1, 0.2), (62.6, 6.3, 0.75, 0.6, 0.6, 0.0), (69.8, -4.5, 0.85, 0.6, 0.7, 0.8),
        (63.0, -4.4, 0.75, 0.5, 0.55, -0.6), (70.6, 6.1, 0.8, 0.7, 0.65, 0.2), (61.4, -2.7, 0.5, 0.4, 0.3, 0.4),
    ]
    for (cs, co, rs, ro, h, yaw) in boulders:
        b = _boulder(S + 0.4 * (Sw - S), O + 0.4 * (Ow - O), cs, co, rs, ro, h, yaw, lumps=2.0 * lump)
        b = 0.6 * b + 0.4 * _ledges(b, 0.14, 0.45) + 0.03 * fine * (b > 0.05)
        rock = np.maximum(rock, b)
    rock = np.maximum(rock, _hump(S, O, 66.3, HARD(66.3) - TRACK / 2, 0.9, 0.42, 0.17))
    rock = np.maximum(rock, _hump(S, O, 65.0, EASY(65.0) + TRACK / 2, 1.0, 0.45, 0.14))

    # ---- 71-81 crest and blind drop: a rounded hump of rock across the whole width (radius over 10 m at its top); the
    # easy side rolls down it, the hard side meets a 20 cm ledge just past the top, angled so one front wheel drops first.
    Sc = S + 0.3 * (Sw - S) + 0.35 * np.sin(O * 0.55 + 1.0)  # bent a little, so its ledges do not run straight across
    crest = (0.4 + 0.08 * np.cos(O * 0.4)) * np.exp(-0.5 * ((Sc - 75.8) / 2.6) ** 2) + 0.03 * big
    ledge_s = 77.3 + 0.35 * (O + 2.0) + 0.15 * _fbm(S, O, 1.0, seed + 9)
    hard_side = _smooth((-0.2 - Ow) / 0.9)
    crest = crest - 0.18 * hard_side * _smooth((S - ledge_s) / 0.04) * _smooth((81.5 - S) / 3.0)
    crest = crest + np.clip(0.1 + 0.3 * big + 0.15 * lump, 0, None) * (1 - near_line) * _smooth(crest / 0.2)  # rock masses beside the lines
    crest = _ledges(np.clip(crest, 0, None), 0.16, 0.6 + 0.4 * near_line)
    Se = S + 1.3 * _fbm(S, O, 2.2, seed + 23, octaves=2)  # its ends wander
    crest *= _smooth((Se - 70.5) / 1.8) * _smooth((82.0 - Se) / 1.5)
    rock = np.maximum(rock, crest + 0.01 * fine)

    # ---- 81-93 diagonal humps: under one front wheel and, a wheelbase on, the opposite rear one, so one wheel climbs
    # while its diagonal opposite hangs: the open differential's lesson. 14 cm on the easy line, 19 cm on the hard line.
    for line, h in ((EASY, 0.13), (HARD, 0.19)):
        side = 1
        for s0 in (82.5, 86.8) if line is EASY else (82.5, 86.8, 91.0):  # the easy line bends for the exit by 91
            for ds, sd in ((0.0, side), (WHEELBASE, -side)):
                cs = s0 + ds
                if cs <= 93.5:
                    rock = np.maximum(rock, _hump(S, O, cs, line(cs) + sd * TRACK / 2, 0.85, 0.42, h))
            side = -side
    # Outcrops beside the humps' lines.
    rock = np.maximum(rock, (0.15 + 0.25 * big + 0.1 * lump) * (1 - near_line) * _smooth((S - 81.0) / 2) * _smooth((94.5 - S) / 2))

    rock *= ends * sides

    # Dirt: what has washed in between the rocks, packed by the wheels; a little lower where the wheels run.
    dirt = 0.02 + 0.02 * fine + 0.015 * lump
    for line in (EASY, HARD):
        for side in (-1, 1):
            dirt -= 0.02 * _band(O, line(S) + side * TRACK / 2, 0.12, 0.2) * ends
    # Loose stones: small ones lying in the low spots between the rocks (felt, as everything here).
    low = rock < dirt + 0.01
    n = 900
    ps = rng.uniform(S0 + 2, S1 - 2, n)
    po = rng.uniform(O0 + 1, O1 - 1, n)
    rr = rng.uniform(0.07, 0.16, n)
    hh = rr * rng.uniform(0.35, 0.55, n)
    stones = np.zeros_like(S)
    for k in range(n):
        i0, i1 = int((ps[k] - rr[k] - S0) / STEP), int((ps[k] + rr[k] - S0) / STEP) + 2
        j0, j1 = int((po[k] - rr[k] - O0) / STEP), int((po[k] + rr[k] - O0) / STEP) + 2
        sub = (slice(max(i0, 0), i1), slice(max(j0, 0), j1))
        if not low[sub].all():
            continue
        d2 = ((S[sub] - ps[k]) ** 2 + (O[sub] - po[k]) ** 2) / rr[k] ** 2
        stones[sub] = np.maximum(stones[sub], hh[k] * np.sqrt(np.clip(1 - d2, 0, 1)))
    gravel = np.clip((_fbm(S, O, 2.2, seed + 5) + 0.1) * 3, 0, 1) * low
    dirt = dirt + stones * gravel.clip(0.3, 1)
    return rock, dirt, gravel


# ---------------------------------------------------------------- the field

class Field:
    """The rock as heights on the grid (absolute, m), with its surface map and its frame in the world."""

    def __init__(self, z, surface, origin, t):
        self.z = z  # (NI + 1, NJ + 1)
        self.surface = surface  # (ns, no) codes into SURFACE_CODES, SURF_CELL apart from (S0, O0)
        self.origin = np.asarray(origin, float)  # world xy of (s 0, o 0)
        self.t = np.asarray(t, float) / np.linalg.norm(t)
        self.left = np.array([-self.t[1], self.t[0]])

    def world(self, s, o):
        return self.origin + self.t * np.asarray(s, float)[..., None] + self.left * np.asarray(o, float)[..., None]

    def local(self, x, y):
        d = np.stack([np.asarray(x, float) - self.origin[0], np.asarray(y, float) - self.origin[1]], -1)
        return d @ self.t, d @ self.left

    def height(self, s, o):
        """The field at (s, o) as the mesh's triangles would give it, if every cell were split (the mesh is within
        MAX_ERROR of this): each cell split along its (i, j)-(i+1, j+1) diagonal."""
        u = (np.asarray(s, float) - S0) / STEP
        v = (np.asarray(o, float) - O0) / STEP
        i = np.clip(np.floor(u).astype(int), 0, NI - 1)
        j = np.clip(np.floor(v).astype(int), 0, NJ - 1)
        fu, fv = np.clip(u - i, 0, 1), np.clip(v - j, 0, 1)
        z = self.z
        z00, z10, z01, z11 = z[i, j], z[i + 1, j], z[i, j + 1], z[i + 1, j + 1]
        return np.where(fu >= fv, z00 + fu * (z10 - z00) + fv * (z11 - z10), z00 + fv * (z01 - z00) + fu * (z11 - z01))


_RELIEF = {}


def relief_grid():
    """relief() on the grid, made once."""
    if "grid" not in _RELIEF:
        S, O = grid()
        _RELIEF["grid"] = relief(S, O)
    return _RELIEF["grid"]


def lowest_near(zc, reach):
    """A function (s, o) -> the rock's lowest within `reach` m (absolute, before it is blended into what is round it):
    for keeping the land under it."""
    rock, dirt, _ = relief_grid()
    m = np.maximum(rock, dirt)
    k = int(round(reach / STEP))
    for axis in (0, 1):
        out = m.copy()
        d = 1
        while d <= k:
            sh = min(d, k - d + 1)
            a = np.minimum(np.roll(out, sh, axis), np.roll(out, -sh, axis))
            out = np.minimum(out, a)
            d += sh
        m = out

    def low(s, o):
        i = np.clip(np.round((np.asarray(s, float) - S0) / STEP).astype(int), 0, NI)
        j = np.clip(np.round((np.asarray(o, float) - O0) / STEP).astype(int), 0, NJ)
        return zc(np.asarray(s, float)) - BASE_DROP + m[i, j]
    return low


def design(zc, outside, origin, t):
    """The field. `zc(s)`: the road's centreline height; `outside(s, o)`: what the tyre stands on where the field ends
    (the track at its ends, the land at its sides), both vectorised; `origin`, `t`: the road's start and direction."""
    S, O = grid()
    rock, dirt, gravel = relief_grid()
    base = zc(S) - BASE_DROP
    inner = base + np.maximum(rock, dirt)
    # Meets what is round it: over BLEND_S at its ends, BLEND_O at its sides.
    w = _smooth(np.minimum((S - S0) / BLEND_S, (S1 - S) / BLEND_S)) * _smooth(np.minimum((O - O0) / BLEND_O, (O1 - O) / BLEND_O))
    out = outside(S, O)
    z = out + w * (inner - out) + LIFT
    # The surface map: rock where the rock stands over the dirt, gravel where loose stones lie, packed dirt elsewhere.
    ns, no = int(round((S1 - S0) / SURF_CELL)), int(round((O1 - O0) / SURF_CELL))
    k = int(round(SURF_CELL / STEP))
    cs = (np.arange(ns) * k + k // 2)
    co = (np.arange(no) * k + k // 2)
    r, d, gv, ww = rock[np.ix_(cs, co)], dirt[np.ix_(cs, co)], gravel[np.ix_(cs, co)], w[np.ix_(cs, co)]
    surface = np.where(r > d + 0.005, 0, np.where(gv > 0.5, 2, 1)).astype(np.uint8)
    surface[ww < 0.5] = 1
    return Field(z, surface, origin, t)


# ---------------------------------------------------------------- the mesh: right-angled triangles, refined where needed

_TREE = {}


def _tree(size):
    """Each triangle of the binary tree over a (size+1)^2 tile (RTIN): its corners a and b (the hypotenuse), by index."""
    if size in _TREE:
        return _TREE[size]
    n = size * size * 2 - 2
    coords = np.zeros((n, 4), np.int32)
    for i in range(n):
        tid = i + 2
        ax = ay = bx = by = cx = cy = 0
        if tid & 1:
            bx = by = cx = size
        else:
            ax = ay = cy = size
        while True:
            tid >>= 1
            if tid <= 1:
                break
            mx, my = (ax + bx) >> 1, (ay + by) >> 1
            if tid & 1:
                bx, by, ax, ay = ax, ay, cx, cy
            else:
                ax, ay, bx, by = bx, by, cx, cy
            cx, cy = mx, my
        coords[i] = (ax, ay, bx, by)
    level = np.floor(np.log2(np.arange(n) + 2)).astype(np.int32)
    _TREE[size] = (coords, level, n - size * size)
    return _TREE[size]


def _errors(tile, forced=None, surf=None):
    """RTIN errors over a square tile of heights ((size+1)^2): the most any point under each split would be off.
    `forced`: points that must be in the mesh (given an infinite error, which reaches every triangle above them).
    `surf`: the surface at each point (rock or not); a triangle whose legs are SURF_LEG cells or more and that lies
    over both is split too, so the rock is drawn where it is (each triangle takes one material)."""
    size = tile.shape[0] - 1
    coords, level, parents = _tree(size)
    err = np.zeros(tile.shape)
    ax, ay, bx, by = coords.T
    mx, my = (ax + bx) >> 1, (ay + by) >> 1
    cx, cy = mx + my - ay, my + ax - mx
    mid = np.abs((tile[ax, ay] + tile[bx, by]) / 2 - tile[mx, my])
    if forced is not None:
        mid = np.where(forced[mx, my], np.inf, mid)
    lx, ly = (ax + cx) >> 1, (ay + cy) >> 1
    rx, ry = (bx + cx) >> 1, (by + cy) >> 1
    if surf is not None:
        k = surf[ax, ay]
        mixed = (surf[bx, by] != k) | (surf[cx, cy] != k) | (surf[mx, my] != k) | (surf[lx, ly] != k) | (surf[rx, ry] != k)
        mixed |= (surf[(ax + mx) >> 1, (ay + my) >> 1] != k) | (surf[(bx + mx) >> 1, (by + my) >> 1] != k)
        leg = np.maximum(np.abs(ax - cx), np.abs(ay - cy))
        mid = np.where(mixed & (leg >= SURF_LEG), np.inf, mid)
    idx = np.arange(len(coords))
    for lv in range(level.max(), level.min() - 1, -1):
        sel = idx[level == lv]
        e = mid[sel]
        par = sel < parents
        e = np.where(par, np.maximum.reduce([e, err[lx[sel], ly[sel]], err[rx[sel], ry[sel]]]), e)
        np.maximum.at(err, (mx[sel], my[sel]), e)
    return err


def _extract(err, size, max_error):
    tris = []
    stack = [(0, 0, size, size, size, 0), (size, size, 0, 0, 0, size)]
    while stack:
        ax, ay, bx, by, cx, cy = stack.pop()
        mx, my = (ax + bx) >> 1, (ay + by) >> 1
        if abs(ax - cx) + abs(ay - cy) > 1 and err[mx, my] > max_error:
            stack.append((cx, cy, ax, ay, mx, my))
            stack.append((bx, by, cx, cy, mx, my))
        else:
            tris.append((ax, ay, bx, by, cx, cy))
    return tris


def mesh(field, max_error=MAX_ERROR):
    """The field as triangles, within `max_error` of it: tiles of TILE cells, each refined as an RTIN, joined crack-free
    (each tile is made to keep every vertex its neighbours have on their shared border, until none adds any). Returns
    (ij, z, tris): each vertex's grid index (i along, j across), its height, and the triangles (anticlockwise from above)."""
    z = field.z
    nti, ntj = NI // TILE, NJ // TILE
    keys = [(ti, tj) for ti in range(nti) for tj in range(ntj)]
    # Rock or not at every grid point (nearest surface cell), for the triangles over the rock's edge (each is drawn
    # as rock or as dirt).
    ci = np.clip((np.arange(NI + 1) * STEP / SURF_CELL).astype(int), 0, field.surface.shape[0] - 1)
    cj = np.clip((np.arange(NJ + 1) * STEP / SURF_CELL).astype(int), 0, field.surface.shape[1] - 1)
    sg = (field.surface[ci[:, None], cj[None, :]] == SURFACE_CODES.index(ROCK)).astype(np.int8)
    # And the lines' wheel tracks, worn on the dirt and black with rubber on the rock (drawn per vertex): their edges
    # are split as well, or the wear spreads over a triangle metres wide.
    S, O = grid()
    for line in LINES.values():
        for side in (-1, 1):
            sg += 2 * (np.abs(O - (line(S) + side * TRACK / 2)) < 0.14).astype(np.int8)
    sub = lambda a, i0, j0: a[i0:i0 + TILE + 1, j0:j0 + TILE + 1]
    errs = {k: _errors(sub(z, k[0] * TILE, k[1] * TILE), None, sub(sg, k[0] * TILE, k[1] * TILE)) for k in keys}
    tris = {}
    forced = {k: np.zeros((TILE + 1, TILE + 1), bool) for k in keys}
    for _ in range(12):
        for k in keys:
            tris[k] = _extract(errs[k], TILE, max_error)
        # Every tile's border vertices, in global grid indices.
        gi_lines, gj_lines = {}, {}
        for (ti, tj), ts in tris.items():
            i0, j0 = ti * TILE, tj * TILE
            for t in ts:
                for x, y in ((t[0], t[1]), (t[2], t[3]), (t[4], t[5])):
                    if x in (0, TILE):
                        gi_lines.setdefault(i0 + x, set()).add(j0 + y)
                    if y in (0, TILE):
                        gj_lines.setdefault(j0 + y, set()).add(i0 + x)
        changed = False
        for (ti, tj) in keys:
            i0, j0 = ti * TILE, tj * TILE
            f = np.zeros((TILE + 1, TILE + 1), bool)
            for x in (0, TILE):
                for gj in gi_lines.get(i0 + x, ()):
                    if j0 <= gj <= j0 + TILE:
                        f[x, gj - j0] = True
            for y in (0, TILE):
                for gi in gj_lines.get(j0 + y, ()):
                    if i0 <= gi <= i0 + TILE:
                        f[gi - i0, y] = True
            if (f & ~forced[(ti, tj)]).any():
                forced[(ti, tj)] |= f
                errs[(ti, tj)] = _errors(sub(z, i0, j0), forced[(ti, tj)], sub(sg, i0, j0))
                changed = True
        if not changed:
            break
    else:
        raise RuntimeError("rock_crawl.mesh: the tiles' borders did not settle")
    index = {}
    ij = []
    out = []
    for (ti, tj), ts in tris.items():
        i0, j0 = ti * TILE, tj * TILE
        for (ax, ay, bx, by, cx, cy) in ts:
            p = [(i0 + ax, j0 + ay), (i0 + bx, j0 + by), (i0 + cx, j0 + cy)]
            if (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) < 0:
                p = [p[0], p[2], p[1]]
            ids = []
            for gi, gj in p:
                key = gi * (NJ + 1) + gj
                if key not in index:
                    index[key] = len(ij)
                    ij.append((gi, gj))
                ids.append(index[key])
            out.append(ids)
    ij = np.array(ij, np.int32)
    return ij, z[ij[:, 0], ij[:, 1]], np.array(out, np.int32)


def surface_at(field, s, o):
    """Surface code index at (s, o), nearest cell."""
    c = np.clip(((np.asarray(s, float) - S0) / SURF_CELL).astype(int), 0, field.surface.shape[0] - 1)
    r = np.clip(((np.asarray(o, float) - O0) / SURF_CELL).astype(int), 0, field.surface.shape[1] - 1)
    return field.surface[c, r]


# ---------------------------------------------------------------- the file

def pack(field, ij, zz, tris):
    """rock_field.bin's bytes (zlib) and its header for features.json. Little-endian: vertices as uint16 i, j and height
    (mm over `z0`), then triangles as uint32 index triples, then the surface map as uint8 rows along s."""
    import zlib
    z0 = float(np.floor(zz.min() * 1000) / 1000)
    q = np.round((zz - z0) * 1000).astype("<u2")
    v = np.column_stack([ij[:, 0].astype("<u2"), ij[:, 1].astype("<u2"), q]).astype("<u2")
    body = v.tobytes() + tris.astype("<u4").tobytes() + field.surface.astype(np.uint8).tobytes()
    header = {
        "kind": "rock_field", "zone": 4, "file": "rock_field.bin",
        "origin": [round(float(field.origin[0]), 6), round(float(field.origin[1]), 6)],
        "along": [round(float(field.t[0]), 9), round(float(field.t[1]), 9)],
        "s0": S0, "o0": O0, "step": STEP, "cells": [NI, NJ], "z0": z0, "zstep": 0.001,
        "outline": [[round(float(c), 3) for c in field.world(a, b)] for a, b in ((S0, O0), (S1, O0), (S1, O1), (S0, O1))],
        "vertices": int(len(ij)), "triangles": int(len(tris)),
        "surfaces": list(SURFACE_CODES), "surface_cell": SURF_CELL, "surface_size": list(field.surface.shape),
        "note": "The rock crawl's surface: these triangles are drawn (RockGarden_field) and felt. Inside its rectangle it is "
                "the ground; vertex (i, j) is at origin + along * (s0 + i * step) + left * (o0 + j * step), left = along turned 90 deg anticlockwise",
    }
    return zlib.compress(body, 9), header


def line_points(field, name, length, ds=0.5):
    """The `name` line ('easy' or 'hard') as world xy every `ds` m of s over the whole road (on the centreline off the
    field), for the tests' autodrive and the markers."""
    s = np.append(np.arange(0.0, length, ds), length)
    o = np.where((s > S0) & (s < S1), LINES[name](np.clip(s, S0, S1)), 0.0)
    return np.round(field.world(s, o), 3)
