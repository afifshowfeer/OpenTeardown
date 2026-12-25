"""Shape helpers for the Titan's detailed model (the looks pass): bmesh in, bmesh out, in the truck's frame (X left, Y up,
Z forward; T() turns a truck point into Blender's Z-up frame, as build.py's T does).

Plain shapes (bevelled boxes, prisms from a side profile, rounded-rectangle plates, revolved profiles) and the operations
that join them (booleans through a temporary object's modifier, shelling). Nothing here knows about the truck's parts.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector


def T(x, y, z):
    return Vector((x, -z, y))


def TD(x, y, z):
    return Vector((x, -z, y))


# ---- Joining and operations -----------------------------------------------------------------------------------------------


def join(dst, *srcs):
    """Appends bmeshes to `dst` (freeing them); returns dst."""
    for src in srcs:
        if src is None:
            continue
        me = bpy.data.meshes.new("_join")
        src.to_mesh(me)
        src.free()
        dst.from_mesh(me)
        bpy.data.meshes.remove(me)
    return dst


def copy(bm):
    me = bpy.data.meshes.new("_copy")
    bm.to_mesh(me)
    out = bmesh.new()
    out.from_mesh(me)
    bpy.data.meshes.remove(me)
    return out


SLOTS = 8  # material slots a shape may use (face.material_index)


def set_material(bm, index):
    for f in bm.faces:
        f.material_index = index
    return bm


def boolean(a, b, op="DIFFERENCE", self_overlap=True):
    """`a` minus (or union, or intersect) `b`, both closed bmeshes; frees both and returns the result. Exact solver."""
    scene = bpy.context.scene
    objs = []
    for name, bm in (("_bool_a", a), ("_bool_b", b)):
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for _ in range(SLOTS):
            me.materials.append(None)  # so faces keep their material index through the boolean
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
        objs.append(o)
    oa, ob = objs
    mod = oa.modifiers.new("bool", "BOOLEAN")
    mod.object = ob
    mod.operation = op
    mod.solver = "EXACT"
    mod.use_self = self_overlap
    mod.use_hole_tolerant = True
    mod.material_mode = "INDEX"
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    out = bmesh.new()
    out.from_object(oa, dg)
    for o in objs:
        me = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.meshes.remove(me)
    return out


def shell(bm, thickness):
    """Makes a closed surface a hollow skin `thickness` thick, inward."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thickness)  # bmesh's solidify grows against the normals
    # No recalc here: a closed surface solidifies into two shells, and recalc would turn the inner one outward too, so the
    # booleans would take the whole inside for solid (a door cut left a wall across the doorway).
    return bm


def bevel(bm, offset, segments=3, edges=None, profile=0.5):
    """Rounds `edges` (all by default) to `offset`."""
    edges = list(bm.edges) if edges is None else edges
    bmesh.ops.bevel(bm, geom=edges, offset=offset, offset_type="OFFSET", profile_type="SUPERELLIPSE", segments=segments,
                    profile=profile, affect="EDGES", clamp_overlap=True)
    return bm


def transform(bm, matrix):
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    return bm


def smooth_by_angle(me, degrees=35):
    """Smooth shading where faces meet at less than `degrees`, flat (split) at sharper edges."""
    for p in me.polygons:
        p.use_smooth = True
    limit = math.radians(degrees)
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()


# ---- Plain shapes ------------------------------------------------------------------------------------------------------------


def box(sx, sy, sz, at=(0, 0, 0), bm=None):
    """A box of truck sizes (across, up, along) centred on truck point `at`."""
    bm = bm or bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(T(*at)) @ Matrix.Diagonal((sx, sz, sy, 1)))
    return bm


def rounded_box(sx, sy, sz, at=(0, 0, 0), r=0.02, segments=2, bm=None):
    """A box with every edge rounded to r."""
    tmp = box(sx, sy, sz, at)
    bevel(tmp, min(r, sx / 2.01, sy / 2.01, sz / 2.01), segments)
    return join(bm, tmp) if bm is not None else tmp


def prism(profile, x0, x1, bm=None):
    """A solid from a side profile [(z, y), ...] (a closed polygon in the truck's Z-Y plane), from x0 to x1 across."""
    tmp = bmesh.new()
    a = [tmp.verts.new(T(x0, y, z)) for z, y in profile]
    b_ = [tmp.verts.new(T(x1, y, z)) for z, y in profile]
    n = len(profile)
    tmp.faces.new(a)
    tmp.faces.new(list(reversed(b_)))
    for i in range(n):
        tmp.faces.new((a[i], a[(i + 1) % n], b_[(i + 1) % n], b_[i]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return join(bm, tmp) if bm is not None else tmp


def frame_at(origin, u, v):
    """A matrix whose local X, Y, Z are truck directions u, v and u × v (its normal), at truck point `origin`."""
    U, V = TD(*u).normalized(), TD(*v).normalized()
    N = U.cross(V).normalized()
    V = N.cross(U).normalized()
    m = Matrix((U, V, N)).transposed().to_4x4()
    m.translation = T(*origin)
    return m


def rounded_rect(w, h, r, segments=4):
    """A rounded rectangle's outline (u, v), centred, counter-clockwise."""
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4)
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(segments + 1):
            a = math.radians(a0 + 90 * k / segments)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def plate(outline, depth, matrix, bm=None, offset=0.0):
    """An outline [(u, v), ...] extruded `depth` along local Z (from offset - depth/2 to offset + depth/2), placed by `matrix`."""
    tmp = bmesh.new()
    lo = [tmp.verts.new((u, v, offset - depth / 2)) for u, v in outline]
    hi = [tmp.verts.new((u, v, offset + depth / 2)) for u, v in outline]
    n = len(outline)
    tmp.faces.new(list(reversed(lo)))
    tmp.faces.new(hi)
    for i in range(n):
        tmp.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    transform(tmp, matrix)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return join(bm, tmp) if bm is not None else tmp


def frame_ring(outer, inner, depth, matrix, bm=None, offset=0.0):
    """A flat ring between two outlines of the same vertex count (a window's rubber, a lamp's bezel)."""
    tmp = bmesh.new()
    n = len(outer)
    rings = []
    for z in (offset - depth / 2, offset + depth / 2):
        rings.append(([tmp.verts.new((u, v, z)) for u, v in outer], [tmp.verts.new((u, v, z)) for u, v in inner]))
    (o0, i0), (o1, i1) = rings
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((o1[i], o1[j], i1[j], i1[i]))
        tmp.faces.new((o0[j], o0[i], i0[i], i0[j]))
        tmp.faces.new((o0[i], o0[j], o1[j], o1[i]))
        tmp.faces.new((i0[j], i0[i], i1[i], i1[j]))
    transform(tmp, matrix)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return join(bm, tmp) if bm is not None else tmp


def cylinder(p0, p1, r, segments=16, bm=None, r1=None, cap=True):
    """A cylinder (or a cone, with r1) between two truck points."""
    bm = bm or bmesh.new()
    a, b_ = T(*p0), T(*p1)
    d = b_ - a
    m = Matrix.Translation((a + b_) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=segments, radius1=r, radius2=r if r1 is None else r1, depth=d.length, matrix=m)
    return bm


def revolve(profile, segments, matrix, bm=None, closed=False):
    """Revolves [(radius, axial), ...] about local Z, placed by `matrix`. Ends on the axis close themselves."""
    tmp = bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        rings.append([tmp.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in profile])
    n = len(profile)
    for i in range(segments):
        r0, r1 = rings[i], rings[(i + 1) % segments]
        for j in range(n - 1):
            if profile[j][0] < 1e-6 and profile[j + 1][0] < 1e-6:
                continue
            quad = [r0[j], r1[j], r1[j + 1], r0[j + 1]]
            try:
                tmp.faces.new(quad)
            except ValueError:
                pass
    bmesh.ops.remove_doubles(tmp, verts=tmp.verts[:], dist=1e-6)
    transform(tmp, matrix)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return join(bm, tmp) if bm is not None else tmp


def axis_matrix(at, direction):
    """Local Z along truck `direction`, at truck point `at`."""
    m = TD(*direction).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    m.translation = T(*at)
    return m


def capsule_tank(p0, p1, r, segments=24, dome=0.35, bm=None):
    """A tank between truck points p0 and p1: a cylinder with domed ends (dome: the ends' depth over r)."""
    a, b_ = Vector(p0), Vector(p1)
    length = (b_ - a).length
    d = dome * r
    prof = [(0.0, 0.0)]
    for k in range(1, 6):
        t = k / 5
        prof.append((r * math.sin(t * math.pi / 2), d * (1 - math.cos(t * math.pi / 2))))
    prof.append((r, length - d))
    for k in range(4, -1, -1):
        t = k / 5
        prof.append((r * math.sin(t * math.pi / 2), length - d * (1 - math.cos(t * math.pi / 2))))
    prof = [(rr, z) for rr, z in prof]
    prof[-1] = (0.0, length)
    return revolve(prof, segments, axis_matrix(tuple(a), tuple(b_ - a)), bm)


def torus(r, tube, matrix, segments=32, tube_segments=8, bm=None):
    tmp = bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        rings.append([tmp.verts.new(((r + tube * math.cos(2 * math.pi * j / tube_segments)) * math.cos(a),
                                     (r + tube * math.cos(2 * math.pi * j / tube_segments)) * math.sin(a),
                                     tube * math.sin(2 * math.pi * j / tube_segments))) for j in range(tube_segments)])
    for i in range(segments):
        r0, r1 = rings[i], rings[(i + 1) % segments]
        for j in range(tube_segments):
            tmp.faces.new((r0[j], r1[j], r1[(j + 1) % tube_segments], r0[(j + 1) % tube_segments]))
    transform(tmp, matrix)
    return join(bm, tmp) if bm is not None else tmp


def bolt_ring(n, radius, head_r, head_h, matrix, bm=None, start=0.0, sides=6):
    """n hex heads on a circle in local XY, standing out along local Z, placed by `matrix`."""
    tmp = bmesh.new()
    for k in range(n):
        a = start + 2 * math.pi * k / n
        m = Matrix.Translation((radius * math.cos(a), radius * math.sin(a), head_h / 2))
        bmesh.ops.create_cone(tmp, cap_ends=True, segments=sides, radius1=head_r, radius2=head_r, depth=head_h, matrix=m)
    transform(tmp, matrix)
    return join(bm, tmp) if bm is not None else tmp


def tube_path(points, r, segments=8, bm=None):
    """A pipe through truck points (air lines, hoses): a cylinder per leg and a ball at each bend."""
    bm = bm or bmesh.new()
    for p, q in zip(points, points[1:]):
        cylinder(p, q, r, segments, bm, cap=False)
    for p in points[1:-1]:
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(4, segments // 2), radius=r, matrix=Matrix.Translation(T(*p)))
    return bm
