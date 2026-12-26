"""The Titan's outer parts beside the cab itself (task 13 phase 7): the three-piece bumper, the lamp band under the cab, the
guards (bull bar, stone guards, sump plate, side rails, rack), every lamp, and what shows along the chassis. Geometry only, in
the truck's frame, as cabshell.py; build.py makes the named nodes. An original design.
"""

import math

import bmesh
from mathutils import Matrix

import cabshell
import shapes as S
from cabshell import rounded_poly


def tube(points, r, sides=12, bend=0.09, bm=None):
    """A bent tube: straight runs with a rounded bend at every corner."""
    from mathutils import Vector
    out = [points[0]]
    for i in range(1, len(points) - 1):
        p, a, c = Vector(points[i]), Vector(points[i - 1]), Vector(points[i + 1])
        t = min(bend, 0.45 * (a - p).length, 0.45 * (c - p).length)
        p0, p1 = p + (a - p).normalized() * t, p + (c - p).normalized() * t
        for k in range(4):
            u = k / 3
            out.append(tuple(p0 * (1 - u) ** 2 + p * 2 * u * (1 - u) + p1 * u * u))
    out.append(points[-1])
    return S.tube_path(out, r, sides, bm)


# ---- The bumper and the lamp band ------------------------------------------------------------------------------------------


class Front:
    """The front under the cab, from the spec's numbers: `fz` the foremost Z, `half` the half width, `low` and `top` the bumper's
    edges, `floor` the cab's floor above it."""

    NOSE, BOW = 0.5, 3.2
    SPLIT = 0.64  # where the middle piece ends, |x|
    BACK = 4.17  # the ends reach back to here: clear of a steered front tyre
    RISE = 0.2  # the ends' lower edge rises this much, so a corner clears a bank
    FOG = (0.93, 1.04, 0.062)  # |x|, y, radius
    LAMP = (1.0, 1.318, 0.36, 0.2)  # headlamp units: centre |x|, y, width, height (upper edge under 1.5 m, UN R48 for off-road)

    def __init__(self, C, fz, half, low, top):
        self.C, self.fz, self.half, self.low, self.top = C, fz, half, low, top

    def plan(self, x0, x1, n):
        """Points and outward normals (x, z, nx, nz) along the bumper's outer line from |x| = x0 round to the end."""
        h, zc = self.half, self.fz - self.NOSE
        a0 = math.asin(min(1.0, (x0 / h) ** (self.BOW / 2)))
        s_end = max(0.0, (self.BACK - zc) / self.NOSE)
        a1 = math.asin(min(1.0, (x1 / h) ** (self.BOW / 2))) if x1 is not None else math.acos(s_end ** (self.BOW / 2))
        out = []
        for k in range(n + 1):
            a = a0 + (a1 - a0) * k / n
            sx, cz = math.sin(a) ** (2 / self.BOW), max(0.0, math.cos(a)) ** (2 / self.BOW)
            nx, nz = sx ** (self.BOW - 1) / h, cz ** (self.BOW - 1) / self.NOSE
            d = math.hypot(nx, nz)
            out.append((h * sx, zc + self.NOSE * cz, nx / d, nz / d))
        return out

    def surface(self, x):
        u = min(0.999, abs(x) / self.half)
        return self.fz - self.NOSE * (1 - (1 - u ** self.BOW) ** (1 / self.BOW))

    def low_at(self, x, z):
        t = max(0.0, (abs(x) - self.SPLIT) / (self.half - self.SPLIT))
        return self.low + self.RISE * min(1.0, 1.15 * t)

    def piece(self, pts, depth=0.13):
        """One pressed piece of the bumper swept along plan points: a chamfered face with a pressed swage along it."""
        bm = bmesh.new()
        rings = []
        for x, z, nx, nz in pts:
            low, top = self.low_at(x, z), self.top
            mid = low + 0.42 * (top - low)
            prof = [(depth, low + 0.01), (0.045, low), (0.012, low + 0.03), (0.004, mid - 0.018), (0.018, mid), (0.018, mid + 0.022), (0.0, mid + 0.04),
                    (0.0, top - 0.035), (0.012, top - 0.01), (0.035, top), (depth, top)]
            rings.append([bm.verts.new(S.T(x - nx * i, y, z - nz * i)) for i, y in prof])
        n = len(rings[0])
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return bm

    def bumper(self):
        """Steel in three pieces with raised ends, step pockets, fog lamp holes, two towing eyes. Materials: 0 steel, 1 plastic,
        2 bright, 3 rubber."""
        half_mid = [(x, z, nx, nz) for x, z, nx, nz in self.plan(1e-3, self.SPLIT - 0.004, 6)]
        mid = self.piece([(-x, z, -nx, nz) for x, z, nx, nz in reversed(half_mid)] + half_mid)
        ahead = lambda x, y: S.frame_at((x, y, self.fz), (1, 0, 0), (0, 1, 0))
        cut = S.set_material(S.plate(S.rounded_rect(0.34, 0.1, 0.03), 0.5, ahead(0, self.top - 0.13)), 1)
        for s in (1, -1):
            S.join(cut, S.set_material(S.plate(S.rounded_rect(0.16, 0.13, 0.035), 0.5, ahead(s * 0.42, self.low + 0.13)), 1))
        out = S.boolean(mid, cut)
        fx, fy, fr = self.FOG
        for s in (1, -1):
            pts = self.plan(self.SPLIT + 0.004, None, 12)
            end = self.piece([(s * x, z, s * nx, nz) for x, z, nx, nz in pts])
            hole = S.set_material(S.revolve([(0.0, -0.4), (fr + 0.012, -0.4), (fr + 0.012, 0.2), (0.0, 0.2)], 20, ahead(s * fx, fy)), 1)
            S.join(hole, S.set_material(S.plate(S.rounded_rect(0.13, 0.05, 0.02), 0.6, ahead(s * 0.75, self.top - 0.13)), 1))
            S.join(out, S.boolean(end, hole))
        # The step's tread, the towing eyes with their pins, bolts beside each joint.
        S.join(out, S.set_material(S.rounded_box(0.38, 0.03, 0.13, (0, self.top - 0.185, self.fz - 0.075), r=0.006), 1))
        for s in (1, -1):
            S.join(out, S.set_material(S.torus(0.045, 0.017, S.axis_matrix((s * 0.42, self.low + 0.13, self.fz - 0.07), (0, 1, 0)), 20, 8), 2))
            S.join(out, S.set_material(S.cylinder((s * 0.42, self.low + 0.05, self.fz - 0.075), (s * 0.42, self.low + 0.21, self.fz - 0.075), 0.013, 10), 2))
            for x in (self.SPLIT - 0.04, self.SPLIT + 0.045):
                for y in (self.low + 0.1, self.top - 0.06):
                    m = S.axis_matrix((s * x, y, self.surface(x) - 0.001), (0, 0, 1))
                    S.join(out, S.set_material(S.revolve([(0.0, 0.0), (0.017, 0.0), (0.017, 0.004), (0.011, 0.005), (0.009, 0.013), (0.0, 0.014)], 6, m), 2))
        # Brackets back to the rails' ends.
        for s in (1, -1):
            S.join(out, S.set_material(S.rounded_box(0.07, 0.2, 0.2, (s * 0.45, self.top - 0.13, self.fz - 0.2), r=0.01), 1))
        return out

    # The band between bumper and cab, on the cab's own curve ------------------------------------------------------------------

    def _band(self, outline, i0, i1, mat, hole=None):
        m = S.frame_at((0, 0, 4.32), (1, 0, 0), (0, 1, 0))
        cut = S.plate(outline, 0.52, m)
        if hole is not None:
            cut = S.boolean(cut, hole)
        return S.set_material(S.boolean(S.shell(self.C.envelope(i0, low=self.top - 0.1), i1 - i0), cut, "INTERSECT"), mat)

    def lamp_outline(self, s, grow=0.0):
        """The headlamp unit from ahead: swept, its inner end taller."""
        x, y, w, h = self.LAMP
        g = grow
        pts = [(x - w / 2 - g, y - h / 2 - g), (x + w / 2 + g, y - h / 2 + 0.02 - g), (x + w / 2 + g, y + h / 2 + g), (x - w / 2 + 0.05 - g, y + h / 2 + g)]
        if s < 0:
            pts = [(-a, b) for a, b in reversed(pts)]
        return rounded_poly(pts, 0.03 + g)

    def band(self):
        """The black band between bumper and cab: slats in the middle with a mesh behind (the cooling pack's air), a lamp opening
        each side. Materials: 0 plastic, 1 mesh, 2 paint."""
        y0, y1 = self.top + 0.012, self.C.floor - 0.012
        ym, h = (y0 + y1) / 2, y1 - y0
        holes = bmesh.new()
        for s in (1, -1):
            S.join(holes, S.plate(self.lamp_outline(s, 0.004), 0.8, S.frame_at((0, 0, 4.32), (1, 0, 0), (0, 1, 0))))
        mid = rounded_poly([(-0.7, y0 + 0.03), (0.7, y0 + 0.03), (0.74, y1 - 0.03), (-0.74, y1 - 0.03)], 0.03)
        S.join(holes, S.plate(mid, 0.8, S.frame_at((0, 0, 4.32), (1, 0, 0), (0, 1, 0))))
        out = self._band([(-1.3, y0), (1.3, y0), (1.3, y1), (-1.3, y1)], 0.012, 0.04, 0, holes)
        for k in range(3):
            y = y0 + 0.085 + k * (h - 0.17) / 2
            S.join(out, self._band([(-0.73, y - 0.014), (0.73, y - 0.014), (0.73, y + 0.014), (-0.73, y + 0.014)], 0.02, 0.055, 0))
        S.join(out, self._band([(-0.75, y0), (0.75, y0), (0.75, y1), (-0.75, y1)], 0.06, 0.066, 1))
        return out

    # The headlamp units ------------------------------------------------------------------------------------------------------

    BOWLS = {"main": 0.915, "dipped": 1.055}
    BOWL_R = 0.058

    def headlamp(self, s):
        """One unit without its lit parts: the black case, bezels round the reflectors, the clear lens with the unit's outline.
        Materials: 0 plastic, 1 chrome, 2 lens."""
        out = self._band(self.lamp_outline(s, 0.002), 0.11, 0.118, 0)
        S.join(out, self._band(self.lamp_outline(s, 0.003), 0.008, 0.1, 0, S.plate(self.lamp_outline(s, -0.008), 0.8, S.frame_at((0, 0, 4.32), (1, 0, 0), (0, 1, 0)))))
        for x in self.BOWLS.values():
            m = self.bowl_at(s, x)
            r = self.BOWL_R
            S.join(out, S.set_material(S.revolve([(r - 0.002, -0.004), (r + 0.009, -0.006), (r + 0.011, 0.004), (r + 0.003, 0.006), (r - 0.002, 0.001)], 24, m, closed=True), 1))
        S.join(out, self._band(self.lamp_outline(s, -0.002), 0.012, 0.016, 2))
        return out

    def bowl_at(self, s, x):
        z = self.C.surface(x + self.BOWL_R, self.LAMP[1]) - 0.03
        return S.frame_at((s * x, self.LAMP[1] + 0.012, z), (1, 0, 0), (0, 1, 0))

    def bowl(self, s, x):
        """A reflector with its bulb: the lit part of a dipped or main beam."""
        r, m = self.BOWL_R, self.bowl_at(s, x)
        out = S.revolve([(0.0, -0.05), (0.25 * r, -0.049), (0.6 * r, -0.04), (0.85 * r, -0.023), (r, -0.002)], 24, m)
        return S.join(out, S.revolve([(0.0, -0.012), (0.013, -0.018), (0.015, -0.03), (0.01, -0.05)], 12, m))

    def position(self, s):
        """The light strip along the unit's foot."""
        x, y, w, h = self.LAMP
        a, b, low = x - w / 2 + 0.012, x + w / 2 - 0.05, y - h / 2 + 0.014
        pts = [(a, low), (b, low + 0.016), (b, low + 0.03), (a + 0.003, low + 0.014)]
        return self._band(pts if s > 0 else [(-u, v) for u, v in reversed(pts)], 0.026, 0.034, 0)

    def turn(self, s):
        """The indicator down the unit's outer end, seen from the side too."""
        x, y, w, h = self.LAMP
        a, b = x + w / 2 - 0.042, x + w / 2 - 0.012
        pts = [(a, y - h / 2 + 0.04), (b, y - h / 2 + 0.042), (b, y + h / 2 - 0.012), (a, y + h / 2 - 0.012)]
        return self._band(pts if s > 0 else [(-u, v) for u, v in reversed(pts)], 0.024, 0.034, 0)

    def fog(self, s, lit):
        """A front fog lamp in its hole: the lit reflector, or the case and lens round it (0 plastic, 1 chrome, 2 lens)."""
        x, y, r = self.FOG
        return round_lamp((s * x, y, self.surface(x + r) - 0.012), (0, 0, 1), r, 0.07, lit)


def round_lamp(at, facing, r, deep, lit):
    """A round lamp facing a direction: its lit reflector and bulb, or its case, rim and lens."""
    m = S.axis_matrix(at, facing)
    if lit:
        out = S.revolve([(0.0, -0.6 * deep), (0.3 * r, -0.58 * deep), (0.65 * r, -0.42 * deep), (0.9 * r, -0.18 * deep), (0.96 * r, -0.004)], 20, m)
        return S.join(out, S.revolve([(0.0, -0.2 * deep), (0.16 * r, -0.26 * deep), (0.17 * r, -0.5 * deep), (0.1 * r, -0.6 * deep)], 10, m))
    out = S.set_material(S.revolve([(0.0, -deep), (0.55 * r, -0.95 * deep), (0.95 * r, -0.4 * deep), (1.04 * r, 0.0), (1.04 * r, 0.008), (0.94 * r, 0.008), (0.96 * r, -0.004), (0.9 * r, -0.2 * deep),
                                    (0.3 * r, -0.62 * deep), (0.0, -0.64 * deep)], 24, m), 0)
    return S.join(out, S.set_material(S.revolve([(0.0, 0.007), (0.6 * r, 0.004), (0.95 * r, -0.002), (0.95 * r, -0.005), (0.0, -0.002)], 24, m), 2))


def pad(at, u, v, w, h, deep, lit, r=0.012, bars=0):
    """A flat lamp (LED) on a surface: `at` its middle, u across, v up; its lit face, or the case round it."""
    m = S.frame_at(at, u, v)
    if lit:
        return S.plate(S.rounded_rect(w, h, r), 0.006, m, offset=deep)
    out = S.set_material(S.plate(S.rounded_rect(w + 0.014, h + 0.014, r + 0.005), deep, m, offset=deep / 2), 0)
    return out


# ---- The guards ------------------------------------------------------------------------------------------------------------------

BAR_LAMPS = [(0.31, 1.43), (-0.31, 1.43)]  # the bull bar's driving lamps: x, y
BAR_Z = 4.665
BAR_LAMP_R = 0.095


def bull_bar(F):
    """A bent-tube bull bar bolted to the bumper's middle piece: a main hoop, a cross bar for the driving lamps, wings that come
    back over the headlamp units, two struts, a plate at each foot. Materials: 0 black steel, 1 bright."""
    z, r = BAR_Z, 0.03
    out = tube([(0.56, 0.93, z), (0.56, 1.72, z - 0.02), (-0.56, 1.72, z - 0.02), (-0.56, 0.93, z)], r, 12, 0.13)
    S.tube_path([(0.56, 1.3, z - 0.003), (-0.56, 1.3, z - 0.003)], 0.024, 10, out)
    for s in (1, -1):
        S.tube_path([(s * 0.2, 1.3, z - 0.003), (s * 0.2, 1.71, z - 0.02)], 0.017, 8, out)
        edge = lambda x: F.surface(x) + 0.05
        tube([(s * 0.56, 1.52, z - 0.01), (s * 0.86, 1.52, edge(0.86) - 0.02), (s * 1.1, 1.5, edge(1.1) - 0.05), (s * 1.19, 1.38, edge(1.19) - 0.05), (s * 1.19, 1.13, edge(1.19) - 0.05)], 0.021, 10, 0.08, out)
        S.tube_path([(s * 0.56, 1.215, z - 0.003), (s * 0.86, 1.215, edge(0.86) - 0.02), (s * 1.02, 1.215, edge(1.02) - 0.03), (s * 1.12, 1.215, edge(1.12) - 0.045), (s * 1.19, 1.215, edge(1.19) - 0.05)], 0.017, 8, out)
        # Struts back to the bumper's top, foot plates with bolts.
        S.tube_path([(s * 0.56, 1.36, z - 0.005), (s * 0.5, 1.15, F.surface(0.5) - 0.07)], 0.02, 10, out)
        S.join(out, S.rounded_box(0.13, 0.2, 0.014, (s * 0.56, 0.99, F.surface(0.56) + 0.008), r=0.004))
        S.join(out, S.rounded_box(0.05, 0.12, z - F.surface(0.56), (s * 0.56, 0.99, (z + F.surface(0.56)) / 2), r=0.004))
        S.join(out, S.rounded_box(0.08, 0.012, 0.09, (s * 1.19, 1.122, F.surface(1.19) - 0.01), r=0.004))
        for x, _ in ((0.5, 0), (0.62, 0)):
            for y in (0.92, 1.06):
                m = S.axis_matrix((s * x, y, F.surface(0.56) + 0.015), (0, 0, 1))
                S.join(out, S.set_material(S.revolve([(0.0, 0.0), (0.014, 0.0), (0.014, 0.003), (0.01, 0.004), (0.009, 0.012), (0.0, 0.012)], 6, m), 1))
    return out


def stone_guards(F):
    """A grille of rods before each headlamp unit, in a frame hooked on the bull bar's wing."""
    out = bmesh.new()
    x, y, w, h = F.LAMP
    at = lambda u, off: F.C.surface(u, 1.4) + off
    for s in (1, -1):
        xs = [x - w / 2 + k * w / 8 for k in range(9)]
        for yy in (y - h / 2 - 0.004, y + h / 2 + 0.004):
            S.tube_path([(s * u, yy, at(u, 0.035)) for u in xs], 0.007, 5, out)
        for k in range(3):
            yy = y - h / 2 + (k + 1) * h / 4
            S.tube_path([(s * u, yy, at(u, 0.035)) for u in xs], 0.0035, 4, out)
        for u in (xs[0], xs[3], xs[5], xs[8]):
            S.tube_path([(s * u, y - h / 2 - 0.004, at(u, 0.037)), (s * u, y + h / 2 + 0.004, at(u, 0.037))], 0.0045, 4, out)
        for u in (xs[1], xs[6]):
            S.tube_path([(s * u, y - h / 2 - 0.004, at(u, 0.035)), (s * u, y - h / 2 - 0.016, at(u, -0.02))], 0.006, 6, out)
    return out


def sump_guard(F, floor_y):
    """A ribbed plate from the bumper's lower edge back under the cooling pack and the engine's front, `floor_y` its height at the
    back; drain and air slots."""
    z0, z1, y1 = 3.72, F.fz - 0.14, F.low + 0.015
    prof = [(z0, floor_y), (4.2, floor_y - 0.0), (z1, y1), (z1, y1 + 0.008), (4.2, floor_y + 0.008), (z0, floor_y + 0.008)]
    bm = S.prism(prof, -0.36, 0.36)
    slots = bmesh.new()
    for k in range(4):
        for x in (-0.18, 0.18):
            S.join(slots, S.plate(S.rounded_rect(0.2, 0.03, 0.012), 0.2, S.frame_at((x, floor_y, 3.8 + k * 0.1), (1, 0, 0), (0, 0, 1))))
    bm = S.boolean(bm, slots)
    for x in (-0.34, -0.02, 0.02, 0.34):
        S.box(0.008, 0.025, 4.2 - z0, (x, floor_y + 0.018, (z0 + 4.2) / 2), bm)
    for s in (1, -1):  # hangers to the rails
        S.rounded_box(0.05, 0.96 - floor_y, 0.012, (s * 0.38, (0.96 + floor_y) / 2, 3.76), r=0.004, bm=bm)
        S.rounded_box(0.05, 0.96 - floor_y, 0.012, (s * 0.38, (0.96 + floor_y) / 2, 4.16), r=0.004, bm=bm)
    return bm


SIDE_X = 1.252


def side_rails(z_ends, posts):
    """Two flat rails along each side between axles 2 and 3 on plates from the frame, so nobody falls under. 0 black, 1 bright."""
    out = bmesh.new()
    z0, z1 = z_ends
    for s in (1, -1):
        for y in (0.76, 1.1):
            S.join(out, S.rounded_box(0.026, 0.1, z1 - z0, (s * SIDE_X, y, (z0 + z1) / 2), r=0.01))
            for z in posts:
                m = S.axis_matrix((s * (SIDE_X + 0.012), y, z), (s, 0, 0))
                S.join(out, S.set_material(S.revolve([(0.0, 0.0), (0.012, 0.0), (0.009, 0.005), (0.0, 0.006)], 10, m), 1))
        for z in posts:
            S.join(out, S.rounded_box(0.012, 0.48, 0.03, (s * (SIDE_X - 0.02), 0.94, z), r=0.004))
            S.join(out, S.rounded_box(SIDE_X - 0.5, 0.05, 0.018, (s * (SIDE_X + 0.46) / 2, 1.18, z), r=0.004))
    return out


def rack(z, post_x):
    """The rack behind the cab, on the spare wheel carrier's posts: a hoop with upright bars before the rear window and wheel."""
    r = 0.025
    out = tube([(1.12, 1.98, z), (1.12, 3.22, z), (-1.12, 3.22, z), (-1.12, 1.98, z)], r, 12, 0.12)
    S.tube_path([(1.12, 1.98, z), (-1.12, 1.98, z)], r, 12, out)
    for k in range(-6, 7):
        S.tube_path([(k * 0.16, 1.98, z), (k * 0.16, 3.22, z)], 0.009, 6, out)
    S.tube_path([(1.12, 2.62, z), (-1.12, 2.62, z)], 0.014, 10, out)
    for s in (1, -1):
        for y in (2.05, 2.7):
            S.rounded_box(0.09, 0.06, 0.05, (s * post_x, y, z + 0.02), r=0.008, bm=out)
    return out


# ---- Along the chassis ---------------------------------------------------------------------------------------------------------


def chassis_lines(rail_x, rail_w, rail_top):
    """Air lines and a cable loom in clips along the inside of both rails' tops, a coil of trailer hoses behind the cab, and
    tow points at the frame's rear corners. 0 rubber, 1 steel, 2 red, 3 blue."""
    out = bmesh.new()
    x = rail_x - rail_w / 2 - 0.016
    for s in (1, -1):
        for k, (r, mat) in enumerate(((0.008, 0), (0.008, 0), (0.013, 0))):
            y = rail_top - 0.052 - k * 0.03
            pts = [(s * x, y, 1.45), (s * x, y, 0.6), (s * x, y, 0.35), (s * x, y, -0.2), (s * x, y, -0.55)]
            S.join(out, S.set_material(S.tube_path(pts, r, 6), mat))
        for z in (1.35, 1.0, 0.65, 0.25, -0.1, -0.45):
            S.join(out, S.set_material(S.box(0.03, 0.1, 0.018, (s * (x + 0.004), rail_top - 0.082, z)), 1))
    return out


def catwalk(rail_top, z0, z1):
    """A tread plate on the rails behind the cab, folded down at its sides."""
    out = S.rounded_box(0.98, 0.012, z1 - z0, (0, rail_top + 0.02, (z0 + z1) / 2), r=0.004)
    n = int((z1 - z0) / 0.05)
    for k in range(n):
        z = z0 + (k + 0.5) * (z1 - z0) / n
        for j in range(-5, 6):
            x = j * 0.1 + (0.05 if k % 2 else 0.0)
            if abs(x) < 0.46:
                S.join(out, S.plate([(-0.02, 0.0), (0.0, -0.005), (0.02, 0.0), (0.0, 0.005)], 0.005,
                                    S.frame_at((x, rail_top + 0.028, z), (1, 0, 1 if (k + j) % 2 else -1), (1 if (k + j) % 2 else -1, 0, -1))))
    for s in (1, -1):
        S.box(0.06, 0.014, z1 - z0 - 0.02, (s * rail_x_of(), rail_top + 0.007, (z0 + z1) / 2), out)
    return out


def rail_x_of():
    return 0.45


# ---- Every lamp: name -> (kind, material, builder of its lit parts) ------------------------------------------------------------


REAR_BAR_Y = 0.84
REAR = [("turn", 1.17, 0.11), ("tail", 1.045, 0.11), ("brake", 0.925, 0.1), ("rearFog", 0.815, 0.09), ("reverse", 0.715, 0.08)]  # |x|, width


def roof_marker_at(C, x):
    """On the roof's front edge: the point and its frame's across and up directions."""
    y = C.roof - C.CROWN - 0.05
    return (x, y, C.surface(x, y) - 0.02)


def beacon_at(s):
    return (s * 0.86, 3.86)


def lamp_parts(C, F, rear_z, roof_bar_y):
    """The lamps' lit parts by kind, and their cases: (lit {kind: bmesh}, cases on the cab, cases on the frame). Cases carry
    0 plastic, 1 chrome, 2 lens."""
    lit = {}

    def add(kind, bm):
        lit[kind] = S.join(lit[kind], bm) if kind in lit else bm

    cab, frame = bmesh.new(), bmesh.new()
    back = lambda x, y: ((x, y, rear_z), (-1, 0, 0), (0, 1, 0))
    for s, side in ((1, "L"), (-1, "R")):
        S.join(frame, F.headlamp(s))
        for kind, x in F.BOWLS.items():
            add(kind, F.bowl(s, x))
        add("position", F.position(s))
        add("turn" + side, F.turn(s))
        S.join(frame, F.fog(s, False))
        add("fog", F.fog(s, True))
        # Roof bar lamps, a beacon on each end of the bar, marker lamps on the roof's front edge.
        at = (s * 0.42, roof_bar_y + 0.115, 3.93)
        S.join(cab, round_lamp(at, (0, -0.04, 1), 0.085, 0.1, False))
        add("roof", round_lamp(at, (0, -0.04, 1), 0.085, 0.1, True))
        S.join(cab, S.set_material(S.cylinder((at[0], roof_bar_y, 3.86), (at[0], at[1] - 0.075, 3.88), 0.012, 8), 0))
        bx, bz = beacon_at(s)
        m = S.axis_matrix((bx, roof_bar_y + 0.02, bz), (0, 1, 0))
        S.join(cab, S.set_material(S.revolve([(0.0, 0.0), (0.075, 0.0), (0.075, 0.025), (0.066, 0.035), (0.0, 0.035)], 20, m), 0))
        add("beacon", S.revolve([(0.0, 0.035), (0.062, 0.035), (0.062, 0.1), (0.055, 0.125), (0.03, 0.137), (0.0, 0.14)], 20, m))
        for x in (0.98, 0.62):
            p = roof_marker_at(C, s * x)
            f = C.tangent(p[0], p[1])
            S.join(cab, S.set_material(S.plate(S.rounded_rect(0.1, 0.036, 0.012), 0.024, f, offset=0.006), 0))
            add("marker", S.plate(S.rounded_rect(0.082, 0.02, 0.008), 0.01, f, offset=0.018))
        # Amber side lamps: on the cab ahead of the wheel, on the step, between the side rails, on the rear bar's end.
        for z, y, x, w, h in ((3.92, 1.6, C.half_at(1.6), 0.09, 0.034), (2.2, 1.28, 1.25, 0.09, 0.034), (-0.44, 0.93, 1.171, 0.09, 0.034), (rear_z + 0.04, 0.84, 1.25, 0.034, 0.09)):
            p, u, v = (s * x, y, z), (0, 0, -s), (0, 1, 0)
            S.join(cab if z > 3 else frame, pad(p, u, v, w, h, 0.014, False))
            add("side" + side, pad(p, u, v, w, h, 0.014, True))
        # The rear units: one black case, five sections; a red outline lamp on a rubber arm above.
        x0, x1 = 0.665, 1.235
        S.join(frame, S.set_material(S.plate(S.rounded_rect(x1 - x0, 0.14, 0.025), 0.05, S.frame_at((s * (x0 + x1) / 2, REAR_BAR_Y, rear_z), (-1, 0, 0), (0, 1, 0)), offset=0.0), 0))
        for kind, x, w in REAR:
            p, u, v = back(s * x, REAR_BAR_Y)
            key = {"turn": "turn" + side}.get(kind, kind)
            f = S.frame_at(p, u, v)
            if kind in ("turn", "brake"):
                for dy in (-0.036, -0.012, 0.012, 0.036):
                    add(key, S.plate(S.rounded_rect(w - 0.02, 0.018, 0.006), 0.008, f @ Matrix.Translation((0, dy, 0)), offset=0.029))
            elif kind == "tail":
                ring = S.frame_ring(S.rounded_rect(w - 0.014, 0.1, 0.02), S.rounded_rect(w - 0.046, 0.068, 0.012), 0.008, f, offset=0.029)
                add(key, ring)
            else:
                add(key, S.plate(S.rounded_rect(w - 0.016, 0.095, 0.014), 0.008, f, offset=0.029))
        p, u, v = (s * 1.205, 1.04, rear_z + 0.02), (-1, 0, 0), (0, 1, 0)
        S.join(frame, pad(p, u, v, 0.05, 0.08, 0.02, False))
        S.join(frame, S.set_material(S.cylinder((s * 1.205, 0.9, rear_z + 0.03), (s * 1.205, 1.0, rear_z + 0.03), 0.01, 8), 0))
        add("tail", pad(p, u, v, 0.05, 0.08, 0.02, True))
        # Work lamps on the spare wheel carrier's top, looking back and down.
        w = (s * 0.5, 3.33, 1.86)
        S.join(frame, pad(w, (-1, 0, 0), (0, 0.94, -0.34), 0.15, 0.1, 0.05, False))
        add("work", pad(w, (-1, 0, 0), (0, 0.94, -0.34), 0.15, 0.1, 0.05, True))
        S.join(frame, S.set_material(S.cylinder((s * 0.5, 3.22, 1.93), (s * 0.5, 3.32, 1.885), 0.014, 8), 0))
    # The number plate's lamp over the plate at the rear.
    S.join(frame, S.set_material(S.rounded_box(0.12, 0.03, 0.04, (-0.44, 0.925, rear_z - 0.02), r=0.006), 0))
    add("plate", S.box(0.09, 0.004, 0.02, (-0.44, 0.909, rear_z - 0.025)))
    # The cab's lamp on the roof lining.
    S.join(cab, S.set_material(S.rounded_box(0.3, 0.02, 0.12, (0, C.roof - 0.078, 3.1), r=0.008), 0))
    add("cab", S.plate(S.rounded_rect(0.24, 0.08, 0.02), 0.006, S.frame_at((0, C.roof - 0.09, 3.1), (1, 0, 0), (0, 0, 1))))
    return lit, cab, frame
