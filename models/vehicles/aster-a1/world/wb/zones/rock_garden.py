"""Zone 4, the rock garden (world step 4c; docs/TEST_DRIVE.md sections 3.2 and 3.4).

A 120 m dirt track from the foot of the ridge descent to the rock garden junction, with 52 sculpted rocks 10-35 cm
high on packed dirt. Articulation is the lesson: rocks set under one wheel at a time, in diagonal pairs a wheelbase
apart, lift one wheel while its opposite drops, so the open differential spins the light wheel. A line weaves
through, marked by posts; on it nothing taller than 13 cm passes under the middle of the car (ground clearance
about 15 cm), while the straight line down the middle grounds out on the tall rocks.

Each rock is a closed form the physics evaluates directly (section 3.4's rounded lump, given natural outlines):

    z = base(x, y) + h * (1 - rho^2)^0.6 * (1 + tilt * rho * cos(phi - tilt_dir))      for rho < 1
    (u, v) = (x, y) - centre turned by -yaw;  phi = atan2(v / b, u / a)
    rho = hypot(u / a, v / b) / (1 + sum(amp * cos(k * phi + phase) for k, amp, phase in lobes))

`base` is the track's surface (roads.json's centreline and camber, with the ruts) or the ground. The drawn mesh
is that formula sampled on rings, with a few millimetres of chipped facets: within 1 cm where a tyre can touch.

The track itself is rebuilt here on a finer grid (as the pothole lane is) so its two approach ruts are in the
mesh the car is drawn on; shape_ground levels a packed-dirt apron beside the rocks with a pair of bypass ruts worn
into it.
"""

import importlib
import math

import numpy as np

from . import potholes_surface as ps

importlib.reload(ps)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)

NAME = "rock_garden"
ZONE = 4
ROAD = "rock_garden"
SEED = 4404
DS = 0.5
RING = 40  # points round each rock
RHO = [0.0, 0.15, 0.3, 0.43, 0.55, 0.65, 0.74, 0.81, 0.87, 0.915, 0.95, 0.975, 0.99, 0.998, 1.0]
EXP = 0.6

# The car (docs/TEST_DRIVE.md section 3.6): track, wheelbase, tyre width, clearance.
TRACK = 1.53
WHEELBASE = 2.55
TYRE_W = 0.2
CLEARANCE = 0.15
BODY_HALF = 0.45  # the sump, gearbox and rear beam lie within this of the car's centreline
LOW = 0.11  # nothing taller passes under them on the line (4 cm under the clearance: room for a driver
# a little off the line and for the springs compressed on a rock; step 8 zone drives)
CAR_HALF_WIDTH = 0.86

ROCKS = (24.0, 24.0)  # metres free of rocks at each end (ruts, junctions, the gauge)
RUT = {"width": 0.36, "depth": 0.06, "fade": 3.0, "offsets": (-TRACK / 2, TRACK / 2)}
APRON = {"s": (40.0, 110.0), "inner": 3.2, "outer": 9.0, "blend": 4.0, "drop": 0.13}


def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- the line

def line_fn(length=118.85):
    """The line through the rocks: the car's centre, as an offset from the track's centre, by s. A slow weave
    across the track, 0.85 m each side, eased in and out at the ends."""
    s0, s1 = ROCKS[0] - 4, length - ROCKS[1] + 4

    def line(s):
        s = np.asarray(s, float)
        env = _smooth((s - s0) / 6.0) * _smooth((s1 - s) / 6.0)
        return 0.85 * env * np.sin(2 * math.pi * (s - s0) / 30.0)
    return line


# ---------------------------------------------------------------- rocks as closed forms (pure numpy)

def rock_height(r, u, v):
    """Height above its base of rock `r` at local coordinates (u, v): the exported formula."""
    a, b = r["a"], r["b"]
    phi = np.arctan2(v / b, u / a)
    lobe = 1.0 + sum(amp * np.cos(k * phi + ph) for k, amp, ph in r["lobes"])
    rho = np.hypot(u / a, v / b) / lobe
    tau, psi = r["tilt"]
    core = np.clip(1 - rho * rho, 0, None) ** EXP
    return np.where(rho < 1, r["h"] * core * (1 + tau * rho * np.cos(phi - psi)), 0.0)


def rock_peak(r):
    rho = np.linspace(0, 1, 400)
    return float(r["h"] * ((1 - rho ** 2) ** EXP * (1 + abs(r["tilt"][0]) * rho)).max())


def rock_reach(r):
    """Radius of a circle round the rock's centre that holds all of it."""
    return max(r["a"], r["b"]) * (1 + sum(abs(amp) for _, amp, _ in r["lobes"]))


def to_local(r, x, y):
    dx, dy = x - r["x"], y - r["y"]
    ca, sa = math.cos(r["yaw"]), math.sin(r["yaw"])
    return dx * ca + dy * sa, -dx * sa + dy * ca


def rock_rings(r, rng=None):
    """The drawn rock: world xy and height above base of every vertex on its rings (RHO x RING, then the centre),
    with drawn-only chips of up to `chip` metres on the inner rings."""
    phi = np.linspace(0, 2 * math.pi, RING, endpoint=False)
    lobe = 1.0 + sum(amp * np.cos(k * phi + ph) for k, amp, ph in r["lobes"])
    loops = []
    hts = []
    tau, psi = r["tilt"]
    for rho in RHO[:0:-1]:  # outermost first, centre last
        u = r["a"] * rho * lobe * np.cos(phi)
        v = r["b"] * rho * lobe * np.sin(phi)
        loops.append((u, v))
        hts.append(r["h"] * max(1 - rho * rho, 0) ** EXP * (1 + tau * rho * np.cos(phi - psi)))
    u = np.concatenate([l[0] for l in loops] + [[0.0]])
    v = np.concatenate([l[1] for l in loops] + [[0.0]])
    z = np.concatenate(hts + [[r["h"]]])
    if rng is not None:
        # Chipped facets: inner vertices nudged up or down by up to 4 mm (drawn only; within the 1 cm budget).
        n_rim = RING * 2
        z[n_rim:] += rng.uniform(-0.004, 0.004, len(z) - n_rim) * (z[n_rim:] > 0.02)
    ca, sa = math.cos(r["yaw"]), math.sin(r["yaw"])
    x = r["x"] + u * ca - v * sa
    y = r["y"] + u * sa + v * ca
    return x, y, z


def rock_tris():
    return ps.rings_mesh(len(RHO) - 1, RING, centre=True)


def _make_rock(rng, h_range, ab_range, x, y, yaw=None):
    h = rng.uniform(*h_range)
    a = rng.uniform(*ab_range)
    b = max(a * rng.uniform(0.55, 0.95), 0.2)
    # Lobed, leaning outlines: no two alike, none a dome.
    lobes = [[2, rng.uniform(0.04, 0.16), rng.uniform(0, 2 * math.pi)],
             [3, rng.uniform(0.02, 0.10), rng.uniform(0, 2 * math.pi)],
             [4, rng.uniform(0.0, 0.05), rng.uniform(0, 2 * math.pi)]]
    tilt = [rng.uniform(0.1, 0.4), rng.uniform(0, 2 * math.pi)]
    r = {"x": x, "y": y, "a": a, "b": b, "yaw": rng.uniform(0, 2 * math.pi) if yaw is None else yaw,
         "lobes": lobes, "tilt": tilt, "h": h}
    # h is the formula's scale; keep the peak (with the tilt) within 10-35 cm.
    r["h"] = h / (rock_peak(r) / h)
    return r


class Field:
    """Rock heights over the track on a fine (s, o) grid, for placing rocks and finding the line."""

    def __init__(self, frame, ds=0.05, do=0.05):
        self.frame = frame
        self.s = np.arange(ROCKS[0] - 6, frame.length - ROCKS[1] + 6, ds)
        self.o = np.arange(-2.5, 2.5 + 1e-9, do)
        self.H = np.zeros((len(self.s), len(self.o)))
        c, _, t, left, _ = frame.at(self.s[0])
        self.origin, self.t, self.left = c - t * self.s[0], t, left  # the track is straight

    def world(self, s, o):
        return self.origin + self.t * np.asarray(s)[..., None] + self.left * np.asarray(o)[..., None]

    def stamp(self, r, H=None):
        H = self.H if H is None else H
        sc, oc = self.so(r)
        reach = rock_reach(r)
        i = (self.s > sc - reach) & (self.s < sc + reach)
        j = (self.o > oc - reach) & (self.o < oc + reach)
        S, O = np.meshgrid(self.s[i], self.o[j], indexing="ij")
        p = self.world(S, O)
        u, v = to_local(r, p[..., 0], p[..., 1])
        sub = H[np.ix_(i, j)]
        H[np.ix_(i, j)] = np.maximum(sub, rock_height(r, u, v))
        return H

    def so(self, r):
        d = np.array([r["x"], r["y"]]) - self.origin
        return float(d @ self.t), float(d @ self.left)

    def band_max(self, H, centre_o, half):
        """Largest height within `half` of a lateral position per s row (centre_o one per row)."""
        mask = np.abs(self.o[None, :] - np.asarray(centre_o)[:, None]) < half
        return np.where(mask, H, 0).max(1)


def design(frame):
    """The rocks on the track (and a few on the apron), the line, the marker posts. Fixed by SEED."""
    rng = np.random.default_rng(SEED)
    L = frame.length
    line = line_fn(L)
    F = Field(frame)
    ol = line(F.s)
    rocks = []

    def free(r, gap=0.06):
        return all(math.hypot(r["x"] - q["x"], r["y"] - q["y"]) > rock_reach(r) + rock_reach(q) + gap for q in rocks)

    def line_ok(H):
        return (F.band_max(H, ol, BODY_HALF) <= LOW).all()

    def add(r, kind):
        H = F.stamp(r, F.H.copy())
        if not free(r) or not line_ok(H):
            return False
        r["role"] = kind
        r["on"] = "road"
        F.H = H
        rocks.append(r)
        return True

    # 1. Diagonal pairs: a rock under one front wheel, another under the opposite wheel a wheelbase on. Driving
    #    the line, one wheel climbs, the diagonally opposite one hangs: the open-diff lesson.
    side = 1
    for s0 in np.arange(ROCKS[0] + 4, L - ROCKS[1] - 4, 10.5):
        for ds, sd in ((0.0, side), (WHEELBASE, -side)):
            s = s0 + ds + rng.normal(0, 0.15)
            for _ in range(60):
                o = float(line(s)) + sd * (TRACK / 2 + rng.normal(0, 0.05))
                p = F.world(s, o)
                if add(_make_rock(rng, (0.16, 0.24), (0.2, 0.26), p[0], p[1]), "wheel"):  # narrow, so their rims stay
                    # clear of the sump a little off the line
                    break
        side = -side
    # 2. Blockers: tall rocks across the middle of the track where the line has gone to one side, so the
    #    straight way down the middle grounds out.
    for s in np.arange(ROCKS[0] + 2, L - ROCKS[1], 3.0):
        o_line = float(line(s))
        if abs(o_line) < 0.55:
            continue
        for _ in range(40):
            o = -np.sign(o_line) * rng.uniform(0.0, 0.6)
            p = F.world(s + rng.normal(0, 0.6), o)
            if add(_make_rock(rng, (0.24, 0.35), (0.34, 0.5), p[0], p[1]), "blocker"):
                break
    # 3. The rest: rocks of every size across the track and its edges, wherever the line stays clear.
    tries = 0
    while sum(1 for r in rocks) < 44 and tries < 4000:
        tries += 1
        s = rng.uniform(ROCKS[0], L - ROCKS[1])
        o = rng.uniform(-2.3, 2.3)
        p = F.world(s, o)
        tall = rng.random() < 0.5
        r = _make_rock(rng, (0.16, 0.34) if tall else (0.10, 0.16), (0.24, 0.48) if tall else (0.2, 0.36), p[0], p[1])
        add(r, "scatter")
    # 4. A few on the apron beside the track (on the ground).
    s_lo, s_hi = APRON["s"]
    tries = 0
    apron = []
    while len(apron) < 8 and tries < 500:
        tries += 1
        s = rng.uniform(s_lo + 6, s_hi - 6)
        o = rng.choice([-1, 1]) * rng.uniform(APRON["inner"] + 0.6, APRON["outer"] - 0.5)
        if -7.6 < o < -4.4:  # keep the bypass ruts clear
            continue
        p = F.world(s, o)
        r = _make_rock(rng, (0.12, 0.35), (0.3, 0.5), p[0], p[1])
        if all(math.hypot(r["x"] - q["x"], r["y"] - q["y"]) > rock_reach(r) + rock_reach(q) + 0.3 for q in rocks + apron):
            r["role"], r["on"] = "apron", "ground"
            apron.append(r)
    rocks += apron
    for i, r in enumerate(rocks):
        r["id"] = i
        r["s"], r["o"] = F.so(r)
    posts = _posts(F, rocks, line, L)
    return rocks, line, posts, F


def _posts(F, rocks, line, L):
    """Marker posts in pairs either side of the line, every 9 m: white with a red band left of the line,
    blue right of it (seen driving from the descent). They stand 1.35 m from the line, so a car on the
    line clears them by half a metre."""
    posts = []
    for s in np.arange(ROCKS[0] - 2, L - ROCKS[1] + 3, 9.0):
        for side in (1, -1):
            for shift in (0.0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5):
                ss = s + shift
                o = float(np.clip(float(line(ss)) + side * 1.35, -2.55, 2.55))
                p = F.world(ss, o)
                if all(math.hypot(p[0] - r["x"], p[1] - r["y"]) > rock_reach(r) + 0.12 for r in rocks):
                    posts.append({"s": float(ss), "o": o, "x": float(p[0]), "y": float(p[1]), "side": side})
                    break
    return posts


# ---------------------------------------------------------------- the track's surface with its ruts

def ruts(frame):
    """The approach ruts at each end, where cars wait their turn and spin their wheels: (s0, s1, offset)."""
    L = frame.length
    return [(7.0, 21.0, o) for o in RUT["offsets"]] + [(L - 21.0, L - 7.0, o) for o in RUT["offsets"]]


def rut_depth(frame, s, o):
    """How far below the track's surface the ruts are at (s, o): the exported profile."""
    s, o = np.asarray(s, float), np.asarray(o, float)
    d = np.zeros(np.broadcast(s, o).shape)
    w, D, fade = RUT["width"], RUT["depth"], RUT["fade"]
    for s0, s1, off in ruts(frame):
        e = np.abs(o - off)
        f = _smooth((s - s0) / fade) * _smooth((s1 - s) / fade)
        d = np.maximum(d, np.where(e < w / 2, D * f * 0.5 * (1 + np.cos(2 * math.pi * e / w)), 0.0))
    return d


def track_z(frame, s, o):
    return frame.z(s, o) - rut_depth(frame, s, o)


def _units(frame):
    half = float(frame.half[0])
    base = list(np.linspace(-1, 1, 13))
    for off in RUT["offsets"]:
        base += list((off + np.arange(-0.2, 0.2001, 0.05)) / half)
    return np.unique(np.round(base, 6))


# ---------------------------------------------------------------- ground: the apron and its bypass ruts

def bypass_offset(s):
    """The bypass ruts' centre, right of the track (looking toward rock_end): drivers who skip the rocks."""
    return -6.0 + 0.45 * np.sin(np.asarray(s, float) / 9.0)


def shape_ground(ctx):
    """Levels a packed-dirt apron 3-9 m out from the track's centre, beside the rocks, a little below the
    track's shoulder; then wears a pair of bypass ruts into it on one side, 12 cm deep."""
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    g = ctx.ground.grid
    c0, _, t, left, _ = frame.at(0.0)
    s_lo, s_hi = APRON["s"]
    # Only the cells near the track (it is straight: a box round it).
    pts = np.array([frame.point(s_lo - 8, 0), frame.point(s_hi + 8, 0)])
    pad = APRON["outer"] + APRON["blend"] + 2
    r0, c0i = g.index(pts[:, 0].min() - pad, pts[:, 1].min() - pad)
    r1, c1i = g.index(pts[:, 0].max() + pad, pts[:, 1].max() + pad)
    rs = slice(max(int(r0), 0), min(int(r1) + 2, g.n))
    cs = slice(max(int(c0i), 0), min(int(c1i) + 2, g.n))
    X, Y = g.x[rs, cs], g.y[rs, cs]
    d = np.stack([X - c0[0], Y - c0[1]], -1)
    s = d @ t
    o = d @ left
    ao = np.abs(o)
    target = frame.z(np.clip(s, 0, frame.length), frame.half[0] + frame.sh) - APRON["drop"]
    w = (_smooth((ao - APRON["inner"]) / 0.6) * _smooth((APRON["outer"] + APRON["blend"] - ao) / APRON["blend"])
         * _smooth((s - s_lo) / 6.0) * _smooth((s_hi - s) / 6.0))
    h = g.height[rs, cs]
    new = h * (1 - w) + target * w
    # Bypass ruts: 0.9 m wide, 1.6 m apart (a car's track), 12 cm deep, on the right side.
    bo = bypass_offset(s)
    for k in (-0.8, 0.8):
        e = np.abs(o - (bo + k))
        new -= w * np.where(e < 0.9, 0.12 * 0.5 * (1 + np.cos(math.pi * e / 0.9)), 0.0)
    g.height[rs, cs] = new


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

def challenge(ctx):
    """Cross without grounding the sump and without losing drive for more than 2 s, driven from the descent:
    the start gantry in the approach ruts before the rocks (ROCKS keeps 24 m clear), the finish gantry after
    them, short of the clearance gauge (which faces the other way)."""
    L = ctx.by_name[ROAD].length
    gates = [ck.gate(ctx, ROAD, ROCKS[0] - 10.0, "start"), ck.gate(ctx, ROAD, L - 9.0, "finish")]
    return ck.plan(ZONE, NAME, "Rock garden", "rock_crossing", {"max_drive_loss_s": 2, "no_grounding": True},
                   ROAD, gates, ck.board(ctx, ROAD, ROCKS[0] - 16.0))


# ---------------------------------------------------------------- build

def _post_mesh(parts, x, y, z, height, colour_index):
    """A slim octagonal post, white with a coloured band under its top."""
    n = 8
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    ring = np.column_stack([np.cos(a), np.sin(a)]) * 0.045
    bands = [(z - 0.3, z + height - 0.22, 0), (z + height - 0.22, z + height - 0.04, colour_index),
             (z + height - 0.04, z + height, 0)]
    for z0, z1, m in bands:
        v = np.vstack([np.column_stack([ring + (x, y), np.full(n, z0)]),
                       np.column_stack([ring + (x, y), np.full(n, z1)]), [[x, y, z1]]])
        tris = []
        for k in range(n):
            k1 = (k + 1) % n
            tris += [[k, k1, n + k1], [k, n + k1, n + k], [n + k, n + k1, 2 * n]]
        parts.add(v, ps.orient_out(v, np.array(tris), np.array([x, y, (z0 + z1) / 2 - 0.001])), m)


def gauge_place(frame):
    """Where the ground-clearance gauge stands, and a camera's view of it: ((cam xyz), (target xyz))."""
    s = frame.length - 15.0
    o = float(frame.half[0]) + frame.sh + 1.3
    p = frame.point(s, o)
    z = float(frame.z(s, 0))
    cam = frame.point(s + 7.0, -0.3)
    return (cam[0], cam[1], z + 1.3), (p[0], p[1], z - 0.1)


def _gauge(frame, ground, coll):
    """The ground-clearance gauge at the entrance from the rock_end junction: a steel frame beside the track
    with a board graduated in 5 cm bands from 0 to 40 cm, a red bar at the car's 15 cm, and the heights of the
    rocks ahead written beside it. Faces drivers coming from rock_end. Materials: 0 steel, 1 yellow, 2 black,
    3 red, 4 white."""
    parts = ps.Parts()
    s = frame.length - 15.0
    o = float(frame.half[0]) + frame.sh + 1.3
    p = frame.point(s, o)
    zg = float(ground.grid.sample(ground.grid.height, p[0], p[1]))
    t = frame.at(s)[2]
    yaw = ps.facing_yaw(t)  # face up the track, toward rock_end, where drivers come from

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
    box(0, 0.0, w, 0.06, -0.04, 0.04, 0)  # foot rail, at ground level
    # The scale: 0-40 cm in 5 cm bands, alternately yellow and black, 0.5 m wide.
    for k in range(8):
        box(-0.35, 0.025 + 0.05 * k, 0.5, 0.05, -0.05, -0.04, 1 if k % 2 == 0 else 2)
    for cm in (10, 20, 30, 40):
        tv, tt, _ = ps.text_mesh(f"{cm}", 0.05, coll, y=-0.052)
        tv[:, 0] += -0.05
        tv[:, 2] += cm / 100
        put(tv, tt, 2)
    # The car's clearance: a red bar across the whole frame at 15 cm.
    box(0, CLEARANCE, w, 0.025, -0.075, -0.045, 3)
    box(0.4, 0.235, 0.72, 0.37, -0.05, -0.04, 4)  # white board behind the labels
    tv, tt, _ = ps.text_mesh("ASTER A1  15 cm", 0.06, coll, y=-0.08)
    tv[:, 0] += 0.36
    tv[:, 2] += CLEARANCE + 0.06
    put(tv, tt, 3)
    tv, tt, _ = ps.text_mesh("ROCKS AHEAD 10-35 cm", 0.05, coll, y=-0.052)
    tv[:, 0] += 0.36
    tv[:, 2] += 0.36
    put(tv, tt, 2)
    for body, z, size in (("GROUND CLEARANCE", 1.27, 0.09), ("keep the rocks under your wheels", 1.13, 0.055)):
        tv, tt, _ = ps.text_mesh(body, size, coll, y=-0.052)
        tv[:, 2] += z
        put(tv, tt, 2)
    feats = []
    for x in (-w / 2, w / 2):
        q = ps.place(np.array([[x, 0, 0]]), yaw, (p[0], p[1], zg))[0]
        feats.append({"kind": "solid", "zone": ZONE, "what": "clearance gauge post", "shape": "box",
                      "centre": [round(float(q[0]), 3), round(float(q[1]), 3), round(zg + 0.75, 3)],
                      "size": [0.08, 0.08, 1.5], "yaw": round(float(yaw), 4)})
    return parts, feats


def rock_features(frame, ground, rocks):
    out = []
    for r in rocks:
        if r["on"] == "road":
            base = float(track_z(frame, r["s"], r["o"]))
        else:
            base = float(ground.grid.sample(ground.grid.height, r["x"], r["y"]))
        out.append({
            "kind": "rock", "zone": ZONE, "id": f"Zone_RockGarden_Feature_{r['id']:03d}",
            "on": f"road:{ROAD}" if r["on"] == "road" else "ground",
            "centre": [round(r["x"], 4), round(r["y"], 4), round(base, 4)],
            "yaw": round(r["yaw"], 5), "radii": [round(r["a"], 4), round(r["b"], 4)], "h": round(r["h"], 4),
            "exponent": EXP, "lobes": [[k, round(a, 4), round(p, 4)] for k, a, p in r["lobes"]],
            "tilt": [round(r["tilt"][0], 4), round(r["tilt"][1], 4)], "height": round(rock_peak(r), 4),
            "reach": round(rock_reach(r), 4), "surface": "rock", "role": r["role"],
            "profile": "z = base(x,y) + h*(1-rho^2)^0.6*(1+tilt[0]*rho*cos(phi-tilt[1])) for rho<1; "
                       "(u,v) = (x,y)-centre turned by -yaw; phi = atan2(v/b, u/a); "
                       "rho = hypot(u/a, v/b)/(1+sum(amp*cos(k*phi+phase)))",
        })
    return out


def rut_features(frame):
    out = []
    for s0, s1, off in ruts(frame):
        ss = np.arange(s0, s1 + 0.01, 1.0)
        p = frame.point(ss, np.full_like(ss, off))
        z = frame.z(ss, np.full_like(ss, off))
        out.append({"kind": "rut", "zone": ZONE, "road": ROAD, "s": [s0, s1], "offset": round(off, 3),
                    "width": RUT["width"], "depth": RUT["depth"], "fade": RUT["fade"],
                    "points": np.round(np.column_stack([p, z]), 3).tolist(),
                    "profile": "below the road surface: depth*f(s)*0.5*(1+cos(2*pi*e/width)) for |e| < width/2, "
                               "e = |o - offset|, f = smoothstep((s-s0)/fade)*smoothstep((s1-s)/fade)"})
    return out


def build(ctx):
    import bpy
    from .. import materials, scene
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    rocks, line, posts, F = design(frame)
    coll = ctx.coll("RockGarden")
    mats = ctx.mats
    rng = np.random.default_rng(SEED + 1)

    dirt = ps.tinted(mats, "dirt", "WB_rock_garden_dirt", (0.9, 0.86, 0.8), 0.05)
    rut = ps.tinted(mats, "dirt", "WB_rock_garden_rut", (0.55, 0.5, 0.45), 0.0)
    shoulder = ps.tinted(mats, "dirt", "WB_rock_garden_shoulder", 1.0, 0.05)
    rock_mat = ps.tinted(mats, "rock", "WB_rock_garden_rock", (0.72, 0.72, 0.74), 0.0, saturation=0.5, box=True)
    white = materials.flat("WB_rock_garden_white", (0.8, 0.8, 0.78), 0.5)
    red = materials.flat("WB_rock_garden_red", (0.6, 0.04, 0.02), 0.45)
    blue = materials.flat("WB_rock_garden_blue", (0.02, 0.12, 0.55), 0.45)
    steel = materials.flat("WB_rock_garden_steel", (0.35, 0.36, 0.37), 0.45, metallic=0.8)
    yellow = materials.flat("WB_rock_garden_yellow", (0.75, 0.55, 0.02), 0.45)
    black = materials.flat("WB_rock_garden_black", (0.02, 0.02, 0.02), 0.5)

    # The track, rebuilt with its ruts.
    rows = np.append(np.arange(0.0, frame.length, DS), frame.length)
    rib = ps.Ribbon(frame, rows, _units(frame))
    S = np.repeat(rows[:, None], rib.m, 1)
    dz = rut_depth(frame, S, rib.offsets)
    dz[:, [0, -1]] = 0
    rib.verts[:, 2] -= dz.ravel()
    cm = rib.cell_materials(0, 1)
    cell_rut = np.maximum.reduce([dz[:-1, :-1], dz[1:, :-1], dz[:-1, 1:], dz[1:, 1:]]) > 0.012
    cm[cell_rut] = 2
    tris, mi = rib.triangles(cm)
    verts = rib.all_verts()
    tris = ps.orient_up(verts, tris)
    me = scene.make_mesh(f"road_{ROAD}", verts, tris, scene.loop_values(rib.all_uv(), tris), mi)
    obj = bpy.data.objects.get(f"Road_{ROAD}")
    if obj is not None:
        ps.replace_mesh(obj, me, [dirt, shoulder, rut])
    else:
        obj = scene.add_object(f"Road_{ROAD}", me, coll, [dirt, shoulder, rut])
        obj["road"], obj["surface"], obj["zone"] = ROAD, road.surface, ZONE

    # The rocks: one mesh, flat-shaded facets, the rock texture box-mapped.
    rp = ps.Parts()
    tri = rock_tris()
    g = ctx.ground.grid
    for r in rocks:
        x, y, z = rock_rings(r, rng)
        if r["on"] == "road":
            s, o = _so_many(F, x, y)
            base = track_z(frame, s, o)
        else:
            base = g.sample(g.height, x, y)
        top = np.column_stack([x, y, base + z])
        # A skirt under the rim, so no gap shows where the rock meets the ground.
        skirt = top[:RING].copy()
        skirt[:, 2] -= 0.06
        v = np.vstack([top, skirt])
        n = len(top)
        st = []
        for k in range(RING):
            k1 = (k + 1) % RING
            st += [[k, n + k, n + k1], [k, n + k1, k1]]
        allt = np.vstack([tri, np.array(st)])
        rp.add(v, ps.orient_out(v, allt, np.array([r["x"], r["y"], float(base.min()) - 0.2])))
    robj = rp.make("RockGarden_rocks", coll, [rock_mat], smooth=False)
    robj["surface"] = "rock"

    # Marker posts.
    pp = ps.Parts()
    post_feats = []
    for q in posts:
        z = float(frame.z(q["s"], q["o"]))
        _post_mesh(pp, q["x"], q["y"], z, 0.95, 1 if q["side"] > 0 else 2)
        post_feats.append({"kind": "solid", "zone": ZONE, "what": "marker post", "shape": "cylinder",
                           "centre": [round(q["x"], 3), round(q["y"], 3), round(z + 0.475, 3)],
                           "radius": 0.045, "height": 0.95, "side": "left" if q["side"] > 0 else "right"})
    pp.make("RockGarden_posts", coll, [white, red, blue])

    gp, gauge_feats = _gauge(frame, ctx.ground, coll)
    gp.make("RockGarden_gauge", coll, [steel, yellow, black, red, white])

    feats = rock_features(frame, ctx.ground, rocks)
    for f in feats:
        e = bpy.data.objects.new(f["id"], None)
        e.empty_display_type = "CIRCLE"
        e.empty_display_size = f["radii"][0]
        e.location = f["centre"]
        e.rotation_euler = (0, 0, f["yaw"])
        for key in ("radii", "h", "height", "exponent", "tilt"):
            e[key] = f[key]
        coll.objects.link(e)
    return feats + rut_features(frame) + post_feats + gauge_feats + ck.build(ctx, challenge(ctx))


def _so_many(F, x, y):
    d = np.stack([np.asarray(x) - F.origin[0], np.asarray(y) - F.origin[1]], -1)
    return d @ F.t, d @ F.left


# ---------------------------------------------------------------- checks

def find_line(F, H, posts, max_slope=0.3):
    """Whether a car can get from one end of the rocks to the other: a path of lateral positions, changing by no
    more than max_slope per metre, along which nothing over LOW lies within BODY_HALF of the car's centreline,
    the wheels stay on the track, and the car's sides clear the marker posts. Dynamic programming over (s, o)."""
    half = float(F.frame.half[0])
    o_ok = np.abs(F.o) <= half - TRACK / 2 - TYRE_W / 2
    ds = F.s[1] - F.s[0]
    do = F.o[1] - F.o[0]
    k = max(1, int(round(max_slope * ds / do)))
    # Allowed: band max of H within BODY_HALF <= LOW.
    win = int(round(BODY_HALF / do))
    tall = (H > LOW).astype(int)
    cs = np.concatenate([np.zeros((len(F.s), 1), int), np.cumsum(tall, 1)], 1)
    idx = np.arange(len(F.o))
    lo = np.clip(idx - win + 1, 0, len(F.o))
    hi = np.clip(idx + win, 0, len(F.o))
    blocked = (cs[:, hi] - cs[:, lo]) > 0
    allowed = ~blocked & o_ok[None, :]
    for q in posts:
        near = np.abs(F.s - q["s"]) < 2.0
        allowed[np.ix_(near, np.abs(F.o - q["o"]) < CAR_HALF_WIDTH + 0.05)] = False
    reach = allowed[0].copy()
    for i in range(1, len(F.s)):
        r = reach.copy()
        for d in range(1, k + 1):
            r[d:] |= reach[:-d]
            r[:-d] |= reach[d:]
        reach = r & allowed[i]
        if not reach.any():
            return False, F.s[i]
    return True, None


def rock_fit(r):
    """Largest difference (m) between the drawn rock and its formula: vertically where the surface is no
    steeper than 2:1 (a tyre's contact), horizontally on the steep fringe; at points across every triangle."""
    x, y, z = rock_rings(r, np.random.default_rng(r["id"]))
    v = np.column_stack([x, y, z])
    t = rock_tris()
    rng = np.random.default_rng(7)
    w = rng.dirichlet((1, 1, 1), size=(len(t), 6))
    p = np.einsum("tkj,tjc->tkc", w, v[t]).reshape(-1, 3)
    u, vv = to_local(r, p[:, 0], p[:, 1])
    zf = rock_height(r, u, vv)
    eps = 1e-3
    gx = (rock_height(r, u + eps, vv) - rock_height(r, u - eps, vv)) / (2 * eps)
    gy = (rock_height(r, u, vv + eps) - rock_height(r, u, vv - eps)) / (2 * eps)
    slope = np.hypot(gx, gy)
    err = np.abs(p[:, 2] - zf)
    gentle = slope <= 2.0
    vert = err[gentle].max() if gentle.any() else 0.0
    horiz = (err[~gentle] / np.maximum(slope[~gentle], 1e-6)).max() if (~gentle).any() else 0.0
    return float(vert), float(horiz)


def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    rocks, line, posts, F = design(frame)
    n = len(rocks)
    check(40 <= n <= 60, f"rock garden: 40-60 rocks ({n}, {sum(r['on'] == 'road' for r in rocks)} on the track)")
    peaks = np.array([rock_peak(r) for r in rocks])
    check(peaks.min() >= 0.099 and peaks.max() <= 0.351, f"rock garden: rocks 10-35 cm high ({100 * peaks.min():.1f}-{100 * peaks.max():.1f} cm)")
    radii = np.array([[r["a"], r["b"]] for r in rocks])
    reach = np.array([rock_reach(r) for r in rocks])
    check(radii.min() >= 0.199 and reach.max() <= 0.66,
          f"rock garden: radii 0.2-0.6 m ({radii.min():.2f}-{reach.max():.2f} m, lobes included)")
    fits = [rock_fit(r) for r in rocks]
    vmax, hmax = max(f[0] for f in fits), max(f[1] for f in fits)
    check(vmax <= 0.01 and hmax <= 0.01,
          f"rock garden: drawn rocks within 1 cm of their formula ({100 * vmax:.2f} cm up, {100 * hmax:.2f} cm across on steep sides)")
    H = F.H
    ok, where = find_line(F, H, posts)
    check(ok, "rock garden: a line exists with nothing over 13 cm under the car's middle (15 cm clearance)"
          + ("" if ok else f" (blocked at s = {where:.1f} m)"))
    ol = line(F.s)
    on_line = (F.band_max(H, ol, BODY_HALF) <= LOW).all()
    check(on_line, "rock garden: the marked line is that clear")
    straight = (F.band_max(H, np.zeros_like(F.s), BODY_HALF) > CLEARANCE).sum() * (F.s[1] - F.s[0])
    check(straight > 2.0, f"rock garden: straight down the middle the car grounds out ({straight:.1f} m of rock over 15 cm)")
    half = float(frame.half[0])
    check(np.abs(ol).max() + TRACK / 2 + TYRE_W / 2 <= half, f"rock garden: the line keeps the wheels on the track")
    # Wheel lift along the line: rocks of 15 cm or more under one wheel track.
    lifts = {1: 0, -1: 0}
    for r in rocks:
        if r["on"] != "road" or rock_peak(r) < 0.15:
            continue
        for side in (1, -1):
            wt = ol + side * TRACK / 2
            p = F.world(F.s, wt)
            u, v = to_local(r, p[:, 0], p[:, 1])
            if rock_height(r, u, v).max() >= 0.12:
                lifts[side] += 1
    check(min(lifts.values()) >= 5, f"rock garden: on the line, rocks lift each side's wheels ({lifts[1]} left, {lifts[-1]} right)")
    gap = min(min(abs(q["o"] - float(line(q["s"]))) for q in posts), 9)
    check(gap >= CAR_HALF_WIDTH + 0.3, f"rock garden: marker posts {gap:.2f} m from the line ({len(posts)} posts)")
    # The ruts and apron.
    d = rut_depth(frame, np.array([14.0]), np.array([TRACK / 2]))
    check(abs(float(d[0]) - RUT["depth"]) < 1e-6, f"rock garden: approach ruts {100 * RUT['depth']:.0f} cm deep in the wheel tracks")
    g = ctx.ground.grid
    s = np.arange(APRON["s"][0] + 8, APRON["s"][1] - 8, 2.0)
    for side in (1, -1):
        o = side * 3.3
        p = frame.point(s, np.full_like(s, o))
        gz = g.sample(g.height, p[:, 0], p[:, 1])
        sh = frame.z(s, side * (half + frame.sh))
        check((gz < sh - 0.03).all() and (gz > sh - 0.4).all(),
              f"rock garden: apron ({'left' if side > 0 else 'right'}) just below the shoulder ({(sh - gz).min():.2f}-{(sh - gz).max():.2f} m)")
