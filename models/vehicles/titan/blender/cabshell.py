"""The Titan's styled cab (the looks pass): the pressed-steel skin with its openings, the doors split from the same skin,
glass and rubber seals, the grille, the visor, wipers, grab handles, the wheelhouses, and the inside (dashboard, seats, door
trims). Geometry only, as bmeshes in the truck's frame; build.py's cab() turns them into the named, rigged nodes.

An original design (task 13 phase 7): a cab-over day cab with a bowed front and raked, curved windscreen, sides leaning in to a
crowned roof, a layered black nose, wheel arches cut into the lower sides over axle 1. Nothing is taken from the reference
pictures but the kind of truck.

Faces carry material indices (MAT below); build.py passes the materials in that order.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

import shapes as S
from shapes import T

MAT = ["paint", "interior", "seal", "plastic", "chrome", "glass", "mesh", "fabric", "lamp"]
PAINT, INTERIOR, SEAL, PLASTIC, CHROME, GLASS, MESH, FABRIC, LAMP = range(len(MAT))

SKIN = 0.035  # pressed steel and its inner panel, drawn as one thickness
GAP = 0.004  # door shut lines


def rounded_poly(points, r, segments=4):
    """A polygon's outline [(u, v), ...] with its corners rounded to r (less where a side is too short)."""
    if r <= 0:
        return list(points)
    out = []
    n = len(points)
    for i in range(n):
        p, a, b = Vector(points[i]), Vector(points[i - 1]), Vector(points[(i + 1) % n])
        da, db = (a - p), (b - p)
        turn = math.pi - da.angle(db)
        if turn < 0.02:
            out.append(tuple(p))
            continue
        t = min(r * math.tan(turn / 2), 0.45 * da.length, 0.45 * db.length)
        p0, p1 = p + da.normalized() * t, p + db.normalized() * t
        for k in range(segments + 1):
            u = k / segments
            q = p0 * (1 - u) ** 2 + p * 2 * u * (1 - u) + p1 * u * u  # near enough to an arc
            out.append(tuple(q))
    return out


class Cab:
    """The cab's envelope and openings, from build.py's numbers (truck frame, m). The skin is one smooth surface: in plan a front
    that bows and turns into the sides (a superellipse), a raked windscreen, sides that lean in above the waist, a crowned roof.
    Glass, visor, trims and lamp lenses are slices of the same surface moved in or out (`panel`), so all of them follow it."""

    NOSE = 0.44  # how far the front's curve reaches back along the sides
    BOW = 3.0  # the front's superellipse: higher is squarer
    WAIST = 2.2  # the sides lean in above this
    LEAN = 0.1
    EDGE = 0.1  # the roof edge's radius
    CROWN = 0.05

    def __init__(self, back, front, floor, roof, half, door_back, door_front, sill, arch):
        self.back, self.front, self.floor, self.roof, self.half = back, front, floor, roof, half
        self.door_back, self.door_front, self.sill = door_back, door_front, sill
        self.arch = arch  # (z0, z1, x_inner, top): the wheelhouse over axle 1
        # The front face's line at the middle: (height, distance behind the foremost point).
        self.line = [(floor, 0.05), (1.6, 0.015), (1.9, 0.0), (2.12, 0.02), (2.3, 0.07), (2.7, 0.185), (3.1, 0.32), (roof, 0.42)]
        self.grille = (1.775, 0.5, 1.78, 1.5)  # centre y, height, width at the top and bottom
        self.tunnel_wide = (0.56, 2.68)  # the V6's heads: the tunnel's half width up to this Z
        self.tunnel_half, self.tunnel_top, self.tunnel_end = 0.42, 1.9, 3.7

    # The surface --------------------------------------------------------------------------------------------------------------

    def half_at(self, y):
        t = max(0.0, (y - self.WAIST) / (self.roof - self.WAIST))
        return self.half - self.LEAN * t ** 1.4

    def front_at(self, y):
        """The foremost Z at height y (the middle of the front), through the points of `line` smoothly."""
        pts = self.line
        if y <= pts[0][0]:
            return self.front - pts[0][1]
        for i in range(len(pts) - 1):
            (y0, d0), (y1, d1) = pts[i], pts[i + 1]
            if y <= y1:
                s0 = (d1 - pts[i - 1][1]) / (y1 - pts[i - 1][0]) if i else (d1 - d0) / (y1 - y0)
                s1 = (pts[i + 2][1] - d0) / (pts[i + 2][0] - y0) if i + 2 < len(pts) else (d1 - d0) / (y1 - y0)
                h, t = y1 - y0, (y - y0) / (y1 - y0)
                return self.front - ((2 * t ** 3 - 3 * t * t + 1) * d0 + (t ** 3 - 2 * t * t + t) * h * s0 + (3 * t * t - 2 * t ** 3) * d1 + (t ** 3 - t * t) * h * s1)
        return self.front - pts[-1][1]

    def surface(self, x, y, out=0.0):
        """Z of the front at (x, y), `out` metres outside the skin."""
        u = min(0.9995, abs(x) / (self.half_at(y) + out))
        return self.front_at(y) + out - self.NOSE * (1 - (1 - u ** self.BOW) ** (1 / self.BOW))

    def side_x(self, y, z):
        """|x| of the skin at height y, z along the side."""
        u = max(0.0, (z - (self.front_at(y) - self.NOSE)) / self.NOSE)
        return self.half_at(y) * (1 - min(0.9999, u) ** self.BOW) ** (1 / self.BOW)

    def tangent(self, x, y, out=0.0):
        """A frame lying on the front's surface at (x, y): local X across (to the left), Y up, Z out."""
        e = 0.01
        u = (2 * e, 0, self.surface(x + e, y, out) - self.surface(x - e, y, out))
        v = (0, 2 * e, self.surface(x, y + e, out) - self.surface(x, y - e, out))
        return S.frame_at((x, y, self.surface(x, y, out)), u, v)

    def section(self, y, inset, flat):
        """The outline at height y, `flat` further in all round (the roof's rounded edge), as (x, z), counter-clockwise from the
        back left corner."""
        h = self.half_at(y) - inset - flat
        zf, zb = self.front_at(y) - inset - flat, self.back + inset + flat
        r = 0.09
        pts = [(h - r + r * math.sin(a), zb + r - r * math.cos(a)) for a in (math.radians(90 * k / 4) for k in range(5))]
        n = 13
        side = []
        for k in range(n + 1):
            a = math.pi / 2 * k / n
            side.append((h * max(0.0, math.cos(a)) ** (2 / self.BOW), zf - self.NOSE + self.NOSE * math.sin(a) ** (2 / self.BOW)))
        left = pts + side
        return left + [(-x, z) for x, z in reversed(left[:-1])]

    def envelope(self, inset=0.0, low=None):
        """The closed outer form, `inset` metres inside the skin's outer face (negative outside)."""
        edge = self.EDGE
        top = self.roof - self.CROWN - inset
        low = self.floor + inset if low is None else low
        rows = [(low, 0.03), (low + 0.03, 0.0)]
        ys = [1.6, 1.75, 1.9, 2.05, 2.2, 2.35, 2.6, 2.85, 3.05]
        rows += [(y, 0.0) for y in ([self.floor + 0.01] if low < self.floor - 0.05 else []) + ys if y > low + 0.05]
        rows += [(top - edge + edge * math.sin(a), edge * (1 - math.cos(a))) for a in (math.radians(90 * k / 5) for k in range(6))]
        bm = bmesh.new()
        rings = [[bm.verts.new(T(x, y, z)) for x, z in self.section(y, inset, flat)] for y, flat in rows]
        cx, cz = 0.0, (self.back + self.front) / 2 - 0.1
        last = self.section(rows[-1][0], inset, rows[-1][1])
        for k in (0.85, 0.6, 0.3):  # the crown
            rings.append([bm.verts.new(T(cx + (x - cx) * k, top + self.CROWN * (1 - k * k), cz + (z - cz) * k)) for x, z in last])
        n = len(rings[0])
        for lo, hi in zip(rings, rings[1:]):
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return bm

    def panel(self, outline, matrix, i0, i1, material, depth=0.9, hole=None):
        """A slice of the cab's surface between insets i0 and i1, cut out by an outline seen along `matrix`'s Z (`hole`: another
        outline taken out of it)."""
        cut = S.plate(outline, depth, matrix)
        if hole is not None:
            cut = S.boolean(cut, S.plate(hole, depth + 0.1, matrix))
        return S.set_material(S.boolean(S.shell(self.envelope(i0), i1 - i0), cut, "INTERSECT"), material)

    # Looking at the cab from a side: outlines are drawn in these frames, in (Z, Y) or (X, Y) ------------------------------------

    def ahead(self):
        """The front view: outlines in (x, y)."""
        return S.frame_at((0, 0, self.front - 0.3), (1, 0, 0), (0, 1, 0))

    def beside(self, s):
        """Side s's view (1 left, -1 right): outlines through `zy`."""
        return S.frame_at((s * (self.half - 0.12), 0, 0), (0, 0, -s), (0, 1, 0))

    @staticmethod
    def zy(s, points, r=0.0):
        """Points (z, y) as an outline for `beside(s)`, corners rounded to r."""
        pts = [(-s * z, y) for z, y in points]
        if s > 0:
            pts.reverse()
        return rounded_poly(pts, r)

    def side_frame(self, s, z, y):
        """On side s's outer face: local X backward on the left (forward on the right), Y up, Z out, leaning with the skin."""
        e = 0.02
        return S.frame_at((s * self.half_at(y), y, z), (0, 0, -s), (s * (self.half_at(y + e) - self.half_at(y - e)), 2 * e, 0))

    def front_frame(self, x, y, z=None):
        return S.frame_at((x, y, self.front if z is None else z), (1, 0, 0), (0, 1, 0))

    def back_frame(self, x, y):
        return S.frame_at((x, y, self.back), (-1, 0, 0), (0, 1, 0))

    # Openings ---------------------------------------------------------------------------------------------------------------

    def screen(self, grow=0.0):
        g = grow
        return rounded_poly([(-1.1 - g, 2.3 - g), (1.1 + g, 2.3 - g), (0.99 + g, 3.13 + g), (-0.99 - g, 3.13 + g)], 0.09 + g)

    def windows(self, grow=0.0):
        """Each fixed window as (outline, matrix, cutter depth): windscreen, the quarter lights ahead of the doors, the back window."""
        g = grow
        out = [(self.screen(g), self.ahead(), 0.9)]
        zf = self.door_front + 0.09
        for s in (1, -1):
            pts = [(zf - g, 2.2 - g), (4.0 + g, 2.26 - g), (3.83 + g, 3.1 + g), (zf - g, 3.1 + g)]
            out.append((self.zy(s, pts, 0.05 + g), self.beside(s), 0.4))
        out.append((S.rounded_rect(1.3 + 2 * g, 0.36 + 2 * g, 0.06 + g), self.back_frame(0, 2.72), 0.3))
        return out

    def door_windows(self, s, grow=0.0):
        """The door's window, its sill dipping forward to where the driver looks down at the mirror and the kerb."""
        g = grow
        z0, z1 = self.door_back + 0.09, self.door_front - 0.09
        pts = [(z0 - g, 2.3 - g), (z0 + 0.32, 2.3 - g), (z1 - 0.22, 2.13 - g), (z1 + g, 2.13 - g), (z1 + g, 3.1 + g), (z0 - g, 3.1 + g)]
        win = [(self.zy(s, pts, 0.05 + g), self.beside(s), 0.4)]
        if s < 0:  # the passenger's low window, to see the kerb
            win.append((self.zy(s, [(z1 - 0.3 - g, 1.7 - g), (z1 + g, 1.7 - g), (z1 + g, 2.0 + g), (z1 - 0.3 - g, 2.0 + g)], 0.05 + g), self.beside(s), 0.4))
        return win

    def grille_outline(self, grow=0.0):
        y, h, w1, w0 = self.grille
        g = grow
        return rounded_poly([(-w0 / 2 - g, y - h / 2 - g), (w0 / 2 + g, y - h / 2 - g), (w1 / 2 + g, y + h / 2 + g), (-w1 / 2 - g, y + h / 2 + g)], 0.05 + g)

    def arch_cutter(self, s, grow=0.0):
        z0, z1, xi, top = self.arch
        h = top - (self.floor - 0.3)
        m = S.frame_at((s * self.half, top - h / 2, (z0 + z1) / 2), (0, 0, -s), (0, 1, 0))
        span = self.half - xi + 0.15
        return S.plate(S.rounded_rect(z1 - z0 + 2 * grow, h + 2 * grow, 0.13), span + 2 * grow, m, offset=0.15 - span / 2)

    def door_box(self, s, grow=0.0):
        y0, y1 = self.floor + 0.055, self.roof - 0.16
        return S.box(0.4, y1 - y0 + 2 * grow, self.door_front - self.door_back + 2 * grow,
                     (s * (self.half - 0.05), (y0 + y1) / 2, (self.door_back + self.door_front) / 2))

    def tunnel_cutter(self, grow=0.0):
        """What the engine tunnel takes out of the floor and the back wall."""
        half, z1 = self.tunnel_wide
        g = grow
        y1 = self.tunnel_top - 0.03
        bm = S.box(2 * (half + g), y1 + g - self.floor + 0.2, z1 + g - self.back + 0.2, (0, (y1 + g + self.floor - 0.2) / 2, (z1 + g + self.back - 0.2) / 2))
        return S.boolean(bm, S.box(2 * (self.tunnel_half - 0.03 + g), y1 + g - self.floor + 0.2, self.tunnel_end - self.back + g,
                                   (0, (y1 + g + self.floor - 0.2) / 2, (self.tunnel_end + g + self.back) / 2)), "UNION")

    # The skin ---------------------------------------------------------------------------------------------------------------

    def mark_inside(self, bm):
        """Painted faces that look into the cab take the interior's trim."""
        c = T(0, (self.floor + self.roof) / 2, (self.back + self.front) / 2)
        for f in bm.faces:
            if f.material_index == PAINT and f.normal.dot(f.calc_center_median() - c) < 0:
                f.material_index = INTERIOR
        return bm

    def body(self):
        """The cab's fixed skin, cut for its windows, wheel arches, grille, lamps and tunnel, and for the doors, which are returned
        separately (cut from the same skin, so their shut lines meet)."""
        sk = S.shell(self.envelope(), SKIN)
        cut = bmesh.new()
        for outline, m, depth in self.windows():
            S.join(cut, S.set_material(S.plate(outline, depth, m), SEAL))
        for s in (1, -1):
            S.join(cut, S.set_material(self.arch_cutter(s), PLASTIC))
        S.join(cut, S.set_material(S.plate(self.grille_outline(), 0.9, self.ahead()), PLASTIC))
        S.join(cut, S.set_material(self.tunnel_cutter(), PLASTIC))
        sk = S.boolean(sk, cut)
        doors = {}
        for s in (1, -1):
            doors[s] = S.boolean(S.copy(sk), self.door_box(s), "INTERSECT")
        sk = S.boolean(sk, S.join(self.door_box(1, GAP), self.door_box(-1, GAP)))
        for s in (1, -1):
            dc = bmesh.new()
            for outline, m, depth in self.door_windows(s):
                S.join(dc, S.set_material(S.plate(outline, depth, m), SEAL))
            # The handle's pocket, toward the door's back edge.
            S.join(dc, S.set_material(S.plate(S.rounded_rect(0.22, 0.09, 0.035), 0.06, self.side_frame(s, self.door_back + 0.18, 2.06), offset=0.012), PLASTIC))
            doors[s] = self.mark_inside(S.boolean(doors[s], dc))
        sk = self.mark_inside(sk)
        S.join(sk, self.wheelhouses())
        return sk, doors

    def wheelhouses(self):
        """The arches' housings inside the cab: a liner round each wheel's opening, up to the top the tyre needs."""
        z0, z1, xi, top = self.arch
        out = bmesh.new()
        for s in (1, -1):
            xo = self.half - SKIN
            outer = S.rounded_box(xo - xi + 0.03, top - self.floor + 0.05, z1 - z0 + 0.06,
                                  (s * (xi - 0.03 + xo) / 2, (self.floor + top + 0.05) / 2, (z0 + z1) / 2), r=0.03)
            S.join(out, S.set_material(S.boolean(outer, self.arch_cutter(s)), PLASTIC))
        return out

    # Glass and rubber ----------------------------------------------------------------------------------------------------------

    def glaze(self, windows, wide, narrow):
        """Glass and rubbers for windows given at three sizes: as cut, a little wider and a little narrower."""
        glass, seals = bmesh.new(), bmesh.new()
        for (outline, m, depth), (big, _, _), (small, _, _) in zip(windows, wide, narrow):
            S.join(glass, self.panel(outline, m, 0.014, 0.02, GLASS, depth))
            S.join(seals, self.panel(big, m, -0.005, 0.024, SEAL, depth, hole=small))
        return glass, seals

    def glazing(self):
        """Fixed glass and its rubbers: (glass, seals)."""
        return self.glaze(self.windows(), self.windows(0.012), self.windows(-0.014))

    def door_glazing(self, s):
        return self.glaze(self.door_windows(s), self.door_windows(s, 0.012), self.door_windows(s, -0.014))

    def door_hardware(self, s):
        """The handle in its pocket, the lock, a rubbing strip, the inside trim panel with its pull and armrest."""
        m = self.side_frame(s, self.door_back + 0.18, 2.06)
        hw = S.set_material(S.plate(S.rounded_rect(0.17, 0.03, 0.014), 0.02, m, offset=0.004), PLASTIC)
        S.join(hw, S.set_material(S.plate(S.rounded_rect(0.022, 0.022, 0.0105), 0.008, self.side_frame(s, self.door_back + 0.36, 2.06), offset=0.003), CHROME))
        z0, z1 = self.door_back + 0.012, self.door_front - 0.012
        S.join(hw, self.panel(self.zy(s, [(z0, 1.62), (z1, 1.62), (z1, 1.69), (z0, 1.69)], 0.012), self.beside(s), -0.014, 0.004, PLASTIC, 0.4))
        # Inside: a moulded panel on the door's inner skin below the window, an armrest and a pull.
        zi0, zi1 = self.door_back + 0.06, self.door_front - 0.06
        xi = s * (self.half - SKIN - 0.012)
        top = 2.1 if s > 0 else 1.66
        S.join(hw, S.set_material(S.rounded_box(0.024, top - self.floor - 0.1, zi1 - zi0, (xi, (top + self.floor + 0.1) / 2, (zi0 + zi1) / 2), r=0.01), INTERIOR))
        S.join(hw, S.set_material(S.rounded_box(0.07, 0.05, 0.4, (xi - s * 0.04, 2.02, zi0 + 0.3), r=0.02), PLASTIC))
        S.join(hw, S.set_material(S.rounded_box(0.05, 0.03, 0.18, (xi - s * 0.035, 2.14, zi0 + 0.18), r=0.012), CHROME))
        return hw

    # The front --------------------------------------------------------------------------------------------------------------

    def grille_insert(self):
        """The nose, in layers on the cab's own curve: a black surround, three deep bars, a mesh well behind them, a gloss panel
        under the windscreen for the wipers, the maker's name on it."""
        y, h, w1, w0 = self.grille
        ahead = self.ahead()
        out = self.panel(self.grille_outline(0.03), ahead, -0.02, 0.03, PLASTIC, hole=self.grille_outline(-0.025))
        for k in range(4):
            v = y - h / 2 + 0.075 + k * (h - 0.15) / 3
            w = w0 + (w1 - w0) * (v - y + h / 2) / h - 0.03
            S.join(out, self.panel(S.rounded_rect(w, 0.052, 0.02), ahead @ Matrix.Translation((0, v, 0)), -0.012, 0.05, PLASTIC))
        S.join(out, self.panel(self.grille_outline(-0.004), ahead, 0.085, 0.092, MESH))
        # The panel under the windscreen.
        cowl = rounded_poly([(-1.12, 2.085), (1.12, 2.085), (1.105, 2.275), (-1.105, 2.275)], 0.03)
        S.join(out, self.panel(cowl, ahead, -0.008, 0.004, PLASTIC))
        S.join(out, self.letters("TITAN", 0.085, 2.18))
        S.join(out, self.letters("8x8", 0.05, 2.18, 0.93))
        return out

    def letters(self, text, height, y, x0=0.0):
        """The name in bright letters, each one square to the cab's curve."""
        curve = bpy.data.curves.new("_name", "FONT")
        curve.body = text
        curve.size = height / 0.7
        curve.extrude = 0.005
        curve.space_character = 1.35
        curve.align_x = "CENTER"
        curve.resolution_u = 3
        ob = bpy.data.objects.new("_name", curve)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.curves.remove(curve)
        bpy.data.meshes.remove(me)
        for v in bm.verts:
            x, yy = x0 + v.co.x, y - height / 2 + v.co.y  # seen from ahead, the truck's left (+X) is on the right
            v.co = T(x, yy, self.surface(x, yy, 0.008) + 0.004 + v.co.z)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return S.set_material(bm, CHROME)

    def visor(self):
        """A sun visor over the windscreen, standing off it on five brackets."""
        ahead = self.ahead()
        out = self.panel(rounded_poly([(-1.06, 3.01), (1.06, 3.01), (1.09, 3.2), (-1.09, 3.2)], 0.05), ahead, -0.115, -0.103, PLASTIC, 1.4)
        for x in (-0.86, -0.43, 0.0, 0.43, 0.86):
            z = self.surface(x, 3.17)
            S.join(out, S.set_material(S.rounded_box(0.025, 0.03, 0.11, (x, 3.165, z + 0.045), r=0.006), PLASTIC))
        return out

    def flares(self):
        """Black lips round the wheel arches and air deflectors standing off the front corners."""
        z0, z1, xi, top = self.arch
        out = bmesh.new()
        for s in (1, -1):
            low = self.floor + 0.012
            outer = self.zy(s, [(z0 - 0.055, low), (z1 + 0.055, low), (z1 + 0.055, top + 0.055), (z0 - 0.055, top + 0.055)], 0.0)
            inner = self.zy(s, [(z0, low - 0.1), (z1, low - 0.1), (z1, top), (z0, top)], 0.1)
            S.join(out, self.panel(outer, self.beside(s), -0.018, 0.004, PLASTIC, 0.4, hole=inner))
            vane = self.zy(s, [(4.05, 2.12), (4.2, 2.12), (4.06, 2.98), (3.9, 2.98)], 0.05)
            S.join(out, self.panel(vane, S.frame_at((s * 1.12, 0, 0), (0, 0, -s), (0, 1, 0)), -0.05, -0.042, PLASTIC, 0.5))
            for yy, z in ((2.3, 4.12), (2.8, 4.03)):
                x = s * (self.half_at(yy) - 0.025)
                S.join(out, S.set_material(S.box(0.06, 0.02, 0.03, (x, yy, z)), PLASTIC))
        return out

    def wipers(self):
        """Two wipers parked along the windscreen's foot, spindles in the black panel below it."""
        out = bmesh.new()
        for px in (0.75, -0.12):
            pivot = self.tangent(px, 2.24)
            S.join(out, S.set_material(S.revolve([(0.0, 0.0), (0.025, 0.0), (0.025, 0.03), (0.012, 0.045), (0.0, 0.045)], 12, pivot), PLASTIC))
            steps = 9
            pts = [(px - 0.62 * k / steps, 2.275 + 0.035 * k / steps) for k in range(steps + 1)]
            S.tube_path([(x, y, self.surface(x, y) + 0.04) for x, y in pts], 0.007, 6, out)
            blade = [(px - 0.02 - 0.72 * k / steps, 2.325 + 0.012 * k / steps) for k in range(steps + 1)]
            S.tube_path([(x, y, self.surface(x, y) + 0.014) for x, y in blade], 0.009, 6, out)
            mid = pts[6]
            S.cylinder((mid[0], mid[1], self.surface(*mid) + 0.04), (mid[0], 2.33, self.surface(mid[0], 2.33) + 0.014), 0.007, 6, out)
        for f in out.faces:
            f.material_index = PLASTIC
        return out

    def grab_handles(self):
        """A rail up each side behind the door, and one inside each door opening on the front pillar."""
        out = bmesh.new()
        for s in (1, -1):
            z = self.back + 0.06
            x = lambda y, off: s * (self.half_at(y) + off)
            S.join(out, S.set_material(S.tube_path([(x(1.75, -0.01), 1.75, z), (x(1.78, 0.045), 1.78, z), (x(2.2, 0.045), 2.2, z), (x(2.62, 0.045), 2.62, z), (x(2.65, -0.01), 2.65, z)], 0.014, 10), PLASTIC))
            xi = s * (self.half - 0.09)
            zf = self.door_front + 0.05
            S.join(out, S.set_material(S.tube_path([(s * (self.half - SKIN), 2.0, zf), (xi, 2.03, zf), (xi - s * 0.03, 2.5, zf), (s * (self.half_at(2.53) - SKIN), 2.53, zf)], 0.014, 8), PLASTIC))
        return out

    def roof_fittings(self):
        """The roof bar for the driving lamps and beacons, on four feet, and two air horns."""
        out = bmesh.new()
        z, y = 3.86, self.roof + 0.075
        bar = S.tube_path([(1.0, self.roof - 0.02, z - 0.03), (0.96, y, z), (-0.96, y, z), (-1.0, self.roof - 0.02, z - 0.03)], 0.022, 12)
        for x in (0.33, -0.33):
            S.cylinder((x, self.roof - 0.02, z), (x, y, z), 0.016, 10, bar)
        S.join(out, S.set_material(bar, PLASTIC))
        for x, length in ((0.2, 0.5), (0.36, 0.42)):  # horns, mouths forward
            zb = 2.95
            prof = [(0.0, 0.0), (0.022, 0.0), (0.012, 0.05), (0.013, 0.5 * length), (0.022, 0.8 * length), (0.045, 0.95 * length), (0.06, length), (0.055, length), (0.035, 0.94 * length), (0.0, 0.8 * length)]
            S.join(out, S.set_material(S.revolve(prof, 20, S.axis_matrix((x, self.roof + 0.075, zb), (0, 0, 1))), CHROME))
            for zz in (zb + 0.03, zb + 0.75 * length):
                S.join(out, S.set_material(S.box(0.03, 0.08, 0.02, (x, self.roof + 0.03, zz)), PLASTIC))
        # A roof hatch.
        S.join(out, S.set_material(S.rounded_box(0.62, 0.035, 0.52, (-0.35, self.roof + 0.0, 3.2), r=0.015), PLASTIC))
        return out

    def mounts(self, rail_x, rail_top):
        """Four rubber-bushed cab mounts on the rails."""
        out = bmesh.new()
        for s in (1, -1):
            for z in (self.back + 0.25, self.front - 0.35):
                S.join(out, S.set_material(S.rounded_box(0.14, 0.08, 0.16, (s * rail_x, rail_top + 0.04, z), r=0.01), PLASTIC))
                S.join(out, S.set_material(S.cylinder((s * rail_x, rail_top + 0.08, z), (s * rail_x, self.floor, z), 0.045, 12), SEAL))
        return out

    # Inside -------------------------------------------------------------------------------------------------------------------

    def dashboard(self, dash_z, driver_x):
        """The dash moulding round the gauges: a sloping top under the windscreen, a hood over the driver's instruments, vents,
        the glovebox, a centre stack. Its face sits just ahead of the gauges' faces (at dash_z)."""
        face = dash_z + 0.008
        prof = [(face, 1.82), (face, 2.36), (face + 0.07, 2.41), (4.4, 2.26), (4.4, 1.82)]
        dash = S.prism(prof, -(self.half - SKIN - 0.01), self.half - SKIN - 0.01)
        S.bevel(dash, 0.02, 2)
        dash = S.boolean(dash, self.envelope(SKIN + 0.006), "INTERSECT")  # its ends follow the front's curve
        S.set_material(dash, INTERIOR)
        # Hood over the driver's six gauges.
        S.join(dash, S.set_material(S.rounded_box(0.86, 0.075, 0.22, (driver_x, 2.44, face + 0.05), r=0.03), PLASTIC))
        # Vents, the glovebox, the centre stack's switch panel.
        for x in (-0.95, -0.32, driver_x + 0.52):
            S.join(dash, S.set_material(S.plate(S.rounded_rect(0.16, 0.08, 0.02), 0.012, self.front_frame(x, 2.28, face - 0.004)), MESH))
        S.join(dash, S.set_material(S.plate(S.rounded_rect(0.5, 0.2, 0.03), 0.01, self.front_frame(-0.62, 2.03, face - 0.003)), PLASTIC))
        S.join(dash, S.set_material(S.rounded_box(0.34, 0.42, 0.14, (0.05, 2.08, face - 0.05), r=0.03), PLASTIC))
        for k in range(6):
            S.join(dash, S.set_material(S.box(0.035, 0.022, 0.012, (-0.06 + (k % 3) * 0.11, 2.2 - (k // 3) * 0.07, face - 0.125)), SEAL))
        return dash

    def tunnel(self):
        """The engine tunnel: a hollow cover from the back wall forward, wide at the back where the V6's heads are, a cubby on
        top, rubber mats in both footwells."""
        half, z1 = self.tunnel_wide
        g, y0, top, back = 0.03, self.floor + 0.01, self.tunnel_top, self.back + 0.02
        outer = S.boolean(S.rounded_box(2 * self.tunnel_half + 0.02, top - y0, self.tunnel_end - back, (0, (y0 + top) / 2, (back + self.tunnel_end) / 2), r=0.05, segments=3),
                          S.rounded_box(2 * half + 0.05, top - y0 - 0.004, z1 + 0.03 - back, (0, (y0 + top) / 2 - 0.002, (back + z1 + 0.03) / 2), r=0.05, segments=3), "UNION")
        out = S.set_material(S.boolean(outer, S.set_material(self.tunnel_cutter(-0.002), SEAL)), INTERIOR)
        S.join(out, S.set_material(S.rounded_box(0.36, 0.05, 0.4, (-0.12, top + 0.02, 2.95), r=0.02), PLASTIC))
        for x0, x1 in ((0.46, 1.05), (-1.05, -0.46)):
            S.join(out, S.set_material(S.rounded_box(x1 - x0, 0.012, 0.3, ((x0 + x1) / 2, self.floor + SKIN + 0.006, 3.86), r=0.005), SEAL))
        return out

    def seat(self, x, z, floor):
        """A suspension seat: a pedestal with its bellows, cushion and backrest with side bolsters, a headrest, an armrest."""
        out = bmesh.new()
        S.join(out, S.set_material(S.rounded_box(0.34, 0.08, 0.36, (x, floor + 0.07, z), r=0.015), PLASTIC))
        for k in range(4):  # the bellows round the air spring
            S.torus(0.15, 0.03, Matrix.Translation(T(x, floor + 0.15 + k * 0.05, z)) @ Matrix.Rotation(math.radians(90), 4, "X"), 20, 6, out)
        for f in out.faces:
            if f.material_index == 0:
                f.material_index = SEAL
        S.join(out, S.set_material(S.rounded_box(0.4, 0.06, 0.42, (x, floor + 0.38, z), r=0.015), PLASTIC))
        cushion_y = floor + 0.47
        S.join(out, S.set_material(S.rounded_box(0.5, 0.11, 0.5, (x, cushion_y, z), r=0.045, segments=3), FABRIC))
        for s in (1, -1):
            S.join(out, S.set_material(S.rounded_box(0.07, 0.08, 0.46, (x + s * 0.24, cushion_y + 0.05, z), r=0.03), FABRIC))
        back = Matrix.Translation(T(x, cushion_y + 0.43, z - 0.29)) @ Matrix.Rotation(math.radians(-12), 4, "X")
        bk = S.rounded_box(0.5, 0.74, 0.11, (0, 0, 0), r=0.045, segments=3)
        for s in (1, -1):
            S.rounded_box(0.08, 0.6, 0.12, (s * 0.23, -0.03, 0.03), r=0.03, bm=bk)
        S.rounded_box(0.3, 0.17, 0.1, (0, 0.5, 0.01), r=0.04, bm=bk)  # headrest
        for s in (-0.07, 0.07):
            S.cylinder((s, 0.36, 0.01), (s, 0.42, 0.01), 0.008, 8, bk)
        S.transform(bk, back)
        S.join(out, S.set_material(bk, FABRIC))
        S.join(out, S.set_material(S.rounded_box(0.06, 0.06, 0.32, (x - math.copysign(0.29, x), cushion_y + 0.2, z + 0.02), r=0.025), PLASTIC))
        return out
