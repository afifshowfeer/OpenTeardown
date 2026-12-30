"""Builds the Titan's plain model (TRUCK.md phase 8) from src/spec.ts's numbers, and exports model.glb in its pack folder.

Live, in the open Blender, one piece at a time (the user watches it go up; each piece is rebuilt whole when run again):

    import sys, importlib; sys.path.insert(0, r"<pack>/blender"); import build; importlib.reload(build)
    build.piece("frame"); build.piece("cab"); ...      # or build.build_all()
    build.check()                                      # clearance at full lock and articulation, outline, budget
    build.pose(steer=1, articulate="twist")             # the rigs at a limit; build.pose() puts them back
    build.export()                                     # model.glb, outline.json, previews

Headless (the whole model, the checks, the export and the previews), from the repository root:

    blender --background --factory-startup --python models/vehicles/titan/blender/build.py -- --export

Frames: the truck's (spec.ts) is X to the truck's left, Y up, Z forward, metres, the origin on the ground midway between
axles 1 and 4. Blender's is Z up: T(x, y, z) puts a truck point at Blender's (x, -z, y), so the truck faces -Y in Blender as
the car does, and the glTF exporter (Y up) turns it back into the truck's frame. Node names are the contract with data.json
(meshName) and, with each moving node's custom properties (exported as glTF extras: `rig`, `axis`, `limits`, ...), with the
phases that move the model (9 and 11). Vectors in those properties are in the truck's frame.

The numbers come from blender/spec.json (written from src/spec.ts by exportSpec.ts). Shapes the spec does not give
(kingpin offset, housing sizes, where the ancillaries hang) are chosen here and marked provisional; nothing is copied from
the reference pictures but the kind of truck and its proportions.
"""

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shapes  # noqa: E402  (shape helpers for the detailed model)
import bodyparts  # noqa: E402  (bumper, guards, lamps, chassis details)
import cabinside  # noqa: E402  (the cab's inside: dash, instruments, switches, seats)
import cabshell  # noqa: E402  (the styled cab's shell, glass and trim)
import wheel  # noqa: E402  (the tyre, rim, hub and drum the eight wheels share)
import powertrain  # noqa: E402  (the V6, clutch and gearbox)
import driveparts  # noqa: E402  (what is inside the transfer case, axles, hubs, brakes, steering box; the air system)
from pack import compress, pack  # noqa: E402  (make the finished files smaller)

BLENDER_DIR = Path(__file__).resolve().parent
PACK = BLENDER_DIR.parent  # models/vehicles/titan
SPEC = json.loads((BLENDER_DIR / "spec.json").read_text())

GEO = SPEC["GEOMETRY"]
AXLE_Z = SPEC["AXLE_Z"]
TYRE = SPEC["TYRE"]
SUSP = SPEC["SUSPENSION"]
STEER = SPEC["STEERING"]
LINKAGE = SPEC["LINKAGE"]  # the steering linkage's joints at rest (src/sim/linkage.ts solves the same)
MASS = SPEC["MASS"]
BALLAST = SPEC["BALLAST"]
CLUTCH = SPEC["CLUTCH"]
GEARBOX = SPEC["GEARBOX"]
DRIVELINE = SPEC["DRIVELINE"]
BRAKES = SPEC["BRAKES"]

# ---- Derived layout (truck frame, m). provisional where the spec gives no figure. --------------------------------------
HALF_TRACK = GEO["track"] / 2  # wheel centre either side
WHEEL_R = TYRE["radius"]  # unloaded
WHEEL_Y = TYRE["rollingRadius"]  # wheel centre at rest, loaded
TYRE_W = TYRE["width"]
RAIL_X = GEO["railX"]
RAIL_W = 0.08  # rail flange width (provisional: 80 mm keeps the front tyres off it at full lock and full bump)
RAIL_TOP = GEO["frameTop"]
RAIL_BOTTOM = GEO["frameTop"] - GEO["railDepth"]
RAIL_FRONT = GEO["frontZ"] - 0.1  # the bumper hangs on the rails' front ends
RAIL_REAR = GEO["rearZ"]
BEAM_Y = WHEEL_Y  # axle housings on the wheel centres (planetary hub reductions)
DIFF_R = 0.18  # differential housing radius: its bottom is the spec's axle clearance
DIFF_Y = GEO["clearanceAxle"] + DIFF_R
FRONT_DIFF_X = -0.24  # the front axles' differentials sit right of centre, clear of the gearbox (front drive line)
PINION_DROP = 0.08  # pinions below the crown wheel's centre (hypoid), so the propshafts pass under the bogie's cross-tube
KINGPIN_X = 1.0  # steering axis, 25 mm inside the wheel's centre plane (provisional)
BOGIE_Z = GEO["bogieZ"]
TRUNNION_Y = 0.86
CAB_BACK = GEO["cabBackZ"]
CAB_FRONT = GEO["frontZ"] - 0.07
CAB_FLOOR = GEO["cabFloor"]
CAB_ROOF = GEO["cabRoof"]
CAB_HALF = 1.25
CRANK_Y = 1.15  # engine and gearbox axis
DRIVER_X = 0.6  # left-hand drive


def T(x, y, z):
    """A point in the truck's frame as a Blender vector."""
    return Vector((x, -z, y))


def TD(x, y, z):
    """A direction in the truck's frame as a Blender vector."""
    return Vector((x, -z, y))


def to_truck(v):
    """A Blender vector back in the truck's frame."""
    return [round(v.x, 6), round(v.z, 6), round(-v.y, 6)]


# ---- Materials ----------------------------------------------------------------------------------------------------------


def srgb(code):
    channels = (int(code[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


def material(name, code, metallic=0.0, roughness=0.5, alpha=1.0, emission=0.0, coat=0.0, coat_roughness=0.03):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    color = srgb(code)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Coat Weight"].default_value = coat  # metallic paint's clear coat (glTF KHR_materials_clearcoat)
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    if alpha < 1.0:
        mat.surface_render_method = "BLENDED"
    mat.diffuse_color = (*color, alpha)
    return mat


def materials():
    return {
        "paint": material("Paint", "#A8946A", metallic=0.75, roughness=0.32, coat=1.0, coat_roughness=0.04),  # champagne metallic, clear coated
        "frame": material("Frame", "#1C1D1F", metallic=0.3, roughness=0.6),
        "steel": material("Steel", "#5A5D61", metallic=0.8, roughness=0.4),
        "dark": material("DarkSteel", "#26282B", metallic=0.6, roughness=0.5),
        "casing": material("Casing", "#8C9196", metallic=0.7, roughness=0.35),  # gearbox, axles' castings
        "gear": material("Gear", "#B7BBC0", metallic=0.9, roughness=0.25),
        "collar": material("Collar", "#C98A2E", metallic=0.8, roughness=0.3),  # the parts that slide, picked out
        "rubber": material("Rubber", "#202122", roughness=0.85),
        "rim": material("Rim", "#3F4A3A", metallic=0.4, roughness=0.5),
        "glass": material("Glass", "#1E2B2F", roughness=0.05, alpha=0.3),
        "trim": material("Trim", "#2E3033", roughness=0.7),
        "seat": material("Seat", "#3A3D42", roughness=0.8),
        "gauge": material("Gauge", "#0E0F10", roughness=0.5),
        "needle": material("Needle", "#FF5A1F", roughness=0.5),
        "lamp": material("Lamp", "#F3F1E6", roughness=0.1, emission=0.0),
        "tail": material("TailLamp", "#B3201B", roughness=0.2),
        "amber": material("Amber", "#E08A12", roughness=0.2),
        "tank": material("Tank", "#A9ADB1", metallic=0.85, roughness=0.3),
        "ballast": material("Concrete", "#8E8B84", roughness=0.95),
        "spring": material("Spring", "#2B2D2F", metallic=0.5, roughness=0.55),
        "plastic": material("BlackPlastic", "#151618", roughness=0.55),  # grille, bezels, mirror housings, bumper ends
        "chrome": material("Chrome", "#D7DADE", metallic=1.0, roughness=0.08),
        "mesh": material("GrilleMesh", "#0A0B0C", roughness=0.8),
        "fabric": material("SeatFabric", "#3B3F45", roughness=0.95),
        "interior": material("InteriorTrim", "#6B6E72", roughness=0.75),
        "interior_light": material("InteriorLight", "#8B8579", roughness=0.85),  # the seats' middles
        "seal": material("RubberSeal", "#111213", roughness=0.7),
        "mirror": material("MirrorGlass", "#C8D0D6", metallic=1.0, roughness=0.02),
        "reflector": material("Reflector", "#E4E3DC", metallic=0.55, roughness=0.22),  # a lamp's reflector: what glows when it is lit
        "gauge_white": material("PlateWhite", "#D9D9D2", roughness=0.5),
        "lens": material("Lens", "#EEF3F6", roughness=0.03, alpha=0.35),
        "bumper": material("BumperSteel", "#2C2F33", metallic=0.35, roughness=0.45),
        "brass": material("Brass", "#B08A45", metallic=0.85, roughness=0.35),
        "lining": material("BrakeLining", "#4A4038", roughness=0.95),
        "burn": material("Burn", "#FFB25A", roughness=0.6),
        "fuel": material("FuelLine", "#C2B23A", metallic=0.4, roughness=0.4),
        "fluid": material("SteeringFluid", "#B8402E", roughness=0.45),
        "fluid_low": material("SteeringReturn", "#6E3A34", roughness=0.6),
        "pipe_supply": material("PipeSupply", "#5F666D", roughness=0.5),
        "pipe_front": material("PipeFront", "#C4473A", roughness=0.5),
        "pipe_rear": material("PipeRear", "#2F7FC1", roughness=0.5),
        "pipe_park": material("PipeParking", "#3E9A57", roughness=0.5),
        "pipe_aux": material("PipeAuxiliary", "#C99A2B", roughness=0.5),
        "webbing": material("Webbing", "#C7861F", roughness=0.85),  # the ballast's ratchet straps
    }


# ---- Collections and objects ---------------------------------------------------------------------------------------------

ROOT = "Titan"


def collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def clear_collection(col):
    for o in list(col.objects):
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)


class Builder:
    """Puts one piece's objects into its own collection (Draft_<Piece> while it is being built)."""

    def __init__(self, piece):
        self.piece = piece
        done = f"Titan {piece.capitalize()}"  # after finish(), a rebuilt piece stays in its finished collection
        self.col = collection(done if done in bpy.data.collections else f"Draft_{piece.capitalize()}")
        clear_collection(self.col)
        self.m = materials()

    @staticmethod
    def put(o, props):
        for k, v in props.items():
            if k == "by":  # [[shaft, turns], ...]: Blender's lists hold one type, so two lists
                o["by"], o["turns"] = [q[0] for q in v], [float(q[1]) for q in v]
            else:
                o[k] = v

    def link(self, o, parent=None, at=None):
        self.col.objects.link(o)
        if parent is not None:
            o.parent = parent
        if at is not None:
            o.matrix_world = at
        return o

    def empty(self, name, at, parent=None, size=0.1, **props):
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)
        o = bpy.data.objects.new(name, None)
        o.empty_display_size = size
        o.empty_display_type = "PLAIN_AXES"
        self.link(o, parent, at if isinstance(at, Matrix) else Matrix.Translation(at))
        self.put(o, props)
        return o

    def mesh_object(self, name, bm, mat, parent=None, at=None, smooth=False, **props):
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)
        stale = bpy.data.meshes.get(name)
        if stale is not None:  # so the new mesh keeps the name (the glTF's mesh names)
            if stale.users == 0:
                bpy.data.meshes.remove(stale)
            else:
                stale.name = name + "_stale"  # still shared (the spare wheel's instance) until its own piece is rebuilt
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        if isinstance(mat, (list, tuple)):
            for mm in mat:
                me.materials.append(mm)  # faces pick theirs by material_index
        elif mat is not None:
            me.materials.append(mat)
        if smooth:
            shapes.smooth_by_angle(me, 35 if smooth is True else smooth)
        o = bpy.data.objects.new(name, me)
        self.link(o, parent, at if at is not None else Matrix.Identity(4))
        self.put(o, props)
        return o

    def instance(self, name, mesh_obj, parent, at, **props):
        """A second node sharing another's mesh (the eight wheels share theirs)."""
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)
        o = bpy.data.objects.new(name, mesh_obj.data)
        self.link(o, parent, at)
        self.put(o, props)
        return o


def root():
    """The root node, Titan, in its own collection."""
    o = bpy.data.objects.get(ROOT)
    if o is None:
        o = bpy.data.objects.new(ROOT, None)
        o.empty_display_size = 0.5
        collection("Titan").objects.link(o)
        o["frame"] = "X left, Y up, Z forward (glTF); origin on the ground midway between axles 1 and 4"
    return o


def node(name):
    o = bpy.data.objects.get(name)
    if o is None:
        raise KeyError(f"{name}: build the piece that makes it first")
    return o


# ---- Mesh shapes (bmesh, in Blender's frame) -------------------------------------------------------------------------------


def bm_box(sx, sy, sz, at=(0, 0, 0), bm=None):
    """A box of truck sizes (across, up, along) centred on truck point `at`."""
    bm = bm or bmesh.new()
    m = Matrix.Translation(T(*at)) @ Matrix.Diagonal((sx, sz, sy, 1))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    return bm


def bm_cyl(p0, p1, r, segments=16, bm=None, r1=None, cap=True):
    """A cylinder (or cone, with r1) between two truck points."""
    bm = bm or bmesh.new()
    a, b = T(*p0), T(*p1)
    d = b - a
    length = d.length
    rot = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    m = Matrix.Translation((a + b) / 2) @ rot
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=segments, radius1=r, radius2=r if r1 is None else r1, depth=length, matrix=m)
    return bm


def bm_sphere(at, r, bm=None, segments=16, rings=8, scale=(1, 1, 1)):
    bm = bm or bmesh.new()
    m = Matrix.Translation(T(*at)) @ Matrix.Diagonal((scale[0], scale[2], scale[1], 1))
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=r, matrix=m)
    return bm


def bm_revolve(profile, segments, bm=None, matrix=None):
    """Revolves a profile of (radius, axial) pairs about Blender's local X axis (a wheel's axle when it sits across)."""
    bm = bm or bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        ring = []
        for r, x in profile:
            ring.append(bm.verts.new((x, r * math.cos(a), r * math.sin(a))))
        rings.append(ring)
    n = len(profile)
    for i in range(segments):
        r0, r1 = rings[i], rings[(i + 1) % segments]
        for j in range(n - 1):
            bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    bm.normal_update()
    return bm


def bm_toothed(r_root, r_tip, width, teeth, bm=None, matrix=None, r_bore=None):
    """A spur gear as a toothed ring about local X: `teeth` square-ish teeth from r_root to r_tip, `width` along X."""
    bm = bm or bmesh.new()
    pts = []
    for i in range(teeth):
        a0 = 2 * math.pi * i / teeth
        step = 2 * math.pi / teeth
        for frac, r in ((0.0, r_root), (0.15, r_tip), (0.5, r_tip), (0.65, r_root)):
            a = a0 + frac * step
            pts.append((r * math.cos(a), r * math.sin(a)))
    ring_a = [bm.verts.new((-width / 2, y, z)) for y, z in pts]
    ring_b = [bm.verts.new((width / 2, y, z)) for y, z in pts]
    n = len(pts)
    for i in range(n):
        bm.faces.new((ring_a[i], ring_a[(i + 1) % n], ring_b[(i + 1) % n], ring_b[i]))
    if r_bore:
        seg = max(12, teeth // 2)
        bore_a = [bm.verts.new((-width / 2, r_bore * math.cos(2 * math.pi * k / seg), r_bore * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
        bore_b = [bm.verts.new((width / 2, v.co.y, v.co.z)) for v in bore_a]
        for k in range(seg):
            bm.faces.new((bore_a[k], bore_b[k], bore_b[(k + 1) % seg], bore_a[(k + 1) % seg]))
        # Faces between the teeth and the bore, as fans of the nearest bore vertex.
        for side, ring, bore in ((0, ring_a, bore_a), (1, ring_b, bore_b)):
            for i in range(n):
                k0 = int(i * seg / n) % seg
                k1 = int((i + 1) * seg / n) % seg
                quad = [ring[i], ring[(i + 1) % n], bore[k1], bore[k0]] if k0 != k1 else [ring[i], ring[(i + 1) % n], bore[k0]]
                if side:
                    quad.reverse()
                try:
                    bm.faces.new(quad)
                except ValueError:
                    pass
    else:
        ca = bm.faces.new(ring_a)
        cb = bm.faces.new(list(reversed(ring_b)))
        del ca, cb
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    bm.normal_update()
    return bm


def across(at):
    """A matrix that turns local X (a revolved shape's axis) to the truck's X (across), at truck point `at`."""
    return Matrix.Translation(T(*at))


def along(at):
    """Turns local X to the truck's Z (along), at `at`: shafts, gears and collars of the gearbox."""
    return Matrix.Translation(T(*at)) @ Matrix.Rotation(math.radians(-90), 4, "Z")


def merge(*bms):
    """Joins several bmeshes into the first."""
    out = bms[0]
    for b in bms[1:]:
        me = bpy.data.meshes.new("_tmp")
        b.to_mesh(me)
        b.free()
        out.from_mesh(me)
        bpy.data.meshes.remove(me)
    return out


# ---- Pieces -----------------------------------------------------------------------------------------------------------------


def frame():
    """The ladder frame: two rails, crossmembers, the rear crossmember with the coupling point, front bumper."""
    b = Builder("frame")
    m = b.m
    top = b.empty("Frame", T(0, 0, 0), root(), size=0.3)
    length = RAIL_FRONT - RAIL_REAR
    zc = (RAIL_FRONT + RAIL_REAR) / 2
    yc = (RAIL_TOP + RAIL_BOTTOM) / 2
    # Crossmembers, clear of the axles' travel (provisional). The one at 2.7 hangs below the rails, under the V6's timing case.
    stations = (4.15, 2.7, 0.45, -0.75, -1.15, -2.0, -2.75)
    web = 0.012
    for side, name in ((1, "Rail_L"), (-1, "Rail_R")):
        # A C-section: web on the outside, flanges top and bottom; the front end's bottom flange swept up to the bumper,
        # bolt groups where the crossmembers' plates are bolted through the web.
        x = side * RAIL_X
        wx = x + side * (RAIL_W / 2 - web / 2)
        taper = 0.35  # the front end's lower edge rises over this length
        prof = [(RAIL_REAR, RAIL_BOTTOM), (RAIL_FRONT - taper, RAIL_BOTTOM), (RAIL_FRONT, RAIL_BOTTOM + 0.1),
                (RAIL_FRONT, RAIL_TOP), (RAIL_REAR, RAIL_TOP)]
        bm = shapes.prism([(z, y) for z, y in prof], wx - web / 2, wx + web / 2)
        bm_box(RAIL_W, 0.012, length, (x, RAIL_TOP - 0.006, zc), bm)
        bm_box(RAIL_W, 0.012, length - taper, (x, RAIL_BOTTOM + 0.006, zc - taper / 2), bm)
        # The swept-up bottom flange.
        a, c = (RAIL_FRONT - taper, RAIL_BOTTOM + 0.006), (RAIL_FRONT, RAIL_BOTTOM + 0.106)
        flange = shapes.box(RAIL_W, 0.012, math.hypot(c[0] - a[0], c[1] - a[1]), (0, 0, 0))
        tilt = math.atan2(c[1] - a[1], c[0] - a[0])
        shapes.transform(flange, Matrix.Translation(T(x, (a[1] + c[1]) / 2, (a[0] + c[0]) / 2)) @ Matrix.Rotation(-tilt, 4, "X"))
        shapes.join(bm, flange)
        bolts = bmesh.new()
        outer = wx + side * web / 2
        for z in stations:
            for dz in (-0.12, -0.04, 0.04, 0.12):
                for y in (RAIL_TOP - 0.07, RAIL_TOP - 0.16, RAIL_TOP - 0.25):
                    if abs(dz) < 0.1 and abs(y - (RAIL_TOP - 0.16)) < 0.01:
                        continue  # the middle row has the plate's two outer bolts only
                    m_ = shapes.axis_matrix((outer, y, z + dz), (side, 0, 0))
                    shapes.join(bolts, shapes.revolve([(0.0, 0.0), (0.016, 0.0), (0.016, 0.003), (0.011, 0.004), (0.011, 0.011), (0.0, 0.011)], 6, m_))
        shapes.join(bm, shapes.set_material(bolts, 1))
        b.mesh_object(name, bm, [m["frame"], m["steel"]], top)
    # Crossmembers: pressed channels (open toward the back) between the rails, a connecting plate inside each rail.
    inner = 2 * (RAIL_X - RAIL_W / 2)
    bm = bmesh.new()
    for z in stations:
        low = z == 2.7
        h, y = (0.08, 0.885) if low else (0.22, RAIL_TOP - 0.13)
        web_ = shapes.box(inner, h, 0.01, (0, y, z + 0.055))
        if z == 0.45:  # a window in the web for the shaft from the gearbox to the transfer case
            web_ = shapes.boolean(web_, shapes.plate(shapes.rounded_rect(0.2, 0.17, 0.05), 0.1, shapes.frame_at((0, 1.085, z + 0.055), (1, 0, 0), (0, 1, 0))))
        shapes.join(bm, web_)
        for fy in (y + h / 2 - 0.005, y - h / 2 + 0.005):
            shapes.join(bm, shapes.box(inner, 0.01, 0.12, (0, fy, z)))
        if low:  # its ends turned up to the rails
            for s in (1, -1):
                shapes.box(0.012, 0.24, 0.12, (s * (inner / 2 - 0.004), 0.965, z), bm)
            continue
        for s in (1, -1):
            px = s * (RAIL_X + RAIL_W / 2 - web - 0.005)
            plate = shapes.plate([(-0.17, -0.14), (0.17, -0.14), (0.17, 0.14), (-0.17, 0.14)], 0.01,
                                 shapes.frame_at((px, RAIL_TOP - 0.16, z), (0, 0, 1), (0, 1, 0)))
            shapes.join(bm, plate)
            # The angle from the channel's web to the plate.
            shapes.join(bm, shapes.box(RAIL_W - web - 0.01, h, 0.01, (s * (RAIL_X - 0.005), y, z + 0.055)))
            for fy in (y + h / 2 - 0.005, y - h / 2 + 0.005):
                shapes.join(bm, shapes.box(RAIL_W - web - 0.01, 0.01, 0.12, (s * (RAIL_X - 0.005), fy, z)))
    b.mesh_object("Crossmembers", bm, m["frame"], top)
    # Rear crossmember: a deep pressed plate across the rails' ends with the coupling jaw recessed in it (3.12).
    cz = GEO["rearZ"] + 0.1
    rw = 2 * RAIL_X + RAIL_W
    bm = shapes.box(rw, 0.35, 0.2, (0, GEO["rearLow"] + 0.175, cz))
    shapes.bevel(bm, 0.015, 2, [e for e in bm.edges])
    cx, cy, czz = GEO["coupling"]
    pocket = shapes.plate(shapes.rounded_rect(0.3, 0.2, 0.03), 0.12, shapes.frame_at((cx, cy - 0.08, czz), (1, 0, 0), (0, 1, 0)))
    bm = shapes.boolean(bm, pocket)
    jaw = bmesh.new()
    for s in (1, -1):  # the jaw's cheeks and the pin through them
        shapes.join(jaw, shapes.box(0.03, 0.17, 0.1, (s * 0.06, cy - 0.08, czz + 0.055)))
    shapes.join(jaw, shapes.cylinder((cx, cy - 0.01, czz + 0.05), (cx, cy - 0.2, czz + 0.05), 0.017, 10))
    shapes.join(jaw, shapes.cylinder((cx, cy + 0.0, czz + 0.05), (cx, cy + 0.04, czz + 0.05), 0.03, 10))
    shapes.join(jaw, shapes.box(0.1, 0.04, 0.08, (0.0, cy - 0.17, czz + 0.06)))  # the eye's guide below the pin
    shapes.join(bm, shapes.set_material(jaw, 1))
    bolts = bmesh.new()
    for s in (1, -1):
        for y in (GEO["rearLow"] + 0.06, GEO["rearLow"] + 0.29):
            for dx in (0.0, 0.05):
                m_ = shapes.axis_matrix((s * (RAIL_X - 0.02 + dx), y, GEO["rearZ"]), (0, 0, -1))
                shapes.join(bolts, shapes.revolve([(0.0, 0.0), (0.014, 0.0), (0.014, 0.003), (0.01, 0.004), (0.01, 0.01), (0.0, 0.01)], 6, m_))
    shapes.join(bm, shapes.set_material(bolts, 1))
    rear = b.mesh_object("RearCrossmember", bm, [m["frame"], m["steel"]], top)
    b.empty("Coupling", T(cx, cy, czz), rear, size=0.15, role="coupling point for a later trailer (TRUCK.md 3.12)")
    # Front bumper across the frame's front ends (its lower edge as the spec's), the lamp band above it (the spec's length is to
    # the bumper; the bull bar, a guard, stands ahead of it).
    F = front()
    b.mesh_object("FrontBumper", F.bumper(), [m["bumper"], m["plastic"], m["steel"], m["seal"]], top, smooth=True)
    b.mesh_object("LowerGrille", F.band(), [m["plastic"], m["mesh"]], top, smooth=True)
    b.mesh_object("ChassisLines", bodyparts.chassis_lines(RAIL_X, RAIL_W, RAIL_TOP), [m["seal"], m["steel"]], top, smooth=True)
    return b


BUMPER_TOP = 1.17


def front():
    """The bumper, lamp band and headlamps' shape (bodyparts.py), from the spec's numbers."""
    return bodyparts.Front(cab_shape(), GEO["frontZ"], GEO["width"] / 2 - 0.03, GEO["bumperLow"], BUMPER_TOP)


STEERED = (0, 1)  # axles 1 and 2 (index 0 and 1)
SEAT_X = (SUSP["frontSeatX"], SUSP["frontSeatX"], SUSP["rearSeatX"], SUSP["rearSeatX"])


def axle_limits(i):
    """Each axle's heave (rebound, bump) at its centre, m, and its largest roll, degrees, from the spec's travel."""
    if i in STEERED:
        bump, rebound = SUSP["frontBump"], SUSP["frontRebound"]
        roll = min(SUSP["frontRollStop"], math.degrees(math.atan((bump + rebound) / (2 * SUSP["frontSeatX"]))))
        return [-rebound, bump], roll
    # Rear: each axle end moves with its beam's end: the trunnion's deflection plus half the beams' difference.
    end = SUSP["rearBump"] + SUSP["beamTwist"] / 2
    low = -(SUSP["rearRebound"] + SUSP["beamTwist"] / 2)
    roll = math.degrees(math.atan((end - low) / (2 * SUSP["rearSeatX"])))
    return [low, end], roll


def ackermann(i, inner_deg):
    """The outside wheel's angle for axle i when the inside wheel is at `inner_deg`, about the turning centre level with the
    bogie's middle (spec: STEERING)."""
    base = AXLE_Z[i] - BOGIE_Z
    if inner_deg == 0:
        return 0.0
    r_inner = base / math.tan(math.radians(inner_deg))
    return math.degrees(math.atan(base / (r_inner + 2 * KINGPIN_X)))


BOLT = [(0.0, 0.0), (0.014, 0.0), (0.014, 0.003), (0.01, 0.004), (0.01, 0.01), (0.0, 0.01)]  # a hex bolt head with its washer


def bolt_heads(points, direction, bm=None, scale=1.0):
    """Hex bolt heads at truck points, standing out along `direction`."""
    out = bmesh.new()
    prof = [(r * scale, h * scale) for r, h in BOLT]
    for p_ in points:
        shapes.join(out, shapes.revolve(prof, 6, shapes.axis_matrix(p_, direction)))
    return shapes.join(bm, out) if bm is not None else out


def hub_reduction(x0, x1, y, z, s):
    """The planetary hub reduction's housing at a wheel end, from x0 (inboard) to x1: a ribbed casting with a bolted flange
    facing inboard."""
    w = abs(x1 - x0)
    prof = [(0.0, 0.0), (0.1, 0.0), (0.12, 0.012), (0.185, 0.02), (0.185, 0.032), (0.2, 0.04), (0.2, w - 0.025),
            (0.212, w - 0.02), (0.212, w), (0.0, w)]
    m_ = shapes.axis_matrix((x0, y, z), (s, 0, 0))
    bm = shapes.revolve(prof, 24, m_)
    pts = []
    for k in range(10):
        a = 2 * math.pi * (k + 0.5) / 10
        pts.append((x0 + s * 0.032, y + 0.17 * math.cos(a), z + 0.17 * math.sin(a)))
    shapes.join(bm, shapes.set_material(bolt_heads(pts, (-s, 0, 0)), 2))
    for k in range(6):  # ribs along the casting
        a = 2 * math.pi * k / 6 + 0.3
        r = 0.2
        shapes.join(bm, shapes.box(w - 0.07, 0.016, 0.016, (x0 + s * (w / 2 + 0.005), y + r * math.cos(a), z + r * math.sin(a))))
    return bm


def brake_chamber(at, direction):
    """A spring brake chamber along `direction` from `at` (its pushrod end): two pressed pots clamped by bands, the
    pushrod and the slack adjuster's lever. Materials: 0 casing, 1 dark, 2 steel."""
    prof = [(0.0, 0.0), (0.035, 0.0), (0.06, 0.012), (0.066, 0.03), (0.072, 0.034), (0.072, 0.042), (0.066, 0.046),
            (0.064, 0.085), (0.07, 0.089), (0.07, 0.097), (0.064, 0.101), (0.06, 0.155), (0.04, 0.17), (0.0, 0.17)]
    d = Vector(direction).normalized()
    a = Vector(at) + d * 0.04
    bm = shapes.set_material(shapes.revolve(prof, 16, shapes.axis_matrix(tuple(a), tuple(d))), 1)
    shapes.join(bm, shapes.set_material(shapes.cylinder(tuple(a), tuple(a - d * 0.05), 0.008, 8), 2))
    e = a - d * 0.05
    shapes.join(bm, shapes.set_material(shapes.cylinder(tuple(e + Vector((0, 0.025, 0))), tuple(e - Vector((0, 0.1, 0))), 0.018, 8), 2))
    shapes.join(bm, shapes.set_material(shapes.cylinder(tuple(a + d * 0.17), tuple(a + d * 0.2), 0.012, 8), 2))  # release bolt
    return bm


def axle_beam(reach, dx, y, z):
    """The banjo housing's arms: tubes swelling toward the differential."""
    prof = [(0.0, -reach), (0.08, -reach), (0.085, -reach + 0.02), (0.085, dx - 0.42), (0.1, dx - 0.26), (0.1, dx + 0.26),
            (0.085, dx + 0.42), (0.085, reach - 0.02), (0.08, reach), (0.0, reach)]
    return shapes.revolve(prof, 16, shapes.axis_matrix((0, y, z), (1, 0, 0)))


def axles():
    """Four axle housings with their differentials and hub reductions; the steered axles' knuckles on kingpins."""
    b = Builder("axles")
    m = b.m
    for i, z in enumerate(AXLE_Z):
        n = i + 1
        heave, roll = axle_limits(i)
        ax = b.empty(f"Axle_{n}", T(0, BEAM_Y, z), root(), size=0.25,
                     rig="axle", heave=heave, rollLimitDeg=round(roll, 2), rollAxis=[0, 0, 1], seatX=SEAT_X[i],
                     note="moves in heave (Y) and roll (about Z) against the frame; front axles on leaf springs, rear on the bogie's beams")
        steered = i in STEERED
        dx = FRONT_DIFF_X if steered else 0.0
        reach = KINGPIN_X - 0.06 if steered else HALF_TRACK - TYRE_W / 2 - 0.13
        # Banjo housing: beam across, differential bowl, pinion nose(s) toward the propshafts.
        bm = axle_beam(reach, dx, BEAM_Y, z)
        bm_sphere((dx, DIFF_Y, z), DIFF_R, bm, 24, 12, scale=(1.1, 1.0, 1.0))
        # Stiffening band round the bowl, a breather on the arm.
        shapes.torus(DIFF_R * 1.02, 0.012, shapes.axis_matrix((dx, DIFF_Y, z), (1, 0, 0)), 32, 6, bm)
        shapes.cylinder((dx + 0.32, BEAM_Y + 0.08, z), (dx + 0.32, BEAM_Y + 0.13, z), 0.012, 8, bm)
        shapes.cylinder((dx + 0.32, BEAM_Y + 0.13, z), (dx + 0.32, BEAM_Y + 0.145, z), 0.02, 8, bm)
        if i in (0, 3):  # the cover opposite the pinion, its bolt ring
            sz = 1 if i == 0 else -1
            cover = shapes.revolve([(0.0, 0.0), (0.15, 0.0), (0.15, 0.012), (0.12, 0.03), (0.0, 0.045)], 28,
                                   shapes.axis_matrix((dx, DIFF_Y, z + sz * (DIFF_R - 0.035)), (0, 0, sz)))
            shapes.join(bm, cover)
            pts = [(dx + 0.135 * math.cos(2 * math.pi * k / 12), DIFF_Y + 0.135 * math.sin(2 * math.pi * k / 12),
                    z + sz * (DIFF_R - 0.023)) for k in range(12)]
            shapes.join(bm, shapes.set_material(bolt_heads(pts, (0, 0, sz), scale=0.8), 2))
        py = DIFF_Y - PINION_DROP
        if i in (0, 1):  # inputs from behind (axle 2 also passes drive forward to axle 1)
            bm_cyl((dx, py, z - DIFF_R + 0.02), (dx, py, z - DIFF_R - 0.1), 0.075, 14, bm, r1=0.06)
        if i in (1,):
            bm_cyl((dx, py, z + DIFF_R - 0.02), (dx, py, z + DIFF_R + 0.08), 0.065, 14, bm, r1=0.055)
        if i in (2, 3):  # inputs from ahead (axle 3 also passes drive back to axle 4)
            bm_cyl((dx, py, z + DIFF_R - 0.02), (dx, py, z + DIFF_R + 0.1), 0.075, 14, bm, r1=0.06)
        if i == 2:
            bm_cyl((dx, py, z - DIFF_R + 0.02), (dx, py, z - DIFF_R - 0.08), 0.065, 14, bm, r1=0.055)
        # Spring pads on top of the beam.
        for s in (1, -1):
            bm_box(0.12, 0.03, 0.2, (s * SEAT_X[i], BEAM_Y + 0.1, z), bm)
            # U-bolts' clamp plate under the arm, the nuts on their legs.
            shapes.join(bm, shapes.set_material(shapes.box(0.15, 0.02, 0.22, (s * SEAT_X[i], BEAM_Y - 0.095, z)), 1))
            for ux in (-0.065, 0.065):
                for uz in (-0.08, 0.08):
                    leg = (s * SEAT_X[i] + ux, BEAM_Y - 0.15, z + uz)
                    shapes.join(bm, shapes.set_material(shapes.cylinder(leg, (leg[0], BEAM_Y + 0.1, leg[2]), 0.011, 8), 2))
                    shapes.join(bm, shapes.set_material(shapes.cylinder((leg[0], BEAM_Y - 0.105, leg[2]), (leg[0], BEAM_Y - 0.13, leg[2]), 0.018, 6), 2))
        if steered:
            for s in (1, -1):  # kingpin yokes
                bm_cyl((s * KINGPIN_X, BEAM_Y - 0.16, z), (s * KINGPIN_X, BEAM_Y + 0.16, z), 0.06, 12, bm)
        else:
            for s in (1, -1):  # hub reduction housings bolted to the beam's ends, the brake chambers behind
                x0 = s * (HALF_TRACK - TYRE_W / 2 - 0.13)
                x1 = s * (HALF_TRACK - TYRE_W / 2 + 0.02)
                shapes.join(bm, hub_reduction(x0, x1, BEAM_Y, z, s))
                shapes.join(bm, brake_chamber((s * (HALF_TRACK - TYRE_W / 2 - 0.2), BEAM_Y + 0.02, z - 0.115), (0, 0, -1)))
        b.mesh_object(f"AxleHousing_{n}", bm, [m["casing"], m["dark"], m["steel"]], ax, smooth=True)
        b.empty(f"Pinion_{n}", T(dx, py, z + (DIFF_R + 0.1 if i >= 2 else -DIFF_R - 0.1)), ax, size=0.06,
                role="propshaft joint at the axle's input")
        if i == 1:
            b.empty("ThroughOut_2", T(dx, py, z + DIFF_R + 0.08), ax, size=0.06, role="through-drive output to axle 1")
        if i == 2:
            b.empty("ThroughOut_3", T(dx, py, z - DIFF_R - 0.08), ax, size=0.06, role="through-drive output to axle 4")
        for s, side in ((1, "L"), (-1, "R")):
            if steered:
                outer = ackermann(i, STEER["innerLock"][i])
                # Positive steer turns the wheel's front to the truck's left (about +Y).
                if s > 0:
                    limits = [-outer, STEER["innerLock"][i]]
                else:
                    limits = [-STEER["innerLock"][i], outer]
                kn = b.empty(f"Knuckle_{n}{side}", T(s * KINGPIN_X, BEAM_Y, z), ax, size=0.12,
                             rig="steer", axis=[0, 1, 0], limitsDeg=[round(v, 2) for v in limits],
                             note="turns about the kingpin; positive turns the wheel's front to the truck's left")
                # Knuckle body: hub reduction housing, brake chamber, steering arm toward the turning centre.
                hx0 = s * (HALF_TRACK - TYRE_W / 2 - 0.12)
                hx1 = s * (HALF_TRACK - TYRE_W / 2 + 0.02)
                bmk = hub_reduction(hx0, hx1, BEAM_Y, z, s)
                bm_cyl((s * KINGPIN_X, BEAM_Y - 0.13, z), (s * KINGPIN_X, BEAM_Y + 0.13, z), 0.05, 16, bmk)
                for ky, kd in ((BEAM_Y + 0.13, 1), (BEAM_Y - 0.13, -1)):  # kingpin caps, four bolts each
                    shapes.cylinder((s * KINGPIN_X, ky, z), (s * KINGPIN_X, ky + kd * 0.012, z), 0.058, 16, bmk)
                    pts = [(s * KINGPIN_X + 0.04 * math.cos(a), ky + kd * 0.012, z + 0.04 * math.sin(a))
                           for a in (0.785, 2.356, 3.927, 5.498)]
                    shapes.join(bmk, shapes.set_material(bolt_heads(pts, (0, kd, 0), scale=0.6), 2))
                tie = LINKAGE["tieBall"][i]
                arm_end = (s * tie[0], tie[1], tie[2])
                shapes.cylinder((s * KINGPIN_X, tie[1], z), arm_end, 0.036, 10, bmk, r1=0.026)
                shapes.cylinder((arm_end[0], arm_end[1] - 0.02, arm_end[2]), (arm_end[0], arm_end[1] + 0.03, arm_end[2]), 0.03, 10, bmk)
                shapes.join(bmk, brake_chamber((s * (HALF_TRACK - TYRE_W / 2 - 0.2), BEAM_Y + 0.02, z + 0.115), (0, 0, 1)))
                b.mesh_object(f"KnuckleBody_{n}{side}", bmk, [m["casing"], m["dark"], m["steel"]], kn, smooth=True)
                b.empty(f"TieArm_{n}{side}", T(*arm_end), kn, size=0.05, role="tie rod's ball joint")
                if s > 0:  # the drag link's arm, on the left knuckles: in from the kingpin's top through the rim, then up
                    ball = LINKAGE["dragBall"][i]
                    elbow = (0.80, BEAM_Y + 0.17, z + (ball[2] - z) * 0.4)
                    bmd = shapes.cylinder((KINGPIN_X, BEAM_Y + 0.13, z), elbow, 0.034, 12)
                    shapes.join(bmd, shapes.cylinder(elbow, tuple(ball), 0.032, 12, r1=0.022))
                    bm_sphere(elbow, 0.034, bmd, 12, 6)
                    bm_sphere(ball, 0.032, bmd, 12, 6)
                    b.mesh_object(f"DragArm_{n}", bmd, m["steel"], kn, smooth=True)
                    b.empty(f"DragBall_{n}", T(*ball), kn, size=0.05, role="drag link's ball joint")
    return b


def wheels():
    """Eight wheels sharing one tyre, rim, hub and drum mesh: 14.00R20 off-road singles."""
    b = Builder("wheels")
    m = b.m
    tyre = wheel.tyre()
    rim = wheel.rim()
    hub = wheel.hub(TYRE["studs"])
    drum = wheel.drum(BRAKES["drumDiameter"])
    shared = {}
    for i, z in enumerate(AXLE_Z):
        n = i + 1
        for s, side in ((1, "L"), (-1, "R")):
            parent = node(f"Knuckle_{n}{side}") if i in STEERED else node(f"Axle_{n}")
            # Right wheels turned half round about the vertical, so their rims face out too.
            rot = Matrix.Identity(4) if s > 0 else Matrix.Rotation(math.pi, 4, "Z")
            at = Matrix.Translation(T(s * HALF_TRACK, WHEEL_Y, z)) @ rot
            wh = b.empty(f"Wheel_{n}{side}", at, parent, size=0.3,
                         rig="spin", axis=[1, 0, 0], rollForward=1 if s > 0 else -1,
                         note="spins about its local X; positive is rolling forward on the left, backward on the right")
            for part, bm_, mat in (("Tyre", tyre, m["rubber"]), ("Rim", rim, m["rim"]), ("Hub", hub, [m["casing"], m["chrome"]]), ("Drum", drum, m["dark"])):
                name = f"{part}_{n}{side}"
                if part not in shared:
                    shared[part] = b.mesh_object(name, bm_, mat, wh, at, smooth=True)
                else:
                    b.instance(name, shared[part], wh, at)
    return b


def link_between(b, name, a_name, c_name, parent, r, mat, frac=1.0, **props):
    """A rod from end node a toward end node c: its origin at a, its local Z aimed at c, `frac` of the way drawn (a damper's
    body and rod each draw part of it). The rig keeps it aimed as its ends move."""
    a = node(a_name).matrix_world.translation
    c = node(c_name).matrix_world.translation
    length = (c - a).length * frac
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r, radius2=r, depth=length, matrix=Matrix.Translation((0, 0, length / 2)))
    props.setdefault("rig", "link")
    return b.mesh_object(name, bm, mat, parent, aim(a, c), ends=[a_name, c_name], length=round((c - a).length, 4), **props)


def leaf_spring(b, name, x, z_mid, half, eye_y, centre_y, leaves, width, parent, bump, rebound, mat, invert=False):
    """A leaf spring of `leaves` leaves along Z, its eyes at eye_y, its middle at centre_y; shape keys `Bump` (the middle
    `bump` m up against the eyes) and `Rebound` (`rebound` m down). With `invert`, the middle is the fixed point and the
    ends move (a walking beam): keys `Bump` lift both ends."""
    thick = 0.022
    seg = 16
    bm = bmesh.new()
    rings = []  # per leaf: list of (vert, t, leaf) for the shape keys
    for k in range(leaves):
        h = half * (1 - 0.22 * k)
        verts = []
        for j in range(seg + 1):
            t = -1 + 2 * j / seg  # -1..1 along the leaf
            zz = z_mid + t * h
            yy = centre_y - k * thick + (eye_y - centre_y) * (t * h / half) ** 2
            quad = []
            for dy in (0, -thick * 0.9):
                for dxx in (-width / 2, width / 2):
                    quad.append(bm.verts.new(T(x + dxx, yy + dy, zz)))
            verts.append((quad, t * h / half))
        for j in range(seg):
            a, c = verts[j][0], verts[j + 1][0]
            for f in ((a[0], a[1], c[1], c[0]), (a[2], c[2], c[3], a[3]), (a[0], c[0], c[2], a[2]), (a[1], a[3], c[3], c[1])):
                bm.faces.new(f)
        bm.faces.new((verts[0][0][0], verts[0][0][2], verts[0][0][3], verts[0][0][1]))
        bm.faces.new((verts[-1][0][0], verts[-1][0][1], verts[-1][0][3], verts[-1][0][2]))
        rings.append(verts)
    # Eyes on the master leaf (not for a walking beam).
    if not invert:
        for t in (-1, 1):
            bm_cyl((x - width / 2 - 0.005, eye_y + 0.015, z_mid + t * half), (x + width / 2 + 0.005, eye_y + 0.015, z_mid + t * half), 0.035, 10, bm)
    o = b.mesh_object(name, bm, mat, parent)
    # Shape keys: each vertex moves by the change of the arc at its own place along the spring.
    me = o.data
    basis = o.shape_key_add(name="Basis")
    keys = {"Bump": bump, "Rebound": -rebound}
    co = [v.co.copy() for v in me.vertices]
    for kname, dy in keys.items():
        key = o.shape_key_add(name=kname, from_mix=False)
        for vi, v in enumerate(co):
            zz = -v.y  # truck Z of the vertex
            u = (zz - z_mid) / half
            u = max(-1.2, min(1.2, u))
            if invert:
                shift = dy * min(1.0, u * u)  # the ends follow, the middle is held
            else:
                shift = dy * (1 - min(1.0, u * u))  # the middle moves, the eyes are held
            key.data[vi].co = v + Vector((0, 0, shift))
    del basis
    return o


def springs():
    """Front leaf springs (shape keys Bump and Rebound), their hangers, dampers and anti-roll bars."""
    b = Builder("springs")
    m = b.m
    half = 0.7
    eye_y = RAIL_BOTTOM - 0.05
    centre_y = BEAM_Y + 0.115 + 0.022 * 3
    for i in STEERED:
        n = i + 1
        z = AXLE_Z[i]
        ax = node(f"Axle_{n}")
        for s, side in ((1, "L"), (-1, "R")):
            x = s * SUSP["frontSeatX"]
            sp = leaf_spring(b, f"Spring_{n}{side}", x, z, half, eye_y, centre_y, 4, 0.09, node("Frame"),
                             SUSP["frontBump"], SUSP["frontRebound"], m["spring"])
            sp["rig"] = "leaf"
            sp["shapeKeys"] = {"Bump": SUSP["frontBump"], "Rebound": SUSP["frontRebound"]}
            sp["note"] = "its middle follows the axle's seat on this side: Bump at full bump, Rebound at full rebound"
            # Hangers on the rail: fixed eye ahead, shackle behind.
            bmh = bmesh.new()
            ey = eye_y + 0.015
            for zz, shackle in ((z + half, False), (z - half, True)):
                if (n == 1 and shackle) or (n == 2 and not shackle):
                    continue  # the inner eyes hang from the load-sharing rocker (below)
                # A pressed bracket under the rail: a top plate and two cheeks either side of the eye, the pin through.
                shapes.box(0.13, 0.014, 0.16, (x, RAIL_BOTTOM - 0.007, zz), bmh)
                for d in (1, -1):
                    cheek = [(-0.07, RAIL_BOTTOM - 0.007), (0.07, RAIL_BOTTOM - 0.007), (0.035, ey - 0.03), (-0.035, ey - 0.03)]
                    if shackle:  # the shackle's links hang from the bracket's own pin, behind the eye
                        cheek = [(-0.07, RAIL_BOTTOM - 0.007), (0.05, RAIL_BOTTOM - 0.007), (0.02, ey + 0.02), (-0.06, ey + 0.02)]
                    shapes.prism([(zz + u, v) for u, v in cheek], x + d * 0.056 - 0.005, x + d * 0.056 + 0.005, bmh)
                pin = shapes.cylinder((x - 0.068, ey, zz), (x + 0.068, ey, zz), 0.016, 10)
                shapes.join(bmh, shapes.set_material(pin, 1))
                for d in (1, -1):
                    shapes.join(bmh, shapes.set_material(shapes.cylinder((x + d * 0.068, ey, zz), (x + d * 0.078, ey, zz), 0.022, 6), 1))
            # Rubber bump stop on the rail over the seat.
            stop = shapes.revolve([(0.0, 0.0), (0.05, 0.0), (0.05, 0.008), (0.042, 0.01), (0.03, 0.04), (0.0, 0.042)], 16,
                                  shapes.axis_matrix((x, RAIL_BOTTOM, z), (0, -1, 0)))
            shapes.join(bmh, shapes.set_material(stop, 2))
            b.mesh_object(f"SpringHangers_{n}{side}", bmh, [m["frame"], m["steel"], m["rubber"]], node("Frame"), smooth=True)
            # Damper: frame bracket above, axle eye below; body and rod each aimed at the other's end.
            top = (s * (SUSP["frontSeatX"] + 0.11), RAIL_BOTTOM + 0.05, z + 0.18)
            low = (s * (SUSP["frontSeatX"] + 0.11), BEAM_Y + 0.02, z + 0.12)
            b.empty(f"DamperTop_{n}{side}", T(*top), node("Frame"), size=0.04)
            b.empty(f"DamperLow_{n}{side}", T(*low), ax, size=0.04)
            link_between(b, f"DamperBody_{n}{side}", f"DamperTop_{n}{side}", f"DamperLow_{n}{side}", node("Frame"), 0.04, m["dark"], 0.62, rig="damper")
            link_between(b, f"DamperRod_{n}{side}", f"DamperLow_{n}{side}", f"DamperTop_{n}{side}", ax, 0.016, m["steel"], 0.7, rig="damper")
        # Anti-roll bar on the axle, its drop links up to the rails.
        zb = z - 0.32
        bm = bm_cyl((-0.62, BEAM_Y + 0.05, zb), (0.62, BEAM_Y + 0.05, zb), 0.025, 10)
        for s in (1, -1):
            bm_cyl((s * 0.62, BEAM_Y + 0.05, zb), (s * 0.62, BEAM_Y + 0.05, z - 0.02), 0.025, 10, bm)
        b.mesh_object(f"AntiRollBar_{n}", bm, m["dark"], ax, rig="fixed", note="fixed to the axle; drop links (RollLink) to the frame")
        for s, side in ((1, "L"), (-1, "R")):
            b.empty(f"RollLinkLow_{n}{side}", T(s * 0.62, BEAM_Y + 0.05, zb), ax, size=0.03)
            b.empty(f"RollLinkTop_{n}{side}", T(s * 0.62, RAIL_BOTTOM - 0.02, zb), node("Frame"), size=0.03)
            link_between(b, f"RollLink_{n}{side}", f"RollLinkLow_{n}{side}", f"RollLinkTop_{n}{side}", ax, 0.015, m["steel"])
    # Load-sharing rockers (CHASSIS.frontRocker): on each side, under the rail between axle 1's rear eye and axle 2's front eye,
    # a rocker on a bracket, a shackle up from each of its ends to a spring's eye. A stand-in (provisional): it rocks up to
    # drawnAngle as the two seats part by the rocker's travel; the springs' eyes stay put (they would have to move by the whole
    # difference, which no rocker in the 0.3 m between them can).
    ey = eye_y + 0.015
    z1e, z2e = AXLE_Z[0] - half, AXLE_Z[1] + half
    zm = (z1e + z2e) / 2
    py = ey - 0.075
    arm = 0.11
    for s, side in ((1, "L"), (-1, "R")):
        x = s * SUSP["frontSeatX"]
        bmb = bmesh.new()
        shapes.box(0.16, 0.014, 0.2, (x, RAIL_BOTTOM - 0.007, zm), bmb)
        for d in (1, -1):
            cheek = [(zm - 0.09, RAIL_BOTTOM - 0.007), (zm + 0.09, RAIL_BOTTOM - 0.007), (zm + 0.035, py - 0.03), (zm - 0.035, py - 0.03)]
            shapes.prism(cheek, x + d * 0.066 - 0.005, x + d * 0.066 + 0.005, bmb)
        shapes.join(bmb, shapes.set_material(shapes.cylinder((x - 0.078, py, zm), (x + 0.078, py, zm), 0.018, 10), 1))
        for d in (1, -1):
            shapes.join(bmb, shapes.set_material(shapes.cylinder((x + d * 0.078, py, zm), (x + d * 0.09, py, zm), 0.026, 6), 1))
        b.mesh_object(f"RockerBracket_{side}", bmb, [m["frame"], m["steel"]], node("Frame"), smooth=True)
        rk = b.empty(f"Rocker_{side}", T(x, py, zm), node("Frame"), size=0.05, rig="rocker", axis=[1, 0, 0],
                     note="the front springs' load-sharing rocker: turns about X as axle 1's seat on this side rises above axle 2's (a stand-in)")
        bmr = bmesh.new()
        for d in (1, -1):  # two plates either side of the shackles: a lever with a boss at each end and at the pivot
            prof = [(zm - arm - 0.025, py - 0.012), (zm - 0.03, py - 0.04), (zm + 0.03, py - 0.04), (zm + arm + 0.025, py - 0.012),
                    (zm + arm + 0.025, py + 0.022), (zm + 0.03, py + 0.035), (zm - 0.03, py + 0.035), (zm - arm - 0.025, py + 0.022)]
            shapes.prism(prof, x + d * 0.045 - 0.008, x + d * 0.045 + 0.008, bmr)
        for zz in (zm - arm, zm + arm):
            shapes.join(bmr, shapes.set_material(shapes.cylinder((x - 0.058, py, zz), (x + 0.058, py, zz), 0.014, 10), 1))
        b.mesh_object(f"RockerPlates_{side}", bmr, [m["frame"], m["steel"]], rk, smooth=True)
        for n, ze, zr in ((1, z1e, zm + arm), (2, z2e, zm - arm)):
            b.empty(f"RockerEnd_{n}{side}", T(x, py, zr), rk, size=0.03)
            b.empty(f"RockerEye_{n}{side}", T(x, ey, ze), node("Frame"), size=0.03)
            link_between(b, f"RockerShackle_{n}{side}", f"RockerEnd_{n}{side}", f"RockerEye_{n}{side}", rk, 0.018, m["steel"])
    return b


def bogie():
    """The rear walking-beam bogie: trunnion cross-tube and brackets on the frame, a beam (leaf spring) each side pivoting on
    its trunnion, ends on axles 3 and 4; reaction rods locating the axles."""
    b = Builder("bogie")
    m = b.m
    fr = node("Frame")
    sx = SUSP["rearSeatX"]
    bm = bm_cyl((-sx - 0.12, TRUNNION_Y, BOGIE_Z), (sx + 0.12, TRUNNION_Y, BOGIE_Z), 0.07, 16)
    for s in (1, -1):  # brackets from the rails down to the tube
        bm_box(0.1, RAIL_BOTTOM - TRUNNION_Y + 0.08, 0.32, (s * (RAIL_X + 0.02), (RAIL_BOTTOM + TRUNNION_Y) / 2, BOGIE_Z), bm)
    b.mesh_object("Trunnion", bm, m["frame"], fr)
    # Bump stops under the rails over each rear axle's seats (spec: rearEndStop).
    stop_low = BEAM_Y + 0.115 + SUSP["rearEndStop"] + 0.005
    bms = None
    for i in (2, 3):
        for s in (1, -1):
            bms = bm_box(0.1, RAIL_BOTTOM - stop_low, 0.18, (s * sx, (RAIL_BOTTOM + stop_low) / 2, AXLE_Z[i]), bms)
    b.mesh_object("BumpStops", bms, m["rubber"], fr)
    half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    end_y = BEAM_Y + 0.115
    twist = math.degrees(math.atan(SUSP["beamTwist"] / 2 / half))
    for s, side in ((1, "L"), (-1, "R")):
        pivot = b.empty(f"Beam_{side}", T(s * sx, TRUNNION_Y, BOGIE_Z), fr, size=0.15,
                        rig="beam", axis=[1, 0, 0], limitsDeg=[round(-twist, 2), round(twist, 2)],
                        shapeKeys={"Bump": SUSP["rearBump"], "Rebound": SUSP["rearRebound"]},
                        note="pivots about its trunnion (positive lifts its front end, on axle 3); its leaves bend (Bump, Rebound) as the trunnion's spring deflects")
        sp = leaf_spring(b, f"BeamSpring_{side}", s * sx, BOGIE_Z, half, end_y, TRUNNION_Y - 0.03, 5, 0.1, pivot,
                         SUSP["rearBump"], SUSP["rearRebound"], m["spring"], invert=True)
        sp["rig"] = "leaf"
        bmc = bm_box(0.16, 0.12, 0.3, (s * sx, TRUNNION_Y, BOGIE_Z))  # the beam's clamp on the trunnion
        b.mesh_object(f"BeamClamp_{side}", bmc, m["dark"], pivot)
    # Reaction rods: a lower rod each side from the trunnion bracket to each axle (they keep the axles square).
    for i in (2, 3):
        n = i + 1
        ax = node(f"Axle_{n}")
        for s, side in ((1, "L"), (-1, "R")):
            hi = (s * (sx - 0.12), TRUNNION_Y - 0.12, BOGIE_Z + (0.18 if i == 2 else -0.18))
            lo = (s * (sx - 0.12), BEAM_Y - 0.06, AXLE_Z[i] + (-0.1 if i == 2 else 0.1))
            b.empty(f"RodFrame_{n}{side}", T(*hi), fr, size=0.03)
            b.empty(f"RodAxle_{n}{side}", T(*lo), ax, size=0.03)
            link_between(b, f"ReactionRod_{n}{side}", f"RodFrame_{n}{side}", f"RodAxle_{n}{side}", fr, 0.03, m["dark"])
    return b


# ---- The drive line ------------------------------------------------------------------------------------------------------
# Along the crank's axis (CRANK_Y, X 0), front to back: the V6, flywheel and clutch, the gearbox to 0.84 (powertrain.py), then the
# transfer case -0.40 to 0.20 below it (driveparts.py). provisional stations.
TC_FRONT, TC_BACK = 0.2, -0.4
TC_Y = (GEO["clearanceFrame"], 1.12)
TC_OUT_Y = 0.7


def belt(pulleys, z, width=0.022, thick=0.008):
    """A flat belt round pulleys [(x, y, r)] in the plane at truck z: the pulleys' hull, `width` along z."""
    from mathutils.geometry import convex_hull_2d
    pts = [Vector((cx + (r + thick / 2) * math.cos(2 * math.pi * k / 40), cy + (r + thick / 2) * math.sin(2 * math.pi * k / 40)))
           for cx, cy, r in pulleys for k in range(40)]
    loop = [pts[i] for i in convex_hull_2d(pts)]
    area = sum(loop[i].x * loop[i - 1].y - loop[i - 1].x * loop[i].y for i in range(len(loop)))
    if area > 0:
        loop.reverse()
    n = len(loop)
    bm = bmesh.new()
    rings = []
    for i in range(n):
        p, a_, c = loop[i], loop[i - 1], loop[(i + 1) % n]
        t = (c - a_).normalized()
        out = Vector((-t.y, t.x)) * -1  # outward, for a clockwise loop
        ring = []
        for dz in (-width / 2, width / 2):
            for dr in (-thick / 2, thick / 2):
                q = p + out * dr
                ring.append(bm.verts.new(T(q.x, q.y, z + dz)))
        rings.append(ring)
    for i in range(n):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for j0, j1 in ((0, 1), (1, 3), (3, 2), (2, 0)):
            bm.faces.new((r0[j0], r1[j0], r1[j1], r0[j1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def about(bm, point):
    """Moves a bmesh built in place so its origin is at truck `point`; returns the matrix to place the object there."""
    at = Matrix.Translation(T(*point))
    shapes.transform(bm, at.inverted())
    return at


THIS = sys.modules[__name__]


def engine():
    return powertrain.engine(THIS)


def gearbox():
    return powertrain.gearbox(THIS)


def transfer():
    return driveparts.transfer(THIS)


def axleinsides():
    return driveparts.axle_insides(THIS)


def brakes():
    return driveparts.brakes(THIS)


def steeringinsides():
    return driveparts.steering_insides(THIS)


def air():
    return driveparts.air(THIS)


PROPS = [
    ("Prop_1", "GearboxOut", "TransferIn"),
    ("Prop_2", "TransferFront", "Pinion_2"),
    ("Prop_3", "ThroughOut_2", "Pinion_1"),
    ("Prop_4", "TransferRear", "Pinion_3"),
    ("Prop_5", "ThroughOut_3", "Pinion_4"),
]


def aim(a, b_):
    """A matrix at Blender point a whose local Z points at b."""
    d = b_ - a
    return Matrix.Translation(a) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()


def prop_half(length, r, yoke_r, thin):
    """Half a propshaft along local +Z from a joint at the origin: the yoke (a hub and two ears), the cross with its four
    bearing caps, and a tube reaching past halfway: the thick half ends in the slip joint's seal, the thin one is the
    splined shaft. Materials: 0 dark, 1 steel."""
    bm = bmesh.new()
    seg = 16
    tube_r = r * (0.72 if thin else 1.0)
    z0, z1 = 0.1, 0.07 + length / 2 + 0.08
    tube = shapes.revolve([(0.0, z0), (tube_r, z0), (tube_r, z1), (0.0, z1)], seg, Matrix.Identity(4))
    shapes.set_material(tube, 1 if thin else 0)
    shapes.join(bm, tube)
    shapes.join(bm, shapes.set_material(shapes.revolve([(0.0, 0.055), (0.035, 0.055), (0.05, 0.075), (0.05, 0.1), (tube_r + 0.006, 0.11),
                                                        (tube_r + 0.006, 0.125), (0.0, 0.125)], seg, Matrix.Identity(4)), 0))  # yoke hub, weld
    for sx in (1, -1):  # ears up to the cross
        ear = shapes.plate([(-0.03, -0.012), (0.03, -0.012), (0.026, 0.06), (-0.026, 0.06)], 0.018,
                           Matrix(((0, 0, 1, sx * yoke_r), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))  # u across, v along, thick in X
        shapes.join(bm, shapes.set_material(ear, 0))
    for axis in ("Y", "X"):  # the cross and its caps
        rot = Matrix.Rotation(math.radians(90), 4, axis)
        arm = shapes.revolve([(0.0, -yoke_r - 0.012), (0.016, -yoke_r - 0.012), (0.016, yoke_r + 0.012), (0.0, yoke_r + 0.012)], 10, rot)
        shapes.join(bm, shapes.set_material(arm, 1))
        for sgn in (1, -1):
            cap = shapes.revolve([(0.0, 0.0), (0.024, 0.0), (0.024, 0.022), (0.0, 0.022)], 12,
                                 rot @ Matrix.Translation((0, 0, sgn * (yoke_r - 0.011) - 0.011)))
            shapes.join(bm, shapes.set_material(cap, 1))
    if not thin:  # the slip joint's seal and a balance weight
        shapes.join(bm, shapes.set_material(shapes.revolve([(tube_r - 0.004, z1 - 0.04), (tube_r + 0.01, z1 - 0.035), (tube_r + 0.01, z1),
                                                            (tube_r - 0.004, z1)], seg, Matrix.Identity(4)), 1))
        weight = bmesh.new()
        bmesh.ops.create_cube(weight, size=1.0, matrix=Matrix.Translation((0, tube_r + 0.003, z0 + 0.2)) @ Matrix.Diagonal((0.045, 0.008, 0.035, 1)))
        shapes.join(bm, shapes.set_material(weight, 1))
    return bm


def propshafts():
    """Five propshafts, each two halves on a slip joint between its universal joints; the rig aims each half at the
    other joint and spins it."""
    b = Builder("propshafts")
    m = b.m
    dt = node("Drivetrain")
    for name, a_name, b_name in PROPS:
        a = node(a_name).matrix_world.translation
        c = node(b_name).matrix_world.translation
        length = (c - a).length
        top = b.empty(name, a, dt, size=0.05, rig="prop", ends=[a_name, b_name], length=round(length, 4),
                      note="each half sits at its joint and is aimed at the other; both spin about their local Z; the tube telescopes")
        b.mesh_object(f"{name}_Front", prop_half(length, 0.05, 0.05, False), [m["dark"], m["steel"]], top, aim(a, c), smooth=True)
        b.mesh_object(f"{name}_Rear", prop_half(length, 0.05, 0.05, True), [m["dark"], m["steel"]], top, aim(c, a), smooth=True)
    return b


# ---- Cab, steering, tanks, lamps, ballast ------------------------------------------------------------------------------------

DOOR_FRONT = 3.38  # the doors' hinges; the steps are below their back edge, between the wheels of axles 1 and 2
DOOR_BACK = CAB_BACK + 0.12  # clear of the cab's rounded back corner
WINDOW_LOW = 2.22


def ring_mesh(r, tube, segments=32, tube_seg=8):
    """A torus about local Z (a steering wheel's rim)."""
    bm = bmesh.new()
    rings = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        ring = []
        for j in range(tube_seg):
            b_ = 2 * math.pi * j / tube_seg
            rr = r + tube * math.cos(b_)
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), tube * math.sin(b_))))
        rings.append(ring)
    for i in range(segments):
        r0, r1 = rings[i], rings[(i + 1) % segments]
        for j in range(tube_seg):
            bm.faces.new((r0[j], r1[j], r1[(j + 1) % tube_seg], r0[(j + 1) % tube_seg]))
    return bm


def cab_shape():
    """The styled cab's envelope and openings (cabshell.py), from the spec's numbers."""
    arch = (AXLE_Z[0] - 0.68, AXLE_Z[0] + 0.62, 0.62, CAB_FLOOR + 0.12)  # axle 1's tyres rise 0.27 m when the axle tilts
    return cabshell.Cab(CAB_BACK, CAB_FRONT, CAB_FLOOR, CAB_ROOF, CAB_HALF, DOOR_BACK, DOOR_FRONT, WINDOW_LOW, arch)


def cab():
    """A cab-over day cab you can sit in: the pressed skin with its glass, rubbers, grille and visor, doors on hinges, the
    dashboard, seats, the steering wheel, pedals, the gear lever with its range switch and splitter button, gauges, the
    hand valve, the engine brake stalk, the lock and front drive switches, mirrors."""
    b = Builder("cab")
    m = b.m
    C = cab_shape()
    mats = [m[k] for k in cabshell.MAT]
    zc = (CAB_BACK + CAB_FRONT) / 2
    cb = b.empty("Cab", T(0, CAB_FLOOR, zc), root(), size=0.3, note="mounted on the frame (no tilt here)")
    body, doors = C.body()
    b.mesh_object("CabShell", body, mats, cb, smooth=True)
    glass, seals = C.glazing()
    b.mesh_object("CabGlass", glass, mats, cb)
    trim = shapes.join(seals, C.grille_insert(), C.visor(), C.flares(), C.wipers(), C.grab_handles(), C.roof_fittings(), C.mounts(RAIL_X, RAIL_TOP))
    b.mesh_object("CabTrim", trim, mats, cb, smooth=True)
    # Doors on hinges at their front edges, cut from the same skin.
    for s, side in ((1, "L"), (-1, "R")):
        hinge = b.empty(f"Door_{side}", T(s * CAB_HALF, CAB_FLOOR, DOOR_FRONT), cb, size=0.1,
                        rig="hinge", axis=[0, 1, 0], limitsDeg=[-70, 0] if s > 0 else [0, 70], note="opens outward about its front edge (the left door negative about +Y)")
        dglass, dseals = C.door_glazing(s)
        b.mesh_object(f"DoorPanel_{side}", shapes.join(doors[s], dseals, C.door_hardware(s)), mats, hinge, smooth=True)
        b.mesh_object(f"DoorGlass_{side}", dglass, mats, hinge)
        # Mirrors on two arms from the front pillar: a main glass and a wide-angle one below it, in one tall housing each; a
        # kerb mirror over the passenger's door and a small one ahead of the windscreen's corner to see close in front.
        z0, zm = 3.93, 4.2
        xm = s * (CAB_HALF + 0.158)  # its outer edge inside the width plus 0.25 (the outline test)
        at = lambda y, z: s * (C.side_x(y, z) - 0.01)
        bmm = shapes.tube_path([(at(3.16, z0 - 0.1), 3.16, z0 - 0.1), (s * (CAB_HALF + 0.06), 3.16, zm - 0.08), (xm, 3.1, zm + 0.03), (xm, 2.9, zm + 0.03)], 0.013, 8)
        shapes.tube_path([(at(2.14, z0), 2.14, z0), (s * (CAB_HALF + 0.07), 2.16, zm - 0.05), (xm, 2.22, zm + 0.03), (xm, 2.42, zm + 0.03)], 0.013, 8, bmm)
        shapes.set_material(bmm, cabshell.PLASTIC)
        glass_i = len(cabshell.MAT)
        for y, h in ((2.77, 0.38), (2.45, 0.19)):
            housing = shapes.frame_at((xm, y, zm), (1, 0, 0.25 * s), (0, 1, 0))  # its glass looks back on both sides
            body_ = shapes.plate(shapes.rounded_rect(0.215, h, 0.045), 0.075, housing)
            shapes.bevel(body_, 0.018, 2, [e for e in body_.edges if all(abs((housing.inverted() @ v.co).z - 0.0375) < 1e-4 for v in e.verts)])
            shapes.join(bmm, shapes.set_material(body_, cabshell.PLASTIC))
            shapes.join(bmm, shapes.set_material(shapes.plate(shapes.rounded_rect(0.19, h - 0.025, 0.035), 0.005, housing, offset=-0.038), glass_i))
        if s < 0:
            kerb = shapes.frame_at((s * (C.half_at(3.2) + 0.13), 3.2, 3.2), (0, 0, 1), (-s * 0.75, 0.65, 0))
            shapes.join(bmm, shapes.set_material(shapes.plate(shapes.rounded_rect(0.2, 0.15, 0.04), 0.05, kerb), cabshell.PLASTIC))
            shapes.join(bmm, shapes.set_material(shapes.tube_path([(s * (C.half_at(3.25) - 0.01), 3.25, 3.2), (s * (C.half_at(3.2) + 0.12), 3.22, 3.2)], 0.012, 8), cabshell.PLASTIC))
            zf = C.surface(1.0, 3.12)
            front_m = shapes.frame_at((s * 0.92, 3.0, zf + 0.26), (1, 0, 0), (0, 0.6, 0.8))
            shapes.join(bmm, shapes.set_material(shapes.plate(shapes.rounded_rect(0.2, 0.13, 0.04), 0.045, front_m), cabshell.PLASTIC))
            shapes.join(bmm, shapes.set_material(shapes.tube_path([(s * 0.98, 3.17, C.surface(0.98, 3.17) - 0.01), (s * 0.95, 3.15, zf + 0.2), (s * 0.92, 3.03, zf + 0.26)], 0.012, 8), cabshell.PLASTIC))
        b.mesh_object(f"Mirror_{side}", bmm, mats + [m["mirror"]], cb, smooth=True)
    # Inside: the dash, engine tunnel and footwells, seats (cabinside.py).
    I = cabinside.Inside(C, DRIVER_X)
    inner = mats + [m["interior_light"]]
    b.mesh_object("CabInterior", shapes.join(I.dash(), C.tunnel(), I.footwells(), I.overhead()), inner, cb, smooth=True)
    for s, side in ((1, "Driver"), (-1, "Passenger")):
        x, z = s * DRIVER_X, 2.95
        b.mesh_object(f"Seat_{side}", I.seat_base(x, z, CAB_FLOOR), inner, cb, smooth=True)
        air = b.empty(f"SeatAir_{side}", T(x, CAB_FLOOR + 0.11, z), cb, size=0.05, rig="seatair", note="the air spring's bellows: squeezed along Y as the seat sinks")
        b.mesh_object(f"SeatBellows_{side}", I.seat_bellows(x, z, CAB_FLOOR), inner, air, smooth=True)
        top = b.empty(f"SeatTop_{side}", T(x, CAB_FLOOR + 0.39, z), cb, size=0.05, rig="seat", height=0.28, note="rides on its air spring: up and down along Y")
        b.mesh_object(f"SeatCushions_{side}", I.seat_top(x, z, CAB_FLOOR), inner, top, smooth=True)
    # Steering wheel on its column, tilted toward the driver.
    wc = Vector((DRIVER_X, 2.3, 3.62))
    col_low = Vector((DRIVER_X, 1.55, 4.0))
    d = (wc - col_low).normalized()
    wheel_at = Matrix.Translation(T(*wc)) @ TD(*d).to_track_quat("Z", "Y").to_matrix().to_4x4()
    sw = b.empty("SteeringWheel", wheel_at, cb, size=0.1, rig="spin", axis=[0, 1, 0],
                 turnsLockToLock=STEER["turnsLockToLock"], ratio=STEER["ratio"],
                 note="turns about its column: its own Z in Blender, its own Y in the glTF (`axis`); positive turns the truck left")
    b.mesh_object("SteeringWheelRim", I.wheel(wheel_at), [m["trim"], m["plastic"], m["chrome"]], sw, smooth=True)
    col = shapes.cylinder(tuple(col_low), tuple(wc - d * 0.07), 0.035, 12)
    shroud_at = wc - d * 0.16
    shapes.join(col, shapes.revolve([(0.0, -0.13), (0.055, -0.13), (0.075, -0.05), (0.078, 0.02), (0.066, 0.09), (0.0, 0.095)], 20,
                                    Matrix.Translation(T(*shroud_at)) @ TD(*d).to_track_quat("Z", "Y").to_matrix().to_4x4()))
    b.mesh_object("SteeringColumn", col, m["plastic"], cb, smooth=True)
    # The stalks: the engine brake's on the right (four positions: off, 0, 1, 2), the indicators' and main beam's on the left.
    stalk_at = wc - d * 0.12
    st = b.empty("EngineBrakeStalk", T(*stalk_at), cb, size=0.04, rig="positions", axis=[1, 0, 0],
                 positionsDeg={"off": 0, "0": 10, "1": 20, "2": 30}, note="swings down a step per position")
    b.mesh_object("EngineBrakeStalkBody", I.stalk(tuple(stalk_at), -1), [m["trim"], m["gauge_white"]], st, smooth=True)
    ls = b.empty("LampStalk", T(*stalk_at), cb, size=0.04, rig="positions", axis=[0, 0, 1], positionsDeg={"right": 9, "off": 0, "left": -9},
                 note="up to indicate right, down for left (about Z); pushed forward for main beam, pulled to flash (about Y)")
    b.mesh_object("LampStalkBody", I.stalk(tuple(stalk_at), 1), [m["trim"], m["gauge_white"]], ls, smooth=True)
    # Pedals hanging from under the dash: clutch, brake, accelerator (ribbed rubber pads).
    for name, x in (("Clutch", DRIVER_X + 0.18), ("Brake", DRIVER_X), ("Accelerator", DRIVER_X - 0.18)):
        pivot = (x, 2.0, 4.15)
        pad = (x, 1.62, 4.02)
        pd = b.empty(f"Pedal_{name}", T(*pivot), cb, size=0.04, rig="hinge", axis=[1, 0, 0], limitsDeg=[0, 22],
                     note="pressed swings the pad forward")
        bmp = shapes.cylinder(pivot, pad, 0.012, 8)
        w = 0.09 if name != "Accelerator" else 0.07
        shapes.rounded_box(w, 0.13, 0.025, (x, pad[1], pad[2] + 0.01), r=0.008, bm=bmp)
        for k in range(4):
            shapes.box(w - 0.01, 0.008, 0.006, (x, pad[1] - 0.045 + k * 0.03, pad[2] - 0.004), bmp)
        b.mesh_object(f"PedalArm_{name}", bmp, m["dark"], pd)
    # Gear lever on the tunnel in a rubber boot, with the range switch (front of the knob) and splitter button (side).
    lp = (0.3, CAB_FLOOR + 0.46, 3.22)
    knob = (0.32, 2.42, 3.17)
    lv = b.empty("GearLever", T(*lp), cb, size=0.05, rig="lever",
                 gate={"across": [0, 0, 1], "along": [1, 0, 0], "acrossDeg": 12, "alongDeg": 14},
                 note="swings across the gate about Z and along a slot about X (shifter.ts's gate)")
    bml = shapes.set_material(shapes.cylinder(lp, knob, 0.012, 10), 1)
    k_at = shapes.axis_matrix(knob, (0, 1, -0.16))
    shapes.join(bml, shapes.revolve([(0.0, -0.075), (0.02, -0.075), (0.026, -0.05), (0.031, -0.02), (0.04, 0.012), (0.041, 0.03), (0.034, 0.04), (0.0, 0.043)], 20, k_at))
    b.mesh_object("GearLeverBody", bml, [m["trim"], m["chrome"]], lv, smooth=True)
    b.empty("KnobPlate", cabinside.node_of(shapes.frame_at(tuple(Vector(knob) + Vector((0, 0.0445, -0.007))), (1, 0, 0), (0, 0.16, 1))), lv, size=0.02, size_m=[0.058, 0.058],
            note="the gate's pattern on top of the knob, drawn by the app")
    boot = shapes.revolve([(0.0, 0.0), (0.09, 0.0), (0.075, 0.04), (0.06, 0.06), (0.045, 0.1), (0.02, 0.16), (0.0, 0.16)], 16,
                          shapes.axis_matrix((lp[0], CAB_FLOOR + 0.42, lp[2]), (0, 1, 0)))
    b.mesh_object("GearLeverBoot", boot, m["seal"], cb, smooth=True)
    b.mesh_object("RangeSwitch", bm_box(0.018, 0.026, 0.016, (knob[0], knob[1] - 0.012, knob[2] + 0.037)), m["collar"], lv,
                  rig="slide", axis=[0, 1, 0], stations={"low": -0.008, "high": 0.008})
    b.mesh_object("SplitterButton", bm_box(0.014, 0.02, 0.02, (knob[0] + 0.037, knob[1] - 0.002, knob[2])), m["collar"], lv,
                  rig="slide", axis=[1, 0, 0], stations={"lo": 0.0, "hi": -0.006})
    # The instruments: rims, stops and needles; the numbers, the screen and the tell-tales are the app's (src/scene/cabFaces.ts), drawn
    # at the places these nodes and extras give. A needle's mesh keeps the panel's axes, so it turns about its own Z.
    plate_ = I.cluster(0.003)
    on_panel = lambda f: cabinside.node_of(f)
    w, h = cabinside.PANEL
    cl = b.empty("Cluster", on_panel(I.cluster(0.0045)), cb, size=0.05, size_m=[w, h], dials={k: list(v) for k, v in cabinside.DIALS.items()},
                 screen=list(cabinside.SCREEN), tells=list(cabinside.TELLS), sweepDeg=cabinside.SWEEP, note="the instrument panel: X left, Y up, Z into it; the app draws its faces")
    for name, (x, y, r) in cabinside.DIALS.items():
        f = plate_ @ Matrix.Translation((x, y, 0))
        g = b.empty(f"Gauge_{name}", on_panel(f), cl, size=0.03)
        ring = shapes.revolve([(r - 0.001, 0.0), (r + 0.001, -0.007), (r + 0.004, -0.008), (r + 0.007, -0.005), (r + 0.007, 0.0)], 40 if r > 0.05 else 24, f)
        shapes.join(ring, shapes.set_material(shapes.revolve([(0.0, 0.0), (r, 0.0), (r, 0.002), (0.0, 0.002)], 40 if r > 0.05 else 24, f), 1))
        b.mesh_object(f"GaugeFace_{name}", ring, [m["chrome"], m["gauge"]], g, smooth=True)
        a = math.radians(-cabinside.SWEEP / 2)
        needle = shapes.plate([(-0.0022, -0.2 * r), (0.0022, -0.2 * r), (0.0008, 0.84 * r), (-0.0008, 0.84 * r)], 0.0016, f @ Matrix.Rotation(a, 4, "Z"), offset=-0.0055)
        hub = shapes.revolve([(0.0, -0.0085), (0.1 * r + 0.0025, -0.0085), (0.12 * r + 0.003, -0.002), (0.0, -0.002)], 16, f)
        shapes.join(needle, shapes.set_material(hub, 1))
        home = on_panel(f)
        shapes.transform(needle, home.inverted())
        b.mesh_object(f"Needle_{name}", needle, [m["needle"], m["seal"]], g, at=home, rig="needle", axis=[0, 0, 1], sweepDeg=cabinside.SWEEP)
    # Switches: the rockers beside the driver, each with the lamp or drive it works (`switch`); the headlamps' and locks' knobs.
    for name, f, w, h in I.rockers():
        q = b.empty("FrontDriveSwitch" if name == "frontDrive" else f"Switch_{name}", on_panel(f), cb, size=0.03, rig="positions", axis=[1, 0, 0],
                    positionsDeg={"off": -7, "on": 7}, switch=name, size_m=[w, h])
        b.mesh_object(f"{q.name}_Rocker", I.rocker(f, w, h), mats, q)
    head = I.lower(1.0, 2.245, 0.0)
    hs = b.empty("HeadSwitch", on_panel(head), cb, size=0.03, rig="positions", axis=[0, 0, 1], positionsDeg={"auto": -40, "off": 0, "side": 40, "dipped": 80},
                 switch="head", note="the headlamp switch: Auto, Off, Side, Dipped")
    b.mesh_object("HeadSwitchKnob", I.knob(head, 0.026, 0.026), [m["plastic"], m["gauge_white"]], hs, smooth=True)
    locks = I.lower(-0.02, 2.2, 0.0)
    ls = b.empty("LockSwitch", on_panel(locks), cb, size=0.03, rig="positions", axis=[0, 0, 1],
                 positionsDeg={"0": 0, "1": -40, "2": -80, "3": -120}, switch="locks", note="the differential locks' rotary switch")
    b.mesh_object("LockSwitchKnob", I.knob(locks, 0.022, 0.024), [m["plastic"], m["gauge_white"]], ls, smooth=True)
    # The spring brakes' hand valve, on the upright face beside the driver's knee: a stubby lever in a gate.
    vf = I.lower(0.16, 2.2, 0.0)
    hv = b.empty("HandValve", on_panel(vf @ Matrix.Translation((0, 0, 0.012))), cb, size=0.03, rig="hinge", axis=[1, 0, 0], limitsDeg=[-60, 0],
                 note="the spring brakes' hand valve: down is parked")
    lever = shapes.revolve([(0.0, 0.0), (0.0065, 0.0), (0.006, -0.06), (0.0, -0.06)], 10, vf @ Matrix.Rotation(math.radians(25), 4, "X"))
    shapes.set_material(lever, 1)
    shapes.revolve([(0.0, -0.1), (0.014, -0.096), (0.019, -0.08), (0.016, -0.062), (0.0, -0.056)], 16, vf @ Matrix.Rotation(math.radians(25), 4, "X"), lever)
    b.mesh_object("HandValveLever", lever, [m["tail"], m["chrome"]], hv, smooth=True)
    gate = shapes.plate(shapes.rounded_rect(0.06, 0.1, 0.012), 0.014, vf)
    shapes.join(gate, shapes.set_material(shapes.plate(shapes.rounded_rect(0.018, 0.07, 0.008), 0.017, vf), 1))
    b.mesh_object("HandValveGate", gate, [m["plastic"], m["seal"]], cb, smooth=True)
    return b


def steering():
    """Steering box on the left rail, pitman arm (a bell crank), drag link to axle 1, relay link and lever to axle 2's drag
    link, tie rods across both axles, the intermediate shaft from the column."""
    b = Builder("steering")
    m = b.m
    fr = node("Frame")
    L = LINKAGE
    pivot, relay = L["pitman"], L["relay"]

    def arm(name, at, ends, note):
        """An arm swinging about X at `at`: a boss on its shaft, a tapered bar and a ball for each of its joints."""
        o = b.empty(name, T(*at), fr, size=0.05, rig="crank", axis=[1, 0, 0], note=note)
        bma = shapes.cylinder((at[0] - 0.03, at[1], at[2]), (at[0] + 0.02, at[1], at[2]), 0.045, 16)
        for end_name, end in ends:
            shapes.join(bma, shapes.cylinder(tuple(at), tuple(end), 0.03, 12, r1=0.022))
            bm_sphere(end, 0.03, bma, 12, 6)
            b.empty(end_name, T(*end), o, size=0.03)
        b.mesh_object(f"{name}Body", bma, m["steel"], o, smooth=True)

    # The box on top of the left rail, its bracket down the rail's outer face.
    bmb = bm_box(0.1, 0.2, 0.2, (0.46, RAIL_TOP + 0.115, pivot[2]))
    bm_box(0.08, 0.02, 0.24, (0.46, RAIL_TOP + 0.01, pivot[2]), bmb)
    shapes.join(bmb, shapes.cylinder((0.5, *pivot[1:]), tuple(pivot), 0.028, 16))  # the sector shaft
    b.mesh_object("SteeringBox", bmb, m["casing"], fr)
    b.mesh_object("SteeringPump", bm_cyl((0.324, 1.1, 2.665), (0.324, 1.1, 2.775), 0.05, 16), m["casing"], node("Engine"), note="on the front of the timing case, turned by the air compressor's gear")
    arm("PitmanArm", pivot, (("PitmanLow", L["pitmanDrag"]), ("PitmanHigh", L["pitmanRelay"])), "turned by the box; swings about X")
    arm("RelayLever", relay, (("RelayLow", L["relayDrag"]), ("RelayHigh", L["relayIn"])), "swings about X on the left rail, between the front axles")
    b.mesh_object("RelayBracket", merge(bm_box(0.016, 0.16, 0.12, (0.505, relay[1] - 0.06, relay[2])), shapes.cylinder((0.5, relay[1], relay[2]), tuple(relay), 0.024, 16)), m["frame"], fr)

    link_between(b, "DragLink_1", "PitmanLow", "DragBall_1", fr, 0.022, m["steel"])
    link_between(b, "RelayLink", "PitmanHigh", "RelayHigh", fr, 0.022, m["steel"],
                 stretch=True, note="drawn as long as its ends are apart (src/sim/linkage.ts)")
    link_between(b, "DragLink_2", "RelayLow", "DragBall_2", fr, 0.022, m["steel"])
    link_between(b, "TieRod_1", "TieArm_1L", "TieArm_1R", node("Axle_1"), 0.02, m["steel"])
    link_between(b, "TieRod_2", "TieArm_2L", "TieArm_2R", node("Axle_2"), 0.02, m["steel"])
    # From the column's foot to the box's input, which looks forward: a joint at each end, turning as the handwheel does.
    hy = SPEC["STEERING"]["hydraulics"]
    foot, inlet = (DRIVER_X, CAB_FLOOR + 0.05, 4.03), (0.455, pivot[1] + hy["sector"] + 0.021, pivot[2] + 0.17)
    up = Vector(foot) - Vector(inlet)
    d = tuple(up.normalized())
    ish = shapes.cylinder(tuple(Vector(inlet) + up * 0.12), tuple(Vector(inlet) + up * 0.88), 0.014, 12)
    shapes.cylinder(tuple(Vector(inlet) + up * 0.4), tuple(Vector(inlet) + up * 0.88), 0.019, 12, ish)
    for p, q in ((inlet, 0.13), (foot, 0.87)):
        shapes.cylinder(tuple(Vector(inlet) + up * q), tuple(Vector(inlet) + up * (0.03 if q < 0.5 else 0.97)), 0.021, 10, ish)
        bm_sphere(p, 0.017, ish, 10, 6)
    mv = about(ish, inlet)
    b.mesh_object("IntermediateShaft", ish, m["steel"], fr, at=mv, smooth=30, rig="spin", axis=[round(v, 6) for v in d], by=[["wheel", 1]],
                  note="from the column through the cab floor to the box, a joint at each end")
    return b


def fender(radius, half_angle, width, thick, centre, segments=14, bm=None, lip=0.03):
    """A curved mudguard: an arc of `radius` about a wheel centre (truck point), over the top +- half_angle (degrees),
    `width` across, its edges turned down by `lip`."""
    out = bmesh.new()
    cx, cy, cz = centre
    rows = []
    for i in range(segments + 1):
        a = math.radians(-half_angle + 2 * half_angle * i / segments)
        ring = []
        for u, dr in ((-width / 2, -lip), (-width / 2 + 0.02, 0.0), (width / 2 - 0.02, 0.0), (width / 2, -lip)):
            for t in (0.0, thick):
                r = radius + dr + t
                ring.append(out.verts.new(T(cx + u, cy + r * math.cos(a), cz + r * math.sin(a))))
        rows.append(ring)
    for i in range(segments):
        a_, b_ = rows[i], rows[i + 1]
        for k in range(3):
            o0, o1 = 2 * k + 1, 2 * k + 3  # outer surface
            i0, i1 = 2 * k, 2 * k + 2
            out.faces.new((a_[o0], b_[o0], b_[o1], a_[o1]))
            out.faces.new((a_[i1], b_[i1], b_[i0], a_[i0]))
        out.faces.new((a_[0], b_[0], b_[1], a_[1]))
        out.faces.new((a_[7], b_[7], b_[6], a_[6]))
    for ring in (rows[0], rows[-1]):
        for k in range(3):
            try:
                out.faces.new((ring[2 * k], ring[2 * k + 1], ring[2 * k + 3], ring[2 * k + 2]))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(out, faces=out.faces[:])
    return shapes.join(bm, out) if bm is not None else out


SPARE_POSTS_Z, SPARE_POST_X = 1.9, 0.6  # the spare wheel carrier's posts, outside the V6's heads
SIDE_RAIL_Z = (-0.93, 0.6)
SIDE_RAIL_POSTS = (-0.375, 0.64)


def tanks():
    """Fuel tank (right), air tanks (between the rails and two small ones outside the right rail), batteries and the
    silencer (left), the exhaust, the air cleaner and its snorkel behind the cab, the spare wheel raised behind the cab,
    steps, mudguards."""
    b = Builder("tanks")
    m = b.m
    fr = node("Frame")
    low = GEO["clearanceFrame"]
    # Fuel tank: 0.6 x 0.65 x 1.03 m rounded, on two straps from brackets on the rail; a filler, a step plate on top.
    fz0, fz1 = -0.33, 0.62
    fx, fy = -0.91, low + 0.325
    bm = shapes.rounded_box(0.6, 0.65, fz1 - fz0, (fx, fy, (fz0 + fz1) / 2), r=0.09, segments=4)
    for z in (fz0 + 0.12, fz1 - 0.12):  # swaged ribs pressed round it
        shapes.rounded_box(0.61, 0.66, 0.03, (fx, fy, z), r=0.095, segments=4, bm=bm)
    shapes.set_material(bm, 0)
    straps = bmesh.new()
    for z in (fz0 + 0.28, fz1 - 0.28):
        shapes.join(straps, shapes.boolean(shapes.rounded_box(0.635, 0.685, 0.05, (fx, fy, z), r=0.1, segments=4),
                                           shapes.box(0.6, 0.65, 0.2, (fx, fy, z))))
    shapes.join(bm, shapes.set_material(straps, 1))
    neck = shapes.cylinder((fx - 0.12, fy + 0.3, 0.45), (fx - 0.12, fy + 0.37, 0.45), 0.045, 16)
    shapes.join(neck, shapes.revolve([(0.0, 0.0), (0.06, 0.0), (0.06, 0.02), (0.05, 0.035), (0.0, 0.035)], 16, shapes.axis_matrix((fx - 0.12, fy + 0.37, 0.45), (0, 1, 0))))
    shapes.join(bm, shapes.set_material(neck, 2))
    tread = shapes.rounded_box(0.42, 0.012, 0.42, (fx + 0.04, fy + 0.331, 0.05), r=0.005)
    for k in range(7):
        shapes.box(0.4, 0.006, 0.012, (fx + 0.04, fy + 0.34, -0.12 + k * 0.057), tread)
    shapes.join(bm, shapes.set_material(tread, 3))
    shapes.join(bm, shapes.set_material(shapes.cylinder((fx, fy - 0.33, 0.1), (fx, fy - 0.35, 0.1), 0.02, 6), 1))  # drain plug
    b.mesh_object("FuelTank", bm, [m["tank"], m["dark"], m["chrome"], m["frame"]], fr, smooth=True)
    brk = bmesh.new()
    for z in (fz0 + 0.28, fz1 - 0.28):
        shapes.rounded_box(0.3, 0.06, 0.08, (-0.6, RAIL_BOTTOM + 0.02, z), r=0.01, bm=brk)
        shapes.rounded_box(0.06, 0.32, 0.08, (-0.45 - RAIL_W / 2 - 0.03, RAIL_BOTTOM + 0.15, z), r=0.01, bm=brk)
    b.mesh_object("FuelTankBrackets", brk, m["frame"], fr, smooth=True)
    # Air tanks: two 60 l along the frame between the rails, two 20 l across outside the right rail; straps, drain valves.
    bma = bmesh.new()
    for x in (0.22, -0.22):
        shapes.capsule_tank((x, 0.85, -0.45), (x, 0.85, -1.3), 0.15, 24, bm=bma)
    for z in (-0.5, -0.78):
        shapes.capsule_tank((-0.55, 0.85, z), (-1.19, 0.85, z), 0.1, 20, bm=bma)
    shapes.set_material(bma, 0)
    hw = bmesh.new()
    for x in (0.22, -0.22):
        for z in (-0.6, -1.15):
            shapes.torus(0.152, 0.008, shapes.axis_matrix((x, 0.85, z), (0, 0, 1)), 24, 6, hw)
        shapes.cylinder((x, 0.7, -0.88), (x, 0.66, -0.88), 0.012, 8, hw)  # drain valve
        shapes.cylinder((x, 0.66, -0.88), (x, 0.655, -0.88), 0.02, 8, hw)
    for z in (-0.5, -0.78):
        for x in (-0.68, -1.06):
            shapes.torus(0.102, 0.007, shapes.axis_matrix((x, 0.85, z), (1, 0, 0)), 20, 6, hw)
    shapes.tube_path([(0.22, 0.95, -0.45), (0.22, 1.1, -0.35), (-0.22, 1.1, -0.35), (-0.22, 0.95, -0.45)], 0.01, 6, hw)
    shapes.tube_path([(-0.55, 0.92, -0.5), (-0.45, 1.05, -0.5), (-0.45, 1.05, -0.78), (-0.55, 0.92, -0.78)], 0.01, 6, hw)
    shapes.join(bma, shapes.set_material(hw, 1))
    b.mesh_object("AirTanks", bma, [m["tank"], m["dark"]], fr, smooth=True, note="service front and rear (60 l), parking and auxiliary (20 l)")
    # Batteries ahead of axle 3, in a box with a hinged lid and two latches.
    bb = shapes.rounded_box(0.5, 0.36, 0.55, (0.92, 0.93, -0.72), r=0.02)
    shapes.rounded_box(0.53, 0.05, 0.58, (0.92, 1.125, -0.72), r=0.015, bm=bb)
    for z in (-0.88, -0.56):
        shapes.box(0.012, 0.08, 0.04, (0.92 + 0.255, 1.08, z), bb)
    shapes.cylinder((0.7, 1.15, -1.0), (0.7, 1.15, -0.44), 0.012, 8, bb)  # lid hinge
    b.mesh_object("BatteryBox", bb, m["dark"], fr, smooth=True)
    # Silencer and aftertreatment behind axle 2: a drum under a slotted heat shield.
    sil = shapes.set_material(shapes.capsule_tank((0.92, 0.93, -0.25), (0.92, 0.93, 0.56), 0.25, 28, dome=0.25), 0)
    shield = shapes.boolean(shapes.cylinder((0.92, 0.93, -0.2), (0.92, 0.93, 0.52), 0.28, 28),
                            shapes.join(shapes.cylinder((0.92, 0.93, -0.3), (0.92, 0.93, 0.7), 0.265, 28), shapes.box(0.7, 0.4, 1.2, (0.92, 0.93 - 0.2, 0.2))))
    slots = bmesh.new()
    for k in range(8):
        for a_deg in (20, 50, 80):
            a = math.radians(a_deg)
            shapes.join(slots, shapes.plate(shapes.rounded_rect(0.05, 0.02, 0.01), 0.08, shapes.frame_at((0.92 + 0.28 * math.cos(a), 0.93 + 0.28 * math.sin(a), -0.12 + k * 0.08), (0, 0, 1), (-math.sin(a), math.cos(a), 0))))
    shield = shapes.boolean(shield, slots)
    shapes.join(sil, shapes.set_material(shield, 1))
    b.mesh_object("Silencer", sil, [m["steel"], m["chrome"]], fr, smooth=True)
    # Exhaust from the turbo: down behind the engine, back over the rail, into the silencer; the tailpipe out below,
    # a flexible section near the engine.
    pts = [(0.0, CRANK_Y + 0.545, 2.1), (0.0, CRANK_Y + 0.545, 2.0), (0.12, 1.6, 1.9), (0.42, 1.38, 1.78), (0.5, 1.33, 1.7), (0.5, 1.33, 0.85), (0.53, 1.31, 0.68), (0.62, 1.24, 0.57), (0.8, 1.1, 0.46)]
    ex = shapes.tube_path(pts, 0.05, 14)
    for k in range(6):
        shapes.torus(0.052, 0.006, shapes.axis_matrix((0.5, 1.33, 1.6 - k * 0.03), (0, 0, 1)), 16, 6, ex)
    shapes.tube_path([(0.92, 0.75, -0.2), (1.05, 0.68, -0.32), (1.2, 0.66, -0.36)], 0.05, 14, ex)
    b.mesh_object("ExhaustPipe", ex, m["dark"], fr, smooth=True)
    # Air cleaner behind the cab on the right, its snorkel up to the roof (a rain cap on top), the hose to the turbo.
    ax_, az_ = -0.95, 2.22
    ac = shapes.capsule_tank((ax_, 1.95, az_), (ax_, 2.6, az_), 0.16, 24, dome=0.15)
    shapes.tube_path([(ax_, 2.6, az_), (ax_, 3.42, az_)], 0.07, 16, ac)
    shapes.join(ac, shapes.revolve([(0.0, -0.02), (0.11, -0.02), (0.11, 0.07), (0.08, 0.1), (0.0, 0.11)], 20, shapes.axis_matrix((ax_, 3.42, az_), (0, 1, 0))))
    for yy in (2.05, 2.5):
        shapes.torus(0.162, 0.008, shapes.axis_matrix((ax_, yy, az_), (0, 1, 0)), 24, 6, ac)
    # The clean-air hose across behind the cab, under the spare wheel, to the turbo's compressor inlet (in the V6's valley).
    shapes.tube_path([(ax_, 1.98, az_ - 0.02), (-0.72, 1.9, 2.28), (-0.4, 1.79, 2.35), (-0.05, CRANK_Y + 0.56, 2.41), (0.0, CRANK_Y + 0.545, 2.4), (0.0, CRANK_Y + 0.545, 2.355)], 0.05, 14, ac)
    b.mesh_object("AirCleaner", ac, m["dark"], fr, smooth=True)
    # Spare wheel on a raised carrier behind the cab, clear of the engine below it: the wheels' own tyre and rim.
    sp = (0, 2.45, 2.15)
    at = Matrix.Translation(T(*sp)) @ Matrix.Rotation(math.radians(90), 4, "Z")  # its face looks back
    spare = b.instance("SpareWheel", node("Tyre_1L"), fr, at)
    b.instance("SpareRim", node("Rim_1L"), spare, at)
    bmc = bmesh.new()
    pz, px = SPARE_POSTS_Z, SPARE_POST_X
    for s in (1, -1):
        shapes.tube_path([(s * px, RAIL_TOP + 0.01, pz), (s * px, 3.22, pz)], 0.03, 12, bmc)
        shapes.tube_path([(s * px, 1.52, pz), (s * px, 1.83, sp[2] + 0.06)], 0.022, 10, bmc)
        shapes.rounded_box(px - RAIL_X + 0.09, 0.022, 0.11, (s * (px + RAIL_X) / 2, RAIL_TOP + 0.012, pz), r=0.005, bm=bmc)  # a foot across the rail's top, clear of the drag link beside it
    shapes.tube_path([(-px, 3.22, pz), (px, 3.22, pz)], 0.03, 12, bmc)
    shapes.rounded_box(2 * px + 0.06, 0.035, 0.42, (0, sp[1] - 0.6, sp[2] - 0.03), r=0.01, bm=bmc)
    shapes.tube_path([(-px, sp[1], pz), (px, sp[1], pz)], 0.028, 12, bmc)
    shapes.cylinder((0, sp[1], pz), (0, sp[1], sp[2] - 0.12), 0.07, 16, bmc)  # clamp plate on the hub
    b.mesh_object("SpareCarrier", bmc, m["frame"], fr, smooth=True)
    b.mesh_object("Catwalk", bodyparts.catwalk(RAIL_TOP, 0.62, 1.55), m["steel"], fr)
    # Steps below the doors' back edges, between the wheels of axles 1 and 2: three treads between two stringers.
    for s, side in ((1, "L"), (-1, "R")):
        bms = bmesh.new()
        for yy in (0.66, 0.98, 1.28):
            shapes.rounded_box(0.3, 0.025, 0.3, (s * 1.1, yy, 2.2), r=0.006, bm=bms)
            for k in range(5):
                shapes.box(0.26, 0.008, 0.012, (s * 1.1, yy + 0.015, 2.09 + k * 0.055), bms)
        for z in (2.06, 2.34):
            shapes.rounded_box(0.3, 0.72, 0.02, (s * 1.1, 0.98, z), r=0.006, bm=bms)
        shapes.rounded_box(s * 0.01 + 0.62, 0.06, 0.08, (s * 0.85, 1.3, 2.2), r=0.01, bm=bms)  # hanger to the rail
        b.mesh_object(f"Steps_{side}", bms, m["frame"], fr, smooth=True)
    # Mudguards: curved over axle 2's wheels (on stays from the rails) and over the bogie's (on their axles, close over the
    # tyre so they pass under the ballast), each with a mudflap behind.
    for s, side in ((1, "L"), (-1, "R")):
        x = s * HALF_TRACK
        z2 = AXLE_Z[1]
        bmg = fender(0.98, 42, 0.72, 0.012, (x + s * 0.03, WHEEL_Y, z2), lip=0.09)
        for zz in (z2 - 0.5, z2 + 0.5):
            shapes.rounded_box(0.04, 0.3, 0.05, (s * 0.6, 1.36, zz), r=0.01, bm=bmg)
            shapes.rounded_box(0.42, 0.03, 0.04, (s * 0.8, 1.5, zz), r=0.01, bm=bmg)
        shapes.join(bmg, shapes.set_material(shapes.rounded_box(0.6, 0.45, 0.012, (x + s * 0.03, 1.05, z2 - 0.722), r=0.01), 1))
        b.mesh_object(f"Mudguard_2{side}", bmg, [m["plastic"], m["seal"]], fr, smooth=True)
        for i in (2, 3):
            zc = AXLE_Z[i]
            bmr = fender(WHEEL_R + 0.05, 58, TYRE_W + 0.065, 0.01, (x, WHEEL_Y, zc))
            # The inner stay slants out to the guard's inner lip, so its top clears the rail with the bogie fully twisted.
            shapes.cylinder((s * (HALF_TRACK - TYRE_W / 2 - 0.06), WHEEL_Y + 0.05, zc),
                            (s * (HALF_TRACK - TYRE_W / 2 - 0.022), WHEEL_Y + WHEEL_R + 0.05, zc), 0.016, 8, bmr)
            shapes.join(bmr, shapes.set_material(shapes.rounded_box(TYRE_W + 0.04, 0.4, 0.01, (x, 0.62, zc - 0.66), r=0.008), 1))
            b.mesh_object(f"Mudguard_{i + 1}{side}", bmr, [m["plastic"], m["seal"]], node(f"Axle_{i + 1}"), smooth=True)
    return b


LAMP_MATERIAL = {"turnL": "amber", "turnR": "amber", "sideL": "amber", "sideR": "amber", "beacon": "amber",
                 "tail": "tail", "brake": "tail", "rearFog": "tail"}  # the others are clear


def lamps():
    """Every lamp of the plan's table (TRUCK_REVAMP.md 4.6): their cases, and each lamp's lit parts, both sides together, as one
    `Lit_<kind>` mesh with a `lamp` extra the app lights (src/scene/truckPose.ts). The rear lamp bar and number plate."""
    b = Builder("lamps")
    m = b.m
    mats = [m["plastic"], m["chrome"], m["lens"]]
    cb, fr = node("Cab"), node("Frame")
    C, F = cab_shape(), front()
    rz = GEO["rearZ"] - 0.04
    bar = bmesh.new()
    for s in (1, -1):
        shapes.rounded_box(1.05, 0.17, 0.05, (s * 0.725, 0.84, GEO["rearZ"] + 0.025), r=0.012, bm=bar)
        shapes.box(0.06, 0.2, 0.25, (s * 0.5, 0.97, GEO["rearZ"] + 0.13), bar)
    shapes.join(bar, shapes.set_material(shapes.rounded_box(0.42, 0.12, 0.012, (-0.44, 0.84, GEO["rearZ"] - 0.012), r=0.005), 1))
    b.mesh_object("RearLampBar", bar, [m["frame"], m["gauge_white"]], fr, smooth=True)
    lit, cab_cases, frame_cases = bodyparts.lamp_parts(C, F, rz + 0.025, CAB_ROOF + 0.075)
    b.mesh_object("LampCases_Cab", cab_cases, mats, cb, smooth=True)
    b.mesh_object("LampCases", frame_cases, mats, fr, smooth=True)
    on_cab = ("roof", "beacon", "marker", "cab")
    for kind, bm in lit.items():
        if kind in ("sideL", "sideR"):
            pass  # one of each side's lamps is on the cab, the rest on the frame: near enough to move with the frame
        b.mesh_object(f"Lit_{kind}", bm, m[LAMP_MATERIAL.get(kind, "reflector")], cb if kind in on_cab else fr, lamp=kind, smooth=True)
    return b


SUMP_GUARD_Y = 0.75


def guards():
    """The guards, fitted as standard and taken off by a switch (`guard` extra; the app hides them and their mass leaves the
    truck): bull bar with two driving lamps, stone guards, sump plate, side rails, the rack behind the cab."""
    b = Builder("guards")
    m = b.m
    fr = node("Frame")
    F = front()
    g = b.empty("Guards", T(0, RAIL_TOP, 1.0), fr, size=0.2, rig="guards", note="fitted as standard; hidden when they are off")
    dark = [m["bumper"], m["steel"]]
    b.mesh_object("BullBar", bodyparts.bull_bar(F), dark, g, smooth=True, guard="front")
    b.mesh_object("StoneGuards", bodyparts.stone_guards(F), dark[:1], g, smooth=True, guard="front")
    b.mesh_object("SumpGuard", bodyparts.sump_guard(F, SUMP_GUARD_Y), dark[:1], g, guard="sump")
    b.mesh_object("SideRails", bodyparts.side_rails(SIDE_RAIL_Z, SIDE_RAIL_POSTS), dark, g, smooth=True, guard="side")
    b.mesh_object("Rack", bodyparts.rack(SPARE_POSTS_Z - 0.055, SPARE_POST_X), dark[:1], g, smooth=True, guard="rack")
    cases, lit = bmesh.new(), bmesh.new()
    for x, y in bodyparts.BAR_LAMPS:
        at = (x, y, bodyparts.BAR_Z + 0.075)
        shapes.join(cases, bodyparts.round_lamp(at, (0, 0, 1), bodyparts.BAR_LAMP_R, 0.1, False))
        shapes.join(cases, shapes.set_material(shapes.cylinder((x, 1.3, bodyparts.BAR_Z), (x, y - 0.07, bodyparts.BAR_Z + 0.02), 0.014, 8), 0))
        shapes.join(lit, bodyparts.round_lamp(at, (0, 0, 1), bodyparts.BAR_LAMP_R, 0.1, True))
    b.mesh_object("DrivingLamps", cases, [m["plastic"], m["chrome"], m["lens"]], g, smooth=True, guard="front")
    b.mesh_object("Lit_driving", lit, m["reflector"], g, lamp="driving", smooth=True, guard="front")
    return b


# Height of the ballast's bed above the rails, m. provisional (phase 8): the block's bottom clears the bogie's tyre tops and
# mudguards at full articulation; the sim (massProps.ts) still sets the block on frameTop, for phase 6 to reconcile.
BALLAST_BED = 0.46


def ballast():
    """The ballast setting's block (2.1): concrete strapped to a raised bed on the rails between axles 2 and 4. Drawn at full
    payload; the app scales it in Y for half (its bottom stays) and hides it for none. The block (2.3 m wide) overhangs the
    bogie's tyres, which rise to about 1.59 m at full articulation (a beam end on its stop, the other side in rebound, rolls
    the axle and the wheel sits well outboard of the seat), so the bed lifts its bottom clear of them and their mudguards."""
    b = Builder("ballast")
    m = b.m
    fr = node("Frame")
    sub_top = RAIL_TOP + BALLAST_BED
    full = BALLAST["mass"][2] / (BALLAST["density"] * BALLAST["width"] * BALLAST["length"])
    z = BALLAST["z"]
    bl = b.empty("Ballast", T(0, sub_top, z), fr, size=0.2, rig="ballast",
                 heights={"none": 0, "half": round(full / 2, 4), "full": round(full, 4)}, defaultSetting="none",
                 note="scaled in Y from its bottom for the setting; hidden for none")
    # Four precast blocks with chamfered edges, butted end to end.
    bm = bmesh.new()
    n_blocks, gap = 4, 0.02
    bl_len = (BALLAST["length"] - (n_blocks - 1) * gap) / n_blocks
    for k in range(n_blocks):
        bz = z - BALLAST["length"] / 2 + bl_len / 2 + k * (bl_len + gap)
        blk = shapes.box(BALLAST["width"], full, bl_len, (0, sub_top + full / 2, bz))
        shapes.bevel(blk, 0.025, 1)
        shapes.join(bm, blk)
    b.mesh_object("BallastBlock", bm, m["ballast"], bl)
    # The bed: two beams under the block, on posts from the rails only where no wheel passes (a rolled bogie axle swings
    # its tyre tops and mudguards in over the rails): over the trunnion, between the bogie's wheels, and ahead of axle 3.
    bms = None
    beam_h = 0.12
    for s in (1, -1):
        bms = bm_box(0.12, beam_h, BALLAST["length"], (s * RAIL_X, sub_top - beam_h / 2, z), bms)
        for zz, length in ((BOGIE_Z, 0.16), (z + 0.75, 0.2), (z + 1.4, 0.2)):
            bm_box(0.12, BALLAST_BED - beam_h, length, (s * RAIL_X, RAIL_TOP + (BALLAST_BED - beam_h) / 2, zz), bms)
    for zz in (z - 1.3, z - 0.45, z + 0.45, z + 1.3):
        bm_box(1.2, 0.1, 0.12, (0, sub_top - 0.05, zz), bms)  # bearers under the block, inside the mudguards
    # Ratchet straps over the blocks (webbing), hooked under the blocks' edges (kept above the bogie's tyres), a ratchet on
    # one side.
    web = bmesh.new()
    hw, top_y = BALLAST["width"] / 2 + 0.006, sub_top + full + 0.004
    for zz in (z - 1.0, z, z + 1.0):
        for p0, p1 in (((-hw, sub_top + 0.02, zz), (-hw, top_y, zz)), ((-hw, top_y, zz), (hw, top_y, zz)), ((hw, top_y, zz), (hw, sub_top + 0.02, zz))):
            mid = tuple((a_ + c_) / 2 for a_, c_ in zip(p0, p1))
            size = tuple(max(abs(a_ - c_), 0.004) for a_, c_ in zip(p0, p1))
            shapes.box(size[0], size[1], 0.05, (mid[0], mid[1], mid[2]), web)
        shapes.join(bms, shapes.set_material(shapes.rounded_box(0.03, 0.12, 0.07, (hw + 0.016, sub_top + full * 0.35, zz), r=0.008), 1))  # ratchet
        shapes.join(bms, shapes.set_material(shapes.torus(0.025, 0.006, shapes.axis_matrix((-hw - 0.01, sub_top + 0.03, zz), (0, 0, 1)), 12, 4), 1))  # hook
    shapes.join(bms, shapes.set_material(web, 2))
    b.mesh_object("BallastSubframe", bms, [m["frame"], m["steel"], m["webbing"]], bl, smooth=True)
    return b


PIECES = {
    "frame": frame,
    "axles": axles,
    "wheels": wheels,
    "springs": springs,
    "bogie": bogie,
    "engine": engine,
    "gearbox": gearbox,
    "transfer": transfer,
    "propshafts": propshafts,
    "axleinsides": axleinsides,
    "brakes": brakes,
    "cab": cab,
    "steering": steering,
    "steeringinsides": steeringinsides,
    "tanks": tanks,
    "air": air,
    "lamps": lamps,
    "guards": guards,
    "ballast": ballast,
}


# ---- Rigs: pose the model (the phases that move it do the same in three.js) --------------------------------------------------

LINKS = ["DragLink_1", "RelayLink", "DragLink_2", "TieRod_1", "TieRod_2"] + [
    f"{kind}_{n}{s}" for kind in ("DamperBody", "DamperRod", "RollLink") for n in (1, 2) for s in "LR"] + [
    f"ReactionRod_{n}{s}" for n in (3, 4) for s in "LR"] + [
    f"RockerShackle_{n}{s}" for n in (1, 2) for s in "LR"]
REST = {}


def remember():
    """Keeps every rigged node's rest matrix (local), so pose() can put the model back."""
    for o in bpy.data.objects:
        if "rig" in o.keys() or o.name.startswith(("Axle_", "Prop_")) or o.name in LINKS:
            REST.setdefault(o.name, o.matrix_basis.copy())


def steer_angles(steer):
    """Each steered wheel's angle, degrees (positive: front to the left), for steer -1..1 (1: full left lock), by Ackermann
    about the turning centre level with the bogie's middle."""
    out = {}
    if abs(steer) < 1e-9:
        return {f"{i + 1}{s}": 0.0 for i in STEERED for s in "LR"}
    d1 = abs(steer) * STEER["innerLock"][0]
    r = (AXLE_Z[0] - BOGIE_Z) / math.tan(math.radians(d1)) + KINGPIN_X  # the turning centre from the centre line
    for i in STEERED:
        base = AXLE_Z[i] - BOGIE_Z
        inner = math.degrees(math.atan(base / (r - KINGPIN_X)))
        outer = math.degrees(math.atan(base / (r + KINGPIN_X)))
        left, right = (inner, outer) if steer > 0 else (outer, inner)
        sign = 1 if steer > 0 else -1
        out[f"{i + 1}L"], out[f"{i + 1}R"] = sign * left, sign * right
    return out


def linkage(steer, poses):
    """The steering linkage solved, as src/sim/linkage.ts does it: the four steered knuckles' angles (rad, keys '1L' ...) for
    steer -1..1, each tie rod's small misfit shared between its wheels, and the pitman arm's and relay lever's angles about
    X (rad) that put the drag links on their balls with the front axles at `poses` ((heave, roll) each)."""

    def angle_for(p, q, r, near):
        mid, half = math.atan2(q, p), math.acos(max(-1.0, min(1.0, r / math.hypot(p, q))))
        wrap = lambda a: a - 2 * math.pi * round(a / (2 * math.pi))
        a, c = wrap(mid + half - near), wrap(mid - half - near)
        return near + (a if abs(a) < abs(c) else c)

    felt = {k: math.radians(v) for k, v in steer_angles(steer).items()}
    knuckles, arms = {}, []
    joints = ((LINKAGE["pitman"], LINKAGE["pitmanDrag"]), (LINKAGE["relay"], LINKAGE["relayDrag"]))
    for k in STEERED:
        tie, ball, z0 = LINKAGE["tieBall"][k], LINKAGE["dragBall"][k], AXLE_Z[k]
        ax, az, length = tie[0] - KINGPIN_X, tie[2] - z0, 2 * tie[0]

        def right(left):
            c, s = math.cos(left), math.sin(left)
            wx, wz = -2 * KINGPIN_X - ax * c - az * s, ax * s - az * c
            r = (length ** 2 - (wx * wx + wz * wz) - (ax * ax + az * az)) / 2
            return angle_for(-wx * ax + wz * az, wx * az + wz * ax, r, left)

        fl, fr_, e = felt[f"{k + 1}L"], felt[f"{k + 1}R"], 0.0
        for _ in range(12):
            e -= (right(fl + e) - (fr_ - e)) / 2
        left = fl + e
        knuckles[f"{k + 1}L"], knuckles[f"{k + 1}R"] = left, right(left)
        heave, roll = poses[k]
        bx, by, bz = ball[0] - KINGPIN_X, ball[1] - BEAM_Y, ball[2] - z0
        x = KINGPIN_X + bx * math.cos(left) + bz * math.sin(left)
        at = (x * math.cos(roll) - by * math.sin(roll), BEAM_Y + heave + x * math.sin(roll) + by * math.cos(roll),
              z0 - bx * math.sin(left) + bz * math.cos(left))
        pivot, end = joints[k]
        a = [end[j] - pivot[j] for j in range(3)]
        w = [pivot[j] - at[j] for j in range(3)]
        r = (math.dist(end, ball) ** 2 - sum(v * v for v in w) - sum(v * v for v in a)) / 2 - w[0] * a[0]
        arms.append(angle_for(w[1] * a[1] + w[2] * a[2], w[2] * a[1] - w[1] * a[2], r, 0.0))
    return knuckles, arms


def seat_rises(axle_pose):
    """(heave, roll) of an axle to the rises of its two spring seats, m: (left, right)."""
    h, roll = axle_pose
    return h + SEAT_X[0] * math.tan(roll), h - SEAT_X[0] * math.tan(roll)


def pose(steer=0.0, front=None, rear=None, rest=False):
    """Poses the rigs. steer -1..1. front: {1: (left seat rise, right seat rise), 2: ...} m. rear: {"L": (trunnion
    deflection, beam angle deg), "R": ...}; beam angle positive lifts its front end (axle 3's). pose() alone is the rest."""
    remember()
    for name, mtx in REST.items():
        o = bpy.data.objects.get(name)
        if o is not None:
            o.matrix_basis = mtx.copy()
    front = front or {}
    rear = rear or {}
    # Steering: knuckles, the handwheel, the pitman arm and relay lever, all from the linkage solved for the axles' places.
    ang = steer_angles(steer)
    places = []
    for i in STEERED:
        l_, r_ = front.get(i + 1, (0.0, 0.0))
        places.append(((l_ + r_) / 2, math.atan((l_ - r_) / (2 * SEAT_X[i]))))
    knuckles, arms = linkage(steer, places)
    for key, a in knuckles.items():
        kn = node(f"Knuckle_{key}")
        kn.matrix_basis = REST[kn.name] @ Matrix.Rotation(a, 4, "Z")
    sw = node("SteeringWheel")
    sw.matrix_basis = REST[sw.name] @ Matrix.Rotation(steer * STEER["turnsLockToLock"] * math.pi, 4, "Z")
    for name, a in zip(("PitmanArm", "RelayLever"), arms):
        o = node(name)
        o.matrix_basis = REST[name] @ Matrix.Rotation(a, 4, "X")
    # Front axles from their seat rises; the springs' shape keys follow each seat.
    for i in STEERED:
        n = i + 1
        lr = front.get(n, (0.0, 0.0))
        h = (lr[0] + lr[1]) / 2
        roll = math.atan((lr[0] - lr[1]) / (2 * SEAT_X[i]))
        ax = node(f"Axle_{n}")
        ax.matrix_basis = Matrix.Translation((0, 0, h)) @ REST[ax.name] @ Matrix.Rotation(-roll, 4, "Y")
        for side, rise in zip("LR", lr):
            sp = node(f"Spring_{n}{side}")
            keys = sp.data.shape_keys.key_blocks
            keys["Bump"].value = max(0.0, rise / SUSP["frontBump"])
            keys["Rebound"].value = max(0.0, -rise / SUSP["frontRebound"])
    # The load-sharing rockers rock with the two seats' difference on their side (a stand-in: CHASSIS.frontRocker).
    rocker = SPEC["CHASSIS"]["frontRocker"]
    for k, side in enumerate("LR"):
        tilt = front.get(1, (0.0, 0.0))[k] - front.get(2, (0.0, 0.0))[k]
        ang = -max(-1.0, min(1.0, tilt / rocker["travel"])) * math.radians(rocker["drawnAngle"])
        rk = node(f"Rocker_{side}")
        rk.matrix_basis = REST[rk.name] @ Matrix.Rotation(ang, 4, "X")
    # Rear: the beams pivot and bend; each rear axle sits on the two beams' ends.
    half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    ends = {}
    for side in "LR":
        d, deg = rear.get(side, (0.0, 0.0))
        beam = node(f"Beam_{side}")
        beam.matrix_basis = Matrix.Translation((0, 0, 0)) @ REST[beam.name] @ Matrix.Rotation(-math.radians(deg), 4, "X")
        keys = node(f"BeamSpring_{side}").data.shape_keys.key_blocks
        keys["Bump"].value = max(0.0, d / SUSP["rearBump"])
        keys["Rebound"].value = max(0.0, -d / SUSP["rearRebound"])
        lift = half * math.tan(math.radians(deg))
        ends[side] = (d + lift, d - lift)  # axle 3's end, axle 4's end
    for k, i in enumerate((2, 3)):
        l, r = ends["L"][k], ends["R"][k]
        h = (l + r) / 2
        roll = math.atan((l - r) / (2 * SEAT_X[i]))
        ax = node(f"Axle_{i + 1}")
        ax.matrix_basis = Matrix.Translation((0, 0, h)) @ REST[ax.name] @ Matrix.Rotation(-roll, 4, "Y")
    bpy.context.view_layer.update()
    # Links and propshafts re-aimed between their ends.
    for name in LINKS:
        o = node(name)
        a, c = o["ends"]
        p, q = node(a).matrix_world.translation, node(c).matrix_world.translation
        o.matrix_world = aim(p, q) @ Matrix.Diagonal((1, 1, (q - p).length / o["length"] if "stretch" in o.keys() else 1, 1))
    for name, a_name, c_name in PROPS:
        a, c = node(a_name).matrix_world.translation, node(c_name).matrix_world.translation
        node(f"{name}_Front").matrix_world = aim(a, c)
        node(f"{name}_Rear").matrix_world = aim(c, a)
    bpy.context.view_layer.update()
    return {"steer": ang, "front": front, "rear": rear}


def articulations():
    """Every corner of the travel the spec allows, for the clearance check: each front axle's seats at bump or rebound
    on each side, and each side of the bogie at trunnion bump or rebound with its beam level or at full angle."""
    fb, fr_ = SUSP["frontBump"], SUSP["frontRebound"]
    # The roll stop (frontRollStop) holds the seats' difference: the seat nearer static gives way.
    most = 2 * SUSP["frontSeatX"] * math.tan(math.radians(SUSP["frontRollStop"]))
    front = []
    for a in (fb, 0.0, -fr_):
        for b_ in (fb, 0.0, -fr_):
            if abs(a - b_) > most:
                if abs(a) >= abs(b_):
                    b_ = a - math.copysign(most, a - b_)
                else:
                    a = b_ + math.copysign(most, a - b_)
            if (round(a, 4), round(b_, 4)) not in [(round(x, 4), round(y, 4)) for x, y in front]:
                front.append((a, b_))
    half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    twist = math.degrees(math.atan(SUSP["beamTwist"] / 2 / half))
    side = []
    stop = SUSP["rearEndStop"]
    for d in (min(SUSP["rearBump"], stop), 0.0, -SUSP["rearRebound"]):
        # The beam's angle as far as the twist allows, and no axle end past its bump stop.
        t = min(twist, math.degrees(math.atan((stop - d) / half)))
        side += [(d, t), (d, 0.0), (d, -t)]
    return front, side


# ---- Checks ------------------------------------------------------------------------------------------------------------------

# A tyre may rub a part by this much, m (its lugs are 22 mm of rubber): at full lock with the axle fully twisted, the solid
# axle leans the higher wheel's top in and its shoulder lugs reach the rail's lower edge by about 6 mm.
GRAZE = 0.01
MOVING_ROOTS = ("Axle_", "Beam_", "Prop_")
MOVING_NAMES = set(LINKS) | {"PitmanArmBody", "RelayLeverBody", "SteeringWheelRim", "IntermediateShaft"}


def ancestors(o):
    p = o.parent
    while p is not None:
        yield p
        p = p.parent


def in_studio(o):
    """The preview studio's sky, sun and ground: not part of the truck."""
    return any(c.name == STUDIO for c in o.users_collection)


def is_sprung_fixed(o):
    if o.type != "MESH" or in_studio(o) or o.name in MOVING_NAMES or o.name.startswith(("Spring_", "Prop_", "Pipe_Chamber_", "Pipe_Spring_")):
        return False
    if is_inside(o) and piece_of(o) not in ("Air", "Steeringinsides"):
        return False  # inside a casing, which is checked itself
    return not any(a.name.startswith(MOVING_ROOTS) for a in ancestors(o))


def world_bvh(objs):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    for o in objs:
        me = o.data
        tmp = bmesh.new()
        tmp.from_mesh(me)
        bmesh.ops.transform(tmp, matrix=o.matrix_world, verts=tmp.verts)
        me2 = bpy.data.meshes.new("_bvh")
        tmp.to_mesh(me2)
        tmp.free()
        bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
    tree = BVHTree.FromBMesh(bm)
    verts = [v.co.copy() for v in bm.verts]
    bm.free()
    return tree, verts


def carried(n):
    """The meshes axle n carries: everything under Axle_n but the links, which join it to the frame."""
    root = node(f"Axle_{n}")
    return [o for o in bpy.data.objects if o.type == "MESH" and o.name not in MOVING_NAMES and not is_inside(o) and root in set(ancestors(o))]


def clearance(min_gap=0.0):
    """Every part an axle carries (tyres, housings, knuckles, arms, mudguards) against every sprung part, through full
    lock both ways and every corner of the travel. Returns the worst gap per moving part and every pose where something
    touches."""
    from mathutils.bvhtree import BVHTree
    sprung = [o for o in bpy.data.objects if is_sprung_fixed(o)]
    trees = {}
    for o in sprung:
        trees[o.name] = world_bvh([o])
    front, side = articulations()
    report = {"touches": [], "worst": {}}

    def box(points):
        lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
        hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
        return lo, hi

    boxes = {name: box(verts) for name, (tree, verts) in trees.items()}
    reach = 0.25

    def near(a, b_):
        return all(a[0][k] - reach <= b_[1][k] and b_[0][k] - reach <= a[1][k] for k in range(3))

    # An arm on its own shaft: it meets its bearing by design.
    bearings = {("PitmanArmBody", "SteeringBox"), ("PitmanArmBody", "SteeringSector"), ("RelayLeverBody", "RelayBracket")}

    def test(movers, label):
        for mv in movers:
            t, verts = world_bvh([mv])
            mbox = box(verts)
            worst = report["worst"].get(mv.name, (reach, "nothing within 25 cm"))
            for name, (tree, _) in trees.items():
                if not near(mbox, boxes[name]) or (mv.name, name) in bearings:
                    continue
                if tree.overlap(t):
                    # How deep: the furthest of the mover's vertices inside the part (0 for surfaces only crossing).
                    deep = 0.0
                    for v in verts:
                        loc, nor, _, d = tree.find_nearest(v, 0.1)
                        if loc is not None and (v - loc).dot(nor) < 0:
                            deep = max(deep, d)
                    report["touches"].append((label, mv.name, name, deep))
                    worst = min(worst, (-deep, f"{name} at {label}"))
                    continue
                for v in verts[::3]:
                    hit = tree.find_nearest(v, reach)
                    if hit[0] is not None and hit[3] < worst[0]:
                        worst = (hit[3], f"{name} at {label}")
            report["worst"][mv.name] = worst

    rods = [node(n) for n in ("DragLink_1", "RelayLink", "DragLink_2", "PitmanArmBody", "RelayLeverBody")]

    def test_rods(label):
        """The steering rods and arms on the frame against the left front tyres, dampers and drop links (which `test` leaves
        out: both move)."""
        for mv in rods:
            t, verts = world_bvh([mv])
            for name in [f"{p}_{k}L" for k in (1, 2) for p in ("Tyre", "DamperBody", "DamperRod", "RollLink")]:
                other, _ = world_bvh([node(name)])
                if other.overlap(t):
                    report["touches"].append((label, mv.name, name, 0.0))

    for i in STEERED:
        n = i + 1
        movers = carried(n)
        for steer in (-1.0, 0.0, 1.0):
            for lr in front:
                pose(steer=steer, front={n: lr})
                label = f"axle {n} steer {steer:+.0f} seats {lr[0]:+.2f}/{lr[1]:+.2f}"
                test(movers + rods, label)
                test_rods(label)
    movers = carried(3) + carried(4)
    for l_ in side:
        for r_ in side:
            pose(rear={"L": l_, "R": r_})
            test(movers, f"bogie L {l_[0]:+.2f}/{l_[1]:+.1f}deg R {r_[0]:+.2f}/{r_[1]:+.1f}deg")
    pose()
    return report


def outline_points():
    """The contact outline, from the drawn parts: for each part the vertices furthest out along 14 directions (the six
    axes and eight diagonals), in the truck's frame. Sprung parts on the body; the axles' and beams' own points on them."""
    dirs = [Vector(d).normalized() for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
    dirs += [Vector((x, y, z)).normalized() for x in (1, -1) for y in (1, -1) for z in (1, -1)]
    body_parts = ["CabShell", "FrontBumper", "Rail_L", "Rail_R", "RearCrossmember", "Steps_L", "Steps_R", "FuelTank", "BatteryBox",
                  "Silencer", "AirTanks", "TransferCaseShell", "EngineBlock", "SpareWheel", "Mudguard_2L", "Mudguard_2R", "RearLampBar",
                  "Trunnion", "Mirror_L", "Mirror_R", "LowerGrille"]
    groups = {"body": body_parts, "guards": ["BullBar", "SumpGuard", "SideRails", "Rack"], "axle_1": ["AxleHousing_1"], "axle_2": ["AxleHousing_2"], "axle_3": ["AxleHousing_3"],
              "axle_4": ["AxleHousing_4"], "beam_L": ["BeamSpring_L"], "beam_R": ["BeamSpring_R"]}
    pose()
    out = {}
    for group, names in groups.items():
        pts = []
        for name in names:
            o = node(name)
            vs = [o.matrix_world @ v.co for v in o.data.vertices]
            seen = set()
            for d in dirs:
                bd = TD(*d)
                v = max(vs, key=lambda p: p.dot(bd))
                key = tuple(round(c, 4) for c in v)
                if key not in seen:
                    seen.add(key)
                    pts.append({"part": name, "at": to_truck(v)})
        out[group] = pts
    return out


def check_outline(path=None):
    """Every point of the committed outline (outline.json) lies on its drawn part within 1 cm."""
    from mathutils.bvhtree import BVHTree
    path = path or PACK / "outline.json"
    if not path.exists():
        return {"missing": str(path)}
    data = json.loads(path.read_text())
    pose()
    worst = (0.0, "")
    trees = {}
    for group, pts in data["points"].items():
        for p in pts:
            name = p["part"]
            if name not in trees:
                trees[name] = world_bvh([node(name)])[0]
            loc = T(*p["at"])
            hit = trees[name].find_nearest(loc)
            dist = (hit[0] - loc).length if hit[0] is not None else 9.0
            if dist > worst[0]:
                worst = (dist, f"{group} {name} {p['at']}")
    return {"worst": worst, "ok": worst[0] <= 0.01}


def budget():
    """Triangles and meshes of the model everyone loads, and of the insides."""
    count = {"triangles": 0, "meshes": 0, "insides": 0, "inside meshes": 0}
    for o in bpy.data.objects:
        if o.type != "MESH" or in_studio(o):
            continue
        o.data.calc_loop_triangles()
        k = ("insides", "inside meshes") if is_inside(o) else ("triangles", "meshes")
        count[k[0]] += len(o.data.loop_triangles)
        count[k[1]] += 1
    count["ok"] = count["triangles"] <= 300000 and count["meshes"] <= 400 and count["insides"] <= 350000
    return count


def check():
    rep = clearance()
    worst = {k: (round(v[0], 3), v[1]) for k, v in rep["worst"].items()}
    touches, stops, grazes = {}, {}, {}
    for label, mover, part, deep in rep["touches"]:
        key = f"{mover} x {part}"
        if part == "BumpStops":
            group = stops  # meeting a bump stop at the end of the travel is what it is there for
        elif mover.startswith("Tyre_") and deep <= GRAZE:
            group = grazes  # the tyre's rubber lugs rubbing, no deeper than GRAZE
        else:
            group = touches
        prev = group.get(key)
        if prev is None or deep > prev[1]:
            group[key] = (prev[0] + 1 if prev else 1, round(deep, 4), label)
        else:
            group[key] = (prev[0] + 1, prev[1], prev[2])
    return {"worst": worst, "touches": touches, "grazes": grazes, "stops": stops, "outline": check_outline(), "budget": budget(),
            "ok": not touches}


# ---- Export and previews ----------------------------------------------------------------------------------------------------


def write_outline():
    data = {
        "schemaVersion": 1,
        "note": "The Titan's contact outline (TRUCK.md 3.7), written by blender/build.py from the drawn parts: for each part the "
                "vertices furthest out along 14 directions. Truck frame (X left, Y up, Z forward, m), the model at rest. 'body' "
                "and 'guards' (while they are fitted) points move with the frame; 'axle_N' with axle N; 'beam_L/R' with the bogie's beams. build.check() keeps every "
                "point on its drawn part within 1 cm.",
        "points": outline_points(),
    }
    (PACK / "outline.json").write_text(json.dumps(data, indent=1) + "\n")
    return sum(len(v) for v in data["points"].values())


STUDIO = "Preview studio"  # the sky, sun and ground the previews are rendered in; never exported


def studio():
    """A procedural sky (for the paint's reflections), a sun and a ground plane, in their own collection."""
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    world = scene.world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "HOSEK_WILKIE"
    sky.turbidity = 2.5
    sky.ground_albedo = 0.35
    sky.sun_direction = Vector((0.45, -0.55, 0.7)).normalized()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.6
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])
    col = collection(STUDIO)
    sun = bpy.data.objects.get("PreviewSun")
    if sun is None:
        sun = bpy.data.objects.new("PreviewSun", bpy.data.lights.new("PreviewSun", "SUN"))
        col.objects.link(sun)
    sun.data.energy = 4.5
    sun.data.angle = math.radians(2)
    sun.rotation_euler = Vector((0.45, -0.55, 0.7)).to_track_quat("Z", "Y").to_euler()
    ground = bpy.data.objects.get("PreviewGround")
    if ground is None:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=40)
        me = bpy.data.meshes.new("PreviewGround")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material("Ground", "#7A766E", roughness=0.9))
        ground = bpy.data.objects.new("PreviewGround", me)
        col.objects.link(ground)
    return col


def show_studio(visible):
    for o in collection(STUDIO).objects:
        o.hide_render = not visible
        if not bpy.app.background:
            o.hide_set(not visible)
        o.hide_viewport = not visible


def render(path, camera_position, target, lens=50, size=(1400, 900), engine="BLENDER_EEVEE"):
    """A render from a Blender-frame camera position toward a target: EEVEE in the studio (the looks), or workbench."""
    scene = bpy.context.scene
    cam = bpy.data.cameras.new("PreviewCamera")
    cam.lens = lens
    cam.clip_end = 200
    obj = bpy.data.objects.new("PreviewCamera", cam)
    scene.collection.objects.link(obj)
    obj.location = camera_position
    obj.rotation_euler = (Vector(target) - Vector(camera_position)).to_track_quat("-Z", "Y").to_euler()
    old_camera = scene.camera
    scene.camera = obj
    if engine == "BLENDER_WORKBENCH":
        show_studio(False)
    else:
        studio()
        show_studio(True)
        scene.eevee.taa_render_samples = 64
    scene.render.engine = engine
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.film_transparent = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.color = (0.42, 0.45, 0.5)  # workbench's background: black tyres and frame read against mid grey
    scene.view_settings.view_transform = "AgX" if engine != "BLENDER_WORKBENCH" else "Standard"
    scene.render.filepath = str(path)
    img = scene.render.image_settings
    img.file_format, img.color_mode, img.color_depth, img.compression = "PNG", "RGB", "8", 100
    scene.render.dither_intensity = 0  # no noise: the PNGs compress to a fraction
    bpy.ops.render.render(write_still=True)
    scene.camera = old_camera
    bpy.data.objects.remove(obj)
    bpy.data.cameras.remove(cam)


def show(names_prefixes, visible):
    for o in bpy.data.objects:
        if o.name.startswith(names_prefixes):
            o.hide_render = not visible
            if not bpy.app.background:
                o.hide_set(not visible)


def previews():
    out = BLENDER_DIR / "previews"
    out.mkdir(exist_ok=True)
    show(("Ballast",), False)
    pose()
    c = (0, -0.25, 1.4)  # the truck's middle, Blender frame
    six = {
        "front": (0, -15, 2.2), "back": (0, 14.5, 2.2), "left": (15, -0.25, 1.8), "right": (-15, -0.25, 1.8),
        "top": (0.01, -0.25, 19), "three_quarter": (9.5, -10.5, 5.5),
    }
    for name, cam in six.items():
        render(out / f"titan_{name}.png", cam, c, lens=50 if name != "top" else 45)
    # The rigs at their limits. From above, the cab and what sits over the front axles hidden.
    over = ("Cab", "Door", "Mirror_", "Seat_", "SteeringWheel", "Gauge", "Needle_", "Pedal", "GearLever", "RangeSwitch",
            "SplitterButton", "HandValve", "LockSwitch", "FrontDriveSwitch", "EngineBrakeStalk", "LampStalk", "Switch_", "HeadSwitch", "SeatTop", "SeatAir", "LampCases", "Lit_",
            "Guards", "SpareWheel", "SpareCarrier", "Mudguard_2", "Steps_", "CoolingPack", "Fan")
    show(over, False)
    for steer, side in ((1.0, "left"), (-1.0, "right")):
        pose(steer=steer)
        render(out / f"limit_steer_{side}.png", (0.01, -2.3, 8.5), (0, -2.3, 0.5), lens=35)
    show(over, True)
    half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    stop = SUSP["rearEndStop"]
    twist = min(math.degrees(math.atan(SUSP["beamTwist"] / 2 / half)), math.degrees(math.atan(stop / half)))
    # The front axles rolled to their roll stop (frontRollStop), one seat at full bump.
    fb = SUSP["frontBump"]
    most = 2 * SUSP["frontSeatX"] * math.tan(math.radians(SUSP["frontRollStop"]))
    pose(front={1: (fb, fb - most), 2: (fb - most, fb)}, rear={"L": (0.0, twist), "R": (0.0, -twist)})
    render(out / "limit_articulation.png", (8.5, -9.5, 2.2), (0, -0.25, 0.8), lens=45)
    render(out / "limit_articulation_front.png", (0.01, -14.5, 1.7), (0, -0.25, 1.65), lens=45)
    render(out / "limit_articulation_side.png", (15, -0.25, 1.0), (0, -0.25, 1.0), lens=50)
    pose(steer=1.0, front={1: (fb, fb - most)})
    render(out / "limit_lock_and_twist.png", (3.2, -5.5, 0.7), (0.4, -3.1, 0.8), lens=35)
    pose()
    # Inside: the gearbox cut open (case hidden), the cab with its door open.
    show(("GearboxCase", "Rail_L", "CabShell", "CabInterior", "Seat_", "Door", "Mirror_", "CabGlass", "SpareWheel", "SpareCarrier",
          "Silencer", "ExhaustPipe", "BatteryBox", "Steps_", "Tyre_2L", "Rim_2L", "Hub_2L", "Drum_2L", "Mudguard_2L", "Turbo", "EngineBlock", "ClutchCover", "Catwalk"), False)
    render(out / "gearbox_cutaway.png", (2.2, -1.1, 1.9), (0, -1.05, 1.1), lens=45)
    show(("GearboxCase", "Rail_L", "CabShell", "CabInterior", "Seat_", "Door", "Mirror_", "CabGlass", "SpareWheel", "SpareCarrier",
          "Silencer", "ExhaustPipe", "BatteryBox", "Steps_", "Tyre_2L", "Rim_2L", "Hub_2L", "Drum_2L", "Mudguard_2L", "Turbo", "EngineBlock", "ClutchCover", "Catwalk"), True)
    door = node("Door_L")
    rest = door.matrix_basis.copy()
    door.matrix_basis = rest @ Matrix.Rotation(math.radians(-65), 4, "Z")  # outward (its rig: limitsDeg [-70, 0])
    render(out / "cab_door_open.png", (3.6, -1.6, 2.6), (0.5, -3.3, 2.0), lens=35)
    door.matrix_basis = rest
    show(("Ballast",), True)
    render(out / "ballast_full.png", (9.5, 8.5, 5.0), c, lens=50)
    show(("Ballast",), False)
    return sorted(p.name for p in out.glob("*.png"))


def finish():
    """Draft collections become the finished model's."""
    for col in list(bpy.data.collections):
        if col.name.startswith("Draft_"):
            col.name = "Titan " + col.name[6:]


# Parts nobody sees until a casing is opened: exported to insides.glb, which the page loads only when something shows them
# (ModelPack.insides). Whole pieces, and of the engine, gearbox and transfer case all but their outsides. Each goes with
# everything under it.
INSIDE_PIECES = ("Axleinsides", "Brakes", "Steeringinsides", "Air")
OPENED_PIECES = ("Engine", "Gearbox", "Transfer")
OUTSIDES = ("Drivetrain", "Engine", "EngineBlock", "ExhaustManifold", "Turbo", "IntakeManifold", "AirCompressor", "FuelPump", "Fan", "CoolingPack",
            "Gearbox", "GearboxCase", "GearboxOut", "OutputFlange", "RangeCylinder", "SplitCylinder", "ClutchServo",
            "TransferCase", "TransferCaseShell", "TransferIn", "TransferFront", "TransferRear", "TransferInStub", "TransferFrontStub", "TransferRearStub")


def piece_of(o):
    """The piece an object belongs to, by its collection."""
    return next((c.name.split(" ", 1)[1] if c.name.startswith("Titan ") else c.name[6:] for c in o.users_collection if c.name.startswith(("Titan ", "Draft_"))), "")


def is_inside(o):
    p_ = piece_of(o)
    return p_ in INSIDE_PIECES or (p_ in OPENED_PIECES and o.name not in OUTSIDES)


def write_glb(path, objects):
    for o in bpy.data.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True, export_apply=False,
                              export_extras=True, export_morph=True, export_animations=False, use_selection=True)
    for o in objects:
        o.select_set(False)
    pack(path)
    return compress(path)


def export(render_previews=True):
    """model.glb and insides.glb (Y up, extras and shape keys, compressed: only that form is kept), outline.json, the previews."""
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)  # meshes left behind by rebuilds
    pose()
    n = write_outline()
    show(("Ballast",), True)
    if STUDIO in bpy.data.collections:
        show_studio(False)
    truck = [o for o in bpy.data.objects if not in_studio(o)]
    inside = [o for o in truck if is_inside(o)]
    outside = [o for o in truck if not is_inside(o)]
    for o in inside:
        if not is_inside(o.parent):
            o["under"] = o.parent.name  # where the page hangs it in the model
    size = write_glb(PACK / "model.glb", outside)
    inside_size = write_glb(PACK / "insides.glb", inside)
    show(("Ballast",), False)
    shots = previews() if render_previews else []
    return {"outline points": n, "glb bytes": size, "insides bytes": inside_size, "previews": shots}


def piece(name):
    """Builds (or rebuilds) one piece, live, and saves blender/truck.blend if Blender has it open."""
    PIECES[name]()
    save()
    return f"built {name}"


def build_all():
    for name in PIECES:
        PIECES[name]()
    save()


def save():
    if bpy.app.background:
        return
    path = str(BLENDER_DIR / "truck.blend")
    if bpy.data.filepath != path:
        return
    bpy.ops.wm.save_mainfile()


if __name__ == "__main__" and bpy.app.background:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_all()
    if "--export" in sys.argv:
        print("EXPORT", json.dumps(export()))
    report = check()
    print("CHECK", json.dumps({k: report[k] for k in ("ok", "touches", "grazes", "stops", "outline", "budget")}))
    if not report["ok"] or not report["outline"].get("ok", False) or not report["budget"]["ok"]:
        sys.exit(1)
