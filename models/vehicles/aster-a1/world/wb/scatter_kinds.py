"""The scatter kinds (world step 5): which Poly Haven model each is made from, how it is reduced to a near and a
far version, its size range, where it grows, and its collision shape for the physics (docs/TEST_DRIVE.md 4.7).

Pure data. Sizes are at scale 1 (a placement's scale multiplies them).

    model, objects   Poly Haven id and the objects taken from its glTF ([name, [dx, dy, yaw]] places one of
                     several objects in a patch)
    base_scale       baked into the source mesh (Poly Haven's broadleaf trees are 3-4.5 m saplings)
    near, far        reduction recipes, see scatter_assets.reduce_kind
    height           top of the mesh at scale 1, metres (measured from the reduced mesh)
    crown            widest reach of foliage or rock below 4.5 m at scale 1: the clearance it needs beside a road
    scale            placement scale range
    tall             blocks a driver's view (kept off the inside of bends and away from junctions)
    solid            collision shape at scale 1, or None (drive through it):
                     {"shape": "cylinder", "radius", "height"} trunk; {"shape": "ellipsoid", "radii": [a, b, c]}
                     rock (half sizes, rotated with the placement's yaw); {"shape": "box", "size": [x, y, z]}
    count            the planned range of placements (checked)
    draw             suggested distances: near version up to [0], far version up to [1] (metres), for step 7
"""

FIR = "fir_sapling_medium"
# The four big sprays on the fir's twig atlas (UV, tips toward +v).
FIR_SPRAYS = [[0.31, 0.22, 0.64, 0.60], [0.635, 0.17, 0.957, 0.546], [0.19, 0.69, 0.425, 0.956],
              [0.654, 0.63, 0.94, 0.96]]
# Leafy twigs on tree_small_02's leaf atlas: the far version's sprays.
TWIGS = [[0.41, 0.32, 0.87, 0.97], [0.0, 0.03, 0.41, 0.97]]

KINDS = {
    # ---- trees
    "fir": {
        "model": FIR, "objects": [f"{FIR}_a_LOD0"], "pivot": "base",
        "near": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 600, "card_scale": 2.2,
                 "solid_tris": 500, "drop_small": 0.01},
        "far": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 32, "card_scale": 1.6,
                "solid_tris": 16, "drop_small": 0.2},
        "height": 9.3, "crown": 3.2, "scale": (0.9, 1.6), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.16, "height": 8.0},
        "count": (2500, 9000), "draw": (60, 600),
    },
    "fir_young": {
        "model": FIR, "objects": [f"{FIR}_c_LOD0"], "pivot": "base",
        "near": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 380, "card_scale": 2.2,
                 "solid_tris": 300, "drop_small": 0.01},
        "far": {"cards": True, "style": "conifer", "rects": FIR_SPRAYS, "clusters": 26, "card_scale": 1.6,
                "solid_tris": 12, "drop_small": 0.2},
        "height": 6.2, "crown": 2.5, "scale": (0.75, 1.25), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.11, "height": 5.0},
        "count": (1000, 5000), "draw": (60, 600),
    },
    "broadleaf": {
        "model": "tree_small_02", "objects": ["tree_small_02_LOD0"], "pivot": "base", "base_scale": 1.8,
        "near": {"cards": True, "clusters": 600, "card_scale": 2.0, "solid_tris": 700, "drop_small": 0.01},
        "far": {"cards": True, "rects": TWIGS, "clusters": 30, "card_scale": 1.4, "solid_tris": 16, "drop_small": 0.2},
        "height": 8.6, "crown": 3.3, "scale": (0.85, 1.3), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.2, "height": 4.0},
        "count": (800, 5000), "draw": (60, 600),
    },
    "broadleaf_b": {
        "model": "island_tree_02", "objects": ["island_tree_02_LOD0"], "pivot": "base", "base_scale": 2.0,
        "near": {"cards": True, "clusters": 600, "card_scale": 2.0, "solid_tris": 700, "drop_small": 0.01},
        "far": {"hull": True, "rings": 4, "sides": 8, "top": 0.6, "trunk": 0.3, "wobble": 0.25, "colour": [0.08, 0.11, 0.03],
                # The underside rounds in (a flat one read as a floating disc at 60-300 m).
                "profile": [[0.0, 0.2], [0.1, 0.7], [0.3, 0.95], [0.5, 1.0], [0.78, 0.85], [0.93, 0.5], [1.0, 0.0]]},
        "height": 7.2, "crown": 5.7, "scale": (0.85, 1.3), "tall": True,
        "solid": {"shape": "cylinder", "radius": 0.18, "height": 3.0},
        "count": (400, 4000), "draw": (60, 600),
    },
    # ---- undergrowth
    "bush": {
        "model": "searsia_lucida", "objects": ["searsia_lucida_b_LOD0"], "pivot": "base", "base_scale": 1.0,
        "near": {"keep_tris": 1400, "piece_scale": 1.9, "solid_tris": 200, "drop_small": 0.05},
        "far": {"hull": True, "sides": 8, "trunk": 0.0, "wobble": 0.2, "colour": [0.1, 0.11, 0.055],
                "profile": [[0.0, 0.5], [0.2, 0.9], [0.5, 1.0], [0.78, 0.8], [0.93, 0.45], [1.0, 0.0]]},
        "height": 2.0, "crown": 0.8, "scale": (0.7, 1.3), "tall": True, "solid": None,
        "count": (800, 6000), "draw": (50, 300),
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
    "fern": {
        "model": "fern_02", "pivot": "middle",
        "objects": [["fern_02_b", [0.0, 0.0, 0.0]], ["fern_02_c", [0.7, 0.2, 2.0]]],
        "near": {"foliage_tris": 600},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.0, 1.0, 1.0]], "clusters": 1, "solid_tris": 0},
        "height": 0.43, "crown": 1.05, "scale": (0.9, 1.6), "tall": False, "solid": None,
        "count": (2000, 15000), "draw": (45, 70),
    },
    "flowers": {
        "model": "celandine_01", "pivot": "middle", "base_scale": 1.2,
        "objects": [["celandine_01_a_LOD0", [0.0, 0.0, 0.0]], ["celandine_01_b_LOD0", [0.3, 0.15, 1.0]],
                    ["celandine_01_e_LOD0", [-0.2, 0.25, 2.0]], ["celandine_01_d_LOD0", [0.1, -0.3, 3.0]]],
        "near": {"foliage_tris": 1200},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.0, 1.0, 1.0]], "clusters": 1, "solid_tris": 0},
        "height": 0.22, "crown": 0.55, "scale": (0.8, 1.5), "tall": False, "solid": None,
        "count": (1000, 12000), "draw": (40, 60),
    },
    "dune_grass": {
        "model": "grass_medium_02", "pivot": "middle", "base_scale": 2.2,
        "objects": [["grass_medium_02_e", [0.0, 0.0, 0.0]], ["grass_medium_02_d", [0.5, 0.3, 1.5]],
                    ["grass_medium_02_c", [-0.4, 0.2, 3.0]]],
        "near": {"foliage_tris": 1500},
        "far": {"cards": True, "style": "upright", "rects": [[0.0, 0.08, 1.0, 0.99]], "clusters": 1, "solid_tris": 0},
        "tint": [0.95, 0.85, 0.55],
        "height": 0.9, "crown": 1.45, "scale": (0.8, 1.4), "tall": False, "solid": None,
        "count": (500, 8000), "draw": (50, 90),
    },
    # ---- rocks and dead wood
    "rock_s": {
        "model": "rock_07", "objects": ["rock_07"], "pivot": "middle", "base_scale": 2.6, "sink": 0.15,
        "near": {"solid_tris": 500}, "far": {"solid_tris": 48},
        "height": 0.31, "crown": 0.45, "scale": (0.6, 1.4), "tall": False,
        "solid": {"shape": "ellipsoid", "radii": [0.22, 0.42, 0.31]},
        "count": (400, 4000), "draw": (40, 200),
    },
    "rock_m": {
        "model": "boulder_01", "objects": ["boulder_01"], "pivot": "middle", "sink": 0.15,
        "near": {"solid_tris": 1200}, "far": {"solid_tris": 90},
        "height": 0.85, "crown": 0.95, "scale": (0.7, 1.4), "tall": False,
        "solid": {"shape": "ellipsoid", "radii": [0.65, 0.9, 0.85]},
        "count": (200, 2500), "draw": (60, 400),
    },
    "rock_l": {
        "model": "namaqualand_boulder_02", "objects": ["boulder_02"], "pivot": "middle", "base_scale": 2.2,
        "sink": 0.15,
        "near": {"solid_tris": 1800}, "far": {"solid_tris": 140},
        "height": 1.65, "crown": 2.8, "scale": (0.7, 1.5), "tall": True,
        "solid": {"shape": "ellipsoid", "radii": [2.8, 1.4, 1.65]},
        "count": (80, 1200), "draw": (80, 600),
    },
    "beach_rock": {
        "model": "coast_rocks_05", "objects": ["coast_rocks_05"], "pivot": "middle", "sink": 0.12,
        "near": {"solid_tris": 2000}, "far": {"solid_tris": 150},
        "height": 1.2, "crown": 2.2, "scale": (0.5, 1.4), "tall": True,
        "solid": {"shape": "ellipsoid", "radii": [2.0, 1.9, 1.2]},
        "count": (40, 900), "draw": (80, 600),
    },
    "driftwood": {
        "model": "dead_tree_trunk", "objects": ["dead_tree_trunk"], "pivot": "middle", "sink": 0.1,
        "near": {"solid_tris": 700}, "far": {"solid_tris": 40},
        "height": 0.27, "crown": 1.55, "scale": (0.7, 1.3), "tall": False,
        "solid": {"shape": "box", "size": [3.05, 0.3, 0.27]},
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
