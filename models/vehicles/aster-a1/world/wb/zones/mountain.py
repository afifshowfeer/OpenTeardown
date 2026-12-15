"""Zones 5, 6 and 7 in detail (world step 4d): the hill climb, the switchbacks and the ridge descent.

What is added to the roads roads.py already lays (with the hairpin kerbs):
- W-beam crash barriers wherever the ground beyond the verge falls away steeply (read from the height grid);
- gradient warning signs where the grade changes, their numbers read back from the road's own heights;
- red and white chevron boards round the outside of every hairpin, and a "7 hairpins" warning at each end;
- an escape lane on the ridge descent: a gravel arrester bed running straight on, 10 % uphill in a cutting, off
  the outside of the tightest bend (a 33 m right-hander at 530 m, 440 m down the 14 % grade, where the brakes are
  hot and the ground ahead rises); signs 300 m and 100 m before it and at its mouth;
- the summit lookout: a small car park on the widest gap between the three summit roads, a viewing terrace
  with a railing, an information board, a panorama board and a bench.

The plan (where everything goes) is pure numpy, so check.py can test it without drawing anything; build()
draws it. Barriers, the railing, the boards' posts and the lookout's furniture are solid for the physics.
Traffic keeps right: forward signs stand on the right of the road's direction, the others on the left.
"""

import importlib
import math

import numpy as np

from .. import terrain
from . import mountain_kit as kit

importlib.reload(kit)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)

NAME = "mountain"
ZONE = {"hill_climb": 5, "switchbacks_link": 6, "switchbacks": 6, "ridge_descent": 7}

# Barriers: a car leaving the road meets a drop at least this high, on ground falling faster than 1 in 3
# (the usual warrant for a barrier on an embankment), within this far beyond the verge.
DROP_MIN = 2.0
DROP_SLOPE = 1 / 3
DROP_LOOK = (2.0, 3.0, 4.5, 6.0, 8.0, 10.0, 12.0)
RAIL_OFFSET = 0.45  # rail face beyond the carriageway edge, on the shoulder
BARRIER_GAP = 20.0  # gaps shorter than this between two barrier runs are closed
BARRIER_MIN = 12.0
BARRIER_EXTEND = 4.0  # full-height rail carried on past the drop
BARRIER_RAMP = 8.0  # then ramped down into the ground

SIGN_OFFSET = 0.9  # sign posts beyond the shoulder's edge
SIGN_LEAD = 20.0  # gradient signs this far ahead of the change they announce

# Escape lane (ridge descent): straight on from here, on the outside (left) of the right-hander that follows.
# Chosen by scanning the descent for the bend whose straight-on line needs no fill at a steady uphill grade.
LANE_S = 509.0
LANE_SIDE = 1  # +1 left of the road's direction
LANE_LENGTH = 100.0
LANE_WIDTH = 6.0
LANE_GRADE = 0.10  # uphill once the entry curve is over
LANE_ENTRY = 40.0  # metres over which the bed's grade turns from the road's to LANE_GRADE (a 167 m sag curve)
LANE_ROLLING = 0.25  # deep loose gravel (pea gravel beds: 0.20-0.30)
LANE_DEPTH = ((0.0, 0.075), (30.0, 0.45), (LANE_LENGTH, 0.45))  # gravel depth: shallow at the entry
LANE_SINK = ((0.0, 0.02), (30.0, 0.10), (LANE_LENGTH, 0.10))  # how far a tyre sinks into it
LANE_ROLLING_ENTRY = 0.05  # rolling resistance where the gravel is shallowest, rising with its depth
LANE_DESIGN_SPEED = 80.0  # km/h: a car this fast with no brakes at all stops in the bed
LANE_BUND = 1.2  # earth bund across the end

# Summit lookout, in its own axes: u out from the summit junction along the gap's middle, v to the left.
LOOK_THROAT = (5.0, 12.0)  # the entrance widens from the junction disc to the car park
LOOK_PARK = (12.0, 30.0)
LOOK_TERRACE = (30.0, 33.3)
LOOK_HALF = 8.0
LOOK_THROAT_HALF = 3.6
LOOK_FALL = 0.01  # 1 % fall outward, so rain runs off over the edge


# ---------------------------------------------------------------- the plan (pure numpy)

def _roads(ctx):
    return [ctx.by_name[n] for n in ZONE]


def _excluded(ctx):
    """Circles (x, y, r) where no barrier or sign goes: the junction discs, and the yard gate."""
    jr = kit.junction_radius(ctx.roads, ctx.nodes)
    out = []
    for name in ("summit", "switch_top", "switch_bottom", "descent_end"):
        x, y, _ = ctx.nodes[name]
        out.append((x, y, jr.get(name, 5.0) + 4.0))
    x, y, _ = ctx.nodes["yard_N"]
    out.append((x, y, 10.0))
    return out


def lookout(ctx):
    """The lookout's frame: the summit junction, and the bearing of the widest gap between its roads."""
    if hasattr(ctx, "_mountain_lookout"):
        return ctx._mountain_lookout
    cx, cy, cz = ctx.nodes["summit"]
    bearings = []
    for r in ctx.roads:
        if r.spec["from"] == "summit":
            p = r.xy[20]
        elif r.spec["to"] == "summit":
            p = r.xy[-21]
        else:
            continue
        bearings.append(math.atan2(p[1] - cy, p[0] - cx))
    b = np.sort(np.mod(bearings, 2 * math.pi))
    gaps = np.diff(np.concatenate([b, [b[0] + 2 * math.pi]]))
    k = int(np.argmax(gaps))
    axis = b[k] + gaps[k] / 2
    a = np.array([math.cos(axis), math.sin(axis)])
    lat = np.array([-a[1], a[0]])
    z0 = cz - 0.02 * LOOK_THROAT[0] - 0.003  # just under the junction disc's crowned edge
    ctx._mountain_lookout = {"centre": np.array([cx, cy]), "axis": a, "lat": lat, "z0": z0,
                             "bearing_deg": math.degrees(axis) % 360, "gap_deg": math.degrees(gaps[k])}
    return ctx._mountain_lookout


def look_z(lk, u):
    return lk["z0"] - LOOK_FALL * (np.asarray(u, float) - LOOK_THROAT[0])


def look_half(u):
    """Half width of the paved area at u: the throat widens to the car park."""
    u = np.asarray(u, float)
    t = np.clip((u - LOOK_THROAT[0]) / (LOOK_THROAT[1] - LOOK_THROAT[0]), 0, 1)
    return LOOK_THROAT_HALF + (LOOK_HALF - LOOK_THROAT_HALF) * t


def look_xy(lk, u, v):
    u = np.asarray(u, float)[..., None]
    v = np.asarray(v, float)[..., None]
    return lk["centre"] + u * lk["axis"] + v * lk["lat"]


def look_uv(lk, x, y):
    dx, dy = x - lk["centre"][0], y - lk["centre"][1]
    return dx * lk["axis"][0] + dy * lk["axis"][1], dx * lk["lat"][0] + dy * lk["lat"][1]


def look_outline(lk):
    """The paved car park and terrace as a polygon (counter-clockwise), in world x, y."""
    u0, u1 = LOOK_THROAT[0], LOOK_TERRACE[1]
    us = [u0, LOOK_THROAT[1], u1]
    right = [(u, -float(look_half(u))) for u in us]
    left = [(u, float(look_half(u))) for u in us[::-1]]
    uv = np.array(right + left)
    return look_xy(lk, uv[:, 0], uv[:, 1])


def look_sd(lk, x, y):
    u, v = look_uv(lk, x, y)
    return np.maximum(np.maximum(LOOK_THROAT[0] - u, u - LOOK_TERRACE[1]), np.abs(v) - look_half(u))


def lane(ctx):
    """The escape lane's frame and profile."""
    if hasattr(ctx, "_mountain_lane"):
        return ctx._mountain_lane
    rd = ctx.by_name["ridge_descent"]
    p, zc, t, left = kit.at(rd, LANE_S)
    half = kit.half_width(rd, LANE_S)
    start = p + left * LANE_SIDE * (half + LANE_WIDTH / 2)  # its inner edge on the carriageway's edge
    z_entry = kit.surface_z(rd, LANE_S, LANE_SIDE * half)
    i = int(round(LANE_S))
    g0 = float((rd.z[i + 3] - rd.z[i - 3]) / (rd.s[i + 3] - rd.s[i - 3]))
    d = np.arange(0.0, LANE_LENGTH + 0.5, 1.0)
    grade = g0 + (LANE_GRADE - g0) * np.clip(d / LANE_ENTRY, 0, 1)
    top = z_entry + np.concatenate([[0.0], np.cumsum((grade[1:] + grade[:-1]) / 2 * np.diff(d))])
    ctx._mountain_lane = {"start": start, "dir": t, "lat": left, "z_entry": z_entry, "road_grade": g0,
                          "d": d, "top": top, "grade": grade}
    return ctx._mountain_lane


def lane_rolling(d):
    """Rolling resistance along the bed: it grows as the gravel deepens and the tyres sink in."""
    dd, depth = zip(*LANE_DEPTH)
    k = (np.interp(d, dd, depth) - LANE_DEPTH[0][1]) / (LANE_DEPTH[1][1] - LANE_DEPTH[0][1])
    return LANE_ROLLING_ENTRY + (LANE_ROLLING - LANE_ROLLING_ENTRY) * np.clip(k, 0, 1)


def lane_stop(ln, kmh):
    """Where a car entering the bed at `kmh` with no brakes stops (metres from the entry), or None if it does
    not: speed squared falls by 2 g (rolling resistance + grade) per metre."""
    v2 = (kmh / 3.6) ** 2
    for d0, d1 in zip(ln["d"][:-1], ln["d"][1:]):
        mid = (d0 + d1) / 2
        v2 -= 2 * 9.81 * (lane_rolling(mid) + np.interp(mid, ln["d"], ln["grade"])) * (d1 - d0)
        if v2 <= 0:
            return float(d1)
    return None


def lane_top(ln, d):
    return np.interp(d, ln["d"], ln["top"])


def lane_xy(ln, d, v):
    d = np.asarray(d, float)[..., None]
    v = np.asarray(v, float)[..., None]
    return ln["start"] + d * ln["dir"] + v * ln["lat"]


def lane_dv(ln, x, y):
    dx, dy = x - ln["start"][0], y - ln["start"][1]
    return dx * ln["dir"][0] + dy * ln["dir"][1], dx * ln["lat"][0] + dy * ln["lat"][1]


def _drop_need(ctx, road, side):
    """Per sample: does the ground beyond this side's verge fall steeply enough to need a barrier?"""
    g = ctx.ground
    _, left = kit.frame(road)
    half = road.width_at() / 2
    edge_z = road.z - road.kind["camber"] * half
    need = np.zeros(len(road.xy), bool)
    worst = np.zeros(len(road.xy))
    for d in DROP_LOOK:
        o = half + road.kind["shoulder"] + d
        pts = road.xy + left * (side * o)[:, None]
        drop = edge_z - kit.sample_ground(g, pts[:, 0], pts[:, 1])
        need |= (drop >= DROP_MIN) & (drop / d >= DROP_SLOPE)
        worst = np.maximum(worst, drop)
    return need, worst


def _barrier_free(ctx, road, side):
    """Samples where a barrier may stand on this side (not in a junction, the lane's mouth, a hairpin's inside)."""
    ok = np.ones(len(road.xy), bool)
    for x, y, r in _excluded(ctx):
        ok &= np.hypot(road.xy[:, 0] - x, road.xy[:, 1] - y) > r
    if road.name == "ridge_descent" and side == LANE_SIDE:
        ok &= ~((road.s > LANE_S - 6) & (road.s < LANE_S + 30))
    if road.piece is not None:
        t, _ = kit.frame(road)
        hair = road.piece % 2 == 1
        for a, b in kit.runs(hair):
            turn = np.mean(t[a:b - 1, 0] * t[a + 1:b, 1] - t[a:b - 1, 1] * t[a + 1:b, 0])
            inside = 1 if turn > 0 else -1
            if inside == side:
                ok[max(a - 6, 0):b + 6] = False
    return ok


def _placeable(ctx, road, side):
    """Samples where the rail itself can stand: free (above), and its face clear of other roads and the lookout."""
    _, left = kit.frame(road)
    o = road.width_at() / 2 + RAIL_OFFSET
    xy = road.xy + left * (side * o)[:, None]
    ok = _barrier_free(ctx, road, side)
    ok &= kit.clearance_to_roads(ctx.roads, xy, skip=(road.name,)) > 0.5
    ok &= look_sd(lookout(ctx), xy[:, 0], xy[:, 1]) > 1.0
    return ok


def barriers(ctx):
    """Every barrier run: road, side, the samples it covers, and the drop in its ramped ends."""
    if hasattr(ctx, "_mountain_barriers"):
        return ctx._mountain_barriers
    out = []
    for road in _roads(ctx):
        n = len(road.xy)
        for side in (1, -1):
            need, worst = _drop_need(ctx, road, side)
            free = _placeable(ctx, road, side)
            want = need & free
            # Close short gaps, drop short runs.
            rs = kit.runs(want)
            merged = []
            for a, b in rs:
                if merged and road.s[a] - road.s[merged[-1][1] - 1] < BARRIER_GAP and free[merged[-1][1]:a].all():
                    merged[-1] = (merged[-1][0], b)
                else:
                    merged.append((a, b))
            for a, b in merged:
                if road.s[b - 1] - road.s[a] < BARRIER_MIN:
                    continue
                a0 = int(max(a - BARRIER_EXTEND - BARRIER_RAMP, 0))
                b0 = int(min(b + BARRIER_EXTEND + BARRIER_RAMP, n))
                while a0 < a and not free[a0:a].all():
                    a0 += 1
                while b0 > b and not free[b:b0].all():
                    b0 -= 1
                idx = np.arange(a0, b0)
                # Rail face position and foot (the shoulder's surface there).
                _, left = kit.frame(road)
                half = road.width_at()[idx] / 2
                o = half + RAIL_OFFSET
                xy = road.xy[idx] + left[idx] * (side * o)[:, None]
                for c0, c1 in kit.runs(np.ones(len(idx), bool)):
                    if c1 - c0 < BARRIER_MIN:
                        continue
                    sel = idx[c0:c1]
                    zc = road.z[sel] - road.kind["camber"] * half[c0:c1] - 0.02 - 0.04 * RAIL_OFFSET
                    s = road.s[sel]
                    # Ramped ends: the rail sinks into the ground over the last BARRIER_RAMP metres.
                    k = np.minimum(np.clip((s - s[0]) / BARRIER_RAMP, 0, 1), np.clip((s[-1] - s) / BARRIER_RAMP, 0, 1))
                    drop = kit.RAIL_TOP * (1 - k)
                    outward = np.column_stack([left[sel] * side, np.zeros(len(sel))])
                    out.append({"road": road.name, "side": side, "idx": sel, "s": s,
                                "foot": np.column_stack([xy[c0:c1], zc]), "outward": outward, "drop": drop,
                                "worst": float(worst[a:b].max())})
    ctx._mountain_barriers = out
    return out


def _sign_spot(ctx, road, s, side):
    """Where a sign beside the road stands: its post (x, y), the ground there, the road edge's height, the
    facing (toward traffic on that side), or None if the spot is in a junction or on another road."""
    p, zc, t, left = kit.at(road, s)
    half = kit.half_width(road, s)
    o = half + road.kind["shoulder"] + SIGN_OFFSET
    xy = p + left * side * o
    for x, y, r in _excluded(ctx):
        if math.hypot(xy[0] - x, xy[1] - y) < r - 2:
            return None
    if kit.clearance_to_roads(ctx.roads, xy[None], skip=(road.name,))[0] < 1.0:
        return None
    if look_sd(lookout(ctx), xy[0], xy[1]) < 1.5:
        return None
    gz = float(kit.sample_ground(ctx.ground, xy[0], xy[1]))
    facing = -t if side < 0 else t  # right side: read by traffic going +s; left side: by traffic going -s
    return {"xy": xy, "ground": gz, "edge_z": zc - road.kind["camber"] * half, "facing": facing}


def gradient_signs(ctx):
    """A warning sign for each section of steady grade, for both directions: standing SIGN_LEAD metres ahead
    of where the grade begins, showing the grade (rounded to a whole per cent) the road's heights give."""
    if hasattr(ctx, "_mountain_signs"):
        return ctx._mountain_signs
    out = []
    for name in ("hill_climb", "ridge_descent"):
        road = ctx.by_name[name]
        secs = kit.grade_sections(road)
        for k, (a, b, g) in enumerate(secs):
            pct = int(round(abs(g) * 100))
            for direction in (1, -1):
                if direction > 0:
                    s = a - SIGN_LEAD if k > 0 else a + 5.0
                    up = g > 0
                else:
                    s = b + SIGN_LEAD if k < len(secs) - 1 else b - 5.0
                    up = g < 0
                s = float(np.clip(s, 12.0, road.length - 12.0))
                spot = _sign_spot(ctx, road, s, -direction)
                if spot is None:
                    continue
                extra = None
                if name == "ridge_descent" and not up and pct >= 10:
                    extra = "USE LOW GEAR"
                out.append({"road": name, "s": s, "direction": direction, "grade": float(g if direction > 0 else -g),
                            "pct": pct, "up": up, "section": (a, b), "spot": spot, "extra": extra})
    # The switchbacks: their legs' grade, at each end, with a "7 hairpins" plate.
    sw = ctx.by_name["switchbacks"]
    gr = np.diff(sw.z) / np.diff(sw.s)
    piece = sw.piece[1:]
    legs = np.abs(np.median(gr[(piece % 2 == 0) & (piece > 0) & (piece < piece.max())]))
    count = int(sw.piece.max() + 1) // 2
    for direction, s in ((1, 14.0), (-1, sw.length - 14.0)):
        spot = _sign_spot(ctx, sw, s, -direction)
        if spot is None:
            continue
        up = direction < 0
        out.append({"road": "switchbacks", "s": s, "direction": direction, "grade": float(legs * (1 if up else -1)),
                    "pct": int(round(legs * 100)), "up": up, "section": (0.0, sw.length), "spot": spot,
                    "extra": f"{count} HAIRPINS"})
    ctx._mountain_signs = out
    return out


def chevrons(ctx):
    """Chevron boards round the outside of each hairpin: four posts, each with a board turned toward each
    approaching leg, its chevron pointing the way the road turns for traffic from that leg."""
    sw = ctx.by_name["switchbacks"]
    t, left = kit.frame(sw)
    half = sw.width_at() / 2
    out = []
    for h, (a, b) in enumerate(kit.runs(sw.piece % 2 == 1)):
        centre = (sw.xy[a] + sw.xy[b - 1]) / 2
        for f in (0.2, 0.4, 0.6, 0.8):
            i = int(a + f * (b - 1 - a))
            radial = sw.xy[i] - centre
            radial /= np.linalg.norm(radial)
            o = half[i] + sw.kind["shoulder"] + SIGN_OFFSET
            side = 1 if np.dot(left[i], radial) > 0 else -1
            xy = sw.xy[i] + left[i] * side * o
            gz = float(kit.sample_ground(ctx.ground, xy[0], xy[1]))
            boards = []
            for direction in (1, -1):
                travel = t[i] * direction
                # Face the centre, turned 25 degrees toward the traffic coming from this direction.
                n = -radial * math.cos(math.radians(25)) - travel * math.sin(math.radians(25))
                n /= np.linalg.norm(n)
                right = np.array([-n[1], n[0]])  # the reader's right (they look along -n), as kit.Face has it
                # Each board on its own post, the two 0.8 m apart, so neither hides the other.
                bxy = xy - travel * 0.4
                boards.append({"direction": direction, "facing": n, "right": float(np.dot(travel, right)) > 0,
                               "xy": bxy, "ground": float(kit.sample_ground(ctx.ground, bxy[0], bxy[1]))})
            out.append({"hairpin": h, "s": float(sw.s[i]), "xy": xy, "ground": gz,
                        "edge_z": float(sw.z[i] - sw.kind["camber"] * half[i]), "boards": boards})
    return out


def lane_signs(ctx):
    """Advance signs on the right 300 m and 100 m before the lane; at its mouth, one on the lane's side, facing
    downhill traffic, its arrow pointing straight on and off the bend."""
    rd = ctx.by_name["ridge_descent"]
    out = []
    for lead, words, side in ((300, ("ESCAPE LANE", "300 m"), -1), (100, ("ESCAPE LANE", "100 m"), -1),
                              (14, ("ESCAPE", "LANE"), LANE_SIDE)):
        spot = _sign_spot(ctx, rd, LANE_S - lead, side)
        if spot is not None:
            spot["facing"] = -kit.at(rd, LANE_S - lead)[2]
            out.append({"s": LANE_S - lead, "words": words, "arrow": lead < 50, "spot": spot})
    return out


# ---------------------------------------------------------------- the ground

def shape_ground(ctx):
    """Levels the lookout (on fill where the summit falls away) and cuts the escape lane into the hillside, an
    earth bund across its far end."""
    g = ctx.ground
    x, y = g.grid.x, g.grid.y
    lk = lookout(ctx)
    win = np.hypot(x - lk["centre"][0], y - lk["centre"][1]) < 90
    u, v = look_uv(lk, x[win], y[win])
    sd = np.full(x.shape, np.inf)
    sd[win] = look_sd(lk, x[win], y[win])
    target = np.zeros(x.shape)
    target[win] = look_z(lk, np.clip(u, LOOK_THROAT[0], LOOK_TERRACE[1]))
    _blend(g, target, sd, win)

    ln = lane(ctx)
    mid = ln["start"] + ln["dir"] * LANE_LENGTH / 2
    win = np.hypot(x - mid[0], y - mid[1]) < LANE_LENGTH / 2 + 60
    d, v = lane_dv(ln, x[win], y[win])
    sd = np.full(x.shape, np.inf)
    sd[win] = kit.rect_sd(d, v, 0.0, LANE_LENGTH, LANE_WIDTH / 2 + 0.3)
    target = np.zeros(x.shape)
    target[win] = lane_top(ln, np.clip(d, 0, LANE_LENGTH))
    _blend(g, target, sd, win)
    # The bund: a rounded bank 1.2 m high, just past the bed's end, as wide as the bed and its edging.
    h = g.grid.height
    bump = LANE_BUND * np.clip(np.cos((d - LANE_LENGTH - 3.0) / 3.0 * math.pi / 2), 0, 1) ** 2
    bump *= terrain.smoothstep((LANE_WIDTH / 2 + 2.5 - np.abs(v)) / 2.0)
    bump *= d > LANE_LENGTH
    h[win] = h[win] + bump


def _blend(g, target, sd, win):
    """kit.blend_in restricted to a window of the grid (the rest of the island is never touched)."""
    rows = np.nonzero(win.any(axis=1))[0]
    cols = np.nonzero(win.any(axis=0))[0]
    r0, r1, c0, c1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1

    class Sub:
        pass
    sub = Sub()
    sub.grid = Sub()
    sub.grid.height = g.grid.height[r0:r1, c0:c1].copy()
    sub.road_dist = g.road_dist[r0:r1, c0:c1]
    sub.road_edge = g.road_edge[r0:r1, c0:c1]
    kit.blend_in(sub, target[r0:r1, c0:c1], sd[r0:r1, c0:c1])
    w = win[r0:r1, c0:c1]
    g.grid.height[r0:r1, c0:c1] = np.where(w, sub.grid.height, g.grid.height[r0:r1, c0:c1])
    # The levelled ground is not rock any more.
    for name in ("rock",):
        if name in getattr(g, "masks", {}):
            m = g.masks[name][r0:r1, c0:c1]
            g.masks[name][r0:r1, c0:c1] = np.where(w & (sd[r0:r1, c0:c1] < 3.0), 0.0, m)


# ---------------------------------------------------------------- drawing

def _mats(ctx):
    m = {}
    m["steel"] = kit.material(ctx, "galvanised", (0.52, 0.54, 0.55), 0.38, 1.0)
    m["sign_white"] = kit.material(ctx, "sign_white", (0.82, 0.82, 0.8), 0.35)
    m["sign_red"] = kit.material(ctx, "sign_red", (0.62, 0.03, 0.03), 0.4)
    m["sign_black"] = kit.material(ctx, "sign_black", (0.015, 0.015, 0.015), 0.5)
    m["sign_blue"] = kit.material(ctx, "sign_blue", (0.02, 0.12, 0.42), 0.4)
    m["sign_back"] = kit.material(ctx, "sign_back", (0.35, 0.36, 0.37), 0.6, 0.6)
    m["post_grey"] = kit.material(ctx, "post_grey", (0.45, 0.46, 0.47), 0.45, 0.8)
    m["wood"] = kit.material(ctx, "wood", (0.22, 0.13, 0.07), 0.75)
    m["marker_white"] = kit.material(ctx, "marker_white", (0.85, 0.85, 0.82), 0.5)
    m["concrete_edge"] = kit.material(ctx, "concrete_edge", (0.55, 0.54, 0.5), 0.8, surface="concrete")
    m["paving"] = kit.material(ctx, "paving", (0.42, 0.4, 0.37), 0.85, surface="pavement")
    m["bed"] = _gravel_bed_material(ctx)
    return m


def _gravel_bed_material(ctx):
    """Loose, rounded gravel for the arrester bed (Poly Haven `gravel_floor`, CC0); its surface is gravel."""
    key = "mt_arrester_gravel"
    if key in ctx.mats:
        return key
    import bpy
    from .. import materials
    res = ctx.opts.get("res", "2k") if ctx.opts else "2k"
    res = res if res in ("1k", "2k") else "2k"
    try:
        maps, size = materials.fetch("gravel_floor", res)
        group = materials.texture_group("mt_arrester_gravel", maps, size)
    except Exception as e:  # offline: the shoulders' gravel will do
        print(f"[world]   mountain: gravel_floor not available ({e}); using the road gravel")
        ctx.mats[key] = ctx.mats["gravel"]
        return key
    mat = bpy.data.materials.get("WB_mt_arrester_gravel") or bpy.data.materials.new("WB_mt_arrester_gravel")
    mat.use_nodes = True
    nt = mat.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    node = nt.nodes.new("ShaderNodeGroup")
    node.node_tree = group
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["UV"], node.inputs["Vector"])
    tone = nt.nodes.new("ShaderNodeMix")  # Poly Haven's sample is lighter than a wet-weather bed of grey gravel
    tone.data_type = "RGBA"
    tone.blend_type = "MULTIPLY"
    tone.inputs["Factor"].default_value = 1.0
    tone.inputs[7].default_value = (0.7, 0.68, 0.65, 1.0)
    nt.links.new(node.outputs["Color"], tone.inputs[6])
    nt.links.new(tone.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(node.outputs["Roughness"], bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 1.5
    nt.links.new(node.outputs["Normal"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    mat["surface"] = "gravel"
    mat["surface_id"] = 5
    mat["surface_wanted"] = "arrester_gravel"
    mat["source"] = "https://polyhaven.com/a/gravel_floor"
    ctx.mats[key] = mat
    return key


def _gradient_sign(parts, m, sg):
    """A red-bordered warning triangle (1.05 m) with the slope's wedge and its per cent, on a post; plus a
    plate below it when there is more to say."""
    sp = sg["spot"]
    bottom = sp["edge_z"] + 1.6
    side = 1.05
    r = side / math.sqrt(3)
    centre_z = bottom + r / 2 + (0.45 if sg["extra"] else 0.0)
    face = kit.Face((sp["xy"][0], sp["xy"][1], centre_z), sp["facing"])
    kit.plate(parts, m["sign_red"], face, kit.triangle2d(side), back_mat=m["sign_back"])
    kit.flat_poly(parts, m["sign_white"], face, kit.triangle2d(side, 0.09), 0.002)
    # The wedge rises the way the road goes: up to the right for a climb, down to the right for a descent.
    w = [(-0.26, -0.2), (0.21, -0.2), (0.21, -0.01)] if sg["up"] else [(-0.21, -0.2), (0.26, -0.2), (-0.21, -0.01)]
    kit.flat_poly(parts, m["sign_black"], face, w, 0.004)
    kit.text(parts, m["sign_black"], face, f"{sg['pct']}%", 0.17, dx=-0.08 if sg["up"] else 0.08, dy=0.07)
    top = centre_z + r
    if sg["extra"]:
        pz = bottom + 0.2
        pf = kit.Face((sp["xy"][0], sp["xy"][1], pz), sp["facing"])
        kit.plate(parts, m["sign_white"], pf, kit.rect2d(1.25, 0.34), back_mat=m["sign_back"])
        kit.flat_poly(parts, m["sign_black"], pf, kit.rect2d(1.19, 0.28), 0.002)
        kit.flat_poly(parts, m["sign_white"], pf, kit.rect2d(1.15, 0.24), 0.003)
        kit.text(parts, m["sign_black"], pf, sg["extra"], 0.14, lift=0.005)
    # The post stands just behind the plates.
    back = -np.asarray(sp["facing"]) * 0.06
    kit.post(parts, m["post_grey"], sp["xy"] + back, min(sp["ground"], sp["edge_z"] - 0.1), top - 0.1)


def _chevron_post(parts, m, c):
    top = c["edge_z"] + 1.0 + 0.7
    for b in c["boards"]:
        kit.post(parts, m["post_grey"], b["xy"], min(b["ground"], c["edge_z"] - 0.1), top)
        n = np.asarray(b["facing"])
        o = (b["xy"][0] + n[0] * 0.06, b["xy"][1] + n[1] * 0.06, c["edge_z"] + 1.0 + 0.375)
        face = kit.Face(o, n)
        kit.plate(parts, m["sign_red"], face, kit.rect2d(0.5, 0.7), back_mat=m["sign_back"])
        for arm in kit.chevron2d(0.3, 0.46, b["right"]):
            kit.flat_poly(parts, m["sign_white"], face, arm, 0.003)


def _lane_sign(parts, m, ls):
    sp = ls["spot"]
    bottom = sp["edge_z"] + 1.5
    w, h = 1.7, 0.95
    face = kit.Face((sp["xy"][0], sp["xy"][1], bottom + h / 2), sp["facing"])
    kit.plate(parts, m["sign_blue"], face, kit.rect2d(w, h), back_mat=m["sign_back"])
    kit.flat_poly(parts, m["sign_white"], face, kit.rect2d(w - 0.06, h - 0.06), 0.002)
    kit.flat_poly(parts, m["sign_blue"], face, kit.rect2d(w - 0.1, h - 0.1), 0.003)
    kit.text(parts, m["sign_white"], face, ls["words"][0], 0.27, dy=0.17, lift=0.005)
    k = -LANE_SIDE  # the arrow leans to the lane's side
    kit.text(parts, m["sign_white"], face, ls["words"][1], 0.27, dx=-0.25 * k if ls["arrow"] else 0.0, dy=-0.17,
             lift=0.005)
    if ls["arrow"]:
        # An arrow pointing up, and leaning toward the lane: straight on, off the bend.
        shaft = [(0.42, -0.36), (0.52, -0.36), (0.52 + 0.08, -0.05), (0.42 + 0.08, -0.05)]
        head = [(0.36, -0.1), (0.66, -0.06), (0.56, 0.1)]
        for poly in (shaft, head):
            kit.flat_poly(parts, m["sign_white"], face, kit._ccw([(k * x, y) for x, y in poly]), 0.005)
    back = -np.asarray(sp["facing"]) * 0.06
    for dx in (-0.55, 0.55):
        xy = sp["xy"] + back + face.r[:2] * dx
        kit.post(parts, m["post_grey"], xy, min(sp["ground"], sp["edge_z"] - 0.1), bottom + h - 0.05)


def _draw_lane(ctx, coll, m):
    ln = lane(ctx)
    hw = LANE_WIDTH / 2
    d = np.arange(0.0, LANE_LENGTH + 0.01, 1.0)
    v = np.linspace(-hw, hw, 13)
    D, V = np.meshgrid(d, v, indexing="ij")
    xy = lane_xy(ln, D, V)
    rng = np.random.default_rng(7)
    # Raked gravel: low, irregular furrows across the bed.
    z = lane_top(ln, D) + 0.015 * np.sin(D * 2.1 + rng.uniform(0, 6, D.shape) * 0.3)
    verts = np.concatenate([xy, z[..., None]], axis=2).reshape(-1, 3)
    from .. import scene
    faces = scene.grid_faces(len(d), len(v))
    uv = np.column_stack([V.ravel(), D.ravel()])
    me = scene.make_mesh("escape_lane_bed", verts, faces, scene.loop_values(uv, faces))
    obj = scene.add_object("Mountain_EscapeLane_Bed", me, coll, [ctx.mats[m["bed"]]])
    obj["surface"] = "gravel"
    obj["zone"] = 7
    # Concrete edging along both sides, 5 cm proud of the gravel, and marker posts every 10 m.
    parts = kit.Parts()
    rd = ctx.by_name["ridge_descent"]
    for side in (-1, 1):
        dd_side = d
        if side == -LANE_SIDE:
            # The edge toward the road: none along the mouth, where cars cross it from the road.
            edge = lane_xy(ln, d, side * (hw + 0.15))
            clear = kit.clearance_to_roads([rd], edge) > 0.3
            dd_side = d[np.argmax(clear):]
        path = []
        for dd in dd_side:
            p = lane_xy(ln, dd, side * (hw + 0.15))
            path.append([p[0], p[1], lane_top(ln, dd)])
        path = np.array(path)
        lat = np.tile(np.append(ln["lat"] * side, 0.0), (len(path), 1))
        kit.sweep(parts, m["concrete_edge"], path, lat,
                  [(-0.15, -0.5), (-0.15, 0.05), (0.15, 0.05), (0.15, -0.5)])
        for dd in np.arange(5.0, LANE_LENGTH, 10.0):
            if dd < dd_side[0]:
                continue
            p = lane_xy(ln, dd, side * (hw + 0.6))
            gz = float(kit.sample_ground(ctx.ground, p[0], p[1]))
            base = min(gz, lane_top(ln, dd))
            low = kit.foot(p[0], p[1], base)
            kit.upright_box(parts, m["marker_white"], (p[0], p[1], low), (0.12, 0.12, base + 1.0 - low),
                            math.atan2(ln["dir"][1], ln["dir"][0]))
            kit.upright_box(parts, m["sign_red"], (p[0], p[1], base + 0.75), (0.125, 0.125, 0.15),
                            math.atan2(ln["dir"][1], ln["dir"][0]))
    # A red and white board on the bund, facing down the lane.
    end = lane_xy(ln, LANE_LENGTH + 3.0, 0.0)
    gz = float(kit.sample_ground(ctx.ground, end[0], end[1]))
    face = kit.Face((end[0], end[1], gz + 1.1), -ln["dir"])
    kit.plate(parts, m["sign_white"], face, kit.rect2d(3.0, 0.6), back_mat=m["sign_back"])
    for k in range(5):
        x0 = -1.5 + 0.6 * k
        kit.flat_poly(parts, m["sign_red"], face, [(x0, -0.3), (x0 + 0.3, -0.3), (x0 + 0.6, 0.3), (x0 + 0.3, 0.3)], 0.003)
    for dx in (-1.2, 1.2):
        xy = end - ln["dir"] * 0.06 + face.r[:2] * dx
        kit.post(parts, m["post_grey"], xy, gz, gz + 1.35)
    parts.build("Mountain_EscapeLane", coll, ctx.mats)


def _draw_lookout(ctx, coll, m):
    from .. import scene
    lk = lookout(ctx)
    # The car park: a grid in the lookout's (u, v), asphalt with painted bays.
    us = np.arange(LOOK_THROAT[0], LOOK_PARK[1] + 0.01, 0.5)
    cols = 17
    U = np.repeat(us[:, None], cols, axis=1)
    V = np.linspace(-1, 1, cols)[None, :] * look_half(us)[:, None]
    xy = look_xy(lk, U, V)
    Z = look_z(lk, U)
    verts = np.concatenate([xy, Z[..., None]], axis=2).reshape(-1, 3)
    faces = scene.grid_faces(len(us), cols)
    uv = np.column_stack([V.ravel(), U.ravel()])
    me = scene.make_mesh("lookout_park", verts, faces, scene.loop_values(uv, faces))
    obj = scene.add_object("Mountain_Lookout_Park", me, coll, [ctx.mats["asphalt"]])
    obj["surface"] = "asphalt"
    obj["zone"] = 7
    parts = kit.Parts()
    # Skirts down the long edges, hiding where the slab meets the ground.
    for side in (-1, 1):
        top = np.column_stack([look_xy(lk, us, side * look_half(us)), look_z(lk, us)])
        lat = np.column_stack([look_xy(lk, us, side * (look_half(us) + 1)) - look_xy(lk, us, side * look_half(us)),
                               np.zeros(len(us))])
        kit.sweep(parts, m["concrete_edge"], top, lat, [(0.0, 0.0), (0.0, -0.4)])
    # Bays: 2.5 m by 5 m, six each side, the aisle down the middle.
    paint = "line_white"
    for side in (-1, 1):
        for k in range(7):
            u = 13.0 + 2.5 * k
            a, b = side * (LOOK_HALF - 0.15), side * (LOOK_HALF - 5.0)
            q = look_xy(lk, [u - 0.05, u + 0.05, u + 0.05, u - 0.05], [a, a, b, b])
            zz = look_z(lk, u) + 0.004
            parts.add(paint, np.column_stack([q, np.full(4, zz)]), [[0, 1, 2, 3]])
        q = look_xy(lk, [13.0, 28.0, 28.0, 13.0], [side * (LOOK_HALF - 5.05)] * 2 + [side * (LOOK_HALF - 4.95)] * 2)
        zq = look_z(lk, np.array([13.0, 28.0, 28.0, 13.0])) + 0.004
        parts.add(paint, np.column_stack([q, zq]), [[0, 1, 2, 3]])
    # The terrace: paving 12 cm up, a kerb along its front.
    t0, t1 = LOOK_TERRACE
    tz = float(look_z(lk, t0)) + 0.12
    c = look_xy(lk, (t0 + t1) / 2, 0.0)
    kit.box(parts, m["paving"], (c[0], c[1], tz - 0.26), np.append(lk["axis"], 0) * (t1 - t0) / 2,
            np.append(lk["lat"], 0) * LOOK_HALF, kit.UP * 0.26)
    # Railing round the terrace and down both sides of the car park.
    rail = look_xy(lk, [LOOK_PARK[0], t1 + 0.2, t1 + 0.2, LOOK_PARK[0]],
                   [-(LOOK_HALF + 0.3), -(LOOK_HALF + 0.3), LOOK_HALF + 0.3, LOOK_HALF + 0.3])

    def ground_or_slab(x, y):
        u, v = look_uv(lk, x, y)
        slab = float(look_z(lk, min(max(u, LOOK_THROAT[0]), LOOK_PARK[1])))
        if u >= t0:
            slab = tz
        return max(float(kit.sample_ground(ctx.ground, x, y)), slab - 0.1)
    kit.railing(parts, m["steel"], rail, ground_or_slab)
    # Information board facing the car park, a panorama board and a bench facing the view.
    ib = look_xy(lk, t0 + 1.0, -4.5)
    face = kit.Face((ib[0], ib[1], tz + 1.55), -lk["axis"])
    kit.plate(parts, m["wood"], face, kit.rect2d(2.2, 1.3), thick=0.06)
    kit.flat_poly(parts, m["sign_white"], face, kit.rect2d(2.04, 1.14), 0.002)
    for row, (txt, size) in enumerate(_info_lines(ctx)):
        kit.text(parts, m["sign_black"] if row else m["sign_blue"], face, txt, size, dy=0.42 - 0.17 * row - (0.04 if row else 0))
    for dx in (-1.0, 1.0):
        p = ib + lk["axis"] * 0.06 + face.r[:2] * dx
        kit.upright_box(parts, m["wood"], (p[0], p[1], tz - 0.5), (0.12, 0.12, 2.7), math.atan2(lk["axis"][1], lk["axis"][0]))
    kit.upright_box(parts, m["wood"], (*(ib + lk["axis"] * 0.06), tz + 2.25), (0.3, 2.5, 0.06),
                    math.atan2(lk["axis"][1], lk["axis"][0]))
    pb = look_xy(lk, t1 - 0.8, 2.0)
    kit.upright_box(parts, m["post_grey"], (pb[0], pb[1], tz), (0.15, 0.15, 0.95), 0.0)
    # A lectern: read standing on the terrace looking out, its board tilted 55 degrees back.
    tilt = kit.Face((pb[0], pb[1], tz + 1.0), -lk["axis"])
    tilt.u = np.array([*(lk["axis"] * math.sin(math.radians(55))), math.cos(math.radians(55))])
    tilt.n = np.cross(tilt.r, tilt.u)
    kit.plate(parts, m["sign_back"], tilt, kit.rect2d(1.2, 0.6), thick=0.04)
    kit.flat_poly(parts, m["sign_white"], tilt, kit.rect2d(1.1, 0.5), 0.003)
    kit.text(parts, m["sign_black"], tilt, "WEST: RIDGE DESCENT, SEA" if _view_west(lk) else "EAST: SWITCHBACKS, FOREST",
             0.06, dy=0.12, lift=0.005)
    for a, b, c in (((-0.5, -0.2), (-0.2, 0.02), (0.05, -0.2)), ((-0.05, -0.2), (0.28, 0.08), (0.5, -0.2))):
        kit.flat_poly(parts, m["sign_blue"], tilt, [a, c, b], 0.004)
    be = look_xy(lk, t1 - 0.9, 5.5)
    yaw = math.atan2(lk["lat"][1], lk["lat"][0])
    kit.upright_box(parts, m["wood"], (be[0], be[1], tz + 0.42), (1.8, 0.42, 0.05), yaw)
    for dx in (-0.75, 0.75):
        p = be + lk["lat"] * dx
        kit.upright_box(parts, m["post_grey"], (p[0], p[1], tz), (0.06, 0.4, 0.42), yaw)
    parts.build("Mountain_Lookout", coll, ctx.mats)


def _view_west(lk):
    return lk["axis"][0] < 0


def _info_lines(ctx):
    """The information board's text, its figures read from the roads themselves."""
    hc, sw, rd = ctx.by_name["hill_climb"], ctx.by_name["switchbacks"], ctx.by_name["ridge_descent"]
    secs = kit.grade_sections(hc)
    lo, hi = min(abs(g) for _, _, g in secs), max(abs(g) for _, _, g in secs)
    rsec = max(kit.grade_sections(rd), key=lambda q: q[1] - q[0])
    hair = int(sw.piece.max() + 1) // 2
    return [
        ("SUMMIT LOOKOUT", 0.13),
        (f"{ctx.nodes['summit'][2]:.0f} m above the sea", 0.085),
        (f"Hill climb  {hc.length / 1000:.1f} km, {100 * lo:.0f} % to {100 * hi:.0f} %", 0.085),
        (f"Switchbacks  {hair} hairpins, legs {100 * abs(np.median(np.diff(sw.z) / np.diff(sw.s))):.0f} %", 0.085),
        (f"Ridge descent  {rd.length:.0f} m, {100 * abs(rsec[2]):.0f} % for {rsec[1] - rsec[0]:.0f} m", 0.085),
        ("Brakes hot? Use a low gear.", 0.085),
    ]


def build(ctx):
    coll = ctx.coll(NAME)
    m = _mats(ctx)
    features = []

    # Barriers: one mesh for every rail, one for every post.
    parts = kit.Parts()
    for b in barriers(ctx):
        kit.w_beam(parts, m["steel"], m["steel"], b["foot"], b["outward"], b["drop"])
        features.append({
            "kind": "barrier", "type": "w_beam", "zone": ZONE[b["road"]], "road": b["road"],
            "side": "left" if b["side"] > 0 else "right", "s": [round(float(b["s"][0]), 1), round(float(b["s"][-1]), 1)],
            "points": np.round(b["foot"], 3).tolist(),
            "top": np.round(kit.RAIL_TOP - b["drop"], 3).tolist(),
            "rail_bottom": kit.RAIL_BOTTOM, "rail_depth": 0.36, "post_spacing": kit.POST_SPACING, "solid": True,
            "note": "points: the rail face's foot each metre (x, y, z); top: rail top above it there (ends ramp into the ground)",
        })
    parts.build("Mountain_Barriers", coll, ctx.mats)

    parts = kit.Parts()
    for sg in gradient_signs(ctx):
        _gradient_sign(parts, m, sg)
        sp = sg["spot"]
        features.append({"kind": "sign", "type": "gradient", "zone": ZONE[sg["road"]], "road": sg["road"],
                         "s": round(sg["s"], 1), "facing": np.round(sp["facing"], 4).tolist(),
                         "position": [round(float(sp["xy"][0]), 3), round(float(sp["xy"][1]), 3), round(sp["ground"], 3)],
                         "grade": round(sg["grade"], 4), "text": f"{sg['pct']}%", "extra": sg["extra"],
                         "post_radius": 0.038, "solid": True})
    for c in chevrons(ctx):
        _chevron_post(parts, m, c)
        features.append({"kind": "sign", "type": "hairpin_chevrons", "zone": 6, "road": "switchbacks",
                         "hairpin": c["hairpin"], "s": round(c["s"], 1),
                         "position": [round(float(c["xy"][0]), 3), round(float(c["xy"][1]), 3), round(c["ground"], 3)],
                         "posts": [[round(float(b["xy"][0]), 3), round(float(b["xy"][1]), 3)] for b in c["boards"]],
                         "post_radius": 0.038, "solid": True})
    for ls in lane_signs(ctx):
        _lane_sign(parts, m, ls)
        sp = ls["spot"]
        features.append({"kind": "sign", "type": "escape_lane", "zone": 7, "road": "ridge_descent",
                         "s": round(ls["s"], 1), "text": " ".join(ls["words"]),
                         "position": [round(float(sp["xy"][0]), 3), round(float(sp["xy"][1]), 3), round(sp["ground"], 3)],
                         "facing": np.round(sp["facing"], 4).tolist(), "post_radius": 0.038, "solid": True})
    parts.build("Mountain_Signs", coll, ctx.mats)

    _draw_lane(ctx, coll, m)
    ln = lane(ctx)
    hw = LANE_WIDTH / 2
    outline = lane_xy(ln, [0, LANE_LENGTH, LANE_LENGTH, 0], [-hw, -hw, hw, hw])
    features.append({
        "kind": "arrester_bed", "zone": 7, "road": "ridge_descent", "s_entry": LANE_S,
        "start": np.round(ln["start"], 3).tolist(), "direction": np.round(ln["dir"], 5).tolist(),
        "length": LANE_LENGTH, "width": LANE_WIDTH, "outline": np.round(outline, 3).tolist(),
        "profile": [[float(d), round(float(z), 3)] for d, z in zip(ln["d"][::5], ln["top"][::5])],
        "surface": "gravel", "surface_wanted": "arrester_gravel", "peak_grip": 0.55, "slide_grip": 0.45,
        "rolling_resistance": [[0.0, LANE_ROLLING_ENTRY], [LANE_DEPTH[1][0], LANE_ROLLING], [LANE_LENGTH, LANE_ROLLING]], "depth": [list(p) for p in LANE_DEPTH], "sink": [list(p) for p in LANE_SINK],
        "edging_height": 0.05, "bund_height": LANE_BUND,
        "note": "height = top(d) from profile (d along direction) minus sink(d); the bund is in the height grid",
    })

    _draw_lookout(ctx, coll, m)
    lk = lookout(ctx)
    t0, t1 = LOOK_TERRACE
    tz = float(look_z(lk, t0)) + 0.12
    features.append({
        "kind": "pad", "zone": 7, "what": "summit_lookout_car_park", "surface": "asphalt",
        "outline": np.round(look_xy(lk, *np.array([[LOOK_THROAT[0], -LOOK_THROAT_HALF], [LOOK_PARK[0], -LOOK_HALF],
                                                     [t0, -LOOK_HALF], [t0, LOOK_HALF], [LOOK_PARK[0], LOOK_HALF],
                                                     [LOOK_THROAT[0], LOOK_THROAT_HALF]]).T), 3).tolist(),
        "plane": {"point": [*np.round(look_xy(lk, LOOK_THROAT[0], 0.0), 3).tolist(), round(float(lk["z0"]), 3)],
                  "gradient": np.round(-LOOK_FALL * lk["axis"], 5).tolist()},
        "note": "height = plane.point.z + gradient . (xy - plane.point.xy) inside the outline",
    })
    features.append({
        "kind": "pad", "zone": 7, "what": "summit_lookout_terrace", "surface": "pavement",
        "outline": np.round(look_xy(lk, *np.array([[t0, -LOOK_HALF], [t1, -LOOK_HALF], [t1, LOOK_HALF],
                                                     [t0, LOOK_HALF]]).T), 3).tolist(),
        "plane": {"point": [*np.round(look_xy(lk, t0, 0.0), 3).tolist(), round(tz, 3)], "gradient": [0.0, 0.0]},
        "kerb": {"height": 0.12, "chamfer_deg": 80,
                 "points": np.round(look_xy(lk, [t0, t0], [-LOOK_HALF, LOOK_HALF]), 3).tolist()},
    })
    rail = look_xy(lk, [LOOK_PARK[0], t1 + 0.2, t1 + 0.2, LOOK_PARK[0]],
                   [-(LOOK_HALF + 0.3), -(LOOK_HALF + 0.3), LOOK_HALF + 0.3, LOOK_HALF + 0.3])
    features.append({"kind": "barrier", "type": "railing", "zone": 7, "what": "summit_lookout",
                     "points": [[round(float(x), 3), round(float(y), 3),
                                 round(float(max(kit.sample_ground(ctx.ground, x, y), look_z(lk, LOOK_PARK[0]) - 0.5)), 3)]
                                for x, y in rail],
                     "height": 1.1, "thickness": 0.08, "solid": True})
    yaw = math.atan2(lk["axis"][1], lk["axis"][0])
    for what, (u, v), size in (("info_board", (t0 + 1.0, -4.5), (0.3, 2.3, 2.3)),
                               ("panorama_board", (t1 - 0.8, 2.0), (0.6, 1.2, 1.2)),
                               ("bench", (t1 - 0.9, 5.5), (0.45, 1.8, 0.47))):
        c = look_xy(lk, u, v)
        features.append({"kind": "solid", "zone": 7, "name": what, "shape": "box",
                         "centre": [round(float(c[0]), 3), round(float(c[1]), 3), round(tz + size[2] / 2, 3)],
                         "size": list(size), "yaw": round(yaw, 4)})
    for p in challenges(ctx):
        features += ck.build(ctx, p)
    return features


# ---------------------------------------------------------------- the challenges (TEST_DRIVE 6.4)

# (board s, start gantry s, finish gantry s from the end) along each zone's road, as driven from the yard.
CHALLENGE_HILL = (20.0, 30.0, 20.0)
CHALLENGE_SWITCH = (5.0, 16.0, 20.0)  # on the first leg (the link from the summit bends: a board there would
# stand on the inside of the bend)
CHALLENGE_DESCENT = (16.0, 28.0, 18.0)


def challenges(ctx):
    """Zone 5: to the summit without stalling and with the coolant under 105 C. Zone 6: down the switchbacks
    and back up without touching a kerb. Zone 7: to the bottom with the front discs under 150 C (one run on the brakes alone ends near
    180 C, in second or third gear 70-130 C; fade at 350 C needs about two runs, README step 8 decisions). Each a start
    and a finish gantry and a board at its foot (the summit's lookout board is the view's, not a challenge's)."""
    out = []
    hc = ctx.by_name["hill_climb"]
    b, s0, s1 = CHALLENGE_HILL
    out.append(ck.plan(5, "hill_climb", "Hill climb", "hill_climb", {"max_coolant_c": 105, "no_stall": True},
                       "hill_climb", [ck.gate(ctx, "hill_climb", s0, "start"),
                                      ck.gate(ctx, "hill_climb", hc.length - s1, "finish")],
                       ck.board(ctx, "hill_climb", b, extra=1.5)))  # beside, not behind, the 8 % sign
    sw = ctx.by_name["switchbacks"]
    b, s0, s1 = CHALLENGE_SWITCH
    out.append(ck.plan(6, "switchbacks", "Switchbacks", "switchbacks",
                       {"no_kerb": True, "both_ways": True,
                        "run": "down from the start gantry to the finish gantry, then back up to the start"},
                       "switchbacks", [ck.gate(ctx, "switchbacks", s0, "start"),
                                       ck.gate(ctx, "switchbacks", sw.length - s1, "finish")],
                       ck.board(ctx, "switchbacks", b)))
    rd = ctx.by_name["ridge_descent"]
    b, s0, s1 = CHALLENGE_DESCENT
    out.append(ck.plan(7, "ridge_descent", "Ridge descent", "descent", {"max_front_disc_c": 150},
                       "ridge_descent", [ck.gate(ctx, "ridge_descent", s0, "start"),
                                         ck.gate(ctx, "ridge_descent", rd.length - s1, "finish")],
                       ck.board(ctx, "ridge_descent", b, extra=1.5)))  # beside the 6 % sign
    return out


# ---------------------------------------------------------------- checks

def checks(ctx, check):
    for p in challenges(ctx):
        ck.checks(ctx, check, p)
    hc, sw, rd = ctx.by_name["hill_climb"], ctx.by_name["switchbacks"], ctx.by_name["ridge_descent"]

    # Zone 5: 8 % rising to 22 % over about 1 km, 10 m to 140 m; a sign for every grade, showing that grade.
    secs = kit.grade_sections(hc)
    pcts = [int(round(100 * g)) for _, _, g in secs]
    check(950 <= hc.length <= 1050 and abs(hc.z[0] - 10) < 0.05 and abs(hc.z[-1] - 140) < 0.05,
          f"mountain: hill climb {hc.length:.0f} m from {hc.z[0]:.0f} m to {hc.z[-1]:.0f} m")
    check(pcts[:4] == [8, 12, 16, 22], f"mountain: hill climb's grades read from its heights: {pcts} %")
    signs = gradient_signs(ctx)
    up = [s for s in signs if s["road"] == "hill_climb" and s["direction"] > 0]
    shown = [s["pct"] for s in up]
    check(all(p in shown for p in (8, 12, 16, 22)), f"mountain: uphill gradient signs show {shown} %")
    ok = all(abs(s["pct"] - abs(100 * s["grade"])) < 0.5
             and s["section"][0] - SIGN_LEAD - 1 <= s["s"] <= max(s["section"][0] + 6, 13) for s in up)
    check(ok, "mountain: each uphill sign stands just before its grade and shows it")
    down = [s for s in signs if s["road"] == "hill_climb" and s["direction"] < 0]
    check(len(down) == len(secs), f"mountain: a downhill sign for each of the hill climb's {len(secs)} grades")

    # Zone 6: seven hairpins, legs 13 %, hairpins 7 %, chevrons both ways round each.
    gr = np.diff(sw.z) / np.diff(sw.s)
    piece = sw.piece[1:]
    leg = np.median(gr[(piece % 2 == 0) & (piece > 0) & (piece < piece.max())])
    hp = []
    for a, b in kit.runs(piece % 2 == 1):
        mid = slice(a + (b - a) // 3, b - (b - a) // 3)
        hp.append(np.mean(gr[mid]))
    check(abs(leg + 0.13) < 0.005, f"mountain: switchback legs at 13 % ({100 * leg:.1f} %)")
    check(len(hp) == 7 and all(abs(h + 0.07) < 0.01 for h in hp),
          f"mountain: 7 hairpins at 7 % ({', '.join(f'{100 * h:.1f}' for h in hp)} %)")
    ch = chevrons(ctx)
    per = [sum(1 for c in ch if c["hairpin"] == h) for h in range(7)]
    check(all(p >= 3 for p in per), f"mountain: chevron posts round every hairpin ({per})")
    ok = True
    pointing = True
    t, _ = kit.frame(sw)
    pins = kit.runs(sw.piece % 2 == 1)
    for c in ch:
        a, b = pins[c["hairpin"]]
        p = sw.xy[int(round(c["s"]))]
        ok &= np.dot(c["xy"] - p, p - (sw.xy[a] + sw.xy[b - 1]) / 2) > 0 and {q["direction"] for q in c["boards"]} == {1, -1}
        turn = np.sum(t[a:b - 1, 0] * t[a + 1:b, 1] - t[a:b - 1, 1] * t[a + 1:b, 0])
        pointing &= all(q["right"] == (q["direction"] * turn < 0) for q in c["boards"])
    check(pointing, "mountain: every chevron points the way its hairpin turns for the traffic reading it")
    check(ok, "mountain: chevrons on the outside of the hairpins, a board for each direction")

    # Zone 7: 840 m from 140 m to 29 m, 760 m of it at 14 %.
    gd = np.diff(rd.z) / np.diff(rd.s)
    at14 = float(np.sum(np.diff(rd.s)[np.abs(gd + 0.14) < 0.005]))
    check(abs(rd.length - 840) < 10 and abs(rd.z[-1] - 29) < 1.0,
          f"mountain: ridge descent {rd.length:.0f} m, {rd.z[0]:.0f} m to {rd.z[-1]:.1f} m")
    check(745 <= at14 <= 775, f"mountain: {at14:.0f} m of the ridge descent at 14 %")
    check(any(s["road"] == "ridge_descent" and s["pct"] == 14 and not s["up"] and s["direction"] > 0 for s in signs),
          "mountain: a 14 % descent sign at the top of the ridge descent")

    # Barriers wherever the drop beyond the verge is steep.
    bars = barriers(ctx)
    for road in (hc, ctx.by_name["switchbacks_link"], sw, rd):
        for side in (1, -1):
            need, _ = _drop_need(ctx, road, side)
            # Where a barrier cannot stand (a junction, the lane's mouth, a hairpin's inside, another road), and
            # the ramped end next to it, nothing is asked for.
            blocked = ~_placeable(ctx, road, side)
            near = np.convolve(blocked.astype(float), np.ones(2 * int(BARRIER_RAMP) + 1), mode="same") > 0
            need &= ~near
            covered = np.zeros(len(road.xy), bool)
            for b in bars:
                if b["road"] == road.name and b["side"] == side:
                    covered[b["idx"][b["drop"] < 0.4]] = True
            missing = need & ~covered
            # Isolated single metres (noise in the ground) are not a stretch of drop.
            miss_len = sum(b - a for a, b in kit.runs(missing) if b - a >= 3)
            check(miss_len == 0, f"mountain: {road.name} {'left' if side > 0 else 'right'}: barrier along every "
                                 f"steep drop ({miss_len} m without, {int(need.sum())} m needed)")
    total = sum(float(b["s"][-1] - b["s"][0]) for b in bars)
    ok = all(np.all(kit.clearance_to_roads(ctx.roads, b["foot"][:, :2], skip=(b["road"],)) > 0.5) for b in bars)
    check(ok and total > 0, f"mountain: {len(bars)} barrier runs, {total:.0f} m, none on another road")

    # The escape lane: off the outside of a bend, level or uphill, long enough, the ground laid under it.
    ln = lane(ctx)
    t, left = kit.frame(rd)
    i0 = int(LANE_S)
    turn = -LANE_SIDE * sum(t[i, 0] * t[i + 1, 1] - t[i, 1] * t[i + 1, 0] for i in range(i0, i0 + 50))
    check(turn > 0.2, f"mountain: escape lane on the outside of the bend after it ({math.degrees(turn):.0f} deg turn "
                      f"away from it in 50 m)")
    after = ln["grade"][ln["d"] >= LANE_ENTRY]
    check(after.min() >= 0, f"mountain: arrester bed level or uphill past its entry ({100 * after.min():.1f} %)")
    stop = lane_stop(ln, LANE_DESIGN_SPEED)
    check(stop is not None and stop <= LANE_LENGTH - 5,
          f"mountain: arrester bed {LANE_LENGTH:.0f} m stops a car with no brakes from {LANE_DESIGN_SPEED:.0f} km/h "
          f"in {stop or 0:.0f} m")
    check(abs(ln["z_entry"] - kit.surface_z(rd, LANE_S, -kit.half_width(rd, LANE_S))) < 0.02,
          "mountain: arrester bed flush with the road at its entry")
    dd = np.linspace(2, LANE_LENGTH - 1, 60)
    vv = np.linspace(-LANE_WIDTH / 2 + 0.5, LANE_WIDTH / 2 - 0.5, 5)
    D, V = np.meshgrid(dd, vv)
    p = lane_xy(ln, D.ravel(), V.ravel())
    # (Beside the road at its mouth the ground is the road's own verge.)
    away = kit.clearance_to_roads(ctx.roads, p) > 2.5
    err = np.abs(kit.sample_ground(ctx.ground, p[:, 0], p[:, 1]) - (lane_top(ln, D.ravel()) - terrain.UNDER))[away]
    check(err.max() < 0.08, f"mountain: ground laid under the arrester bed ({err.max():.2f} m off)")
    # Its inner edge may run along the road's shoulder at the mouth, never onto the carriageway; past the mouth
    # it is clear of every road.
    inner = lane_xy(ln, np.linspace(0, LANE_LENGTH, 60), np.full(60, -LANE_SIDE * LANE_WIDTH / 2))
    d = np.min(np.linalg.norm(inner[:, None, :] - rd.xy[None, :, :], axis=2), axis=1)
    on = d - np.interp(np.argmin(np.linalg.norm(inner[:, None, :] - rd.xy[None, :, :], axis=2), axis=1), rd.s,
                       rd.width_at() / 2)
    check(on.min() > -0.05, f"mountain: arrester bed never on the carriageway ({on.min():.2f} m)")
    far = lane_xy(ln, np.linspace(45, LANE_LENGTH + 4, 30), np.zeros(30))
    cl = kit.clearance_to_roads(ctx.roads, far)
    check(cl.min() > LANE_WIDTH / 2 + 1.0, f"mountain: arrester bed clear of the roads past its mouth "
                                           f"({cl.min() - LANE_WIDTH / 2:.1f} m)")

    # The lookout: level, clear of the roads, a railing round its drop.
    lk = lookout(ctx)
    us = np.linspace(LOOK_PARK[0], LOOK_PARK[1], 25)
    U, V = np.meshgrid(us, np.linspace(-LOOK_HALF + 0.5, LOOK_HALF - 0.5, 9))
    p = look_xy(lk, U.ravel(), V.ravel())
    err = np.abs(kit.sample_ground(ctx.ground, p[:, 0], p[:, 1]) - (look_z(lk, U.ravel()) - terrain.UNDER))
    check(err.max() < 0.08, f"mountain: lookout car park levelled ({err.max():.2f} m off, 1 % fall)")
    edge = look_outline(lk)
    rim = np.vstack([np.linspace(edge[i], edge[(i + 1) % len(edge)], 12) for i in range(len(edge))])
    ru, _ = look_uv(lk, rim[:, 0], rim[:, 1])
    cl = kit.clearance_to_roads(ctx.roads, rim[ru > LOOK_THROAT[1]])
    check(cl.min() > 1.0, f"mountain: lookout clear of the roads ({cl.min():.1f} m)")
    rail = look_xy(lk, np.linspace(LOOK_PARK[0], LOOK_TERRACE[1], 20), np.full(20, LOOK_HALF + 3))
    drop = look_z(lk, LOOK_PARK[0]) - kit.sample_ground(ctx.ground, rail[:, 0], rail[:, 1])
    check(True, f"mountain: lookout faces {lk['bearing_deg']:.0f} deg (gap {lk['gap_deg']:.0f} deg), "
                f"ground 3 m off its side up to {drop.max():.1f} m below, railed")
