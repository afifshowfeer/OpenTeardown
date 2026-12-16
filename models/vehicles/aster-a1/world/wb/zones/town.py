"""Zone 9, the town block (world step 4f, docs/TEST_DRIVE.md sections 3.2 and 3.4).

Four streets round a block on the levelled "town" flat. What this module adds to the step-3 streets:
- six round-top speed bumps (circular arc, 7.5 cm high, 0.4 m long) and one speed table (3.6 m long, 7 cm high),
  each a physics feature with its profile, so a bump at 10, 30 and 50 km/h shows what the damper does;
- stop lines at every street end, to brake to;
- the pavement corners roads.py leaves open at the junctions: a filleted kerb round each inner corner, the
  outer corner of the L at the south-east, and pavements carried up to the link roads where those leave;
- simple buildings in and round the block (boxes with window bands, flat or pitched roofs), each a solid box;
- street furniture on the pavements: lamp posts, bins, benches, bollards, a bus stop. Nothing on the carriageway.

`plan(ctx)` works everything out with numpy only (so check.py can test it without building); `build(ctx)`
turns the plan into meshes.
"""

import importlib
import math

import numpy as np

from .. import layout, roads, terrain
from . import town_kit

importlib.reload(town_kit)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)
from .town_kit import Buf, frame_at, surface_z, up_facing  # noqa: E402

NAME = "town"
ZONE = 9
STREETS = ("town_north", "town_south", "town_west", "town_east")
NODES = ("town_NW", "town_NE", "town_SW", "town_SE")
DRIVE_RIGHT = True  # which half of the street a stop line crosses (the design does not say; continental)

# docs/TEST_DRIVE.md 3.4: "Speed bump: a circular-arc hump across the road, 7.5 cm high, 0.4 m long (and a 3.6 m
# long, 7 cm speed table in the town)". Placed clear of junctions, manholes (every 30 m from s = 10) and drain
# grates (every 20 m from s = 5), with 25 m or more of run-up between them.
BUMP = {"length": 0.4, "height": 0.075}
TABLE = {"length": 3.6, "height": 0.07, "ramp": 0.9}
BUMPS = [("town_north", 33.0), ("town_north", 87.0), ("town_south", 35.0), ("town_south", 85.0),
         ("town_west", 60.0), ("town_east", 30.0)]
TABLES = [("town_east", 80.0)]

KERB_H, KERB_W, PAVE_W, PAVE_FALL = 0.12, 0.15, 2.4, 0.048  # as roads.street_edges
SKIRT = 0.35
# Kerb and pavement cross-section, out from the kerb line: (offset, height over the carriageway edge). A front
# skirt reaches down to the junction disc, which falls away from the junction's middle.
# The back edge slopes down like a road's verge (roads.APRON, roads.VERGE_FALL), then the skirt.
_BACK = KERB_H + PAVE_FALL - roads.VERGE_FALL * roads.APRON
PROFILE = [(0.0, -0.25), (0.0, 0.0), (0.02, KERB_H), (KERB_W, KERB_H), (KERB_W + PAVE_W, KERB_H + PAVE_FALL),
           (KERB_W + PAVE_W + roads.APRON, _BACK), (KERB_W + PAVE_W + roads.APRON, _BACK - SKIRT)]
SETBACK = 0.3  # buildings stand this far behind the pavement
STOREY = 3.1


def _bump_radius(length, height):
    """Radius of the circular arc through a hump's crest and both feet."""
    return (length ** 2 / 4 + height ** 2) / (2 * height)


def hump(d, kind):
    """Height above the road surface at distance d (along travel) from a bump's or table's centre line."""
    d = np.abs(np.asarray(d, float))
    if kind == "speed_bump":
        L, H = BUMP["length"], BUMP["height"]
        R = _bump_radius(L, H)
        return np.where(d <= L / 2, np.sqrt(np.maximum(R * R - d * d, 0)) - (R - H), 0.0)
    L, H, ramp = TABLE["length"], TABLE["height"], TABLE["ramp"]
    top = L / 2 - ramp
    return np.where(d <= top, H, np.where(d <= L / 2, H * (L / 2 - d) / ramp, 0.0))


# ---------------------------------------------------------------- the plan (numpy only)

def _junctions(ctx):
    """For each town junction: the roads arriving, each with its outgoing direction and where roads.py's
    kerbs and pavements stop (the same rule as roads.build: samples within the junction radius get none)."""
    from .. import roads as wroads
    roads_at = {}
    for r in ctx.roads:
        roads_at.setdefault(r.spec["from"], []).append(r)
        roads_at.setdefault(r.spec["to"], []).append(r)
    out = {}
    for name in NODES:
        rs = roads_at[name]
        jx, jy, jz = ctx.nodes[name]
        rad = wroads._junction_radius(name, roads_at)
        arms = []
        for r in rs:
            for at_start in (True, False):
                if r.spec["from" if at_start else "to"] != name:
                    continue
                near = np.zeros(len(r.xy), bool)
                for end in (r.spec["from"], r.spec["to"]):
                    x, y, _ = ctx.nodes[end]
                    erad = wroads._junction_radius(end, roads_at) if len(roads_at[end]) >= 2 and not end.startswith(wroads.PAD_NODES) else 4.0
                    near |= np.hypot(r.xy[:, 0] - x, r.xy[:, 1] - y) < erad
                free = np.nonzero(~near)[0]
                if at_start:
                    d_end = float(r.s[free[0]])
                    vec = r.xy[min(10, len(r.xy) - 1)] - r.xy[0]
                else:
                    d_end = float(r.length - r.s[free[-1]])
                    vec = r.xy[max(-11, -len(r.xy))] - r.xy[-1]
                u = vec / np.linalg.norm(vec)
                arms.append({"road": r, "at_start": at_start, "d_end": d_end, "dir": u,
                             "left": np.array([-u[1], u[0]]), "angle": math.atan2(u[1], u[0]) % (2 * math.pi),
                             "street": r.spec["kind"] == "street"})
        arms.sort(key=lambda a: a["angle"])
        out[name] = {"xy": np.array([jx, jy]), "z": jz, "radius": rad, "arms": arms}
    return out


def _arm_s(arm, d):
    """Road arc length at a distance d from the junction along an arm."""
    return d if arm["at_start"] else arm["road"].length - d


def _kerb_point(arm, d, outgoing_side):
    """Kerb line point (x, y), its carriageway-edge height, and the pavement-side normal, at distance d along an
    arm, on its outgoing-left (+1) or outgoing-right (-1) side."""
    r = arm["road"]
    s = _arm_s(arm, d)
    xy, z, t, left, half = frame_at(r, s)
    road_side = outgoing_side if arm["at_start"] else -outgoing_side
    n = left[0] * road_side
    return xy[0] + n * half[0], float(z[0] - r.kind["camber"] * half[0]), n


def _corner_paths(ctx, junctions):
    """Kerb lines to fill at each junction: (kind, points N x 2, base heights N, pavement normals N x 2, cap)."""
    paths = []
    for name, j in junctions.items():
        arms = j["arms"]
        J = j["xy"]
        for k, A in enumerate(arms):
            B = arms[(k + 1) % len(arms)]
            gap = (B["angle"] - A["angle"]) % (2 * math.pi)
            if A["street"] and B["street"] and gap < math.pi - 1e-3:
                # A fillet tangent to both kerb lines where their pavements stop.
                h = A["road"].width_at()[0] / 2
                d = min(A["d_end"], B["d_end"])
                R = (d - h / math.tan(gap / 2)) * math.tan(gap / 2)
                tA, zA, nA = _kerb_point(A, A["d_end"], +1)
                tB, zB, nB = _kerb_point(B, B["d_end"], -1)
                C = tA + nA * R
                a0 = math.atan2(*(tA - C)[::-1])
                a1 = math.atan2(*(tB - C)[::-1])
                da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
                a = a0 + da * np.linspace(0, 1, 17)
                pts = C + R * np.column_stack([np.cos(a), np.sin(a)])
                z = zA + (zB - zA) * np.linspace(0, 1, len(a))
                normals = (C - pts) / R
                P = J + A["dir"] * (h / math.tan(gap / 2)) + A["left"] * h
                paths.append({"kind": "fillet", "junction": name, "points": pts, "z": z, "normals": normals,
                              "apron": P, "centre": C, "radius": R, "cap": False})
            elif A["street"] and B["street"]:
                # The outside of an L: the kerb runs round the junction's middle.
                h = A["road"].width_at()[0] / 2
                pts, zs, ns = [], [], []
                for d in np.arange(A["d_end"], 0.0, -0.5):
                    p, z, n = _kerb_point(A, d, +1)
                    pts.append(p), zs.append(z), ns.append(n)
                _, zA0, nA = _kerb_point(A, 0.0, +1)
                _, zB0, nB = _kerb_point(B, 0.0, -1)
                a0 = math.atan2(nA[1], nA[0])
                span = gap - math.pi
                for t in np.linspace(0, 1, 13):
                    ang = a0 + span * t
                    n = np.array([math.cos(ang), math.sin(ang)])
                    pts.append(J + n * h), zs.append(zA0 + (zB0 - zA0) * t), ns.append(n)
                for d in np.arange(0.5, B["d_end"] + 1e-6, 0.5):
                    p, z, n = _kerb_point(B, d, -1)
                    pts.append(p), zs.append(z), ns.append(n)
                paths.append({"kind": "outer", "junction": name, "points": np.array(pts), "z": np.array(zs),
                              "normals": np.array(ns), "cap": False})
            else:
                # A street beside a road without pavements: carry the pavement on toward the junction until it
                # would reach that road's shoulder, and end it there.
                for arm, side, other in ((A, +1, B), (B, -1, A)):
                    if not arm["street"] or other["street"]:
                        continue
                    o = other["road"]
                    near = np.hypot(o.xy[:, 0] - J[0], o.xy[:, 1] - J[1]) < 40
                    oxy = o.xy[near]
                    clear = o.width_at()[near] / 2 + o.kind["shoulder"] + 0.4
                    pts, zs, ns = [], [], []
                    for d in np.arange(arm["d_end"], -1e-6, -0.25):
                        p, z, n = _kerb_point(arm, d, side)
                        band = p[None, :] + n[None, :] * np.array([0.0, 1.3, KERB_W + PAVE_W])[:, None]
                        dist = np.linalg.norm(band[:, None, :] - oxy[None, :, :], axis=2)
                        if (dist < clear[None, :]).any():
                            break
                        pts.append(p), zs.append(z), ns.append(n)
                    if len(pts) >= 3:
                        paths.append({"kind": "extension", "junction": name, "points": np.array(pts),
                                      "z": np.array(zs), "normals": np.array(ns), "cap": True})
    return paths


def _stop_lines(junctions):
    lines = []
    for name, j in junctions.items():
        for arm in j["arms"]:
            if not arm["street"]:
                continue
            r = arm["road"]
            d = arm["d_end"] + 1.0
            s = _arm_s(arm, d)
            xy, z, t, left, half = frame_at(r, s)
            # Arriving at the junction you travel against the arm's direction; the right-hand lane is then on
            # the arm's outgoing-left side.
            side = 1.0 if DRIVE_RIGHT else -1.0
            road_side = side if arm["at_start"] else -side
            o0, o1 = road_side * 0.12, road_side * (half[0] - 0.12)
            a = np.array([*(xy[0] + left[0] * o0), float(surface_z(r, s, o0)[0])])
            b = np.array([*(xy[0] + left[0] * o1), float(surface_z(r, s, o1)[0])])
            lines.append({"junction": name, "road": r.name, "s": float(s), "a": a, "b": b, "width": 0.3})
    return lines


def _bumps(ctx):
    out = []
    for kind, items in (("speed_bump", BUMPS), ("speed_table", TABLES)):
        for road_name, s in items:
            r = ctx.by_name[road_name]
            xy, z, t, left, half = frame_at(r, s)
            h = float(half[0])
            spec = BUMP if kind == "speed_bump" else TABLE
            ends = [np.array([*(xy[0] + left[0] * o), float(surface_z(r, s, o)[0])]) for o in (-h, h)]
            f = {"kind": kind, "zone": ZONE, "road": road_name, "s": s,
                 "centre": np.round([*xy[0], z[0]], 3).tolist(), "axis": np.round(t[0], 4).tolist(),
                 "heading": round(math.atan2(t[0][1], t[0][0]), 4), "length": spec["length"],
                 "width": round(2 * h, 3), "height": spec["height"],
                 "crest": [np.round(e, 3).tolist() for e in ends]}
            if kind == "speed_bump":
                f.update({"profile": "circular_arc", "radius": round(_bump_radius(spec["length"], spec["height"]), 4),
                          "formula": "dz(d) = sqrt(radius^2 - d^2) - (radius - height) for |d| <= length/2, d the "
                                     "distance along axis from the crest line; added to the road surface"})
            else:
                f.update({"profile": "table", "ramp": spec["ramp"], "top": spec["length"] - 2 * spec["ramp"],
                          "ramp_shape": "linear",
                          "formula": "dz(d) = height for |d| <= top/2, falling linearly to 0 at |d| = length/2; "
                                     "added to the road surface"})
            out.append(f)
    return out


def _rect_clear(ctx, rect, street_gap, road_gap):
    """True if an axis-aligned rectangle (xmin, ymin, xmax, ymax) keeps its distance from every road edge."""
    x0, y0, x1, y1 = rect
    for r in ctx.roads:
        p = r.xy
        dx = np.maximum.reduce([x0 - p[:, 0], np.zeros(len(p)), p[:, 0] - x1])
        dy = np.maximum.reduce([y0 - p[:, 1], np.zeros(len(p)), p[:, 1] - y1])
        d = np.hypot(dx, dy) - (r.width_at() / 2 + r.kind["shoulder"])
        if d.min() < (street_gap if r.spec["kind"] == "street" else road_gap):
            return False
    return True


def _buildings(ctx):
    """Terraces along the streets, inside the block and round its outside, and a few larger buildings in the
    block's middle. Each: rect, base height, ground height, storeys, height, roof, colour."""
    rng = np.random.default_rng(1909)
    nw, se = ctx.nodes["town_NW"], ctx.nodes["town_SE"]
    X0, X1, Y0, Y1 = nw[0], se[0], se[1], nw[1]
    front = 3.5 + KERB_W + PAVE_W + SETBACK
    flat = next(f for f in layout.FLATS if f["name"] == "town")
    fx, fy = flat["centre"]
    fw, fh = flat["rect"][0] / 2 - 6, flat["rect"][1] / 2 - 6
    # Rows: (axis the row runs along, its fixed coordinate at the front, which way the depth goes, from, to).
    rows = [
        ("x", Y1 - front, -1, X0 + 10.5, X1 - 10.5, (9, 14)), ("x", Y0 + front, +1, X0 + 10.5, X1 - 10.5, (9, 14)),
        ("y", X0 + front, +1, Y0 + 25.0, Y1 - 25.0, (9, 13)), ("y", X1 - front, -1, Y0 + 25.0, Y1 - 25.0, (9, 13)),
        ("x", Y1 + front, +1, X0 + 10.5, X1 - 10.5, (10, 16)), ("x", Y0 - front, -1, X0 + 10.5, X1 - 10.5, (10, 16)),
        ("y", X0 - front, -1, Y0 + 10.5, Y1 - 10.5, (10, 16)), ("y", X1 + front, +1, Y0 + 10.5, Y1 - 10.5, (10, 16)),
    ]
    rects = []
    for axis, fixed, depth_dir, a, b, (dmin, dmax) in rows:
        pos = a
        while pos < b - 5:
            if rects and rng.random() < 0.12:
                pos += rng.uniform(2.5, 4.0)  # an alley
                continue
            w = min(rng.uniform(7.0, 15.0), b - pos)
            if w < 5:
                break
            depth = rng.uniform(dmin, dmax)
            f0, f1 = sorted([fixed, fixed + depth_dir * depth])
            rect = (pos, f0, pos + w, f1) if axis == "x" else (f0, pos, f1, pos + w)
            pos += w
            rects.append(rect)
    for cx, cy, sx, sy, storeys in ((-380, -330, 24, 16, 5), (-404, -352, 10, 8, 1), (-356, -308, 12, 9, 2),
                                    (-352, -352, 9, 14, 2)):
        rects.append((cx - sx / 2, cy - sy / 2, cx + sx / 2, cy + sy / 2, storeys))
    out = []
    g = ctx.ground.grid
    for rect in rects:
        storeys = rect[4] if len(rect) > 4 else int(rng.choice([1, 2, 2, 3, 3, 3, 4]))
        rect = rect[:4]
        x0, y0, x1, y1 = rect
        if abs((x0 + x1) / 2 - fx) > fw or abs((y0 + y1) / 2 - fy) > fh:
            continue
        if not _rect_clear(ctx, rect, SETBACK - 0.1, 4.0):
            continue
        xs, ys = np.meshgrid(np.linspace(x0, x1, 5), np.linspace(y0, y1, 5))
        gz = g.sample(ctx.ground.grid.height, xs.ravel(), ys.ravel())
        ground = float(terrain.flat_height(flat, (x0 + x1) / 2, (y0 + y1) / 2))
        height = storeys * STOREY + 0.6
        pitched = storeys <= 3 and rng.random() < 0.45
        out.append({"rect": rect, "base": float(min(gz.min(), ground) - 0.4), "ground": ground, "storeys": storeys,
                    "height": height, "pitched": bool(pitched), "colour": int(rng.integers(0, 5))})
    return out


def _furniture(ctx, junctions, corner_paths):
    """Lamp posts, bins, benches, bollards and the bus stop: (kind, x, y, z, yaw). All on the pavements."""
    items = []

    def on_pavement(road, s, side, inset):
        """A point `inset` metres out from the kerb line onto the pavement, with the pavement's height there."""
        xy, z, t, left, half = frame_at(road, s)
        o = half[0] + inset
        zc = z[0] - road.kind["camber"] * half[0]
        zp = zc + KERB_H + PAVE_FALL * max(inset - KERB_W, 0) / PAVE_W
        p = xy[0] + left[0] * side * o
        yaw = math.atan2(t[0][1], t[0][0])
        return p, zp, yaw

    bus = ("town_north", -1, 60.0)
    for name in STREETS:
        r = ctx.by_name[name]
        for side, lamps in ((+1, (18.0, 60.0, 102.0)), (-1, (39.0, 81.0))):
            for k, s in enumerate(lamps):
                p, z, yaw = on_pavement(r, s, side, 0.6)
                # yaw: from the post toward the road, the way its arm reaches.
                items.append(("lamp", p[0], p[1], z, yaw - side * math.pi / 2))
                if k % 2 == 0:
                    p, z, yaw = on_pavement(r, s + 1.6, side, KERB_W + PAVE_W - 0.45)
                    items.append(("bin", p[0], p[1], z, yaw))
        for side, s in ((+1, 48.0), (-1, 70.0)):
            if (name, side) == bus[:2] and abs(s - bus[2]) < 6:
                continue
            p, z, yaw = on_pavement(r, s, side, KERB_W + PAVE_W - 0.4)
            # The bench faces the road (yaw), its back to the buildings.
            items.append(("bench", p[0], p[1], z, yaw - side * math.pi / 2))
    r = ctx.by_name[bus[0]]
    p, z, yaw = on_pavement(r, bus[2], bus[1], KERB_W + PAVE_W - 0.75)
    items.append(("shelter", p[0], p[1], z, yaw - bus[1] * math.pi / 2))
    p, z, yaw = on_pavement(r, bus[2] + 3.2, bus[1], 0.45)
    items.append(("bus_sign", p[0], p[1], z, yaw))
    p, z, yaw = on_pavement(r, bus[2] - 2.6, bus[1], KERB_W + PAVE_W - 0.4)
    items.append(("bin", p[0], p[1], z, yaw))
    # Bollards round the corners, 0.45 m in from the kerb, so a car cutting the corner meets them.
    for path in corner_paths:
        pts, nrm, zs = path["points"], path["normals"], path["z"]
        if path["kind"] == "fillet":
            idx = np.linspace(2, len(pts) - 3, 5).round().astype(int)
        elif path["kind"] == "outer":
            idx = np.linspace(len(pts) // 2 - 4, len(pts) // 2 + 4, 3).round().astype(int)
        else:
            idx = np.array([len(pts) - 2])
        for i in idx:
            p = pts[i] + nrm[i] * 0.45
            items.append(("bollard", p[0], p[1], zs[i] + KERB_H + 0.01, 0.0))
    # A lamp at each inner corner, lighting the junction.
    for path in corner_paths:
        if path["kind"] == "fillet":
            i = len(path["points"]) // 2
            p = path["points"][i] + path["normals"][i] * 0.6
            n = -path["normals"][i]
            items.append(("lamp", p[0], p[1], path["z"][i] + KERB_H + 0.01, math.atan2(n[1], n[0])))
    return items


# Solid shapes of the furniture for the physics: (shape, radius or size, height).
SOLID = {"lamp": ("cylinder", 0.09, 6.0), "bollard": ("cylinder", 0.10, 0.9), "bin": ("cylinder", 0.28, 1.0),
         "bus_sign": ("cylinder", 0.04, 2.6), "bench": ("box", (0.6, 1.8), 0.85), "shelter": ("box", (1.5, 3.7), 2.5)}
# Boxes: size is (along yaw, across yaw, height); yaw is the way the thing faces (benches and the shelter face
# the road).


def plan(ctx):
    junctions = _junctions(ctx)
    corners = _corner_paths(ctx, junctions)
    return {"junctions": junctions, "corners": corners, "stop_lines": _stop_lines(junctions),
            "bumps": _bumps(ctx), "buildings": _buildings(ctx), "furniture": _furniture(ctx, junctions, corners)}


def features(p):
    """The physics features of a plan."""
    out = list(p["bumps"])
    for c in p["corners"]:
        out.append({"kind": "kerb", "type": "kerb", "zone": ZONE, "junction": c["junction"], "corner": c["kind"],
                    "height": KERB_H, "width": KERB_W, "chamfer_deg": 80, "pavement_width": PAVE_W,
                    "pavement_fall": PAVE_FALL / PAVE_W,
                    "points": np.round(np.column_stack([c["points"], c["z"]]), 3).tolist(),
                    "pavement_side": np.round(c["normals"], 4).tolist()})
    for l in p["stop_lines"]:
        out.append({"kind": "stop_line", "zone": ZONE, "junction": l["junction"], "road": l["road"],
                    "s": round(l["s"], 2), "a": np.round(l["a"], 3).tolist(), "b": np.round(l["b"], 3).tolist(),
                    "width": l["width"], "note": "paint only (no height): the line to brake to"})
    for b in p["buildings"]:
        x0, y0, x1, y1 = b["rect"]
        top = b["ground"] + b["height"]
        out.append({"kind": "solid", "zone": ZONE, "what": "building", "shape": "box",
                    "centre": [round((x0 + x1) / 2, 3), round((y0 + y1) / 2, 3), round((b["base"] + top) / 2, 3)],
                    "size": [round(x1 - x0, 3), round(y1 - y0, 3), round(top - b["base"], 3)], "yaw": 0.0})
    for kind, x, y, z, yaw in p["furniture"]:
        shape, size, h = SOLID[kind]
        f = {"kind": "solid", "zone": ZONE, "what": kind, "shape": shape}
        if shape == "cylinder":
            f.update({"centre": [round(x, 3), round(y, 3), round(z + h / 2, 3)], "radius": size, "height": h})
        else:
            f.update({"centre": [round(x, 3), round(y, 3), round(z + h / 2, 3)], "size": [size[0], size[1], h],
                      "yaw": round(yaw, 4)})
        out.append(f)
    return out


# ---------------------------------------------------------------- meshes

def _materials(ctx):
    from .. import materials
    m = ctx.mats
    lib = {
        "yellow": materials.paint("WB_town_yellow", (0.78, 0.55, 0.04)),
        "bump_body": materials.flat("WB_town_bump", (0.035, 0.035, 0.035), 0.8, surface="asphalt"),
        "roof": materials.flat("WB_town_roof", (0.16, 0.15, 0.15), 0.8),
        "tile": materials.flat("WB_town_tile", (0.33, 0.12, 0.08), 0.75),
        "metal": materials.flat("WB_town_metal", (0.18, 0.2, 0.21), 0.45, metallic=0.8),
        "lamp_glass": materials.flat("WB_town_lamp", (0.9, 0.88, 0.8), 0.3, emission=(1.0, 0.9, 0.7)),
        "bin": materials.flat("WB_town_bin", (0.06, 0.18, 0.1), 0.6),
        "wood": materials.flat("WB_town_wood", (0.35, 0.2, 0.1), 0.7),
        "glass": materials.flat("WB_town_glass", (0.12, 0.16, 0.18), 0.05),
        "sign": materials.flat("WB_town_sign", (0.05, 0.2, 0.55), 0.4),
        "bollard": materials.flat("WB_town_bollard", (0.08, 0.08, 0.08), 0.5),
    }
    walls = [(0.55, 0.27, 0.18), (0.72, 0.66, 0.55), (0.55, 0.55, 0.53), (0.72, 0.55, 0.32), (0.62, 0.62, 0.68)]
    lib["facades"] = [_facade(f"WB_town_facade_{i}", c) for i, c in enumerate(walls)]
    for k in ("asphalt", "pavement", "kerb_stone", "line_white"):
        lib[k] = m[k]
    return lib


def _facade(name, colour):
    """A wall with window bands: UV u along the wall, v height above the ground (metres). Glass where
    v mod storey falls in the window band and u mod bay in the window, so every floor gets a row of windows."""
    from .. import materials
    mat = materials.flat(name, colour, 0.85)
    mat["wb_wall"] = [float(c) for c in colour]  # the wall colour for the bake (its node reader sees a mix chain)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    uv = nt.nodes.new("ShaderNodeUVMap")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs[0], sep.inputs[0])

    def math_node(op, a, b=None):
        node = nt.nodes.new("ShaderNodeMath")
        node.operation = op
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                node.inputs[i].default_value = v
            else:
                nt.links.new(v, node.inputs[i])
        return node.outputs[0]

    def band(value, period, lo, hi):
        f = math_node("FRACT", math_node("DIVIDE", value, period))
        return math_node("MULTIPLY", math_node("GREATER_THAN", f, lo), math_node("LESS_THAN", f, hi))

    v, u = sep.outputs[1], sep.outputs[0]
    up = math_node("GREATER_THAN", v, 0.5)

    def rect(lo_v, hi_v, lo_u, hi_u):
        return math_node("MULTIPLY", math_node("MULTIPLY", band(v, STOREY, lo_v, hi_v), band(u, 2.6, lo_u, hi_u)), up)

    def layer(under, fac, rgb):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        nt.links.new(fac, mix.inputs[0])
        if isinstance(under, tuple):
            mix.inputs[6].default_value = (*under, 1.0)
        else:
            nt.links.new(under, mix.inputs[6])
        mix.inputs[7].default_value = (*rgb, 1.0)
        return mix.outputs[2]

    # FACADE (shared with bake_objects.facade_texture): a grey sill under each window, a light frame round it,
    # dark glass inside; the wall darkens a little under each storey's sill line (dirt streaks).
    w, d = FACADE, _facade_colours(colour)
    col = layer(tuple(colour), rect(*w["streak"]), d["streak"])
    col = layer(col, rect(*w["sill"]), d["sill"])
    col = layer(col, rect(*w["frame"]), d["frame"])
    glass = rect(*w["glass"])
    col = layer(col, glass, d["glass"])
    nt.links.new(col, bsdf.inputs["Base Color"])
    nt.links.new(math_node("SUBTRACT", 0.88, math_node("MULTIPLY", glass, 0.8)), bsdf.inputs["Roughness"])
    return mat


# Facade rectangles as (v from, v to as fractions of a storey, u from, u to as fractions of a 2.6 m bay), drawn in
# this order; bake_objects.facade_texture draws the same into the game's texture.
FACADE = {"streak": (0.08, 0.27, 0.2, 0.8), "sill": (0.255, 0.285, 0.15, 0.85), "frame": (0.285, 0.775, 0.165, 0.835),
          "glass": (0.3, 0.76, 0.18, 0.82)}


def _facade_colours(wall):
    """The facade's colours (linear) for a wall colour."""
    wall = tuple(float(c) for c in wall)
    return {"streak": tuple(c * 0.86 for c in wall), "sill": (0.42, 0.41, 0.39), "frame": (0.62, 0.61, 0.58),
            "glass": (0.025, 0.035, 0.045)}


def _mesh_bumps(ctx, p, lib, coll):
    buf = Buf()
    for f in p["bumps"]:
        r = ctx.by_name[f["road"]]
        L = f["length"]
        d = np.linspace(-L / 2, L / 2, 17) if f["kind"] == "speed_bump" else np.array(
            [-L / 2, -L / 2 + TABLE["ramp"] / 2, -L / 2 + TABLE["ramp"], 0.0, L / 2 - TABLE["ramp"],
             L / 2 - TABLE["ramp"] / 2, L / 2])
        h = f["width"] / 2
        o = np.linspace(-h, h, 15)
        s = f["s"] + d
        xy, _, _, left, _ = frame_at(r, s)
        z = np.stack([surface_z(r, s, oo) for oo in o], axis=1) + hump(d, f["kind"])[:, None] + 0.001
        verts = np.concatenate([xy[:, None, :] + left[:, None, :] * o[None, :, None], z[..., None]], axis=2)
        # Yellow and black stripes across, 0.5 m wide; on the table only its ramps are striped.
        col = np.arange(len(o) - 1) % 2
        mat = np.tile(col, (len(d) - 1, 1))
        if f["kind"] == "speed_table":
            ramp_rows = np.array([abs(d[i] + d[i + 1]) / 2 > L / 2 - TABLE["ramp"] for i in range(len(d) - 1)])
            mat = np.where(ramp_rows[:, None], mat, 0)
        uvs = np.stack(np.meshgrid(o, s, indexing="xy"), axis=-1)
        cols = len(o)
        buf.grid(verts, mat, uvs, flip=not up_facing(verts.reshape(-1, 3), [0, 1, cols + 1, cols]))
        # The ends: walls from the hump's top down to the road, under the kerb's chamfer.
        for j in (0, len(o) - 1):
            top = verts[:, j]
            bot = top.copy()
            bot[:, 2] = np.array([surface_z(r, si, o[j])[0] for si in s]) - 0.02
            wall = np.stack([top, bot], axis=1)
            buf.grid(wall, 0, flip=(j == 0))
    return buf.object("Town_SpeedBumps", coll, [lib["bump_body"], lib["yellow"]])


def _mesh_lines(ctx, p, lib, coll):
    buf = Buf()
    for l in p["stop_lines"]:
        r = ctx.by_name[l["road"]]
        a, b = l["a"], l["b"]
        _, _, t, left, _ = frame_at(r, l["s"])
        along = np.array([*t[0], 0.0]) * l["width"] / 2
        v = np.array([a - along, b - along, b + along, a + along]) + [0, 0, 0.004]
        poly = [0, 1, 2, 3] if up_facing(v, [0, 1, 2, 3]) else [3, 2, 1, 0]
        buf.add(v, [poly])
    return buf.object("Town_StopLines", coll, [lib["line_white"]])


def _mesh_corners(ctx, p, lib, coll):
    buf = Buf()
    apron = Buf()
    for c in p["corners"]:
        pts, nrm, zs = c["points"], c["normals"], c["z"]
        offs = np.array([q[0] for q in PROFILE])
        dz = np.array([q[1] for q in PROFILE])
        xy = pts[:, None, :] + nrm[:, None, :] * offs[None, :, None]
        z = zs[:, None] + dz[None, :]
        verts = np.concatenate([xy, z[..., None]], axis=2)
        cols = len(PROFILE)
        mat = np.tile((np.arange(cols - 1) == 3).astype(int), (len(pts) - 1, 1))
        along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        uvs = np.concatenate([xy[..., :1] * 0 + offs[None, :, None], np.repeat(along[:, None, None], cols, 1)], axis=2)
        base = buf.grid(verts, mat, uvs)
        nq = (len(pts) - 1) * (cols - 1)
        # Make the pavement face up (the path may run either way round).
        q = [i - base for i in buf.f[-nq + 3]]
        if not up_facing(verts.reshape(-1, 3), q):
            for i in range(len(buf.f) - nq, len(buf.f)):
                buf.f[i] = buf.f[i][::-1]
                buf.uv[i] = buf.uv[i][::-1]
        if c["cap"]:
            end = verts[-1]
            buf.add(end, [list(range(cols))], 0)
        if c["kind"] == "fillet":
            P = np.array([*c["apron"], zs.mean() + 0.002])
            ring = np.column_stack([pts, zs + 0.002])
            v = np.vstack([P, ring])
            polys = []
            for k in range(len(pts) - 1):
                tri = [0, k + 1, k + 2]
                polys.append(tri if up_facing(v, tri) else tri[::-1])
            apron.add(v, polys)
    objs = [buf.object("Town_PavementCorners", coll, [lib["kerb_stone"], lib["pavement"]]),
            apron.object("Town_CornerAprons", coll, [lib["asphalt"]])]
    return objs


def _mesh_buildings(p, lib, coll):
    walls = Buf()
    for b in p["buildings"]:
        x0, y0, x1, y1 = b["rect"]
        c = ((x0 + x1) / 2, (y0 + y1) / 2, b["base"])
        top = b["ground"] + b["height"]
        f = 1 + b["colour"]  # material slots: 0 roof, 1.. facades, 6 tiles
        walls.box(c, (x1 - x0, y1 - y0, top - b["base"]), 0.0, [0, 0, f, f, f, f], ground=b["ground"])
        if b["pitched"]:
            sx, sy = x1 - x0, y1 - y0
            along_x = sx >= sy
            rise = 0.38 * min(sx, sy)
            e = 0.3  # eaves overhang
            X0, X1, Y0, Y1 = x0 - e, x1 + e, y0 - e, y1 + e
            if along_x:
                v = np.array([[X0, Y0, top], [X1, Y0, top], [X1, Y1, top], [X0, Y1, top],
                              [X0, (Y0 + Y1) / 2, top + rise], [X1, (Y0 + Y1) / 2, top + rise]])
                slopes = [[0, 1, 5, 4], [2, 3, 4, 5]]
                gables = [[3, 0, 4], [1, 2, 5]]
            else:
                v = np.array([[X0, Y0, top], [X1, Y0, top], [X1, Y1, top], [X0, Y1, top],
                              [(X0 + X1) / 2, Y0, top + rise], [(X0 + X1) / 2, Y1, top + rise]])
                slopes = [[1, 2, 5, 4], [3, 0, 4, 5]]
                gables = [[0, 1, 4], [2, 3, 5]]
            polys = [q if up_facing(v, q) else q[::-1] for q in slopes]
            walls.add(v, polys + [[0, 3, 2, 1]], 6)
            walls.add(v, gables, f, [[(0.0, v[i, 2] - b["ground"]) for i in g] for g in gables])
        else:
            # A coping round the flat roof.
            walls.box((c[0], c[1], top), (x1 - x0 + 0.3, y1 - y0 + 0.3, 0.35), 0.0, 0)
    return walls.object("Town_Buildings", coll, [lib["roof"], *lib["facades"], lib["tile"]])


def _mesh_furniture(p, lib, coll):
    metal, lamp, bins, wood, glass, sign, bollard = (Buf() for _ in range(7))
    for kind, x, y, z, yaw in p["furniture"]:
        ca, sa = math.cos(yaw), math.sin(yaw)
        fwd = np.array([ca, sa])
        side = np.array([-sa, ca])
        if kind == "lamp":
            metal.cylinder((x, y, z - 0.2), 0.11, 0.9, 10)
            metal.cylinder((x, y, z), 0.075, 6.0, 10)
            # The arm reaches over the carriageway: `yaw` points from the pavement toward the road.
            tip = np.array([x, y]) + fwd * 1.5
            metal.segment((x, y, z + 5.8), (tip[0], tip[1], z + 6.05), 0.04)
            lamp.box((tip[0], tip[1], z + 5.92), (0.55, 0.22, 0.13), yaw)
        elif kind == "bin":
            bins.cylinder((x, y, z), 0.26, 0.95, 12)
            metal.cylinder((x, y, z + 0.95), 0.28, 0.05, 12)
        elif kind == "bench":
            # yaw: the way the sitter faces (toward the road).
            c = np.array([x, y])
            for k in (-0.75, 0.75):
                leg = c + side * k
                metal.box((leg[0], leg[1], z), (0.5, 0.08, 0.42), yaw)
            wood.box((c[0], c[1], z + 0.42), (0.45, 1.8, 0.05), yaw)
            back = c - fwd * 0.22
            wood.box((back[0], back[1], z + 0.5), (0.05, 1.8, 0.35), yaw)
        elif kind == "bollard":
            bollard.cylinder((x, y, z), 0.1, 0.9, 10)
            metal.cylinder((x, y, z + 0.75), 0.105, 0.06, 10)
        elif kind == "shelter":
            c = np.array([x, y])
            for a in (-1.7, 1.7):
                for b in (-0.6, 0.6):
                    post = c + side * a + fwd * b
                    metal.cylinder((post[0], post[1], z), 0.04, 2.4, 8)
            metal.box((c[0], c[1], z + 2.4), (1.5, 3.7, 0.1), yaw)
            back = c - fwd * 0.6
            glass.box((back[0], back[1], z + 0.15), (0.03, 3.4, 2.1), yaw)
            for a in (-1.7, 1.7):
                pane = c + side * a
                glass.box((pane[0], pane[1], z + 0.15), (1.1, 0.03, 2.1), yaw)
            seat = c - fwd * 0.35
            wood.box((seat[0], seat[1], z + 0.45), (0.3, 2.0, 0.05), yaw)
        elif kind == "bus_sign":
            metal.cylinder((x, y, z), 0.04, 2.6, 8)
            sign.box((x, y, z + 2.1), (0.04, 0.45, 0.45), yaw)
    out = []
    for buf, name, mat in ((metal, "Town_Metal", "metal"), (lamp, "Town_LampHeads", "lamp_glass"),
                           (bins, "Town_Bins", "bin"), (wood, "Town_Wood", "wood"), (glass, "Town_Glass", "glass"),
                           (sign, "Town_Signs", "sign"), (bollard, "Town_Bollards", "bollard")):
        out.append(buf.object(name, coll, [lib[mat]]))
    return out


def build(ctx):
    coll = ctx.coll(NAME)
    p = plan(ctx)
    lib = _materials(ctx)
    _mesh_bumps(ctx, p, lib, coll)
    _mesh_lines(ctx, p, lib, coll)
    _mesh_corners(ctx, p, lib, coll)
    _mesh_buildings(p, lib, coll)
    _mesh_furniture(p, lib, coll)
    feats = features(p)
    for obj in coll.objects:
        obj["zone"] = ZONE
    return feats + ck.build(ctx, challenge(ctx, p))


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

CHALLENGE_LINE = ("town_west", 20.0)  # start and finish: a lap of the block from the pothole lane's arrival
CHALLENGE_BOARD = 14.0  # metres before the pothole lane's end, on its right
ENTRY = "pothole_lane"


def challenge(ctx, p=None):
    """All six speed bumps under 20 km/h and stopped on every junction line: a lap of the block, started and
    finished on one painted line just inside the town (no gantry: its posts would stand on the pavements, which
    the buildings back onto). The board stands on the pothole lane, the town's way in. The stop lines are all
    eight; the game counts those met on the way round (a line applies to traffic arriving on its half)."""
    p = p or plan(ctx)
    road, s = CHALLENGE_LINE
    gates = [ck.gate(ctx, road, s, "start_finish", gantry=False)]
    nw, se = ctx.nodes["town_NW"], ctx.nodes["town_SE"]
    m = max(ctx.by_name[n].kind["width"] / 2 + ctx.by_name[n].kind["shoulder"] for n in STREETS) + 0.5
    area = [[nw[0] - m, se[1] - m], [se[0] + m, se[1] - m], [se[0] + m, nw[1] + m], [nw[0] - m, nw[1] + m]]
    stops = [{"junction": l["junction"], "road": l["road"], "s": round(l["s"], 2)} for l in p["stop_lines"]]
    entry = ctx.by_name[ENTRY]
    return ck.plan(ZONE, NAME, "Town", "town",
                   {"max_bump_kmh": 20, "stop_kmh": 1, "bumps": len(BUMPS), "stop_lines": stops,
                    "lap": "round the block, back to the start line"},
                   None, gates, ck.board(ctx, ENTRY, entry.length - CHALLENGE_BOARD), area)


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    p = plan(ctx)
    ck.checks(ctx, check, challenge(ctx, p))
    feats = features(p)
    bumps = [f for f in feats if f["kind"] == "speed_bump"]
    tables = [f for f in feats if f["kind"] == "speed_table"]
    check(len(bumps) == 6, f"town: six speed bumps ({len(bumps)})")
    check(all(abs(f["height"] - 0.075) < 1e-9 and abs(f["length"] - 0.4) < 1e-9 for f in bumps),
          "town: speed bumps 7.5 cm high, 0.4 m long")
    d = np.linspace(-0.2, 0.2, 401)
    hb = hump(d, "speed_bump")
    check(abs(hb.max() - 0.075) < 1e-4 and abs(hb[0]) < 1e-6 and abs(hb[-1]) < 1e-6,
          f"town: bump profile is a circular arc from 0 to 7.5 cm and back ({hb.max() * 100:.2f} cm)")
    check(len(tables) == 1 and abs(tables[0]["length"] - 3.6) < 1e-9 and abs(tables[0]["height"] - 0.07) < 1e-9
          and abs(hump(0.0, "speed_table") - 0.07) < 1e-9 and hump(1.8, "speed_table") < 1e-9,
          "town: one speed table, 3.6 m long, 7 cm high")
    for f in bumps + tables:
        r = ctx.by_name[f["road"]]
        check(f["width"] >= r.kind["width"] - 1e-6, f"town: {f['kind']} at {f['road']} s={f['s']:.0f} spans the carriageway")
        check(f["length"] / 2 + 15 <= f["s"] <= r.length - 15 - f["length"] / 2,
              f"town: {f['kind']} at {f['road']} s={f['s']:.0f} is 15 m or more from the junctions")
    for name in STREETS:
        ss = sorted(f["s"] for f in bumps + tables if f["road"] == name)
        check(all(b - a >= 25 for a, b in zip(ss, ss[1:])), f"town: {name} has 25 m of run-up between bumps")
    lines = [f for f in feats if f["kind"] == "stop_line"]
    check(len(lines) == 8, f"town: a stop line at every street end ({len(lines)})")
    fillets = [c for c in p["corners"] if c["kind"] == "fillet"]
    check(len(fillets) == 4 and sorted(c["junction"] for c in fillets) == sorted(NODES),
          f"town: a kerbed pavement corner inside each of the four junctions ({len(fillets)})")
    # Each corner meets the street pavements where roads.py stops them: its ends on those kerb lines.
    worst = 0.0
    for c in p["corners"]:
        for end in (c["points"][0], c["points"][-1]) if c["kind"] != "extension" else (c["points"][0],):
            best = np.inf
            for name in STREETS:
                r = ctx.by_name[name]
                _, off = town_kit.nearest_s(r, [end[0]], [end[1]])
                best = min(best, abs(abs(off[0]) - r.width_at()[0] / 2))
            worst = max(worst, best)
    check(worst < 0.02, f"town: corner kerbs continue the street kerbs ({100 * worst:.1f} cm off)")
    b = p["buildings"]
    check(len(b) >= 40, f"town: buildings fill the block and its edges ({len(b)})")
    check(len({x["storeys"] for x in b}) >= 4, "town: buildings of varied heights")
    check(all(_rect_clear(ctx, x["rect"], 0.2, 3.5) for x in b), "town: buildings stand clear of the pavements and roads")
    rects = [x["rect"] for x in b]
    overlap = sum(1 for i, a in enumerate(rects) for c in rects[i + 1:]
                  if min(a[2], c[2]) - max(a[0], c[0]) > 0.01 and min(a[3], c[3]) - max(a[1], c[1]) > 0.01)
    check(overlap == 0, f"town: no two buildings overlap ({overlap})")
    # Furniture: on a pavement, never on a carriageway.
    bad = 0
    for kind, x, y, z, yaw in p["furniture"]:
        reach = SOLID[kind][1] if SOLID[kind][0] == "cylinder" else SOLID[kind][1][0] / 2  # boxes face the road
        for r in ctx.roads:
            if np.hypot(r.xy[:, 0] - x, r.xy[:, 1] - y).min() > 30:
                continue
            _, off = town_kit.nearest_s(r, [x], [y])
            s, _ = town_kit.nearest_s(r, [x], [y])
            if 0 <= s[0] <= r.length and abs(off[0]) - reach < r.width_at()[0] / 2 + 0.3:
                bad += 1
    check(bad == 0, f"town: street furniture kept off the carriageway ({bad} on it)")
