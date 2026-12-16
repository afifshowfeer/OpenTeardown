"""The Aster A1 itself, placed in the yard so everything is built against the real car's size."""

import math
import os

import bpy
from mathutils import Vector

from . import scene

MODEL = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "model.glb")


def place_car(at=(0.0, -60.0, 10.0), heading_deg=0.0):
    """Imports model.glb into the Reference collection (not exported with the world), wheels on the ground,
    facing `heading_deg` from north (0 = north, out of the yard's north gate)."""
    coll = scene.collection("Reference")
    if coll.objects:
        return [o for o in coll.objects if o.parent is None]
    before = set(bpy.data.objects)
    layer = bpy.context.view_layer
    active = layer.active_layer_collection
    layer.active_layer_collection = layer.layer_collection.children[coll.name]
    try:
        bpy.ops.import_scene.gltf(filepath=MODEL)
    finally:
        layer.active_layer_collection = active
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    pivot = bpy.data.objects.new("Aster_A1_reference", None)
    coll.objects.link(pivot)
    for o in roots:
        o.parent = pivot
    bpy.context.view_layer.update()
    lo = min((o.matrix_world @ Vector(c)).z for o in new if o.type == "MESH" for c in o.bound_box)
    # glTF's forward (+Z) arrives as Blender's -Y: turn the car round to face north, then to the heading.
    pivot.rotation_euler = (0, 0, math.radians(180 - heading_deg))
    pivot.location = (at[0], at[1], at[2] - lo)
    pivot["reference_only"] = True
    return [pivot]
