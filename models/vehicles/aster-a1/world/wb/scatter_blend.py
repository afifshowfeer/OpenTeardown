"""Blender side of step 5: the source meshes (near and far) and their materials, and the placements shown by
instancing (one points object per kind, a geometry-nodes modifier instancing the near source on its points),
so 50 000 placements cost a few objects, not 50 000.
"""

import bpy
import numpy as np

from . import scatter_assets as assets
from . import scene

SOURCES = "Scatter_Sources"  # collection WB_Scatter_Sources: hidden, holds Scatter_<kind> and Scatter_<kind>_far
SHOWN = "Scatter"  # collection WB_Scatter: the instancing points objects
_MATS = {}


def _img(path, colour):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return img


def _material(model, name, maps, foliage, tint=None):
    """A Poly Haven model's material from its maps: colour, alpha (foliage cards), roughness (ARM's G), normal."""
    key = f"WB_Scatter_{name}" + ("_tinted" if tint else "")
    if key in _MATS:
        return _MATS[key]
    old = bpy.data.materials.get(key)
    if old:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    nt = mat.node_tree
    n, l = nt.nodes, nt.links
    bsdf = next(x for x in n if x.type == "BSDF_PRINCIPLED")
    uv = n.new("ShaderNodeUVMap")
    if "diff" in maps:
        t = n.new("ShaderNodeTexImage")
        t.image = _img(maps["diff"], True)
        l.new(uv.outputs["UV"], t.inputs["Vector"])
        col = t.outputs["Color"]
        if tint:
            mix = n.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            l.new(col, mix.inputs["A"])
            mix.inputs["B"].default_value = (*tint, 1.0)
            col = mix.outputs["Result"]
        l.new(col, bsdf.inputs["Base Color"])
    if "arm" in maps:
        t = n.new("ShaderNodeTexImage")
        t.image = _img(maps["arm"], False)
        l.new(uv.outputs["UV"], t.inputs["Vector"])
        sep = n.new("ShaderNodeSeparateColor")
        l.new(t.outputs["Color"], sep.inputs["Color"])
        l.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    if "nor" in maps:
        t = n.new("ShaderNodeTexImage")
        t.image = _img(maps["nor"], False)
        t.interpolation = "Cubic"
        l.new(uv.outputs["UV"], t.inputs["Vector"])
        nm = n.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.8
        l.new(t.outputs["Color"], nm.inputs["Color"])
        l.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if foliage and "alpha" in maps:
        t = n.new("ShaderNodeTexImage")
        t.image = _img(maps["alpha"], False)
        l.new(uv.outputs["UV"], t.inputs["Vector"])
        # A hard cut at half: alpha-tested like the game will draw it.
        ramp = n.new("ShaderNodeMath")
        ramp.operation = "GREATER_THAN"
        ramp.inputs[1].default_value = 0.5
        l.new(t.outputs["Color"], ramp.inputs[0])
        l.new(ramp.outputs[0], bsdf.inputs["Alpha"])
        # Leaves let light through: a little subsurface-like glow from behind.
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = 0.15
        mat.surface_render_method = "DITHERED"
        mat.use_backface_culling = False
    mat["source"] = f"https://polyhaven.com/a/{model}"
    _MATS[key] = mat
    return mat


def _flat(name, colour):
    key = f"WB_Scatter_{name}"
    if key in _MATS:
        return _MATS[key]
    old = bpy.data.materials.get(key)
    if old:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    bsdf = next(x for x in mat.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.9
    mat.diffuse_color = (*colour, 1.0)
    _MATS[key] = mat
    return mat


def _mesh(name, pos, uv, mat_index, weld):
    t = len(pos)
    faces = np.arange(t * 3).reshape(t, 3)
    me = scene.make_mesh(name, pos.reshape(-1, 3), faces, uvs=uv.reshape(-1, 2), material_index=mat_index,
                         smooth=weld)
    if weld:  # decimated solids: shared vertices so they shade smoothly
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bm.to_mesh(me)
        bm.free()
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    return me


def sources(kinds):
    """Makes Scatter_<kind> and Scatter_<kind>_far for every kind (reducing models the first time).
    Returns {kind: (near object, far object, meta)}."""
    _MATS.clear()
    coll = scene.collection(SOURCES)
    coll.hide_render = True
    out = {}
    for kind, recipe in kinds.items():
        arrays, meta = assets.reduce_kind(kind, recipe)
        mats = [_material(recipe["model"], m, meta["maps"].get(m, {}), m in meta["foliage"], recipe.get("tint"))
                for m in meta["materials"]]
        near_me = _mesh(f"Scatter_{kind}", arrays["near_pos"], arrays["near_uv"], arrays["near_mat"],
                        weld=not recipe["near"].get("cards") and kind not in ("grass", "fern", "flowers", "dune_grass"))
        near = scene.add_object(f"Scatter_{kind}", near_me, coll, mats)
        if meta.get("far_flat"):
            fm = [_flat(f"{kind}_far_{m['name']}", m["colour"]) for m in meta["far_materials"]]
            far_me = _mesh(f"Scatter_{kind}_far", arrays["far_pos"], arrays["far_uv"], arrays["far_mat"], weld=False)
            far = scene.add_object(f"Scatter_{kind}_far", far_me, coll, fm)
        else:
            far_me = _mesh(f"Scatter_{kind}_far", arrays["far_pos"], arrays["far_uv"], arrays["far_mat"],
                           weld=not recipe["far"].get("cards"))
            far = scene.add_object(f"Scatter_{kind}_far", far_me, coll, mats)
        for o, lod in ((near, "near"), (far, "far")):
            o["scatter_kind"] = kind
            o["lod"] = lod
            o["triangles"] = len(o.data.polygons)
            o["source"] = meta["source"]
            o.hide_render = True
        out[kind] = (near, far, meta)
    assets._cleanup()
    return out


def _instancer(kind, source):
    """Geometry nodes: instance `source` on a mesh's vertices, turned by their `yaw` and sized by `scale`.
    One group per kind, the object set in its Object Info node (simplest across Blender versions)."""
    name = f"WB_Scatter_Instancer_{kind}"
    old = bpy.data.node_groups.get(name)
    if old:
        bpy.data.node_groups.remove(old)
    g = bpy.data.node_groups.new(name, "GeometryNodeTree")
    g.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    g.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n, l = g.nodes, g.links
    gin = n.new("NodeGroupInput")
    gout = n.new("NodeGroupOutput")
    info = n.new("GeometryNodeObjectInfo")
    info.inputs["As Instance"].default_value = True
    info.inputs["Object"].default_value = source
    inst = n.new("GeometryNodeInstanceOnPoints")
    l.new(gin.outputs["Geometry"], inst.inputs["Points"])
    l.new(info.outputs["Geometry"], inst.inputs["Instance"])
    yaw = n.new("GeometryNodeInputNamedAttribute")
    yaw.data_type = "FLOAT"
    yaw.inputs["Name"].default_value = "yaw"
    sc = n.new("GeometryNodeInputNamedAttribute")
    sc.data_type = "FLOAT"
    sc.inputs["Name"].default_value = "scale"
    comb = n.new("ShaderNodeCombineXYZ")
    l.new(yaw.outputs["Attribute"], comb.inputs["Z"])
    e2r = n.new("FunctionNodeEulerToRotation")
    l.new(comb.outputs["Vector"], e2r.inputs["Euler"])
    l.new(e2r.outputs["Rotation"], inst.inputs["Rotation"])
    l.new(sc.outputs["Attribute"], inst.inputs["Scale"])
    l.new(inst.outputs["Instances"], gout.inputs["Geometry"])
    return g


def show(placements, srcs):
    """One points object per kind (Scatter_<kind>_points) instancing the near source."""
    coll = scene.collection(SHOWN)
    for kind, rows in placements.items():
        a = np.asarray(rows, float).reshape(-1, 5)
        me = bpy.data.meshes.new(f"Scatter_{kind}_points")
        me.vertices.add(len(a))
        me.vertices.foreach_set("co", a[:, :3].astype(np.float32).ravel())
        for attr, col in (("yaw", 3), ("scale", 4)):
            at = me.attributes.new(attr, "FLOAT", "POINT")
            at.data.foreach_set("value", a[:, col].astype(np.float32))
        me.update()
        obj = bpy.data.objects.new(f"Scatter_{kind}_points", me)
        coll.objects.link(obj)
        mod = obj.modifiers.new("instances", "NODES")
        mod.node_group = _instancer(kind, srcs[kind][0])
        obj["scatter_kind"] = kind
        obj["count"] = len(a)
    return coll
