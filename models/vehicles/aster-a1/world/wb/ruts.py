"""Wheel ruts (rock garden, forest trail): one shape for the mesh and for the tyre (src/world/terrainRoads.ts `rutShape`).

A rut is a soft groove that wanders a little from side to side, deeper here and shallower there, with the soil it has
pushed out lying as a low bank along both sides, and it runs out slowly at its ends:

    c(s) = offset + sway * (sin(2 pi s / 19 + phase) + 0.4 sin(2 pi s / 7.3 + 2.1 phase))        its middle
    f(s) = smoothstep((s - s0) / fade) * smoothstep((s1 - s) / fade) * (0.85 + 0.15 sin(2 pi s / 5.3 + 3 phase))
    e    = |o - c(s)| / (width / 2)
    dz   = f * (-depth * bump(e) + lip * bump((e - 1.3) / 0.55)),   bump(t) = (1 + cos(pi t)) / 2 for |t| < 1, else 0

s metres along the road, o metres to the left of its middle. Pure numpy.
"""

import math

import numpy as np

REACH = 1.85  # half widths from its middle to the outer foot of its banks


def rut(s0, s1, offset, width, depth, fade, lip, sway, phase):
    return {"s0": s0, "s1": s1, "offset": offset, "width": width, "depth": depth, "fade": fade, "lip": lip,
            "sway": sway, "phase": phase}


def _step(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _bump(t):
    return np.where(np.abs(t) < 1, 0.5 + 0.5 * np.cos(np.pi * np.clip(t, -1, 1)), 0.0)


def middle(r, s):
    s = np.asarray(s, float)
    return r["offset"] + r["sway"] * (np.sin(2 * math.pi * s / 19.0 + r["phase"])
                                      + 0.4 * np.sin(2 * math.pi * s / 7.3 + 2.1 * r["phase"]))


def strength(r, s):
    s = np.asarray(s, float)
    return (_step((s - r["s0"]) / r["fade"]) * _step((r["s1"] - s) / r["fade"])
            * (0.85 + 0.15 * np.sin(2 * math.pi * s / 5.3 + 3 * r["phase"])))


def dz(r, s, o):
    """The change of height at (s, o)."""
    e = np.abs(np.asarray(o, float) - middle(r, s)) / (r["width"] / 2)
    return strength(r, s) * (r["lip"] * _bump((e - 1.3) / 0.55) - r["depth"] * _bump(e))


def total(rs, s, o):
    s, o = np.broadcast_arrays(np.asarray(s, float), np.asarray(o, float))
    out = np.zeros(s.shape)
    for r in rs:
        out += dz(r, s, o)
    return out


def worn(rs, s, o):
    """0..1: how deep in a rut (s, o) is, of its full depth."""
    s, o = np.broadcast_arrays(np.asarray(s, float), np.asarray(o, float))
    out = np.zeros(s.shape)
    for r in rs:
        out = np.maximum(out, strength(r, s) * _bump(np.abs(o - middle(r, s)) / (r["width"] / 2)))
    return out


def columns(rs, step=0.08):
    """Offsets across a road at which its mesh needs points to show these ruts within a few millimetres."""
    if not rs:
        return np.zeros(0)
    out = []
    for r in rs:
        reach = REACH * r["width"] / 2 + 1.4 * r["sway"]
        out.append(r["offset"] + np.linspace(-reach, reach, int(math.ceil(2 * reach / step)) + 1))
    return np.unique(np.round(np.concatenate(out), 3))


def feature(r, road, zone, points):
    """What features.json says of it. `points`: N x 3 along its middle, every metre."""
    return {"kind": "rut", "zone": zone, "road": road, "s": [r["s0"], r["s1"]], "offset": round(r["offset"], 4),
            "width": r["width"], "depth": r["depth"], "fade": r["fade"], "lip": r["lip"], "sway": r["sway"],
            "phase": round(r["phase"], 4), "points": np.round(points, 3).tolist(),
            "formula": "world/wb/ruts.py: a cosine groove with a low bank along each side, about a wandering middle"}
