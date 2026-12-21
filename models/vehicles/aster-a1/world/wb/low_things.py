"""Small stones, logs and stumps that a wheel climbs (world revamp, phase 6): what lies about under LOW high is ground to a
tyre, not a solid (src/world/lowThings.ts).

Which: the scattered things whose `solid` (scatter_kinds.py), at the placement's scale, is less than LOW high. What they feel
like is their own drawn shape: scatter.json gives those kinds `top`, the near mesh's height over its origin at scale 1 on a
grid in its own axes, read between the grid's points and laid at each placement (turned by its yaw, times its scale). So
the tyre climbs what is drawn. Off the mesh the grid holds a depth under it, out of sight in the ground.
"""

import math

import numpy as np

LOW = 0.45  # m
STEPS = {"rock_s": 0.02, "driftwood": 0.02, "stump": 0.02}  # the kinds with low ones among them, and their grid's step, m
SURFACE = {"rock_s": "rock", "driftwood": "forest", "stump": "forest"}
UNDER = 0.1  # m below the lowest point seen from above: what the grid says off the mesh


def solid_height(solid, scale):
    """How tall a kind's collision shape is above its origin (an ellipsoid's upper half)."""
    return {"ellipsoid": lambda: solid["radii"][2], "box": lambda: solid["size"][2], "cylinder": lambda: solid["height"]}[solid["shape"]]() * scale


def _tree(obj):
    from mathutils.bvhtree import BVHTree
    me = obj.data
    me.calc_loop_triangles()
    v = [tuple(p.co) for p in me.vertices]
    return BVHTree.FromPolygons(v, [tuple(t.vertices) for t in me.loop_triangles], all_triangles=True), np.array(v)


def _seen(tree, u, v):
    """Heights of the mesh from straight above, nan off it."""
    from mathutils import Vector
    down = Vector((0.0, 0.0, -1.0))
    out = np.full(len(u), np.nan)
    for k, (a, b) in enumerate(zip(u, v)):
        at = tree.ray_cast(Vector((a, b, 10.0)), down, 20.0)[0]
        if at is not None:
            out[k] = at.z
    return out


def top(kind, obj):
    """scatter.json's `top` of a kind: None unless some of it is low."""
    if kind not in STEPS:
        return None
    step = STEPS[kind]
    tree, v = _tree(obj)
    u0, v0 = (math.floor(m / step) * step for m in v[:, :2].min(0))
    cols, rows = (int(math.ceil((m - o) / step)) + 1 for m, o in zip(v[:, :2].max(0), (u0, v0)))
    uu, vv = np.meshgrid(u0 + step * np.arange(cols), v0 + step * np.arange(rows))
    z = _seen(tree, uu.ravel(), vv.ravel())
    z = np.where(np.isnan(z), np.nanmin(z) - UNDER, z)
    return {"low_m": LOW, "surface": SURFACE[kind], "step": step, "origin": [round(u0, 4), round(v0, 4)], "size": [cols, rows],
            "mm": np.rint(z * 1000).astype(int).tolist()}


class Lying:
    """Every low one as it lies drawn, to ask how high the highest is at a point."""

    def __init__(self, kinds):
        import bpy
        self.trees, rows = [], []
        for kind, e in kinds.items():
            if e.get("top"):
                self.trees.append((_tree(bpy.data.objects[f"Scatter_{kind}"])[0], kind))
                rows += [[*r[:5], len(self.trees) - 1] for r in e["placements"] if solid_height(e["solid"], r[4]) < LOW]
        self.rows = np.array(rows).reshape(-1, 6)

    def over(self, x, y, z):
        """(height, object's name) of the highest one over z at (x, y), or None."""
        best = None
        for px, py, pz, yaw, k, t in self.rows[np.hypot(self.rows[:, 0] - x, self.rows[:, 1] - y) < 2.5]:
            ca, sa = math.cos(yaw), math.sin(yaw)
            dx, dy = (x - px) / k, (y - py) / k
            tree, kind = self.trees[int(t)]
            h = pz + k * _seen(tree, [dx * ca + dy * sa], [dy * ca - dx * sa])[0]
            if h > z:  # false for nan
                best, z = (h, f"Scatter_{kind}"), h
        return best


def probes(kinds, rng, each=70, points=12):
    """(x, y, z, kind) on low ones as they are drawn, for tests/lowThings.test.ts."""
    import bpy
    out = []
    for kind, e in kinds.items():
        if not e.get("top"):
            continue
        tree, v = _tree(bpy.data.objects[f"Scatter_{kind}"])
        rows = [r for r in e["placements"] if solid_height(e["solid"], r[4]) < LOW]
        lo, hi = v[:, :2].min(0), v[:, :2].max(0)
        for i in rng.choice(len(rows), min(each, len(rows)), replace=False):
            x, y, z, yaw, k = rows[i][:5]
            a, b = rng.uniform(lo[0], hi[0], points), rng.uniform(lo[1], hi[1], points)
            h = _seen(tree, a, b)
            ok = ~np.isnan(h)
            ca, sa = math.cos(yaw), math.sin(yaw)
            for p, q, r in zip(a[ok], b[ok], h[ok]):
                out.append((x + k * (p * ca - q * sa), y + k * (p * sa + q * ca), z + k * r, kind))
    return out
