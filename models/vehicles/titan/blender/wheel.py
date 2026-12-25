"""The Titan's wheel (the looks pass): a 14.00R20 off-road tyre with directional chevron lugs wrapping over its shoulders,
a ten-stud steel disc wheel with hand holes, the planetary hub reduction's cover and the wheel nuts, the brake drum.

Geometry only, in the wheel's own frame: local X is the axle (+X out of the truck on a left wheel), the wheel centre at the
origin. All eight wheels and the spare share these meshes.
"""

import math

import bmesh
from mathutils import Matrix

import shapes as S

X_AXIS = Matrix.Rotation(math.radians(90), 4, "Y")  # revolve's Z axis onto the wheel's X


def _revolve_x(profile, segments, closed=False, bm=None):
    prof = list(profile) + ([profile[0]] if closed else [])
    return S.revolve(prof, segments, X_AXIS, bm)


# ---- Tyre ------------------------------------------------------------------------------------------------------------------

# The carcass section: (radius, across) from the outer bead round the tread to the inner bead.
CARCASS = [(0.252, 0.13), (0.27, 0.152), (0.30, 0.17), (0.35, 0.183), (0.41, 0.1875), (0.47, 0.183), (0.52, 0.172), (0.552, 0.156),
           (0.569, 0.132), (0.577, 0.105), (0.579, 0.05), (0.579, 0.0)]
CARCASS = CARCASS + [(r, -x) for r, x in reversed(CARCASS[:-1])]
LUG_H = 0.021  # lug depth above the carcass: 0.579 + 0.021 = the spec's 0.6 m radius


# The outer half of the section (tread and shoulder, down to the widest point) as (across, radius), across increasing.
CROWN = sorted((abs(x), r) for r, x in CARCASS if r >= 0.41 and x >= 0)


def crown(u):
    """The carcass radius at `u` across the tread (interpolated over the crown and shoulder)."""
    au = min(abs(u), CROWN[-1][0])
    for (x0, r0), (x1, r1) in zip(CROWN, CROWN[1:]):
        if x0 <= au <= x1:
            return r0 + (r1 - r0) * (au - x0) / (x1 - x0)
    return CROWN[0][1]


def crown_normal(u):
    """The section's outward normal at `u`, as (across, radial)."""
    du = 0.002
    slope = (crown(u + du) - crown(u - du)) / (2 * du)
    n = (-slope, 1.0)
    length = math.hypot(*n)
    return n[0] / length, n[1] / length


def lug(u0, u1, t_at, width, steps=8):
    """A lug from u0 to u1 across the tread, its middle at arc t_at(u) round it, `width` long round it: wrapped onto the
    carcass (so it bends over the shoulder) and LUG_H proud of it."""
    bm = bmesh.new()
    grid = {}
    for i in range(steps + 1):
        u = u0 + (u1 - u0) * i / steps
        rc = crown(u)
        nu, nr = crown_normal(u)
        for j, dt in enumerate((-width / 2, width / 2)):
            for k, h in enumerate((-0.004, LUG_H)):
                r = rc + h * nr
                a = (t_at(u) + dt) / 0.579
                grid[i, j, k] = bm.verts.new((u + h * nu, r * math.cos(a), r * math.sin(a)))
    for i in range(steps):
        bm.faces.new((grid[i, 0, 1], grid[i + 1, 0, 1], grid[i + 1, 1, 1], grid[i, 1, 1]))  # top
        bm.faces.new((grid[i, 0, 0], grid[i + 1, 0, 0], grid[i + 1, 0, 1], grid[i, 0, 1]))  # sides
        bm.faces.new((grid[i, 1, 1], grid[i + 1, 1, 1], grid[i + 1, 1, 0], grid[i, 1, 0]))
    for i in (0, steps):
        bm.faces.new((grid[i, 0, 0], grid[i, 0, 1], grid[i, 1, 1], grid[i, 1, 0]))  # ends
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def tyre(pitches=20):
    """The carcass, a rim protector ring each side, and the tread: per pitch a long chevron lug from each shoulder across
    past the centre line, the two sides offset by half a pitch, and a short shoulder block between them."""
    bm = _revolve_x(CARCASS, 72, closed=True)
    for side in (1, -1):
        S.torus(0.3, 0.012, Matrix.Translation((side * 0.166, 0, 0)) @ X_AXIS, 72, 6, bm)
    pitch = 2 * math.pi * 0.579 / pitches
    slope = math.tan(math.radians(32))
    for k in range(pitches):
        for side in (1, -1):
            base = (k + (0.5 if side < 0 else 0.0)) * pitch
            # Long lug: from the shoulder (u = side * 0.19) in to just past the centre, swept back toward the middle.
            S.join(bm, lug(side * 0.178, -side * 0.025, lambda u, b=base, s=side: b + (0.178 - s * u) * slope, 0.075, 10))
            # Short block on the shoulder between the long lugs.
            S.join(bm, lug(side * 0.178, side * 0.11, lambda u, b=base + pitch / 2, s=side: b + (0.178 - s * u) * slope, 0.05, 5))
    return bm


# ---- Rim, hub, drum -------------------------------------------------------------------------------------------------------


def rim():
    """A 20 in steel disc wheel: the barrel (flanges, bead seats, well), a dished disc with eight hand holes, the valve."""
    t = 0.008
    outer = [(0.29, 0.152), (0.284, 0.142), (0.258, 0.135), (0.256, 0.095), (0.238, 0.07), (0.236, -0.11), (0.256, -0.125),
             (0.258, -0.135), (0.284, -0.142), (0.29, -0.152)]
    inner = [(r - t, x) for r, x in reversed(outer)]
    bm = _revolve_x(outer + inner, 48, closed=True)
    disc = _revolve_x([(0.105, 0.078), (0.175, 0.078), (0.205, 0.06), (0.236, 0.025), (0.236, 0.013), (0.2, 0.05), (0.17, 0.066),
                       (0.105, 0.066)], 48, closed=True)
    holes = bmesh.new()
    for k in range(8):
        a = 2 * math.pi * (k + 0.5) / 8
        S.join(holes, _hole(a))
    disc = S.boolean(disc, holes)
    S.join(bm, disc)
    # The valve, through the disc between two holes.
    valve = bmesh.new()
    bmesh.ops.create_cone(valve, cap_ends=True, segments=8, radius1=0.006, radius2=0.005, depth=0.03,
                          matrix=Matrix.Translation((0.08, 0.22 * math.cos(math.pi / 8 * 2), 0.22 * math.sin(math.pi / 8 * 2))) @ X_AXIS)
    S.join(bm, valve)
    return bm


def _hole(a):
    hole = bmesh.new()
    bmesh.ops.create_cone(hole, cap_ends=True, segments=16, radius1=0.026, radius2=0.026, depth=0.2,
                          matrix=Matrix.Translation((0.07, 0.2 * math.cos(a), 0.2 * math.sin(a))) @ X_AXIS)
    return hole


def hub(studs):
    """What turns with the wheel at its centre: the hub reduction's cover with its ring of bolts and the fill plug, and the
    wheel nuts on their washers. Material 0 the hub's casting, 1 the nuts (bright)."""
    bm = _revolve_x([(0.0, 0.132), (0.062, 0.132), (0.068, 0.126), (0.068, 0.12), (0.102, 0.12), (0.108, 0.114), (0.108, 0.06),
                     (0.0, 0.06)], 40, closed=True)
    S.bolt_ring(8, 0.086, 0.008, 0.01, Matrix.Translation((0.12, 0, 0)) @ X_AXIS, bm, start=0.2)
    plug = bmesh.new()
    bmesh.ops.create_cone(plug, cap_ends=True, segments=6, radius1=0.012, radius2=0.012, depth=0.012,
                          matrix=Matrix.Translation((0.138, 0.03, 0.0)) @ X_AXIS)
    S.join(bm, plug)
    S.set_material(bm, 0)
    nuts = bmesh.new()
    for k in range(studs):
        a = 2 * math.pi * k / studs
        at = Matrix.Translation((0.078, 0.1675 * math.cos(a), 0.1675 * math.sin(a))) @ X_AXIS
        bmesh.ops.create_cone(nuts, cap_ends=True, segments=16, radius1=0.022, radius2=0.017, depth=0.008, matrix=at @ Matrix.Translation((0, 0, 0.004)))
        bmesh.ops.create_cone(nuts, cap_ends=True, segments=6, radius1=0.017, radius2=0.017, depth=0.02, matrix=at @ Matrix.Translation((0, 0, 0.018)))
        bmesh.ops.create_cone(nuts, cap_ends=True, segments=8, radius1=0.008, radius2=0.006, depth=0.012, matrix=at @ Matrix.Translation((0, 0, 0.032)))
    S.join(bm, S.set_material(nuts, 1))
    return bm


def drum(diameter):
    """The brake drum inside the wheel, with cooling ribs round it."""
    r = diameter / 2
    bm = _revolve_x([(0.0, -0.02), (0.2, -0.02), (r + 0.02, -0.04), (r + 0.02, -0.24), (r, -0.25), (r - 0.01, -0.25)], 32)
    for k in range(16):
        a = 2 * math.pi * k / 16
        rib = bmesh.new()
        bmesh.ops.create_cube(rib, size=1.0, matrix=Matrix.Rotation(a, 4, "X") @ Matrix.Translation((-0.14, r + 0.03, 0)) @ Matrix.Diagonal((0.17, 0.022, 0.012, 1)))
        S.join(bm, rib)
    return bm
