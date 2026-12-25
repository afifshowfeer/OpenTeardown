"""The Titan's styled cab (the looks pass): the pressed-steel skin with its openings, the doors split from the same skin,
glass and rubber seals, the grille, the visor, wipers, grab handles, the wheelhouses, and the inside (dashboard, seats, door
trims). Geometry only, as bmeshes in the truck's frame; build.py's cab() turns them into the named, rigged nodes.

An original design: a flat-fronted cab-over day cab with a raked windscreen, rounded vertical front corners, wheel arches
cut into the lower sides over axle 1, a step-down window line on the passenger door. Nothing is taken from the reference
pictures but the kind of truck.

Faces carry material indices (MAT below); build.py passes the materials in that order.
"""

import math

import bmesh
from mathutils import Matrix, Vector

import shapes as S
from shapes import T

MAT = ["paint", "interior", "seal", "plastic", "chrome", "glass", "mesh", "fabric", "lamp"]
PAINT, INTERIOR, SEAL, PLASTIC, CHROME, GLASS, MESH, FABRIC, LAMP = range(len(MAT))

SKIN = 0.035  # pressed steel and its inner panel, drawn as one thickness
GAP = 0.004  # door shut lines


class Cab:
    """The cab's envelope and openings, from build.py's numbers (truck frame, m)."""

    def __init__(self, back, front, floor, roof, half, door_back, door_front, sill, arch):
        self.back, self.front, self.floor, self.roof, self.half = back, front, floor, roof, half
        self.knee = 2.15  # the front face turns into the raked windscreen here
        self.rake = 0.18  # how far the roof's front edge sits behind the front face
        self.door_back, self.door_front, self.sill = door_back, door_front, sill
        self.arch = arch  # (z0, z1, x_inner, top): the wheelhouse over axle 1
        self.ws = (2.27, 3.17, 2 * half - 0.44)  # windscreen bottom, top, width
        self.grille = (0.0, 1.83, 1.2, 0.42)  # centre x, y, width, height
        self.headlamp = (0.8, 1.66, 0.3, 0.17)  # centre |x|, y, width, height (the lamps piece fills them)
        self.indicator = (1.03, 1.66, 0.09, 0.17)

    # Where the faces are --------------------------------------------------------------------------------------------------

    def ws_z(self, y):
        return self.front - self.rake * (y - self.knee) / (self.roof - self.knee)

    def ws_frame(self, y):
        """On the windscreen's plane at height y: local X across (to the left), Y up the glass, Z out (forward)."""
        return S.frame_at((0, y, self.ws_z(y)), (1, 0, 0), (0, self.roof - self.knee, -self.rake))

    def ws_point(self, y):
        """Distance up the glass from its bottom edge to height y."""
        return (y - self.ws[0]) * math.hypot(self.roof - self.knee, self.rake) / (self.roof - self.knee)

    def side_frame(self, s, z, y):
        """On side s's (1 left, -1 right) outer face: local X backward on the left (forward on the right), Y up, Z out."""
        return S.frame_at((s * self.half, y, z), (0, 0, -s), (0, 1, 0))

    def front_frame(self, x, y, z=None):
        return S.frame_at((x, y, self.front if z is None else z), (1, 0, 0), (0, 1, 0))

    def back_frame(self, x, y):
        return S.frame_at((x, y, self.back), (-1, 0, 0), (0, 1, 0))

    # Openings ---------------------------------------------------------------------------------------------------------------

    def windows(self):
        """Each fixed window as (outline, matrix): windscreen, the quarter lights ahead of the doors, the back window."""
        y0, y1, w = self.ws
        length = self.ws_point(y1)
        out = [(S.rounded_rect(w, length, 0.1), self.ws_frame((y0 + y1) / 2))]
        for s in (1, -1):
            out.append((S.rounded_rect(0.7, 0.8, 0.07), self.side_frame(s, (self.door_front + 0.1 + 4.2) / 2, 2.77)))
        out.append((S.rounded_rect(0.9, 0.36, 0.06), self.back_frame(0, 2.6)))
        return out

    def door_windows(self, s):
        win = [(S.rounded_rect(self.door_front - self.door_back - 0.2, 0.93, 0.06),
                self.side_frame(s, (self.door_back + self.door_front) / 2 + 0.01, (self.sill + 0.02 + 3.17) / 2))]
        if s < 0:  # the passenger's low window, to see the kerb
            win.append((S.rounded_rect(0.3, 0.36, 0.05), self.side_frame(s, self.door_front - 0.24, 1.9)))
        return win

    def arch_cutter(self, s, grow=0.0):
        z0, z1, xi, top = self.arch
        h = top - (self.floor - 0.3)
        m = self.side_frame(s, (z0 + z1) / 2, top - h / 2)
        span = self.half - xi + 0.15
        return S.plate(S.rounded_rect(z1 - z0 + 2 * grow, h + 2 * grow, 0.13), span + 2 * grow, m, offset=0.15 - span / 2)

    def door_box(self, s, grow=0.0):
        y0, y1 = self.floor + 0.055, self.roof - 0.08
        return S.box(0.32, y1 - y0 + 2 * grow, self.door_front - self.door_back + 2 * grow,
                     (s * (self.half - 0.03), (y0 + y1) / 2, (self.door_back + self.door_front) / 2))

    # The skin ---------------------------------------------------------------------------------------------------------------

    def skin(self):
        """The closed outer form: a prism of the side profile, front corners rounded large, every other edge small."""
        prof = [(self.back, self.floor), (self.front, self.floor), (self.front, self.knee), (self.front - self.rake, self.roof),
                (self.back, self.roof)]
        sk = S.prism(prof, -self.half, self.half)
        corners = [e for e in sk.edges
                   if all(abs(abs(v.co.x) - self.half) < 1e-6 and -v.co.y > self.front - self.rake - 0.01 for v in e.verts)]
        S.bevel(sk, 0.15, 5, corners)
        sharp = [e for e in sk.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(30)]
        S.bevel(sk, 0.06, 3, sharp)
        return S.shell(sk, SKIN)

    def mark_inside(self, bm):
        """Painted faces that look into the cab take the interior's trim."""
        c = T(0, (self.floor + self.roof) / 2, (self.back + self.front) / 2)
        for f in bm.faces:
            if f.material_index == PAINT and f.normal.dot(f.calc_center_median() - c) < 0:
                f.material_index = INTERIOR
        return bm

    def body(self):
        """The cab's fixed skin, cut for its windows, wheel arches, grille and lamps, and for the doors, which are returned
        separately (cut from the same skin, so their shut lines meet)."""
        sk = self.skin()
        cut = bmesh.new()
        for outline, m in self.windows():
            S.join(cut, S.set_material(S.plate(outline, 0.3, m), SEAL))
        for s in (1, -1):
            S.join(cut, S.set_material(self.arch_cutter(s), PLASTIC))
        gx, gy, gw, gh = self.grille
        S.join(cut, S.set_material(S.plate(S.rounded_rect(gw, gh, 0.04), 0.2, self.front_frame(gx, gy)), PLASTIC))
        for s in (1, -1):
            for cx, cy, w, h in (self.headlamp, self.indicator):
                S.join(cut, S.set_material(S.plate(S.rounded_rect(w, h, 0.025), 0.2, self.front_frame(s * cx, cy)), PLASTIC))
        sk = S.boolean(sk, cut)
        doors = {}
        for s in (1, -1):
            doors[s] = S.boolean(S.copy(sk), self.door_box(s), "INTERSECT")
        sk = S.boolean(sk, S.join(self.door_box(1, GAP), self.door_box(-1, GAP)))
        for s in (1, -1):
            dc = bmesh.new()
            for outline, m in self.door_windows(s):
                S.join(dc, S.set_material(S.plate(outline, 0.3, m), SEAL))
            # The handle's pocket, toward the door's back edge.
            S.join(dc, S.set_material(S.plate(S.rounded_rect(0.2, 0.07, 0.03), 0.07, self.side_frame(s, self.door_back + 0.16, 1.98), offset=0.015), PLASTIC))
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

    @staticmethod
    def glass_for(outline_wh, m):
        (w, h, r) = outline_wh
        glass = S.set_material(S.plate(S.rounded_rect(w - 0.004, h - 0.004, r), 0.006, m, offset=-0.014), GLASS)
        seal = S.set_material(S.frame_ring(S.rounded_rect(w + 0.03, h + 0.03, r + 0.015), S.rounded_rect(w - 0.026, h - 0.026, max(r - 0.013, 0.01)),
                                           0.014, m, offset=0.003), SEAL)
        return glass, seal

    def glazing(self):
        """Fixed glass and its rubbers: (glass, seals)."""
        y0, y1, w = self.ws
        sizes = [(w, self.ws_point(y1), 0.1)] + [(0.7, 0.8, 0.07)] * 2 + [(0.9, 0.36, 0.06)]
        glass, seals = bmesh.new(), bmesh.new()
        for (outline, m), wh in zip(self.windows(), sizes):
            g, s_ = self.glass_for(wh, m)
            S.join(glass, g)
            S.join(seals, s_)
        return glass, seals

    def door_glazing(self, s):
        sizes = [(self.door_front - self.door_back - 0.2, 0.93, 0.06)] + ([(0.3, 0.36, 0.05)] if s < 0 else [])
        glass, seals = bmesh.new(), bmesh.new()
        for (outline, m), wh in zip(self.door_windows(s), sizes):
            g, s_ = self.glass_for(wh, m)
            S.join(glass, g)
            S.join(seals, s_)
        return glass, seals

    def door_hardware(self, s):
        """The handle in its pocket, the lock, the inside trim panel with its pull and armrest."""
        m = self.side_frame(s, self.door_back + 0.16, 1.98)
        hw = S.set_material(S.plate(S.rounded_rect(0.16, 0.026, 0.012), 0.022, m, offset=-0.002), CHROME)
        S.join(hw, S.set_material(S.plate(S.rounded_rect(0.024, 0.024, 0.011), 0.01, self.side_frame(s, self.door_back + 0.3, 1.98), offset=0.004), CHROME))
        # Inside: a moulded panel on the door's inner skin below the window, an armrest and a pull.
        zi0, zi1 = self.door_back + 0.06, self.door_front - 0.06
        xi = s * (self.half - SKIN - 0.012)
        S.join(hw, S.set_material(S.rounded_box(0.024, self.sill - self.floor - 0.16, zi1 - zi0, (xi, (self.sill + self.floor + 0.1) / 2, (zi0 + zi1) / 2), r=0.01), INTERIOR))
        S.join(hw, S.set_material(S.rounded_box(0.07, 0.05, 0.4, (xi - s * 0.04, 2.0, (zi0 + zi1) / 2 + 0.05), r=0.02), PLASTIC))
        S.join(hw, S.set_material(S.rounded_box(0.05, 0.03, 0.18, (xi - s * 0.035, 2.12, zi0 + 0.18), r=0.012), CHROME))
        return hw

    # The front --------------------------------------------------------------------------------------------------------------

    def grille_insert(self):
        """Behind the grille's opening: a black bezel, five horizontal bars and a dark mesh behind them."""
        gx, gy, gw, gh = self.grille
        m = self.front_frame(gx, gy)
        out = S.set_material(S.frame_ring(S.rounded_rect(gw + 0.05, gh + 0.05, 0.065), S.rounded_rect(gw - 0.03, gh - 0.03, 0.025),
                                          0.03, m, offset=0.0), PLASTIC)
        for k in range(5):
            v = -gh / 2 + 0.06 + k * (gh - 0.12) / 4
            S.join(out, S.set_material(S.plate(S.rounded_rect(gw - 0.06, 0.03, 0.012), 0.045, m @ Matrix.Translation((0, v, 0)), offset=-0.035), PLASTIC))
        S.join(out, S.set_material(S.plate(S.rounded_rect(gw - 0.02, gh - 0.02, 0.03), 0.01, m, offset=-0.075), MESH))
        # A thin bright strip under the grille, the cab's only brightwork.
        S.join(out, S.set_material(S.plate(S.rounded_rect(gw - 0.1, 0.018, 0.009), 0.01, self.front_frame(gx, gy - gh / 2 - 0.045), offset=0.004), CHROME))
        return out

    def visor(self):
        """A sun visor over the windscreen on three brackets."""
        z = self.front - self.rake
        # Tilted down at its front, its back edge tucked under the roof's rounded front edge.
        m = S.frame_at((0, self.roof - 0.045, z + 0.06), (1, 0, 0), (0, -0.12, 1))
        out = S.set_material(S.plate(S.rounded_rect(2 * self.half - 0.3, 0.2, 0.05), 0.018, m), PAINT)
        for x in (-0.8, 0.0, 0.8):
            S.join(out, S.set_material(S.box(0.035, 0.05, 0.1, (x, self.roof - 0.06, z - 0.01)), PLASTIC))
        return out

    def wipers(self):
        """Two wipers parked along the windscreen's foot, spindles on the scuttle below it."""
        out = bmesh.new()
        base = self.ws_frame(self.ws[0])
        for px in (0.68, -0.18):
            pivot = base @ Matrix.Translation((px, -0.06, 0.01))
            S.join(out, S.set_material(S.revolve([(0.0, 0.0), (0.025, 0.0), (0.025, 0.03), (0.012, 0.045), (0.0, 0.045)], 12, pivot), PLASTIC))
            arm = pivot @ Matrix.Rotation(math.radians(176), 4, "Z") @ Matrix.Rotation(math.radians(-6), 4, "Z")
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0, matrix=arm @ Matrix.Translation((0.27, 0, 0.04)) @ Matrix.Diagonal((0.54, 0.018, 0.012, 1)))
            bmesh.ops.create_cube(bm, size=1.0, matrix=arm @ Matrix.Translation((0.3, 0.05, 0.03)) @ Matrix.Diagonal((0.62, 0.014, 0.024, 1)))
            S.join(out, S.set_material(bm, PLASTIC))
        return out

    def grab_handles(self):
        """A rail up each side behind the door, and one inside each door opening on the front pillar."""
        out = bmesh.new()
        for s in (1, -1):
            x = s * (self.half + 0.04)
            z = self.back + 0.06
            S.join(out, S.set_material(S.tube_path([(s * self.half, 1.75, z), (x, 1.78, z), (x, 2.62, z), (s * self.half, 2.65, z)], 0.014, 8), CHROME))
            xi = s * (self.half - 0.09)
            zf = self.door_front + 0.06
            S.join(out, S.set_material(S.tube_path([(s * (self.half - SKIN), 2.0, zf), (xi, 2.03, zf), (xi, 2.5, zf), (s * (self.half - SKIN), 2.53, zf)], 0.014, 8), PLASTIC))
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

    def tunnel(self, length, z0):
        """The engine tunnel between the seats, a cubby on top, rubber mats in both footwells."""
        out = S.set_material(S.rounded_box(0.84, 0.42, length, (0, self.floor + 0.24, z0 + length / 2), r=0.06, segments=3), INTERIOR)
        S.join(out, S.set_material(S.rounded_box(0.36, 0.05, 0.4, (-0.12, self.floor + 0.47, z0 + 0.35), r=0.02), PLASTIC))
        for x0, x1 in ((0.44, 1.05), (-1.05, -0.44)):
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
