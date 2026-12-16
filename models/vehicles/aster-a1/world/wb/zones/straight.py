"""Zone 10 in detail (world step 4h): the long straight, 1 km of flat asphalt along the south coast.

Two timing gantries span the road 800 m apart, each 100 m in from the straight's ends so a car braking from
100 km/h at the far gantry stops before the junction. Driven either way, the timed run starts under one gantry
and finishes under the other. Beside the road, on the right of each direction:
- distance boards every 100 m, counting down to that direction's finishing gantry (700 m ... 200 m);
- braking markers 150, 100 and 50 m before it (three, two and one red bars, and the distance), so the 100 m
  board of the count-down is the middle braking marker.
Each gantry has a chequered timing line painted across the road under it; the game reads the lines as
timing gates. The gantries' legs and beam are solid; the boards' posts are solid too.
"""

import importlib
import math

import numpy as np

from . import mountain_kit as kit

importlib.reload(kit)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)

NAME = "straight"
ZONE = 10
ROAD = "long_straight"
GANTRY_S = (100.0, 900.0)  # west and east gantries, metres from the straight's west end
DISTANCES = (700, 600, 500, 400, 300, 200)  # count-down boards, metres to the finishing gantry
MARKERS = (150, 100, 50)  # braking markers, metres to the finishing gantry
BOARD_OFFSET = 1.0  # beyond the shoulder's edge
CLEARANCE = 5.1  # under the gantry's beam, above the road's crown
LEG_OFFSET = 1.2  # gantry legs this far beyond the shoulder's edge
LEG = 0.4


def _road(ctx):
    return ctx.by_name[ROAD]


def directions():
    """(name, +1 east / -1 west, start gantry s, finish gantry s)."""
    return (("east", 1, GANTRY_S[0], GANTRY_S[1]), ("west", -1, GANTRY_S[1], GANTRY_S[0]))


def boards(ctx):
    """Every board: its direction, distance to go, kind, s along the road, post spot and facing."""
    road = _road(ctx)
    out = []
    for name, d, start, finish in directions():
        for kind, dists in (("distance", DISTANCES), ("braking_marker", MARKERS)):
            for dist in dists:
                s = finish - d * dist
                p, zc, t, left = kit.at(road, s)
                half = kit.half_width(road, s)
                side = -d  # the right of the direction of travel
                o = half + road.kind["shoulder"] + BOARD_OFFSET + (0.0 if kind == "distance" else 0.0)
                xy = p + left * side * o
                gz = float(kit.sample_ground(ctx.ground, xy[0], xy[1]))
                out.append({"direction": name, "dir": d, "kind": kind, "distance": dist, "s": float(s), "xy": xy,
                            "ground": gz, "edge_z": zc - road.kind["camber"] * half, "facing": -t * d,
                            "offset": o})
    return out


def gantries(ctx):
    road = _road(ctx)
    out = []
    for k, s in enumerate(GANTRY_S):
        p, zc, t, left = kit.at(road, s)
        half = kit.half_width(road, s)
        o = half + road.kind["shoulder"] + LEG_OFFSET + LEG / 2
        legs = []
        for side in (1, -1):
            xy = p + left * side * o
            legs.append({"xy": xy, "ground": float(kit.sample_ground(ctx.ground, xy[0], xy[1]))})
        out.append({"name": "W" if k == 0 else "E", "s": s, "p": p, "z": zc, "t": t, "left": left, "half": half,
                    "leg_offset": o, "legs": legs, "beam_bottom": zc + CLEARANCE})
    return out


# ---------------------------------------------------------------- drawing

def _mats(ctx):
    return {
        "steel": kit.material(ctx, "gantry_grey", (0.32, 0.34, 0.37), 0.45, 0.7),
        "white": kit.material(ctx, "sign_white", (0.82, 0.82, 0.8), 0.35),
        "black": kit.material(ctx, "sign_black", (0.015, 0.015, 0.015), 0.5),
        "red": kit.material(ctx, "sign_red", (0.62, 0.03, 0.03), 0.4),
        "blue": kit.material(ctx, "sign_blue", (0.02, 0.12, 0.42), 0.4),
        "back": kit.material(ctx, "sign_back", (0.35, 0.36, 0.37), 0.6, 0.6),
        "post": kit.material(ctx, "post_grey", (0.45, 0.46, 0.47), 0.45, 0.8),
        "amber": kit.material(ctx, "display_amber", (1.0, 0.45, 0.02), 0.3, emission=(1.0, 0.45, 0.02)),
        "paint_white": "line_white",
        "paint_black": kit.material(ctx, "paint_black", (0.02, 0.02, 0.02), 0.6, surface="asphalt"),
    }


def _board(parts, m, b):
    """A distance board (white, black figures) or a braking marker (white, red bars over black figures), on two
    posts, its bottom 1 m above the road edge."""
    if b["kind"] == "distance":
        w, h = 1.4, 0.8
    else:
        w, h = 1.0, 1.7
    bottom = b["edge_z"] + 1.0
    face = kit.Face((b["xy"][0], b["xy"][1], bottom + h / 2), b["facing"])
    kit.plate(parts, m["black"], face, kit.rect2d(w, h), back_mat=m["back"])
    kit.flat_poly(parts, m["white"], face, kit.rect2d(w - 0.08, h - 0.08), 0.002)
    if b["kind"] == "distance":
        kit.text(parts, m["black"], face, f"{b['distance']}", 0.42, dx=-0.1, dy=0.02)
        kit.text(parts, m["black"], face, "m", 0.26, dx=0.4, dy=-0.04)
    else:
        bars = {150: 3, 100: 2, 50: 1}[b["distance"]]
        for k in range(bars):
            y0 = h / 2 - 0.2 - 0.25 * k
            kit.flat_poly(parts, m["red"], face, [(-0.4, y0 - 0.16), (0.4, y0 - 0.02), (0.4, y0 + 0.1), (-0.4, y0 - 0.04)], 0.003)
        kit.text(parts, m["black"], face, f"{b['distance']}", 0.36, dy=-h / 2 + 0.33)
    back = -np.asarray(b["facing"]) * 0.05
    for dx in (-w / 2 + 0.15, w / 2 - 0.15):
        xy = b["xy"] + back + face.r[:2] * dx
        kit.post(parts, m["post"], xy, min(b["ground"], b["edge_z"] - 0.1), bottom + h - 0.05, radius=0.045)


def _gantry(parts, paint, m, g, road):
    p, t, left = g["p"], g["t"], g["left"]
    o = g["leg_offset"]
    top = g["z"] + CLEARANCE + 0.9
    t3 = np.append(t, 0.0)
    l3 = np.append(left, 0.0)
    for leg in g["legs"]:
        gz = leg["ground"]
        c = np.array([leg["xy"][0], leg["xy"][1], (gz - 0.4 + top) / 2])
        kit.box(parts, m["steel"], c, t3 * LEG / 2, l3 * LEG / 2, kit.UP * (top - gz + 0.4) / 2)
        # Concrete footing.
        kit.box(parts, m["back"], np.array([leg["xy"][0], leg["xy"][1], gz + 0.05]), t3 * 0.45, l3 * 0.45, kit.UP * 0.3)
    # A box truss: two chords top and bottom on each face, diagonals between.
    span = o + LEG / 2
    bottom = g["beam_bottom"]
    for fz in (bottom + 0.06, top - 0.06):
        for ft in (-0.22, 0.22):
            a = np.array([*(p + t * ft - left * span), fz])
            b = np.array([*(p + t * ft + left * span), fz])
            kit.tube(parts, m["steel"], a, b, 0.06, 8)
    n = 12
    for k in range(n):
        for ft in (-0.22, 0.22):
            v0 = -span + 2 * span * k / n
            v1 = -span + 2 * span * (k + 1) / n
            z0, z1 = (bottom + 0.06, top - 0.06) if k % 2 == 0 else (top - 0.06, bottom + 0.06)
            kit.tube(parts, m["steel"], np.array([*(p + t * ft + left * v0), z0]),
                     np.array([*(p + t * ft + left * v1), z1]), 0.03, 6)
    # Banners on both faces: START for the traffic beginning its timed run here, FINISH for the other way.
    for d in (1, -1):
        name = "START" if (g["name"] == "W") == (d > 0) else "FINISH"
        face = kit.Face((*(p - t * d * 0.3), (bottom + top) / 2), -t * d)
        kit.plate(parts, m["blue"], face, kit.rect2d(5.0, 0.8), thick=0.04, back_mat=m["back"])
        kit.text(parts, m["white"], face, name, 0.5, dx=-0.6)
        # A clock beside the word.
        kit.flat_poly(parts, m["black"], face, kit.rect2d(1.6, 0.6, 1.5, 0.0), 0.004)
        kit.text(parts, m["amber"], face, "0:00.00", 0.32, dx=1.5, lift=0.007)
    # The timing line: a chequered strip across the road, 0.5 m squares.
    half = g["half"] + road.kind["shoulder"] * 0.0
    cols = int(round(2 * half / 0.5))
    for i in range(cols):
        v0 = -half + 0.5 * i
        for j in range(2):
            key = m["paint_white"] if (i + j) % 2 == 0 else m["paint_black"]
            s0 = g["s"] - 0.5 + 0.5 * j
            q = []
            for ss, vv in ((s0, v0), (s0 + 0.5, v0), (s0 + 0.5, v0 + 0.5), (s0, v0 + 0.5)):
                pp, _, _, lf = kit.at(road, ss)
                xy = pp + lf * vv
                q.append([xy[0], xy[1], kit.surface_z(road, ss, vv) + 0.004])
            paint.add(key, q, [[0, 1, 2, 3]])


def build(ctx):
    coll = ctx.coll(NAME)
    m = _mats(ctx)
    road = _road(ctx)
    features = []
    parts = kit.Parts()
    for b in boards(ctx):
        _board(parts, m, b)
        features.append({"kind": "sign", "type": b["kind"], "zone": ZONE, "road": ROAD, "direction": b["direction"],
                         "distance": b["distance"], "s": round(b["s"], 2),
                         "position": [round(float(b["xy"][0]), 3), round(float(b["xy"][1]), 3), round(b["ground"], 3)],
                         "facing": np.round(b["facing"], 4).tolist(), "posts": 2, "post_radius": 0.045, "solid": True,
                         "note": "distance: metres to go to this direction's finishing gantry"})
    parts.build("Straight_Boards", coll, ctx.mats)

    parts = kit.Parts()
    paint = kit.Parts()
    for g in gantries(ctx):
        _gantry(parts, paint, m, g, road)
        yaw = math.atan2(g["t"][1], g["t"][0])
        for leg in g["legs"]:
            h = g["z"] + CLEARANCE + 0.9 - leg["ground"]
            features.append({"kind": "solid", "zone": ZONE, "name": f"timing_gantry_{g['name']}_leg", "shape": "box",
                             "centre": [round(float(leg["xy"][0]), 3), round(float(leg["xy"][1]), 3),
                                        round(leg["ground"] + h / 2, 3)],
                             "size": [LEG, LEG, round(h, 3)], "yaw": round(yaw, 4)})
        span = 2 * (g["leg_offset"] + LEG / 2)
        features.append({"kind": "solid", "zone": ZONE, "name": f"timing_gantry_{g['name']}_beam", "shape": "box",
                         "centre": [round(float(g["p"][0]), 3), round(float(g["p"][1]), 3),
                                    round(g["beam_bottom"] + 0.45, 3)],
                         "size": [0.6, round(span, 3), 0.9], "yaw": round(yaw, 4),
                         "clearance": CLEARANCE})
        a = g["p"] + g["left"] * g["half"]
        b = g["p"] - g["left"] * g["half"]
        features.append({"kind": "timing_gate", "zone": ZONE, "name": f"long_straight_{g['name']}", "road": ROAD,
                         "s": g["s"], "a": [round(float(a[0]), 3), round(float(a[1]), 3), round(g["z"], 3)],
                         "b": [round(float(b[0]), 3), round(float(b[1]), 3), round(g["z"], 3)],
                         "timed_distance": GANTRY_S[1] - GANTRY_S[0]})
    parts.build("Straight_Gantries", coll, ctx.mats)
    paint.build("Straight_TimingLines", coll, ctx.mats)
    return features + ck.build(ctx, challenge(ctx))


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

BOARD_S = 40.0  # the board, on the right of eastbound traffic arriving from the town


def challenge(ctx):
    """Top speed in each gear, timed between the two gantries (either way): the gantries and their chequered
    lines are the gates already; only the board is added."""
    gates = [ck.gate(ctx, ROAD, GANTRY_S[0], "start", gantry=False, paint=False, name="long_straight_W"),
             ck.gate(ctx, ROAD, GANTRY_S[1], "finish", gantry=False, paint=False, name="long_straight_E")]
    return ck.plan(ZONE, NAME, "Long straight", "gear_top_speeds",
                   {"timed_distance_m": GANTRY_S[1] - GANTRY_S[0], "either_way": True,
                    "gantries": ["long_straight_W", "long_straight_E"]},
                   ROAD, gates, ck.board(ctx, ROAD, BOARD_S))


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    road = _road(ctx)
    check(abs(road.length - 1000) < 1 and np.ptp(road.z) < 0.01,
          f"straight: 1 km ({road.length:.1f} m) and flat ({100 * np.ptp(road.z):.1f} cm)")
    check(abs(GANTRY_S[1] - GANTRY_S[0] - 800) < 1e-6, "straight: timing gantries 800 m apart")
    for g in gantries(ctx):
        # Clearance over the whole carriageway and shoulders (the crown is the highest point).
        top = max(kit.surface_z(road, g["s"], v) for v in np.linspace(-g["half"] - 1.5, g["half"] + 1.5, 21))
        check(g["beam_bottom"] - top >= 4.8, f"straight: gantry {g['name']} clears the road by {g['beam_bottom'] - top:.2f} m")
        edge = g["half"] + road.kind["shoulder"]
        inner = g["leg_offset"] - LEG / 2 - edge
        check(inner >= 1.0, f"straight: gantry {g['name']}'s legs {inner:.1f} m beyond the shoulders")
        cl = kit.clearance_to_roads(ctx.roads, np.array([leg["xy"] for leg in g["legs"]]), skip=(ROAD,))
        check(cl.min() > 3.0, f"straight: gantry {g['name']} clear of other roads ({cl.min():.0f} m)")
    # Braking from 100 km/h at a finishing gantry (sliding grip 0.75) stops before the straight's end.
    v = 100 / 3.6
    stop = v * v / (2 * 9.81 * 0.75)
    runoff = min(GANTRY_S[0], road.length - GANTRY_S[1]) - 8.0
    check(runoff > stop, f"straight: {runoff:.0f} m beyond each gantry, braking from 100 km/h takes {stop:.0f} m")
    bs = boards(ctx)
    for name, d, start, finish in directions():
        mine = [b for b in bs if b["direction"] == name]
        togo = sorted(b["distance"] for b in mine if b["kind"] == "distance" or b["distance"] == 100)
        exact = all(abs(abs(finish - b["s"]) - b["distance"]) < 0.01 for b in mine)
        check(togo == list(range(100, 800, 100)) and exact,
              f"straight: {name}bound boards every 100 m to the finish ({togo})")
        marks = sorted(b["distance"] for b in mine if b["kind"] == "braking_marker")
        check(marks == [50, 100, 150], f"straight: {name}bound braking markers at {marks} m before the finish")
        right = all(np.dot(b["xy"] - kit.at(road, b["s"])[0], kit.at(road, b["s"])[3]) * d < 0 for b in mine)
        off = min(b["offset"] - kit.half_width(road, b["s"]) - road.kind["shoulder"] for b in mine)
        check(right and off >= 0.5, f"straight: {name}bound boards on the right, {off:.1f} m off the shoulder")
