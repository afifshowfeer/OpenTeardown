"""The things you touch (docs/CAR_REVAMP.md section 7, phase 9): the seats, the steering wheel and its stalks, the console,
the climate panel, the two screens, the belts and the mirror.

Blender's axes, in metres: the car faces -Y, its left is +X, Z is up. Right-hand drive: the driver sits at -X, so the
driver's left hand is towards +X.

build.py lends it its helpers and cabin.py's: `use(...)` first. Most parts are rounded pads (`blob`) laid out in a frame of
their own (a seat's cushion, its backrest, the wheel's plane), then moved into place as one, so a seat can be raked or a
wheel tilted by changing one matrix.

Every triangle here is drawn by the test drive's chase camera through the glass, and phase 8 left little room
(section 9's budget), so pads are kept to the fewest segments that still look round.
"""
import math

from mathutils import Matrix, Vector


def use(names):
    """Takes build.py's and cabin.py's helpers, then makes the materials only these parts use."""
    for key, value in names.items():
        if not key.startswith("__") and key not in globals():
            globals()[key] = value
    global INK, TELLTALE, CLUSTER_FACE, INFO_FACE
    # What the screens show: dials, tiles, letters. It glows a little, as a screen does.
    INK = material("ScreenInk", (0.42, 0.62, 0.80), roughness=0.3, emission=1.0)
    # The instruments' ink and warning symbols in one material, to keep within section 9's meshes: each face's first
    # texture coordinate says which it is (TELLTALE_INK, or a symbol in the order of src/sim/lights.ts), and the app lights
    # each symbol by itself, in its colour (src/scene/carTextures.ts, src/scene/pose/cabin.ts). Without the app all of it
    # is ink.
    TELLTALE = material("Telltale", (0.42, 0.62, 0.80), roughness=0.3, emission=1.0)
    # The instruments' face: a screen under glossy glass, dark as switched off. The app draws the dials on it and keeps
    # them live (src/scene/clusterFace.ts); its texture coordinates run 0 to 1 across the glass.
    CLUSTER_FACE = material("ClusterFace", (0.010, 0.012, 0.015), roughness=0.12, emission=1.0)
    # The infotainment's glass, dark as switched off: the app draws its pages on it (src/scene/infoFace.ts).
    INFO_FACE = material("InfoFace", (0.010, 0.012, 0.015), roughness=0.08, emission=1.0)


# --- helpers -----------------------------------------------------------------------------------------

def frame_matrix(origin, pitch=0.0, yaw=0.0, roll=0.0):
    """A frame at `origin`, pitched about X (positive drops the front, -Y, and lifts the back), then yawed and rolled."""
    return (Matrix.Translation(Vector(origin)) @ Matrix.Rotation(pitch, 4, "X") @ Matrix.Rotation(yaw, 4, "Z")
            @ Matrix.Rotation(roll, 4, "Y"))


def bulge(half, power, a, b):
    """How far a blob's surface stands out from its middle, 0 to 1, at a and b of the way across its other two half sizes."""
    return max(0.0, 1 - abs(a) ** power - abs(b) ** power) ** (1 / power)


def dash(bm, a, b, n, width=0.0024, height=0.0012, mat_index=0):
    """One stitch: a small ridge from a to b, standing up along n."""
    a, b, n = Vector(a), Vector(b), Vector(n).normalized()
    side = (b - a).normalized().cross(n).normalized() * width / 2

    def ring(p):
        p = p + n * 0.0003
        return [bm.verts.new(p - side), bm.verts.new(p + side), bm.verts.new(p + n * height)]

    r0, r1 = ring(a), ring(b)
    faces = [bm.faces.new(r0), bm.faces.new(list(reversed(r1)))]
    faces += [bm.faces.new((r0[k], r1[k], r1[(k + 1) % 3], r0[(k + 1) % 3])) for k in range(3)]
    for f in faces:
        f.material_index = mat_index


def pad(bm, matrix, half, power=3.0, segments=12, rings=5, mat_index=0, taper=0.0, stitch=None, cone=0.0):
    """A rounded pad, `half` its half sizes, in the frame `matrix`. `taper` narrows it towards its top (+z); `cone` does so in both
    directions across, from its foot (as wide as `half`) to its top (that times 1 - cone). `stitch`: (x, mat_index,
    count) puts a dashed seam down its front (-y) at x of the way across, from bottom to top; with a fourth item "top", along
    its top (+z) from front to back instead."""
    def build(bm):
        blob(bm, (0, 0, 0), half, power=power, segments=segments, rings=rings, mat_index=mat_index)
        if not stitch:
            return
        hx, hy, hz = half
        x, index, count = stitch[:3]
        along_top = len(stitch) > 3
        ts = steps(-0.82, 0.82, 2 * count - 1)
        points = []
        for t in ts:
            if along_top:
                points.append((Vector((x * hx, t * hy, hz * bulge(half, power, x, t))), Vector((0, 0, 1))))
            else:
                points.append((Vector((x * hx, -hy * bulge(half, power, x, t), t * hz)), Vector((0, -1, 0))))
        for k in range(0, len(points) - 1, 2):
            dash(bm, points[k][0], points[k + 1][0], points[k][1], mat_index=index)

    verts = cabin.new_verts(bm, build)
    if taper:
        for v in verts:
            v.co.x *= 1 - taper * v.co.z / half[2]
    if cone:
        for v in verts:
            k = 1 - cone * (v.co.z / half[2] + 1) / 2
            v.co.x *= k
            v.co.y *= k
    bmesh.ops.transform(bm, matrix=matrix, verts=verts)
    return verts


def strap(bm, points, normals, width, thick=0.0025, mat_index=0):
    """A flat band through `points`, lying on the surfaces whose normals are given: a belt's webbing."""
    points = [Vector(p) for p in points]
    rings = []
    for i, p in enumerate(points):
        t = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        n = Vector(normals[i]).normalized()
        n = (n - t * n.dot(t)).normalized()
        s = t.cross(n) * width / 2
        rings.append([bm.verts.new(p + a * s + b * n * thick / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    faces = [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    for a, b in zip(rings, rings[1:]):
        faces += [bm.faces.new((a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4])) for k in range(4)]
    for f in faces:
        f.material_index = mat_index


def flat(bm, matrix, outline, depth, lift=0.0, mat_index=0):
    """A flat shape, `outline` a closed list of (u, v) in the frame `matrix`'s xy plane, `depth` thick towards +z from `lift`."""
    lo = [bm.verts.new(matrix @ Vector((u, v, lift))) for u, v in outline]
    hi = [bm.verts.new(matrix @ Vector((u, v, lift + depth))) for u, v in outline]
    faces = [bm.faces.new(list(reversed(lo))), bm.faces.new(hi)]
    n = len(outline)
    faces += [bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k])) for k in range(n)]
    for f in faces:
        f.material_index = mat_index


def rect(u0, v0, u1, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def arc(bm, matrix, centre, r0, r1, a0, a1, parts, depth, lift, mat_index):
    """Part of a flat ring in the frame's xy plane, from angle a0 to a1."""
    cu, cv = centre
    for k in range(parts):
        b0, b1 = a0 + (a1 - a0) * k / parts, a0 + (a1 - a0) * (k + 1) / parts
        pts = [(cu + r * math.cos(b), cv + r * math.sin(b)) for r, b in ((r0, b0), (r1, b0), (r1, b1), (r0, b1))]
        flat(bm, matrix, pts if (a1 > a0) else list(reversed(pts)), depth, lift, mat_index)


def disc(r, parts=12, cu=0.0, cv=0.0, a0=0.0, sweep=math.tau):
    full = math.isclose(sweep, math.tau)
    n = parts if full else parts + 1
    pts = [(cu + r * math.cos(a0 + sweep * k / parts), cv + r * math.sin(a0 + sweep * k / parts)) for k in range(n)]
    return pts if full else pts + [(cu, cv)]


def axes_matrix(origin, x, y):
    """A frame at `origin` whose x and y axes point along the given directions (y made square to x); z completes it."""
    x = Vector(x).normalized()
    y = (Vector(y) - x * Vector(y).dot(x)).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


# --- seats ---------------------------------------------------------------------------------------------
# Phase 11: each cushion, backrest and headrest is one upholstered surface (`cushion`), finely divided, as a sewn cover
# over foam: a fabric centre panel with soft sewn channels, leatherette bolsters rising out of it, a sunk seam where the two
# meet with twin topstitching beside it, and edges that roll round with a radius. A plastic shield with the levers, rails
# on the floor, a map pocket and the headrest posts as before. The outline stays within x +-0.22 of each seat's centre.

T0 = 0.5  # where a cushion's flat middle gives way to its rounded edges, in the cube coordinates `cushion` lays it out in


def smooth(a, b, x):
    """0 below a, 1 above b, a smooth step between (a may be above b, to step down)."""
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def seam(d, width=0.004):
    """How deep a sewn seam pulls the cover in, 0 to 1, at d metres from its line."""
    return math.exp(-(d / width) ** 2)


def cushion_lines(half, radius, spacing, roll=3, extra=()):
    """One axis' lines, in cube coordinates -1 to 1: evenly across the flat middle at about `spacing` metres, `roll` parts
    round each edge, and three more at each of `extra` (metres from the middle: a seam or a channel), at it and either side."""
    core = half - radius
    count = max(1, round(2 * core / spacing))
    ts = [-T0 + 2 * T0 * k / count for k in range(count + 1)]
    for x in extra:
        for d in (-0.0042, 0.0, 0.0042):
            if abs(x + d) < core:
                ts.append((x + d) * T0 / core)
    ts += [s * (T0 + (1 - T0) * k / roll) for s in (1, -1) for k in range(1, roll + 1)]
    ts.sort()
    kept = [ts[0]]
    for t in ts[1:]:
        if t - kept[-1] > 0.0012 * T0 / core:
            kept.append(t)
    return kept


def cushion(bm, matrix, half, radius, lines, height=None, material_at=None, warp=None, bottom=True):
    """An upholstered cushion: a slab `half` its half sizes with edges rounded to `radius`, in the frame `matrix`, its top
    (+z) shaped by height(x, y) in metres (bolsters, seams, channels) and each top face given material_at(x, y); the rest is
    material_at(None, None). `lines`: the three axes' lines (`cushion_lines`). `warp(Vector)` bends the whole slab (a taper,
    a curl) before it goes into the frame. The bottom's flat middle is one face: it is never seen, or flat behind a seat;
    without `bottom` there is none, for a cushion sitting on its frame.

    Laid out as a cube's surface, each point pushed to a rounded box: the cube's flat middle is the slab's flat middle, the
    outer part of each face the edge's first half round, so lines run straight across the top and a seam sits on a line."""
    cores = [h - radius for h in half]
    xs, ys, zs = lines
    verts, canon = {}, {}

    def point(i, j, k):
        key = (i, j, k)
        if key in verts:
            return verts[key]
        t = (xs[i], ys[j], zs[k])
        s = [math.copysign(min(1.0, max(0.0, (abs(c) - T0) / (1 - T0))), c) for c in t]
        n = Vector(s).normalized()
        p = Vector([cores[a] * min(1.0, max(-1.0, t[a] / T0)) for a in range(3)]) + n * radius
        if height:
            p.z += height(p.x, p.y) * ((t[2] + 1) / 2) ** 2
        canon[key] = p
        if warp:
            p = warp(p)
        v = verts[key] = bm.verts.new(matrix @ p)
        return v

    nx, ny, nz = len(xs) - 1, len(ys) - 1, len(zs) - 1
    flat_x = [i for i in range(nx + 1) if abs(xs[i]) <= T0 + 1e-9]
    flat_y = [j for j in range(ny + 1) if abs(ys[j]) <= T0 + 1e-9]
    faces = []

    def quad(a, b, c, d, top):
        f = bm.faces.new((point(*a), point(*b), point(*c), point(*d)))
        if material_at:
            if top:
                centre = sum((canon[k] for k in (a, b, c, d)), Vector()) / 4
                f.material_index = material_at(centre.x, centre.y)
            else:
                f.material_index = material_at(None, None)
        faces.append(f)

    for i in range(nx):  # top and bottom
        for j in range(ny):
            quad((i, j, nz), (i + 1, j, nz), (i + 1, j + 1, nz), (i, j + 1, nz), True)
            if bottom and not (flat_x[0] <= i < flat_x[-1] and flat_y[0] <= j < flat_y[-1]):
                quad((i, j, 0), (i, j + 1, 0), (i + 1, j + 1, 0), (i + 1, j, 0), False)
    if bottom:
        ring = ([(i, flat_y[0], 0) for i in flat_x] + [(flat_x[-1], j, 0) for j in flat_y[1:]]
                + [(i, flat_y[-1], 0) for i in reversed(flat_x[:-1])] + [(flat_x[0], j, 0) for j in reversed(flat_y[1:-1])])
        f = bm.faces.new([point(*k) for k in reversed(ring)])
        if material_at:
            f.material_index = material_at(None, None)
    first = 0 if bottom else next(k for k in range(nz) if zs[k] >= -T0 - 1e-9)  # the sides from where the bottom's roll ends
    for k in range(first, nz):
        for i in range(nx):  # front and back
            quad((i, 0, k), (i + 1, 0, k), (i + 1, 0, k + 1), (i, 0, k + 1), False)
            quad((i, ny, k), (i, ny, k + 1), (i + 1, ny, k + 1), (i + 1, ny, k), False)
        for j in range(ny):  # sides
            quad((0, j, k), (0, j, k + 1), (0, j + 1, k + 1), (0, j + 1, k), False)
            quad((nx, j, k), (nx, j + 1, k), (nx, j + 1, k + 1), (nx, j, k + 1), False)


def topstitch(bm, matrix, half, height, warp, ends, mat_index, step=0.0085):
    """Twin rows of stitches on a cushion's top, along a seam: `ends` are its two ends (x, y) in metres, the rows 3.5 and 7 mm
    to one side (the bolster's), given by the sign of the third item. Each stitch is a flat sliver just over the cover: two
    triangles, where a raised one took eight."""
    (x0, y0), (x1, y1), side = ends
    d = Vector((x1 - x0, y1 - y0, 0))
    length = d.length
    d.normalize()
    across = Vector((-d.y, d.x, 0)) * side

    def at(x, y):
        z = half[2] + height(x, y)
        p = Vector((x, y, z))
        n = Vector((height(x - 0.001, y) - height(x + 0.001, y), height(x, y - 0.001) - height(x, y + 0.001), 0.002)).normalized()
        if warp:
            q, qn = warp(p), warp(p + n * 0.01)
            p, n = q, (qn - q).normalized()
        return matrix @ p, (matrix.to_3x3() @ n).normalized()

    for off in (0.0035, 0.007):
        count = int(length / step)
        for k in range(count):
            a = Vector((x0, y0, 0)) + d * (k * step + 0.001) + across * off
            b = a + d * step * 0.6
            pa, na = at(a.x, a.y)
            pb, _ = at(b.x, b.y)
            side = (pb - pa).cross(na).normalized() * 0.0008
            lift = na * 0.0006
            f = bm.faces.new([bm.verts.new(q + lift) for q in (pa - side, pb - side, pb + side, pa + side)])
            f.material_index = mat_index


FRONT_X = 0.36  # the front seats' centres, either side
CUSHION = (0.055, 0.395)  # the cushion frame's y and z, under the middle of the cushion
CUSHION_PITCH = math.radians(-6)  # its front a little higher
BACK = (0.25, 0.405)  # where the backrest leans from
BACK_RAKE = math.radians(-22)  # 22 degrees back from upright
RAIL_X = 0.150  # the rails, either side of a seat's centre

SEAT_HALF = (0.212, 0.238, 0.052)  # a front cushion
SEAT_SEAM = 0.112  # where its fabric centre meets the bolsters
SEAT_CHANNELS = [-0.158, -0.084, -0.010, 0.064, 0.138]
BACK_HALF = (0.212, 0.318, 0.056)  # a front backrest, laid out with y up it and z out of its front
BACK_SEAM, BACK_PANEL = 0.108, (-0.262, 0.214)  # its fabric panel's sides, bottom and top
BACK_CHANNELS = [-0.192, -0.115, -0.038, 0.039, 0.116]
BACK_TAPER = 0.09  # narrower at the shoulders


def seat_height(x, y):
    """A front cushion's top: the bolsters rise out of the fabric, a seam where they meet, channels across the fabric, a
    shallow dish where one sits."""
    ax = abs(x)
    front = smooth(-0.245, -0.120, y) * smooth(0.245, 0.170, y)
    h = 0.034 * smooth(SEAT_SEAM + 0.004, SEAT_SEAM + 0.062, ax) * (0.45 + 0.55 * front)
    h -= 0.0045 * seam(ax - SEAT_SEAM)
    fabric = smooth(SEAT_SEAM - 0.002, SEAT_SEAM - 0.014, ax)
    h -= fabric * (0.0042 * sum(seam(y - c, 0.0038) for c in SEAT_CHANNELS) + 0.008 * math.exp(-((y - 0.06) / 0.13) ** 2))
    h += fabric * 0.0025 * (1 - (ax / SEAT_SEAM) ** 2)
    return h


def back_height(x, y):
    """A front backrest's front: tall bolsters that ease off at the shoulders, a lumbar swell, seams round the fabric
    panel, channels across it."""
    ax = abs(x)
    shoulders = smooth(0.30, 0.10, y) * smooth(-0.33, -0.22, y)
    h = 0.040 * smooth(BACK_SEAM + 0.004, BACK_SEAM + 0.066, ax) * (0.35 + 0.65 * shoulders)
    lo, hi = BACK_PANEL
    inside = smooth(BACK_SEAM - 0.002, BACK_SEAM - 0.014, ax) * smooth(lo + 0.002, lo + 0.014, y) * smooth(hi - 0.002, hi - 0.014, y)
    h -= 0.0045 * max(seam(ax - BACK_SEAM) * (lo - 0.01 < y < hi + 0.01), seam(y - lo) * (ax < BACK_SEAM + 0.01),
                      seam(y - hi) * (ax < BACK_SEAM + 0.01))
    h -= inside * 0.0042 * sum(seam(y - c, 0.0038) for c in BACK_CHANNELS)
    h += inside * (0.011 * math.exp(-((y + 0.12) / 0.13) ** 2) + 0.003 * (1 - (ax / BACK_SEAM) ** 2))
    return h


def back_warp(p):
    return Vector((p.x * (1 - BACK_TAPER * p.y / BACK_HALF[1]), p.y, p.z))


def headrest_height(x, y):
    return 0.008 * max(0.0, 1 - (x / 0.11) ** 2) * max(0.0, 1 - (y / 0.07) ** 2) - 0.003 * seam(y + 0.018, 0.0035)


UP = Matrix.Rotation(math.radians(90), 4, "X")  # a cushion stood up: its y runs up, its top faces forward (-y)


def front_seat(bm, cx, materials):
    """One front seat. `materials`: leatherette, fabric, plastic, steel, stitching."""
    leather, fabric, plastic, steel, stitch = materials
    out = 1 if cx > 0 else -1  # the outer side, by the door
    cushion_frame = frame_matrix((cx, *CUSHION), pitch=CUSHION_PITCH)
    seat = cushion_frame @ Matrix.Translation((0, 0, 0.004))
    cushion(bm, seat, SEAT_HALF, 0.030,
            (cushion_lines(SEAT_HALF[0], 0.030, 0.03, extra=(-SEAT_SEAM, SEAT_SEAM)),
             cushion_lines(SEAT_HALF[1], 0.030, 0.03, extra=SEAT_CHANNELS), cushion_lines(SEAT_HALF[2], 0.030, 0.03)),
            seat_height, lambda x, y: leather if x is None or abs(x) > SEAT_SEAM else fabric, bottom=False)
    for s in (1, -1):
        topstitch(bm, seat, SEAT_HALF, seat_height, None, ((s * SEAT_SEAM, -0.20), (s * SEAT_SEAM, 0.205), -s), stitch)
    # The shields: a long one outside with the recline lever at its back and the height lever at its front, a short one inside.
    pad(bm, cushion_frame @ Matrix.Translation((out * 0.214, 0.0, -0.040)), (0.012, 0.215, 0.048), power=3.6, segments=16, rings=6,
        mat_index=plastic)
    pad(bm, cushion_frame @ Matrix.Translation((out * 0.229, 0.185, -0.022)) @ Matrix.Rotation(math.radians(-12), 4, "X"),
        (0.008, 0.050, 0.011), power=2.6, segments=12, rings=5, mat_index=plastic)
    pad(bm, cushion_frame @ Matrix.Translation((out * 0.229, -0.075, -0.048)) @ Matrix.Rotation(math.radians(18), 4, "X"),
        (0.008, 0.045, 0.015), power=2.6, segments=12, rings=5, mat_index=plastic)
    pad(bm, cushion_frame @ Matrix.Translation((-out * 0.208, 0.10, -0.036)), (0.010, 0.11, 0.034), power=3.6, segments=14, rings=5,
        mat_index=plastic)

    back = frame_matrix((cx, *BACK), pitch=BACK_RAKE)
    rest = back @ Matrix.Translation((0, 0.024, 0.318)) @ UP
    cushion(bm, rest, BACK_HALF, 0.032,
            (cushion_lines(BACK_HALF[0], 0.032, 0.03, extra=(-BACK_SEAM, BACK_SEAM)),
             cushion_lines(BACK_HALF[1], 0.032, 0.032, extra=BACK_CHANNELS + list(BACK_PANEL)),
             cushion_lines(BACK_HALF[2], 0.032, 0.04)),
            back_height,
            lambda x, y: (fabric if x is not None and abs(x) < BACK_SEAM and BACK_PANEL[0] < y < BACK_PANEL[1] else leather),
            back_warp)
    for s in (1, -1):
        topstitch(bm, rest, BACK_HALF, back_height, back_warp, ((s * BACK_SEAM, BACK_PANEL[0] + 0.01), (s * BACK_SEAM, 0.28), -s), stitch)
    # The map pocket on the back, and the headrest on its posts, with a collar where each goes in.
    pad(bm, back @ Matrix.Translation((0, 0.087, 0.205)), (0.150, 0.010, 0.088), power=4.0, segments=16, rings=6, mat_index=plastic)
    for s in (1, -1):
        rod(bm, back @ Vector((s * 0.056, 0.032, 0.600)), back @ Vector((s * 0.056, 0.032, 0.770)), 0.0065, segments=10, mat_index=steel)
        pad(bm, back @ Matrix.Translation((s * 0.056, 0.032, 0.634)), (0.013, 0.013, 0.008), power=2.4, segments=10, rings=4,
            mat_index=plastic)
    head = back @ Matrix.Translation((0, 0.035, 0.800)) @ Matrix.Rotation(math.radians(6), 4, "X") @ UP
    half = (0.125, 0.080, 0.052)
    cushion(bm, head, half, 0.040,
            (cushion_lines(half[0], 0.040, 0.035), cushion_lines(half[1], 0.040, 0.035, extra=(-0.018,)), cushion_lines(half[2], 0.040, 0.03)),
            headrest_height, lambda x, y: leather)

    # Rails on the seat crossmembers, and the legs up to the cushion.
    for s in (1, -1):
        x = cx + s * RAIL_X
        box(bm, (x - 0.014, -0.225, 0.292), (x + 0.014, 0.325, 0.311), plastic)
        box(bm, (x - 0.004, -0.235, 0.300), (x + 0.004, 0.335, 0.316), steel)
        for y in (-0.15, 0.22):
            box(bm, (x - 0.012, y - 0.02, 0.311), (x + 0.012, y + 0.02, 0.372 - 0.06 * math.tan(-CUSHION_PITCH) * (y < 0)), plastic)


def front_seats(bm):
    """0 leatherette bolsters and sides, 1 fabric centres, 2 black plastic (shields, rails, posts), 3 stitching."""
    for cx in (FRONT_X, -FRONT_X):
        front_seat(bm, cx, (0, 1, 2, 2, 3))


REAR = (0.86, 0.47)  # the rear cushion's frame: y and z
REAR_PITCH = math.radians(-8)
REAR_BACK = (1.035, 0.515)
REAR_RAKE = math.radians(-18)
SPLIT_X = 0.110  # the 60:40 split: the larger part behind the driver

BENCH_HALF = (0.532, 0.232, 0.076)  # the rear cushion, centred 30 mm behind its frame
BENCH_SEATS = [(-FRONT_X * 0.92, 0.115), (0.0, 0.068), (FRONT_X * 0.92, 0.115)]  # fabric: each place's centre and half width
BENCH_CHANNELS = [-0.142, -0.068, 0.007, 0.082]
REAR_BACK_HALF_H = 0.300  # each part of the backrest, up it
REAR_PANEL = (-0.228, 0.222)
REAR_CHANNELS = [-0.155, -0.079, -0.003, 0.073, 0.149]


def bench_seams():
    return sorted(c + s * w for c, w in BENCH_SEATS for s in (1, -1))


def bench_fabric(x):
    """How far inside a place's fabric x is, 1 well inside, 0 at or past its seam."""
    return max(smooth(w - 0.002, w - 0.014, abs(x - c)) for c, w in BENCH_SEATS)


def bench_height(x, y):
    """The rear cushion's top: a place each side and a narrower one in the middle, sewn in, leatherette between them, the
    outer edges rolled up into low bolsters."""
    near = min(abs(abs(x - c) - w) for c, w in BENCH_SEATS)
    h = 0.026 * smooth(0.452, 0.505, abs(x)) * smooth(-0.24, -0.10, y)
    h += 0.004 * (1 - bench_fabric(x)) * (abs(x) < 0.44)
    h -= 0.0045 * seam(near)
    fabric = bench_fabric(x)
    h -= fabric * 0.0042 * sum(seam(y - c, 0.0038) for c in BENCH_CHANNELS)
    h -= fabric * 0.006 * math.exp(-((y - 0.03) / 0.12) ** 2) * (abs(x) > 0.1)
    return h


def rear_back_height(x0, x1):
    places = [(c, w) for c, w in BENCH_SEATS if x0 < c < x1]
    mid = (x0 + x1) / 2

    def fabric(x, y):
        xx = x + mid
        lo, hi = REAR_PANEL
        return (max(smooth(w - 0.002, w - 0.014, abs(xx - c)) for c, w in places)
                * smooth(lo + 0.002, lo + 0.014, y) * smooth(hi - 0.002, hi - 0.014, y))

    def height(x, y):
        xx = x + mid
        lo, hi = REAR_PANEL
        f = fabric(x, y)
        near = min(abs(abs(xx - c) - w) for c, w in places)
        h = 0.030 * smooth(0.44, 0.50, abs(xx)) * smooth(0.30, 0.18, y)
        h -= 0.0045 * max(seam(near) * (lo - 0.01 < y < hi + 0.01),
                          max(seam(y - lo), seam(y - hi)) * any(abs(xx - c) < w + 0.01 for c, w in places))
        h -= f * 0.0042 * sum(seam(y - c, 0.0038) for c in REAR_CHANNELS)
        h += f * 0.006 * math.exp(-((y + 0.13) / 0.12) ** 2)
        return h

    return height, fabric, places


def rear_seat(bm):
    """0 leatherette, 1 fabric, 2 black plastic (tags, straps, collars, posts), 3 stitching."""
    leather, fabric, plastic, steel, stitch = 0, 1, 2, 2, 3
    cushion_frame = frame_matrix((0, *REAR), pitch=REAR_PITCH)
    bench = cushion_frame @ Matrix.Translation((0, 0.030, -0.022))
    seams = bench_seams()
    cushion(bm, bench, BENCH_HALF, 0.034,
            (cushion_lines(BENCH_HALF[0], 0.034, 0.04, extra=seams),
             cushion_lines(BENCH_HALF[1], 0.034, 0.032, extra=BENCH_CHANNELS), cushion_lines(BENCH_HALF[2], 0.034, 0.04)),
            bench_height, lambda x, y: fabric if x is not None and bench_fabric(x) > 0.5 else leather, bottom=False)
    for c, w in BENCH_SEATS[::2]:  # the outer places' seams, stitched on the leatherette's side
        for s in (1, -1):
            x = c + s * w
            topstitch(bm, bench, BENCH_HALF, bench_height, None, ((x, -0.19), (x, 0.19), -s), stitch)

    back = frame_matrix((0, *REAR_BACK), pitch=REAR_RAKE)
    for x0, x1 in ((-0.532, SPLIT_X - 0.003), (SPLIT_X + 0.003, 0.532)):
        mid = (x0 + x1) / 2
        half = ((x1 - x0) / 2, REAR_BACK_HALF_H, 0.055)
        height, fabric_at, places = rear_back_height(x0, x1)
        part = back @ Matrix.Translation((mid, 0.045, 0.268)) @ UP
        cushion(bm, part, half, 0.030,
                (cushion_lines(half[0], 0.030, 0.04, extra=[c + s * w - mid for c, w in places for s in (1, -1)]),
                 cushion_lines(half[1], 0.030, 0.034, extra=REAR_CHANNELS + list(REAR_PANEL)), cushion_lines(half[2], 0.030, 0.04)),
                height, lambda x, y, f=fabric_at: fabric if x is not None and f(x, y) > 0.5 else leather)
    # The sides, over the wheelhouses: a bolster each, standing between the back and the body side up to the parcel shelf.
    # Below the wheelhouse's roof its outer face stops at the wheelhouse's inner wall: it used to reach through into the
    # tyre (phase 12's clearance check).
    wall = REAR_WELL_X - 0.008
    for s in (1, -1):
        before = set(bm.verts)
        pad(bm, back @ Matrix.Translation((s * 0.600, 0.070, 0.230)) @ Matrix.Rotation(-s * math.radians(6), 4, "Y"), (0.085, 0.110, 0.265),
            power=3.0, segments=20, rings=10, mat_index=leather)
        for v in bm.verts:
            if v not in before and s * v.co.x > wall and math.hypot(v.co.y - AXLE_Y, v.co.z - 0.31) < REAR_ARCH_R + 0.03:
                v.co.x = s * wall
    # Headrests: two outer, a lower one in the middle.
    for cx, z, half in ((-FRONT_X * 0.92, 0.660, (0.110, 0.068, 0.045)), (FRONT_X * 0.92, 0.660, (0.110, 0.068, 0.045)),
                        (-0.012, 0.615, (0.090, 0.052, 0.040))):
        for s in (1, -1):
            rod(bm, back @ Vector((cx + s * 0.048, 0.045, 0.540)), back @ Vector((cx + s * 0.048, 0.045, z - 0.03)), 0.006, segments=10,
                mat_index=steel)
            pad(bm, back @ Matrix.Translation((cx + s * 0.048, 0.045, 0.570)), (0.012, 0.012, 0.007), power=2.4, segments=10, rings=4,
                mat_index=plastic)
        head = back @ Matrix.Translation((cx, 0.048, z)) @ UP
        r = 0.034
        cushion(bm, head, half, r, (cushion_lines(half[0], r, 0.035), cushion_lines(half[1], r, 0.035, extra=(-0.014,)),
                                    cushion_lines(half[2], r, 0.03)),
                lambda x, y, hx=half[0], hy=half[1]: (0.006 * max(0.0, 1 - (x / hx) ** 2) * max(0.0, 1 - (y / hy) ** 2)
                                                      - 0.003 * seam(y + 0.014, 0.0035)),
                lambda x, y: leather)
    # ISOFIX tags at the foot of the outer backs, and a strap at each part's outer shoulder to fold it.
    for cx in (-FRONT_X * 0.92, FRONT_X * 0.92):
        for s in (1, -1):
            pad(bm, back @ Matrix.Translation((cx + s * 0.125, -0.036, 0.030)), (0.012, 0.004, 0.014), power=3.0, segments=8, rings=3,
                mat_index=plastic)
    for x in (-0.44, 0.44):
        pad(bm, back @ Matrix.Translation((x, 0.062, 0.566)) @ Matrix.Rotation(math.radians(30), 4, "X"), (0.020, 0.004, 0.016),
            power=3.0, segments=8, rings=3, mat_index=plastic)


# --- the steering wheel ------------------------------------------------------------------------------
# Flat-bottomed, 34 mm thick, with thumb rests at a quarter to three, stitching round its inside, three shaped spokes with
# switch pads on the side ones, and a padded hub with the star. Built in the wheel's own plane: x across, y up the wheel, z
# along the column towards the dashboard. It keeps Int_SteeringWheel's pivot and turn.

WHEEL_R = 0.172  # to the middle of the rim
WHEEL_FLAT = 0.138  # the flat bottom, below the centre
WHEEL_UP = Vector((0, -0.42, 0.91)).normalized()


def wheel_matrix():
    return axes_matrix(STEERING_CENTRE, (1, 0, 0), WHEEL_UP)


def rim_point(a):
    """The rim's middle at angle a (0 to the right, pi / 2 up), in the wheel's plane."""
    x, y = WHEEL_R * math.cos(a), WHEEL_R * math.sin(a)
    y = -cabin.smooth_max(-y, -WHEEL_FLAT, 0.035) if y < 0 else y  # the bottom flattened, its corners rounded
    return Vector((x, y, 0))


def steering_wheel(bm):
    """0 leatherette rim and hub, 1 black plastic, 2 satin silver, 3 stitching."""
    leather, plastic, silver, stitch = range(4)
    m = wheel_matrix()
    count, around = 56, 10
    angles = [math.tau * k / count for k in range(count)]
    centres = [rim_point(a) for a in angles]
    rings = []
    stitch_at = []
    for k, (a, c) in enumerate(zip(angles, centres)):
        t = (centres[(k + 1) % count] - centres[k - 1]).normalized()
        radial = t.cross(Vector((0, 0, 1))).normalized()  # outwards in the plane
        # Thumb rests: the inside of the rim swells a little at a quarter to three.
        rest = max(math.exp(-((a - math.radians(28)) / 0.20) ** 2), math.exp(-((a - math.radians(152)) / 0.20) ** 2))
        ring = []
        for j in range(around):
            th = math.tau * j / around
            ra = 0.0145 + (0.007 * rest if math.cos(th) < 0 else 0.0) * abs(math.cos(th))
            ring.append(bm.verts.new(m @ (c + radial * math.cos(th) * ra + Vector((0, 0, 1)) * math.sin(th) * 0.017)))
        rings.append(ring)
        th = math.radians(215)  # on the inside, facing the driver
        stitch_at.append((m @ (c + radial * math.cos(th) * (0.0145 + 0.007 * rest * abs(math.cos(th))) + Vector((0, 0, 1)) * math.sin(th) * 0.017),
                          (m.to_3x3() @ (radial * math.cos(th) + Vector((0, 0, 1)) * math.sin(th))).normalized()))
    for k in range(count):
        a, b = rings[k], rings[(k + 1) % count]
        for j in range(around):
            bm.faces.new((a[j], b[j], b[(j + 1) % around], a[(j + 1) % around])).material_index = leather
    for k in range(0, count, 2):
        dash(bm, stitch_at[k][0], stitch_at[(k + 1) % count][0], stitch_at[k][1], width=0.002, height=0.001, mat_index=stitch)

    # Spokes: the side ones carry the switch pads, the bottom one a silver strip.
    for s in (1, -1):
        pad(bm, m @ Matrix.Translation((s * 0.108, -0.010, 0.010)), (0.064, 0.028, 0.011), power=3.4, segments=14, rings=5, mat_index=plastic)
        pad(bm, m @ Matrix.Translation((s * 0.100, -0.008, -0.002)), (0.032, 0.020, 0.004), power=4.0, segments=12, rings=3, mat_index=plastic)
        for i, (du, dv) in enumerate(((-0.014, 0.008), (0.014, 0.008), (-0.014, -0.008), (0.014, -0.008))):
            flat(bm, m @ Matrix.Translation((s * 0.100 + du, -0.008 + dv, -0.0065)) @ Matrix.Rotation(math.pi, 4, "X"),
                 rect(-0.0055, -0.0045, 0.0055, 0.0045), 0.0015, mat_index=plastic if i else silver)
        flat(bm, m @ Matrix.Translation((s * 0.112, -0.034, -0.002)) @ Matrix.Rotation(math.pi, 4, "X"), rect(-0.045, -0.0015, 0.045, 0.0015),
             0.002, mat_index=silver)
    pad(bm, m @ Matrix.Translation((0, -0.098, 0.012)), (0.030, 0.050, 0.010), power=3.2, segments=12, rings=5, mat_index=plastic)
    flat(bm, m @ Matrix.Translation((0, -0.100, 0.0015)) @ Matrix.Rotation(math.pi, 4, "X"), rect(-0.003, -0.032, 0.003, 0.032), 0.0015,
         mat_index=silver)
    # The hub, padded, over a cover that runs back to the column, and the star on it.
    pad(bm, m @ Matrix.Translation((0, 0.004, 0.004)), (0.068, 0.058, 0.026), power=3.2, segments=20, rings=7, mat_index=leather)
    pad(bm, m @ Matrix.Translation((0, 0.0, 0.040)), (0.056, 0.054, 0.028), power=2.6, segments=14, rings=5, mat_index=plastic)
    face = m @ Vector((0, 0.010, -0.0225))
    badge(bm, face, m.to_3x3() @ Vector((0, 0, -1)), 0.020, mat_index=silver, height=0.0025)


# --- stalks and the start button -----------------------------------------------------------------------
# On the column's shroud behind the wheel: the indicator stalk on the left (it moves, 8.2) and the wiper stalk on the right.
# The start button sits on the knee panel outboard of the wheel.

STALK_ROOT = 0.105  # along the column from the wheel's centre


def stalk_root(side):
    return STEERING_CENTRE + COLUMN_AXIS * STALK_ROOT + Vector((side * 0.060, 0, -0.004))


def stalk(bm, side, mat_index=0):
    root = stalk_root(side)
    direction = Vector((side, 0.10, -0.15)).normalized()
    tip = root + direction * 0.135
    pad(bm, axes_matrix(root, direction, (0, 0, 1)), (0.016, 0.014, 0.016), power=2.6, segments=10, rings=4, mat_index=mat_index)
    rod(bm, root, root + direction * 0.095, 0.0055, segments=8, mat_index=mat_index)
    pad(bm, axes_matrix(tip - direction * 0.012, direction, (0, 0, 1)), (0.032, 0.0095, 0.0095), power=2.4, segments=10, rings=4,
        mat_index=mat_index)


def stalks(bm):
    """The wiper stalk and the start button, in black plastic."""
    stalk(bm, -1)
    knee_z = 0.765
    centre = Vector((-0.600, cabin.FACE_Y - 0.004 - 0.20 * (cabin.STRIP[0] - knee_z), knee_z))
    normal = Vector((0, 1, -0.20)).normalized()
    m = axes_matrix(centre, (1, 0, 0), normal.cross(Vector((1, 0, 0))))  # z along the panel's normal, into the cabin
    if (m.to_3x3() @ Vector((0, 0, 1))).dot(normal) < 0:
        m = axes_matrix(centre, (-1, 0, 0), normal.cross(Vector((-1, 0, 0))))
    flat(bm, m, disc(0.018, 20), 0.003, mat_index=0)
    flat(bm, m, disc(0.0145, 20), 0.0075, mat_index=0)


def indicator_stalk(bm):
    """The indicator stalk, on the driver's left: it tips 6 degrees up for right, down for left."""
    stalk(bm, 1)


# --- the console ----------------------------------------------------------------------------------------
# From the foot of the centre stack back between the front seats: a phone tray with two sockets, the gear lever in a
# leather gaiter with the pattern on its knob, two cup holders, the handbrake in a slot with a silver surround (the lever
# itself is the brakes' part, Handbrake_Lever), and an armrest with a padded lid over a bin.

CONSOLE_X = 0.100
CONSOLE_TOP = 0.455
CONSOLE_FOOT = 0.404  # on the tunnel's carpet
CONSOLE_Y = (-0.650, 0.215)  # from the stack to the armrest
GEAR = Vector((0.0, -0.400, CONSOLE_TOP))
TRAY = (-0.074, 0.074, -0.632, -0.532)
CUPS = [(-0.082, -0.006, -0.300, -0.224), (0.006, 0.082, -0.300, -0.224)]
SLOT = (-0.026, 0.026, -0.080, 0.205)  # the handbrake's
GAITER = (-0.042, 0.042, -0.442, -0.358)


def console(bm):
    """0 charcoal (the wells and the sockets' insides too), 1 leatherette, 2 satin silver."""
    trim, leather, silver = range(3)
    plastic = trim
    up = Vector((0, 0, 1))
    holes = [TRAY, *CUPS, SLOT, GAITER]

    def top(x, y):
        return Vector((x, y, CONSOLE_TOP))

    def open_(x, y):
        return not any(a < x < b and c < y < d for a, b, c, d in holes)

    xs = sorted({*steps(-0.090, 0.090, 6), *(v for h in holes for v in h[:2])})
    ys = sorted({*steps(CONSOLE_Y[0], CONSOLE_Y[1], 10), *(v for h in holes for v in h[2:])})
    panel(bm, top, xs, ys, offset=0.0, thickness=0.004, mat_index=trim, outward=up, keep=open_)
    for hole, depth in ((TRAY, 0.022), (CUPS[0], 0.062), (CUPS[1], 0.062), (SLOT, 0.030), (GAITER, 0.020)):
        a, b, c, d = hole
        cabin.inner_well(bm, top, steps(a, b, 2), steps(c, d, 2), depth, up, mat_index=plastic)
    # Rounded rims over the openings' square edges (phase 11): the cups' nearly round, the rest a satin frame.
    for a, b, c, d in CUPS:
        cabin.bezel(bm, top, a, b, c, d, 0.024, 0.0105, up, mat_index=trim, lift=0.0022, depth=0.006)
    for (a, b, c, d), r in ((TRAY, 0.008), (SLOT, 0.006), (GAITER, 0.010)):
        cabin.bezel(bm, top, a, b, c, d, r, 0.0055, up, mat_index=silver, lift=0.0016)
    # The sides: a rounded shoulder from the top down to the tunnel's carpet.
    shoulder = [(0.090 + 0.012 * math.sin(a), CONSOLE_TOP - 0.012 + 0.012 * math.cos(a)) for a in steps(0, math.pi / 2, 6)]
    shoulder += [(CONSOLE_X + 0.003, CONSOLE_TOP - 0.040), (CONSOLE_X + 0.004, CONSOLE_FOOT)]
    for s in (1, -1):
        def side(y, k, s=s):
            i = min(int(k), len(shoulder) - 2)
            t = k - i
            (x0, z0), (x1, z1) = shoulder[i], shoulder[i + 1]
            return Vector((s * (x0 + (x1 - x0) * t), y, z0 + (z1 - z0) * t))

        panel(bm, side, steps(*CONSOLE_Y, 8), steps(0, len(shoulder) - 1, len(shoulder) - 1), offset=0.0, thickness=0.004, mat_index=trim,
              outward=Vector((s, 0, 0.4)))
    # The front, against the stack.
    prism_y(bm, [(-CONSOLE_X - 0.004, CONSOLE_FOOT), (CONSOLE_X + 0.004, CONSOLE_FOOT), (CONSOLE_X + 0.002, CONSOLE_TOP - 0.004),
                 (-CONSOLE_X - 0.002, CONSOLE_TOP - 0.004)], CONSOLE_Y[0] - 0.004, CONSOLE_Y[0] + 0.002, mat_index=trim)
    # Two sockets in the tray's front wall.
    for x in (-0.022, 0.022):
        box(bm, (x - 0.008, TRAY[2] + 0.0005, CONSOLE_TOP - 0.016), (x + 0.008, TRAY[2] + 0.003, CONSOLE_TOP - 0.009), silver)
        box(bm, (x - 0.006, TRAY[2] + 0.002, CONSOLE_TOP - 0.0145), (x + 0.006, TRAY[2] + 0.0035, CONSOLE_TOP - 0.0105), plastic)
    # The gaiter, the lever and its knob, with the pattern on top.
    pad(bm, Matrix.Translation(GEAR + Vector((0, 0, 0.010))), (0.044, 0.044, 0.042), power=2.4, segments=20, rings=8, mat_index=leather,
        cone=0.68)
    rod(bm, GEAR + Vector((0, 0, 0.040)), GEAR + Vector((0, 0.012, 0.050)), 0.012, segments=12, mat_index=silver)
    rod(bm, GEAR + Vector((0, 0.010, 0.045)), GEAR + Vector((0, 0.008, 0.138)), 0.0065, segments=8, mat_index=silver)
    knob = GEAR + Vector((0, 0.006, 0.160))
    pad(bm, Matrix.Translation(knob), (0.024, 0.029, 0.026), power=2.6, segments=20, rings=8, mat_index=leather)
    pad(bm, Matrix.Translation(knob + Vector((0, 0, 0.022))), (0.020, 0.024, 0.006), power=3.2, segments=12, rings=4, mat_index=plastic)
    lift = knob.z + 0.0275
    for text, dy in (("1 3 5", -0.008), ("2 4 R", 0.008)):
        lettering(bm, text, 0.0105, lambda u, v, dy=dy: (Vector((knob.x - u, knob.y + dy - v, lift)), up), 0.0006, silver)
    # The armrest: a charcoal box with rounded edges and a padded lid, sewn like the seats, hinged at the back.
    half = (0.100, 0.1135, 0.072)
    cushion(bm, Matrix.Translation((0, 0.3265, 0.476)), half, 0.012,
            (cushion_lines(half[0], 0.012, 1.0), cushion_lines(half[1], 0.012, 1.0), cushion_lines(half[2], 0.012, 1.0)), None,
            lambda x, y: trim)
    half = (0.097, 0.118, 0.024)
    cushion(bm, Matrix.Translation((0, 0.328, 0.563)), half, 0.018,
            (cushion_lines(half[0], 0.018, 0.03, extra=(-0.066, 0.066)), cushion_lines(half[1], 0.018, 0.04), cushion_lines(half[2], 0.018, 1.0)),
            lambda x, y: 0.005 * max(0.0, 1 - (x / 0.08) ** 2) - 0.0025 * seam(abs(x) - 0.066, 0.0035), lambda x, y: leather)
    box(bm, (-0.03, 0.208, 0.536), (0.03, 0.214, 0.552), plastic)  # the lid's catch


# --- climate panel -----------------------------------------------------------------------------------------
# Under the stack's vents: three knurled knobs, each with a round display in its face (driver's temperature, fan, passenger's
# temperature), and a row of switches with the hazard button in the middle.

CLIMATE_Z = 0.612  # the knobs' centre line
SWITCH_Z = 0.566


def stack_frame(x, z, out=0.0):
    """A frame on the stack's face at (x, z): x across it, y up it, z out of it into the cabin, `out` in front of it."""
    p, du, dv, n = cabin.frame(cabin.stack_point, x, z)
    if n.y < 0:
        n = -n
    return axes_matrix(p + n * out, -du, dv)  # x to the right as seen from the cabin, so z comes out of the face


def climate_panel(bm):
    """0 black plastic, 1 satin silver, 2 screen."""
    plastic, silver, screen = range(3)
    flat(bm, stack_frame(0, 0.592), rect(-0.128, -0.042, 0.128, 0.044), 0.003, mat_index=plastic)
    for x in (-0.088, 0.0, 0.088):
        m = stack_frame(x, CLIMATE_Z, 0.003)
        teeth = 24
        ring = [(0.0225 if k % 2 else 0.0215) * Vector((math.cos(math.tau * k / (2 * teeth)), math.sin(math.tau * k / (2 * teeth)), 0))
                for k in range(2 * teeth)]
        flat(bm, m, [(p.x, p.y) for p in ring], 0.016, mat_index=silver)
        flat(bm, m, disc(0.0185, 16), 0.0175, mat_index=plastic)
        flat(bm, m, disc(0.0145, 16), 0.0004, lift=0.0175, mat_index=screen)
    for k, x in enumerate((-0.108, -0.074, -0.040, 0.040, 0.074, 0.108)):
        flat(bm, stack_frame(x, SWITCH_Z, 0.003), rect(-0.014, -0.0065, 0.014, 0.0065), 0.004, mat_index=plastic)
        flat(bm, stack_frame(x, SWITCH_Z, 0.007), rect(-0.004, 0.0015, 0.004, 0.0025), 0.0004, mat_index=silver)


def hazard_button(bm):
    """0 black plastic, 1 red: a rounded key with the red triangle on it."""
    m = stack_frame(0, SWITCH_Z, 0.003)
    pad(bm, m @ Matrix.Translation((0, 0, 0.004)), (0.018, 0.0095, 0.004), power=3.4, segments=12, rings=4, mat_index=0)
    corners = [Vector((0.0075 * math.cos(a), 0.0075 * math.sin(a) - 0.0012, 0)) for a in (math.pi / 2, math.pi / 2 + math.tau / 3,
                                                                                         math.pi / 2 + 2 * math.tau / 3)]
    for a, b in zip(corners, corners[1:] + corners[:1]):
        along, side = (b - a).normalized(), (b - a).normalized().cross(Vector((0, 0, 1))) * 0.0009
        flat(bm, m, [(p.x, p.y) for p in (a - side, b - side, b + side, a + side)], 0.0006, lift=0.0079, mat_index=1)


def hazard_normal():
    return (stack_frame(0, SWITCH_Z).to_3x3() @ Vector((0, 0, 1))).normalized()


def hazard_centre():
    return stack_frame(0, SWITCH_Z, 0.007).translation


# --- the screens ---------------------------------------------------------------------------------------------
# Instruments: an 8 inch screen at the back of the hood, tilted to the driver's eyes. The dials are drawn at rest (the
# app does not drive them); the warning symbols between them light (8.1). Infotainment: an 11 inch screen standing proud of
# the stack's gloss face, 3 mm bezel, a home screen, with five keys and the volume knob under it.

CLUSTER_AT = (-0.748, 0.873)  # its centre's y and z, in front of the driver
CLUSTER_TILT = math.radians(12)  # its top towards the driver


def cluster_matrix():
    up = Vector((0, math.sin(CLUSTER_TILT), math.cos(CLUSTER_TILT)))
    return axes_matrix(Vector((DRIVER_X, *CLUSTER_AT)), (-1, 0, 0), up)  # x to the driver's right, z out of the screen at him


def headlamp_symbol(bm, m, cu, cv, size, lines, mat_index, mirrored=False):
    """A headlamp telltale: the lamp, a D, and its beam lines (angled down for dipped, level for main and fog)."""
    k = -1 if mirrored else 1
    flat(bm, m, disc(size * 0.42, 8, cu - k * size * 0.18, cv, a0=math.pi / 2 if k > 0 else -math.pi / 2, sweep=math.pi), 0.0006,
         mat_index=mat_index)
    for i, slope in enumerate(lines):
        v = cv + size * (0.30 - 0.30 * i)
        u0, u1 = cu + k * size * 0.08, cu + k * size * 0.55
        flat(bm, m, [(u0, v - 0.0006), (u1, v - 0.0006 - slope * size), (u1, v + 0.0006 - slope * size), (u0, v + 0.0006)]
             if k > 0 else [(u1, v - 0.0006 - slope * size), (u0, v - 0.0006), (u0, v + 0.0006), (u1, v + 0.0006 - slope * size)],
             0.0006, mat_index=mat_index)


def arrow(bm, m, cu, cv, size, k, mat_index):
    """A turn arrow pointing left (k = -1) or right (k = 1)."""
    head = [(cu + k * size * 0.5, cv), (cu + k * size * 0.05, cv + size * 0.32), (cu + k * size * 0.05, cv - size * 0.32)]
    flat(bm, m, head if k > 0 else list(reversed(head)), 0.0006, mat_index=mat_index)
    u0, u1 = sorted((cu + k * size * 0.08, cu - k * size * 0.45))
    flat(bm, m, rect(u0, cv - size * 0.12, u1, cv + size * 0.12), 0.0006, mat_index=mat_index)


TELLTALE_INK = 6  # the texture coordinate of ink faces in the Telltale material, 0 to 5 being the symbols (none since the face is drawn)


# Where each warning symbol sits on the glass (cluster frame, m): the turn arrows either side of the gear and speed in
# the middle, the lamps' and the handbrake's symbols in a row under them, all below the rim's line from the driver's eyes
# (the rim hides the glass's top quarter). src/scene/clusterFace.ts leaves these places clear in what it draws.
CLUSTER_HALF = (0.100, 0.036)
TELLTALE_AT = {"turn_l": (-0.027, 0.012), "turn_r": (0.027, 0.012), "dipped": (-0.021, -0.026), "main": (-0.007, -0.026),
               "fog": (0.007, -0.026), "handbrake": (0.021, -0.026)}
TELLTALE_SIZE = 0.0085


def cluster(bm):
    """0 the face (ClusterFace), 1 the Telltale material: the warning symbols, told apart by their texture coordinate.
    Drawn with 1 to 6 the symbols (left arrow, right arrow, dipped, main, rear fog, handbrake), then folded into the one
    material. The face is the glass of a screen standing in the dashboard's dark well, which is its housing; the dials,
    the needles and the middle display are drawn on it by the app, from the car's own readings."""
    face, turn_l, turn_r, dipped, main, fog, handbrake = range(7)
    m = cluster_matrix()
    w, h = CLUSTER_HALF
    flat(bm, m, rect(-w, -h, w, h), 0.004, lift=-0.0032, mat_index=face)
    g = m @ Matrix.Translation((0, 0, 0.0008))
    size = TELLTALE_SIZE
    at = TELLTALE_AT
    arrow(bm, g, *at["turn_l"], size, -1, turn_l)
    arrow(bm, g, *at["turn_r"], size, 1, turn_r)
    headlamp_symbol(bm, g, *at["dipped"], size, (0.35, 0.35, 0.35), dipped)
    headlamp_symbol(bm, g, *at["main"], size, (0.0, 0.0, 0.0), main)
    fu, fv = at["fog"]
    headlamp_symbol(bm, g, fu, fv, size, (0.0, 0.0, 0.0), fog, mirrored=True)
    flat(bm, g, rect(fu - size * 0.65, fv - size * 0.6, fu - size * 0.54, fv + size * 0.6), 0.0006, mat_index=fog)  # the fog lamp's line
    hu, hv = at["handbrake"]
    arc(bm, g, (hu, hv), size * 0.45, size * 0.56, 0, math.tau, 12, 0.0006, 0.0, handbrake)
    lettering(bm, "P", size * 0.68, lambda u, v: (g @ Vector((hu + u, hv + v, 0)), m.to_3x3() @ Vector((0, 0, 1))), 0.0006, handbrake)
    uv = bm.loops.layers.uv.verify()
    to_face = m.inverted()
    for f in bm.faces:
        if f.material_index == face:
            # Across the glass, 0 to 1 from its lower left (the edges' faces take their rim's place).
            for loop in f.loops:
                p = to_face @ loop.vert.co
                loop[uv].uv = (min(1.0, max(0.0, (p.x + w) / (2 * w))), min(1.0, max(0.0, (p.y + h) / (2 * h))))
            continue
        for loop in f.loops:
            loop[uv].uv = (f.material_index - turn_l, 0.0)
        f.material_index = 1


def infotainment_matrix():
    """The screen's frame: on the stack's face, turned with it."""
    p = cabin.stack_point(0, 0.828)
    turn = Matrix.Rotation(cabin.STACK_TURN, 4, "Z")
    across = turn @ Vector((-1, 0, 0))  # to the right as seen from the cabin, so z comes out of the screen
    return axes_matrix(p + (turn @ Vector((0, 1, 0))) * 0.003, across, Vector((0, 0, 1)))


INFO_HALF = (0.1215, 0.0745)  # the infotainment's glass, either side of its middle and up (src/scene/infoFace.ts INFO_GLASS)
INFO_BEZEL = 0.0045


def infotainment(bm):
    """0 gloss black housing, 1 the screen (InfoFace), 2 satin silver: the volume knob's ring. A slim housing with rounded
    edges, standing 15 mm off the stack, 4.5 mm of gloss black round a glass whose pages the app draws live
    (src/scene/infoFace.ts): the map, what is playing, the trip, a row of soft keys along its foot. Its texture coordinates
    run 0 to 1 across the glass. Under it the volume knob."""
    black, screen, silver = range(3)
    m = infotainment_matrix()
    w, h = INFO_HALF
    half = (w + INFO_BEZEL, h + INFO_BEZEL, 0.0075)
    r = 0.004
    cushion(bm, m @ Matrix.Translation((0, 0, half[2] - 0.0005)), half, r,
            (cushion_lines(half[0], r, 1.0), cushion_lines(half[1], r, 1.0), cushion_lines(half[2], r, 1.0)), None, lambda x, y: black)
    front = 2 * half[2] - 0.0005
    flat(bm, m, rect(-w, -h, w, h), 0.0005, lift=front - 0.0002, mat_index=screen)
    uv = bm.loops.layers.uv.verify()
    to_face = m.inverted()
    for f in bm.faces:
        if f.material_index == screen:
            for loop in f.loops:
                p = to_face @ loop.vert.co
                # Up from the lower left, as Blender counts: glTF's export turns them to count down from the top, as the canvas does.
                loop[uv].uv = (min(1.0, max(0.0, (p.x + w) / (2 * w))), min(1.0, max(0.0, (p.y + h) / (2 * h))))
    # The volume knob under the glass: a knurled ring with a black cap.
    k = m @ Matrix.Translation((0, -h - INFO_BEZEL - 0.0125, 0))
    teeth = 24
    ring = [(0.0105 if j % 2 else 0.0099) * Vector((math.cos(math.tau * j / (2 * teeth)), math.sin(math.tau * j / (2 * teeth)), 0))
            for j in range(2 * teeth)]
    flat(bm, k, [(p.x, p.y) for p in ring], 0.013, lift=-0.003, mat_index=silver)
    flat(bm, k, disc(0.0086, 20), 0.0142, lift=-0.003, mat_index=black)


# --- belts ---------------------------------------------------------------------------------------------------
# Five, stowed: each front one from its height anchor on the B pillar down to the floor beside the sill, its tongue resting
# low; the rear outer ones from the C pillars over the backs' shoulders; the middle one from the top of the larger back.
# Buckles on short stalks beside each seat.

def belts(bm):
    """0 black (webbing, anchors, buckles), 1 satin silver (tongues, release buttons)."""
    black, silver = range(2)
    for s in (1, -1):
        inward = Vector((-s, 0, 0))

        def pillar(v, y=0.392, s=s):
            return cabin.off(lambda a, b: cabin_point(a, b, s), y, v, cabin.TRIM_IN + 0.012, Vector((-s, 0, -0.5)))

        ring = pillar(1.06)
        pad(bm, axes_matrix(ring, (0, 1, 0), (0, 0, 1)), (0.018, 0.009, 0.028), power=2.6, segments=10, rings=4, mat_index=black)
        low_x = s * (side_x(0.392, 0.80) - 0.118 - 0.008)
        path = [ring + Vector((0, 0, -0.03)), pillar(0.5), pillar(0.0), Vector((low_x, 0.392, 0.80)), Vector((low_x, 0.385, 0.55)),
                Vector((s * 0.630, 0.330, 0.330))]
        strap(bm, path, [inward] * len(path), 0.046, mat_index=black)
        tongue = Vector((low_x - s * 0.004, 0.389, 0.60))
        box(bm, tongue - Vector((0.004, 0.026, 0.028)), tongue + Vector((0.004, 0.026, 0.020)), silver)
        box(bm, tongue + Vector((-0.005, -0.012, 0.024)), tongue + Vector((0.005, 0.012, 0.034)), black)
        pad(bm, Matrix.Translation((s * 0.630, 0.330, 0.330)), (0.010, 0.020, 0.016), power=2.6, segments=8, rings=4, mat_index=black)
        # The buckle inside the seat, on a stalk from the seat's frame.
        x = s * (FRONT_X - 0.240)
        strap(bm, [(x, 0.262, 0.330), (x, 0.252, 0.420), (x, 0.246, 0.455)], [(-s, 0, 0)] * 3, 0.026, thick=0.006, mat_index=black)
        m = frame_matrix((x, 0.244, 0.482), pitch=math.radians(-16))
        pad(bm, m, (0.011, 0.020, 0.030), power=3.0, segments=10, rings=4, mat_index=black)
        pad(bm, m @ Matrix.Translation((0, -0.012, 0.010)), (0.0075, 0.010, 0.013), power=3.0, segments=8, rings=3, mat_index=silver)

    back = frame_matrix((0, *REAR_BACK), pitch=REAR_RAKE)
    for s in (1, -1):  # the rear outer belts, from the C pillars
        anchor = cabin.off(lambda a, b: cabin_point(a, b, s), 1.300, 0.55, cabin.TRIM_IN + 0.012, Vector((-s, 0, -0.5)))
        pad(bm, axes_matrix(anchor, (0, 1, 0), (0, 0, 1)), (0.016, 0.009, 0.024), power=2.6, segments=10, rings=4, mat_index=black)
        path = [anchor + Vector((0, -0.010, -0.025)), back @ Vector((s * 0.512, 0.090, 0.585)), back @ Vector((s * 0.522, -0.030, 0.582)),
                back @ Vector((s * 0.528, -0.068, 0.420)), back @ Vector((s * 0.528, -0.070, 0.150)), back @ Vector((s * 0.520, -0.040, -0.010))]
        normals = [Vector((-s, 0.3, 0)), (back.to_3x3() @ Vector((0, 0.4, 1))), (back.to_3x3() @ Vector((0, -0.5, 1))),
                   back.to_3x3() @ Vector((0, -1, 0)), back.to_3x3() @ Vector((0, -1, 0)), back.to_3x3() @ Vector((0, -1, 0))]
        strap(bm, path, normals, 0.046, mat_index=black)
        tongue = back @ Vector((s * 0.528, -0.074, 0.230))
        box(bm, tongue - Vector((0.024, 0.005, 0.026)), tongue + Vector((0.024, 0.005, 0.020)), silver)
    # The middle belt, from a reel in the top of the larger back.
    x = -0.012
    pad(bm, back @ Matrix.Translation((x, 0.040, 0.570)), (0.030, 0.020, 0.010), power=3.0, segments=10, rings=4, mat_index=black)
    path = [back @ Vector((x, 0.030, 0.578)), back @ Vector((x, -0.020, 0.560)), back @ Vector((x, -0.030, 0.40)), back @ Vector((x, -0.030, 0.10)),
            back @ Vector((x, -0.020, 0.0))]
    strap(bm, path, [back.to_3x3() @ Vector((0, -0.4, 1))] + [back.to_3x3() @ Vector((0, -1, 0))] * 4, 0.044, mat_index=black)
    # The rear buckles, at the foot of the backs.
    for x in (-0.190, -0.090, 0.150):
        m = back @ Matrix.Translation((x, -0.040, 0.050)) @ Matrix.Rotation(math.radians(22), 4, "X")
        pad(bm, m, (0.011, 0.013, 0.028), power=3.0, segments=10, rings=4, mat_index=black)
        pad(bm, m @ Matrix.Translation((0, -0.010, 0.012)), (0.0075, 0.006, 0.010), power=3.0, segments=8, rings=3, mat_index=silver)


# --- the mirror -------------------------------------------------------------------------------------------------
# Frameless, on a stem from the top of the windscreen, with the camera housing behind it against the glass.

MIRROR_AT = Vector((0.0, -0.240, 1.282))


def rear_mirror(bm):
    """0 black plastic, 1 mirror glass."""
    mount = Vector((0.0, -0.296, 1.346))
    pad(bm, axes_matrix(mount + Vector((0, -0.004, 0.002)), (1, 0, 0), (0, -0.55, 0.83)), (0.034, 0.030, 0.014), power=3.0, segments=12,
        rings=4, mat_index=0)
    rod(bm, mount + Vector((0, 0.010, -0.010)), MIRROR_AT + Vector((0, -0.016, 0.014)), 0.0065, segments=8, mat_index=0)
    m = Matrix.Translation(MIRROR_AT) @ Matrix.Rotation(math.radians(10), 4, "Z") @ Matrix.Rotation(math.radians(-10), 4, "X")
    pad(bm, m, (0.116, 0.011, 0.032), power=3.2, segments=16, rings=5, mat_index=0)
    pad(bm, m @ Matrix.Translation((0, 0.0095, 0)), (0.113, 0.003, 0.029), power=3.6, segments=16, rings=3, mat_index=1)
