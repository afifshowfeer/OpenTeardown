"""Road meshes (world step 3): carriageways, shoulders, markings, junctions, pads, kerbs, pavements, and the
small things on a road: manhole covers, drain grates, road studs.

Every road is a ribbon along its centreline, one row per metre, with a crowned cross-section: the surface
falls by the camber from the centre to each edge, then a shoulder falls a little more and a skirt tucks
under the ground. UVs are in metres (u across, v along), so textures sit at their true size.
Tyre-scale shapes that the physics must also know (kerbs) are returned as features.
"""

import math

import numpy as np

from . import geom, layout, scene, surfaces

LIFT = 0.004  # paint sits this far above the surface
SKIRT = 0.35  # the edge skirt drops this far, out of sight under the ground
# Past the shoulder a verge apron rolls over and slopes down before the skirt, so a car that has left the road drives back
# up a short ramp: the ground beside a road sits up to 15 cm under the shoulder's edge, and a vertical lip that high
# stops a tyre. Where the land is higher the apron is under it (the surface is the higher of the two).
# (metres past the shoulder's edge, fall from it): src/world/terrainRoads.ts VERGE is the same.
VERGE = ((0.3, 0.045), (0.7, 0.17), (1.1, 0.33))
APRON = VERGE[-1][0]
SKIRT_W = 0.05
# A pavement's back edge slopes down straight.
BACK = (0.8, 0.28)
SIDE = len(VERGE) + 1  # columns of a ribbon past the edge of its shoulder, each side


def verge_offsets(edge):
    """The apron's and skirt's offsets outside a road edge (the shoulder's, or the carriageway's with none), as columns
    from right to left: (the right side's, the left side's)."""
    out = [edge + d for d, _ in VERGE] + [edge + APRON + SKIRT_W]
    return [-a for a in reversed(out)], out


def verge_z(z):
    """Heights of the apron and skirt columns (the outer SIDE each side) from the edge columns next to them."""
    falls = [f for _, f in VERGE] + [VERGE[-1][1] + SKIRT]
    for k, f in enumerate(falls):
        z[:, SIDE - 1 - k] = z[:, SIDE] - f
        z[:, k - SIDE] = z[:, -SIDE - 1] - f
    return z


PAD_NODES = ("yard_", "pad_")
# Breaks in an edge line, where traffic leaves the road: road name -> [(side, s from, s to)], side +1 = left of
# the road's direction. The ridge descent's escape lane (zone 7, wb/zones/mountain.py LANE_S) opens on the left.
EDGE_GAPS = {"ridge_descent": [(1, 503.0, 539.0)]}


# ---------------------------------------------------------------- cross-sections

def _surface_z(road, offset, half):
    """Height of the carriageway or shoulder at a lateral offset (+ to the left), per sample."""
    zc = road.z[:, None]
    o = np.abs(offset)
    cam = road.kind["camber"]
    carriage = zc - cam * np.minimum(o, half[:, None])
    beyond = np.maximum(o - half[:, None], 0)
    return carriage - np.where(beyond > 0, 0.02 + 0.04 * beyond, 0.0)


def _frame(road):
    t = road.tangents()
    left = np.column_stack([-t[:, 1], t[:, 0]])
    return t, left


def _junction_radius(node, roads_at):
    return max(r.kind["width"] / 2 + r.kind["shoulder"] for r in roads_at[node]) + 1.5


def _ribbon(road, offsets, zfun, lift=0.0, rows=None):
    """Vertices (rows x cols x 3) of a ribbon following the road at the given lateral offsets."""
    _, left = _frame(road)
    sel = slice(None) if rows is None else rows
    xy = road.xy[sel][:, None, :] + left[sel][:, None, :] * offsets[..., None]
    z = zfun(offsets) + lift
    return np.concatenate([xy, z[..., None]], axis=2)


# Road vertices this far inside a junction disc's rim sink under it: the disc, which leans towards every road
# leaving it, is the surface there (terrain.ts ignores a road inside its junction discs).
SINK_INSIDE = 1.2
SINK = 0.5


def carriageway(road, mats, coll, sink=()):
    """The road's ribbon. `sink`: (x, y, radius) of the junction discs at its ends."""
    half = road.width_at() / 2
    sh = road.kind["shoulder"]
    n = len(road.xy)
    # Columns, right to left: skirt, shoulder edge, carriageway edge, then every ~0.5 m across, mirrored.
    steps = max(4, int(math.ceil(road.kind["width"] / 0.5)))
    unit = np.linspace(-1, 1, steps + 1)
    offsets = half[:, None] * unit[None, :]
    if sh > 0:
        edge = (half + sh)[:, None]
        offsets = np.hstack([-edge, offsets, edge])
    lo_cols, hi_cols = verge_offsets((half + sh)[:, None])
    offsets = np.hstack(lo_cols + [offsets] + hi_cols)
    z = verge_z(_surface_z(road, offsets, half))
    _, left = _frame(road)
    xy = road.xy[:, None, :] + left[:, None, :] * offsets[..., None]
    for jx, jy, jr in sink:
        inside = jr - np.hypot(xy[..., 0] - jx, xy[..., 1] - jy)
        # The verge of one road runs under the disc where another road leaves it: gently down from the rim on.
        z[:, :SIDE] -= 0.08 * np.maximum(inside[:, :SIDE], 0)
        z[:, -SIDE:] -= 0.08 * np.maximum(inside[:, -SIDE:], 0)
        z[inside > SINK_INSIDE] -= SINK
    verts = np.concatenate([xy, z[..., None]], axis=2).reshape(-1, 3)
    cols = offsets.shape[1]
    faces = scene.grid_faces(n, cols, flip=True)
    uv = np.column_stack([offsets.ravel(), np.repeat(road.s, cols)])
    # Material per face: carriageway between the carriageway edges, shoulder outside them.
    col = np.tile(np.arange(cols - 1), n - 1)
    lo, hi = (SIDE, cols - 1 - SIDE) if sh == 0 else (SIDE + 1, cols - 2 - SIDE)
    on_road = (col >= lo) & (col < hi)
    mat_index = np.where(on_road, 0, 1)
    surface = road.surface
    shoulder = surfaces.SHOULDER.get(surface, "dirt")
    me = scene.make_mesh(f"road_{road.name}", verts, faces, scene.loop_values(uv, faces), mat_index)
    if sh > 0:  # how far into the next material each point is (materials._ragged_edges): verge, shoulder, grass
        past = np.abs(offsets) - half[:, None]
        edge = np.stack([np.clip((past - sh + 0.5) / 0.6, 0, 1), np.clip((past + 0.5) / 0.6, 0, 1),
                         np.clip((past - sh + 0.1) / 1.0, 0, 1), np.ones_like(past)], axis=-1)
        scene.point_color(me, "wb_edge", edge.reshape(-1, 4))
    obj = scene.add_object(f"Road_{road.name}", me, coll, [mats[surface], mats[shoulder]])
    obj["road"] = road.name
    obj["surface"] = surface
    obj["zone"] = road.zone or 0
    return obj


# ---------------------------------------------------------------- markings

def _strips(road, offset, width, mask, half):
    """Quads of a painted strip at an offset (a number, or one per sample), over the samples where `mask` is set."""
    centre = np.broadcast_to(np.asarray(offset, float), (len(road.xy),))
    offsets = np.column_stack([centre - width / 2, centre + width / 2])
    zfun = lambda o: _surface_z(road, o, half)
    v = _ribbon(road, offsets, zfun, lift=LIFT)
    verts, faces, uvs = [], [], []
    base = 0
    for i in np.nonzero(mask[:-1] & mask[1:])[0]:
        quad = np.array([v[i, 1], v[i, 0], v[i + 1, 0], v[i + 1, 1]])
        verts.append(quad)
        faces.append([base, base + 1, base + 2, base + 3])
        o0, o1 = offsets[i]
        uvs.append([[o1, road.s[i]], [o0, road.s[i]], [o0, road.s[i + 1]], [o1, road.s[i + 1]]])
        base += 4
    return verts, faces, uvs


def markings(road, near_junction, coll, mats):
    """Edge lines and a centre line: dashed, or solid where the road bends too tightly to see past."""
    kind = road.spec["kind"]
    if road.surface not in ("asphalt", "asphalt_worn"):
        return None
    half = road.width_at() / 2
    radius = geom.curvature_radius(road.xy)
    # Smooth the radius so a short straight between bends does not flicker between solid and dashed.
    tight = np.convolve((radius < 90).astype(float), np.ones(25) / 25, mode="same") > 0.2
    free = ~near_junction
    verts, faces, uvs = [], [], []

    def add(parts):
        v, f, u = parts
        base = sum(len(x) for x in verts)
        verts.extend(v)
        faces.extend([[i + base for i in face] for face in f])
        uvs.extend(u)

    if kind != "street":
        for side in (-1, 1):
            # Each edge line 0.3 m in from the edge, 0.12 m wide (0.2 on the long straight).
            w = 0.2 if kind == "straight" else 0.12
            keep = free.copy()
            for gap_side, s0, s1 in EDGE_GAPS.get(road.name, ()):
                if gap_side == side:
                    keep &= (road.s < s0) | (road.s > s1)
            add(_strips(road, side * (half - 0.3), w, keep, half))
    dash, gap = (6.0, 12.0) if kind == "straight" else (3.0, 6.0)
    dashed = ((road.s % (dash + gap)) < dash)
    centre_w = 0.12
    if kind == "street":
        add(_strips(road, 0.0, centre_w, free & dashed, half))
    else:
        add(_strips(road, 0.0, centre_w, free & (dashed | tight), half))
        # Double line on blind bends: a second solid line beside the first.
        add(_strips(road, 0.22, centre_w, free & tight, half))
    if not verts:
        return None
    v = np.concatenate(verts)
    f = np.array(faces)
    u = np.concatenate(uvs)
    me = scene.make_mesh(f"lines_{road.name}", v, f, u, smooth=False)
    return scene.add_object(f"Lines_{road.name}", me, coll, [mats["line_white"]])


# ---------------------------------------------------------------- junctions and pads

# Junction discs take the surface of the roads that leave them. Each leg gives a point that road's own surface as
# if the road ran straight on from the node: its centre-line rise at the point's distance along the leg's direction,
# less its camber across (as _surface_z, without the shoulder's 2 cm lip). Across a leg's own width (half-width plus
# shoulder, seen from the centre: atan(hw / r)) the disc follows that leg; between legs the weights are
# 1 / (e^2 + LEG_EPS^2), e = the angle past the leg's edge, so the change is spread over the gap.
# src/world/terrain.ts does the same.
LEG_EPS = 0.05


def junction_legs(name, roads_at, nodes, radius):
    """Each road leaving junction `name`: (direction, distances from the node along it, rise from the node,
    half-width plus shoulder, half-width, camber)."""
    legs = []
    for r in roads_at[name]:
        for end, flip in ((r.spec["from"], False), (r.spec["to"], True)):
            if end != name:
                continue
            xy, z = (r.xy[::-1], r.z[::-1]) if flip else (r.xy, r.z)
            d = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
            k = min(int(np.searchsorted(d, radius)), len(d) - 1)
            ang = math.atan2(xy[k, 1] - xy[0, 1], xy[k, 0] - xy[0, 0])
            keep = d <= radius + 2.0
            half = float(r.width_at()[-1 if flip else 0]) / 2
            legs.append((ang, d[keep], z[keep] - z[0], half + float(r.kind["shoulder"]), half, float(r.kind["camber"])))
    return legs


# Inside this radius a leg's angular width shrinks towards the centre (in proportion to r): left at atan(hw / r) it
# would widen towards 90 degrees and squeeze the change between two legs into a few centimetres (a kink at the centre).
# Shrunk, the change spreads over the whole gap between the legs.
LEG_HOLD = SINK_INSIDE + 1.0  # metres inside the rim


def leg_rise(legs, rr, aa, rfull=0.0):
    """The disc's height above its node at radius rr and direction aa (arrays), blended from the legs; a leg's
    angular width shrinks towards the centre below radius `rfull`."""
    num = np.zeros_like(rr)
    den = np.full_like(rr, 1e-9)
    for ang, d, dz, hw, half, cam in legs:
        off = np.abs((aa - ang + math.pi) % (2 * math.pi) - math.pi)
        width = np.arctan2(hw, np.maximum(rr, rfull)) * (np.minimum(rr / rfull, 1.0) if rfull > 0 else 1.0)
        e = np.maximum(off - width, 0.0)
        w = 1.0 / (e * e + LEG_EPS * LEG_EPS)
        along = np.maximum(rr * np.cos(aa - ang), 0.0)
        lat = np.abs(rr * np.sin(aa - ang))
        h = np.interp(along, d, dz) - cam * np.minimum(lat, half) - 0.04 * np.maximum(lat - half, 0.0)
        num += w * h
        den += w
    return num / den


def disc(name, centre, z, radius, mats, material, coll, crown=0.02, rings=8, segments=48, legs=()):
    """A round patch where roads meet, falling gently from its middle (as the roads' camber does) and leaning
    towards each road leaving it (`legs`, from junction_legs), so a steep road meets its rim without a step."""
    cx, cy = centre
    r = np.linspace(0, radius, rings + 1)
    a = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    rr, aa = np.meshgrid(r[1:], a, indexing="ij")
    x = cx + rr * np.cos(aa)
    y = cy + rr * np.sin(aa)
    zz = z + LIFT * 0.5 - crown * rr + (leg_rise(legs, rr, aa, radius - LEG_HOLD) if legs else 0.0)
    verts = np.vstack([[cx, cy, z + LIFT * 0.5], np.column_stack([x.ravel(), y.ravel(), zz.ravel()])])
    # Skirt ring below the outer edge.
    outer = verts[-segments:].copy()
    outer[:, 2] -= SKIRT
    verts = np.vstack([verts, outer])
    faces = []
    for j in range(segments):
        faces.append([0, 1 + j, 1 + (j + 1) % segments, 1 + (j + 1) % segments])
    for ring in range(rings):
        for j in range(segments):
            a0 = 1 + ring * segments + j
            a1 = 1 + ring * segments + (j + 1) % segments
            faces.append([a0, a0 + segments, a1 + segments, a1])
    faces = np.array(faces)
    uv = verts[:, :2] - np.array([cx, cy])
    me = scene.make_mesh(name, verts, faces, scene.loop_values(uv, faces))
    # The rim is a sharp edge: smoothed into the skirt under it, the disc's last ring would be shaded as a slope.
    ends = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get("vertices", ends)
    rim = ((ends >= len(verts) - 2 * segments) & (ends < len(verts) - segments)).reshape(-1, 2).all(1)
    me.edges.foreach_set("use_edge_sharp", rim)
    return scene.add_object(name, me, coll, [mats[material]])


def pad(spec, mats, coll):
    """The flat areas: the workshop yard's concrete, the skid pad's asphalt."""
    cx, cy = spec["centre"]
    z = spec["z"] + LIFT
    if "rect" in spec:
        w, d = spec["rect"]
        nx, ny = int(w) + 1, int(d) + 1
        xs = np.linspace(cx - w / 2, cx + w / 2, nx)
        ys = np.linspace(cy - d / 2, cy + d / 2, ny)
        X, Y = np.meshgrid(xs, ys)
        # A slight fall from the middle line so rain runs off: 0.5 %.
        Z = z - 0.005 * np.abs(Y - cy)
        verts = np.column_stack([X.ravel(), Y.ravel(), Z.ravel()])
        faces = scene.grid_faces(ny, nx)
        uv = verts[:, :2] - np.array([cx - w / 2, cy - d / 2])
        me = scene.make_mesh(spec["name"], verts, faces, scene.loop_values(uv, faces))
        obj = scene.add_object(f"Pad_{spec['name']}", me, coll, [mats[spec["surface"]]])
        # A kerbed edge round the slab, hiding where it meets the ground.
        edge = np.array([[cx - w / 2, cy - d / 2], [cx + w / 2, cy - d / 2], [cx + w / 2, cy + d / 2], [cx - w / 2, cy + d / 2]])
        sk = []
        for i in range(4):
            a, b = edge[i], edge[(i + 1) % 4]
            sk.append([[*a, z - 0.005 * abs(a[1] - cy)], [*b, z - 0.005 * abs(b[1] - cy)],
                       [*b, z - SKIRT], [*a, z - SKIRT]])
        sv = np.array(sk).reshape(-1, 3)
        sf = np.arange(16).reshape(4, 4)
        me2 = scene.make_mesh(spec["name"] + "_edge", sv, sf, smooth=False)
        scene.add_object(f"Pad_{spec['name']}_edge", me2, coll, [mats[spec["surface"]]])
        return obj
    return disc(f"Pad_{spec['name']}", (cx, cy), spec["z"], spec["circle"], mats, spec["surface"], coll, crown=0.0,
                rings=24, segments=128)


# ---------------------------------------------------------------- kerbs and pavements

def _kerb_mesh(road, rows, side, half, height, width, chamfer, extra_top=0.0):
    """A kerb along the road edge on one side (+1 left, -1 right) over consecutive rows: the face toward
    the road chamfered at 45°, then the top. Returns verts (rows x 5 x 3)."""
    o_edge = side * half[rows]
    _, left = _frame(road)
    xy0 = road.xy[rows]
    l = left[rows]
    zc = road.z[rows] - road.kind["camber"] * half[rows]
    prof = [(0.0, 0.0), (chamfer, height), (width, height), (width + extra_top, height)]
    if extra_top > 0:  # a pavement: its back edge slopes down like a road's verge
        prof.append((width + extra_top + BACK[0], height - BACK[1]))
        prof.append((width + extra_top + BACK[0], height - BACK[1] - SKIRT))
    else:
        prof.append((width + extra_top, -SKIRT))
    verts = np.zeros((len(rows), len(prof), 3))
    for k, (o, h) in enumerate(prof):
        off = o_edge + side * o
        verts[:, k, :2] = xy0 + l * off[:, None]
        verts[:, k, 2] = zc + h
    return verts


def hairpin_kerbs(road, mats, coll):
    """Red and white kerbs on the inside of each hairpin: 12 cm high, 45° toward the road, 30 cm wide."""
    if road.piece is None:
        return [], None
    half = road.width_at() / 2
    t, _ = _frame(road)
    features = []
    verts_all, faces_all, mats_all = [], [], []
    hair = road.piece % 2 == 1
    idx = np.nonzero(hair)[0]
    groups = np.split(idx, np.nonzero(np.diff(idx) > 1)[0] + 1)
    for g in groups:
        if len(g) < 4:
            continue
        rows = np.arange(max(g[0] - 3, 0), min(g[-1] + 4, len(road.xy)))
        # The inside of the bend: left if the road turns left.
        side = 1 if np.mean(np.cross(t[rows[:-1]], t[rows[1:]])) > 0 else -1
        v = _kerb_mesh(road, rows, side, half, 0.12, 0.30, 0.12)
        n, k = v.shape[0], v.shape[1]
        base = sum(len(x) for x in verts_all)
        verts_all.append(v.reshape(-1, 3))
        f = scene.grid_faces(n, k, flip=(side > 0)) + base
        faces_all.append(f)
        # Alternate red and white every metre along.
        row_of_face = np.repeat(np.arange(n - 1), k - 1)
        mats_all.append(((road.s[rows][row_of_face] // 1.0) % 2).astype(int))
        features.append({
            "type": "kerb", "road": road.name, "side": "left" if side > 0 else "right",
            "height": 0.12, "width": 0.30, "chamfer_deg": 45,
            "points": np.round(v[:, 0, :], 3).tolist(),
        })
    if not verts_all:
        return [], None
    me = scene.make_mesh(f"kerbs_{road.name}", np.vstack(verts_all), np.vstack(faces_all),
                         material_index=np.concatenate(mats_all), smooth=False)
    obj = scene.add_object(f"Kerbs_{road.name}", me, coll, [mats["kerb_red"], mats["kerb_white"]])
    return features, obj


def street_edges(road, near_junction, mats, coll):
    """Town streets: a 12 cm stone kerb and a 2.4 m pavement on each side, stopping short of the junctions."""
    half = road.width_at() / 2
    free = ~near_junction
    verts_all, faces_all, mats_all, features = [], [], [], []
    for side in (-1, 1):
        rows = np.nonzero(free)[0]
        if len(rows) < 2:
            continue
        v = _kerb_mesh(road, rows, side, half, 0.12, 0.15, 0.02, extra_top=2.4)
        n, k = v.shape[:2]
        # Pavement falls 2 % toward the road, so its outer edge is a little higher.
        v[:, 3:, 2] += 0.048
        base = sum(len(x) for x in verts_all)
        verts_all.append(v.reshape(-1, 3))
        faces_all.append(scene.grid_faces(n, k, flip=(side > 0)) + base)
        col = np.tile(np.arange(k - 1), n - 1)
        mats_all.append(np.where(col == 2, 1, 0))  # the wide top strip is pavement, the rest kerb stone
        features.append({"type": "kerb", "road": road.name, "side": "left" if side > 0 else "right",
                         "height": 0.12, "width": 0.15, "chamfer_deg": 80,
                         "points": np.round(v[:, 0, :], 3).tolist()})
    if not verts_all:
        return [], None
    v = np.vstack(verts_all)
    f = np.vstack(faces_all)
    uv = scene.loop_values(v[:, :2], f)
    me = scene.make_mesh(f"street_edges_{road.name}", v, f, uv, np.concatenate(mats_all), smooth=False)
    obj = scene.add_object(f"Pavement_{road.name}", me, coll, [mats["kerb_stone"], mats["pavement"]])
    return features, obj


# ---------------------------------------------------------------- small things on the road

def _boxes(centres, size, yaw):
    """Merged box meshes: centres (N x 3, bottom centre), size (sx, sy, sz), yaw per box."""
    sx, sy, sz = size
    corners = np.array([[-sx, -sy, 0], [sx, -sy, 0], [sx, sy, 0], [-sx, sy, 0],
                        [-sx, -sy, sz], [sx, -sy, sz], [sx, sy, sz], [-sx, sy, sz]]) * [0.5, 0.5, 1]
    quads = np.array([[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]])
    verts, faces = [], []
    for i, (c, a) in enumerate(zip(centres, yaw)):
        ca, sa = math.cos(a), math.sin(a)
        rot = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
        verts.append(corners @ rot.T + c)
        faces.append(quads + 8 * i)
    return np.vstack(verts), np.vstack(faces)


def _discs(centres, radius, height, segments=20):
    a = np.linspace(0, 2 * math.pi, segments, endpoint=False)
    ring = np.column_stack([np.cos(a) * radius, np.sin(a) * radius])
    verts, faces = [], []
    for i, c in enumerate(centres):
        top = np.column_stack([ring + c[:2], np.full(segments, c[2] + height)])
        bot = np.column_stack([ring + c[:2], np.full(segments, c[2] - 0.05)])
        base = i * (2 * segments + 1)
        verts.append(np.vstack([[c[0], c[1], c[2] + height], top, bot]))
        for j in range(segments):
            j1 = (j + 1) % segments
            faces.append([base, base + 1 + j, base + 1 + j1, base + 1 + j1])
            faces.append([base + 1 + j, base + 1 + segments + j, base + 1 + segments + j1, base + 1 + j1])
    return np.vstack(verts), np.array(faces)


def road_furniture(road, near_junction, mats, coll):
    """Manhole covers and drain grates in the town; road studs along the centre of the faster roads."""
    half = road.width_at() / 2
    t, left = _frame(road)
    kind = road.spec["kind"]
    objs = []
    free = ~near_junction
    if kind == "street":
        rows = [i for i in range(10, len(road.s) - 10, 30) if free[i]]
        if rows:
            rows = np.array(rows)
            side = np.where(np.arange(len(rows)) % 2 == 0, 1.3, -1.3)
            c = road.xy[rows] + left[rows] * side[:, None]
            z = road.z[rows] - road.kind["camber"] * 1.3 + 0.002
            v, f = _discs(np.column_stack([c, z]), 0.33, 0.0)
            objs.append(scene.add_object(f"Manholes_{road.name}", scene.make_mesh(f"manholes_{road.name}", v, f, smooth=False), coll, [mats["iron"]]))
        rows = np.array([i for i in range(5, len(road.s) - 5, 20) if free[i]])
        if len(rows):
            cs = []
            yaw = []
            for side in (-1, 1):
                c = road.xy[rows] + left[rows] * (side * (half[rows] - 0.25))[:, None]
                z = road.z[rows] - road.kind["camber"] * (half[rows] - 0.25) - 0.01
                cs.append(np.column_stack([c, z]))
                yaw.append(np.arctan2(t[rows, 1], t[rows, 0]))
            v, f = _boxes(np.vstack(cs), (0.5, 0.35, 0.012), np.concatenate(yaw))
            objs.append(scene.add_object(f"Drains_{road.name}", scene.make_mesh(f"drains_{road.name}", v, f, smooth=False), coll, [mats["iron"]]))
    if kind in ("mountain", "straight", "road") and road.surface.startswith("asphalt"):
        rows = np.array([i for i in range(9, len(road.s) - 9, 18) if free[i]])
        if len(rows):
            c = np.column_stack([road.xy[rows], road.z[rows] + 0.0])
            v, f = _boxes(c, (0.10, 0.10, 0.018), np.arctan2(t[rows, 1], t[rows, 0]))
            objs.append(scene.add_object(f"Studs_{road.name}", scene.make_mesh(f"studs_{road.name}", v, f, smooth=False), coll, [mats["stud"]]))
    return objs


# ---------------------------------------------------------------- the whole network

def build(roads, nodes, mats):
    """Builds every road object. Returns the features the physics must know about."""
    root = scene.collection("WB_Roads")
    c_road = scene.collection("WB_Roads_Surface", root)
    c_lines = scene.collection("WB_Roads_Markings", root)
    c_junc = scene.collection("WB_Roads_Junctions", root)
    c_kerb = scene.collection("WB_Roads_Kerbs", root)
    c_furn = scene.collection("WB_Roads_Furniture", root)

    roads_at = {}
    for r in roads:
        roads_at.setdefault(r.spec["from"], []).append(r)
        roads_at.setdefault(r.spec["to"], []).append(r)
    junctions = {name: rs for name, rs in roads_at.items() if len(rs) >= 2 and not name.startswith(PAD_NODES)}
    radius = {name: _junction_radius(name, roads_at) for name in junctions}

    features = []
    for r in roads:
        # Samples close to a junction (or a pad gate) get no paint, kerbs or furniture.
        near = np.zeros(len(r.xy), bool)
        for end in (r.spec["from"], r.spec["to"]):
            x, y, _ = nodes[end]
            rad = radius.get(end, 4.0 if end.startswith(PAD_NODES) else 0.0)
            near |= np.hypot(r.xy[:, 0] - x, r.xy[:, 1] - y) < rad
        sink = [(*nodes[end][:2], radius[end]) for end in {r.spec["from"], r.spec["to"]} if end in radius]
        carriageway(r, mats, c_road, sink)
        markings(r, near, c_lines, mats)
        f, _ = hairpin_kerbs(r, mats, c_kerb)
        features += f
        if r.spec["kind"] == "street":
            f, _ = street_edges(r, near, mats, c_kerb)
            features += f
        road_furniture(r, near, mats, c_furn)

    for name, rs in junctions.items():
        x, y, z = nodes[name]
        surface = "asphalt_worn" if any(r.surface == "asphalt_worn" for r in rs) else (
            "dirt" if all(r.surface in ("dirt", "gravel") for r in rs) else "asphalt")
        # Fine enough to follow the legs' crowns and the blend between them: 2.5 degrees, 12 rings.
        disc(f"Junction_{name}", (x, y), z, radius[name], mats, surface, c_junc, crown=0.0, rings=12, segments=144,
             legs=junction_legs(name, roads_at, nodes, radius[name]))
    for spec in layout.PADS:
        pad(spec, mats, c_junc)
    return features
