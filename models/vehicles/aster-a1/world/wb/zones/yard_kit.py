"""Small building blocks shared by the yard and skid pad zones: a mesh buffer that merges many simple parts
into one object per kind (so a hundred cones are one object, not a hundred), primitives (boxes, beams,
lathed shapes), text turned into mesh, and the few flat materials these zones add.

Uses bpy: import it only from a zone's build(), never at module level (check.py imports the zones too).
"""

import math

import bpy
import numpy as np

from .. import materials, scene


class Buf:
    """Vertices and faces (any number of corners) gathered from many parts, with a material slot per face."""

    def __init__(self):
        self.verts, self.faces, self.mat = [], [], []
        self.n = 0

    def add(self, verts, faces, mat=0):
        verts = np.asarray(verts, float).reshape(-1, 3)
        for f in faces:
            self.faces.append([int(i) + self.n for i in f])
            self.mat.append(mat)
        self.verts.append(verts)
        self.n += len(verts)

    def object(self, name, coll, mats, smooth=False, uv="xy"):
        """One object from everything added. UVs in metres: planar from above (`xy`) or per face from its
        dominant axis (`box`), so textures and paint sit at their real size."""
        if not self.faces:
            return None
        v = np.vstack(self.verts)
        me = bpy.data.meshes.new(name)
        me.from_pydata(v.tolist(), [], self.faces)
        layer = me.uv_layers.new(name="UVMap")
        loops = np.zeros(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", loops)
        p = v[loops]
        if uv == "box":
            normals = np.zeros(len(me.polygons) * 3)
            me.polygons.foreach_get("normal", normals)
            normals = np.abs(normals.reshape(-1, 3))
            start = np.zeros(len(me.polygons), np.int32)
            total = np.zeros(len(me.polygons), np.int32)
            me.polygons.foreach_get("loop_start", start)
            me.polygons.foreach_get("loop_total", total)
            axis = np.repeat(np.argmax(normals, axis=1), total)
            u = np.where(axis == 0, p[:, 1], p[:, 0])
            w = np.where(axis == 2, p[:, 1], p[:, 2])
            uvs = np.column_stack([u, w])
        else:
            uvs = p[:, :2]
        layer.data.foreach_set("uv", uvs.astype(np.float32).ravel())
        me.polygons.foreach_set("material_index", np.asarray(self.mat, np.int32))
        me.polygons.foreach_set("use_smooth", np.full(len(self.faces), smooth))
        me.update(calc_edges=True)
        return scene.add_object(name, me, coll, mats)


# ---------------------------------------------------------------- primitives (vertices, faces)

BOX_FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]


def box(c, size, yaw=0.0):
    """A box standing on `c` (bottom centre), size (sx, sy, sz), turned `yaw` about Z."""
    sx, sy, sz = size
    k = np.array([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], float)
    k *= [sx / 2, sy / 2, sz]
    ca, sa = math.cos(yaw), math.sin(yaw)
    k = k @ np.array([[ca, sa, 0], [-sa, ca, 0], [0, 0, 1]])
    return k + np.asarray(c, float), BOX_FACES


def beam(p0, p1, w, h):
    """A rectangular bar from p0 to p1 (any direction), w wide and h tall across it."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    d = p1 - p0
    u = d / np.linalg.norm(d)
    side = np.cross(u, [0, 0, 1.0])
    if np.linalg.norm(side) < 1e-6:  # a vertical bar
        side = np.array([1.0, 0, 0])
    side /= np.linalg.norm(side)
    up = np.cross(side, u)
    corners = []
    for p in (p0, p1):
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            corners.append(p + side * a * w / 2 + up * b * h / 2)
    return np.array(corners), [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]


def lathe(profile, c, segments=24, close=True):
    """A shape turned about a vertical axis through c from (radius, height) points, bottom to top."""
    a = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    verts = []
    for r, z in profile:
        verts.extend(np.column_stack([c[0] + r * np.cos(a), c[1] + r * np.sin(a), np.full(segments, c[2] + z)]))
    faces = []
    for i in range(len(profile) - 1):
        for j in range(segments):
            j1 = (j + 1) % segments
            faces.append([i * segments + j, i * segments + j1, (i + 1) * segments + j1, (i + 1) * segments + j])
    if close:
        last = (len(profile) - 1) * segments
        faces.append(list(range(last, last + segments)))
        faces.append(list(range(segments))[::-1])
    return np.array(verts), faces


def cylinder(c, r, h, segments=12):
    return lathe([(r, 0.0), (r, h)], c, segments)


_TEXT = {}


def text(s, size):
    """A string as flat mesh in its own plane (x right, y up, centred), as (verts N x 2, faces)."""
    key = (s, size)
    if key in _TEXT:
        return _TEXT[key]
    cu = bpy.data.curves.new("wb_text", "FONT")
    cu.body = s
    cu.size = size
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new("wb_text", cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    v = np.array([vt.co[:2] for vt in me.vertices], float)
    f = [list(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    bpy.data.meshes.remove(me)
    _TEXT[key] = (v, f)
    return v, f


def place_text(s, size, origin, right, up):
    """Text placed in 3-D: its x along `right`, its y along `up`, centred on `origin`. Faces point along
    right x up, so pass the directions as seen by the reader."""
    v2, f = text(s, size)
    o, r, u = (np.asarray(a, float) for a in (origin, right, up))
    return o + v2[:, :1] * r + v2[:, 1:2] * u, f


# ---------------------------------------------------------------- materials

def ribbed(name, colour, period=0.2, axis="Z", roughness=0.45, metallic=0.6, strength=0.5):
    """Profiled sheet metal: flat colour with ribs from a wave texture (cladding, roofs, roller doors)."""
    mat = materials.flat(name, colour, roughness, metallic)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs[0])
    wave = nt.nodes.new("ShaderNodeMath")
    wave.operation = "SINE"
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = 2 * math.pi / period
    nt.links.new(sep.outputs[{"X": 0, "Y": 1, "Z": 2}[axis]], mul.inputs[0])
    nt.links.new(mul.outputs[0], wave.inputs[0])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(wave.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def cast_concrete(name, colour=(0.40, 0.40, 0.385)):
    """Smooth cast concrete (walls, ramp sides): a flat colour mottled by noise, with faint shuttering lines."""
    mat = materials.flat(name, colour, 0.85)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.3
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value = 0.82
    ramp.inputs["To Max"].default_value = 1.12
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs[6].default_value = (*colour, 1.0)
    nt.links.new(ramp.outputs["Result"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def tinted(base, name, attribute):
    """A copy of a texture material whose colour is multiplied by a per-vertex colour attribute (slab tones)."""
    old = bpy.data.materials.get(name)
    if old:  # from the last build in a live Blender: the copy would be called name.001, in the export too
        bpy.data.materials.remove(old)
    mat = base.copy()
    mat.name = name
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    link = next(l for l in nt.links if l.to_socket == bsdf.inputs["Base Color"])
    src = link.from_socket
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = attribute
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    nt.links.new(src, mix.inputs[6])
    nt.links.new(attr.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    return mat


def library(ctx):
    """The zones' own materials, added to ctx.mats once per build."""
    m = ctx.mats
    if "yk_steel" in m:
        return m
    res = ctx.opts.get("res", "2k") if ctx.opts else "2k"
    m["yk_paint_yellow"] = materials.paint("WB_yk_paint_yellow", (0.75, 0.55, 0.05), on="concrete", res=res)
    m["yk_paint_white_c"] = materials.paint("WB_yk_paint_white_c", (0.8, 0.8, 0.76), on="concrete", res=res)
    m["yk_paint_white"] = m["line_white"]
    m["yk_paint_black"] = materials.flat("WB_yk_paint_black", (0.03, 0.03, 0.03), 0.6)
    m["yk_tyre_mark"] = materials.flat("WB_yk_tyre_mark", (0.022, 0.022, 0.022), 0.6)
    m["yk_concrete_box"] = materials.pbr("concrete", res, name="WB_yk_concrete_box", variation=0.08, box=True)
    m["yk_wall"] = cast_concrete("WB_yk_wall")
    m["yk_slab"] = tinted(m["concrete"], "WB_yk_slab", "wb_tone")
    m["yk_joint"] = materials.flat("WB_yk_joint", (0.05, 0.05, 0.048), 0.8)
    m["yk_cladding"] = ribbed("WB_yk_cladding", (0.20, 0.30, 0.36), 0.2, "X", 0.5, 0.5)
    m["yk_cladding_y"] = ribbed("WB_yk_cladding_y", (0.20, 0.30, 0.36), 0.2, "Y", 0.5, 0.5)
    m["yk_roof"] = ribbed("WB_yk_roof", (0.30, 0.31, 0.32), 0.25, "X", 0.4, 0.6)
    m["yk_roller"] = ribbed("WB_yk_roller", (0.55, 0.56, 0.56), 0.08, "Z", 0.35, 0.8, 0.8)
    m["yk_trim"] = materials.flat("WB_yk_trim", (0.75, 0.75, 0.73), 0.4, 0.2)
    # Lit from inside by night (worldLamps.ts WINDOWS, which holds it dark by day); its emission also keeps it out of
    # the export's shared plain material, so the page can find it.
    m["yk_glass"] = materials.flat("WB_yk_glass", (0.02, 0.025, 0.03), 0.08, 0.0, emission=(1.0, 0.8, 0.55))
    m["yk_steel"] = materials.flat("WB_yk_steel", (0.55, 0.56, 0.57), 0.35, 1.0)
    m["yk_dark_steel"] = materials.flat("WB_yk_dark_steel", (0.08, 0.085, 0.09), 0.5, 0.8)
    m["yk_green"] = materials.flat("WB_yk_green", (0.02, 0.17, 0.08), 0.45)
    m["yk_blue"] = materials.flat("WB_yk_blue", (0.02, 0.07, 0.25), 0.45)
    m["yk_sign_white"] = materials.flat("WB_yk_sign_white", (0.85, 0.85, 0.83), 0.4)
    m["yk_rubber"] = materials.flat("WB_yk_rubber", (0.018, 0.018, 0.02), 0.85)
    m["yk_orange"] = materials.flat("WB_yk_orange", (0.85, 0.16, 0.02), 0.45)
    m["yk_red"] = materials.flat("WB_yk_red", (0.55, 0.04, 0.03), 0.5)
    m["yk_lamp"] = materials.flat("WB_yk_lamp", (0.9, 0.9, 0.8), 0.2, emission=(1.0, 0.95, 0.8))
    m["yk_flood"] = materials.flat("WB_yk_flood", (0.9, 0.9, 0.85), 0.15, emission=(1.0, 0.95, 0.85))
    return m
