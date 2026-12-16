"""Builds the road network from the layout: every road as a centreline sampled each metre, with heights.

Pure numpy, no bpy. `build()` returns the roads and the resolved junctions; `report()` checks them against
the design (lengths, grades, turning radii, roads passing too close to each other).
"""

import numpy as np

from . import geom, layout

SPACING = 1.0
SMOOTH = 21  # samples: grade changes are rounded over about 20 m, like a road's vertical curves


class Road:
    def __init__(self, spec, xy, z, piece=None):
        self.spec = spec
        self.name = spec["name"]
        self.kind = layout.KINDS[spec["kind"]]
        self.surface = spec["surface"]
        self.zone = spec.get("zone")
        self.xy = xy
        self.z = z
        self.s = geom.arc_lengths(xy)
        self.piece = piece

    @property
    def length(self):
        return float(self.s[-1])

    @property
    def points(self):
        return np.column_stack([self.xy, self.z])

    def tangents(self):
        t = np.gradient(self.xy, axis=0)
        return t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)

    def width_at(self):
        """Width at each sample: hairpins and tight bends are widened so a car's tail stays on the road."""
        r = geom.curvature_radius(self.xy)
        base = self.kind["width"]
        extra = np.where(np.isfinite(r), np.clip(30.0 / np.maximum(r, 1.0), 0.0, 2.5), 0.0)
        # Smooth the widening in and out over 15 m.
        k = np.ones(15) / 15
        extra = np.convolve(np.pad(extra, 7, mode="edge"), k, mode="valid")
        return base + extra


def build(strict=True):
    """Returns (roads, junctions, problems). With strict, any problem raises instead."""
    nodes = {name: list(v) for name, v in layout.NODES.items()}
    roads = []
    problems = []
    for spec in layout.ROADS:
        a, b = nodes[spec["from"]], nodes[spec["to"]]
        if a[0] is None or a[2] is None:
            raise ValueError(f"{spec['name']}: start junction {spec['from']} is not placed yet")
        piece = None
        if "generate" in spec:
            g = spec["generate"]["switchbacks"]
            xy, piece = geom.switchbacks(a[:2], g["along"], g["across"], g["legs"], g["leg_length"], g["radius"], SPACING)
            b[0], b[1] = float(xy[-1, 0]), float(xy[-1, 1])
        else:
            xy = geom.catmull_rom([a[:2], *spec["via"], b[:2]], SPACING)
        s = geom.arc_lengths(xy)

        kind = spec["profile"][0]
        if kind == "grades":
            z = geom.profile_from_grades(s, a[2], spec["profile"][1], b[2])
        elif kind == "switchbacks":
            g = spec["profile"][1]
            slope = np.where(piece % 2 == 0, g["leg"], g["hairpin"])
            z = a[2] + np.concatenate([[0.0], np.cumsum(slope[1:] * np.diff(s))])
        elif kind == "fit":
            if b[2] is None:
                raise ValueError(f"{spec['name']}: a fitted road needs both ends' heights")
            z = geom.profile_fit(s, a[2], b[2])
        elif kind == "flat":
            z = np.full_like(s, a[2])
        else:
            raise ValueError(f"{spec['name']}: unknown profile {kind}")

        z = geom.smooth_profile(z, SMOOTH)
        if b[2] is None:
            b[2] = float(z[-1])
        elif abs(z[-1] - b[2]) > 0.05:
            problems.append(f"{spec['name']} arrives at {z[-1]:.2f} m but {spec['to']} is at {b[2]:.2f} m")
        roads.append(Road(spec, xy, z, piece))
    if strict and problems:
        raise ValueError("; ".join(problems))
    return roads, {k: tuple(v) for k, v in nodes.items()}, problems


def _min_distance(a, b, skip_a=(), skip_b=()):
    """Closest approach between two roads (subsampled), ignoring points within 30 m of shared junctions."""
    pa, pb = a.points[::4], b.points[::4]
    keep_a = np.ones(len(pa), bool)
    keep_b = np.ones(len(pb), bool)
    for j in skip_a:
        keep_a &= np.linalg.norm(pa[:, :2] - j, axis=1) > 30
    for j in skip_b:
        keep_b &= np.linalg.norm(pb[:, :2] - j, axis=1) > 30
    pa, pb = pa[keep_a], pb[keep_b]
    if not len(pa) or not len(pb):
        return np.inf, 0.0, None
    d = np.linalg.norm(pa[:, None, :2] - pb[None, :, :2], axis=2)
    i, j = np.unravel_index(np.argmin(d), d.shape)
    return float(d[i, j]), float(pa[i, 2] - pb[j, 2]), pa[i, :2]


def report(roads, nodes, problems=()):
    lines = [f"PROBLEM: {p}" for p in problems]
    total = 0.0
    for r in roads:
        g = geom.grades(r.z, r.s) * 100
        rad = geom.curvature_radius(r.xy)
        total += r.length
        lines.append(
            f"{r.name:18s} {r.length:7.0f} m  z {r.z[0]:6.1f} -> {r.z[-1]:6.1f}  "
            f"grade {g.min():6.1f} .. {g.max():5.1f} %  tightest {np.min(rad):6.1f} m"
        )
    lines.append(f"{'total':18s} {total:7.0f} m")
    lines.append("closest approaches between roads (< 45 m, away from shared junctions):")
    for i, a in enumerate(roads):
        for b in roads[i + 1:]:
            shared = {a.spec["from"], a.spec["to"]} & {b.spec["from"], b.spec["to"]}
            joints = [np.array(nodes[n][:2]) for n in shared]
            d, dz, where = _min_distance(a, b, joints, joints)
            if d < 45:
                lines.append(f"  {a.name} / {b.name}: {d:5.1f} m apart, {dz:+6.1f} m height, near {np.round(where)}")
    lines.append("junction heights: " + ", ".join(f"{k} {v[2]:.1f}" for k, v in nodes.items()))
    return "\n".join(lines)
