"""Builds the fictional Aster A1 and exports model.glb in its pack folder.

Run from the repository root:
    blender --background --factory-startup --python models/vehicles/aster-a1/blender/build.py -- --render

Blender axes: Z up, the car faces -Y, so the car's left side is +X.
The glTF exporter converts to Y up, where the car faces +Z.
Node names are the contract with data.json (meshName), next to this folder.
"""

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

PACK = Path(__file__).resolve().parent.parent  # models/vehicles/aster-a1
sys.path.insert(0, str(Path(__file__).resolve().parent))
from surface import (BODY_SHOULDER, BODY_W, CABIN_BASE_W, CABIN_END, CABIN_V, NOSE_END, ROUND, TAIL_END, TAIL_CREASE, body_point,  # noqa: E402
                     body_section, bonnet_crease_x, cabin_point, crease_z, ease, face_half, face_point, face_rim, face_top, face_y,
                     rim_levels, side_x, solve, station_at, top_z, v_at_x, v_at_z)
import cabin  # noqa: E402  (the finished cabin: carpet, trim, headliner, dashboard)
import cockpit  # noqa: E402  (the things you touch: seats, wheel, stalks, console, screens, belts, mirror)

TRACK_X = 0.765
AXLE_Y = 1.275
WHEEL_Z = 0.31

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(code):
    """A colour as seen on screen ("#12406F") in the linear values materials take."""
    channels = (int(code[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# Materials that carry a texture: only meshes with one of them get texture coordinates (see `unwrap`).
TEXTURED = set()


def material(name, color, metallic=0.0, roughness=0.5, alpha=1.0, emission=0.0, coat=0.0, textured=False):
    """`coat` is a clear lacquer over the colour, as on car paint: smooth and shiny whatever lies under it."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if coat:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.03
    if textured:
        TEXTURED.add(name)
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    if alpha < 1.0:
        mat.surface_render_method = "BLENDED"
    mat.diffuse_color = (*color, alpha)  # used by the preview render
    return mat


# Meridian Blue: metallic base coat under a clear coat.
PAINT = material("Paint", srgb("#12406F"), metallic=0.85, roughness=0.38, coat=1.0)
# What the app paints the body structure with under the panels (paintOver in index.ts).
UNDERSEAL = material("Underseal", srgb("#1B1D1F"), roughness=0.9)
GLASS = material("Glass", srgb("#1E2B27"), roughness=0.04, alpha=0.28)
GLASS_PRIVACY = material("GlassPrivacy", srgb("#0E1211"), roughness=0.04, alpha=0.7)  # rear doors and quarters
RUBBER = material("Rubber", srgb("#232426"), roughness=0.82)
ALLOY = material("Alloy", (0.62, 0.64, 0.67), metallic=0.85, roughness=0.3)
STEEL = material("Steel", (0.3, 0.31, 0.32), metallic=0.8, roughness=0.45)
DARK_STEEL = material("DarkSteel", (0.1, 0.1, 0.11), metallic=0.7, roughness=0.5)
CALIPER = material("CaliperRed", (0.55, 0.03, 0.02), metallic=0.3, roughness=0.35)
BAY = material("BayTrim", (0.025, 0.027, 0.03), roughness=0.8)
PLASTIC = material("BlackPlastic", (0.045, 0.047, 0.052), roughness=0.55)
CAST = material("CastAluminium", (0.38, 0.39, 0.4), metallic=0.7, roughness=0.55)
RESERVOIR = material("Reservoir", (0.75, 0.75, 0.68), roughness=0.35)
YELLOW = material("CapYellow", (0.85, 0.5, 0.01), roughness=0.4)
BLUE = material("CapBlue", (0.02, 0.18, 0.7), roughness=0.4)
FRAME = material("Primer", (0.22, 0.24, 0.27), metallic=0.4, roughness=0.5)
SCREEN = material("Screen", (0.02, 0.09, 0.16), roughness=0.2, emission=0.4)
GASKET = material("Gasket", (0.10, 0.24, 0.18), metallic=0.5, roughness=0.55)
FRICTION = material("Friction", (0.10, 0.055, 0.03), roughness=0.9)
RUST = material("ExhaustIron", (0.25, 0.12, 0.06), metallic=0.65, roughness=0.55)
RED = material("TerminalRed", (0.6, 0.015, 0.01), roughness=0.4)
PLATE = material("NumberPlate", (0.86, 0.86, 0.82), roughness=0.4)
CAST_IRON = material("CastIron", (0.16, 0.17, 0.18), metallic=0.6, roughness=0.62)
FORGED = material("ForgedSteel", (0.42, 0.43, 0.45), metallic=0.85, roughness=0.35)
FILTER = material("OilFilterBlue", (0.03, 0.10, 0.42), metallic=0.3, roughness=0.35)
SHIELD = material("HeatShield", (0.70, 0.70, 0.66), metallic=0.9, roughness=0.4)
CERAMIC = material("Ceramic", (0.88, 0.88, 0.85), roughness=0.25)
SPRING = material("SpringSteel", (0.20, 0.42, 0.30), metallic=0.6, roughness=0.4)
GUIDE = material("GuideNylon", (0.36, 0.18, 0.05), roughness=0.5)
BRONZE = material("Bronze", (0.55, 0.36, 0.15), metallic=0.85, roughness=0.35)
BRAKE_FLUID = material("BrakeFluid", (0.80, 0.50, 0.08), roughness=0.2, alpha=0.9)
PETROL = material("Petrol", (0.85, 0.72, 0.18), roughness=0.1, alpha=0.6)
# Steel grades of the body structure, in the colours car makers use to show them. The app paints
# these body colour unless the body structure is opened (see paintOver in index.ts).
MILD = material("SteelMild", (0.50, 0.53, 0.57), metallic=0.5, roughness=0.5)
HSS = material("SteelHighStrength", (0.16, 0.50, 0.24), metallic=0.4, roughness=0.5)
AHSS = material("SteelAdvanced", (0.85, 0.62, 0.06), metallic=0.4, roughness=0.5)
UHSS = material("SteelPressHardened", (0.72, 0.08, 0.06), metallic=0.4, roughness=0.5)
ALU = material("AluminiumStructure", (0.78, 0.80, 0.83), metallic=0.85, roughness=0.32)
LENS = material("ClearLens", (0.02, 0.025, 0.03), roughness=0.03, alpha=0.10)  # dark, or it veils what is behind it
GLOSS_BLACK = material("GlossBlack", srgb("#0B0C0D"), roughness=0.4, coat=1.0)  # window frames, the screens' edges
SILVER = material("SatinSilver", srgb("#B9BCC0"), metallic=0.5, roughness=0.35)  # silver paint: bare metal goes black in the dark studio
CLADDING = material("Cladding", srgb("#1C1D1F"), roughness=0.7, textured=True)
# Lamps that light together are one material, a circuit: the app finds them by these names (docs/CAR_REVAMP.md, 8.1). Only
# the daytime blades glow in the model itself.
BLADES = {side: material(f"LitBlade{side}", (0.92, 0.96, 1.0), roughness=0.1, emission=2.0) for side in "LR"}
LIT_DIPPED = material("LitDipped", (0.78, 0.82, 0.86), metallic=0.3, roughness=0.06)
TURNS = {side: material(f"LitTurn{side}", (0.74, 0.70, 0.62), roughness=0.15) for side in "LR"}  # pale when off
LIT_MAIN = material("LitMain", (0.78, 0.82, 0.86), metallic=0.3, roughness=0.06)
CHROME = material("Chrome", (0.80, 0.81, 0.83), metallic=1.0, roughness=0.12)
MIRROR = material("MirrorGlass", (0.55, 0.60, 0.66), metallic=1.0, roughness=0.04)
COOLANT = material("Coolant", (0.15, 0.75, 0.35), roughness=0.15, alpha=0.75)
LIT_TAIL = material("LitTail", (0.9, 0.003, 0.020), roughness=0.1, emission=0.65)  # side lights: the light guides, a little lit
LIT_BRAKE = material("LitBrake", (0.80, 0.55, 0.52), metallic=0.2, roughness=0.12)
LIT_BRAKE_HIGH = material("LitBrakeHigh", (0.80, 0.55, 0.52), metallic=0.2, roughness=0.12)  # the spoiler's: dark until braking
LIT_REVERSE = material("LitReverse", (0.78, 0.80, 0.82), metallic=0.2, roughness=0.12)
LIT_FOG = material("LitFog", (0.80, 0.55, 0.52), metallic=0.2, roughness=0.12)
LIT_PLATE = material("LitPlate", (0.80, 0.78, 0.72), roughness=0.2)
LIT_CABIN = material("LitCabin", (0.82, 0.81, 0.77), roughness=0.3)  # the roof lamps' and the boot lamp's lenses, milky
TAIL_LENS = material("TailLens", srgb("#6E060B"), roughness=0.03, alpha=0.5)
REFLECTOR = material("Reflector", srgb("#8C0A10"), roughness=0.12)
ALUMINISED = material("AluminisedSteel", (0.30, 0.30, 0.295), metallic=0.6, roughness=0.5)  # the exhaust behind the engine


# --- geometry helpers: each adds closed solids to a bmesh ----------------------

def prism(bm, outline, x0, x1, mat_index=0):
    """Extrudes a (y, z) outline from x0 to x1."""
    a = [bm.verts.new((x0, y, z)) for y, z in outline]
    b = [bm.verts.new((x1, y, z)) for y, z in outline]
    faces = [bm.faces.new(a), bm.faces.new(list(reversed(b)))]
    n = len(outline)
    faces += [bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n])) for i in range(n)]
    for face in faces:
        face.material_index = mat_index


def box(bm, lo, hi, mat_index=0):
    prism(bm, [(lo[1], lo[2]), (hi[1], lo[2]), (hi[1], hi[2]), (lo[1], hi[2])], lo[0], hi[0], mat_index)


def revolve(bm, profile, segments=64, start=0.0, sweep=math.tau, mat_index=0):
    """Sweeps a closed (x, radius) profile around the X axis. Partial sweeps are capped."""
    full = math.isclose(sweep, math.tau)
    steps = segments if full else segments + 1
    rings = []
    for i in range(steps):
        angle = start + sweep * i / segments
        c, s = math.cos(angle), math.sin(angle)
        rings.append([bm.verts.new((x, r * c, r * s)) for x, r in profile])
    n = len(profile)
    faces = []
    for i in range(segments):
        a, b = rings[i], rings[(i + 1) % steps]
        faces += [bm.faces.new((a[j], b[j], b[(j + 1) % n], a[(j + 1) % n])) for j in range(n)]
    if not full:
        faces += [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    for face in faces:
        face.material_index = mat_index


def ring(bm, x0, x1, r0, r1, segments=64, mat_index=0):
    revolve(bm, [(x0, r0), (x1, r0), (x1, r1), (x0, r1)], segments, mat_index=mat_index)


def cylinder(bm, x0, x1, radius, y=0.0, z=0.0, segments=32, mat_index=0):
    """A solid cylinder along X, centred on (y, z)."""
    circle = [
        (y + radius * math.cos(math.tau * i / segments), z + radius * math.sin(math.tau * i / segments))
        for i in range(segments)
    ]
    prism(bm, circle, x0, x1, mat_index)


def unwrap(mesh):
    """Texture coordinates in metres: each face is seen from the axis it faces most, so every texture lies at its
    real size (a texture's own repeat says how many metres wide it is)."""
    layer = mesh.uv_layers.new(name="UVMap")
    for polygon in mesh.polygons:
        n = polygon.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        u, v = ((1, 2), (0, 2), (0, 1))[axis]
        for loop in polygon.loop_indices:
            co = mesh.vertices[mesh.loops[loop].vertex_index].co
            layer.data[loop].uv = (co[u], co[v])


# The exact normals of a panel's surface, kept on its points while it is built (`panel`).
SKIN_NORMAL = "skin_normal"


def surface_normals(mesh):
    """Shades panels by the surface they were laid on and not by their faces, so a reflection runs over a join between
    two panels as if it were not there. Faces that turn away from that surface keep their own shading."""
    layer = mesh.attributes[SKIN_NORMAL]
    stored = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    layer.data.foreach_get("vector", stored)
    stored = stored.reshape(-1, 3)
    mesh.attributes.remove(layer)
    if not stored.any():
        return
    count = len(mesh.loops)
    own, vertex, faces = np.empty(count * 3, np.float32), np.empty(count, np.int32), np.empty(len(mesh.polygons) * 3, np.float32)
    totals = np.empty(len(mesh.polygons), np.int32)
    mesh.corner_normals.foreach_get("vector", own)
    mesh.loops.foreach_get("vertex_index", vertex)
    mesh.polygons.foreach_get("normal", faces)
    mesh.polygons.foreach_get("loop_total", totals)
    own, wanted, face = own.reshape(-1, 3), stored[vertex], np.repeat(faces.reshape(-1, 3), totals, axis=0)
    use = (wanted * face).sum(axis=1) > 0.8
    own[use] = wanted[use]
    mesh.normals_split_custom_set(own.tolist())


# Meshes built once and used by several parts (the wheels), so the file holds them once.
SHARED = {}


def make(name, builder, materials, parent=None, location=(0, 0, 0), bevel=0.0, pivot=None, rotation=None,
         props=None, shared=None):
    """A mesh object. With pivot, the geometry is built in world space and the object's origin
    is moved to pivot, so the part turns about it; props become glTF extras. Parts given the same `shared` name use
    one mesh."""
    if shared in SHARED:
        return place(name, SHARED[shared], parent, location, rotation, props)
    bm = bmesh.new()
    bm.verts.layers.float_vector.new(SKIN_NORMAL)
    builder(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle() > math.radians(30)]
        bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    if pivot is not None:
        bmesh.ops.translate(bm, vec=-Vector(pivot), verts=bm.verts)
        location = pivot
    mesh = bpy.data.meshes.new(shared or name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in materials:
        mesh.materials.append(mat)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.set_sharp_from_angle(angle=math.radians(35))
    surface_normals(mesh)
    if any(mat.name in TEXTURED for mat in materials):
        unwrap(mesh)
    if shared:
        SHARED[shared] = mesh
    return place(name, mesh, parent, location, rotation, props)


def place(name, mesh, parent, location, rotation, props):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    if rotation is not None:
        obj.rotation_euler = rotation
    for key, value in (props or {}).items():
        obj[key] = value
    return obj


def empty(name, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    return obj


# --- wheel parts, modelled around the wheel centre, outboard = +X --------------

def tyre(bm):
    """205/45 R17, drawn at the radius (0.310) and the width (0.195) the physics uses. The casing carries three grooves,
    two ribs and, lower, the shoulders; the shoulders' blocks, the ribs' sipes and the lettering are laid on it."""
    half = [(0.0, 0.3025), (0.0045, 0.3025), (0.0060, 0.3100), (0.0290, 0.3100), (0.0305, 0.3020), (0.0385, 0.3020), (0.0400, 0.3045),
            (0.0720, 0.3035), (0.0850, 0.2975), (0.0920, 0.2895), (0.0956, 0.2812), (0.0972, 0.2780),
            (0.0956, 0.2748), (0.0950, 0.2560), (0.0938, 0.2490), (0.0960, 0.2455), (0.0960, 0.2415),
            (0.0925, 0.2365), (0.0870, 0.2330), (0.0800, 0.2190)]  # raised ring at 0.278, rim protector at 0.2435
    inner = [(0.0730, 0.2190), (0.0790, 0.2500), (0.0700, 0.2900)]
    outline = [(-x, y) for x, y in reversed(half[1:])] + half[1:] + inner + [(-x, y) for x, y in reversed(inner)]
    revolve(bm, outline, segments=80)

    def block(x0, x1, top, low, a0, a1, lean=0.0):
        """A tread block between two widths and two angles; `top` and `low` give its radius across, lean slants it."""
        def ring_at(x, radius, shrink):
            return [bm.verts.new((x, radius * math.cos(a), radius * math.sin(a)))
                    for a in (a0 + shrink + lean * (x - x0), a1 - shrink + lean * (x - x0))]

        xs = steps(x0, x1, len(top) - 1)
        tops = [ring_at(x, t, 0.0016) for x, t in zip(xs, top)]
        feet = [ring_at(x, t, 0.0) for x, t in zip(xs, low)]
        for i in range(len(xs) - 1):
            bm.faces.new((tops[i][0], tops[i + 1][0], tops[i + 1][1], tops[i][1]))
            for e in (0, 1):
                bm.faces.new((feet[i][e], feet[i + 1][e], tops[i + 1][e], tops[i][e]))
        bm.faces.new((feet[0][0], feet[0][1], tops[0][1], tops[0][0]))
        bm.faces.new((feet[-1][0], feet[-1][1], tops[-1][1], tops[-1][0]))

    count = 56
    for k in range(count):
        a = math.tau * k / count
        for side in (1, -1):
            block(side * 0.0405, side * 0.0880, (0.3098, 0.3085, 0.2990), (0.3030, 0.3015, 0.2930), a, a + 0.80 * math.tau / count, lean=side * 0.6)

    def on_wall(middle, radius):
        """Places flat lettering round the outer sidewall, its feet towards the wheel's centre."""
        def place_at(x, y):
            a = middle - x / radius
            d = radius + y
            outer = 0.0952 + 0.0006 * (1 - abs(d - 0.265) / 0.012)
            return Vector((outer - 0.0006, d * math.cos(a), d * math.sin(a))), Vector((1, 0, 0))

        return place_at

    # Seen from outside with +Y to the right hand or the left, the wheel's front is at the same side for both: text runs clockwise.
    lettering(bm, "ASTER  TOURING", 0.0185, on_wall(math.pi / 2, 0.2640), 0.0012)
    lettering(bm, "205/45 R17", 0.0165, on_wall(-math.pi / 2, 0.2640), 0.0012)


SPOKES = 5  # pairs


def rim(bm):
    """17 x 6.5J: 0 bright metal, 1 dark grey pockets, 2 gloss black cap, 3 its star, 4 rubber valve."""
    revolve(bm, [  # flanges, bead seats, the well, and inside a lip and a stepped barrel
        (-0.0862, 0.2325), (-0.0820, 0.2335), (-0.0790, 0.2200), (-0.0580, 0.2160), (-0.0480, 0.2060), (0.0250, 0.2060),
        (0.0480, 0.2160), (0.0790, 0.2200), (0.0820, 0.2335), (0.0862, 0.2325), (0.0868, 0.2270), (0.0835, 0.2150), (0.0740, 0.2110),
        (0.0725, 0.2060), (0.0640, 0.2040), (0.0560, 0.2000), (-0.0560, 0.1995), (-0.0780, 0.2110), (-0.0868, 0.2270),
    ], segments=80)
    # The centre: its inboard face is the mounting face (offset 45 mm), the bolts sit in a sunk ring.
    revolve(bm, [(0.0450, 0.0270), (0.0600, 0.0270), (0.0610, 0.0330), (0.0610, 0.0360), (0.0530, 0.0370), (0.0530, 0.0630),
                 (0.0600, 0.0640), (0.0600, 0.0740), (0.0560, 0.0780), (0.0450, 0.0780)], segments=64, mat_index=1)

    def spoke(middle, side):
        """One of a pair, from the hub out to the barrel. Its outer face is machined bright, its sides are dark."""
        rows = []
        for t in steps(0, 1, 5):
            radius = 0.0705 + (0.2035 - 0.0705) * t
            off = side * (0.0125 + 0.0235 * t**1.2)  # the pair parts towards the rim
            face_ = 0.0108 - 0.0024 * t
            x = 0.0624 - 0.0030 * math.sin(math.pi * t) + 0.0040 * t
            deep = 0.018 + 0.003 * (1 - t)
            section = [(-face_, x), (face_, x), (face_ + 0.0012, x - 0.0014), (face_ + 0.0045, x - deep), (-face_ - 0.0045, x - deep),
                       (-face_ - 0.0012, x - 0.0014)]
            row = []
            for w, out in section:
                y, z = math.sqrt(max(radius**2 - (off + w) ** 2, 0.0)), off + w
                row.append(bm.verts.new((out, y * math.cos(middle) - z * math.sin(middle), y * math.sin(middle) + z * math.cos(middle))))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for j in range(6):
                bm.faces.new((a[j], b[j], b[(j + 1) % 6], a[(j + 1) % 6])).material_index = 0 if j == 0 else 1
        bm.faces.new(rows[0]).material_index = 1
        bm.faces.new(list(reversed(rows[-1]))).material_index = 1

    for k in range(SPOKES):
        middle = math.pi / 2 + math.tau * k / SPOKES
        for side in (1, -1):
            spoke(middle, side)
    ring(bm, 0.0590, 0.0625, 0.0640, 0.0735, segments=64)  # a bright ring round the bolts, where the spokes meet
    revolve(bm, [(0.0580, 0.0), (0.0660, 0.0), (0.0655, 0.0220), (0.0635, 0.0285), (0.0580, 0.0290)], segments=48, mat_index=2)  # cap
    badge(bm, (0.0655, 0.0, 0.0), (1, 0, 0), 0.0185, mat_index=3, height=0.0016)
    a = math.pi / 2 + math.pi / SPOKES  # the valve, between two pairs
    at = Vector((0.0600, 0.1990 * math.cos(a), 0.1990 * math.sin(a)))
    rod(bm, at, at + Vector((0.022, -0.012 * math.cos(a), -0.012 * math.sin(a))), 0.0042, segments=12, mat_index=4)


def bolts(bm):
    for i in range(4):  # 4 x 100 mm PCD, sunk below the wheel's face
        angle = math.tau * i / 4
        y, z = 0.05 * math.cos(angle), 0.05 * math.sin(angle)
        cylinder(bm, 0.022, 0.055, 0.006, y, z, segments=16)
        cylinder(bm, 0.0525, 0.0555, 0.0118, y, z, segments=24)
        cylinder(bm, 0.0555, 0.0660, 0.0092, y, z, segments=6)


def hub(bm):
    ring(bm, 0.020, 0.035, 0.030, 0.068)  # flange
    cylinder(bm, -0.075, 0.020, 0.036)  # bearing housing
    ring(bm, 0.020, 0.058, 0.019, 0.027)  # spigot, 54 mm
    for i in range(4):
        angle = math.tau * i / 4
        cylinder(bm, 0.035, 0.037, 0.009, 0.05 * math.cos(angle), 0.05 * math.sin(angle), segments=16, mat_index=1)


def brake_disc(bm):
    ring(bm, 0.035, 0.045, 0.028, 0.070)  # hat face
    ring(bm, 0.004, 0.035, 0.069, 0.075)  # hat wall
    ring(bm, 0.004, 0.011, 0.072, 0.129)  # outer friction plate
    ring(bm, -0.011, -0.004, 0.084, 0.129)  # inner friction plate
    for i in range(30):  # cooling vanes
        before = set(bm.verts)
        box(bm, (-0.004, 0.086, -0.003), (0.004, 0.125, 0.003), mat_index=1)
        turn = Matrix.Rotation(math.tau * i / 30, 4, "X")
        bmesh.ops.transform(bm, matrix=turn, verts=[v for v in bm.verts if v not in before])


def caliper(bm):
    # C-shaped section straddling the disc, over an arc at the rear of the wheel.
    revolve(bm, [
        (-0.050, 0.092), (-0.020, 0.092), (-0.020, 0.136), (0.020, 0.136),
        (0.020, 0.092), (0.034, 0.092), (0.034, 0.158), (-0.050, 0.158),
    ], segments=20, start=math.radians(-8), sweep=math.radians(72))


# Brakes are built to be animated from the pedal (see docs/BRAKE_RIG.md). The running clearance
# between pads and disc, and between shoes and drum, is drawn about ten times its real size.
PAD_GAP = 0.0025
CALIPER_ANGLE = math.radians(28)  # the middle of the caliper's arc
CALIPER_PISTON_R = 0.112  # distance of the piston's axis from the wheel's axis


def pad(side):
    """One pad, on the outboard (side 1) or inboard (-1) face of the disc: 0 friction, 1 backing plate."""
    def build(bm):
        for x0, x1, mat_index in ((0.011 + PAD_GAP, 0.0165, 0), (0.0165, 0.0195, 1)):
            a, b = sorted((side * x0, side * x1))
            revolve(bm, [(a, 0.097), (b, 0.097), (b, 0.128), (a, 0.128)],
                    segments=16, start=math.radians(-2), sweep=math.radians(60), mat_index=mat_index)

    return build


def caliper_piston(bm):
    """The caliper's piston, in its bore on the inboard side, pressing on the inboard pad: 0 steel, 1 seal."""
    centre = (0.0, CALIPER_PISTON_R * math.cos(CALIPER_ANGLE), CALIPER_PISTON_R * math.sin(CALIPER_ANGLE))
    sleeve(bm, centre, (1, 0, 0), -0.044, -0.0195, 0, 0.0165, segments=32)
    sleeve(bm, centre, (1, 0, 0), -0.024, -0.0205, 0, 0.0172, segments=32, mat_index=1)  # dust seal


def clamp(axis, travel=PAD_GAP):
    """A part that the hydraulic pressure moves by travel along axis (Blender axes) to close the gap."""
    return {"brakeMotion": "clamp", "axis": gl(Vector(axis)), "travel": travel}


def detailed_wheel():
    centre = (TRACK_X, -AXLE_Y, WHEEL_Z)
    group = empty("FL_WheelAssembly", centre)
    roll = {"motion": "rotate", "shaft": "wheel", "axis": [1.0, 0.0, 0.0], "ratio": 1.0}
    make("FL_Tyre", tyre, [RUBBER], group, shared="Wheel_Tyre", props=roll)
    make("FL_Rim", rim, [ALLOY, DARK_STEEL, GLOSS_BLACK, SILVER, RUBBER], group, shared="Wheel_Rim", props=roll)
    make("FL_WheelBolts", bolts, [STEEL], group, bevel=0.0008, shared="Wheel_Bolts", props=roll)
    make("FL_Hub", hub, [DARK_STEEL, STEEL], group, bevel=0.001, shared="Wheel_Hub", props=roll)
    make("FL_BrakeDisc", brake_disc, [STEEL, DARK_STEEL], group, bevel=0.001, props=roll)
    # Floating caliper: the piston pushes the inboard pad out onto the disc, and the reaction slides
    # the caliper body inboard, pulling the outboard pad onto the other face.
    make("FL_BrakeCaliper", caliper, [CALIPER], group, bevel=0.006, props=clamp((-1, 0, 0)))
    make("FL_CaliperPiston", caliper_piston, [STEEL, RUBBER], group, bevel=0.001, props=clamp((1, 0, 0)))
    pads = child_group("FL_BrakePads", group)
    make("FL_PadInner", pad(-1), [FRICTION, STEEL], pads, props=clamp((1, 0, 0)))
    make("FL_PadOuter", pad(1), [FRICTION, STEEL], pads, props=clamp((-1, 0, 0)))


def corner_wheel(prefix, x, y):
    """A road wheel taken apart like the front left one: tyre, rim, bolts and hub, under one group.
    On the right the parts are turned half round, so their outboard faces point to -X."""
    group = empty(f"{prefix}_Wheel", (x, y, WHEEL_Z))
    roll = {"motion": "rotate", "shaft": "wheel", "axis": [1.0, 0.0, 0.0], "ratio": 1.0}
    turned = (0, 0, math.pi) if x < 0 else None
    make(f"{prefix}_Tyre", tyre, [RUBBER], group, shared="Wheel_Tyre", rotation=turned, props=roll)
    make(f"{prefix}_Rim", rim, [ALLOY, DARK_STEEL, GLOSS_BLACK, SILVER, RUBBER], group, shared="Wheel_Rim", rotation=turned, props=roll)
    make(f"{prefix}_WheelBolts", bolts, [STEEL], group, bevel=0.0008, shared="Wheel_Bolts", rotation=turned, props=roll)
    make(f"{prefix}_Hub", hub, [DARK_STEEL, STEEL], group, bevel=0.001, shared="Wheel_Hub", rotation=turned, props=roll)


# --- body ----------------------------------------------------------------------
# Where the skin is comes from surface.py. Lamps, pillars, trim and the hood are strips of that same surface, so they
# always sit flush. Lengthwise positions below are its stations p, which are plain y except at the rounded nose and tail.


def spline(xs, ys, x):
    """Catmull-Rom style interpolation through (xs, ys)."""
    x = min(max(x, xs[0]), xs[-1])
    i = max(0, min(len(xs) - 2, next((k for k in range(len(xs) - 1) if x <= xs[k + 1]), len(xs) - 2)))

    def slope(k):
        a, b = max(0, k - 1), min(len(xs) - 1, k + 1)
        return (ys[b] - ys[a]) / (xs[b] - xs[a])

    h = xs[i + 1] - xs[i]
    t = (x - xs[i]) / h
    return (
        (2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h * slope(i)
        + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * h * slope(i + 1)
    )


def steps(a, b, count):
    return [a + (b - a) * i / count for i in range(count + 1)]


ARCH_RADIUS = 0.362  # the cladding's inner edge, the arch that is seen
PAINT_ARCH = 0.374  # the painted panels end here, under the cladding
CLAD_RADIUS, CLAD_POWER, CLAD_TOP = 0.422, 2.5, 0.351  # the cladding's outer edge, a circle with squared shoulders; the sill's top
FILLER_Y, FILLER_Z = 1.22, 0.82  # the fuel filler, on the right rear quarter above the wheel arch
FLAP = (FILLER_Y - 0.055, FILLER_Y + 0.055, FILLER_Z - 0.048, FILLER_Z + 0.048)  # the opening its flap sits in
CLAD = 0.007  # how far the cladding stands out
DOOR_ARCH_RADIUS = 0.427  # the rear door's shut line runs round the cladding
REAR_DOOR_REACH = 1.035  # the rear door's window frame runs back over the wheel arch to here
SILL_Z = CLAD_TOP + 0.004  # the doors end above the sill's cladding
GAP = 0.004  # shut line between neighbouring panels
EDGE_RADIUS = 0.0015  # panels turn in at a shut line with this radius, so the gap catches a highlight
HOOD_X = 0.606  # the bonnet's half width
BUMPER_FRONT, BUMPER_REAR = -1.72, 1.82  # where the bumpers meet the wings and the rear quarters
ROOF_END = 1.57  # where the roof panel meets the tailgate
TAILGATE_X, TAILGATE_Z = 0.602, 0.624  # the tailgate's side and lower shut lines on the tail


def panel(bm, point, us, vs, offset=0.004, thickness=0.012, mat_index=0, edges="", outward=None, keep=None):
    """A thin skin laid over a surface point(u, v), pushed outwards by offset. With keep(u, v), only the cells whose
    centre passes are built: it has openings, and their edges are turned in.

    Its exact normals are kept for `make`, so reflections follow the surface and not the mesh. The edges named in
    `edges` (u, U: first and last u; v, V: first and last v) are turned in with a small radius, as at a shut line; the
    others are left square, to butt against a neighbour without a trace. The back, which is seldom seen, has fewer points
    where the panel is nearly flat."""
    skin_normal = bm.verts.layers.float_vector[SKIN_NORMAL]
    nu, nv = len(us) - 1, len(vs) - 1

    def vert(position, normal):
        v = bm.verts.new(position)
        v[skin_normal] = normal
        return v

    solid = {(i, j) for i in range(nu) for j in range(nv)
             if keep is None or keep((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2)}

    def gone(i, j):
        """Whether a shut line or an opening lies where this cell would be."""
        if 0 <= i < nu and 0 <= j < nv:
            return (i, j) not in solid
        return any(out and name in edges for out, name in ((i < 0, "u"), (i >= nu, "U"), (j < 0, "v"), (j >= nv, "V")))

    outer, middle, low, inner, back, shape = {}, {}, {}, {}, {}, {}
    for i, u in enumerate(us):
        for j, v in enumerate(vs):
            if not any((a, b) in solid for a in (i - 1, i) for b in (j - 1, j)):
                continue
            p = point(u, v)
            du = point(u + 1e-3, v) - point(u - 1e-3, v)
            dv = point(u, v + 1e-3) - point(u, v - 1e-3)
            n = du.cross(dv).normalized()
            if n.dot(outward or p - Vector((0, min(max(p.y, -1.5), 1.5), 0.55))) < 0:
                n.negate()
            top = p + n * offset
            turn = Vector((0, 0, 0))  # away from the panel, across each edge that is turned in
            before, after = gone(i - 1, j - 1) + gone(i - 1, j), gone(i, j - 1) + gone(i, j)
            under, over = gone(i - 1, j - 1) + gone(i, j - 1), gone(i - 1, j) + gone(i, j)
            for less, more, away, along_edge in ((before, after, du, dv), (under, over, dv, du)):
                if less != more:
                    t = along_edge.normalized()
                    turn += (away - t * away.dot(t)).normalized() * (1 if more > less else -1)
            back[i, j] = (p + n * (offset - thickness), -n)
            shape[i, j] = (n, du.normalized(), dv.normalized())
            if turn.length:
                r, s = EDGE_RADIUS, 1 - math.sqrt(0.5)
                outer[i, j] = vert(top - turn * r, n)
                middle[i, j] = vert(top - (turn + n) * r * s, (n + turn).normalized())
                low[i, j] = vert(top - n * r, turn.normalized())
            else:
                outer[i, j] = middle[i, j] = low[i, j] = vert(top, n)
    def needed(count, others, at):
        """The rows the back keeps: one wherever the panel has turned by 9 degrees since the last."""
        if thickness < 0.009:
            return list(range(count + 1))
        kept = [0]
        for k in range(1, count):
            if any(shape[at(k + 1, o)][w].angle(shape[at(kept[-1], o)][w], 0.0) > 0.157 for o in others for w in range(3)):
                kept.append(k)
        return kept + [count]

    whole = keep is None
    rows = needed(nu, (0, nv // 2, nv), lambda i, j: (i, j)) if whole else range(nu + 1)
    cols = needed(nv, (0, nu // 2, nu), lambda j, i: (i, j)) if whole else range(nv + 1)
    for i in rows:
        for j in cols:
            if (i, j) in back:
                inner[i, j] = vert(*back[i, j])
    faces = []
    for grid, us_, vs_ in ((outer, range(nu + 1), range(nv + 1)), (inner, rows, cols)):
        for i, i1 in zip(us_, us_[1:]):
            for j, j1 in zip(vs_, vs_[1:]):
                if whole or (i, j) in solid:
                    faces.append(bm.faces.new((grid[i, j], grid[i1, j], grid[i1, j1], grid[i, j1])))
    if not whole:
        for i, j in solid:
            corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            for a, b, beside in zip(corners, corners[1:] + corners[:1], ((i, j - 1), (i + 1, j), (i, j + 1), (i - 1, j))):
                if beside not in solid:
                    for near, far in ((outer, middle), (middle, low), (low, inner)):
                        wall = list(dict.fromkeys((near[a], near[b], far[b], far[a])))
                        if len(wall) > 2:
                            faces.append(bm.faces.new(wall))
        for face in faces:
            face.material_index = mat_index
        return
    rim_loop = ([(i, 0) for i in range(nu + 1)] + [(nu, j) for j in range(1, nv + 1)]
                + [(i, nv) for i in range(nu - 1, -1, -1)] + [(0, j) for j in range(nv - 1, 0, -1)])
    for a, b in zip(rim_loop, rim_loop[1:] + rim_loop[:1]):
        for near, far in ((outer, middle), (middle, low)):
            corners = list(dict.fromkeys((near[a], near[b], far[b], far[a])))
            if len(corners) > 2:
                faces.append(bm.faces.new(corners))
    stops = [k for k, at in enumerate(rim_loop) if at in inner]  # the wall, from the edge in to the back
    for k0, k1 in zip(stops, stops[1:] + [len(rim_loop)]):
        a, b = rim_loop[k0], rim_loop[k1 % len(rim_loop)]
        faces.append(bm.faces.new([low[rim_loop[k % len(rim_loop)]] for k in range(k0, k1 + 1)] + [inner[b], inner[a]]))
    for face in faces:
        face.material_index = mat_index


def knots(values, t):
    """Piecewise linear: t = 0, 1, 2... gives values[0], values[1]...; values that run backwards are held."""
    i = min(int(t), len(values) - 2) if t > 0 else 0
    a = max(values[:i + 1])
    b = max(values[:i + 2])
    return a + (b - a) * (t - i)


def stations(p0, p1, count):
    """Stations from p0 to p1: evenly spaced, closer round the wheel arches and over the rounded ends."""
    extra = []
    for axle in (-AXLE_Y, AXLE_Y):
        for radius, sweep in ((PAINT_ARCH, 24), (DOOR_ARCH_RADIUS, 32)):
            if radius == DOOR_ARCH_RADIUS and (axle < 0 or p0 > 0.95):
                continue
            extra += [axle - radius * math.cos(a) for a in steps(0, math.pi, sweep)]
            extra += [axle - radius - 0.001, axle + radius + 0.001]
    for a in steps(0, 1, 8):
        extra += [NOSE_END + ROUND["length"][0] * a, TAIL_END - ROUND["length"][1] * a]
    extra = [p for p in extra if p0 + 0.004 < p < p1 - 0.004]
    out = []
    for p in sorted(extra):
        if not out or p - out[-1] > 0.0009:
            out.append(p)
    spacing = (p1 - p0) / count
    for p in steps(p0, p1, count)[1:-1]:
        if all(abs(p - q) > 0.45 * spacing for q in extra):
            out.append(p)
    return [p0, *sorted(out), p1]


def merged(even, extra):
    """Evenly spaced values with the extra ones put in, in place of any too close to them."""
    if not extra:
        return even
    near = 0.45 * (even[1] - even[0])
    extra = sorted({round(min(max(e, even[0]), even[-1]), 6) for e in extra})
    extra = [e for i, e in enumerate(extra) if i == 0 or e - extra[i - 1] > 1e-3]
    inner = [e for e in extra if even[0] + 1e-3 < e < even[-1] - 1e-3]
    return sorted([even[0], even[-1], *inner, *(e for e in even[1:-1] if all(abs(e - x) > near for x in inner))])


def across(bm, point, y0, y1, lower, centre, mat_index=0, count=(14, 48), offset=0.0, thickness=0.012, edges=""):
    """One panel right over the car from the left side to the right: section parameter lower(y) on each side, `centre`
    on the centre line. Two halves would meet in a seam that every reflection breaks at."""
    def at(y, t):
        a = lower(y)
        return point(y, centre - abs(t) * (centre - a), 1 if t >= 0 else -1)

    panel(bm, at, steps(y0, y1, count[0]), steps(-1, 1, count[1]), offset=offset, thickness=thickness,
          mat_index=mat_index, edges=edges)


def body_panel(bm, y0, y1, v0, v1, side, mat_index=0, offset=0.004, count=(14, 8), thickness=0.012, edges=""):
    panel(bm, lambda y, v: body_point(y, v, side), steps(y0, y1, count[0]), steps(v0, v1, count[1]),
          offset=offset, thickness=thickness, mat_index=mat_index, edges=edges)


def cabin_panel(bm, y0, y1, v0, v1, side, mat_index=0, count=(16, 6), offset=0.005, edges=""):
    panel(bm, lambda y, v: cabin_point(y, v, side), steps(y0, y1, count[0]), steps(v0, v1, count[1]),
          offset=offset, mat_index=mat_index, edges=edges)


def arch_z(y, floor=0.27, radius=PAINT_ARCH, power=2.0):
    """Lower edge of a body side panel: the sill, or the wheel arch. Above a power of 2 the arch has squared shoulders."""
    for axle in (-AXLE_Y, AXLE_Y):
        if abs(y - axle) <= radius:
            return max(floor, WHEEL_Z + radius * max(1 - (abs(y - axle) / radius) ** power, 0.0) ** (1 / power))
    return floor


CREASE_ROWS = (-0.013, -0.004, 0.004, 0.013)  # rows of the mesh either side of the shoulder crease


def skin(bm, p0, p1, lower, upper, side, mat_index=0, count=(30, 13), offset=0.0, edges="", crease=False, thickness=0.014,
         hole=None):
    """A piece of the body's side between two section parameters that may vary along it. Edges named in `edges` stand
    half a shut line back. With crease, rows of the mesh follow the shoulder crease. A hole (p0, p1, z0, z1) below the
    crease is left open."""
    p0, p1 = p0 + (GAP / 2 if "u" in edges else 0), p1 - (GAP / 2 if "U" in edges else 0)
    low = [] if hole is None else [hole[2], hole[3]]

    def point(p, t):
        if not crease:
            return body_point(p, lower(p) + (upper(p) - lower(p)) * t, side)
        z = crease_z(p)
        return body_point(p, knots([lower(p), *(v_at_z(p, h) for h in low), *(v_at_z(p, z + d) for d in CREASE_ROWS), upper(p)], t),
                          side)

    along_, keep = stations(p0, p1, count[0]), None
    if not crease:
        rows = steps(0, 1, count[1])
    elif hole is None:
        rows = steps(0, 1, count[1]) + [2, 3, 4] + steps(4, 5, 6)[1:]
    else:
        rows = steps(0, 1, count[1] - 3) + [1.5, 2, 2.5, 3, 4, 5, 6] + steps(6, 7, 6)[1:]
        along_ = sorted([p for p in along_ if min(abs(p - hole[0]), abs(p - hole[1])) > 0.008] + [hole[0], hole[1]])

        def keep(p, t):
            return not (hole[0] < p < hole[1] and 1 < t < 2)

    panel(bm, point, along_, rows, offset=offset, thickness=thickness, mat_index=mat_index, edges=edges, keep=keep)


def deck(bm, p0, p1, half, mat_index=0, count=10, offset=0.0, edges="", thickness=0.014):
    """A piece of the body's top right across the car, as wide as half(p) each side, with rows along the bonnet's creases."""
    def point(p, t):
        c = bonnet_crease_x(p)
        x = knots([0.0, c - 0.010, c - 0.003, c + 0.003, c + 0.010, half(p)], abs(t))
        return body_point(p, v_at_x(p, x), 1 if t >= 0 else -1)

    right = steps(0, 1, 9) + [2, 3, 4] + steps(4, 5, 4)[1:]
    panel(bm, point, stations(p0, p1, count), [-t for t in reversed(right[1:])] + right, offset=offset,
          thickness=thickness, mat_index=mat_index, edges=edges, outward=Vector((0, -0.3 if p0 < 0 else 0.3, 1)))


def face(bm, end, z0=None, z1=None, x0=None, x1=None, mat_index=0, count=(48, 12), offset=0.0, edges="", thickness=0.014):
    """A piece of the flat of the nose (end 0) or the tail (1), between heights z0 and z1 and half widths x0 and x1
    (signed). None means the edge of the face, where it meets the rounded body."""
    p = (NOSE_END, TAIL_END)[end]
    low_x, low_z = face_rim(end, 2.0)
    high_z = face_rim(end, 6.0)[1]
    bottom, top = low_z if z0 is None else z0, high_z if z1 is None else z1

    # Rows and columns meet those of the rounded body round the edge, so no light shows between them.
    down, up, over = rim_levels(end, low_x, bottom, top)
    rows = merged(steps(0, 1, count[1]), up)
    cols = steps(0, 1, count[0])
    if x0 is None and x1 is None:
        cols = merged(cols, [0.5 + side * s / 2 for s in (down if z0 is None else []) + (over if z1 is None else [])
                             for side in (1, -1)])

    def rim_bottom(x):
        return face_rim(end, solve(lambda v: body_section(p, v)[0], 0.0, 2.0, min(x, low_x)))[1]

    def point(q, t):
        half = face_half(end, bottom + (top - bottom) * t)
        a, b = -half if x0 is None else x0, half if x1 is None else x1
        x = a + (b - a) * q
        s = min(abs(x) / half, 1.0)
        lo = rim_bottom(s * low_x) if z0 is None else z0
        hi = face_top(end, s * face_rim(end, 6.0)[0]) if z1 is None else z1
        return face_point(end, x, lo + (hi - lo) * t)

    panel(bm, point, cols, rows, offset=offset, thickness=thickness, mat_index=mat_index, edges=edges,
          outward=Vector((0, -1 if end == 0 else 1, 0)))


def face_patch(bm, end, x0, x1, z0, z1, offset, mat_index=0, count=(8, 4), thickness=0.010, taper=0.0):
    """Something laid on the nose or tail; with taper, its ends slope out by that much per metre of height."""
    def point(q, z):
        a, b = x0 - taper * (z - z0) / 2, x1 + taper * (z - z0) / 2
        return face_point(end, a + (b - a) * q, z)

    panel(bm, point, steps(0, 1, count[0]), steps(z0, z1, count[1]), offset=offset, thickness=thickness,
          mat_index=mat_index, outward=Vector((0, -1 if end == 0 else 1, 0)))


def deck_x(p):
    """Half width where a side panel ends on top: just inside the foot of the side glass, and at the tail in to the
    tailgate's shut line."""
    x = min(CABIN_BASE_W(p) - 0.012, BODY_W(p) * 0.915)
    return x + (TAILGATE_X - x) * ease(1.90, 1.985, p)


def deck_v(p):
    return v_at_x(p, deck_x(p))


def clad_point(p, v, side, height=CLAD):
    """A point of the cladding, standing out sideways from the body."""
    return body_point(p, v, side) + Vector((side * height, 0, 0))


def arch_cladding(bm, axle, side, end, end_top, mat_index):
    """The satin black band round a wheel arch in one piece with its feet: one runs down to the sill's cladding, the other
    on to the bumper at `end`, below the height end_top."""
    away = 1 if end > axle else -1  # from the wheel towards the bumper

    def foot(y):
        return body_section(y, 1.15)[1]

    def outer(a):
        c, t = abs(math.cos(a)), abs(math.sin(a))
        r = CLAD_RADIUS * (c**CLAD_POWER + t**CLAD_POWER) ** (-1 / CLAD_POWER)
        return axle - away * r * math.cos(a), WHEEL_Z + r * math.sin(a)

    def inner(a):
        return axle - away * ARCH_RADIUS * math.cos(a), WHEEL_Z + ARCH_RADIUS * math.sin(a)

    lines = []  # from the arch's edge out to the cladding's, all the way round: ((y, z), (y, z))
    near, far = axle - away * ARCH_RADIUS, axle - away * CLAD_RADIUS
    lines += [((near, foot(near) + (WHEEL_Z - foot(near)) * t), (far, foot(far) + (WHEEL_Z - foot(far)) * t)) for t in steps(0, 1, 4)[:-1]]
    start = math.asin(min((end_top + 0.014 - WHEEL_Z) / CLAD_RADIUS, 1.0))
    lines += [(inner(a), outer(a)) for a in steps(0, math.pi - start, 40)]
    near, top = axle + away * ARCH_RADIUS, inner(math.pi - start)[1]
    for t in steps(1, 0, 5):
        z0, z1 = foot(near) + (top - 0.008 - foot(near)) * t, foot(end) + (end_top - foot(end)) * t
        y = axle + away * math.sqrt(ARCH_RADIUS**2 - max(z0 - WHEEL_Z, 0.0) ** 2)
        lines.append(((y, z0), (end, z1)))

    def point(i, t):
        k = max(0, min(int(i), len(lines) - 2))
        (a, b), (c, d) = lines[k], lines[k + 1]
        f = i - k
        at = [(a[j] + (c[j] - a[j]) * f) * (1 - t) + (b[j] + (d[j] - b[j]) * f) * t for j in (0, 1)]
        low = away * (at[0] - axle) < 0 and at[1] < WHEEL_Z + 0.06  # it runs on level into the sill's cladding
        edge = ease(WHEEL_Z + 0.02, WHEEL_Z + 0.06, at[1]) if low else 1.0
        p = station_at(*at)
        return clad_point(p, v_at_z(p, at[1]), side, 0.0012 + (CLAD - 0.0012) * (1 - edge * ease(0.86, 0.99, t)))

    panel(bm, point, range(len(lines)), [0, 0.35, 0.86, 0.90, 0.95, 1.0], offset=0.0, thickness=0.016, mat_index=mat_index,
          edges="uUvV")


HANDLE_Z = 0.80
POCKET = (0.050, HANDLE_Z - 0.021, HANDLE_Z + 0.010)  # half length, bottom and top


def pocket(y):
    """The opening in a door's skin for the fingers."""
    return y - POCKET[0], y + POCKET[0], POCKET[1], POCKET[2]


def handle(bm, side, y, keyhole=False, button=False):
    """A body-coloured pull handle (0) over a finger pocket sunk into the door (1). The key barrel (2) and the keyless
    button if asked."""
    def point(p, z):
        return body_point(p, v_at_z(p, z), side)

    well(bm, point, steps(y - POCKET[0] + 0.0005, y + POCKET[0] - 0.0005, 6), steps(POCKET[1] + 0.0005, POCKET[2] - 0.0005, 3), 0.001, 0.020,
         mat_index=1)
    x = side_x(y, HANDLE_Z)
    blob(bm, (side * (x + 0.0078), y, HANDLE_Z + 0.004), (0.0056, 0.084, 0.0120), power=3.2)
    for d in (-0.069, 0.069):  # the feet it stands on
        blob(bm, (side * (side_x(y + d, HANDLE_Z) + 0.001), y + d, HANDLE_Z + 0.004), (0.008, 0.011, 0.0095), power=3.0)
    if button:
        blob(bm, (side * (x + 0.0126), y - 0.060, HANDLE_Z + 0.004), (0.0014, 0.0075, 0.0050), power=2.4, segments=20, rings=8, mat_index=1)
    if keyhole:
        k = y + 0.104
        at = side_x(k, HANDLE_Z + 0.004)
        rod(bm, (side * (at - 0.004), k, HANDLE_Z + 0.004), (side * (at + 0.0022), k, HANDLE_Z + 0.004), 0.0085, mat_index=2)
        rod(bm, (side * (at - 0.004), k, HANDLE_Z + 0.004), (side * (at + 0.0026), k, HANDLE_Z + 0.004), 0.0030, segments=12, mat_index=1)


def group(name, parts):
    """An empty holding the meshes of one removable component."""
    node = empty(name)
    for suffix, builder, materials, bevel in parts:
        make(f"{name}_{suffix}", builder, materials, node, bevel=bevel)
    return node


def belt_strip(bm, y0, y1, side, mat_index):
    """The bright strip along the foot of the side windows, 10 mm high."""
    cabin_panel(bm, y0, y1, 0.066, 0.103, side, mat_index=mat_index, count=(20, 1), offset=0.0102)


def glass_part(*regions):
    def build(bm):
        for y0, y1, v0, v1, side in regions:
            cabin_panel(bm, y0, y1, v0, v1, side, count=(24, 12), offset=0.002)

    return build


def screen_part(y0, y1, v0):
    """The windscreen or the rear glass: one pane across the car."""
    return lambda bm: across(bm, cabin_point, y0, y1, lambda y: v0, CABIN_V, count=(24, 32), offset=0.002)


# --- the face --------------------------------------------------------------------------------
# From the top down (docs/CAR_REVAMP.md, 5.2): the bonnet's edge, the light band, body colour, then the headlamps either side
# of the grille, the number plate across the bumper beam, the corner inlets and the skid plate.
#
# `nose_point(q, z)` runs round the front of the car at a height z: q is the half width on the flat of the nose, up to
# NOSE_Q at its edge, and goes on round the corner and back along the side.

NOSE_Q = 0.80
BUMPER_Q = NOSE_Q + BUMPER_FRONT - GAP / 2 - NOSE_END  # where the bumper meets the wing
BAND_END = 1.06  # the light band runs out to a point here, on the side


def nose_point(q, z):
    a, side = abs(q), 1 if q >= 0 else -1
    if a <= NOSE_Q:
        x = a if a <= 0.6 else 0.6 + (a - 0.6) / (NOSE_Q - 0.6) * (face_half(0, z) - 0.6)
        return face_point(0, x, z, side)
    p = NOSE_END + a - NOSE_Q
    return body_point(p, v_at_z(p, z), side)


def band_low(q):
    a = abs(q)
    return 0.752 + 0.012 * ease(0.0, 0.8, a) + 0.0255 * ease(0.78, BAND_END, a)


def band_high(q):
    a = abs(q)
    return 0.822 - 0.010 * ease(0.3, 0.8, a) - 0.0215 * ease(0.78, BAND_END, a)


def between(stops, parts):
    """Values from stop to stop, each stretch cut into its number of parts."""
    out = [stops[0]]
    for a, b, n in zip(stops, stops[1:], parts):
        out += steps(a, b, n)[1:]
    return out


def lamp_rise(a):
    """The headlamps' edges climb towards the corners."""
    return 0.022 * ease(0.54, 0.84, abs(a))


GRILLE_TOP, GRILLE_LOW = 0.655, 0.333
LAMP_A, LAMP_Z = (0.585, 0.775), (0.562, GRILLE_TOP)
INLET_A, INLET_Z = (0.688, 0.752), (0.375, 0.500)


def bumper_point(a, r):
    """The bumper's own grid, which its openings follow: a across, r up."""
    b = abs(a)
    top = band_low(max(b, 0.0)) - GAP / 2
    stops = [0.355, INLET_Z[0], INLET_Z[1], LAMP_Z[0], LAMP_Z[1], 0.760]
    rise = lamp_rise(b)
    heights = [0.355, INLET_Z[0], INLET_Z[1], LAMP_Z[0] + rise, LAMP_Z[1] + rise, top]
    i = max(0, min(len(stops) - 2, sum(r > s for s in stops) - 1))
    z = heights[i] + (heights[i + 1] - heights[i]) * (r - stops[i]) / (stops[i + 1] - stops[i])
    half = 0.42 + 0.08 * min(max((z - 0.30) / 0.355, 0.0), 1.0)  # the grille is wider at the top
    if b <= 0.5:
        b *= half / 0.5
    elif b < LAMP_A[0]:
        b = half + (LAMP_A[0] - half) * (b - 0.5) / (LAMP_A[0] - 0.5)
    return nose_point(math.copysign(b, a), z)


def offset_point(point, u, v, out):
    """A point off a surface by `out`, along its normal, away from the car."""
    p = point(u, v)
    n = (point(u + 1e-3, v) - point(u - 1e-3, v)).cross(point(u, v + 1e-3) - point(u, v - 1e-3)).normalized()
    if n.dot(p - Vector((0, min(max(p.y, -1.5), 1.5), 0.55))) < 0:
        n.negate()
    return p + n * out


def well(bm, point, us, vs, front, back, mat_index=0, floor=True, wall=0.002):
    """The sides of an opening in a surface, from `front` to `back` metres behind it, and its floor."""
    def loop(grow, out):
        u0, u1, v0, v1 = us[0] - grow, us[-1] + grow, vs[0] - grow, vs[-1] + grow
        path = [(u, v0) for u in (u0, *us[1:-1])] + [(u1, v) for v in (v0, *vs[1:-1])]
        path += [(u, v1) for u in (u1, *us[-2:0:-1])] + [(u0, v) for v in (v1, *vs[-2:0:-1])]
        return [bm.verts.new(offset_point(point, u, v, -out)) for u, v in path]

    rings = [loop(0, front), loop(0, back), loop(wall, back), loop(wall, front)]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for k in range(n):
            bm.faces.new((a[k], b[k], b[(k + 1) % n], a[(k + 1) % n])).material_index = mat_index
    if floor:
        panel(bm, point, us, vs, offset=-back, thickness=0.003, mat_index=mat_index)


def slat(bm, point, a, b, half, front, back, mat_index=0, parts=2):
    """A thin bar between two places (u, v) on a surface, standing from `front` to `back` behind it."""
    along = Vector((b[0] - a[0], b[1] - a[1], 0)).normalized()
    side = Vector((-along.y, along.x, 0)) * half
    rings = []
    for t in steps(0, 1, parts):
        u, v = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        rings.append([bm.verts.new(offset_point(point, u + side.x * s, v + side.y * s, -d))
                      for s, d in ((-0.4, front), (0.4, front), (1, back), (-1, back))])
    faces = [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    for r0, r1 in zip(rings, rings[1:]):
        faces += [bm.faces.new((r0[j], r1[j], r1[(j + 1) % 4], r0[(j + 1) % 4])) for j in range(4)]
    for f in faces:
        f.material_index = mat_index


def facets(bm, point, us, vs, back, front, mat_index=0, gap=0.003, slope=0.22):
    """What a lamp lights up: a grid of small blunt pyramids, standing from `back` to `front` behind a surface. A flat glowing
    face would look like a sticker."""
    for u0, u1 in zip(us, us[1:]):
        for v0, v1 in zip(vs, vs[1:]):
            rings = []
            for inset, depth in ((0.0, back), (slope, front)):
                a, b = gap / 2 + inset * (u1 - u0 - gap), gap / 2 + inset * (v1 - v0 - gap)
                rings.append([bm.verts.new(offset_point(point, u, v, -depth))
                              for u, v in ((u0 + a, v0 + b), (u1 - a, v0 + b), (u1 - a, v1 - b), (u0 + a, v1 - b))])
            faces = [bm.faces.new(rings[1])] + [bm.faces.new((rings[0][k], rings[0][(k + 1) % 4], rings[1][(k + 1) % 4], rings[1][k]))
                                                for k in range(4)]
            for f in faces:
                f.material_index = mat_index


def ribbon(bm, point, us, vs, offset=0.0, mat_index=0):
    """A bare sheet one face thick, for prints on glass and thin pressings."""
    grid = [[bm.verts.new(offset_point(point, u, v, offset)) for v in vs] for u in us]
    for a, b in zip(grid, grid[1:]):
        for j in range(len(vs) - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1])).material_index = mat_index


LETTERS = {}


def lettering(bm, text, size, place, height, mat_index=0):
    """Raised letters, as real geometry: place(x, y) gives the point and the normal under each corner of them."""
    if text not in LETTERS:
        curve = bpy.data.curves.new("Letters", "FONT")
        curve.body, curve.resolution_u, curve.align_x, curve.align_y = text, 2, "CENTER", "CENTER"
        obj = bpy.data.objects.new("Letters", curve)
        mesh = obj.to_mesh()
        edges = {}
        for polygon in mesh.polygons:
            ring = list(polygon.vertices)
            for a, b in zip(ring, ring[1:] + ring[:1]):
                edges[a, b] = edges.get((a, b), 0) + 1
        LETTERS[text] = ([(v.co.x, v.co.y) for v in mesh.vertices], [list(p.vertices) for p in mesh.polygons],
                         [(a, b) for a, b in edges if (b, a) not in edges])
        obj.to_mesh_clear()
        bpy.data.objects.remove(obj)
        bpy.data.curves.remove(curve)
    points, polygons, rim = LETTERS[text]
    low, high = [], []
    for x, y in points:
        p, n = place(x * size, y * size)
        low.append(bm.verts.new(p))
        high.append(bm.verts.new(p + n * height))
    faces = [bm.faces.new([high[i] for i in p]) for p in polygons]
    faces += [bm.faces.new([low[i] for i in reversed(p)]) for p in polygons]
    faces += [bm.faces.new((low[a], low[b], high[b], high[a])) for a, b in rim]
    for f in faces:
        f.material_index = mat_index


def badge(bm, centre, normal, radius, mat_index=0, height=0.005):
    """The Aster star: the outline of a star with six slender rays, like the flower, ridged so that it glints. `radius` is to
    its points. The rays are kept slim so that it does not read as two crossed triangles."""
    normal = Vector(normal).normalized()
    across_ = Vector((0, 0, 1)).cross(normal).normalized()
    up = normal.cross(across_).normalized()

    def star(scale, out):
        points = []
        for k in range(12):
            r = radius * scale * (1 if k % 2 == 0 else 0.36)
            a = math.pi / 2 + math.pi * k / 6
            points.append(bm.verts.new(Vector(centre) + (across_ * math.cos(a) + up * math.sin(a)) * r + normal * out))
        return points

    rings = [star(1.0, 0.0), star(0.96, height), star(0.66, height), star(0.58, height * 0.5), star(0.58, 0.0)]
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for k in range(12):
            bm.faces.new((a[k], b[k], b[(k + 1) % 12], a[(k + 1) % 12])).material_index = mat_index


# --- the tail --------------------------------------------------------------------------------
# From the top down (docs/CAR_REVAMP.md, 5.5): the tailgate's edge, the lamps joined by a gloss black band, the crease, the
# number plate in its recess, then the bumper: painted above, black below, with a skid plate.
#
# `tail_point(q, z)` is nose_point's twin: q is the half width on the flat of the tail up to TAIL_Q, then the way round the
# corner and forward along the side.

TAIL_Q = 0.79
TAIL_SIDE = TAIL_Q + TAIL_END - BUMPER_REAR  # where the bumper and the corner of the body meet the side
TAIL_LAMP_A = (TAILGATE_X + GAP / 2 + 0.001, 0.966)  # the lamp on the body, from the tailgate's shut line round to the side
TAIL_LAMP_Z = (0.812, 0.900)
TAIL_SPLIT = -0.013  # above the lamps the corner goes on from just under the shoulder crease
REAR_LINE = 0.462  # the bumper is black below this
REAR_SKID = (0.424, 0.386)  # the skid plate's half width and its top
PLATE_X, PLATE_Z = 0.284, (0.636, 0.766)  # the recess for the number plate
FOG_A, FOG_Z = (0.545, 0.655), (0.404, 0.444)


def tail_point(q, z):
    a, side = abs(q), 1 if q >= 0 else -1
    if a <= TAIL_Q:
        x = a if a <= 0.62 else 0.62 + (a - 0.62) / (TAIL_Q - 0.62) * (face_half(1, z) - 0.62)
        return face_point(1, x, z, side)
    p = TAIL_END - a + TAIL_Q
    return body_point(p, v_at_z(p, z), side)


def tail_split(a):
    return crease_z(TAIL_END - max(abs(a) - TAIL_Q, 0.0)) + TAIL_SPLIT


def tail_corner(a, r):
    """The corner's own grid, which the lamp follows: a across, r up. The lamp narrows along the side and its end leans."""
    b = abs(a)
    stops = [TAILGATE_Z + GAP / 2, TAIL_CREASE, *TAIL_LAMP_Z, TAIL_LAMP_Z[1] + 0.011]
    end = ease(0.80, TAIL_LAMP_A[1], b)
    heights = [stops[0], TAIL_CREASE, TAIL_LAMP_Z[0] + 0.022 * end, TAIL_LAMP_Z[1] - 0.004 * end, tail_split(b)]
    i = max(0, min(len(stops) - 2, sum(r > s for s in stops) - 1))
    z = heights[i] + (heights[i + 1] - heights[i]) * (r - stops[i]) / (stops[i + 1] - stops[i])
    b += 0.30 * (z - 0.856) * ease(0.80, 0.93, b) * (1 - ease(0.968, TAIL_SIDE, b))
    return tail_point(math.copysign(b, a), z)


def hood_point(u, t):
    """The bonnet in one sheet: u is metres back from the nose's edge, or, below 0, down its face to the light band."""
    p = NOSE_END + max(u, 0.0)
    c = bonnet_crease_x(p)
    x = knots([0.0, c - 0.010, c - 0.003, c + 0.003, c + 0.010, HOOD_X], abs(t))
    side = 1 if t >= 0 else -1
    if u >= 0:
        return body_point(p, v_at_x(p, x), side)
    top = face_top(0, x)
    return face_point(0, x, top + (band_high(x) + GAP / 2 - top) * -u, side)


WING_X = HOOD_X + GAP


def wing_point(u, r, side):
    """The front wing in one sheet, from the light band's upper edge back to the door: u is metres back from the nose's
    edge, or, below 0, the corner of the nose's face between the bonnet and the band."""
    p = NOSE_END + max(u, 0.0)
    line = band_high(NOSE_Q + p - NOSE_END) + GAP / 2
    z = max(crease_z(p), line + 0.022)
    v = knots([v_at_z(p, min(arch_z(p), line - 0.01)), v_at_z(p, line), *(v_at_z(p, z + d) for d in CREASE_ROWS),
               v_at_x(p, WING_X)], r)
    if u >= 0:
        return body_point(p, v, side)
    rim = face_rim(0, v)
    corner = (WING_X, band_high(WING_X) + GAP / 2)
    x, z = (a + (b - a) * -0.96 * u for a, b in zip(rim, corner))
    return face_point(0, x, z, side)


def build_panels():
    global CARD
    CARD = [cabin.TRIM, cabin.SOFT, cabin.FABRIC, CHROME]  # a door card's materials
    for side, lr in ((1, "L"), (-1, "R")):
        front, rear = f"F{lr}", f"R{lr}"

        def fender(bm, side=side):
            front_end, door_end = BUMPER_FRONT + GAP / 2, -0.815 - GAP / 2
            ahead = stations(NOSE_END, front_end, 10)
            us = [-1, -0.75, -0.5, -0.25] + [p - NOSE_END for p in ahead + stations(front_end, door_end, 26)[1:]]
            rows = steps(0, 1, 11) + [1.5, 2, 3, 4, 5] + steps(5, 6, 6)[1:]
            panel(bm, lambda u, r: wing_point(u, r, side), us, rows, offset=0.0, thickness=0.014, edges="UvV",
                  keep=lambda u, r: r > 1 or u > front_end - NOSE_END)
            seam = NOSE_Q + BUMPER_FRONT - NOSE_END  # a strip behind the bumper's shut line, or daylight shows through it
            panel(bm, lambda q, z: nose_point(side * q, z), steps(seam - 0.014, seam + 0.014, 2), steps(0.28, band_low(seam), 10),
                  offset=-0.0150, thickness=0.002, mat_index=1)
            arch_cladding(bm, -AXLE_Y, side, BUMPER_FRONT + GAP / 2, CLAD_TOP, 1)

        group(f"Panel_Fender{lr}", [("Skin", fender, [PAINT, CLADDING], 0)])

        def door(y0, y1, glass_from, glass_to, handle_y, side=side, keyhole=False):
            """A door skin with its black window frame (1), a bright strip along the belt (3) and rubber round the glass (4).
            A rear door's lower edge runs up round the wheel arch's cladding."""
            def build(bm):
                skin(bm, y0, y1, lambda p: v_at_z(p, arch_z(p, SILL_Z, DOOR_ARCH_RADIUS, CLAD_POWER) if p > 0 else SILL_Z), deck_v,
                     side, count=(26, 13), edges="uUvV", crease=True, hole=pocket(handle_y))
                end = y1 - 0.01
                cabin_panel(bm, y0 + 0.01, end, 0.0, 0.14, side, mat_index=1, count=(24, 2), offset=0.008)  # belt
                cabin_panel(bm, y0 + 0.03, end, 1.70, 1.80, side, mat_index=1, count=(24, 2), offset=0.006)  # top frame
                if glass_from > y0 + 0.04:  # black B pillar trim at the front of a rear door
                    cabin_panel(bm, y0 + 0.004, glass_from, 0.10, 1.78, side, mat_index=1, count=(2, 10), offset=0.006)
                cabin_panel(bm, glass_to, end, 0.10, 1.78, side, mat_index=1, count=(2, 10), offset=0.006)
                belt_strip(bm, y0 + 0.01, end, side, 3)
                rubber = dict(side=side, mat_index=4, offset=0.0042)
                cabin_panel(bm, max(glass_from, y0 + 0.03), glass_to, 0.138, 0.158, count=(8, 1), **rubber)
                cabin_panel(bm, max(glass_from, y0 + 0.03), glass_to, 1.682, 1.702, count=(14, 1), **rubber)
                cabin_panel(bm, glass_to - 0.006, glass_to + 0.001, 0.14, 1.70, count=(1, 5), **rubber)
                if glass_from > y0 + 0.04:
                    cabin_panel(bm, glass_from - 0.001, glass_from + 0.006, 0.14, 1.70, count=(1, 5), **rubber)
                handle(bm, side, handle_y, keyhole, button=y0 < 0)

            return build

        group(f"Panel_Door{front}", [
            ("Skin", door(-0.815, 0.388, -0.86, 0.33, 0.22, keyhole=side < 0), [PAINT, GLOSS_BLACK, CHROME, SILVER, RUBBER], 0),
            ("Glass", glass_part((-0.86, 0.335, 0.1, 1.76, side)), [GLASS], 0),
            ("Card", cabin.door_card(-0.795, 0.372, side, False, side < 0), CARD, 0),
        ])
        group(f"Panel_Door{rear}", [
            ("Skin", door(0.388, REAR_DOOR_REACH, 0.445, REAR_DOOR_REACH - 0.026, 0.86), [PAINT, GLOSS_BLACK, CHROME, SILVER, RUBBER], 0),
            ("Glass", glass_part((0.44, REAR_DOOR_REACH - 0.028, 0.1, 1.76, side)), [GLASS_PRIVACY], 0),
            ("Card", cabin.door_card(0.404, REAR_DOOR_REACH - 0.016, side, True, False), CARD, 0),
        ])

        def quarter(bm, side=side):
            back = REAR_DOOR_REACH + GAP / 2
            radius = DOOR_ARCH_RADIUS - GAP
            skin(bm, AXLE_Y - radius + 0.0005, back, lambda p: v_at_z(p, arch_z(p)),  # between the rear door and the arch
                 lambda p: v_at_z(p, arch_z(p, 0.30, radius, CLAD_POWER)), side, count=(8, 6), edges="vV")
            skin(bm, back, BUMPER_REAR, lambda p: v_at_z(p, arch_z(p, WHEEL_Z)), deck_v, side, count=(18, 13), edges="vV", crease=True,
                 hole=FLAP if side < 0 else None)
            # The corner: one sheet round it with the lamp's opening in it, and above that the shoulder and the tailgate's side.
            cols = between([TAILGATE_X, 0.70, TAIL_Q, 0.90, TAIL_LAMP_A[1], TAIL_SIDE], (3, 4, 9, 4, 2))
            rows = between([TAILGATE_Z + GAP / 2, TAIL_CREASE - 0.006, TAIL_CREASE + 0.006, *TAIL_LAMP_Z, TAIL_LAMP_Z[1] + 0.011], (5, 2, 1, 4, 1))
            panel(bm, lambda a, r: tail_corner(side * a, r), cols, rows, offset=0.0, thickness=0.014, edges="uv",
                  keep=lambda a, r: not (a < TAIL_LAMP_A[1] and TAIL_LAMP_Z[0] < r < TAIL_LAMP_Z[1]))

            # The two sheets butt here with their rows at different heights; a strip behind keeps the join from showing.
            panel(bm, lambda p, z: body_point(p, v_at_z(p, z), side), steps(BUMPER_REAR - 0.010, BUMPER_REAR + 0.010, 2),
                  steps(TAILGATE_Z + 0.004, crease_z(BUMPER_REAR) + 0.02, 14), offset=-0.0004, thickness=0.002)

            def shoulder(p, r):
                z = crease_z(p)
                return body_point(p, knots([*(v_at_z(p, z + d) for d in CREASE_ROWS), deck_v(p)], r), side)

            panel(bm, shoulder, stations(BUMPER_REAR, TAIL_END, 8), [0, 1, 2, 3] + steps(3, 4, 6)[1:], offset=0.0, thickness=0.014, edges="V")
            x0, x1 = (TAILGATE_X, None) if side > 0 else (None, -TAILGATE_X)
            face(bm, 1, tail_split(0), None, x0, x1, count=(8, 5), edges="u" if side > 0 else "U")
            arch_cladding(bm, AXLE_Y, side, BUMPER_REAR, REAR_LINE, 1)
            cabin_panel(bm, REAR_DOOR_REACH, 1.075, 0.0, 1.85, side, mat_index=2, count=(4, 12), offset=0.006)
            cabin_panel(bm, 1.070, 1.272, 0.0, 0.14, side, mat_index=2, count=(6, 2), offset=0.006)  # under the quarter glass
            cabin_panel(bm, 1.070, 1.272, 1.70, 1.85, side, mat_index=2, count=(6, 2), offset=0.006)  # and over it
            belt_strip(bm, REAR_DOOR_REACH + GAP / 2, 1.262, side, 3)
            for y0, y1, v0, v1, count in ((1.07, 1.272, 0.138, 0.158, (3, 1)), (1.07, 1.272, 1.682, 1.702, (3, 1)),
                                          (1.074, 1.081, 0.14, 1.70, (1, 5)), (1.262, 1.269, 0.14, 1.70, (1, 5))):
                cabin_panel(bm, y0, y1, v0, v1, side, mat_index=4, count=count, offset=0.0042)
            cabin_panel(bm, 1.27, CABIN_END, 0.0, 1.85, side, count=(28, 12), edges="V")  # rear pillar, down to the tail

            def foot(v, down):
                """The pillar's foot, from its back edge down to the body."""
                return cabin_point(CABIN_END - 0.003, v, side) + Vector((0, 0.10 * down, -down))

            panel(bm, foot, steps(0.4, 1.87, 6), [-0.004, 0.030, 0.062], offset=0.0, thickness=0.003, outward=Vector((0, 1, 0)))

            def float_panel(y, t):
                """Gloss black from the side glass up to the rear window, so the roof seems to float."""
                z = 0.998 + 0.30 * ease(1.10, 1.98, y) ** 1.3
                low = min(solve(lambda v: cabin_point(y, v).z, 0.0, 2.0, z), 1.845)
                return cabin_point(y, low + (1.85 - low) * t, side)

            panel(bm, float_panel, steps(1.268, 1.84, 28), steps(0, 1, 10), offset=0.0075, thickness=0.004, mat_index=2)
            if side < 0:  # the fuel flap, flush in its opening, with a notch for a finger
                def flap(p, z):
                    return body_point(p, v_at_z(p, z), side)

                y0, y1, z0, z1 = FLAP
                panel(bm, flap, steps(y0 - 0.006, y1 + 0.006, 6), steps(z0 - 0.006, z1 + 0.006, 5), offset=-0.0145, thickness=0.002, mat_index=1)
                panel(bm, flap, steps(y0 + 0.003, y1 - 0.003, 8), steps(z0 + 0.003, z1 - 0.003, 6), offset=0.0, thickness=0.006, edges="uUvV")
                z = (z0 + z1) / 2
                blob(bm, offset_point(flap, y1 - 0.010, z, -0.0035), (0.0045, 0.0085, 0.013), power=2.2, segments=20, rings=10, mat_index=1)

        group(f"Panel_Quarter{lr}", [
            ("Skin", quarter, [PAINT, CLADDING, GLOSS_BLACK, SILVER, RUBBER], 0),
            ("Glass", glass_part((1.075, 1.275, 0.1, 1.74, side)), [GLASS_PRIVACY], 0),
        ])

    def side_skirts(bm):
        """0 cladding along the sills, in line with that round the arches, 1 a bright strip."""
        reach = AXLE_Y - CLAD_RADIUS - GAP
        for side in (1, -1):
            def sill(y, t, side=side):
                v = 1.12 + (v_at_z(y, CLAD_TOP) - 1.12) * t
                return clad_point(y, v, side, 0.0012 + (CLAD - 0.0012) * (1 - ease(0.86, 0.99, t)))

            panel(bm, sill, steps(-reach, reach, 24), [0, 0.2, 0.45, 0.86, 0.90, 0.95, 1.0], offset=0.0, thickness=0.014, edges="uUvV")
            panel(bm, lambda y, z: clad_point(y, v_at_z(y, z), side, CLAD), steps(-reach + 0.02, reach - 0.02, 24), [0.292, 0.302],
                  offset=0.002, thickness=0.004, mat_index=1, edges="uUvV")

    group("Panel_SideSkirts", [("Trim", side_skirts, [CLADDING, SILVER], 0)])

    def front_bumper(bm):
        """0 paint, 1 black plastic, 2 satin silver, 3 number plate, 4 gloss black, 5 cladding."""
        a_stops = [0, 0.5, LAMP_A[0], INLET_A[0], INLET_A[1], LAMP_A[1], NOSE_Q, NOSE_Q + ROUND["length"][0], BUMPER_Q]
        right = between(a_stops, (10, 2, 4, 3, 1, 1, 7, 6))
        cols = [-a for a in reversed(right[1:])] + right
        rows = between([0.355, INLET_Z[0], INLET_Z[1], LAMP_Z[0], LAMP_Z[1], 0.760], (1, 4, 2, 3, 8))

        def painted(a, r):
            a = abs(a)
            grille = a < 0.5 and r < GRILLE_TOP
            lamp = LAMP_A[0] < a < LAMP_A[1] and LAMP_Z[0] < r < LAMP_Z[1]
            inlet = INLET_A[0] < a < INLET_A[1] and INLET_Z[0] < r < INLET_Z[1]
            return not (grille or lamp or inlet)

        panel(bm, bumper_point, cols, rows, offset=0.0, thickness=0.014, edges="uUvV", keep=painted)

        # The light band: gloss black, sunk between the bonnet and the bumper, with the star in its middle.
        band = between([-BAND_END, -NOSE_Q, NOSE_Q, BAND_END], (10, 32, 10))
        panel(bm, lambda q, t: nose_point(q, band_low(q) - 0.004 + (band_high(q) - band_low(q) + 0.008) * t), band, steps(0, 1, 4),
              offset=-0.013, thickness=0.004, mat_index=4)
        z = (band_low(0) + band_high(0)) / 2
        centre = offset_point(nose_point, 0.0, z, -0.0125)
        badge(bm, centre, centre - offset_point(nose_point, 0.0, z, -0.03), 0.032, mat_index=2, height=0.006)

        # The grille: a black field with an opening above the bumper beam and one below it, the radiator behind both.
        def field(a, z):
            half = 0.42 + 0.08 * min(max((z - 0.30) / 0.355, 0.0), 1.0)
            return nose_point(a * half / 0.5, z)

        wide, upper, lower = 0.462, (0.577, 0.643), (0.349, 0.432)
        xs = between([-0.497, -wide, wide, 0.497], (1, 24, 1))
        panel(bm, field, xs, between([GRILLE_LOW, lower[0], lower[1], upper[0], upper[1], GRILLE_TOP - 0.003], (1, 3, 3, 3, 1)),
              offset=-0.006, thickness=0.010, mat_index=1, edges="uUvV",
              keep=lambda a, z: not (abs(a) < wide and (lower[0] < z < lower[1] or upper[0] < z < upper[1])))
        for low, high in (lower, upper):
            well(bm, field, steps(-wide + 0.0005, wide - 0.0005, 16), steps(low + 0.0005, high - 0.0005, 2), 0.008, 0.052, mat_index=1,
                 floor=False)
            lean = (high - low) * 0.75  # bars that lean out from the middle, like a spread fan
            for k in range(-17, 18):
                a = 0.0268 * k
                tip = a + math.copysign(lean, a) * min(abs(k) / 4, 1)
                if abs(tip) < wide:
                    slat(bm, field, (a, low), (tip, high), 0.0032, 0.014, 0.034, mat_index=4)
                elif abs(a) < wide:
                    share = (wide - abs(a)) / abs(tip - a)
                    slat(bm, field, (a, low), (a + (tip - a) * share, low + (high - low) * share), 0.0032, 0.014, 0.034, mat_index=4)
            middle = (low + high) / 2
            slat(bm, field, (-wide, middle), (wide, middle), 0.0022, 0.011, 0.034, mat_index=2, parts=24)

        # The number plate, on the closed part of the grille in front of the bumper beam.
        def on_plate(x, y, out):
            return offset_point(nose_point, x, 0.5035 + y, out)

        panel(bm, lambda x, y: on_plate(x, y, 0.0), steps(-0.268, 0.268, 8), steps(-0.058, 0.058, 2), offset=-0.0035, thickness=0.004,
              mat_index=1, outward=Vector((0, -1, 0)))
        panel(bm, lambda x, y: on_plate(x, y, 0.0), steps(-0.260, 0.260, 8), steps(-0.052, 0.052, 2), offset=0.0, thickness=0.004,
              mat_index=3, edges="uUvV", outward=Vector((0, -1, 0)))
        lettering(bm, "ASTER A1", 0.086, lambda x, y: (on_plate(x, y, 0.0), Vector((0, -1, 0))), 0.0015, mat_index=4)
        for x in (-0.243, 0.243):  # its screws
            rod(bm, on_plate(x, 0, -0.001), on_plate(x, 0, 0.0018), 0.005, segments=12, mat_index=2)

        # Black corners under the paint, and the skid plate between them, both turned under the car.
        def under(p, x):
            return body_point(p, solve(lambda v: body_section(p, v)[0], 0.0, 1.0, abs(x)), 1 if x >= 0 else -1)

        skid, low = 0.424, 0.2805
        panel(bm, nose_point, steps(-skid, skid, 16), steps(low, GRILLE_LOW - 0.004, 3), offset=0.0, mat_index=2, edges="uUV")
        panel(bm, under, stations(NOSE_END, -1.84, 4), steps(-skid, skid, 12), offset=0.0, mat_index=2, edges="UvV",
              outward=Vector((0, -0.3, -1)))
        for side in (1, -1):
            def edge(p, t, side=side):
                wide_ = body_section(p, 1.0)[0]
                return under(p, side * (skid + GAP + (wide_ - skid - GAP) * t))

            def corner(q, t, side=side):  # its lower edge follows the floor, which drops behind the nose
                foot = body_point(NOSE_END + q - NOSE_Q, 1.0, side).z if q > NOSE_Q else low
                return nose_point(side * q, max(foot, 0.0) + (0.351 - foot) * t)

            panel(bm, corner, between([skid + GAP, NOSE_Q, BUMPER_Q], (6, 12)), steps(0, 1, 3),
                  offset=0.0, mat_index=5, edges="uUV")
            panel(bm, edge, stations(NOSE_END, BUMPER_FRONT - GAP / 2, 6), steps(0, 1, 5), offset=0.0, mat_index=5, edges="Uv",
                  outward=Vector((0, -0.3, -1)))
            inlet = lambda a, r: bumper_point(side * a, r)  # noqa: E731
            well(bm, inlet, steps(INLET_A[0] + 0.003, INLET_A[1] - 0.003, 3), steps(INLET_Z[0] + 0.003, INLET_Z[1] - 0.003, 4), 0.003, 0.032,
                 mat_index=1)
            middle = sum(INLET_A) / 2
            slat(bm, inlet, (middle, INLET_Z[0] + 0.002), (middle, INLET_Z[1] - 0.002), 0.004, 0.008, 0.030, mat_index=4, parts=4)
            for a, r, size, mat in ((0.600, 0.435, 0.0105, 0), (0.600, 0.435, 0.0130, 1)):  # parking sensor in its ring
                rod(bm, offset_point(inlet, a, r, -0.004), offset_point(inlet, a, r, 0.0012 if mat == 0 else 0.0006), size, segments=24,
                    mat_index=mat)
        panel(bm, bumper_point, steps(0.575, 0.625, 3), steps(0.505, 0.545, 2), offset=0.0012, thickness=0.004, edges="uUvV")  # tow eye cover

    group("Panel_FrontBumper", [("Skin", front_bumper, [PAINT, PLASTIC, SILVER, PLATE, GLOSS_BLACK, CLADDING], 0)])

    def rear_bumper(bm):
        """0 paint, 1 cladding, 2 satin silver, 3 black plastic, 4 rear fog lamp (its circuit), 5 red lens, 6 reflector."""
        reach, top = TAIL_SIDE - GAP / 2, TAILGATE_Z - GAP / 2
        right = between([0, REAR_SKID[0] + GAP, *FOG_A, 0.70, TAIL_Q, TAIL_Q + ROUND["length"][1], reach], (9, 2, 3, 1, 4, 8, 4))
        cols = [-a for a in reversed(right[1:])] + right
        panel(bm, tail_point, cols, between([REAR_LINE + GAP, 0.583, top], (5, 5)), offset=0.0, thickness=0.014, edges="uUvV")
        panel(bm, tail_point, cols, between([REAR_SKID[1] + GAP, *FOG_Z, REAR_LINE], (1, 2, 1)), offset=0.0, thickness=0.012, mat_index=1,
              edges="uUV", keep=lambda a, z: not (FOG_A[0] < abs(a) < FOG_A[1] and FOG_Z[0] < z < FOG_Z[1]))

        def under(p, x):
            return body_point(p, solve(lambda v: body_section(p, v)[0], 0.0, 1.0, abs(x)), 1 if x >= 0 else -1)

        skid, low = REAR_SKID[0], body_section(TAIL_END, 0.5)[1] + 0.0005
        panel(bm, tail_point, steps(-skid, skid, 16), steps(low, REAR_SKID[1], 4), offset=0.0, mat_index=2, edges="uUV")
        panel(bm, under, stations(1.90, TAIL_END, 4), steps(-skid, skid, 12), offset=0.0, mat_index=2, edges="uvV",
              outward=Vector((0, 0.3, -1)))
        for side in (1, -1):
            def edge(p, t, side=side):
                wide = body_section(p, 1.0)[0]
                return under(p, side * (skid + GAP + (wide - skid - GAP) * t))

            def corner(q, t, side=side):  # its lower edge follows the floor, which drops ahead of the tail
                foot = body_point(TAIL_END - q + TAIL_Q, 1.0, side).z if q > TAIL_Q else low
                return tail_point(side * q, foot + (REAR_SKID[1] + GAP - foot) * t)

            panel(bm, corner, [a for a in right if a >= skid + GAP - 1e-6], steps(0, 1, 3), offset=0.0, mat_index=1, edges="uU")
            panel(bm, edge, stations(BUMPER_REAR + GAP / 2, TAIL_END, 5), steps(0, 1, 5), offset=0.0, mat_index=1, edges="uv",
                  outward=Vector((0, 0.3, -1)))

            def at(a, z, side=side):
                return tail_point(side * a, z)

            # A lamp each side between the skid plate and the corner; only the right one is wired, as a car has one rear fog lamp.
            us, vs = steps(FOG_A[0] + 0.002, FOG_A[1] - 0.002, 4), steps(FOG_Z[0] + 0.002, FOG_Z[1] - 0.002, 2)
            well(bm, at, us, vs, 0.003, 0.026, mat_index=3)
            facets(bm, at, steps(us[0] + 0.004, us[-1] - 0.004, 4), [vs[0] + 0.003, vs[-1] - 0.003], 0.024, 0.010, mat_index=4 if side < 0 else 6)
            panel(bm, at, us, vs, offset=-0.0015, thickness=0.003, mat_index=5)
            panel(bm, at, steps(0.748, 0.772, 3), steps(0.372, 0.448, 3), offset=0.0035, thickness=0.006, mat_index=6, edges="uUvV")  # reflector, upright
            for a in (0.235, 0.655):  # parking sensors
                rod(bm, offset_point(at, a, 0.528, -0.004), offset_point(at, a, 0.528, 0.0006), 0.0130, segments=16, mat_index=3)
                rod(bm, offset_point(at, a, 0.528, -0.004), offset_point(at, a, 0.528, 0.0012), 0.0105, segments=16)

    group("Panel_RearBumper", [("Skin", rear_bumper, [PAINT, CLADDING, SILVER, PLASTIC, LIT_FOG, TAIL_LENS, REFLECTOR], 0)])

    def tailgate(bm):
        """0 paint, 1 satin silver, 2 gloss black, 3 black plastic, 4 tail light guides, 5 high brake light, 6 reversing lamps, 7 number
        plate lamps, 8 number plate, 9 red lens, 10 clear lens, 11 rubber."""
        half, (low, high) = TAILGATE_X - GAP, TAIL_LAMP_Z

        def tail(x, z):
            return face_point(1, x, z)

        back = Vector((0, 1, 0))
        deck(bm, 1.86, TAIL_END, lambda p: deck_x(p) - GAP, count=6, edges="vV")
        face(bm, 1, high, None, -half, half, count=(32, 6), edges="uUv")
        panel(bm, tail, between([-half, -PLATE_X, PLATE_X, half], (8, 12, 8)),
              between([TAILGATE_Z + GAP / 2, *PLATE_Z, TAIL_CREASE - 0.005, TAIL_CREASE + 0.005, low], (1, 5, 1, 2, 1)), offset=0.0, thickness=0.014,
              edges="uUvV", keep=lambda x, z: not (abs(x) < PLATE_X and PLATE_Z[0] < z < PLATE_Z[1]), outward=back)

        # The band that joins the lamps: gloss black, sunk like the one in front, with the star in its middle and a line of light.
        panel(bm, tail, steps(-half - 0.001, half + 0.001, 24), steps(low - 0.004, high + 0.004, 2), offset=-0.013, thickness=0.004, mat_index=2,
              outward=back)
        middle = (low + high) / 2
        badge(bm, offset_point(tail, 0.0, middle, -0.0125), back, 0.034, mat_index=1, height=0.006)
        shelf = low + 0.003 + 0.056  # as in the lamps on the body (tail_lamp)
        for side in (1, -1):
            def band(x, z, side=side):
                return tail(side * x, z)

            end, first = half - 0.001, 0.462
            panel(bm, band, steps(0.062, end, 10), [shelf + 0.009, shelf + 0.0135, shelf + 0.018], offset=-0.009, thickness=0.004, mat_index=4,
                  outward=back)
            facets(bm, band, steps(first + 0.010, end - 0.006, 4), steps(low + 0.008, shelf - 0.002, 2), 0.0125, 0.004, mat_index=6)
            slat(bm, band, (first, shelf + 0.003), (end, shelf + 0.003), 0.0016, 0.004, 0.0125, mat_index=3)
            panel(bm, band, steps(first, end, 4), [low + 0.003, shelf], offset=-0.0015, thickness=0.002, mat_index=10, outward=back)
            panel(bm, band, steps(first, end, 4), [shelf, high - 0.003], offset=-0.0015, thickness=0.002, mat_index=9, outward=back)

        # The number plate in its recess, with the release pad, the camera and two lamps under the recess's upper edge.
        z0, z1 = PLATE_Z
        well(bm, tail, steps(-PLATE_X + 0.001, PLATE_X - 0.001, 12), steps(z0 + 0.001, z1 - 0.001, 4), 0.002, 0.028, mat_index=3)

        def on_plate(x, y, out):
            return offset_point(tail, -x, 0.6955 + y, out - 0.0225)

        panel(bm, lambda x, y: on_plate(x, y, 0.0), steps(-0.260, 0.260, 8), steps(-0.052, 0.052, 2), offset=0.0, thickness=0.004, mat_index=8,
              edges="uUvV", outward=back)
        lettering(bm, "ASTER A1", 0.086, lambda x, y: (on_plate(x, y, 0.0), back), 0.0015, mat_index=2)
        for x in (-0.243, 0.243):
            rod(bm, on_plate(x, 0, -0.001), on_plate(x, 0, 0.0018), 0.005, segments=12, mat_index=1)
        y = tail(0.0, z1).y
        box(bm, (-0.205, y - 0.026, z1 - 0.013), (0.205, y - 0.004, z1 - 0.001), 3)
        box(bm, (-0.050, y - 0.022, z1 - 0.0155), (0.050, y - 0.006, z1 - 0.012), 11)  # the pad that opens it
        for x in (-0.145, 0.145):
            box(bm, (x - 0.020, y - 0.021, z1 - 0.0150), (x + 0.020, y - 0.009, z1 - 0.012), 7)
        rod(bm, (0.078, y - 0.018, z1 - 0.009), (0.078, y - 0.003, z1 - 0.011), 0.0075, segments=16, mat_index=2)  # reversing camera
        for text, x in (("ASTER", 0.440), ("A1", -0.440)):
            lettering(bm, text, 0.056, lambda u, v: (offset_point(tail, x - u, 0.700 + v, -0.0005), back), 0.0035, mat_index=1)

        # The spoiler carries the roof on over the window, and turns up a little at its edge. Two fins join it to the pillars.
        length = 0.165

        def spoiler(d, t):
            p = cabin_point(ROOF_END, CABIN_V - abs(t) * (CABIN_V - 1.95), 1 if t >= 0 else -1)
            d *= 1 - 0.30 * abs(t) ** 4
            return p + Vector((0, d, -0.085 * d + 0.22 * d * d + 0.006 * ease(0.0, 0.05, d)))

        panel(bm, spoiler, between([GAP / 2, 0.05, length], (4, 4)), steps(-1, 1, 32), offset=0.006, thickness=0.026, edges="uUvV",
              outward=Vector((0, 0, 1)))

        def edge(t, h):
            """The spoiler's back edge, h up from its lower corner."""
            return spoiler(length, t) + Vector((0, 0, h - 0.0195))

        panel(bm, edge, steps(-0.46, 0.46, 12), [0.004, 0.020], offset=0.0012, thickness=0.004, mat_index=2, outward=back)
        facets(bm, edge, steps(-0.42, 0.42, 18), [0.0065, 0.0175], -0.0010, -0.0040, mat_index=5, gap=0.002, slope=0.12)
        panel(bm, edge, steps(-0.435, 0.435, 12), [0.005, 0.019], offset=0.0062, thickness=0.0015, mat_index=9, outward=back)
        for side in (1, -1):
            def fin(y, t, side=side):
                s = min((y - 1.575) / 0.265, 1.0)
                return cabin_point(y, 1.885, side) + Vector((-0.014 * side * t, (0.092 * (1 - s) ** 1.3 + 0.010) * t, -0.012 * (1 - s) * t))

            panel(bm, fin, steps(1.575, 1.84, 12), steps(0, 1, 2), offset=0.0075, thickness=0.010, mat_index=2, edges="uUV", outward=Vector((side, 0, 0)))

        # The rear window's printed border and heater lines, and its wiper.
        for side in (1, -1):
            cabin_panel(bm, ROOF_END + 0.004, CABIN_END, 1.86, 2.2, side, count=(20, 4), mat_index=2)
        for y0, y1 in ((ROOF_END + 0.004, ROOF_END + 0.075), (CABIN_END - 0.030, CABIN_END - 0.002)):
            across(bm, cabin_point, y0, y1, lambda y: 2.2, CABIN_V, offset=0.005, count=(2, 24), mat_index=2)

        def apron(t, down):
            """Black behind the window's foot, down to under the painted edge, so no daylight shows through there."""
            p = cabin_point(CABIN_END - 0.004, CABIN_V - abs(t) * (CABIN_V - 1.86), 1 if t >= 0 else -1)
            return p + Vector((0, 0.10 * down, -down))

        panel(bm, apron, steps(-1, 1, 20), [-0.004, 0.030, 0.062], offset=0.0, thickness=0.003, mat_index=2, outward=back)

        def window(y, t):
            return cabin_point(y, CABIN_V - abs(t) * (CABIN_V - 2.2), 1 if t >= 0 else -1)

        for k in range(10):
            y = ROOF_END + 0.092 + 0.0275 * k
            ribbon(bm, window, [y - 0.0007, y + 0.0007], steps(-0.94, 0.94, 18), offset=0.0026, mat_index=3)
        for t in (-0.94, 0.94):
            ribbon(bm, window, steps(ROOF_END + 0.088, ROOF_END + 0.344, 6), [t - 0.006, t + 0.006], offset=0.0026, mat_index=3)

        def on_glass(y, t, out):
            return offset_point(window, y, t, out)

        foot = CABIN_END - 0.014
        cap = on_glass(foot, 0.0, 0.0)
        blob(bm, on_glass(foot, 0.0, 0.016), (0.024, 0.017, 0.015), power=2.6, segments=20, rings=8, mat_index=3)  # over its motor
        arm = [on_glass(foot, 0.0, 0.026), on_glass(1.915, -0.11, 0.028), on_glass(1.890, -0.26, 0.024), on_glass(1.872, -0.37, 0.018)]
        beam(bm, arm, [(0.010, 0.006), (0.008, 0.005), (0.0055, 0.004), (0.005, 0.0035)], mat_index=3)
        blade = [on_glass(1.905 - 0.075 * s, -0.10 - 0.56 * s, 0.0105) for s in steps(0, 1, 10)]
        beam(bm, blade, (0.0055, 0.0035), mat_index=3)
        beam(bm, [p - (cap - on_glass(foot, 0.0, -0.005)) for p in blade], (0.0014, 0.0032), mat_index=11)

    group("Panel_Tailgate", [
        ("Skin", tailgate, [PAINT, SILVER, GLOSS_BLACK, PLASTIC, LIT_TAIL, LIT_BRAKE_HIGH, LIT_REVERSE, LIT_PLATE, PLATE, TAIL_LENS, LENS, RUBBER], 0),
        ("Glass", screen_part(ROOF_END + 0.03, CABIN_END - 0.008, 2.18), [GLASS_PRIVACY], 0),
        ("Card", cabin.tailgate_card, [cabin.TRIM], 0),
    ])

    def roof(bm):
        """0 paint, with two channels pressed along it, and the aerial; 1 satin black rails on two feet a side."""
        line, wide = 0.62, 0.030  # where the channels run, as a share of the way out from the middle, and their half width

        def skin_(y, t):
            p = cabin_point(y, CABIN_V - abs(t) * (CABIN_V - 1.85), 1 if t >= 0 else -1)
            d = abs(abs(t) - line) / wide
            return p - Vector((0, 0, 0.0055 * (1 - ease(0.35, 1.0, d)) * ease(-0.10, 0.02, y) * (1 - ease(1.40, 1.50, y))))

        right = merged(steps(0, 1, 16), [line + wide * d for d in (-1.0, -0.7, -0.35, 0.35, 0.7, 1.0)])
        rows = merged(steps(-0.22, ROOF_END, 26), [-0.10, -0.06, -0.02, 0.02, 1.40, 1.433, 1.466, 1.50])
        panel(bm, skin_, rows, [-t for t in reversed(right[1:])] + right, offset=0.006, edges="uUvV")

        for side in (1, -1):
            def foot(y, side=side):
                return cabin_point(y, solve(lambda v: cabin_point(y, v).x, 2.0, 3.4, 0.553), side) + Vector((0, 0, 0.006))

            hoops = []
            for y, rise, half, thick in ((-0.085, -0.004, 0.010, 0.004), (-0.050, 0.006, 0.0125, 0.009), (-0.005, 0.021, 0.014, 0.010),
                                         (0.050, 0.033, 0.0135, 0.0085), (0.120, 0.038, 0.013, 0.008), (0.40, 0.040, 0.013, 0.008),
                                         (0.68, 0.040, 0.013, 0.008), (0.96, 0.040, 0.013, 0.008), (1.160, 0.038, 0.013, 0.008),
                                         (1.230, 0.033, 0.0135, 0.0085), (1.285, 0.021, 0.014, 0.010), (1.330, 0.006, 0.0125, 0.009),
                                         (1.365, -0.004, 0.010, 0.004)):
                c = foot(y) + Vector((0, 0, rise))
                hoops.append([bm.verts.new(c + Vector((half * math.copysign(abs(math.cos(a)) ** 0.6, math.cos(a)), 0,
                                                       thick * math.copysign(abs(math.sin(a)) ** 0.6, math.sin(a)))))
                              for a in (math.tau * (k + 0.5) / 12 for k in range(12))])
            for a, b in zip(hoops, hoops[1:]):
                for k in range(12):
                    bm.faces.new((a[k], b[k], b[(k + 1) % 12], a[(k + 1) % 12])).material_index = 1

        # The shark-fin aerial: rings of a teardrop, leaning back.
        rings = []
        for s in (0.0, 0.06, 0.16, 0.32, 0.52, 0.72, 0.88, 1.0):
            front, rear = 1.345 + 0.100 * s**0.62, 1.490 - 0.004 * s
            half = 0.017 * (1 - s) ** 2.2 + 0.0052 * (1 - 0.6 * s)
            ring_ = []
            for k in range(22):
                a = math.tau * k / 22
                c = (1 - math.cos(a)) / 2  # 0 at the front, 1 at the back
                x = half * math.copysign(2.97 * c**0.5 - 1.26 * c - 3.516 * c**2 + 2.843 * c**3 - 0.95 * c**4, math.sin(a))
                y = front + (rear - front) * c
                ring_.append(bm.verts.new((x, y, cabin_point(y, CABIN_V, 1).z + 0.0055 + 0.040 * s)))
            rings.append(ring_)
        bm.faces.new(rings[-1])
        for a, b in zip(rings, rings[1:]):
            for k in range(22):
                bm.faces.new((a[k], a[(k + 1) % 22], b[(k + 1) % 22], b[k]))

    group("Panel_Roof", [("Skin", roof, [PAINT, CLADDING], 0)])

    def frit(bm):
        """The black ceramic band round the windscreen's edge, hiding the adhesive."""
        for side in (1, -1):
            cabin_panel(bm, -0.89, -0.23, 2.12, 2.26, side, count=(24, 2), offset=0.0028)
        across(bm, cabin_point, -0.31, -0.23, lambda y: 2.26, CABIN_V, count=(3, 24), offset=0.0028)
        across(bm, cabin_point, -0.89, -0.86, lambda y: 2.26, CABIN_V, count=(2, 24), offset=0.0028)

    def cowl(bm):
        """The scuttle's black cowl (phase 12), from under the bonnet's back edge to under the windscreen's foot: the wiper
        spindles stand up through it. It lies a little under the glass's plane, so the parked blades rest just above it,
        and turns up in front to just under the bonnet's back edge."""
        def at(y, t):
            side = 1 if t >= 0 else -1
            foot = cabin_point(-0.89, CABIN_V - abs(t) * (CABIN_V - 2.12), side)
            if y > -0.975:
                return Vector((foot.x, y, foot.z - 0.016 + 0.6555 * (y + 0.89)))
            return Vector((foot.x, y, top_z(BAY_REAR, foot.x) - 0.024))

        # Ten steps across follow the screen's foot. Behind the fold it is straight from front to back, but each quad there
        # twists, so it keeps a middle row: without it the diagonals rise into the parked passenger blade.
        panel(bm, at, [BAY_REAR - 0.012, -0.975, -0.93, -0.882], steps(-1, 1, 10), offset=0.0, thickness=0.004)

    group("Panel_Windscreen", [
        ("Glass", screen_part(-0.89, -0.23, 2.12), [GLASS], 0),
        ("Frit", frit, [GLOSS_BLACK], 0),
        ("Cowl", cowl, [PLASTIC], 0),
    ])


# --- more geometry helpers -------------------------------------------------------------

def prism_y(bm, outline, y0, y1, mat_index=0):
    """Extrudes an (x, z) outline from y0 to y1."""
    a = [bm.verts.new((x, y0, z)) for x, z in outline]
    b = [bm.verts.new((x, y1, z)) for x, z in outline]
    faces = [bm.faces.new(a), bm.faces.new(list(reversed(b)))]
    n = len(outline)
    faces += [bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n])) for i in range(n)]
    for face in faces:
        face.material_index = mat_index


def beam(bm, points, size, mat_index=0):
    """A box-section member along a polyline, kept upright. size is (half width, half height), or a
    list with one per point, so a rail can change section along its length."""
    points = [Vector(p) for p in points]
    sizes = size if isinstance(size, list) else [size] * len(points)
    rings = []
    for i, p in enumerate(points):
        t = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((0, -1, 0))
        across = t.cross(up).normalized()
        up = across.cross(t).normalized()
        hw, hh = sizes[i]
        rings.append([bm.verts.new(p + across * a * hw + up * b * hh) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    faces = [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    for r0, r1 in zip(rings, rings[1:]):
        faces += [bm.faces.new((r0[j], r1[j], r1[(j + 1) % 4], r0[(j + 1) % 4])) for j in range(4)]
    for face in faces:
        face.material_index = mat_index


def holed_panel(bm, point, us, vs, keep=None, offset=0.0, thickness=0.004, mat_index=0):
    """Like panel(), but only the cells whose centre passes keep(u, v) are built, so it can have holes."""
    outer, inner = [], []
    for u in us:
        outer.append([])
        inner.append([])
        for v in vs:
            p = point(u, v)
            normal = (point(u + 1e-3, v) - point(u - 1e-3, v)).cross(point(u, v + 1e-3) - point(u, v - 1e-3)).normalized()
            outer[-1].append(p + normal * offset)
            inner[-1].append(p + normal * (offset - thickness))
    nu, nv = len(us) - 1, len(vs) - 1
    kept = [[keep is None or keep((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2) for j in range(nv)] for i in range(nu)]
    verts = {}

    def vert(layer, i, j):
        if (layer, i, j) not in verts:
            verts[layer, i, j] = bm.verts.new((outer, inner)[layer][i][j])
        return verts[layer, i, j]

    def solid(i, j):
        return 0 <= i < nu and 0 <= j < nv and kept[i][j]

    faces = []
    for i in range(nu):
        for j in range(nv):
            if not kept[i][j]:
                continue
            corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            faces.append(bm.faces.new([vert(0, *c) for c in corners]))
            faces.append(bm.faces.new([vert(1, *c) for c in reversed(corners)]))
            for (a, b), neighbour in zip(zip(corners, corners[1:] + corners[:1]),
                                         ((i, j - 1), (i + 1, j), (i, j + 1), (i - 1, j))):
                if not solid(*neighbour):
                    faces.append(bm.faces.new((vert(0, *a), vert(1, *a), vert(1, *b), vert(0, *b))))
    for face in faces:
        face.material_index = mat_index


def blob(bm, centre, half, power=2.6, segments=28, rings=14, mat_index=0):
    """A rounded box (superellipsoid) about centre with half sizes half: mirrors, handles, lamps."""
    def f(c):
        return math.copysign(abs(c) ** (2 / power), c)

    cx, cy, cz = centre
    hx, hy, hz = half
    bottom = bm.verts.new((cx, cy, cz - hz))
    top = bm.verts.new((cx, cy, cz + hz))
    layers = []
    for i in range(1, rings):
        phi = -math.pi / 2 + math.pi * i / rings
        layers.append([bm.verts.new((cx + hx * f(math.cos(phi)) * f(math.cos(t)), cy + hy * f(math.cos(phi)) * f(math.sin(t)),
                                     cz + hz * f(math.sin(phi))))
                       for t in (math.tau * k / segments for k in range(segments))])
    faces = []
    for k in range(segments):
        faces.append(bm.faces.new((bottom, layers[0][(k + 1) % segments], layers[0][k])))
        faces.append(bm.faces.new((top, layers[-1][k], layers[-1][(k + 1) % segments])))
    for a, b in zip(layers, layers[1:]):
        faces += [bm.faces.new((a[k], a[(k + 1) % segments], b[(k + 1) % segments], b[k])) for k in range(segments)]
    for face in faces:
        face.material_index = mat_index


# --- body structure -------------------------------------------------------------------------
# A steel unibody, simplified, as a five-door hatchback is built:
#   front crash structure: bumper beam, crush cans and the two front rails, which carry a frontal
#     impact back under the floor to the sills and tunnel;
#   front wheelhouses: inner wings with the strut towers the front suspension pushes up into, and
#     the upper rails above them;
#   bulkhead (dash panel) and toe pans between the engine bay and the cabin;
#   underbody: floor pans either side of the tunnel, seat crossmembers, the rear seat pan over the
#     fuel tank, a kick-up over the rear axle, and the boot floor with the spare wheel well;
#   body sides: sills, A, B and C pillars, roof rails and roof bows: the safety cage round the cabin;
#   rear structure: rear rails, rear wheelhouses holding the shocks, back panel and bumper beam.
# Colours show the steel grade (see the materials); the app paints them body colour unless the
# body structure is opened.

LONG_X, LONG_Z = 0.53, 0.50  # front rail centre line, beside the engine and above the drive shafts
FRONT_ARCH_R, REAR_ARCH_R = 0.385, 0.41  # wheelhouse roofs, about the wheel axes
FRONT_WELL_X, REAR_WELL_X = 0.60, 0.56  # inner walls of the wheelhouses
TOWER = (0.622, -AXLE_Y)  # strut tower centre (x, y): around the spring
TOWER_R, TOWER_TOP = 0.058, 0.758
PAN_Z, SEAT_PAN_Z, BOOT_Z = 0.236, 0.345, 0.60  # tops of the front floor, rear seat pan and boot floor
TOE_Y = -0.78  # where the toe pan meets the front floor
BULKHEAD_Y = -0.92
WELL = (0.34, 1.42, 1.90, 0.365)  # spare wheel well: half width, from, to, and its floor


def apron_top(y):
    """Top of the front inner wing, where the upper rail runs: under the fender, lower towards the nose."""
    return spline([-1.86, -AXLE_Y, BULKHEAD_Y], [min(0.70, top_z(-1.86, 0.745) - 0.065), TOWER_TOP, 0.80], y)


def roof_radius(axle, radius, a):
    """A wheelhouse roof's distance from the axle in direction a. The front ones bulge up to 32 mm either side of the top:
    there the shoulders of a wheel at full lock and full bump swing past (`check_tyres`)."""
    if axle > 0:
        return radius
    return radius + 0.032 * math.sin(math.pi * min(abs(a - math.pi / 2) / math.radians(78), 1.0))


def arch_point(axle, radius, x_in, side):
    """A point on a wheelhouse roof: u runs from the inner wall out to the body side, a round the arch
    from the front (0) to the rear (pi)."""
    def point(u, a):
        reach = roof_radius(axle, radius, a)
        y = axle - reach * math.cos(a)
        z = WHEEL_Z + reach * math.sin(a)
        x_out = side_x(y, max(z, 0.30)) - 0.016
        return Vector((side * (x_in + (x_out - x_in) * u), y, z))

    return point


def roof_z(axle, radius, y):
    """Height of a wheelhouse roof above y, or None outside the arch."""
    d = abs(y - axle)
    if d >= radius:
        return None
    a = solve(lambda a: roof_radius(axle, radius, a) * math.cos(a), 0.0, math.pi / 2, d)
    return WHEEL_Z + roof_radius(axle, radius, a) * math.sin(a)


def clear_of_tower(point, side, margin=0.0):
    def keep(u, v):
        p = point(u, v)
        return math.hypot(abs(p.x) - TOWER[0], p.y - TOWER[1]) > TOWER_R - margin

    return keep


def wheelhouse_roof(bm, axle, radius, x_in, side, tower, mat_index=0, inset=0.0, low=0.12):
    """The front ones are drawn finely, for the round hole the strut's tower goes through. A liner's hole is not seen."""
    point = arch_point(axle, radius - inset, x_in, side)
    across_, round_ = (3, 44) if not tower else (9, 60) if inset else (18, 90)
    holed_panel(bm, point, steps(0, 1, across_), steps(-low, math.pi + low, round_),
                keep=clear_of_tower(point, side, 0.004) if tower else None, thickness=0.004, mat_index=mat_index)


def front_inner_wing(bm, side):
    """Inner wall of the front wheelhouse with the strut tower pushed up through it, and its top flange."""
    axle = -AXLE_Y

    def wall(y, t):
        roof = roof_z(axle, FRONT_ARCH_R, y)
        bottom = max(LONG_Z + 0.06, roof if roof is not None else 0.0)
        return Vector((side * FRONT_WELL_X, y, bottom + (apron_top(y) - bottom) * t))

    holed_panel(bm, wall, steps(-1.84, BULKHEAD_Y, 70), steps(0, 1, 8), keep=clear_of_tower(wall, side, -0.004),
                thickness=0.004)

    def flange(y, u):
        return Vector((side * (FRONT_WELL_X + 0.085 * u), y, apron_top(y)))

    holed_panel(bm, flange, steps(-1.84, BULKHEAD_Y, 70), steps(0, 1, 6), keep=clear_of_tower(flange, side, 0.0),
                thickness=0.004)
    x = side * TOWER[0]
    ring_z(bm, x, TOWER[1], 0.672, TOWER_TOP, TOWER_R - 0.004, TOWER_R, segments=48)  # the tower
    ring_z(bm, x, TOWER[1], TOWER_TOP - 0.006, TOWER_TOP, 0.045, TOWER_R, segments=48)  # top, round the strut's mount


def upper_rail(bm, side):
    ys = steps(-1.86, BULKHEAD_Y, 12)
    beam(bm, [(side * 0.715, y, apron_top(y) + 0.02) for y in ys], (0.03, 0.02))


def front_rail_path(side):
    """From the crush can back to the bulkhead, then down under the floor towards the sill."""
    return [(side * LONG_X, -1.88, LONG_Z), (side * LONG_X, -1.10, LONG_Z), (side * (LONG_X - 0.01), -0.97, 0.42),
            (side * (LONG_X - 0.04), -0.86, 0.24), (side * (LONG_X - 0.06), -0.72, 0.19), (side * (LONG_X - 0.08), -0.25, 0.19)]


FRONT_RAIL_SIZE = [(0.03, 0.06), (0.03, 0.06), (0.03, 0.055), (0.035, 0.04), (0.035, 0.031), (0.035, 0.031)]


def front_crash_structure(bm):
    """0 rails (advanced high-strength), 1 crush cans and bumper beam (aluminium)."""
    for s in SIDES:
        beam(bm, front_rail_path(s), FRONT_RAIL_SIZE)
        beam(bm, [(s * LONG_X, -1.88, LONG_Z), (s * LONG_X, -1.958, LONG_Z)], (0.026, 0.046), mat_index=1)
        box(bm, (min(s * 0.49, s * 0.57), -1.888, LONG_Z - 0.07), (max(s * 0.49, s * 0.57), -1.876, LONG_Z + 0.07))  # flange
    xs = steps(-0.66, 0.66, 16)
    beam(bm, [(x, -1.958 - 0.032 * (1 - (x / 0.66) ** 2) - 0.02, LONG_Z) for x in xs], (0.02, 0.058), mat_index=1)


def front_wheelhouses(bm):
    """0 inner wings and towers (mild steel), 1 strut tower reinforcement (advanced high-strength)."""
    for s in SIDES:
        front_inner_wing(bm, s)
        wheelhouse_roof(bm, -AXLE_Y, FRONT_ARCH_R, FRONT_WELL_X, s, tower=True)
        ring_z(bm, s * TOWER[0], TOWER[1], TOWER_TOP - 0.03, TOWER_TOP - 0.006, TOWER_R, TOWER_R + 0.006, mat_index=1,
               segments=48)
        upper_rail(bm, s)


def front_end_carrier(bm):
    """The frame round the radiator that carries the bonnet catch and the headlamps: 0 steel, 1 plastic."""
    beam(bm, [(-0.53, -1.845, 0.712), (0.53, -1.845, 0.712)], (0.016, 0.018))  # upper crossmember
    for s in SIDES:
        x0, x1 = sorted((s * 0.50, s * 0.53))
        box(bm, (x0, -1.86, 0.25), (x1, -1.83, 0.712), 1)  # side posts
        beam(bm, [(s * 0.53, -1.845, 0.712), (s * 0.62, -1.85, 0.705), (s * 0.715, -1.86, apron_top(-1.86) + 0.02)],
             (0.016, 0.018))  # to the upper rails
        x0, x1 = sorted((s * 0.53, s * 0.70))
        box(bm, (x0, -1.862, 0.60), (x1, -1.848, 0.63), 1)  # headlamp bracket
        x0, x1 = sorted((s * 0.33, s * 0.37))
        box(bm, (x0, -1.79, 0.28), (x1, -1.76, 0.33), 1)  # radiator mounts
        beam(bm, [(s * 0.515, -1.845, 0.265), (s * LONG_X, -1.87, LONG_Z - 0.06)], (0.012, 0.012))  # to the rail
    beam(bm, [(-0.53, -1.83, 0.265), (0.53, -1.83, 0.265)], (0.025, 0.015))  # lower crossmember
    box(bm, (-0.03, -1.865, 0.69), (0.03, -1.83, 0.712), 1)  # bonnet catch


def bulkhead(bm):
    """Dash panel and toe pans, between the engine bay and the footwells."""
    prism_y(bm, [(-0.66, 0.40), (0.66, 0.40), (0.66, 0.84), (0.60, 0.89), (-0.60, 0.89), (-0.66, 0.84)],
            BULKHEAD_Y - 0.008, BULKHEAD_Y + 0.006)
    for x0, x1 in ((0.14, 0.66), (-0.66, -0.14)):
        prism(bm, [(BULKHEAD_Y, 0.386), (TOE_Y, PAN_Z - 0.014), (TOE_Y, PAN_Z), (BULKHEAD_Y, 0.40)], x0, x1)


def underbody(bm):
    """0 floor pans (mild), 1 crossmembers and tunnel (high-strength)."""
    for x0, x1 in ((0.14, 0.66), (-0.66, -0.14)):
        box(bm, (x0, TOE_Y, PAN_Z - 0.014), (x1, 0.60, PAN_Z))  # front floor
        for y in (-0.13, 0.23):  # seat crossmembers, under the seat runners
            box(bm, (x0, y - 0.03, PAN_Z), (x1, y + 0.03, PAN_Z + 0.045), 1)
    prism_y(bm, [(-0.14, PAN_Z - 0.014), (-0.10, 0.40), (0.10, 0.40), (0.14, PAN_Z - 0.014), (0.128, PAN_Z - 0.014),
                 (0.090, 0.388), (-0.090, 0.388), (-0.128, PAN_Z - 0.014)], BULKHEAD_Y, 0.60, mat_index=1)  # tunnel
    box(bm, (-0.66, 0.58, PAN_Z - 0.014), (0.66, 0.60, SEAT_PAN_Z))  # heel kick
    box(bm, (-0.66, 0.60, SEAT_PAN_Z - 0.012), (0.66, 0.86, SEAT_PAN_Z))  # rear seat pan, over the fuel tank
    box(bm, (-REAR_WELL_X, 0.86, SEAT_PAN_Z - 0.012), (REAR_WELL_X, 0.98, SEAT_PAN_Z))
    box(bm, (-0.66, 0.60, SEAT_PAN_Z), (0.66, 0.65, SEAT_PAN_Z + 0.04), 1)  # rear seat crossmember
    prism(bm, [(0.98, SEAT_PAN_Z - 0.012), (1.08, BOOT_Z - 0.012), (1.08, BOOT_Z), (0.98, SEAT_PAN_Z)],
          -REAR_WELL_X, REAR_WELL_X)  # kick-up over the rear axle
    w, y0, y1, z = WELL
    box(bm, (-REAR_WELL_X, 1.08, BOOT_Z - 0.012), (REAR_WELL_X, y0, BOOT_Z))  # boot floor round the well
    box(bm, (-REAR_WELL_X, y1, BOOT_Z - 0.012), (REAR_WELL_X, 1.945, BOOT_Z))
    for x0, x1 in ((w, REAR_WELL_X), (-REAR_WELL_X, -w)):
        box(bm, (x0, y0, BOOT_Z - 0.012), (x1, y1, BOOT_Z))
    box(bm, (-w, y0, z), (w, y1, z + 0.012))  # spare wheel well
    for a, b in ((y0, y0 + 0.012), (y1 - 0.012, y1)):
        box(bm, (-w, a, z), (w, b, BOOT_Z))
    for x0, x1 in ((w - 0.012, w), (-w, -w + 0.012)):
        box(bm, (x0, y0, z), (x1, y1, BOOT_Z))


def sills(bm):
    """Sills with their press-hardened reinforcement: the bottom of the cabin's safety cage."""
    for s in SIDES:
        prism_y(bm, [(s * 0.66, 0.215), (s * 0.77, 0.215), (s * 0.79, 0.245), (s * 0.775, 0.33), (s * 0.66, 0.33)],
                -0.90, 0.91)


def pillar_box(bm, side, y0, y1, z0, z1, depth=0.06):
    """A pillar's foot below the belt, kept inside the body side where it curves in at the top."""
    x = min(side_x(y, z) for y in (y0, y1) for z in (z0, (z0 + z1) / 2, z1)) - 0.02
    a, b = sorted((side * (x - depth), side * x))
    box(bm, (a, y0, z0), (b, y1, z1))


def body_sides(bm):
    """0 pillars, roof rails and windscreen header (press-hardened), 1 rear pillars and bows (high-strength)."""
    for s in SIDES:
        pillar_box(bm, s, -0.905, -0.83, 0.33, 0.86)  # hinge pillar, the A pillar's foot
        foot = cabin_point(-0.875, 1.92, s)
        beam(bm, [(side_x(-0.87, 0.86) * s * 0.91, -0.87, 0.82), foot + Vector((-0.035 * s, 0.015, -0.045))], (0.022, 0.022))
        cabin_panel(bm, -0.89, -0.20, 1.76, 2.08, s, offset=-0.004)  # A pillar
        cabin_panel(bm, -0.22, 1.40, 1.72, 1.90, s, count=(36, 3), offset=-0.008)  # roof rail
        pillar_box(bm, s, 0.36, 0.43, 0.33, BODY_SHOULDER(0.395) - 0.02)  # B pillar
        cabin_panel(bm, 0.355, 0.435, 0.0, 1.80, s, count=(4, 12), offset=-0.002)
        pillar_box(bm, s, 0.865, 0.91, 0.33, BODY_SHOULDER(0.885) - 0.02, depth=0.05)  # rear door post
        cabin_panel(bm, 1.30, 1.44, 0.0, 1.85, s, count=(6, 12), offset=-0.008, mat_index=1)  # C pillar
        cabin_panel(bm, 1.40, CABIN_END - 0.012, 1.80, 2.05, s, offset=-0.008, mat_index=1)  # tailgate opening
    for y, mat in ((-0.21, 0), (0.395, 1), (0.90, 1), (1.40, 1)):  # windscreen header and roof bows
        z = cabin_point(y, CABIN_V, 1).z - 0.02
        w = cabin_point(y, 1.85, 1).x - 0.035
        tube(bm, [(-w, y, z - 0.05), (-w * 0.6, y, z - 0.008), (0, y, z), (w * 0.6, y, z - 0.008), (w, y, z - 0.05)],
             0.012, segments=8, mat_index=mat)


def rear_structure(bm):
    """0 rear wheelhouses and back panel (mild), 1 rear rails (advanced high-strength), 2 bumper beam."""
    for s in SIDES:
        wheelhouse_roof(bm, AXLE_Y, REAR_ARCH_R, REAR_WELL_X, s, tower=False)

        def wall(y, t, s=s):
            roof = roof_z(AXLE_Y, REAR_ARCH_R, y) or SEAT_PAN_Z
            return Vector((s * REAR_WELL_X, y, SEAT_PAN_Z + (max(roof, SEAT_PAN_Z) - SEAT_PAN_Z) * t))

        holed_panel(bm, wall, steps(AXLE_Y - REAR_ARCH_R + 0.03, AXLE_Y + REAR_ARCH_R - 0.03, 40), steps(0, 1, 2),
                    thickness=0.004)
        pad_z = roof_z(AXLE_Y, REAR_ARCH_R, 1.43)
        upright(bm, s * 0.60, 1.43, pad_z - 0.004, pad_z + 0.008, 0.048, segments=32)  # shock mounting
        beam(bm, [(s * 0.49, 1.00, 0.36), (s * 0.49, 1.10, 0.56), (s * 0.49, 1.945, 0.56)], (0.05, 0.03), mat_index=1)
        beam(bm, [(s * 0.49, 1.945, 0.555), (s * 0.49, 1.966, 0.555)], (0.035, 0.035), mat_index=2)
    prism_y(bm, [(-0.70, 0.42), (0.70, 0.42), (0.72, 0.745), (-0.72, 0.745)], 1.945, 1.958)  # back panel
    beam(bm, [(x, 1.976 + 0.012 * (1 - (x / 0.64) ** 2), 0.555) for x in steps(-0.64, 0.64, 12)], (0.01, 0.045),
         mat_index=2)


def arch_liners(bm):
    """Plastic liners inside the wheelhouses, against stones and spray."""
    for s in SIDES:
        wheelhouse_roof(bm, -AXLE_Y, FRONT_ARCH_R, FRONT_WELL_X + 0.004, s, tower=True, inset=0.008, low=0.20)
        wheelhouse_roof(bm, AXLE_Y, REAR_ARCH_R, REAR_WELL_X + 0.004, s, tower=False, inset=0.008, low=0.20)

        def splash(u, a, s=s):
            """Ahead of the front wheel the liner carries on inwards under the rail, and hides the engine bay's floor."""
            reach = roof_radius(-AXLE_Y, FRONT_ARCH_R, a) - 0.008
            return Vector((s * (0.36 + 0.246 * u), -AXLE_Y - reach * math.cos(a), WHEEL_Z + reach * math.sin(a)))

        holed_panel(bm, splash, steps(0, 1, 2), steps(-0.34, 0.30, 5), thickness=0.004)


def undertray(bm):
    """Flat under the engine and stiffened by ribs along it, then up to meet the skid plate behind the bumper."""
    edge = [(-1.02, 0.174), (-1.62, 0.174), (-1.86, 0.236), (-1.90, 0.262)]
    path = edge + [(y, z + 0.010) for y, z in reversed(edge)]
    ends = [[bm.verts.new((x, y, z)) for y, z in path] for x in (-0.58, 0.58)]
    n = len(edge)
    for k in range(n - 1):
        j = 2 * n - 1 - k
        for end in ends:
            bm.faces.new((end[k], end[k + 1], end[j - 1], end[j]))
    for k in range(2 * n):
        j = (k + 1) % (2 * n)
        bm.faces.new((ends[0][k], ends[0][j], ends[1][j], ends[1][k]))
    for x in steps(-0.50, 0.50, 8):
        box(bm, (x - 0.005, -1.60, 0.165), (x + 0.005, -1.04, 0.176))
    for y in (-1.60, -1.32, -1.04):
        box(bm, (-0.50, y - 0.004, 0.165), (0.50, y + 0.004, 0.176))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def build_structure():
    """The bare body, one node per area so each can be picked out."""
    body = empty("Body_Structure")
    for name, builder, materials in [
        ("Body_FrontCrash", front_crash_structure, [AHSS, ALU]),
        ("Body_FrontWheelhouses", front_wheelhouses, [MILD, AHSS]),
        ("Body_FrontEnd", front_end_carrier, [MILD, PLASTIC]),
        ("Body_Bulkhead", bulkhead, [MILD]),
        ("Body_Underbody", underbody, [MILD, HSS]),
        ("Body_Sills", sills, [UHSS]),
        ("Body_Sides", body_sides, [UHSS, HSS]),
        ("Body_Rear", rear_structure, [MILD, AHSS, ALU]),
        ("Body_ArchLiners", arch_liners, [CLADDING]),
        ("Body_Undertray", undertray, [UNDERSEAL]),
    ]:
        make(name, builder, materials, body)
    return body


# --- interior --------------------------------------------------------------------
# Right-hand drive: the driver sits at -X.

DRIVER_X = -0.36
STEERING_CENTRE = Vector((DRIVER_X, -0.50, 0.80))
COLUMN_AXIS = Vector((0, -0.91, -0.42)).normalized()  # from the steering wheel towards the dashboard


def build_interior():
    assembly = empty("Interior_Assembly")
    wheel = child_group("Int_Steering", assembly)
    # Turning the wheel anticlockwise (to the left) is a turn about the column, towards the driver.
    make("Int_SteeringWheel", cockpit.steering_wheel, [cabin.LEATHER, PLASTIC, SILVER, cabin.STITCH], wheel, pivot=STEERING_CENTRE,
         props={"steerMotion": "turn", "axis": gl(-COLUMN_AXIS), "ratio": 1.0})
    seat = [cabin.LEATHER, cabin.FABRIC, PLASTIC, cabin.STITCH]
    for name, builder, materials in [
        ("Int_Dashboard", cabin.dashboard, [cabin.SOFT, cabin.TRIM, cabin.ACCENT, PLASTIC, GLOSS_BLACK]),
        ("Int_Carpet", lambda bm: (cabin.carpet(bm), pedals(bm)), [cabin.CARPET, cabin.CARPET_MAT, SILVER, PLASTIC]),
        ("Int_Headliner", cabin.headliner, [cabin.HEADLINER, PLASTIC, LIT_CABIN]),
        ("Int_PillarTrim", cabin.pillar_trim, [cabin.HEADLINER, cabin.TRIM]),
        ("Int_BootTrim", cabin.boot_trim, [cabin.CARPET, cabin.TRIM, LIT_CABIN]),
        ("Int_Cluster", cockpit.cluster, [cockpit.CLUSTER_FACE, cockpit.TELLTALE]),
        ("Int_Infotainment", cockpit.infotainment, [GLOSS_BLACK, cockpit.INFO_FACE, SILVER]),
        ("Int_Console", cockpit.console, [cabin.TRIM, cabin.LEATHER, SILVER]),
        ("Int_FrontSeats", cockpit.front_seats, seat),
        ("Int_RearSeat", cockpit.rear_seat, seat),
        ("Int_SeatBelts", cockpit.belts, [PLASTIC, SILVER]),
        ("Int_RearMirror", cockpit.rear_mirror, [PLASTIC, MIRROR]),
    ]:
        make(name, builder, materials, assembly)
    # The parts that move with the lamps' switches (docs/CAR_REVAMP.md 8.2): the indicator stalk tips up for right and down
    # for left; the hazard button sinks while the hazards are on.
    stalks = make("Int_Stalks", cockpit.stalks, [PLASTIC], assembly)
    make("Int_IndicatorStalk", cockpit.indicator_stalk, [PLASTIC], stalks, pivot=cockpit.stalk_root(1),
         props={"cabinMotion": "indicator", "axis": gl(COLUMN_AXIS), "maxAngle": math.radians(6)})
    climate = make("Int_ClimatePanel", cockpit.climate_panel, [PLASTIC, SILVER, SCREEN], assembly)
    make("Int_HazardButton", cockpit.hazard_button, [PLASTIC, RED], climate, pivot=cockpit.hazard_centre(),
         props={"cabinMotion": "press", "axis": gl(-cockpit.hazard_normal()), "travel": 0.002})


def build_body():
    build_structure()
    build_engine_bay()
    build_panels()
    build_interior()

    lights = empty("Headlights")
    tails = empty("Tail_Lights")
    for side, label in ((1, "L"), (-1, "R")):
        def span(a, b, side=side):
            return min(side * a, side * b), max(side * a, side * b)

        def headlamp(bm, side=side):
            """The daytime blade in the light band and the headlamp low in the bumper: 0 black housing, 1 blade (its
            circuit), 2 bezels, 3 dipped beam, 4 main beam, 5 clear covers. Each circuit is one material, so the app can
            light it (docs/CAR_REVAMP.md, 8.2)."""
            def band(q, t):
                return nose_point(side * q, band_low(q) + (band_high(q) - band_low(q)) * t)

            first, last, parts = 0.46, BAND_END - 0.05, 12
            pitch = (last - first) / parts
            for k in range(parts):  # the light guide's segments
                q = first + pitch * k
                panel(bm, band, steps(q, q + pitch - 0.003, 3), [0.16, 0.30, 0.44], offset=-0.0075, thickness=0.005, mat_index=1)
            panel(bm, band, between([first - 0.012, NOSE_Q, BAND_END - 0.004], (8, 12)), steps(0.03, 0.97, 3), offset=-0.001, thickness=0.002,
                  mat_index=5)

            def pod(a, r):
                return bumper_point(side * a, r)

            inset = 0.003
            us, vs = steps(LAMP_A[0] + inset, LAMP_A[1] - inset, 10), steps(LAMP_Z[0] + inset, LAMP_Z[1] - inset, 4)
            well(bm, pod, us, vs, 0.003, 0.046)
            for k in range(1, 8):  # fins across the back of the housing
                r = vs[0] + (vs[-1] - vs[0]) * k / 8
                slat(bm, pod, (us[0], r), (us[-1], r), 0.0016, 0.041, 0.047, parts=8)
            for a, mat in ((0.640, 4), (0.716, 3)):  # main inside, dipped outside
                centre = pod(a, sum(LAMP_Z) / 2)
                front = max(pod(a + d, sum(LAMP_Z) / 2).y for d in (-0.033, 0.033)) + 0.011
                at = Vector((centre.x, front, centre.z))
                sleeve(bm, at, Vector((0, 1, 0)), 0.0, 0.006, 0.0265, 0.0325, segments=40, mat_index=2)  # bezel
                sleeve(bm, at, Vector((0, 1, 0)), 0.006, 0.030, 0.0265, 0.0318, segments=40)
                sleeve(bm, at, Vector((0, 1, 0)), 0.008, 0.026, 0.0, 0.027, segments=40)
                blob(bm, at + Vector((0, 0.009, 0)), (0.0235, 0.0085, 0.0235), power=2.0, segments=32, rings=12, mat_index=mat)
            panel(bm, pod, us, vs, offset=-0.002, thickness=0.003, mat_index=5)

        make(f"Headlight_{label}", headlamp, [PLASTIC, BLADES[label], CHROME, LIT_DIPPED, LIT_MAIN, LENS], lights)

        def tail_lamp(bm, side=side):
            """The lamp on the body, wrapped round its corner: 0 black housing, 1 tail light guide, an L on its side, 2 brake, 3
            indicator, 4 the red lens, 5 the clear one over the indicator. The reversing lamp is in the tailgate's half. Each
            circuit is one material (docs/CAR_REVAMP.md, 8.2)."""
            def lamp(a, r):
                return tail_corner(side * a, r)

            (a0, a1), (r0, r1) = TAIL_LAMP_A, TAIL_LAMP_Z
            a1, r0, r1 = a1 - 0.003, r0 + 0.003, r1 - 0.003
            wall, shelf = 0.778, r0 + 0.056
            us = between([a0, wall, 0.90, a1], (5, 9, 4))
            well(bm, lamp, us, steps(r0, r1, 3), 0.003, 0.034)
            slat(bm, lamp, (wall, r0), (wall, shelf), 0.0035, 0.005, 0.034)
            slat(bm, lamp, (a0, shelf + 0.003), (a1 - 0.020, shelf + 0.003), 0.0016, 0.006, 0.034, parts=14)
            panel(bm, lamp, [u for u in us if u < a1 - 0.014] + [a1 - 0.012], [shelf + 0.009, shelf + 0.0135, shelf + 0.018], offset=-0.009,
                  thickness=0.005, mat_index=1)
            panel(bm, lamp, [a1 - 0.020, a1 - 0.016, a1 - 0.012], steps(r0 + 0.008, shelf + 0.009, 4), offset=-0.009, thickness=0.005, mat_index=1)
            facets(bm, lamp, steps(a0 + 0.008, wall - 0.007, 6), steps(r0 + 0.005, shelf - 0.002, 3), 0.026, 0.012, mat_index=2)
            facets(bm, lamp, steps(wall + 0.008, a1 - 0.028, 6), [r0 + 0.005, shelf - 0.002], 0.026, 0.012, mat_index=3, slope=0.16)
            panel(bm, lamp, [u for u in us if u <= wall], steps(r0, shelf, 2), offset=-0.0015, thickness=0.003, mat_index=4)
            panel(bm, lamp, [u for u in us if u >= wall], steps(r0, shelf, 2), offset=-0.0015, thickness=0.003, mat_index=5)
            panel(bm, lamp, us, steps(shelf, r1, 2), offset=-0.0015, thickness=0.003, mat_index=4)

        make(f"TailLight_{label}", tail_lamp, [PLASTIC, LIT_TAIL, LIT_BRAKE, TURNS[label], TAIL_LENS, LENS], tails)

        def mirror(bm, side=side):
            """On a thin foot from the door's skin (1): a body-coloured cap (0) on a gloss black lower half (1), the glass
            set in 4 mm from its rim (2), and the indicator in its front edge (3)."""
            c = Vector((side * 0.958, -0.690, 0.992))  # the middle of the rim, which faces back
            depth = 0.088

            def rim_at(a):
                """The rim's outline: a rounded box, less tall at its outer end and cut away under it."""
                x, z = (math.copysign(abs(f(a)) ** (2 / 3.4), f(a)) for f in (math.cos, math.sin))
                return x * 0.104, z * (0.061 - 0.011 * x) + 0.004 * x

            def shell(r, a):
                """From the middle of the front (r 0) out to the rim (1)."""
                x, z = rim_at(a)
                y = -depth * (1 - r**2.6) ** (1 / 2.2)
                return c + Vector((side * x * r, y + 0.030 * max(x * r / 0.104, 0) ** 2 * (1 - r), z * r))

            parts = 48
            split = math.radians(8)  # the cap ends below the middle
            angles = [(-split + (math.pi + 2 * split) * k / 30) for k in range(30)] + [math.pi + split + (math.pi - 2 * split) * k / 18 for k in range(18)]
            radii = [0.16, 0.34, 0.52, 0.68, 0.80, 0.89, 0.95, 0.985, 1.0]
            rings = [[bm.verts.new(shell(r, a)) for a in angles] for r in radii]
            tip = bm.verts.new(shell(0.0, 0.0))

            def loop(scale, y):
                return [bm.verts.new(c + Vector((side * rim_at(a)[0] * scale, y, rim_at(a)[1] * scale))) for a in angles]

            rings += [loop(0.965, 0.002), loop(0.945, 0.0), loop(0.940, -0.004)]  # over the rim and in to the glass
            for k in range(parts):
                j, mat = (k + 1) % parts, 0 if k < 30 else 1
                bm.faces.new((tip, rings[0][k], rings[0][j])).material_index = mat
                for i, (a, b) in enumerate(zip(rings, rings[1:])):
                    bm.faces.new((a[k], b[k], b[j], a[j])).material_index = mat if i < len(radii) - 1 else 1
            bm.faces.new(rings[-1]).material_index = 2

            def strip(x, t):
                """Along the front just under the cap, running out round the end."""
                a = -split - 0.02 - 0.16 * t
                return shell(x, a)

            panel(bm, strip, steps(0.30, 0.985, 10), [0.0, 1.0], offset=0.0014, thickness=0.003, mat_index=3,
                  outward=Vector((side * 0.3, -1, 0)))

            foot = [(0.800, -0.715, 0.938, 0.042, 0.012), (0.850, -0.715, 0.944, 0.038, 0.0095), (0.895, -0.718, 0.951, 0.034, 0.0085),
                    (0.930, -0.722, 0.962, 0.030, 0.0095), (0.950, -0.724, 0.975, 0.028, 0.012)]
            hoops = []
            for x, y, z, half, thick in foot:
                hoops.append([bm.verts.new((side * x, y + half * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)), z + thick * math.sin(a)))
                              for a in (math.tau * k / 20 for k in range(20))])
            bm.faces.new(hoops[0]).material_index = 1
            bm.faces.new(list(reversed(hoops[-1]))).material_index = 1
            for a, b in zip(hoops, hoops[1:]):
                for k in range(20):
                    bm.faces.new((a[k], b[k], b[(k + 1) % 20], a[(k + 1) % 20])).material_index = 1

        make(f"Mirror_{label}", mirror, [PAINT, GLOSS_BLACK, MIRROR, TURNS[label]])


# --- engine bay ------------------------------------------------------------------
# Right-hand drive: the brake master cylinder is on the car's right (-X).

BAY_REAR = -1.00  # the bonnet's back edge; behind it the cowl, to the windscreen (phase 12: it was -0.92, over the wipers)


def rod(bm, start, end, radius, segments=24, mat_index=0):
    """A solid cylinder between two points."""
    direction = Vector(end) - Vector(start)
    matrix = (
        Matrix.Translation((Vector(start) + Vector(end)) / 2)
        @ direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
    )
    result = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=direction.length, matrix=matrix
    )
    for vert in result["verts"]:
        for face in vert.link_faces:
            face.material_index = mat_index


def placed(bm, matrix, builder):
    """Runs builder, then moves only the geometry it added by matrix."""
    before = set(bm.verts)
    builder()
    bmesh.ops.transform(bm, matrix=matrix, verts=[v for v in bm.verts if v not in before])


def axis_matrix(origin, direction):
    """Turns the +X axis onto direction and moves the origin to origin."""
    turn = Vector((1, 0, 0)).rotation_difference(Vector(direction).normalized())
    return Matrix.Translation(Vector(origin)) @ turn.to_matrix().to_4x4()


def sleeve(bm, origin, direction, a0, a1, r0, r1, segments=32, mat_index=0):
    """A tube from a0 to a1 along an axis through origin; solid when r0 is 0."""
    def build():
        if r0 > 0:
            ring(bm, a0, a1, r0, r1, segments, mat_index)
        else:
            cylinder(bm, a0, a1, r1, segments=segments, mat_index=mat_index)

    placed(bm, axis_matrix(origin, direction), build)


def tube_x(bm, x0, x1, r0, r1, y=None, z=None, mat_index=0, segments=48):
    """A tube along X centred on (y, z), the crankshaft axis by default; solid when r0 is 0."""
    y = CRANK_Y if y is None else y
    z = CRANK_Z if z is None else z
    if r0 <= 0:
        cylinder(bm, x0, x1, r1, y, z, segments, mat_index)
        return
    before = set(bm.verts)
    ring(bm, x0, x1, r0, r1, segments=segments, mat_index=mat_index)
    bmesh.ops.translate(bm, vec=(0, y, z), verts=[v for v in bm.verts if v not in before])


def gl(v):
    """A Blender vector in glTF axes: Y up, the car facing +Z."""
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


def extend(obj, builder):
    """Adds geometry, built in world space, to an object that sits at the origin."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    builder(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.set_sharp_from_angle(angle=math.radians(35))


def gear(bm, x, y, z, radius, width, module=0.0019, mat_index=0):
    """A spur gear (or chain sprocket) on an axis along X; radius is the pitch radius."""
    teeth = max(10, round(2 * radius / module))
    root, tip = radius - 1.2 * module, radius + module
    outline = []
    for i in range(teeth):
        for f, r in ((0.0, root), (0.18, tip), (0.42, tip), (0.6, root)):
            a = math.tau * (i + f) / teeth
            outline.append((y + r * math.cos(a), z + r * math.sin(a)))
    prism(bm, outline, x - width / 2, x + width / 2, mat_index)


def hull_labelled(circles, samples=240):
    """Convex outline around circles (y, z, r); each point remembers its circle."""
    points = sorted(
        (cy + r * math.cos(a), cz + r * math.sin(a), k)
        for k, (cy, cz, r) in enumerate(circles) for a in steps(0, math.tau, samples)[:-1]
    )

    def chain(ordered):
        out = []
        for p in ordered:
            while len(out) > 1 and ((out[-1][0] - out[-2][0]) * (p[1] - out[-2][1])
                                    - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0])) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return chain(points) + chain(points[::-1])


def wrap_path(circles, spacing):
    """A chain or belt around pulleys: evenly spaced points, and the straight runs between pulleys."""
    outline = hull_labelled(circles)
    closed = outline + outline[:1]
    runs = [((a[0], a[1]), (b[0], b[1]), (a[2], b[2])) for a, b in zip(closed, closed[1:]) if a[2] != b[2]]
    lengths = [math.dist(a[:2], b[:2]) for a, b in zip(closed, closed[1:])]
    total = sum(lengths)
    count = max(3, round(total / spacing))
    points, travelled, k = [], 0.0, 0
    for i in range(count):
        target = total * i / count
        while travelled + lengths[k] < target:
            travelled += lengths[k]
            k += 1
        t = (target - travelled) / lengths[k] if lengths[k] else 0.0
        a, b = closed[k], closed[k + 1]
        points.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return points, runs


def outward(points, i):
    """Unit normal pointing out of a closed (y, z) path at point i."""
    a, b = points[i - 1], points[(i + 1) % len(points)]
    ty, tz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(ty, tz) or 1.0
    ny, nz = tz / length, -ty / length
    cy = sum(p[0] for p in points) / len(points)
    cz = sum(p[1] for p in points) / len(points)
    if ny * (points[i][0] - cy) + nz * (points[i][1] - cz) < 0:
        ny, nz = -ny, -nz
    return ny, nz


def band(bm, points, x0, x1, inner, outer, mat_index=0):
    """A closed flat band (belt) following a (y, z) path."""
    rings = []
    for i, (y, z) in enumerate(points):
        ny, nz = outward(points, i)
        rings.append([bm.verts.new((x, y + ny * d, z + nz * d)) for x, d in ((x0, inner), (x1, inner), (x1, outer), (x0, outer))])
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for j in range(4):
            bm.faces.new((a[j], b[j], b[(j + 1) % 4], a[(j + 1) % 4])).material_index = mat_index


def hood(bm):
    right = steps(0, 1, 9) + [2, 3, 4] + steps(4, 5, 4)[1:]
    panel(bm, hood_point, [-1, -0.75, -0.5, -0.25] + [p - NOSE_END for p in stations(NOSE_END, BAY_REAR, 26)],
          [-t for t in reversed(right[1:])] + right, offset=0.0, thickness=0.014, edges="uUvV", outward=Vector((0, -0.5, 1)))
    for x in (-0.24, 0.24):  # washer jets
        blob(bm, (x, -1.02, top_z(-1.02, x) + 0.003), (0.012, 0.009, 0.006), mat_index=1)


def check_bonnet():
    """The bonnet must clear everything under it by 15 mm."""
    roots = [bpy.data.objects[name] for name in ("EngineBay_Assembly", "AC_Assembly", "Brake_Assembly", "Suspension_Assembly",
                                                 "Steering_Assembly", "Fuel_Assembly", "Body_Structure")]
    worst = (math.inf, "")
    for obj in {o for root in roots for o in root.children_recursive if o.type == "MESH" and o.name != "Hood"}:
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            if p.z > 0.70 and abs(p.x) < HOOD_X and -1.93 < p.y < BAY_REAR:
                worst = min(worst, (top_z(p.y, p.x) - 0.014 - p.z, obj.name))
    print(f"CLEARANCE under the bonnet: {worst[0] * 1000:.0f} mm, at {worst[1]}")
    assert worst[0] > 0.015, "something under the bonnet touches it"


LOCKS = 39.1, 29.9  # how far the inner and outer wheels turn at full lock (src/sim/steering.ts)


def check_cabin():
    """No painted metal shows inside (docs/CAR_REVAMP.md, phase 8): rays from the four seats' eyes, all round, must land on
    trim, glass or the parts in the cabin. A ray through glass is outside and ends there. What is left are slivers at
    joins, a pixel or two wide."""
    bare = ("Paint", "SteelMild", "SteelHighStrength", "SteelAdvanced", "SteelPressHardened")
    graph = bpy.context.evaluated_depsgraph_get()
    count = 3000
    turn = math.pi * (3 - math.sqrt(5))
    rays = [Vector((math.cos(turn * i) * math.sqrt(1 - z * z), math.sin(turn * i) * math.sqrt(1 - z * z), z))
            for i, z in ((i, 1 - 2 * (i + 0.5) / count) for i in range(count))]
    # The eyes of someone sitting in each seat (phase 9's seats): in front, 12 cm ahead of the headrest; behind, 16 cm. Further
    # back still, a rear passenger looking over the shoulder sees slivers of the tailgate's frame (0.6%; CAR_REVAMP.md 13).
    for seat, eye in (("driver", (DRIVER_X, 0.38, 1.16)), ("passenger", (-DRIVER_X, 0.38, 1.16)),
                      ("rear left", (0.33, 1.08, 1.13)), ("rear right", (-0.33, 1.08, 1.13))):
        seen, where = {}, []
        for ray in rays:
            hit, location, _, index, obj, _ = bpy.context.scene.ray_cast(graph, Vector(eye), ray)
            if not hit:
                continue
            shown = obj.evaluated_get(graph)
            mat = shown.material_slots[shown.data.polygons[index].material_index].material.name
            if mat in bare:
                seen[obj.name] = seen.get(obj.name, 0) + 1
                where.append(f"{obj.name} {tuple(round(c, 2) for c in location)}")
        share = sum(seen.values()) / count
        print(f"CABIN {seat}: {share:.2%} of the view on painted metal", dict(sorted(seen.items(), key=lambda kv: -kv[1])[:4]))
        if share >= 0.006:
            print("  where:", "; ".join(where))
        assert share < 0.006, f"painted metal shows from the {seat}'s seat: {share:.2%}"


def check_tyres():
    """The front tyres clear the cladding and the liners: at full lock either way, pushed right up or hanging down."""
    def tree(names, matrix=Matrix()):
        verts, polygons = [], []
        for name in names:
            obj, base = bpy.data.objects[name], len(verts)
            verts += [matrix @ obj.matrix_world @ v.co for v in obj.data.vertices]
            polygons += [[base + i for i in p.vertices] for p in obj.data.polygons]
        return BVHTree.FromPolygons(verts, polygons)

    bpy.context.view_layer.update()
    around = tree(["Panel_FenderL_Skin", "Body_ArchLiners", "Panel_FrontBumper_Skin", "Panel_SideSkirts_Trim", "Panel_DoorFL_Skin"])
    rear = tree(["Panel_QuarterL_Skin", "Body_ArchLiners", "Panel_SideSkirts_Trim", "Panel_DoorRL_Skin"])
    pivot, axis = kingpin(1)
    for travel in (-0.075, 0.0, 0.03, 0.06):
        lift = Matrix.Translation((0, 0, travel))
        assert not rear.overlap(tree(["RL_Tyre"], lift)), f"a rear tyre touches its arch at {travel}"
        assert not tree(["Fuel_FillerNeck"]).overlap(tree(["RR_Tyre"], lift)), f"the right rear tyre touches the filler pipe at {travel}"
        for angle in (-LOCKS[1], -LOCKS[1] / 2, 0.0, LOCKS[0] / 2, LOCKS[0]):
            turn = Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(angle), 4, axis) @ Matrix.Translation(-pivot)
            hits = around.overlap(tree(["FL_Tyre"], lift @ turn))
            assert not hits, f"a front tyre touches its arch, turned {angle} degrees at {travel}: {len(hits)}"
    print("TYRES clear at full lock and full bump")


def check_outline():
    """The skin stays inside what the physics takes for the car, or walls would cut into it (the mirrors fold)."""
    low, high = Vector((9, 9, 9)), Vector((-9, -9, -9))
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj.name.startswith(("Panel_", "Hood", "Headlight_", "TailLight_")):
            for v in obj.data.vertices:
                p = obj.matrix_world @ v.co
                low, high = Vector(map(min, low, p)), Vector(map(max, high, p))
    print(f"OUTLINE {low.x:.3f} to {high.x:.3f} wide, {low.y:.3f} to {high.y:.3f} long, {high.z:.3f} high")
    assert high.x <= 0.8955 and low.x >= -0.8955 and low.y >= -2.0605 and high.y <= 2.0305, "the skin is too big"


def radiator(bm):
    box(bm, (-0.40, -1.795, 0.36), (0.40, -1.755, 0.66), 1)  # core
    box(bm, (-0.43, -1.80, 0.66), (0.43, -1.75, 0.69))  # top tank
    box(bm, (-0.43, -1.80, 0.33), (0.43, -1.75, 0.36))  # bottom tank
    for i in range(37):
        x = -0.36 + 0.02 * i
        box(bm, (x - 0.003, -1.80, 0.36), (x + 0.003, -1.795, 0.66))
    rod(bm, (0.20, -1.775, 0.69), (0.20, -1.775, 0.715), 0.022)  # filler neck
    rod(bm, (0.33, -1.752, 0.675), (0.33, -1.722, 0.675), 0.017)  # upper hose inlet
    rod(bm, (-0.33, -1.752, 0.345), (-0.33, -1.722, 0.345), 0.017)  # lower hose outlet


FAN_X, FAN_Y, FAN_Z = (-0.18, 0.18), -1.715, 0.51


def fan_shroud(bm):
    """The shroud that makes the fans pull air through the whole radiator, and the fan motors: 0 plastic,
    1 motors."""
    for x in FAN_X:
        centre = Vector((x, FAN_Y, FAN_Z))
        # Shroud ring, built around the X axis then turned to face along Y.
        before = set(bm.verts)
        ring(bm, -0.022, 0.022, 0.135, 0.150, segments=40)
        turn = Matrix.Translation(centre) @ Matrix.Rotation(math.pi / 2, 4, "Z")
        bmesh.ops.transform(bm, matrix=turn, verts=[v for v in bm.verts if v not in before])
        rod(bm, centre + Vector((0, 0.012, 0)), centre + Vector((0, 0.05, 0)), 0.036, mat_index=1)  # motor
        for k in range(3):  # struts holding the motor
            a = math.tau * k / 3 + 0.5
            rod(bm, centre + Vector((0.03 * math.cos(a), 0.03, 0.03 * math.sin(a))),
                centre + Vector((0.142 * math.cos(a), 0.012, 0.142 * math.sin(a))), 0.006, segments=8)
    for z0, z1 in ((0.355, 0.37), (0.655, 0.67)):  # frame against the radiator
        box(bm, (-0.42, -1.737, z0), (0.42, -1.727, z1))
    for x0 in (-0.42, 0.405):
        box(bm, (x0, -1.737, 0.355), (x0 + 0.015, -1.727, 0.67))


def fan_rotor(x):
    """Hub and seven blades, on the motor's shaft (along Y)."""
    centre = Vector((x, FAN_Y, FAN_Z))

    def build(bm):
        rod(bm, centre + Vector((0, -0.016, 0)), centre + Vector((0, 0.014, 0)), 0.042, mat_index=1)
        for i in range(7):
            matrix = (
                Matrix.Translation(centre)
                @ Matrix.Rotation(math.tau * i / 7, 4, "Y")
                @ Matrix.Translation((0, 0, 0.086))
                @ Matrix.Rotation(math.radians(28), 4, "Z")
                @ Matrix.Diagonal((0.05, 0.006, 0.094, 1.0))
            )
            bmesh.ops.create_cube(bm, size=1.0, matrix=matrix)

    return build


def battery(bm):
    lo, hi = (0.352, -1.146, 0.492), (0.481, -0.952, 0.707)  # 129 x 194 x 215 mm, inboard of the left rail
    box(bm, lo, hi)
    box(bm, (lo[0] + 0.004, lo[1] + 0.004, hi[2]), (hi[0] - 0.004, hi[1] - 0.004, hi[2] + 0.012), 1)
    rod(bm, (0.38, -1.12, hi[2] + 0.012), (0.38, -1.12, hi[2] + 0.034), 0.011, mat_index=2)
    rod(bm, (0.38, -0.978, hi[2] + 0.012), (0.38, -0.978, hi[2] + 0.034), 0.011, mat_index=3)
    box(bm, (0.34, -1.158, 0.472), (0.497, -0.946, 0.492), 1)  # tray
    box(bm, (0.41, -1.15, hi[2] + 0.012), (0.422, -0.948, hi[2] + 0.02), 1)  # hold-down strap


def fuse_box(bm):
    box(bm, (0.38, -1.50, 0.56), (0.57, -1.32, 0.645))
    box(bm, (0.386, -1.494, 0.645), (0.564, -1.326, 0.672))
    for i in range(5):
        y = -1.475 + 0.033 * i
        box(bm, (0.40, y, 0.672), (0.55, y + 0.012, 0.678), 1)


def air_filter(bm):
    box(bm, (-0.56, -1.50, 0.566), (-0.30, -1.27, 0.625))  # sits on the right rail
    box(bm, (-0.555, -1.495, 0.625), (-0.305, -1.275, 0.684))
    for x in (-0.53, -0.33):  # lid clips
        box(bm, (x - 0.012, -1.503, 0.61), (x + 0.012, -1.497, 0.642), 1)
    tube(bm, [(-0.31, -1.465, 0.648), (-0.272, -1.52, 0.672), (-0.215, -1.545, 0.678), (-0.170, -1.545, 0.678)],
         0.034, segments=20, mat_index=1)  # duct to the throttle body
    for x in (-0.262, -0.236):
        tube_x(bm, x - 0.004, x + 0.004, 0.030, 0.0365, -1.535, 0.674, mat_index=1, segments=20)  # bellows
    rod(bm, (-0.50, -1.50, 0.596), (-0.50, -1.556, 0.596), 0.030, mat_index=1)  # cold-air snorkel


RESERVOIR_TOP = 0.70


def coolant_reservoir(bm):
    """Expansion tank with the system's pressure cap, and the hose from the radiator's top tank that lets
    coolant swell into it as it warms and draws it back as it cools: 0 translucent plastic, 1 cap and hose."""
    box(bm, (-0.565, -1.70, 0.57), (-0.435, -1.57, RESERVOIR_TOP))
    rod(bm, (-0.50, -1.635, RESERVOIR_TOP), (-0.50, -1.635, RESERVOIR_TOP + 0.03), 0.030, mat_index=1)
    for z in (0.60, 0.64):  # minimum and maximum marks moulded in the side
        box(bm, (-0.567, -1.66, z - 0.002), (-0.565, -1.61, z + 0.002), 1)
    tube(bm, [(0.20, -1.775, 0.712), (0.19, -1.772, 0.738), (0.12, -1.765, 0.742), (-0.40, -1.705, 0.742),
              (-0.44, -1.69, 0.725), (-0.452, -1.685, 0.69)], 0.0055, segments=10, mat_index=1)


def brake_fluid(bm):
    rod(bm, (-0.40, -1.03, 0.66), (-0.40, -0.935, 0.66), 0.088, segments=40, mat_index=1)  # booster
    rod(bm, (-0.40, -1.135, 0.66), (-0.40, -1.03, 0.66), 0.027, mat_index=2)  # master cylinder
    box(bm, (-0.45, -1.13, 0.69), (-0.35, -1.045, 0.745))
    rod(bm, (-0.40, -1.088, 0.745), (-0.40, -1.088, 0.765), 0.024, mat_index=3)


def washer_reservoir(bm):
    box(bm, (0.445, -1.71, 0.565), (0.575, -1.58, 0.68))  # on the left rail
    rod(bm, (0.51, -1.645, 0.68), (0.51, -1.645, 0.70), 0.018)
    rod(bm, (0.51, -1.645, 0.70), (0.51, -1.645, 0.722), 0.028, mat_index=1)


# --- powertrain ------------------------------------------------------------------
# Transverse inline three, front-wheel drive. The crankshaft runs along X; the timing
# chain and belt drive are on the car's right (-X) and the clutch and transaxle on the
# left (+X). The gear lever works the transaxle through two cables (Trans_ShiftCables):
# with the engine across the car the gearbox sits beside it, not under the lever.
#
# Built to be animated. Every moving part is its own node, with its origin on the axis
# it turns or slides along, posed at crank angle 0 and carrying its motion in custom
# properties that export as glTF extras. The rules are in docs/ENGINE_RIG.md.

CRANK_Y, CRANK_Z = -1.36, 0.43
BORE, THROW, ROD = 0.0375, 0.0452, 0.140  # 75.0 mm bore, 90.4 mm stroke, 140 mm rods
PIN_TO_CROWN = 0.027  # wrist pin centre to piston crown
DECK = CRANK_Z + THROW + ROD + PIN_TO_CROWN + 0.0008  # the crown stops 0.8 mm below the deck
CYLINDERS = (-0.084, 0.002, 0.088)  # bore centres, 86 mm apart; cylinder 1 is at the timing end
PHASES = (0.0, 240.0, 120.0)  # crank pin angle of each cylinder, degrees about +X
FIRING = (0.0, 480.0, 240.0)  # crank angle of each cylinder's firing TDC: order 1-3-2
X_FRONT, X_REAR = -0.148, 0.152  # timing end and flywheel end of the block
XT, XA = -0.160, -0.205  # planes of the timing chain and the accessory belt
HEAD_Z = DECK + 0.003  # the head gasket is 3 mm thick
SEAT_Z = DECK + 0.006  # valve faces sit in the pent-roof combustion chamber
TILT = math.radians(18)  # each row of valves leans 18 degrees out from vertical
VALVE_LEN, VALVE_X, SEAT_OFFSET = 0.090, 0.0155, 0.0165
CAM_R0, CAM_LIFT, CAM_HALF = 0.017, 0.008, 80.0  # base circle, lift, half duration in cam degrees
CAM_REACH = VALVE_LEN + 0.006 + CAM_R0  # valve face to camshaft axis, along the valve
CAM_Z = SEAT_Z + CAM_REACH * math.cos(TILT)
CAM_Y = tuple(CRANK_Y + s * (SEAT_OFFSET + CAM_REACH * math.sin(TILT)) for s in (-1, 1))  # intake, exhaust
FLOOR_Z = 0.695  # valve spring seats
HEAD_HALF = 0.072
COVER_TOP = CAM_Z + 0.038
CHAIN_PITCH = 0.00635
CRANK_SPROCKET_R = CHAIN_PITCH / (2 * math.sin(math.pi / 21))  # 21 teeth
CAM_SPROCKET_R = CHAIN_PITCH / (2 * math.sin(math.pi / 42))  # 42 teeth: the cams turn at half speed
CRANK_PULLEY_R, WP_PULLEY_R, IDLER_R = 0.062, 0.040, 0.030
ALT_Y, ALT_Z, ALT_PULLEY_R = -1.545, 0.50, 0.029
WP_Y, WP_Z = -1.475, 0.585
IDLER_Y, IDLER_Z = -1.47, 0.29  # low, so the belt wraps it on its way from the A/C compressor to the crank
AC_Y, AC_Z, AC_PULLEY_R = -1.585, 0.32, 0.055  # air-conditioning compressor, front of the engine, low down
MAINS = [(CYLINDERS[0] - 0.050, CYLINDERS[0] - 0.030), (CYLINDERS[0] + 0.030, CYLINDERS[1] - 0.030),
         (CYLINDERS[1] + 0.030, CYLINDERS[2] - 0.030), (CYLINDERS[2] + 0.030, CYLINDERS[2] + 0.050)]
CRANK_AXIS = Vector((0.0, CRANK_Y, CRANK_Z))
X_AXIS = [1.0, 0.0, 0.0]  # +X is the same axis in Blender and glTF


def rotates(ratio, shaft="crank", axis=None):
    """Custom properties for a spinning part: it turns `ratio` times as fast as `shaft`, which is
    the crankshaft, the gearbox input shaft (behind the clutch) or the road wheels."""
    return {"motion": "rotate", "shaft": shaft, "axis": axis or X_AXIS, "ratio": round(ratio, 5)}


def pin_point(degrees):
    """Crank pin centre (y, z) at a pin angle."""
    a = math.radians(degrees)
    return CRANK_Y - THROW * math.sin(a), CRANK_Z + THROW * math.cos(a)


def wrist_height(degrees):
    """Height of the wrist pin above the crank axis."""
    a = math.radians(degrees)
    return THROW * math.cos(a) + math.sqrt(ROD**2 - (THROW * math.sin(a)) ** 2)


def rod_angle(degrees):
    """Connecting rod angle about +X, zero when it hangs straight down."""
    return -math.asin(THROW * math.sin(math.radians(degrees)) / ROD)


def valve_up(side):
    """Unit vector up a valve stem; side is -1 for intake (front), +1 for exhaust."""
    return Vector((0.0, side * math.sin(TILT), math.cos(TILT)))


def valve_peak(i, side):
    """Crank angle of full lift: intake 110 degrees after the overlap TDC, exhaust 110 before."""
    return (FIRING[i] + (470.0 if side < 0 else 250.0)) % 720.0


def valve_lift(theta, peak):
    d = ((theta - peak) / 2 + 180.0) % 360.0 - 180.0  # cam degrees from the peak
    return CAM_LIFT * (1 + math.cos(math.pi * d / CAM_HALF)) / 2 if abs(d) < CAM_HALF else 0.0


def lobe(bm, x, y, z, nose, width, mat_index=0):
    """A cam lobe whose flat-follower lift is exactly CAM_LIFT * (1 + cos) / 2.
    Built from its support function h(phi), so the profile and the valve motion agree."""
    half = math.radians(CAM_HALF)
    outline = []
    for k in range(120):
        phi = -math.pi + math.tau * k / 120
        if abs(phi) < half:
            h = CAM_R0 + CAM_LIFT * (1 + math.cos(math.pi * phi / half)) / 2
            dh = -CAM_LIFT * math.pi / (2 * half) * math.sin(math.pi * phi / half)
        else:
            h, dh = CAM_R0, 0.0
        a = nose + phi
        outline.append((y + h * math.cos(a) - dh * math.sin(a), z + h * math.sin(a) + dh * math.cos(a)))
    prism(bm, outline, x - width / 2, x + width / 2, mat_index)


def subtract(body, builder, name):
    cutter = make(name, builder, [DARK_STEEL])
    modifier = body.modifiers.new(name, "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.solver = "EXACT"
    modifier.material_mode = "TRANSFER"
    modifier.object = cutter
    mesh = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    body.modifiers.clear()
    body.data = mesh
    mesh.set_sharp_from_angle(angle=math.radians(35))
    bpy.data.objects.remove(cutter)


def upright(bm, x, y, z0, z1, radius, mat_index=0, segments=32):
    rod(bm, (x, y, z0), (x, y, z1), radius, segments=segments, mat_index=mat_index)


def ring_z(bm, x, y, z0, z1, r0, r1, mat_index=0, segments=40):
    """A vertical ring between heights z0 and z1."""
    sleeve(bm, (x, y, 0.0), (0, 0, 1), z0, z1, r0, r1, segments, mat_index)


def hexagon(bm, origin, direction, a0, a1, radius, mat_index=0):
    """A hex bolt head or nut along an axis."""
    placed(bm, axis_matrix(origin, direction), lambda: cylinder(bm, a0, a1, radius, segments=6, mat_index=mat_index))


# --- engine: bottom end ------------------------------------------------------------

BLOCK_SECTION = [(-0.090, 0.368), (0.090, 0.368), (0.090, 0.445), (0.074, 0.50), (0.063, 0.53),
                 (0.063, DECK), (-0.063, DECK), (-0.063, 0.53), (-0.074, 0.50), (-0.090, 0.445)]
BAY_SECTION = [(-0.081, 0.36), (0.081, 0.36), (0.081, 0.445), (0.052, 0.492), (-0.052, 0.492), (-0.081, 0.445)]


def engine_block():
    block = make("Eng_Block", lambda bm: prism(bm, [(CRANK_Y + y, z) for y, z in BLOCK_SECTION], X_FRONT, X_REAR),
                 [CAST_IRON])
    for i, x in enumerate(CYLINDERS):
        subtract(block, lambda bm: upright(bm, x, CRANK_Y, 0.47, DECK + 0.02, BORE, segments=64), f"Bore{i}")
        subtract(block, lambda bm: prism(bm, [(CRANK_Y + y, z) for y, z in BAY_SECTION], x - 0.032, x + 0.032),
                 f"Bay{i}")
    subtract(block, lambda bm: box(bm, (X_FRONT + 0.012, CRANK_Y - 0.081, 0.35), (X_REAR - 0.012, CRANK_Y + 0.081, CRANK_Z)),
             "MainCapSeats")
    subtract(block, lambda bm: cylinder(bm, X_FRONT - 0.01, X_REAR + 0.01, 0.0255, CRANK_Y, CRANK_Z, 48), "CrankTunnel")
    extend(block, block_details)
    return block


def block_details(bm):
    """Cast features on the outside of the block: material 0 is iron, 1 is machined steel."""
    for x in [m[0] - 0.006 for m in MAINS[1:]] + [X_FRONT + 0.01, X_REAR - 0.01]:  # ribs over the bulkheads
        for s in (-1, 1):
            y0, y1 = sorted((CRANK_Y + s * 0.0895, CRANK_Y + s * 0.0965))
            box(bm, (x - 0.004, y0, 0.375), (x + 0.004, y1, 0.445))
            y0, y1 = sorted((CRANK_Y + s * 0.062, CRANK_Y + s * 0.068))
            box(bm, (x - 0.004, y0, 0.53), (x + 0.004, y1, DECK - 0.01))
    for s in (-1, 1):
        y0, y1 = sorted((CRANK_Y + s * 0.090, CRANK_Y + s * 0.097))
        box(bm, (X_FRONT, y0, 0.368), (X_REAR, y1, 0.378))
    # Head bolt holes, coolant holes and dowels on the deck.
    for x in [MAINS[0][0] + 0.004] + [(a + b) / 2 for a, b in zip(CYLINDERS, CYLINDERS[1:])] + [MAINS[-1][1] - 0.004]:
        for s in (-1, 1):
            upright(bm, x, CRANK_Y + s * 0.052, DECK - 0.001, DECK + 0.0004, 0.0065, mat_index=1, segments=16)
    for x in CYLINDERS:
        for s in (-1, 1):
            upright(bm, x, CRANK_Y + s * 0.047, DECK - 0.001, DECK + 0.0004, 0.0035, mat_index=1, segments=10)
    # Oil filter mount, coolant inlet, knock sensor and dipstick boss on the front face.
    sleeve(bm, (0.04, CRANK_Y - 0.088, 0.42), (0, -math.cos(0.5), -math.sin(0.5)), 0.0, 0.012, 0, 0.030)
    rod(bm, (-0.12, CRANK_Y - 0.086, 0.40), (-0.12, CRANK_Y - 0.112, 0.40), 0.0175)
    rod(bm, (-0.12, CRANK_Y - 0.112, 0.40), (-0.12, CRANK_Y - 0.116, 0.40), 0.020)
    rod(bm, (CYLINDERS[1], CRANK_Y - 0.072, 0.52), (CYLINDERS[1], CRANK_Y - 0.084, 0.52), 0.014, mat_index=1)
    rod(bm, (-0.03, CRANK_Y - 0.088, 0.415), (-0.03, CRANK_Y - 0.102, 0.415), 0.010)
    # Rear main seal carrier and the starter's mounting pad.
    tube_x(bm, X_REAR - 0.002, X_REAR + 0.004, 0.031, 0.050)
    box(bm, (X_REAR - 0.03, CRANK_Y + 0.07, 0.47), (X_REAR, CRANK_Y + 0.082, 0.52))


def main_caps(bm):
    for x0, x1 in MAINS:
        revolve_at = Matrix.Translation(CRANK_AXIS)
        placed(bm, revolve_at, lambda: revolve(bm, [(x0, 0.0245), (x1, 0.0245), (x1, 0.050), (x0, 0.050)],
                                                segments=24, start=math.pi, sweep=math.pi))
        placed(bm, revolve_at, lambda: revolve(bm, [(x0 + 0.001, 0.0238), (x1 - 0.001, 0.0238), (x1 - 0.001, 0.0246),
                                                    (x0 + 0.001, 0.0246)], segments=24, start=math.pi, sweep=math.pi,
                                                mat_index=1))  # bearing shell
        for s in (-1, 1):
            y0, y1 = sorted((CRANK_Y + s * 0.040, CRANK_Y + s * 0.075))
            box(bm, (x0, y0, CRANK_Z - 0.028), (x1, y1, CRANK_Z))
            c = ((x0 + x1) / 2, CRANK_Y + s * 0.060, CRANK_Z - 0.028)
            hexagon(bm, c, (0, 0, -1), 0.0, 0.008, 0.0085, mat_index=2)


def crankshaft(bm):
    """Forged crank posed at crank angle 0: material 0 forging, 1 polished journals, 2 sprocket."""
    for x0, x1 in MAINS:
        cylinder(bm, x0, x1, 0.024, CRANK_Y, CRANK_Z, 40, mat_index=1)
    for x, phase in zip(CYLINDERS, PHASES):
        py, pz = pin_point(phase)
        cylinder(bm, x - 0.0165, x + 0.0165, 0.021, py, pz, 40, mat_index=1)
        away = math.atan2(pz - CRANK_Z, py - CRANK_Y) + math.pi
        fan = [(CRANK_Y + 0.064 * math.cos(away + a), CRANK_Z + 0.064 * math.sin(away + a), 0.0)
               for a in steps(-math.radians(62), math.radians(62), 16)]
        web = hull([(CRANK_Y, CRANK_Z, 0.031), (py, pz, 0.027)] + fan)
        for x0, x1 in ((x - 0.030, x - 0.0165), (x + 0.0165, x + 0.030)):
            prism(bm, web, x0, x1)
        for dx in (-0.006, 0.006):  # oil drillings
            cylinder(bm, x + dx - 0.0012, x + dx + 0.0012, 0.0212, py, pz, 12, mat_index=2)
    cylinder(bm, MAINS[-1][1], X_REAR + 0.004, 0.031, CRANK_Y, CRANK_Z, 40, mat_index=1)  # seal journal
    cylinder(bm, X_REAR + 0.004, 0.186, 0.040, CRANK_Y, CRANK_Z, 40)  # flywheel flange
    for i in range(6):
        a = math.tau * (i + 0.5) / 6
        cylinder(bm, 0.186, 0.1875, 0.0045, CRANK_Y + 0.030 * math.cos(a), CRANK_Z + 0.030 * math.sin(a), 8, mat_index=2)
    cylinder(bm, XA - 0.012, MAINS[0][0], 0.0175, CRANK_Y, CRANK_Z, 32, mat_index=1)  # nose
    gear(bm, XT, CRANK_Y, CRANK_Z, CRANK_SPROCKET_R, 0.009, module=CHAIN_PITCH / math.pi, mat_index=2)
    cylinder(bm, XT + 0.0045, XT + 0.009, 0.026, CRANK_Y, CRANK_Z, 32, mat_index=2)  # oil pump drive flange


def piston(bm):
    """Built around its wrist pin centre: 0 alloy, 1 rings and pin, 2 crown deposits."""
    r = BORE - 0.0004
    tube_x_z = lambda z0, z1, r0, r1, m=0, start=0.0, sweep=math.tau: placed(
        bm, axis_matrix((0, 0, 0), (0, 0, 1)),
        lambda: revolve(bm, [(z0, r0), (z1, r0), (z1, r1), (z0, r1)], segments=48, start=start, sweep=sweep, mat_index=m))
    placed(bm, axis_matrix((0, 0, 0), (0, 0, 1)), lambda: cylinder(bm, 0.008, PIN_TO_CROWN, r, segments=56))
    for z, height, m in ((PIN_TO_CROWN - 0.0065, 0.0013, 1), (PIN_TO_CROWN - 0.0110, 0.0013, 1), (PIN_TO_CROWN - 0.0165, 0.0026, 1)):
        tube_x_z(z, z + height, r - 0.0035, r + 0.00025, m)  # compression, scraper and oil control rings
    for centre in (0.0, math.pi):  # thrust skirts, open over the pin bosses
        tube_x_z(-0.024, 0.009, r - 0.0028, r, 0, start=centre - math.radians(52), sweep=math.radians(104))
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.0105, s * 0.0255))
        cylinder(bm, x0, x1, 0.0145, 0.0, 0.0, 32)  # pin bosses
        x0, x1 = sorted((s * 0.0255, s * 0.0275))
        cylinder(bm, x0, x1, 0.0105, 0.0, 0.0, 16, mat_index=1)  # circlips
    cylinder(bm, -0.0265, 0.0265, 0.0094, 0.0, 0.0, 32, mat_index=1)  # wrist pin
    for dx in (-VALVE_X, VALVE_X):  # valve reliefs on the crown
        for s, rv in ((-1, 0.0150), (1, 0.0130)):
            upright(bm, dx, s * SEAT_OFFSET, PIN_TO_CROWN - 0.0002, PIN_TO_CROWN + 0.0002, rv, mat_index=2, segments=28)


def connecting_rod(bm):
    """Hangs down from its small end at the origin: 0 forged rod, 1 cap, 2 bolts and bushes."""
    tube_x(bm, -0.0105, 0.0105, 0.0094, 0.0150, 0.0, 0.0, segments=36)
    tube_x(bm, -0.0105, 0.0105, 0.0086, 0.0095, 0.0, 0.0, mat_index=2, segments=36)  # bronze bush
    big = -ROD
    prism(bm, [(-0.0085, -0.012), (0.0085, -0.012), (0.014, big + 0.030), (-0.014, big + 0.030)], -0.0035, 0.0035)
    for s in (-1, 1):  # I-beam flanges
        prism(bm, [(s * 0.0075, -0.013), (s * 0.0105, -0.013), (s * 0.0165, big + 0.028), (s * 0.0125, big + 0.028)],
              -0.0105, 0.0105)
    shift = Matrix.Translation((0, 0, big))
    placed(bm, shift, lambda: revolve(bm, [(-0.0105, 0.0212), (0.0105, 0.0212), (0.0105, 0.034), (-0.0105, 0.034)],
                                      segments=32, start=0.0, sweep=math.pi))
    placed(bm, shift, lambda: revolve(bm, [(-0.0105, 0.0212), (0.0105, 0.0212), (0.0105, 0.034), (-0.0105, 0.034)],
                                      segments=32, start=math.pi, sweep=math.pi, mat_index=1))
    for s in (-1, 1):
        box(bm, (-0.0105, s * 0.024 - 0.008, big - 0.006), (0.0105, s * 0.024 + 0.008, big + 0.010))
        rod(bm, (0, s * 0.028, big - 0.016), (0, s * 0.028, big + 0.014), 0.0042, segments=12, mat_index=2)
        hexagon(bm, (0, s * 0.028, big - 0.006), (0, 0, -1), 0.0, 0.010, 0.0062, mat_index=2)


def oil_pan(bm):
    """A deep-drawn steel sump: 0 steel, 1 drain plug."""
    y0, y1 = CRANK_Y - 0.090, CRANK_Y + 0.090
    x0, x1 = X_FRONT + 0.002, X_REAR - 0.002
    box(bm, (x0 - 0.004, y0 - 0.006, 0.360), (x1 + 0.004, y1 + 0.006, 0.367))  # flange
    for a, b in ((y0, y0 + 0.003), (y1 - 0.003, y1)):
        box(bm, (x0, a, 0.318), (x1, b, 0.360))
    for a, b in ((x0, x0 + 0.003), (x1 - 0.003, x1)):
        box(bm, (a, y0, 0.318), (b, y1, 0.360))
    box(bm, (x0, y0, 0.305), (x1, y1, 0.318))
    for x in steps(x0 + 0.03, x1 - 0.03, 6):  # stiffening swages
        box(bm, (x - 0.003, y0 - 0.002, 0.322), (x + 0.003, y0, 0.352))
    upright(bm, 0.10, CRANK_Y + 0.04, 0.297, 0.305, 0.011, mat_index=1, segments=6)
    for x in steps(x0 + 0.01, x1 - 0.01, 8):
        for y in (y0 - 0.003, y1 + 0.003):
            upright(bm, x, y, 0.3665, 0.371, 0.0045, mat_index=1, segments=6)


def oil_pump(bm):
    """Gear pump in the sump with its pick-up and strainer: 0 cast, 1 steel, 2 mesh."""
    box(bm, (-0.110, CRANK_Y + 0.030, 0.318), (-0.060, CRANK_Y + 0.076, 0.345))
    tube_x(bm, -0.112, -0.108, 0.0, 0.016, CRANK_Y + 0.053, 0.3315, mat_index=1)
    tube(bm, [(-0.085, CRANK_Y + 0.030, 0.326), (-0.06, CRANK_Y + 0.01, 0.326), (-0.02, CRANK_Y - 0.01, 0.322),
              (0.01, CRANK_Y - 0.01, 0.318)], 0.007, segments=12, mat_index=1)
    upright(bm, 0.02, CRANK_Y - 0.01, 0.3085, 0.316, 0.032, mat_index=2, segments=32)
    tube(bm, [(-0.085, CRANK_Y + 0.076, 0.338), (-0.085, CRANK_Y + 0.082, 0.36), (-0.085, CRANK_Y + 0.082, 0.372)],
         0.006, segments=12, mat_index=1)  # delivery to the main gallery


def oil_filter(bm):
    axis = Vector((0, -math.cos(0.5), -math.sin(0.5)))
    base = Vector((0.04, CRANK_Y - 0.088, 0.42)) + axis * 0.012
    sleeve(bm, base, axis, 0.0, 0.006, 0, 0.037, segments=40, mat_index=1)
    sleeve(bm, base, axis, 0.006, 0.086, 0, 0.038, segments=40)
    sleeve(bm, base, axis, 0.086, 0.090, 0, 0.033, segments=40)
    for k in range(16):  # wrench flutes
        a = math.tau * k / 16
        side = axis.orthogonal().normalized()
        other = axis.cross(side)
        p = base + (side * math.cos(a) + other * math.sin(a)) * 0.0375
        rod(bm, p + axis * 0.066, p + axis * 0.088, 0.0022, segments=6, mat_index=1)


def dipstick(bm):
    tube(bm, [(-0.03, CRANK_Y - 0.102, 0.415), (-0.03, CRANK_Y - 0.118, 0.47), (-0.03, CRANK_Y - 0.13, 0.62),
              (-0.03, CRANK_Y - 0.13, 0.765)], 0.0055, segments=10)
    box(bm, (-0.042, CRANK_Y - 0.140, 0.765), (-0.018, CRANK_Y - 0.120, 0.782), 1)


def starter(bm):
    """Mounted on the bell housing flange, its pinion reaching the flywheel's ring gear."""
    y, z = STARTER
    tube_x(bm, 0.172, 0.196, 0.0, 0.012, y, z, mat_index=1, segments=20)  # pinion
    gear(bm, 0.191, y, z, 0.0115, 0.009, module=0.0032, mat_index=1)
    tube_x(bm, 0.150, 0.172, 0.0, 0.030, y, z, segments=36)  # nose housing
    tube_x(bm, 0.068, 0.150, 0.0, 0.037, y, z, segments=36)  # motor
    tube_x(bm, 0.060, 0.068, 0.0, 0.032, y, z, mat_index=2, segments=36)
    tube_x(bm, 0.085, 0.150, 0.0, 0.019, y - 0.010, z + 0.045, mat_index=1, segments=28)  # solenoid
    rod(bm, (0.092, y - 0.010, z + 0.064), (0.092, y - 0.010, z + 0.074), 0.004, mat_index=2)
    for k in range(2):  # through bolts
        rod(bm, (0.062, y + 0.03 * (-1) ** k, z - 0.02), (0.15, y + 0.03 * (-1) ** k, z - 0.02), 0.0035, mat_index=2)


def engine_mounts(bm):
    """Right-hand mount on the timing end and the left mount on the gearbox: 0 bracket, 1 rubber."""
    box(bm, (-0.560, CRANK_Y - 0.022, 0.690), (-0.186, CRANK_Y + 0.022, 0.712))
    box(bm, (-0.200, CRANK_Y - 0.028, 0.640), (-0.186, CRANK_Y + 0.028, 0.712))
    rod(bm, (-0.585, CRANK_Y, 0.660), (-0.585, CRANK_Y, 0.720), 0.032, mat_index=1)
    box(bm, (-0.600, CRANK_Y - 0.020, LONG_Z - 0.02), (-0.556, CRANK_Y + 0.020, 0.660))  # bracket on the rail
    box(bm, (0.420, -1.418, 0.505), (0.560, -1.382, 0.525))
    rod(bm, (0.575, -1.40, 0.480), (0.575, -1.40, 0.540), 0.030, mat_index=1)
    box(bm, (0.556, -1.418, LONG_Z - 0.03), (0.596, -1.382, 0.480))


# --- engine: top end ---------------------------------------------------------------

def head_gasket(bm):
    """Multi-layer steel gasket: 0 coated steel, 1 fire rings."""
    box(bm, (X_FRONT, CRANK_Y - 0.063, DECK), (X_REAR, CRANK_Y + 0.063, DECK + 0.0028))
    for x in CYLINDERS:
        ring_z(bm, x, CRANK_Y, DECK - 0.0002, DECK + 0.0031, BORE + 0.0004, BORE + 0.0035, mat_index=1, segments=64)
        upright(bm, x, CRANK_Y, DECK + 0.0028, DECK + 0.0031, BORE + 0.0004, mat_index=2, segments=64)


def cylinder_head(bm):
    """Aluminium head with the valve train floor open on top: 0 alloy, 1 port openings, 2 steel."""
    y0, y1 = CRANK_Y - HEAD_HALF, CRANK_Y + HEAD_HALF
    rail = CAM_Z + 0.004
    box(bm, (X_FRONT, y0, HEAD_Z), (X_REAR, y1, FLOOR_Z))
    box(bm, (X_FRONT, y0, FLOOR_Z), (X_REAR, y0 + 0.008, rail))
    box(bm, (X_FRONT, y1 - 0.008, FLOOR_Z), (X_REAR, y1, rail))
    box(bm, (X_FRONT, y0, FLOOR_Z), (X_FRONT + 0.010, y1, rail))
    box(bm, (X_REAR - 0.010, y0, FLOOR_Z), (X_REAR, y1, rail))
    journals = [X_FRONT + 0.016] + list(CYLINDERS)
    for cy in CAM_Y:
        for x in journals:
            w = 0.012 if x == journals[0] else 0.008
            box(bm, (x - w, cy - 0.020, FLOOR_Z), (x + w, cy + 0.020, CAM_Z))
    for x in CYLINDERS:  # bucket tappet bores and spark plug tubes
        for side in (-1, 1):
            for dx in (-VALVE_X, VALVE_X):
                seat = Vector((x + dx, CRANK_Y + side * SEAT_OFFSET, SEAT_Z))
                sleeve(bm, seat, valve_up(side), 0.050, 0.090, 0.0137, 0.0172, segments=32)
        ring_z(bm, x, CRANK_Y, FLOOR_Z - 0.01, CAM_Z + 0.014, 0.0112, 0.0152)
    for x in [(a + b) / 2 for a, b in zip(CYLINDERS, CYLINDERS[1:])] + [MAINS[0][0] + 0.004, MAINS[-1][1] - 0.004]:
        for s in (-1, 1):  # head bolts
            hexagon(bm, (x, CRANK_Y + s * 0.040, FLOOR_Z), (0, 0, 1), 0.0, 0.009, 0.0085, mat_index=2)
    for x in CYLINDERS:  # siamesed intake ports and the exhaust ports
        for y, out in ((y0, -1), (y1, 1)):
            a, b = sorted((y, y + out * 0.006))
            box(bm, (x - 0.024, a, HEAD_Z + 0.012), (x + 0.024, b, FLOOR_Z - 0.004))
            a, b = sorted((y + out * 0.0061, y + out * 0.0062))
            box(bm, (x - 0.016, a, HEAD_Z + 0.019), (x + 0.016, b, FLOOR_Z - 0.011), 1)
    for x in (X_FRONT + 0.03, X_REAR - 0.03):  # lifting eyes
        tube(bm, [(x, y1, rail - 0.02), (x, y1 + 0.012, rail), (x, y1 + 0.012, rail + 0.02)], 0.004, segments=8, mat_index=2)


def cam_bearing_caps(bm):
    """Caps that hold both camshafts down onto the head: 0 alloy, 1 bolts."""
    journals = [X_FRONT + 0.016] + list(CYLINDERS)
    for cy in CAM_Y:
        for x in journals:
            w = 0.012 if x == journals[0] else 0.008
            placed(bm, Matrix.Translation((0, cy, CAM_Z)),
                   lambda: revolve(bm, [(x - w, 0.0125), (x + w, 0.0125), (x + w, 0.020), (x - w, 0.020)],
                                   segments=20, start=0.0, sweep=math.pi))
            box(bm, (x - w, cy - 0.026, CAM_Z), (x + w, cy + 0.026, CAM_Z + 0.009))
            for s in (-1, 1):
                hexagon(bm, (x, cy + s * 0.020, CAM_Z + 0.009), (0, 0, 1), 0.0, 0.006, 0.0058, mat_index=1)


def camshaft(side):
    """An intake (-1) or exhaust (+1) camshaft with its sprocket, built around its own axis."""
    cy = CAM_Y[0 if side < 0 else 1]
    follower = math.atan2(-valve_up(side).z, -valve_up(side).y)
    journals = [X_FRONT + 0.016] + list(CYLINDERS)

    def build(bm):
        cylinder(bm, XT, X_REAR - 0.012, 0.0105, cy, CAM_Z, 28)
        for x in journals:
            w = 0.012 if x == journals[0] else 0.008
            cylinder(bm, x - w, x + w, 0.0125, cy, CAM_Z, 32, mat_index=1)
        for i, x in enumerate(CYLINDERS):
            nose = follower - math.radians(valve_peak(i, side)) / 2
            for dx in (-VALVE_X, VALVE_X):
                lobe(bm, x + dx, cy, CAM_Z, nose, 0.013, mat_index=1)
        for x in (CYLINDERS[0] - 0.040, CYLINDERS[1] - 0.043):  # cast hexagon for holding the shaft
            cylinder(bm, x - 0.006, x + 0.006, 0.014, cy, CAM_Z, 6)
        gear(bm, XT, cy, CAM_Z, CAM_SPROCKET_R, 0.009, module=CHAIN_PITCH / math.pi, mat_index=2)
        tube_x(bm, XT - 0.0045, XT + 0.0045, 0.020, CAM_SPROCKET_R - 0.004, cy, CAM_Z, mat_index=2, segments=48)
        if side < 0:  # variable valve timing phaser on the intake cam
            cylinder(bm, XT - 0.024, XT - 0.0045, 0.038, cy, CAM_Z, 48, mat_index=3)
            for k in range(4):
                a = math.tau * k / 4 + 0.4
                cylinder(bm, XT - 0.0255, XT - 0.024, 0.0045, cy + 0.028 * math.cos(a), CAM_Z + 0.028 * math.sin(a), 6,
                         mat_index=1)
        cylinder(bm, XT - 0.027 if side < 0 else XT - 0.0105, XT - (0.024 if side < 0 else 0.0045), 0.008, cy, CAM_Z, 6,
                 mat_index=1)  # centre bolt

    return build


def valve(side):
    """One poppet valve with its retainer and bucket tappet, along local +Z from the valve face."""
    head = 0.0145 if side < 0 else 0.0125

    def build(bm):
        placed(bm, axis_matrix((0, 0, 0), (0, 0, 1)), lambda: revolve(bm, [
            (0.0, 0.0004), (0.0, head), (0.0012, head), (0.0032, head - 0.0022), (0.009, 0.0045), (0.016, 0.0029),
            (VALVE_LEN - 0.002, 0.0028), (VALVE_LEN, 0.0024), (VALVE_LEN, 0.0004),
        ], segments=32, mat_index=0 if side < 0 else 3))
        ring_z(bm, 0.0, 0.0, VALVE_LEN - 0.012, VALVE_LEN - 0.007, 0.0029, 0.0088, mat_index=1, segments=24)
        ring_z(bm, 0.0, 0.0, VALVE_LEN - 0.016, VALVE_LEN + 0.003, 0.0122, 0.0133, mat_index=2, segments=36)
        upright(bm, 0.0, 0.0, VALVE_LEN + 0.0025, VALVE_LEN + 0.006, 0.0133, mat_index=2, segments=36)

    return build


SPRING_BOTTOM = (FLOOR_Z - SEAT_Z) / math.cos(TILT)  # valve face to spring seat, along the valve
SPRING_LEN = (VALVE_LEN - 0.012) - SPRING_BOTTOM  # spring length with the valve shut


def valve_spring(bm):
    helix(bm, (0, 0, 0.0012), (0, 0, SPRING_LEN - 0.0012), 0.0098, 6.5, 0.0016)
    ring_z(bm, 0.0, 0.0, 0.0, 0.001, 0.0035, 0.0115, mat_index=1, segments=24)


def cam_cover(bm):
    """Moulded cover with coil wells cut through it: 0 plastic, 1 metal."""
    base = CAM_Z + 0.004
    section = [(-0.072, base), (0.072, base), (0.072, base + 0.009), (0.066, COVER_TOP - 0.013),
               (0.054, COVER_TOP), (-0.054, COVER_TOP), (-0.066, COVER_TOP - 0.013), (-0.072, base + 0.009)]
    prism(bm, [(CRANK_Y + y, z) for y, z in section], X_FRONT + 0.001, X_REAR - 0.001)


def cam_cover_details(bm):
    for x in steps(X_FRONT + 0.02, X_REAR - 0.02, 5):  # bolts around the flange
        for s in (-1, 1):
            hexagon(bm, (x, CRANK_Y + s * 0.067, CAM_Z + 0.013), (0, 0, 1), 0.0, 0.005, 0.0052, mat_index=1)
    for x in (X_FRONT + 0.045, X_REAR - 0.03):  # stiffening ribs across the top
        box(bm, (x - 0.003, CRANK_Y - 0.05, COVER_TOP), (x + 0.003, CRANK_Y + 0.05, COVER_TOP + 0.004))
    for y in (CRANK_Y - 0.030, CRANK_Y + 0.030):
        box(bm, (X_FRONT + 0.03, y - 0.002, COVER_TOP), (X_REAR - 0.03, y + 0.002, COVER_TOP + 0.003))
    rod(bm, (0.11, CRANK_Y + 0.050, COVER_TOP - 0.006), (0.11, CRANK_Y + 0.050, COVER_TOP + 0.016), 0.009, mat_index=0)
    tube(bm, [(0.11, CRANK_Y + 0.050, COVER_TOP + 0.014), (0.13, CRANK_Y + 0.05, COVER_TOP + 0.018),
              (0.17, CRANK_Y + 0.02, COVER_TOP + 0.004)], 0.005, segments=10, mat_index=0)  # breather (PCV)
    rod(bm, (X_REAR - 0.02, CAM_Y[1], COVER_TOP - 0.02), (X_REAR + 0.012, CAM_Y[1], COVER_TOP - 0.02), 0.009,
        mat_index=0)  # camshaft position sensor
    rod(bm, (0.045, CRANK_Y - 0.040, COVER_TOP - 0.004), (0.045, CRANK_Y - 0.040, COVER_TOP + 0.010), 0.024)  # filler neck


def spark_plug(x):
    def build(bm):
        z = DECK + 0.010
        upright(bm, x, CRANK_Y, z - 0.002, z, 0.001, mat_index=1, segments=8)  # electrode
        upright(bm, x, CRANK_Y, z, z + 0.019, 0.006, mat_index=1, segments=20)  # thread
        upright(bm, x, CRANK_Y, z + 0.019, z + 0.031, 0.0083, mat_index=1, segments=6)  # 16 mm hex
        upright(bm, x, CRANK_Y, z + 0.031, z + 0.064, 0.0052, segments=20)  # ceramic insulator
        for k in range(4):
            upright(bm, x, CRANK_Y, z + 0.040 + 0.005 * k, z + 0.0425 + 0.005 * k, 0.0058, segments=20)
        upright(bm, x, CRANK_Y, z + 0.064, z + 0.070, 0.0028, mat_index=1, segments=12)

    return build


def ignition_coil(x):
    def build(bm):
        z = DECK + 0.010 + 0.060
        upright(bm, x, CRANK_Y, z, z + 0.022, 0.0090, mat_index=1, segments=20)  # rubber boot
        upright(bm, x, CRANK_Y, z + 0.022, COVER_TOP + 0.002, 0.0105, segments=20)
        box(bm, (x - 0.018, CRANK_Y - 0.021, COVER_TOP + 0.002), (x + 0.018, CRANK_Y + 0.024, COVER_TOP + 0.022))
        box(bm, (x - 0.009, CRANK_Y + 0.024, COVER_TOP + 0.006), (x + 0.009, CRANK_Y + 0.040, COVER_TOP + 0.019), 2)
        hexagon(bm, (x, CRANK_Y - 0.030, COVER_TOP + 0.002), (0, 0, 1), 0.0, 0.006, 0.0045, mat_index=2)
        box(bm, (x - 0.006, CRANK_Y - 0.036, COVER_TOP + 0.002), (x + 0.006, CRANK_Y - 0.021, COVER_TOP + 0.007))

    return build


# --- engine: timing and front end drive --------------------------------------------

CHAIN_CIRCLES = [(CRANK_Y, CRANK_Z, CRANK_SPROCKET_R), (CAM_Y[0], CAM_Z, CAM_SPROCKET_R), (CAM_Y[1], CAM_Z, CAM_SPROCKET_R)]
BELT_CIRCLES = [(CRANK_Y, CRANK_Z, CRANK_PULLEY_R), (ALT_Y, ALT_Z, ALT_PULLEY_R), (WP_Y, WP_Z, WP_PULLEY_R),
                (IDLER_Y, IDLER_Z, IDLER_R), (AC_Y, AC_Z, AC_PULLEY_R)]


def timing_chain(bm):
    """Roller chain: alternating inner and outer link plates, a roller at every pin."""
    pins, _ = wrap_path(CHAIN_CIRCLES, CHAIN_PITCH)
    for k, a in enumerate(pins):
        b = pins[(k + 1) % len(pins)]
        uy, uz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(uy, uz) or 1.0
        uy, uz = uy / length, uz / length
        my, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        half, height = length / 2 + 0.0025, 0.0030
        outline = [(my - uy * half - uz * height, mz - uz * half + uy * height),
                   (my + uy * half - uz * height, mz + uz * half + uy * height),
                   (my + uy * half + uz * height, mz + uz * half - uy * height),
                   (my - uy * half + uz * height, mz - uz * half - uy * height)]
        offset = 0.0042 if k % 2 else 0.0030
        for s in (-1, 1):
            x0, x1 = sorted((XT + s * offset, XT + s * (offset + 0.0011)))
            prism(bm, outline, x0, x1)
        cylinder(bm, XT - 0.0053, XT + 0.0053, 0.0010, a[0], a[1], 6, mat_index=1)
        cylinder(bm, XT - 0.0030, XT + 0.0030, 0.0019, a[0], a[1], 8, mat_index=1)


def shoe(bm, run, gap, thickness, x_half, trim=0.012, mat_index=0):
    """A guide shoe lying along a straight run of the chain, on its outer side."""
    (ay, az), (by, bz), _ = run
    length = math.hypot(by - ay, bz - az)
    uy, uz = (by - ay) / length, (bz - az) / length
    cy = sum(c[0] for c in CHAIN_CIRCLES) / 3
    cz = sum(c[1] for c in CHAIN_CIRCLES) / 3
    ny, nz = uz, -uy
    if ny * ((ay + by) / 2 - cy) + nz * ((az + bz) / 2 - cz) < 0:
        ny, nz = -ny, -nz
    a = (ay + uy * trim, az + uz * trim)
    b = (by - uy * trim, bz - uz * trim)
    outline = [(a[0] + ny * gap, a[1] + nz * gap), (b[0] + ny * gap, b[1] + nz * gap),
               (b[0] + ny * (gap + thickness), b[1] + nz * (gap + thickness)),
               (a[0] + ny * (gap + thickness), a[1] + nz * (gap + thickness))]
    prism(bm, outline, XT - x_half, XT + x_half, mat_index)
    return a, b, (ny, nz)


def chain_runs():
    _, runs = wrap_path(CHAIN_CIRCLES, CHAIN_PITCH)
    found = {}
    for run in runs:
        found[frozenset(run[2])] = run
    return found


def chain_guide(bm):
    """Fixed guide on the tight (intake) run, and a short one between the cams."""
    runs = chain_runs()
    a, b, (ny, nz) = shoe(bm, runs[frozenset((0, 1))], 0.0033, 0.0045, 0.0065)
    shoe(bm, runs[frozenset((0, 1))], 0.0078, 0.004, 0.0035, mat_index=1)
    for p in (a, b):
        cylinder(bm, XT - 0.0075, X_FRONT, 0.0045, p[0] + ny * 0.011, p[1] + nz * 0.011, 6, mat_index=2)
    shoe(bm, runs[frozenset((1, 2))], 0.0033, 0.0045, 0.0065, trim=0.03)


def chain_tensioner(bm):
    """Pivoting arm on the slack (exhaust) run, pushed by a hydraulic tensioner."""
    runs = chain_runs()
    run = runs[frozenset((0, 2))]
    a, b, (ny, nz) = shoe(bm, run, 0.0033, 0.0045, 0.0065)
    shoe(bm, run, 0.0078, 0.006, 0.0035, mat_index=1)
    low = a if a[1] < b[1] else b
    cylinder(bm, XT - 0.0075, X_FRONT, 0.0055, low[0] + ny * 0.012, low[1] + nz * 0.012, 6, mat_index=2)
    mid = ((a[0] + b[0]) / 2 + ny * 0.0138, (a[1] + b[1]) / 2 + nz * 0.0138)
    end = (mid[0] + ny * 0.040, mid[1] + nz * 0.040)
    rod(bm, (XT, *mid), (XT, *end), 0.0042, segments=12, mat_index=2)  # plunger
    rod(bm, (XT, mid[0] + ny * 0.016, mid[1] + nz * 0.016), (XT, end[0] + ny * 0.016, end[1] + nz * 0.016), 0.0095,
        segments=16, mat_index=1)  # body bolted to the block


def timing_cover(bm):
    """Cast cover over the chain, carrying the crank seal and the water pump."""
    circles = [(CRANK_Y, CRANK_Z, 0.040), (CAM_Y[0], CAM_Z, 0.052), (CAM_Y[1], CAM_Z, 0.050), (WP_Y, WP_Z, 0.034)]
    housing(bm, circles, -0.191, X_FRONT, wall=0.005)
    prism(bm, hull(circles), -0.191, -0.186)
    tube_x(bm, -0.197, -0.186, 0.018, 0.030)  # crankshaft seal boss
    for y, z0, z1 in ((CRANK_Y, 0.475, 0.70), (CAM_Y[0] + 0.012, 0.62, 0.75), (CAM_Y[1] - 0.012, 0.62, 0.75)):  # ribs
        box(bm, (-0.194, y - 0.003, z0), (-0.191, y + 0.003, z1))


def crank_pulley(bm):
    """Torsional damper and six-rib pulley: 0 steel, 1 rubber, 2 bolt."""
    tube_x(bm, XA - 0.012, XA + 0.012, 0.0175, 0.030)
    tube_x(bm, XA - 0.004, XA + 0.004, 0.030, 0.044)
    tube_x(bm, XA - 0.011, XA + 0.011, 0.044, 0.048, mat_index=1)
    tube_x(bm, XA - 0.011, XA + 0.011, 0.048, CRANK_PULLEY_R - 0.003, segments=64)
    for k in range(6):
        x = XA - 0.0085 + 0.0034 * k
        tube_x(bm, x - 0.0011, x + 0.0011, CRANK_PULLEY_R - 0.003, CRANK_PULLEY_R, segments=64)
    tube_x(bm, XA + 0.011, XA + 0.013, 0.049, 0.058)  # timing mark flange
    box(bm, (XA + 0.011, CRANK_Y - 0.002, CRANK_Z + 0.056), (XA + 0.0135, CRANK_Y + 0.002, CRANK_Z + 0.061), 2)
    cylinder(bm, XA - 0.020, XA - 0.012, 0.0125, CRANK_Y, CRANK_Z, 6, mat_index=2)
    tube_x(bm, XA - 0.013, XA - 0.012, 0.0125, 0.020, mat_index=2)


def accessory_belt(bm):
    points, _ = wrap_path(BELT_CIRCLES, 0.007)
    band(bm, points, XA - 0.0105, XA + 0.0105, 0.0, 0.0048)
    for k in range(6):  # ribs on the inside
        x = XA - 0.0085 + 0.0034 * k
        band(bm, points, x - 0.0011, x + 0.0011, -0.0018, 0.0002)


def belt_tensioner(bm):
    """Spring-loaded arm carrying the idler pulley."""
    pivot = (IDLER_Y + 0.045, IDLER_Z + 0.040)
    tube_x(bm, XA + 0.012, XA + 0.030, 0.0, 0.024, *pivot)
    tube_x(bm, XA + 0.004, XA + 0.012, 0.0, 0.016, *pivot, mat_index=1)
    prism(bm, [(pivot[0] - 0.012, pivot[1] + 0.006), (pivot[0] + 0.006, pivot[1] - 0.012),
               (IDLER_Y + 0.006, IDLER_Z - 0.012), (IDLER_Y - 0.012, IDLER_Z + 0.006)], XA + 0.012, XA + 0.020)
    rod(bm, (XA + 0.024, pivot[0], pivot[1]), (X_FRONT, pivot[0], pivot[1]), 0.006, segments=8, mat_index=1)


def idler_pulley(bm):
    tube_x(bm, XA - 0.011, XA + 0.011, 0.012, IDLER_R - 0.0015, IDLER_Y, IDLER_Z, segments=40)
    tube_x(bm, XA - 0.013, XA + 0.013, 0.0, 0.009, IDLER_Y, IDLER_Z, mat_index=1, segments=20)
    tube_x(bm, XA - 0.009, XA + 0.009, 0.0125, 0.020, IDLER_Y, IDLER_Z, mat_index=1, segments=32)


def water_pump_body(bm):
    tube_x(bm, -0.197, X_FRONT, 0.0, 0.026, WP_Y, WP_Z, segments=32)
    tube_x(bm, -0.192, -0.186, 0.0, 0.042, WP_Y, WP_Z, segments=32)
    for k in range(4):
        a = math.tau * k / 4 + 0.6
        cylinder(bm, -0.196, -0.192, 0.0045, WP_Y + 0.036 * math.cos(a), WP_Z + 0.036 * math.sin(a), 6, mat_index=1)


def water_pump_impeller(bm):
    """Impeller on the end of the pump shaft, inside the body: it flings coolant outwards into the block."""
    x0, x1 = -0.181, -0.163
    tube_x(bm, x0, x0 + 0.002, 0.0, 0.022, WP_Y, WP_Z, segments=32)  # backing disc
    tube_x(bm, x0, x1, 0.0, 0.007, WP_Y, WP_Z, segments=16)  # hub
    for k in range(6):
        a = math.tau * k / 6
        turn = Matrix.Translation((0, WP_Y, WP_Z)) @ Matrix.Rotation(a, 4, "X") @ Matrix.Rotation(math.radians(25), 4, "X")
        placed(bm, turn @ Matrix.Translation((0, 0.0145, 0)), lambda: box(bm, (x0 + 0.002, -0.0075, -0.0012),
                                                                          (x1 - 0.002, 0.0075, 0.0012)))


def water_pump_pulley(bm):
    tube_x(bm, XA - 0.011, XA + 0.011, 0.012, WP_PULLEY_R - 0.003, WP_Y, WP_Z, segments=48)
    for k in range(6):
        x = XA - 0.0085 + 0.0034 * k
        tube_x(bm, x - 0.0011, x + 0.0011, WP_PULLEY_R - 0.003, WP_PULLEY_R, WP_Y, WP_Z, segments=48)
    tube_x(bm, XA + 0.011, -0.197, 0.0, 0.012, WP_Y, WP_Z, mat_index=1, segments=20)
    for k in range(4):
        a = math.tau * k / 4
        cylinder(bm, XA - 0.016, XA - 0.011, 0.0045, WP_Y + 0.020 * math.cos(a), WP_Z + 0.020 * math.sin(a), 6,
                 mat_index=1)


def alternator_body(bm):
    y, z = ALT_Y, ALT_Z
    x0 = XA + 0.014
    tube_x(bm, x0, x0 + 0.040, 0.0, 0.054, y, z, segments=40)  # drive-end housing
    for k in range(12):  # cooling slots
        a = math.tau * k / 12
        cylinder(bm, x0 + 0.006, x0 + 0.032, 0.0045, y + 0.0525 * math.cos(a), z + 0.0525 * math.sin(a), 6,
                 mat_index=1)
    tube_x(bm, x0 + 0.040, x0 + 0.052, 0.0, 0.060, y, z, mat_index=1, segments=40)  # stator
    tube_x(bm, x0 + 0.052, x0 + 0.098, 0.0, 0.056, y, z, segments=40)
    tube_x(bm, x0 + 0.098, x0 + 0.112, 0.0, 0.046, y, z, mat_index=2, segments=40)  # rear cover
    rod(bm, (x0 + 0.112, y + 0.02, z + 0.015), (x0 + 0.126, y + 0.02, z + 0.015), 0.005, mat_index=1)  # B+ stud
    box(bm, (x0 + 0.104, y - 0.03, z - 0.012), (x0 + 0.122, y - 0.012, z + 0.012), 2)  # plug
    for dz in (-0.045, 0.045):
        rod(bm, (x0 + 0.004, y + 0.045, z + dz), (x0 + 0.104, y + 0.045, z + dz), 0.011)
    box(bm, (x0 + 0.02, y + 0.045, z - 0.06), (x0 + 0.09, CRANK_Y - 0.083, z + 0.06))  # bracket to the block


def alternator_pulley(bm):
    y, z = ALT_Y, ALT_Z
    tube_x(bm, XA - 0.011, XA + 0.011, 0.010, ALT_PULLEY_R - 0.003, y, z, segments=40)
    for k in range(6):
        x = XA - 0.0085 + 0.0034 * k
        tube_x(bm, x - 0.0011, x + 0.0011, ALT_PULLEY_R - 0.003, ALT_PULLEY_R, y, z, segments=40)
    tube_x(bm, XA - 0.016, XA + 0.014, 0.0, 0.0085, y, z, mat_index=1, segments=6)


# --- engine: breathing, fuel, cooling ------------------------------------------------

PLENUM_Y, PLENUM_Z = -1.545, 0.675


def intake_manifold(bm):
    """Composite manifold: 0 plastic, 1 throttle body alloy, 2 sensor."""
    cylinder(bm, CYLINDERS[0] - 0.040, CYLINDERS[-1] + 0.045, 0.042, PLENUM_Y, PLENUM_Z, 40)
    tube_x(bm, CYLINDERS[-1] + 0.045, CYLINDERS[-1] + 0.052, 0.0, 0.036, PLENUM_Y, PLENUM_Z, segments=40)
    for x in CYLINDERS:
        tube(bm, [(x, PLENUM_Y + 0.006, PLENUM_Z + 0.030), (x, PLENUM_Y + 0.014, PLENUM_Z + 0.060),
                  (x, -1.500, PLENUM_Z + 0.072), (x, -1.462, PLENUM_Z + 0.050), (x, -1.446, PLENUM_Z + 0.006),
                  (x, CRANK_Y - HEAD_HALF - 0.006, 0.672)], 0.0185, segments=18)
        box(bm, (x - 0.024, CRANK_Y - HEAD_HALF - 0.016, HEAD_Z + 0.012),
            (x + 0.024, CRANK_Y - HEAD_HALF - 0.006, FLOOR_Z - 0.004))  # flange
    tube_x(bm, CYLINDERS[0] - 0.084, CYLINDERS[0] - 0.040, 0.0, 0.030, PLENUM_Y, PLENUM_Z, mat_index=1, segments=36)
    box(bm, (CYLINDERS[0] - 0.078, PLENUM_Y + 0.020, PLENUM_Z - 0.035),
        (CYLINDERS[0] - 0.050, PLENUM_Y + 0.045, PLENUM_Z + 0.010), 1)  # throttle motor
    tube_x(bm, CYLINDERS[0] - 0.068, CYLINDERS[0] - 0.066, 0.0, 0.0285, PLENUM_Y, PLENUM_Z, mat_index=2, segments=36)
    box(bm, (CYLINDERS[1] - 0.012, PLENUM_Y - 0.054, PLENUM_Z - 0.010),
        (CYLINDERS[1] + 0.012, PLENUM_Y - 0.040, PLENUM_Z + 0.014), 2)  # manifold pressure sensor


RAIL_Y, RAIL_Z = -1.468, 0.785


def fuel_rail(bm):
    cylinder(bm, CYLINDERS[0] - 0.035, CYLINDERS[-1] + 0.030, 0.0085, RAIL_Y, RAIL_Z, 20)
    for x in CYLINDERS:
        box(bm, (x - 0.008, RAIL_Y - 0.004, RAIL_Z - 0.016), (x + 0.008, RAIL_Y + 0.020, RAIL_Z - 0.006))  # cups
    tube(bm, [(CYLINDERS[-1] + 0.030, RAIL_Y, RAIL_Z), (CYLINDERS[-1] + 0.06, RAIL_Y, RAIL_Z),
              (CYLINDERS[-1] + 0.09, RAIL_Y - 0.03, RAIL_Z - 0.04)], 0.004, segments=10, mat_index=1)  # feed line


def injector(x):
    top = Vector((x, RAIL_Y + 0.006, RAIL_Z - 0.012))
    tip = Vector((x, -1.452, PLENUM_Z + 0.040))

    def build(bm):
        axis = (tip - top).normalized()
        sleeve(bm, top, axis, 0.0, 0.022, 0, 0.0068, segments=20, mat_index=1)
        sleeve(bm, top, axis, 0.022, 0.034, 0, 0.0055, segments=20)
        sleeve(bm, top, axis, 0.034, (tip - top).length, 0, 0.0040, segments=16)
        box(bm, (x - 0.004, top.y - 0.016, top.z + 0.002), (x + 0.004, top.y - 0.004, top.z + 0.010), 1)

    return build


def exhaust_manifold(bm):
    """Cast manifold, close-coupled catalytic converter and its heat shield: 0 iron, 1 shield, 2 sensor."""
    collector = Vector((CYLINDERS[1] - 0.004, -1.235, 0.615))
    for x in CYLINDERS:
        tube(bm, [(x, CRANK_Y + HEAD_HALF + 0.004, 0.672), (x, -1.265, 0.67), (x * 0.6, -1.245, 0.648),
                  collector + Vector((0, 0, 0.01))], 0.0165, segments=16)
        box(bm, (x - 0.023, CRANK_Y + HEAD_HALF, HEAD_Z + 0.012), (x + 0.023, CRANK_Y + HEAD_HALF + 0.010,
                                                                     FLOOR_Z - 0.004))
    rod(bm, collector + Vector((0, 0, 0.02)), collector - Vector((0, 0, 0.035)), 0.034, segments=28)
    rod(bm, collector - Vector((0, 0, 0.035)), collector - Vector((0, 0, 0.045)), 0.046, segments=32)
    rod(bm, collector - Vector((0, 0, 0.045)), collector - Vector((0, 0, 0.150)), 0.050, segments=32)  # converter
    rod(bm, collector - Vector((0, 0, 0.150)), collector - Vector((0, 0, 0.160)), 0.040, segments=32)
    tube(bm, [collector - Vector((0, 0, 0.158)), (collector.x, -1.20, 0.44), (collector.x, -1.12, 0.415),
              (collector.x, -1.06, 0.40)], 0.024, segments=18)
    rod(bm, (collector.x, -1.075, 0.40), (collector.x, -1.055, 0.40), 0.040, segments=24)  # flange
    panel(bm, lambda u, v: Vector((u, CRANK_Y + HEAD_HALF + 0.040 + 0.010 * math.sin(v * math.pi), 0.715 - v * 0.12)),
          steps(CYLINDERS[0] - 0.035, CYLINDERS[-1] + 0.035, 12), steps(0, 1, 8), offset=0.0, thickness=0.0012,
          mat_index=1)  # heat shield
    rod(bm, collector + Vector((0, 0.03, -0.01)), collector + Vector((0, 0.07, 0.0)), 0.009, segments=12, mat_index=2)


THERMO_Y, THERMO_Z = CRANK_Y - 0.030, 0.676
THERMO_SEAT = X_REAR + 0.026  # the valve closes against a seat here
THERMO_TRAVEL = 0.008  # how far the wax pellet pushes the valve back off its seat, fully open
HEATER_STUB = Vector((X_REAR + 0.016, THERMO_Y, THERMO_Z + 0.046))


def thermostat(bm):
    """Coolant outlet on the flywheel end of the head, with the thermostat's seat and bridge inside, the
    heater outlet on top and the temperature sender: 0 cast, 1 plastic sender, 2 steel."""
    y, z = THERMO_Y, THERMO_Z
    box(bm, (X_REAR, y - 0.026, z - 0.022), (X_REAR + 0.008, y + 0.026, z + 0.022))
    tube_x(bm, X_REAR + 0.008, X_REAR + 0.040, 0.021, 0.024, y, z, segments=32)
    tube_x(bm, X_REAR + 0.040, X_REAR + 0.044, 0.0, 0.024, y, z, segments=32)
    tube(bm, [(X_REAR + 0.042, y, z), (X_REAR + 0.052, y - 0.012, z + 0.008), (X_REAR + 0.064, CRANK_Y - 0.052, 0.688)],
         0.0155, segments=16)
    tube_x(bm, THERMO_SEAT, THERMO_SEAT + 0.003, 0.0125, 0.021, y, z, mat_index=2, segments=32)  # valve seat
    box(bm, (THERMO_SEAT + 0.003, y - 0.002, z - 0.021), (THERMO_SEAT + 0.012, y + 0.002, z + 0.021), 2)  # bridge
    rod(bm, (X_REAR + 0.016, y, z + 0.018), HEATER_STUB, 0.0085, segments=16)  # heater outlet
    rod(bm, (X_REAR + 0.024, y + 0.024, z), (X_REAR + 0.024, y + 0.036, z), 0.006, segments=10, mat_index=1)  # sensor


def thermostat_valve(bm):
    """Wax-pellet thermostat, shut: 0 valve disc and frame, 1 wax pellet, 2 spring. When the coolant
    passes about 88 degrees the wax melts and swells, pushing against the pin fixed in the bridge, so the
    pellet and the disc move back off the seat and coolant can flow out to the radiator."""
    y, z = THERMO_Y, THERMO_Z
    tube_x(bm, THERMO_SEAT - 0.002, THERMO_SEAT, 0.0, 0.016, y, z, segments=32)  # disc
    tube_x(bm, THERMO_SEAT, THERMO_SEAT + 0.009, 0.0, 0.0018, y, z, segments=10)  # pin up to the bridge
    tube_x(bm, X_REAR - 0.010, THERMO_SEAT - 0.002, 0.0, 0.0065, y, z, mat_index=1, segments=20)  # pellet
    tube_x(bm, X_REAR - 0.012, X_REAR - 0.009, 0.0, 0.017, y, z, segments=32)  # spring's lower seat
    turns, x0, x1 = 4, X_REAR - 0.009, THERMO_SEAT - 0.003
    tube(bm, [(x0 + (x1 - x0) * i / 80, y + 0.013 * math.cos(math.tau * turns * i / 80),
               z + 0.013 * math.sin(math.tau * turns * i / 80)) for i in range(81)], 0.0012, segments=6, mat_index=2)


# --- clutch ----------------------------------------------------------------------

def around(radius, angle):
    return CRANK_Y + radius * math.cos(angle), CRANK_Z + radius * math.sin(angle)


def flywheel(bm):
    tube_x(bm, 0.186, 0.198, 0.028, 0.112)
    gear(bm, 0.1875, CRANK_Y, CRANK_Z, 0.030, 0.003, mat_index=1)
    gear(bm, 0.190, CRANK_Y, CRANK_Z, 0.116, 0.010, module=0.0032, mat_index=1)  # starter ring gear
    for i in range(6):
        y, z = around(0.042, math.tau * i / 6)
        rod(bm, (0.196, y, z), (0.202, y, z), 0.0065, segments=6, mat_index=1)
    for i in range(58):  # crank position reluctor teeth (60 minus 2)
        a = math.tau * i / 60
        y, z = around(0.106, a)
        box(bm, (0.183, y - 0.002, z - 0.002), (0.186, y + 0.002, z + 0.002), 1)


def clutch_disc(bm):
    tube_x(bm, 0.201, 0.208, 0.068, 0.100)  # friction lining
    for i in range(6):  # carrier arms
        angle = math.tau * (i + 0.5) / 6
        y0, z0 = around(0.022, angle)
        y1, z1 = around(0.070, angle)
        rod(bm, (0.2045, y0, z0), (0.2045, y1, z1), 0.0045, mat_index=1)
    tube_x(bm, 0.197, 0.214, 0.012, 0.026, mat_index=1)  # splined hub
    tube_x(bm, 0.2025, 0.2065, 0.024, 0.032, mat_index=1)
    for i in range(6):  # torsion damper springs, tangent to the hub
        angle = math.tau * i / 6
        a = Vector((0.2085, *around(0.045, angle - 0.28)))
        b = Vector((0.2085, *around(0.045, angle + 0.28)))
        side = (b - a).normalized().cross(Vector((1, 0, 0)))
        tube(bm, [a.lerp(b, k / 60) + (side * math.cos(k / 60 * math.tau * 5)
                  + Vector((1, 0, 0)) * math.sin(k / 60 * math.tau * 5)) * 0.0068 for k in range(61)],
             0.0019, segments=6, mat_index=2)


def pressure_plate(bm):
    tube_x(bm, 0.211, 0.220, 0.070, 0.103)  # clamping face
    tube_x(bm, 0.220, 0.236, 0.106, 0.114, mat_index=1)  # cover skirt
    tube_x(bm, 0.232, 0.237, 0.084, 0.114, mat_index=1)
    for i in range(18):  # diaphragm spring fingers, bowed towards the bearing
        angle = math.tau * i / 18
        tube(bm, [(x, *around(r, angle)) for x, r in ((0.2345, 0.086), (0.2385, 0.058), (0.2395, 0.030))],
             0.0044, segments=8, mat_index=2)
    for i in range(6):
        y, z = around(0.110, math.tau * (i + 0.5) / 6)
        rod(bm, (0.236, y, z), (0.243, y, z), 0.0065, segments=6, mat_index=2)


def release_bearing(bm):
    tube_x(bm, 0.243, 0.250, 0.022, 0.034)
    tube_x(bm, 0.250, 0.264, 0.018, 0.028, mat_index=1)
    for i in range(12):
        y, z = around(0.028, math.tau * i / 12)
        rod(bm, (0.2415, y, z), (0.2445, y, z), 0.004, segments=10, mat_index=1)


def release_fork(bm):
    for side in (-1, 1):
        tube(bm, [(0.258, CRANK_Y + side * 0.034, CRANK_Z - 0.012), (0.262, CRANK_Y + side * 0.034, CRANK_Z + 0.04),
                  (0.264, CRANK_Y, CRANK_Z + 0.085)], 0.0065, segments=10)
    tube(bm, [(0.264, CRANK_Y, CRANK_Z + 0.085), (0.262, CRANK_Y, CRANK_Z + 0.16)], 0.0095, segments=10)
    rod(bm, (0.262, CRANK_Y - 0.012, CRANK_Z + 0.09), (0.262, CRANK_Y + 0.012, CRANK_Z + 0.09), 0.012, mat_index=1)


# --- transmission ----------------------------------------------------------------
# Five-speed manual transaxle. The input shaft is in line with the crank; the output
# shaft sits behind it and drives the differential's ring gear through a pinion.

OUTPUT = (-1.255, CRANK_Z)  # (y, z) of the output shaft
DIFF = (OUTPUT[0] + 0.116 * math.cos(math.radians(-25)), OUTPUT[1] + 0.116 * math.sin(math.radians(-25)))
STARTER = (CRANK_Y + 0.128 * math.cos(math.radians(30)), CRANK_Z + 0.128 * math.sin(math.radians(30)))
# Final drive 4.06 (was 3.46, 2026-12-16): with these gear ratios and 0.31 m tyres 3.46 let first run to 63 km/h and
# second to 111, about a third taller than a small hatchback's (first near 50 to 55, second 90 to 95), so third was
# hardly needed. Same 116 mm between the shafts, so the pair still meshes.
PINION_R, RING_R = 0.022925, 0.093075
CENTRES = OUTPUT[0] - CRANK_Y
GEAR_SUM = CENTRES - 0.0045  # pitch radii of each pair add up to this
RATIOS = (3.42, 1.95, 1.28, 0.95, 0.76)
GEAR_X = (0.305, 0.339, 0.358, 0.392, 0.411)
BELL_X0, CASE_X0, CASE_X1 = X_REAR + 0.001, 0.268, 0.440
REVERSE_X, PINION_X = 0.2935, 0.279
REV_IDLER_R, REV_IN_R, REV_OUT_R = 0.020, 0.018, 0.056  # reverse 3.11
_d_in, _d_out = REV_IN_R + REV_IDLER_R + 0.0025, REV_OUT_R + REV_IDLER_R + 0.0025
_along = (_d_in**2 - _d_out**2 + CENTRES**2) / (2 * CENTRES)
REV_IDLER = (CRANK_Y + _along, CRANK_Z - math.sqrt(_d_in**2 - _along**2))


def input_radius(ratio):
    return GEAR_SUM / (1 + ratio)


def hull(circles, grow=0.0):
    """Convex outline around circles given as (y, z, radius)."""
    points = sorted(
        (y + (r + grow) * math.cos(a), z + (r + grow) * math.sin(a))
        for y, z, r in circles for a in steps(0, math.tau, 36)[:-1]
    )

    def chain(ordered):
        out = []
        for p in ordered:
            while len(out) > 1 and ((out[-1][0] - out[-2][0]) * (p[1] - out[-2][1])
                                    - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0])) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return chain(points) + chain(points[::-1])


def casing_ring(circles, wall, centre=None):
    """Matching outer and inner outline points, paired by angle about a shared centre."""
    outlines = hull(circles), hull(circles, grow=-wall)
    cy, cz = centre or (sum(p[0] for p in outlines[0]) / len(outlines[0]),
                        sum(p[1] for p in outlines[0]) / len(outlines[0]))

    def radial(outline, angle):
        dy, dz = math.cos(angle), math.sin(angle)
        best = 0.0
        for (ay, az), (by, bz) in zip(outline, outline[1:] + outline[:1]):
            ey, ez = by - ay, bz - az
            det = ey * dz - ez * dy
            if abs(det) < 1e-12:
                continue
            u = (dy * (az - cz) - dz * (ay - cy)) / det
            t = (ey * (az - cz) - ez * (ay - cy)) / det
            if -1e-6 <= u <= 1 + 1e-6 and t > best:
                best = t
        return cy + dy * best, cz + dz * best

    angles = steps(0, math.tau, 96)[:-1]
    return [[radial(outline, a) for a in angles] for outline in outlines]


def housing(bm, circles, x0, x1, wall=0.007, bosses=True):
    """A hollow casing wall following the outline around the shafts."""
    outer, inner = casing_ring(circles, wall)
    rings = [[bm.verts.new((x, y, z)) for y, z in outline]
             for x, outline in ((x0, outer), (x1, outer), (x1, inner), (x0, inner))]
    n = len(outer)
    for i in range(4):
        a, b = rings[i], rings[(i + 1) % 4]
        for j in range(n):
            bm.faces.new((a[j], b[j], b[(j + 1) % n], a[(j + 1) % n]))
    if bosses:
        for k in range(0, n, 12):  # flange bolt bosses
            y, z = outer[k]
            rod(bm, (x0, y, z), (x0 + 0.018, y, z), 0.008, segments=8, mat_index=1)


def tapered_housing(bm, near, far, x0, x1, wall=0.007):
    """A hollow wall that changes outline from near (at x0) to far (at x1)."""
    centre = (CRANK_Y + 0.05, CRANK_Z - 0.01)
    a_out, a_in = casing_ring(near, wall, centre)
    b_out, b_in = casing_ring(far, wall, centre)
    rings = [[bm.verts.new((x, y, z)) for y, z in outline]
             for x, outline in ((x0, a_out), (x1, b_out), (x1, b_in), (x0, a_in))]
    n = len(a_out)
    for i in range(4):
        a, b = rings[i], rings[(i + 1) % 4]
        for j in range(n):
            bm.faces.new((a[j], b[j], b[(j + 1) % n], a[(j + 1) % n]))
    for k in range(0, n, 8):  # flange bolted to the engine
        y, z = a_out[k]
        rod(bm, (x0, y, z), (x0 + 0.014, y, z), 0.0075, segments=8, mat_index=1)


BELL = [(CRANK_Y, CRANK_Z, 0.132), (*OUTPUT, 0.070), (*DIFF, 0.098), (*STARTER, 0.044)]
CASE = [(CRANK_Y, CRANK_Z, 0.082), (*OUTPUT, 0.086)]
DIFF_CASE = [(*OUTPUT, 0.060), (*DIFF, 0.098)]


def bell_housing(bm):
    tapered_housing(bm, BELL, BELL[:3], BELL_X0, CASE_X0)
    tube_x(bm, BELL_X0 - 0.004, BELL_X0 + 0.004, 0.030, 0.044, *DIFF, mat_index=1)  # right drive shaft seal
    for k in range(3):  # stiffening ribs
        a = math.radians(70 + 40 * k)
        y, z = CRANK_Y + 0.135 * math.cos(a), CRANK_Z + 0.135 * math.sin(a)
        rod(bm, (BELL_X0 + 0.02, y, z), (CASE_X0 - 0.005, y + 0.02 * math.cos(a), z), 0.004, segments=6)


def gear_case(bm):
    housing(bm, CASE, CASE_X0, CASE_X1)
    housing(bm, DIFF_CASE, CASE_X0, CASE_X0 + 0.026, bosses=False)
    prism(bm, hull(DIFF_CASE), CASE_X0 + 0.026, CASE_X0 + 0.031)
    prism(bm, hull(CASE), CASE_X1, CASE_X1 + 0.008)  # end cover
    tube_x(bm, CASE_X0 + 0.031, CASE_X1 + 0.004, 0.0, 0.030, *DIFF, segments=36)  # left output tube
    tube_x(bm, CASE_X1 + 0.004, CASE_X1 + 0.012, 0.022, 0.040, *DIFF, mat_index=1)  # seal
    for y, z in ((CRANK_Y, CRANK_Z), OUTPUT):  # bearing bosses
        tube_x(bm, CASE_X1 + 0.008, CASE_X1 + 0.016, 0.0, 0.032, y, z, segments=36)
    for k in range(5):  # ribs on the end cover
        z = CRANK_Z - 0.06 + 0.03 * k
        box(bm, (CASE_X1 + 0.008, CRANK_Y - 0.06, z - 0.002), (CASE_X1 + 0.013, OUTPUT[0] + 0.06, z + 0.002))
    upright(bm, CASE_X1 - 0.04, OUTPUT[0] + 0.02, OUTPUT[1] - 0.10, OUTPUT[1] - 0.085, 0.009, mat_index=1, segments=6)
    upright(bm, CASE_X1 - 0.07, OUTPUT[0] + 0.04, OUTPUT[1] + 0.03, OUTPUT[1] + 0.095, 0.010, mat_index=1, segments=6)


# Gear layout. Every pair is always in mesh; a gear is either fixed to its shaft or turns
# freely on it until a synchroniser sleeve slides across and locks it. 1st and 2nd are free on
# the output shaft (the 1-2 sleeve sits between them); 3rd, 4th and 5th are free on the input
# shaft. Reverse uses an idler gear that slides into mesh between the two shafts.
FREE_ON_INPUT = (3, 4, 5)
SLEEVE_TRAVEL = 0.006
# (gear plane, shaft centre, engaged gears and which way the sleeve slides for each)
SLEEVES = {"12": (0.322, OUTPUT, (1, 2), (-SLEEVE_TRAVEL, SLEEVE_TRAVEL)),
           "34": (0.375, (CRANK_Y, CRANK_Z), (3, 4), (-SLEEVE_TRAVEL, SLEEVE_TRAVEL)),
           "5": (0.427, (CRANK_Y, CRANK_Z), (5,), (-SLEEVE_TRAVEL,))}
REV_SLIDE = 0.012  # the reverse idler waits this far out of mesh


def slides(gears, offsets):
    """Custom properties for a part that slides along X when one of `gears` is selected (-1 is reverse)."""
    return {"slideAxis": X_AXIS, "slideGears": list(gears), "slideOffsets": [round(o, 5) for o in offsets]}


def input_shaft_core(bm):
    """Input shaft with its splines and bearings: 0 shaft, 1 splines, 2 bearings."""
    cylinder(bm, 0.197, CASE_X1 + 0.008, 0.0095, CRANK_Y, CRANK_Z, 24)
    for x in steps(0.199, 0.214, 8):  # clutch splines
        box(bm, (x - 0.0006, CRANK_Y - 0.0102, CRANK_Z - 0.0102), (x + 0.0006, CRANK_Y + 0.0102, CRANK_Z + 0.0102), 1)
    for x in (0.270, CASE_X1 + 0.002):
        tube_x(bm, x - 0.006, x + 0.006, 0.0095, 0.024, mat_index=2, segments=32)


def output_shaft_core(bm):
    """Output shaft, final drive pinion and bearings: 0 shaft, 1 pinion, 2 bearings."""
    cylinder(bm, 0.258, CASE_X1 + 0.008, 0.011, *OUTPUT, 24)
    gear(bm, PINION_X, *OUTPUT, PINION_R, 0.014, module=0.0026, mat_index=1)
    for x in (0.2655, CASE_X1 + 0.002):
        tube_x(bm, x - 0.006, x + 0.006, 0.011, 0.026, *OUTPUT, mat_index=2, segments=32)


def speed_gear(x, centre, radius, dog_side=0):
    """One gear. A free gear carries a ring of dog teeth on the side its sleeve comes from."""
    def build(bm):
        gear(bm, x, *centre, radius, 0.012)
        tube_x(bm, x - 0.006, x + 0.006, 0.012, 0.02, *centre, mat_index=1, segments=32)  # needle bearing or splines
        if dog_side:
            x0 = x + dog_side * 0.006
            x1 = x0 + dog_side * 0.0025
            tube_x(bm, min(x0, x1), max(x0, x1), 0.022, 0.0305, *centre, mat_index=1, segments=40)
            for k in range(16):
                a = math.tau * k / 16
                y, z = centre[0] + 0.0305 * math.cos(a), centre[1] + 0.0305 * math.sin(a)
                cylinder(bm, min(x0, x1), max(x0, x1), 0.0016, y, z, 6, mat_index=1)

    return build


def synchro_hub(x, centre):
    """Hub splined to its shaft, with a bronze baulk ring each side: 0 hub, 1 baulk rings."""
    def build(bm):
        tube_x(bm, x - 0.006, x + 0.006, 0.012, 0.024, *centre, segments=36)
        for s in (-1, 1):
            tube_x(bm, x + s * 0.0075 - 0.001, x + s * 0.0075 + 0.001, 0.021, 0.027, *centre, mat_index=1, segments=36)

    return build


def synchro_sleeve(x, centre):
    """The sliding sleeve, with the groove its fork sits in."""
    def build(bm):
        tube_x(bm, x - 0.0065, x - 0.0025, 0.024, 0.033, *centre, segments=48)
        tube_x(bm, x + 0.0025, x + 0.0065, 0.024, 0.033, *centre, segments=48)
        tube_x(bm, x - 0.0025, x + 0.0025, 0.024, 0.029, *centre, segments=48)

    return build


def reverse_idler_gear(bm):
    """The idler, built out of mesh: selecting reverse slides it across."""
    gear(bm, REVERSE_X - REV_SLIDE, *REV_IDLER, REV_IDLER_R, 0.010)
    tube_x(bm, REVERSE_X - REV_SLIDE - 0.005, REVERSE_X - REV_SLIDE + 0.005, 0.0, 0.01, *REV_IDLER, mat_index=1, segments=20)


def reverse_idler_shaft(bm):
    cylinder(bm, 0.268, 0.298, 0.007, *REV_IDLER, 16)


def differential(bm):
    """Ring gear, carrier with its spider and side gears: 0 gears, 1 carrier."""
    y, z = DIFF
    gear(bm, PINION_X, y, z, RING_R, 0.013, module=0.0026)
    tube_x(bm, PINION_X - 0.0065, PINION_X + 0.0065, 0.030, RING_R - 0.006, y, z, mat_index=1, segments=64)
    tube_x(bm, 0.205, PINION_X - 0.0065, 0.0, 0.046, y, z, mat_index=1, segments=48)  # carrier
    for x in (0.195, 0.290):
        tube_x(bm, x - 0.008, x + 0.008, 0.018, 0.032, y, z, mat_index=1, segments=36)  # side bearings
    for s in (-1, 1):  # spider gears seen through the carrier windows
        rod(bm, (0.240, y, z + s * 0.022), (0.240, y, z + s * 0.050), 0.013, segments=14)
    rod(bm, (0.240, y, z - 0.052), (0.240, y, z + 0.052), 0.005, segments=10, mat_index=1)  # cross pin
    for x in (0.222, 0.258):
        gear(bm, x, y, z, 0.018, 0.008)  # side gears


RAIL = ((CRANK_Y + OUTPUT[0]) / 2, CRANK_Z + 0.062)


def shift_rail(bm):
    cylinder(bm, CASE_X0 + 0.01, CASE_X1 - 0.004, 0.006, *RAIL, 16)


def selector_fork(x, centre):
    """A fork riding in its sleeve's groove, clamped to a block on the shift rail."""
    def build(bm):
        cy, cz = centre
        arc = [(x, cy + 0.0345 * math.cos(a), cz + 0.0345 * math.sin(a)) for a in steps(math.radians(15), math.radians(165), 14)]
        tube(bm, arc, 0.0026, segments=8)
        top = arc[len(arc) // 2]
        tube(bm, [top, (x, (top[1] + RAIL[0]) / 2, RAIL[1] - 0.006), (x, *RAIL)], 0.0038, segments=8)
        cylinder(bm, x - 0.007, x + 0.007, 0.0095, *RAIL, 12)

    return build


def shift_tower(bm):
    """Selector housing on top of the case, with the shift and select levers: 0 cast, 1 levers."""
    box(bm, (0.360, -1.315, 0.505), (0.420, -1.268, 0.560))
    rod(bm, (0.39, -1.29, 0.56), (0.39, -1.29, 0.598), 0.010, segments=16, mat_index=1)
    tube(bm, [(0.39, -1.29, 0.590), (0.385, -1.25, 0.592), (0.372, -1.205, 0.594)], 0.0045, segments=8, mat_index=1)
    tube(bm, [(0.418, -1.29, 0.535), (0.418, -1.25, 0.565), (0.40, -1.21, 0.576)], 0.0045, segments=8, mat_index=1)
    box(bm, (0.336, -1.198, 0.560), (0.410, -1.186, 0.600))  # cable abutment bracket


def shift_cables(bm):
    """Two cables, shift and select, from the gearbox to the foot of the gear lever."""
    for dx, dz, start in ((0.0, 0.0, (0.372, -1.205, 0.594)), (-0.015, -0.012, (0.40, -1.21, 0.576))):
        tube(bm, [start, (0.355 + dx, -1.17, 0.598 + dz), (0.30 + dx, -1.06, 0.60 + dz), (0.23 + dx, -0.96, 0.565 + dz),
                  (0.17 + dx, -0.90, 0.48 + dz), (0.10 + dx, -0.80, 0.36 + dz), (0.05 + dx, -0.70, 0.31 + dz),
                  (0.02 + dx, -0.55, 0.30 + dz), (0.0 + dx, -0.44, 0.305 + dz)], 0.0055, segments=10)
    rod(bm, (0.205, -0.935, 0.535), (0.205, -0.920, 0.535), 0.020, segments=16, mat_index=1)  # firewall grommet
    box(bm, (-0.05, -0.47, 0.255), (0.06, -0.37, 0.30), 1)  # lever base under the console


DRIVE_SHAFTS = {"L": ((CASE_X1 + 0.012, *DIFF), (0.652, -AXLE_Y, WHEEL_Z)),
                "R": ((BELL_X0 - 0.004, *DIFF), (-0.652, -AXLE_Y, WHEEL_Z))}


def drive_shaft(side):
    """A shaft with constant-velocity joints from the differential to one front hub."""
    def build(bm):
        start, end = DRIVE_SHAFTS[side]
        a, b = Vector(start), Vector(end)
        direction = (b - a).normalized()
        rod(bm, a, b, 0.0125)
        for joint, towards in ((a, direction), (b, -direction)):
            rod(bm, joint - towards * 0.008, joint + towards * 0.028, 0.033, mat_index=1)  # joint housing
            for i in range(4):  # rubber boot pleats
                at = joint + towards * (0.034 + 0.012 * i)
                rod(bm, at - towards * 0.005, at + towards * 0.005, 0.030 - 0.0045 * i, mat_index=2)

    return build


def coolant_hoses(bm):
    tube(bm, [(0.33, -1.725, 0.675), (0.33, -1.68, 0.69), (0.30, -1.56, 0.705), (0.24, -1.44, 0.70),
              (X_REAR + 0.064, CRANK_Y - 0.052, 0.688)], 0.0165, segments=14)
    # The lower hose climbs over the A/C compressor and crosses inside the belt's loop.
    tube(bm, LOWER_HOSE, 0.0165, segments=14)
    rod(bm, Vector(LOWER_HOSE[1]), Vector(LOWER_HOSE[1]) + Vector((-0.006, 0.024, 0.018)), 0.0115,
        segments=12)  # tee where the heater return joins
    for p, axis in (((0.33, -1.712, 0.675), (0, 1, 0)), ((-0.33, -1.712, 0.345), (0, 1, 0))):
        sleeve(bm, p, axis, -0.004, 0.004, 0.0165, 0.0195, segments=20, mat_index=1)  # clamps


def exhaust_system(bm):
    """Front pipe, centre resonator, rear silencer and tailpipe under the floor: 0 aluminised steel, 1 steel, 2 rubber, 3 heat
    shields. The silencer lies across the car under the spare wheel well, high enough to be hidden by the bumper."""
    tube(bm, [(0.0, -1.06, 0.40), (0.0, -1.00, 0.36), (0.0, -0.93, 0.25), (0.01, -0.80, 0.19), (0.02, 0.20, 0.19)],
         0.024, segments=16)
    for a, b, r in ((0.20, 0.225, 0.036), (0.225, 0.595, 0.048), (0.595, 0.62, 0.036)):  # resonator
        rod(bm, (0.02, a, 0.19), (0.02, b, 0.19), r, segments=20)
    tube(bm, [(0.02, 0.62, 0.19), (0.02, 0.80, 0.19), (0.01, 1.00, 0.195), (0.0, 1.20, 0.22), (-0.02, 1.36, 0.268), (-0.04, 1.43, 0.282),
              (-0.06, 1.52, 0.285)], 0.024, segments=16)

    def can(scale, x):
        """The silencer's oval section, across the car."""
        return [bm.verts.new((x, 1.620 + scale * 0.138 * math.copysign(abs(math.cos(a)) ** 0.75, math.cos(a)),
                              0.286 + scale * 0.051 * math.copysign(abs(math.sin(a)) ** 0.75, math.sin(a))))
                for a in (math.tau * k / 28 for k in range(28))]

    hoops = [can(*at) for at in ((0.90, -0.316), (0.97, -0.318), (1.03, -0.322), (1.03, -0.328), (1.0, -0.326), (1.0, -0.12), (1.02, -0.112),
                                 (1.0, -0.104), (1.0, 0.104), (1.02, 0.112), (1.0, 0.12), (1.0, 0.326), (1.03, 0.328), (1.03, 0.322),
                                 (0.97, 0.318), (0.90, 0.316))]  # rolled seams at its ends, and two pressed rings
    bm.faces.new(hoops[0])
    bm.faces.new(list(reversed(hoops[-1])))
    for a, b in zip(hoops, hoops[1:]):
        for k in range(28):
            bm.faces.new((a[k], b[k], b[(k + 1) % 28], a[(k + 1) % 28]))
    tip = [(-0.30, 1.66, 0.288), (-0.40, 1.70, 0.288), (-0.445, 1.76, 0.284), (-0.45, 1.82, 0.270), (-0.45, 1.862, 0.240)]
    tube(bm, tip, 0.022, segments=16)
    end = (Vector(tip[-1]) - Vector(tip[-2])).normalized()
    sleeve(bm, Vector(tip[-1]) - end * 0.020, end, 0.0, 0.030, 0.0235, 0.026, segments=20, mat_index=1)  # its turned-down tip
    for y, z in ((-0.40, 0.214), (0.70, 0.214)):  # rubber hangers
        rod(bm, (0.02, y, z), (0.02, y, z + 0.018), 0.006, segments=8, mat_index=2)
    for x in (-0.22, 0.22):
        rod(bm, (x, 1.62, 0.336), (x, 1.62, 0.352), 0.008, segments=8, mat_index=2)

    def tunnel(y, a):
        r = 0.080 + (0.003 if int(round((y + 0.76) / 0.05)) % 2 else 0.0)  # ribbed across, to be stiff
        return Vector((0.015 + r * math.cos(a), y, 0.205 + r * 1.35 * math.sin(a)))

    ribbon(bm, tunnel, steps(-0.76, 0.54, 26), steps(0, math.pi, 8), mat_index=3)
    ribbon(bm, lambda x, y: Vector((x, y, 0.350 - 0.10 * _above_well(y))), steps(-0.33, 0.33, 2), [1.450, 1.475, 1.50, 1.76, 1.785], mat_index=3)


def _above_well(y):
    """How far the silencer's heat shield turns down at its front and back edges, as a share."""
    return max(abs(y - 1.62) - 0.14, 0.0) * 2


# --- assembly ------------------------------------------------------------------------

def assembly(name, parts):
    node = empty(name)
    for part_name, builder, materials, bevel in parts:
        make(part_name, builder, materials, node, bevel=bevel)
    return node


def child_group(name, parent):
    node = empty(name)
    node.parent = parent
    return node


def build_engine(bay):
    engine = empty("Engine_Assembly")
    engine.parent = bay
    engine["rig"] = "crank angle in degrees about +X; see docs/ENGINE_RIG.md"
    engine["firingOrder"] = "1-3-2"
    engine["crankAxis"] = gl(CRANK_AXIS)
    for name, builder, materials, bevel in [
        ("Eng_HeadGasket", head_gasket, [GASKET, STEEL, DARK_STEEL], 0),
        ("Eng_CylinderHead", lambda bm: (cylinder_head(bm), cam_bearing_caps(bm)), [CAST, DARK_STEEL, STEEL], 0),
        ("Eng_OilPan", oil_pan, [STEEL, DARK_STEEL], 0),
        ("Eng_OilPump", oil_pump, [CAST, STEEL, DARK_STEEL], 0.001),
        ("Eng_OilFilter", oil_filter, [FILTER, STEEL], 0),
        ("Eng_Dipstick", dipstick, [STEEL, YELLOW], 0),
        ("Eng_MainCaps", main_caps, [CAST_IRON, ALLOY, STEEL], 0),
        ("Eng_TimingCover", timing_cover, [CAST, STEEL], 0),
        ("Eng_Intake", intake_manifold, [PLASTIC, CAST, DARK_STEEL], 0.002),
        ("Eng_Exhaust", exhaust_manifold, [RUST, SHIELD, PLASTIC], 0.0015),
        ("Eng_Thermostat", thermostat, [CAST, PLASTIC, STEEL], 0.0),
        ("Eng_Starter", starter, [DARK_STEEL, STEEL, PLASTIC], 0.001),
    ]:
        make(name, builder, materials, engine, bevel=bevel)

    cover = make("Eng_CamCover", cam_cover, [PLASTIC], engine, bevel=0.004)
    for i, x in enumerate(CYLINDERS):
        subtract(cover, lambda bm: upright(bm, x, CRANK_Y, CAM_Z, COVER_TOP + 0.02, 0.0155, segments=32), f"CoilWell{i}")
    cover.data.materials[0] = PLASTIC
    if len(cover.data.materials) < 2:
        cover.data.materials.append(DARK_STEEL)
    extend(cover, cam_cover_details)
    engine_block().parent = engine

    make("Eng_Crankshaft", crankshaft, [FORGED, ALLOY, DARK_STEEL], engine, pivot=CRANK_AXIS, props=rotates(1.0),
         bevel=0.001)
    pistons, rods = child_group("Eng_Pistons", engine), child_group("Eng_ConRods", engine)
    for i, (x, phase) in enumerate(zip(CYLINDERS, PHASES), start=1):
        wrist = (x, CRANK_Y, CRANK_Z + wrist_height(phase))
        motion = {"phaseDeg": phase, "throw": THROW, "rod": ROD}
        make(f"Eng_Piston{i}", piston, [ALLOY, DARK_STEEL, CAST_IRON], pistons, location=wrist,
             props={"motion": "piston", **motion})
        make(f"Eng_ConRod{i}", connecting_rod, [FORGED, STEEL, BRONZE], rods, location=wrist,
             rotation=(rod_angle(phase), 0, 0), props={"motion": "conrod", **motion})

    cams = child_group("Eng_Camshafts", engine)
    for side, label in ((-1, "Intake"), (1, "Exhaust")):
        make(f"Eng_Cam{label}", camshaft(side), [STEEL, ALLOY, DARK_STEEL, CAST], cams,
             pivot=(0.0, CAM_Y[0 if side < 0 else 1], CAM_Z), props=rotates(0.5))

    valves = child_group("Eng_Valves", engine)
    for i, x in enumerate(CYLINDERS, start=1):
        for side, kind in ((-1, "I"), (1, "E")):
            up = valve_up(side)
            peak = valve_peak(i - 1, side)
            lift0 = valve_lift(0.0, peak)
            timing = {"axis": gl(-up), "lift": CAM_LIFT, "peakDeg": peak, "halfDurationDeg": CAM_HALF}
            for n, dx in enumerate((-VALVE_X, VALVE_X), start=1):
                seat = Vector((x + dx, CRANK_Y + side * SEAT_OFFSET, SEAT_Z))
                make(f"Eng_Valve{i}{kind}{n}", valve(side), [STEEL, DARK_STEEL, ALLOY, RUST], valves,
                     location=seat - up * lift0, rotation=(-side * TILT, 0, 0),
                     props={"motion": "valve", **timing})
                spring = make(f"Eng_ValveSpring{i}{kind}{n}", valve_spring, [SPRING, STEEL], valves,
                              location=seat + up * SPRING_BOTTOM, rotation=(-side * TILT, 0, 0),
                              props={"motion": "spring", "length": SPRING_LEN, **timing})
                spring.scale.z = (SPRING_LEN - lift0) / SPRING_LEN

    plugs, coils = child_group("Eng_SparkPlugs", engine), child_group("Eng_SparkCoils", engine)
    for i, x in enumerate(CYLINDERS, start=1):
        make(f"Eng_SparkPlug{i}", spark_plug(x), [CERAMIC, STEEL], plugs, bevel=0.0004)
        make(f"Eng_Coil{i}", ignition_coil(x), [PLASTIC, RUBBER, DARK_STEEL], coils, bevel=0.0015)

    chain = child_group("Eng_TimingChain", engine)
    make("Eng_Chain", timing_chain, [DARK_STEEL, STEEL], chain)
    make("Eng_ChainGuide", chain_guide, [GUIDE, PLASTIC, STEEL], chain)
    make("Eng_ChainTensioner", chain_tensioner, [GUIDE, PLASTIC, STEEL], chain)
    make("Eng_CrankPulley", crank_pulley, [DARK_STEEL, RUBBER, STEEL], engine, pivot=CRANK_AXIS, props=rotates(1.0))

    belt = child_group("Eng_AccessoryBelt", engine)
    make("Eng_Belt", accessory_belt, [RUBBER], belt)
    make("Eng_BeltTensioner", belt_tensioner, [CAST, STEEL], belt, bevel=0.0015)
    make("Eng_IdlerPulley", idler_pulley, [STEEL, DARK_STEEL], belt, pivot=(XA, IDLER_Y, IDLER_Z),
         props=rotates(CRANK_PULLEY_R / IDLER_R))

    pump = child_group("Eng_WaterPump", engine)
    make("Eng_WaterPumpBody", water_pump_body, [CAST, STEEL], pump, bevel=0.0015)
    make("Eng_WaterPumpPulley", water_pump_pulley, [DARK_STEEL, STEEL], pump, pivot=(XA, WP_Y, WP_Z),
         props=rotates(CRANK_PULLEY_R / WP_PULLEY_R))
    make("Eng_WaterPumpImpeller", water_pump_impeller, [BRONZE], pump, pivot=(XA, WP_Y, WP_Z),
         props=rotates(CRANK_PULLEY_R / WP_PULLEY_R))
    make("Eng_ThermostatValve", thermostat_valve, [STEEL, BRONZE, SPRING], engine,
         props={"coolMotion": "thermostat", "axis": gl(Vector((-1, 0, 0))), "travel": THERMO_TRAVEL})

    fuel = child_group("Eng_FuelRail", engine)
    make("Eng_Rail", fuel_rail, [STEEL, DARK_STEEL], fuel, bevel=0.001)
    for i, x in enumerate(CYLINDERS, start=1):
        make(f"Eng_Injector{i}", injector(x), [BLUE, PLASTIC], fuel)
    return engine


def build_powertrain(bay):
    build_engine(bay)
    make("Eng_Mounts", engine_mounts, [FRAME, RUBBER], bay, bevel=0.003)
    alternator = child_group("Bay_Alternator", bay)
    make("Bay_AlternatorBody", alternator_body, [CAST, DARK_STEEL, PLASTIC], alternator)
    make("Bay_AlternatorPulley", alternator_pulley, [DARK_STEEL, STEEL], alternator, pivot=(XA, ALT_Y, ALT_Z),
         props=rotates(CRANK_PULLEY_R / ALT_PULLEY_R))

    clutch = empty("Clutch_Assembly")
    clutch.parent = bay
    for name, builder, materials, spins in [
        ("Clutch_Flywheel", flywheel, [CAST, STEEL], True),
        ("Clutch_Disc", clutch_disc, [FRICTION, STEEL, YELLOW], True),
        ("Clutch_PressurePlate", pressure_plate, [STEEL, CAST, ALLOY], True),
        ("Clutch_ReleaseBearing", release_bearing, [STEEL, DARK_STEEL], False),
        ("Clutch_ReleaseFork", release_fork, [CAST, DARK_STEEL], False),
    ]:
        make(name, builder, materials, clutch, bevel=0, pivot=CRANK_AXIS if spins else None,
             props=(rotates(1.0, "input" if name == "Clutch_Disc" else "crank") if spins else None))

    transmission = empty("Trans_Assembly")
    transmission.parent = bay
    transmission["gearRatios"] = list(RATIOS)
    transmission["finalDrive"] = round(RING_R / PINION_R, 3)
    transmission["reverseRatio"] = round(REV_OUT_R / REV_IN_R, 3)
    final = RING_R / PINION_R
    make("Trans_BellHousing", bell_housing, [CAST, STEEL], transmission)
    make("Trans_GearCase", gear_case, [CAST, STEEL], transmission)
    # The input shaft turns with the clutch disc; the output shaft is always geared to the wheels
    # and turns the other way to the ring gear.
    on_input, on_output = rotates(1.0, "input"), rotates(-final, "wheel")
    inputs = child_group("Trans_InputShaft", transmission)
    outputs = child_group("Trans_OutputShaft", transmission)
    make("Trans_InputShaftCore", input_shaft_core, [STEEL, ALLOY, DARK_STEEL], inputs, pivot=CRANK_AXIS, props=on_input)
    make("Trans_OutputShaftCore", output_shaft_core, [STEEL, ALLOY, DARK_STEEL], outputs, pivot=(0.0, *OUTPUT),
         props=on_output)
    sleeve_side = {g: (-1 if offset > 0 else 1) for x, c, gears, offsets in SLEEVES.values() for g, offset in zip(gears, offsets)}
    for n, (x, ratio) in enumerate(zip(GEAR_X, RATIOS), start=1):
        r_in = input_radius(ratio)
        free_in = n in FREE_ON_INPUT
        # A free gear is turned by its partner on the other shaft, so it follows that shaft.
        spin_in = rotates(final * ratio, "wheel") if free_in else on_input
        spin_out = on_output if free_in else rotates(-1.0 / ratio, "input")
        make(f"Trans_Gear{n}In", speed_gear(x, (CRANK_Y, CRANK_Z), r_in, sleeve_side[n] if free_in else 0),
             [ALLOY, STEEL], inputs, pivot=CRANK_AXIS, props={**spin_in, "gear": n})
        make(f"Trans_Gear{n}Out", speed_gear(x, OUTPUT, GEAR_SUM - r_in, 0 if free_in else sleeve_side[n]),
             [ALLOY, STEEL], outputs, pivot=(0.0, *OUTPUT), props={**spin_out, "gear": n})
    make("Trans_GearRIn", speed_gear(REVERSE_X, (CRANK_Y, CRANK_Z), REV_IN_R), [ALLOY, STEEL], inputs,
         pivot=CRANK_AXIS, props={**on_input, "gear": -1})
    make("Trans_GearROut", speed_gear(REVERSE_X, OUTPUT, REV_OUT_R), [ALLOY, STEEL], outputs, pivot=(0.0, *OUTPUT),
         props={**on_output, "gear": -1})

    synchros = child_group("Trans_Synchros", transmission)
    forks = child_group("Trans_SelectorForks", transmission)
    make("Trans_ShiftRail", shift_rail, [STEEL], forks)
    for label, (x, centre, gears, offsets) in SLEEVES.items():
        spin = on_output if centre == OUTPUT else on_input
        make(f"Trans_Hub{label}", synchro_hub(x, centre), [STEEL, BRONZE], synchros, pivot=(0.0, *centre), props=spin)
        make(f"Trans_Sleeve{label}", synchro_sleeve(x, centre), [ALLOY], synchros, pivot=(0.0, *centre),
             props={**spin, **slides(gears, offsets)})
        make(f"Trans_Fork{label}", selector_fork(x, centre), [BRONZE], forks, props=slides(gears, offsets))
    idler = child_group("Trans_ReverseIdler", transmission)
    make("Trans_ReverseShaft", reverse_idler_shaft, [STEEL], idler)
    make("Trans_ReverseGear", reverse_idler_gear, [ALLOY, STEEL], idler, pivot=(REVERSE_X - REV_SLIDE, *REV_IDLER),
         props={**rotates(-REV_IN_R / REV_IDLER_R, "input"), **slides((-1,), (REV_SLIDE,)), "gear": -1})
    make("Trans_Differential", differential, [ALLOY, CAST], transmission, pivot=(0.0, *DIFF),
         props=rotates(1.0, "wheel"))
    make("Trans_ShiftTower", shift_tower, [CAST, STEEL], transmission, bevel=0.002)
    shafts = child_group("Trans_DriveShafts", bay)
    for side, (start, end) in DRIVE_SHAFTS.items():
        axis = Vector(end) - Vector(start)
        if axis.x < 0:  # both turn forwards about an axis pointing to the car's left
            axis = -axis
        make(f"Trans_DriveShaft{side}", drive_shaft(side), [STEEL, DARK_STEEL, RUBBER], shafts, pivot=start,
             props={**rotates(1.0, "wheel", gl(axis.normalized())), "steerMotion": "hub", "side": side,
                    "hub": gl(Vector(end))})
    make("Trans_ShiftCables", shift_cables, [PLASTIC, RUBBER], bay)


def build_engine_bay():
    group = empty("EngineBay_Assembly")
    parts = [
        ("Hood", hood, [PAINT, PLASTIC], 0),
        ("Bay_Radiator", radiator, [PLASTIC, CAST], 0.002),
        ("Bay_OilFiller", oil_filler, [YELLOW], 0.002),
        ("Bay_Battery", battery, [PLASTIC, DARK_STEEL, RED, STEEL], 0.004),
        ("Bay_FuseBox", fuse_box, [PLASTIC, CAST], 0.005),
        ("Bay_AirFilter", air_filter, [PLASTIC, RUBBER], 0.006),
        ("Bay_CoolantReservoir", coolant_reservoir, [RESERVOIR, PLASTIC], 0.015),
        ("Bay_BrakeFluid", brake_fluid, [RESERVOIR, DARK_STEEL, CAST, YELLOW], 0.006),
        ("Bay_WasherReservoir", washer_reservoir, [RESERVOIR, BLUE], 0.012),
        ("Bay_CoolantHoses", coolant_hoses, [RUBBER, STEEL], 0),
    ]
    for name, builder, materials, bevel in parts:
        make(name, builder, materials, group, bevel=bevel)
    bpy.data.objects["Bay_CoolantHoses"]["coolRig"] = cool_rig()
    fans = child_group("Bay_CoolingFans", group)
    make("Bay_FanShroud", fan_shroud, [PLASTIC, DARK_STEEL], fans)
    for x, label in zip(FAN_X, ("R", "L")):
        make(f"Bay_Fan{label}", fan_rotor(x), [PLASTIC, DARK_STEEL], fans, pivot=(x, FAN_Y, FAN_Z),
             props={"coolMotion": "fan", "axis": gl(Vector((0, 1, 0)))})
    make("Bay_HeaterHoses", heater_hoses, [RUBBER, STEEL], group)
    empty("Cooling_System")  # the engine cooling system's entry: its parts belong to the engine and the bay
    build_powertrain(group)
    make("Exhaust_System", exhaust_system, [ALUMINISED, STEEL, RUBBER, SHIELD])


def oil_filler(bm):
    upright(bm, 0.045, CRANK_Y - 0.040, COVER_TOP + 0.008, COVER_TOP + 0.016, 0.026, segments=32)
    upright(bm, 0.045, CRANK_Y - 0.040, COVER_TOP + 0.016, COVER_TOP + 0.024, 0.031, segments=12)


# --- suspension and brakes -------------------------------------------------------

SIDES = (1, -1)  # left, right


def tube(bm, points, radius, segments=10, mat_index=0):
    """Sweeps a circle along a polyline: springs, bars and pipes."""
    points = [Vector(p) for p in points]
    rings = []
    normal = None
    for i, point in enumerate(points):
        tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        if normal is None:
            normal = tangent.orthogonal().normalized()
        else:  # carry the previous frame along, so the tube does not twist
            normal = (normal - tangent * normal.dot(tangent)).normalized()
        side = tangent.cross(normal)
        rings.append([
            bm.verts.new(point + (normal * math.cos(a) + side * math.sin(a)) * radius)
            for a in (math.tau * s / segments for s in range(segments))
        ])
    faces = [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    for a, b in zip(rings, rings[1:]):
        faces += [bm.faces.new((a[j], b[j], b[(j + 1) % segments], a[(j + 1) % segments])) for j in range(segments)]
    for face in faces:
        face.material_index = mat_index


def helix(bm, bottom, top, radius, turns, wire):
    bottom, top = Vector(bottom), Vector(top)
    steps = int(turns * 20)
    tube(bm, [
        bottom.lerp(top, i / steps)
        + Vector((radius * math.cos(math.tau * turns * i / steps), radius * math.sin(math.tau * turns * i / steps), 0))
        for i in range(steps + 1)
    ], wire, segments=8)


# Each corner is built as its own parts so the suspension view can move one wheel at a time
# (see docs/SUSPENSION_RIG.md). Front: MacPherson strut. The strut body is clamped to the knuckle and
# slides on the piston rod, which is bolted through the top mount to the strut tower; the lower control
# arm swings about its two bushes and holds the bottom of the knuckle at the ball joint.
STRUT_TOP = 0.775  # top of the strut's piston rod, at the top mount
STRUT_BODY_TOP = 0.56  # where the rod enters the strut body
FRONT_SPRING = (0.555, 0.748)  # seat on the strut body, and the top mount's spring plate


def strut_top(s):
    return Vector((s * 0.615, -AXLE_Y, STRUT_TOP))


def damper_body(s):
    def build(bm):
        rod(bm, (s * 0.645, -AXLE_Y, 0.38), (s * 0.628, -AXLE_Y, STRUT_BODY_TOP), 0.027)
        rod(bm, (s * 0.6295, -AXLE_Y, FRONT_SPRING[0] - 0.006), (s * 0.629, -AXLE_Y, FRONT_SPRING[0]), 0.046)  # spring seat

    return build


def damper_rod(s):
    def build(bm):
        rod(bm, (s * 0.628, -AXLE_Y, STRUT_BODY_TOP - 0.11), (s * 0.615, -AXLE_Y, STRUT_TOP - 0.005), 0.012, mat_index=1)
        rod(bm, (s * 0.616, -AXLE_Y, 0.755), (s * 0.615, -AXLE_Y, STRUT_TOP), 0.044)  # top mount
        rod(bm, (s * 0.617, -AXLE_Y, FRONT_SPRING[1]), (s * 0.6168, -AXLE_Y, FRONT_SPRING[1] + 0.006), 0.044)  # spring plate

    return build


def front_spring(s):
    def build(bm):
        helix(bm, (s * 0.629, -AXLE_Y, FRONT_SPRING[0]), (s * 0.617, -AXLE_Y, FRONT_SPRING[1]), 0.035, 5.5, 0.0075)

    return build


def knuckle(s):
    def build(bm):
        x0, x1 = sorted((s * 0.652, s * 0.688))
        box(bm, (x0, -1.315, 0.27), (x1, -1.235, 0.355))
        rod(bm, (s * 0.668, -AXLE_Y, 0.34), (s * 0.645, -AXLE_Y, 0.405), 0.030)  # strut clamp
        rod(bm, (s * 0.668, -AXLE_Y, 0.28), (s * 0.660, -AXLE_Y, 0.225), 0.017)  # to ball joint
        end = steering_arm_end(s)
        rod(bm, (s * 0.666, -1.25, 0.31), end, 0.015)  # steering arm, angled in for Ackermann
        rod(bm, end - Vector((0, 0, 0.012)), end + Vector((0, 0, 0.012)), 0.017)  # eye for the tie rod end
        rod(bm, (s * 0.675, -1.25, 0.345), (s * 0.700, -1.19, 0.375), 0.014)  # caliper lug

    return build


BUSH_Y = (-1.40, -1.12)


ARM_PIVOT_X, ARM_PIVOT_Z = 0.40, 0.24  # the control arm's bush axis, along the car
BALL_JOINT_Z = 0.225
ARB_LINK = (0.58, -1.235)  # where the anti-roll bar's drop link meets the control arm
ARB_AXIS = (-1.05, 0.25)  # the bar's straight middle, across the car (y, z)
ARB_STRAIGHT = 0.38  # half the length of the straight middle, which twists


def control_arm(s):
    def build(bm):
        joint = (s * 0.660, -AXLE_Y, BALL_JOINT_Z)
        for y in BUSH_Y:
            rod(bm, (s * ARM_PIVOT_X, y, ARM_PIVOT_Z), joint, 0.019)
        rod(bm, (s * ARM_PIVOT_X, BUSH_Y[0], ARM_PIVOT_Z), (s * ARM_PIVOT_X, BUSH_Y[1], ARM_PIVOT_Z), 0.012)
        rod(bm, (s * 0.660, -AXLE_Y, 0.21), (s * 0.660, -AXLE_Y, 0.24), 0.025)  # ball joint
        rod(bm, (s * ARB_LINK[0], ARB_LINK[1], 0.226), (s * ARB_LINK[0], ARB_LINK[1], 0.236), 0.016)  # drop link boss

    return build


def bushes(bm):
    for s in SIDES:
        for y in BUSH_Y:
            rod(bm, (s * ARM_PIVOT_X, y - 0.032, ARM_PIVOT_Z), (s * ARM_PIVOT_X, y + 0.032, ARM_PIVOT_Z), 0.028)


def anti_roll_bar(bm):
    """One bar across the car: the straight middle twists when the two front wheels move differently."""
    half = [(ARB_LINK[0], ARB_LINK[1], 0.245), (0.55, -1.15, 0.248), (0.49, -1.075, 0.25),
            (ARB_STRAIGHT, *ARB_AXIS)]
    tube(bm, half + [(-x, y, z) for x, y, z in reversed(half)], 0.011)
    for s in SIDES:
        rod(bm, (s * ARB_LINK[0], ARB_LINK[1], 0.236), (s * ARB_LINK[0], ARB_LINK[1], 0.27), 0.012)  # drop link


# Rear: a twist beam. Two trailing arms swing about bushes at their front ends; the cross beam welded
# between them twists when one wheel moves more than the other, so it also acts as an anti-roll bar.
REAR_PIVOT = (0.92, 0.30)  # the trailing arms' bush axis, across the car (y, z)
REAR_CROSS_Y = 1.10
REAR_SPRING = (0.49, 1.33, 0.318, 0.526)  # x, y, seat on the arm, and the top under the rear rail
REAR_SHOCK_EYE = (0.615, 1.38, 0.285)
REAR_SHOCK_TOP = (0.60, 1.43, 0.66)


def rear_cross_beam(bm):
    rod(bm, (-0.62, REAR_CROSS_Y, 0.29), (0.62, REAR_CROSS_Y, 0.29), 0.034)


def trailing_arm(s):
    def build(bm):
        tube(bm, [(s * 0.60, REAR_PIVOT[0], REAR_PIVOT[1]), (s * 0.62, REAR_CROSS_Y, 0.29), (s * 0.648, AXLE_Y, 0.31)],
             0.030, segments=14)
        rod(bm, (s * 0.565, REAR_PIVOT[0], REAR_PIVOT[1]), (s * 0.635, REAR_PIVOT[0], REAR_PIVOT[1]), 0.040,
            mat_index=1)  # pivot bush
        rod(bm, (s * 0.645, 1.265, 0.30), (s * REAR_SPRING[0], REAR_SPRING[1], 0.295), 0.022)  # spring seat arm
        rod(bm, (s * REAR_SPRING[0], REAR_SPRING[1], 0.285), (s * REAR_SPRING[0], REAR_SPRING[1], 0.31), 0.062)
        rod(bm, (s * 0.645, AXLE_Y, 0.31), (s * 0.705, AXLE_Y, 0.31), 0.026)  # stub axle
        eye = Vector((s * REAR_SHOCK_EYE[0], REAR_SHOCK_EYE[1], REAR_SHOCK_EYE[2] + 0.005))
        rod(bm, (s * 0.645, 1.30, 0.30), eye, 0.016)  # lower eye bracket

    return build


def rear_spring(s):
    """Between the trailing arm's spring seat and the underside of the rear rail."""
    def build(bm):
        x, y, seat, top = REAR_SPRING
        helix(bm, (s * x, y, seat), (s * x, y, top), 0.050, 5.0, 0.009)

    return build


def rear_shock_body(s):
    def build(bm):
        rod(bm, (s * REAR_SHOCK_EYE[0], REAR_SHOCK_EYE[1], REAR_SHOCK_EYE[2]), (s * 0.6055, 1.410, 0.505), 0.027)

    return build


def rear_shock_rod(s):
    """The piston rod, bolted up to the wheelhouse roof; it reaches well down inside the body."""
    def build(bm):
        top = Vector((s * REAR_SHOCK_TOP[0], REAR_SHOCK_TOP[1], REAR_SHOCK_TOP[2]))
        down = (Vector((s * REAR_SHOCK_EYE[0], REAR_SHOCK_EYE[1], REAR_SHOCK_EYE[2])) - top).normalized()
        rod(bm, top + down * 0.27, top, 0.012, mat_index=1)
        rod(bm, top + Vector((0, 0, -0.005)), top + Vector((0, 0, 0.018)), 0.033)

    return build


SUSPENSION_TRAVEL = {"bump": 0.06, "rebound": 0.075}  # metres at the wheel centre, to the bump stops


def susp_rig():
    """How each corner moves, for the suspension view (docs/SUSPENSION_RIG.md), in glTF axes."""
    corners = {}
    for s, side in ((1, "L"), (-1, "R")):
        x, y, seat, top = REAR_SPRING
        corners[f"F{side}"] = {
            "type": "strut",
            "wheel": gl((s * TRACK_X, -AXLE_Y, WHEEL_Z)),
            "armPoint": gl((s * ARM_PIVOT_X, -AXLE_Y, ARM_PIVOT_Z)),
            "armAxis": gl((0, 1, 0)),
            "ballJoint": gl((s * 0.660, -AXLE_Y, BALL_JOINT_Z)),
            "strutTop": gl(strut_top(s)),
            "carried": [f"F{side}_SteerPivot", f"Susp_Knuckle{side}", f"Susp_DamperBody{side}"],
            "arm": f"Susp_ControlArm{side}",
            "spring": {"node": f"Susp_FrontSpring{side}", "top": gl((s * 0.617, -AXLE_Y, FRONT_SPRING[1])),
                       "seat": gl((s * 0.629, -AXLE_Y, FRONT_SPRING[0]))},
            "rod": {"node": f"Susp_DamperRod{side}", "top": gl(strut_top(s)),
                    "end": gl((s * 0.628, -AXLE_Y, STRUT_BODY_TOP))},
            "shaft": {"node": f"Trans_DriveShaft{side}", "hub": gl(DRIVE_SHAFTS[side][1])},
            "tieRod": {"node": f"Steer_TieRod{side}", "inner": gl((s * RACK_JOINT_X, RACK_Y, RACK_Z)),
                       "outer": gl(steering_arm_end(s))},
            "link": gl((s * ARB_LINK[0], ARB_LINK[1], 0.236)),
        }
        corners[f"R{side}"] = {
            "type": "trailing",
            "wheel": gl((s * TRACK_X, AXLE_Y, WHEEL_Z)),
            "pivot": gl((s * 0.60, *REAR_PIVOT)),
            "axis": gl((1, 0, 0)),
            "carried": [f"R{side}_Wheel", f"Drum_Assembly{side}", f"Susp_TrailingArm{side}"],
            "spring": {"node": f"Susp_RearSpring{side}", "top": gl((s * x, y, top)), "seat": gl((s * x, y, seat))},
            "shock": {"body": f"Susp_RearShockBody{side}", "rod": f"Susp_RearShockRod{side}",
                      "eye": gl((s * REAR_SHOCK_EYE[0], REAR_SHOCK_EYE[1], REAR_SHOCK_EYE[2])),
                      "top": gl((s * REAR_SHOCK_TOP[0], REAR_SHOCK_TOP[1], REAR_SHOCK_TOP[2]))},
        }
    return json.dumps({
        "travel": SUSPENSION_TRAVEL,
        "corners": corners,
        # Bars that twist: vertices turn about the axis by the left side's angle at x >= straight, the
        # right side's at x <= -straight, and in between by an amount that varies along the bar.
        "antiRollBar": {"node": "Susp_AntiRollBar", "point": gl((0, *ARB_AXIS)), "axis": gl((1, 0, 0)),
                        "straight": ARB_STRAIGHT},
        "twistBeam": {"node": "Susp_RearCrossBeam", "point": gl((0, *REAR_PIVOT)), "axis": gl((1, 0, 0)),
                      "straight": 0.62},
    })


def mirrored(builder):
    """The same part for the opposite side of the car."""
    def build(bm):
        builder(bm)
        bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)

    return build


def drum(bm):
    """The drum, open on the inboard side so the shoes fit inside: 0 steel, 1 cooling fins."""
    revolve(bm, [(-0.028, 0.100), (-0.028, 0.110), (0.040, 0.110), (0.040, 0.035), (0.030, 0.035), (0.030, 0.100)],
            segments=48)
    for i in range(3):
        revolve(bm, [(-0.022 + 0.017 * i, 0.110), (-0.014 + 0.017 * i, 0.110),
                     (-0.014 + 0.017 * i, 0.116), (-0.022 + 0.017 * i, 0.116)], segments=48, mat_index=1)


WHEEL_CYLINDER_Z = 0.086  # above the drum's centre, between the tops of the two shoes


def backing_plate(bm):
    """The fixed plate the shoes sit on, with the wheel cylinder across the top and the anchor at the
    bottom: 0 steel, 1 cast."""
    ring(bm, -0.036, -0.031, 0.028, 0.112, segments=48)
    rod(bm, (-0.004, -0.022, WHEEL_CYLINDER_Z), (-0.004, 0.022, WHEEL_CYLINDER_Z), 0.009, mat_index=1)
    box(bm, (-0.031, -0.008, WHEEL_CYLINDER_Z - 0.007), (-0.010, 0.008, WHEEL_CYLINDER_Z + 0.007), 1)
    box(bm, (-0.031, -0.012, -0.096), (0.006, 0.012, -0.080), 1)  # anchor the shoes' lower ends rest on


def brake_shoe(front):
    """A brake shoe: the front one faces forward (-Y), the rear one back. 0 steel, 1 lining."""
    start = math.radians(105 if front else -75)  # leaves room for the wheel cylinder and anchor

    def build(bm):
        arc = {"segments": 24, "start": start, "sweep": math.radians(150)}
        revolve(bm, [(-0.020, 0.088), (0.016, 0.088), (0.016, 0.0915), (-0.020, 0.0915)], **arc)  # table
        revolve(bm, [(-0.018, 0.0915), (0.014, 0.0915), (0.014, 0.0975), (-0.018, 0.0975)], mat_index=1, **arc)
        revolve(bm, [(-0.004, 0.068), (0.000, 0.068), (0.000, 0.088), (-0.004, 0.088)], **arc)  # web

    return build


def abs_module(bm):
    box(bm, (-0.225, -1.065, 0.50), (-0.105, -0.965, 0.60))  # hydraulic block
    box(bm, (-0.105, -1.065, 0.50), (-0.060, -0.965, 0.585), 1)  # control unit
    rod(bm, (-0.165, -1.015, 0.38), (-0.165, -1.015, 0.50), 0.034, mat_index=1)  # pump motor
    for x in (-0.205, -0.175, -0.145, -0.115):  # four outlets, one to each wheel
        rod(bm, (x, -1.04, 0.60), (x, -1.04, 0.62), 0.008)
    for x in (-0.19, -0.13):  # two inlets, one from each master cylinder circuit
        rod(bm, (x, -0.99, 0.60), (x, -0.99, 0.62), 0.008)


# Master cylinder, on the axis of the servo. Forward is -Y; the pushrod drives the primary piston,
# and the fluid trapped between the pistons drives the secondary one.
MC_X, MC_Z = -0.40, 0.66
MC_FRONT, SERVO_FRONT, SERVO_REAR = -1.135, -1.03, -0.935
MC_BORE_R = 0.0195
PRIMARY = (-1.058, -1.040)  # y of the primary piston's front and rear faces
SECONDARY = (-1.100, -1.085)
CHAMBER_END = -1.130  # where the secondary chamber ends, inside the closed front of the bore
SERVO_PLATE_Y = -0.975
OUTLET_A_Y, OUTLET_B_Y = -1.072, -1.115

# Diagonal split: circuit A (the primary chamber) feeds the front left and rear right wheels,
# circuit B (the secondary chamber) the front right and rear left, so one leak still leaves a front brake.
# Each pipe runs from where the fluid comes from to where it goes when the pedal is pressed.
BRAKE_PIPES = {
    "MC_A": ("A", "mc", ["FL", "RR"], [
        (MC_X + 0.012, OUTLET_A_Y, MC_Z), (-0.34, OUTLET_A_Y, 0.69), (-0.22, -1.00, 0.69), (-0.19, -0.99, 0.65),
        (-0.19, -0.99, 0.62)]),
    "MC_B": ("B", "mc", ["FR", "RL"], [
        (MC_X + 0.012, OUTLET_B_Y, MC_Z), (-0.335, OUTLET_B_Y, 0.70), (-0.16, -1.00, 0.70), (-0.13, -0.99, 0.66),
        (-0.13, -0.99, 0.62)]),
    "FR": ("B", "abs", ["FR"], [
        (-0.205, -1.04, 0.62), (-0.30, -0.945, 0.60), (-0.56, -0.945, 0.50), (-0.62, -1.12, 0.40),
        (-0.70, -1.19, 0.38)]),
    "FL": ("A", "abs", ["FL"], [
        (-0.175, -1.04, 0.62), (0.10, -0.945, 0.60), (0.56, -0.945, 0.50), (0.62, -1.12, 0.40),
        (0.70, -1.19, 0.38)]),
    "RL": ("B", "abs", ["RL"], [
        (-0.145, -1.04, 0.62), (-0.145, -1.05, 0.645), (-0.09, -0.95, 0.645), (-0.09, -0.94, 0.55),
        (-0.09, -0.90, 0.205), (-0.09, 1.02, 0.205), (-0.09, 1.085, 0.335), (0.55, 1.085, 0.335),
        (0.58, 1.22, 0.36), (0.69, AXLE_Y, WHEEL_Z + WHEEL_CYLINDER_Z)]),
    "RR": ("A", "abs", ["RR"], [
        (-0.115, -1.04, 0.62), (-0.105, -0.95, 0.62), (-0.105, -0.94, 0.55), (-0.105, -0.90, 0.205),
        (-0.105, 1.02, 0.205), (-0.105, 1.07, 0.335), (-0.55, 1.07, 0.335), (-0.58, 1.22, 0.36),
        (-0.69, AXLE_Y, WHEEL_Z + WHEEL_CYLINDER_Z)]),
}


def brake_lines(bm):
    for _, _, _, path in BRAKE_PIPES.values():
        tube(bm, path, 0.0055, segments=8)


def pipes_extras():
    """The pipe routes in glTF axes, so the app can draw the fluid flowing along them."""
    return json.dumps({
        name: {"circuit": circuit, "from": source, "wheels": wheels, "points": [gl(p) for p in path]}
        for name, (circuit, source, wheels, path) in BRAKE_PIPES.items()
    })


def mc_axis(y):
    return (MC_X, y, MC_Z)


def servo_plate(bm):
    """The servo's diaphragm plate: vacuum ahead of it and air behind pushes it forward. 0 steel, 1 rubber."""
    rod(bm, mc_axis(SERVO_PLATE_Y - 0.004), mc_axis(SERVO_PLATE_Y), 0.074, segments=40)
    rod(bm, mc_axis(SERVO_PLATE_Y - 0.003), mc_axis(SERVO_PLATE_Y - 0.001), 0.084, segments=40, mat_index=1)
    rod(bm, mc_axis(SERVO_PLATE_Y + 0.012), mc_axis(SERVO_PLATE_Y), 0.020, segments=24)  # valve body


def primary_piston(bm):
    """Primary piston and the servo's output rod that pushes it: 0 steel, 1 seals."""
    rod(bm, mc_axis(PRIMARY[0]), mc_axis(PRIMARY[1]), MC_BORE_R - 0.0015, segments=28)
    for y in (PRIMARY[0] + 0.002, PRIMARY[1] - 0.004):
        rod(bm, mc_axis(y - 0.002), mc_axis(y), MC_BORE_R, segments=28, mat_index=1)
    rod(bm, mc_axis(PRIMARY[1]), mc_axis(SERVO_PLATE_Y - 0.004), 0.005, segments=16)


def secondary_piston(bm):
    rod(bm, mc_axis(SECONDARY[0]), mc_axis(SECONDARY[1]), MC_BORE_R - 0.0015, segments=28)
    for y in (SECONDARY[0] + 0.002, SECONDARY[1] - 0.004):
        rod(bm, mc_axis(y - 0.002), mc_axis(y), MC_BORE_R, segments=28, mat_index=1)


def chamber(front, rear):
    """The fluid in one chamber, built from its front end backwards so it can be shortened."""
    def build(bm):
        rod(bm, mc_axis(front), mc_axis(rear), MC_BORE_R - 0.0005, segments=28)

    return build


# Brake pedal, hung under the dashboard in front of the driver (right-hand drive). Pressing it turns
# the arm about its pivot; the pushrod, pinned to the arm just below the pivot, goes forward through
# the bulkhead into the servo.
PEDAL_PIVOT = Vector((MC_X, -0.87, 0.75))
PEDAL_PAD = Vector((MC_X, -0.70, 0.34))
PEDAL_ARM = (PEDAL_PAD - PEDAL_PIVOT).normalized()
CLEVIS = PEDAL_PIVOT + PEDAL_ARM * 0.11  # so the pedal multiplies the foot's force about 4:1
PUSHROD_END = Vector(mc_axis(SERVO_PLATE_Y + 0.012))
PEDAL_MAX_ANGLE = 0.22  # radians, about 10 cm at the pad


def pedal_bracket(bm):
    """Two side plates bolted to the bulkhead, carrying the pivot pin."""
    for x in (MC_X - 0.026, MC_X + 0.019):
        box(bm, (x, -0.911, 0.70), (x + 0.007, PEDAL_PIVOT.y - 0.025, 0.79))
        box(bm, (x, PEDAL_PIVOT.y - 0.025, PEDAL_PIVOT.z - 0.02), (x + 0.007, PEDAL_PIVOT.y + 0.02, 0.79))
    box(bm, (MC_X - 0.026, -0.911, 0.783), (MC_X + 0.026, PEDAL_PIVOT.y + 0.02, 0.79))
    rod(bm, PEDAL_PIVOT - Vector((0.03, 0, 0)), PEDAL_PIVOT + Vector((0.03, 0, 0)), 0.005, segments=12)


def rounded_outline(hx, hy, r, corner=3):
    """A rounded rectangle's outline about the origin, anticlockwise, `corner` points to each corner."""
    out = []
    for cx, cy, a0 in ((hx - r, -hy + r, -90), (hx - r, hy - r, 0), (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180)):
        for k in range(corner):
            a = math.radians(a0 + 90 * k / (corner - 1))
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def hung_pedal(bm, pivot, pad, pad_half, face, top=0.017, foot=0.010, thick=0.005, ribs=5, steps=7, steel=0, rubber=1):
    """A pedal hung from `pivot` with its pad's face centred at `pad` (both at one x): a pressed-steel arm in the car's
    long plane, straight from the pivot then bowed forward and turned back into the pad's back, as a pressed arm is,
    tapering from `top` to `foot` half wide and 2 x `thick` across; and a pad facing the foot, a steel plate with rubber
    strips across it, as a sports pedal (a plain rubber pad is lost against the black carpet). Materials: `steel` the arm and
    plate, `rubber` the strips, `face` the plate's face: satin silver, as bare metal mirrors the dark footwell and goes black."""
    along = (pad - pivot).normalized()
    facing = Vector((1, 0, 0)).cross(along)  # out of the pad's face, towards the driver's foot
    end = pad - facing * (0.004 + foot)  # the arm ends behind the backing plate
    ctrl = (pivot, pivot + along * 0.20, end - along * 0.09 - facing * 0.03, end)

    def at(t):
        u = 1 - t
        return ctrl[0] * u ** 3 + ctrl[1] * 3 * u * u * t + ctrl[2] * 3 * u * t * t + ctrl[3] * t ** 3

    right, left = [], []
    for i in range(steps + 1):
        t = i / steps
        p = at(t)
        d = (at(min(1.0, t + 0.01)) - at(max(0.0, t - 0.01))).normalized()
        side = Vector((0, -d.z, d.y))
        w = top + (foot - top) * t
        right.append(((p + side * w).y, (p + side * w).z))
        left.append(((p - side * w).y, (p - side * w).z))
    # the top end rounded about the pivot pin
    d0 = (at(0.01) - pivot).normalized()
    s0 = Vector((0, -d0.z, d0.y))
    arc = []
    for k in range(1, 5):
        a = math.pi * k / 5
        q = pivot - s0 * top * math.cos(a) - d0 * top * math.sin(a)
        arc.append((q.y, q.z))
    prism(bm, right + left[::-1] + arc, pivot.x - thick, pivot.x + thick, steel)

    frame = Matrix((facing, Vector((1, 0, 0)), along)).transposed().to_4x4()  # x out of the face, y across, z down the arm
    frame.translation = pad
    hx, hz = pad_half

    def pad_parts():
        prism(bm, rounded_outline(hx + 0.002, hz + 0.002, 0.010), -0.008, -0.003, steel)  # backing plate
        prism(bm, rounded_outline(hx, hz, 0.009), -0.003, 0.0, face)  # its face, which the rubber strips stand on
        for k in range(ribs):
            z = -hz + 0.010 + (2 * hz - 0.020) * k / (ribs - 1)
            box(bm, (0.0, -hx + 0.007, z - 0.0035), (0.003, hx - 0.007, z + 0.0035), rubber)

    placed(bm, frame, pad_parts)


def pedal_arm(bm):
    """Pressed-steel arm, pivot bush and pad: 0 steel (the pad's strips too), 1 the pad's silver face. Two materials, as
    before phase 12: each one more is a mesh more in the explorer."""
    hung_pedal(bm, PEDAL_PIVOT, PEDAL_PAD, (0.038, 0.031), 1, rubber=0)
    rod(bm, PEDAL_PIVOT - Vector((0.017, 0, 0)), PEDAL_PIVOT + Vector((0.017, 0, 0)), 0.012, segments=16)
    rod(bm, CLEVIS - Vector((0.014, 0, 0)), CLEVIS + Vector((0.014, 0, 0)), 0.006, segments=12)  # clevis pin


# The other two pedals (phase 12), trim in the cabin that does not move: the clutch left of the brake, hung the same way
# from a bracket of its own; the accelerator right of it, hinged at its foot on the toe pan (an organ pedal).
CLUTCH_X = -0.29
CLUTCH_PIVOT = Vector((CLUTCH_X, -0.87, 0.75))
CLUTCH_PAD = Vector((CLUTCH_X, -0.705, 0.345))
ACCEL_X = -0.52
ACCEL_HINGE = Vector((ACCEL_X, -0.80, 0.272))  # on the carpet over the toe pan
ACCEL_UP = Vector((0, -math.cos(math.radians(62)), math.sin(math.radians(62))))  # up the pad, steeper than the pan


def pedals(bm, black=3, silver=2):
    """Clutch and accelerator, built into `Int_Carpet`'s mesh (its materials: 2 satin silver, 3 black plastic), so they cost
    the explorer no mesh of their own: black-painted arms and brackets, black strips on silver faces."""
    hung_pedal(bm, CLUTCH_PIVOT, CLUTCH_PAD, (0.030, 0.028), silver, ribs=4, steel=black, rubber=black)
    rod(bm, CLUTCH_PIVOT - Vector((0.017, 0, 0)), CLUTCH_PIVOT + Vector((0.017, 0, 0)), 0.012, segments=12, mat_index=black)
    for x in (CLUTCH_X - 0.026, CLUTCH_X + 0.019):  # its bracket's side plates, up to the dashboard's frame
        box(bm, (x, CLUTCH_PIVOT.y - 0.03, CLUTCH_PIVOT.z - 0.02), (x + 0.007, CLUTCH_PIVOT.y + 0.02, 0.79), black)
    # The accelerator: a moulded pad on a hinge block at its foot, its face silver with rubber strips along it.
    across = Vector((1, 0, 0))
    out = ACCEL_UP.cross(across)  # out of the face, up and back towards the foot
    frame = Matrix((out, -across, ACCEL_UP)).transposed().to_4x4()  # right-handed: x out of the face, z up it
    frame.translation = ACCEL_HINGE

    def accel():
        prism(bm, rounded_outline(0.031, 0.095, 0.014), 0.004, 0.018, black)  # body, from its hinge up
        prism(bm, rounded_outline(0.027, 0.089, 0.011), 0.018, 0.020, silver)  # silver face, as the other two
        for k in range(4):
            y = -0.0165 + 0.033 * k / 3
            box(bm, (0.020, y - 0.0035, -0.076), (0.023, y + 0.0035, 0.076), black)
        box(bm, (-0.006, -0.022, -0.105), (0.010, 0.022, -0.080), black)  # hinge block on the floor

    placed(bm, frame @ Matrix.Translation((0, 0, 0.095)), accel)


def pushrod(length):
    """Built along +X from the clevis: 0 steel, 1 rubber boot."""
    def build(bm):
        cylinder(bm, -0.010, 0.012, 0.009, segments=16)  # clevis fork
        cylinder(bm, 0.012, length, 0.005, segments=16)
        cylinder(bm, length - 0.065, length - 0.05, 0.014, segments=20, mat_index=1)  # boot at the bulkhead

    return build


def speed_sensors(bm):
    for s in SIDES:
        for y, x in ((-1.345, 0.668), (1.20, 0.672)):
            rod(bm, (s * (x - 0.025), y, 0.31), (s * (x + 0.012), y, 0.31), 0.017)
            tube(bm, [(s * (x - 0.025), y, 0.31), (s * (x - 0.07), y, 0.34), (s * (x - 0.09), y, 0.41)],
                 0.005, segments=8, mat_index=1)


def build_chassis():
    suspension = empty("Suspension_Assembly")
    dampers = child_group("Susp_FrontDampers", suspension)
    springs = child_group("Susp_FrontSprings", suspension)
    arms = child_group("Susp_ControlArms", suspension)
    beam = child_group("Susp_RearBeam", suspension)
    rear_springs = child_group("Susp_RearSprings", suspension)
    shocks = child_group("Susp_RearShocks", suspension)
    make("Susp_Bushes", bushes, [RUBBER], suspension, bevel=0.004)
    make("Susp_AntiRollBar", anti_roll_bar, [YELLOW], suspension)
    make("Susp_RearCrossBeam", rear_cross_beam, [CAST], beam, bevel=0.002)
    for s, side in ((1, "L"), (-1, "R")):
        make(f"Susp_DamperBody{side}", damper_body(s), [CAST], dampers, bevel=0.002)
        make(f"Susp_DamperRod{side}", damper_rod(s), [CAST, ALLOY], dampers, bevel=0.002, pivot=strut_top(s))
        make(f"Susp_FrontSpring{side}", front_spring(s), [BLUE], springs, pivot=(s * 0.617, -AXLE_Y, FRONT_SPRING[1]))
        make(f"Susp_ControlArm{side}", control_arm(s), [CAST], arms, bevel=0.002)
        make(f"Susp_TrailingArm{side}", trailing_arm(s), [CAST, RUBBER], beam, bevel=0.002)
        x, y, _, top = REAR_SPRING
        make(f"Susp_RearSpring{side}", rear_spring(s), [BLUE], rear_springs, pivot=(s * x, y, top))
        make(f"Susp_RearShockBody{side}", rear_shock_body(s), [CAST], shocks, bevel=0.002,
             pivot=(s * REAR_SHOCK_EYE[0], REAR_SHOCK_EYE[1], REAR_SHOCK_EYE[2]))
        make(f"Susp_RearShockRod{side}", rear_shock_rod(s), [ALLOY, CAST], shocks, bevel=0.002,
             pivot=(s * REAR_SHOCK_TOP[0], REAR_SHOCK_TOP[1], REAR_SHOCK_TOP[2]))
    suspension["suspRig"] = susp_rig()
    knuckles = child_group("Susp_Knuckles", suspension)
    for s, side in ((1, "L"), (-1, "R")):
        make(f"Susp_Knuckle{side}", knuckle(s), [CAST], knuckles, bevel=0.004, props={"steerMotion": "knuckle", "side": side})

    brakes = empty("Brake_Assembly")
    build_pedal_and_master_cylinder(brakes)
    right = empty("FR_BrakeUnit", (-TRACK_X, -AXLE_Y, WHEEL_Z))
    right.parent = brakes
    roll = {"motion": "rotate", "shaft": "wheel", "axis": [1.0, 0.0, 0.0], "ratio": 1.0}
    make("FR_Disc", mirrored(brake_disc), [STEEL, DARK_STEEL], right, bevel=0.001, props=roll)
    # Mirrored, so outboard is -X on this side.
    make("FR_Caliper", mirrored(caliper), [CALIPER], right, bevel=0.006, props=clamp((1, 0, 0)))
    make("FR_CaliperPiston", mirrored(caliper_piston), [STEEL, RUBBER], right, bevel=0.001, props=clamp((-1, 0, 0)))
    pads = child_group("FR_Pads", right)
    make("FR_PadInner", mirrored(pad(-1)), [FRICTION, STEEL], pads, props=clamp((-1, 0, 0)))
    make("FR_PadOuter", mirrored(pad(1)), [FRICTION, STEEL], pads, props=clamp((1, 0, 0)))
    drums = empty("Rear_Drums")
    drums.parent = brakes
    for s, label in ((1, "L"), (-1, "R")):
        side = (lambda b: b) if s > 0 else mirrored
        centre = (s * 0.728, AXLE_Y, WHEEL_Z)
        unit = child_group(f"Drum_Assembly{label}", drums)  # one side's drum brake, carried by its trailing arm
        make(f"Drum_{label}", side(drum), [STEEL, CAST], unit, centre, bevel=0.002, props=roll)
        make(f"Drum_Backing{label}", side(backing_plate), [STEEL, CAST], unit, centre, bevel=0.001)
        # The wheel cylinder pushes the shoes' upper ends apart, onto the inside of the drum.
        make(f"Drum_ShoeFront{label}", side(brake_shoe(True)), [STEEL, FRICTION], unit, centre, props=clamp((0, -1, 0)))
        make(f"Drum_ShoeRear{label}", side(brake_shoe(False)), [STEEL, FRICTION], unit, centre, props=clamp((0, 1, 0)))
        # The handbrake's expander: a strut across between the shoes and a lever behind the rear one, which the
        # cable pulls forward; it spreads the shoes onto the drum like the wheel cylinder does.
        make(f"Drum_HandbrakeLever{label}", side(drum_expander), [STEEL], unit, centre, bevel=0.0005)
    build_handbrake(brakes)
    make("ABS_Module", abs_module, [CAST, PLASTIC], brakes, bevel=0.005)
    lines = make("Brake_Lines", brake_lines, [ALLOY], brakes)
    lines["brakePipes"] = pipes_extras()
    make("ABS_Sensors", speed_sensors, [PLASTIC, RUBBER], brakes, bevel=0.002)


# --- handbrake -----------------------------------------------------------------
HANDBRAKE_PIVOT = Vector((0.0, 0.20, 0.445))  # on the console between the front seats, behind the gear lever
HANDBRAKE_TIP = Vector((0.0, -0.03, 0.478))
HANDBRAKE_MAX_ANGLE = math.radians(26)  # pulled fully up
EQUALISER = Vector((0.0, 0.58, 0.195))
# Where each cable leaves the drum's backing plate (drum frame: x outboard, inboard of the plate, behind and low).
DRUM_CABLE = (-0.050, 0.080, -0.050)


def drum_expander(bm):
    """Inside the drum: the strut between the shoes and the lever behind the rear one. Steel."""
    box(bm, (-0.012, -0.078, 0.030), (-0.006, 0.078, 0.042))
    box(bm, (-0.020, 0.070, -0.060), (-0.012, 0.080, 0.046))
    rod(bm, (-0.016, 0.075, -0.055), DRUM_CABLE, 0.003, segments=8)


def handbrake_lever(bm):
    """The lever: a pressed steel arm on its pivot, a ratchet quadrant, the grip and its release button.
    0 plastic, 1 steel."""
    rod(bm, HANDBRAKE_PIVOT + Vector((0, 0.01, 0)), HANDBRAKE_TIP.lerp(HANDBRAKE_PIVOT, 0.45), 0.011, segments=12,
        mat_index=1)
    rod(bm, HANDBRAKE_PIVOT + Vector((-0.02, 0, 0)), HANDBRAKE_PIVOT + Vector((0.02, 0, 0)), 0.016, segments=16,
        mat_index=1)
    box(bm, HANDBRAKE_PIVOT + Vector((-0.004, -0.005, -0.045)), HANDBRAKE_PIVOT + Vector((0.004, 0.045, 0.005)), 1)
    rod(bm, HANDBRAKE_TIP.lerp(HANDBRAKE_PIVOT, 0.55), HANDBRAKE_TIP, 0.018, segments=16)
    rod(bm, HANDBRAKE_TIP, HANDBRAKE_TIP + (HANDBRAKE_TIP - HANDBRAKE_PIVOT).normalized() * 0.012, 0.008,
        segments=12, mat_index=1)


def cable_path(points, radius=0.0035):
    def build(bm):
        for a, b in zip(points, points[1:]):
            rod(bm, a, b, radius, segments=8)
    return build


def build_handbrake(brakes):
    """The handbrake (TEST_DRIVE 4.6): pulling the lever up winds the front cable back to an equaliser under the
    rear seat, which pulls the two rear cables evenly; each turns the expander lever in its drum."""
    unit = child_group("Handbrake_Assembly", brakes)
    make("Handbrake_Lever", handbrake_lever, [PLASTIC, STEEL], unit, pivot=HANDBRAKE_PIVOT, bevel=0.0005,
         props={"brakeMotion": "handbrake", "axis": gl(Vector((-1, 0, 0))), "maxAngle": HANDBRAKE_MAX_ANGLE})
    front = [HANDBRAKE_PIVOT + Vector((0, 0.03, -0.045)), Vector((0, 0.26, 0.37)), Vector((0, 0.40, 0.30)),
             Vector((0, 0.52, 0.205)), EQUALISER]
    parts = [front]
    for s in (1, -1):
        cx, dy, dz = DRUM_CABLE
        end = Vector((s * (0.728 + cx), AXLE_Y + dy, WHEEL_Z + dz))
        parts.append([EQUALISER + Vector((s * 0.03, 0.01, 0)), Vector((s * 0.33, 0.80, 0.175)),
                      Vector((s * 0.60, 1.18, 0.21)), end])

    def cables(bm):
        for path in parts:
            cable_path(path)(bm)
        box(bm, EQUALISER + Vector((-0.04, -0.012, -0.010)), EQUALISER + Vector((0.04, 0.012, 0.010)), 1)
    make("Handbrake_Cables", cables, [STEEL, CAST], unit)


def build_pedal_and_master_cylinder(brakes):
    """The moving parts from the pedal to the fluid; the servo and master cylinder bodies are
    Bay_BrakeFluid, in the engine bay."""
    box_ = child_group("Brake_PedalBox", brakes)
    make("Brake_PedalBracket", pedal_bracket, [FRAME, STEEL], box_, bevel=0.001)
    press = gl(Vector((-1, 0, 0)))  # pressing turns the pad forward about the pivot pin
    make("Brake_PedalArm", pedal_arm, [STEEL, SILVER], box_, pivot=PEDAL_PIVOT,
         props={"brakeMotion": "pedal", "axis": press, "maxAngle": PEDAL_MAX_ANGLE})
    length = (PUSHROD_END - CLEVIS).length
    rod_obj = make("Brake_Pushrod", pushrod(length), [STEEL, RUBBER], box_, location=CLEVIS,
                   props={"brakeMotion": "pushrod", "pivot": gl(PEDAL_PIVOT), "axis": press, "clevis": gl(CLEVIS),
                          "towards": gl(PUSHROD_END)})
    rod_obj.rotation_mode = "QUATERNION"
    rod_obj.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(PUSHROD_END - CLEVIS)

    master = child_group("Brake_MasterCylinder", brakes)
    forward = gl(Vector((0, -1, 0)))
    moves = lambda ratio: {"brakeMotion": "piston", "axis": forward, "ratio": ratio}  # noqa: E731
    make("Brake_ServoPlate", servo_plate, [STEEL, RUBBER], master, props=moves(1.0))
    make("Brake_PrimaryPiston", primary_piston, [STEEL, RUBBER], master, props=moves(1.0))
    # Fluid can't be squeezed, so the secondary piston moves as far as the primary chamber shortens.
    # With both circuits alike, each chamber gives up the same volume: the secondary moves half as far.
    make("Brake_SecondaryPiston", secondary_piston, [STEEL, RUBBER], master, props=moves(0.5))
    # Fluid in each chamber; its front end moves with "front", its rear end with "rear" (shares of the
    # primary piston's travel). The node's origin is the front end and local Z points forward.
    for name, front, rear, start, end in (("Brake_FluidA", 0.5, 1.0, SECONDARY[1], PRIMARY[0]),
                                          ("Brake_FluidB", 0.0, 0.5, CHAMBER_END, SECONDARY[0])):
        make(name, chamber(start, end), [BRAKE_FLUID], master, pivot=mc_axis(start),
             props={"brakeMotion": "chamber", "axis": forward, "front": front, "rear": rear,
                    "length": round(end - start, 5), "circuit": name[-1]})


# --- steering --------------------------------------------------------------------
# Rack and pinion with electric power assistance on the column, right-hand drive. The rack sits
# behind the front axle; tie rods run out to steering arms that point back from each knuckle.
# Everything turns from one number, the steering wheel angle (see docs/STEERING_RIG.md).

RACK_Y, RACK_Z = -1.10, 0.33
RACK_JOINT_X = 0.385  # inner ball joints, either side of the centre line
STEER_PINION_R = 0.0062  # 39 mm of rack travel per turn of the steering wheel
MAX_TURNS = 1.5  # from the centre to full lock
STEER_PINION_X = -0.26
J1 = STEERING_CENTRE + COLUMN_AXIS * 0.32  # upper universal joint, under the dashboard
J2 = Vector((STEER_PINION_X, -0.95, 0.52))  # lower universal joint, just through the bulkhead
STEER_PINION_UP = (J2 - Vector((STEER_PINION_X, RACK_Y, RACK_Z))).normalized()
# The pinion sits in front of the rack, its teeth meeting the rack's front face.
STEER_PINION_SIDE = Vector((1, 0, 0)).cross(STEER_PINION_UP).normalized()
STEER_PINION_CENTRE = Vector((STEER_PINION_X, RACK_Y, RACK_Z)) + STEER_PINION_SIDE * (STEER_PINION_R + 0.011)
J3 = STEER_PINION_CENTRE + STEER_PINION_UP * 0.075  # top of the pinion shaft


def steering_arm_end(s):
    """Where the tie rod meets the knuckle. Angled in so the arm lines meet near the rear axle."""
    return Vector((s * 0.645, -1.165, 0.325))


def kingpin(s):
    """Lower ball joint and the unit axis up through the strut's top mount."""
    bottom, top = Vector((s * 0.660, -AXLE_Y, 0.225)), Vector((s * 0.615, -AXLE_Y, 0.775))
    return bottom, (top - bottom).normalized()


def steering_column(bm):
    """Column tube with the power-steering motor, and its bracket under the dashboard: 0 cast, 1 motor."""
    a, b = STEERING_CENTRE + COLUMN_AXIS * 0.06, J1 - COLUMN_AXIS * 0.03
    rod(bm, a, b, 0.026, segments=28)
    rod(bm, a, a + COLUMN_AXIS * 0.12, 0.040, segments=28, mat_index=2)  # switch shroud
    motor = a + COLUMN_AXIS * 0.19
    rod(bm, motor - COLUMN_AXIS * 0.03, motor + COLUMN_AXIS * 0.05, 0.045, segments=28)  # worm gear housing
    rod(bm, motor + Vector((0.0, 0.0, -0.045)), motor + Vector((0.075, 0.0, -0.065)), 0.034, segments=24, mat_index=1)
    box(bm, (DRIVER_X - 0.06, motor.y - 0.02, motor.z + 0.035), (DRIVER_X + 0.06, motor.y + 0.02, motor.z + 0.06), 0)


def column_shaft(bm):
    rod(bm, STEERING_CENTRE + COLUMN_AXIS * 0.05, J1, 0.009, segments=16)


def yoke(bm, centre, along, mat_index=1):
    """Half of a universal joint: a fork on the end of a shaft."""
    side = along.cross(Vector((0, 0, 1)))
    side = (side if side.length > 1e-3 else along.cross(Vector((1, 0, 0)))).normalized()
    rod(bm, centre - along * 0.022, centre - along * 0.012, 0.014, segments=16, mat_index=mat_index)
    for k in (-1, 1):
        rod(bm, centre - along * 0.014 + side * k * 0.011, centre + along * 0.004 + side * k * 0.011, 0.004,
            segments=8, mat_index=mat_index)


def upper_shaft(bm):
    along = (J2 - J1).normalized()
    yoke(bm, J1, -along)
    rod(bm, J1 + along * 0.012, J2 - along * 0.012, 0.0095, segments=16)
    yoke(bm, J2, along)
    for joint in (J1, J2):
        rod(bm, joint - Vector((0.008, 0, 0)), joint + Vector((0.008, 0, 0)), 0.006, segments=8, mat_index=2)  # spider


def lower_shaft(bm):
    along = (J3 - J2).normalized()
    yoke(bm, J2, -along)
    rod(bm, J2 + along * 0.012, J3 + along * 0.004, 0.0095, segments=16)
    rod(bm, J3 - along * 0.012, J3 + along * 0.006, 0.013, segments=16, mat_index=1)  # clamp onto the pinion shaft
    rubber = J2 + (J3 - J2) * 0.5
    rod(bm, rubber - along * 0.012, rubber + along * 0.012, 0.016, segments=16, mat_index=2)  # vibration damper


def pinion(bm):
    gear(bm, 0.0, 0.0, 0.0, STEER_PINION_R, 0.024, module=0.0021)
    cylinder(bm, -0.012, 0.075, 0.0075, segments=16, mat_index=1)


def rack_housing(bm):
    """Housing, pinion tower, mounting clamps and rubber bellows: 0 cast, 1 rubber, 2 clamps."""
    cylinder(bm, -0.30, 0.30, 0.022, RACK_Y, RACK_Z, 32)
    sleeve(bm, STEER_PINION_CENTRE - STEER_PINION_UP * 0.02, STEER_PINION_UP, 0.0, 0.09, 0, 0.022, segments=28)
    for x in (-0.20, 0.22):
        box(bm, (x - 0.02, RACK_Y - 0.03, 0.255), (x + 0.02, RACK_Y + 0.03, RACK_Z - 0.02), 2)
        tube_x(bm, x - 0.02, x + 0.02, 0.022, 0.027, RACK_Y, RACK_Z, mat_index=2, segments=32)
    for s in (-1, 1):
        for k in range(8):  # bellows from the housing to the inner ball joints
            x = s * (0.305 + 0.0095 * k)
            tube_x(bm, min(x, x + s * 0.0095), max(x, x + s * 0.0095), 0.010, 0.017 + 0.004 * (k % 2), RACK_Y, RACK_Z,
                   mat_index=1, segments=24)


def rack_bar(bm):
    """The rack: a bar with teeth cut along the face the pinion meets: 0 bar, 1 teeth, 2 ball joints."""
    cylinder(bm, -RACK_JOINT_X, RACK_JOINT_X, 0.011, RACK_Y, RACK_Z, 24)
    face = Vector((0, RACK_Y, RACK_Z)) + STEER_PINION_SIDE * 0.010
    up = STEER_PINION_UP
    for k in range(30):
        x = STEER_PINION_X - 0.07 + 0.0047 * k
        c = Vector((x, face.y, face.z))
        corners = [c + up * 0.011, c - up * 0.011]
        rod(bm, corners[0], corners[1], 0.0016, segments=4, mat_index=1)
    for s in (-1, 1):
        sleeve(bm, (s * RACK_JOINT_X, RACK_Y, RACK_Z), (1, 0, 0), -0.012, 0.012, 0, 0.016, segments=24, mat_index=2)


def tie_rod(length):
    """Built along +X from the inner ball joint: 0 rod, 1 ball joints, 2 adjuster and nuts."""
    def build(bm):
        sleeve(bm, (0, 0, 0), (1, 0, 0), 0.004, 0.02, 0, 0.012, segments=20, mat_index=1)
        cylinder(bm, 0.02, length - 0.06, 0.0075, segments=16)
        cylinder(bm, length - 0.075, length - 0.06, 0.010, segments=6, mat_index=2)  # lock nut
        cylinder(bm, length - 0.06, length - 0.012, 0.011, segments=20, mat_index=1)  # tie rod end
        rod(bm, (length, 0, -0.022), (length, 0, 0.022), 0.0065, segments=12, mat_index=2)  # ball stud through the arm
        rod(bm, (length - 0.012, 0, 0), (length + 0.002, 0, 0), 0.014, segments=16, mat_index=1)
        cylinder(bm, length * 0.45, length * 0.45 + 0.03, 0.0095, segments=6, mat_index=2)  # adjuster

    return build


def build_steering():
    assembly = empty("Steering_Assembly")
    assembly["pinionRadius"] = STEER_PINION_R
    assembly["maxTurns"] = MAX_TURNS
    assembly["wheelbase"] = round(2 * AXLE_Y, 4)
    assembly["track"] = round(2 * TRACK_X, 4)
    turn = lambda axis: {"steerMotion": "turn", "axis": gl(axis), "ratio": 1.0}  # noqa: E731
    column = child_group("Steer_Column", assembly)
    make("Steer_ColumnTube", steering_column, [CAST, DARK_STEEL, PLASTIC], column, bevel=0.002)
    make("Steer_ColumnShaft", column_shaft, [STEEL], column, pivot=J1, props=turn(-COLUMN_AXIS))
    shafts = child_group("Steer_IntermediateShaft", assembly)
    make("Steer_UpperShaft", upper_shaft, [STEEL, DARK_STEEL, RUBBER], shafts, pivot=J2, props=turn(J1 - J2))
    make("Steer_LowerShaft", lower_shaft, [STEEL, DARK_STEEL, RUBBER], shafts, pivot=J3, props=turn(J2 - J3))
    rack = child_group("Steer_Rack", assembly)
    make("Steer_RackHousing", rack_housing, [CAST, RUBBER, DARK_STEEL], rack, bevel=0.0015)
    make("Steer_RackBar", rack_bar, [STEEL, ALLOY, DARK_STEEL], rack,
         props={"steerMotion": "rack", "axis": [1.0, 0.0, 0.0], "metresPerRadian": -STEER_PINION_R})
    gear_obj = make("Steer_Pinion", pinion, [ALLOY, STEEL], rack, location=STEER_PINION_CENTRE, props=turn(STEER_PINION_UP))
    gear_obj.rotation_mode = "QUATERNION"
    gear_obj.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(STEER_PINION_UP)
    rods = child_group("Steer_TieRods", assembly)
    for s, side in ((1, "L"), (-1, "R")):
        inner = Vector((s * RACK_JOINT_X, RACK_Y, RACK_Z))
        outer = steering_arm_end(s)
        bottom, axis = kingpin(s)
        assembly[f"kingpinPoint{side}"] = gl(bottom)
        assembly[f"kingpinAxis{side}"] = gl(axis)
        assembly[f"armEnd{side}"] = gl(outer)
        assembly[f"rackJoint{side}"] = gl(inner)
        assembly[f"tieRodLength{side}"] = round((outer - inner).length, 5)
        rod_obj = make(f"Steer_TieRod{side}", tie_rod((outer - inner).length), [STEEL, DARK_STEEL, CAST], rods,
                       location=inner, props={"steerMotion": "tierod", "side": side})
        rod_obj.rotation_mode = "QUATERNION"
        rod_obj.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(outer - inner)


def steer_pivots():
    """Empty nodes the wheels and front brakes hang from, turned about each kingpin when steering."""
    for side, members in (("L", ["FL_WheelAssembly"]), ("R", ["FR_Wheel", "FR_BrakeUnit"])):
        pivot = empty(f"F{side}_SteerPivot")
        pivot["steerMotion"] = "knuckle"
        pivot["side"] = side
        for name in members:
            bpy.data.objects[name].parent = pivot


# --- windscreen wipers -------------------------------------------------------------
# One electric motor drives both wipers. A worm on the motor shaft turns a worm wheel about 50 times
# slower; the crank on the wheel goes round and round, and a connecting rod turns that into the
# to-and-fro swing of the driver's spindle (a crank-rocker four-bar linkage). A second link, as long
# as the spindles are apart, makes the passenger's spindle copy it. All the shafts are parallel, at
# right angles to the glass, so the linkage moves in one plane. See docs/WIPER_RIG.md.
#
# The linkage plane is described by (s, t): s across the car (+X, to the left), t up the glass;
# d is the distance out from the glass along its normal.

WIPER_GLASS = cabin_point(-0.87, CABIN_V, 1)  # a point on the windscreen's centre line, near the bottom
_up_glass = (cabin_point(-0.80, CABIN_V, 1) - cabin_point(-0.90, CABIN_V, 1)).normalized()
WU = Vector((1, 0, 0))
WN = WU.cross(_up_glass).normalized()  # out of the glass: forward and up
WT = WN.cross(WU).normalized()  # up the glass
WIPER_ORIGIN = WIPER_GLASS - WT * 0.07  # spindles stand in the scuttle, up through the cowl, just below the glass

WIPER_P1 = (-0.42, 0.0)  # driver's spindle (right-hand drive: the car's right is -X)
WIPER_P2 = (0.06, -0.02)  # passenger's spindle, a little lower so the parked blades do not touch (phase 12: was -0.03)
WIPER_M = (WIPER_P1[0] + 0.26, WIPER_P1[1] - 0.03)  # worm wheel and crank
WIPER_CRANK, WIPER_ROD, WIPER_LEVER = 0.05, 0.26, 0.065  # gives about 100 degrees of sweep
WIPER_WORM_RATIO = 50
WIPER_WHEEL_R = 0.035
D_ARM, D_LEVER, D_CRANK, D_LINK, D_GEAR = 0.03, -0.06, -0.07, -0.05, -0.088
WIPER_ARM_ANGLE = math.radians(3)  # parked arms lie just above level, along the bottom of the glass


def wp(s, t, d=0.0):
    return WIPER_ORIGIN + WU * s + WT * t + WN * d


def wiper_rocker(phi, previous=None):
    """The driver's spindle angle for a crank angle, both in the (s, t) plane. With previous, the
    answer nearest to it, so the linkage never jumps to its other way of assembling."""
    cx, cy = WIPER_M[0] + WIPER_CRANK * math.cos(phi), WIPER_M[1] + WIPER_CRANK * math.sin(phi)
    dx, dy = cx - WIPER_P1[0], cy - WIPER_P1[1]
    d = math.hypot(dx, dy)
    x = (WIPER_LEVER ** 2 - WIPER_ROD ** 2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, WIPER_LEVER ** 2 - x * x))
    ex, ey = dx / d, dy / d
    options = [math.atan2(ey * x + ex * h, ex * x - ey * h), math.atan2(ey * x - ex * h, ex * x + ey * h)]
    if previous is None:
        return options[0]
    return min(options, key=lambda a: abs(math.remainder(a - previous, math.tau)))


def _park():
    """Crank angle where the spindles are at the bottom of their swing: the motor parks there."""
    best, theta = None, None
    for i in range(3600):
        phi = math.tau * i / 3600
        theta = wiper_rocker(phi, theta)
        if best is None or math.remainder(theta - best[1], math.tau) < 0:
            best = (phi, theta)
    return best


WIPER_PHI_PARK, WIPER_THETA_PARK = _park()


def _at(centre, angle, radius):
    return (centre[0] + radius * math.cos(angle), centre[1] + radius * math.sin(angle))


WIPER_PIN = _at(WIPER_M, WIPER_PHI_PARK, WIPER_CRANK)
WIPER_E1 = _at(WIPER_P1, WIPER_THETA_PARK, WIPER_LEVER)
WIPER_E2 = _at(WIPER_P2, WIPER_THETA_PARK, WIPER_LEVER)


def wiper_motor(bm):
    """Motor can and its end cap, lying across the car beside the gearbox: 0 steel, 1 plastic."""
    t = WIPER_M[1] - WIPER_WHEEL_R - 0.009
    sleeve(bm, wp(WIPER_M[0] + 0.04, t, D_GEAR), WU, 0.0, 0.10, 0, 0.032, segments=32)
    sleeve(bm, wp(WIPER_M[0] + 0.04, t, D_GEAR), WU, 0.10, 0.118, 0, 0.026, segments=32, mat_index=1)


def wiper_gearbox(bm):
    """Cast gearbox around the worm and wheel, drawn see-through in the wipers view."""
    sleeve(bm, wp(*WIPER_M, D_GEAR), WN, -0.014, 0.012, 0, WIPER_WHEEL_R + 0.012, segments=40)
    t = WIPER_M[1] - WIPER_WHEEL_R - 0.009
    sleeve(bm, wp(WIPER_M[0] - 0.05, t, D_GEAR), WU, 0.0, 0.09, 0, 0.016, segments=24)


def wiper_worm(bm):
    """The worm on the motor shaft, built about its own origin on the shaft's axis."""
    sleeve(bm, (0, 0, 0), WU, -0.045, 0.10, 0, 0.0035, segments=12)
    radial, out = WN, WU.cross(WN)
    turns, length, radius = 5, 0.04, 0.0075
    steps_ = turns * 24
    tube(bm, [WU * (-length / 2 + length * i / steps_)
              + (radial * math.cos(math.tau * turns * i / steps_) + out * math.sin(math.tau * turns * i / steps_)) * radius
              for i in range(steps_ + 1)], 0.0022, segments=6)
    sleeve(bm, (0, 0, 0), WU, -length / 2, length / 2, 0, 0.0058, segments=16)


def wiper_crank(bm):
    """Worm wheel, its output shaft, and the crank with its ball pin: 0 steel, 1 bronze wheel."""
    centre = wp(*WIPER_M, D_GEAR)
    placed(bm, axis_matrix(centre, WN), lambda: gear(bm, 0.0, 0.0, 0.0, WIPER_WHEEL_R, 0.01, module=0.0014, mat_index=1))
    rod(bm, wp(*WIPER_M, D_GEAR), wp(*WIPER_M, D_CRANK), 0.006, segments=16)
    rod(bm, wp(*WIPER_M, D_CRANK), wp(*WIPER_PIN, D_CRANK), 0.007, segments=12)
    rod(bm, wp(*WIPER_M, D_CRANK - 0.004), wp(*WIPER_M, D_CRANK + 0.004), 0.011, segments=20)
    rod(bm, wp(*WIPER_PIN, D_CRANK - 0.006), wp(*WIPER_PIN, D_CRANK + 0.006), 0.0065, segments=16)


def wiper_rod(length):
    """A link built along +X from its first ball socket: 0 steel, 1 plastic sockets."""
    def build(bm):
        sleeve(bm, (0, 0, 0), WN, -0.007, 0.007, 0, 0.009, segments=16, mat_index=1)
        cylinder(bm, 0.008, length - 0.008, 0.0045, segments=12)
        sleeve(bm, (length, 0, 0), WN, -0.007, 0.007, 0, 0.009, segments=16, mat_index=1)

    return build


def spindle(pivot, end, depth):
    """A spindle shaft, standing out of the scuttle, with its lever and ball stud below: 0 steel."""
    def build(bm):
        rod(bm, wp(*pivot, D_CRANK - 0.008), wp(*pivot, D_ARM - 0.002), 0.006, segments=16)
        rod(bm, wp(*pivot, depth), wp(*end, depth), 0.0055, segments=10)
        rod(bm, wp(*pivot, depth - 0.004), wp(*pivot, depth + 0.004), 0.010, segments=16)
        rod(bm, wp(*end, D_CRANK - 0.006), wp(*end, D_LINK + 0.006), 0.0045, segments=10)

    return build


def wiper_frame(bm):
    """Tubular frame holding both spindle bushes and the motor: 0 primer, 1 bushes."""
    for p in (WIPER_P1, WIPER_P2):
        rod(bm, wp(*p, -0.032), wp(*p, -0.004), 0.013, segments=20, mat_index=1)
    tube(bm, [wp(*WIPER_P1, -0.02), wp(WIPER_M[0], WIPER_P1[1] + 0.02, -0.02), wp(*WIPER_P2, -0.02)], 0.008, segments=10)
    tube(bm, [wp(WIPER_M[0], WIPER_P1[1] + 0.02, -0.02), wp(*WIPER_M, -0.02), wp(*WIPER_M, D_GEAR + 0.014)], 0.008,
         segments=10)


WIPER_DIRECTION = WU * math.cos(WIPER_ARM_ANGLE) + WT * math.sin(WIPER_ARM_ANGLE)  # along the parked arms


def wiper_tip(pivot, arm):
    """Where the blade's saddle sits on the arm's tip."""
    return wp(*pivot, D_ARM) + WIPER_DIRECTION * arm - WN * 0.008


def wiper_arm(pivot, arm):
    """The arm, parked: 0 black. Its blade is a part of its own (phase 12), rocking on the arm's tip."""
    def build(bm):
        base = wp(*pivot, D_ARM)
        rod(bm, wp(*pivot, D_ARM - 0.01), base + WN * 0.006, 0.014, segments=20)  # nut cover
        rod(bm, base, base + WIPER_DIRECTION * 0.06, 0.009, segments=10)
        rod(bm, base + WIPER_DIRECTION * 0.06, wiper_tip(pivot, arm), 0.0055, segments=10)

    return build


def wiper_blade(pivot, arm, blade):
    """Blade frame and its rubber edge, centred on the arm's tip, both in matt black rubber: a second material would cost each
    blade a mesh of its own in the explorer."""
    def build(bm):
        tip = wiper_tip(pivot, arm)
        rod(bm, tip - WIPER_DIRECTION * blade / 2 - WN * 0.008, tip + WIPER_DIRECTION * blade / 2 - WN * 0.008, 0.005, segments=8)
        rod(bm, tip - WIPER_DIRECTION * blade / 2 - WN * 0.016, tip + WIPER_DIRECTION * blade / 2 - WN * 0.016, 0.0028,
            segments=6)

    return build


WIPER_ARMS = (("R", WIPER_P1, 0.50, 0.52), ("L", WIPER_P2, 0.45, 0.42))  # side, spindle, arm and blade lengths (the
# passenger arm was 0.47: its blade's tip passed over the A pillar early in the sweep)
WIPER_LIFT_STEP = math.radians(2.5)


def wiper_lift():
    """How each arm leans on its hinge and each blade rocks on its saddle to keep the rubber on the glass through the sweep.
    The arms turn flat, about their spindles, but the windscreen curves away from that plane: the blades' far ends rose up
    to 38 mm off it. A real arm's spring presses it to the glass and the blade rocks on the arm's tip, so: at every 2.5
    degrees of the sweep, the straight line nearest the gaps along the rubber (sloped as they are, touching the glass at
    the nearest point, 1 mm out) is made of a lean of the arm about its hinge, which lowers the blade in proportion to the
    distance from the hinge, and a rock of the blade about its saddle. The tables go on the parts as `wiperLift` (radians,
    from as built, one per step from parked); WiperRig.tsx applies them."""
    glass_obj = bpy.data.objects["Panel_Windscreen_Glass"]
    verts = [glass_obj.matrix_world @ v.co for v in glass_obj.data.vertices]
    glass_obj.data.calc_loop_triangles()
    glass = BVHTree.FromPolygons(verts, [t.vertices for t in glass_obj.data.loop_triangles])
    theta, top = WIPER_THETA_PARK, 0.0
    for i in range(3601):
        theta = wiper_rocker(WIPER_PHI_PARK + math.tau * i / 3600, theta)
        top = max(top, theta - WIPER_THETA_PARK)
    count = math.ceil(top / WIPER_LIFT_STEP) + 1
    for side, pivot, arm, blade in WIPER_ARMS:
        blade_obj = bpy.data.objects[f"Wiper_Blade{side}"]
        edge = wiper_tip(pivot, arm) - WN * (0.016 + 0.0028)  # the rubber's edge, under the saddle
        points = [edge + WIPER_DIRECTION * blade * (i / 20 - 0.5) for i in range(21)]
        spindle, hinge = wp(*pivot), wp(*pivot, D_ARM)
        lean_axis = WN.cross(WIPER_DIRECTION).normalized()  # a positive turn about it takes the arm's far end to the glass
        leans, rocks = [], []
        for k in range(count):
            turn = Matrix.Rotation(min(k * WIPER_LIFT_STEP, top), 4, WN)
            along = (turn @ WIPER_DIRECTION).normalized()
            h = spindle + turn @ (hinge - spindle)
            rs, gaps = [], []
            for point in points:
                q = spindle + turn @ (point - spindle)
                hit = glass.ray_cast(q + WN * 0.05, -WN, 0.3)
                if hit[0] is not None:
                    rs.append((q - h).dot(along))
                    gaps.append(hit[3] - 0.05)
            if len(rs) < 11:  # parked, the blades lie partly off the glass, along its foot
                leans.append(0.0)
                rocks.append(0.0)
                continue
            mean_r, mean_g = sum(rs) / len(rs), sum(gaps) / len(gaps)
            slope = sum((r - mean_r) * (g - mean_g) for r, g in zip(rs, gaps)) / sum((r - mean_r) ** 2 for r in rs)
            drop = min(g - 0.001 - slope * r for r, g in zip(rs, gaps))  # the line, moved to touch the nearest point
            rock = -drop / arm
            leans.append(slope - rock)
            rocks.append(rock)
        lift = {"step": WIPER_LIFT_STEP, "hinge": gl(hinge - spindle), "axis": gl(lean_axis)}
        bpy.data.objects[f"Wiper_Arm{side}"]["wiperLift"] = json.dumps({**lift, "lean": [round(a, 5) for a in leans]})
        blade_obj["wiperLift"] = json.dumps({**lift, "rock": [round(a, 5) for a in rocks]})
        print(f"WIPER {side}: parked {math.degrees(leans[0]):.2f} and {math.degrees(rocks[0]):.2f}; leans up to {math.degrees(max(map(abs, leans))):.1f} degrees, rocks up to "
              f"{math.degrees(max(map(abs, rocks))):.1f}")


def build_wipers():
    wipers = empty("Wiper_Assembly")
    wipers["wiperLinkage"] = json.dumps({
        "origin": gl(WIPER_ORIGIN), "s": gl(WU), "t": gl(WT), "n": gl(WN),
        "motor": WIPER_M, "driver": WIPER_P1, "passenger": WIPER_P2,
        "crank": WIPER_CRANK, "rod": WIPER_ROD, "lever": WIPER_LEVER,
        "phiPark": round(WIPER_PHI_PARK, 5), "thetaPark": round(WIPER_THETA_PARK, 5),
        "crankDepth": D_CRANK, "linkDepth": D_LINK, "wormRatio": WIPER_WORM_RATIO,
    })
    turn = {"axis": gl(WN)}
    motor = child_group("Wiper_MotorUnit", wipers)
    make("Wiper_Motor", wiper_motor, [DARK_STEEL, PLASTIC], motor, bevel=0.002)
    make("Wiper_Gearbox", wiper_gearbox, [CAST], motor, bevel=0.002)
    worm_at = wp(WIPER_M[0], WIPER_M[1] - WIPER_WHEEL_R - 0.009, D_GEAR)
    make("Wiper_Worm", wiper_worm, [STEEL], motor, location=worm_at,
         props={"wiperMotion": "worm", "axis": gl(WU)})
    make("Wiper_Crank", wiper_crank, [STEEL, BRONZE], motor, pivot=wp(*WIPER_M), props={"wiperMotion": "crank", **turn})

    linkage = child_group("Wiper_Linkage", wipers)
    make("Wiper_Frame", wiper_frame, [FRAME, RUBBER], linkage)
    for name, start, end, depth, motion in (("Wiper_ConnectingRod", WIPER_PIN, WIPER_E1, D_CRANK, "rod"),
                                            ("Wiper_TandemLink", WIPER_E1, WIPER_E2, D_LINK, "link")):
        a, b = wp(*start, depth), wp(*end, depth)
        obj = make(name, wiper_rod((b - a).length), [STEEL, PLASTIC], linkage, location=a,
                   props={"wiperMotion": motion})
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(b - a)
    make("Wiper_SpindleR", spindle(WIPER_P1, WIPER_E1, D_LEVER), [STEEL], linkage, pivot=wp(*WIPER_P1),
         props={"wiperMotion": "spindle", **turn})
    make("Wiper_SpindleL", spindle(WIPER_P2, WIPER_E2, D_LINK), [STEEL], linkage, pivot=wp(*WIPER_P2),
         props={"wiperMotion": "spindle", **turn})
    for side, pivot, arm, blade in WIPER_ARMS:
        arm_obj = make(f"Wiper_Arm{side}", wiper_arm(pivot, arm), [PLASTIC], wipers, pivot=wp(*pivot),
                       props={"wiperMotion": "spindle", **turn})
        tip = wiper_tip(pivot, arm)
        blade_obj = make(f"Wiper_Blade{side}", wiper_blade(pivot, arm, blade), [RUBBER], arm_obj, pivot=tip,
                         props={"wiperMotion": "blade"})
        blade_obj.location = tip - wp(*pivot)  # in the arm's frame


# --- fuel system -------------------------------------------------------------------
# A saddle tank under the rear seat, its two halves joined over the exhaust. A pump in the left half
# sends petrol forward under the floor, through the filter, and up the bulkhead to the fuel rail.
# Returnless: the pressure regulator sits with the pump, so only one pipe runs to the engine.

TANK_Y = (0.70, 0.98)
TANK_Z = (0.13, 0.30)
LOBES = ((0.07, 0.52), (-0.52, -0.05))
PUMP_X, PUMP_Y = 0.30, 0.84
FUEL_LEVEL = 0.6  # share of the tank's depth that is full
FILLER_CAP = Vector((-(side_x(FILLER_Y, FILLER_Z) - 0.032), FILLER_Y, FILLER_Z))
RAIL_FEED = Vector((CYLINDERS[-1] + 0.09, RAIL_Y - 0.03, RAIL_Z - 0.04))  # end of the fuel rail's feed stub
FILTER_Y = (0.24, 0.36)
FUEL_LINE_X, FUEL_LINE_Z = 0.30, 0.20

FUEL_FEED = [
    (PUMP_X + 0.03, PUMP_Y, TANK_Z[1] + 0.03), (PUMP_X + 0.03, 0.64, TANK_Z[1] + 0.03),
    (FUEL_LINE_X, 0.60, FUEL_LINE_Z), (FUEL_LINE_X, FILTER_Y[1] + 0.03, FUEL_LINE_Z),
    (FUEL_LINE_X, FILTER_Y[0] - 0.03, FUEL_LINE_Z),  # through the filter
    (FUEL_LINE_X, -0.90, FUEL_LINE_Z), (FUEL_LINE_X, -0.975, 0.26), (FUEL_LINE_X, -0.975, 0.76),
    (0.26, -1.30, 0.78), (0.20, -1.45, 0.77), tuple(RAIL_FEED),
]


def tank_shell(bm):
    for x0, x1 in LOBES:
        box(bm, (x0, TANK_Y[0], TANK_Z[0]), (x1, TANK_Y[1], TANK_Z[1]))
    box(bm, (LOBES[1][1] - 0.01, TANK_Y[0], 0.24), (LOBES[0][0] + 0.01, TANK_Y[1], TANK_Z[1]))  # bridge over the exhaust
    for y in (TANK_Y[0] + 0.03, TANK_Y[1] - 0.03):  # steel straps holding it up to the floor
        box(bm, (-0.535, y - 0.012, TANK_Z[0] - 0.006), (0.535, y + 0.012, TANK_Z[0] - 0.002), 1)


def petrol(bm):
    top = TANK_Z[0] + 0.005 + (TANK_Z[1] - TANK_Z[0] - 0.01) * FUEL_LEVEL
    for x0, x1 in LOBES:
        box(bm, (x0 + 0.005, TANK_Y[0] + 0.005, TANK_Z[0] + 0.005), (x1 - 0.005, TANK_Y[1] - 0.005, top))


def pump_module(bm):
    """In-tank pump with its strainer, regulator and fuel-level float: 0 plastic, 1 steel, 2 float."""
    rod(bm, (PUMP_X, PUMP_Y, TANK_Z[0] + 0.012), (PUMP_X, PUMP_Y, TANK_Z[1] - 0.005), 0.045, segments=32)  # reservoir
    rod(bm, (PUMP_X, PUMP_Y, TANK_Z[1] - 0.004), (PUMP_X, PUMP_Y, TANK_Z[1] + 0.012), 0.07, segments=40)  # flange
    rod(bm, (PUMP_X + 0.03, PUMP_Y, TANK_Z[1] + 0.012), (PUMP_X + 0.03, PUMP_Y, TANK_Z[1] + 0.035), 0.006, mat_index=1)
    rod(bm, (PUMP_X - 0.025, PUMP_Y, TANK_Z[1] + 0.012), (PUMP_X - 0.025, PUMP_Y, TANK_Z[1] + 0.028), 0.012)  # plug
    pivot = Vector((PUMP_X + 0.045, PUMP_Y, TANK_Z[0] + 0.09))
    float_at = Vector((PUMP_X + 0.16, PUMP_Y, TANK_Z[0] + 0.005 + (TANK_Z[1] - TANK_Z[0]) * FUEL_LEVEL - 0.008))
    rod(bm, pivot, float_at, 0.0018, segments=6, mat_index=1)
    rod(bm, float_at - Vector((0.02, 0, 0)), float_at + Vector((0.02, 0, 0)), 0.011, segments=16, mat_index=2)


def fuel_filter(bm):
    rod(bm, (FUEL_LINE_X, FILTER_Y[1], FUEL_LINE_Z), (FUEL_LINE_X, FILTER_Y[0], FUEL_LINE_Z), 0.03, segments=28)
    for y in FILTER_Y:
        rod(bm, (FUEL_LINE_X, y - 0.004, FUEL_LINE_Z), (FUEL_LINE_X, y + 0.004, FUEL_LINE_Z), 0.033, segments=28,
            mat_index=1)


def fuel_lines(bm):
    tube(bm, FUEL_FEED, 0.005, segments=10)
    for y in (-0.6, -0.1, 0.45):  # clips to the floor
        box(bm, (FUEL_LINE_X - 0.012, y - 0.008, FUEL_LINE_Z + 0.004), (FUEL_LINE_X + 0.012, y + 0.008, 0.222), 1)


# The filler pipe's way from the cap down to the tank, outside the cabin and the rear door: down behind the quarter 50 mm
# inside the skin (clear of the boot's lining), through the wheelhouse's wall into the gap in front of the tyre, low enough
# that the tyre clears it at full bump, and under the trailing arm's front pivot, behind the sill, into the tank's side.
def _inside_skin(y, z):
    return (-(side_x(y, z) - 0.05), y, z)


FILLER_PATH = [(-0.52, 0.935, 0.235), (-0.62, 0.94, 0.228), (-0.72, 0.94, 0.228), (-0.775, 0.938, 0.245), (-0.78, 0.936, 0.33),
               (-0.785, 0.942, 0.45), (-0.795, 1.00, 0.575), _inside_skin(1.065, 0.69), _inside_skin(1.12, 0.77),
               _inside_skin(1.175, 0.805)]


def filler_neck(bm):
    """Filler pipe from the cap on the right rear quarter down in front of the rear wheel into the right half of the
    tank: 0 steel, 1 cap."""
    out = Vector((-1, 0, 0))
    tube(bm, FILLER_PATH + [FILLER_CAP - out * 0.018, FILLER_CAP - out * 0.008], 0.016, segments=16)
    rod(bm, FILLER_CAP - out * 0.022, FILLER_CAP + out * 0.004, 0.028, segments=24, mat_index=1)
    vent = [Vector(p) + Vector((-0.018, 0.0, -0.016)) for p in FILLER_PATH]  # the vent pipe alongside, under and outside it
    tube(bm, vent + [FILLER_CAP + Vector((0.028, -0.03, 0.02))], 0.005, segments=8)


def build_fuel_system():
    fuel = empty("Fuel_Assembly")
    tank = child_group("Fuel_Tank", fuel)
    make("Fuel_TankShell", tank_shell, [PLASTIC, FRAME], tank, bevel=0.008)
    make("Fuel_Petrol", petrol, [PETROL], tank, bevel=0.003)
    make("Fuel_PumpModule", pump_module, [PLASTIC, STEEL, YELLOW], fuel, bevel=0.002)
    make("Fuel_Filter", fuel_filter, [DARK_STEEL, STEEL], fuel, bevel=0.002)
    lines = make("Fuel_Lines", fuel_lines, [ALLOY, PLASTIC], fuel)
    lines["fuelPipes"] = json.dumps({"feed": {"points": [gl(Vector(p)) for p in FUEL_FEED]}})
    make("Fuel_FillerNeck", filler_neck, [STEEL, PLASTIC], fuel, bevel=0.001)


# --- air conditioning ------------------------------------------------------------------
# A vapour-compression loop. The belt turns the compressor's pulley all the time; an electromagnet
# clutches it to the shaft when cooling is wanted. Inside, a tilted swashplate on the shaft drives five
# pistons to and fro. Hot high-pressure gas goes to the condenser in front of the radiator, gives up its
# heat and turns liquid; it passes the receiver-drier and runs back to the expansion valve on the
# bulkhead, where it drops to low pressure and boils in the evaporator behind the dashboard, taking heat
# from the air the blower pushes through it. Cool low-pressure gas returns to the compressor.
# See docs/AC_RIG.md.

AC_X0, AC_X1 = -0.19, -0.04  # compressor body, from behind the pulley towards the gearbox end
AC_BODY_R = 0.058
AC_AXIS = Vector((XA, AC_Y, AC_Z))
SWASH_X, SWASH_TILT = -0.135, math.radians(15)
PISTON_R, PISTONS = 0.034, 5  # pitch radius and number of pistons
PISTON_X = -0.085  # piston centres at mid-stroke
CLUTCH_GAP = 0.002  # gap between the clutch plate and the pulley face, drawn about four times real size
SUCTION_PORT = Vector((-0.12, AC_Y, AC_Z + AC_BODY_R))
DISCHARGE_PORT = Vector((-0.08, AC_Y - AC_BODY_R, AC_Z))

CONDENSER_Y = -1.826
CONDENSER_X, CONDENSER_Z = 0.40, (0.37, 0.65)
DRIER = Vector((0.46, -1.80, 0.38))
TXV = Vector((0.13, -0.95, 0.68))  # expansion valve, on the bulkhead
EVAP_X, EVAP_Y, EVAP_Z = (-0.02, 0.26), (-0.875, -0.845), (0.50, 0.70)
BLOWER = Vector((0.37, -0.83, 0.60))
VENT = Vector((0.12, -0.69, 0.79))

CONDENSER_ROWS = [0.63, 0.57, 0.51, 0.45, 0.39]
EVAP_ROWS = [0.68, 0.64, 0.60, 0.56, 0.52]


def serpentine(xs, rows, y):
    points = []
    for k, z in enumerate(rows):
        a, b = xs if k % 2 == 0 else xs[::-1]
        points += [(a, y, z), (b, y, z)]
    return points


# Each section of the loop, in the direction the refrigerant flows: (state, points).
AC_PIPES = {
    "discharge": ("hot gas", [
        DISCHARGE_PORT, (-0.08, -1.72, 0.30), (-0.30, -1.865, 0.30), (-0.44, -1.865, 0.33), (-0.44, -1.865, 0.62),
        (-0.415, CONDENSER_Y, 0.63)]),
    "condenser": ("condensing", serpentine((-0.40, 0.40), CONDENSER_ROWS, CONDENSER_Y) + [
        (0.43, CONDENSER_Y, 0.39), (DRIER.x, DRIER.y, 0.40), (DRIER.x, DRIER.y, 0.58)]),
    "liquid": ("liquid", [
        (DRIER.x, DRIER.y, 0.58), (DRIER.x, DRIER.y, 0.77), (0.50, -1.62, 0.77), (0.50, -1.00, 0.77), (0.50, -0.94, 0.77),
        (0.45, -0.94, 0.70), (TXV.x + 0.03, -0.94, 0.70)]),
    "evaporator": ("boiling", [(TXV.x - 0.02, TXV.y, 0.70), (TXV.x - 0.02, -0.86, 0.70)]
                   + serpentine(EVAP_X, EVAP_ROWS, -0.86)
                   + [(0.28, -0.86, 0.52), (0.28, -0.89, 0.66), (TXV.x + 0.01, -0.89, 0.66), (TXV.x + 0.01, TXV.y, 0.66)]),
    "suction": ("cool gas", [
        (TXV.x - 0.03, -0.96, 0.66), (-0.25, -0.96, 0.66), (-0.25, -1.25, 0.76), (-0.25, -1.45, 0.76),
        (-0.25, -1.62, 0.62), (-0.25, -1.66, 0.50), (-0.25, -1.66, 0.45), (-0.12, -1.66, 0.45), (-0.12, -1.60, 0.40),
        SUCTION_PORT]),
}

# Air through the heater box: in from the scuttle, through the blower and the evaporator, then either
# over the heater core or through it, as the blend door decides, and out of the vents.
AIR_PATHS = {}
MIX = (0.12, -0.762, 0.735)  # where the two streams meet, under the duct to the face vents
for k, dx in enumerate((-0.07, 0.0, 0.07)):
    x, z = 0.12 + dx * 1.5, 0.60 + dx
    AIR_PATHS[f"in{k}"] = ("in", [(BLOWER.x + dx * 0.4, -0.95, 0.86), (BLOWER.x + dx * 0.4, -0.88, 0.70), BLOWER + Vector((dx * 0.4, 0, 0.03)),
                                  (0.30, -0.895, z), (x, -0.895, z)])
    AIR_PATHS[f"evap{k}"] = ("cooled", [(x, -0.895, z), (x, -0.83, z)])
    AIR_PATHS[f"over{k}"] = ("over", [(x, -0.83, z), (x, -0.826, 0.675), (x, -0.79, 0.69 + dx * 0.2), (MIX[0] + dx, MIX[1], MIX[2])])
    AIR_PATHS[f"through{k}"] = ("through", [(x, -0.83, z), (x, -0.822, 0.567 + dx * 0.5), (x, -0.768, 0.567 + dx * 0.5),
                                            (x, -0.762, 0.66), (MIX[0] + dx, MIX[1], MIX[2])])
    AIR_PATHS[f"out{k}"] = ("out", [(MIX[0] + dx, MIX[1], MIX[2]), (0.12 + dx, -0.76, 0.77), VENT + Vector((dx, 0, 0)),
                                    VENT + Vector((dx * 2, 0.30, 0.06))])


def ac_body(bm):
    """Compressor casing, mounting ears and the two ports: 0 cast, 1 steel fittings, 2 coil."""
    tube_x(bm, AC_X0, AC_X1, 0.0, AC_BODY_R, AC_Y, AC_Z, segments=40)
    tube_x(bm, AC_X0 - 0.004, AC_X0 + 0.010, 0.0, AC_BODY_R + 0.004, AC_Y, AC_Z, segments=40)
    tube_x(bm, AC_X1 - 0.012, AC_X1, 0.0, AC_BODY_R + 0.004, AC_Y, AC_Z, segments=40)
    for dz in (-1, 1):  # ears bolted to the engine
        box(bm, (AC_X0 + 0.02, AC_Y + 0.03, AC_Z + dz * 0.045 - 0.01), (AC_X1 - 0.02, CRANK_Y - 0.092, AC_Z + dz * 0.045 + 0.01))
    rod(bm, SUCTION_PORT - Vector((0, 0, 0.004)), SUCTION_PORT + Vector((0, 0, 0.018)), 0.013, segments=16, mat_index=1)
    rod(bm, DISCHARGE_PORT + Vector((0, 0.004, 0)), DISCHARGE_PORT - Vector((0, 0.018, 0)), 0.011, segments=16, mat_index=1)


def ac_coil(bm):
    tube_x(bm, AC_X0 - 0.010, AC_X0 - 0.001, 0.028, 0.046, AC_Y, AC_Z, segments=40)


def ac_pulley(bm):
    """Six-rib pulley on its own bearing: it turns whenever the engine does."""
    x = XA
    tube_x(bm, x - 0.011, x + 0.011, 0.047, AC_PULLEY_R - 0.003, AC_Y, AC_Z, segments=56)
    for k in range(6):
        xr = x - 0.0085 + 0.0034 * k
        tube_x(bm, xr - 0.0011, xr + 0.0011, AC_PULLEY_R - 0.003, AC_PULLEY_R, AC_Y, AC_Z, segments=56)
    tube_x(bm, x - 0.011, x - 0.008, 0.020, 0.047, AC_Y, AC_Z, segments=48)  # friction face
    for k in range(6):  # slots, so it can be seen turning
        a = math.tau * k / 6
        box(bm, (x - 0.0115, AC_Y + 0.033 * math.cos(a) - 0.004, AC_Z + 0.033 * math.sin(a) - 0.004),
            (x - 0.0105, AC_Y + 0.033 * math.cos(a) + 0.004, AC_Z + 0.033 * math.sin(a) + 0.004))


def ac_clutch_plate(bm):
    """Armature plate on the shaft's hub, a small gap in front of the pulley: 0 steel, 1 springs."""
    x = XA - 0.011 - CLUTCH_GAP
    tube_x(bm, x - 0.004, x, 0.012, 0.046, AC_Y, AC_Z, segments=48)
    tube_x(bm, x - 0.016, x - 0.004, 0.0, 0.014, AC_Y, AC_Z, segments=6)  # hub nut
    for k in range(3):
        a = math.tau * k / 3 + 0.4
        box(bm, (x - 0.007, AC_Y + 0.024 * math.cos(a) - 0.009, AC_Z + 0.024 * math.sin(a) - 0.004),
            (x - 0.004, AC_Y + 0.024 * math.cos(a) + 0.009, AC_Z + 0.024 * math.sin(a) + 0.004), 1)


def ac_swashplate(bm):
    """Shaft and the tilted swashplate on it."""
    tube_x(bm, XA - 0.008, AC_X1 - 0.014, 0.0, 0.0075, AC_Y, AC_Z, segments=16)
    tilt = Matrix.Translation((SWASH_X, AC_Y, AC_Z)) @ Matrix.Rotation(SWASH_TILT, 4, "Z")
    placed(bm, tilt, lambda: cylinder(bm, -0.003, 0.003, PISTON_R + 0.012, segments=48))
    tube_x(bm, SWASH_X - 0.012, SWASH_X + 0.012, 0.0, 0.013, AC_Y, AC_Z, segments=20)


def piston_centre(i):
    a = math.tau * i / PISTONS
    return Vector((PISTON_X, AC_Y + PISTON_R * math.cos(a), AC_Z + PISTON_R * math.sin(a))), a


def ac_piston(i):
    """A piston, its rod back to the swashplate and the shoe that slides on it: 0 alloy, 1 steel."""
    centre, _ = piston_centre(i)

    def build(bm):
        cylinder(bm, centre.x - 0.012, centre.x + 0.012, 0.0095, centre.y, centre.z, segments=20)
        cylinder(bm, SWASH_X + 0.006, centre.x - 0.012, 0.003, centre.y, centre.z, segments=10, mat_index=1)
        cylinder(bm, SWASH_X + 0.003, SWASH_X + 0.008, 0.006, centre.y, centre.z, segments=14, mat_index=1)

    return build


def condenser(bm):
    """Core of flat tubes and fins, with a header tank at each side: 0 alloy, 1 fins."""
    z0, z1 = CONDENSER_Z
    box(bm, (-CONDENSER_X, CONDENSER_Y - 0.008, z0), (CONDENSER_X, CONDENSER_Y + 0.008, z1), 1)
    for z in CONDENSER_ROWS:
        box(bm, (-CONDENSER_X, CONDENSER_Y - 0.009, z - 0.004), (CONDENSER_X, CONDENSER_Y + 0.009, z + 0.004))
    for x in (-CONDENSER_X - 0.015, CONDENSER_X + 0.015):
        rod(bm, (x, CONDENSER_Y, z0 - 0.01), (x, CONDENSER_Y, z1 + 0.01), 0.016, segments=20)


def receiver_drier(bm):
    """Canister of desiccant that soaks up moisture and holds spare liquid: 0 steel, 1 sight glass."""
    rod(bm, DRIER, DRIER + Vector((0, 0, 0.20)), 0.026, segments=28)
    rod(bm, DRIER + Vector((0, 0, 0.20)), DRIER + Vector((0, 0, 0.21)), 0.02, segments=28, mat_index=1)


def expansion_valve(bm):
    """Block valve: a small hole meters the liquid in; a capsule senses the outlet and sets the opening.
    0 alloy, 1 capsule."""
    box(bm, TXV - Vector((0.035, 0.015, 0.035)), TXV + Vector((0.035, 0.015, 0.035)))
    rod(bm, TXV + Vector((0.0, -0.015, 0.0)), TXV + Vector((0.0, -0.035, 0.0)), 0.017, segments=24, mat_index=1)


def evaporator(bm):
    box(bm, (EVAP_X[0], EVAP_Y[0], EVAP_Z[0]), (EVAP_X[1], EVAP_Y[1], EVAP_Z[1]), 1)
    for z in EVAP_ROWS:
        box(bm, (EVAP_X[0], -0.866, z - 0.006), (EVAP_X[1], -0.854, z + 0.006))


def hvac_case(bm):
    """The heater box behind the dashboard, with its fresh-air inlet and the duct up to the vents."""
    box(bm, (-0.06, -0.905, 0.47), (0.45, -0.75, 0.74))
    box(bm, (BLOWER.x - 0.05, -0.97, 0.74), (BLOWER.x + 0.05, -0.90, 0.88))  # air inlet from the scuttle
    box(bm, (0.02, -0.80, 0.74), (0.22, -0.72, 0.80))  # duct to the face vents
    box(bm, (VENT.x - 0.12, VENT.y - 0.02, VENT.z - 0.03), (VENT.x + 0.12, VENT.y + 0.005, VENT.z + 0.03))


def blower(bm):
    """Squirrel-cage blower wheel, about a vertical axis: 0 plastic, 1 motor."""
    for k in range(36):
        a = math.tau * k / 36
        p = BLOWER + Vector((0.05 * math.cos(a), 0.05 * math.sin(a), 0))
        box(bm, p - Vector((0.002, 0.002, 0.035)), p + Vector((0.002, 0.002, 0.035)))
    rod(bm, BLOWER - Vector((0, 0, 0.035)), BLOWER - Vector((0, 0, 0.031)), 0.052, segments=36)
    rod(bm, BLOWER - Vector((0, 0, 0.09)), BLOWER - Vector((0, 0, 0.035)), 0.03, segments=24, mat_index=1)


HEATER_X, HEATER_Y, HEATER_Z = (-0.025, 0.22), (-0.80, -0.775), (0.52, 0.615)
HEATER_TANK_X = HEATER_X[0] - 0.010
HEATER_IN_Z, HEATER_OUT_Z = 0.60, 0.535
BLEND_TRAVEL = 0.10  # the blend door slides up this far, from covering the heater core to covering the way over it


def heater_core(bm):
    """A small radiator behind the evaporator, fed with hot coolant from the engine: 0 alloy, 1 fins."""
    y0, y1 = HEATER_Y
    box(bm, (HEATER_X[0], y0, HEATER_Z[0]), (HEATER_X[1], y1, HEATER_Z[1]), 1)
    for z in (HEATER_IN_Z, (HEATER_IN_Z + HEATER_OUT_Z) / 2, HEATER_OUT_Z):
        box(bm, (HEATER_X[0], y0 - 0.001, z - 0.004), (HEATER_X[1], y1 + 0.001, z + 0.004))
    for x in (HEATER_TANK_X, HEATER_X[1] + 0.010):
        rod(bm, (x, (y0 + y1) / 2, HEATER_Z[0] - 0.005), (x, (y0 + y1) / 2, HEATER_Z[1] + 0.005), 0.012, segments=16)
    for z in (HEATER_IN_Z, HEATER_OUT_Z):  # pipes forward through the bulkhead
        rod(bm, (HEATER_TANK_X, (y0 + y1) / 2, z), (HEATER_TANK_X, -0.94, z), 0.008, segments=16)


def blend_door(bm):
    """Sliding door, shown at full cold, covering the heater core's face so all the air goes over it."""
    box(bm, (HEATER_X[0] + 0.004, -0.815, HEATER_Z[0]), (HEATER_X[1] - 0.004, -0.809, HEATER_Z[1] + 0.002))


HEATER_FEED = [(HEATER_TANK_X, -0.94, HEATER_IN_Z), (HEATER_TANK_X, -0.99, HEATER_IN_Z), (0.08, -1.05, 0.66),
               (0.18, -1.15, 0.74), (0.19, -1.33, 0.75), (HEATER_STUB.x + 0.01, THERMO_Y + 0.01, HEATER_STUB.z + 0.01),
               tuple(HEATER_STUB)]
LOWER_HOSE = [(-0.33, -1.725, 0.345), (-0.30, -1.66, 0.39), (-0.24, -1.53, 0.42), (-0.17, -1.50, 0.41),
              (-0.12, CRANK_Y - 0.112, 0.40)]
HEATER_RETURN = [(HEATER_TANK_X, -0.94, HEATER_OUT_Z), (HEATER_TANK_X, -0.95, 0.50), (-0.06, -0.953, 0.43),
                 (-0.30, -0.953, 0.43), (-0.33, -1.00, 0.46), (-0.33, -1.50, 0.47), (-0.31, -1.62, 0.42), LOWER_HOSE[1]]


def heater_hoses(bm):
    """Feed from the thermostat housing to the heater core, and return to the lower radiator hose."""
    tube(bm, HEATER_FEED, 0.0095, segments=12)
    tube(bm, HEATER_RETURN, 0.0095, segments=12)
    for p in (HEATER_FEED[0], HEATER_RETURN[0]):  # clamps at the bulkhead
        sleeve(bm, p, (0, -1, 0), 0.006, 0.012, 0.0095, 0.012, segments=16, mat_index=1)


# Coolant routes for the cooling view, in the direction it flows: (role, points). The engine's own
# passages (the water jacket round the cylinders and through the head, the bypass and the pump's
# inlet) run inside the castings; the rest follow the hoses.
PUMP_EYE = (-0.172, WP_Y, WP_Z)
JACKET_IN = (X_FRONT + 0.012, CRANK_Y - 0.055, 0.575)
THERMO_IN = (X_REAR + 0.004, THERMO_Y, THERMO_Z)
COOL_PIPES = {
    "pump": ("engine", [PUMP_EYE, (-0.16, -1.44, 0.585), JACKET_IN]),
    "jacketFront": ("engine", [JACKET_IN, (X_REAR - 0.012, CRANK_Y - 0.055, 0.575), (X_REAR - 0.012, -1.40, 0.665), THERMO_IN]),
    "jacketRear": ("engine", [JACKET_IN, (X_FRONT + 0.012, CRANK_Y + 0.05, 0.56), (X_REAR - 0.012, CRANK_Y + 0.05, 0.56),
                              (X_REAR - 0.012, CRANK_Y + 0.02, 0.665), THERMO_IN]),
    "head": ("engine", [JACKET_IN, (X_FRONT + 0.012, -1.405, 0.666), (X_REAR - 0.004, -1.405, 0.666), THERMO_IN]),
    "bypass": ("bypass", [THERMO_IN, (X_REAR - 0.01, -1.42, 0.625), (-0.12, -1.42, 0.625), (-0.16, -1.455, 0.60), PUMP_EYE]),
    "upper": ("upper", [(THERMO_SEAT, THERMO_Y, THERMO_Z), (X_REAR + 0.042, THERMO_Y, THERMO_Z),
                        (X_REAR + 0.052, THERMO_Y - 0.012, THERMO_Z + 0.008), (X_REAR + 0.064, CRANK_Y - 0.052, 0.688),
                        (0.24, -1.44, 0.70), (0.30, -1.56, 0.705), (0.33, -1.68, 0.69), (0.33, -1.725, 0.675),
                        (0.33, -1.775, 0.675)]),
    "radTop": ("radTop", [(0.33, -1.775, 0.675), (-0.40, -1.775, 0.675)]),
    "radTopRight": ("radTop", [(0.33, -1.775, 0.675), (0.40, -1.775, 0.675)]),
    "radBottom": ("radBottom", [(0.40, -1.775, 0.345), (-0.33, -1.775, 0.345), (-0.33, -1.752, 0.345)]),
    "lower": ("lower", [(-0.33, -1.752, 0.345)] + LOWER_HOSE + [(-0.145, -1.47, 0.47), PUMP_EYE]),
    "heaterFeed": ("heaterFeed", [THERMO_IN, (X_REAR + 0.016, THERMO_Y, THERMO_Z + 0.02)]
                   + HEATER_FEED[::-1] +[(HEATER_TANK_X, (HEATER_Y[0] + HEATER_Y[1]) / 2, HEATER_IN_Z)]),
    "heaterCore": ("heaterCore", [(HEATER_TANK_X, -0.7875, HEATER_IN_Z), (HEATER_X[1] + 0.01, -0.7875, HEATER_IN_Z),
                                  (HEATER_X[1] + 0.01, -0.7875, HEATER_OUT_Z), (HEATER_TANK_X, -0.7875, HEATER_OUT_Z)]),
    "heaterReturn": ("heaterReturn", [(HEATER_TANK_X, (HEATER_Y[0] + HEATER_Y[1]) / 2, HEATER_OUT_Z)] + HEATER_RETURN),
}
for k, x in enumerate((-0.32, -0.16, 0.0, 0.16, 0.32)):  # down the radiator's tubes, in three stretches
    for part, (z0, z1) in enumerate(((0.675, 0.565), (0.565, 0.455), (0.455, 0.345))):
        COOL_PIPES[f"radCore{k}{part}"] = (f"radCore{part}", [(x, -1.775, z0), (x, -1.775, z1)])
# Air through the grille, the condenser and the radiator, and out past the fans.
COOL_AIR = {}
for i, (x, z) in enumerate((x, z) for x in (-0.30, -0.10, 0.10, 0.30) for z in (0.42, 0.58)):
    COOL_AIR[f"in{i}"] = ("in", [(x, -2.08, z), (x, -1.80, z)])
    COOL_AIR[f"out{i}"] = ("out", [(x, -1.75, z), (x * 0.8, -1.56, z + 0.02)])


def cool_rig():
    return json.dumps({
        "pipes": {name: {"role": role, "points": [gl(Vector(p)) for p in points]} for name, (role, points) in COOL_PIPES.items()},
        "air": {name: {"side": side, "points": [gl(Vector(p)) for p in points]} for name, (side, points) in COOL_AIR.items()},
        "pumpRatio": round(CRANK_PULLEY_R / WP_PULLEY_R, 5),
    })


def ac_lines(bm):
    """High side thin, low side thick: the suction gas takes up far more room."""
    for name, (_, points) in AC_PIPES.items():
        if name in ("condenser", "evaporator"):
            continue
        tube(bm, points, 0.0045 if name in ("discharge", "liquid") else 0.0075, segments=10)
    for at, mat in ((Vector((0.50, -1.30, 0.77)), 1), (Vector((-0.25, -1.35, 0.76)), 2)):  # service ports, H red, L blue
        rod(bm, at, at + Vector((0, 0, 0.03)), 0.008, segments=12)
        rod(bm, at + Vector((0, 0, 0.03)), at + Vector((0, 0, 0.042)), 0.0095, segments=16, mat_index=mat)


def build_air_conditioning():
    ac = empty("AC_Assembly")
    ac["acRig"] = json.dumps({
        "pipes": {name: {"state": state, "points": [gl(Vector(p)) for p in points]} for name, (state, points) in AC_PIPES.items()},
        "air": {name: {"side": side, "points": [gl(Vector(p)) for p in points]} for name, (side, points) in AIR_PATHS.items()},
        "pulleyRatio": round(CRANK_PULLEY_R / AC_PULLEY_R, 5),
    })
    axis = gl(Vector((1, 0, 0)))
    comp = child_group("AC_Compressor", ac)
    make("AC_CompressorBody", ac_body, [CAST, STEEL], comp, bevel=0.002)
    make("AC_ClutchCoil", ac_coil, [BRONZE], comp)
    make("AC_Pulley", ac_pulley, [DARK_STEEL], comp, pivot=AC_AXIS, props={"acMotion": "pulley", "axis": axis})
    make("AC_ClutchPlate", ac_clutch_plate, [STEEL, SPRING], comp, pivot=AC_AXIS,
         props={"acMotion": "clutch", "axis": axis, "travel": CLUTCH_GAP})
    make("AC_Swashplate", ac_swashplate, [STEEL], comp, pivot=AC_AXIS, props={"acMotion": "shaft", "axis": axis})
    stroke = PISTON_R * math.tan(SWASH_TILT)  # half the stroke
    for i in range(PISTONS):
        _, angle = piston_centre(i)
        make(f"AC_Piston{i + 1}", ac_piston(i), [ALLOY, STEEL], comp,
             props={"acMotion": "piston", "axis": axis, "phase": round(angle, 5), "amplitude": round(stroke, 5)})
    make("AC_Condenser", condenser, [ALLOY, CAST], ac, bevel=0.001)
    make("AC_ReceiverDrier", receiver_drier, [DARK_STEEL, GLASS], ac, bevel=0.002)
    make("AC_ExpansionValve", expansion_valve, [CAST, STEEL], ac, bevel=0.002)
    box_ = child_group("AC_HVACBox", ac)
    make("AC_HVACCase", hvac_case, [PLASTIC], box_, bevel=0.004)
    make("AC_Evaporator", evaporator, [ALLOY, CAST], box_, bevel=0.001)
    make("AC_Blower", blower, [PLASTIC, DARK_STEEL], box_, pivot=BLOWER,
         props={"acMotion": "blower", "axis": gl(Vector((0, 0, 1)))})
    make("AC_HeaterCore", heater_core, [ALLOY, CAST], box_, bevel=0.001)
    make("AC_BlendDoor", blend_door, [YELLOW], box_, bevel=0.001,
         props={"acMotion": "blend", "axis": gl(Vector((0, 0, 1))), "travel": BLEND_TRAVEL})
    make("AC_Lines", ac_lines, [ALLOY, RED, BLUE], ac)


# --- preview renders -------------------------------------------------------------

def render(path, camera_position, target, lens=60):
    scene = bpy.context.scene
    camera = bpy.data.cameras.new("PreviewCamera")
    camera.lens = lens
    obj = bpy.data.objects.new("PreviewCamera", camera)
    scene.collection.objects.link(obj)
    obj.location = camera_position
    obj.rotation_euler = (Vector(target) - Vector(camera_position)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = obj
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 1200, 800
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(obj)


cabin.use(globals())
cockpit.use(globals())
build_body()
detailed_wheel()
corner_wheel("FR", -TRACK_X, -AXLE_Y)
corner_wheel("RL", TRACK_X, AXLE_Y)
corner_wheel("RR", -TRACK_X, AXLE_Y)
build_chassis()
build_steering()
steer_pivots()
build_wipers()
build_fuel_system()
build_air_conditioning()
bpy.context.view_layer.update()
check_bonnet()
check_outline()
check_tyres()
check_cabin()
wiper_lift()

output = PACK / "model.glb"
output.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(output), export_format="GLB", export_yup=True, export_apply=True, export_extras=True
)
bpy.context.view_layer.update()
triangles = sum(
    sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH"
)
print(f"EXPORTED {output} triangles={triangles} bytes={output.stat().st_size}")

if "--render" in sys.argv:
    previews = PACK / "blender" / "previews"
    # The finished car is painted all over; the steel grades only show with the structure on its own.
    grades = {m: tuple(m.diffuse_color) for m in (MILD, HSS, AHSS, UHSS)}
    for m in grades:
        m.diffuse_color = PAINT.diffuse_color
    render(previews / "car.png", (5.4, -5.4, 2.6), (0, 0, 0.7))
    render(previews / "car_side.png", (8.0, 0, 1.0), (0, 0, 0.75))
    render(previews / "car_rear.png", (4.6, 5.8, 2.4), (0, 0, 0.7))
    components = json.loads((PACK / "data.json").read_text(encoding="utf-8"))["components"]
    moved = []
    for component in components:
        offset, obj = component.get("carExplode"), bpy.data.objects.get(component.get("meshName", ""))
        if offset and obj:
            x, y, z = offset["direction"]  # glTF axes (Y up) to Blender (Z up)
            shift = Vector((x, -z, y)).normalized() * offset["distance"]
            obj.location += shift
            moved.append((obj, shift))
    if moved:
        render(previews / "car_exploded.png", (8.6, -7.4, 7.0), (0, 0, 0.8), lens=55)
        for obj, shift in moved:
            obj.location -= shift
    for assembly_id, camera, target in (
        ("engine", (-2.2, -5.4, 2.4), (-0.05, -1.45, 0.95)),
        ("clutch", (1.4, -3.2, 1.45), (0.45, -1.36, 0.72)),
        ("transmission", (1.2, -4.2, 2.4), (0.35, -1.3, 0.75)),
    ):
        assembled = {o: o.location.copy() for o in bpy.context.scene.objects}
        keep = []
        for component in components:
            obj = bpy.data.objects.get(component.get("meshName", ""))
            if component["parentId"] == assembly_id and obj:
                if "explode" in component:
                    x, y, z = component["explode"]["direction"]
                    obj.location += Vector((x, -z, y)).normalized() * component["explode"]["distance"]
                keep += [obj, *obj.children_recursive]
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
                obj.hide_render = obj not in keep
        render(previews / f"{assembly_id}_exploded.png", camera, target, lens=75)
        for obj, location in assembled.items():
            obj.location = location
            obj.hide_render = False
    lid = bpy.data.objects["Hood"]
    lid.hide_render = True
    render(previews / "engine_bay.png", (0.7, -3.3, 2.7), (0, -1.35, 0.55), lens=70)
    lid.hide_render = False
    offsets = {"FL_Tyre": 0.62, "FL_Rim": 0.98, "FL_WheelBolts": 1.32, "FL_BrakeDisc": 0.3, "FL_Hub": 0.02}
    for name, distance in offsets.items():
        bpy.data.objects[name].location.x += distance
    bpy.data.objects["FL_BrakeCaliper"].location += Vector((0.08, 0.26, 0.30))
    bpy.data.objects["FL_BrakePads"].location += Vector((0.07, 0.14, 0.17))
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and not obj.name.startswith("FL_"):
            obj.hide_render = True
    render(previews / "wheel_exploded.png", (2.6, -4.0, 1.2), (1.4, -AXLE_Y, 0.4), lens=65)
    for name, distance in offsets.items():
        bpy.data.objects[name].location.x -= distance
    bpy.data.objects["FL_BrakeCaliper"].location -= Vector((0.08, 0.26, 0.30))
    bpy.data.objects["FL_BrakePads"].location -= Vector((0.07, 0.14, 0.17))
    chassis = ("Susp_", "Drum_", "FR_Disc", "FR_Caliper", "FR_Pad", "ABS_", "Brake_",
               "FL_BrakeDisc", "FL_BrakeCaliper", "FL_Pad", "FL_Hub")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            obj.hide_render = not obj.name.startswith(chassis)
    render(previews / "chassis.png", (4.6, -3.6, 3.0), (0, 0, 0.35), lens=62)
    for name, prefixes, camera, target, lens in (
        ("wipers", ("Wiper_", "Panel_Windscreen"), (0.9, -2.6, 1.9), (-0.15, -0.95, 0.95), 55),
        ("fuel", ("Fuel_", "Eng_Rail", "Eng_Injector", "Exhaust_"), (3.4, -1.6, 1.6), (0.1, -0.2, 0.35), 50),
        ("aircon", ("AC_", "Eng_Belt", "Eng_CrankPulley", "Eng_IdlerPulley", "Eng_WaterPumpPulley", "Bay_Alternator",
                    "Bay_Radiator", "Bay_CoolantHoses", "Bay_BrakeFluid", "Brake_Lines", "Fuel_Lines"),
         (2.2, -3.4, 2.2), (0.0, -1.3, 0.55), 48),
        ("aircon_belt", ("AC_Compressor", "AC_Pulley", "AC_Clutch", "AC_Swash", "AC_Piston", "Eng_Belt", "Eng_CrankPulley",
                         "Eng_IdlerPulley", "Eng_WaterPumpPulley", "Bay_Alternator", "Bay_CoolantHoses", "Eng_OilPan",
                         "Eng_OilFilter", "Eng_BeltTensioner"), (-1.6, -2.4, 0.9), (-0.15, -1.5, 0.42), 60),
    ):
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
                obj.hide_render = not obj.name.startswith(prefixes)
        render(previews / f"{name}.png", camera, target, lens=lens)
    for m, colour in grades.items():
        m.diffuse_color = colour
    for name, prefixes, camera, target, lens in (
        ("structure", ("Body_",), (4.4, -4.0, 3.2), (0, -0.1, 0.5), 50),
        ("structure_rear", ("Body_",), (-3.6, 4.4, 2.8), (0, 0.3, 0.45), 50),
        ("cooling", ("Bay_Radiator", "Bay_Coolant", "Bay_Fan", "Bay_Heater", "Eng_Thermostat", "Eng_WaterPump", "Eng_Block",
                     "AC_HeaterCore", "AC_BlendDoor", "Eng_CylinderHead"), (2.4, -3.2, 2.0), (0.0, -1.3, 0.55), 48),
    ):
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH":
                obj.hide_render = not obj.name.startswith(prefixes)
        render(previews / f"{name}.png", camera, target, lens=lens)
    print("RENDERED previews")
