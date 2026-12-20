"""Helpers shared by the pothole lane and the rock garden (zones 3 and 4): a road's surface rebuilt finer than
roads.py makes it, so tyre-scale shapes (potholes, ruts) can be cut into the very mesh the car is drawn on;
triangle-soup accumulators for props; a few material and text helpers.

The cross-section is roads.py's exactly (crown, camber, shoulder, skirt), so a rebuilt road looks and
measures the same as before, only with more vertices. Pure numpy except where a function says it uses bpy.
"""

import math

import numpy as np

from .. import roads

SKIRT = roads.SKIRT  # the edge skirt drops out of sight under the ground


# ---------------------------------------------------------------- a road's frame

class Frame:
    """A road's centreline as a continuous function of arc length s: point, height, tangent, left normal,
    half width. Between the road's 1 m samples everything is linear, as roads.json is read."""

    def __init__(self, road):
        self.road = road
        self.s = road.s
        self.xy = road.xy
        self.zc = road.z
        self.t = road.tangents()
        self.half = road.width_at() / 2
        self.cam = road.kind["camber"]
        self.sh = road.kind["shoulder"]
        self.length = float(road.s[-1])

    def at(self, s):
        s = np.asarray(s, float)
        x = np.interp(s, self.s, self.xy[:, 0])
        y = np.interp(s, self.s, self.xy[:, 1])
        tx = np.interp(s, self.s, self.t[:, 0])
        ty = np.interp(s, self.s, self.t[:, 1])
        n = np.maximum(np.hypot(tx, ty), 1e-9)
        tx, ty = tx / n, ty / n
        return (np.stack([x, y], -1), np.interp(s, self.s, self.zc), np.stack([tx, ty], -1),
                np.stack([-ty, tx], -1), np.interp(s, self.s, self.half))

    def point(self, s, o):
        """World xy of (s along, o to the left)."""
        c, _, _, left, _ = self.at(s)
        return c + left * np.asarray(o, float)[..., None]

    def z(self, s, o):
        """Height of the road's surface (carriageway or shoulder) at (s, o): roads._surface_z."""
        _, zc, _, _, half = self.at(s)
        a = np.abs(np.asarray(o, float))
        beyond = np.maximum(a - half, 0)
        return zc - self.cam * np.minimum(a, half) - np.where(beyond > 0, 0.02 + 0.04 * beyond, 0.0)

    def heading(self, s):
        _, _, t, _, _ = self.at(s)
        return np.arctan2(t[..., 1], t[..., 0])

    def local(self, xy, s_guess):
        """(s, o) of world points near s_guess: projected onto the centreline, refined three times."""
        p = np.asarray(xy, float)
        s = np.broadcast_to(np.asarray(s_guess, float), p.shape[:-1]).copy()
        for _ in range(3):
            c, _, t, _, _ = self.at(s)
            s = s + np.sum((p - c) * t, -1)
        c, _, t, left, _ = self.at(s)
        return s, np.sum((p - c) * left, -1)


# ---------------------------------------------------------------- the surface ribbon

class Ribbon:
    """The road's surface as a grid: rows at `rows` (arc lengths), columns at `units` (fractions of the half
    width, -1 right edge .. +1 left edge, must include -1, 0, 1), plus the shoulder edge and the skirt on each side
    as roads.carriageway makes them. Grid cells can be cut out and replaced by patches that share their border."""

    def __init__(self, frame, rows, units):
        self.frame = frame
        self.rows = np.asarray(rows, float)
        units = np.asarray(units, float)
        c, zc, _, left, half = frame.at(self.rows)
        sh = frame.sh
        off = half[:, None] * units[None, :]
        cols = [off]
        if sh > 0:
            cols = [-(half + sh)[:, None], off, (half + sh)[:, None]]
        lo_cols, hi_cols = roads.verge_offsets((half + sh)[:, None])
        self.offsets = np.hstack(lo_cols + cols + hi_cols)
        self.n, self.m = self.offsets.shape
        self.first = roads.SIDE + (1 if sh > 0 else 0)  # column index of the carriageway's right edge
        self.last = self.m - 1 - self.first  # and its left edge
        z = roads.verge_z(frame.z(np.repeat(self.rows[:, None], self.m, 1), self.offsets))
        xy = c[:, None, :] + left[:, None, :] * self.offsets[..., None]
        self.verts = np.concatenate([xy, z[..., None]], -1).reshape(-1, 3)
        self.cut = np.zeros((self.n - 1, self.m - 1), bool)
        self.extra_v = []  # patch vertices, appended after the grid's
        self.extra_t = []  # patch triangles (global vertex indices) and their material
        self.extra_m = []
        self.extra_uv = []

    def index(self, i, j):
        return i * self.m + j

    def row_of(self, s):
        return int(np.clip(np.searchsorted(self.rows, s) - 1, 0, self.n - 2))

    def add_vertices(self, v, uv):
        base = len(self.verts) + sum(len(x) for x in self.extra_v)
        self.extra_v.append(np.asarray(v, float))
        self.extra_uv.append(np.asarray(uv, float))
        return base + np.arange(len(v))

    def add_triangles(self, tris, material):
        tris = np.asarray(tris, np.int64).reshape(-1, 3)
        self.extra_t.append(tris)
        self.extra_m.append(np.full(len(tris), material))

    def boundary(self, i0, i1, j0, j1):
        """Grid vertex indices round the cells i0..i1-1, j0..j1-1, anticlockwise seen from above."""
        ring = [self.index(i, j0) for i in range(i0, i1)]
        ring += [self.index(i1, j) for j in range(j0, j1)]
        ring += [self.index(i, j1) for i in range(i1, i0, -1)]
        ring += [self.index(i0, j) for j in range(j1, j0, -1)]
        return np.array(ring)

    def all_verts(self):
        return np.vstack([self.verts] + self.extra_v) if self.extra_v else self.verts

    def all_uv(self):
        grid_uv = np.column_stack([self.offsets.ravel(), np.repeat(self.rows, self.m)])
        return np.vstack([grid_uv] + self.extra_uv) if self.extra_uv else grid_uv

    def triangles(self, materials_of_cells):
        """Every triangle: the grid's uncut cells (material per cell from `materials_of_cells`), then patches."""
        i, j = np.nonzero(~self.cut)
        a = self.index(i, j)
        b = self.index(i, j + 1)
        c = self.index(i + 1, j + 1)
        d = self.index(i + 1, j)
        mat = materials_of_cells[i, j]
        tris = np.vstack([np.column_stack([a, b, c]), np.column_stack([a, c, d])])
        mats = np.concatenate([mat, mat])
        if self.extra_t:
            tris = np.vstack([tris] + self.extra_t)
            mats = np.concatenate([mats] + self.extra_m)
        return tris, mats

    def cell_materials(self, carriage=0, shoulder=1):
        j = np.arange(self.m - 1)
        on = (j >= self.first) & (j < self.last)
        return np.broadcast_to(np.where(on, carriage, shoulder), (self.n - 1, self.m - 1)).copy()


def strip_between(outer, outer_ang, inner, inner_ang):
    """Triangles joining two closed loops round a common centre (vertex indices with their polar angles), each
    loop anticlockwise; the loops may have different numbers of points."""
    def rot(idx, ang):
        ang = np.mod(ang, 2 * math.pi)
        k = int(np.argmin(ang))
        idx, ang = np.roll(idx, -k), np.roll(ang, -k)
        ang = np.unwrap(ang)
        return list(idx) + [idx[0]], list(ang) + [ang[0] + 2 * math.pi]

    A, aa = rot(np.asarray(outer), np.asarray(outer_ang))
    B, bb = rot(np.asarray(inner), np.asarray(inner_ang))
    P, M = len(A) - 1, len(B) - 1
    i = j = 0
    tris = []
    while i < P or j < M:
        if j == M or (i < P and aa[i + 1] <= bb[j + 1]):
            tris.append([A[i], A[i + 1], B[j]])
            i += 1
        else:
            tris.append([A[i], B[j + 1], B[j]])
            j += 1
    return np.array(tris)


def rings_mesh(ring_count, per_ring, centre=True):
    """Triangles of concentric loops of `per_ring` points (loop 0 outermost), optionally closed by a centre
    vertex after the last loop. Vertex index = loop * per_ring + k."""
    tris = []
    for r in range(ring_count - 1):
        for k in range(per_ring):
            k1 = (k + 1) % per_ring
            a, b = r * per_ring + k, r * per_ring + k1
            c, d = (r + 1) * per_ring + k1, (r + 1) * per_ring + k
            tris += [[a, b, c], [a, c, d]]
    if centre:
        cv = ring_count * per_ring
        last = (ring_count - 1) * per_ring
        for k in range(per_ring):
            tris.append([last + k, last + (k + 1) % per_ring, cv])
    return np.array(tris)


def orient_up(verts, tris):
    """Turns every triangle to face up (+Z): surfaces seen from above."""
    v = verts[tris]
    nz = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])[:, 2]
    tris = tris.copy()
    tris[nz < 0] = tris[nz < 0][:, ::-1]
    return tris


def orient_out(verts, tris, centre):
    """Turns every triangle of a closed convex-ish solid to face away from `centre`."""
    v = verts[tris]
    n = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    out = np.sum(n * (v.mean(1) - centre), 1) < 0
    tris = tris.copy()
    tris[out] = tris[out][:, ::-1]
    return tris


# ---------------------------------------------------------------- props as triangle soups

class Parts:
    """Triangles collected from many small parts, made into one mesh (one object per kind of thing)."""

    def __init__(self):
        self.v, self.t, self.m, self.uv, self.bright = [], [], [], [], []
        self.count = 0

    def add(self, verts, tris, material=0, uv=None, bright=1.0):
        """`uv`: N x 2, else world xy; `bright`: per vertex, how bright the game draws it there (bake_ground.py)."""
        verts = np.asarray(verts, float)
        self.uv.append(verts[:, :2] if uv is None else np.asarray(uv, float))
        self.bright.append(np.broadcast_to(np.asarray(bright, float), (len(verts),)))
        tris = np.asarray(tris, np.int64).reshape(-1, 3)
        self.v.append(verts)
        self.t.append(tris + self.count)
        self.m.append(np.broadcast_to(np.asarray(material), (len(tris),)).astype(np.int32))
        self.count += len(verts)

    def box(self, centre, size, yaw=0.0, material=0, rot=None):
        """A box: centre (x, y, z of its middle), size (sx, sy, sz), turned by yaw (or a 3x3 matrix)."""
        sx, sy, sz = np.asarray(size, float) / 2
        corners = np.array([[x, y, z] for z in (-sz, sz) for y in (-sy, sy) for x in (-sx, sx)])
        if rot is None:
            ca, sa = math.cos(yaw), math.sin(yaw)
            rot = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
        v = corners @ np.asarray(rot).T + centre
        quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
        tris = np.array([[q[0], q[1], q[2]] for q in quads] + [[q[0], q[2], q[3]] for q in quads])
        self.add(v, orient_out(v, tris, np.asarray(centre, float)), material)

    def empty(self):
        return self.count == 0

    def arrays(self):
        return np.vstack(self.v), np.vstack(self.t), np.concatenate(self.m)

    def make(self, name, coll, materials, smooth=False, uv=None):
        """The object (uses bpy). UVs in metres: those given with each part unless `uv` (N x 2 per vertex) is."""
        from .. import scene
        v, t, m = self.arrays()
        uvv = np.vstack(self.uv) if uv is None else uv
        me = scene.make_mesh(name.lower(), v, t, scene.loop_values(uvv, t), m, smooth=smooth)
        b = np.concatenate(self.bright)
        if (b != 1).any():
            scene.point_color(me, "wb_bright", np.repeat(b[:, None], 4, 1))
        return scene.add_object(name, me, coll, materials)


def prism(poly, y0, y1):
    """A flat shape (N x 2 points in the local XZ plane, anticlockwise seen from -Y) extruded from y0 to y1 along
    local Y. Returns verts, tris (faces fanned from point 0, so the shape must be convex)."""
    poly = np.asarray(poly, float)
    n = len(poly)
    front = np.column_stack([poly[:, 0], np.full(n, y0), poly[:, 1]])
    back = np.column_stack([poly[:, 0], np.full(n, y1), poly[:, 1]])
    v = np.vstack([front, back])
    tris = [[0, k + 1, k] for k in range(1, n - 1)] + [[n, n + k, n + k + 1] for k in range(1, n - 1)]
    for k in range(n):
        k1 = (k + 1) % n
        tris += [[k, k1, n + k1], [k, n + k1, n + k]]
    c = np.array([poly[:, 0].mean(), (y0 + y1) / 2, poly[:, 1].mean()])
    return v, orient_out(v, np.array(tris), c)


def place(verts, yaw, at):
    """Local (X right, Y away from the viewer, Z up) to world: turned by yaw about Z, moved to `at`."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    rot = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
    return np.asarray(verts, float) @ rot.T + np.asarray(at, float)


def facing_yaw(direction):
    """The yaw that turns a sign's face (local -Y) toward `direction` (a 2-D vector in the world)."""
    return math.atan2(direction[1], direction[0]) + math.pi / 2


def text_mesh(body, size, coll, y=0.0, align="CENTER"):
    """Flat text as triangles in the local XZ plane, read from -Y (uses bpy: a font object made into a mesh,
    then removed). Returns verts, tris, and its width."""
    import bpy
    curve = bpy.data.curves.new("wb_tmp_text", "FONT")
    curve.body = body
    curve.size = size
    curve.align_x = align
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new("wb_tmp_text", curve)
    coll.objects.link(obj)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    v = np.array([vx.co[:] for vx in me.vertices], float).reshape(-1, 3)
    t = np.array([tri.vertices[:] for tri in me.loop_triangles], np.int64).reshape(-1, 3)
    ev.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)
    # Font X right, Y up, normal +Z  ->  local X right, Z up, normal -Y.
    out = np.column_stack([v[:, 0], np.full(len(v), y) - v[:, 2], v[:, 1]])
    width = float(np.ptp(v[:, 0])) if len(v) else 0.0
    # The font's triangles face +Z; after the turn they face -Y. Keep them facing the reader.
    tri_v = out[t]
    ny = np.cross(tri_v[:, 1] - tri_v[:, 0], tri_v[:, 2] - tri_v[:, 0])[:, 1]
    t[ny > 0] = t[ny > 0][:, ::-1]
    return out, t, width


# ---------------------------------------------------------------- materials

def tinted(mats, base, name, scale, rough_add=0.0, saturation=None, box=False):
    """A material made from surface `base`'s texture group (WB_Tex_<base>, as materials.library left it), its
    colour multiplied by the surface's tone and by `scale` (a grey level or an RGB), optionally desaturated,
    its roughness raised (uses bpy). Nothing is downloaded or rebuilt.

    Built afresh rather than copied: materials.texture_group() deletes and remakes a surface's group whenever
    that surface is built again (paint() rebuilds asphalt's, the terrain rebuilds dirt's), which leaves the
    library's first material for that surface (WB_asphalt, WB_dirt, WB_pavement) with an empty group node."""
    import bpy
    from .. import surfaces
    old = bpy.data.materials.get(name)
    if old is not None:
        bpy.data.materials.remove(old)
    surface = mats[base].get("surface", base) if mats and base in mats else base
    group = bpy.data.node_groups[f"WB_Tex_{surface}"]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    node = nt.nodes.new("ShaderNodeGroup")
    node.node_tree = group
    nt.links.new(coord.outputs["Object" if box else "UV"], node.inputs["Vector"])
    colour = node.outputs["Color"]
    if saturation is not None:
        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.inputs["Saturation"].default_value = saturation
        nt.links.new(colour, hsv.inputs["Color"])
        colour = hsv.outputs["Color"]
    tone = surfaces.TONE.get(surface, (1.0, 0.0))
    rgb = np.array((scale, scale, scale) if np.isscalar(scale) else scale, float) * tone[0]
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    mul.inputs[7].default_value = (*rgb, 1.0)
    nt.links.new(colour, mul.inputs[6])
    nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    add.use_clamp = True
    add.inputs[1].default_value = rough_add + tone[1]
    nt.links.new(node.outputs["Roughness"], add.inputs[0])
    nt.links.new(add.outputs[0], bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(node.outputs["Normal"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    mat["surface"] = surface
    mat["surface_id"] = surfaces.SURFACES[surface]["id"] if surface in surfaces.SURFACES else 0
    return mat


def replace_mesh(obj, mesh, materials):
    """Swaps an object's mesh for a new one (uses bpy), keeping the object, its name and custom properties."""
    import bpy
    old = obj.data
    obj.data = mesh
    for m in materials:
        mesh.materials.append(m)
    if isinstance(old, bpy.types.Mesh) and old.users == 0:
        bpy.data.meshes.remove(old)
