"""Rough ground (world revamp, phase 6): the unevenness of the two loose roads, one shape for the mesh and for the tyre
(src/world/roughness.ts).

ISO 8608 sorts roads by how their unevenness is spread over wavelengths: G(n) = G0 * (n / 0.1)^-2 m3 at n waves a metre.
Good gravel is about class C, dirt about class D: over waves of 0.5 to 10 m that is 5 mm and 10 mm rms. Here it is a sum
of fixed waves, each running a little across the road so that the two sides differ:

    dz(s, o) = k(s, o) * sum amp * sin(2 pi (along * s + across * o) + phase)

s metres along the road, o metres to the left of its middle. `waves` (over 1 m) are drawn and felt; `short` (0.5 to 1 m)
are felt only, and never more than SHORT_MOST. k fades both out at the ends of each stretch, across the shoulder, and
round each `spot` (a rock), so junctions, gates and the zones' own features stay exactly as designed. Pure numpy.
"""

import math

import numpy as np

G0 = {"C": 256e-6, "D": 1024e-6}  # m3 at 0.1 waves a metre, the middle of the class
LONGEST, LEAST_DRAWN, SHORTEST = 10.0, 1.0, 0.5  # m
SHORT_MOST = 0.003  # m: felt, not drawn
GRIT_TILE = 16.0  # m: the shoulders' felt-only roughness repeats after so far (both ways)


def _waves(rng, g, longest, shortest, count):
    """`count` waves carrying the class's unevenness between two wavelengths: [along, across, amp, phase]."""
    edges = np.geomspace(1 / longest, 1 / shortest, count + 1)
    out = []
    for a, b in zip(edges[:-1], edges[1:]):
        n = math.exp(rng.uniform(math.log(a), math.log(b)))
        out.append([n, n * rng.uniform(-1, 1), math.sqrt(2 * g * 0.01 * (1 / a - 1 / b)), rng.uniform(0, 2 * math.pi)])
    return out


def total(waves, s, o):
    s, o = np.broadcast_arrays(np.asarray(s, float), np.asarray(o, float))
    out = np.zeros(s.shape)
    for along, across, amp, phase in waves:
        out += amp * np.sin(2 * math.pi * (along * s + across * o) + phase)
    return out


def _capped(waves, length, half):
    """The same waves, made lower until none of their sums over a road is more than SHORT_MOST."""
    s, o = np.meshgrid(np.arange(0, length, 0.1), np.arange(-half, half, 0.1), indexing="ij")
    k = min(1.0, SHORT_MOST / np.abs(total(waves, s, o)).max())
    return [[a, c, amp * k, p] for a, c, amp, p in waves]


def make(grade, seed, length, half, stretches, fade, spots=(), spot_fade=0.6):
    """`stretches`: [s from, s to], nothing outside them; `spots`: [s, o, radius], nothing inside them."""
    rng = np.random.default_rng(seed)
    long = _waves(rng, G0[grade], LONGEST, LEAST_DRAWN, 32)
    short = _capped(_waves(rng, G0[grade], LEAST_DRAWN, SHORTEST, 12), length, half)
    tidy = lambda w: [[round(a, 5), round(c, 5), round(amp, 7), round(p, 4)] for a, c, amp, p in w]
    return {"class": grade, "waves": tidy(long), "short": tidy(short), "stretches": [[float(a), float(b)] for a, b in stretches],
            "fade": fade, "spots": [[round(float(v), 3) for v in q] for q in spots], "spot_fade": spot_fade}


def _step(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def strength(r, s, o, half, shoulder):
    s, o = np.broadcast_arrays(np.asarray(s, float), np.asarray(o, float))
    k = np.zeros(s.shape)
    for a, b in r["stretches"]:
        k = np.maximum(k, _step((s - a) / r["fade"]) * _step((b - s) / r["fade"]))
    for sc, oc, reach in r["spots"]:
        k = k * _step((np.hypot(s - sc, o - oc) - reach) / r["spot_fade"])
    return k * np.clip((half + shoulder - np.abs(o)) / shoulder, 0.0, 1.0)


def drawn(r, s, o, half, shoulder):
    """What the mesh shows: the long waves."""
    return strength(r, s, o, half, shoulder) * total(r["waves"], s, o)


def felt(r, s, o, half, shoulder):
    return strength(r, s, o, half, shoulder) * (total(r["waves"], s, o) + total(r["short"], s, o))


def feature(r, road, zone):
    """What features.json says of it."""
    return {"kind": "roughness", "zone": zone, "road": road, **r,
            "formula": "world/wb/roughness.py: ISO 8608; `waves` drawn and felt, `short` felt only"}


def grit():
    """The gravel and dirt shoulders of every road: felt only, waves of 0.5 to 1 m. [waves along a tile, waves across it, amp, phase]."""
    rng = np.random.default_rng(8608)
    w = []
    for a, c, amp, p in _waves(rng, G0["D"], LEAST_DRAWN, SHORTEST, 12):
        w.append([round(a * GRIT_TILE) / GRIT_TILE, round(c * GRIT_TILE) / GRIT_TILE, amp, p])
    w = _capped(w, GRIT_TILE, GRIT_TILE / 2)
    return {"kind": "roughness", "zone": 0, "road": "*", "where": "shoulders", "class": "D", "tile": GRIT_TILE,
            "short": [[a, c, round(amp, 7), round(p, 4)] for a, c, amp, p in w],
            "formula": "world/wb/roughness.py: felt only, never more than 3 mm; none at the shoulder's two edges or the road's ends"}
