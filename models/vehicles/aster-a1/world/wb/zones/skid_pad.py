"""Zone 2, the skid pad and slalom (world step 4e; docs/TEST_DRIVE.md section 3.2): steering geometry,
body roll, load transfer and understeer.

The pad is layout's `skid_pad` (an asphalt disc of 45 m radius at 6 m, drawn by roads.pad). On it: the
painted 80 m circle, cones marking its inside, a timing line across it. Round it: a gravel run-off ring,
levelled just below the asphalt. The slalom is the `slalom` road (pad_W to yard_SE): cones on its centre
line every 18 m along its straightest stretch, with a timing gate before the first cone and after the last.

`plan()` and the checks are pure numpy (check.py imports this module); the meshes are in skid_pad_build.py.
"""

import importlib
import math

import numpy as np

from .. import geom, layout, terrain
from . import challenge_kit as ck

importlib.reload(ck)

NAME = "skid_pad"
ZONE = 2
PAD = next(p for p in layout.PADS if p["name"] == "skid_pad")
C = np.array(PAD["centre"], float)
R = PAD["circle"]
Z = PAD["z"]
PAD_LIFT = 0.002  # roads.disc puts the pad's surface this far above its height

CIRCLE_R = 40.0  # the painted 80 m circle (the middle of its line)
CIRCLE_LINE = 0.15
CIRCLE_CONES = 16
CIRCLE_CONE_R = 37.5  # cones just inside the line: the inside wheels run along them
TIMING_ANGLE = 0.0  # the circle's timing line, across it at its east point

RUNOFF = (45.0, 57.0)  # gravel ring, inner and outer radius
RUNOFF_DROP = 0.06  # its ground sits this far below the pad's surface

SLALOM_ROAD = "slalom"
SLALOM_SPACING = 18.0
SLALOM_CONES = 10
GATE_GAP = 15.0  # timing gates this far before the first cone and after the last
SLALOM_ENDS = 20.0  # keep this far from either end of the road (the pad's edge, the yard's gate)

CONE = {"height": 0.70, "base": 0.38, "radius_bottom": 0.17, "radius_top": 0.03, "mass": 3.0}


def slalom_plan(road):
    """Cones' distances along the slalom road: the run of SLALOM_CONES at 18 m whose stretch (with its gates)
    bends least. Returns (cone s, (gate s near the pad, gate s near the yard))."""
    span = SLALOM_SPACING * (SLALOM_CONES - 1)
    rad = geom.curvature_radius(road.xy)
    curv = np.where(np.isfinite(rad), 1.0 / np.maximum(rad, 1e-6), 0.0)
    best = None
    for s0 in np.arange(SLALOM_ENDS + GATE_GAP, road.length - SLALOM_ENDS - GATE_GAP - span, 1.0):
        sel = (road.s >= s0 - GATE_GAP) & (road.s <= s0 + span + GATE_GAP)
        worst = curv[sel].max()
        if best is None or worst < best[0] - 1e-9:
            best = (worst, s0)
    s0 = best[1]
    cones = s0 + SLALOM_SPACING * np.arange(SLALOM_CONES)
    return cones, (s0 - GATE_GAP, s0 + span + GATE_GAP)


def on_road(road, s, offset=0.0):
    """World point (x, y, z of the surface) at distance s along a road and a lateral offset (+ left)."""
    x = np.interp(s, road.s, road.xy[:, 0])
    y = np.interp(s, road.s, road.xy[:, 1])
    t = road.tangents()
    tx, ty = np.interp(s, road.s, t[:, 0]), np.interp(s, road.s, t[:, 1])
    n = math.hypot(tx, ty)
    left = np.array([-ty, tx]) / n
    z = np.interp(s, road.s, road.z) - road.kind["camber"] * min(abs(offset), road.kind["width"] / 2)
    return np.array([x + left[0] * offset, y + left[1] * offset, z]), left


def circle_cones():
    a = np.linspace(0, 2 * math.pi, CIRCLE_CONES, endpoint=False) + math.pi / CIRCLE_CONES
    return C + CIRCLE_CONE_R * np.column_stack([np.cos(a), np.sin(a)])


def runoff_z():
    return Z + PAD_LIFT - RUNOFF_DROP


# ---------------------------------------------------------------- the ground

def _road_cells(ground, win):
    off = ground.road_dist[win] - ground.road_edge[win]
    return (ground.road_index[win] >= 0) & (off < 1.0)


def shape_ground(ctx):
    """Levels the run-off ring just under the pad's asphalt, then banks the land back to it."""
    g = ctx.ground.grid
    reach = RUNOFF[1] + 25.0
    r0, c0 = (int(v) for v in g.index(C[0] - reach, C[1] - reach))
    r1, c1 = (int(v) + 1 for v in g.index(C[0] + reach, C[1] + reach))
    win = (slice(r0, r1), slice(c0, c1))
    r = np.hypot(g.x[win] - C[0], g.y[win] - C[1])
    h = g.height[win]
    target = runoff_z() - 0.03  # the gravel's drawn surface sits 3 cm above this
    d = r - RUNOFF[1]
    bank = target + np.clip(h - target, -np.maximum(d, 0) / terrain.SLOPE, np.maximum(d, 0) / terrain.SLOPE)
    new = np.where(r < R, h, np.where(d <= 0, target, bank))
    g.height[win] = np.where(_road_cells(ctx.ground, win), h, new)


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

ENTRY = "straight_link_E"  # the way in from the long straight, arriving at the pad's south point
BOARD_BACK = 22.0  # the board this far before that road's end


def challenge(ctx):
    """Hold the circle at 40 km/h: timed by laps of the existing line across the circle (start and finish),
    live on the pad. The pad's own name board faces the slalom; this one stands on the way in."""
    d = np.array([math.cos(TIMING_ANGLE), math.sin(TIMING_ANGLE)])
    z = Z + PAD_LIFT
    a, b = C + d * (CIRCLE_R - 4.0), C + d * (CIRCLE_R + 4.0)
    gates = [ck.line_gate((*a, z), (*b, z), "start_finish", name="skid_pad_line", surface="asphalt")]
    entry = ctx.by_name[ENTRY]
    return ck.plan(ZONE, NAME, "Skid pad", "hold_circle", {"speed_kmh": 40, "circle_radius_m": CIRCLE_R},
                   None, gates, ck.board(ctx, ENTRY, entry.length - BOARD_BACK), ck.circle(C, R))


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    check(PAD["surface"] == "asphalt" and R == 45.0 and Z == 6.0, "skid pad: asphalt, 45 m radius, at 6 m")
    check(2 * CIRCLE_R == 80.0 and R - CIRCLE_R >= 4.0,
          f"skid pad: painted 80 m circle, {R - CIRCLE_R:.0f} m of asphalt outside it")
    cc = circle_cones()
    rr = np.hypot(*(cc - C).T)
    check((rr < CIRCLE_R - 1.5).all() and (rr > CIRCLE_R - 4).all(), "skid pad: cones just inside the circle line")
    road = ctx.by_name[SLALOM_ROAD]
    cones, gates = slalom_plan(road)
    gaps = np.diff(cones)
    check(len(cones) >= 8 and np.abs(gaps - 18.0).max() < 1e-6,
          f"slalom: {len(cones)} cones at 18 m along the road")
    pts = np.array([on_road(road, s)[0][:2] for s in cones])
    chord = np.hypot(*np.diff(pts, axis=0).T)
    check(np.abs(chord - 18.0).max() < 0.1, f"slalom: cones 18 m apart in a straight line too ({chord.min():.2f}-{chord.max():.2f} m)")
    rad = geom.curvature_radius(road.xy)
    sel = (road.s >= gates[0]) & (road.s <= gates[1])
    # The road is not straight anywhere; the gentlest stretch is picked, and its bends are wide for a slalom.
    check(np.min(rad[sel]) > 60.0, f"slalom: its stretch bends no tighter than 60 m ({np.min(rad[sel]):.0f} m)")
    check(gates[0] >= SLALOM_ENDS and gates[1] <= road.length - SLALOM_ENDS and
          gates[0] < cones[0] - 10 and gates[1] > cones[-1] + 10, "slalom: timing gates before and after the cones")
    # Ground: the pad's own ground untouched, the run-off level and below the asphalt.
    g = ctx.ground.grid
    rng = np.random.default_rng(3)
    a = rng.uniform(0, 2 * math.pi, 600)
    rad_in = np.sqrt(rng.uniform(0, (R - 1.0) ** 2, 600))
    gz = g.sample(g.height, C[0] + rad_in * np.cos(a), C[1] + rad_in * np.sin(a))
    err = np.abs(gz - (Z - terrain.UNDER)).max()
    check(err < 0.03, f"skid pad: ground right under the pad ({err:.3f} m off)")
    rad_r = rng.uniform(RUNOFF[0] + 1.0, RUNOFF[1] - 1.0, 600)
    px, py = C[0] + rad_r * np.cos(a), C[1] + rad_r * np.sin(a)
    off = g.sample(ctx.ground.road_dist - ctx.ground.road_edge, px, py)
    idx = g.sample((ctx.ground.road_index >= 0).astype(float), px, py)
    free = (idx < 0.01) | (off > 3.0)
    gz = g.sample(g.height, px, py)[free]
    check(free.sum() > 300 and np.ptp(gz) < 0.03 and gz.max() < Z,
          f"skid pad: run-off ring level, just below the asphalt ({np.ptp(gz):.3f} m of variation)")


# ---------------------------------------------------------------- building it

def build(ctx):
    import importlib
    from . import skid_pad_build
    importlib.reload(skid_pad_build)
    return skid_pad_build.build(ctx) + ck.build(ctx, challenge(ctx))
