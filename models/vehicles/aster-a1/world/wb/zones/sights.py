"""Sights along the roads: scenery only, one story (docs/WORLD_REVAMP.md, phase 4b). In the gale of 1961 the cliff took the
lighthouse and the coaster Marigold broke in two on the rocks, with a travelling fair aboard; the islanders set up what came
ashore. This module says what stands where (`PLAN`), shapes the ground to meet it, keeps plants off it, gives it its solids
and checks it. The models are made from code in sights_fair.py, sights_ship.py and sights_land.py (sights_kit.py is what
they are made of); bake_sights.py writes them for the game, which draws them all in one call (src/scene/worldSights.ts).

A sight is placed `at` (x, y), or `by` a road: (road, metres along it, metres past its shoulder; + right, - left), and then
faces the road. `yaw` turns it (degrees). What moves is a part of its own with a `move` (see MOVES).
"""

import math

import numpy as np

from .. import layout
from . import sights_kit as kit
from . import sights_fair as fair
from . import sights_land as land
from . import sights_ship as ship

NAME = "sights"
ZONE = 0  # no zone's
SEEN = 0.05  # a sight counts from here on: its size over its distance, a thirtieth of the picture's width
EYE, BEHIND = 2.0, 6.5  # the chase camera over the road and behind the car, m
CLEAR = 4.0  # no part nearer than this to a shoulder (or 5.5 m over the road)
SOLID_FROM = 0.45  # taller than this near a road, a car must hit it

# How a part moves, for worldSights.ts; places and axes are the sight's own (X right, Y back, Z up).
#   spin    about `axis` through `at`, `rate` rad/s
#   hang    carried round `at` on a circle of radius r in the X-Z plane from `phase`, staying upright (the wheel's cars)
#   rock    to and fro about `axis` through `at`, by `by` rad in `period` s, either side of `rest`
#   bob     up and down by `lift` m, tilting by `by` rad
#   round   along a ring of `r` (two radii) about `at`, once in `period` s, nose first, leaning in by `lean`; `lift` as bob
WHEEL_RATE = 0.085


# How much larger than life: the fair's things were made to be seen from the other end of a field, and a driver passes at 15 m/s.
BIG = {"fair_horse": 1.4, "horse": 1.4, "lighthouse_stump": 1.35, "lighthouse_top": 1.25, "ship_bow": 1.25, "ship_stern": 1.25, "sea_arch": 2.0,
       "sea_stack": 1.5, "helter_skelter": 1.35, "carousel": 1.2, "whale": 1.3, "showmans_engine": 1.25, "lost_wheel": 1.25, "fair_arch": 1.2,
       "booth": 1.25, "dodgem": 1.3, "crooked_mirror": 1.25, "ribbon_thorn": 1.5, "beacon": 1.2, "cairn": 1.5, "teacup": 1.4, "sheep": 1.3,
       "high_striker": 1.35, "toadstools": 2.2, "hollow_trunk": 1.2, "organ": 1.35, "hives": 1.4, "keepers_door": 1.45, "soul": 1.2,
       "ammonite": 1.3, "gondola_stop": 1.3, "scarecrow": 1.5, "barbell": 1.25, "deckchair": 1.15, "boat_shed": 1.2, "boat": 1.35, "piece_heap": 1.4, "swan": 1.35, "gull": 1.5}


def cyl(x, y, r, h, z=0.0):
    return {"shape": "cylinder", "x": x, "y": y, "r": r, "h": h, "z": z}


def slab(x, y, sx, sy, h, turn=0.0, z=0.0):
    return {"shape": "box", "x": x, "y": y, "sx": sx, "sy": sy, "h": h, "turn": math.radians(turn), "z": z}


def _wheel_parts():
    W = fair.WHEEL
    top = (0.0, 0.0, W["H"])
    out = [("rotor", top, {"kind": "spin", "at": top, "axis": (0, 1, 0), "rate": WHEEL_RATE})]
    for i in range(W["cars"]):
        if i not in W["lost"]:
            out.append((("car_a", "car_b")[i % 2], (0, 0, 0), {"kind": "hang", "at": top, "r": W["R"], "phase": i / W["cars"] * 2 * math.pi,
                                                               "rate": WHEEL_RATE, "by": 0.09, "period": 3.1 + 0.37 * (i % 4)}))
    return out


def _herd():
    """The runaways: a long string of them, strung out in the order of their courage."""
    rows = [(598, 9.5, "grey", "red"), (589, 13, "bay", "teal"), (583, 8, "cream", "blue"), (573, 11, "black", "gold"), (561, 14.5, "dapple", "red"),
            (556, 9, "bay", "blue"), (541, 12, "grey", "teal"), (522, 10, "cream", "red")]
    return [{"make": (land.fair_horse, coat, tack), "by": ("hill_climb", s, off), "ride": True, "yaw": 7 * math.sin(i * 2.3), "solid": [slab(0, 0, 2.8, .7, 2.6)],
             "move": {"kind": "bob", "lift": 0.16, "by": 0.07, "period": 2.6 + 0.23 * (i % 5), "phase": i * 1.7}} for i, (s, off, coat, tack) in enumerate(rows)]


def _mill(i):
    return [("", (0, 0, 0), None), ("mill", land.SOUL_MILL, {"kind": "spin", "at": land.SOUL_MILL, "axis": (0, 1, 0), "rate": 2.1 + 0.5 * math.sin(i * 2.7)})]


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
    dict(name="big_wheel", large=True, make=(fair.big_wheel,), at=(-285, 137), glimpse=[("hill_climb", 655, 760), ("ridge_descent", 440, 530), ("west_link", 20, 180)], yaw=28, pad=(9, 12), keep=13, sink=0.15, moves=_wheel_parts(),
         view="Landmark of the whole island, on the brow of the red cliff where a ship could see it",
         solid=[slab(-5.6, 0, 1.6, 6.4, 1.6), slab(5.6, 0, 1.6, 6.4, 1.6), slab(0, 0, 3.6, 2.8, 1.1), cyl(-6.2, -2.5, .5, 3), cyl(6.2, -2.5, .5, 3)]),
    dict(name="runaway_horses", large=True, make=None, by=("hill_climb", 560, 11), keep=4, more=_herd(), glimpse=[("hill_climb", 455, 580)],
         view="Race the car along the brow of the cutting on the heath"),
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
    dict(name="swan_pond", large=True, make=None, at=(-118, -445), glimpse=[("long_straight", 190, 360)], keep=0, view="The calm half way along the straight: the fair's swans, led by the duck off the roof of the hook-a-duck stall", pond=(26, 11, 0.03),
         more=[{"make": (fair.swan,), "dx": 0, "dy": 0, "water": True, "move": {"kind": "round", "at": (x, y, 0.0), "r": (rx, ry), "period": p, "phase": a, "lean": 0.0, "lift": 0.05, "by": 0.02}} if i else
               {"make": (fair.duck,), "dx": 0, "dy": 0, "water": True, "yaw": 0, "move": {"kind": "round", "at": (0, -1, 0.0), "r": (9, 2.2), "period": 210, "phase": 3.4, "lean": 0.0, "lift": 0.12, "by": 0.03}}
               for i, (x, y, rx, ry, p, a) in enumerate( ((0, 0, 0, 0, 0, 0), (-11, 0, 3, 3, 95, 0.3), (10, -1, 4, 3.5, -120, 2.2), (2, 4, 10, 1.6, 180, 4.0), (-1, -5, 9, 1.2, -160, 5.2)))]),
    dict(name="ship_stern", large=True, make=(ship.ship_stern,), at=(268, -540), glimpse=[("long_straight", 420, 730)], yaw=158, keep=10, sink=1.0, lean=(-0.13, 0.02),
         view="Grows on the right for half the straight", solid=[slab(8, 0, 20, 8, 6)], more=_gulls(4, 20, 17, 9)),
    dict(name="helter_skelter", large=True, make=(fair.helter_skelter,), at=(566, -489), glimpse=[("long_straight", 700, 990)], yaw=-90, pad=(5, 8), keep=8, sink=0.2,
         view="The mark to aim at: it stands dead ahead at the end of the straight, where the road turns", solid=[cyl(0, 0, 3.2, 11)]),
    dict(name="carousel", large=True, make=(fair.carousel,), at=(380, 391), glimpse=[("forest_trail", 415, 535)], yaw=30, pad=(7, 8), keep=8.5, sink=0.1,
         view="A red roof between the trunks: the reason to look into the wood", solid=[cyl(0, 0, 6.1, 4)]),
    dict(name="traction_engine", make=(fair.showmans_engine,), by=("pothole_lane", 92, 8), yaw=105, pad=(4, 5), keep=5, sink=0.12,
         view="Shows what these lanes do to wheels", solid=[slab(0.2, 0, 6.4, 2.7, 3)]),
    dict(name="home_letters", large=True, make=None, at=(151.4, -210.4), glimpse=[("slalom", 0, 110)], yaw=62, keep=3, view="Greets the car turning for the yard from the skid pad",
         more=[{"make": (fair.big_letter, ch, m), "dx": x, "dy": y, "yaw": a, "pitch": t, "sink": 0.1, "solid": [slab(0, 0.4, 3.6, 1.6, 4.4)]}
               for ch, m, x, y, a, t in (("H", kit.RED, -8.2, 0, 4, 0), ("O", kit.TEAL, -2.6, .5, -3, 2), ("M", kit.GOLD, 3.2, 0, 3, -2), ("E", kit.RED, 9.0, .8, -8, 4))]),
    dict(name="whale", large=True, make=(ship.whale,), at=(44, -523), glimpse=[("long_straight", 300, 510)], yaw=12, keep=7, sink=0.25,
         view="Older than the story: something white on the beach that turns out to be ribs", solid=[slab(5.5, 0, 6, 3, 2), slab(-1, 0, 7, 3.6, 3)]),

    # ---- the small finds, road by road
    dict(name="fair_arch", make=(fair.fair_arch,), by=("hill_climb", 62, 6.6), yaw=28, solid=[cyl(-2.3, 0, .3, 3.6), cyl(2.3, 0, .3, 3.6)]),
    dict(name="pay_booth", make=(fair.booth,), by=("hill_climb", 150, -6.5), yaw=20, keep=3, solid=[cyl(0, 0, 1, 2.9)]),
    dict(name="dodgems_uphill", make=(fair.dodgem, kit.RED), by=("hill_climb", 262, -12.5), yaw=80, keep=1.8, sink=0.14, solid=[slab(0, 0, 2.1, 1.4, .9)],
         more=[{"make": (fair.dodgem, kit.GOLD), "dx": -3.4, "dy": 0.7, "yaw": -9, "sink": .14, "solid": [slab(0, 0, 2.1, 1.4, .9)]},
               {"make": (fair.dodgem, kit.TEAL), "dx": -7.6, "dy": -0.2, "yaw": 12, "sink": .2, "solid": [slab(0, 0, 2.1, 1.4, .9)]}]),
    dict(name="crooked_mirrors", make=(fair.crooked_mirror, 0), by=("hill_climb", 392, 7), yaw=20, keep=2.5, solid=[slab(0, 0, 1.4, .6, 2.6)],
         more=[{"make": (fair.crooked_mirror, 1), "dx": 3.2, "dy": 0.9, "yaw": -14, "solid": [slab(0, 0, 1.4, .6, 2.6)]},
               {"make": (fair.crooked_mirror, 2), "dx": -3.0, "dy": 1.2, "yaw": 17, "solid": [slab(0, 0, 1.4, .6, 2.6)]}]),
    dict(name="ribbon_thorn", make=(land.ribbon_thorn,), by=("hill_climb", 655, -8.5), keep=3.5, solid=[cyl(0, 0, .45, 3)]),
    dict(name="rocking_stone", make=(land.rocking_stone,), by=("hill_climb", 852, -11), yaw=30, keep=5, sink=0.3, solid=[cyl(0, 0, 4.6, 9)]),
    dict(name="beacon", make=(land.beacon,), by=("ridge_descent", 52, -9), keep=4, solid=[cyl(0, 0, 2.1, 3)]),
    dict(name="last_horse", make=(land.horse, "dapple", "red", 1), by=("switchbacks", 288, 7.5), yaw=80, keep=2.5, solid=[slab(-.5, 0, 3.2, .8, 2)]),
    dict(name="cairn", make=(land.cairn,), by=("switchbacks", 213, -6.5), keep=3, solid=[cyl(0, 0, 1.2, 2.2)],
         moves=[("mill", land.CAIRN_MILL, {"kind": "spin", "at": land.CAIRN_MILL, "axis": (0, 1, 0), "rate": 2.6})]),
    dict(name="sheep_in_teacup", make=(fair.teacup, kit.TEAL), by=("switchbacks", 405, 8), keep=2.2, solid=[cyl(0, 0, 1.3, 1)],
         more=[{"make": (land.sheep, 1, False), "dx": 0.05, "dy": 0, "yaw": 150, "sink": -0.93, "solid": []}, *_flock((2.4, -.8, 200, 0, False), (-2.2, -1.6, 60, 0, True))]),
    dict(name="barbell", make=(fair.barbell,), by=("switchbacks", 452, 6.5), yaw=15, keep=2.5, solid=[slab(0, 0, 5, 1.9, 2)]),
    dict(name="high_striker", make=(fair.high_striker,), by=("forest_trail", 112, -6), yaw=25, keep=3, solid=[slab(0, .1, 1.6, 2.8, 5)]),
    dict(name="deckchair", make=(fair.deckchair,), by=("forest_trail", 214, 6.5), yaw=20, keep=3, solid=[slab(0, 0, 2.5, 2.9, 1.9)]),
    dict(name="toadstools", make=(land.toadstools,), by=("forest_trail", 442, 10.5), keep=4, solid=[cyl(0, 0, 2.5, .6)]),
    dict(name="hollow_trunk", make=(land.hollow_trunk,), by=("forest_trail", 345, -9.5), yaw=65, keep=4.5, sink=0.25, solid=[slab(0, 0, 9.4, 2.4, 2)]),
    dict(name="organ", make=(land.organ,), by=("forest_trail", 686, -7), yaw=15, pad=(2.6, 3), keep=3.5, solid=[slab(0, .2, 4, 1.6, 3)]),
    dict(name="lost_dodgem", make=(fair.dodgem, kit.TEAL), by=("forest_trail", 800, 6), yaw=60, keep=2, sink=0.16, solid=[slab(0, 0, 2.1, 1.4, .9)]),
    dict(name="grazing_horse", make=(land.horse, "cream", "teal", 2), by=("forest_trail", 905, -6.5), yaw=70, keep=3, solid=[cyl(0, 0, .9, 1.5)]),
    dict(name="hives", make=(land.hives,), by=("forest_trail", 1085, -7), keep=3.5, solid=[slab(2.2, .2, 5, 1, 1.1)]),
    dict(name="keepers_door", make=(ship.keepers_door,), by=("ridge_descent", 222, 6.5), yaw=0, keep=3, solid=[slab(0, 0, 2.6, .7, 2.9), slab(0, 0, 5, .7, .7)],
         moves=[("", (0, 0, 0), None), ("leaf", ship.KEEPERS_HINGE, {"kind": "rock", "at": ship.KEEPERS_HINGE, "axis": (0, 0, 1), "by": 0.5, "rest": 0.85, "period": 5.5})]),
    dict(name="swing_boat", make=(fair.swing_boat,), by=("ridge_descent", 425, 7), yaw=15, keep=3, solid=[slab(0, 0, 2.2, 2.2, 3)],
         moves=[("boat", (0, 0, 3.1), {"kind": "rock", "at": (0, 0, 3.1), "axis": (0, 1, 0), "by": 0.42, "period": 3.3})]),
    dict(name="seven_souls", make=(land.soul,), by=("ridge_descent", 611, 6), keep=1.2, moves=_mill(0), solid=[cyl(0, 0, .14, 2.4)],
         more=[{"make": (land.soul,), "by": ("ridge_descent", 611 + 6.5 * i, 6 + 0.8 * math.sin(i * 2.1)), "yaw": 14 * math.sin(i * 1.7), "parts": _mill(i), "solid": [cyl(0, 0, .14, 2.4)]} for i in range(1, 7)]),
    dict(name="ammonite", make=(land.ammonite,), by=("west_link", 322, 7), yaw=20, keep=3, sink=0.2, solid=[slab(0, 0, 3.4, .9, 3)]),
    dict(name="gondola_stop", make=(fair.gondola_stop,), by=("west_link", 208, 6.2), keep=2.5, solid=[cyl(0, 0, 1.3, 2.3)]),
    dict(name="west_flock", make=(fair.teacup, kit.TEAL), by=("west_link", 92, -11), keep=2, solid=[cyl(0, 0, 1.3, 1)],
         more=_flock((1.9, .6, 190, 0, False), (-2.2, -1.0, 20, 0, False), (3.8, -2.8, 70, 1, False), (-4.6, 2.2, 130, 0, True), (6.2, 2.4, -20, 2, False))),
    dict(name="lost_wheel", make=(fair.lost_wheel,), by=("pothole_lane", 212, -5.5), yaw=20, keep=2, solid=[slab(0, 0, 2.0, .7, 1.9)]),
    dict(name="scarecrow", make=(fair.scarecrow,), by=("town_link", 92, 9), yaw=25, keep=1.5, solid=[cyl(0, 0, .3, 1.9)]),
    dict(name="boat_shed", make=(ship.boat_shed,), by=("town_link", 236, 8), yaw=90, keep=3.5, solid=[slab(0, 0, 4.6, 2.2, 2)]),
    dict(name="crates", make=(fair.piece_heap,), by=("long_straight", 205, 8), yaw=15, keep=3, solid=[slab(.3, .6, 6.2, 3.2, 1.6)]),
    dict(name="dodgems_ashore", make=(fair.dodgem, kit.RED), by=("long_straight", 655, 11), yaw=40, keep=1.5, sink=0.2, solid=[slab(0, 0, 2.1, 1.4, .9)],
         more=[{"make": (fair.dodgem, kit.BLUE), "dx": 3.4, "dy": 1.6, "yaw": 70, "sink": .3, "pitch": 9, "solid": [slab(0, 0, 2.1, 1.4, .9)]},
               {"make": (fair.dodgem, kit.GOLD), "dx": -2.6, "dy": 3.0, "yaw": -35, "sink": .34, "solid": [slab(0, 0, 2.1, 1.4, .8)]}]),
    dict(name="anchor", make=(ship.big_anchor,), by=("long_straight", 885, -8), yaw=20, keep=2.5, solid=[cyl(0, .2, 1.1, 2), slab(0, -1.5, 2.8, .9, 1.2)]),
    dict(name="boats", make=(ship.boat,), by=("straight_link_E", 150, 7.5), yaw=60, keep=2.5, sink=0.12, pitch=0, solid=[slab(0, 0, 4.4, 1.6, .8)]),
    dict(name="ice_cream", make=(fair.ice_cream,), by=("straight_link_E", 258, -8), yaw=-25, keep=2.5, solid=[cyl(-.2, 0, 1.0, 4.5)]),
    dict(name="slalom_bunting", make=(fair.bunting,), by=("slalom", 215, -10), keep=1.5, solid=[cyl(6 * i, 0, .15, 2.8) for i in range(4)]),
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
                                yaw=yaw, k=k, ground=base, offset=(0, 0, 0) if move and move["kind"] in ("spin", "rock", "hang") else offset))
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
    """[(x, y, yaw, scale)] of broadleaves that belong to a sight: the one that came up through the carousel's roof."""
    s = next(p for p in PLAN if p["name"] == "carousel")
    x, y, yaw = spot(ctx, s)
    dx, dy = fair.CAROUSEL_TREE
    c, n = math.cos(yaw), math.sin(yaw)
    return [(x + BIG["carousel"] * (c * dx - n * dy), y + BIG["carousel"] * (n * dx + c * dy), 1.1, 1.2)]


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
        o.matrix_world = [[*t["turn"][r], place[r]] for r in range(3)] + [[0, 0, 0, 1]]
        (moving if t["move"] else still).objects.link(o)
    return features(ctx)


def _rest(move, offset):
    """Where a moving part is at time 0, for Blender."""
    if not move:
        return np.array(offset, float)
    at = np.array(move.get("at", (0, 0, 0)), float)
    if move["kind"] == "hang":
        return at + move["r"] * np.array([math.sin(move["phase"]), 0, math.cos(move["phase"])])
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


def features(ctx):
    """What a car hits: every solid, upright, standing from just under the ground."""
    out = []
    for t in things(ctx):
        k = t["k"]
        c, n = k * math.cos(t["yaw"]), k * math.sin(t["yaw"])
        for s in t["solid"]:
            x, y = float(t["place"][0] + c * s["x"] - n * s["y"]), float(t["place"][1] + n * s["x"] + c * s["y"])
            foot = t["ground"] + k * s["z"] - 0.5
            high = k * s["h"] + 0.5
            f = {"kind": "solid", "zone": ZONE, "name": f"sight_{t['sight']}", "shape": s["shape"], "centre": [round(x, 3), round(y, 3), round(foot + high / 2, 3)]}
            if s["shape"] == "cylinder":
                f.update(radius=round(k * s["r"], 3), height=round(high, 3))
            else:
                f.update(size=[round(k * s["sx"], 3), round(k * s["sy"], 3), round(high, 3)], yaw=round(t["yaw"] + s["turn"], 4))
            out.append(f)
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
        if not t["move"] and t["ground"] > 0.5 and over.min() > 0.05 and t["place"][2] < t["ground"] + 0.1:  # (one sheep sits in a cup)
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
