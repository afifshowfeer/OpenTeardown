"""Sights along the roads: scenery only, one story (docs/WORLD_REVAMP.md, phase 4b). People have lived on the island since
before anyone wrote, and left it: standing stones, a keep, a chapel, a mill, crofts, all gone back to the ivy. In the gale of
1961 the cliff took the lighthouse and the coaster Marigold broke in two on the rocks. This module says what stands where
(`PLAN`), shapes the ground to meet it, keeps plants off it, gives it its solids and checks it. The models are made from code in
sights_ruins.py, sights_ship.py and sights_land.py (sights_kit.py is what they are made of); bake_sights.py writes them for the
game, which draws them all in one call (src/scene/worldSights.ts).

A sight is placed `at` (x, y), or `by` a road: (road, metres along it, metres past its shoulder; + right, - left), and then
faces the road. `yaw` turns it (degrees). What moves is a part of its own with a `move` (see MOVES).
"""

import math

import numpy as np

from .. import layout
from . import sights_kit as kit
from . import sights_land as land
from . import sights_ruins as ruins
from . import sights_ship as ship

NAME = "sights"
ZONE = 0  # no zone's
SEEN = 0.05  # a sight counts from here on: its size over its distance, a thirtieth of the picture's width
EYE, BEHIND = 2.0, 6.5  # the chase camera over the road and behind the car, m
CLEAR = 4.0  # no part nearer than this to a shoulder (or 5.5 m over the road)
SOLID_FROM = 0.45  # taller than this near a road, a car must hit it

# How a part moves, for worldSights.ts; places and axes are the sight's own (X right, Y back, Z up).
#   spin    about `axis` through `at`, `rate` rad/s
#   rock    to and fro about `axis` through `at`, by `by` rad in `period` s, either side of `rest`
#   round   along a ring of `r` (two radii) about `at`, once in `period` s, nose first, leaning in by `lean`, up and down
#           by `lift` m, tilting by `by` rad


# How much larger than life: a driver passes at 15 m/s, and has to see what it is.
BIG = {"lighthouse_stump": 1.35, "lighthouse_top": 1.25, "ship_bow": 1.25, "ship_stern": 1.25, "sea_arch": 2.0, "sea_stack": 1.5, "whale": 1.3,
       "windmill": 1.35, "chapel": 1.1, "keep": 1.15, "arches": 1.1, "dolmen": 1.35, "carved_stone": 1.35, "gateway": 1.15, "well": 1.35, "high_cross": 1.3,
       "stair": 1.15, "headstones": 1.3, "millstones": 1.35, "watch_corner": 1.15, "bellcote": 1.1, "sea_cross": 1.15, "wind_thorn": 1.4, "beacon": 1.2,
       "cairn": 1.5, "sheep": 1.3, "deer": 1.25, "hollow_trunk": 1.2, "hives": 1.4, "keepers_door": 1.45, "ammonite": 1.3, "scarecrow": 1.5,
       "cargo": 1.4, "boat_shed": 1.2, "boat": 1.35, "boat_ribs": 1.15, "swan": 1.5, "gull": 1.5}


def cyl(x, y, r, h, z=0.0):
    return {"shape": "cylinder", "x": x, "y": y, "r": r, "h": h, "z": z}


def slab(x, y, sx, sy, h, turn=0.0, z=0.0):
    return {"shape": "box", "x": x, "y": y, "sx": sx, "sy": sy, "h": h, "turn": math.radians(turn), "z": z}


def _stones():
    """The long row on the heath: (metres along the climb, past its shoulder, which stone, how large, turned)."""
    rows = [(598, 9.5, 0, 1.15, 8), (589, 11.5, 3, 1.0, -14), (580, 9, 2, 1.3, 5), (571, 11, 1, 1.1, 20), (561, 10, 4, 1.35, -6), (551, 9, 0, 0.95, 12), (541, 11, 2, 1.1, -18), (526, 10, 1, 1.4, 4)]
    return [{"make": (ruins.menhir, kind), "by": ("hill_climb", s, off), "yaw": a, "k": k, "solid": [slab(0.05, 0, 1.5, .9, 3)]} for s, off, kind, k, a in rows]


def _flock(*rows):
    """Sheep: (dx, dy, yaw, pose, dark)."""
    return [{"make": (land.sheep, p, d), "dx": 1.4 * x, "dy": 1.4 * y, "yaw": a, "solid": [cyl(0, 0, 0.45, 0.9)]} for x, y, a, p, d in rows]


def _gulls(n, r, high, seed):
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        k = rng.uniform(0.55, 1.2) / BIG["gull"]
        out.append({"make": (land.gull,), "air": True, "dx": 0, "dy": 0, "move": {
            "kind": "round", "at": (rng.uniform(-4, 4), rng.uniform(-4, 4), (high + rng.uniform(-5, 6)) / BIG["gull"]), "r": (r * k, r * k * rng.uniform(0.6, 1.0)),
            "period": float(rng.uniform(22, 38) * k * (1 if i % 3 else -1)), "phase": float(rng.uniform(0, 6.28)), "lean": 0.45, "lift": 1.6, "by": 0.0}})
    return out


# name, what it is made of, where. pad: the ground levelled round it (radius, blend, how much higher, m); keep: no plants within (m); low: no
# grass either within (m); sink: how deep it stands; lie: how long, if it lies along the slope; view: what it is for; moves: parts that move; more: others with it, in
# its own axes; solid: what a car hits.
PLAN = [
    # ---- the large ones
    dict(name="keep", large=True, make=(ruins.keep,), at=(-285, 137), glimpse=[("hill_climb", 655, 760), ("ridge_descent", 440, 530), ("west_link", 20, 180)], yaw=28, pad=(9, 12), keep=13, sink=0.15,
         view="Landmark of the whole island, on the brow of the red cliff where it could see every ship", solid=[slab(0, 0, 12, 10.4, 12), slab(10, -2.9, 9.2, 1.6, 3, 14)]),
    dict(name="standing_stones", large=True, make=None, by=("hill_climb", 560, 11), keep=4, more=_stones(), glimpse=[("hill_climb", 455, 580)],
         view="A row of stones along the brow of the cutting on the heath, older than any road"),
    dict(name="lighthouse", large=True, make=(ship.lighthouse_stump,), at=(-441, 498), glimpse=[("ridge_descent", 10, 110)], yaw=-20, keep=9, sink=-0.5,
         view="Marks the top of the sea cliff and where the road turns down",
         solid=[cyl(0, 0, 5.5, 8)],
         more=[{"make": (ship.lighthouse_top,), "by": ("ridge_descent", 153, 9.5), "ride": True, "yaw": -6, "sink": 0.25, "lie": 17.0, "parts": [("lens", ship.LIGHT_LENS, {"kind": "spin", "at": ship.LIGHT_LENS, "axis": (1, 0, 0), "rate": 0.5})],
                "solid": [slab(6.5, 0, 14, 5, 4.2)]}]),
    dict(name="ship_bow", large=True, make=(ship.ship_bow,), at=(-521, -512), glimpse=[("straight_link_W", 0, 111)], yaw=62, keep=12, sink=1.2, lean=(0.16, 0.03),
         view="Fills the end of the road from the town to the sea", solid=[slab(9, 0, 22, 8.6, 5)], more=_gulls(7, 26, 16, 3)),
    dict(name="sea_arch", large=True, make=(land.sea_arch,), at=(-628, -102), glimpse=[("ridge_descent", 655, 790)], yaw=158, sink=3.0, water=True,
         view="Frames the sea on the last mile of the descent", more=[{"make": (land.sea_stack, 2, 15.0, 3.6), "dx": 46, "dy": 12, "yaw": 40, "sink": 2.5, "water": True}] + _gulls(5, 30, 30, 5)),
    dict(name="waterfall", large=True, make=None, at=(-181, 62), keep=0, view="The white line down the red cliff that ends the view from the yard and up the west link", fall=True, glimpse=[("west_link", 0, 90)]),
    dict(name="swan_pond", large=True, make=None, at=(-118, -445), glimpse=[("long_straight", 190, 360)], keep=0, view="The calm half way along the straight, and five swans on it", pond=(26, 11, 0.03),
         more=[{"make": (land.swan,), "dx": 0, "dy": 0, "water": True, "move": {"kind": "round", "at": (x, y, 0.0), "r": (rx, ry), "period": p, "phase": a, "lean": 0.0, "lift": 0.03, "by": 0.02}}
               for x, y, rx, ry, p, a in ((-7, 0, 3, 2.4, 110, 0.3), (6, -0.7, 3.4, 2.2, -130, 2.2), (1.4, 2, 6, 1.1, 200, 4.0), (-0.7, -2.7, 6, 0.8, -170, 5.2), (0.6, 2.6, 6, 1.1, 200, 3.7))]),
    dict(name="ship_stern", large=True, make=(ship.ship_stern,), at=(268, -540), glimpse=[("long_straight", 420, 730)], yaw=158, keep=10, sink=1.0, lean=(-0.13, 0.02),
         view="Grows on the right for half the straight", solid=[slab(8, 0, 20, 8, 6)], more=_gulls(4, 20, 17, 9)),
    dict(name="windmill", large=True, make=(ruins.windmill,), at=(566, -489), glimpse=[("long_straight", 700, 990)], yaw=-72, pad=(5, 8), keep=8, sink=0.2,
         view="The mark to aim at: it stands dead ahead at the end of the straight, where the road turns", solid=[cyl(0, 0, 3.7, 10)],
         moves=[("", (0, 0, 0), None), ("sails", ruins.MILL_AXLE, {"kind": "rock", "at": ruins.MILL_AXLE, "axis": (0, 1, 0), "by": 0.11, "period": 7.5})]),
    dict(name="chapel", large=True, make=(ruins.chapel,), at=(380, 391), glimpse=[("forest_trail", 415, 535)], yaw=207, pad=(7, 8), keep=8.5, sink=0.1,
         view="A gable and its window between the trunks: the reason to look into the wood", solid=[slab(0, 0, 13, 8.2, 8)]),
    dict(name="croft", make=(ruins.croft,), by=("pothole_lane", 92, 9), yaw=12, pad=(4, 5), keep=5, sink=0.12,
         view="Somebody lived beside these lanes", solid=[slab(0, 0, 7.4, 5, 4)]),
    dict(name="arches", large=True, make=(ruins.arches,), at=(153.4, -208.7), glimpse=[("slalom", 0, 110)], yaw=62, keep=10, sink=0.1, view="What is left of a bridge, ahead of the car turning for the yard from the skid pad",
         solid=[slab(-10.5, 0, 2.2, 2.2, 7)] + [slab(-11.5 + x, 0, 1.9, 2.2, 7) for x in (7.05, 12.85, 18.65)]),
    dict(name="whale", large=True, make=(ship.whale,), at=(44, -523), glimpse=[("long_straight", 300, 510)], yaw=12, keep=7, sink=0.25,
         view="Older than the story: something white on the beach that turns out to be ribs", solid=[slab(5.5, 0, 6, 3, 2), slab(-1, 0, 7, 3.6, 3)]),

    # ---- the small finds, road by road
    dict(name="gateway", view="Two gate pillars, with no wall left to hang a gate in", make=(ruins.gateway,), by=("hill_climb", 62, 7.2), yaw=28, solid=[slab(-2, 0, 1.7, .9, 4), slab(2, 0, 1.7, .9, 3)]),
    dict(name="well", view="An old stone well on the way up the hill", make=(ruins.well,), by=("hill_climb", 150, -6.5), yaw=20, keep=3, solid=[cyl(0, 0, 1.2, 2.4)]),
    dict(name="dolmen", view="A great capstone resting on standing stones", make=(ruins.dolmen,), by=("hill_climb", 262, -10.5), yaw=20, keep=3.5, solid=[slab(0, 0, 3.8, 2.6, 2.2)]),
    dict(name="carved_stones", view="Three stones carved long ago", make=(ruins.carved_stone, 0), by=("hill_climb", 392, 7), yaw=20, keep=2.5, solid=[slab(0, 0, 1.4, .6, 2.6)],
         more=[{"make": (ruins.carved_stone, 1), "dx": 3.2, "dy": 0.9, "yaw": -14, "solid": [slab(0, 0, 1.4, .6, 2.1)]},
               {"make": (ruins.carved_stone, 2), "dx": -3.0, "dy": 1.2, "yaw": 17, "solid": [slab(0, 0, 1.4, .6, 2.3)]}]),
    dict(name="wind_thorn", view="A lone thorn bent by the wind", make=(land.wind_thorn,), by=("hill_climb", 655, -9.5), keep=3.5, solid=[cyl(0, 0, .45, 3)]),
    dict(name="rocking_stone", view="A boulder balanced so finely that a nudge sets it rocking", make=(land.rocking_stone,), by=("hill_climb", 852, -11), yaw=30, keep=5, sink=0.3, solid=[cyl(0, 0, 4.6, 9)]),
    dict(name="beacon", view="A beacon's sticks piled ready to light", make=(land.beacon,), by=("ridge_descent", 52, -9), keep=4, solid=[cyl(0, 0, 2.1, 3)]),
    dict(name="leaning_stone", view="A standing stone leaning towards the road", make=(ruins.menhir, 3), by=("switchbacks", 288, 7.5), yaw=20, keep=2.5, k=1.3, solid=[slab(0.2, 0, 1.6, 1, 2.6)]),
    dict(name="cairn", view="A cairn of stones piled by walkers", make=(land.cairn,), by=("switchbacks", 213, -6.5), keep=3, solid=[cyl(0, 0, 1.2, 2.2)]),
    dict(name="sheepfold", view="A round stone fold, its sheep still in it", make=(ruins.sheepfold,), by=("switchbacks", 405, 8.5), pad=(3.0, 3), keep=3.6, solid=[cyl(0, 0, 3, 1.2)],
         more=_flock((0.5, 0.4, 150, 1, False), (-0.8, 0.9, 60, 0, False), (3.4, -1.6, 200, 0, True))),
    dict(name="watch_corner", view="The corner of a watch house, two walls left standing", make=(ruins.watch_corner,), by=("switchbacks", 452, 7), yaw=15, keep=3, solid=[slab(0.2, -.8, 4.4, .8, 3), slab(-1.8, .6, .8, 3, 3)]),
    dict(name="high_cross", view="A carved high cross at the edge of the wood", make=(ruins.high_cross,), by=("forest_trail", 112, -6), yaw=25, keep=3, solid=[slab(0, 0, 1.7, 1.3, 4.5)]),
    dict(name="stair", view="A stone stair that climbs to nothing", make=(ruins.stair,), by=("forest_trail", 214, 6.5), yaw=20, keep=3, solid=[slab(0, 0, 5, 2.6, 3.5)]),
    dict(name="headstones", view="A row of old headstones among the trees", make=(ruins.headstones,), by=("forest_trail", 442, 8.5), yaw=10, keep=3.5, solid=[slab(0, .7, 5, 2.4, 1.1)]),
    dict(name="hollow_trunk", view="A fallen trunk, hollow from end to end", make=(land.hollow_trunk,), by=("forest_trail", 345, -9.5), yaw=65, keep=4.5, sink=0.25, solid=[slab(0, 0, 9.4, 2.4, 2)]),
    dict(name="lime_kiln", view="An old lime kiln", make=(ruins.lime_kiln,), by=("forest_trail", 686, -7), yaw=15, pad=(2.6, 3), keep=3.5, solid=[slab(0, .2, 4.4, 2.8, 3.3)]),
    dict(name="window_wall", view="One wall of a house, its window still in it", make=(ruins.window_wall,), by=("forest_trail", 800, 6.5), yaw=15, keep=3, solid=[slab(0, 0, 5, .8, 3.5)]),
    dict(name="deer", view="Deer at the edge of the trees", make=(land.deer, 0, True), by=("forest_trail", 905, -7), yaw=70, keep=3, solid=[cyl(0, 0, .8, 1.6)],
         more=[{"make": (land.deer, 1, False), "dx": 2.1, "dy": 1.8, "yaw": -35, "solid": [cyl(0, 0, .8, 1.3)]}, {"make": (land.deer, 0, False), "dx": -1.6, "dy": 3.0, "yaw": 25, "solid": [cyl(0, 0, .8, 1.5)]}]),
    dict(name="hives", view="A row of old beehives", make=(land.hives,), by=("forest_trail", 1085, -7), keep=3.5, solid=[slab(2.2, .2, 5, 1, 1.1)]),
    dict(name="keepers_door", view="A doorway standing alone, the keeper's house gone", make=(ship.keepers_door,), by=("ridge_descent", 222, 6.5), yaw=0, keep=3, solid=[slab(0, 0, 2.6, .7, 2.9), slab(0, 0, 5, .7, .7)],
         moves=[("", (0, 0, 0), None), ("leaf", ship.KEEPERS_HINGE, {"kind": "rock", "at": ship.KEEPERS_HINGE, "axis": (0, 0, 1), "by": 0.5, "rest": 0.85, "period": 5.5})]),
    dict(name="bellcote", view="A bell still hanging in its gable", make=(ruins.bellcote,), by=("ridge_descent", 425, 7), yaw=15, keep=3, solid=[slab(0, 0, 3.4, 1.2, 5)],
         moves=[("", (0, 0, 0), None), ("bell", ruins.BELL, {"kind": "rock", "at": ruins.BELL, "axis": (1, 0, 0), "by": 0.28, "period": 2.6})]),
    dict(name="seven_crosses", view="Seven crosses along the cliff", make=(ruins.sea_cross, 0), by=("ridge_descent", 611, 6), keep=1.2, solid=[cyl(0, 0, .25, 2.2)],
         more=[{"make": (ruins.sea_cross, i % 3), "by": ("ridge_descent", 611 + 6.5 * i, 6 + 0.8 * math.sin(i * 2.1)), "yaw": 14 * math.sin(i * 1.7), "solid": [cyl(0, 0, .25, 2.2)]} for i in range(1, 7)]),
    dict(name="ammonite", view="A stone curled like a shell", make=(land.ammonite,), by=("west_link", 322, 7), yaw=20, keep=3, sink=0.2, solid=[slab(0, 0, 3.4, .9, 3)]),
    dict(name="hut", view="A round stone hut", make=(ruins.hut,), by=("west_link", 208, 7), keep=3, solid=[cyl(0, 0, 1.9, 2.7)]),
    dict(name="west_flock", view="Sheep grazing beside the west link", make=(land.sheep, 0, False), by=("west_link", 92, -11), keep=2, solid=[cyl(0, 0, .45, .9)],
         more=_flock((1.9, .6, 190, 0, False), (-2.2, -1.0, 20, 0, False), (3.8, -2.8, 70, 1, False), (-4.6, 2.2, 130, 0, True), (6.2, 2.4, -20, 2, False))),
    dict(name="millstones", view="Old millstones left by the lane", make=(ruins.millstones,), by=("pothole_lane", 212, -6), yaw=20, keep=2.4, solid=[slab(0, .3, 2.2, 1.2, 1.8), cyl(1.5, -.3, .9, .5)]),
    dict(name="scarecrow", view="A scarecrow keeping watch", make=(land.scarecrow,), by=("town_link", 92, 9), yaw=25, keep=1.5, solid=[cyl(0, 0, .3, 1.9)]),
    dict(name="boat_shed", view="An old boat shed", make=(ship.boat_shed,), by=("town_link", 236, 8), yaw=90, keep=3.5, solid=[slab(0, 0, 4.6, 2.2, 2)]),
    dict(name="cargo", view="Cargo washed up from a wreck", make=(ship.cargo,), by=("long_straight", 205, 8.5), yaw=15, keep=3, solid=[slab(.1, .7, 6.8, 3.2, 1.6)]),
    dict(name="old_boat", view="The ribs of an old boat in the sand", make=(ship.boat_ribs,), by=("long_straight", 655, 10), yaw=20, keep=3.5, sink=0.2, solid=[slab(0.1, 0, 8.4, 2.6, 1.5)]),
    dict(name="anchor", view="A great anchor on the beach", make=(ship.big_anchor,), by=("long_straight", 885, -8), yaw=20, keep=2.5, solid=[cyl(0, .2, 1.1, 2), slab(0, -1.5, 2.8, .9, 1.2)]),
    dict(name="boats", view="Small boats pulled up above the tide", make=(ship.boat,), by=("straight_link_E", 150, 7.5), yaw=60, keep=2.5, sink=0.12, pitch=0, solid=[slab(0, 0, 4.4, 1.6, .8)]),
    dict(name="tall_stone", view="The tallest standing stone on the island", make=(ruins.menhir, 2), by=("straight_link_E", 258, -8), yaw=-25, keep=2.5, k=1.5, solid=[slab(0.05, 0, 1.2, .95, 3.8)]),
    dict(name="field_wall", view="A dry stone wall across the field", make=(ruins.field_wall,), by=("slalom", 215, -10), keep=2, solid=[slab(3.9, 0, 8, .8, 1.3), slab(13.6, 0, 7.2, .8, 1.3)]),
]


# ---------------------------------------------------------------- where everything stands

def _frame(yaw, lean=(0.0, 0.0)):
    return kit.rz(yaw) @ kit.rx(lean[0]) @ kit.ry(lean[1])


def spot(ctx, s):
    """(x, y, yaw) of a plan's entry, yaw in radians. `ride`: its nose the way the road goes, instead of facing it."""
    if "at" in s:
        return (*map(float, s["at"]), math.radians(s.get("yaw", 0)))
    road, along, off = s["by"]
    r = ctx.by_name[road]
    i = int(np.argmin(np.abs(r.s - along)))
    t = r.tangents()[i]
    side = np.array([t[1], -t[0]]) * (1 if off > 0 else -1)
    xy = r.xy[i] + side * (float(r.width_at()[i]) / 2 + r.kind["shoulder"] + abs(off))
    if s.get("ride"):
        return float(xy[0]), float(xy[1]), math.atan2(t[1], t[0]) + math.radians(s.get("yaw", 0))
    face = -side - 0.35 * t  # towards the road, and the car coming along it
    return float(xy[0]), float(xy[1]), math.atan2(face[0], -face[1]) + math.radians(s.get("yaw", 0))


def part_of(ctx, s, one, x0, y0, yaw0):
    """(x, y, yaw) of one of a sight's things: by a road of its own, or (dx, dy) from the sight."""
    if "by" in one:
        return spot(ctx, one)
    c, n = math.cos(yaw0), math.sin(yaw0)
    return x0 + c * one["dx"] - n * one["dy"], y0 + n * one["dx"] + c * one["dy"], yaw0 + math.radians(one.get("yaw", 0))


def key(make):
    """The name of a geometry: its maker, and what it was asked for."""
    def word(a):
        for n in ("RED", "TEAL", "GOLD", "BLUE", "CREAM"):
            if a is getattr(kit, n):
                return n.lower()
        return str(a).lower()
    return "_".join([make[0].__name__, *[word(a) for a in make[1:]]]).replace(".", "p")  # three.js takes dots out of names


def things(ctx):
    """Every single thing that stands, floats or flies: dicts of sight, make, part, place (3,), turn (3 x 3), move, solids, the
    ground's height under it. Cached on ctx."""
    if hasattr(ctx, "_sights_things"):
        return ctx._sights_things
    g = ctx.ground.grid
    out = []
    for s in PLAN:
        x0, y0, yaw0 = spot(ctx, s)
        own = [] if s["make"] is None else [dict(make=s["make"], dx=0, dy=0, parts=s.get("moves", []), solid=s.get("solid", []), sink=s.get("sink", 0), lean=s.get("lean"),
                                                 pitch=s.get("pitch", 0), water=s.get("water", False), **({"k": s["k"]} if "k" in s else {}))]
        for one in own + s.get("more", []):
            x, y, yaw = part_of(ctx, s, one, x0, y0, yaw0)
            base = 0.0 if one.get("water") else float(g.sample(g.height, x, y))
            if one.get("air"):
                base = max(0.0, float(g.sample(g.height, x0, y0)))
            tilt = 0.0
            if "lie" in one:  # it lies along the slope: as steep as the ground from its one end to the other
                tilt = -math.atan2(float(g.sample(g.height, x + one["lie"] * math.cos(yaw), y + one["lie"] * math.sin(yaw))) - base, one["lie"])
            R = _frame(yaw, (0.0, tilt) if tilt else one.get("lean") or (math.radians(one.get("pitch", 0)), 0.0))
            k = one.get("k", BIG.get(one["make"][0].__name__, 1.0))  # in the turn, so that what moves keeps its place in what stands
            R = R * k
            place = np.array([x, y, base - one.get("sink", 0) * k])
            parts = one.get("parts", [])
            if not any(p[0] == "" for p in parts):
                out.append(dict(sight=s["name"], large=s.get("large", False), make=one["make"], part="", place=place, turn=R, move=one.get("move"), solid=one.get("solid", []), yaw=yaw, k=k,
                                ground=base, offset=(0, 0, 0)))
            for part, offset, move in parts:
                out.append(dict(sight=s["name"], large=s.get("large", False), make=one["make"], part=part, place=place, turn=R, move=move, solid=one.get("solid", []) if part == "" else [],
                                yaw=yaw, k=k, ground=base, offset=(0, 0, 0) if move and move["kind"] in ("spin", "rock") else offset))
    ctx._sights_things = out
    return out


_made = {}


def made(make, q):
    """The shapes of a maker at quality q, made once."""
    k = (key(make), q)
    if k not in _made:
        _made[k] = make[0](q, *make[1:])
    return _made[k]


def reach(ctx):
    """[(x, y, radius without plants, sight's name)] for everything that stands on land."""
    if not hasattr(ctx, "_sights_reach"):
        rows = []
        for s in PLAN:
            x, y, yaw = spot(ctx, s)
            if s["make"] is not None and not s.get("water"):
                rows.append((x, y, s.get("keep", 2.0) * (1 if s.get("large") else BIG.get(s["make"][0].__name__, 1)), s["name"]))
            for m in s.get("more", []):
                if not (m.get("air") or m.get("water")):
                    rows.append((*part_of(ctx, s, m, x, y, yaw)[:2], max(1.6, min(s.get("keep", 2.0), 7.0)), s["name"]))
            if s.get("fall"):
                rows += [(*FALL["foot"], 12.0, s["name"]), (*FALL["lip"], 7.0, s["name"]), (*FALL["head"], 5.0, s["name"])]
            if s.get("pond"):
                rows.append((x, y, s["pond"][0] * 0.95, s["name"]))
        ctx._sights_reach = rows
    return ctx._sights_reach


def trees(ctx):
    """[(x, y, yaw, scale)] of broadleaves that belong to a sight: the one that came up inside the chapel."""
    s = next(p for p in PLAN if p["name"] == "chapel")
    x, y, yaw = spot(ctx, s)
    dx, dy = ruins.CHAPEL_TREE
    c, n = math.cos(yaw), math.sin(yaw)
    return [(x + BIG["chapel"] * (c * dx - n * dy), y + BIG["chapel"] * (n * dx + c * dy), 1.1, 1.2)]


def blocks(ctx, x, y):
    """For scatter.zone_clear: where a sight stands, no plant does."""
    out = np.zeros(len(x), bool)
    for cx, cy, r, _ in reach(ctx):
        out |= np.hypot(x - cx, y - cy) < r
    return out


def lines(ctx):
    """[(from, to, half the width at the sight)]: what the driver must see a large sight along (PLAN's `glimpse`), each 12 m of road."""
    if not hasattr(ctx, "_sights_lines"):
        out = []
        for s in PLAN:
            x, y, _ = spot(ctx, s)
            wide = max(4.0, min(9.0, s.get("keep", 4)))
            ends = [(x, y)] if not any("by" in m for m in s.get("more", [])) else [part_of(ctx, s, m, 0, 0, 0)[:2] for m in s["more"]]
            small = [(s["by"][0], s["by"][1] - 48, s["by"][1] + 48)] if "glimpse" not in s and "by" in s else []
            wide = 2.5 if small else wide
            for road, a, b in s.get("glimpse", []) + small:
                r = ctx.by_name[road]
                for i in np.searchsorted(r.s, np.arange(a, b, 12.0)).clip(0, len(r.s) - 1):
                    out += [(r.xy[i], np.array(e), wide) for e in ends]
        ctx._sights_lines = out
    return ctx._sights_lines


def hides(ctx, x, y):
    """For scatter.zone_clear: where a tree or a tall bush would stand between the driver and a large sight."""
    out = np.zeros(len(x), bool)
    for a, b, wide in lines(ctx):
        d = b - a
        L = float(np.hypot(*d))
        t = ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (L * L)
        off = np.abs((x - a[0]) * d[1] - (y - a[1]) * d[0]) / L
        out |= (t > 0) & (t < 1.02) & (off < 2.2 + wide * np.clip(t, 0, 1))
    return out


# ---------------------------------------------------------------- the ground

def _smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def shape_ground(ctx):
    """Levels the ground under what needs a floor, and digs the pond down to the sea's level (so that the sea is its water);
    never within 3 m of a road."""
    g, G = ctx.ground.grid, ctx.ground
    off = np.where(np.isfinite(G.road_dist), G.road_dist - G.road_edge, 99.0)
    free = _smooth((off - 2.5) / 3.0)
    _channel(g)
    for s in PLAN:
        x, y, yaw = spot(ctx, s)
        d = np.hypot(g.x - x, g.y - y)
        if "pad" in s:
            r, blend, *lift = s["pad"]
            w = _smooth(1 - (d - r) / blend) * free
            inside = d < r
            level = float(g.height[inside].mean()) + sum(lift)
            g.height[...] = g.height * (1 - w) + level * w
        if "pond" in s:
            rx, ry, turn = s["pond"]
            near = ctx.by_name[s["glimpse"][0][0]]
            j = int(np.argmin(np.hypot(*(near.xy - (x, y)).T)))
            to = (np.array([x, y]) - near.xy[j]) / np.hypot(*(np.array([x, y]) - near.xy[j]))
            c, n = math.cos(turn), math.sin(turn)
            u, v = (g.x - x) * c + (g.y - y) * n, -(g.x - x) * n + (g.y - y) * c
            a = np.arctan2(v / ry, u / rx)
            e = np.hypot(u / rx, v / ry) / (1 + 0.10 * np.sin(3 * a + 1) + 0.07 * np.sin(5 * a + 2.2) + 0.04 * np.sin(9 * a))
            # The bank towards the road is worn down, or the driver would look over the water without seeing it.
            away = (g.x - near.xy[j, 0]) * to[0] + (g.y - near.xy[j, 1]) * to[1]
            cut = float(near.z[j]) - 0.25 - 0.24 * np.maximum(off - 2.5, 0)
            w = _smooth((1 - np.abs(u) / (rx * 3.4)) / 0.45) * free * ((away > 0) & (v < 0))
            g.height[...] = np.where(w > 0, np.minimum(g.height, g.height * (1 - w) + np.maximum(cut, 0.35) * w), g.height)
            w = _smooth((1.9 - e) / 1.0) * free
            bed = np.where(e < 1, -1.5 * (1 - e ** 2.2), 1.1 * (e - 1) / 0.9)
            g.height[...] = np.where(w > 0, np.minimum(g.height, g.height * (1 - w) + bed * w), g.height)


FALL = {"foot": (-181.0, 62.0), "lip": (-182.0, 97.0), "head": (-180.0, 122.0), "pool": 6.5}


def _channel(g):
    """The stream's bed to the lip, and the bowl the fall has worn at its foot."""
    (fx, fy), (lx, ly), (hx, hy) = FALL["foot"], FALL["lip"], FALL["head"]
    t = np.clip((g.y - ly + 8) / (hy - ly + 8), 0, 1)
    mid = lx + (hx - lx) * t + 2.2 * np.sin(g.y * 0.21) * t
    across = np.abs(g.x - mid)
    along = _smooth((g.y - ly + 10) / 6) * _smooth((hy + 8 - g.y) / 14)
    g.height[...] -= 2.6 * np.exp(-(across / 3.4) ** 2) * along
    d = np.hypot(g.x - fx, g.y - fy)
    level = float(g.sample(g.height, fx, fy - 2)) - 0.2
    w = _smooth((FALL["pool"] + 5 - d) / 5)
    bed = level - 1.1 * np.clip(1 - (d / FALL["pool"]) ** 2, -0.6, 1)
    g.height[...] = np.where(w > 0, g.height * (1 - w) + np.minimum(g.height, bed) * w, g.height)
    return level


def falling_water(ctx):
    """The stream, the fall and the pool as one sheet: {"pos", "uv" (m across and down), "kind" (0 falling, 1 lying, 2 spray), "edge" (0 at its
    edges)} per corner of "tri". The water keeps to the ground where that slopes and leaves it where that drops away."""
    g = ctx.ground.grid
    at = lambda x, y: g.sample(g.height, x, y)
    (fx, fy), (lx, ly), (hx, hy) = FALL["foot"], FALL["lip"], FALL["head"]
    ys = np.r_[np.linspace(hy, ly, 12)[:-1], np.linspace(ly, fy + 2.0, 46)]
    t = np.clip((ys - ly + 8) / (hy - ly + 8), 0, 1)
    mid = np.where(ys > ly, lx + (hx - lx) * t + 2.2 * np.sin(ys * 0.21) * t, fx + (lx - fx) * (ys - fy) / (ly - fy) + 0.8 * np.sin(ys * 0.17))
    down = np.clip((ly - ys) / (ly - fy), 0, 1)
    half = 2.1 + 3.2 * down ** 0.7
    us = np.linspace(-1, 1, 9)
    X = mid[:, None] + half[:, None] * us
    Y = np.broadcast_to(ys[:, None], X.shape)
    ground = at(X, Y)
    Z = ground.max(1)[:, None] * 0.5 + ground * 0.5 + 0.25
    # Once over the lip it cannot come nearer the rock than a smooth curve lets it.
    for c in range(Z.shape[1]):
        z = Z[:, c]
        for _ in range(40):
            z[1:-1] = np.maximum(z[1:-1], (z[:-2] + z[2:]) / 2 - 0.10)
    L = np.r_[0, np.cumsum(np.hypot(np.diff(ys), np.diff(Z[:, 4])))]
    pos = np.stack([X, Y, Z], -1)
    uv = np.stack([half[:, None] * us, np.broadcast_to(L[:, None], X.shape)], -1)
    edge = np.broadcast_to(1 - np.abs(us) ** 3, X.shape) * np.clip(L / 6, 0, 1)[:, None]
    out = []

    def sheet(P, U, kind, e):
        r, c = P.shape[:2]
        i = np.arange(r * c).reshape(r, c)
        a, b, d, f = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(), i[1:, 1:].ravel(), i[1:, :-1].ravel()
        out.append((P.reshape(-1, 3), U.reshape(-1, 2), np.full(r * c, float(kind)), e.ravel(), np.r_[np.c_[a, f, d], np.c_[a, d, b]]))
    sheet(pos, uv, 0, edge)
    level = float(at(fx, fy)) + 1.0
    a, r = np.linspace(0, 2 * math.pi, 25), np.linspace(0, FALL["pool"], 5)
    P = np.stack([fx + r[:, None] * np.cos(a), fy + r[:, None] * np.sin(a), np.full((5, 25), level)], -1)
    sheet(P, P[..., :2] - (fx, fy), 1, np.broadcast_to(1 - (r[:, None] / FALL["pool"]) ** 4, (5, 25)))
    for k, (wide, high, turn, dy) in enumerate(((13, 13, 0.0, 4), (11, 10, 0.5, 1), (12, 16, -0.45, 7))):  # spray
        u, v = np.meshgrid(np.linspace(-1, 1, 5), np.linspace(0, 1, 5))
        x, y = u * wide / 2 * math.cos(turn), u * wide / 2 * math.sin(turn)
        P = np.stack([fx + x, fy + dy + y, level - 1 + v * high], -1)
        sheet(P, np.stack([u * wide / 2 + 20 * k, v * high], -1), 2, (1 - u ** 2) * np.sin(np.pi * np.clip(v * 0.9 + 0.1, 0, 1)) ** 1.5)
    n = np.cumsum([0] + [len(o[0]) for o in out])
    return {"pos": np.concatenate([o[0] for o in out]), "uv": np.concatenate([o[1] for o in out]), "kind": np.concatenate([o[2] for o in out]),
            "edge": np.concatenate([o[3] for o in out]), "tri": np.concatenate([o[4] + k for o, k in zip(out, n)])}


# ---------------------------------------------------------------- Blender

def build(ctx):
    """The near versions, in WB_Sights (and WB_Moving_sights: what moves shades nothing that is baked); the solids as features."""
    import bpy
    from mathutils import Matrix
    from .. import scene
    still, moving = scene.collection("Sights"), scene.collection("Moving_sights")
    mat = _material()
    meshes = {}
    for i, t in enumerate(things(ctx)):
        k = key(t["make"]) + ("-" + t["part"] if t["part"] else "")
        if k not in meshes:
            meshes[k] = _mesh(k, made(t["make"], 0)[t["part"]], mat)
        o = bpy.data.objects.new(f"{t['sight']}_{i}", meshes[k])
        place = t["place"] + t["turn"] @ _rest(t["move"], t["offset"])
        (moving if t["move"] else still).objects.link(o)
        # Linked first, as a Matrix: assigned a list to an object not yet in the scene, Blender kept it at the origin (every
        # sight in world.blend stood at (0, 0, 0) until task 10 phase 3, which fits collision to these objects).
        o.matrix_basis = Matrix([[float(v) for v in t["turn"][r]] + [float(place[r])] for r in range(3)] + [[0.0, 0.0, 0.0, 1.0]])
    return features(ctx)


def _rest(move, offset):
    """Where a moving part is at time 0, for Blender."""
    if not move:
        return np.array(offset, float)
    at = np.array(move.get("at", (0, 0, 0)), float)
    if move["kind"] == "round":
        return at + np.array([move["r"][0] * math.cos(move["phase"]), move["r"][1] * math.sin(move["phase"]), 0])
    return at if move["kind"] in ("spin", "rock") else np.array(offset, float)


def _material():
    import bpy
    m = bpy.data.materials.get("WB_sights") or bpy.data.materials.new("WB_sights")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, b = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeBsdfPrincipled")
    c, s, sep = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeSeparateColor")
    c.layer_name, s.layer_name = "colour", "surf"
    nt.links.new(c.outputs[0], b.inputs["Base Color"])
    nt.links.new(s.outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[0], b.inputs["Roughness"])
    nt.links.new(sep.outputs[1], b.inputs["Metallic"])
    nt.links.new(b.outputs[0], out.inputs[0])
    m.use_backface_culling = True
    return m


def _mesh(name, sh, mat):
    import bpy
    n = len(sh) * 3
    me = bpy.data.meshes.new(f"sight_{name}")
    me.vertices.add(n)
    me.vertices.foreach_set("co", sh.pos.astype(np.float32).ravel())
    me.loops.add(n)
    me.loops.foreach_set("vertex_index", np.arange(n, dtype=np.int32))
    me.polygons.add(n // 3)
    me.polygons.foreach_set("loop_start", np.arange(0, n, 3, dtype=np.int32))
    me.update(calc_edges=True)
    for k, d in (("colour", sh.col), ("surf", sh.surf[..., :3])):
        a = me.color_attributes.new(k, "FLOAT_COLOR", "CORNER")
        a.data.foreach_set("color", np.c_[d.reshape(-1, 3), np.ones(n)].astype(np.float32).ravel())
    me.normals_split_custom_set(sh.nrm.reshape(-1, 3).tolist())
    me.materials.append(mat)
    return me


# A solid that lies or leans along its length is cut into pieces along it, its top falling no more than this along each, m.
PIECE_FALL = 0.25


def features(ctx):
    """What a car hits: every solid, upright, standing from 0.5 m under the lowest ground anywhere under it up to the thing's top;
    one that lies or leans along its length (the lighthouse's top, the ships) in pieces along it, each as high as the thing is
    there. Before (task 10 phase 1), from 0.5 m under the ground at the thing's own place only: the lighthouse's top lies 14 m
    down the slope beside the ridge descent, and its one box stood up to 3.5 m clear of the ground at the far end, a roof the
    car's bonnet came up under at (-470, 482) (fuzz seed 1101333487), which the safety net caught. The top is measured from where the
    thing is drawn (its place, `sink` under the ground), in the frame its shape is drawn in: from the ground, the sunk ships' solids
    stood 1.25 and 1.5 m higher than their own shapes. Phase 3 fits each sight's solids to what is drawn."""
    g = ctx.ground.grid
    out = []
    for t in things(ctx):
        k, R = t["k"], np.asarray(t["turn"], float)
        c, n = k * math.cos(t["yaw"]), k * math.sin(t["yaw"])
        px, py = float(t["place"][0]), float(t["place"][1])
        where = lambda lx, ly: (px + c * lx - n * ly, py + n * lx + c * ly)  # a point of the thing's own plan, on the island
        for s in t["solid"]:
            name = f"sight_{t['sight']}"
            if s["shape"] == "cylinder":
                x, y = where(s["x"], s["y"])
                r, a = k * s["r"], np.linspace(0, 2 * np.pi, 16, endpoint=False)
                low = min(float(g.sample(g.height, x, y)), float(np.min(g.sample(g.height, x + r * np.cos(a), y + r * np.sin(a)))))
                foot, top = low - 0.5, float(t["place"][2]) + k * (s["z"] + s["h"])
                out.append({"kind": "solid", "zone": ZONE, "name": name, "shape": "cylinder", "centre": [round(x, 3), round(y, 3), round((foot + top) / 2, 3)],
                            "radius": round(r, 3), "height": round(top - foot, 3)})
                continue
            tc, ts = math.cos(s["turn"]), math.sin(s["turn"])
            own = lambda u, v: (s["x"] + tc * u - ts * v, s["y"] + ts * u + tc * v)  # (u, v) along the box's own sides, from its middle
            rise = lambda u, v, w: float((R @ np.array([*own(u, v), w]))[2])  # how much higher than its place the thing is there
            hx, hy, w = s["sx"] / 2, s["sy"] / 2, s["z"] + s["h"]
            fall = abs(rise(hx, 0, 0) - rise(-hx, 0, 0))
            m = math.ceil(fall / PIECE_FALL) if fall > PIECE_FALL else 1
            for j in range(m):
                u0, u1 = -hx + 2 * hx * j / m, -hx + 2 * hx * (j + 1) / m
                x, y = where(*own((u0 + u1) / 2, 0))
                U, V = np.meshgrid(np.linspace(u0, u1, max(2, math.ceil(k * (u1 - u0)) + 1)), np.linspace(-hy, hy, max(2, math.ceil(k * 2 * hy) + 1)))
                LX, LY = own(U.ravel(), V.ravel())
                X, Y = where(LX, LY)
                foot = float(np.min(g.sample(g.height, X, Y))) - 0.5
                top = float(t["place"][2]) + (max(rise(u, v, w) for u in (u0, u1) for v in (-hy, hy)) if m > 1 else k * w)
                out.append({"kind": "solid", "zone": ZONE, "name": name, "shape": "box", "centre": [round(x, 3), round(y, 3), round((foot + top) / 2, 3)],
                            "size": [round(k * (u1 - u0), 3), round(k * s["sy"], 3), round(top - foot, 3)], "yaw": round(t["yaw"] + s["turn"], 4)})
    return out


# ---------------------------------------------------------------- what the driver sees

def views(ctx, step=5.0, ahead=39.0, least=0.02):
    """{road: (s, names, angle)}: from every `step` metres of every road, how large (its height or width over its distance) each
    sight is to the driver, 0 where a hill hides it, it is over `ahead` degrees off the way the car points, or it is smaller than `least`."""
    g = ctx.ground.grid
    h = g.height
    best = {}
    for t in things(ctx):
        lo, hi = made(t["make"], 2)[t["part"]].box()
        p = t["place"] + t["turn"] @ (_rest(t["move"], t["offset"]) + (lo + hi) / 2)
        size = float(np.linalg.norm(hi - lo)) * 0.6 * t["k"]
        best.setdefault(t["sight"], []).append((p, size, t["part"] == ""))
    for s in PLAN:
        if s.get("fall"):
            x, y, _ = spot(ctx, s)
            best[s["name"]] = [(np.array([x, y, float(g.sample(h, x, y)) + 30]), 34.0, True)]
        if s.get("pond"):
            x, y, _ = spot(ctx, s)
            best[s["name"]] = [(np.array([x, y, 1.6]), 3.0, True)]
    names = list(best)
    out = {}
    for r in ctx.roads:
        idx = np.unique(np.searchsorted(r.s, np.arange(0, r.length, step)).clip(0, len(r.s) - 1))
        T = r.tangents()[idx]
        eye = np.column_stack([r.xy[idx] - BEHIND * T, r.z[idx] + EYE])
        A = np.zeros((len(idx), len(names)))
        for k, name in enumerate(names):
            for p, size, _ in best[name]:
                d = p[:2] - eye[:, :2]
                far = np.hypot(*d.T)
                facing = np.degrees(np.arccos(np.clip((d * T).sum(1) / np.maximum(far, 1e-6), -1, 1)))
                ang = np.where((facing < ahead) & (far < 900), size / np.maximum(far, 4), 0)
                ang[ang < least] = 0
                for i in np.nonzero(ang)[0]:
                    q = np.linspace(0.03, 0.97, max(8, int(far[i] / 4)))
                    q = q[q * far[i] < far[i] - size * 0.6]
                    ray = eye[i] + (p + (0, 0, 0.35 * size) - eye[i]) * q[:, None]
                    if len(q) and (g.sample(h, ray[:, 0], ray[:, 1]) > ray[:, 2] + 0.1).any():
                        ang[i] = 0
                A[:, k] = np.maximum(A[:, k], ang)
        out[r.name] = (r.s[idx], names, A)
    return out


def events(v):
    """[(s, name)]: where along the road each sight is largest before it passes out of view, and where a large one comes into it."""
    s, names, A = v
    large = {p["name"] for p in PLAN if p.get("large")}
    out = []
    for k, n in enumerate(names):
        if A[:, k].max() > SEEN:
            out.append((float(s[int(np.argmax(A[:, k]))]), n))
            if n in large:
                out.append((float(s[int(np.argmax(A[:, k] > SEEN))]), n))
    return sorted(set(out))


LONGEST = {"long_straight": 250.0}


def gaps(ctx):
    """{road: the longest stretch without something new, m}; the ends count as something (a junction)."""
    out = {}
    for name, v in views(ctx).items():
        at = [0.0, *[s for s, _ in events(v)], float(ctx.by_name[name].length)]
        out[name] = max(b - a for a, b in zip(at[:-1], at[1:]))
    return out


# ---------------------------------------------------------------- checks

def _corners(t):
    """Every corner of a thing at rest, in the world (middle version)."""
    p = made(t["make"], 1)[t["part"]].pos.reshape(-1, 3) + _rest(t["move"], t["offset"])
    return t["place"] + p @ t["turn"].T


def _near_solid(p, solids, spare):
    """Whether each point is inside one of the solids grown by `spare` m all round."""
    ok = np.zeros(len(p), bool)
    for f in solids:
        d = p[:, :2] - np.array(f["centre"][:2])
        if f["shape"] == "cylinder":
            ok |= np.hypot(*d.T) < f["radius"] + spare
        else:
            c, n = math.cos(f["yaw"]), math.sin(f["yaw"])
            ok |= (np.abs(d @ (c, n)) < f["size"][0] / 2 + spare) & (np.abs(d @ (-n, c)) < f["size"][1] / 2 + spare)
    return ok


def _hides_road(ctx, p):
    """[road@m] from where these corners stand before the road 15, 30 or 45 m further on, either way. Thinner than a signpost is nothing."""
    if not len(p):
        return []
    mid = p[:, :2].mean(0)
    r = float(np.percentile(np.hypot(*(p[:, :2] - mid).T), 90))
    if r < 0.3:
        return []
    out = []
    for road in ctx.roads:
        near = np.nonzero(np.hypot(*(road.xy - mid).T) < 50 + r)[0]
        for i in near[::4]:
            for way in (-1, 1):
                for far in (15.0, 30.0, 45.0):
                    s = road.s[i] + way * far
                    if not 0 <= s <= road.length:
                        continue
                    j = int(np.searchsorted(road.s, s).clip(0, len(road.s) - 1))
                    a, b = np.r_[road.xy[i], road.z[i] + 1.2], np.r_[road.xy[j], road.z[j] + 0.4]
                    d = b - a
                    t = float(np.clip((mid - a[:2]) @ d[:2] / (d[:2] @ d[:2]), 0, 1))
                    at = a + t * d
                    if 0 < t < 1 and np.hypot(*(at[:2] - mid)) < r and p[:, 2].min() < at[2] < p[:, 2].max():
                        out.append(f"{road.name}@{road.s[i]:.0f}")
    return out[:1]


def checks(ctx, check):
    from .. import scatter
    g = ctx.ground.grid
    names = [s["name"] for s in PLAN]
    large = [s["name"] for s in PLAN if s.get("large")]
    check(len(set(names)) == len(names) and 8 <= len(large) <= 12, f"sights: {len(large)} large ones (8 to 12) and {len(names) - len(large)} small finds")
    all_ = things(ctx)
    solids = {}
    for f in features(ctx):
        solids.setdefault(f["name"], []).append(f)
    close, zone, bare, bend, low = [], [], [], [], []
    for t in all_:
        if t["move"] and t["move"]["kind"] == "round":
            continue  # gulls, and swans on their pond
        p = _corners(t)
        edge = np.min(np.stack(list(scatter.road_edges(ctx, p[:, 0], p[:, 1]).values())), axis=0)
        over = p[:, 2] - g.sample(g.height, p[:, 0], p[:, 1])
        if ((edge < CLEAR) & (over < 5.5)).any():
            close.append(f"{t['sight']} {edge.min():.1f} m")
        if scatter.zone_clear(ctx, p[:, 0], p[:, 1], sights=False)[0].any():
            zone.append(t["sight"])
        body = (edge < 30) & (over > SOLID_FROM) & (over < 1.5)
        if body.any() and over.max() > SOLID_FROM and not _near_solid(p[body], solids.get(f"sight_{t['sight']}", []), 0.9).all():
            left = p[body][~_near_solid(p[body], solids.get(f"sight_{t['sight']}", []), 0.9)]
            own = (left - t["place"]) @ t["turn"] / t["k"] ** 2
            bare.append(f"{t['sight']} {t['part']} {len(left)} from {own.min(0).round(1).tolist()} to {own.max(0).round(1).tolist()}")
        bend += [f"{t['sight']} at {h}" for h in _hides_road(ctx, p[over > 0.6])]
        if not t["move"] and t["ground"] > 0.5 and over.min() > 0.05 and t["place"][2] < t["ground"] + 0.1:
            low.append(f"{t['sight']} {over.min():.2f} m")
    tell = lambda rows: f" ({', '.join(sorted(set(rows)))})" if rows else ""
    check(not close, f"sights: everything {CLEAR:.0f} m or more beyond every shoulder{tell(close)}")
    check(not zone, f"sights: nothing in a zone, at a gate, a board, the escape lane or a run-off{tell(zone)}")
    check(not bare, f"sights: whatever is taller than {SOLID_FROM} m within 30 m of a road has a solid round it{tell(bare)}")
    check(not bend, f"sights: nothing stands between a driver and the road 15 to 45 m ahead{tell(bend)}")
    check(not low, f"sights: everything stands in the ground, not over it{tell(low)}")
    over = [f["name"] for f in features(ctx) if max(f.get("size", [0])[0], 2 * f.get("radius", 0)) > 30]
    check(not over, f"sights: no solid longer than 30 m{tell(over)}")
    far = {k: v for k, v in gaps(ctx).items() if v > LONGEST.get(k, 150.0) + 1}  # (looked at each 5 m)
    check(not far, f"sights: something new each 150 m of every road, each 250 m of the long straight {({k: round(v) for k, v in far.items()}) or ''}")
    seen = {n for v in views(ctx).values() for k, n in enumerate(v[1]) if v[2][:, k].max() > SEEN}
    check(set(names) <= seen, f"sights: each can be seen from a road{tell(set(names) - seen)}")
    both = []
    for road, (s, who, A) in views(ctx).items():
        k = [i for i, n in enumerate(who) if n in large]
        two = np.sort(A[:, k], axis=1)[:, -2] > 0.14
        if two.any():
            i = int(np.argmax(two))
            both.append(f"{road}@{s[i]:.0f}: " + " and ".join(who[j] for j in k if A[i, j] > 0.14))
    check(not both, f"sights: never two large ones at their best in one view{tell(both)}")
    moving = {t["sight"] for t in all_ if t["move"]} | {"waterfall"}
    check(len(moving) >= 4, f"sights: {len(moving)} of them move ({', '.join(sorted(moving))})")
