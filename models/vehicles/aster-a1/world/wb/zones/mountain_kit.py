"""Shared pieces for the mountain (zones 5-7) and long straight (zone 10) modules: road geometry helpers
(pure numpy, so check.py can use them), and the Blender side: meshes merged per material, sign plates, text,
posts, W-beam barriers, tube railings.

Everything built here goes into one object per material per kind (a barrier run, all gradient signs...), so the
object count stays small however many posts and boards a zone has.
"""

import math

import numpy as np

from .. import terrain

UP = np.array([0.0, 0.0, 1.0])


# ---------------------------------------------------------------- road geometry (pure numpy)

def frame(road):
    """Unit tangents and left normals (2D) per sample."""
    t = road.tangents()
    return t, np.column_stack([-t[:, 1], t[:, 0]])


def at(road, s):
    """Position (x, y), centreline height, tangent and left normal at arc length `s` (interpolated)."""
    s = float(np.clip(s, 0.0, road.length))
    x = np.interp(s, road.s, road.xy[:, 0])
    y = np.interp(s, road.s, road.xy[:, 1])
    z = np.interp(s, road.s, road.z)
    t, left = frame(road)
    tx, ty = np.interp(s, road.s, t[:, 0]), np.interp(s, road.s, t[:, 1])
    n = math.hypot(tx, ty) or 1.0
    t2 = np.array([tx / n, ty / n])
    return np.array([x, y]), float(z), t2, np.array([-t2[1], t2[0]])


def half_width(road, s):
    return float(np.interp(s, road.s, road.width_at() / 2))


def surface_z(road, s, offset):
    """Height of the carriageway or shoulder at a lateral offset (+ left), as roads.py draws it."""
    zc = float(np.interp(s, road.s, road.z))
    half = half_width(road, s)
    o = abs(offset)
    z = zc - road.kind["camber"] * min(o, half)
    if o > half:
        z -= 0.02 + 0.04 * (o - half)
    return z


def junction_radius(roads, nodes):
    """Radius of each junction disc roads.py draws (nodes where two or more roads meet, pads excepted)."""
    at_node = {}
    for r in roads:
        at_node.setdefault(r.spec["from"], []).append(r)
        at_node.setdefault(r.spec["to"], []).append(r)
    out = {}
    for name, rs in at_node.items():
        if len(rs) >= 2 and not name.startswith(("yard_", "pad_")):
            out[name] = max(r.kind["width"] / 2 + r.kind["shoulder"] for r in rs) + 1.5
    return out


def clearance_to_roads(roads, pts, skip=()):
    """For points (N x 2): metres from each point to the nearest road's edge (carriageway plus shoulder),
    negative inside a road. Roads named in `skip` are ignored."""
    pts = np.asarray(pts, float).reshape(-1, 2)
    best = np.full(len(pts), np.inf)
    for r in roads:
        if r.name in skip:
            continue
        edge = r.width_at() / 2 + r.kind["shoulder"]
        d = np.linalg.norm(pts[:, None, :] - r.xy[None, ::2, :], axis=2) - edge[None, ::2]
        best = np.minimum(best, d.min(axis=1))
    return best


def runs(mask):
    """(start, end) index pairs, end exclusive, of the True stretches of a boolean array."""
    m = np.concatenate([[False], np.asarray(mask, bool), [False]])
    d = np.diff(m.astype(int))
    return list(zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]))


def grade_sections(road, min_len=30.0, smooth=11):
    """The road's profile read back as sections of steady grade: [(s_start, s_end, grade)], from the heights
    themselves (not the layout's numbers), each section's grade its mean over its length. Samples whose grade,
    rounded to a whole per cent, holds for at least `min_len` metres make a section; what lies between two
    sections is the rounded-off change of grade."""
    g = np.diff(road.z) / np.maximum(np.diff(road.s), 1e-9)
    if smooth > 1:
        k = np.ones(smooth) / smooth
        g = np.convolve(np.pad(g, smooth // 2, mode="edge"), k, mode="valid")
    pct = np.round(g * 100).astype(int)
    out = []
    for a, b in runs(np.ones(len(pct), bool)):
        start = a
        for i in range(a + 1, b + 1):
            if i == b or pct[i] != pct[start]:
                if road.s[i] - road.s[start] >= min_len:
                    out.append((float(road.s[start]), float(road.s[i]),
                                float((road.z[i] - road.z[start]) / (road.s[i] - road.s[start]))))
                start = i
    return out


def sample_ground(ground, x, y):
    return ground.grid.sample(ground.grid.height, x, y)


def rect_sd(u, v, u0, u1, hv):
    """Signed distance to the rectangle u0..u1 by -hv..hv in local (u, v) coordinates (negative inside)."""
    qu = np.maximum(u0 - u, u - u1)
    qv = np.abs(v) - hv
    return np.hypot(np.maximum(qu, 0), np.maximum(qv, 0)) + np.minimum(np.maximum(qu, qv), 0)


def blend_in(ground, target, inside_sd, under=terrain.UNDER, keep_roads=1.5, edge_drop=0.08, wmax=None):
    """Lays the ground to a level area: `under` below `target` inside (sd <= 0), the area's edge just below
    `target`, then a bank out to the natural ground (1 : terrain.SLOPE, as the road banks are). Cells on or within
    `keep_roads` metres of a road are left alone, so the roads keep their ground. `target` and `inside_sd` are
    full-grid arrays (target only needs to be right near the area). Returns the cells changed (bool)."""
    h = ground.grid.height
    edge_target = target - edge_drop
    width = np.clip(np.abs(h - edge_target) * terrain.SLOPE, 2.5, terrain.BLEND_MAX)
    t = terrain.smoothstep(np.maximum(inside_sd, 0) / width)
    shaped = np.where(inside_sd <= 0, target - under, edge_target * (1 - t) + h * t)
    off = ground.road_dist - ground.road_edge
    keep = terrain.smoothstep(np.where(np.isfinite(off), off, 1e3) / keep_roads)
    w = (1 - t) * keep
    if wmax is not None:
        w = np.minimum(w, wmax)
    new = h * (1 - w) + shaped * w
    changed = np.abs(new - h) > 1e-6
    ground.grid.height = new
    return changed


# ---------------------------------------------------------------- meshes (Blender)

class Parts:
    """Polygons gathered per material, made into one object per material at the end."""

    def __init__(self):
        self.by_mat = {}

    def add(self, mat, verts, polys):
        verts = np.asarray(verts, float).reshape(-1, 3)
        entry = self.by_mat.setdefault(mat, [[], [], 0])
        base = entry[2]
        entry[0].append(verts)
        entry[1].extend([[base + int(i) for i in p] for p in polys])
        entry[2] += len(verts)

    def build(self, name, coll, mats, props=None):
        objs = []
        for key, (verts, polys, n) in self.by_mat.items():
            if not polys:
                continue
            me = poly_mesh(f"{name}_{key}", np.vstack(verts), polys)
            obj = add_object(f"{name}_{key}", me, coll, [mats[key]])
            for k, v in (props or {}).items():
                obj[k] = v
            objs.append(obj)
        return objs


def poly_mesh(name, verts, polys):
    """A mesh from vertices and polygons of any size (flat shaded: these are signs, steel and boards)."""
    import bpy
    sizes = np.array([len(p) for p in polys], dtype=np.int32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", np.ascontiguousarray(verts, np.float32).ravel())
    me.loops.add(int(sizes.sum()))
    me.loops.foreach_set("vertex_index", np.ascontiguousarray(np.concatenate(polys), np.int32))
    me.polygons.add(len(polys))
    me.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32))
    me.update(calc_edges=True)
    return me


def add_object(name, mesh, coll, materials=()):
    import bpy
    obj = bpy.data.objects.new(name, mesh)
    for m in materials:
        mesh.materials.append(m)
    coll.objects.link(obj)
    return obj


def material(ctx, key, colour, roughness=0.5, metallic=0.0, emission=None, surface=None):
    """A flat material, made once and kept in the zone context's library. Named mt_* so other zones' materials
    of the same name are never taken over."""
    from .. import materials
    key = f"mt_{key}"
    if key not in ctx.mats:
        ctx.mats[key] = materials.flat(f"WB_{key}", colour, roughness, metallic, surface=surface, emission=emission)
    return key


def box(parts, mat, centre, ax, ay, az):
    """A box from its centre and three half-axis vectors (any orientation)."""
    c = np.asarray(centre, float)
    ax, ay, az = (np.asarray(a, float) for a in (ax, ay, az))
    if np.dot(np.cross(ax, ay), az) < 0:
        ax = -ax
    corners = [c + sx * ax + sy * ay + sz * az for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
    # Index = sx + 2 sy + 4 sz (each 0/1): faces wound so normals point out.
    polys = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
    parts.add(mat, corners, polys)


def upright_box(parts, mat, bottom, size, yaw):
    """A box standing on `bottom` (x, y, z), size (along yaw, across, up)."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    ax = np.array([ca, sa, 0.0]) * size[0] / 2
    ay = np.array([-sa, ca, 0.0]) * size[1] / 2
    az = UP * size[2] / 2
    box(parts, mat, np.asarray(bottom, float) + az, ax, ay, az)


def tube(parts, mat, p0, p1, radius, segments=8, caps=True):
    """A round tube between two points."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    d = p1 - p0
    length = np.linalg.norm(d)
    if length < 1e-6:
        return
    d /= length
    a = np.cross(d, UP if abs(d[2]) < 0.9 else np.array([1.0, 0, 0]))
    a /= np.linalg.norm(a)
    b = np.cross(d, a)
    ang = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    ring = np.cos(ang)[:, None] * a + np.sin(ang)[:, None] * b
    verts = np.vstack([p0 + radius * ring, p1 + radius * ring])
    polys = [[j, (j + 1) % segments, segments + (j + 1) % segments, segments + j] for j in range(segments)]
    if caps:
        polys.append(list(range(segments))[::-1])
        polys.append(list(range(segments, 2 * segments)))
    parts.add(mat, verts, polys)


def sweep(parts, mat, path, side, profile, closed=False):
    """A profile (list of (out, up) pairs) swept along a path (N x 3) with an outward vector per point (N x 3)."""
    path = np.asarray(path, float)
    side = np.asarray(side, float)
    prof = np.asarray(profile, float)
    k = len(prof)
    verts = (path[:, None, :] + side[:, None, :] * prof[None, :, 0:1] + UP * prof[None, :, 1:2]).reshape(-1, 3)
    polys = []
    m = k if closed else k - 1
    for i in range(len(path) - 1):
        for j in range(m):
            j1 = (j + 1) % k
            polys.append([i * k + j, i * k + j1, (i + 1) * k + j1, (i + 1) * k + j])
    parts.add(mat, verts, polys)


# ---------------------------------------------------------------- sign faces

class Face:
    """A sign's plane: origin (its centre), right, up and normal (toward the reader)."""

    def __init__(self, origin, normal2d):
        n = np.array([normal2d[0], normal2d[1], 0.0], float)
        n /= np.linalg.norm(n)
        self.o = np.asarray(origin, float)
        self.n = n
        self.r = np.cross(-n, UP)  # the reader looks along -n; their right
        self.u = UP.copy()

    def to3d(self, pts2d, lift=0.0, dx=0.0, dy=0.0):
        p = np.asarray(pts2d, float)
        return (self.o + (p[:, 0:1] + dx) * self.r + (p[:, 1:2] + dy) * self.u + lift * self.n)


def flat_poly(parts, mat, face, poly2d, lift, dx=0.0, dy=0.0):
    """A convex polygon drawn on the face (front side only), `lift` metres in front of the plate."""
    v = face.to3d(poly2d, lift, dx, dy)
    parts.add(mat, v, [list(range(len(v)))])


def plate(parts, mat, face, poly2d, thick=0.025, back_mat=None):
    """A convex plate (2D outline, counter-clockwise) with its back and edges."""
    p = np.asarray(poly2d, float)
    n = len(p)
    front = face.to3d(p, 0.0)
    back = face.to3d(p, -thick)
    parts.add(mat, np.vstack([front, back]),
              [list(range(n))] + [[j, n + j, n + (j + 1) % n, (j + 1) % n] for j in range(n)])
    parts.add(back_mat or mat, back, [list(range(n))[::-1]])


def rect2d(w, h, cx=0.0, cy=0.0):
    return [(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2), (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2)]


def triangle2d(side, inset=0.0):
    """An equilateral triangle, point up, centred on its centroid; `inset` moves every edge in by that much."""
    r = side / math.sqrt(3) - 2 * inset
    return [(r * math.cos(math.radians(a)), r * math.sin(math.radians(a))) for a in (-150, -30, 90)]


def disc2d(r, n=32):
    return [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]


_TEXT = {}


def text_tris(string, size):
    """The string as flat triangles (2D, centred on the origin), from Blender's built-in font."""
    key = (string, round(size, 4))
    if key in _TEXT:
        return _TEXT[key]
    import bmesh
    import bpy
    cu = bpy.data.curves.new("wb_tmp_text", "FONT")
    cu.body = string
    cu.size = size
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new("wb_tmp_text", cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    verts = np.array([v.co[:2] for v in bm.verts], float).reshape(-1, 2)
    tris = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    bpy.data.meshes.remove(me)
    _TEXT[key] = (verts, tris)
    return _TEXT[key]


def text(parts, mat, face, string, size, dx=0.0, dy=0.0, lift=0.004):
    verts, tris = text_tris(string, size)
    if not len(verts):
        return
    parts.add(mat, face.to3d(verts, lift, dx, dy), tris)


def chevron2d(w, h, point_right=True, bar=0.24):
    """One chevron (">" or "<") filling a w x h box, as its two arms (convex quads)."""
    s = 1.0 if point_right else -1.0
    t = bar * w
    upper = [(-s * w / 2, h / 2), (-s * (w / 2 - t), h / 2), (s * w / 2, 0.0), (s * (w / 2 - t), 0.0)]
    lower = [(-s * w / 2, -h / 2), (s * (w / 2 - t), 0.0), (s * w / 2, 0.0), (-s * (w / 2 - t), -h / 2)]
    return [_ccw(upper), _ccw(lower)]


def _ccw(poly):
    p = np.asarray(poly, float)
    area = 0.5 * np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1])
    return [tuple(q) for q in (p if area > 0 else p[::-1])]


# The ground posts are buried in (`use_ground`, set by zones.build once the ground is shaped).
_POST_GROUND = None
# bake_terrain.level_grids lowers each coarse vertex to the lowest near-road sample within one step of it, and a post
# can stand up to a step from the vertex: 2 steps of the 4 m level (drawn to 240 m) cover every level a post is
# seen on (beyond 240 m a 4-8 cm post is under a pixel).
POST_REACH = 8.0


def use_ground(ground):
    global _POST_GROUND
    _POST_GROUND = ground


def foot(x, y, z_ground, embed=0.3):
    """The bottom of a post standing at (x, y) on `z_ground`: `embed` into the ground, and down to the lowest
    ground within POST_REACH, so it still reaches the coarse terrain levels (lowered near roads, see
    bake_terrain.level_grids) and shows no air under it from 24 to 240 m. Hidden under the fine ground."""
    if _POST_GROUND is None:
        return z_ground - embed
    off = np.arange(-POST_REACH, POST_REACH + 0.5, 1.0)
    xx, yy = np.meshgrid(x + off, y + off)
    low = float(sample_ground(_POST_GROUND, xx.ravel(), yy.ravel()).min())
    return min(z_ground - embed, low - 0.05)


def post(parts, mat, base_xy, z_ground, top_z, radius=0.038):
    """A round sign post from below the ground (`foot`: it is set in the ground) to `top_z`."""
    tube(parts, mat, (base_xy[0], base_xy[1], foot(base_xy[0], base_xy[1], z_ground)),
         (base_xy[0], base_xy[1], top_z), radius, 10)


# ---------------------------------------------------------------- crash barriers and railings

# A W-beam's cross-section: (out from the rail face, up from the ground), metres. 310 mm deep, 83 mm deep.
W_BEAM = [(0.05, 0.44), (0.0, 0.47), (0.0, 0.53), (0.055, 0.575), (0.055, 0.605), (0.0, 0.65), (0.0, 0.71),
          (0.05, 0.75)]
RAIL_TOP = 0.75
RAIL_BOTTOM = 0.44
POST_SPACING = 2.0


def w_beam(parts, rail_mat, post_mat, face_pts, outward, drop):
    """A W-beam barrier along `face_pts` (N x 3: the rail face's foot, every metre, on the ground or shoulder),
    `outward` (N x 3, away from the road), `drop` (N: how far the whole rail is lowered at each point, 0 on
    the run, rising to RAIL_TOP in its ramped ends, which are buried in the ground)."""
    face_pts = np.asarray(face_pts, float)
    outward = np.asarray(outward, float)
    lowered = face_pts - np.asarray(drop)[:, None] * UP
    sweep(parts, rail_mat, lowered, outward, W_BEAM)
    # A thin back skin so the rail reads as steel sheet from behind, not a single face.
    sweep(parts, rail_mat, lowered + outward * 0.004, outward, W_BEAM[::-1])
    seg = np.linalg.norm(np.diff(face_pts[:, :2], axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    marks = np.arange(0.0, s[-1] + 1e-6, POST_SPACING)
    for m in marks:
        x = np.interp(m, s, face_pts[:, 0])
        y = np.interp(m, s, face_pts[:, 1])
        z = np.interp(m, s, face_pts[:, 2])
        d = np.interp(m, s, drop)
        if d > 0.45:
            continue
        o = np.array([np.interp(m, s, outward[:, 0]), np.interp(m, s, outward[:, 1]), 0.0])
        o /= np.linalg.norm(o)
        along = np.cross(UP, o)
        top = z + 0.72 - d
        # Spacer block between rail and post, then the post (a 100 x 150 mm section) set 0.9 m into the ground.
        box(parts, post_mat, np.array([x, y, top - 0.17]) + o * 0.13, o * 0.075, along * 0.05, UP * 0.11)
        bottom = z - 0.9
        box(parts, post_mat, np.array([x, y, (top + bottom) / 2]) + o * 0.28, o * 0.075, along * 0.05,
            UP * (top - bottom) / 2)


def railing(parts, mat, pts, ground_z, height=1.1, spacing=2.0, radius=0.03):
    """A tubular railing along a polyline (N x 2): posts every `spacing` metres, a top and a middle rail.
    `ground_z(x, y)` gives the ground under each post."""
    pts = np.asarray(pts, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    n = max(2, int(math.ceil(s[-1] / spacing)) + 1)
    m = np.linspace(0, s[-1], n)
    # Keep the corners as posts too.
    m = np.unique(np.concatenate([m, s]))
    xy = np.column_stack([np.interp(m, s, pts[:, 0]), np.interp(m, s, pts[:, 1])])
    gz = np.array([ground_z(x, y) for x, y in xy])
    for (x, y), z in zip(xy, gz):
        tube(parts, mat, (x, y, foot(x, y, z)), (x, y, z + height), radius * 1.4, 8)
    for frac in (1.0, 0.5):
        for i in range(len(xy) - 1):
            a = (*xy[i], gz[i] + height * frac)
            b = (*xy[i + 1], gz[i + 1] + height * frac)
            tube(parts, mat, a, b, radius, 8, caps=False)
    return xy, gz
