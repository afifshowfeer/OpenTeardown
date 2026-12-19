"""The scatter kinds (world step 5): which Poly Haven model each is made from, how it is reduced to a near and a
far version, its size range, where it grows, and its collision shape for the physics (docs/TEST_DRIVE.md 4.7).

Pure data. Sizes are at scale 1 (a placement's scale multiplies them).

    model, objects   Poly Haven id and the objects taken from its glTF ([name, [dx, dy, yaw, scale, dz, tilt, towards]]
                     places one of several in a patch; all after dy may be left out)
    base_scale       baked into the source mesh (Poly Haven's broadleaf trees are 3-4.5 m saplings)
    near, far        reduction recipes, see scatter_assets.reduce_kind
    mid              trees and the bush: a version between the two, and {"impostor": pixels} as far: pictures of the
                     near version on a rectangle turned to the camera (impostor.py), `pixels` a side each
    height           top of the mesh at scale 1, metres (measured from the reduced mesh)
    crown            widest reach of foliage or rock below 4.5 m at scale 1: the clearance it needs beside a road
    scale            placement scale range
    tall             blocks a driver's view (kept off the inside of bends and away from junctions)
    solid            collision shape at scale 1, or None (drive through it):
                     {"shape": "cylinder", "radius", "height"} trunk; {"shape": "ellipsoid", "radii": [a, b, c]}
                     rock (half sizes, rotated with the placement's yaw); {"shape": "box", "size": [x, y, z]}
    dome, tint       a bush made from a tree's leaves: (radius, height); a factor on the colour
    leaves           (model, object): another tree's leaves instead of its own
    box              a hedge made from a tree's leaves: (length, width, height)
    stones           a stretch of drystone wall, its blocks made here and dressed in the rocks' picture:
                     scatter_assets._stones
    paint            how a foliage picture is painted over first (scatter_assets._painted): "gorse", dark and in blossom;
                     "pale", stone brought to the light grey-brown of the island's rock
    count            the planned range of placements (checked)
    draw             near version up to [0], far version up to [1] (metres); kinds with a middle version draw it from
                     [0] to `mid_to`. The Light level brings [0] and `mid_to` in (src/scene/graphics.ts)
"""

import math

FIR = "fir_sapling_medium"
ROCKS = "rock_moss_set_02"  # seven grey, mossy boulders of 1.2 to 2.5 m that share one texture


def _rock(n, dx, dy, yaw, scale, dz=0.0, tilt=0.0, towards=0.0):
    return [f"{ROCKS}_rock{n:02d}", [dx, dy, yaw, scale, dz, tilt, towards]]


# The four big sprays on the fir's twig atlas (UV, tips toward +v).
FIR_SPRAYS = [[0.31, 0.22, 0.64, 0.60], [0.635, 0.17, 0.957, 0.546], [0.19, 0.69, 0.425, 0.956],
              [0.654, 0.63, 0.94, 0.96]]

# The model lies propped on its roots: turned to rest along its length.
TRUNK = ["dead_tree_trunk_02", [0.0, 0.0, 0.0, 1.0, 0.0, 0.137, 0.0]]

KINDS = {
    # ---- trees
    "fir": {
        "model": FIR, "objects": [f"{FIR}_a_LOD0"], "pivot": "base",
        "near": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 600, "card_scale": 2.2,
                 "solid_tris": 500, "drop_small": 0.01},
        "mid": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 150, "card_scale": 2.35,
                "solid_tris": 110, "drop_small": 0.3},
        "far": {"impostor": 256}, "mid_to": 66,
        "height": 9.3, "crown": 3.2, "scale": (0.9, 1.6), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.16, "height": 8.0},
        "count": (2500, 9000), "draw": (32, 600),
    },
    "fir_young": {
        "model": FIR, "objects": [f"{FIR}_c_LOD0"], "pivot": "base",
        "near": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 380, "card_scale": 2.2,
                 "solid_tris": 300, "drop_small": 0.01},
        "mid": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 120, "card_scale": 2.2,
                "solid_tris": 80, "drop_small": 0.05},
        "far": {"impostor": 256}, "mid_to": 66,
        "height": 6.2, "crown": 2.5, "scale": (0.75, 1.25), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.11, "height": 5.0},
        "count": (700, 5000), "draw": (32, 600),
    },
    "broadleaf": {
        "model": "tree_small_02", "objects": ["tree_small_02_LOD0"], "pivot": "base", "base_scale": 1.8,
        "near": {"cards": True, "clusters": 600, "card_scale": 2.0, "solid_tris": 700, "drop_small": 0.01},
        "mid": {"cards": True, "clusters": 160, "card_scale": 2.0, "solid_tris": 160, "drop_small": 0.05},
        "far": {"impostor": 256}, "mid_to": 75,
        "height": 8.6, "crown": 3.3, "scale": (0.85, 1.3), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.2, "height": 4.0},
        "count": (800, 5000), "draw": (35, 600),
    },
    "broadleaf_b": {
        # Its own leaves are drawn one by one on the texture: a card each made them a metre long.
        "model": "island_tree_02", "objects": ["island_tree_02_LOD0"], "pivot": "base", "base_scale": 2.0,
        "leaves": ("tree_small_02", "tree_small_02_LOD0"), "tint": [1.1, 1.0, 0.7],
        "near": {"cards": True, "clusters": 600, "card_scale": 2.0, "solid_tris": 700, "drop_small": 0.01},
        "mid": {"cards": True, "clusters": 160, "card_scale": 2.0, "solid_tris": 160, "drop_small": 0.05},
        "far": {"impostor": 256}, "mid_to": 75,
        "height": 7.2, "crown": 5.7, "scale": (0.85, 1.3), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.18, "height": 3.0},
        "count": (400, 4000), "draw": (35, 600),
    },
    # ---- undergrowth
    "bush": {
        # A shrub out of the broadleaf's leafy sprays. The bush models Poly Haven has are single leaves on bare twigs:
        # cut down to a thousand triangles they were a handful of dark shards.
        "model": "tree_small_02", "objects": ["tree_small_02_LOD0"], "pivot": "base", "dome": (0.95, 1.35),
        "tint": [1.0, 0.95, 0.8],
        "near": {"cards": True, "clusters": 280, "card_scale": 1.9, "solid_tris": 0},
        "mid": {"cards": True, "clusters": 110, "card_scale": 2.0, "solid_tris": 0, "grow": 1.15},
        "far": {"impostor": 128}, "mid_to": 60,
        "height": 1.6, "crown": 1.05, "scale": (0.7, 1.3), "tall": True, "solid": None,
        "count": (800, 6000), "draw": (30, 400),
    },
    "gorse": {
        "model": FIR, "objects": [f"{FIR}_c_LOD0"], "pivot": "base", "dome": (1.0, 1.3), "paint": "gorse",
        "near": {"cards": True, "rects": FIR_SPRAYS, "clusters": 300, "card_scale": 1.7, "solid_tris": 0},
        "mid": {"cards": True, "rects": FIR_SPRAYS, "clusters": 110, "card_scale": 1.9, "solid_tris": 0, "grow": 1.15},
        "far": {"impostor": 128}, "mid_to": 60,
        "height": 1.5, "crown": 1.15, "scale": (0.6, 1.35), "tall": True, "solid": None,
        "count": (300, 6000), "draw": (30, 400),
    },
    "hedge": {
        "model": "tree_small_02", "objects": ["tree_small_02_LOD0"], "pivot": "base", "box": (2.9, 0.9, 1.2),
        "tint": [0.9, 0.95, 0.7],
        "near": {"cards": True, "clusters": 300, "card_scale": 1.9, "solid_tris": 0},
        "mid": {"cards": True, "clusters": 110, "card_scale": 2.0, "solid_tris": 0, "grow": 1.15},
        "far": {"impostor": 128}, "mid_to": 60,
        "height": 1.9, "crown": 1.6, "scale": (0.9, 1.15), "tall": True, "solid": None,
        "count": (200, 1500), "draw": (30, 450),
    },
    "fern": {
        "model": "fern_02", "pivot": "middle",
        "objects": [["fern_02_b", [0.0, 0.0, 0.0]], ["fern_02_c", [0.7, 0.2, 2.0]]],
        "near": {"foliage_tris": 390},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.0, 1.0, 1.0]], "clusters": 1, "solid_tris": 0},
        "height": 0.43, "crown": 1.05, "scale": (0.9, 1.6), "tall": False, "solid": None,
        "count": (1500, 15000), "draw": (45, 70),
    },
    "flowers": {
        "model": "celandine_01", "pivot": "middle", "base_scale": 1.2,
        "objects": [["celandine_01_a_LOD0", [0.0, 0.0, 0.0]], ["celandine_01_b_LOD0", [0.3, 0.15, 1.0]],
                    ["celandine_01_e_LOD0", [-0.2, 0.25, 2.0]], ["celandine_01_d_LOD0", [0.1, -0.3, 3.0]]],
        "near": {"foliage_tris": 1200},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.0, 1.0, 1.0]], "clusters": 1, "solid_tris": 0},
        "height": 0.22, "crown": 0.55, "scale": (0.8, 1.5), "tall": False, "solid": None,
        "count": (100, 4000), "draw": (40, 60),
    },
    # ---- rocks and dead wood
    "rock_s": {
        "model": ROCKS, "objects": [_rock(9, 0, 0, 0, 1.0)], "paint": "pale", "pivot": "middle", "base_scale": 0.55, "sink": 0.2,
        "near": {"solid_tris": 260}, "far": {"solid_tris": 40},
        "height": 0.27, "crown": 0.45, "scale": (0.5, 1.4), "tall": False,
        "solid": {"shape": "ellipsoid", "radii": [0.42, 0.26, 0.27]},
        "count": (400, 6000), "draw": (40, 200),
    },
    "rock_m": {
        "model": ROCKS, "objects": [_rock(11, 0, 0, 0, 1.0)], "paint": "pale", "pivot": "middle", "sink": 0.22,
        "near": {"solid_tris": 800}, "far": {"solid_tris": 80},
        "height": 1.02, "crown": 1.1, "scale": (0.6, 1.4), "tall": False,
        "solid": {"shape": "ellipsoid", "radii": [0.95, 0.75, 1.0]},
        "count": (200, 3000), "draw": (60, 400),
    },
    "rock_l": {
        "model": ROCKS, "objects": [_rock(7, 0.0, 0.0, 0.0, 1.5), _rock(10, 1.5, 0.8, 0.5, 0.9, -0.1, 0.12, 1.0)],
        "pivot": "middle", "sink": 0.16, "paint": "pale",
        "near": {"solid_tris": 1500}, "far": {"solid_tris": 130},
        "height": 1.4, "crown": 2.7, "scale": (0.7, 1.5), "tall": True,
        "solid": {"shape": "ellipsoid", "radii": [2.0, 1.3, 1.4]},
        "count": (60, 1200), "draw": (80, 600),
    },
    "beach_rock": {
        "model": "coast_rocks_05", "objects": ["coast_rocks_05"], "pivot": "middle", "sink": 0.12,
        "near": {"solid_tris": 2000}, "far": {"solid_tris": 150},
        "height": 1.2, "crown": 2.2, "scale": (0.5, 1.4), "tall": True,
        "solid": {"shape": "ellipsoid", "radii": [2.0, 1.9, 1.2]},
        "count": (40, 900), "draw": (80, 600),
    },
    "outcrop": {
        # The bones of the hill: beds of one stone leaning the same way, half buried.
        "model": ROCKS, "pivot": "middle", "sink": 0.2, "paint": "pale",
        "objects": [_rock(11, 0.0, 0.0, 0.3, 2.1, 0.0, 0.16, 0.4), _rock(13, 2.2, 0.5, 0.1, 1.7, -0.15, 0.2, 0.4),
                    _rock(7, -2.3, -0.3, 0.4, 1.9, -0.25, 0.14, 0.4), _rock(10, 0.4, 1.9, 0.2, 1.5, -0.3, 0.22, 0.4),
                    _rock(12, -0.9, -1.8, 0.5, 1.35, -0.35, 0.16, 0.4), _rock(9, 3.3, -1.2, 0.8, 1.0, -0.2)],
        "near": {"solid_tris": 2600}, "far": {"solid_tris": 190},
        "height": 2.2, "crown": 3.9, "scale": (0.6, 1.35), "tall": True,
        "solid": {"shape": "ellipsoid", "radii": [3.3, 2.1, 2.2]},
        "count": (60, 900), "draw": (70, 600),
    },
    "wall": {
        "model": ROCKS, "objects": [_rock(9, 0, 0, 0, 1.0)], "paint": "pale",
        "stones": {"length": 2.5, "courses": 5, "height": 0.92, "width": 0.46, "cope": 0.2, "sink": 0.12, "try": 2},
        "near": {}, "far": {},
        "height": 1.05, "crown": 1.3, "scale": (0.95, 1.1), "tall": True,
        "solid": {"shape": "box", "size": [2.45, 0.5, 1.0]},
        "count": (100, 900), "draw": (40, 280),
    },
    "fallen_trunk": {
        "model": "dead_tree_trunk_02", "objects": [TRUNK], "pivot": "middle", "base_scale": 1.7,
        "sink": 0.16, "near": {"solid_tris": 1100}, "far": {"solid_tris": 70},
        "height": 1.5, "crown": 3.4, "scale": (0.6, 1.05), "tall": False,
        "solid": {"shape": "box", "size": [6.6, 0.75, 0.8]},
        "count": (40, 500), "draw": (50, 250),
    },
    "driftwood": {
        "model": "dead_tree_trunk_02", "objects": [TRUNK], "pivot": "middle", "base_scale": 0.75, "sink": 0.15,
        "near": {"solid_tris": 600}, "far": {"solid_tris": 60},
        "height": 0.67, "crown": 1.55, "scale": (0.7, 1.3), "tall": False,
        "solid": {"shape": "box", "size": [2.9, 0.33, 0.35]},
        "count": (30, 600), "draw": (50, 250),
    },
    "stump": {
        "model": "tree_stump_01", "objects": ["tree_stump_01"], "pivot": "middle", "sink": 0.2,
        "near": {"solid_tris": 700}, "far": {"solid_tris": 50},
        "height": 0.46, "crown": 0.9, "scale": (0.7, 1.3), "tall": False,
        "solid": {"shape": "cylinder", "radius": 0.45, "height": 0.45},
        "count": (100, 1500), "draw": (50, 250),
    },
}

# Only in Blender: the game draws its own grass (src/scene/worldGrass.ts), so this stands in for it beside the roads.
STAND_IN = {
    "dune_grass": {
        "model": "grass_medium_02", "pivot": "middle", "base_scale": 2.2,
        "objects": [["grass_medium_02_e", [0.0, 0.0, 0.0]], ["grass_medium_02_d", [0.5, 0.3, 1.5]],
                    ["grass_medium_02_c", [-0.4, 0.2, 3.0]]],
        "near": {"foliage_tris": 800},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.08, 1.0, 0.99]], "clusters": 1, "solid_tris": 0},
        "tint": [0.95, 0.85, 0.55],
        "height": 0.9, "crown": 1.45, "scale": (0.8, 1.4), "tall": False, "solid": None,
        "count": (500, 8000), "draw": (50, 90),
    },
    "grass": {
        "model": "grass_medium_02", "pivot": "middle", "base_scale": 1.5,
        "objects": [["grass_medium_02_e", [0.0, 0.0, 0.0]], ["grass_medium_02_d", [0.45, 0.2, 1.3]],
                    ["grass_medium_02_c", [-0.35, 0.3, 2.1]], ["grass_medium_02_e", [-0.2, -0.45, 0.7]],
                    ["grass_medium_02_d", [0.3, -0.35, 2.9]], ["grass_medium_02_b", [0.7, -0.15, 4.0]],
                    ["grass_medium_02_c", [-0.7, -0.1, 5.0]], ["grass_medium_02_e", [0.1, 0.6, 3.6]],
                    ["grass_medium_02_b", [-0.5, 0.65, 1.9]], ["grass_medium_02_d", [0.75, 0.5, 0.4]]],
        "near": {"foliage_tris": 1000},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.08, 1.0, 0.99]], "clusters": 1, "solid_tris": 0},
        "height": 0.6, "crown": 1.45, "scale": (0.7, 1.4), "tall": False, "solid": None,
        "count": (5000, 40000), "draw": (45, 70),
    },
}
