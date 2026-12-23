"""Zone 4, the rock garden (world step 4c, rebuilt as a rock crawl in world revamp phase 8A; docs/TEST_DRIVE.md
sections 3.2 and 6.4).

A 120 m dirt track from the foot of the ridge descent to the rock garden junction. Over its middle 77 m (s 21.0 to
97.8) the track and the apron on its left are one piece of shaped rock (zones/rock_crawl.py): bedrock slabs, a ledge
staircase, a twisting gully, a boulder choke, a crest with a blind drop and diagonal humps, with packed dirt and loose
stones in the low spots. Two lines go through, marked with paint dots on the rock (yellow the easy one, red the hard
one) and cairns where they part: the easy line asks for care and nothing more, the hard line goes to the car's limits
(20 cm ledges, scraping the floor). Straight down the middle the car runs into rock.

The rock is one triangle mesh (RockGarden_field) and the same triangles are felt: rock_field.bin, which
src/world/rockField.ts reads and terrain.ts asks first inside its rectangle. At the rectangle's edge it meets what is
round it (the track at its ends, the levelled apron at its sides) within millimetres.

Outside the rock the track is rebuilt here as before (its approach ruts in the mesh); shape_ground levels a packed-dirt
apron under and beside the rock, with a pair of bypass ruts worn into it on the right.
"""

import importlib
import math

import numpy as np

from .. import ruts as rut_shape, terrain
from . import potholes_surface as ps, rock_crawl as rcr

importlib.reload(ps)
importlib.reload(rcr)
importlib.reload(rut_shape)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)

NAME = "rock_garden"
ZONE = 4
ROAD = "rock_garden"
SEED = 4404
DS = 0.5

# The car (docs/TEST_DRIVE.md section 3.6): track, wheelbase, clearance.
TRACK = rcr.TRACK
WHEELBASE = rcr.WHEELBASE
CLEARANCE = 0.15

# The challenge's gates and board stand this far from each end (the start gate before the rock, the finish after it).
ENDS = (24.0, 24.0)
FIELD = (rcr.S0, rcr.S1)  # the rock, along the track
RUT = {"width": 0.62, "depth": 0.06, "fade": 5.5, "lip": 0.015, "sway": 0.07, "offsets": (-TRACK / 2, TRACK / 2)}
# The apron levelled under and beside the rock: "from" the shoulder's edge out to "outer" (and a "blend" beyond), "drop"
# under the shoulder's edge.
APRON = {"s": (13.0, 106.0), "from": 2.75, "outer": 10.0, "blend": 4.0, "drop": 0.13}
# The challenge's time limit, from the test drives (tests/rockCrawl.test.ts: the autodrive takes the easy line in about
# 55 s at 5 km/h; a driver feeling the way takes two or three times as long). Provisional.
MAX_TIME_S = 150


def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- the lines

def line_fn(length=118.85):
    """The easy line: the car's centre as an offset from the track's centre, by s (the centreline off the rock)."""
    def line(s):
        s = np.asarray(s, float)
        return np.where((s > rcr.S0) & (s < rcr.S1), rcr.EASY(np.clip(s, rcr.S0, rcr.S1)), 0.0)
    return line


def in_field(s, o, margin=0.0):
    """Whether (s, o) on the track's frame is on the rock (grown by `margin`)."""
    s, o = np.asarray(s, float), np.asarray(o, float)
    return (s > rcr.S0 - margin) & (s < rcr.S1 + margin) & (o > rcr.O0 - margin) & (o < rcr.O1 + margin)


# ---------------------------------------------------------------- the track's surface with its ruts

def ruts(frame):
    """The approach ruts at each end, where cars wait their turn and spin their wheels (wb/ruts.py). They fade out
    before the rock."""
    L = frame.length
    return [rut_shape.rut(a, b, o, RUT["width"], RUT["depth"], RUT["fade"], RUT["lip"], RUT["sway"], phase)
            for a, b, o, phase in ((5.5, 18.5, RUT["offsets"][0], 0.4), (6.5, 19.0, RUT["offsets"][1], 1.9),
                                   (L - 19.0, L - 6.5, RUT["offsets"][0], 3.1), (L - 18.5, L - 5.5, RUT["offsets"][1], 4.6))]


def rut_depth(frame, s, o):
    """How far below the track's surface the ruts are at (s, o) (their banks lie above it: less than nothing)."""
    return -rut_shape.total(ruts(frame), s, o)


def track_z(frame, s, o):
    return frame.z(s, o) - rut_depth(frame, s, o)


def _units(frame):
    half = float(frame.half[0])
    close = rut_shape.columns(ruts(frame)) / half
    close = close[np.concatenate([[True], np.diff(close) > 0.02])]
    plain = np.array([u for u in np.linspace(-1, 1, 13) if np.abs(close - u).min() > 0.06 or abs(u) in (0.0, 1.0)])
    return np.unique(np.round(np.concatenate([plain, close]), 6))


# ---------------------------------------------------------------- what is round the rock

def _columns(frame):
    """The rebuilt ribbon's column offsets across the track (potholes_surface.Ribbon: verge and skirt, shoulder edges and
    the carriageway's columns), right to left."""
    from .. import roads
    half, sh = float(frame.half[0]), frame.sh
    lo, hi = roads.verge_offsets(np.array([[half + sh]]))
    return np.concatenate([np.ravel(lo), [-(half + sh)], half * _units(frame), [half + sh], np.ravel(hi)])


def road_surface(frame, s, o):
    """The track's surface as the game feels it: linear across between the rebuilt ribbon's columns (carriageway,
    shoulder, then the verge apron and the skirt falling away, wb/roads.verge_z), -inf beyond the skirt; with the ruts."""
    from .. import roads
    s, o = np.asarray(s, float), np.asarray(o, float)
    cols = _columns(frame)
    flat_s = np.ravel(s)
    z = track_z(frame, np.repeat(flat_s[:, None], len(cols), 1), np.broadcast_to(cols, (len(flat_s), len(cols))))
    z = roads.verge_z(np.array(z, float))
    oo = np.ravel(np.broadcast_to(o, s.shape))
    j = np.clip(np.searchsorted(cols, oo) - 1, 0, len(cols) - 2)
    t = np.clip((oo - cols[j]) / (cols[j + 1] - cols[j]), 0, 1)
    k = np.arange(len(flat_s))
    out = z[k, j] + t * (z[k, j + 1] - z[k, j])
    out = np.where((oo >= cols[0]) & (oo <= cols[-1]), out, -np.inf)
    return out.reshape(s.shape)


def land_quantised(ground):
    """The land as height.bin carries it (export.write: 2.5 mm steps)."""
    from .. import export
    h = ground.grid.height
    lo = float(np.floor(h.min()))
    return lo + np.clip(np.round((h - lo) / export.STEP), 0, 65535) * export.STEP


def land_at(ground, x, y, heights=None):
    """The land at world points, on the terrain mesh's triangles (src/world/terrain.ts landHeight)."""
    g = ground.grid
    h = g.height if heights is None else heights
    r, c = g.index(np.asarray(x, float), np.asarray(y, float))
    r0 = np.clip(np.floor(r).astype(int), 0, g.n - 2)
    c0 = np.clip(np.floor(c).astype(int), 0, g.n - 2)
    v, u = np.clip(r - r0, 0, 1), np.clip(c - c0, 0, 1)
    h00, h01, h10, h11 = h[r0, c0], h[r0, c0 + 1], h[r0 + 1, c0], h[r0 + 1, c0 + 1]
    return np.where(u >= v, h00 + u * (h01 - h00) + v * (h11 - h01), h00 + v * (h10 - h00) + u * (h11 - h10))


def _origin(frame):
    c0, _, t, _, _ = frame.at(0.0)
    return c0, t


_FIELD = {}


def field(ctx):
    """The rock (rock_crawl.Field), its mesh (ij, z, tris) and its file: made once per land (the land round it
    settles its edges)."""
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    ground = ctx.ground
    hq = land_quantised(ground)
    origin, t = _origin(frame)
    # The land near the rock, for the cache's key.
    g = ground.grid
    corners = np.array([origin + t * s + np.array([-t[1], t[0]]) * o for s in (rcr.S0, rcr.S1) for o in (rcr.O0, rcr.O1)])
    r0, c0 = g.index(corners[:, 0].min() - 2, corners[:, 1].min() - 2)
    r1, c1 = g.index(corners[:, 0].max() + 2, corners[:, 1].max() + 2)
    patch = hq[int(r0):int(r1) + 2, int(c0):int(c1) + 2]
    key = (round(frame.length, 3), hash(np.round(patch, 4).tobytes()))
    if key in _FIELD:
        return _FIELD[key]

    def zc(s):
        return frame.at(np.asarray(s, float))[1]

    def outside(S, O):
        p = origin + t * S[..., None] + np.array([-t[1], t[0]]) * O[..., None]
        return np.maximum(land_at(ground, p[..., 0], p[..., 1], hq), road_surface(frame, S, O))

    f = rcr.design(zc, outside, origin, t)
    ij, z, tris = rcr.mesh(f)
    data, header = rcr.pack(f, ij, z, tris)
    header["lines"] = {k: rcr.line_points(f, k, frame.length).tolist() for k in ("easy", "hard")}
    _FIELD.clear()
    _FIELD[key] = (f, ij, z, tris, data, header)
    return _FIELD[key]


# ---------------------------------------------------------------- ground: the apron and its bypass ruts

def bypass_offset(s):
    """The bypass ruts' centre, right of the track (looking toward rock_end), clear of the rock: drivers who skip it."""
    return -8.0 + 0.45 * np.sin(np.asarray(s, float) / 9.0)


def shape_ground(ctx):
    """Levels a packed-dirt apron from the shoulder out to 10 m, under and beside the rock, a little below the track's
    shoulder; wears a pair of bypass ruts into it on the right, 12 cm deep. Elsewhere the track runs on a bank of dug
    earth: wide in one place, slumped in the next, never a straight edge. Under the rock the land is kept at least
    8 cm below it, so it never shows through."""
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    g = ctx.ground.grid
    c0, _, t, left, _ = frame.at(0.0)
    s_lo, s_hi = APRON["s"]
    pts = np.array([frame.point(0, 0), frame.point(frame.length, 0)])
    pad = APRON["outer"] + APRON["blend"] + 4
    r0, c0i = g.index(pts[:, 0].min() - pad, pts[:, 1].min() - pad)
    r1, c1i = g.index(pts[:, 0].max() + pad, pts[:, 1].max() + pad)
    rs = slice(max(int(r0), 0), min(int(r1) + 2, g.n))
    cs = slice(max(int(c0i), 0), min(int(c1i) + 2, g.n))
    X, Y = g.x[rs, cs], g.y[rs, cs]
    d = np.stack([X - c0[0], Y - c0[1]], -1)
    s = d @ t
    o = d @ left
    ao = np.abs(o)
    edge_z = frame.z(np.clip(s, 0, frame.length), frame.half[0] + frame.sh)
    target = edge_z - APRON["drop"]
    w = (_smooth((ao - APRON["from"]) / 0.6) * _smooth((APRON["outer"] + APRON["blend"] - ao) / APRON["blend"])
         * _smooth((s - s_lo) / 6.0) * _smooth((s_hi - s) / 6.0))
    h = g.height[rs, cs]
    past = ao - frame.half[0] - frame.sh
    rag = terrain.fbm(X / 7.0, Y / 7.0, SEED + 9, octaves=3)
    shelf = 1.6 + 3.4 * np.clip(rag + 0.35, 0, 1)  # how far out the bank stays near the track's height
    fall = 0.1 * np.minimum(past, shelf) + 0.55 * np.maximum(past - shelf, 0)
    ends = _smooth((s - 2.0) / 6.0) * _smooth((frame.length - 2.0 - s) / 6.0)
    bank = edge_z - 0.07 - fall + 0.16 * rag * _smooth(past / 1.5)
    lumps = terrain.fbm(X / 3.6, Y / 3.6, SEED + 10, octaves=3)
    bank += (0.75 * lumps - 0.5 * np.maximum(0.12 - np.abs(rag), 0) / 0.12) * _smooth((past - 1.3) / 2.2)
    h = np.where(past > 0, h + np.maximum(bank - h, 0) * ends, h)
    new = h * (1 - w) + target * w
    # Bypass ruts: 0.9 m wide, 1.6 m apart (a car's track), 12 cm deep, on the right side.
    bo = bypass_offset(s)
    for k in (-0.8, 0.8):
        e = np.abs(o - (bo + k))
        new -= w * np.where(e < 0.9, 0.12 * 0.5 * (1 + np.cos(math.pi * e / 0.9)), 0.0)
    # Under the rock: below its lowest within a metre, less 8 cm (every land triangle there lies under it).
    inside = in_field(s, o, -1.0)
    if inside.any():
        low = rcr.lowest_near(lambda q: frame.at(q)[1], 1.0)
        new = np.where(inside, np.minimum(new, low(s, o) - 0.08), new)
    g.height[rs, cs] = new


def boulders(ctx):
    """{kind: rows of x, y, size} for wb/scatter.py: what was cleared off the track lies beside it, in heaps of a block or two
    with smaller ones round them. On the open side beyond the rock, on the other beyond the way round."""
    frame = ps.Frame(ctx.by_name[ROAD])
    rng = np.random.default_rng(SEED + 70)
    edge = frame.half[0] + frame.sh
    out = {"rock_m": [], "rock_s": []}

    def add(kind, s, o, size):
        wide = size * (1.0 if kind == "rock_m" else 0.5)  # metres it reaches from its middle
        if not 6.0 < s < frame.length - 9.0:
            return
        if o > 0:
            o = max(o, edge + (1.75 if kind == "rock_m" else 1.35) + 0.5 * wide)
            if rcr.S0 - 1.5 - wide < s < rcr.S1 + 1.5 + wide:
                o = max(o, rcr.O1 + 0.6 + wide)  # off the rock and its edge
        else:
            o = min(o, float(bypass_offset(s)) - 1.9 - wide)
        out[kind].append((*frame.point(s, o), size))

    for side, near, far in ((1, edge + 1.6, 9.5), (-1, 8.6, 14.5)):
        s = 9.0 + 4.0 * rng.random()
        while s < frame.length - 10.0:
            o = side * (near + (far - near) * rng.random() ** 1.5)
            for k in range(int(rng.integers(1, 3))):
                add("rock_m", s + 1.5 * k + rng.normal(0, 0.3), o + rng.normal(0, 0.9) * k, 0.6 + 0.65 * rng.random() ** 1.6)
            for _ in range(int(rng.integers(4, 9))):
                a, d = rng.uniform(0, 2 * math.pi), 0.9 + 1.9 * rng.random() ** 1.4
                add("rock_s", s + d * 1.5 * math.cos(a), o + d * math.sin(a), 0.5 + 0.9 * rng.random() ** 1.8)
            s += rng.uniform(5.0, 11.5)
    return {k: np.array(v) for k, v in out.items()}


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

def challenge(ctx):
    """Cross without grounding the sump, without losing drive for more than 2 s, inside the time limit, driven from the
    descent: the start gantry in the approach ruts before the rock, the finish gantry after it, short of the clearance
    gauge (which faces the other way)."""
    L = ctx.by_name[ROAD].length
    gates = [ck.gate(ctx, ROAD, ENDS[0] - 10.0, "start"), ck.gate(ctx, ROAD, L - 9.0, "finish")]
    return ck.plan(ZONE, NAME, "Rock garden", "rock_crossing",
                   {"max_drive_loss_s": 2, "no_grounding": True, "max_time_s": MAX_TIME_S},
                   ROAD, gates, ck.board(ctx, ROAD, ENDS[0] - 16.0))


# ---------------------------------------------------------------- build

def gauge_place(frame):
    """Where the ground-clearance gauge stands, and a camera's view of it: ((cam xyz), (target xyz))."""
    s = frame.length - 15.0
    o = float(frame.half[0]) + frame.sh + 1.3
    p = frame.point(s, o)
    z = float(frame.z(s, 0))
    cam = frame.point(s + 7.0, -0.3)
    return (cam[0], cam[1], z + 1.3), (p[0], p[1], z - 0.1)


def _sign(frame, ground, coll, s, o, facing, lines, scale_bar=False):
    """A board on two steel posts beside the track at (s, o), facing along `facing` (2D). `lines`: rows of (text, size,
    material, height on the board, x shift); materials 0 steel, 1 yellow, 2 black, 3 red, 4 white. With `scale_bar`, the
    ground-clearance scale (0-40 cm in 5 cm bands and the car's 15 cm). Returns (parts, solid features)."""
    parts = ps.Parts()
    p = frame.point(s, o)
    zg = float(ground.grid.sample(ground.grid.height, p[0], p[1]))
    yaw = ps.facing_yaw(np.asarray(facing, float))

    def put(v, tr, m):
        parts.add(ps.place(v, yaw, (p[0], p[1], zg)), tr, m)

    def box(cx, cz, sx, sz, y0, y1, m):
        put(*ps.prism([(cx - sx / 2, cz - sz / 2), (cx + sx / 2, cz - sz / 2), (cx + sx / 2, cz + sz / 2),
                       (cx - sx / 2, cz + sz / 2)], y0, y1), m)

    w = 1.6
    for x in (-w / 2, w / 2):
        box(x, 0.65, 0.08, 1.7, -0.04, 0.04, 0)  # posts, 0.2 m into the ground
    box(0, 1.45, w + 0.08, 0.08, -0.04, 0.04, 0)  # top beam
    box(0, 1.2, 1.3, 0.34, -0.05, -0.04, 4)  # sign board
    if scale_bar:
        box(0, 0.0, w, 0.06, -0.04, 0.04, 0)  # foot rail, at ground level
        for k in range(8):
            box(-0.35, 0.025 + 0.05 * k, 0.5, 0.05, -0.05, -0.04, 1 if k % 2 == 0 else 2)
        for cm in (10, 20, 30, 40):
            tv, tt, _ = ps.text_mesh(f"{cm}", 0.05, coll, y=-0.052)
            tv[:, 0] += -0.05
            tv[:, 2] += cm / 100
            put(tv, tt, 2)
        box(0, CLEARANCE, w, 0.025, -0.075, -0.045, 3)
        box(0.4, 0.235, 0.72, 0.37, -0.05, -0.04, 4)  # white board behind the labels
    else:
        box(0, 0.62, 1.3, 0.62, -0.05, -0.04, 4)  # a lower board for the lines' key
    for body, size, m, z, x in lines:
        if body == "DOT":
            a = np.linspace(0, 2 * math.pi, 16, endpoint=False)
            poly = [(x + 0.055 * math.cos(q), z + 0.055 * math.sin(q)) for q in a]
            put(*ps.prism(poly, -0.056, -0.052), m)
            continue
        tv, tt, _ = ps.text_mesh(body, size, coll, y=-0.052, align="LEFT" if x < 0 else "CENTER")
        tv[:, 0] += x
        tv[:, 2] += z
        put(tv, tt, m)
    feats = []
    for x in (-w / 2, w / 2):
        q = ps.place(np.array([[x, 0, 0]]), yaw, (p[0], p[1], zg))[0]
        feats.append({"kind": "solid", "zone": ZONE, "what": "sign post", "shape": "box",
                      "centre": [round(float(q[0]), 3), round(float(q[1]), 3), round(zg + 0.75, 3)],
                      "size": [0.08, 0.08, 1.5], "yaw": round(float(yaw), 4)})
    return parts, feats


def _gauge(frame, ground, coll):
    """The ground-clearance gauge at the entrance from the rock_end junction: a steel frame beside the track with a
    board graduated in 5 cm bands from 0 to 40 cm, a red bar at the car's 15 cm, and what the two lines ask. Faces
    drivers coming from rock_end."""
    t = frame.at(frame.length - 15.0)[2]
    parts, feats = _sign(frame, ground, coll, frame.length - 15.0, float(frame.half[0]) + frame.sh + 1.3, t, [
        ("ASTER A1  15 cm", 0.06, 3, CLEARANCE + 0.06, 0.36),
        ("LEDGES: YELLOW 15 cm", 0.045, 2, 0.39, 0.36), ("RED 20 cm", 0.045, 3, 0.33, 0.36),
        ("GROUND CLEARANCE", 0.09, 2, 1.27, 0.0), ("keep the rock under your wheels", 0.055, 2, 1.13, 0.0),
    ], scale_bar=True)
    for f in feats:
        f["what"] = "clearance gauge post"
    return parts, feats


def _key_board(frame, ground, coll):
    """The lines' key before the rock, on the left, facing drivers coming from the descent: which colour is which."""
    s = rcr.S0 - 3.5
    t = frame.at(s)[2]
    return _sign(frame, ground, coll, s, float(frame.half[0]) + frame.sh + 1.6, -t, [
        ("TWO LINES", 0.09, 2, 1.27, 0.0), ("follow the paint on the rock", 0.055, 2, 1.13, 0.0),
        ("DOT", 0, 1, 0.8, -0.52), ("EASY  ledges to 15 cm", 0.055, 2, 0.78, -0.42),
        ("DOT", 0, 3, 0.62, -0.52), ("HARD  20 cm, blind drop", 0.055, 2, 0.60, -0.42),
        (f"sump clear, {MAX_TIME_S} s", 0.05, 2, 0.43, 0.0),
    ])


def _dots(f, frame):
    """Paint dots on the rock beside each line: (x, y, z, nx, ny, nz, line) every 3 m, either side in turn, just outside
    the tyres; only on rock (the surface map), none in the dirt."""
    out = []
    for k, (name, fn) in enumerate(rcr.LINES.items()):
        side = 1 if name == "easy" else -1
        for s in np.arange(rcr.S0 + 3.0 + 1.5 * k, rcr.S1 - 2.5, 3.0):
            for shift in (0.0, 0.4, -0.4, 0.8):
                ss = s + shift
                o = float(fn(ss)) + side * (TRACK / 2 + 0.38)
                if rcr.SURFACE_CODES[int(rcr.surface_at(f, ss, o))] != rcr.ROCK:
                    continue
                z = float(f.height(ss, o))
                e = 0.05
                gs = (float(f.height(ss + e, o)) - float(f.height(ss - e, o))) / (2 * e)
                go = (float(f.height(ss, o + e)) - float(f.height(ss, o - e))) / (2 * e)
                if math.hypot(gs, go) > 0.8:  # not on a ledge's face
                    continue
                n_world = -gs * f.t - go * f.left
                n = np.array([n_world[0], n_world[1], 1.0])
                n /= np.linalg.norm(n)
                x, y = f.world(ss, o)
                out.append((float(x), float(y), z, *n, name))
                break
            side = -side
    return out


def _disc(parts, x, y, z, n, r, m, lift=0.008):
    """A flat disc of radius r on the surface at (x, y, z) facing n, `lift` above it."""
    n = np.asarray(n, float)
    a = np.cross(n, [1.0, 0.0, 0.0])
    a /= np.linalg.norm(a)
    b = np.cross(n, a)
    q = np.linspace(0, 2 * math.pi, 12, endpoint=False)
    ring = np.array([x, y, z]) + n * lift + r * (np.cos(q)[:, None] * a + np.sin(q)[:, None] * b)
    v = np.vstack([[np.array([x, y, z]) + n * lift], ring])
    tris = [[0, 1 + k, 1 + (k + 1) % 12] for k in range(12)]
    parts.add(v, ps.orient_up(v, np.array(tris)), m)


# Cairns where the lines part: (s, o) on the track's frame, and whether it stands on a boulder.
CAIRNS = ((26.2, 0.15), (64.2, 0.55), (72.6, 0.5))


def _cairns(f, mats_index, rng):
    """Small stacks of flat stones, about 0.55 m tall: (parts' pieces, solid features)."""
    pieces, feats = [], []
    for s, o in CAIRNS:
        x, y = f.world(s, o)
        ring = [(s + 0.25 * math.cos(a), o + 0.25 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
        z0 = max(float(f.height(a, b)) for a, b in ring + [(s, o)]) - 0.03
        z = z0
        for k, (r, h) in enumerate(((0.26, 0.15), (0.2, 0.13), (0.15, 0.12), (0.1, 0.1))):
            yaw = rng.uniform(0, 2 * math.pi)
            sx, sy = r * rng.uniform(0.85, 1.15), r * rng.uniform(0.7, 0.95)
            v, t = _stone(sx, sy, h / 2, yaw, (float(x) + rng.normal(0, 0.015), float(y) + rng.normal(0, 0.015), z + h / 2))
            pieces.append((v, t))
            z += h * 0.88
        feats.append({"kind": "solid", "zone": ZONE, "what": "cairn", "shape": "cylinder",
                      "centre": [round(float(x), 3), round(float(y), 3), round((z0 + z) / 2, 3)],
                      "radius": 0.26, "height": round(z - z0, 3)})
    return pieces, feats


def _stone(a, b, c, yaw, centre):
    """A flattened, slightly lumpy ellipsoid."""
    nu, nv = 10, 6
    verts = [[0, 0, -c], [0, 0, c]]
    for i in range(1, nv):
        th = math.pi * i / nv
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            k = 1 + 0.06 * math.sin(3 * ph + i)
            verts.append([a * k * math.sin(th) * math.cos(ph), b * k * math.sin(th) * math.sin(ph), -c * math.cos(th)])
    v = np.array(verts)
    ca, sa = math.cos(yaw), math.sin(yaw)
    v = v @ np.array([[ca, sa, 0], [-sa, ca, 0], [0, 0, 1]]) + np.asarray(centre)
    tris = []
    ring = lambda i, j: 2 + (i - 1) * nu + j % nu  # noqa: E731
    for j in range(nu):
        tris.append([0, ring(1, j + 1), ring(1, j)])
        tris.append([1, ring(nv - 1, j), ring(nv - 1, j + 1)])
        for i in range(1, nv - 1):
            tris += [[ring(i, j), ring(i, j + 1), ring(i + 1, j + 1)], [ring(i, j), ring(i + 1, j + 1), ring(i + 1, j)]]
    return v, ps.orient_out(v, np.array(tris), np.asarray(centre))


def rut_features(frame):
    out = []
    for r in ruts(frame):
        ss = np.arange(r["s0"], r["s1"] + 0.01, 1.0)
        oc = rut_shape.middle(r, ss)
        out.append(rut_shape.feature(r, ROAD, ZONE, np.column_stack([frame.point(ss, oc), frame.z(ss, oc)])))
    return out


def field_detail(f, ij):
    """wb_detail per vertex of the rock's mesh (bake_ground.py _DETAIL): dry; worn in the wheel tracks of both lines
    on the dirt; its height over the dirt round it (on the rock, soil creeps up its foot, and over the rock that only
    just shows; the caller sets the dirt's own corners to 0.6 m, as the track's, as there the same number is how far the dirt
    is from mud, and it is dry); rubber where the lines' tyres climb the rock."""
    s = rcr.S0 + ij[:, 0] * rcr.STEP
    o = rcr.O0 + ij[:, 1] * rcr.STEP
    rock, dirt, _ = rcr.relief_grid()
    over = np.clip(rock - dirt, 0, None)[ij[:, 0], ij[:, 1]]
    worn = np.zeros(len(s))
    rubber = np.zeros(len(s))
    for fn in rcr.LINES.values():
        for side in (-1, 1):
            wheel = np.abs(o - (fn(s) + side * TRACK / 2))
            track = _smooth((0.22 - wheel) / 0.16)
            worn = np.maximum(worn, track)
            rubber = np.maximum(rubber, track * _smooth((over - 0.02) / 0.08))
    ends = _smooth((s - rcr.S0) / 2.0) * _smooth((rcr.S1 - s) / 2.0)
    return np.column_stack([np.full(len(s), -0.1), worn * (over < 0.01) * ends, over, rubber * ends])


def field_normals(f, ij, tris):
    """Per vertex, the field's normal over the reach of the vertex's own triangles: sharp where the triangles are small
    (the ledges' noses), smooth where they are large. (The 5 cm slope at the vertex alone, spread over a triangle metres
    wide, shaded the crest like a quilt.)"""
    z = f.z
    ni, nj = z.shape
    reach = np.ones(len(ij), np.int32)
    for a, b in ((0, 1), (1, 2), (2, 0)):
        d = np.abs(ij[tris[:, a]] - ij[tris[:, b]]).max(axis=1)
        np.maximum.at(reach, tris[:, a], d)
        np.maximum.at(reach, tris[:, b], d)
    r = np.clip(reach // 2, 1, 32)
    i, j = ij[:, 0], ij[:, 1]
    i0, i1 = np.clip(i - r, 0, ni - 1), np.clip(i + r, 0, ni - 1)
    j0, j1 = np.clip(j - r, 0, nj - 1), np.clip(j + r, 0, nj - 1)
    gi = (z[i1, j] - z[i0, j]) / (np.maximum(i1 - i0, 1) * rcr.STEP)
    gj = (z[i, j1] - z[i, j0]) / (np.maximum(j1 - j0, 1) * rcr.STEP)
    n = -gi[:, None] * np.array([*f.t, 0.0]) - gj[:, None] * np.array([*f.left, 0.0]) + np.array([0, 0, 1.0])
    return n / np.linalg.norm(n, axis=1, keepdims=True)


def build(ctx):
    import bpy  # noqa: F401
    from .. import materials, scene
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    coll = ctx.coll("RockGarden")
    mats = ctx.mats
    line = line_fn(frame.length)

    dirt = ps.tinted(mats, "dirt", "WB_rock_garden_dirt", 1.0, 0.05)
    shoulder = ps.tinted(mats, "dirt", "WB_rock_garden_shoulder", 1.0, 0.05)
    rock_mat = ps.tinted(mats, "rock", "WB_rock_garden_rock", 0.85, 0.0, box=True)
    white = materials.flat("WB_rock_garden_white", (0.8, 0.8, 0.78), 0.5)
    red = materials.flat("WB_rock_garden_red", (0.6, 0.04, 0.02), 0.45)
    steel = materials.flat("WB_rock_garden_steel", (0.35, 0.36, 0.37), 0.45, metallic=0.8)
    yellow = materials.flat("WB_rock_garden_yellow", (0.75, 0.55, 0.02), 0.45)
    black = materials.flat("WB_rock_garden_black", (0.02, 0.02, 0.02), 0.5)
    paint_y = materials.flat("WB_rock_garden_paint_yellow", (0.85, 0.62, 0.03), 0.55)
    paint_r = materials.flat("WB_rock_garden_paint_red", (0.7, 0.05, 0.03), 0.55)

    # The track, rebuilt with its ruts, cut out where the rock is.
    rows = np.union1d(np.append(np.arange(0.0, frame.length - 0.25 * DS, DS), frame.length), [rcr.S0, rcr.S1])
    rib = ps.Ribbon(frame, rows, _units(frame))
    mid = (rows[:-1] + rows[1:]) / 2
    rib.cut[(mid > rcr.S0) & (mid < rcr.S1), :] = True
    S = np.repeat(rows[:, None], rib.m, 1)
    dz = rut_depth(frame, S, rib.offsets)
    rib.verts[:, 2] -= dz.ravel()
    tris, mi = rib.triangles(rib.cell_materials(0, 1))
    verts = rib.all_verts()
    tris = ps.orient_up(verts, tris)
    me = scene.make_mesh(f"road_{ROAD}", verts, tris, scene.loop_values(rib.all_uv(), tris), mi)
    detail = np.zeros((len(verts), 4))
    detail[:, 0], detail[:, 2] = -0.1, 0.6
    detail[:, 1] = rut_shape.worn(ruts(frame), S, rib.offsets).ravel()
    detail[:, 3] = np.repeat(line(rows), rib.m)
    scene.point_color(me, "wb_detail", detail)
    obj = bpy.data.objects.get(f"Road_{ROAD}")
    if obj is not None:
        ps.replace_mesh(obj, me, [dirt, shoulder])
    else:
        obj = scene.add_object(f"Road_{ROAD}", me, coll, [dirt, shoulder])
        obj["road"], obj["surface"], obj["zone"] = ROAD, road.surface, ZONE

    # The rock: the very triangles the tyres feel; rock or packed dirt by the surface map. The loose stones are felt
    # (the map's gravel) and seen as the stones pressed into the mesh and the soil's own pebbles: drawn as a material of
    # their own they made hard-edged patches, as each triangle takes one material.
    f, ij, z, ftris, data, header = field(ctx)
    s = rcr.S0 + ij[:, 0] * rcr.STEP
    o = rcr.O0 + ij[:, 1] * rcr.STEP
    xy = f.world(s, o)
    fv = np.column_stack([xy, z])
    cen_s = s[ftris].mean(1)
    cen_o = o[ftris].mean(1)
    code = rcr.surface_at(f, cen_s, cen_o)
    fm = np.where(code == 0, 0, 1)
    fp = ps.Parts()
    fp.add(fv, ftris, fm)
    fobj = fp.make("RockGarden_field", coll, [rock_mat, dirt])
    fobj.data.normals_split_custom_set_from_vertices(field_normals(f, ij, ftris).tolist())
    # Per face corner, so a vertex on the rock's edge reads as the rock's foot on the rock's triangles and as dry soil
    # on the dirt's: per vertex, the dirt took the foot's height there as its distance from mud, in triangle patches.
    me = fobj.data
    lv = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", lv)
    pm = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", pm)
    pn = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", pn)
    corner = field_detail(f, ij)[lv]
    on_dirt = np.repeat(pm, pn) == 1
    # The rock's corners on its edge are at its foot, so the stone fades into the soil inside its own triangles: where
    # the surface map's edge ran past rock already a few centimetres up, the stone stopped at the triangles' edges.
    # A real face on the edge (8 cm or more) stays stone.
    edge = np.zeros(len(ij), bool)
    edge[lv[on_dirt]] = True
    corner[~on_dirt & edge[lv] & (corner[:, 2] < 0.08), 2] = 0.0
    corner[on_dirt, 2] = 0.6
    scene.corner_color(me, "wb_detail", corner)
    fobj["surface"] = "rock"

    # The marks: paint dots on the rock beside each line (drawn only: a few millimetres of paint).
    mp = ps.Parts()
    for x, y, zz, nx, ny, nz, name in _dots(f, frame):
        _disc(mp, x, y, zz, (nx, ny, nz), 0.06, 0 if name == "easy" else 1)
    mobj = mp.make("RockGarden_marks", coll, [paint_y, paint_r])
    mobj["drawn_only"] = True
    # Cairns where the lines part.
    cp = ps.Parts()
    pieces, cairn_feats = _cairns(f, 0, np.random.default_rng(SEED + 3))
    for v, t in pieces:
        cp.add(v, t, 0)
    cp.make("RockGarden_cairns", coll, [rock_mat])

    gp, gauge_feats = _gauge(frame, ctx.ground, coll)
    gp.make("RockGarden_gauge", coll, [steel, yellow, black, red, white])
    kp, key_feats = _key_board(frame, ctx.ground, coll)
    kp.make("RockGarden_key", coll, [steel, yellow, black, red, white])

    feature = dict(header)
    feature["road"] = ROAD
    feature["_bytes"] = data  # written to rock_field.bin by export.write
    return [feature] + rut_features(frame) + cairn_feats + gauge_feats + key_feats + ck.build(ctx, challenge(ctx))


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    f, ij, z, tris, data, header = field(ctx)
    # The mesh: whole (no cracks), covering its rectangle once.
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), axis=1)
    u, c = np.unique(e, axis=0, return_counts=True)
    one = u[c == 1]
    border = lambda v: (ij[v, 0] == 0) | (ij[v, 0] == rcr.NI) | (ij[v, 1] == 0) | (ij[v, 1] == rcr.NJ)  # noqa: E731
    along = (ij[one[:, 0], 0] == ij[one[:, 1], 0]) | (ij[one[:, 0], 1] == ij[one[:, 1], 1])
    cracks = int((~(border(one[:, 0]) & border(one[:, 1]) & along)).sum())
    A = ij[tris].astype(float)
    area = 0.5 * ((A[:, 1, 0] - A[:, 0, 0]) * (A[:, 2, 1] - A[:, 0, 1]) - (A[:, 1, 1] - A[:, 0, 1]) * (A[:, 2, 0] - A[:, 0, 0]))
    check(cracks == 0 and (c <= 2).all() and abs(area.sum() - rcr.NI * rcr.NJ) < 1e-6 and (area > 0).all(),
          f"rock garden: the rock's mesh is whole ({len(tris)} triangles, {len(ij)} vertices, {cracks} cracks)")
    # Within MAX_ERROR of the 5 cm field at random grid points.
    rng = np.random.default_rng(5)
    gi = rng.integers(0, rcr.NI, 6000)
    gj = rng.integers(0, rcr.NJ, 6000)
    zm = mesh_height(ij, z, tris, gi + 0.0, gj + 0.0)
    err = np.abs(zm - f.z[gi, gj]).max()
    # Refined to MAX_ERROR at each split's middle; between them it can be a little more. Drawn and felt are these very
    # triangles either way: this is how true they are to the design.
    check(err <= 0.01, f"rock garden: the mesh is within 1 cm of the rock's 5 cm field ({1000 * err:.1f} mm)")
    # Its edges meet what is round them.
    origin, t = _origin(frame)
    hq = land_quantised(ctx.ground)
    left = np.array([-t[1], t[0]])
    gaps = []
    for ss, oo in ((np.full(200, rcr.S0), np.linspace(rcr.O0, rcr.O1, 200)), (np.full(200, rcr.S1), np.linspace(rcr.O0, rcr.O1, 200)),
                   (np.linspace(rcr.S0, rcr.S1, 600), np.full(600, rcr.O0)), (np.linspace(rcr.S0, rcr.S1, 600), np.full(600, rcr.O1))):
        p = origin + t * ss[:, None] + left * oo[:, None]
        out = np.maximum(land_at(ctx.ground, p[:, 0], p[:, 1], hq), road_surface(frame, ss, oo))
        gaps.append(f.height(ss, oo) - out)
    gaps = np.concatenate(gaps)
    check(gaps.min() > -0.002 and gaps.max() < 0.012, f"rock garden: the rock meets the track and the land at its edges ({1000 * gaps.min():.1f} to {1000 * gaps.max():.1f} mm over them)")
    # The land under it stays under it.
    ss = rng.uniform(rcr.S0 + 0.05, rcr.S1 - 0.05, 20000)
    oo = rng.uniform(rcr.O0 + 0.05, rcr.O1 - 0.05, 20000)
    p = origin + t * ss[:, None] + left * oo[:, None]
    under = f.height(ss, oo) - land_at(ctx.ground, p[:, 0], p[:, 1], hq)
    check(under.min() > 0.0, f"rock garden: the land lies under the rock everywhere ({100 * under.min():.1f} cm at the least)")
    # The lines: on the rock, apart where they should be, steps the car can take (tests/rockCrawl.test.ts drives them).
    s = np.arange(rcr.S0 + 2, rcr.S1 - 2, 0.05)
    for name, fn in rcr.LINES.items():
        o = fn(s)
        check((np.abs(o) + TRACK / 2 + 0.2 < min(-rcr.O0, rcr.O1)).all(), f"rock garden: the {name} line keeps the car on the rock")
    gap = np.abs(rcr.EASY(s) - rcr.HARD(s))
    apart = gap[(s < rcr.GULLY[0] - 4) | (s > rcr.GULLY[1] + 3)]
    check(np.median(apart) > 2.5, f"rock garden: the lines part (median {np.median(apart):.1f} m apart outside the gully)")
    steps = {}
    for name, fn in rcr.LINES.items():
        worst = 0.0
        for side in (-1, 1):
            zz = f.height(s, fn(s) + side * TRACK / 2)
            rise = zz[3:] - zz[:-3] + 0.085 * 0.15  # over 15 cm of travel, less the track's own fall
            worst = max(worst, float(np.abs(rise).max()))
        steps[name] = worst
    check(steps["easy"] <= 0.17 and 0.17 <= steps["hard"] <= 0.25,
          f"rock garden: steps under a wheel up to {100 * steps['easy']:.0f} cm on the easy line, {100 * steps['hard']:.0f} cm on the hard line")
    rock_share = float((f.surface == 0).mean())
    check(0.35 < rock_share < 0.85, f"rock garden: rock over {100 * rock_share:.0f} % of it, packed dirt and loose stones between")
    dots = _dots(f, frame)
    check(sum(d[-1] == "easy" for d in dots) >= 15 and sum(d[-1] == "hard" for d in dots) >= 15,
          f"rock garden: paint dots mark both lines ({sum(d[-1] == 'easy' for d in dots)} yellow, {sum(d[-1] == 'hard' for d in dots)} red)")
    for (cs, co) in CAIRNS:
        clear = min(abs(co - float(fn(cs))) for fn in rcr.LINES.values()) - (TRACK / 2 + 0.2) - 0.26
        check(clear > 0.1, f"rock garden: the cairn at s {cs:.1f} stands clear of both lines ({clear:.2f} m)")
    check(data and len(data) < 2_000_000, f"rock garden: rock_field.bin is {len(data) / 1024:.0f} KB")
    # The ruts and apron.
    s, o = np.arange(12.0, 16.0, 0.05)[:, None], TRACK / 2 + np.arange(-0.15, 0.15, 0.01)[None]
    d = rut_depth(frame, s, o).max()
    check(0.8 * RUT["depth"] < d <= RUT["depth"] + 1e-6, f"rock garden: approach ruts {100 * d:.0f} cm deep in the wheel tracks")
    clear = np.abs(rut_depth(frame, np.arange(rcr.S0, rcr.S1, 0.1)[:, None], np.arange(-2.3, 2.3, 0.1)[None])).max()
    check(clear < 1e-9, "rock garden: no rut reaches the rock")
    half = float(frame.half[0])
    g = ctx.ground.grid
    s = np.arange(rcr.S1 + 1.0, APRON["s"][1] - 5, 1.0)
    for side in (1, -1):
        o = side * 3.3
        p = frame.point(s, np.full_like(s, o))
        gz = g.sample(g.height, p[:, 0], p[:, 1])
        sh = frame.z(s, side * (half + frame.sh))
        check((gz < sh - 0.03).all() and (gz > sh - 0.4).all(),
              f"rock garden: apron ({'left' if side > 0 else 'right'}) just below the shoulder past the rock ({(sh - gz).min():.2f}-{(sh - gz).max():.2f} m)")


def mesh_height(ij, z, tris, u, v):
    """The mesh's height at grid coordinates (u, v) (vectorised; a cell index over the triangles' boxes)."""
    B = 8
    nbi, nbj = rcr.NI // B + 1, rcr.NJ // B + 1
    P = ij[tris]
    lo = P.min(1) // B
    hi = P.max(1) // B
    cells = {}
    for k in range(len(tris)):
        for bi in range(lo[k, 0], min(hi[k, 0], nbi - 1) + 1):
            for bj in range(lo[k, 1], min(hi[k, 1], nbj - 1) + 1):
                cells.setdefault(bi * nbj + bj, []).append(k)
    out = np.full(len(u), np.nan)
    for n in range(len(u)):
        b = int(min(u[n], rcr.NI - 1e-9) // B) * nbj + int(min(v[n], rcr.NJ - 1e-9) // B)
        for k in cells.get(b, ()):
            a, p, q = P[k]
            d = (p[0] - a[0]) * (q[1] - a[1]) - (p[1] - a[1]) * (q[0] - a[0])
            l1 = ((u[n] - a[0]) * (q[1] - a[1]) - (v[n] - a[1]) * (q[0] - a[0])) / d
            l2 = ((p[0] - a[0]) * (v[n] - a[1]) - (p[1] - a[1]) * (u[n] - a[0])) / d
            if l1 >= -1e-9 and l2 >= -1e-9 and l1 + l2 <= 1 + 1e-9:
                t = tris[k]
                out[n] = z[t[0]] * (1 - l1 - l2) + z[t[1]] * l1 + z[t[2]] * l2
                break
    return out
