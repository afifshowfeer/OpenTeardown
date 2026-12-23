"""Blender helpers: collections, and meshes made fast from numpy arrays."""

import bpy
import numpy as np

PREFIX = "WB_"  # every collection the build owns starts with this, and is rebuilt from scratch each run


def collection(name, parent=None, clear=True):
    """A collection under the scene (or `parent`), emptied of its objects when `clear`."""
    full = name if name.startswith(PREFIX) or name == "Reference" else PREFIX + name
    coll = bpy.data.collections.get(full)
    if coll is None:
        coll = bpy.data.collections.new(full)
    owner = parent or bpy.context.scene.collection
    if coll.name not in owner.children:
        owner.children.link(coll)
    if clear:
        for obj in list(coll.objects):
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if isinstance(data, bpy.types.Mesh) and data.users == 0:
                bpy.data.meshes.remove(data)
    return coll


def make_mesh(name, verts, faces, uvs=None, material_index=None, smooth=True):
    """A mesh from vertices (N x 3), faces (F x k vertex indices), optional per-loop UVs (F*k x 2)."""
    verts = np.ascontiguousarray(verts, dtype=np.float32)
    faces = np.ascontiguousarray(faces, dtype=np.int32)
    nf, k = faces.shape
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(nf * k)
    me.loops.foreach_set("vertex_index", faces.ravel())
    me.polygons.add(nf)
    me.polygons.foreach_set("loop_start", np.arange(0, nf * k, k, dtype=np.int32))
    if uvs is not None:
        layer = me.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", np.ascontiguousarray(uvs, dtype=np.float32).ravel())
    if material_index is not None:
        me.polygons.foreach_set("material_index", np.ascontiguousarray(material_index, dtype=np.int32))
    me.update(calc_edges=True)
    if smooth:
        me.polygons.foreach_set("use_smooth", np.ones(nf, dtype=bool))
    return me


def grid_faces(rows, cols, flip=False):
    """Quads of a rows x cols vertex grid (vertex index = row * cols + col)."""
    r, c = np.meshgrid(np.arange(rows - 1), np.arange(cols - 1), indexing="ij")
    a = (r * cols + c).ravel()
    quads = np.stack([a, a + 1, a + cols + 1, a + cols], axis=1)
    return quads[:, ::-1] if flip else quads


def loop_values(per_vertex, faces):
    """Per-loop values from per-vertex ones, for UVs."""
    return per_vertex[faces.ravel()]


def add_object(name, mesh, coll, materials=()):
    obj = bpy.data.objects.new(name, mesh)
    for m in materials:
        mesh.materials.append(m)
    coll.objects.link(obj)
    return obj


def point_color(mesh, name, rgba):
    """A float colour attribute per vertex (N x 4), read by the materials."""
    attr = mesh.color_attributes.new(name=name, type="FLOAT_COLOR", domain="POINT")
    attr.data.foreach_set("color", np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    return attr


def corner_color(mesh, name, rgba):
    """A float colour attribute per face corner (loops x 4): faces meeting at a vertex can read different values."""
    attr = mesh.color_attributes.new(name=name, type="FLOAT_COLOR", domain="CORNER")
    attr.data.foreach_set("color", np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    return attr
