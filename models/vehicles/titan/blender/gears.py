"""Gear shapes for the Titan's insides (task 13, phases 3 and 4), in the truck's frame (X left, Y up, Z forward).

Every gear is drawn in place with a tooth's centre at a known angle (`phase`), and `mesh_phase` gives the angle its partner needs
so that their teeth interleave with both at rest. The page turns each gear by its tooth counts from there (extras `by`, read by
src/scene/trains.ts), so teeth that mesh at rest mesh for ever.

Angles about Z are measured from +X towards +Y, about X from +Y towards +Z: the way a positive turn about that axis goes.
"""

import math

import bmesh

import shapes as S

TAU = 2 * math.pi


def mesh_phase(c1, n1, phase1, c2, n2):
    """The tooth phase of gear 2 (centre c2) that meshes with gear 1 (centre c1, a tooth's centre at `phase1`)."""
    a = math.atan2(c2[1] - c1[1], c2[0] - c1[0])
    return a + math.pi - (phase1 - a) * n1 / n2 - math.pi / n2


def ring_phase(c_ring, n_ring, c_planet, n_planet, phase_planet):
    """The phase of an internal ring's teeth that meshes with a planet inside it."""
    a = math.atan2(c_planet[1] - c_ring[1], c_planet[0] - c_ring[0])
    return a + (phase_planet - a) * n_planet / n_ring + math.pi / n_ring


def _place(axis, at):
    """Maps (radius, angle, along) about a truck axis through `at` to a Blender vertex."""
    if axis == "Z":
        return lambda r, a, w: S.T(at[0] + r * math.cos(a), at[1] + r * math.sin(a), at[2] + w)
    return lambda r, a, w: S.T(at[0] + w, at[1] + r * math.cos(a), at[2] + r * math.sin(a))


def _done(tmp, bm):
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces[:])
    return S.join(bm, tmp) if bm is not None else tmp


def _bridge(bm, a, b):
    n = len(a)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))


# A tooth's flank as (share of a pitch from its centre, height in modules from the pitch circle): 20° straight flanks.
FLANK = [(-0.385, -1.2), (-0.14, 1.0), (0.14, 1.0), (0.385, -1.2)]


def spur(at, teeth, module, width, phase=0.0, bore=0.02, axis="Z", hub=None, web=True, bm=None):
    """A spur gear centred on `at`: `teeth` teeth, one centred at `phase`; a rim, a thinner web when there is room, a hub
    round the `bore`. `hub` is the hub's radius (default a little over the bore)."""
    P = _place(axis, at)
    tmp = bmesh.new()
    r = teeth * module / 2
    step = TAU / teeth
    half = width / 2
    ends = []
    for w in (-half, half):
        ends.append([tmp.verts.new(P(r + h * module, phase + (k + u) * step, w)) for k in range(teeth) for u, h in FLANK])
    _bridge(tmp, ends[0], ends[1])
    rim = r - 2.6 * module
    hub = hub or min(rim, bore * 1.55)
    # Profile from the rim in to the bore on one face, along the bore, and back: every ring has a vertex a tooth.
    if web and rim - hub > 3 * module:
        side = [(rim, half), (rim - 0.6 * module, half * 0.5), (hub + 0.6 * module, half * 0.5), (hub, half), (bore, half)]
    else:
        side = [(max(rim, bore * 1.05), half), (bore, half)]
    rings = [[tmp.verts.new(P(rr, phase + (k + 0.5) * step, s * w)) for k in range(teeth)] for s in (1, -1) for rr, w in side]
    m = len(side)
    for f, first, face in ((0, 0, ends[1]), (1, m, ends[0])):
        inner = rings[first]
        for k in range(teeth):  # from the four points of tooth k to the rim's points either side of it
            q = face[4 * k:4 * k + 4]
            tmp.faces.new((q[0], q[1], q[2], q[3], inner[k], inner[k - 1]))
            tmp.faces.new((q[3], face[(4 * k + 4) % (4 * teeth)], inner[k]))
        for j in range(m - 1):
            _bridge(tmp, rings[first + j], rings[first + j + 1])
    _bridge(tmp, rings[m - 1], rings[2 * m - 1])
    return _done(tmp, bm)


def ring(at, teeth, module, width, outer, phase=0.0, axis="Z", bm=None):
    """An internal ring gear: teeth pointing in, `outer` its outside radius."""
    P = _place(axis, at)
    tmp = bmesh.new()
    r, step, half = teeth * module / 2, TAU / teeth, width / 2
    inn, out = [], []
    for w in (-half, half):
        inn.append([tmp.verts.new(P(r - h * module, phase + (k + u) * step, w)) for k in range(teeth) for u, h in FLANK])
        out.append([tmp.verts.new(P(outer, phase + (k + 0.5) * step, w)) for k in range(teeth)])
    _bridge(tmp, inn[0], inn[1])
    _bridge(tmp, out[0], out[1])
    for i, o in zip(inn, out):
        for k in range(teeth):
            q = i[4 * k:4 * k + 4]
            tmp.faces.new((q[0], q[1], q[2], q[3], o[k], o[k - 1]))
            tmp.faces.new((q[3], i[(4 * k + 4) % (4 * teeth)], o[k]))
    return _done(tmp, bm)


def bevel(place, teeth, r_in, r_out, slope, module, phase=0.0, spiral=0.0, back=0.02, bore=0.02, bm=None):
    """A bevel gear whose pitch cone rises `slope` along its axis for each metre of radius (its teeth face down the axis,
    towards the cone's point). `place(r, angle, along)` puts a point; `back` is the blank's depth behind the teeth at r_out;
    `spiral` how far, rad, a tooth's outer end runs ahead of its inner."""
    tmp = bmesh.new()
    step, n = TAU / teeth, math.hypot(1, slope)
    rows = []
    levels = 5 if spiral else 2
    for j in range(levels):
        t = j / (levels - 1)
        r = r_in + (r_out - r_in) * t
        m = module * r / r_out
        row = []
        for k in range(teeth):
            for u, h in FLANK:
                # Heights stand off the cone, towards its point.
                rr, w = r + h * m * slope / n, slope * r - h * m / n
                row.append(tmp.verts.new(place(rr, phase + (k + u) * step + spiral * (t - 0.5), w)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        _bridge(tmp, a, b)
    # The blank behind: from the outer ends back and in to the bore, and up to the inner ends.
    far = slope * r_out + back
    prof = [(r_out, far), (max(bore, r_in * 0.8), far), (bore, far), (bore, slope * r_in + 0.2 * back)]
    rings = [[tmp.verts.new(place(rr, phase + (k + 0.5) * step, w)) for k in range(teeth)] for rr, w in prof]
    for a, b in zip(rings, rings[1:]):
        _bridge(tmp, a, b)
    for row, rg in ((rows[-1], rings[0]), (rows[0], rings[-1])):
        for k in range(teeth):
            q = row[4 * k:4 * k + 4]
            tmp.faces.new((q[0], q[1], q[2], q[3], rg[k], rg[k - 1]))
            tmp.faces.new((q[3], row[(4 * k + 4) % (4 * teeth)], rg[k]))
    bmesh.ops.dissolve_degenerate(tmp, dist=1e-6, edges=tmp.edges[:])
    return _done(tmp, bm)


def about_x(at, sense=1):
    """`place` for a gear about X through `at`, its cone opening along +X (sense 1) or −X (−1)."""
    return lambda r, a, w: S.T(at[0] + sense * w, at[1] + r * math.cos(a), at[2] + r * math.sin(a))


def about_z(at, sense=1):
    """`place` for a gear about Z through `at`, its cone opening along +Z (sense 1) or −Z (−1)."""
    return lambda r, a, w: S.T(at[0] + r * math.cos(a), at[1] + r * math.sin(a), at[2] + sense * w)


def about_dir(at, d, u, v):
    """`place` for a gear about direction `d` through `at` (its cone opening along d), angles from `u` towards `v`."""
    return lambda r, a, w: S.T(*(at[i] + r * (math.cos(a) * u[i] + math.sin(a) * v[i]) + w * d[i] for i in range(3)))


def splined(at, r, length, teeth, axis="Z", depth=0.0035, phase=0.0, bm=None):
    """A splined length of shaft."""
    P = _place(axis, at)
    tmp = bmesh.new()
    step = TAU / teeth
    ends = [[tmp.verts.new(P(r - (depth if u in (0, 3) else 0), phase + (k + f) * step, w)) for k in range(teeth) for u, f in ((0, -0.3), (1, -0.2), (2, 0.2), (3, 0.3))]
            for w in (-length / 2, length / 2)]
    _bridge(tmp, *ends)
    tmp.faces.new(ends[0])
    tmp.faces.new(list(reversed(ends[1])))
    return _done(tmp, bm)


def collar(at, r_in, r_out, width, groove=True, axis="Z", bm=None):
    """A sliding collar: a sleeve with a groove round its middle for the fork."""
    a = (0, 0, 1) if axis == "Z" else (1, 0, 0)
    h, g = width / 2, width * 0.17
    prof = [(r_in, -h), (r_out - 0.003, -h), (r_out, -h + 0.003)]
    if groove:
        prof += [(r_out, -g), (r_out - 0.007, -g), (r_out - 0.007, g), (r_out, g)]
    prof += [(r_out, h - 0.003), (r_out - 0.003, h), (r_in, h), (r_in, -h)]
    return S.revolve(prof, 36, S.axis_matrix(at, a), bm)


def shaft(points, axis="Z", at=(0, 0, 0), segments=20, bm=None):
    """A stepped shaft about an axis through `at`: [(along, radius), ...] at each change, solid."""
    a = (0, 0, 1) if axis == "Z" else (1, 0, 0)
    prof = [(0.0, points[0][0])] + [(r, w) for w, r in points] + [(0.0, points[-1][0])]
    return S.revolve(prof, segments, S.axis_matrix(at, a), bm)


def helix(p0, p1, r, wire, turns, segments=10, tube=6, bm=None):
    """A coil spring of `turns` turns between truck points."""
    from mathutils import Matrix, Vector
    a, b = Vector(p0), Vector(p1)
    m = S.axis_matrix(tuple(a), tuple(b - a))
    length = (b - a).length
    tmp = bmesh.new()
    rows = []
    n = max(2, round(turns * segments))
    for i in range(n + 1):
        t = TAU * turns * i / n
        z = wire + (length - 2 * wire) * i / n
        row = []
        for j in range(tube):
            c = TAU * j / tube
            row.append(tmp.verts.new(((r + wire * math.cos(c)) * math.cos(t), (r + wire * math.cos(c)) * math.sin(t), z + wire * math.sin(c))))
        rows.append(row)
    for x, y in zip(rows, rows[1:]):
        _bridge(tmp, x, y)
    tmp.faces.new(rows[0])
    tmp.faces.new(list(reversed(rows[-1])))
    S.transform(tmp, m if isinstance(m, Matrix) else Matrix(m))
    return _done(tmp, bm)
