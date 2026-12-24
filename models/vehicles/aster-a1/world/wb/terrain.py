"""The island's ground as a height grid: land shaped round the roads, the coast, banks and ditches.

Pure numpy, no bpy. One metre per cell, so road shoulders, ditches and the cut-and-fill banks beside the
roads are actually in the ground, not painted on. docs/TEST_DRIVE.md section 3.4.
"""

import heapq
import math

import numpy as np

from . import areas, layout

CELL = 1.0
HALF = 620.0  # the grid covers ±HALF; the coast is near ±560, so the grid's edge is under the sea
COARSE = 8.0  # cell of the smooth "where the land wants to be" field
BLEND_MAX = 45.0  # widest cut or fill bank beside a road, metres
SLOPE = 1.6  # banks fall 1 m for every 1.6 m out (about 32°), steeper only where there is no room
UNDER = 0.25  # the ground under a road surface sits this far below it, out of sight
VERGE_STEP = 0.07  # metres the land beside a road lies below its shoulder's edge
CLIFF = 2.2  # steepest ground anywhere, rise over run (about 65°): sea cliffs below the ridge road
SHEER = 3.2  # steepest rock face once it is broken up (about 73°)
RELIEF_FROM = 12.0  # metres beyond a road's edge where the land's own shape begins; nearer, the verge stays clean
SEPARATE = 30.0  # metres along a road before it counts as another stretch of road (a hairpin's other leg)
WAY_OUT = 0.2  # steepest climb out of a hollow on the open land, rise over run (about 11°): what the car climbs on mud,
#                the land's least grip (task 10 phase 1, provisional)
WAY_OUT_BANK = 0.4  # the same on the roads' banks, out to the shoulder: what a tyre climbs on rock (task 10 phase 1, *provisional*)


# ---------------------------------------------------------------- noise

def _perm(seed):
    p = np.random.default_rng(seed).permutation(256)
    return np.concatenate([p, p])


def perlin(x, y, seed):
    """2-D gradient noise, about -0.7..0.7, one feature per unit."""
    p = _perm(seed)
    x0 = np.floor(x)
    y0 = np.floor(y)
    xf, yf = x - x0, y - y0
    xi = x0.astype(np.int64) & 255
    yi = y0.astype(np.int64) & 255

    def grad(ix, iy, dx, dy):
        a = p[p[ix] + iy] * (2 * math.pi / 256)
        return np.cos(a) * dx + np.sin(a) * dy

    fade = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    u, v = fade(xf), fade(yf)
    n00 = grad(xi, yi, xf, yf)
    n10 = grad(xi + 1, yi, xf - 1, yf)
    n01 = grad(xi, yi + 1, xf, yf - 1)
    n11 = grad(xi + 1, yi + 1, xf - 1, yf - 1)
    return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v


def fbm(x, y, seed, octaves=5, lacunarity=2.0, gain=0.5):
    total = np.zeros_like(x)
    amp, freq = 1.0, 1.0
    for o in range(octaves):
        total += amp * perlin(x * freq, y * freq, seed + 101 * o)
        amp *= gain
        freq *= lacunarity
    return total


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- the grid

class Grid:
    """Heights and masks on a square grid of CELL metres, rows along Y (south to north), columns along X."""

    def __init__(self, half=HALF, cell=CELL):
        self.cell = cell
        self.half = half
        self.n = int(round(2 * half / cell)) + 1
        self.axis = np.linspace(-half, half, self.n)
        self.x, self.y = np.meshgrid(self.axis, self.axis)  # [row = y, column = x]
        self.height = np.zeros_like(self.x)

    def index(self, x, y):
        return (y + self.half) / self.cell, (x + self.half) / self.cell

    def sample(self, field, x, y):
        """Bilinear sample of a grid field at world points."""
        r, c = self.index(np.asarray(x, float), np.asarray(y, float))
        r0 = np.clip(np.floor(r).astype(int), 0, self.n - 2)
        c0 = np.clip(np.floor(c).astype(int), 0, self.n - 2)
        fr, fc = np.clip(r - r0, 0, 1), np.clip(c - c0, 0, 1)
        return (field[r0, c0] * (1 - fr) * (1 - fc) + field[r0, c0 + 1] * (1 - fr) * fc
                + field[r0 + 1, c0] * fr * (1 - fc) + field[r0 + 1, c0 + 1] * fr * fc)


def _upsample(coarse_axis, coarse, fine_axis):
    """Bilinear from a coarse square grid onto a fine one with the same extent."""
    t = np.interp(fine_axis, coarse_axis, np.arange(len(coarse_axis)))
    i0 = np.clip(np.floor(t).astype(int), 0, len(coarse_axis) - 2)
    f = t - i0
    rows = coarse[i0] * (1 - f)[:, None] + coarse[i0 + 1] * f[:, None]
    return rows[:, i0] * (1 - f)[None, :] + rows[:, i0 + 1] * f[None, :]


def flat_height(flat, x, y):
    """Height of a levelled area at world points: its centre height plus its gentle fall."""
    gx, gy = flat.get("fall", (0.0, 0.0))
    return flat["z"] + gx * (x - flat["centre"][0]) + gy * (y - flat["centre"][1])


def island_distance(x, y, seed):
    """Signed distance to the coast, metres: negative on land. A rounded square with a ragged edge."""
    isl = layout.ISLAND
    k = isl["half"] - isl["corner"]
    qx, qy = np.abs(x) - k, np.abs(y) - k
    outside = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0))
    inside = np.minimum(np.maximum(qx, qy), 0)
    d = outside + inside - isl["corner"]
    return d + isl["coast_noise"] * fbm(x / 170.0, y / 170.0, seed + 7, octaves=4)


# ---------------------------------------------------------------- building it

class Ground:
    """The result: the grid, and what is known about each cell."""

    def __init__(self, grid, road_dist, road_z, road_edge, road_index, coast):
        self.grid = grid
        self.road_dist = road_dist  # metres from the nearest road's centreline (or pad edge)
        self.road_z = road_z  # that road's centreline height
        self.road_edge = road_edge  # its half width plus shoulder (0 for pads)
        self.road_index = road_index  # which road (index into roads), -1 none, -2 pad
        self.coast = coast  # signed distance to the coast
        self.masks = {}
        self.lane = np.zeros_like(grid.x)  # 1 on the escape lane's run-out: nothing grows tall there
        self.areas = {}  # areas.fields: what kind of place each cell is in


def _stamp_roads(grid, roads, pads):
    """For every cell, the nearest stretch of road and the second nearest that is not the same stretch (another
    road, or the same road at least SEPARATE metres further along it, as the other leg of a hairpin is)."""
    n = grid.n
    shape = (n, n)
    v1 = np.full(shape, np.inf)  # distance beyond the road's edge
    d1, z1, e1, s1 = np.full(shape, np.inf), np.zeros(shape), np.zeros(shape), np.zeros(shape)
    k1 = np.full(shape, -1, dtype=np.int32)
    v2 = np.full(shape, np.inf)
    z2, e2 = np.zeros(shape), np.zeros(shape)
    reach = BLEND_MAX + 8.0
    w = int(math.ceil(reach / grid.cell))
    for k, road in enumerate(roads):
        half = road.width_at() / 2 + road.kind["shoulder"]
        for (px, py), pz, he, ps in zip(road.xy, road.z, half, road.s):
            r, c = grid.index(px, py)
            r, c = int(round(r)), int(round(c))
            r0, r1 = max(r - w, 0), min(r + w + 1, n)
            c0, c1 = max(c - w, 0), min(c + w + 1, n)
            if r0 >= r1 or c0 >= c1:
                continue
            win = (slice(r0, r1), slice(c0, c1))
            d = np.hypot(grid.x[win] - px, grid.y[win] - py)
            v = d - he
            other = (k1[win] != k) | (np.abs(s1[win] - ps) > SEPARATE)
            take1 = v < v1[win]
            push = take1 & other  # the old nearest becomes the second nearest
            take2 = ~take1 & other & (v < v2[win])
            v2[win] = np.where(push, v1[win], np.where(take2, v, v2[win]))
            z2[win] = np.where(push, z1[win], np.where(take2, pz, z2[win]))
            e2[win] = np.where(push, e1[win], np.where(take2, he, e2[win]))
            v1[win] = np.where(take1, v, v1[win])
            d1[win] = np.where(take1, d, d1[win])
            z1[win] = np.where(take1, pz, z1[win])
            e1[win] = np.where(take1, he, e1[win])
            s1[win] = np.where(take1, ps, s1[win])
            k1[win] = np.where(take1, k, k1[win])
    for pad in pads:
        cx, cy = pad["centre"]
        if "rect" in pad:
            hx, hy = pad["rect"][0] / 2, pad["rect"][1] / 2
            qx, qy = np.abs(grid.x - cx) - hx, np.abs(grid.y - cy) - hy
            sd = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
        else:
            sd = np.hypot(grid.x - cx, grid.y - cy) - pad["circle"]
        take1 = (sd < reach) & (sd < v1)
        push = take1 & (k1 != -2)
        v2 = np.where(push, v1, v2)
        z2 = np.where(push, z1, z2)
        v1 = np.where(take1, sd, v1)
        d1 = np.where(take1, sd, d1)
        z1 = np.where(take1, pad["z"], z1)
        e1 = np.where(take1, 0.0, e1)
        k1 = np.where(take1, -2, k1)
    return d1, z1, e1, k1, v2, z2


def _natural(grid, roads, nodes, seed):
    """Where the land wants to be: a smooth surface through the roads' heights, with a summit and relief."""
    axis = np.arange(-grid.half, grid.half + COARSE / 2, COARSE)
    cx, cy = np.meshgrid(axis, axis)
    num = np.zeros_like(cx)
    den = np.zeros_like(cx)
    sigma = 60.0
    for road in roads:
        for (px, py), pz in zip(road.xy[::4], road.z[::4]):
            wgt = np.exp(-((cx - px) ** 2 + (cy - py) ** 2) / (2 * sigma ** 2))
            num += wgt * pz
            den += wgt
    # Away from every road the land settles to rolling ground, with the summit's massif round the summit.
    sx, sy, sz = nodes["summit"]
    massif = 14.0 + (sz - 14.0) * np.exp(-((cx - sx) ** 2 + (cy - sy) ** 2) / (2 * 170.0 ** 2))
    w0 = 1.0
    coarse = (num + w0 * massif) / (den + w0)
    smooth = _upsample(axis, coarse, grid.axis)
    for flat in layout.FLATS:
        fx, fy = flat["centre"]
        hx, hy = flat["rect"][0] / 2, flat["rect"][1] / 2
        qx, qy = np.abs(grid.x - fx) - hx, np.abs(grid.y - fy) - hy
        sd = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
        w = 1 - smoothstep(sd / flat["falloff"])
        smooth = smooth * (1 - w) + flat_height(flat, grid.x, grid.y) * w
    # How near the roads are, as a smooth field: about 1 on a road, falling off like the Gaussian.
    on_road = math.sqrt(2 * math.pi) * sigma / (4 * 1.0)
    prox = np.clip(_upsample(axis, den, grid.axis) / on_road, 1e-6, 1.0)
    return smooth, prox


def build(roads, nodes, seed=layout.SEED, cell=CELL):
    grid = Grid(HALF, cell)
    x, y = grid.x, grid.y
    dist, rz, edge, which, off2, rz2 = _stamp_roads(grid, roads, layout.PADS)
    natural, prox = _natural(grid, roads, nodes, seed)

    coast = island_distance(x, y, seed)
    # Land always reaches at least 70 m beyond any road: the proximity field, turned back into a distance.
    road_distance = 60.0 * np.sqrt(-2 * np.log(prox))
    coast = np.minimum(coast, road_distance - 70.0)
    place = areas.fields(grid, roads, natural, coast)

    beyond = np.where(np.isfinite(dist), dist - edge, 99.0)
    still = _still(grid, roads, nodes, which, beyond)
    plain = natural
    natural = natural + _relief(grid, natural, place, beyond, seed) * (1 - still)
    natural = _shaped(grid, natural, place, beyond, seed, still)
    # Nothing of it rises into the view across the inside of a bend.
    natural = np.minimum(natural, plain + 400.0 * (1 - _bend_view(grid, roads)) + 0.15)
    # Fine ground texture everywhere off the roads: 10-20 cm undulations a car would feel on grass.
    natural = natural + 0.12 * fbm(x / 6.0, y / 6.0, seed + 55, octaves=3) * smoothstep((dist - edge - 1.0) / 4.0)

    # The coast: land falls to a beach, then a shelf to the sea floor. Roads always keep land round them.
    isl = layout.ISLAND
    inland = smoothstep(-coast / 110.0)
    beach = np.maximum(-coast, 0) * 0.035 + 0.2
    # The beach ramp shapes only the shore; inland the land is its own shape, kept just above the sea.
    land = beach * (1 - inland) + np.maximum(natural, 0.6) * inland
    land = land + _dunes(grid, place["dunes"], coast, beyond, seed)
    sea = -np.minimum(np.maximum(coast, 0) * 0.12, -isl["sea_floor"])
    h = np.where(coast < 0, land, sea + 0.2 * smoothstep(1 - coast / 8.0))

    # Roads and pads: the ground under them sits just below their surface, then banks out to the land.
    off = dist - edge  # metres beyond the road's edge (negative on the road)
    # The ground meets most roads just below their shoulder; beside a street it comes up to the pavement's top
    # ("verge"), while under the carriageway it always stays out of sight.
    # Past the shoulder's edge, which lies lower than the road's middle by its camber, the land is there at once.
    edge_fall = lambda k: k["camber"] * k["width"] / 2 + 0.02 + 0.04 * k["shoulder"]
    verge = np.array([r.kind.get("verge", -max(edge_fall(r.kind) + VERGE_STEP, 0.16)) for r in roads] + [-UNDER])
    idx = np.where(which >= 0, which, len(roads))
    under = rz - UNDER  # beneath the road, its shoulder or pavement: out of sight
    target = rz + verge[idx]  # at the outer edge, where the ground takes over
    dh = h - target
    # A shelf above a drop ends nearer to the road in one place than in the next, not along a line beside it.
    widest = BLEND_MAX * (0.78 + 0.6 * np.clip(fbm(x / 46.0, y / 46.0, seed + 61, octaves=4), -0.5, 0.35))
    width = np.clip(np.abs(dh) * SLOPE, 2.5, widest)
    t = smoothstep(np.maximum(off, 0) / width)
    near = np.isfinite(dist)
    single = np.where(near, np.where(off < 0, under, target * (1 - t) + h * t), h)

    # Two stretches of road close together (a hairpin's legs, a road above another): one straight bank
    # between their edges, instead of each road's bank meeting the other's in a pit or a ridge.
    target2 = rz2 - UNDER
    both = near & np.isfinite(off2)
    a = np.maximum(off, 0)
    b = np.where(both, np.maximum(off2, 0), 0.0)
    with np.errstate(invalid="ignore"):  # far from every road `a` is infinite; those cells keep `target`
        between = np.where(both, target + (target2 - target) * a / np.maximum(a + b, 1e-6), target)
    between = np.where(off < 0, under, between)
    width2 = np.clip(np.abs(h - target2) * SLOPE, 2.5, BLEND_MAX)
    overlap = np.where(both, smoothstep(((width + width2) - (a + b)) / 12.0), 0.0)
    # Roads are looked up BLEND_MAX + 8 m out: the second one's say has ended before that, or a step runs along the line.
    overlap = overlap * smoothstep((BLEND_MAX + 4.0 - np.maximum(a, b)) / 16.0)
    h = single * (1 - overlap) + between * overlap
    assert np.isfinite(h).all(), "terrain has holes"

    # Banks built from straight lines meet in creases: worn round, and uneven as dug earth is.
    worn = smoothstep((off - 3.0) / 5.0) * smoothstep((34.0 - off) / 14.0)
    h = h + (_blur(h, 12) - h) * worn
    h = h + 0.5 * fbm(x / 13.0, y / 13.0, seed + 62, octaves=3) * smoothstep((off - 4.0) / 9.0) * (1 - still) * (coast < -20)

    h = limit_slope(h, grid.cell, CLIFF)
    h = _buttressed(grid, h, off, seed)

    # Steep ground is rock: break it into buttresses, gullies and ledges, well away from the roads.
    gy, gx = np.gradient(h, grid.cell)
    steep = smoothstep((np.hypot(gx, gy) - 0.8) / 0.7) * smoothstep((off - 4.0) / 6.0)
    rugged = (2.6 * fbm(x / 16.0, y / 16.0, seed + 71, octaves=4)
              + 0.7 * fbm(x / 4.5, y / 4.5, seed + 72, octaves=3)
              + 0.9 * np.abs(np.sin((h + 3.0 * fbm(x / 30.0, y / 30.0, seed + 73)) * 0.9)))  # strata ledges
    h = h + rugged * steep * (h > -2)
    h = limit_slope(h, grid.cell, SHEER)

    # Ditches beside roads where they run in a cutting (the land above them), so water has somewhere to go.
    road_kind = np.full(len(roads), False)
    for k, road in enumerate(roads):
        road_kind[k] = road.spec["kind"] in ("mountain", "road", "straight", "lane")
    has_ditch = (which >= 0) & road_kind[np.clip(which, 0, None)] & (dh > 0.4) & (overlap < 0.5)
    v = np.clip(1.0 - np.abs(off - 1.1) / 0.8, 0, 1)
    h = h - np.where(has_ditch, 0.35 * v, 0.0)

    # Every hollow on the open land has a way out a car can climb, to a road's verge, a still zone or the sea.
    h = way_out(h, grid.cell, (beyond < RELIEF_FROM) | (still > 0.5) | (coast >= 0))
    # And on the banks between, nearer a road than the open land begins: every cell a way out a tyre climbs on rock, out
    # to the road's shoulder and ditch, which stay as they are (a 1 m hollow 2.2 m deep at the foot of the switchbacks'
    # hairpin bank, (-187, 451), had none).
    h = way_out(h, grid.cell, (off < 2.0) | (still > 0.5) | (coast >= 0), climb=WAY_OUT_BANK)

    grid.height = h
    ground = Ground(grid, dist, rz, edge, which, coast)
    ground.areas = place
    ground.lane = 1 - smoothstep((_lane_distance(x, y, roads) - 7.5) / 2.5)
    ground.masks = _masks(ground, roads)
    return ground


def _buttressed(grid, h, off, seed):
    """Great faces pushed in and out sideways, so that a cliff has buttresses, clefts and a ragged top edge. Well clear
    of the roads, and only where the land falls far within a short way."""
    n = grid.n
    far = h[::4, ::4]
    top, low = far, far
    for _ in range(5):  # the highest and lowest land within 20 m
        for axis in (0, 1):
            top = np.maximum(top, np.maximum(np.roll(top, 1, axis), np.roll(top, -1, axis)))
            low = np.minimum(low, np.minimum(np.roll(low, 1, axis), np.roll(low, -1, axis)))
    axis = grid.axis[::4]
    great = _upsample(axis, smoothstep((_blur(top - low, 3) - 16.0) / 18.0), grid.axis)
    clear = np.where(np.isfinite(off), off, 99.0)
    push = great * smoothstep((clear - 15.0) / 26.0)
    x, y = grid.x, grid.y
    wx = 46.0 * fbm(x / 62.0, y / 62.0, seed + 75, octaves=4) * push
    wy = 46.0 * fbm(x / 62.0, y / 62.0, seed + 76, octaves=4) * push
    return np.where(push > 0, grid.sample(h, x + wx, y + wy), h)


def _lane_distance(x, y, roads):
    """Metres from the middle line of the nearest escape lane."""
    out = np.full(np.shape(x), np.inf)
    for lane in ESCAPE:
        road = next(r for r in roads if r.name == lane["road"])
        i = int(np.argmin(np.abs(road.s - lane["s"])))
        t = road.tangents()[i]
        s = np.clip((x - road.xy[i, 0]) * t[0] + (y - road.xy[i, 1]) * t[1], 0, lane["length"])
        out = np.minimum(out, np.hypot(x - road.xy[i, 0] - s * t[0], y - road.xy[i, 1] - s * t[1]))
    return out


def _still(grid, roads, nodes, which, beyond):
    """1 where the land keeps to the plain shape the roads give it: levelled areas and round the zones' own ground (the
    yard and its ramp, the skid pad, the rock garden, the lookout, the escape lane), 0 in the open."""
    x, y = grid.x, grid.y
    out = np.zeros_like(x)
    for flat in layout.FLATS:
        sd = areas.rect_distance(x, y, flat["centre"], flat["rect"])
        out = np.maximum(out, 1 - smoothstep(sd / flat["falloff"]))
    quiet = [(areas.rect_distance(x, y, (45.0, -63.0), (170.0, 66.0)), 30.0)]  # the yard and the ramp's apron
    for pad in layout.PADS:
        if "circle" in pad:
            quiet.append((np.hypot(x - pad["centre"][0], y - pad["centre"][1]) - pad["circle"] - 16.0, 30.0))
    by = {r.name: (k, r) for k, r in enumerate(roads)}
    quiet.append((np.hypot(x - nodes["summit"][0], y - nodes["summit"][1]) - 48.0, 30.0))
    rock = by["rock_garden"][1]
    ends = np.array([rock.xy[0], rock.xy[-1]])
    along = (ends[1] - ends[0]) / np.linalg.norm(ends[1] - ends[0])
    s = np.clip((x - ends[0, 0]) * along[0] + (y - ends[0, 1]) * along[1], 0, np.linalg.norm(ends[1] - ends[0]))
    quiet.append((np.hypot(x - ends[0, 0] - s * along[0], y - ends[0, 1] - s * along[1]) - 17.0, 18.0))
    quiet.append((_lane_distance(x, y, roads) - 14.0, 18.0))
    for sd, fade in quiet:
        out = np.maximum(out, 1 - smoothstep(sd / fade))
    return out


# The escape lane leaves the ridge descent here, straight on along the road's direction (zones/mountain.py LANE_*).
ESCAPE = [{"road": "ridge_descent", "s": 500.0, "length": 118.0}]


def _relief(grid, natural, place, beyond, seed):
    """Hills and hollows on top of the smooth surface through the roads. They start RELIEF_FROM metres beyond a road's
    edge, small ones first: the land beside the road is where you see it from."""
    x, y = grid.x, grid.y
    up = np.maximum(natural, 0)
    soon = smoothstep((beyond - RELIEF_FROM) / 16.0)
    late = smoothstep((beyond - RELIEF_FROM) / 42.0)
    hills = fbm(x / 140.0, y / 140.0, seed, octaves=6)
    ridges = 1.0 - np.abs(fbm(x / 90.0, y / 90.0, seed + 33, octaves=4)) * 2.0
    out = ((3.5 + 0.10 * up) * hills + 0.04 * up * ridges) * late
    # Knolls and dips the height of a car; hummocks between them in the meadow and the heath.
    rolling = 1.0 + 0.9 * place["meadow"] + 1.1 * place["heath"] + 0.5 * place["wood"] - 0.8 * place["farm"]
    out += 2.6 * rolling * fbm(x / 46.0, y / 46.0, seed + 34, octaves=3) * soon
    lumps = np.maximum(fbm(x / 11.0, y / 11.0, seed + 35, octaves=2) + 0.05, 0) ** 1.3
    out += 1.5 * (0.35 + 0.8 * place["meadow"] + 0.8 * place["heath"] + 0.5 * place["wood"] - 0.3 * place["farm"]) * lumps * soon
    return out * (1 - 0.6 * place["dunes"])


def _shaped(grid, h, place, beyond, seed, still):
    """What water and frost do to it: gullies down the fall of the land, beds of rock breaking out of the slopes, and the
    small steps grass makes on a steep bank."""
    x, y = grid.x, grid.y
    open_ground = smoothstep((beyond - RELIEF_FROM) / 14.0) * (1 - still)
    gy, gx = np.gradient(_blur(h, 6), grid.cell)
    s = np.hypot(gx, gy)
    h = h - _gullies(grid, h, seed) * open_ground * (1 - 0.85 * place["farm"]) * (1 - place["dunes"]) * (0.75 + 0.45 * (place["heath"] + place["wood"]))
    # Crags: here and there a bed of rock comes to the surface, and the slope becomes a ledge and a short face.
    bed = 4.4
    level = h / bed + 1.5 * fbm(x / 48.0, y / 48.0, seed + 81, octaves=4)
    part = level - np.floor(level)
    ledge = (np.floor(level) + smoothstep((part - 0.6) / 0.4) - level) * bed
    where = fbm(x / 64.0, y / 64.0, seed + 82, octaves=3) + 0.16 * place["heath"] + 0.2 * place["alpine"]
    shows = smoothstep((where - 0.22) / 0.16) * smoothstep((fbm(x / 19.0, y / 19.0, seed + 85, octaves=3) + 0.12) / 0.2)
    shows = shows * smoothstep((s - 0.12) / 0.12) * (1 - 0.7 * smoothstep((s - 0.6) / 0.25))
    h = h + ledge * shows * open_ground
    # Terracettes: knee-high steps across the steeper grass.
    level = h / 0.85 + 0.8 * fbm(x / 17.0, y / 17.0, seed + 83, octaves=2)
    part = level - np.floor(level)
    step = (np.floor(level) + smoothstep((part - 0.45) / 0.55) - level) * 0.85
    steep_grass = smoothstep((s - 0.2) / 0.15) * smoothstep((fbm(x / 60.0, y / 60.0, seed + 84, octaves=2) + 0.1) / 0.2)
    return h + 0.75 * step * steep_grass * open_ground * (1 - shows)


def _gullies(grid, h, seed, cell=4):
    """Metres to cut: rain followed down the land to the sea in 4 m cells, deeper where more has gathered."""
    c = h[::cell, ::cell]
    c = c + 0.5 * fbm(grid.x[::cell, ::cell] / 13.0, grid.y[::cell, ::cell] / 13.0, seed + 91, octaves=2)
    n = c.shape[0]
    # From the sea inwards, always on from the lowest cell reached: each cell's water leaves by the one it was reached
    # from, so hollows fill and spill, and every stream finds the shore.
    high = c.ravel().tolist()
    to = [-1] * (n * n)
    seen = np.zeros((n, n), bool)
    seen[0], seen[-1], seen[:, 0], seen[:, -1] = True, True, True, True
    heap = [(high[i], i) for i in np.flatnonzero(seen.ravel()).tolist()]
    seen = seen.ravel().tolist()
    heapq.heapify(heap)
    order = []
    around = [dr * n + dc for dr in (-1, 0, 1) for dc in (-1, 0, 1) if dr or dc]
    while heap:
        top, i = heapq.heappop(heap)
        order.append(i)
        for k in around:
            j = i + k
            if 0 <= j < n * n and not seen[j]:
                seen[j] = True
                to[j] = i
                heapq.heappush(heap, (max(top, high[j]), j))
    water = np.ones(n * n)
    for i in reversed(order):
        if to[i] >= 0:
            water[to[i]] += water[i]
    deep = np.clip(np.log(water.reshape(n, n) / 18.0) / math.log(40.0), 0, 1) ** 0.8
    gy, gx = np.gradient(_blur(c, 2), cell)
    deep = deep * (0.3 + 0.7 * smoothstep((np.hypot(gx, gy) - 0.03) / 0.12))  # on level ground no more than a ditch
    cut = np.minimum(1.3 * deep + 7.0 * _blur(deep, 2) + 6.0 * _blur(deep, 7), 5.5)
    # The cells' corners, rounded off by wandering a little before reading them.
    wx = grid.x + 2.6 * fbm(grid.x / 9.0, grid.y / 9.0, seed + 92, octaves=2)
    wy = grid.y + 2.6 * fbm(grid.x / 9.0, grid.y / 9.0, seed + 93, octaves=2)
    r, q = np.clip((wy + grid.half) / cell, 0, n - 1.001), np.clip((wx + grid.half) / cell, 0, n - 1.001)
    r0, q0 = r.astype(int), q.astype(int)
    fr, fq = smoothstep(r - r0), smoothstep(q - q0)
    cut = ((cut[r0, q0] * (1 - fq) + cut[r0, q0 + 1] * fq) * (1 - fr)
           + (cut[r0 + 1, q0] * (1 - fq) + cut[r0 + 1, q0 + 1] * fq) * fr)
    return _blur(cut, 3)


def _dunes(grid, dunes, coast, beyond, seed):
    """Ridges of blown sand along the south shore, steeper on their landward side, with gaps that let the sea show."""
    x, y = grid.x, grid.y
    back = np.maximum(-coast, 0)
    # Crests that run with the shore, bend, split and join: where a stretched noise crosses its middle.
    bend = 9.0 * fbm(x / 70.0, y / 70.0, seed + 95, octaves=2)
    ridge = 1.0 - np.abs(fbm(x / 47.0, (y + bend) / 25.0, seed + 94, octaves=3)) * 3.2
    ridge = np.clip(ridge, 0, 1) ** 1.2
    high = np.clip(0.7 + 1.0 * fbm(x / 58.0, y / 40.0, seed + 96, octaves=3), 0.1, 1.25)
    high = high * (0.25 + 0.75 * smoothstep((fbm(x / 95.0, y / 300.0, seed + 97, octaves=2) + 0.2) / 0.16))
    return 4.4 * ridge * high * dunes * smoothstep((back - 13.0) / 16.0) * smoothstep((beyond - RELIEF_FROM + 2.0) / 12.0)


def _bend_view(grid, roads, radius=80.0):
    """1 on the inside of bends tighter than `radius`, out to where a driver looks across them; soft at its edge."""
    from . import geom
    seen = np.zeros_like(grid.x)
    for r in roads:
        rad = geom.curvature_radius(r.xy)
        t = r.tangents()
        turn = np.sign(np.cross(np.roll(t, 1, 0), np.roll(t, -1, 0)))
        edge = r.width_at() / 2 + r.kind["shoulder"]
        for i in np.flatnonzero(np.isfinite(rad) & (rad < radius) & (turn != 0))[::3]:
            inward = np.array([-t[i, 1], t[i, 0]]) * turn[i]
            reach = edge[i] + float(np.clip(rad[i] * (1 - math.cos(min(30.0 / rad[i], math.pi))), 6.0, 25.0))
            r0, c0 = grid.index(r.xy[i, 0] - reach - 8, r.xy[i, 1] - reach - 8)
            r1, c1 = grid.index(r.xy[i, 0] + reach + 8, r.xy[i, 1] + reach + 8)
            win = (slice(max(int(r0), 0), int(r1) + 2), slice(max(int(c0), 0), int(c1) + 2))
            dx, dy = grid.x[win] - r.xy[i, 0], grid.y[win] - r.xy[i, 1]
            w = smoothstep((reach + 8.0 - np.hypot(dx, dy)) / 8.0) * (dx * inward[0] + dy * inward[1] > 0)
            np.maximum(seen[win], w, out=seen[win])
    return seen


_STEPS = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]


def way_out(h, cell, seed, climb=WAY_OUT, report=None):
    """Raises the floor of every hollow a car could drive into but not climb out of, just enough that a slope no steeper
    than `climb` leads up out of it to a `seed` cell (a road's verge, a still zone, the sea): the deepest part of a pit
    becomes a funnel rising to its lowest way out. Ground that already has a way out is not touched, and nothing is ever
    lowered (task 10 phase 1: the user fell into pits on the open land with no way out but Reset; phase 0's scan found 76).

    First the cells with a way out, flooded from the seeds: a cell has one if a neighbour with one is at most `climb` per
    metre above it. The rest are the hollows: a priority flood from the cells with a way out round them, lowest level first,
    sets each hollow cell once, to the lowest height from which the climb to the neighbour that reached it is no steeper
    than `climb`. `climb` is one figure or one a cell (the climb out of that cell); 0 fills a hollow level to where it spills."""
    n0, n1 = h.shape
    climb = np.broadcast_to(np.asarray(climb, float), h.shape)
    rise = [climb * cell * (math.sqrt(2) if dx and dy else 1.0) for dx, dy in _STEPS]
    out = seed.copy()
    pad = np.pad(h, 1, mode="edge")
    while True:
        po = np.pad(out, 1)
        more = out.copy()
        for (dx, dy), r in zip(_STEPS, rise):
            sl = (slice(1 + dy, 1 + dy + n0), slice(1 + dx, 1 + dx + n1))
            more |= po[sl] & (pad[sl] - h <= r + 1e-6)
        if (more == out).all():
            break
        out = more
    trapped = ~out
    if report is not None:
        report["trapped"] = int(trapped.sum())
    if not trapped.any():
        return h
    # The hollows' cells, each set once from a neighbour already set, to the lowest height that climbs to it: every cell
    # raised has a way out through the one that set it. Taken up in order of the level they are reached at, never below the
    # level of the cell that reached them (a priority flood): each hollow fills from its lowest way out, and two funnels
    # from different rims never meet in a new step (before, they did: 6 m at (-178, 551)).
    e = h.copy()
    done = out.copy()
    heap = []
    for j, i in zip(*np.nonzero(out & _beside(trapped))):
        heapq.heappush(heap, (float(h[j, i]), int(j), int(i)))
    while heap:
        level, j, i = heapq.heappop(heap)
        v = e[j, i]
        for (dx, dy), r in zip(_STEPS, rise):
            jj, ii = j + dy, i + dx
            if 0 <= jj < n0 and 0 <= ii < n1 and not done[jj, ii]:
                done[jj, ii] = True
                e[jj, ii] = max(h[jj, ii], v - r[jj, ii])
                heapq.heappush(heap, (max(float(e[jj, ii]), level), jj, ii))
    if report is not None:
        lift = e - h
        report["raised"] = int((lift > 0.01).sum())
        report["most"] = float(lift.max())
        report["volume"] = float(lift.sum() * cell * cell)
    return e


def _beside(mask):
    """Cells with a `mask` cell among their eight neighbours."""
    p = np.pad(mask, 1)
    n0, n1 = mask.shape
    near = np.zeros_like(mask)
    for dx, dy in _STEPS:
        near |= p[1 + dy:1 + dy + n0, 1 + dx:1 + dx + n1]
    return near


def limit_slope(h, cell, steepest, passes=200):
    """Fills ground in so that nowhere is steeper than `steepest` (rise over run): ground below a high road
    near the coast becomes a cliff running down into the sea, not a vertical wall. Only ever raises ground,
    so it never undercuts a road; stops as soon as nothing changes."""
    h = h.copy()
    diag = steepest * cell * math.sqrt(2)
    straight = steepest * cell
    for _ in range(passes):
        p = np.pad(h, 1, mode="edge")
        lift = np.maximum.reduce([
            p[:-2, 1:-1] - straight, p[2:, 1:-1] - straight, p[1:-1, :-2] - straight, p[1:-1, 2:] - straight,
            p[:-2, :-2] - diag, p[:-2, 2:] - diag, p[2:, :-2] - diag, p[2:, 2:] - diag,
        ])
        if not (lift > h + 1e-4).any():
            break
        h = np.maximum(h, lift)
    return h


def slope(grid):
    gy, gx = np.gradient(grid.height, grid.cell)
    return np.hypot(gx, gy)


def _blur(a, passes=3):
    for _ in range(passes):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5.0
    return a


def _masks(ground, roads):
    """Soft weights for what the ground is made of, for blending its materials: rock, sand, forest, dirt.
    Grass is what is left."""
    g = ground.grid
    s = slope(g)
    h = g.height
    names = [r.name for r in roads]
    rock = smoothstep((s - 0.6) / 0.35)
    sand = smoothstep((2.8 - h) / 1.6) * smoothstep((-ground.coast + 60) / 40.0) * (h > -20)
    dirt = np.zeros_like(h)
    # Woods have clearings and ragged edges; the trees (scatter.py) and the grass (cover.py) follow this mask.
    glades = fbm(g.x / 46.0, g.y / 46.0, 5521, octaves=3)
    forest = ground.areas["wood"] * (1 - smoothstep((glades - 0.18) / 0.08))
    # Sand blown up over the dunes, and the grass that holds their backs.
    sand = np.maximum(sand, ground.areas["dunes"] * smoothstep((h - 0.2) / 0.4))
    for k, name in enumerate(names):
        mask = ground.road_index == k
        if name == "rock_garden":
            dirt = np.maximum(dirt, mask * smoothstep((ground.road_edge + 14 - ground.road_dist) / 8.0))
    # Worn verges: a metre of dirt along every road and round the pads.
    verge = (ground.road_index != -1) & np.isfinite(ground.road_dist)
    off = ground.road_dist - ground.road_edge
    dirt = np.maximum(dirt, verge * smoothstep((1.6 - off) / 1.2) * (off > -0.5))
    masks = {"rock": rock, "sand": sand, "forest": forest * (1 - rock), "dirt": dirt * (1 - rock)}
    masks = {k: np.clip(_blur(v, 2), 0, 1) for k, v in masks.items()}
    masks.update(_looks(ground, masks, s, off))
    return masks


WEAR_REACH = 6.0  # metres from a road's edge over which the ground is worn


def _looks(ground, masks, s, off):
    """What only the eye needs (the tyres' surfaces come from the masks above): `scree`, broken stone on steep
    ground and gathered under rock faces; `damp`, from 0 on dry crests to 1 in green hollows; `bare`, worn ground:
    1 at a road's edge and on packed dirt, 0 from WEAR_REACH on."""
    g = ground.grid
    h, x, y = g.height, g.x, g.y
    inland = np.clip(h / 4.0, 0, 1)

    # Scree: rock's broken edge, carried down the fall of the land from the faces above it.
    gy, gx = np.gradient(_blur(h, 4), g.cell)
    steep = np.maximum(np.hypot(gx, gy), 1e-6)
    row, col = np.mgrid[0:g.n, 0:g.n].astype(float)
    up_r, up_c = row + gy / steep * 1.5, col + gx / steep * 1.5
    r0, c0 = np.clip(up_r.astype(int), 0, g.n - 2), np.clip(up_c.astype(int), 0, g.n - 2)
    fr, fc = np.clip(up_r - r0, 0, 1), np.clip(up_c - c0, 0, 1)
    fallen = masks["rock"].copy()
    for _ in range(9):
        above = ((fallen[r0, c0] * (1 - fc) + fallen[r0, c0 + 1] * fc) * (1 - fr)
                 + (fallen[r0 + 1, c0] * (1 - fc) + fallen[r0 + 1, c0 + 1] * fc) * fr)
        fallen = np.maximum(fallen, above * 0.9 * smoothstep((s - 0.12) / 0.2))
    patches = 0.5 + 0.9 * fbm(x / 23.0, y / 23.0, 811, octaves=3)
    high = smoothstep((h - 70.0) / 60.0) * smoothstep((s - 0.15) / 0.3)
    scree = np.clip(fallen * (0.6 + 0.6 * patches) + 0.6 * high * patches + 0.5 * smoothstep((s - 0.45) / 0.3), 0, 1)

    # Damp: hollows gather water, crests shed it; high ground and slopes facing the sun (north-east here) are drier.
    wide = h.copy()
    for k in (2, 4, 7):
        for _ in range(2):
            p = np.pad(wide, k, mode="edge")
            wide = (p[k:-k, k:-k] * 2 + p[:-2 * k, k:-k] + p[2 * k:, k:-k] + p[k:-k, :-2 * k] + p[k:-k, 2 * k:]) / 6.0
    hollow = (wide - h) / 0.6
    sunny = -(gx + gy) / math.sqrt(2)
    damp = (0.55 + 0.28 * np.tanh(hollow) + 0.55 * fbm(x / 47.0, y / 47.0, 907, octaves=4)
            - 0.12 * smoothstep((h - 40.0) / 90.0) - 0.5 * np.clip(sunny, -0.3, 0.5) + 0.2 * masks["forest"])

    # The thin turf of the summit still holds on its crests, in patches.
    damp = np.maximum(damp, ground.areas["alpine"] * (0.27 + 0.3 * fbm(x / 31.0, y / 31.0, 913, octaves=3)))

    known = np.isfinite(ground.road_dist) & (ground.road_index != -1)
    worn = np.where(known, np.clip(1.0 - np.maximum(np.where(known, off, 99.0), 0) / WEAR_REACH, 0, 1), 0.0)
    packed = np.zeros_like(h)  # the rock garden's dirt, wider than any verge
    far = np.where(known, off, 99.0) > 2.0
    packed[far] = masks["dirt"][far]
    return {"scree": _blur(scree * inland, 2), "damp": np.clip(_blur(damp, 2), 0, 1),
            "bare": np.maximum(worn, _blur(packed, 3)) * (h > 0)}
