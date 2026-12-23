"""The finished cabin (docs/CAR_REVAMP.md section 7, phase 8): carpet, door cards, headliner, pillar and boot trim, and the
dashboard. The rule: no painted metal shows from any seat or through any window with the doors shut.

Blender's axes, in metres: the car faces -Y, its left is +X, Z is up. Right-hand drive: the driver sits at -X.

build.py builds it and lends it its helpers (panel, box, the materials, the body's surfaces): `use(globals())` first. Names
this file defines itself are kept.

Every piece lies on the same surfaces as the skin (`side_x`, `cabin_point`, `face_point`), a fixed distance inside it, so it
follows the body if the shape changes. Trim is in bands of one material each that butt without a seam, as the body panels
do: their rows meet at the same heights.
"""
import math

from mathutils import Matrix, Vector


def use(names):
    """Takes build.py's helpers, then makes the cabin's materials."""
    for key, value in names.items():
        if not key.startswith("__") and key not in globals():
            globals()[key] = value
    global CARPET, CARPET_MAT, HEADLINER, SOFT, TRIM, FABRIC, LEATHER, ACCENT, STITCH
    # Section 7.3: dark charcoal below, mid grey seat centres, light grey headliner and pillars; phase 11 made the warm
    # accent a dark graphite satin trim and the stitching light grey thread, as in most cars (provisional, section 13).
    CARPET = material("Carpet", srgb("#2E3033"), roughness=0.95, textured=True)
    CARPET_MAT = material("CarpetMat", srgb("#232528"), roughness=0.98, textured=True)
    HEADLINER = material("Headliner", srgb("#B9B7B1"), roughness=0.9, textured=True)
    SOFT = material("SoftTouch", srgb("#2B2D30"), roughness=0.72, textured=True)
    TRIM = material("TrimCharcoal", srgb("#26282B"), roughness=0.66, textured=True)
    FABRIC = material("SeatFabric", srgb("#5A5D61"), roughness=0.92, textured=True)
    LEATHER = material("Leatherette", srgb("#2F3033"), roughness=0.5, textured=True)
    ACCENT = material("Accent", srgb("#3A3D42"), metallic=0.3, roughness=0.45, textured=True)
    STITCH = material("Stitching", srgb("#A9ACB0"), roughness=0.85)


def smooth_max(a, b, r=0.012):
    return (a + b + math.sqrt((a - b) ** 2 + r * r)) / 2


def plateau(x, a, b, ramp):
    """1 between a and b, falling to 0 over `ramp` either side, smoothly."""
    return ease(a - ramp, a, x) * (1 - ease(b, b + ramp, x))


def belt(y):
    """The foot of the side glass, where the trim meets it: (half width, height)."""
    p = cabin_point(y, 0.0)
    return p.x, p.z


def frame(point, u, v):
    """A point on a surface with its two directions and normal."""
    p = point(u, v)
    du = (point(u + 1e-3, v) - point(u - 1e-3, v)).normalized()
    dv = (point(u, v + 1e-3) - point(u, v - 1e-3)).normalized()
    return p, du, dv, du.cross(dv).normalized()


def sign_on(point, u, v, text, size, height, mat_index, flip=False, lift=0.0008):
    """Raised letters on a surface, reading along u."""
    p, du, dv, n = frame(point, u, v)
    if flip:
        du, n = -du, -n
    lettering(bm_of[0], text, size, lambda a, b: (p + du * a + dv * b + n * lift, n), height, mat_index)


bm_of = [None]  # the mesh `sign_on` writes into


def off(point, u, v, out, towards):
    """A point `out` off a surface towards the side that faces `towards`. Inside the cabin "away from the car" means nothing."""
    p, _, _, n = frame(point, u, v)
    if n.dot(towards) < 0:
        n = -n
    return p + n * out


def inner_well(bm, point, us, vs, depth, towards, mat_index=0, wall=0.002):
    """The sides of an opening in a surface facing `towards`, `depth` deep, and its floor."""
    def loop(grow, out):
        u0, u1, v0, v1 = us[0] - grow, us[-1] + grow, vs[0] - grow, vs[-1] + grow
        path = [(u, v0) for u in (u0, *us[1:-1])] + [(u1, v) for v in (v0, *vs[1:-1])]
        path += [(u, v1) for u in (u1, *us[-2:0:-1])] + [(u0, v) for v in (v1, *vs[-2:0:-1])]
        return [bm.verts.new(off(point, u, v, -out, towards)) for u, v in path]

    rings = [loop(0, 0.0), loop(0, depth), loop(wall, depth), loop(wall, 0.0)]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for k in range(n):
            bm.faces.new((a[k], b[k], b[(k + 1) % n], a[(k + 1) % n])).material_index = mat_index
    panel(bm, point, us, vs, offset=-depth, thickness=0.003, mat_index=mat_index, outward=towards)


def inner_slat(bm, point, a, b, half, front, back, towards, mat_index=0):
    """A thin bar across an opening, from `front` to `back` behind the surface."""
    along = Vector((b[0] - a[0], b[1] - a[1], 0)).normalized()
    side = Vector((-along.y, along.x, 0)) * half
    rings = []
    for t in (0.0, 1.0):
        u, v = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        rings.append([bm.verts.new(off(point, u + side.x * k, v + side.y * k, -d, towards))
                      for k, d in ((-0.4, front), (0.4, front), (1, back), (-1, back))])
    faces = [bm.faces.new(rings[0]), bm.faces.new(list(reversed(rings[-1])))]
    faces += [bm.faces.new((rings[0][j], rings[1][j], rings[1][(j + 1) % 4], rings[0][(j + 1) % 4])) for j in range(4)]
    for f in faces:
        f.material_index = mat_index


def new_verts(bm, build):
    """Builds with `build(bm)` and returns the vertices it made, to move them."""
    before = set(bm.verts)
    build(bm)
    return [v for v in bm.verts if v not in before]


# --- carpet -------------------------------------------------------------------------------------
# One moulded piece from the bulkhead to under the rear seat, over the floor, the toe pans, the tunnel and the
# seat crossmembers, with four mats, a footrest and the sill scuff plates.

CARPET_T = 0.010  # how thick it stands over the steel
CROSSMEMBERS = (-0.13, 0.23)
HEEL = (0.545, 0.578)
SEAT_RAIL = (0.598, 0.652)  # the carpet climbs the heel kick here, in front of its steel face at 0.58


def floor_z(x, y):
    """The carpet's top at (x, y)."""
    a = abs(x)
    if y < TOE_Y:
        base = PAN_Z + (y - TOE_Y) / (BULKHEAD_Y - TOE_Y) * (0.40 - PAN_Z)
    else:
        base = PAN_Z
    if a > 0.14:  # the seat crossmembers, under the runners
        base += 0.047 * max(plateau(y, c - 0.030, c + 0.030, 0.028) for c in CROSSMEMBERS) * ease(0.14, 0.175, a)
    base = max(base, PAN_Z + (SEAT_PAN_Z - PAN_Z) * ease(*HEEL, y))
    # The rear seat's mounting rail, across the floor behind the heel kick. (It was a max with the seat pan's height, which
    # lifted the whole front floor 11 cm, over the seat rails and the pedals' pads, until phase 12.)
    base += 0.042 * plateau(y, *SEAT_RAIL, 0.010)
    z = base + CARPET_T
    if BULKHEAD_Y < y < 0.62:
        # The tunnel: level on top, its sides sloping out to the floor, the carpet 8 mm out from the steel.
        side = 0.40 + CARPET_T - (a - 0.108) / 0.04 * (0.40 - PAN_Z + 0.014)
        tunnel = min(0.40 + CARPET_T, side) * (1 - ease(0.585, 0.62, y)) + base * ease(0.585, 0.62, y)
        z = smooth_max(z, tunnel, 0.006)
    return z


def carpet(bm):
    """0 carpet, 1 mats, 2 scuff plates (satin silver), 3 their black plastic."""
    xs = sorted({*steps(-0.652, 0.652, 14), *(s * x for s in (1, -1) for x in steps(0.096, 0.18, 6))})
    ys = sorted({*steps(BULKHEAD_Y + 0.009, 0.86, 18), *steps(TOE_Y - 0.03, TOE_Y + 0.02, 3), *steps(HEEL[0] - 0.01, HEEL[1] + 0.012, 5), *steps(SEAT_RAIL[0] - 0.012, SEAT_RAIL[1] + 0.012, 5),
                 *(c + d for c in CROSSMEMBERS for d in steps(-0.06, 0.06, 4))})
    def floor(x, y):
        """The carpet's top. Its outer front corners, on the toe pan by the bulkhead, come in to the front wheelhouses' line:
        out to the sills there, a front tyre at full lock and full bump grazed their underside (phase 12)."""
        a = abs(x)
        if a > 0.55:
            a = 0.55 + (a - 0.55) * (1 - 0.51 * (1 - ease(-0.905, -0.875, y)))
        return Vector((math.copysign(a, x), y, floor_z(a, y)))

    panel(bm, floor, xs, [y for y in ys if y <= 0.86], offset=0.0, thickness=0.010, edges="uUv", outward=Vector((0, 0, 1)))
    # Behind that, between the rear wheelhouses, under the rear seat.
    narrow = REAR_WELL_X - 0.006
    panel(bm, floor, sorted({*steps(-narrow, narrow, 8), *(s * x for s in (1, -1) for x in (0.12, 0.18))}), steps(0.86, 0.98, 2),
          offset=0.0, thickness=0.010, edges="uUV", outward=Vector((0, 0, 1)))
    # Up the bulkhead to under the dashboard, between the A pillars' feet.
    def wall(x, z):
        """Its lower outer corners come in as the floor's do, clear of the front tyres (phase 12)."""
        a = abs(x)
        if a > 0.55:
            a = 0.55 + (a - 0.55) * (1 - 0.51 * (1 - ease(0.40, 0.46, z)))
        return Vector((math.copysign(a, x), BULKHEAD_Y + 0.009, z))

    panel(bm, wall, steps(-0.652, 0.652, 12), steps(0.388, 0.62, 2), offset=0.0, thickness=0.006, edges="uUV",
          outward=Vector((0, 1, 0)))

    def mat(x0, x1, y0, y1):
        # 4 mm proud of the carpet, 10 mm thick: its back, sunk in the carpet, then needs only the rows where the floor bends
        # (a skin under 9 mm keeps every row), which pays for phase 12's clutch and accelerator.
        panel(bm, lambda x, y: Vector((x, y, floor_z(x, y) + 0.004)), steps(x0, x1, 5), steps(y0, y1, 6), offset=0.0, thickness=0.010,
              edges="uUvV", mat_index=1, outward=Vector((0, 0, 1)))

    for s in (1, -1):
        a, b = sorted((s * 0.19, s * 0.60))
        mat(a, b, -0.80 if s < 0 else -0.86, -0.27)  # the driver's stops short of the pedals' sweep
        mat(a, b, 0.29, 0.53)
    # The driver's footrest, left of the pedals on the toe pan.
    panel(bm, lambda x, y: Vector((x, y, floor_z(x, y) + 0.022)), steps(-0.255, -0.185, 4), steps(-0.875, -0.79, 6), offset=0.0,
          thickness=0.02, edges="uUvV", mat_index=3, outward=Vector((0, 0, 1)))

    # Scuff plates over each sill: up its inner face from the carpet, over its top, and down outside to the door's seal.
    for s in (1, -1):
        outline = [(0.648, PAN_Z + CARPET_T - 0.004), (0.648, 0.333), (0.656, 0.343), (0.774, 0.343), (0.792, 0.326), (0.796, 0.300),
                   (0.786, 0.300), (0.782, 0.322), (0.770, 0.334), (0.660, 0.334), (0.660, PAN_Z + CARPET_T - 0.004)]
        prism_y(bm, [(s * x, z) for x, z in (outline if s > 0 else reversed(outline))], -0.885, 0.895, mat_index=3)
        bm_of[0] = bm
        for y0, y1 in ((-0.70, 0.20), (0.48, 0.82)):  # a satin insert by each door, the front ones lettered
            box(bm, (min(s * 0.690, s * 0.750), y0, 0.343), (max(s * 0.690, s * 0.750), y1, 0.3455), 2)
        sign_on(lambda u, v: Vector((s * (0.72 - v), u, 0.3455)), -0.25, 0.0, "ASTER", 0.026, 0.0008, 3, flip=s < 0)


def bezel(bm, point, x0, x1, z0, z1, radius, width, towards, mat_index=0, lift=0.0018, depth=0.004):
    """A trim ring round an opening x0..x1, z0..z1 in a surface: its inner edge a rounded rectangle (`radius` at the
    corners), `width` wide, standing `lift` off the surface, its lip turning `depth` into the opening (phase 11: the square
    rings looked cut from tape)."""
    def outline(grow, r):
        a0, a1, b0, b1 = x0 - grow, x1 + grow, z0 - grow, z1 + grow
        pts = []
        corners = [(a1 - r, b0 + r, -math.pi / 2), (a1 - r, b1 - r, 0.0), (a0 + r, b1 - r, math.pi / 2), (a0 + r, b0 + r, math.pi)]
        for k, (cu, cv, start) in enumerate(corners):
            for j in range(5):
                a = start + (math.pi / 2) * j / 4
                pts.append((cu + r * math.cos(a), cv + r * math.sin(a)))
            nu, nv, _ = corners[(k + 1) % 4]
            eu, ev = cu + r * math.cos(start + math.pi / 2), cv + r * math.sin(start + math.pi / 2)
            fu, fv = nu + r * math.cos(corners[(k + 1) % 4][2]), nv + r * math.sin(corners[(k + 1) % 4][2])
            pts += [(eu + (fu - eu) * t, ev + (fv - ev) * t) for t in (0.25, 0.5, 0.75)]
        return pts

    inner, outer = outline(0.0, radius), outline(width, radius + width)
    rings = [[bm.verts.new(off(point, u, v, -depth, towards)) for u, v in inner],
             [bm.verts.new(off(point, u, v, lift, towards)) for u, v in inner],
             [bm.verts.new(off(point, u, v, lift * 0.85, towards)) for u, v in outline(width * 0.5, radius + width * 0.5)],
             [bm.verts.new(off(point, u, v, -0.0004, towards)) for u, v in outer]]
    n = len(inner)
    for a, b in zip(rings, rings[1:] + rings[:1]):  # closed under the surface, so its faces turn outwards
        for k in range(n):
            bm.faces.new((a[k], b[k], b[(k + 1) % n], a[(k + 1) % n])).material_index = mat_index


# --- door cards ---------------------------------------------------------------------------------
# On each door's inside, a child of the door so it opens and explodes with it. From the bottom: a lower panel in hard
# charcoal with a bottle pocket and a speaker, a padded armrest, a fabric insert, and a soft rolled top that meets the
# glass. Positions across are insets from the door skin at the same height.

def door_bottom(rear):
    if not rear:
        return lambda y: SILL_Z + 0.018
    return lambda y: arch_z(y, SILL_Z, DOOR_ARCH_RADIUS, CLAD_POWER) + 0.018


def card_point(side, rear, arm):
    """A point on a door card: y along the door, and a row k, whose height and inset are tabled below; rows that fall below
    the rear door's arched foot lie along it."""
    low = door_bottom(rear)

    def inset(y, k):
        width = 0.072 * arm(y)  # the armrest stands out of the card along its middle
        rows = [
            (0.040, None), (0.060, 0.400), (0.068, 0.480), (0.072, 0.560), (0.076, 0.588),  # lower panel: 0..4
            (0.085 + width, 0.602), (0.092 + width, 0.624), (0.086 + width, 0.642), (0.070 + width * 0.55, 0.651), (0.100, 0.662),  # 4..9
            (0.098, 0.700), (0.094, 0.780), (0.097, 0.842),  # insert: 9..12
            (0.110, 0.872), (0.104, 0.912), (None, None),  # rolled top: 12..15
        ]
        i = min(int(k), len(rows) - 2)
        t = k - i
        bottom = low(y)
        top = cabin_point(y, 0.13)  # just above the glass's lower edge, so the door's steel never shows under it
        top_x, top_z = top.x, top.z

        def resolve(d, z, j):
            if rear and d is not None:
                d = max(d, 0.066 + 0.05 * plateau(y, 0.85, 0.925, 0.045))
            if z is None:
                z = bottom if j == 0 else top_z
            z = max(z, bottom + 0.0015 * j)
            if d is None:
                return top_x - 0.010, z
            return side_x(y, min(z, top_z - 0.01)) - d, z

        # A smooth curve through the rows (phase 11: straight between them, the card looked folded from board), keeping
        # the bottom and the top where they are.
        p = [Vector(resolve(*rows[j], j)) for j in (max(i - 1, 0), i, i + 1, min(i + 2, len(rows) - 1))]
        q = 0.5 * ((2 * p[1]) + (-p[0] + p[2]) * t + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * t * t
                   + (-p[0] + 3 * p[1] - 3 * p[2] + p[3]) * t ** 3)
        return Vector((side * q.x, y, q.y))

    return inset


def door_card(y0, y1, side, rear, driver):
    """0 charcoal (lower panel, pocket, speaker, switches), 1 soft (armrest and top), 2 fabric, 3 chrome."""
    arm = (lambda y: plateau(y, y0 + 0.10, y1 - 0.12, 0.10)) if not rear else (lambda y: plateau(y, y0 + 0.06, y1 - 0.20, 0.08))

    def build(bm):
        point = card_point(side, rear, arm)
        ys = steps(y0, y1, 14)
        inward = Vector((-side, 0, 0))
        for k0, k1, n, mat_index, edges in ((0, 4, 6, 0, "uUv"), (4, 9, 11, 1, "uU"), (9, 12, 4, 2, "uU"), (12, 15, 6, 1, "uUV")):
            panel(bm, point, ys, steps(k0, k1, n), offset=0.0, thickness=0.010, edges=edges, mat_index=mat_index, outward=inward)

        def on(y, z, out=0.0):
            """A point on the card's face at height z, `out` towards the cabin."""
            k = solve(lambda k: point(y, k).z, 0.0, 12.0, z)
            return point(y, k) + inward * out

        # A bottle pocket along the lower panel: a bin standing out of it, open at the top, closing into the card at its
        # foot and ends.
        p0, p1 = (y0 + 0.26, y1 - 0.08) if not rear else (y0 + 0.20, y1 - 0.26)
        depth, z_low, z_top = (0.050, 0.405, 0.505) if not rear else (0.040, 0.425, 0.495)
        rows = [(0.0, 0.0), (0.03, 0.70), (0.10, 0.95), (0.5, 1.0), (1.0, 1.0), (1.03, 0.94), (1.0, 0.86)]

        def pocket(y, k):
            i = min(int(k), len(rows) - 2)
            t = k - i
            zf = rows[i][0] + (rows[i + 1][0] - rows[i][0]) * t
            of = rows[i][1] + (rows[i + 1][1] - rows[i][1]) * t
            z = z_low + (z_top - z_low) * zf
            return on(y, max(z, door_bottom(rear)(y) + 0.02), depth * of * plateau(y, p0, p1, 0.035) + 0.001)

        if p1 - p0 > 0.1:
            panel(bm, pocket, steps(p0 - 0.035, p1 + 0.035, 12), steps(0, len(rows) - 1, 6), offset=0.0, thickness=0.003, mat_index=0,
                  outward=inward)
        # A speaker grille low at the front: a black disc with rings.
        centre_y, centre_z, radius = (y0 + 0.13, 0.475, 0.062) if not rear else (y0 + 0.11, 0.53, 0.05)
        c, _, _, _ = frame(lambda y, z: on(y, z), centre_y, centre_z)
        axis = inward
        for r0, r1, h, mat_index in ((radius + 0.006, radius, 0.006, 0), (radius, 0.0, 0.003, 0)):
            rod(bm, c + axis * (0.001), c + axis * h, r0, segments=24, mat_index=mat_index)
        for r in steps(0.020, radius - 0.012, 2):
            tube(bm, [c + axis * 0.004 + Vector((0, math.cos(a) * r, math.sin(a) * r)) for a in steps(0, math.tau, 16)], 0.0016, segments=3,
                 mat_index=0)
        # The release handle in its recess, at the front of the insert, and a grab bar over the armrest.
        hy = y0 + (0.20 if not rear else 0.13)
        well_centre = on(hy, 0.785)
        box(bm, (min(well_centre.x, well_centre.x + side * -0.006), hy - 0.055, 0.768),
            (max(well_centre.x, well_centre.x + side * -0.006), hy + 0.055, 0.804), 0)
        lever = [on(hy - 0.045, 0.786, 0.008), on(hy, 0.786, 0.014), on(hy + 0.040, 0.786, 0.010)]
        tube(bm, lever, 0.007, segments=10, mat_index=3)
        g0, g1 = (y0 + 0.42, y1 - 0.22) if not rear else (y0 + 0.24, y1 - 0.30)
        if g1 - g0 > 0.08:
            bar = [on(g0, 0.700, 0.0), on(g0 + 0.03, 0.706, 0.045), on(g1 - 0.03, 0.706, 0.045), on(g1, 0.700, 0.0)]
            tube(bm, bar, 0.011, segments=8, mat_index=0)
        # Window switches at the front of the armrest: four on the driver's door, one on the others.
        count = 4 if driver else 1
        sy = y0 + (0.22 if not rear else 0.12)
        top = on(sy + 0.05, 0.640, 0.0)
        top.z = point(sy + 0.05, 7.2).z
        x_out = point(sy + 0.05, 6.6).x
        pod_x0, pod_x1 = sorted((x_out + side * 0.006, x_out + side * 0.062))
        pod_y1 = sy + 0.035 * count + 0.02
        blob(bm, ((pod_x0 + pod_x1) / 2, (sy + pod_y1) / 2, top.z + 0.004), ((pod_x1 - pod_x0) / 2, (pod_y1 - sy) / 2, 0.008), power=4.0,
             segments=24, rings=8, mat_index=0)
        for i in range(count):
            a = sy + 0.012 + 0.035 * i
            blob(bm, ((pod_x0 + pod_x1) / 2, a + 0.012, top.z + 0.0125), ((pod_x1 - pod_x0) / 2 - 0.010, 0.012, 0.0045), power=3.0,
                 segments=16, rings=6, mat_index=0)

    return build


# --- headliner ----------------------------------------------------------------------------------

HEADLINER_V = 1.86  # where it meets the roof rails' trim, just under the roof edge
HEADLINER_DROP = 0.05  # below the roof skin


def headliner_point(y, t):
    """On the roof's inside, then down by the extra drop at its edges, where the roof bows bend down to the rails."""
    a = HEADLINER_V
    p = cabin_point(y, CABIN_V - abs(t) * (CABIN_V - a), 1 if t >= 0 else -1)
    return p - Vector((0, 0, 0.016 * ease(0.55, 0.92, abs(t))))


def headliner(bm):
    """0 lining, 1 black plastic, 2 the roof lamps' lenses (LitCabin)."""
    panel(bm, headliner_point, steps(-0.232, 1.590, 20), steps(-1, 1, 14), offset=HEADLINER_DROP, thickness=0.010, edges="uUvV",
          outward=Vector((0, 0, -1)))

    def under(y, x, drop=0.0):
        """A point on the lining's face above (x, y), `drop` below it."""
        t = math.copysign(solve(lambda t: headliner_point(y, t).x, 0.0, 1.0, abs(x)), x) if x else 0.0
        p, _, _, n = frame(headliner_point, y, t)
        if n.z > 0:
            n = -n
        return p + n * (HEADLINER_DROP + drop)

    # Sun visors, folded up against the lining, on a hinge rod at their outer end.
    for s in (1, -1):
        y, x = -0.10, s * 0.33
        c = under(y, x, 0.016)
        tilt = math.atan2(under(y + 0.05, x).z - under(y - 0.05, x).z, 0.10)
        verts = new_verts(bm, lambda bm: blob(bm, (0, 0, 0), (0.175, 0.080, 0.0115), power=3.2, segments=16, rings=5))
        bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(tilt, 3, "X"))
        bmesh.ops.translate(bm, verts=verts, vec=c)
        hinge = under(y - 0.045, s * 0.53, 0.004)
        rod(bm, hinge, hinge + Vector((0, 0, -0.012)), 0.009, segments=12, mat_index=1)
        rod(bm, hinge + Vector((0, 0, -0.012)), Vector((s * 0.50, y - 0.045, c.z)), 0.0045, segments=10, mat_index=1)
        clip = under(y - 0.045, s * 0.12, 0.006)
        blob(bm, clip, (0.014, 0.010, 0.006), segments=12, rings=6, mat_index=1)
    # Grab handles over the passenger's door and both rear doors.
    for s, y in ((1, -0.05), (1, 0.70), (-1, 0.70)):
        ends = [under(y + d, s * 0.505, 0.0) for d in (-0.11, 0.11)]
        mid = [under(y + d, s * 0.47, 0.042) for d in (-0.075, 0.075)]
        tube(bm, [ends[0], mid[0], mid[1], ends[1]], 0.010, segments=8, mat_index=1)
        for e in ends:
            blob(bm, e, (0.016, 0.020, 0.008), segments=12, rings=6, mat_index=1)
    # Roof lamps: over the mirror, and over the rear seat. Their lenses are a circuit, LitCabin (phase 9).
    for y, half in ((-0.10, (0.075, 0.045, 0.010)), (0.95, (0.055, 0.040, 0.008))):
        c = under(y, 0.0, 0.004)
        blob(bm, c, half, power=3.0, segments=16, rings=6, mat_index=1)
        for dx in ((-0.035, 0.035) if half[0] > 0.06 else (0.0,)):
            blob(bm, c + Vector((dx, 0.004, -half[2] + 0.0005)), (0.026, 0.022, 0.004), power=3.0, segments=12, rings=4, mat_index=2)


# --- pillar trim ------------------------------------------------------------------------------------

TRIM_IN = 0.032  # how far inside the cabin's surface the pillar covers lie


def pillar_trim(bm):
    """0 light grey (upper covers), 1 charcoal (lower covers, kick panels, the airbag tags)."""
    for s in (1, -1):
        inward = Vector((-s, 0, -0.5))

        def cover(y0, y1, v0, v1, count, mat_index=0, edges="uUvV"):
            panel(bm, lambda y, v: cabin_point(y, v, s), steps(y0, y1, count[0]), steps(v0, v1, count[1]), offset=TRIM_IN, thickness=0.010,
                  edges=edges, mat_index=mat_index, outward=inward)

        def a_pillar(y, k, s=s):
            towards = Vector((-s, 0, -0.5))
            if k <= 1:
                return off(lambda a, b: cabin_point(a, b, s), y, 2.14 - 0.405 * k, TRIM_IN, towards)
            t = k - 1
            return off(lambda a, b: cabin_point(a, b, s), y, 1.735 - 0.035 * t, TRIM_IN - 0.022 * t, towards)

        panel(bm, a_pillar, steps(-0.886, -0.214, 10), [0, 0.5, 1, 2], offset=0.0, thickness=0.010, edges="uUvV", outward=inward)
        cover(0.342, 0.448, 0.015, 1.875, (2, 12))  # B pillar above the belt
        cover(1.024, 1.088, 0.015, 1.875, (1, 12))  # the post between the rear door and the quarter glass
        cover(1.266, CABIN_END - 0.014, 0.015, 1.875, (8, 8))  # C pillar and the side of the tailgate's opening
        # The roof rail over the doors, from behind the headliner's edge down to the glass's top, where a lip turns out to
        # meet it under the steel.
        def rail(y, k, s=s):
            towards = Vector((-s, 0, -0.5))
            if k <= 1:
                return off(lambda a, b: cabin_point(a, b, s), y, 1.95 - 0.27 * k, TRIM_IN, towards)
            t = k - 1
            return off(lambda a, b: cabin_point(a, b, s), y, 1.68 - 0.012 * t, TRIM_IN - 0.024 * t, towards)

        panel(bm, rail, steps(-0.240, 1.290, 18), [0, 0.5, 1, 2], offset=0.0, thickness=0.010, edges="uUvV", mat_index=0, outward=inward)
        bm_of[0] = bm
        towards = Vector((-s, 0, -0.5))
        sign_on(lambda y, v: off(lambda a, b: cabin_point(a, b, s), y, v, TRIM_IN, towards), -0.58, 1.93, "AIRBAG", 0.011, 0.0006, 1,
                flip=s > 0)

        # Below the belt, the B pillar shows between the door cards; in the footwells, the A pillar's foot (kick panels).
        def lower_b(y, z):  # proud of the door cards, over their ends, so no gap shows beside them
            return Vector((s * (side_x(y, min(z, 0.9)) - 0.118), y, z))

        top = cabin_point(0.395, 0.02).z
        panel(bm, lower_b, steps(0.346, 0.440, 4), steps(0.343, top, 8), offset=0.0, thickness=0.004, edges="uUvV", mat_index=1,
              outward=Vector((-s, 0, 0)))
        # The kick panels, round the footwell's outer front corner.
        panel(bm, lambda y, z: Vector((s * 0.768, y, z)), steps(-0.912, -0.792, 3), steps(PAN_Z + 0.03, 0.60, 4), offset=0.0, thickness=0.004,
              edges="uUvV", mat_index=1, outward=Vector((-s, 0, 0)))
        panel(bm, lambda x, z: Vector((s * x, -0.884, z)), steps(0.640, 0.768, 3), steps(PAN_Z + 0.006, 0.60, 4), offset=0.0, thickness=0.004,
              edges="uUvV", mat_index=1, outward=Vector((0, 1, 0)))

        # Over the rear wheelhouse beside the rear seat: up its wall, then out under the rear door card's foot.
        def arch_cover(y, k):
            zc = door_bottom(True)(y) - 0.004
            rows = [(REAR_WELL_X - 0.014, SEAT_PAN_Z), (REAR_WELL_X - 0.014, zc - 0.03), (REAR_WELL_X + 0.006, zc),
                    (side_x(y, zc) - 0.032, zc)]
            i = min(int(k), len(rows) - 2)
            t = k - i
            (x0, z0), (x1, z1) = rows[i], rows[i + 1]
            return Vector((s * (x0 + (x1 - x0) * t), y, z0 + (z1 - z0) * t))

        panel(bm, arch_cover, steps(0.84, 1.03, 8), steps(0, 3, 6), offset=0.0, thickness=0.004, edges="uUv", mat_index=1,
              outward=Vector((-s, 0, 0.3)))


# --- boot ---------------------------------------------------------------------------------------------

def boot_side_point(s):
    """The boot's side lining: down at the floor along the wheelhouse's wall, over it, then up the body side to the belt."""
    def point(y, k):
        top = cabin_point(y, 0.13)
        bx, bz = top.x, top.z - 0.003
        rows = [
            (REAR_WELL_X - 0.014, BOOT_Z + 0.012), (REAR_WELL_X - 0.014, 0.735), (REAR_WELL_X + 0.012, 0.768), (None, 0.800),
            (None, bz - 0.030), ("top", bz + 0.003),
        ]
        i = min(int(k), len(rows) - 2)
        t = k - i

        def at(row):
            x, z = row
            if x is None:
                x = side_x(y, z) - 0.075
            elif x == "top":
                x = bx - 0.012
            return x, z

        (x0, z0), (x1, z1) = at(rows[i]), at(rows[i + 1])
        return Vector((s * (x0 + (x1 - x0) * t), y, z0 + (z1 - z0) * t))

    return point


SHELF_Z = 0.952


def boot_trim(bm):
    """0 carpet, 1 charcoal plastic, 2 the lamp's lens (LitCabin)."""
    # The floor board over the spare wheel, with a strap to lift it.
    panel(bm, lambda x, y: Vector((x, y, BOOT_Z + 0.024)), steps(-0.540, 0.540, 4), steps(1.15, 1.918, 6), offset=0.0, thickness=0.012,
          edges="uUvV", outward=Vector((0, 0, 1)))
    box(bm, (-0.05, 1.885, BOOT_Z + 0.024), (0.05, 1.910, BOOT_Z + 0.029), 1)
    for s in (1, -1):
        point = boot_side_point(s)
        panel(bm, point, steps(1.022, 1.928, 10), steps(0, 5, 8), offset=0.0, thickness=0.004, edges="uUvV", mat_index=1,
              outward=Vector((-s, 0, 0)))
        # A ledge on each lining for the parcel shelf, and the boot lamp on the left.
        x = side_x(1.6, SHELF_Z) - 0.075
        a, b = sorted((s * (x - 0.025), s * x))
        box(bm, (a, 1.29, SHELF_Z - 0.016), (b, 1.89, SHELF_Z - 0.006), 1)
        if s > 0:
            c = point(1.70, 3.5)
            blob(bm, c + Vector((-0.006, 0, 0)), (0.008, 0.045, 0.020), power=3.0, segments=16, rings=6, mat_index=1)
            blob(bm, c + Vector((-0.012, 0, 0)), (0.004, 0.036, 0.014), power=3.0, segments=16, rings=4, mat_index=2)
    # The parcel shelf, between the linings, behind the rear headrests.
    def shelf(y, t):
        half = side_x(y, SHELF_Z) - 0.075 - 0.006
        return Vector((t * half, y, SHELF_Z))

    panel(bm, shelf, steps(1.255, 1.895, 6), steps(-1, 1, 8), offset=0.0, thickness=0.012, edges="uUvV", outward=Vector((0, 0, 1)))
    # A cover over the back panel and the boot's sill, where luggage scrapes.
    prism_y(bm, [(-0.62, BOOT_Z + 0.012), (0.62, BOOT_Z + 0.012), (0.62, 0.752), (-0.62, 0.752)], 1.918, 1.942, mat_index=1)
    prism_y(bm, [(-0.62, 0.742), (0.62, 0.742), (0.60, 0.756), (-0.60, 0.756)], 1.918, 1.962, mat_index=1)
    box(bm, (-0.022, 1.955, 0.70), (0.022, 1.962, 0.745), 1)  # the tailgate's striker


def tailgate_card(bm):
    """The tailgate's inside, from over the back panel to the foot of its glass, in charcoal."""
    def point(x, z):
        return face_point(1, x, z) - Vector((0, 0.072, 0))

    top = cabin_point(CABIN_END, CABIN_V).z - 0.015
    panel(bm, point, steps(-0.585, 0.585, 12), steps(0.770, top, 8), offset=0.0, thickness=0.004, edges="uUvV", outward=Vector((0, -1, 0)))
    # A pull handle to close it from below.
    c = point(0.0, 0.80) - Vector((0, 0.004, 0))
    box(bm, (-0.07, c.y - 0.03, c.z - 0.012), (0.07, c.y, c.z + 0.008), 0)


# --- dashboard ------------------------------------------------------------------------------------------
# Across the front of the cabin: a soft top pad from the glass to a brow, a hood over the instruments, an accent strip,
# a knee panel round the steering column on the driver's side and a glovebox on the passenger's, both in charcoal, and a
# centre stack turned 8 degrees to the driver. It covers the heating unit, whose back is at y -0.685 and foot at z 0.47.

DASH_X = 0.735  # its ends, by the A pillars' feet
STACK_X = 0.155  # the centre stack's half width
STACK_TURN = math.radians(8)
STRIP = (0.805, 0.825)  # the accent strip
FACE_Y = -0.663  # the face just under the brow
CLUSTER = (-0.515, -0.205, 0.828, 0.918)  # the instruments' opening: x and z
GLOVEBOX = (0.230, 0.615, 0.560, 0.765)
VENTS = [(s * a, s * b) for s in (1, -1) for a, b in ((0.585, 0.705),)]
VENT_Z = (0.836, 0.886)


def glass_foot(x):
    """Height of the windscreen's lower edge at x."""
    a = min(abs(x), cabin_point(-0.89, 2.12).x)
    v = solve(lambda v: cabin_point(-0.89, v).x, 2.12, CABIN_V, a)
    return cabin_point(-0.89, v).z


def hood(x):
    """1 over the instruments, fading out either side."""
    return plateau(x, CLUSTER[0] + 0.01, CLUSTER[1] - 0.01, 0.05)


def brow(x):
    """The top pad's rear edge: (y, z)."""
    h = hood(x)
    return FACE_Y - 0.010 + 0.024 * h, 0.903 + 0.036 * h


def top_point(x, s):
    """The top pad, from the foot of the glass (s = 0) back to the brow (s = 1) and over it (s = 1.4)."""
    gz = glass_foot(x)
    by, bz = brow(x)
    if s <= 1:
        y = -0.890 + (by - 0.012 - -0.890) * s  # from under the windscreen's foot, clear of the wiper linkage in front of it
        z = gz - 0.024 + (bz - (gz - 0.024)) * (max(s, 0.0) ** 1.6) + 0.018 * math.sin(math.pi * s)
        return Vector((x, y, z))
    t = (s - 1) / 0.4
    a = t * math.pi / 2
    return Vector((x, by - 0.012 + 0.012 * math.sin(a), bz - 0.020 * (1 - math.cos(a))))


def face_y(x, z):
    """The upper face, leaning back a little towards its top; under the hood it lies deeper."""
    return FACE_Y - 0.10 * (z - STRIP[1]) - 0.004 * hood(x)


def dash_x(x):
    """The centre stack is turned towards the driver: its face's y at x."""
    return math.tan(STACK_TURN) * x


def stack_point(x, z):
    """The centre stack's face, turned towards the driver: upright above z 0.62, leaning back below it towards the console."""
    lean = -0.012 * (z - 0.62) if z > 0.62 else 0.030 * (0.62 - z) ** 1.3 / 0.19 ** 0.3
    return Vector((0, FACE_Y + 0.004, 0)) + Matrix.Rotation(STACK_TURN, 4, "Z") @ Vector((x, lean, z))


def dashboard(bm):
    """0 soft top, 1 charcoal lower panels, 2 accent, 3 black plastic, 4 gloss black."""
    xs = sorted({*steps(-DASH_X, DASH_X, 26), *steps(CLUSTER[0] - 0.06, CLUSTER[1] + 0.06, 8)})
    panel(bm, top_point, xs, steps(0, 1.4, 12), offset=0.0, thickness=0.010, edges="uU", outward=Vector((0, 0.3, 1)))
    # Defroster slots at the foot of the glass, and demisters at each end for the side windows.
    for x0, x1 in ((-0.46, 0.46), (0.60, 0.69), (-0.69, -0.60)):
        panel(bm, top_point, steps(x0, x1, 24), steps(0.07, 0.15, 2), offset=0.0016, thickness=0.002, edges="uUvV", mat_index=3,
              outward=Vector((0, 0.3, 1)))
        for x in steps(x0 + 0.01, x1 - 0.01, int((x1 - x0) / 0.04)):
            panel(bm, top_point, [x - 0.0025, x + 0.0025], steps(0.07, 0.15, 2), offset=0.0024, thickness=0.002, mat_index=0,
                  outward=Vector((0, 0.3, 1)))

    # The upper face, with openings for the instruments and the outer vents; the stack stands in front of its middle.
    def face(x, z):
        by, bz = brow(x)
        w = ease(bz - 0.048, bz - 0.020, z)  # its top turns back to meet the brow, under the hood a visor
        # A soft swell across its middle (phase 11), easing off beside the stack, which stands in front of it.
        t = min(1.0, max(0.0, (z - STRIP[1]) / (bz - 0.020 - STRIP[1])))
        swell = 0.008 * math.sin(math.pi * t) * ease(STACK_X, STACK_X + 0.06, abs(x))
        return Vector((x, face_y(x, z) * (1 - w) + by * w + swell * (1 - w), min(z, bz - 0.020)))

    def open_upper(x, z):
        if CLUSTER[0] < x < CLUSTER[1] and CLUSTER[2] < z < CLUSTER[3]:
            return False
        return not any(min(a, b) < x < max(a, b) and VENT_Z[0] < z < VENT_Z[1] for a, b in VENTS)

    for x0, x1 in ((-DASH_X, -STACK_X + 0.004), (STACK_X - 0.004, DASH_X)):
        xs = sorted({*steps(x0, x1, 16), *(v for a, b in VENTS for v in (a, b) if x0 < v < x1),
                     *(v for v in CLUSTER[:2] if x0 < v < x1)})
        zs = sorted({*steps(STRIP[1], 0.919, 8), *VENT_Z, *CLUSTER[2:]})
        panel(bm, face, xs, zs, offset=0.0, thickness=0.006, edges="uU", outward=Vector((0, 1, 0)), keep=open_upper)
        # The accent strip, sunk 2 mm, then the lower face.
        panel(bm, lambda x, z: face(x, z) + Vector((0, -0.002, 0)), steps(x0, x1, 15), steps(*STRIP, 1), offset=0.0, thickness=0.003,
              mat_index=2, outward=Vector((0, 1, 0)))
    # Behind the instruments: a dark well back to the box they sit in.
    rearward = Vector((0, 1, 0))
    inner_well(bm, face, steps(CLUSTER[0], CLUSTER[1], 8), steps(CLUSTER[2], CLUSTER[3], 2), 0.088, rearward, mat_index=3)
    # The outer vents: a ring of accent and black slats in a black well.
    for a, b in VENTS:
        x0, x1 = sorted((a, b))
        inner_well(bm, face, steps(x0, x1, 4), steps(*VENT_Z, 1), 0.030, rearward, mat_index=3)
        bezel(bm, face, x0, x1, *VENT_Z, 0.010, 0.0055, rearward, mat_index=2)
        for z in steps(VENT_Z[0] + 0.009, VENT_Z[1] - 0.009, 3):
            inner_slat(bm, face, (x0, z), (x1, z), 0.0022, 0.006, 0.014, rearward, mat_index=3)

    # Lower faces: the driver's knee panel with an opening for the column, the passenger's with the glovebox. Both stay
    # behind the heating unit's back, and the passenger's closes under it.
    column_at = STEERING_CENTRE + COLUMN_AXIS * ((FACE_Y + 0.005 - STEERING_CENTRE.y) / COLUMN_AXIS.y)

    def knee(x, z):
        t = min(1.0, max(0.0, (STRIP[0] - z) / (STRIP[0] - 0.585)))
        return Vector((x, FACE_Y - 0.004 - 0.20 * (STRIP[0] - z) - 0.010 * math.sin(math.pi * t), z))

    def glove_face(x, z):
        t = min(1.0, max(0.0, (STRIP[0] - z) / (STRIP[0] - 0.468)))
        return Vector((x, FACE_Y - 0.004 - 0.020 * (STRIP[0] - z) + 0.008 * math.sin(math.pi * t), z))

    hole = 0.062
    panel(bm, knee, sorted({*steps(-DASH_X, -STACK_X + 0.004, 12), *steps(column_at.x - hole - 0.01, column_at.x + hole + 0.01, 12)}),
          sorted({*steps(0.585, STRIP[0], 6), *steps(column_at.z - hole - 0.01, column_at.z + hole + 0.01, 10)}), offset=0.0, thickness=0.006,
          edges="uUv", mat_index=1, outward=Vector((0, 1, 0)),
          keep=lambda x, z: math.hypot(x - column_at.x, z - column_at.z) > hole)
    panel(bm, lambda x, y: Vector((x, y, 0.585)), steps(-DASH_X, -STACK_X + 0.004, 6), steps(knee(0, 0.585).y, -0.765, 1), offset=0.0,
          thickness=0.006, edges="uUV", mat_index=1, outward=Vector((0, 0, -1)))
    gx0, gx1, gz0, gz1 = GLOVEBOX
    panel(bm, glove_face, sorted({*steps(STACK_X - 0.004, DASH_X, 12), gx0, gx1}), sorted({*steps(0.468, STRIP[0], 6), gz0, gz1}),
          offset=0.0, thickness=0.006, edges="uUv", mat_index=1, outward=Vector((0, 1, 0)),
          keep=lambda x, z: not (gx0 < x < gx1 and gz0 < z < gz1))
    panel(bm, lambda x, y: Vector((x, y, 0.468)), steps(STACK_X - 0.004, DASH_X, 6), steps(glove_face(0, 0.468).y, BULKHEAD_Y + 0.012, 2),
          offset=0.0, thickness=0.006, edges="uUV", mat_index=1, outward=Vector((0, 0, -1)))
    # The glovebox lid in its opening, 3 mm all round, with its latch.
    gap = 0.003
    panel(bm, glove_face, steps(gx0 + gap, gx1 - gap, 8), steps(gz0 + gap, gz1 - gap, 8), offset=0.0, thickness=0.010, edges="uUvV",
          mat_index=1, outward=Vector((0, 1, 0)))
    latch = glove_face((gx0 + gx1) / 2, gz1 - 0.035)
    box(bm, (latch.x - 0.05, latch.y + 0.001, latch.z - 0.012), (latch.x + 0.05, latch.y + 0.012, latch.z + 0.012), 1)
    box(bm, (latch.x - 0.04, latch.y + 0.012, latch.z - 0.004), (latch.x + 0.04, latch.y + 0.016, latch.z + 0.008), 3)

    # The column's shroud, from the knee panel to just short of the wheel's hub.
    verts = new_verts(bm, lambda bm: blob(bm, (0, 0, 0), (0.071, 0.071, 0.085), power=3.0, segments=28, rings=12, mat_index=1))
    rotation = Vector((0, 0, 1)).rotation_difference(COLUMN_AXIS).to_matrix()
    bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=rotation)
    bmesh.ops.translate(bm, verts=verts, vec=STEERING_CENTRE + COLUMN_AXIS * 0.160)

    # The centre stack: a gloss black face round the screen, two vents under it, then down to the console.
    stack = stack_point

    stack_vents = [(-0.125, -0.015), (0.015, 0.125)]
    vz = (0.672, 0.722)

    def open_stack(x, z):
        return not any(a < x < b and vz[0] < z < vz[1] for a, b in stack_vents)

    zs = sorted({*steps(0.432, 0.62, 5), *steps(0.62, brow(0)[1] - 0.02, 10), *vz, 0.745})
    xs = sorted({*steps(-STACK_X, STACK_X, 12), *(v for ab in stack_vents for v in ab)})
    panel(bm, stack, xs, [z for z in zs if z >= 0.745], offset=0.0, thickness=0.006, edges="uU", mat_index=4, outward=Vector((0, 1, 0)))
    panel(bm, stack, xs, [z for z in zs if z <= 0.745], offset=0.0, thickness=0.006, edges="uUv", mat_index=1, outward=Vector((0, 1, 0)),
          keep=open_stack)
    for a, b in stack_vents:
        inner_well(bm, stack, steps(a, b, 4), steps(*vz, 1), 0.030, rearward, mat_index=3)
        bezel(bm, stack, a, b, *vz, 0.010, 0.0055, rearward, mat_index=2)
        for z in steps(vz[0] + 0.009, vz[1] - 0.009, 3):
            inner_slat(bm, stack, (a, z), (b, z), 0.0022, 0.006, 0.014, rearward, mat_index=3)
    # Its sides run forward to the bulkhead, down to the carpet over the tunnel.
    for s in (1, -1):
        def wall(y, t, s=s):
            x = s * STACK_X
            front = stack(x, 0.62)
            x_at = front.x
            low = floor_z(x_at, y) - 0.004
            return Vector((x_at, y, low + (0.80 - low) * t))

        panel(bm, wall, steps(BULKHEAD_Y + 0.012, stack(s * STACK_X, 0.5).y - 0.002, 6), steps(0, 1, 3), offset=0.0, thickness=0.004,
              mat_index=1, outward=Vector((-s, 0, 0)))

    # The ends, closed by side caps.
    for s in (1, -1):
        x = s * DASH_X
        path = [top_point(x, k) for k in steps(0, 1.4, 10)]
        path += [face(x, z) for z in steps(brow(x)[1] - 0.02, STRIP[1], 6)]
        lower = knee if s < 0 else glove_face
        bottom = 0.585 if s < 0 else 0.468
        path += [lower(x, z) for z in steps(STRIP[0], bottom, 8)]
        path += [Vector((x, -0.765 if s < 0 else BULKHEAD_Y + 0.012, bottom)), Vector((x, BULKHEAD_Y + 0.012, 0.62))]
        outline = [(p.y, p.z) for p in path]
        a, b = sorted((x - s * 0.010, x))
        prism(bm, outline if s < 0 else list(reversed(outline)), a, b, mat_index=1)
