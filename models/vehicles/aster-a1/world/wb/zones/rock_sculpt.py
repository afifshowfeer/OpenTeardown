"""How the rock garden's feature rocks are drawn (world revamp, phase 5). Their shape is the closed form the tyre feels
(rock_garden.rock_height) and stays within a few millimetres of it; what makes them look like broken rock is

- **breaks**: the surface is shared out among a few flat faces, along which the points are drawn up to TRIM metres, and
  whose own direction the light falls on;
- **beds**: the rock is laid down in thin layers, all leaning the same way, that stand a little proud of each other;
- what the game's shader adds from `wb_detail` (worldGround.ts): soil at the foot, worn tops, rubber where wheels climb.

Pure numpy.
"""

import math

import numpy as np

# Points round a rock, and the rings of them (then the centre): the large ones, and those up to LARGE m either way. So
# many because the foot is steep: with 32 points round it, 1 in 2000 places on a rock was drawn over 1 cm too low.
LARGE = 0.4
RINGS = ((56, (1.0, 0.994, 0.972, 0.93, 0.87, 0.78, 0.66, 0.51, 0.33, 0.16)), (48, (1.0, 0.994, 0.975, 0.93, 0.86, 0.76, 0.62, 0.43, 0.21)))
TRIM = 0.007  # metres the drawn surface may leave the formula
BED = 0.045  # metres from one bed to the next
SKIRT = 0.07


def mesh(r, height, rng):
    """{"u", "v", "z" (above the base), "tris", "face" (per triangle: its break's direction), "foot" (z again, on the
    skirt negative), "skirt": how many triangles at the end are a skirt under the rim}, in the rock's own axes."""
    ring, rhos = RINGS[max(r["a"], r["b"]) <= LARGE]
    phi = np.linspace(0, 2 * math.pi, ring, endpoint=False)
    lobe = 1.0 + sum(amp * np.cos(k * phi + ph) for k, amp, ph in r["lobes"])
    us, vs = [], []
    # Halfway between the polygon inside the outline and the one round it: the straight sides' error is halved.
    out = 1 + 0.5 * (1 - math.cos(math.pi / ring))
    for i, rho in enumerate(rhos):
        turn = 0.5 * (2 * math.pi / ring) * (i % 2)  # every other ring turned by half a step: no spokes
        p = phi + turn
        lb = 1.0 + sum(amp * np.cos(k * p + ph) for k, amp, ph in r["lobes"])
        k = rho * lb * (out if i == 0 else 1)
        us.append(r["a"] * k * np.cos(p))
        vs.append(r["b"] * k * np.sin(p))
    u, v = np.append(np.concatenate(us), 0.0), np.append(np.concatenate(vs), 0.0)
    z = height(r, u, v)
    z[:ring] = 0.0
    tris = []
    for i in range(len(rhos) - 1):
        for k in range(ring):
            k1 = (k + 1) % ring
            a, b, c, d = i * ring + k, i * ring + k1, (i + 1) * ring + k, (i + 1) * ring + k1
            tris += [[a, b, c], [b, d, c]] if i % 2 == 0 else [[a, b, d], [a, d, c]]
    last, mid = (len(rhos) - 1) * ring, len(rhos) * ring
    tris += [[last + k, last + (k + 1) % ring, mid] for k in range(ring)]
    tris = np.array(tris)

    # The formula's own slope.
    e = 1e-4
    gu = (height(r, u + e, v) - height(r, u - e, v)) / (2 * e)
    gv = (height(r, u, v + e) - height(r, u, v - e)) / (2 * e)
    steep = np.hypot(gu, gv)
    top = float(z.max())

    # The breaks: points spread over the rock, each a plane that touches it there, turned a little at random.
    n_face = int(rng.integers(13, 19))
    inside = np.flatnonzero((z > 0.12 * top) & (steep < 6))
    seeds = [int(rng.choice(inside))]
    place = np.column_stack([u, v, z * 1.3])
    while len(seeds) < n_face:
        d = np.min([np.linalg.norm(place[inside] - place[s], axis=1) for s in seeds], 0) * rng.uniform(0.6, 1.0, len(inside))
        seeds.append(int(inside[np.argmax(d)]))
    nrm = np.column_stack([-gu, -gv, np.ones_like(gu)])
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    way = nrm[seeds] + rng.normal(0, 0.16, (n_face, 3))
    way[:, 2] = np.maximum(way[:, 2], 0.08)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    size = rng.uniform(0.8, 1.25, n_face)  # some larger than others

    def nearest(p, n):
        cost = np.stack([(np.linalg.norm(p - place[s], axis=1) / max(r["a"], r["b"]) + 0.8 * (1 - n @ w)) / k
                         for s, w, k in zip(seeds, way, size)], 1)
        return np.argmin(cost, 1)

    mine = nearest(place, nrm)
    at = np.column_stack([u, v, z])
    plane = np.array([way[k] @ at[seeds[k]] for k in range(n_face)])
    on = (plane[mine] - way[mine, 0] * u - way[mine, 1] * v) / np.maximum(way[mine, 2], 0.2)
    # Beds, each with its own edge: they lean together.
    lean = rng.uniform(0, 2 * math.pi)
    bed = (z + 0.22 * (u * math.cos(lean) + v * math.sin(lean))) / BED
    ledge = (bed - np.floor(bed) - 0.5) * 0.006
    move = np.clip((on - z) * 0.8, -TRIM, TRIM) + ledge + rng.uniform(-0.0015, 0.0015, len(z))
    # Where it is steep a small step up is a smaller one sideways; the rim stays put.
    room = np.clip(z / 0.03, 0, 1) / (1 + steep)
    z2 = z + np.clip(move, -TRIM, TRIM) * room
    z2[:ring] = 0.0

    # Each triangle takes the light mostly as its break does, a little as it lies itself.
    p = np.column_stack([u, v, z2])[tris]
    own = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    own /= np.maximum(np.linalg.norm(own, axis=1, keepdims=True), 1e-12)
    own[own[:, 2] < 0] *= -1
    mid_p, mid_n = place[tris].mean(1), nrm[tris].mean(1)
    k = nearest(mid_p, mid_n / np.linalg.norm(mid_n, axis=1, keepdims=True))
    face = 0.62 * way[k] + 0.38 * own + rng.normal(0, 0.035, own.shape)
    face /= np.linalg.norm(face, axis=1, keepdims=True)

    skirt = np.arange(ring)
    n = len(u)
    tris = np.vstack([tris, [[k, n + k, n + (k + 1) % ring] for k in range(ring)],
                      [[k, n + (k + 1) % ring, (k + 1) % ring] for k in range(ring)]])
    side = np.column_stack([np.cos(phi) / r["a"], np.sin(phi) / r["b"], np.full(ring, 0.5)])
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    return {"u": np.append(u, u[skirt] * 1.01), "v": np.append(v, v[skirt] * 1.01), "z": np.append(z2, np.full(ring, -SKIRT)),
            "tris": tris, "face": np.vstack([face, side, side]), "skirt": 2 * ring}


def to_world(r, u, v):
    ca, sa = math.cos(r["yaw"]), math.sin(r["yaw"])
    return r["x"] + u * ca - v * sa, r["y"] + u * sa + v * ca


def turned(r, n):
    """Directions from the rock's own axes to the world's."""
    ca, sa = math.cos(r["yaw"]), math.sin(r["yaw"])
    return np.column_stack([n[:, 0] * ca - n[:, 1] * sa, n[:, 0] * sa + n[:, 1] * ca, n[:, 2]])
