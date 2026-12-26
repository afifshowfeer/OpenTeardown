"""The inside of the Titan's cab (task 13 phase 11): a dash that wraps round the driver, its instrument panel, switches, stalks,
air-sprung seats, steering wheel, and what hangs from the roof and the back wall. Geometry only, in the truck's frame, as
cabshell.py; build.py's cab() makes the named nodes. An original design.

Panels have a frame of their own: local X to the driver's left, Y up the panel, Z into it (away from the driver), so a needle
turned about its Z goes clockwise as the driver sees it. Numbers, symbols and the small screen are drawn by the app
(src/scene/truckCluster.ts) at the sizes the nodes' extras give.
"""

import math

import bmesh
from mathutils import Matrix, Vector

import shapes as S
from cabshell import CHROME, FABRIC, INTERIOR, MESH, PLASTIC, SEAL, SKIN
from shapes import T

LIGHT = 9  # a material after cabshell's own: the lighter trim of the dash's lower half and the seats' middles

# The dash from the driver's door to the passenger's: (x, Z of its face, the height of its brow). It is flat across the
# instruments, comes back beside the driver at an angle of about 30 degrees, and lies further off before the passenger.
PLAN = [(1.17, 3.84, 2.42), (1.06, 3.9, 2.5), (0.97, 3.965, 2.55), (0.92, 3.98, 2.56), (0.28, 3.98, 2.56), (0.245, 3.962, 2.555), (0.22, 3.94, 2.55),
        (-0.125, 3.735, 2.44), (-0.185, 3.725, 2.42), (-0.24, 3.78, 2.4), (-0.31, 3.92, 2.375), (-1.0, 3.95, 2.375), (-1.17, 3.88, 2.375)]
LOW = 1.92
FACE = 0.24  # the sloping part under the brow, that carries the instruments and switches
SLOPE = 0.42  # how far forward it leans, per metre up
FRONT_Z, FRONT_Y = 4.4, 2.3  # under the windscreen

# Instruments on the panel, its own X (left) and Y (up) and radius, m.
DIALS = {"Speed": (0.158, -0.018, 0.082), "Rpm": (-0.158, -0.018, 0.082), "AirFront": (0.282, 0.022, 0.034), "AirRear": (0.282, -0.06, 0.034),
         "Fuel": (-0.282, 0.022, 0.034), "Temp": (-0.282, -0.06, 0.034)}
PANEL = (0.66, 0.218)
SCREEN = (0.112, 0.112, 0.0, -0.026)  # width, height, X, Y
TELLS = (0.6, 0.034, 0.0, 0.086)
SWEEP = 260

# The rocker switches beside the driver, two rows, from the instruments outward: the lamp's name in src/sim/lamps.ts.
ROCKERS = [["driving", "roof", "fog", "rearFog", "work"], ["hazard", "beacon", "cab", "frontDrive"]]


def node_of(frame):
    """The Blender matrix of a node whose axes in the glTF (Y up) are a panel frame's: X left, Y up the panel, Z into it."""
    return frame @ Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def panel_frame(origin, left, up):
    """A panel's frame: X `left`, Y `up`, Z into the panel."""
    return S.frame_at(origin, left, up)


class Inside:
    def __init__(self, C, driver_x):
        self.C, self.x = C, driver_x

    # The dash ----------------------------------------------------------------------------------------------------------------

    def at(self, x):
        """(Z, brow height, plan slope dZ/dX) of the dash's face at x."""
        for (x0, z0, y0), (x1, z1, y1) in zip(PLAN, PLAN[1:]):
            if x >= x1:
                t = (x0 - x) / (x0 - x1)
                return z0 + (z1 - z0) * t, y0 + (y1 - y0) * t, (z0 - z1) / (x0 - x1)
        return PLAN[-1][1], PLAN[-1][2], 0.0

    def face(self, x, down, out=0.0):
        """The frame lying on the sloping face at x, its middle `down` below the brow, `out` toward the driver."""
        z, top, slope = self.at(x)
        origin = Vector((x, top - 0.02 - down, z + SLOPE * (FACE - down)))
        left, up = Vector((1, 0, slope)).normalized(), Vector((0, 1, SLOPE)).normalized()
        into = left.cross(up).normalized()
        return panel_frame(tuple(origin - into * out), tuple(left), tuple(up))

    def lower(self, x, y, out=0.0):
        """The frame on the upright face under it."""
        z, _, slope = self.at(x)
        left = Vector((1, 0, slope)).normalized()
        into = left.cross(Vector((0, 1, 0)))
        return panel_frame(tuple(Vector((x, y, z)) - into * out), tuple(left), (0, 1, 0))

    def cluster(self, out=0.0):
        return self.face(self.x, 0.02 + PANEL[1] / 2 - 0.018, out + 0.012)

    def dash(self):
        bm = bmesh.new()
        rings = []
        for x, z, top in PLAN:
            y0 = top - 0.02 - FACE
            prof = [(z + 0.14, LOW), (z + 0.05, LOW + 0.015), (z + 0.012, LOW + 0.07), (z, y0 - 0.05), (z - 0.012, y0 - 0.02), (z - 0.004, y0),
                    (z + SLOPE * FACE, top - 0.02), (z + SLOPE * FACE + 0.02, top - 0.004), (z + SLOPE * FACE + 0.05, top), (z + 0.26, top - 0.03),
                    (FRONT_Z, min(FRONT_Y, top - 0.08)), (FRONT_Z, LOW)]
            rings.append([bm.verts.new(T(x, y, zz)) for zz, y in prof])
        n = len(rings[0])
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        dash = S.boolean(bm, self.C.envelope(SKIN + 0.006), "INTERSECT")
        for f in dash.faces:  # dark above, so nothing shines in the windscreen; lighter below
            c = f.calc_center_median()
            f.material_index = PLASTIC if c.z > self.at(c.x)[1] - 0.042 - FACE else INTERIOR
        # The instrument panel, sunk a little, in its frame; the brow over it.
        w, h = PANEL
        m = self.cluster()
        S.join(dash, S.set_material(S.plate(S.rounded_rect(w, h, 0.03), 0.006, m), SEAL))
        S.join(dash, S.set_material(S.frame_ring(S.rounded_rect(w + 0.05, h + 0.04, 0.04), S.rounded_rect(w, h, 0.03), 0.034, m, offset=-0.002), PLASTIC))
        z, top, _ = self.at(self.x)
        hood = S.tube_path([(self.x + 0.37, top - 0.05, z + 0.03), (self.x + 0.35, top + 0.0, z + 0.015), (self.x - 0.35, top + 0.0, z + 0.015), (self.x - 0.37, top - 0.05, z + 0.03)], 0.016, 8)
        S.rounded_box(0.72, 0.022, 0.13, (self.x, top + 0.002, z + 0.075), r=0.01, bm=hood)
        S.join(dash, S.set_material(hood, PLASTIC))
        # Vents: slats in a frame.
        for f in (self.lower(1.03, 2.12), self.lower(0.05, 2.08), self.lower(-0.5, 2.27), self.lower(-1.0, 2.27)):
            S.join(dash, S.set_material(S.plate(S.rounded_rect(0.15, 0.075, 0.02), 0.012, f), PLASTIC))
            S.join(dash, S.set_material(S.plate(S.rounded_rect(0.132, 0.057, 0.012), 0.016, f), MESH))
            for k in (-1, 0, 1):
                slat = f @ Matrix.Translation((0, k * 0.017, -0.009)) @ Matrix.Rotation(math.radians(35), 4, "X")
                S.join(dash, S.set_material(S.plate([(-0.065, -0.006), (0.065, -0.006), (0.065, 0.006), (-0.065, 0.006)], 0.002, slat), PLASTIC))
        # The switch panel's plate beside the driver; the passenger's glovebox and grab bar; an open tray over it.
        S.join(dash, S.set_material(S.plate(S.rounded_rect(0.335, 0.155, 0.018), 0.008, self.switch_panel()), SEAL))
        S.join(dash, S.set_material(S.frame_ring(S.rounded_rect(0.349, 0.169, 0.024), S.rounded_rect(0.335, 0.155, 0.018), 0.014, self.switch_panel(), offset=-0.002), PLASTIC))
        glove = self.lower(-0.74, 2.08, 0.004)
        S.join(dash, S.set_material(S.plate(S.rounded_rect(0.5, 0.2, 0.03), 0.012, glove), PLASTIC))
        S.join(dash, S.set_material(S.plate(S.rounded_rect(0.09, 0.022, 0.01), 0.012, glove @ Matrix.Translation((0, 0.075, -0.008))), CHROME))
        zp = self.at(-0.74)[0]
        S.join(dash, S.set_material(S.tube_path([(-0.5, 2.34, zp + 0.08), (-0.5, 2.35, zp - 0.025), (-0.98, 2.35, zp - 0.025), (-0.98, 2.34, zp + 0.08)], 0.011, 8), SEAL))
        # Under the dash: a closing panel from its foot to the floor's front, so the footwell is a box.
        S.join(dash, S.set_material(S.box(2.2, 0.02, 0.3, (0, LOW + 0.012, 4.2)), SEAL))
        return dash

    def switch_panel(self):
        return self.face(0.047, 0.12, 0.006)

    def rockers(self):
        """The rocker switches' names, frames and outlines (width, height): (name, frame, w, h)."""
        out = []
        m = self.switch_panel()
        for r, row in enumerate(ROCKERS):
            for k, name in enumerate(row):
                out.append((name, m @ Matrix.Translation((0.128 - k * 0.064, 0.036 - r * 0.072, -0.007)), 0.05, 0.056))
        return out

    @staticmethod
    def rocker(m, w, h):
        """A rocker: two faces meeting at a shallow angle, its frame round it."""
        bm = bmesh.new()
        prof = [(-h / 2, 0.0), (-h / 2, -0.008), (0.0, -0.0055), (h / 2, -0.008), (h / 2, 0.0)]
        a = [bm.verts.new(m @ Vector((-w / 2 + 0.003, y, z))) for y, z in prof]
        b = [bm.verts.new(m @ Vector((w / 2 - 0.003, y, z))) for y, z in prof]
        n = len(prof)
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        bm.faces.new(a)
        bm.faces.new(list(reversed(b)))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return S.set_material(bm, PLASTIC)

    @staticmethod
    def knob(m, r, depth, mark=True):
        """A rotary switch: a skirt, a grip with flutes, a white line at its top. Materials: 0 plastic, 1 white."""
        out = S.revolve([(0.0, 0.0), (r, 0.0), (r * 0.97, -0.006), (r * 0.8, -0.009), (r * 0.74, -depth), (0.0, -depth - 0.002)], 24, m)
        S.set_material(out, 0)
        for k in range(8):
            S.join(out, S.set_material(S.revolve([(0.0, -0.009), (0.003, -0.009), (0.003, -depth), (0.0, -depth)], 6, m @ Matrix.Translation((r * 0.74 * math.cos(math.pi * k / 4), r * 0.74 * math.sin(math.pi * k / 4), 0))), 0))
        if mark:
            S.join(out, S.set_material(S.plate([(-0.0018, r * 0.25), (0.0018, r * 0.25), (0.0018, r * 0.72), (-0.0018, r * 0.72)], 0.002, m, offset=-depth - 0.002), 1))
        return out

    # Seats -------------------------------------------------------------------------------------------------------------------

    @staticmethod
    def cushion(rows, flip=False):
        """Upholstery lofted through rows of (centre (x, y, z), half width, half thickness, how far its sides swell, up): each a
        ring whose upper side is dished between two bolsters. The middle takes the lighter cloth."""
        bm = bmesh.new()
        rings = []
        us = [-1.0, -0.96, -0.82, -0.62, -0.5, 0.0, 0.5, 0.62, 0.82, 0.96, 1.0]
        # Two more rows between each two given, on a curve through them (Catmull-Rom), so the cushion's outline is round.
        flat = [(*c, w, t, sw, *up) for c, w, t, sw, up in rows]
        fine = []
        for k in range(len(flat) - 1):
            p0, p1, p2, p3 = flat[max(0, k - 1)], flat[k], flat[k + 1], flat[min(len(flat) - 1, k + 2)]
            for j in range(3):
                u = j / 3
                fine.append([0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3) for a, b, c, d in zip(p0, p1, p2, p3)])
        fine.append(flat[-1])
        rows = [((r[0], r[1], r[2]), r[3], max(r[4], 0.006), max(0.0, r[5]), tuple(r[6:9])) for r in fine]
        for (cx, cy, cz), w, t, swell, up in rows:
            u_ = Vector(up).normalized()
            top, low = [], []
            for u in us:
                a = abs(u)
                h = t * (1 - max(0.0, a - 0.82) / 0.18 * 0.75) + (swell if 0.62 < a < 0.97 else 0.0)
                p = Vector((cx + u * w, cy, cz))
                top.append(p + u_ * h)
                low.append(p - u_ * t * (1 - max(0.0, a - 0.82) / 0.18 * 0.6))
            rings.append([bm.verts.new(T(*p)) for p in top + low[::-1]])
        n, m = len(rings[0]), len(us)
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                f = bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
                f.material_index = LIGHT if 4 <= k <= 5 else FABRIC
        for ring in (rings[0], rings[-1]):
            for k in range(m - 1):
                f = bm.faces.new((ring[k], ring[k + 1], ring[n - 2 - k], ring[n - 1 - k]))
                f.material_index = FABRIC
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return bm

    def seat_base(self, x, z, floor):
        """What stands on the floor: the slide rails, the air spring's bellows, the damper."""
        out = bmesh.new()
        for s in (1, -1):
            S.join(out, S.set_material(S.box(0.035, 0.025, 0.46, (x + s * 0.15, floor + SKIN + 0.02, z)), CHROME))
        S.join(out, S.set_material(S.rounded_box(0.38, 0.05, 0.4, (x, floor + 0.085, z), r=0.012, segments=1), PLASTIC))
        return out

    def seat_bellows(self, x, z, floor):
        rings = []
        for k in range(5):
            y = floor + 0.11 + k * 0.056
            rings += [(0.135, y), (0.158, y + 0.028)]
        return S.set_material(S.revolve([(0.0, floor + 0.11)] + rings + [(0.135, floor + 0.39), (0.0, floor + 0.39)], 16, S.axis_matrix((x, 0, z), (0, 1, 0))), SEAL)

    def seat_top(self, x, z, floor):
        """What rides on the air spring: pan, cushion, backrest with its headrest, armrests, the belt and its buckle."""
        y = floor + 0.44
        out = S.set_material(S.rounded_box(0.42, 0.055, 0.44, (x, y - 0.03, z), r=0.015, segments=1), PLASTIC)
        up = (0, 1, 0.0)
        S.join(out, self.cushion([((x, y + 0.045, z - 0.24), 0.225, 0.03, 0.01, up), ((x, y + 0.06, z - 0.2), 0.25, 0.055, 0.025, up), ((x, y + 0.055, z), 0.255, 0.055, 0.035, up),
                                  ((x, y + 0.06, z + 0.18), 0.255, 0.06, 0.028, up), ((x, y + 0.045, z + 0.255), 0.25, 0.05, 0.01, up), ((x, y + 0.03, z + 0.275), 0.235, 0.02, 0.0, up)]))
        lean = math.radians(12)
        fwd = (0, math.sin(lean), math.cos(lean))

        def bk(h, off=0.0):  # a point up the backrest
            return (x, y + 0.1 + h * math.cos(lean) + off * math.sin(lean), z - 0.2 - h * math.sin(lean) + off * math.cos(lean))

        S.join(out, self.cushion([(bk(-0.03), 0.2, 0.03, 0.0, fwd), (bk(0.0), 0.235, 0.05, 0.02, fwd), (bk(0.14, 0.008), 0.255, 0.055, 0.045, fwd), (bk(0.36), 0.265, 0.05, 0.05, fwd),
                                  (bk(0.5), 0.255, 0.045, 0.035, fwd), (bk(0.58), 0.225, 0.04, 0.012, fwd), (bk(0.61), 0.15, 0.036, 0.0, fwd), (bk(0.655, 0.005), 0.14, 0.04, 0.0, fwd),
                                  (bk(0.75, 0.01), 0.145, 0.045, 0.0, fwd), (bk(0.82), 0.12, 0.035, 0.0, fwd), (bk(0.835), 0.09, 0.012, 0.0, fwd)]))
        for s in (1, -1):  # armrests on their pivots
            a, b = Vector(bk(0.17)), Vector((x, y + 0.27, z + 0.17))
            mid = (a + b) / 2
            S.join(out, S.set_material(S.rounded_box(0.05, 0.05, (b - a).length, (x + s * 0.3, mid.y, mid.z + 0.03), r=0.02), PLASTIC))
        # The belt: from the shoulder across to the buckle, lying on the backrest unused.
        s = math.copysign(1, x)
        strap = S.tube_path([tuple(Vector(bk(0.56, 0.05)) + Vector((s * 0.2, 0, 0))), tuple(Vector(bk(0.3, 0.115)) + Vector((s * 0.25, 0, 0))), tuple(Vector(bk(0.02, 0.1)) + Vector((s * 0.285, 0, 0))),
                             (x + s * 0.285, y - 0.02, z - 0.16)], 0.009, 6)
        S.join(out, S.set_material(strap, SEAL))
        S.join(out, S.set_material(S.rounded_box(0.035, 0.09, 0.02, (x - s * 0.285, y + 0.09, z - 0.13), r=0.007, segments=1), PLASTIC))
        S.join(out, S.set_material(S.box(0.022, 0.012, 0.022, (x - s * 0.285, y + 0.132, z - 0.13)), CHROME))
        # Its levers at the front corner: height, slide, the damper's.
        for k in range(3):
            S.join(out, S.set_material(S.rounded_box(0.016, 0.022, 0.05, (x + s * 0.22, y - 0.03, z + 0.05 + k * 0.065), r=0.006, segments=1), SEAL))
        return out

    # Steering wheel --------------------------------------------------------------------------------------------------------------

    @staticmethod
    def wheel(m):
        """The wheel in its own frame (local Z up the column to the driver): a grippy rim, two broad spokes with button pods and two
        slim ones below, a padded boss with the badge's ring. Materials: 0 trim, 1 plastic, 2 chrome."""
        out = S.set_material(S.torus(0.235, 0.0185, m, 48, 10), 0)

        def spoke(a_deg, w0, w1, mat, drop=0.03):
            a = math.radians(a_deg)
            bm = bmesh.new()
            r0, r1 = 0.06, 0.226
            rings = []
            for k in range(5):
                t = k / 4
                r = r0 + (r1 - r0) * t
                w = w0 + (w1 - w0) * t
                z = -drop * (1 - t) ** 1.5
                q = m @ Matrix.Rotation(a, 4, "Z")
                rings.append([bm.verts.new(q @ Vector((r, s * w / 2, z + h))) for s, h in ((-1, -0.007), (1, -0.007), (1, 0.004), (0.7, 0.008), (-0.7, 0.008), (-1, 0.004))])
            for p, q_ in zip(rings, rings[1:]):
                for k in range(6):
                    bm.faces.new((p[k], p[(k + 1) % 6], q_[(k + 1) % 6], q_[k]))
            bm.faces.new(rings[0])
            bm.faces.new(list(reversed(rings[-1])))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            return S.set_material(bm, mat)

        for a in (8, 172):
            S.join(out, spoke(a, 0.085, 0.05, 1))
        for a in (242, 298):
            S.join(out, spoke(a, 0.034, 0.028, 1))
        S.join(out, S.set_material(S.revolve([(0.0, -0.045), (0.07, -0.045), (0.088, -0.02), (0.085, 0.004), (0.07, 0.014), (0.0, 0.019)], 28, m), 1))
        S.join(out, S.set_material(S.torus(0.03, 0.0022, m @ Matrix.Translation((0, 0, 0.0175)), 24, 6), 2))
        for s in (1, -1):  # button pods on the broad spokes
            q = m @ Matrix.Rotation(math.radians(8 if s > 0 else 172), 4, "Z") @ Matrix.Translation((0.132, 0, 0.002))
            for k in (-1, 0, 1):
                S.join(out, S.set_material(S.plate(S.rounded_rect(0.028, 0.017, 0.004, 2), 0.008, q @ Matrix.Translation((0, k * 0.021, 0.003))), 0))
        return out

    @staticmethod
    def stalk(at, side, length=0.17):
        """A column stalk reaching out to `side` (1 the driver's left), its end a turning ring. Local X is outward."""
        out = S.set_material(S.cylinder(at, (at[0] + side * length * 0.7, at[1] + 0.012, at[2] - 0.012), 0.0075, 8, r1=0.009), 0)
        e = (at[0] + side * length * 0.7, at[1] + 0.012, at[2] - 0.012)
        S.join(out, S.set_material(S.cylinder(e, (at[0] + side * length, at[1] + 0.017, at[2] - 0.017), 0.0125, 12), 0))
        r = at[0] + side * length * 0.78
        S.join(out, S.set_material(S.cylinder((r, at[1] + 0.0135, at[2] - 0.0135), (r + side * 0.006, at[1] + 0.0142, at[2] - 0.0142), 0.0133, 12), 1))
        return out

    # Roof and back wall ----------------------------------------------------------------------------------------------------------

    def overhead(self):
        """Over the windscreen: a shelf with the tachograph and the radio, the two sun visors folded up; on the back wall the bunk,
        folded up on its straps, and coat hooks; the grab rail over the passenger's door."""
        C, out = self.C, bmesh.new()
        z0 = 3.98
        prof = [(z0 - 0.2, 3.27), (z0 - 0.2, 3.17), (z0 - 0.17, 3.145), (z0 + 0.12, 3.145), (z0 + 0.12, 3.27)]
        S.join(out, S.set_material(S.boolean(S.prism(prof, -1.02, 1.02), C.envelope(SKIN + 0.004), "INTERSECT"), INTERIOR))
        front = lambda x, y, out_=0.0: panel_frame((x, y, z0 - 0.2 - out_), (1, 0, 0), (0, 1, 0))
        for x, w in ((0.13, 0.2), (-0.13, 0.2)):  # tachograph, radio
            S.join(out, S.set_material(S.plate(S.rounded_rect(w + 0.012, 0.066, 0.008), 0.01, front(x, 3.212)), PLASTIC))
            S.join(out, S.set_material(S.plate(S.rounded_rect(w * 0.6, 0.03, 0.004), 0.014, front(x + 0.02, 3.222)), SEAL))
            for k in range(4):
                S.join(out, S.set_material(S.plate(S.rounded_rect(0.018, 0.01, 0.003, 2), 0.016, front(x - 0.06 + k * 0.04, 3.192)), SEAL))
            S.join(out, S.set_material(S.revolve([(0.0, -0.022), (0.009, -0.022), (0.01, 0.0), (0.0, 0.0)], 12, front(x - w / 2 + 0.018, 3.215)), PLASTIC))
        for x in (0.62, -0.62):  # open pockets
            S.join(out, S.set_material(S.plate(S.rounded_rect(0.56, 0.062, 0.015), 0.008, front(x, 3.215)), MESH))
        for x in (0.55, -0.55):  # sun visors, folded up under the shelf
            S.join(out, S.set_material(S.rounded_box(0.72, 0.016, 0.17, (x, 3.133, z0 - 0.075), r=0.006, segments=1), SEAL))
            S.join(out, S.set_material(S.cylinder((x - 0.36, 3.133, z0 + 0.012), (x + 0.36, 3.133, z0 + 0.012), 0.006, 8), CHROME))
        # The bunk against the back wall, under the window.
        zb = C.back + SKIN
        S.join(out, S.set_material(S.rounded_box(2.0, 0.42, 0.075, (0, 2.27, zb + 0.045), r=0.03), FABRIC))
        S.join(out, S.set_material(S.rounded_box(2.04, 0.03, 0.09, (0, 2.045, zb + 0.045), r=0.01, segments=1), PLASTIC))
        for x in (-0.6, 0.6):
            S.join(out, S.set_material(S.rounded_box(0.045, 0.44, 0.083, (x, 2.27, zb + 0.045), r=0.008, segments=1), SEAL))
            S.join(out, S.set_material(S.rounded_box(0.06, 0.035, 0.012, (x, 2.33, zb + 0.09), r=0.004, segments=1), CHROME))
        for x in (-0.95, 0.95):
            S.join(out, S.set_material(S.tube_path([(x, 2.95, zb), (x, 2.93, zb + 0.05), (x, 2.96, zb + 0.055)], 0.006, 6), CHROME))
        s = -1
        S.join(out, S.set_material(S.tube_path([(s * (C.side_x(3.17, 3.2) - SKIN), 3.17, 3.2), (s * (C.side_x(3.17, 3.2) - SKIN - 0.055), 3.15, 3.17),
                                                (s * (C.side_x(3.17, 2.9) - SKIN - 0.055), 3.15, 2.87), (s * (C.side_x(3.17, 2.9) - SKIN), 3.17, 2.84)], 0.011, 8), SEAL))
        return out

    def footwells(self):
        """Rubber mats, the driver's dead pedal, and the toe boards that close the footwells ahead of the pedals."""
        C, out = self.C, bmesh.new()
        y = C.floor + SKIN
        for x0, x1 in ((0.45, 1.1), (-1.1, -0.45)):
            S.join(out, S.set_material(S.rounded_box(x1 - x0, 0.014, 0.42, ((x0 + x1) / 2, y + 0.007, 3.84), r=0.005, segments=1), SEAL))
            for k in range(6):
                S.join(out, S.set_material(S.box(x1 - x0 - 0.08, 0.006, 0.012, ((x0 + x1) / 2, y + 0.016, 3.68 + k * 0.055)), SEAL))
        toe = S.prism([(4.06, y), (4.24, y + 0.2), (4.24, LOW + 0.03), (4.27, LOW + 0.03), (4.27, y), ], -1.2, 1.2)
        S.join(out, S.set_material(S.boolean(toe, C.envelope(SKIN + 0.003), "INTERSECT"), SEAL))
        dead = S.frame_at((self.x + 0.33, y + 0.1, 4.06), (1, 0, 0), (0, 0.75, 0.66))
        S.join(out, S.set_material(S.plate(S.rounded_rect(0.1, 0.22, 0.015), 0.02, dead), PLASTIC))
        return out
