"""What covers the ground (world revamp, phase 4): the grass the game draws blade by blade (src/scene/worldGrass.ts) and
the colour it gives the land from afar (worldGround.ts). Read by place, like the island map, from

  cover.png   RGBA, 2 m a pixel, rows from the north
    R  how tall the grass stands, metres (1 = 1 m)
    G  wild flowers: the share of the grass that is in flower
    B  heather among the grass
    A  moss on the forest floor and on damp stone

`grass(...)` is how much of the ground is covered at all (island.png's green, 1 m). Pure numpy but for `built_over`.
"""

import numpy as np

from . import fields, layout
from .terrain import _blur, fbm, smoothstep

CELL = 2


def maps(ground, seed=layout.SEED):
    """{"tall", "flowers", "heather", "moss"} on the 1 m grid."""
    g, place, masks = ground.grid, ground.areas, ground.masks
    x, y = g.x, g.y
    patch = fbm(x / 27.0, y / 27.0, seed + 401, octaves=3)  # taller here, shorter there, over some tens of metres
    fine = fbm(x / 7.0, y / 7.0, seed + 402, octaves=2)
    crop = fields.crop(x, y)
    hay = np.where(crop > 0.62, 0.55 + 0.1 * patch, np.where(crop > 0.3, 0.2 + 0.15 * patch, 0.1 + 0.08 * patch))
    left = 1.0 - sum(place.values())
    tall = (left * (0.27 + 0.34 * patch) + place["meadow"] * (0.4 + 0.42 * patch) + place["heath"] * (0.2 + 0.18 * patch)
            + place["alpine"] * (0.1 + 0.08 * patch) + place["wood"] * (0.2 + 0.2 * patch) + place["farm"] * hay
            + place["dunes"] * (0.62 + 0.2 * patch)) * (1 + 0.5 * fine)
    # Grazed and trodden down towards the roads, rank in the damp hollows.
    off = np.where(np.isfinite(ground.road_dist), ground.road_dist - ground.road_edge, 99.0)
    tall = tall * (0.45 + 0.55 * smoothstep((off - 1.0) / 5.0)) * (0.75 + 0.5 * masks["damp"])
    tall = np.clip(tall, 0.05, 0.9) * (1 - 0.8 * ground.lane)

    drifts = smoothstep((fbm(x / 33.0, y / 33.0, seed + 403, octaves=3) - 0.02) / 0.22)
    clearing = place["wood"] * (1 - smoothstep((masks["forest"] - 0.3) / 0.4))
    flowers = drifts * (0.85 * place["meadow"] + 0.28 * left + 0.2 * place["heath"] + 0.5 * place["alpine"] + 0.5 * clearing
                        + place["farm"] * np.where(crop > 0.62, 0.75, 0.12))
    flowers = np.maximum(flowers, 0.55 * smoothstep((off - 1.5) / 2.0) * smoothstep((7.0 - off) / 3.0)
                         * smoothstep((fbm(x / 21.0, y / 21.0, seed + 404, octaves=2) + 0.02) / 0.2) * (1 - place["wood"]) * (1 - place["dunes"]))
    heather = smoothstep((fbm(x / 24.0, y / 24.0, seed + 405, octaves=4) + 0.14) / 0.22) * np.clip(place["heath"] + 0.45 * place["alpine"], 0, 1)
    heather = heather * (1 - ground.lane)
    moss = np.clip(0.35 + 1.6 * fbm(x / 13.0, y / 13.0, seed + 406, octaves=4) + 0.7 * (masks["damp"] - 0.5), 0, 1) * place["wood"]
    return {"tall": tall, "flowers": np.clip(flowers, 0, 1), "heather": heather, "moss": moss}


def grass(ground, road_edge, over):
    """How much of the ground grass covers, 0..1: none on roads, rock, sand and whatever is built (`over`, 1 m grid); tufts
    on the dunes and between the stones."""
    masks, place, g = ground.masks, ground.areas, ground.grid
    bare = np.clip(masks["rock"] + masks["sand"] + masks["dirt"] + 0.62 * masks["forest"] + 0.4 * masks["scree"], 0, 1)
    out = 1 - bare
    tufts = smoothstep((fbm(g.x / 9.0, g.y / 9.0, layout.SEED + 411, octaves=3) + 0.02) / 0.25)
    out = np.maximum(out, place["dunes"] * tufts * 0.75 * smoothstep((g.height - 1.3) / 0.8))
    out = out * (1 - 0.75 * ground.lane) * np.clip((road_edge - 0.4) / 1.2, 0, 1) * (1 - over) * (g.height > 0.8)
    return np.clip(out, 0, 1)


def built_over(h, origin):
    """1 where something in the roads', zones' or sights' collections lies on the ground or stands within 2.5 m above it (aprons, car
    parks, walls, fences), 0 elsewhere: a ray down at each metre of ground near one."""
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from . import bake_objects as bo
    tris = []
    for coll in bpy.data.collections:
        if not coll.name.startswith(("WB_Roads", "WB_Zone_", "WB_Sights")) or coll.hide_render:
            continue
        for obj in coll.objects:
            if obj.type == "MESH" and not obj.hide_render:
                c = bo.mesh_corners(obj)
                if c is not None:
                    tris.append(c["pos"].reshape(-1, 3, 3))
    tris = np.concatenate(tris)
    near = np.zeros(h.shape, bool)
    lo = np.floor(tris[..., :2].min(1) - origin).astype(int)
    hi = np.ceil(tris[..., :2].max(1) - origin).astype(int)
    for (c0, r0), (c1, r1) in zip(np.maximum(lo, 0), hi):
        near[r0:r1 + 1, c0:c1 + 1] = True
    tree = BVHTree.FromPolygons(tris.reshape(-1, 3).tolist(), np.arange(len(tris) * 3).reshape(-1, 3).tolist())
    out = np.zeros(h.shape, np.float32)
    down = Vector((0, 0, -1))
    for r, c in zip(*np.nonzero(near)):
        z = float(h[r, c])
        hit = tree.ray_cast(Vector((origin[0] + c, origin[1] + r, z + 2.5)), down, 2.6)
        out[r, c] = hit[0] is not None
    return _blur(out, 1)


def write(out_dir, ground):
    """cover.png, its green and blue already weighted by nothing but place: the shaders multiply by the grass there."""
    import os
    from .island_map import _png
    m = maps(ground)
    n = ground.grid.n // CELL * CELL
    half = lambda a: a[:n, :n].reshape(n // CELL, CELL, n // CELL, CELL).mean((1, 3))
    steps = lambda v, k: np.rint(v * k) / k
    sea = half(ground.grid.height) < -1
    px = np.stack([steps(np.where(sea, 0, half(m[k])), k2) for k, k2 in (("tall", 25), ("flowers", 17), ("heather", 17), ("moss", 17))], -1)[::-1]
    size = _png(os.path.join(out_dir, "cover.png"), np.clip(np.rint(px * 255), 0, 255).astype(np.uint8))
    return {"file": "cover.png", "cell": float(CELL), "size": [n // CELL, n // CELL],
            "origin": [-ground.grid.half, -ground.grid.half],
            "note": "RGBA, 2 m a pixel, rows from the north: R grass height (m), G flowers, B heather, A moss (wb/cover.py). "
                    "Pixel k covers height.bin's points 2k and 2k + 1"}, size
