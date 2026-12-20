"""Pictures of a car model, the same eight every time, for before and after (docs/CAR_REVAMP.md).

    blender -b --factory-startup -P look.py -- <model.glb> <folder> [names...]

Without names it makes all eight: front34 rear34 side front face wheel cabin seats. It opens its own empty scene, so
run it in a background Blender only, never in an open one.
"""
import sys
from pathlib import Path

import bpy
from mathutils import Vector

src, out, *only = sys.argv[sys.argv.index("--") + 1:]
out = Path(out)
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene

paint = next((m for m in bpy.data.materials if m.name == "Paint"), None)
for o in scene.objects:
    if o.type == "MESH":
        for s in o.material_slots:
            if s.material and s.material.name in ("SteelMild", "SteelHighStrength", "SteelAdvanced", "SteelPressHardened"):
                s.material = paint

world = bpy.data.worlds.new("W")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (0.75, 0.8, 0.88, 1)
bg.inputs[1].default_value = 0.7
bpy.ops.mesh.primitive_plane_add(size=60)
ground = bpy.context.object
gm = bpy.data.materials.new("Ground")
gm.use_nodes = True
b = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Base Color"].default_value = (0.25, 0.25, 0.26, 1)
b.inputs["Roughness"].default_value = 0.7
ground.data.materials.append(gm)
for loc, size, energy in (((4, -5, 5), 5, 500), ((-5, 2, 5), 6, 350)):
    light = bpy.data.lights.new("L", "AREA")
    light.energy, light.size = energy, size
    lo = bpy.data.objects.new("L", light)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = (Vector((0, 0, 0.6)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

scene.render.engine = "CYCLES"
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1200, 750
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 85


def shot(name, at, to, lens, hide=()):
    if only and name not in only:
        return
    cam = bpy.data.cameras.new("C")
    cam.lens, cam.clip_start = lens, 0.02
    o = bpy.data.objects.new("C", cam)
    scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = o
    hidden = [x for x in scene.objects if x.name.startswith(tuple(hide))] if hide else []
    for x in hidden:
        x.hide_render = True
    scene.render.filepath = str(out / f"{name}.jpg")
    bpy.ops.render.render(write_still=True)
    for x in hidden:
        x.hide_render = False


shot("front34", (4.6, -5.0, 1.5), (0.1, -0.1, 0.68), 55)
shot("rear34", (4.2, 5.2, 1.6), (0, 0.1, 0.68), 55)
shot("side", (9.0, 0, 0.95), (0, 0, 0.72), 68)
shot("front", (0, -8.0, 0.95), (0, 0, 0.72), 85)
shot("face", (1.2, -3.6, 0.95), (0.2, -1.9, 0.58), 50)
shot("wheel", (2.4, -2.0, 0.55), (0.8, -1.27, 0.36), 70)
shot("cabin", (0.0, 0.62, 1.22), (-0.08, -0.75, 0.72), 22)
shot("seats", (2.3, -0.5, 1.75), (0, 0.45, 0.72), 35,
     ("Panel_Door", "Panel_Roof", "Panel_Windscreen", "Body_Sides", "Mirror"))
print("LOOKED", bpy.app.version_string, flush=True)
