"""Loose stones on and beside the roads (world revamp, phase 5): placed here, one by one, and drawn by the game as
instances (src/scene/worldStones.ts).

They are only drawn: no tyre feels them. So none stands more than PROUD over a line the wheels run along, and what is
larger lies between the wheels' lines, on the shoulders and beside the road.

  stones.bin    STRIDE bytes a stone, chunk after chunk (world.json `stones.chunks`: west, south, lowest z, first stone, how
                many; CHUNK metres square), the largest first:
                  u16 x, u16 y   the chunk's width / 65535        u16 z   millimetres above the chunk's lowest
                  u8 size        radius LEAST * GROW ** size, m    u8 turn  of 256 about the up axis
                  u8 look        kind * 32 + brightness (0..31)    i8 lean east, i8 lean north   the ground's normal * 127
"""

import math
import os

import numpy as np

from . import roads as road_mesh
from .terrain import fbm, smoothstep

SEED = 5150
FILE = "stones.bin"
CHUNK = 16.0
STRIDE = 11
LEAST, GROW = 0.004, 1.015
PROUD = 0.010  # metres a stone may stand up where wheels run
HIGH = 0.62  # a stone stands up by about this much of its radius (worldStones.ts SHAPE)
WHEEL = 0.2  # metres either side of a wheel's line that stays clear of larger ones
TRACK = 1.53
KINDS = ("gravel", "earth", "chip", "asphalt", "moss")  # what it is made of (the game's colours)


def _pick(rng, road, per_m2, lo, hi, s0=0.0, s1=None):
    """Points spread evenly over the band lo..hi metres from the road's middle, both sides: s, o."""
    s1 = road.length if s1 is None else s1
    n = int((s1 - s0) * 2 * (hi - lo) * per_m2)
    return rng.uniform(s0, s1, n), rng.uniform(lo, hi, n) * rng.choice([-1, 1], n)


def _size(rng, n, lo, hi, steep=2.6):
    """Radii from lo to hi, m: many small ones, few large."""
    a = 1 - steep
    return (lo ** a + rng.random(n) * (hi ** a - lo ** a)) ** (1 / a)


def _world(road, s, o):
    from .zones.town_kit import frame_at
    xy, _, _, left, half = frame_at(road, s)
    return xy + left * o[:, None], half


def _band(a, lo, hi, soft):
    return smoothstep((a - lo) / soft) * smoothstep((hi - a) / soft)


def place(ctx):
    """(x, y, radius, kind, brightness 0..1), before they are stood on the ground."""
    from .zones import forest, potholes, rock_garden
    rng = np.random.default_rng(SEED)
    out = []

    def keep(road, s, o, r, p, kind, wheels=None, proud=PROUD):
        """Those of them that chance `p` leaves; where wheels run only small ones."""
        ok = rng.random(len(s)) < p
        if wheels is not None:
            ok &= ~((wheels < WHEEL) & (r * HIGH > proud))
        xy, _ = _world(road, s[ok], o[ok])
        kinds = np.broadcast_to(np.asarray(kind), (len(s),))[ok]
        out.append(np.column_stack([xy, r[ok], kinds, rng.random(int(ok.sum()))]))

    def clumps(road, s, o, size, k):
        xy, _ = _world(road, s, o)
        return fbm(xy[:, 0] / size, xy[:, 1] / size, SEED + k, octaves=3)

    gravel, earth, chip, asphalt, moss = range(5)
    for road in ctx.roads:
        half, sh = road.kind["width"] / 2, road.kind["shoulder"]
        if road.spec["kind"] == "street":
            continue
        if road.name == rock_garden.ROAD:
            frame = rock_garden.ps.Frame(road)
            line = rock_garden.line_fn(road.length)
            # Loose stones over the track before and after the rock (its own loose stones are in its mesh: felt),
            # swept off the wheels' line into ridges beside it.
            for per, lo, hi, steep in ((34.0, 0.009, 0.016, 2.0), (30.0, 0.014, 0.034, 2.6), (6.0, 0.03, 0.062, 3.0)):
                s, o = _pick(rng, road, per, 0.0, half + sh + 0.9)
                wheel = np.abs(np.abs(o - line(s)) - TRACK / 2)
                swept = 0.16 + 0.84 * smoothstep((wheel - 0.1) / 0.24)
                edge = 0.55 + 0.45 * smoothstep((np.abs(o) - 1.3) / 0.8)
                p = swept * edge * smoothstep((clumps(road, s, o, 1.7, 1) + 0.22) / 0.4) * ~rock_garden.in_field(s, o, 0.15)
                keep(road, s, o, _size(rng, len(s), lo, hi, steep), p, np.where(rng.random(len(s)) < 0.6, earth, chip), wheel)
            # Beside it, off the packed earth of the way round.
            s, o = _pick(rng, road, 15.0, half + sh, 11.5)
            round_ = np.abs(np.abs(o - rock_garden.bypass_offset(s)) - 0.8)
            p = smoothstep((clumps(road, s, o, 2.6, 2) + 0.12) / 0.35) * (0.35 + 0.65 * smoothstep((round_ - 0.3) / 0.4))
            p = p * ~rock_garden.in_field(s, o, 0.15)
            keep(road, s, o, _size(rng, len(s), 0.01, 0.075, 2.4), p, np.where(rng.random(len(s)) < 0.5, earth, chip), round_)
        elif road.name == forest.ROAD:
            line = forest.line
            for per, lo, hi, steep in ((7.0, 0.009, 0.016, 2.0), (8.0, 0.014, 0.034, 2.4), (1.6, 0.032, 0.06, 2.8)):
                s, o = _pick(rng, road, per, 0.0, half + sh + 0.8)
                a = np.abs(o - line(s))
                wheel = np.abs(a - TRACK / 2)
                ridge = _band(a, -1.0, 0.42, 0.22)
                side = smoothstep((a - 1.12) / 0.3) * (1 - 0.75 * smoothstep((np.abs(o) - half + 0.1) / 0.7))
                p = np.maximum(np.maximum(ridge, side), 0.12) * smoothstep((clumps(road, s, o, 1.9, 3) + 0.25) / 0.4)
                p = p * (1 - 0.97 * forest.wetness(road, s, o))
                keep(road, s, o, _size(rng, len(s), lo, hi, steep), p, np.where(rng.random(len(s)) < 0.12, moss, gravel), wheel)
        elif road.surface == "broken_asphalt":
            for x, y, r, kind in potholes.loose(ctx, rng):
                out.append(np.column_stack([x, y, r, np.full(len(x), KINDS.index(kind)), rng.random(len(x))]))
        else:
            # Gravel along the edge of the asphalt, thickest just past it, thrown onto it here and there.
            for per, lo, hi, steep in ((2.2, 0.011, 0.02, 1.8), (3.0, 0.016, 0.036, 2.2), (0.7, 0.034, 0.08, 2.4)):
                s, o = _pick(rng, road, per, half - 0.35, half + sh + 1.1)
                past = np.abs(o) - half
                n = clumps(road, s, o, 2.3, 4)
                p = (0.03 + 0.97 * smoothstep((past + 0.06 + 0.2 * n) / 0.16)) * (1 - 0.7 * smoothstep((past - sh + 0.2) / 0.8))
                r = _size(rng, len(s), lo, hi, steep)
                ok = p * smoothstep((n + 0.22) / 0.4) * ((past > 0.1) | (r < 0.016))
                keep(road, s, o, r, ok, np.where(rng.random(len(s)) < 0.15, chip, gravel))
    return np.concatenate(out)


def stand(ctx, rows):
    """The stones that lie on the ground, with its height and lean there: N x 5 rows -> N x 8 (x, y, z, r, kind, bright, east, north)."""
    from mathutils import Vector
    from . import probes
    objs = probes._surface_objects()
    tree, owner = probes._tree(objs)
    fits = np.array([o.name.startswith(("Road_", "Forest_TrailDetail")) or o.users_collection[0].name == "WB_Terrain" for o in objs])
    # None on a junction's own asphalt, none under the gantries' feet, the boards or the sights.
    x, y = rows[:, 0], rows[:, 1]
    free = np.ones(len(rows), bool)
    for name, (nx, ny, _) in ctx.nodes.items():
        free &= np.hypot(x - nx, y - ny) > 4.0
    from .zones import sights
    free &= ~sights.blocks(ctx, x, y)
    down = Vector((0.0, 0.0, -1.0))
    out = []
    for i in np.flatnonzero(free):
        at, n, idx, _ = tree.ray_cast(Vector((x[i], y[i], probes.TOP)), down, 2 * probes.TOP)
        if at is not None and fits[owner[idx]] and at.z > 0.4 and abs(n.z) > 0.6:
            side = 1 if n.z > 0 else -1
            out.append((x[i], y[i], at.z, rows[i, 2], rows[i, 3], rows[i, 4], n.x * side, n.y * side))
    return np.array(out)


def pack(p):
    """(the file's bytes, the chunks' table) of stand()'s rows."""
    rng = np.random.default_rng(SEED + 1)
    cell = np.floor(p[:, :2] / CHUNK).astype(int)
    # Larger ones are seen from further off.
    order = np.lexsort((-p[:, 3], cell[:, 1], cell[:, 0]))
    p, cell = p[order], cell[order]
    first = np.flatnonzero(np.r_[True, (np.diff(cell, axis=0) != 0).any(1)])
    ends = np.r_[first[1:], len(p)]
    data = np.zeros(len(p), np.dtype([("xyz", "<u2", 3), ("look", "u1", 3), ("lean", "i1", 2)]))
    assert data.dtype.itemsize == STRIDE
    table = []
    for a, b in zip(first, ends):
        west, south = cell[a] * CHUNK
        z0 = math.floor(p[a:b, 2].min() * 1000) / 1000
        data["xyz"][a:b, 0] = np.rint((p[a:b, 0] - west) / CHUNK * 65535)
        data["xyz"][a:b, 1] = np.rint((p[a:b, 1] - south) / CHUNK * 65535)
        data["xyz"][a:b, 2] = np.rint((p[a:b, 2] - z0) * 1000)
        table.append([float(west), float(south), round(z0, 3), int(a), int(b - a)])
    data["look"][:, 0] = np.clip(np.rint(np.log(p[:, 3] / LEAST) / math.log(GROW)), 0, 255)
    data["look"][:, 1] = rng.integers(0, 256, len(p))
    data["look"][:, 2] = p[:, 4].astype(int) * 32 + np.clip(p[:, 5] * 32, 0, 31).astype(int)
    data["lean"] = np.rint(np.clip(p[:, 6:8], -1, 1) * 127)
    return data.tobytes(), table


def build(ctx):
    """The stones as they stand, kept for the export, and shown in Blender as one plain mesh (collection WB_Stones)."""
    from . import scene
    import bpy
    rows = stand(ctx, place(ctx))
    ctx.stones = rows
    coll = bpy.data.collections.get("WB_Stones") or bpy.data.collections.new("WB_Stones")
    if coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    v, f = solid(rows)
    me = scene.make_mesh("stones", v, f, smooth=False)
    mat = bpy.data.materials.get("WB_stones") or bpy.data.materials.new("WB_stones")
    mat.use_nodes = True
    node = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    node.inputs["Base Color"].default_value = (0.19, 0.155, 0.115, 1)
    node.inputs["Roughness"].default_value = 0.9
    scene.add_object("Stones", me, coll, [mat])["drawn_only"] = True
    print(f"[world]   stones: {len(rows)}")
    return rows


# The game's stone (worldStones.ts SHAPE): a ring in the ground, a smaller one above it, a broken top.
RINGS = ((7, 1.0, -0.22, 0.0), (5, 0.72, 0.5, 0.3))


def solid(rows):
    """Every stone as a little mesh: vertices, triangles."""
    n0, n1 = RINGS[0][0], RINGS[1][0]
    unit = np.array([[r * math.cos(t + 2 * math.pi * k / n), r * math.sin(t + 2 * math.pi * k / n), z]
                     for n, r, z, t in RINGS for k in range(n)])
    tris = []
    i = j = 0
    while i < n0 or j < n1:
        if j == n1 or (i < n0 and (i + 1) / n0 <= (j + 1) / n1):
            tris.append([i % n0, (i + 1) % n0, n0 + j % n1])
            i += 1
        else:
            tris.append([i % n0, n0 + (j + 1) % n1, n0 + j % n1])
            j += 1
    tris += [[n0, n0 + 1, n0 + 2], [n0, n0 + 2, n0 + 3], [n0, n0 + 3, n0 + 4]]
    rng = np.random.default_rng(SEED + 2)
    n = len(rows)
    p = unit[None] * (1 + 0.22 * rng.uniform(-1, 1, (n, len(unit), 3)))
    a = rng.uniform(0, 2 * math.pi, n)
    ca, sa = np.cos(a)[:, None], np.sin(a)[:, None]
    x, y, z = p[..., 0] * ca - p[..., 1] * sa, p[..., 0] * sa + p[..., 1] * ca, p[..., 2]
    z = z - rows[:, 6:7] * x - rows[:, 7:8] * y
    v = np.stack([x, y, z], -1) * rows[:, 3][:, None, None] + rows[:, None, :3]
    f = np.array(tris)[None] + (np.arange(n) * len(unit))[:, None, None]
    return v.reshape(-1, 3), f.reshape(-1, 3)


def write(out_dir, rows):
    """stones.bin; what world.json says of it, and its size."""
    data, table = pack(rows)
    with open(os.path.join(out_dir, FILE), "wb") as f:
        f.write(data)
    return {"file": FILE, "count": len(rows), "stride": STRIDE, "chunk_m": CHUNK, "least_m": LEAST, "grow": GROW,
            "kinds": list(KINDS), "chunks": table,
            "note": "loose stones, drawn only (wb/stones.py): chunks are [west, south, lowest z, first, count]"}, len(data)
