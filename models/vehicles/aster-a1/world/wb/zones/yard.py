"""Zone 1, the workshop yard (world step 4a; docs/TEST_DRIVE.md section 3.2): where every drive starts.

The yard is layout's `workshop_yard` pad (60 x 40 m of concrete at 10 m), drawn by roads.pad. On top of it
this module lays sawn concrete slabs, paints the start bay and the full-lock turning circle, and builds the
workshop, the fence with its gates, the fingerposts and the tyre stacks.

The 15 % hill-start ramp (20 m at 15 %, a level landing, 20 m back down) is 53 m long and does not fit in a
60 x 40 m yard that has a road gate in nearly every side, so it stands on a concrete apron added to the
yard's east side (x 30..100 m, y -80..-62 m), at the yard's own level. The car drives up it heading east,
turns on the apron's far end and comes back along its north side.

Everything here is data first (`plan()`, pure numpy), so check.py can test the design figures without
Blender; build() turns the plan into meshes and physics features.
"""

import importlib
import json
import math
import os
import struct

import numpy as np

from .. import layout, terrain
from . import challenge_kit as ck

importlib.reload(ck)

NAME = "yard"
ZONE = 1
PAD = next(p for p in layout.PADS if p["name"] == "workshop_yard")
CX, CY = PAD["centre"]
W, D = PAD["rect"]
X0, X1, Y0, Y1 = CX - W / 2, CX + W / 2, CY - D / 2, CY + D / 2
PAD_LIFT = 0.004  # roads.LIFT: the pad's surface sits this far above its height
SLAB = 0.005  # the drawn slabs sit this far above the pad's surface (drawing only; the physics uses the pad)
PAINT = 0.004  # paint above the slabs
FALL = 0.005  # the pad falls 0.5 % each way from its middle line (roads.pad)

APRON = (30.0, 100.0, -80.0, -62.0)  # x0, x1, y0, y1: the ramp's apron, east of the yard
START = (0.0, -60.0)  # where the car is placed (reference.place_car), facing north
START_CLEAR = 6.0  # nothing solid within this of the start
TURN_CENTRE = (16.0, -50.0)
TURN_FALLBACK = 10.2  # metres, if model.glb cannot be read

# The ramp: tangent points (s, height) of its long section, rounded over VC metres at each change of grade.
RAMP_ORIGIN = (34.0, -74.0)  # where it leaves the apron, heading east
RAMP_YAW = 0.0
RAMP_GRADE = 0.15
RAMP_TANGENTS = [(0.0, 0.0), (1.0, 0.0), (23.0, 3.3), (30.0, 3.3), (52.0, 0.0), (53.0, 0.0)]
RAMP_VC = 2.0  # vertical curves: 2 m, so the 15 % stretch is 20 m and the car's belly clears the crest
RAMP_WIDTH = 4.4  # overall; kerbs 0.2 m each side, 4.0 m to drive on
RAMP_KERB = (0.2, 0.15)  # width, height

WORKSHOP = {"x": (-29.0, -13.0), "y": (-50.0, -41.0), "eaves": 4.6, "ridge": 6.0,
            "door": (-24.0, -19.5, 4.0)}  # roller door: x from, x to, height (south wall)

# Road gates: openings in the fence (from, to) along each side, round the roads that leave the yard.
GATE_N = ((-5.0, -40.0), (5.0, -40.0))
FENCE = [
    [(5.0, -40.0), (X1, -40.0), (X1, -51.0)],  # north (east half), east to the forest trail's gate
    [(X1, -59.0), (X1, -62.0), (APRON[1], -62.0), (APRON[1], -80.0), (23.0, -80.0)],  # round the apron
    [(13.0, -80.0), (-10.0, -80.0)],  # south, between the slalom and town gates
    [(-20.0, -80.0), (X0, -80.0), (X0, -67.0)],  # south-west corner to the west gate
    [(X0, -57.0), (X0, -40.0), (-5.0, -40.0)],  # west and north (west half)
]
FENCE_HEIGHT = 1.2
TYRE_STACKS = [(-12.0, -41.9), (-12.0, -43.2), (-11.9, -47.8), (-28.6, -78.6), (-27.3, -78.7), (-28.6, -77.3),
               (28.6, -41.4), (27.3, -41.5), (33.6, -78.5), (98.8, -63.2), (98.8, -78.8), (97.5, -78.8)]
TYRE = {"r_out": 0.31, "r_in": 0.19, "width": 0.2, "per_stack": 5}
SIGNPOSTS = [(-7.6, -42.6), (-7.0, -77.6)]

ZONE_NAMES = {2: "SKID PAD", 3: "POTHOLE LANE", 4: "ROCK GARDEN", 5: "HILL CLIMB", 6: "SWITCHBACKS",
              7: "RIDGE DESCENT", 8: "FOREST TRAIL", 9: "TOWN", 10: "LONG STRAIGHT"}

MODEL = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))),
                     "model.glb")


# ---------------------------------------------------------------- the design, as numbers

def surface_z(x, y):
    """Height of the yard's concrete (and its apron) at world points: roads.pad's plane, falling 0.5 % each way."""
    return PAD["z"] + PAD_LIFT - FALL * np.abs(np.asarray(y, float) - CY) + 0 * np.asarray(x, float)


def turning_circle():
    """The full-lock turning circle (diameter, metres) as packages' turningCircle() gives it: the rack at
    maxTurns, each knuckle solved so its tie rod keeps its length (src/sim/steering.ts), then
    2 x wheelbase / sin(outer wheel angle). Read from the Steering_Assembly extras in model.glb."""
    try:
        with open(MODEL, "rb") as f:
            head = f.read(20)
            n = struct.unpack("<I", head[12:16])[0]
            gltf = json.loads(f.read(n))
        e = next(nd["extras"] for nd in gltf["nodes"] if nd.get("name") == "Steering_Assembly")
    except (OSError, StopIteration, KeyError, ValueError):
        return TURN_FALLBACK, "fallback"

    def rotate(v, a, t):
        v, a = np.asarray(v, float), np.asarray(a, float)
        return v * math.cos(t) + np.cross(a, v) * math.sin(t) + a * a.dot(v) * (1 - math.cos(t))

    def solve(side, shift):
        kp, ax, arm = (np.asarray(e[k + side], float) for k in ("kingpinPoint", "kingpinAxis", "armEnd"))
        joint = np.asarray(e["rackJoint" + side], float) + [shift, 0, 0]
        length = e["tieRodLength" + side]
        err = lambda t: float(np.sum((kp + rotate(arm - kp, ax, t) - joint) ** 2) - length ** 2)
        t = 0.0
        for _ in range(30):
            slope = (err(t + 1e-5) - err(t - 1e-5)) / 2e-5
            if abs(slope) < 1e-12:
                break
            step = max(-0.2, min(0.2, err(t) / slope))
            t -= step
            if abs(step) < 1e-10:
                break
        return t

    shift = -e["pinionRadius"] * e["maxTurns"] * 2 * math.pi
    outer = min(abs(solve("L", shift)), abs(solve("R", shift)))
    return 2 * e["wheelbase"] / math.sin(outer), "model.glb"


def ramp_profile(step=0.25):
    """The ramp's centreline: distance along it and height above its base, with parabolic vertical curves."""
    s_t = np.array([p[0] for p in RAMP_TANGENTS])
    z_t = np.array([p[1] for p in RAMP_TANGENTS])
    s = np.arange(0.0, s_t[-1] + 1e-9, step)
    z = np.interp(s, s_t, z_t)
    g = np.diff(z_t) / np.diff(s_t)
    L = RAMP_VC
    for i in range(1, len(s_t) - 1):
        dg = g[i] - g[i - 1]
        t = s - s_t[i]
        inside = np.abs(t) < L / 2
        z += np.where(inside, dg * ((t + L / 2) ** 2 / (2 * L) - np.maximum(t, 0)), 0.0)
    return s, z


def ramp_base():
    return float(surface_z(*RAMP_ORIGIN)) + SLAB


def ramp_world(s, offset=0.0):
    """World XY of points along the ramp at a lateral offset (+ to the left of travel)."""
    d = np.array([math.cos(RAMP_YAW), math.sin(RAMP_YAW)])
    n = np.array([-d[1], d[0]])
    return np.asarray(RAMP_ORIGIN) + np.outer(s, d) + n * offset


def zone_bearings(roads, at):
    """Bearing (radians from east, counter-clockwise) from `at` to each zone: its pad's centre if it has
    one, else the middle of its roads' points."""
    out = {}
    for zone in ZONE_NAMES:
        pads = [p["centre"] for p in layout.PADS if p["zone"] == zone]
        if pads:
            c = np.array(pads[0], float)
        elif zone == 9 and layout.FLATS:
            c = np.array(next(f["centre"] for f in layout.FLATS if f["name"] == "town"), float)
        else:
            pts = [r.xy for r in roads if r.zone == zone]
            if not pts:
                continue
            c = np.vstack(pts).mean(axis=0)
        v = c - np.asarray(at, float)
        out[zone] = (math.atan2(v[1], v[0]), float(np.hypot(*v)))
    return out


def solids():
    """Every solid thing in the yard as (name, centre xy, radius of a circle round it), for the clearance checks."""
    out = []
    wx, wy = WORKSHOP["x"], WORKSHOP["y"]
    out.append(("workshop", ((wx[0] + wx[1]) / 2, (wy[0] + wy[1]) / 2), math.hypot(wx[1] - wx[0], wy[1] - wy[0]) / 2))
    for p in TYRE_STACKS:
        out.append(("tyres", p, TYRE["r_out"]))
    for p in SIGNPOSTS:
        out.append(("signpost", p, 1.7))
    s, _ = ramp_profile(1.0)
    for q in ramp_world(s):
        out.append(("ramp", tuple(q), RAMP_WIDTH / 2))
    return out


# ---------------------------------------------------------------- the ground

def shape_ground(ctx):
    """Levels the apron to the yard's height (0.25 m under its concrete) and banks the land back up to it."""
    g = ctx.ground.grid
    ax0, ax1, ay0, ay1 = APRON
    pad = 22
    r0, c0 = (int(v) for v in g.index(ax0 - pad, ay0 - pad))
    r1, c1 = (int(v) + 1 for v in g.index(ax1 + pad, ay1 + pad))
    win = (slice(r0, r1), slice(c0, c1))
    x, y = g.x[win], g.y[win]
    qx = np.abs(x - (ax0 + ax1) / 2) - (ax1 - ax0) / 2
    qy = np.abs(y - (ay0 + ay1) / 2) - (ay1 - ay0) / 2
    d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0)
    target = surface_z(x, np.minimum(y, ay1)) - terrain.UNDER
    h = g.height[win]
    reach = np.maximum(d, 0) * terrain.SLOPE ** -1
    new = np.where(d <= 0, target, target + np.clip(h - target, -reach, reach))
    # Roads keep their own ground.
    off = ctx.ground.road_dist[win] - ctx.ground.road_edge[win]
    road = (ctx.ground.road_index[win] >= 0) & (off < 1.0)
    g.height[win] = np.where(road, h, new)


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

CHALLENGE_LINES = (0.5, 26.5)  # start at the ramp's foot, finish on its landing (metres along it)
STOP_LINE_S = 11.0  # the line painted part-way up (yard_build.ramp), where the car stops and starts again
CHALLENGE_BOARD = ((25.0, -78.6), (-1.0, 0.0))  # right of the way to the ramp, facing the cars coming to it


def challenge(ctx):
    """A hill start on the 15 % ramp without rolling back more than 20 cm: from a line at its foot, stop at the
    stop line, start again, to a line on the landing."""
    s, zr = ramp_profile(0.25)
    base = ramp_base()
    half = RAMP_WIDTH / 2
    inner = half - RAMP_KERB[0]

    def across(at, role, paint=True):
        z = base + float(np.interp(at, s, zr))
        a, b = ramp_world([at], half)[0], ramp_world([at], -half)[0]
        return ck.line_gate((*a, z), (*b, z), role, inner - 0.05 if paint else None, name=f"ramp_{role}")

    gates = [across(CHALLENGE_LINES[0], "start"), across(CHALLENGE_LINES[1], "finish")]
    stop = across(STOP_LINE_S, "stop", paint=False)
    (bx, by), n = CHALLENGE_BOARD
    turn = ck.BOARD_TURN
    # Turned toward the ramp's approach (clockwise, seen from above).
    normal = (n[0] * math.cos(turn) + n[1] * math.sin(turn), -n[0] * math.sin(turn) + n[1] * math.cos(turn))
    return ck.plan(ZONE, NAME, "Hill start", "hill_start",
                   {"max_rollback_m": 0.2, "ramp": "hill_start_ramp", "grade": RAMP_GRADE,
                    "stop_line": {"s": STOP_LINE_S, "a": ck._r3(stop["a"]), "b": ck._r3(stop["b"])}},
                   None, gates, ck.board_at(ctx, (bx, by), normal))


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    ax0, ax1, ay0, ay1 = APRON
    check(PAD["surface"] == "concrete" and tuple(PAD["rect"]) == (60.0, 40.0) and PAD["z"] == 10.0,
          "yard: 60 x 40 m of concrete at 10 m")
    s, z = ramp_profile(0.25)
    g = np.diff(z) / np.diff(s)
    at15 = np.abs(np.abs(g) - RAMP_GRADE) < 0.001
    runs = np.diff(np.flatnonzero(np.diff(np.concatenate([[0], at15.astype(int), [0]]))))[::2] * 0.25
    check(len(runs) == 2 and runs.min() >= 19.99, f"yard: hill-start ramp is 15 % for 20 m, up and down ({runs} m)")
    check(abs(g.max() - RAMP_GRADE) < 0.001 and abs(g.min() + RAMP_GRADE) < 0.001, "yard: ramp never steeper than 15 %")
    top = (np.abs(g) < 1e-6) & (z[1:] > 1.0)
    landing = top.sum() * 0.25
    check(landing >= 5.0 and np.ptp(z[1:][top]) < 1e-9, f"yard: ramp has a level landing at the top ({landing:.1f} m)")
    check(abs(z[0]) < 1e-9 and abs(z[-1]) < 1e-9, "yard: ramp starts and ends on the apron (a way back down)")
    # Belly clearance over the sharpest crest: the chord of the 2.55 m wheelbase over a vertical curve.
    sag = 2.55 ** 2 / (8 * RAMP_VC / RAMP_GRADE)
    check(sag < 0.15 * 0.6, f"yard: the car's belly clears the ramp's crest ({100 * sag:.1f} cm of 15)")
    end = ramp_world([0.0, RAMP_TANGENTS[-1][0]])
    inside = (end[:, 0] >= ax0 + 2).all() and (end[:, 0] <= ax1 - 11).all()
    check(inside and ay0 + 2 < RAMP_ORIGIN[1] - RAMP_WIDTH / 2 and RAMP_ORIGIN[1] + RAMP_WIDTH / 2 < ay1 - 9,
          "yard: ramp on its apron, with room to turn at its end and a lane back beside it")
    d, how = turning_circle()
    check(9.0 < d < 11.5, f"yard: turning circle from turningCircle() at full lock ({d:.2f} m, {how})")
    tc = np.array(TURN_CENTRE)
    margin = min(tc[0] - d / 2 - X0, X1 - tc[0] - d / 2, tc[1] - d / 2 - Y0, Y1 - tc[1] - d / 2)
    check(margin >= 1.5, f"yard: turning circle inside the yard ({margin:.1f} m to spare)")
    for name, c, r in solids():
        if np.hypot(*(np.asarray(c) - tc)) < d / 2 + r + 1.0:
            check(False, f"yard: turning circle clear of {name}")
            break
    else:
        check(True, "yard: turning circle clear of everything solid")
    near = [n for n, c, r in solids() if np.hypot(c[0] - START[0], c[1] - START[1]) - r < START_CLEAR]
    near += ["turning circle"] if np.hypot(*(tc - START)) - d / 2 < START_CLEAR else []
    check(not near, f"yard: start position clear for {START_CLEAR} m" + (f" ({near})" if near else ""))
    b = zone_bearings(ctx.roads, SIGNPOSTS[0])
    check(set(b) == set(ZONE_NAMES), f"yard: a fingerpost arm for every other zone ({sorted(b)})")
    # Ground: 0.25 m under the apron's concrete, and the yard's own ground untouched.
    gx, gy = np.meshgrid(np.linspace(ax0 + 1, ax1 - 1, 30), np.linspace(ay0 + 1, ay1 - 1, 8))
    gz = ctx.ground.grid.sample(ctx.ground.grid.height, gx, gy)
    err = np.abs(gz - (surface_z(gx, gy) - terrain.UNDER)).max()
    check(err < 0.03, f"yard: ground right under the apron ({err:.3f} m off)")
    gx, gy = np.meshgrid(np.linspace(X0 + 1, X1 - 1, 30), np.linspace(Y0 + 1, Y1 - 1, 20))
    gz = ctx.ground.grid.sample(ctx.ground.grid.height, gx, gy)
    err = np.abs(gz - (PAD["z"] - terrain.UNDER)).max()
    check(err < 0.12, f"yard: ground right under the yard ({err:.2f} m off)")


# ---------------------------------------------------------------- building it

def build(ctx):
    from . import yard_build
    import importlib
    importlib.reload(yard_build)
    return yard_build.build(ctx) + ck.build(ctx, challenge(ctx))
