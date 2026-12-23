"""What the game reads (world step 0's pipeline; step 7 adds the drawn world through bake.py).

world/export/
  height.bin, height.json   the ground grid: uint16, rows south to north, height = min + q * step; packed without loss (`packed`)
  surface.png               one surface id per 2 m cell (see surfaces.py), 8-bit grey, rows north to south
  roads.json                every road's centreline each metre: x, y, z, width, with its cross-section
  features.json             tyre-scale shapes the physics must know: kerbs, and every zone's features
  atmosphere.json, sky.webp  sun, sky, fog for the browser (atmosphere.py, sky.py)
  world.json, terrain/, textures/, objects.glb, scatter.glb, scatter.json   step 7 (bake.py): what is drawn

Coordinates are the build's (Blender) axes: X east, Y north, Z up, metres. The game turns them into glTF
axes (X east, Y up, Z south) when it reads them. Pure numpy and the standard library: no bpy.
"""

import json
import os
import struct
import zlib

import numpy as np

from . import atmosphere, surfaces

STEP = 0.0025  # 2.5 mm per height unit
SURFACE_CELL = 2.0


def _png_grey(path, img):
    """An 8-bit greyscale PNG, without any imaging library."""
    h, w = img.shape
    raw = b"".join(b"\x00" + img[row].astype(np.uint8).tobytes() for row in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 9)))
        f.write(chunk(b"IEND", b""))


def _inside(px, py, poly):
    """Even-odd point-in-polygon for arrays of points."""
    poly = np.asarray(poly, float)[:, :2]
    inside = np.zeros(px.shape, bool)
    x0, y0 = poly[-1]
    for x1, y1 in poly:
        crosses = (y1 > py) != (y0 > py)
        with np.errstate(divide="ignore", invalid="ignore"):
            xc = x0 + (py - y0) * (x1 - x0) / (y1 - y0)
        inside ^= crosses & (px < xc)
        x0, y0 = x1, y1
    return inside


def _stamp_features(sid, grid, features, on_road):
    """Zone features that change what the ground is made of: aprons, run-off rings, mud, escape lanes, car parks.
    Each has a surface and an `outline` polygon, or (an annulus) a centre and two radii, kept off the roads."""
    s = surfaces.SURFACES
    for f in features:
        name = f.get("surface_wanted") if f.get("surface_wanted") in s else f.get("surface")
        if name not in s or f.get("kind") in ("pothole", "rock", "puddle"):
            continue
        if "outline" in f:
            poly = np.asarray(f["outline"], float)
            lo, hi = poly[:, :2].min(0), poly[:, :2].max(0)
            box = (grid.x >= lo[0]) & (grid.x <= hi[0]) & (grid.y >= lo[1]) & (grid.y <= hi[1])
            idx = np.nonzero(box)
            hit = _inside(grid.x[idx], grid.y[idx], poly)
            sid[idx[0][hit], idx[1][hit]] = s[name]["id"]
        elif f.get("shape") == "annulus":
            cx, cy = f["centre"][:2]
            r = np.hypot(grid.x - cx, grid.y - cy)
            sid[(r >= f["r_inner"]) & (r <= f["r_outer"]) & ~on_road] = s[name]["id"]


def surface_grid(ground, roads, features=()):
    """Surface id per ground cell: what the land is made of, then roads and pads over it, then zone features."""
    from . import layout
    s = surfaces.SURFACES
    m = ground.masks
    sid = np.full(ground.grid.height.shape, s["grass"]["id"], np.uint8)
    for name in ("forest", "dirt", "sand", "rock"):
        sid[m[name] > 0.5] = s[name]["id"]
    sid[ground.grid.height < 0] = s["water"]["id"]
    off = ground.road_dist - ground.road_edge
    for k, road in enumerate(roads):
        mine = ground.road_index == k
        sh = road.kind["shoulder"]
        sid[mine & (off <= 0)] = s[surfaces.SHOULDER.get(road.surface, "dirt")]["id"]
        sid[mine & (off <= -sh)] = s[road.surface]["id"]
    for i, pad in enumerate(layout.PADS):
        # Pads are stamped as one class (-2); tell them apart by distance to each centre.
        cx, cy = pad["centre"]
        size = pad.get("circle", max(pad.get("rect", (0, 0))) / 2)
        near = np.hypot(ground.grid.x - cx, ground.grid.y - cy) < size * 1.2
        sid[(ground.road_index == -2) & (off <= 0) & near] = s[pad["surface"]]["id"]
    _stamp_features(sid, ground.grid, features, on_road=(ground.road_index >= 0) & (off <= 0))
    return sid


def packed(q):
    """A uint16 grid as height.bin holds it: a third of its bytes, and not a bit lost (terrainPng.ts unpacks it)."""
    p = np.pad(q.astype(np.int64), ((1, 0), (1, 0)))
    d = (p[1:, 1:] - p[1:, :-1] - p[:-1, 1:] + p[:-1, :-1]) & 0xFFFF
    z = ((d << 1) ^ np.where(d & 0x8000, 0xFFFF, 0)) & 0xFFFF
    return zlib.compress((z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes(), 9)


def unpacked(data, rows, columns):
    """`packed` undone."""
    b = np.frombuffer(zlib.decompress(data), np.uint8).astype(np.int64)
    z = (b[:rows * columns] | b[rows * columns:] << 8).reshape(rows, columns)
    d = (z >> 1) ^ -(z & 1)
    return np.cumsum(np.cumsum(d, 0), 1) & 0xFFFF


def write(out_dir, ground, roads, nodes, features, scatter=None, stones=None):
    """`scatter`: step 5's placements, {kind: [[x, y, z, yaw, scale], ...]}; written by step 7's export. `stones`: the
    loose stones (wb/stones.py)."""
    os.makedirs(out_dir, exist_ok=True)
    g = ground.grid
    h = g.height
    lo = float(np.floor(h.min()))
    q = np.clip(np.round((h - lo) / STEP), 0, 65535).astype("<u2")
    with open(os.path.join(out_dir, "height.bin"), "wb") as f:
        f.write(packed(q))
    header = {
        "axes": "X east, Y north, Z up (Blender); metres",
        "origin": [float(-g.half), float(-g.half)], "cell": g.cell, "size": [g.n, g.n],
        "rows": "south to north", "columns": "west to east",
        "encoding": "uint16, each less its west + south - south-west neighbours (mod 65536), signs folded into bit 0; all low bytes, then all high ones; zlib", "min": lo, "step": STEP,
        "note": "Under roads and pads the ground sits 0.12 m below their surface; roads.json gives the surface.",
    }
    with open(os.path.join(out_dir, "height.json"), "w", newline="\n") as f:
        json.dump(header, f, indent=1)

    # One key names what a feature is. Road kerbs were written with "type"; zone features use "kind" (and may
    # keep "type" as a sub-kind, such as a w_beam barrier).
    for f in features:
        if "kind" not in f and "type" in f:
            f["kind"] = f.pop("type")
    sid = surface_grid(ground, roads, features)
    k = int(SURFACE_CELL / g.cell)
    coarse = sid[::k, ::k]
    _png_grey(os.path.join(out_dir, "surface.png"), coarse[::-1])  # image rows run north to south
    with open(os.path.join(out_dir, "surface.json"), "w", newline="\n") as f:
        json.dump({"cell": SURFACE_CELL, "origin": [float(-g.half), float(-g.half)], "size": list(coarse.shape[::-1]),
                   "rows": "north to south", "ids": {k: v["id"] for k, v in surfaces.SURFACES.items()},
                   "surfaces": surfaces.SURFACES}, f, indent=1)

    data = {"axes": header["axes"], "nodes": {k: [round(c, 3) for c in v] for k, v in nodes.items()}, "roads": []}
    import importlib
    from . import bake
    importlib.reload(bake)  # build.py reloads only the modules it imports itself
    lift = bake.road_waves(roads, features)  # the forest trail's dips and crests move its surface (step 7)
    for r in roads:
        data["roads"].append({
            "name": r.name, "zone": r.zone, "kind": r.spec["kind"], "surface": r.surface,
            "from": r.spec["from"], "to": r.spec["to"], "camber": r.kind["camber"], "shoulder": r.kind["shoulder"],
            "length": round(r.length, 2),
            "points": np.round(np.column_stack([r.xy, r.z + lift.get(r.name, 0.0), r.width_at()]), 3).tolist(),
        })
    with open(os.path.join(out_dir, "roads.json"), "w", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))
    for feat in features:  # a feature may bring a file of its own (zones/rock_garden.py: rock_field.bin)
        blob = feat.pop("_bytes", None)
        if blob is not None:
            with open(os.path.join(out_dir, feat["file"]), "wb") as f:
                f.write(blob)
    with open(os.path.join(out_dir, "features.json"), "w", newline="\n") as f:
        json.dump({"axes": header["axes"], "features": features}, f, separators=(",", ":"))
    atmosphere.write(out_dir)  # atmosphere.json (sun, sky, fog for the browser) and the sky pictures
    try:
        import bpy  # noqa: F401  (step 7's bake reads the Blender scene)
    except ImportError:
        bpy = None
    if bpy is not None:
        bake.run(out_dir, ground, roads, nodes, features, scatter, stones)
        from . import probes
        importlib.reload(probes)
        probes.write(out_dir)  # probes.json: drawn heights for tests/terrain.test.ts (test data, not downloaded)
    sizes = {}
    for dirpath, _, names in os.walk(out_dir):
        for n in names:
            path = os.path.join(dirpath, n)
            sizes[os.path.relpath(path, out_dir).replace("\\", "/")] = os.path.getsize(path)
    if "world.json" in sizes:  # the bake's files are many: list the terrain chunks as one line
        chunks = [k for k in sizes if k.startswith("terrain/")]
        sizes[f"terrain/ ({len(chunks)} glb)"] = sum(sizes.pop(k) for k in chunks)
    return sizes
