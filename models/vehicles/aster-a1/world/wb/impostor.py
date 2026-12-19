"""Far trees and bushes as pictures (world revamp, phase 2.1), and the light on a crown.

A tree past about 75 m is drawn as one upright rectangle turned to the camera, textured with pictures of its near
version from VIEWS directions round it and at two heights (ROWS): the colour atlas (with the inner shade in it, its
alpha the silhouette) and the normal atlas (object space, glTF axes), lit by the game like any other surface.

The pictures are drawn here, in numpy, with the game's own rules (the alpha cut and its scaling by mip level, from
worldScatter.ts), so they need no render settings, look the same headless and live, and match what they replace.
`match` measures how well two versions of a kind agree; scatter.checks reads it.

Pure numpy: build axes (X east, Y north, Z up), textures as float arrays with rows from the bottom.
"""

import math

import numpy as np

VERSION = 2  # bump to remake every atlas
VIEWS = 8  # directions round the tree, picture k seen from azimuth k * 45 degrees (from +X towards +Y)
ROWS = (4.0, 36.0)  # degrees above the horizon the two rows are seen from
SUPER = 2  # samples a side per pixel of the atlas
UP = np.array([0.0, 0.0, 1.0])


# ---------------------------------------------------------------- the light on a crown

def smooth_normals(pos):
    """Corner normals of a triangle soup (T x 3 x 3), averaged over the corners that share a place."""
    fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])
    _, inv = np.unique(np.rint(pos.reshape(-1, 3) * 1e4).astype(np.int64), axis=0, return_inverse=True)
    inv = inv.ravel()
    each = np.repeat(fn, 3, axis=0)
    n = np.stack([np.bincount(inv, each[:, k]) for k in range(3)], 1)[inv]
    return (n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)).reshape(-1, 3, 3)


class Crown:
    """The crown's shape, from its near version: what rounds the normals and shades the inside, the same for every
    version of the kind."""

    def __init__(self, pos):
        p = pos.reshape(-1, 3)
        self.z0, self.z1 = np.percentile(p[:, 2], 2), p[:, 2].max()
        rho = np.hypot(p[:, 0], p[:, 1])
        self.bins = 10
        b = self._bin(p[:, 2])
        self.reach = np.array([np.percentile(rho[b == i], 92) if (b == i).sum() > 5 else 0.3 for i in range(self.bins)])
        self.reach = np.maximum(self.reach, 0.15 * self.reach.max())
        self.radius = float(self.reach.max())
        self.middle = np.array([0.0, 0.0, self.z0 + 0.42 * (self.z1 - self.z0)])

    def _bin(self, z):
        return np.clip(((z - self.z0) / (self.z1 - self.z0) * self.bins).astype(int), 0, self.bins - 1)

    def normals(self, pos, own, leafy):
        """Leaves take the crown's rounded shape with a little of their own card's direction, so a tree has a sunny
        side and a shaded one; wood keeps its own."""
        size = np.array([self.radius, self.radius, 0.6 * (self.z1 - self.z0)])
        out = (pos - self.middle) / size ** 2 * self.radius
        out = out / np.maximum(np.linalg.norm(out, axis=-1, keepdims=True), 1e-6) + 0.3 * UP
        card = own * np.where((own * out).sum(-1, keepdims=True) < 0, -1.0, 1.0)
        n = 0.72 * out + 0.28 * card
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        return np.where(leafy[:, None, None], n, own)

    def shade(self, pos):
        """How much sky each corner sees, 0..1: less inside the crown and towards its underside."""
        z = pos[..., 2]
        rel = np.hypot(pos[..., 0], pos[..., 1]) / self.reach[self._bin(z)]
        h = np.clip((z - self.z0) / (self.z1 - self.z0), 0, 1)
        t = np.clip((np.maximum(rel, (h - 0.6) * 2.5) - 0.15) / 0.8, 0, 1)
        inside = 0.42 + 0.58 * t * t * (3 - 2 * t)
        return np.where(z < self.z0, 0.8, inside * (0.72 + 0.28 * np.sqrt(h)))


# ---------------------------------------------------------------- drawing

class Texture:
    """A colour map (H x W x 3, linear) with an optional alpha map, and their mip levels."""

    def __init__(self, rgb, alpha=None):
        self.cut = alpha is not None
        px = np.dstack([rgb, np.ones(rgb.shape[:2]) if alpha is None else alpha]).astype(np.float32)
        self.levels = [px]
        while min(px.shape[:2]) >= 2:
            px = (px[0::2, 0::2] + px[1::2, 0::2] + px[0::2, 1::2] + px[1::2, 1::2]) / 4
            self.levels.append(px)

    def sample(self, uv, level):
        px = self.levels[min(level, len(self.levels) - 1)]
        h, w = px.shape[:2]
        return px[(np.mod(uv[:, 1], 1) * h).astype(int) % h, (np.mod(uv[:, 0], 1) * w).astype(int) % w]


def draw(mesh, textures, azimuth, elevation, half_w, half_h, mid_z, w, h):
    """One picture, seen from (azimuth, elevation) in degrees with no perspective: linear colour, normal and cover
    (h x w, rows from the top). mesh: pos, uv, nrm (T x 3 x 2 or 3), shade (T x 3), mat (T)."""
    a, e = math.radians(azimuth), math.radians(elevation)
    right = np.array([-math.sin(a), math.cos(a), 0.0])
    to_eye = np.array([math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)])
    up = np.cross(to_eye, right)
    p = mesh["pos"] - np.array([0.0, 0.0, mid_z])
    x = (p @ right / half_w + 1) / 2 * w
    y = (1 - p @ up / half_h) / 2 * h
    z = p @ to_eye
    colour, normal = np.zeros((h, w, 3), np.float32), np.zeros((h, w, 3), np.float32)
    depth = np.full((h, w), -np.inf)
    area = (x[:, 1] - x[:, 0]) * (y[:, 2] - y[:, 0]) - (x[:, 2] - x[:, 0]) * (y[:, 1] - y[:, 0])
    uv = mesh["uv"]
    uv_area = np.abs((uv[:, 1, 0] - uv[:, 0, 0]) * (uv[:, 2, 1] - uv[:, 0, 1])
                     - (uv[:, 2, 0] - uv[:, 0, 0]) * (uv[:, 1, 1] - uv[:, 0, 1]))
    x0, x1 = np.maximum(np.ceil(x.min(1) - 0.5), 0).astype(int), np.minimum(np.floor(x.max(1) - 0.5), w - 1).astype(int)
    y0, y1 = np.maximum(np.ceil(y.min(1) - 0.5), 0).astype(int), np.minimum(np.floor(y.max(1) - 0.5), h - 1).astype(int)
    for t in np.flatnonzero((np.abs(area) > 1e-9) & (x1 >= x0) & (y1 >= y0)):
        gx, gy = np.meshgrid(np.arange(x0[t], x1[t] + 1), np.arange(y0[t], y1[t] + 1))
        gx, gy = gx.ravel(), gy.ravel()
        px, py = gx + 0.5, gy + 0.5
        b1 = ((px - x[t, 0]) * (y[t, 2] - y[t, 0]) - (x[t, 2] - x[t, 0]) * (py - y[t, 0])) / area[t]
        b2 = ((x[t, 1] - x[t, 0]) * (py - y[t, 0]) - (px - x[t, 0]) * (y[t, 1] - y[t, 0])) / area[t]
        bary = np.stack([1 - b1 - b2, b1, b2], 1)
        d = bary @ z[t]
        keep = (bary >= -1e-9).all(1) & (d > depth[gy, gx])
        if not keep.any():
            continue
        tex = textures[mesh["mat"][t]]
        th, tw = tex.levels[0].shape[:2]
        mip = max(0.0, 0.5 * math.log2(max(uv_area[t] * tw * th / abs(area[t]), 1e-9)))
        bary, gx, gy, d = bary[keep], gx[keep], gy[keep], d[keep]
        s = tex.sample(bary @ uv[t], int(round(mip)))
        if tex.cut:
            ok = s[:, 3] * (1 + 0.25 * mip) >= 0.5
            s, bary, gx, gy, d = s[ok], bary[ok], gx[ok], gy[ok], d[ok]
        depth[gy, gx] = d
        colour[gy, gx] = s[:, :3] * (bary @ mesh["shade"][t])[:, None]
        normal[gy, gx] = bary @ mesh["nrm"][t]
    return colour, normal, np.isfinite(depth).astype(np.float32)


def _shrink(px, k):
    h, w = px.shape[0] // k, px.shape[1] // k
    return px.reshape(h, k, w, k, -1).mean((1, 3))


def _spread(px, cover):
    """Fills the empty pixels from their filled neighbours outwards, so the edges and the smaller mip levels keep the
    leaves' colour instead of fading to black."""
    out = px * cover[..., None]
    weight = cover.copy()
    levels = [(out, weight)]
    while min(out.shape[:2]) >= 2:
        out, weight = _shrink(out, 2) * 4, _shrink(weight[..., None], 2)[..., 0] * 4
        levels.append((out, weight))
    full = levels[-1][0] / np.maximum(levels[-1][1], 1e-9)[..., None]
    for out, weight in reversed(levels[:-1]):
        big = full.repeat(2, 0).repeat(2, 1)
        own = np.clip(weight, 0, 1)[..., None]
        full = np.where(weight[..., None] > 1e-6, out / np.maximum(weight, 1e-6)[..., None], 0) * own + big * (1 - own)
    return full


def frame(mesh):
    """The pictures' half width, half height and the height of their middle, metres, holding every view."""
    p = mesh["pos"].reshape(-1, 3)
    radius = np.hypot(p[:, 0], p[:, 1])
    mid = (p[:, 2].min() + p[:, 2].max()) / 2
    e = np.radians(ROWS)[:, None]
    half_h = (np.abs(p[:, 2] - mid) * np.cos(e) + radius * np.sin(e)).max()
    return float(radius.max() * 1.03), float(half_h * 1.03), float(mid)


def atlas(mesh, textures, size):
    """The two atlases of a kind (`size` pixels a side per picture): uint8 RGBA, rows from the top, one row of VIEWS
    pictures per entry of ROWS; and what the game needs to place them."""
    half_w, half_h, mid = frame(mesh)
    rows_c, rows_n = [], []
    for e in ROWS:
        cs, ns = [], []
        for k in range(VIEWS):
            c, n, a = draw(mesh, textures, k * 360 / VIEWS, e, half_w, half_h, mid, size * SUPER, size * SUPER)
            cover = _shrink(a[..., None], SUPER)
            some = np.maximum(cover, 1e-6)
            c, n, cover = _shrink(c, SUPER) / some, _shrink(n, SUPER) / some, cover[..., 0]
            c, n = _spread(c, cover), _spread(n, cover)
            n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
            srgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
            cs.append(np.dstack([srgb, cover]))
            # glTF axes: X east, Y up, Z south.
            ns.append(np.dstack([n[..., 0], n[..., 2], -n[..., 1]]) * 0.5 + 0.5)
        rows_c.append(np.concatenate(cs, 1))
        rows_n.append(np.concatenate(ns, 1))
    to8 = lambda x: np.clip(np.rint(x * 255), 0, 255).astype(np.uint8)
    normal = np.concatenate(rows_n)
    return to8(np.concatenate(rows_c)), to8(np.dstack([normal, np.ones(normal.shape[:2])])), {
        "views": VIEWS, "rows_deg": list(ROWS), "half_width": round(half_w, 4), "half_height": round(half_h, 4),
        "middle": round(mid, 4), "pixels": size}


# ---------------------------------------------------------------- how alike two versions are

def match(mesh, other, textures, size=128):
    """[silhouette area, brightness] of `other` against `mesh` (0 the same, 0.1 a tenth more), each the mean of four
    directions at the height where it is furthest off."""
    f = frame(mesh)
    worst = [0.0, 0.0]
    for e in ROWS:
        got = []
        for m in (mesh, other):
            cover = light = 0.0
            for k in range(4):
                c, _, a = draw(m, textures, k * 90 + 20, e, *f, size * 2, size * 2)
                cover += a.sum()
                light += c.sum()
            got.append((cover, light / max(cover, 1)))
        worst = [max(w, b / a - 1, key=abs) for w, a, b in zip(worst, *got)]
    return [round(float(v), 4) for v in worst]


def atlas_match(mesh, colour, info, textures):
    """The same for the atlas as stored, whole pictures against the near version drawn larger."""
    n = info["pixels"]
    px = colour.astype(np.float64) / 255
    lin = np.where(px[..., :3] <= 0.04045, px[..., :3] / 12.92, ((px[..., :3] + 0.055) / 1.055) ** 2.4)
    worst = [0.0, 0.0]
    for r, e in enumerate(info["rows_deg"]):
        cover = light = cover2 = light2 = 0.0
        for k in (0, 3, 5):
            c, _, a = draw(mesh, textures, k * 360 / VIEWS, e, info["half_width"], info["half_height"], info["middle"],
                           n * 2, n * 2)
            cover += a.sum() / 4
            light += c.sum() / 4
            part = (slice(r * n, (r + 1) * n), slice(k * n, (k + 1) * n))
            cut = px[part][..., 3]
            cover2 += cut.sum()
            light2 += (lin[part] * cut[..., None]).sum()
        worst = [max(worst[0], abs(cover2 / cover - 1)), max(worst[1], abs((light2 / cover2) / (light / cover) - 1))]
    return [round(float(v), 4) for v in worst]
