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

BLENDER_DIR = Path(__file__).resolve().parent
PACK = BLENDER_DIR.parent  # models/vehicles/titan
SPEC = json.loads((BLENDER_DIR / "spec.json").read_text())

GEO = SPEC["GEOMETRY"]
AXLE_Z = SPEC["AXLE_Z"]
TYRE = SPEC["TYRE"]
SUSP = SPEC["SUSPENSION"]
STEER = SPEC["STEERING"]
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


def material(name, code, metallic=0.0, roughness=0.5, alpha=1.0, emission=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    color = srgb(code)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    if alpha < 1.0:
        mat.surface_render_method = "BLENDED"
    mat.diffuse_color = (*color, alpha)
    return mat


def materials():
    return {
        "paint": material("Paint", "#C9B98A", roughness=0.45),  # a plain sand cab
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
        "gauge": material("Gauge", "#0E0F10", roughness=0.3),
        "lamp": material("Lamp", "#F3F1E6", roughness=0.1, emission=0.0),
        "tail": material("TailLamp", "#B3201B", roughness=0.2),
        "amber": material("Amber", "#E08A12", roughness=0.2),
        "tank": material("Tank", "#A9ADB1", metallic=0.85, roughness=0.3),
        "ballast": material("Concrete", "#8E8B84", roughness=0.95),
        "spring": material("Spring", "#2B2D2F", metallic=0.5, roughness=0.55),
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
        for k, v in props.items():
            o[k] = v
        return o

    def mesh_object(self, name, bm, mat, parent=None, at=None, smooth=False, **props):
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        if mat is not None:
            me.materials.append(mat)
        if smooth:
            for p in me.polygons:
                p.use_smooth = True
        o = bpy.data.objects.new(name, me)
        self.link(o, parent, at if at is not None else Matrix.Identity(4))
        for k, v in props.items():
            o[k] = v
        return o

    def instance(self, name, mesh_obj, parent, at, **props):
        """A second node sharing another's mesh (the eight wheels share theirs)."""
        old = bpy.data.objects.get(name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)
        o = bpy.data.objects.new(name, mesh_obj.data)
        self.link(o, parent, at)
        for k, v in props.items():
            o[k] = v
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
    for side, name in ((1, "Rail_L"), (-1, "Rail_R")):
        # A C-section: web on the outside, flanges top and bottom.
        x = side * RAIL_X
        web = 0.012
        bm = bm_box(web, GEO["railDepth"], length, (x + side * (RAIL_W / 2 - web / 2), yc, zc))
        bm_box(RAIL_W, 0.012, length, (x, RAIL_TOP - 0.006, zc), bm)
        bm_box(RAIL_W, 0.012, length, (x, RAIL_BOTTOM + 0.006, zc), bm)
        b.mesh_object(name, bm, m["frame"], top)
    # Crossmembers between the rails, clear of the axles' travel and the drive line (provisional stations).
    inner = 2 * (RAIL_X - RAIL_W / 2)
    bm = None
    for z in (3.85, 2.15, 0.45, -0.75, -1.15, -2.0, -2.75):
        bm = bm_box(inner, 0.22, 0.12, (0, RAIL_TOP - 0.13, z), bm)
    b.mesh_object("Crossmembers", bm, m["frame"], top)
    # Rear crossmember: wider plate with the coupling point for a later trailer (3.12).
    cz = GEO["rearZ"] + 0.1
    bm = bm_box(2 * RAIL_X + RAIL_W, 0.35, 0.2, (0, GEO["rearLow"] + 0.175, cz))
    rear = b.mesh_object("RearCrossmember", bm, m["frame"], top)
    cx, cy, czz = GEO["coupling"]
    b.empty("Coupling", T(cx, cy, czz), rear, size=0.15, role="coupling point for a later trailer (TRUCK.md 3.12)")
    # Front bumper with the towing eye, across the frame's front ends (its lower edge as the spec's).
    low = GEO["bumperLow"]
    fz = GEO["frontZ"]
    bm = bm_box(GEO["width"] - 0.05, 0.42, 0.22, (0, low + 0.21, fz - 0.11))
    bm_box(0.22, 0.06, 0.06, (0, low + 0.08, fz - 0.03), bm)  # the towing eye, flush: the spec's length is overall
    b.mesh_object("FrontBumper", bm, m["frame"], top)
    return b


STEERED = (0, 1)  # axles 1 and 2 (index 0 and 1)
SEAT_X = (SUSP["frontSeatX"], SUSP["frontSeatX"], SUSP["rearSeatX"], SUSP["rearSeatX"])


def axle_limits(i):
    """Each axle's heave (rebound, bump) at its centre, m, and its largest roll, degrees, from the spec's travel."""
    if i in STEERED:
        bump, rebound = SUSP["frontBump"], SUSP["frontRebound"]
        roll = math.degrees(math.atan((bump + rebound) / (2 * SUSP["frontSeatX"])))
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
        bm = bm_cyl((-reach, BEAM_Y, z), (reach, BEAM_Y, z), 0.085, 12)
        bm_sphere((dx, DIFF_Y, z), DIFF_R, bm, 20, 10, scale=(1.1, 1.0, 1.0))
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
        if steered:
            for s in (1, -1):  # kingpin yokes
                bm_cyl((s * KINGPIN_X, BEAM_Y - 0.16, z), (s * KINGPIN_X, BEAM_Y + 0.16, z), 0.06, 12, bm)
        else:
            for s in (1, -1):  # hub reduction housings bolted to the beam's ends
                x0 = s * (HALF_TRACK - TYRE_W / 2 - 0.13)
                x1 = s * (HALF_TRACK - TYRE_W / 2 + 0.02)
                bm_cyl((x0, BEAM_Y, z), (x1, BEAM_Y, z), 0.2, 20, bm)
                bm_box(0.1, 0.12, 0.14, (s * (HALF_TRACK - TYRE_W / 2 - 0.2), BEAM_Y + 0.02, z - 0.2), bm)  # brake chamber
        b.mesh_object(f"AxleHousing_{n}", bm, m["casing"], ax, smooth=False)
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
                bmk = bm_cyl((hx0, BEAM_Y, z), (hx1, BEAM_Y, z), 0.2, 20)
                bm_cyl((s * KINGPIN_X, BEAM_Y - 0.13, z), (s * KINGPIN_X, BEAM_Y + 0.13, z), 0.05, 10, bmk)
                arm_end = (s * (KINGPIN_X - 0.051), BEAM_Y - 0.08, z - 0.296)
                bm_cyl((s * KINGPIN_X, BEAM_Y - 0.08, z), arm_end, 0.03, 8, bmk)
                bm_box(0.1, 0.12, 0.14, (s * (HALF_TRACK - TYRE_W / 2 - 0.2), BEAM_Y + 0.02, z + 0.2), bmk)
                b.mesh_object(f"KnuckleBody_{n}{side}", bmk, m["casing"], kn)
                b.empty(f"TieArm_{n}{side}", T(*arm_end), kn, size=0.05, role="tie rod's ball joint")
                if s > 0:  # the drag link's arm, on the left knuckles
                    drag_end = (KINGPIN_X - 0.05, BEAM_Y + 0.27, z + 0.25)
                    bmd = bm_cyl((KINGPIN_X, BEAM_Y + 0.13, z), drag_end, 0.03, 8)
                    b.mesh_object(f"DragArm_{n}", bmd, m["steel"], kn)
                    b.empty(f"DragBall_{n}", T(*drag_end), kn, size=0.05, role="drag link's ball joint")
    return b


def wheels():
    """Eight wheels sharing one tyre, rim, hub and drum mesh: 14.00R20 off-road singles."""
    b = Builder("wheels")
    m = b.m
    r, w = WHEEL_R, TYRE_W
    base = r - 0.018
    prof = [(0.27, -0.16), (0.36, -0.185), (0.47, -0.19), (0.545, -0.183), (base - 0.008, -0.165), (base, -0.14), (base, 0.14),
            (base - 0.008, 0.165), (0.545, 0.183), (0.47, 0.19), (0.36, 0.185), (0.27, 0.16)]
    tyre = bm_revolve(prof, 48)
    # An off-road tread: two rows of lugs, offset by half a pitch.
    lugs = 18
    for row, x in ((0, -0.085), (1, 0.085)):
        for k in range(lugs):
            a = 2 * math.pi * (k + 0.5 * row) / lugs
            lug = bmesh.new()
            bmesh.ops.create_cube(lug, size=1.0, matrix=Matrix.Diagonal((0.15, 0.022, 0.085, 1)))
            mat = Matrix.Rotation(a, 4, "X") @ Matrix.Translation((x, base + 0.009, 0)) @ Matrix.Rotation(math.radians(18 if row else -18), 4, "Y")
            bmesh.ops.transform(lug, matrix=mat, verts=lug.verts)
            merge(tyre, lug)
    # The rim: a dished steel wheel, its face outward (+X local).
    rim = bm_revolve([(0.08, 0.06), (0.26, 0.05), (0.272, 0.15), (0.29, 0.17), (0.29, -0.17), (0.272, -0.15), (0.26, -0.13), (0.2, -0.02),
                      (0.12, 0.04), (0.08, 0.04)], 36)
    hub = bm_revolve([(0.0, 0.11), (0.07, 0.11), (0.09, 0.08), (0.11, 0.06), (0.11, 0.02)], 16)
    for k in range(TYRE["studs"]):
        a = 2 * math.pi * k / TYRE["studs"]
        bm_cyl((0.075, 0.16 * math.cos(a), 0.16 * math.sin(a)), (0.09, 0.16 * math.cos(a), 0.16 * math.sin(a)), 0.014, 6, hub)
    drum = bm_revolve([(0.0, -0.02), (0.2, -0.02), (BRAKES["drumDiameter"] / 2 + 0.02, -0.04), (BRAKES["drumDiameter"] / 2 + 0.02, -0.24),
                       (BRAKES["drumDiameter"] / 2, -0.25)], 28)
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
            for part, bm_, mat in (("Tyre", tyre, m["rubber"]), ("Rim", rim, m["rim"]), ("Hub", hub, m["steel"]), ("Drum", drum, m["dark"])):
                name = f"{part}_{n}{side}"
                if part not in shared:
                    shared[part] = b.mesh_object(name, bm_, mat, wh, at, smooth=part == "Tyre")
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
            bmh = bm_box(0.05, 0.12, 0.08, (x, eye_y + 0.06, z + half))
            bm_box(0.05, 0.16, 0.06, (x, eye_y + 0.04, z - half), bmh)
            bm_box(0.08, 0.04, 0.12, (x, RAIL_BOTTOM - 0.02, z), bmh)  # bump stop on the rail over the seat
            b.mesh_object(f"SpringHangers_{n}{side}", bmh, m["frame"], node("Frame"))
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
# Along the crank's axis (CRANK_Y, X 0), front to back: engine 2.90 to 1.78, flywheel and clutch to 1.45, the gearbox's
# splitter, main box and range to 0.62, then the transfer case -0.40 to 0.20 below it. provisional stations.
ENGINE_FRONT, ENGINE_BACK = 2.9, 1.78
BELL_BACK = 1.45
GEARBOX_BACK = 0.62
TC_FRONT, TC_BACK = 0.2, -0.4
TC_Y = (GEO["clearanceFrame"], 1.12)
TC_OUT_Y = 0.7
MODULE = 0.008  # gear teeth size, m (drawn)
CENTRES = 0.2  # mainshaft to countershaft, m
COUNTER_X = CENTRES  # the countershaft beside the mainshaft, on the left, so the case clears axle 2's differential
COUNTER_Y = CRANK_Y
INPUT_PAIR = 1.4  # countershaft's headset gear over the input gear (direct split)


def gear_pair(ratio):
    """Radii of a mainshaft gear and its countershaft gear for a main-box ratio through the headset pair."""
    q = ratio / INPUT_PAIR
    r_main = CENTRES * q / (1 + q)
    return r_main, CENTRES - r_main


def engine():
    """The straight six: block, head and cover, sump, flywheel housing, turbo, air compressor, fan, cooling package."""
    b = Builder("engine")
    m = b.m
    dt = b.empty("Drivetrain", T(0, 0, 0), root(), size=0.3)
    eng = b.empty("Engine", T(0, CRANK_Y, (ENGINE_FRONT + ENGINE_BACK) / 2), dt, size=0.3,
                  note="the engine's mounts; its crank turns the flywheel (node Flywheel)")
    zl = ENGINE_FRONT - ENGINE_BACK
    zc = (ENGINE_FRONT + ENGINE_BACK) / 2
    bm = bm_box(0.62, 0.62, zl, (0, CRANK_Y, zc))  # block, between the rails' inner faces
    bm_box(0.58, 0.22, zl - 0.08, (0, CRANK_Y + 0.42, zc), bm)  # head
    bm_box(0.5, 0.08, zl - 0.16, (0, CRANK_Y + 0.57, zc - 0.02), bm)  # cam cover
    bm_box(0.5, 0.16, 0.7, (0, CRANK_Y - 0.39, zc + 0.05), bm)  # sump, between the axles' differentials
    bm_cyl((0, CRANK_Y, ENGINE_BACK), (0, CRANK_Y, ENGINE_BACK - 0.08), 0.33, 24, bm)  # flywheel housing
    bm_box(0.5, 0.5, 0.06, (0, CRANK_Y + 0.05, ENGINE_FRONT + 0.03), bm)  # timing cover
    b.mesh_object("EngineBlock", bm, m["casing"], eng)
    # Turbo and manifold on the left, intake on the right.
    bmt = bm_box(0.08, 0.1, zl - 0.2, (0.33, CRANK_Y + 0.33, zc))
    bm_cyl((0.42, CRANK_Y + 0.38, zc - 0.05), (0.56, CRANK_Y + 0.38, zc - 0.05), 0.11, 16, bmt)
    b.mesh_object("Turbo", bmt, m["steel"], eng, rig="spin", axis=[1, 0, 0], note="turbine and compressor wheels (the boost readout's)")
    bmi = bm_box(0.1, 0.12, zl - 0.25, (-0.34, CRANK_Y + 0.3, zc))
    b.mesh_object("IntakeManifold", bmi, m["dark"], eng)
    # Air compressor, gear-driven off the timing case (air.ts's), on the left low.
    bmc = bm_cyl((0.3, CRANK_Y - 0.12, ENGINE_FRONT - 0.15), (0.3, CRANK_Y - 0.12, ENGINE_FRONT - 0.45), 0.08, 14)
    b.mesh_object("AirCompressor", bmc, m["casing"], eng)
    # Fan and cooling package ahead of the engine.
    fz = ENGINE_FRONT + 0.15
    bmf = bm_cyl((0, CRANK_Y + 0.1, fz), (0, CRANK_Y + 0.1, fz + 0.06), 0.36, 9)
    b.mesh_object("Fan", bmf, m["dark"], eng, rig="spin", axis=[0, 0, 1])
    bmr = bm_box(1.1, 1.05, 0.12, (0, 1.32, 3.85))
    bm_box(1.0, 0.95, 0.08, (0, 1.32, 3.72), bmr)
    b.mesh_object("CoolingPack", bmr, m["dark"], node("Frame"))
    return b


def gearbox():
    """Clutch and the 18-speed gearbox, cut open: input shaft and splitter, countershaft, mainshaft gears with the main
    collar, the range planetary and its collar, the output; the casing round them (the Gearbox view shows it see-through)."""
    b = Builder("gearbox")
    m = b.m
    dt = node("Drivetrain")
    gb = b.empty("Gearbox", T(0, CRANK_Y, (BELL_BACK + GEARBOX_BACK) / 2), dt, size=0.25,
                 ratios={"main": GEARBOX["main"], "range": GEARBOX["range"], "split": GEARBOX["split"]})
    y = CRANK_Y
    # Flywheel (turns with the crank), the two driven plates (with the input shaft), pressure plates, clutch brake.
    fw = b.empty("Flywheel", T(0, y, ENGINE_BACK - 0.03), node("Engine"), size=0.1, rig="spin", axis=[0, 0, 1],
                 note="turns with the crank")
    b.mesh_object("FlywheelDisc", bm_cyl((0, y, ENGINE_BACK - 0.01), (0, y, ENGINE_BACK - 0.06), 0.26, 28), m["steel"], fw)
    cl = b.empty("Clutch", T(0, y, ENGINE_BACK - 0.12), gb, size=0.1, rig="spin", axis=[0, 0, 1],
                 note="the driven plates turn with the input shaft; `ClutchPressure` with the flywheel and slides 2 cm as the pedal frees it")
    r = CLUTCH["diameter"] / 2
    bmp = bm_cyl((0, y, ENGINE_BACK - 0.08), (0, y, ENGINE_BACK - 0.095), r, 28)
    bm_cyl((0, y, ENGINE_BACK - 0.13), (0, y, ENGINE_BACK - 0.145), r, 28, bmp)
    b.mesh_object("ClutchPlates", bmp, m["trim"], cl)
    bmq = bm_cyl((0, y, ENGINE_BACK - 0.1), (0, y, ENGINE_BACK - 0.125), r - 0.01, 28)
    bm_cyl((0, y, ENGINE_BACK - 0.15), (0, y, ENGINE_BACK - 0.19), r + 0.01, 28, bmq)
    b.mesh_object("ClutchPressure", bmq, m["steel"], fw, rig="slide", axis=[0, 0, -1], travel=0.02)
    b.mesh_object("ClutchBrake", bm_cyl((0, y, BELL_BACK + 0.06), (0, y, BELL_BACK + 0.04), 0.1, 18), m["collar"], gb,
                  rig="fixed", note="squeezes the input shaft in the pedal's last 5 %")
    # Casing: bell, main case, range housing (one node; the view draws it see-through).
    bmc = bm_cyl((0, y, ENGINE_BACK - 0.08), (0, y, BELL_BACK), 0.33, 28, r1=0.29)
    bm_box(0.62, 0.5, BELL_BACK - 0.95, (0.05, y + 0.02, (BELL_BACK + 0.95) / 2), bmc)  # main case round both shafts
    bm_cyl((0, y, 0.95), (0, y, GEARBOX_BACK + 0.04), 0.25, 28, bmc)
    b.mesh_object("GearboxCase", bmc, m["casing"], gb, role="casing")
    # Shafts.
    z_split = BELL_BACK - 0.06
    inp = b.empty("InputShaft", T(0, y, z_split), gb, size=0.06, rig="spin", axis=[0, 0, 1])
    b.mesh_object("InputShaftBody", bm_cyl((0, y, ENGINE_BACK - 0.1), (0, y, BELL_BACK - 0.16), 0.03, 12), m["gear"], inp)
    cs = b.empty("Countershaft", T(COUNTER_X, COUNTER_Y, 1.1), gb, size=0.06, rig="spin", axis=[0, 0, 1],
                 note=f"turns at the input's speed over {INPUT_PAIR} (direct split) or over {INPUT_PAIR * GEARBOX['split']['hi']:.3f} (overdrive)")
    b.mesh_object("CountershaftBody", bm_cyl((COUNTER_X, COUNTER_Y, BELL_BACK - 0.02), (COUNTER_X, COUNTER_Y, 0.78), 0.03, 12), m["gear"], cs)
    ms = b.empty("Mainshaft", T(0, y, 1.0), gb, size=0.06, rig="spin", axis=[0, 0, 1])
    b.mesh_object("MainshaftBody", bm_cyl((0, y, BELL_BACK - 0.14), (0, y, 0.72), 0.032, 12), m["gear"], ms)
    # Splitter: two headset pairs (direct and overdrive), the splitter collar between their input gears.
    split = [("Lo", 1.0, BELL_BACK - 0.08), ("Hi", GEARBOX["split"]["hi"], BELL_BACK - 0.16)]
    for tag, ratio, z in split:
        k = INPUT_PAIR * ratio
        r_in = CENTRES / (1 + k)
        r_cs = CENTRES - r_in
        b.mesh_object(f"SplitGear{tag}", bm_toothed(r_in - MODULE, r_in + MODULE, 0.04, max(14, round(2 * r_in / MODULE)), matrix=along((0, y, z)), r_bore=0.034),
                      m["gear"], inp if tag == "Lo" else ms, rig="spin", axis=[0, 0, 1])
        b.mesh_object(f"SplitCounter{tag}", bm_toothed(r_cs - MODULE, r_cs + MODULE, 0.04, max(14, round(2 * r_cs / MODULE)), matrix=along((COUNTER_X, COUNTER_Y, z)), r_bore=0.032),
                      m["gear"], cs)
    zc_split = BELL_BACK - 0.12
    b.mesh_object("CollarSplit", bm_toothed(0.05, 0.065, 0.03, 18, matrix=along((0, y, zc_split)), r_bore=0.034), m["collar"], ms,
                  rig="slide", axis=[0, 0, 1], stations={"lo": 0.025, "hi": -0.025},
                  note="air-shifted: forward joins the direct headset gear, back the overdrive one")
    # Main box: L, 1 to 4 and reverse on the mainshaft, each meshing with its countershaft gear (reverse through an idler).
    stations = {}
    z = BELL_BACK - 0.26
    for gear in ("4", "3", "2", "1", "L", "R"):
        r_m, r_c = gear_pair(GEARBOX["main"][gear])
        b.mesh_object(f"MainGear_{gear}", bm_toothed(r_m - MODULE, r_m + MODULE, 0.04, max(12, round(2 * r_m / MODULE)), matrix=along((0, y, z)), r_bore=0.034),
                      m["gear"], ms, rig="spin", axis=[0, 0, 1], ratio=GEARBOX["main"][gear],
                      note="rides free on the mainshaft until the main collar joins it")
        if gear == "R":
            ri = 0.05
            b.mesh_object("ReverseIdler", bm_toothed(ri - MODULE, ri + MODULE, 0.04, 12, matrix=along((COUNTER_X - 0.08, COUNTER_Y - 0.13, z)), r_bore=0.02), m["gear"], gb,
                          rig="spin", axis=[0, 0, 1])
            r_c = CENTRES - r_m  # drawn as if meshing directly; the idler sits beside them
        b.mesh_object(f"CounterGear_{gear}", bm_toothed(r_c - MODULE, r_c + MODULE, 0.04, max(10, round(2 * r_c / MODULE)), matrix=along((COUNTER_X, COUNTER_Y, z)), r_bore=0.032),
                      m["gear"], cs)
        stations[gear] = round(z - 1.0 + 0.035, 4)
        z -= 0.075
    stations["N"] = round((stations["2"] + stations["1"]) / 2, 4)
    b.mesh_object("CollarMain", bm_toothed(0.05, 0.068, 0.025, 18, matrix=along((0, y, 1.0 + stations["N"])), r_bore=0.034), m["collar"], ms,
                  rig="slide", axis=[0, 0, 1], stations=stations,
                  note="the main box's dog collar (gearbox.ts's one main collar): at a gear's station it joins that gear to the mainshaft; N between 1 and 2")
    # Range: a planetary at the back; low holds its ring to the case (3.73), high locks it to the carrier (1.00).
    zr = 0.8
    sun = 0.06
    ring = sun * (GEARBOX["range"]["low"] - 1)
    planet = (ring - sun) / 2
    rg = b.empty("RangePlanetary", T(0, y, zr), gb, size=0.08, ratio=GEARBOX["range"])
    b.mesh_object("RangeSun", bm_toothed(sun - MODULE, sun + MODULE, 0.06, round(2 * sun / MODULE), matrix=along((0, y, zr)), r_bore=0.034), m["gear"], ms,
                  rig="spin", axis=[0, 0, 1])
    car = b.empty("RangeCarrier", T(0, y, zr), rg, size=0.06, rig="spin", axis=[0, 0, 1], note="turns with the output")
    bmcar = bm_cyl((0, y, zr - 0.04), (0, y, zr - 0.055), ring - 0.01, 24)
    b.mesh_object("RangeCarrierPlate", bmcar, m["steel"], car)
    for k in range(4):
        a = 2 * math.pi * k / 4 + math.pi / 4
        px, py = (sun + planet) * math.cos(a), (sun + planet) * math.sin(a)
        b.mesh_object(f"RangePlanet_{k + 1}", bm_toothed(planet - MODULE, planet + MODULE, 0.06, max(8, round(2 * planet / MODULE)), matrix=along((px, y + py, zr)), r_bore=0.012),
                      m["gear"], car, rig="spin", axis=[0, 0, 1], note="turns on its pin in the carrier")
    b.mesh_object("RangeRing", bm_revolve([(ring + MODULE, -0.03), (ring + 0.03, -0.03), (ring + 0.03, 0.03), (ring + MODULE, 0.03), (ring + MODULE, -0.03)], 40,
                                          matrix=along((0, y, zr))), m["gear"], rg, rig="spin", axis=[0, 0, 1], note="held by the range collar in low, turns with the carrier in high")
    b.mesh_object("CollarRange", bm_revolve([(ring - 0.02, -0.015), (ring + 0.045, -0.015), (ring + 0.045, 0.015), (ring - 0.02, 0.015), (ring - 0.02, -0.015)], 32,
                                            matrix=along((0, y, zr - 0.09))), m["collar"], rg,
                  rig="slide", axis=[0, 0, 1], stations={"low": 0.03, "high": -0.03},
                  note="air-shifted synchronised collar: forward holds the ring to the case (low), back locks it to the carrier (high)")
    out = b.empty("OutputShaft", T(0, y, GEARBOX_BACK), car, size=0.06, rig="spin", axis=[0, 0, 1])
    b.mesh_object("OutputFlange", bm_cyl((0, y, zr - 0.05), (0, y, GEARBOX_BACK - 0.04), 0.04, 12), m["gear"], out)
    b.empty("GearboxOut", T(0, y, GEARBOX_BACK - 0.05), gb, size=0.06, role="propshaft joint")
    return b


def transfer():
    """Transfer case: drop gears, the centre differential (40:60), its lock and the front drive collar."""
    b = Builder("transfer")
    m = b.m
    dt = node("Drivetrain")
    y0, y1 = TC_Y
    zc = (TC_FRONT + TC_BACK) / 2
    tc = b.empty("TransferCase", T(0, (y0 + y1) / 2, zc), dt, size=0.2, frontShare=SPEC["DRIVELINE"]["centreFront"])
    bm = bm_box(0.7, y1 - y0, TC_FRONT - TC_BACK, (0, (y0 + y1) / 2, zc))
    for x in (-0.25, 0.0, 0.25):
        bm_box(0.03, y1 - y0 + 0.03, TC_FRONT - TC_BACK + 0.02, (x, (y0 + y1) / 2, zc), bm)
    b.mesh_object("TransferCaseShell", bm, m["casing"], tc, role="casing")
    b.mesh_object("DropGears", bm_toothed(0.1, 0.115, 0.05, 28, matrix=along((0, 1.0, zc + 0.05)), r_bore=0.03), m["gear"], tc, rig="spin", axis=[0, 0, 1])
    cd = b.empty("CentreDiff", T(0, TC_OUT_Y, zc), tc, size=0.08, rig="spin", axis=[0, 0, 1])
    b.mesh_object("CentreDiffCase", bm_sphere((0, TC_OUT_Y, zc), 0.11, None, 16, 8, scale=(1, 1, 1.3)), m["gear"], cd)
    b.mesh_object("CollarCentreLock", bm_toothed(0.06, 0.075, 0.03, 16, matrix=along((0, TC_OUT_Y, TC_BACK + 0.08)), r_bore=0.03), m["collar"], tc,
                  rig="slide", axis=[0, 0, 1], stations={"open": 0.0, "locked": 0.03})
    b.mesh_object("CollarFrontDrive", bm_toothed(0.05, 0.065, 0.03, 16, matrix=along((FRONT_DIFF_X, TC_OUT_Y, TC_FRONT - 0.06)), r_bore=0.03), m["collar"], tc,
                  rig="slide", axis=[0, 0, 1], stations={"8x4": 0.0, "8x8": -0.03})
    b.empty("TransferIn", T(0, 1.0, TC_FRONT + 0.04), tc, size=0.06, role="propshaft joint")
    b.empty("TransferFront", T(FRONT_DIFF_X, TC_OUT_Y, TC_FRONT + 0.04), tc, size=0.06, role="propshaft joint")
    b.empty("TransferRear", T(0, TC_OUT_Y, TC_BACK - 0.04), tc, size=0.06, role="propshaft joint")
    for name, at in (("TransferInStub", (0, 1.0, TC_FRONT)), ("TransferFrontStub", (FRONT_DIFF_X, TC_OUT_Y, TC_FRONT)), ("TransferRearStub", (0, TC_OUT_Y, TC_BACK))):
        sgn = 1 if at[2] > 0 else -1
        b.mesh_object(name, bm_cyl(at, (at[0], at[1], at[2] + sgn * 0.04), 0.05, 12), m["casing"], tc)
    return b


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
    """Half a propshaft along local +Z from a joint at the origin: yoke, cross, and a tube reaching past halfway."""
    bm = bmesh.new()
    seg = 14
    tube_r = r * (0.72 if thin else 1.0)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=tube_r, radius2=tube_r, depth=length / 2 + 0.08,
                          matrix=Matrix.Translation((0, 0, 0.07 + (length / 2 + 0.08) / 2)))
    for s in (1, -1):  # yoke ears
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((s * yoke_r, 0, 0.02)) @ Matrix.Diagonal((0.02, 0.05, 0.09, 1)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.018, radius2=0.018, depth=2 * yoke_r + 0.02,
                          matrix=Matrix.Rotation(math.radians(90), 4, "Y"))  # the cross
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
        b.mesh_object(f"{name}_Front", prop_half(length, 0.05, 0.05, False), m["dark"], top, aim(a, c))
        b.mesh_object(f"{name}_Rear", prop_half(length, 0.05, 0.05, True), m["steel"], top, aim(c, a))
    return b


# ---- Cab, steering, tanks, lamps, ballast ------------------------------------------------------------------------------------

DOOR_FRONT = 3.35  # the doors' hinges; the steps are below their back edge, between the wheels of axles 1 and 2
DOOR_BACK = CAB_BACK + 0.05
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


def cab():
    """A plain cab-over day cab you can sit in: shell, glass, doors on hinges, seats, the steering wheel, pedals, the gear
    lever with its range switch and splitter button, the dash with flat gauges, the hand valve, the engine brake stalk,
    the lock and front drive switches, mirrors."""
    b = Builder("cab")
    m = b.m
    zc = (CAB_BACK + CAB_FRONT) / 2
    cb = b.empty("Cab", T(0, CAB_FLOOR, zc), root(), size=0.3, note="mounted on the frame (no tilt here)")
    t = 0.04
    h = CAB_ROOF - CAB_FLOOR
    L = CAB_FRONT - CAB_BACK
    W = 2 * CAB_HALF
    # Floor, with wheel arches over axle 1: its tyres rise 0.27 m when the axle tilts (one seat at bump, one at rebound).
    az0, az1, ax0, arch = AXLE_Z[0] - 0.68, AXLE_Z[0] + 0.62, 0.62, CAB_FLOOR + 0.12
    shell = bm_box(2 * ax0, t, L, (0, CAB_FLOOR + t / 2, zc))
    for s in (1, -1):
        xm = s * (ax0 + CAB_HALF) / 2
        bm_box(CAB_HALF - ax0, t, az0 - CAB_BACK, (xm, CAB_FLOOR + t / 2, (CAB_BACK + az0) / 2), shell)
        bm_box(CAB_HALF - ax0, t, CAB_FRONT - az1, (xm, CAB_FLOOR + t / 2, (az1 + CAB_FRONT) / 2), shell)
        bm_box(CAB_HALF - ax0, t, az1 - az0, (xm, arch + t / 2, (az0 + az1) / 2), shell)  # arch top
        bm_box(t, arch - CAB_FLOOR + t, az1 - az0, (s * ax0, (CAB_FLOOR + arch + t) / 2, (az0 + az1) / 2), shell)
        for zz in (az0, az1):
            bm_box(CAB_HALF - ax0, arch - CAB_FLOOR + t, t, (xm, (CAB_FLOOR + arch + t) / 2, zz), shell)
    bm_box(W, t, L, (0, CAB_ROOF - t / 2, zc), shell)  # roof
    bm_box(W, h, t, (0, CAB_FLOOR + h / 2, CAB_BACK + t / 2), shell)  # back wall
    # Front: lower panel, pillars, header (the windscreen between).
    bm_box(W, WINDOW_LOW - 0.07 - CAB_FLOOR, t, (0, (CAB_FLOOR + WINDOW_LOW - 0.07) / 2, CAB_FRONT - t / 2), shell)
    for s in (1, -1):
        bm_box(0.1, CAB_ROOF - WINDOW_LOW, t, (s * (CAB_HALF - 0.05), (CAB_ROOF + WINDOW_LOW) / 2, CAB_FRONT - t / 2), shell)
    bm_box(W, 0.2, t, (0, CAB_ROOF - 0.1, CAB_FRONT - t / 2), shell)
    # Sides ahead of the doors: lower panel, window frame.
    for s in (1, -1):
        x = s * (CAB_HALF - t / 2)
        za, zb = DOOR_FRONT, CAB_FRONT
        bm_box(t, WINDOW_LOW - CAB_FLOOR, zb - za, (x, (CAB_FLOOR + WINDOW_LOW) / 2, (za + zb) / 2), shell)
        bm_box(t, 0.2, zb - za, (x, CAB_ROOF - 0.1, (za + zb) / 2), shell)
        bm_box(t, CAB_ROOF - WINDOW_LOW, 0.08, (x, (CAB_ROOF + WINDOW_LOW) / 2, za + 0.04), shell)
        bm_box(t, 0.2, DOOR_FRONT - CAB_BACK, (x, CAB_ROOF - 0.1, (CAB_BACK + DOOR_FRONT) / 2), shell)  # over the door
        bm_box(t, CAB_ROOF - CAB_FLOOR, 0.05, (x, (CAB_ROOF + CAB_FLOOR) / 2, CAB_BACK + 0.025), shell)  # back pillar
    # Grille panel and steps into the front face (no styling: a plain recessed panel).
    bm_box(1.5, 0.45, 0.03, (0, 1.95, CAB_FRONT + 0.005), shell)
    b.mesh_object("CabShell", shell, m["paint"], cb)
    glass = bm_box(W - 0.2, CAB_ROOF - 0.2 - WINDOW_LOW, 0.01, (0, (CAB_ROOF - 0.2 + WINDOW_LOW) / 2, CAB_FRONT - 0.02))
    for s in (1, -1):
        bm_box(0.01, CAB_ROOF - 0.2 - WINDOW_LOW, CAB_FRONT - DOOR_FRONT - 0.1, (s * (CAB_HALF - 0.02), (CAB_ROOF - 0.2 + WINDOW_LOW) / 2, (CAB_FRONT + DOOR_FRONT) / 2 + 0.03), glass)
    b.mesh_object("CabGlass", glass, m["glass"], cb)
    # Doors on hinges at their front edges.
    for s, side in ((1, "L"), (-1, "R")):
        hinge = b.empty(f"Door_{side}", T(s * CAB_HALF, CAB_FLOOR, DOOR_FRONT), cb, size=0.1,
                        rig="hinge", axis=[0, 1, 0], limitsDeg=[0, 70] if s > 0 else [-70, 0], note="opens outward about its front edge")
        x = s * (CAB_HALF - t / 2)
        za, zb = DOOR_BACK, DOOR_FRONT - 0.005
        bmd = bm_box(t, WINDOW_LOW - CAB_FLOOR - 0.02, zb - za, (x, (CAB_FLOOR + WINDOW_LOW) / 2, (za + zb) / 2))
        bm_box(t, CAB_ROOF - 0.2 - WINDOW_LOW, 0.06, (x, (CAB_ROOF - 0.2 + WINDOW_LOW) / 2, za + 0.03), bmd)
        bm_box(t, CAB_ROOF - 0.2 - WINDOW_LOW, 0.06, (x, (CAB_ROOF - 0.2 + WINDOW_LOW) / 2, zb - 0.03), bmd)
        bm_box(t * 1.3, 0.03, 0.18, (s * (CAB_HALF + 0.01), 1.95, za + 0.15), bmd)  # handle
        b.mesh_object(f"DoorPanel_{side}", bmd, m["paint"], hinge)
        b.mesh_object(f"DoorGlass_{side}", bm_box(0.01, CAB_ROOF - 0.2 - WINDOW_LOW, zb - za - 0.12, (x, (CAB_ROOF - 0.2 + WINDOW_LOW) / 2, (za + zb) / 2)), m["glass"], hinge)
        # Mirror on an arm from the front pillar.
        bmm = bm_cyl((s * CAB_HALF, 2.75, CAB_FRONT - 0.1), (s * (CAB_HALF + 0.22), 2.75, CAB_FRONT - 0.05), 0.015, 8)
        bm_box(0.05, 0.38, 0.22, (s * (CAB_HALF + 0.25), 2.65, CAB_FRONT - 0.05), bmm)
        b.mesh_object(f"Mirror_{side}", bmm, m["trim"], cb)
    # Inside: engine tunnel, dash, seats.
    bmt = bm_box(0.84, 0.42, 1.15, (0, CAB_FLOOR + 0.25, CAB_BACK + 0.62))
    bm_box(2.3, 0.42, 0.45, (0, 2.15, CAB_FRONT - 0.27), bmt)  # dash
    b.mesh_object("CabInterior", bmt, m["trim"], cb)
    for s, side in ((1, "Driver"), (-1, "Passenger")):
        x = s * DRIVER_X
        bms = bm_box(0.36, 0.38, 0.36, (x, CAB_FLOOR + 0.23, 2.95))  # base (suspension)
        bm_box(0.52, 0.12, 0.5, (x, 1.97, 2.95), bms)
        back = bmesh.new()
        bmesh.ops.create_cube(back, size=1.0, matrix=Matrix.Translation(T(x, 2.38, 2.66)) @ Matrix.Rotation(math.radians(-12), 4, "X") @ Matrix.Diagonal((0.52, 0.1, 0.72, 1)))
        merge(bms, back)
        b.mesh_object(f"Seat_{side}", bms, m["seat"], cb)
    # Steering wheel on its column, tilted toward the driver.
    wc = Vector((DRIVER_X, 2.3, 3.62))
    col_low = Vector((DRIVER_X, 1.55, 4.0))
    d = (wc - col_low).normalized()
    wheel_at = Matrix.Translation(T(*wc)) @ TD(*d).to_track_quat("Z", "Y").to_matrix().to_4x4()
    sw = b.empty("SteeringWheel", wheel_at, cb, size=0.1, rig="spin", axis=[0, 0, 1],
                 turnsLockToLock=STEER["turnsLockToLock"], ratio=STEER["ratio"], note="turns about its column (local Z); positive turns the truck left")
    wbm = ring_mesh(0.24, 0.018)
    bmesh.ops.transform(wbm, matrix=wheel_at, verts=wbm.verts)
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 2
        spoke = bmesh.new()
        bmesh.ops.create_cube(spoke, size=1.0, matrix=wheel_at @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0.12, 0, -0.01)) @ Matrix.Diagonal((0.24, 0.04, 0.015, 1)))
        merge(wbm, spoke)
    b.mesh_object("SteeringWheelRim", wbm, m["trim"], sw)
    b.mesh_object("SteeringColumn", bm_cyl(tuple(col_low), tuple(wc - d * 0.05), 0.035, 10), m["dark"], cb)
    # The engine brake stalk on the column's right (four positions: off, 0, 1, 2).
    stalk_at = wc - d * 0.12
    st = b.empty("EngineBrakeStalk", T(*stalk_at), cb, size=0.04, rig="positions", axis=[1, 0, 0],
                 positionsDeg={"off": 0, "0": 10, "1": 20, "2": 30}, note="swings down a step per position")
    b.mesh_object("EngineBrakeStalkBody", bm_cyl(tuple(stalk_at), (stalk_at.x - 0.16, stalk_at.y - 0.02, stalk_at.z - 0.02), 0.008, 6), m["trim"], st)
    # Pedals hanging from under the dash: clutch, brake, accelerator.
    for name, x in (("Clutch", DRIVER_X + 0.18), ("Brake", DRIVER_X), ("Accelerator", DRIVER_X - 0.18)):
        pivot = (x, 2.0, 4.15)
        pad = (x, 1.62, 4.02)
        pd = b.empty(f"Pedal_{name}", T(*pivot), cb, size=0.04, rig="hinge", axis=[1, 0, 0], limitsDeg=[0, 22],
                     note="pressed swings the pad forward")
        bmp = bm_cyl(pivot, pad, 0.012, 6)
        bm_box(0.09 if name != "Accelerator" else 0.07, 0.12, 0.025, (x, pad[1], pad[2] + 0.01), bmp)
        b.mesh_object(f"PedalArm_{name}", bmp, m["dark"], pd)
    # Gear lever on the tunnel, with the range switch (front of the knob) and splitter button (side).
    lp = (0.3, CAB_FLOOR + 0.46, 3.22)
    knob = (0.32, 2.42, 3.17)
    lv = b.empty("GearLever", T(*lp), cb, size=0.05, rig="lever",
                 gate={"across": [0, 0, 1], "along": [1, 0, 0], "acrossDeg": 12, "alongDeg": 14},
                 note="swings across the gate about Z and along a slot about X (shifter.ts's gate)")
    bml = bm_cyl(lp, knob, 0.014, 8)
    bm_sphere(knob, 0.045, bml, 12, 8, scale=(1, 1.3, 1))
    b.mesh_object("GearLeverBody", bml, m["trim"], lv)
    b.mesh_object("RangeSwitch", bm_box(0.02, 0.025, 0.018, (knob[0], knob[1] - 0.01, knob[2] + 0.045)), m["collar"], lv,
                  rig="slide", axis=[0, 1, 0], stations={"low": -0.008, "high": 0.008})
    b.mesh_object("SplitterButton", bm_box(0.012, 0.02, 0.02, (knob[0] + 0.045, knob[1], knob[2])), m["collar"], lv,
                  rig="slide", axis=[1, 0, 0], stations={"lo": 0.0, "hi": -0.006})
    # Dash: flat gauges with needles, hand valve, lock switch, front drive switch.
    dash_z = CAB_FRONT - 0.5
    gauges = [("Speed", DRIVER_X + 0.15, 2.32, 0.075), ("Rpm", DRIVER_X - 0.15, 2.32, 0.075), ("AirFront", DRIVER_X + 0.33, 2.33, 0.045),
              ("AirRear", DRIVER_X + 0.33, 2.21, 0.045), ("Fuel", DRIVER_X - 0.33, 2.3, 0.04), ("Temp", DRIVER_X - 0.33, 2.2, 0.04)]
    for name, x, yy, r in gauges:
        g = b.empty(f"Gauge_{name}", T(x, yy, dash_z), cb, size=0.03)
        b.mesh_object(f"GaugeFace_{name}", bm_cyl((x, yy, dash_z + 0.005), (x, yy, dash_z - 0.003), r, 20), m["gauge"], g)
        b.mesh_object(f"Needle_{name}", bm_box(0.006, r * 0.85, 0.004, (x, yy + r * 0.42, dash_z - 0.006)), m["amber"], g,
                      rig="needle", axis=[0, 0, 1], sweepDeg=260)
    hv = b.empty("HandValve", T(DRIVER_X - 0.42, 2.12, dash_z + 0.02), cb, size=0.03, rig="hinge", axis=[1, 0, 0], limitsDeg=[0, 60],
                 note="the spring brakes' hand valve: back is parked")
    b.mesh_object("HandValveLever", bm_cyl((DRIVER_X - 0.42, 2.12, dash_z + 0.02), (DRIVER_X - 0.42, 2.2, dash_z - 0.05), 0.01, 6), m["collar"], hv)
    ls = b.empty("LockSwitch", T(DRIVER_X - 0.55, 2.25, dash_z), cb, size=0.03, rig="positions", axis=[0, 0, 1],
                 positionsDeg={"0": 0, "1": -40, "2": -80, "3": -120}, note="the differential locks' rotary switch")
    b.mesh_object("LockSwitchKnob", bm_cyl((DRIVER_X - 0.55, 2.25, dash_z), (DRIVER_X - 0.55, 2.25, dash_z - 0.03), 0.025, 10), m["trim"], ls)
    fd = b.empty("FrontDriveSwitch", T(DRIVER_X - 0.55, 2.13, dash_z), cb, size=0.03, rig="positions", axis=[1, 0, 0],
                 positionsDeg={"8x4": -15, "8x8": 15})
    b.mesh_object("FrontDriveSwitchToggle", bm_box(0.015, 0.035, 0.02, (DRIVER_X - 0.55, 2.13, dash_z - 0.015)), m["collar"], fd)
    return b


def steering():
    """Steering box on the left rail, pitman arm (a bell crank), drag link to axle 1, relay link and lever to axle 2's drag
    link, tie rods across both axles, the intermediate shaft from the column."""
    b = Builder("steering")
    m = b.m
    fr = node("Frame")
    box = (0.63, 1.0, 3.75)
    relay = (0.63, 1.0, 2.25)
    b.mesh_object("SteeringBox", bm_box(0.12, 0.2, 0.22, box), m["casing"], fr)
    b.mesh_object("SteeringPump", bm_cyl((0.35, 1.05, 3.0), (0.35, 1.05, 3.12), 0.06, 12), m["casing"], node("Engine"))
    pit = b.empty("PitmanArm", T(*box), fr, size=0.05, rig="crank", axis=[1, 0, 0], note="turned by the box; swings about X")
    low = (box[0] + 0.07, 0.72, box[2])
    high = (box[0] + 0.07, 1.28, box[2])
    b.mesh_object("PitmanArmBody", bm_cyl(low, high, 0.025, 8), m["steel"], pit)
    b.empty("PitmanLow", T(*low), pit, size=0.03)
    b.empty("PitmanHigh", T(*high), pit, size=0.03)
    rl = b.empty("RelayLever", T(*relay), fr, size=0.05, rig="crank", axis=[1, 0, 0])
    rlow = (relay[0] + 0.07, 0.72, relay[2])
    rhigh = (relay[0] + 0.07, 1.28, relay[2])
    b.mesh_object("RelayLeverBody", bm_cyl(rlow, rhigh, 0.025, 8), m["steel"], rl)
    b.mesh_object("RelayBracket", bm_box(0.08, 0.2, 0.12, relay), m["frame"], fr)
    b.empty("RelayLow", T(*rlow), rl, size=0.03)
    b.empty("RelayHigh", T(*rhigh), rl, size=0.03)

    link_between(b, "DragLink_1", "PitmanLow", "DragBall_1", fr, 0.022, m["steel"])
    link_between(b, "RelayLink", "PitmanHigh", "RelayHigh", fr, 0.022, m["steel"])
    link_between(b, "DragLink_2", "RelayLow", "DragBall_2", fr, 0.022, m["steel"])
    link_between(b, "TieRod_1", "TieArm_1L", "TieArm_1R", node("Axle_1"), 0.02, m["steel"])
    link_between(b, "TieRod_2", "TieArm_2L", "TieArm_2R", node("Axle_2"), 0.02, m["steel"])
    b.mesh_object("IntermediateShaft", bm_cyl((DRIVER_X, CAB_FLOOR + 0.05, 4.0), (box[0], box[1] + 0.1, box[2] + 0.05), 0.02, 8), m["dark"], fr,
                  note="from the column through the cab floor to the box")
    return b


def tanks():
    """Fuel tank (right), air tanks (between the rails), batteries and the silencer (left), the exhaust, the spare wheel
    raised behind the cab, steps, mudguards."""
    b = Builder("tanks")
    m = b.m
    fr = node("Frame")
    low = GEO["clearanceFrame"]
    # Fuel tank: 0.6 x 0.65 x 1.25 m (about 490 l gross for the 400 l), clear of axle 2's wheel.
    fz0, fz1 = -0.33, 0.7
    bm = bm_box(0.6, 0.65, fz1 - fz0, (-0.98, low + 0.325, (fz0 + fz1) / 2))
    for z in (fz0 + 0.25, fz1 - 0.25):
        bm_box(0.64, 0.68, 0.04, (-0.98, low + 0.33, z), bm)  # straps
    bm_cyl((-0.98, low + 0.65, 0.3), (-0.98, low + 0.72, 0.3), 0.05, 12, bm)  # filler
    b.mesh_object("FuelTank", bm, m["tank"], fr)
    b.mesh_object("FuelTankBrackets", bm_box(0.2, 0.3, 0.9, (-0.6, RAIL_BOTTOM - 0.1, 0.07)), m["frame"], fr)
    # Air tanks: two 60 l service tanks and two 20 l (parking, auxiliary), along the frame between the rails.
    bma = None
    for x, r, z0, z1 in ((0.22, 0.15, -0.45, -1.3), (-0.22, 0.15, -0.45, -1.3)):
        bma = bm_cyl((x, 0.85, z0), (x, 0.85, z1), r, 16, bma)
    for z in (-0.5, -0.78):  # the 20 l tanks across, outside the right rail, ahead of axle 3's wheel
        bma = bm_cyl((-0.55, 0.85, z), (-1.19, 0.85, z), 0.1, 16, bma)
    b.mesh_object("AirTanks", bma, m["tank"], fr, note="service front and rear (60 l), parking and auxiliary (20 l)")
    # Left side: batteries ahead of axle 3, the silencer behind axle 2.
    b.mesh_object("BatteryBox", bm_box(0.5, 0.4, 0.55, (0.95, 0.95, -0.72)), m["dark"], fr)
    b.mesh_object("Silencer", bm_box(0.52, 0.52, 0.9, (0.96, 0.93, 0.2)), m["steel"], fr)
    # Exhaust from the turbo: down behind the engine, back over the rail, down into the silencer; tailpipe out below.
    pts = [(0.56, CRANK_Y + 0.38, 2.25), (0.52, 1.33, 1.95), (0.5, 1.33, 0.75), (0.85, 1.2, 0.62), (0.9, 1.15, 0.6)]
    bme = None
    for a, c in zip(pts, pts[1:]):
        bme = bm_cyl(a, c, 0.05, 10, bme)
    bm_cyl((1.1, 0.75, -0.25), (1.25, 0.7, -0.3), 0.05, 10, bme)
    b.mesh_object("ExhaustPipe", bme, m["dark"], fr)
    # Spare wheel on a raised carrier behind the cab, clear of the engine below it.
    sp = (0, 2.45, 2.15)
    tyre = bm_revolve([(0.27, -0.16), (0.47, -0.19), (0.58, -0.15), (0.58, 0.15), (0.47, 0.19), (0.27, 0.16)], 32,
                      matrix=Matrix.Translation(T(*sp)) @ Matrix.Rotation(math.radians(90), 4, "Z"))
    b.mesh_object("SpareWheel", tyre, m["rubber"], fr)
    bmc = None
    for s in (1, -1):
        bmc = bm_box(0.06, sp[1] - RAIL_TOP, 0.06, (s * RAIL_X, (sp[1] + RAIL_TOP) / 2, sp[2] - 0.25), bmc)
        bm_box(0.06, sp[1] - RAIL_TOP, 0.06, (s * RAIL_X, (sp[1] + RAIL_TOP) / 2, sp[2] + 0.25), bmc)
    bm_box(1.0, 0.05, 0.56, (0, 1.85, sp[2]), bmc)
    b.mesh_object("SpareCarrier", bmc, m["frame"], fr)
    # Steps below the doors' back edges, between the wheels of axles 1 and 2.
    for s, side in ((1, "L"), (-1, "R")):
        bms = None
        for yy in (0.66, 0.98, 1.28):
            bms = bm_box(0.3, 0.03, 0.3, (s * 1.1, yy, 2.2), bms)
        bm_box(0.03, 0.72, 0.3, (s * 1.24, 0.98, 2.2), bms)
        bm_box(s * 0.01 + 0.62, 0.06, 0.08, (s * 0.85, 1.3, 2.2), bms)  # hanger to the rail
        b.mesh_object(f"Steps_{side}", bms, m["frame"], fr)
    # Mudguards: over axle 2's wheels and over the bogie's pair, on stays from the rails.
    for s, side in ((1, "L"), (-1, "R")):
        x = s * HALF_TRACK
        bmg = bm_box(0.72, 0.03, 1.4, (x + s * 0.03, 1.56, AXLE_Z[1]))
        bm_box(0.04, 0.3, 0.05, (s * 0.6, 1.4, AXLE_Z[1] - 0.5), bmg)
        bm_box(0.04, 0.3, 0.05, (s * 0.6, 1.4, AXLE_Z[1] + 0.5), bmg)
        b.mesh_object(f"Mudguard_2{side}", bmg, m["trim"], fr)
        for i in (2, 3):  # the bogie's on their axles, so they rise with them
            # Close over the tyre (5 cm) and little wider than it: with the axle rolled they pass under the ballast.
            bmr = bm_box(TYRE_W + 0.065, 0.025, 1.15, (x, WHEEL_Y + WHEEL_R + 0.05, AXLE_Z[i]))
            bm_box(0.04, WHEEL_R + 0.05, 0.05, (s * (HALF_TRACK - TYRE_W / 2 - 0.06), WHEEL_Y + (WHEEL_R + 0.05) / 2, AXLE_Z[i]), bmr)
            b.mesh_object(f"Mudguard_{i + 1}{side}", bmr, m["trim"], node(f"Axle_{i + 1}"))
    return b


def lamps():
    """Only the lamps needed to drive by night (2.8): headlamps (dipped, main), indicators, tail and brake, reversing, a
    beacon on the roof."""
    b = Builder("lamps")
    m = b.m
    cb, fr = node("Cab"), node("Frame")
    for s, side in ((1, "L"), (-1, "R")):
        b.mesh_object(f"Headlamp_{side}", bm_box(0.3, 0.16, 0.04, (s * 0.85, 1.72, CAB_FRONT + 0.01)), m["lamp"], cb, lamp="dipped, main")
        b.mesh_object(f"Indicator_F{side}", bm_box(0.1, 0.1, 0.04, (s * 1.12, 1.72, CAB_FRONT + 0.01)), m["amber"], cb, lamp="indicator")
        b.mesh_object(f"TailLamp_{side}", bm_box(0.2, 0.1, 0.04, (s * 1.0, 0.82, GEO["rearZ"] - 0.03)), m["tail"], fr, lamp="tail, brake")
        b.mesh_object(f"Indicator_R{side}", bm_box(0.1, 0.1, 0.04, (s * 1.18, 0.82, GEO["rearZ"] - 0.03)), m["amber"], fr, lamp="indicator")
        b.mesh_object(f"ReversingLamp_{side}", bm_box(0.1, 0.1, 0.04, (s * 0.8, 0.82, GEO["rearZ"] - 0.03)), m["lamp"], fr, lamp="reversing")
    b.mesh_object("RearLampBar", bm_box(2.45, 0.14, 0.05, (0, 0.82, GEO["rearZ"])), m["frame"], fr)
    b.mesh_object("Beacon", bm_cyl((0, CAB_ROOF, 3.0), (0, CAB_ROOF + 0.14, 3.0), 0.08, 14), m["amber"], cb, lamp="beacon")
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
    bm = bm_box(BALLAST["width"], full, BALLAST["length"], (0, sub_top + full / 2, z))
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
    for zz in (z - 1.0, z, z + 1.0):
        bm_box(BALLAST["width"] + 0.04, full + 0.02, 0.06, (0, sub_top + (full + 0.02) / 2, zz), bms)  # straps
    b.mesh_object("BallastSubframe", bms, m["frame"], bl)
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
    "cab": cab,
    "steering": steering,
    "tanks": tanks,
    "lamps": lamps,
    "ballast": ballast,
}


# ---- Rigs: pose the model (the phases that move it do the same in three.js) --------------------------------------------------

LINKS = ["DragLink_1", "RelayLink", "DragLink_2", "TieRod_1", "TieRod_2"] + [
    f"{kind}_{n}{s}" for kind in ("DamperBody", "DamperRod", "RollLink") for n in (1, 2) for s in "LR"] + [
    f"ReactionRod_{n}{s}" for n in (3, 4) for s in "LR"]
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
    # Steering: knuckles, the handwheel, the pitman arm and relay lever.
    ang = steer_angles(steer)
    for key, deg in ang.items():
        kn = node(f"Knuckle_{key}")
        kn.matrix_basis = REST[kn.name] @ Matrix.Rotation(math.radians(deg), 4, "Z")
    sw = node("SteeringWheel")
    sw.matrix_basis = REST[sw.name] @ Matrix.Rotation(math.radians(ang["1L"] * STEER["ratio"]), 4, "Z")
    for name in ("PitmanArm", "RelayLever"):
        o = node(name)
        o.matrix_basis = REST[name] @ Matrix.Rotation(math.radians(-0.8 * ang["1L"]), 4, "X")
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
        o.matrix_world = aim(node(a).matrix_world.translation, node(c).matrix_world.translation)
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
    front = [(a, b_) for a in (fb, 0.0, -fr_) for b_ in (fb, 0.0, -fr_)]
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


def is_sprung_fixed(o):
    if o.type != "MESH" or o.name in MOVING_NAMES or o.name.startswith(("Spring_", "Prop_")):
        return False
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
    return [o for o in bpy.data.objects if o.type == "MESH" and o.name not in MOVING_NAMES and root in set(ancestors(o))]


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

    def test(movers, label):
        for mv in movers:
            t, verts = world_bvh([mv])
            mbox = box(verts)
            worst = report["worst"].get(mv.name, (reach, "nothing within 25 cm"))
            for name, (tree, _) in trees.items():
                if not near(mbox, boxes[name]):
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

    for i in STEERED:
        n = i + 1
        movers = carried(n)
        for steer in (-1.0, 0.0, 1.0):
            for lr in front:
                pose(steer=steer, front={n: lr})
                test(movers, f"axle {n} steer {steer:+.0f} seats {lr[0]:+.2f}/{lr[1]:+.2f}")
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
                  "Trunnion", "Mirror_L", "Mirror_R"]
    groups = {"body": body_parts, "axle_1": ["AxleHousing_1"], "axle_2": ["AxleHousing_2"], "axle_3": ["AxleHousing_3"],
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
    tris = 0
    meshes = 0
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        meshes += 1
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
    return {"triangles": tris, "meshes": meshes, "ok": tris <= 300000 and meshes <= 400}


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
                "points move with the frame; 'axle_N' with axle N; 'beam_L/R' with the bogie's beams. build.check() keeps every "
                "point on its drawn part within 1 cm.",
        "points": outline_points(),
    }
    (PACK / "outline.json").write_text(json.dumps(data, indent=1) + "\n")
    return sum(len(v) for v in data["points"].values())


def render(path, camera_position, target, lens=50, size=(1400, 900)):
    """A workbench render from a Blender-frame camera position toward a target."""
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
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.film_transparent = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.color = (0.42, 0.45, 0.5)  # mid grey: black tyres and frame read against it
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
            "SplitterButton", "HandValve", "LockSwitch", "FrontDriveSwitch", "EngineBrakeStalk", "Beacon", "Headlamp",
            "Indicator_F", "SpareWheel", "SpareCarrier", "Mudguard_2", "Steps_", "CoolingPack", "Fan")
    show(over, False)
    for steer, side in ((1.0, "left"), (-1.0, "right")):
        pose(steer=steer)
        render(out / f"limit_steer_{side}.png", (0.01, -2.3, 8.5), (0, -2.3, 0.5), lens=35)
    show(over, True)
    half = (AXLE_Z[2] - AXLE_Z[3]) / 2
    stop = SUSP["rearEndStop"]
    twist = min(math.degrees(math.atan(SUSP["beamTwist"] / 2 / half)), math.degrees(math.atan(stop / half)))
    pose(front={1: (SUSP["frontBump"], -SUSP["frontRebound"]), 2: (-SUSP["frontRebound"], SUSP["frontBump"])},
         rear={"L": (0.0, twist), "R": (0.0, -twist)})
    render(out / "limit_articulation.png", (8.5, -9.5, 2.2), (0, -0.25, 0.8), lens=45)
    render(out / "limit_articulation_front.png", (0.01, -14.5, 1.7), (0, -0.25, 1.65), lens=45)
    render(out / "limit_articulation_side.png", (15, -0.25, 1.0), (0, -0.25, 1.0), lens=50)
    pose(steer=1.0, front={1: (SUSP["frontBump"], -SUSP["frontRebound"])})
    render(out / "limit_lock_and_twist.png", (3.2, -5.5, 0.7), (0.4, -3.1, 0.8), lens=35)
    pose()
    # Inside: the gearbox cut open (case hidden), the cab with its door open.
    show(("GearboxCase", "Rail_L", "CabShell", "CabInterior", "Seat_", "Door", "Mirror_", "CabGlass", "SpareWheel", "SpareCarrier",
          "Silencer", "ExhaustPipe", "BatteryBox", "Steps_", "Tyre_2L", "Rim_2L", "Hub_2L", "Drum_2L", "Mudguard_2L", "Turbo", "EngineBlock"), False)
    render(out / "gearbox_cutaway.png", (2.2, -1.1, 1.9), (0, -1.05, 1.1), lens=45)
    show(("GearboxCase", "Rail_L", "CabShell", "CabInterior", "Seat_", "Door", "Mirror_", "CabGlass", "SpareWheel", "SpareCarrier",
          "Silencer", "ExhaustPipe", "BatteryBox", "Steps_", "Tyre_2L", "Rim_2L", "Hub_2L", "Drum_2L", "Mudguard_2L", "Turbo", "EngineBlock"), True)
    door = node("Door_L")
    rest = door.matrix_basis.copy()
    door.matrix_basis = rest @ Matrix.Rotation(math.radians(65), 4, "Z")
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


def export(render_previews=True):
    """model.glb (Y up, extras and shape keys), outline.json, the previews."""
    pose()
    n = write_outline()
    show(("Ballast",), True)
    bpy.ops.export_scene.gltf(filepath=str(PACK / "model.glb"), export_format="GLB", export_yup=True, export_apply=False,
                              export_extras=True, export_morph=True, export_animations=False)
    show(("Ballast",), False)
    shots = previews() if render_previews else []
    return {"outline points": n, "glb bytes": (PACK / "model.glb").stat().st_size, "previews": shots}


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
