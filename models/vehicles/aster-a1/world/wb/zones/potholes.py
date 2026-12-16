"""Zone 3, the pothole lane (world step 4b; docs/TEST_DRIVE.md sections 3.2 and 3.4).

A 250 m lane of broken asphalt from the rock garden down to the town, with 25 potholes 0.3-0.8 m across and
4-15 cm deep: single-wheel hits for the bump stops, the dampers and the tyre wrapping round a sharp edge.

Each pothole is an ellipse with a flat floor and a steep wall, cut into the lane's own surface mesh: the lane's
carriageway (made by roads.py) is rebuilt here on a finer grid, the grid cells round each pothole are taken out,
and a patch of rings joins the grid's border to the rim, the wall and the floor. Every patch vertex lies exactly on
the shape exported for the physics, so what is drawn is what the tyre feels:

    z(x, y) = road(x, y) - depth * clamp((1 - rho) / (1 - floor_scale), 0, 1)
    rho = hypot(u / a, v / b),  (u, v) = (x, y) - centre turned by -yaw

Broken edges, cracks, patch repairs, loose stones and standing water are drawn only (smaller than a tyre can feel,
or not felt), as section 3.4's rule says. Warning signs stand at both ends.
"""

import importlib
import math

import numpy as np

from . import potholes_surface as ps

importlib.reload(ps)
from . import challenge_kit as ck  # noqa: E402

importlib.reload(ck)

NAME = "potholes"
ZONE = 3
ROAD = "pothole_lane"
SEED = 3303
DS = 0.5  # rebuilt lane: a row every 0.5 m along...
STEPS = 12  # ...and 12 columns across the carriageway (0.375 m on the 4.5 m lane)
RING = 40  # points round each pothole's rings
OUTER = 1.15  # the broken-edge band runs from the rim out to this (in rim radii)
ENDS = (20.0, 22.0)  # metres kept clear at the start and end (junctions and warning signs)

# Car figures the lesson depends on (docs/TEST_DRIVE.md sections 3.2, 4.1-4.3).
TYRE_R = 0.31
TRACK = 1.53


# ---------------------------------------------------------------- the design (pure numpy, used by checks too)

def _classes():
    """(count, depth range, half-length range, half-width range, wall angle range) per kind of pothole.

    The deep ones are 10-15 cm deep, up to 0.8 m across and 1.2-1.4 m long along a wheel track, as potholes
    worn by traffic are. The length is what the bump-stop lesson needs: crossing a pothole only 0.8 m long at
    40 km/h takes 70 ms, and the rebound damper (3800 N.s/m) lets the wheel fall only about 3 cm in that time,
    so its far edge hardly loads the strut (checks() drives a quarter car over each one to show it)."""
    return [
        (6, (0.10, 0.15), (0.60, 0.70), (0.30, 0.40), (45, 52)),
        (8, (0.06, 0.10), (0.22, 0.33), (0.18, 0.28), (45, 60)),
        (11, (0.04, 0.06), (0.15, 0.25), (0.15, 0.22), (45, 58)),
    ]


def design(frame):
    """The potholes, in the lane's own coordinates: s along, o to the left. Fixed by SEED."""
    rng = np.random.default_rng(SEED)
    L = frame.length
    lo, hi = ENDS[0], L - ENDS[1]
    holes = []
    placed_s = []
    wheel_tracks = (-TRACK / 2, TRACK / 2)
    for cls, (count, dr, ar, br, wr) in enumerate(_classes()):
        for n in range(count):
            for _ in range(400):
                a = rng.uniform(*ar)
                b = min(rng.uniform(*br), a)
                depth = rng.uniform(*dr)
                wall = rng.uniform(*wr)
                # Mostly along the road, some turned: the long axis within 50° of the direction of travel.
                if cls == 0:
                    b = max(b, a / 2)
                    yaw_rel = rng.normal(0, 0.1)
                else:
                    yaw_rel = rng.normal(0, 0.45) if rng.random() < 0.7 else rng.uniform(-0.9, 0.9)
                s = rng.uniform(lo, hi)
                # Deep ones in a wheel track of a car driving down the middle; the rest anywhere.
                if cls == 0 or rng.random() < 0.45:
                    o = wheel_tracks[(n + int(s)) % 2] + rng.normal(0, 0.12)
                else:
                    o = rng.uniform(-1.9, 1.9)
                half = float(frame.at(s)[4])
                if abs(o) + a * OUTER + 0.25 > half:
                    continue
                gap = 1.6 if rng.random() < 0.25 else 3.5  # now and then a cluster
                if any(abs(s - q) < gap for q in placed_s):
                    continue
                k = 1 - depth / (a * math.tan(math.radians(wall)))
                if k < 0.35:
                    continue
                holes.append({"s": s, "o": o, "a": a, "b": b, "yaw_rel": yaw_rel, "depth": depth,
                              "wall": wall, "k": k, "cls": cls})
                placed_s.append(s)
                break
    holes.sort(key=lambda h: h["s"])
    # Standing water in some: the deeper ones mostly, a few cm below the rim.
    for i, h in enumerate(holes):
        wet = (h["depth"] > 0.07 and rng.random() < 0.4) or rng.random() < 0.1
        h["water"] = round(float(min(h["depth"] * rng.uniform(0.3, 0.6), 0.05)), 3) if wet else 0.0
        h["id"] = i
    return holes


def world_shape(frame, h):
    """A pothole's centre, yaw and the rest in world axes (the yaw turns the lane's direction by yaw_rel)."""
    c = frame.point(h["s"], h["o"])
    yaw = float(frame.heading(h["s"])) + h["yaw_rel"]
    return c, yaw


def rho(h, xy, c, yaw):
    d = np.asarray(xy, float) - c
    ca, sa = math.cos(yaw), math.sin(yaw)
    u = d[..., 0] * ca + d[..., 1] * sa
    v = -d[..., 0] * sa + d[..., 1] * ca
    return np.hypot(u / h["a"], v / h["b"])


def depth_at(h, r):
    """How far below the road the pothole's surface is at elliptic radius r (the exported formula)."""
    return h["depth"] * np.clip((1 - r) / (1 - h["k"]), 0, 1)


def ring_xy(h, c, yaw, r, n=RING):
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    ca, sa = math.cos(yaw), math.sin(yaw)
    u, v = h["a"] * r * np.cos(t), h["b"] * r * np.sin(t)
    return np.column_stack([c[0] + u * ca - v * sa, c[1] + u * sa + v * ca])


def features(frame, holes):
    out = []
    for h in holes:
        c, yaw = world_shape(frame, h)
        wall_minor = math.degrees(math.atan(h["depth"] / (h["b"] * (1 - h["k"]))))
        out.append({
            "kind": "pothole", "zone": ZONE, "road": ROAD, "id": f"Zone_Potholes_Feature_{h['id']:03d}",
            "centre": [round(float(c[0]), 4), round(float(c[1]), 4), round(float(frame.z(h["s"], h["o"])), 4)],
            "yaw": round(float(yaw), 5), "radii": [round(h["a"], 4), round(h["b"], 4)],
            "depth": round(h["depth"], 4), "floor_scale": round(h["k"], 5),
            "wall_deg": round(h["wall"], 1), "wall_deg_minor": round(wall_minor, 1),
            "s": round(h["s"], 3), "offset": round(h["o"], 3),
            "water_depth": h["water"], "floor_surface": "gravel", "surface": "broken_asphalt",
            "profile": "z = road(x,y) - depth*clamp((1-rho)/(1-floor_scale),0,1); rho = hypot(u/a, v/b), "
                       "(u,v) = (x,y)-centre turned by -yaw; radii (a,b) at the rim; the wall is steepest "
                       "(wall_deg_minor) across the short axis",
        })
    return out


# ---------------------------------------------------------------- the lane's surface with the holes in it

def _cut(rib, frame, h):
    """Takes the grid cells round one pothole out of the ribbon and fills them with the pothole's patch."""
    c, yaw = world_shape(frame, h)
    st, ot = frame.local(ring_xy(h, c, yaw, OUTER), h["s"])
    i0 = rib.row_of(st.min() - 0.06)
    i1 = rib.row_of(st.max() + 0.06) + 1
    offs = rib.offsets[i0:i1 + 1]
    js = [j for j in range(rib.first, rib.last + 1) if (offs[:, j] < ot.min() - 0.06).all()]
    je = [j for j in range(rib.first, rib.last + 1) if (offs[:, j] > ot.max() + 0.06).all()]
    if not js or not je or rib.cut[i0:i1, js[-1]:je[0]].any():
        raise ValueError(f"pothole {h['id']} does not fit the lane grid")
    j0, j1 = js[-1], je[0]
    rib.cut[i0:i1, j0:j1] = True
    border = rib.boundary(i0, i1, j0, j1)
    bxy = rib.verts[border, :2]
    b_ang = np.arctan2(bxy[:, 1] - c[1], bxy[:, 0] - c[0])

    k = h["k"]
    radii = [OUTER, 1.0, k, 0.6 * k, 0.25 * k]
    pts = [ring_xy(h, c, yaw, r) for r in radii] + [np.array([c])]
    xy = np.vstack(pts)
    s, o = frame.local(xy, h["s"])
    rr = np.concatenate([np.full(RING, r) for r in radii] + [[0.0]])
    z = frame.z(s, o) - depth_at(h, rr)
    idx = rib.add_vertices(np.column_stack([xy, z]), np.column_stack([o, s]))
    r_ang = np.arctan2(pts[0][:, 1] - c[1], pts[0][:, 0] - c[0])
    rib.add_triangles(ps.strip_between(border, b_ang, idx[:RING], r_ang), 0)
    rm = ps.rings_mesh(len(radii), RING)
    # The band from OUTER in to the rim is road; the broken edge is drawn over it (_edges).
    mat = np.concatenate([np.full(2 * RING, 0), np.full(2 * RING, 3), np.full(4 * RING + RING, 4)])
    for m in (0, 3, 4):
        rib.add_triangles(idx[rm[mat == m]], m)
    return c, yaw


def _water(frame, holes):
    parts = ps.Parts()
    for h in holes:
        if not h["water"]:
            continue
        c, yaw = world_shape(frame, h)
        rw = h["k"] + (1 - h["k"]) * h["water"] / h["depth"] + 0.015
        pts = np.vstack([ring_xy(h, c, yaw, rw), ring_xy(h, c, yaw, rw * 0.5), [c]])
        s, o = frame.local(pts, h["s"])
        z = frame.z(s, o) - h["depth"] + h["water"]
        v = np.column_stack([pts, z])
        parts.add(v, ps.orient_up(v, ps.rings_mesh(2, RING)))
    return parts


# ---------------------------------------------------------------- drawn-only detail

def _edges(frame, holes, rng):
    """Broken edges: a ragged band of crumbled, darker asphalt round each rim, 2.5 mm over the surface. The rim
    itself stays the clean ellipse the physics uses; the raggedness is in the band's outline and colour."""
    parts = ps.Parts()
    t = np.linspace(0, 2 * math.pi, RING, endpoint=False)
    for h in holes:
        c, yaw = world_shape(frame, h)
        rag = np.zeros(RING)
        for k in (2, 3, 5, 7, 11):
            rag += rng.uniform(0.2, 1.0) / k * np.cos(k * t + rng.uniform(0, 2 * math.pi))
        rag = (rag - rag.min()) / max(np.ptp(rag), 1e-6)
        width = (0.03 + 0.16 * rag ** 1.5) * (1 + 2 * h["depth"])
        loops = []
        for f in (0.0, 0.5, 1.0):
            r = 1.0 + width * f
            ca, sa = math.cos(yaw), math.sin(yaw)
            u, v = h["a"] * r * np.cos(t), h["b"] * r * np.sin(t)
            loops.append(np.column_stack([c[0] + u * ca - v * sa, c[1] + u * sa + v * ca]))
        xy = np.vstack(loops)
        s, o = frame.local(xy, h["s"])
        z = frame.z(s, o) + 0.0025
        verts = np.column_stack([xy, z])
        parts.add(verts, ps.orient_up(verts, ps.rings_mesh(3, RING, centre=False)))
    return parts


def _inside_any(holes, frame, s, o, margin):
    """True where (s, o) is within `margin` rim radii of any pothole (in the lane's own coordinates)."""
    s, o = np.asarray(s, float), np.asarray(o, float)
    hit = np.zeros(np.broadcast(s, o).shape, bool)
    for h in holes:
        ds, do = s - h["s"], o - h["o"]
        ca, sa = math.cos(h["yaw_rel"]), math.sin(h["yaw_rel"])
        u, v = ds * ca + do * sa, -ds * sa + do * ca
        hit |= np.hypot(u / h["a"], v / h["b"]) < margin
    return hit


def _strip(parts, frame, so, width, lift, material):
    """A thin strip along a polyline given in lane coordinates, laid on the surface."""
    so = np.asarray(so, float)
    if len(so) < 2:
        return
    p = frame.point(so[:, 0], so[:, 1])
    z = frame.z(so[:, 0], so[:, 1]) + lift
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    n = np.column_stack([-d[:, 1], d[:, 0]]) * (width / 2)
    left = np.column_stack([p + n, z])
    right = np.column_stack([p - n, z])
    v = np.vstack([left, right])
    m = len(p)
    tris = []
    for i in range(m - 1):
        tris += [[i, i + 1, m + i + 1], [i, m + i + 1, m + i]]
    parts.add(v, ps.orient_up(v, np.array(tris)), material)


def _cracks(frame, holes, patches, rng):
    """Crack networks: running out from the potholes, along the wheel tracks and the lane edges, across the
    lane, and fields of 'crocodile' cracking. Thin dark strips 3 mm over the surface."""
    parts = ps.Parts()
    L = frame.length

    def half(s):
        return float(frame.at(s)[4])

    def walk(s, o, ang, length, width, depth=0):
        pts = [(s, o)]
        step = 0.07
        for _ in range(int(length / step)):
            ang += rng.normal(0, 0.35)
            s += step * math.cos(ang)
            o += step * math.sin(ang)
            if not (3 < s < L - 3) or abs(o) > half(s) - 0.04 or _inside_any(holes, frame, s, o, 1.08):
                break
            pts.append((s, o))
            if depth < 2 and rng.random() < 0.05:
                walk(s, o, ang + rng.choice([-1, 1]) * rng.uniform(0.5, 1.1), length * 0.4, width * 0.7, depth + 1)
        _strip(parts, frame, pts, width, 0.003, 0)

    for h in holes:
        for _ in range(rng.integers(2, 6)):
            t = rng.uniform(0, 2 * math.pi)
            u, v = h["a"] * 1.1 * math.cos(t), h["b"] * 1.1 * math.sin(t)
            ca, sa = math.cos(h["yaw_rel"]), math.sin(h["yaw_rel"])
            s0, o0 = h["s"] + u * ca - v * sa, h["o"] + u * sa + v * ca
            walk(s0, o0, math.atan2(o0 - h["o"], s0 - h["s"]), rng.uniform(0.4, 2.2) * (1 + h["depth"] * 5),
                 rng.uniform(0.008, 0.015))
    # Long cracks along the wheel tracks and the lane edges.
    for _ in range(26):
        s0 = rng.uniform(5, L - 5)
        o0 = rng.choice([-0.77, 0.77, -1.9, 1.9, 0.0]) + rng.normal(0, 0.08)
        walk(s0, o0, rng.choice([0.0, math.pi]) + rng.normal(0, 0.1), rng.uniform(2, 9), rng.uniform(0.006, 0.012))
    # Cracks across the lane.
    for s0 in np.arange(9, L - 9, 1)[::1]:
        if rng.random() < 0.08:
            o0 = -half(s0) + 0.05
            walk(s0, o0, math.pi / 2 + rng.normal(0, 0.1), rng.uniform(1.5, 4.4), rng.uniform(0.006, 0.011))
    # Crocodile cracking: a jittered net of cells 15-22 cm across.
    for _ in range(9):
        sc, oc = rng.uniform(15, L - 15), rng.uniform(-1.5, 1.5)
        ls, lo_ = rng.uniform(0.7, 1.4), rng.uniform(0.4, 0.8)
        cell = rng.uniform(0.15, 0.22)
        ns, no = int(2 * ls / cell) + 1, int(2 * lo_ / cell) + 1
        gs, go = np.meshgrid(np.linspace(-ls, ls, ns), np.linspace(-lo_, lo_, no), indexing="ij")
        gs = gs + rng.normal(0, cell * 0.2, gs.shape) + sc
        go = go + rng.normal(0, cell * 0.2, go.shape) + oc
        keep = (((gs - sc) / ls) ** 2 + ((go - oc) / lo_) ** 2 < 1)
        keep &= ~_inside_any(holes, frame, gs, go, 1.1) & (np.abs(go) < np.array([[half(x) for x in row] for row in gs]) - 0.05)
        for i in range(ns):
            for j in range(no):
                if not keep[i, j]:
                    continue
                for di, dj in ((1, 0), (0, 1)):
                    if i + di < ns and j + dj < no and keep[i + di, j + dj]:
                        _strip(parts, frame, [(gs[i, j], go[i, j]), (gs[i + di, j + dj], go[i + di, j + dj])],
                               rng.uniform(0.005, 0.01), 0.003, 0)
    return parts


def _patches(frame, holes, rng):
    """Patch repairs: rectangles of newer, darker asphalt 4 mm proud of the lane, their edges sealed with tar."""
    fill, seal = ps.Parts(), ps.Parts()
    L = frame.length
    done = []
    tries = 0
    while len(done) < 10 and tries < 500:
        tries += 1
        s0 = rng.uniform(12, L - 12)
        ls, lo_ = rng.uniform(0.7, 2.6), rng.uniform(0.6, 1.8)
        half = float(frame.at(s0)[4])
        o0 = rng.uniform(-half + lo_ / 2 + 0.1, half - lo_ / 2 - 0.1)
        ss = np.linspace(s0 - ls / 2, s0 + ls / 2, max(2, int(ls / 0.25) + 1))
        oo = np.linspace(o0 - lo_ / 2, o0 + lo_ / 2, max(2, int(lo_ / 0.25) + 1))
        if oo[0] < 0 < oo[-1]:
            oo = np.sort(np.append(oo, 0.0))  # follow the crown
        G_s, G_o = np.meshgrid(ss, oo, indexing="ij")
        if _inside_any(holes, frame, G_s, G_o, 1.4).any():
            continue
        if any(abs(s0 - q[0]) < (ls + q[1]) / 2 + 0.5 and abs(o0 - q[2]) < (lo_ + q[3]) / 2 + 0.3 for q in done):
            continue
        done.append((s0, ls, o0, lo_))
        p = frame.point(G_s, G_o)
        z = frame.z(G_s, G_o) + 0.004
        v = np.concatenate([p, z[..., None]], -1).reshape(-1, 3)
        import_faces = _grid_tris(len(ss), len(oo))
        fill.add(v, ps.orient_up(v, import_faces))
        corners = [(ss[0], oo[0]), (ss[-1], oo[0]), (ss[-1], oo[-1]), (ss[0], oo[-1]), (ss[0], oo[0])]
        for a, b in zip(corners[:-1], corners[1:]):
            n = 8
            line = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in np.linspace(0, 1, n)]
            _strip(seal, frame, line, 0.035, 0.005, 0)
    return fill, seal, done


def _grid_tris(rows, cols):
    i, j = np.meshgrid(np.arange(rows - 1), np.arange(cols - 1), indexing="ij")
    a = (i * cols + j).ravel()
    return np.vstack([np.column_stack([a, a + 1, a + cols + 1]), np.column_stack([a, a + cols + 1, a + cols])])


def _stone(parts, centre, size, rng, material=0, flat=0.6):
    """A small angular stone: an octahedron, squashed and jittered."""
    v = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float)
    v *= np.array([size, size * rng.uniform(0.5, 1.0), size * flat * rng.uniform(0.6, 1.0)]) / 2
    v += rng.normal(0, size * 0.08, v.shape)
    a = rng.uniform(0, 2 * math.pi)
    ca, sa = math.cos(a), math.sin(a)
    v = v @ np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]]).T + centre
    t = np.array([[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]])
    parts.add(v, ps.orient_out(v, t, np.asarray(centre, float)), material)


def _gravel(frame, holes, rng):
    """Loose stones on the potholes' floors, broken-off lumps of asphalt round their rims, and grit along the
    lane's edges. Drawn only: none stands more than 2.5 cm proud."""
    parts = ps.Parts()
    for h in holes:
        c, yaw = world_shape(frame, h)
        n = int(25 + 220 * h["a"] * h["b"])
        for _ in range(n):
            r = h["k"] * 0.92 * math.sqrt(rng.random())
            t = rng.uniform(0, 2 * math.pi)
            xy = _ell(h, c, yaw, r, t)
            s, o = frame.local(xy, h["s"])
            size = rng.uniform(0.012, 0.035)
            z = float(frame.z(s, o)) - h["depth"] + size * 0.15
            _stone(parts, (xy[0], xy[1], z), size, rng, 0)
        for _ in range(rng.integers(4, 12)):
            r = rng.uniform(1.06, 1.9)
            t = rng.uniform(0, 2 * math.pi)
            xy = _ell(h, c, yaw, r, t)
            s, o = frame.local(xy, h["s"])
            if abs(o) > float(frame.at(s)[4]) or _inside_any(holes, frame, s, o, 1.05):
                continue
            size = rng.uniform(0.03, 0.08)
            _stone(parts, (xy[0], xy[1], float(frame.z(s, o)) + 0.004), size, rng, 1, flat=0.35)
    L = frame.length
    for _ in range(900):
        s = rng.uniform(3, L - 3)
        side = rng.choice([-1, 1])
        half = float(frame.at(s)[4])
        o = side * (half - abs(rng.normal(0, 0.25)))
        xy = frame.point(s, o)
        size = rng.uniform(0.01, 0.03)
        _stone(parts, (xy[0], xy[1], float(frame.z(s, o)) + size * 0.1), size, rng, 0)
    return parts


def _ell(h, c, yaw, r, t):
    ca, sa = math.cos(yaw), math.sin(yaw)
    u, v = h["a"] * r * math.cos(t), h["b"] * r * math.sin(t)
    return np.array([c[0] + u * ca - v * sa, c[1] + u * sa + v * ca])


# ---------------------------------------------------------------- warning signs

def _sign(parts, coll, at, yaw, lines):
    """A red-bordered warning triangle (uneven road) on a post, with a plate under it. Local frame: X right,
    Z up, the face toward -Y. Materials: 0 metal, 1 red, 2 white, 3 black."""
    def put(v, t, m):
        parts.add(ps.place(v, yaw, at), t, m)

    post_h = 2.5
    v = np.array([[x, y, z] for z in (-0.4, post_h) for y in (-0.03, 0.03) for x in (-0.03, 0.03)])
    q = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
    tris = np.array([[a[0], a[1], a[2]] for a in q] + [[a[0], a[2], a[3]] for a in q])
    put(v, ps.orient_out(v, tris, np.array([0, 0, post_h / 2])), 0)
    side = 0.9
    cz = 2.05
    hgt = side * math.sqrt(3) / 2

    def tri(sz, y0, y1):
        h = sz * math.sqrt(3) / 2
        return ps.prism([(-sz / 2, cz - h / 3), (sz / 2, cz - h / 3), (0, cz + 2 * h / 3)], y0, y1)

    put(*tri(side, -0.04, -0.03), 0)  # the metal blank behind
    put(*tri(side - 0.01, -0.047, -0.04), 1)  # red border
    put(*tri(side * 0.68, -0.052, -0.047), 2)  # white field
    # The symbol: a road with two bumps, in black.
    xs = np.linspace(-0.17, 0.17, 25)
    base = cz - hgt / 3 + 0.12
    top = base + 0.03 + 0.08 * np.abs(np.sin((xs + 0.17) / 0.34 * 2 * math.pi)) ** 1.5
    for x0, x1, t0, t1 in zip(xs[:-1], xs[1:], top[:-1], top[1:]):
        put(*ps.prism([(x0, base), (x1, base), (x1, t1), (x0, t0)], -0.056, -0.052), 3)
    # The plate under it, with its text.
    pz = cz - hgt / 3 - 0.3
    put(*ps.prism([(-0.45, pz - 0.2), (0.45, pz - 0.2), (0.45, pz + 0.2), (-0.45, pz + 0.2)], -0.04, -0.03), 0)
    put(*ps.prism([(-0.44, pz - 0.19), (0.44, pz - 0.19), (0.44, pz + 0.19), (-0.44, pz + 0.19)], -0.047, -0.04), 2)
    for k, (body, size) in enumerate(lines):
        tv, tt, _ = ps.text_mesh(body, size, coll, y=-0.05)
        tv[:, 2] += pz + (0.08 if k == 0 else -0.09)
        put(tv, tt, 3)


def _signs(frame, coll):
    parts = ps.Parts()
    feats = []
    L = frame.length
    for s, side, toward in ((8.0, -1, 1), (L - 10.0, 1, -1)):
        _, _, t, left, half = frame.at(s)
        o = side * (float(half) + frame.sh + 0.7)
        xy = frame.point(s, o)
        z = float(frame.z(s, side * (float(half) + frame.sh))) - 0.05
        yaw = ps.facing_yaw(-toward * t)  # the face looks back at the traffic coming toward it
        _sign(parts, coll, (xy[0], xy[1], z), yaw, [("POTHOLES", 0.13), ("NEXT 250 m", 0.1)])
        feats.append({"kind": "solid", "zone": ZONE, "what": "sign post", "shape": "box",
                      "centre": [round(float(xy[0]), 3), round(float(xy[1]), 3), round(z + 1.25, 3)],
                      "size": [0.06, 0.06, 2.5], "yaw": round(float(yaw), 4)})
    return parts, feats


# ---------------------------------------------------------------- the challenge (TEST_DRIVE 6.4)

def challenge(ctx):
    """Reach the end with no bump stop hit, as fast as possible: a start gantry just before the first pothole
    (ENDS keeps the first 20 m clear) and a finish gantry just after the last, the board before the start."""
    L = ctx.by_name[ROAD].length
    gates = [ck.gate(ctx, ROAD, ENDS[0] - 2.0, "start"), ck.gate(ctx, ROAD, L - ENDS[1] - 2.0, "finish")]
    return ck.plan(ZONE, NAME, "Pothole lane", "no_bump_stop", {"timed": True, "max_bump_stop_hits": 0},
                   ROAD, gates, ck.board(ctx, ROAD, ENDS[0] - 8.0, extra=1.5))  # clear of the warning sign before it


# ---------------------------------------------------------------- build

def build(ctx):
    import bpy
    from .. import materials, scene
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    holes = design(frame)
    coll = ctx.coll("Potholes")
    mats = ctx.mats
    rng = np.random.default_rng(SEED + 1)

    # The lane: Poly Haven's road_damaged_2 is a rusty brown; greyed here so the lane reads as old asphalt.
    lane = ps.tinted(mats, "broken_asphalt", "WB_potholes_lane", (0.85, 0.85, 0.88), 0.0, saturation=0.35)
    shoulder = ps.tinted(mats, "dirt", "WB_potholes_shoulder", 1.0)
    edge = ps.tinted(mats, "broken_asphalt", "WB_potholes_edge", 0.45, 0.1, saturation=0.3)
    wall = ps.tinted(mats, "dirt", "WB_potholes_wall", (0.42, 0.4, 0.38), 0.1)
    floor = ps.tinted(mats, "gravel", "WB_potholes_floor", (0.5, 0.48, 0.45), 0.05)
    patch = ps.tinted(mats, "asphalt", "WB_potholes_patch", 0.75, 0.05)
    lump = ps.tinted(mats, "broken_asphalt", "WB_potholes_lump", 0.6, saturation=0.35)
    stone = ps.tinted(mats, "gravel", "WB_potholes_stone", 0.8)
    crack = materials.flat("WB_potholes_crack", (0.025, 0.023, 0.021), 0.85)
    tar = materials.flat("WB_potholes_tar", (0.02, 0.02, 0.021), 0.75)
    water = materials.flat("WB_potholes_water", (0.04, 0.034, 0.025), 0.2)
    metal = materials.flat("WB_potholes_sign_metal", (0.45, 0.46, 0.47), 0.4, metallic=0.8)
    red = materials.flat("WB_potholes_sign_red", (0.6, 0.03, 0.02), 0.35)
    white = materials.flat("WB_potholes_sign_white", (0.85, 0.85, 0.83), 0.35)
    black = materials.flat("WB_potholes_sign_black", (0.02, 0.02, 0.02), 0.4)

    # The lane's surface, rebuilt finer, with the potholes cut into it. roads.py's object is kept (its name,
    # collection and custom properties) and given the new mesh.
    rows = np.append(np.arange(0.0, frame.length, DS), frame.length)
    rib = ps.Ribbon(frame, rows, np.linspace(-1, 1, STEPS + 1))
    for h in holes:
        _cut(rib, frame, h)
    tris, mat_idx = rib.triangles(rib.cell_materials(0, 1))
    verts = rib.all_verts()
    tris = ps.orient_up(verts, tris)
    me = scene.make_mesh(f"road_{ROAD}", verts, tris, scene.loop_values(rib.all_uv(), tris), mat_idx)
    surface_mats = [lane, shoulder, edge, wall, floor]
    obj = bpy.data.objects.get(f"Road_{ROAD}")
    if obj is not None:
        ps.replace_mesh(obj, me, surface_mats)
    else:
        obj = scene.add_object(f"Road_{ROAD}", me, coll, surface_mats)
        obj["road"], obj["surface"], obj["zone"] = ROAD, road.surface, ZONE
    obj["potholes"] = len(holes)

    w = _water(frame, holes)
    if not w.empty():
        o = w.make("Potholes_water", coll, [water], smooth=True)
        o["drawn_only"] = True
        o["surface"] = "water"
    _edges(frame, holes, rng).make("Potholes_broken_edges", coll, [edge])["drawn_only"] = True
    cr = _cracks(frame, holes, None, rng)
    cr.make("Potholes_cracks", coll, [crack])["drawn_only"] = True
    fill, seal, _ = _patches(frame, holes, rng)
    fill.make("Potholes_patches", coll, [patch])["drawn_only"] = True
    seal.make("Potholes_patch_seals", coll, [tar])["drawn_only"] = True
    gr = _gravel(frame, holes, rng)
    gr.make("Potholes_gravel", coll, [stone, lump])["drawn_only"] = True
    sp, sign_feats = _signs(frame, coll)
    sp.make("Potholes_signs", coll, [metal, red, white, black])

    # An empty per pothole carrying its parameters as custom properties (section 3.6's naming), for review.
    feats = features(frame, holes)
    for f in feats:
        e = bpy.data.objects.new(f["id"], None)
        e.empty_display_type = "CIRCLE"
        e.empty_display_size = f["radii"][0]
        e.location = f["centre"]
        e.rotation_euler = (0, 0, f["yaw"])
        for key in ("radii", "depth", "floor_scale", "wall_deg", "water_depth"):
            e[key] = f[key]
        coll.objects.link(e)
    return feats + sign_feats + ck.build(ctx, challenge(ctx))


# ---------------------------------------------------------------- checks

def quarter_car(profile, speed, dt=5e-5):
    """Largest bump travel (m) of a front corner driven at `speed` (m/s) over a ground profile g(x) (x along the
    path, 0 at the pothole's centre). A quarter car with section 4's figures: 313 kg sprung (a front corner's
    share of 1010 kg, 62 % at the front), 38 kg unsprung, 30 kN/m spring, damper 1400 N.s/m bump and
    3800 rebound, a 200 kN/m tyre sampled at 7 points from -35° to +35° and pushed by the highest."""
    ms, mu, ks, kt, ct = 1010 * 0.62 / 2, 38.0, 30000.0, 200000.0, 150.0
    g = 9.81
    angles = np.radians(np.linspace(-35, 35, 7))
    sa, ca = TYRE_R * np.sin(angles), TYRE_R * np.cos(angles)
    zw0 = TYRE_R - (ms + mu) * g / kt
    zw, vw, zb, vb = zw0, 0.0, 0.0, 0.0
    x = -1.5
    most = 0.0
    prev = None
    while x < 1.5:
        pen = profile(x + sa) - (zw - ca)
        d = float(pen.max())
        dd = 0.0 if prev is None else (d - prev) / dt
        prev = d
        ft = kt * d + ct * dd if d > 0 else 0.0
        travel = (zw - zw0) - zb
        rate = vw - vb
        fs = ms * g + ks * travel + (1400.0 if rate > 0 else 3800.0) * rate
        if travel > 0.06:
            e = travel - 0.06
            # The rubber stop: zero at contact, 40 kN/m after 5 mm, 400 kN/m after 15 mm (section 4.3).
            if e < 0.005:
                fs += 4e6 * e * e
            elif e < 0.015:
                fs += 100 + 40000 * (e - 0.005) + 1.8e7 * (e - 0.005) ** 2
            else:
                fs += 100 + 400 + 1800 + 400000 * (e - 0.015)
        vb += (fs - ms * g) / ms * dt
        vw += (ft - fs - mu * g) / mu * dt
        zb += vb * dt
        zw += vw * dt
        x += speed * dt
        most = max(most, travel)
    return most


def _profile(h):
    """The ground along the lane's direction through a pothole's centre (relative to the road)."""
    ca, sa = math.cos(h["yaw_rel"]), math.sin(h["yaw_rel"])

    def g(x):
        x = np.asarray(x, float)
        u, v = x * ca, -x * sa
        return -depth_at(h, np.hypot(u / h["a"], v / h["b"]))
    return g


def checks(ctx, check):
    ck.checks(ctx, check, challenge(ctx))
    road = ctx.by_name[ROAD]
    frame = ps.Frame(road)
    holes = design(frame)
    n = len(holes)
    check(20 <= n <= 30, f"potholes: 20-30 potholes ({n})")
    across = np.array([2 * math.hypot(h["a"] * math.sin(h["yaw_rel"]), h["b"] * math.cos(h["yaw_rel"])) for h in holes])
    along = np.array([2 * math.hypot(h["a"] * math.cos(h["yaw_rel"]), h["b"] * math.sin(h["yaw_rel"])) for h in holes])
    check(across.min() >= 0.299 and across.max() <= 0.801,
          f"potholes: 0.3-0.8 m wide across the lane ({across.min():.2f}-{across.max():.2f} m)")
    check(along.max() <= 1.45, f"potholes: no longer than 1.4 m along it ({along.min():.2f}-{along.max():.2f} m)")
    d = np.array([h["depth"] for h in holes])
    check(d.min() >= 0.04 and d.max() <= 0.15, f"potholes: 4-15 cm deep ({100 * d.min():.1f}-{100 * d.max():.1f} cm)")
    walls = [h["wall"] for h in holes] + [math.degrees(math.atan(h["depth"] / (h["b"] * (1 - h["k"])))) for h in holes]
    check(min(walls) >= 45 and max(walls) <= 75, f"potholes: walls 45-75° ({min(walls):.0f}-{max(walls):.0f}°)")
    check(len({round(x, 2) for x in d}) > 8 and (d >= 0.1).sum() >= 4 and (d < 0.06).sum() >= 6,
          f"potholes: mixed depths ({(d >= 0.1).sum()} of 10 cm or more, {(d < 0.06).sum()} under 6 cm)")
    wet = sum(1 for h in holes if h["water"])
    check(3 <= wet < n / 2, f"potholes: standing water in some ({wet})")
    on_lane = all(abs(h["o"]) + h["a"] * OUTER < float(frame.at(h["s"])[4]) for h in holes)
    check(on_lane, "potholes: every pothole within the carriageway")
    # The bump stop lesson (section 3.2): a deep pothole reaches the stop at 40 km/h and at 15 km/h too.
    deep = [h for h in holes if h["depth"] >= 0.10]
    hit40 = [quarter_car(_profile(h), 40 / 3.6) for h in deep]
    hit15 = [quarter_car(_profile(h), 15 / 3.6) for h in deep]
    tracked = [h for h in deep if min(abs(h["o"] - TRACK / 2), abs(h["o"] + TRACK / 2)) < 0.3]
    check(sum(t >= 0.06 for t in hit40) >= 4,
          f"potholes: {sum(t >= 0.06 for t in hit40)} of the {len(deep)} deep ones reach the bump stop at 40 km/h "
          f"(bump travel {min(hit40) * 100:.1f}-{max(hit40) * 100:.1f} cm of 6)")
    # Slowly, the wheel drops right in and the climb out runs the strut out of travel: slowing down does not save
    # the stop, steering round the hole does (section 3.2, decided 2026-12-15).
    check(sum(t >= 0.06 for t in hit15) >= 4,
          f"potholes: {sum(t >= 0.06 for t in hit15)} of the {len(deep)} deep ones reach the bump stop at 15 km/h too "
          f"(bump travel {min(hit15) * 100:.1f}-{max(hit15) * 100:.1f} cm of 6)")
    check(len(tracked) >= 4, f"potholes: deep ones lie in the wheel tracks of a car down the middle ({len(tracked)})")
    # The patches fit the lane grid without overlapping (what the build does).
    rows = np.append(np.arange(0.0, frame.length, DS), frame.length)
    try:
        rib = ps.Ribbon(frame, rows, np.linspace(-1, 1, STEPS + 1))
        for h in holes:
            # _cut's grid work only (no bpy): reproduce it.
            c, yaw = world_shape(frame, h)
            st, ot = frame.local(ring_xy(h, c, yaw, OUTER), h["s"])
            i0, i1 = rib.row_of(st.min() - 0.06), rib.row_of(st.max() + 0.06) + 1
            offs = rib.offsets[i0:i1 + 1]
            js = [j for j in range(rib.first, rib.last + 1) if (offs[:, j] < ot.min() - 0.06).all()]
            je = [j for j in range(rib.first, rib.last + 1) if (offs[:, j] > ot.max() + 0.06).all()]
            assert js and je and not rib.cut[i0:i1, js[-1]:je[0]].any()
            rib.cut[i0:i1, js[-1]:je[0]] = True
        ok = True
    except AssertionError:
        ok = False
    check(ok, "potholes: each pothole's patch fits the lane's grid on its own")
