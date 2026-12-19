"""The island's ground as a height grid: land shaped round the roads, the coast, banks and ditches.

Pure numpy, no bpy. One metre per cell, so road shoulders, ditches and the cut-and-fill banks beside the
roads are actually in the ground, not painted on. docs/TEST_DRIVE.md section 3.4.
"""

import math

import numpy as np

from . import layout

CELL = 1.0
HALF = 620.0  # the grid covers ±HALF; the coast is near ±560, so the grid's edge is under the sea
COARSE = 8.0  # cell of the smooth "where the land wants to be" field
BLEND_MAX = 45.0  # widest cut or fill bank beside a road, metres
SLOPE = 1.6  # banks fall 1 m for every 1.6 m out (about 32°), steeper only where there is no room
UNDER = 0.25  # the ground under a road surface sits this far below it, out of sight
CLIFF = 2.2  # steepest ground anywhere, rise over run (about 65°): sea cliffs below the ridge road
SEPARATE = 30.0  # metres along a road before it counts as another stretch of road (a hairpin's other leg)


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

    # Relief from noise, faded out close to roads so banks stay clean.
    away = smoothstep((dist - edge - 6.0) / 80.0)
    for flat in layout.FLATS:  # no hills inside a levelled area
        fx, fy = flat["centre"]
        hx, hy = flat["rect"][0] / 2, flat["rect"][1] / 2
        qx, qy = np.abs(x - fx) - hx, np.abs(y - fy) - hy
        sd = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
        away = away * smoothstep(sd / flat["falloff"])
    hills = fbm(x / 140.0, y / 140.0, seed, octaves=6)
    ridges = 1.0 - np.abs(fbm(x / 90.0, y / 90.0, seed + 33, octaves=4)) * 2.0
    relief = (3.5 + 0.10 * np.maximum(natural, 0)) * hills + (0.04 * np.maximum(natural, 0)) * ridges
    natural = natural + relief * away
    # Fine ground texture everywhere off the roads: 10-20 cm undulations a car would feel on grass.
    natural = natural + 0.12 * fbm(x / 6.0, y / 6.0, seed + 55, octaves=3) * smoothstep((dist - edge - 1.0) / 4.0)

    # The coast: land falls to a beach, then a shelf to the sea floor. Roads always keep land round them.
    coast = island_distance(x, y, seed)
    # Land always reaches at least 70 m beyond any road: the proximity field, turned back into a distance.
    road_distance = 60.0 * np.sqrt(-2 * np.log(prox))
    coast = np.minimum(coast, road_distance - 70.0)
    isl = layout.ISLAND
    inland = smoothstep(-coast / 110.0)
    beach = np.maximum(-coast, 0) * 0.035 + 0.2
    # The beach ramp shapes only the shore; inland the land is its own shape, kept just above the sea.
    land = beach * (1 - inland) + np.maximum(natural, 0.6) * inland
    sea = -np.minimum(np.maximum(coast, 0) * 0.12, -isl["sea_floor"])
    h = np.where(coast < 0, land, sea + 0.2 * smoothstep(1 - coast / 8.0))

    # Roads and pads: the ground under them sits just below their surface, then banks out to the land.
    off = dist - edge  # metres beyond the road's edge (negative on the road)
    # The ground meets most roads just below their shoulder; beside a street it comes up to the pavement's top
    # ("verge"), while under the carriageway it always stays out of sight.
    verge = np.array([r.kind.get("verge", -UNDER) for r in roads] + [-UNDER])
    idx = np.where(which >= 0, which, len(roads))
    under = rz - UNDER  # beneath the road, its shoulder or pavement: out of sight
    target = rz + verge[idx]  # at the outer edge, where the ground takes over
    dh = h - target
    width = np.clip(np.abs(dh) * SLOPE, 2.5, BLEND_MAX)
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
    h = single * (1 - overlap) + between * overlap
    assert np.isfinite(h).all(), "terrain has holes"

    h = limit_slope(h, grid.cell, CLIFF)

    # Steep ground is rock: break it into buttresses, gullies and ledges, well away from the roads.
    gy, gx = np.gradient(h, grid.cell)
    steep = smoothstep((np.hypot(gx, gy) - 0.8) / 0.7) * smoothstep((off - 4.0) / 6.0)
    rugged = (2.6 * fbm(x / 16.0, y / 16.0, seed + 71, octaves=4)
              + 0.7 * fbm(x / 4.5, y / 4.5, seed + 72, octaves=3)
              + 0.9 * np.abs(np.sin((h + 3.0 * fbm(x / 30.0, y / 30.0, seed + 73)) * 0.9)))  # strata ledges
    h = h + rugged * steep * (h > -2)

    # Ditches beside roads where they run in a cutting (the land above them), so water has somewhere to go.
    road_kind = np.full(len(roads), False)
    for k, road in enumerate(roads):
        road_kind[k] = road.spec["kind"] in ("mountain", "road", "straight", "lane")
    has_ditch = (which >= 0) & road_kind[np.clip(which, 0, None)] & (dh > 0.4) & (overlap < 0.5)
    v = np.clip(1.0 - np.abs(off - 1.1) / 0.8, 0, 1)
    h = h - np.where(has_ditch, 0.35 * v, 0.0)

    grid.height = h
    ground = Ground(grid, dist, rz, edge, which, coast)
    ground.masks = _masks(ground, roads)
    return ground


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
    forest = np.zeros_like(h)
    dirt = np.zeros_like(h)
    for k, name in enumerate(names):
        mask = ground.road_index == k
        if name == "forest_trail":
            forest = np.maximum(forest, mask * smoothstep((130 - ground.road_dist) / 60.0))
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
            - 0.25 * smoothstep((h - 40.0) / 90.0) - 0.5 * np.clip(sunny, -0.3, 0.5) + 0.2 * masks["forest"])

    known = np.isfinite(ground.road_dist) & (ground.road_index != -1)
    worn = np.where(known, np.clip(1.0 - np.maximum(np.where(known, off, 99.0), 0) / WEAR_REACH, 0, 1), 0.0)
    packed = np.zeros_like(h)  # the rock garden's dirt, wider than any verge
    far = np.where(known, off, 99.0) > 2.0
    packed[far] = masks["dirt"][far]
    return {"scree": _blur(scree * inland, 2), "damp": np.clip(_blur(damp, 2), 0, 1),
            "bare": np.maximum(worn, _blur(packed, 3)) * (h > 0)}
