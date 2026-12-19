"""The island map (world revamp, phase 2.6): one picture of the whole island, a pixel a metre, that the game's shaders
read by position (src/scene/worldIsland.ts). The sun never moves, so its shadows far from the car can be drawn once:

  island.png   RGBA, rows from the north, its pixels centred on height.bin's points
    R  the sun seen from the ground: 0 in shadow (of the land, trees, rocks, buildings), 1 in the open
    G  on land, how much grass grows there (0 on roads, rock and sand); under the sea, sqrt(depth / SEA_DEPTH)
    B  bare: worn ground, 1 at a road's edge and on packed dirt to 0 at terrain.WEAR_REACH; 0 under the sea
    A  ambient occlusion (atmosphere.horizon_ao)
  island_half.png   the same at 2 m, for phones
  ground.png, ground_half.png   what the land is made of (terrain._masks, _looks), read the same way:
    R  rock        G  scree: loose broken stone
    B  sand (0) to neither (0.5) to forest floor (1)        A  damp: dry crests 0, green hollows 1
"""

import math
import os
import struct
import zlib

import numpy as np

SEA_DEPTH = 10.0
CASTERS = ("fir", "fir_young", "broadleaf", "broadleaf_b", "bush", "rock_l", "rock_m", "beach_rock", "stump",
           "outcrop", "gorse", "hedge", "wall", "fallen_trunk")
TURNS = 24  # a tree's shadow is drawn for this many turns
SHADOW_PX = 72


def _at(grid, row, col):
    """Bilinear, held at the edges."""
    h, w = grid.shape
    row, col = np.clip(row, 0, h - 1.001), np.clip(col, 0, w - 1.001)
    r, c = row.astype(int), col.astype(int)
    tr, tc = row - r, col - c
    return ((grid[r, c] * (1 - tc) + grid[r, c + 1] * tc) * (1 - tr)
            + (grid[r + 1, c] * (1 - tc) + grid[r + 1, c + 1] * tc) * tr)


def land_shadow(h, sun, reach=420.0):
    """1 where the sun clears the land, 0 where a hill hides it, soft over half a degree or so."""
    flat = math.hypot(sun[0], sun[1])
    east, north, climb = sun[0] / flat, sun[1] / flat, sun[2] / flat
    rows, cols = np.mgrid[0:h.shape[0], 0:h.shape[1]].astype(np.float32)
    clear = np.full(h.shape, 1.0, np.float32)
    d, top = 2.0, float(h.max())
    while d < reach and (h.min() + climb * d) < top:
        over = h + climb * d - _at(h, rows + north * d, cols + east * d)
        clear = np.minimum(clear, np.clip(over / (0.02 * d) * 0.5 + 0.5, 0, 1))
        d *= 1.08 if d > 12 else 1.15
    return clear


def _shape(arrays, textures, turn, sun):
    """A placement's outline seen from the sun, when it is turned by `turn`: (cover, half width, half height, middle)."""
    from . import impostor
    azimuth = math.degrees(math.atan2(sun[1], sun[0]) - turn)
    elevation = math.degrees(math.asin(sun[2]))
    pos = arrays["far_pos"].astype(float)
    mesh = {"pos": pos, "uv": arrays["far_uv"], "mat": arrays["far_mat"], "nrm": np.zeros_like(pos),
            "shade": np.ones(pos.shape[:2])}
    p = pos.reshape(-1, 3)
    reach = float(np.hypot(p[:, 0], p[:, 1]).max())
    mid = float((p[:, 2].min() + p[:, 2].max()) / 2)
    half_h = float((np.abs(p[:, 2] - mid) * math.cos(math.radians(elevation)) + reach * sun[2]).max())
    size = max(reach, half_h) * 1.15
    _, _, cover = impostor.draw(mesh, textures, azimuth, elevation, size, size, mid, SHADOW_PX, SHADOW_PX)
    for axis in (0, 1):  # the sun's own width and the metre grid: a soft edge
        cover = (np.roll(cover, 1, axis) + 2 * cover + np.roll(cover, -1, axis)) / 4
    return cover, size, mid


def scatter_shadow(h, origin, placements, kinds, sun):
    """The shadows of the trees, bushes and rocks, as they fall on the ground."""
    from . import impostor, scatter_assets as assets
    clear = np.ones(h.shape, np.float32)
    flat = math.hypot(sun[0], sun[1])
    right = np.array([-sun[1] / flat, sun[0] / flat, 0.0])
    up = np.cross(sun, right)
    away = np.array([-sun[0] / flat, -sun[1] / flat])
    for kind in CASTERS:
        rows = np.asarray(placements.get(kind, []), float)
        hit = assets.cached(kind, kinds[kind])
        if not len(rows) or hit is None:
            continue
        rows = rows[:, :5]
        arrays, meta = hit
        textures = {}
        for i, name in enumerate(meta["materials"]):
            alpha = meta["maps"].get(name, {}).get("alpha") if name in meta["foliage"] else None
            cut = assets._alpha_array(alpha) if alpha else None
            textures[i] = impostor.Texture(np.ones((*(cut.shape if cut is not None else (2, 2)), 3), np.float32), cut)
        shapes = [_shape(arrays, textures, k * 2 * math.pi / TURNS, sun) for k in range(TURNS)]
        tall = float(arrays["far_pos"][..., 2].max())
        wide = float(np.abs(arrays["far_pos"][..., :2]).max()) * 1.3
        for x, y, z, yaw, scale in rows:
            cover, size, mid = shapes[int(round(yaw / (2 * math.pi) * TURNS)) % TURNS]
            # The ground its shadow can reach: from its foot, away from the sun (further where the land falls).
            length = tall * scale * flat / sun[2] * 1.5
            ends = np.array([[x, y], [x + away[0] * length, y + away[1] * length]])
            lo, hi = ends.min(0) - wide * scale, ends.max(0) + wide * scale
            c0, r0 = np.maximum(np.floor(lo - origin).astype(int), 0)
            c1, r1 = np.minimum(np.ceil(hi - origin).astype(int) + 1, np.array(h.shape[::-1]))
            if c1 <= c0 or r1 <= r0:
                continue
            px = np.arange(c0, c1)[None, :] + origin[0] - x
            py = np.arange(r0, r1)[:, None] + origin[1] - y
            pz = h[r0:r1, c0:c1] - z
            across = (px * right[0] + py * right[1]) / scale
            rise = (px * up[0] + py * up[1] + pz * up[2]) / scale - mid * up[2]
            behind = -(px * sun[0] + py * sun[1] + pz * sun[2]) / scale > -0.8 * wide
            col = (across / size + 1) / 2 * SHADOW_PX - 0.5
            row = (1 - rise / size) / 2 * SHADOW_PX - 0.5
            inside = behind & (col > 0) & (col < SHADOW_PX - 1) & (row > 0) & (row < SHADOW_PX - 1)
            if inside.any():
                shade = np.where(inside, _at(cover, row, col), 0)
                part = clear[r0:r1, c0:c1]
                np.minimum(part, 1 - shade, out=part)
    return clear


def building_shadow(h, origin, sun):
    """The shadows of everything standing in the roads', zones' and sights' collections (buildings, walls, signs, wrecks):
    a ray to the sun from each metre of ground that one of them could shade."""
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from . import bake_objects as bo
    flat = math.hypot(sun[0], sun[1])
    tris = []
    for coll in bpy.data.collections:
        if not coll.name.startswith(("WB_Roads", "WB_Zone_", "WB_Sights")) or coll.hide_render:
            continue
        for obj in coll.objects:
            if obj.type != "MESH" or obj.hide_render:
                continue
            c = bo.mesh_corners(obj)
            if c is None:
                continue
            p = c["pos"].reshape(-1, 3, 3)
            ground = _at(h, p[..., 1] - origin[1], p[..., 0] - origin[0])
            tris.append(p[(p[..., 2] - ground).max(1) > 0.5])  # what lies on the ground (roads, paint) shades nothing
    tris = np.concatenate(tris)
    # Where their shadows can fall: points all over each triangle, carried along the sun to the ground.
    near = np.zeros(h.shape, bool)
    n = 6
    for i in range(n + 1):
        for j in range(n + 1 - i):
            q = (tris[:, 0] * i + tris[:, 1] * j + tris[:, 2] * (n - i - j)) / n
            up = q[:, 2] - _at(h, q[:, 1] - origin[1], q[:, 0] - origin[0])
            for part in (0.0, 0.25, 0.5, 0.75, 1.0, 1.2):
                d = np.maximum(up, 0) * flat / sun[2] * part
                c = np.rint(q[:, 0] - sun[0] / flat * d - origin[0]).astype(int)
                r = np.rint(q[:, 1] - sun[1] / flat * d - origin[1]).astype(int)
                ok = (c >= 0) & (r >= 0) & (c < h.shape[1]) & (r < h.shape[0])
                near[r[ok], c[ok]] = True
    for _ in range(3):
        near[1:] |= near[:-1]
        near[:-1] |= near[1:]
        near[:, 1:] |= near[:, :-1]
        near[:, :-1] |= near[:, 1:]
    tree = BVHTree.FromPolygons(tris.reshape(-1, 3).tolist(), np.arange(len(tris) * 3).reshape(-1, 3).tolist())
    clear = np.ones(h.shape, np.float32)
    to_sun = Vector(sun)
    for r, c in zip(*np.nonzero(near)):
        z = h[r, c] + 0.2
        seen = 0
        for dx, dy in ((-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)):
            hit = tree.ray_cast(Vector((origin[0] + c + dx, origin[1] + r + dy, z)), to_sun, 120.0)
            seen += hit[0] is None
        clear[r, c] = seen / 4
    return clear, int(near.sum())


def write(out_dir, h, origin, ground, ao, sun, placements, kinds):
    """h, ao: the 1 m grids (rows from the south); ground: terrain.Ground. Writes cover.png (cover.py) too."""
    from . import cover
    masks, road_edge = ground.masks, ground.road_dist - ground.road_edge
    h = h.astype(np.float32)
    origin = np.asarray(origin, float)
    land = land_shadow(h, sun)
    trees = scatter_shadow(h, origin, placements, kinds, sun)
    built, rays = building_shadow(h, origin, sun)
    sea = h < 0
    light = np.where(sea, land, np.minimum(np.minimum(land, trees), built))
    grass = cover.grass(ground, np.where(np.isfinite(road_edge), road_edge, 99.0), cover.built_over(h, origin))
    second = np.where(sea, np.sqrt(np.clip(-h / SEA_DEPTH, 0, 1)), grass)
    # In steps finer than anyone sees, but coarse enough to pack to half the size.
    steps = lambda v, n: np.rint(v * n) / n
    second = np.where(sea, steps(second, 85), steps(second, 17))
    px = np.stack([steps(light, 17), second, steps(masks["bare"], 51), steps(ao, 51)], -1)[::-1]
    kind = 0.5 + 0.5 * np.clip(masks["forest"] - masks["sand"], -1, 1)
    # Nobody sees the sea's bed past the shallows: all sand there, which packs to nothing.
    deep = h < -3
    land_px = np.stack([steps(np.where(deep, bed, v), n) for v, bed, n in (
        (masks["rock"], 0, 17), (masks["scree"], 0, 17), (kind, 0, 20), (masks["damp"], 0.5, 16))], -1)[::-1]
    n = px.shape[0] // 2 * 2
    # The half-size ones, for phones, in steps again: the means of four points had put every value back.
    half = lambda img, k: steps(img[:n, :n].reshape(n // 2, 2, n // 2, 2, 4).mean((1, 3)), np.array(k))
    size = {}
    for name, img in (("island.png", px), ("island_half.png", half(px, (17, 34, 34, 34))),
                      ("ground.png", land_px), ("ground_half.png", half(land_px, (17, 17, 20, 16)))):
        size[name] = _png(os.path.join(out_dir, name), np.clip(np.rint(img * 255), 0, 255).astype(np.uint8))
    return {"file": "island.png", "half": "island_half.png", "ground": "ground.png", "ground_half": "ground_half.png",
            "origin": [float(v) for v in origin], "cell": 1.0,
            "size": [int(h.shape[1]), int(h.shape[0])], "sea_depth_m": SEA_DEPTH, 
            "note": "RGBA, rows from the north: R sun seen, G grass (under the sea: sqrt(depth / sea_depth_m)), B bare "
                    "ground, A ambient occlusion; ground.png: R rock, G scree, B sand 0 to forest floor 1, A damp. Pixel centres lie on height.bin's points; the half-size file's "
                    "pixel k covers points 2k and 2k + 1 (rows from the north, columns from the west)",
            "shaded_share": round(float((light[~sea] < 0.5).mean()), 4), "rays": rays}, size


def _png(path, img):
    """An RGBA PNG (each row stored as its difference from the one above, which suits smooth maps). Its size."""
    h, w, k = img.shape
    rows = img.reshape(h, w * k)
    diff = np.concatenate([rows[:1], (rows[1:].astype(np.int16) - rows[:-1]).astype(np.uint8)])
    raw = np.concatenate([np.full((h, 1), 2, np.uint8), diff], 1).tobytes()

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    data = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def water_normals(n=512, seed=5):
    """A tile of small waves as a normal map (RGBA, 0..1, rows from the bottom), seamless: a random sea whose waves
    run mostly one way."""
    rng = np.random.default_rng(seed)
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing="ij")
    k = np.hypot(fx, fy)
    along = np.abs(fx * math.cos(0.5) + fy * math.sin(0.5)) / np.maximum(k, 1e-6)
    size = np.where((k >= 3) & (k <= 70), np.maximum(k, 1) ** -1.75 * (0.25 + 0.75 * along ** 2), 0)
    wave = np.fft.ifft2(size * np.exp(1j * rng.uniform(0, 2 * math.pi, (n, n)))).real
    gx = (np.roll(wave, -1, 1) - np.roll(wave, 1, 1)) / 2
    gy = (np.roll(wave, -1, 0) - np.roll(wave, 1, 0)) / 2
    steep = 0.32 / np.sqrt((gx ** 2 + gy ** 2).mean())
    nrm = np.stack([-gx * steep, -gy * steep, np.ones_like(gx)], -1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    return np.dstack([nrm * 0.5 + 0.5, np.ones((n, n))])
