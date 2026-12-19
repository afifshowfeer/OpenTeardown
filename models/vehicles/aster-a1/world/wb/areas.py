"""The island's areas, each with a character of its own (world revamp, phase 4.2), as soft weights on the height grid.
Pure numpy. The land's shape (terrain.py), its cover (cover.py) and what grows where (scatter.py) all read these, so a
place has the ground, the plants and the stones that belong together.

    meadow   round the workshop yard: rolling, knee-high grass, drifts of wild flowers, lone broadleaf trees
    heath    the hill climb and the slopes of the ridge descent: thin grass, heather, gorse, boulders, rock breaking through
    alpine   the summit and all above about 95 m: short dry turf, scree, a few stunted firs
    wood     both sides of the forest trail: firs over ferns, moss and fallen trunks, with clearings
    farm     the town's surroundings: hedges and field walls round small, level fields
    dunes    the south coast behind the long straight: ridges of sand held by tall grass

What is left is rough pasture with copses. Weights are 0 to 1; farm and dunes win over the others where they meet.
"""

import numpy as np

from . import layout

COARSE = 8.0


def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def road_distance(grid, roads, names):
    """Metres from the nearest centreline of the named roads, over the whole grid (8 m cells, interpolated)."""
    from .terrain import _upsample
    axis = np.arange(-grid.half, grid.half + COARSE / 2, COARSE)
    x, y = np.meshgrid(axis, axis)
    best = np.full(x.shape, np.inf)
    for r in roads:
        if r.name in names:
            for px, py in r.xy[::6]:
                np.minimum(best, (x - px) ** 2 + (y - py) ** 2, out=best)
    return _upsample(axis, np.sqrt(best), grid.axis)


def rect_distance(x, y, centre, size):
    """Signed distance to a rectangle: negative inside."""
    qx, qy = np.abs(x - centre[0]) - size[0] / 2, np.abs(y - centre[1]) - size[1] / 2
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)


def fields(grid, roads, height, coast):
    """{area: weight grid}. `height`: where the land wants to be, before its details; `coast`: signed distance to it."""
    from .terrain import fbm
    x, y = grid.x, grid.y
    wander = 34.0 * fbm(x / 130.0, y / 130.0, 4101, octaves=3)  # no edge runs parallel to a road
    town = next(f for f in layout.FLATS if f["name"] == "town")
    farm = _smooth((135.0 - rect_distance(x, y, town["centre"], town["rect"]) + wander) / 40.0) * _smooth((-x - 130.0) / 40.0)
    farm = farm * _smooth((-150.0 - y) / 30.0)  # the pothole lane above the town runs through pasture
    shore = np.clip(-coast, 0, None)
    dunes = _smooth((-496.0 - y + 0.45 * wander) / 12.0) * _smooth((560.0 - np.abs(x)) / 40.0) * _smooth((92.0 - shore) / 25.0)
    trail = road_distance(grid, roads, ("forest_trail",))
    # Off the yard end of the trail, so the meadow opens before the gate.
    wood = _smooth((96.0 - trail + 1.5 * wander) / 34.0) * _smooth((np.hypot(x - 30.0, y + 55.0) - 95.0) / 45.0)
    alpine = _smooth((height - 92.0 + 0.5 * wander) / 22.0)
    climb = road_distance(grid, roads, ("hill_climb", "ridge_descent", "switchbacks", "switchbacks_link"))
    heath = _smooth((height - 17.0 + 0.3 * wander) / 12.0) * _smooth((190.0 - climb + wander) / 60.0)
    meadow = _smooth((225.0 - np.hypot(x - 20.0, y + 90.0) + wander) / 60.0)
    left = np.ones_like(x)
    out = {}
    for name, w in (("dunes", dunes), ("farm", farm), ("wood", wood), ("alpine", alpine), ("heath", heath), ("meadow", meadow)):
        out[name] = w * left
        left = left * (1 - w)
    return out
