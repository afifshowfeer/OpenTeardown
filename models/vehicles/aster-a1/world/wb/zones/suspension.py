"""Zone 11, the suspension road: a stretch of the town link laid with shapes that work the suspension in plain sight
at ordinary speeds (about 30 km/h), between the pothole lane (sharp edges) and the rock garden (a crawl). Three
sections, in the road's direction (from the town towards the yard):

- **Rollers:** six full-width humps, 4 m long and 6 cm high, 7 m apart. At 30 km/h they come at about 1.2 Hz, close
  to the body's own bounce, so it pitches and heaves more with each one.
- **One side, then the other:** eight 1 m long, 6 cm humps under one wheel track at a time, left then right every
  6 m, in both lanes. The body rolls, the anti-roll bar twists and the rear beam winds up.
- **Washboard:** fifty-one 35 cm, 2 cm ripples every 0.8 m: the dampers work fast while the body stays calm.

Every hump is a circular arc added to the road's own surface, the town's speed-bump shape (kind `speed_bump`, so
the game's road model already feels it); its mesh is drawn on the road like the town's.
"""

import importlib
import math

import numpy as np

from . import town_kit

importlib.reload(town_kit)
from .town_kit import Buf, frame_at, surface_z, up_facing  # noqa: E402

NAME = "suspension"
ZONE = 11
ROAD = "town_link"
TRACK = 1.44  # the car's track: a wheel runs this far apart from the other on its axle

ROLLERS = {"start": 60.0, "count": 6, "pitch": 7.0, "length": 4.0, "height": 0.06}
SIDES = {"start": 118.0, "count": 8, "pitch": 6.0, "length": 1.0, "height": 0.06, "width": 1.0}
RIPPLES = {"start": 180.0, "count": 51, "pitch": 0.8, "length": 0.35, "height": 0.02}
END = 230.0  # the last ripple is before this


def _radius(length, height):
    return (length ** 2 / 4 + height ** 2) / (2 * height)


def hump(d, length, height):
    """Height over the road at distance d along travel from a hump's crest line."""
    d = np.abs(np.asarray(d, float))
    R = _radius(length, height)
    return np.where(d <= length / 2, np.sqrt(np.maximum(R * R - d * d, 0)) - (R - height), 0.0)


def _feature(r, s, offset, width, length, height, section):
    xy, _, t, left, _ = frame_at(r, s)
    c = xy[0] + left[0] * offset
    return {"kind": "speed_bump", "zone": ZONE, "road": ROAD, "s": round(s, 3), "section": section,
            "centre": np.round([*c, float(surface_z(r, s, offset)[0])], 3).tolist(),
            "offset": round(offset, 3), "axis": np.round(t[0], 4).tolist(),
            "heading": round(math.atan2(t[0][1], t[0][0]), 4), "length": length, "width": math.floor(width * 1000) / 1000,
            "height": height, "profile": "circular_arc", "radius": round(_radius(length, height), 4),
            "formula": "dz(d) = sqrt(radius^2 - d^2) - (radius - height) for |d| <= length/2 and the lateral "
                       "distance from centre <= width/2, d the distance along axis from the crest line; added to "
                       "the road surface"}


def plan(ctx):
    r = ctx.by_name[ROAD]
    # The road's width changes a little along it: each hump is sized from the narrowest width under it.
    half = lambda s, L: float(frame_at(r, np.linspace(s - L / 2, s + L / 2, 9))[4].min())
    out = []
    for i in range(ROLLERS["count"]):
        s = ROLLERS["start"] + i * ROLLERS["pitch"]
        out.append(_feature(r, s, 0.0, 2 * half(s, ROLLERS["length"]), ROLLERS["length"], ROLLERS["height"], "rollers"))
    # Each lane's inner wheel track, then its outer one: a car in either lane meets one side, then the other.
    for i in range(SIDES["count"]):
        s = SIDES["start"] + i * SIDES["pitch"]
        lane = half(s, SIDES["length"]) / 2
        o = lane - TRACK / 2 if i % 2 == 0 else lane + TRACK / 2
        for side in (-1, 1):
            out.append(_feature(r, s, side * o, SIDES["width"], SIDES["length"], SIDES["height"], "one_side"))
    for i in range(RIPPLES["count"]):
        s = RIPPLES["start"] + i * RIPPLES["pitch"]
        out.append(_feature(r, s, 0.0, 2 * half(s, RIPPLES["length"]), RIPPLES["length"], RIPPLES["height"], "washboard"))
    return out


def _materials(ctx):
    from .. import materials
    return {"body": materials.flat("WB_susp_hump", (0.05, 0.05, 0.05), 0.85, surface="asphalt"),
            "yellow": materials.paint("WB_susp_yellow", (0.78, 0.55, 0.04))}


def _mesh(ctx, feats, lib, coll):
    r = ctx.by_name[ROAD]
    buf = Buf()
    for f in feats:
        L, H, w = f["length"], f["height"], f["width"] / 2
        n = 25 if L > 1 else 11
        d = np.linspace(-L / 2, L / 2, n)
        o = f["offset"] + np.linspace(-w, w, max(3, int(round(2 * w / 0.25)) + 1))
        s = f["s"] + d
        xy, _, _, left, _ = frame_at(r, s)
        z = np.stack([surface_z(r, s, oo) for oo in o], axis=1) + hump(d, L, H)[:, None] + 0.001
        verts = np.concatenate([xy[:, None, :] + left[:, None, :] * o[None, :, None], z[..., None]], axis=2)
        # The one-side humps are painted with a yellow chevron edge so they show from the driving seat.
        if f["section"] == "one_side":
            mat = np.zeros((len(d) - 1, len(o) - 1), int)
            mat[[0, -1], :] = 1
            mat[:, [0, -1]] = 1
        else:
            mat = 0
        uvs = np.stack(np.meshgrid(o, s, indexing="xy"), axis=-1)
        cols = len(o)
        buf.grid(verts, mat, uvs, flip=not up_facing(verts.reshape(-1, 3), [0, 1, cols + 1, cols]))
        # The ends across the road: walls from the hump's top down under the road.
        for j in (0, len(o) - 1):
            top = verts[:, j]
            bot = top.copy()
            bot[:, 2] = np.array([surface_z(r, si, o[j])[0] for si in s]) - 0.02
            buf.grid(np.stack([top, bot], axis=1), 0, flip=(j == 0))
    return buf.object("Suspension_Humps", coll, [lib["body"], lib["yellow"]])


def build(ctx):
    coll = ctx.coll(NAME)
    feats = plan(ctx)
    obj = _mesh(ctx, feats, _materials(ctx), coll)
    if obj is not None:
        obj["zone"] = ZONE
    return feats


def checks(ctx, check):
    r = ctx.by_name[ROAD]
    feats = plan(ctx)
    by = {k: [f for f in feats if f["section"] == k] for k in ("rollers", "one_side", "washboard")}
    check(len(by["rollers"]) == 6 and len(by["one_side"]) == 16 and len(by["washboard"]) == 51,
          f"suspension: 6 rollers, 8 one-side humps in each lane, 51 ripples "
          f"({len(by['rollers'])}, {len(by['one_side'])}, {len(by['washboard'])})")
    last = max(f["s"] + f["length"] / 2 for f in feats)
    check(last < END and last < r.length - 30, f"suspension: the course ends at {last:.0f} m, clear of the yard")
    for f in feats:
        half = float(frame_at(r, np.linspace(f["s"] - f["length"] / 2, f["s"] + f["length"] / 2, 9))[4].min())
        if abs(f["offset"]) + f["width"] / 2 > half + 1e-6:
            check(False, f"suspension: hump at s={f['s']} reaches past the carriageway")
            break
    else:
        check(True, "suspension: every hump is on the carriageway")
    s = np.linspace(ROLLERS["start"] - 5, END, 200)
    z = np.interp(s, r.s, r.z)
    grade = np.abs(np.diff(z) / np.diff(s)).max()
    check(grade < 0.03, f"suspension: the course is level enough to drive at a steady speed ({grade * 100:.1f} %)")
    h = hump(np.linspace(-0.5, 0.5, 201), SIDES["length"], SIDES["height"])
    check(abs(h.max() - SIDES["height"]) < 1e-4 and h[0] < 1e-6, "suspension: a one-side hump is a 6 cm circular arc")
