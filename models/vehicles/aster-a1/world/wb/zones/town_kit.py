"""Small mesh kit for the town and forest zones (step 4f, 4g): polygons of any size gathered into one mesh per
kind of thing, so a street of lamp posts is one object, not forty.

Pure numpy until `Buf.object`, which needs bpy. Also road-frame helpers (position, height and heading at a
distance along a road) shared by town.py and forest.py.
"""

import math

import numpy as np


# ---------------------------------------------------------------- road frame

def frame_at(road, s):
    """Centre (N x 2), height (N), unit tangent (N x 2), left normal (N x 2) and half width (N) of a road at
    arc lengths `s`, linear between its 1 m samples (as its mesh is)."""
    s = np.atleast_1d(np.asarray(s, float))
    k = np.interp(s, road.s, np.arange(len(road.s)))
    xy = np.column_stack([np.interp(k, np.arange(len(road.s)), road.xy[:, 0]),
                          np.interp(k, np.arange(len(road.s)), road.xy[:, 1])])
    z = np.interp(s, road.s, road.z)
    t_all = road.tangents()
    t = np.column_stack([np.interp(k, np.arange(len(road.s)), t_all[:, 0]),
                         np.interp(k, np.arange(len(road.s)), t_all[:, 1])])
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    left = np.column_stack([-t[:, 1], t[:, 0]])
    half = np.interp(s, road.s, road.width_at() / 2)
    return xy, z, t, left, half


def surface_z(road, s, offset):
    """Height of the road's own surface (crown, then shoulder) at arc length s and lateral offset (+ left),
    as roads._surface_z draws it."""
    _, zc, _, _, half = frame_at(road, s)
    o = np.abs(np.asarray(offset, float))
    cam = road.kind["camber"]
    beyond = np.maximum(o - half, 0)
    return zc - cam * np.minimum(o, half) - np.where(beyond > 0, 0.02 + 0.04 * beyond, 0.0)


def nearest_s(road, x, y, rows=None):
    """Arc length and signed lateral offset (+ left) of world points relative to a road (brute force, in chunks;
    `rows`, a boolean mask of the road's samples, limits the search)."""
    p = np.column_stack([np.ravel(x), np.ravel(y)])
    cand = np.nonzero(rows)[0] if rows is not None else np.arange(len(road.xy))
    pts = road.xy[cand]
    i = np.empty(len(p), int)
    step = max(1, 4_000_000 // max(len(cand), 1))
    for a in range(0, len(p), step):
        d = ((p[a:a + step, None, :] - pts[None, :, :]) ** 2).sum(axis=2)
        i[a:a + step] = cand[np.argmin(d, axis=1)]
    t = road.tangents()[i]
    rel = p - road.xy[i]
    along = np.einsum("ij,ij->i", rel, t)
    s = road.s[i] + along
    off = rel[:, 0] * -t[:, 1] + rel[:, 1] * t[:, 0]
    return s, off


# ---------------------------------------------------------------- mesh buffer

class Buf:
    """Vertices and polygons (any size), per-loop UVs and a material index per polygon."""

    def __init__(self):
        self.v, self.f, self.uv, self.m = [], [], [], []
        self.n = 0

    def add(self, verts, polys, mat=0, uvs=None):
        """verts (N x 3); polys: list of index lists into verts; uvs: per polygon a list of (u, v) per corner,
        or None to project UVs from x, y (metres)."""
        verts = np.asarray(verts, float)
        base = self.n
        self.v.append(verts)
        self.n += len(verts)
        for k, poly in enumerate(polys):
            self.f.append([base + int(i) for i in poly])
            self.m.append(mat if np.isscalar(mat) else int(mat[k]))
            if uvs is None:
                self.uv.append([verts[i, :2] for i in poly])
            else:
                self.uv.append(uvs[k])
        return base

    def box(self, c, size, yaw=0.0, mat=0, ground=None):
        """A box standing on bottom centre c=(x, y, z). With `ground` (a height), the walls get facade UVs:
        u along the wall, v the height above that ground (the window shader reads them)."""
        sx, sy, sz = size
        corners = np.array([[-sx, -sy, 0], [sx, -sy, 0], [sx, sy, 0], [-sx, sy, 0],
                            [-sx, -sy, 2 * sz], [sx, -sy, 2 * sz], [sx, sy, 2 * sz], [-sx, sy, 2 * sz]]) * 0.5
        ca, sa = math.cos(yaw), math.sin(yaw)
        rot = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
        v = corners @ rot.T + np.asarray(c, float)
        polys = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
        uvs = None
        if ground is not None:
            uvs = [[v[i, :2] for i in polys[0]], [v[i, :2] for i in polys[1]]]
            for wall, length in zip(polys[2:], (sx, sy, sx, sy)):
                a, b = v[wall[0]], v[wall[2]]
                uvs.append([(0.0, a[2] - ground), (length, a[2] - ground), (length, b[2] - ground), (0.0, b[2] - ground)])
        return self.add(v, polys, mat, uvs)

    def cylinder(self, c, r, h, seg=10, mat=0, caps=True):
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
        ring = np.column_stack([np.cos(a) * r + c[0], np.sin(a) * r + c[1]])
        v = np.vstack([np.column_stack([ring, np.full(seg, c[2])]), np.column_stack([ring, np.full(seg, c[2] + h)])])
        polys = [[j, (j + 1) % seg, seg + (j + 1) % seg, seg + j] for j in range(seg)]
        if caps:
            polys.append(list(range(seg, 2 * seg)))
            polys.append(list(range(seg - 1, -1, -1)))
        return self.add(v, polys, mat)

    def segment(self, p0, p1, r, seg=8, mat=0):
        """A thin round bar between two points (lamp arms, rails)."""
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        d = p1 - p0
        L = np.linalg.norm(d)
        d /= L
        up = np.array([0, 0, 1.0]) if abs(d[2]) < 0.9 else np.array([1.0, 0, 0])
        e1 = np.cross(d, up)
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(d, e1)
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
        ring = np.cos(a)[:, None] * e1 * r + np.sin(a)[:, None] * e2 * r
        v = np.vstack([p0 + ring, p1 + ring])
        polys = [[seg + j, seg + (j + 1) % seg, (j + 1) % seg, j] for j in range(seg)]
        return self.add(v, polys, mat)

    def grid(self, verts, mat=0, uvs=None, flip=False):
        """A rows x cols x 3 vertex grid as quads; mat per quad (rows-1 x cols-1) or one value; uvs per vertex."""
        rows, cols = verts.shape[:2]
        r, c = np.meshgrid(np.arange(rows - 1), np.arange(cols - 1), indexing="ij")
        a = (r * cols + c).ravel()
        quads = np.stack([a, a + 1, a + cols + 1, a + cols], axis=1)
        if flip:
            quads = quads[:, ::-1]
        flat = verts.reshape(-1, 3)
        uv_loops = None
        if uvs is not None:
            puv = uvs.reshape(-1, 2)
            uv_loops = [puv[q] for q in quads]
        m = mat if np.isscalar(mat) else np.asarray(mat).ravel()
        return self.add(flat, quads.tolist(), m, uv_loops)

    def object(self, name, coll, mats, smooth=False):
        import bpy
        if not self.f:
            return None
        verts = np.ascontiguousarray(np.vstack(self.v), dtype=np.float32)
        sizes = np.array([len(f) for f in self.f], dtype=np.int32)
        loops = np.ascontiguousarray(np.concatenate([np.asarray(f, np.int32) for f in self.f]))
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(verts))
        me.vertices.foreach_set("co", verts.ravel())
        me.loops.add(len(loops))
        me.loops.foreach_set("vertex_index", loops)
        me.polygons.add(len(sizes))
        me.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32))
        uv = np.concatenate([np.asarray(u, float).reshape(-1, 2) for u in self.uv]).astype(np.float32)
        layer = me.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", uv.ravel())
        me.polygons.foreach_set("material_index", np.asarray(self.m, np.int32))
        me.update(calc_edges=True)
        me.polygons.foreach_set("use_smooth", np.full(len(sizes), smooth))
        obj = bpy.data.objects.new(name, me)
        for m in mats:
            me.materials.append(m)
        coll.objects.link(obj)
        return obj


def up_facing(verts, poly):
    """True if a polygon's normal points up (counter-clockwise seen from above)."""
    p = np.asarray(verts)[poly]
    n = np.cross(p[1] - p[0], p[2] - p[0])
    return n[2] >= 0
