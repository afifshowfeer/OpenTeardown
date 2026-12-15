"""Challenge gates and boards, shared by every zone (world step 8g; docs/TEST_DRIVE.md section 2 point 5, 6.4).

Each zone has one challenge: a start gate, a finish (which may be the same line), and an information board at
the zone's entrance. Driving through the start gate begins it. What this kit makes:
- a timing gantry: two round posts outside the shoulders and a beam over the road carrying a black and white
  chequer strip, with a green band on a start gantry and a red one on a finish gantry (no text: the game says
  what the gate is);
- a white line 0.3 m wide painted across the carriageway under a gate, laid on the surface as drawn (so it
  follows camber, ruts and crowns);
- an information board: a dark grey frame on two posts, its 2.0 x 1.2 m face 1.2 m off the ground, standing on
  the right of the approach (traffic keeps right) and turned a little toward the road. Its pale face is drawn
  FACE_BACK behind the face plane: the game draws the challenge's text on a quad at the face plane.

A zone describes its challenge as a plan (`gate`, `line_gate`, `board`, `board_at`, `plan`: pure numpy, so
check.py can test it), then calls `build(ctx, plan)` in its build() and `checks(ctx, check, plan)` in its
checks(). Each kind (gantries, lines, boards) is one joined mesh per zone, in the zone's own
WB_Zone_Challenge_<name> collection. The posts are solid features (cylinders); the board panel is a box.
"""

import math

import numpy as np

from .. import layout
from . import mountain_kit as mk

UP = np.array([0.0, 0.0, 1.0])

# Gantry.
GANTRY_CLEAR = 0.8  # the posts' near surface this far beyond the shoulder's edge
POST_R = 0.1  # round steel posts, 200 mm
CLEARANCE = 5.0  # the beam's underside above the highest point of the road under it
BEAM = (0.3, 0.8)  # depth along the road, height
BAND = 0.2  # the coloured band along the beam's top
SQUARE = 0.25  # chequer squares, two rows under the band
FOOT = (0.5, 0.1)  # concrete footing: side, height above the ground
EMBED = 0.3  # posts are drawn this far into the ground, so none stands on air where the ground slopes

# Board.
BOARD_W, BOARD_H, BOARD_LIFT = 2.0, 1.2, 1.2  # face size; its bottom edge this far above the ground
FRAME = 0.06  # frame round the face
FRAME_FRONT = 0.015  # the frame's lip stands this far in front of the face plane
FACE_BACK = 0.02  # the pale face is drawn this far behind the face plane
BACK = (0.025, 0.075)  # the dark back panel: from this far to this far behind the face plane
BOARD_POST_R = 0.05
BOARD_POST_DX = 0.8  # posts this far either side of the board's middle
BOARD_POST_BEHIND = 0.13  # post centres behind the face plane
BOARD_CLEAR = 0.8  # the board's nearest edge this far beyond the shoulder's edge
BOARD_TURN = math.radians(10.0)  # turned this far toward the road from square-on

LINE_W = 0.3
PAINT_LIFT = 0.005
TREE_CLEAR = 2.0  # nothing of ours within this of a scatter tree's trunk
SIGHT_RADIUS = 80.0  # a board is never on the inside of a bend tighter than this...
SIGHT_REACH = 10.0  # ...within this of it, along the road

KMH = 1 / 3.6


# ---------------------------------------------------------------- the plan (pure numpy)

def _r3(p):
    return [round(float(v), 3) for v in p]


def ground_z(ctx, x, y):
    """The ground a post stands on: the height grid, or the concrete or asphalt of a pad (the grid lies 0.25 m
    under those)."""
    g = ctx.ground.grid
    z = float(g.sample(g.height, x, y))
    from . import yard
    ax0, ax1, ay0, ay1 = yard.APRON
    if (yard.X0 <= x <= yard.X1 and yard.Y0 <= y <= yard.Y1) or (ax0 <= x <= ax1 and ay0 <= y <= ay1):
        return max(z, float(yard.surface_z(x, y)) + yard.SLAB)
    for p in layout.PADS:
        cx, cy = p["centre"]
        if "circle" in p and math.hypot(x - cx, y - cy) <= p["circle"]:
            z = max(z, p["z"] + 0.002)
    return z


def gate(ctx, road_name, s, role, gantry=True, paint=True, travel=1, name=None):
    """A gate across a road at arc length `s`: its line spans the carriageway and both shoulders, square to the
    road. `travel` is the way the challenge drives along the road (+1 with its points, -1 against)."""
    road = ctx.by_name[road_name]
    p, zc, t, left = mk.at(road, s)
    half = mk.half_width(road, s)
    edge = half + road.kind["shoulder"]
    a = np.array([*(p + left * edge), mk.surface_z(road, s, edge)])
    b = np.array([*(p - left * edge), mk.surface_z(road, s, -edge)])
    g = {"role": role, "road": road_name, "s": float(s), "a": a, "b": b, "p": p, "zc": zc, "t": t, "left": left,
         "half": half, "edge": edge, "travel": travel, "paint": paint, "name": name or f"{road_name}_{role}",
         "gantry": None, "surface": road.surface}
    if gantry:
        o = edge + GANTRY_CLEAR + POST_R
        posts = []
        for side in (1, -1):
            xy = p + left * side * o
            posts.append({"xy": xy, "ground": ground_z(ctx, *xy), "r": POST_R})
        crown = max(mk.surface_z(road, s, v) for v in np.linspace(-edge, edge, 13))
        bottom = crown + CLEARANCE
        g["gantry"] = {"offset": o, "posts": posts, "beam_bottom": bottom, "top": bottom + BEAM[1],
                       "colour": "green" if role != "finish" else "red"}
    return g


def line_gate(a, b, role, paint_half=None, surface="concrete", name=None):
    """A gate given by its two ends (off any road: the ramp, the skid pad's circle). `paint_half`: paint this
    far either side of the middle (None: no paint, the line is already there)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = (b - a)[:2]
    d /= np.linalg.norm(d)
    left = -d  # from the middle toward a
    t = np.array([left[1], -left[0]])
    p = (a[:2] + b[:2]) / 2
    return {"role": role, "road": None, "s": None, "a": a, "b": b, "p": p, "zc": float((a[2] + b[2]) / 2), "t": t,
            "left": left, "half": paint_half or 0.0, "edge": float(np.linalg.norm((b - a)[:2]) / 2), "travel": 1,
            "paint": paint_half is not None, "name": name or role, "gantry": None, "surface": surface}


def board_at(ctx, centre_xy, normal, road=None, s=None, travel=1):
    """A board standing at `centre_xy`, its face looking along `normal` (2D)."""
    n = np.asarray(normal, float)
    n = n / np.linalg.norm(n)
    r = np.array([-n[1], n[0]])  # (-n) x up: the right of a reader facing the board (as mountain_kit.Face)
    c = np.asarray(centre_xy, float)
    posts = []
    for dx in (-BOARD_POST_DX, BOARD_POST_DX):
        xy = c + r * dx - n * BOARD_POST_BEHIND
        posts.append({"xy": xy, "ground": ground_z(ctx, *xy), "r": BOARD_POST_R})
    base = max(p["ground"] for p in posts)
    bottom = base + BOARD_LIFT
    return {"centre": np.array([c[0], c[1], bottom + BOARD_H / 2]), "normal": n, "right": r, "posts": posts,
            "bottom": bottom, "base": base, "road": road, "s": s, "travel": travel}


def board(ctx, road_name, s, travel=1, extra=0.0):
    """A board on the right of the approach (traffic keeps right) at arc length `s`, facing the traffic coming
    along the road in the `travel` direction, turned BOARD_TURN toward the road; its nearest edge BOARD_CLEAR
    (plus `extra`) beyond the shoulder."""
    road = ctx.by_name[road_name]
    p, zc, t, left = mk.at(road, s)
    T, L = t * travel, left * travel
    n = -T * math.cos(BOARD_TURN) + L * math.sin(BOARD_TURN)
    r = np.array([-n[1], n[0]])
    reach = abs(float(np.dot(r, L))) * (BOARD_W / 2 + FRAME) + abs(float(np.dot(n, L))) * BACK[1]
    o = mk.half_width(road, s) + road.kind["shoulder"] + BOARD_CLEAR + extra + reach
    return board_at(ctx, p - L * o, n, road_name, s, travel)


def plan(zone, name, title, rule, params, road, gates, board, area=None):
    return {"zone": zone, "name": name, "title": title, "rule": rule, "params": params, "road": road,
            "gates": gates, "board": board, "area": area}


def circle(c, r, n=48):
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    return [[round(float(c[0] + r * math.cos(t)), 3), round(float(c[1] + r * math.sin(t)), 3)] for t in a]


def _gate_dict(g):
    out = {"a": _r3(g["a"]), "b": _r3(g["b"])}
    if g["road"]:
        out["road"] = g["road"]
        out["s"] = round(g["s"], 2)
    out["name"] = g["name"]
    return out


def feature(p):
    """The zone's challenge, as the game reads it."""
    starts = [g for g in p["gates"] if g["role"] in ("start", "start_finish")]
    finishes = [g for g in p["gates"] if g["role"] in ("finish", "start_finish")]
    b = p["board"]
    return {"kind": "challenge", "zone": p["zone"], "name": p["name"], "title": p["title"], "rule": p["rule"],
            "params": p["params"], "road": p["road"], "start": _gate_dict(starts[0]),
            "finish": _gate_dict(finishes[0]), "area": p["area"],
            "board": {"centre": _r3(b["centre"]), "normal": [round(float(v), 4) for v in b["normal"]],
                      "width": BOARD_W, "height": BOARD_H,
                      "note": "the face plane's centre and outward normal (2D); the drawn face lies "
                              f"{FACE_BACK} m behind it: draw the text on a quad at the face plane"}}


def posts(p):
    """Every post of the plan: (what, xy, ground, radius, top)."""
    out = []
    for g in p["gates"]:
        G = g["gantry"]
        if G:
            for q in G["posts"]:
                out.append(("challenge_gantry_post", q["xy"], q["ground"], q["r"], G["top"]))
    b = p["board"]
    for q in b["posts"]:
        out.append(("challenge_board_post", q["xy"], q["ground"], q["r"], b["bottom"] + BOARD_H + FRAME - 0.05))
    return out


def solids(p):
    out = []
    for what, xy, gz, r, top in posts(p):
        out.append({"kind": "solid", "zone": p["zone"], "name": what, "shape": "cylinder",
                    "centre": _r3((xy[0], xy[1], (gz + top) / 2)), "radius": r, "height": round(top - gz, 3)})
    b = p["board"]
    out.append({"kind": "solid", "zone": p["zone"], "name": "challenge_board", "shape": "box",
                "centre": _r3(b["centre"] - np.append(b["normal"], 0.0) * (BACK[1] - FRAME_FRONT) / 2),
                "size": [round(BOARD_W + 2 * FRAME, 3), round(BACK[1] + FRAME_FRONT, 3), round(BOARD_H + 2 * FRAME, 3)],
                "yaw": round(math.atan2(b["right"][1], b["right"][0]), 4)})
    return out


def keep_clear(p):
    """Spots scatter must keep its trunks off (x, y, radius): every post and the board's middle."""
    out = [(float(xy[0]), float(xy[1]), r) for _, xy, _, r, _ in posts(p)]
    c = p["board"]["centre"]
    out.append((float(c[0]), float(c[1]), BOARD_W / 2 + FRAME))
    return out


def target_time(distance, kmh=35.0, step=5.0):
    """A lap time to beat: the distance at `kmh`, rounded to `step` seconds."""
    return int(round(distance / (kmh * KMH) / step) * step)


# ---------------------------------------------------------------- checks

def _seg_hit(p0, p1, q0, q1):
    """True if 2D segments p0-p1 and q0-q1 cross."""
    def orient(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = orient(q0, q1, p0), orient(q0, q1, p1)
    d3, d4 = orient(p0, p1, q0), orient(p0, p1, q1)
    return d1 * d2 < 0 and d3 * d4 < 0


def _board_corners(b):
    c, n, r = b["centre"][:2], b["normal"], b["right"]
    w = BOARD_W / 2 + FRAME
    return [c + r * w, c - r * w, c + r * w - n * BACK[1], c - r * w - n * BACK[1]]


def _trunks(ctx):
    if not hasattr(ctx, "_challenge_trunks"):
        try:
            from .. import scatter
            pl = scatter.plan(ctx)
            pts = [pl[k][:, :2] for k in scatter.TREES if k in pl and len(pl[k])]
            ctx._challenge_trunks = np.vstack(pts) if pts else np.zeros((0, 2))
        except ImportError:
            ctx._challenge_trunks = None
    return ctx._challenge_trunks


def checks(ctx, check, p):
    label = f"challenge {p['zone']} ({p['name']})"
    roads = ctx.roads
    rules = {"hill_start", "hold_circle", "no_bump_stop", "rock_crossing", "hill_climb", "switchbacks", "descent",
             "target_time", "town", "gear_top_speeds"}
    f = feature(p)
    check(f["rule"] in rules and f["start"] and f["finish"] and f["board"],
          f"{label}: rule {f['rule']}, a start, a finish and a board")
    for g in p["gates"]:
        if g["road"] is None:
            continue
        road = ctx.by_name[g["road"]]
        span = np.linalg.norm((g["a"] - g["b"])[:2]) / 2
        need = mk.half_width(road, g["s"]) + road.kind["shoulder"]
        d = (g["b"] - g["a"])[:2] / (2 * span)
        ang = math.degrees(math.asin(min(1.0, abs(float(np.dot(d, g["t"]))))))
        check(span >= need - 0.01 and ang < 3.0,
              f"{label}: {g['role']} line spans carriageway and shoulders ({2 * span:.2f} m of {2 * need:.2f}), "
              f"square to the road ({ang:.1f} deg off)")
        G = g["gantry"]
        if G:
            clear = G["offset"] - POST_R - g["edge"]
            others = mk.clearance_to_roads(roads, np.array([q["xy"] for q in G["posts"]]), skip=(g["road"],))
            check(clear >= 0.5 and others.min() >= 0.5,
                  f"{label}: {g['role']} gantry posts {clear:.2f} m beyond the shoulders, {others.min():.1f} m from "
                  "other roads")
            top = max(mk.surface_z(road, g["s"], v) for v in np.linspace(-g["edge"], g["edge"], 25))
            check(G["beam_bottom"] - top >= CLEARANCE - 0.01,
                  f"{label}: {g['role']} gantry beam {G['beam_bottom'] - top:.2f} m over the road")
            lift = max(abs(q["ground"] - mk.surface_z(road, g["s"], g["edge"])) for q in G["posts"])
            check(lift < 1.5, f"{label}: {g['role']} gantry posts stand near the road's level ({lift:.2f} m)")
    # The board: on the right of the approach, facing it, off the road, not in anyone's way.
    b = p["board"]
    corners = _board_corners(b)
    pts = np.array(corners + [q["xy"] for q in b["posts"]])
    cl = mk.clearance_to_roads(roads, pts)
    check(cl.min() >= 0.5, f"{label}: board and its posts {cl.min():.2f} m clear of every road and shoulder")
    if b["road"]:
        road = ctx.by_name[b["road"]]
        pp, _, t, left = mk.at(road, b["s"])
        T, L = t * b["travel"], left * b["travel"]
        side = float(np.dot(b["centre"][:2] - pp, L))
        facing = float(np.dot(b["normal"], -T))
        check(side < 0 and facing > 0.95,
              f"{label}: board on the right of the approach ({-side:.1f} m), facing it ({math.degrees(math.acos(min(facing, 1))):.0f} deg)")
        from .. import geom
        rad = geom.curvature_radius(road.xy)
        tt = road.tangents()
        turn = np.sign(tt[:-2, 0] * tt[2:, 1] - tt[:-2, 1] * tt[2:, 0])  # +1 turning left (road's own direction)
        turn = np.concatenate([[0.0], turn, [0.0]])
        near = np.abs(road.s - b["s"]) < SIGHT_REACH
        side = np.sign(float(np.dot(b["centre"][:2] - pp, left)))  # the board's side, +1 left of the road
        bad = near & (rad < SIGHT_RADIUS) & (turn == side)
        tight = float(np.min(np.where(near & (turn == side), rad, np.inf)))
        check(not bad.any(), f"{label}: board not on the inside of a bend tighter than {SIGHT_RADIUS:.0f} m within "
                             f"{SIGHT_REACH:.0f} m (tightest bend toward it {min(tight, 9999):.0f} m)")
    # Sight: from the approach to the start line, nothing of ours in the way.
    st = next(g for g in p["gates"] if g["role"] in ("start", "start_finish"))
    blocked = False
    if st["road"]:
        road = ctx.by_name[st["road"]]
        for back in np.arange(5.0, 60.0, 5.0):
            s_eye = st["s"] - st["travel"] * back
            if s_eye < 0 or s_eye > road.length:
                continue
            ep, _, et, el = mk.at(road, s_eye)
            eye = ep - el * st["travel"] * mk.half_width(road, s_eye) / 2
            for target in (st["a"][:2], st["b"][:2], st["p"]):
                if _seg_hit(eye, target, corners[0], corners[1]):
                    blocked = True
    check(not blocked, f"{label}: the board does not hide the start line from the approach")
    # Posts on the ground: their foot where the ground is, drawn down into it so no air shows under them.
    g = ctx.ground.grid
    worst, air = 0.0, -np.inf
    for what, xy, gz, r, top in posts(p):
        here = ground_z(ctx, *xy)
        a = np.linspace(0, 2 * math.pi, 12, endpoint=False)
        ring = xy + (r + 0.25) * np.column_stack([np.cos(a), np.sin(a)])  # the footing's reach
        under = np.array([ground_z(ctx, *q) for q in ring])
        worst = max(worst, abs(gz - here))
        air = max(air, mk.foot(*xy, gz, EMBED) - under.min())
    check(worst <= 0.05 and air <= 0.0,
          f"{label}: every post stands on the ground ({100 * worst:.1f} cm off, drawn at least {-100 * air:.0f} cm into it)")
    # Trees.
    trunks = _trunks(ctx)
    if trunks is None:
        print(f"  skip  {label}: no scatter plan, trees not checked")
    else:
        spots = keep_clear(p)
        d = min((float(np.min(np.hypot(trunks[:, 0] - x, trunks[:, 1] - y)) - rr) if len(trunks) else 1e9)
                for x, y, rr in spots)
        check(d >= TREE_CLEAR, f"{label}: nothing within {TREE_CLEAR} m of a tree trunk ({d:.1f} m)")


# ---------------------------------------------------------------- drawing (Blender)

class Mesh:
    """Polygons from many parts in one mesh, a material slot per key (mountain_kit's primitives add to it)."""

    def __init__(self):
        self.keys, self.verts, self.polys, self.mat = [], [], [], []
        self.n = 0

    def add(self, key, verts, polys):
        if key not in self.keys:
            self.keys.append(key)
        k = self.keys.index(key)
        verts = np.asarray(verts, float).reshape(-1, 3)
        for p in polys:
            self.polys.append([int(i) + self.n for i in p])
            self.mat.append(k)
        self.verts.append(verts)
        self.n += len(verts)

    def object(self, name, coll, mats):
        import bpy
        from .. import scene
        if not self.polys:
            return None
        v = np.vstack(self.verts)
        me = mk.poly_mesh(name, v, self.polys)
        # UVs in metres, per face from its dominant axis, so textured paint sits at its real size.
        normals = np.zeros(len(me.polygons) * 3)
        me.polygons.foreach_get("normal", normals)
        normals = np.abs(normals.reshape(-1, 3))
        loops = np.zeros(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", loops)
        total = np.zeros(len(me.polygons), np.int32)
        me.polygons.foreach_get("loop_total", total)
        p = v[loops]
        axis = np.repeat(np.argmax(normals, axis=1), total)
        uv = np.column_stack([np.where(axis == 0, p[:, 1], p[:, 0]), np.where(axis == 2, p[:, 1], p[:, 2])])
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
        me.polygons.foreach_set("material_index", np.asarray(self.mat, np.int32))
        me.update()
        obj = scene.add_object(name, me, coll, [mats[k] for k in self.keys])
        bpy.context.view_layer.update()
        return obj


def _materials(ctx):
    from .. import materials
    spec = {
        "ch_steel": ((0.36, 0.38, 0.4), 0.45, 0.75),
        "ch_white": ((0.82, 0.82, 0.8), 0.4, 0.0),
        "ch_black": ((0.015, 0.015, 0.015), 0.5, 0.0),
        "ch_green": ((0.02, 0.36, 0.08), 0.4, 0.0),
        "ch_red": ((0.6, 0.03, 0.02), 0.4, 0.0),
        "ch_concrete": ((0.46, 0.46, 0.44), 0.85, 0.0),
        "ch_board_back": ((0.075, 0.08, 0.085), 0.55, 0.3),
        "ch_board_face": ((0.86, 0.86, 0.82), 0.65, 0.0),
        "ch_chalk": ((0.78, 0.78, 0.74), 0.9, 0.0),
    }
    for key, (colour, rough, metal) in spec.items():
        if key not in ctx.mats:
            ctx.mats[key] = materials.flat(f"WB_{key}", colour, rough, metal)
    return ctx.mats


def _paint_key(ctx, surface):
    if surface in ("gravel", "dirt", "mud"):
        return "ch_chalk"
    if surface == "concrete" and "yk_paint_white_c" in ctx.mats:
        return "yk_paint_white_c"
    return "line_white" if "line_white" in ctx.mats else "ch_white"


def _surface_heights(xy, z_guess):
    """Heights of whatever is drawn under each point (the road as built, ruts and all): a ray down from just
    above where the road should be. Falls back to the guess where nothing is hit."""
    import bpy
    from mathutils import Vector
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    sc = bpy.context.scene
    out = []
    for (x, y), zg in zip(xy, z_guess):
        hit, loc, *_ = sc.ray_cast(dg, Vector((float(x), float(y), float(zg) + 0.6)), Vector((0.0, 0.0, -1.0)),
                                   distance=1.4)
        out.append(loc.z if hit else zg)
    return np.array(out)


def draw_line(m, key, g, ctx):
    """The painted line across the carriageway: two rows LINE_W apart, a point every 0.1 m or less across (so it
    follows ruts and crowns)."""
    half = g["half"]
    n = max(2, int(math.ceil(2 * half / 0.1)))
    v = np.linspace(-half, half, n + 1)
    rows = []
    for ds in (-LINE_W / 2, LINE_W / 2):
        if g["road"]:
            road = ctx.by_name[g["road"]]
            p, zc, t, left = mk.at(road, g["s"] + ds)
            xy = p[None, :] + left[None, :] * v[:, None]
            zg = np.array([mk.surface_z(road, g["s"] + ds, o) for o in v])
        else:
            xy = g["p"][None, :] + g["t"][None, :] * ds + g["left"][None, :] * v[:, None]
            zg = np.full(len(v), g["zc"])
        z = _surface_heights(xy, zg) + PAINT_LIFT
        rows.append(np.column_stack([xy, z]))
    verts = np.vstack(rows)
    k = n + 1
    # Wound so each quad faces up: along the road first, then across to the left.
    m.add(key, verts, [[i, k + i, k + i + 1, i + 1] for i in range(n)])


def _quad_on(m, key, origin, u, w, u0, u1, w0, w1):
    """A rectangle in the plane spanned by u (across) and w (up) at `origin`; facing u x w."""
    o = np.asarray(origin, float)
    m.add(key, [o + u * u0 + w * w0, o + u * u1 + w * w0, o + u * u1 + w * w1, o + u * u0 + w * w1], [[0, 1, 2, 3]])


def draw_gantry(m, g):
    G = g["gantry"]
    p, t, left = g["p"], g["t"], g["left"]
    t3, l3 = np.append(t, 0.0), np.append(left, 0.0)
    top = G["top"]
    for q in G["posts"]:
        x, y = q["xy"]
        gz = q["ground"]
        low = mk.foot(x, y, gz, EMBED)
        mk.tube(m, "ch_steel", (x, y, low), (x, y, top + 0.02), POST_R, 14)
        h = gz - low + FOOT[1]
        mk.box(m, "ch_concrete", (x, y, low + h / 2), t3 * FOOT[0] / 2, l3 * FOOT[0] / 2, UP * h / 2)
    span = G["offset"] + 0.2
    bottom = G["beam_bottom"]
    mk.box(m, "ch_steel", np.array([*p, bottom + BEAM[1] / 2]), t3 * BEAM[0] / 2, l3 * span, UP * BEAM[1] / 2)
    colour = "ch_green" if G["colour"] == "green" else "ch_red"
    lift = BEAM[0] / 2 + 0.004
    for d in (1, -1):
        # The face seen by traffic heading along -d*t; across it runs u (left x up = t, so u = d * left). Only the
        # face toward the challenge's own traffic carries the coloured band; the back shows the chequer alone.
        u = l3 * d
        o = np.array([*(p + t * d * lift), 0.0])
        if d == -g["travel"]:
            _quad_on(m, colour, o, u, UP, -span + 0.03, span - 0.03, top - 0.05 - BAND, top - 0.04)
        cols = int(math.floor((2 * span - 0.06) / SQUARE))
        u0 = -cols * SQUARE / 2
        for i in range(cols):
            for j in range(2):
                key = "ch_black" if (i + j) % 2 else "ch_white"
                z1 = top - 0.05 - BAND - j * SQUARE
                _quad_on(m, key, o, u, UP, u0 + i * SQUARE, u0 + (i + 1) * SQUARE, z1 - SQUARE, z1)


def draw_board(m, b):
    c, n2 = b["centre"], b["normal"]
    n = np.append(n2, 0.0)
    r = np.append(b["right"], 0.0)
    W, H = BOARD_W / 2, BOARD_H / 2
    # The back panel, then the frame's four bars standing proud of the face plane.
    depth = (BACK[1] - BACK[0]) / 2
    mk.box(m, "ch_board_back", c - n * (BACK[0] + depth), r * (W + FRAME), UP * (H + FRAME), n * depth)
    fd = (BACK[1] + FRAME_FRONT) / 2
    fc = c - n * (BACK[1] - fd)
    for sz in (1, -1):
        mk.box(m, "ch_board_back", fc + UP * sz * (H + FRAME / 2), r * (W + FRAME), UP * FRAME / 2, n * fd)
        mk.box(m, "ch_board_back", fc + r * sz * (W + FRAME / 2), r * FRAME / 2, UP * H, n * fd)
    face = mk.Face(c, n2)
    mk.flat_poly(m, "ch_board_face", face, mk.rect2d(2 * W, 2 * H), -FACE_BACK)
    top = b["bottom"] + BOARD_H + FRAME - 0.05
    for q in b["posts"]:
        x, y = q["xy"]
        mk.tube(m, "ch_steel", (x, y, mk.foot(x, y, q["ground"], EMBED)), (x, y, top), BOARD_POST_R, 10)


def build(ctx, p):
    """Draws a zone's challenge and returns its features: the challenge itself and the solids."""
    mats = _materials(ctx)
    coll = ctx.coll(f"Challenge_{p['name']}")
    lines = Mesh()
    for g in p["gates"]:
        if g["paint"]:
            draw_line(lines, _paint_key(ctx, g["surface"]), g, ctx)
    # Lines first: their heights are read off the drawn surfaces, before any of our own objects stand there.
    o = lines.object(f"Challenge_{p['zone']}_Lines", coll, mats)
    if o is not None:
        o["drawn_only"] = True
    gantries = Mesh()
    for g in p["gates"]:
        if g["gantry"]:
            draw_gantry(gantries, g)
    gantries.object(f"Challenge_{p['zone']}_Gantries", coll, mats)
    boards = Mesh()
    draw_board(boards, p["board"])
    ob = boards.object(f"Challenge_{p['zone']}_Board", coll, mats)
    ob["challenge"] = p["name"]
    for obj in coll.objects:
        obj["zone"] = p["zone"]
    return [feature(p)] + solids(p)
