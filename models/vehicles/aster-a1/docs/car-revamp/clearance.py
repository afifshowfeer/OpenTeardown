"""The hand checks of CAR_REVAMP.md section 11, measured rather than looked at: the tyres at full lock and full bump, and
the wipers through a full sweep. Run in a background Blender (it opens its own empty scene):

    node --experimental-strip-types docs/car-revamp/poses.ts model.glb > poses.json
    blender -b --factory-startup -P docs/car-revamp/clearance.py -- model.glb poses.json

Tyres: each one is moved as the app moves it (poses.ts: the steering's knuckle angle about the kingpin, then the
suspension's carried move) to every travel from full rebound to full bump and, at the front, every lock from full left to
full right; the gap from its tread and walls to everything that stays put is measured (anything the rig moves with or
out of the way of the wheel is left out); what shows (cladding, liners, body skin, cabin) must not be touched, what is
hidden inside the body is listed. Wipers: the motor, linkage and spindles must touch nothing; each arm is turned about its
spindle, leant on its hinge and its blade rocked on its saddle as WiperRig.tsx does (the `wiperLift` tables), through the
linkage's whole sweep; the gap from the rubber's edge to the windscreen's outer face is measured straight along the
spindle at 21 points, and the arm and blade are tested against the glass, the bonnet and the body. Prints a table and a
verdict per check; exits 1 if anything touches.
"""
import json
import math
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

src, poses_path = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.context.view_layer.update()
data = json.load(open(poses_path))
# glTF axes (x left, y up, z forward) to Blender's (x left, y back, z up)
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
CI = C.inverted()
objects = bpy.data.objects
failed = []


def world_verts(obj, only=None):
    """The mesh's vertices in world space; with `only`, just those of faces in that material."""
    me = obj.data
    if only is None:
        return [obj.matrix_world @ v.co for v in me.vertices]
    slots = {i for i, m in enumerate(me.materials) if m and m.name == only}
    keep = {i for p in me.polygons if p.material_index in slots for i in p.vertices}
    return [obj.matrix_world @ me.vertices[i].co for i in keep]


def tree(objs, matrix=Matrix()):
    """One BVH over several meshes' triangles, and which object each triangle came from."""
    verts, polygons, owner = [], [], []
    for obj in objs:
        base = len(verts)
        verts += [matrix @ obj.matrix_world @ v.co for v in obj.data.vertices]
        obj.data.calc_loop_triangles()  # not the polygons: a big concave face fanned out would reach across empty space
        for t in obj.data.loop_triangles:
            polygons.append([base + i for i in t.vertices])
            owner.append(obj.name)
    return BVHTree.FromPolygons(verts, polygons), owner


def under(names):
    """Every mesh at or below the named nodes."""
    out = set()
    for name in names:
        o = objects.get(name)
        if o:
            out |= {o, *o.children_recursive}
    return {o for o in out if o.type == "MESH"}


# --- tyres ---------------------------------------------------------------------------------------------------------
moving = under(data["moving"])
for name in ("Steer_TieRods", "Steer_Rack", "Trans_DriveShafts"):  # these swing or slide with the wheels
    moving |= under([name])
TYRE = {"FL": "FL_Tyre", "FR": "FR_Tyre", "RL": "RL_Tyre", "RR": "RR_Tyre"}
# What section 11 asks about, and anything else a tyre would show going through: the panels and cladding, the liners and the
# body round the wheel, and the cabin's trim and seats. The rest (structure inside the body, the engine bay's parts) is
# listed, not failed: the tyre reaching it is hidden, and moving it is not this revamp's to do (CAR_REVAMP.md 13).
SHOWS = ("Panel_", "Hood", "Body_ArchLiners", "Body_Sides", "Body_FrontWheelhouses", "Body_RearWheelhouses", "Int_",
         "Fuel_FillerNeck")
print("\nTYRES: least gap from each tyre to the cladding, liners, body skin and cabin, mm "
      "(rows: travel, mm; columns: steering wheel, turns)")
for cid, tyre_name in TYRE.items():
    tyre = objects[tyre_name]
    rest = world_verts(tyre)
    centre = sum(rest, Vector()) / len(rest)

    def close(o, reach=0.6):
        corners = [o.matrix_world @ Vector(c) for c in o.bound_box]
        return all(min(c[i] for c in corners) - reach < centre[i] < max(c[i] for c in corners) + reach for i in range(3))

    near = [o for o in bpy.data.objects if o.type == "MESH" and o not in moving and o != tyre and close(o)]
    shown, owner = tree([o for o in near if o.name.startswith(SHOWS)])
    hidden, hidden_owner = tree([o for o in near if not o.name.startswith(SHOWS)])
    rows, inside = {}, {}
    worst = (1e9, None, None)
    for p in (q for q in data["poses"] if q["id"] == cid):
        k = Matrix()
        if p["kingpinPoint"]:
            kp = Vector(p["kingpinPoint"])
            k = Matrix.Translation(kp) @ Matrix.Rotation(p["knuckle"], 4, Vector(p["kingpinAxis"])) @ Matrix.Translation(-kp)
        x, y, z, w = p["carried"]["rotation"]
        carried = (Matrix.Translation(Vector(p["carried"]["to"])) @ Quaternion((w, x, y, z)).to_matrix().to_4x4()
                   @ Matrix.Translation(-Vector(p["carried"]["from"])))
        move = C @ carried @ k @ CI
        at = (round(p["travel"] * 1000), round(p["wheelAngle"] / math.tau, 2))
        gap, what = 1e9, None
        for v in rest:
            hit = shown.find_nearest(move @ v, 0.15)
            if hit[0] is not None and hit[3] < gap:
                gap, what = hit[3], owner[hit[2]]
        moved, _ = tree([tyre], move)
        touching = moved.overlap(shown)
        if touching:
            gap, what = -1.0, owner[touching[0][1]]
        for _, j in moved.overlap(hidden):
            inside.setdefault(hidden_owner[j], set()).add(at)
        rows.setdefault(at[0], {})[at[1]] = (gap, what)
        if gap < worst[0]:
            worst = (gap, what, at)
    turns = sorted({t for r in rows.values() for t in r})
    print(f"  {cid} ({tyre_name})" + "".join(f"{t:>9}" for t in turns))
    for travel in sorted(rows):
        print(f"  {travel:>+5}   " + "".join(
            f"{'TOUCH' if rows[travel][t][0] < 0 else ('>150' if rows[travel][t][0] > 1e8 else round(rows[travel][t][0] * 1000)):>9}"
            for t in turns))
    gap, what, at = worst
    print(f"  least: {'touching' if gap < 0 else f'{gap * 1000:.0f} mm'} from {what} at travel {at[0]} mm, wheel {at[1]} turns")
    for name, where in sorted(inside.items()):
        print(f"  hidden: reaches {name} at {len(where)} of {len(rows) * len(turns)} poses, e.g. travel {min(where)[0]} mm, "
              f"wheel {min(where)[1]} turns")
    if gap < 0:
        failed.append(f"{tyre_name} touches {what} at {at}")


# --- wipers --------------------------------------------------------------------------------------------------------
link = json.loads(objects["Wiper_Assembly"]["wiperLinkage"])


def rocker(phi, previous):
    """The driver's spindle angle for a crank angle (build.py wiper_rocker, sim/wipers.ts rocker)."""
    mx, my = link["motor"]
    px, py = link["driver"]
    cx, cy = mx + link["crank"] * math.cos(phi), my + link["crank"] * math.sin(phi)
    dx, dy = cx - px, cy - py
    d = math.hypot(dx, dy)
    x = (link["lever"] ** 2 - link["rod"] ** 2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, link["lever"] ** 2 - x * x))
    ex, ey = dx / d, dy / d
    options = [math.atan2(ey * x + ex * h, ex * x - ey * h), math.atan2(ey * x - ex * h, ex * x + ey * h)]
    return min(options, key=lambda a: abs(math.remainder(a - previous, math.tau)))


theta, sweeps = link["thetaPark"], []
for i in range(721):
    theta = rocker(link["phiPark"] + math.tau * i / 720, theta)
    sweeps.append(theta - link["thetaPark"])
top = max(sweeps)
n = (C @ Vector((*link["n"], 0))).xyz.normalized()
glass_objs = [o for o in (objects.get("Panel_Windscreen_Glass"), objects.get("Panel_Windscreen_Frit")) if o and o.type == "MESH"]
glass, _ = tree(glass_objs)
around_objs = [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith(("Panel_", "Hood", "Body_")))
               and o not in glass_objs and not o.name.startswith("Panel_Door")]
around, around_owner = tree(around_objs)
print(f"\nWIPERS: the linkage sweeps {math.degrees(min(sweeps)):.1f} to {math.degrees(top):.1f} degrees from parked")
# The motor, gearbox, linkage and spindles, still, against everything but each other.
wiper_parts = under(["Wiper_Assembly"])
others, others_owner = tree([o for o in bpy.data.objects if o.type == "MESH" and o not in wiper_parts])
for part in sorted((o for o in wiper_parts if not o.name.startswith(("Wiper_Arm", "Wiper_Blade"))), key=lambda o: o.name):
    hits = {others_owner[j] for _, j in tree([part])[0].overlap(others)}
    if part.name.startswith(("Wiper_Spindle", "Wiper_Frame")):
        hits.discard("Panel_Windscreen_Cowl")  # the spindles and their bushes stand up through it
    shows = sorted(h for h in hits if h.startswith(SHOWS))
    if shows:
        print(f"  {part.name} goes into {shows}")
        failed.append(f"{part.name} goes into {shows}")
    if hits - set(shows):
        print(f"  hidden: {part.name} reaches {sorted(hits - set(shows))}")
print("  the rubber's edge to the glass's outer face, mm: least / most along the blade (21 points), and how much is off it")


def table(obj, key):
    """A part's lift table (build.py wiper_lift) as a function of the sweep, and its hinge and axis in Blender's axes."""
    lift = json.loads(obj["wiperLift"])
    values = lift[key]

    def at(angle):
        x = max(0.0, angle / lift["step"])
        i = min(int(x), len(values) - 2)
        return values[i] + (values[i + 1] - values[i]) * min(1.0, x - i)

    return at, (C @ Vector((*lift["hinge"], 0))).xyz, (C @ Vector((*lift["axis"], 0))).xyz.normalized()


for side in "RL":
    arm, blade = objects[f"Wiper_Arm{side}"], objects[f"Wiper_Blade{side}"]
    pivot, tip = arm.matrix_world.translation.copy(), blade.matrix_world.translation.copy()
    lean, hinge, axis = table(arm, "lean")
    rock, _, _ = table(blade, "rock")
    # the rubber's edge: its lowest line, from end to end
    rubber = world_verts(blade, "Rubber")
    along = (max(rubber, key=lambda v: (v - tip).dot(rubber[0] - tip)) - tip).normalized()
    ends = [min((v for v in rubber if (v - tip).dot(along) * sign > 0), key=lambda v: v.dot(n)) for sign in (-1, 1)]
    edge = [ends[0].lerp(ends[1], i / 20) for i in range(21)]
    worst = []
    for k in range(25):
        angle = top * k / 24
        swing = Matrix.Translation(pivot) @ Matrix.Rotation(angle, 4, n)
        arm_move = swing @ Matrix.Translation(hinge) @ Matrix.Rotation(lean(angle), 4, axis) @ Matrix.Translation(-hinge - pivot)
        blade_move = arm_move @ Matrix.Translation(tip) @ Matrix.Rotation(rock(angle), 4, axis) @ Matrix.Translation(-tip)
        gaps, off, below = [], 0, set()
        for v in edge:
            p = blade_move @ v
            hit = glass.ray_cast(p + n * 0.05, -n, 0.2)
            if hit[0] is None:
                off += 1
                under_it = around.ray_cast(p + n * 0.05, -n, 0.3)
                below.add(around_owner[under_it[2]] if under_it[0] is not None else "nothing")
            else:
                gaps.append(hit[3] - 0.05)  # positive: the rubber stands off the glass
        moved_arm, _ = tree([arm], arm_move)
        moved_blade, _ = tree([blade], blade_move)
        touching = sorted({around_owner[j] for m in (moved_arm, moved_blade) for _, j in m.overlap(around)})
        into_glass = bool(moved_arm.overlap(glass) or moved_blade.overlap(glass))
        if k % 4 == 0 or touching or into_glass or (off and k > 0):
            print(f"  {side} at {math.degrees(angle):5.1f} deg: "
                  + (f"{min(gaps) * 1000:5.1f} / {max(gaps) * 1000:5.1f}" if gaps else "   -- /   --")
                  + (f", {off} of 21 points off the glass, over {sorted(below)}" if off else "")
                  + (", the arm or blade goes INTO the glass" if into_glass else "")
                  + (f", touches {touching}" if touching else ""))
        if gaps:
            worst.append((min(gaps), max(gaps), angle))
        if into_glass or touching or (gaps and min(gaps) < 0):
            failed.append(f"Wiper {side} at {math.degrees(angle):.1f} degrees: {'into the glass' if into_glass else touching or 'rubber in the glass'}")
        if off and k > 0 and below - {"nothing", "Panel_Windscreen_Cowl"}:  # off the park they sweep the glass, never the paint
            failed.append(f"Wiper {side} at {math.degrees(angle):.1f} degrees: over {sorted(below)}")
    print(f"  {side}: least gap {min(w[0] for w in worst) * 1000:.1f} mm, most {max(w[1] for w in worst) * 1000:.1f} mm")

print("\nCLEARANCE " + ("FAILED: " + "; ".join(failed) if failed else "all clear"), flush=True)
sys.exit(1 if failed else 0)
