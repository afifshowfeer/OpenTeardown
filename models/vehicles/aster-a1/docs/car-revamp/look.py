"""Pictures of a car model, the same eight every time, for before and after (docs/CAR_REVAMP.md).

    blender -b --factory-startup -P look.py -- <model.glb> <folder> [--clay | --zebra] [names...]

Without names it makes all eight: front34 rear34 side front face wheel cabin seats. Two more only by name: rear, top.
The finished cabin (phase 8), by name or with --inside: driver dash rearseat doorfront doorrear footwell pedals pedalside roof
boot window.
They have a lamp in the cabin, as a photographer would, so the trim's shape reads.
It opens its own empty scene, so run it in a background Blender only, never in an open one.

--clay shows the bare shape in plain grey. --zebra shows stripes mirrored in the paint: they must run smoothly, and
over the joins between panels, with a break only at a crease. Both leave out the lamps and what is laid on the panels.
"""
import sys
from pathlib import Path

import bpy
from mathutils import Vector

src, out, *only = sys.argv[sys.argv.index("--") + 1:]
mode = next((a[2:] for a in only if a in ("--clay", "--zebra")), None)
INSIDE = ["driver", "dash", "rearseat", "doorfront", "doorrear", "footwell", "pedals", "pedalside", "roof", "boot", "window"]
if "--inside" in only:
    only += INSIDE
only = [a for a in only if not a.startswith("--")]
out = Path(out).resolve()  # Blender would take a relative path from the root of the drive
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

if mode:
    plain = bpy.data.materials.new("Plain")
    plain.use_nodes = True
    nodes, links = plain.node_tree.nodes, plain.node_tree.links
    if mode == "clay":
        shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Base Color"].default_value = (0.20, 0.20, 0.21, 1)
        shader.inputs["Roughness"].default_value = 0.3
    else:  # stripes by the height the mirrored ray climbs at
        nodes.clear()
        coords, split, scale = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeMath")
        wave, edge = nodes.new("ShaderNodeMath"), nodes.new("ShaderNodeMapRange")
        glow, end = nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeOutputMaterial")
        scale.operation, scale.inputs[1].default_value = "MULTIPLY", 42.0
        wave.operation = "SINE"
        edge.inputs["From Min"].default_value, edge.inputs["From Max"].default_value = -0.15, 0.15
        edge.inputs["To Min"].default_value, edge.inputs["To Max"].default_value = 0.03, 0.9
        links.new(coords.outputs["Reflection"], split.inputs[0])
        links.new(split.outputs["Z"], scale.inputs[0])
        links.new(scale.outputs[0], wave.inputs[0])
        links.new(wave.outputs[0], edge.inputs["Value"])
        links.new(edge.outputs["Result"], glow.inputs["Color"])
        links.new(glow.outputs[0], end.inputs["Surface"])
    hidden_names = ("Headlight_", "TailLight_", "Mirror_", "Wiper_")
    for o in scene.objects:
        if o.type != "MESH" or not o.name.startswith(("Panel_", "Hood", *hidden_names)):
            continue
        if o.name.startswith(hidden_names):
            o.hide_render = True
            continue
        bare = [i for i, s in enumerate(o.material_slots) if s.material and s.material.name != "Paint"
                and not s.material.name.startswith(("Glass", "GlossBlack"))]
        if not o.name.startswith("Panel_SideSkirts") and bare:
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in bare], context="FACES")
            bm.to_mesh(o.data)
            bm.free()
        for s in o.material_slots:
            if s.material and s.material.name == "Paint":
                s.material = plain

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
scene.cycles.samples = 16 if mode else 48
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1200, 750
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 85


fill = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "POINT"))
fill.data.energy, fill.data.shadow_soft_size = 14, 0.25
fill.location = (0, 0.35, 1.25)
scene.collection.objects.link(fill)
fill.hide_render = True


def shot(name, at, to, lens, hide=(), extra=False):
    if name not in only and (only or extra):
        return
    fill.hide_render = name not in INSIDE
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
shot("rear", (0, 8.0, 1.1), (0, 0, 0.75), 85, extra=True)
shot("top", (0.0, -5.2, 5.2), (0, -0.3, 0.7), 60, extra=True)
# The cabin, from where people sit and look (Blender's axes: the car faces -Y, the driver sits at -X).
shot("driver", (-0.36, 0.20, 1.17), (-0.15, -0.80, 0.82), 16, extra=True)
shot("dash", (0.05, 0.45, 1.12), (0.0, -0.75, 0.78), 15, extra=True)
shot("rearseat", (0.30, 1.05, 1.12), (-0.10, -0.60, 0.88), 15, extra=True)
shot("doorfront", (-0.30, -0.15, 0.98), (0.78, -0.20, 0.68), 16, extra=True)
shot("doorrear", (-0.25, 0.65, 0.98), (0.78, 0.72, 0.70), 16, extra=True)
shot("footwell", (-0.30, -0.05, 0.86), (-0.38, -0.85, 0.36), 15, ("Int_FrontSeats",), extra=True)
# The pedals from the driver's knees, and from the open door (phase 12).
shot("pedals", (-0.40, -0.28, 0.62), (-0.40, -0.80, 0.36), 14, ("Int_FrontSeats",), extra=True)
shot("pedalside", (-0.70, -0.40, 0.58), (-0.36, -0.80, 0.42), 15, ("Int_FrontSeats", "Panel_DoorFR"), extra=True)
shot("roof", (0.0, 0.30, 0.95), (0.0, 0.55, 1.60), 13, extra=True)
shot("boot", (0.0, 3.0, 1.30), (0.0, 1.45, 0.78), 26, ("Panel_Tailgate",), extra=True)
shot("window", (2.2, 0.10, 1.30), (0.0, 0.25, 0.85), 30, extra=True)
print("LOOKED", bpy.app.version_string, flush=True)
