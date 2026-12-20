"""Ground surfaces: what the tyres feel (docs/TEST_DRIVE.md section 3.3) and what each looks like.

`id` is what the exported surface map stores. `texture` is a Poly Haven asset (CC0). Pure data, no bpy.
"""

SURFACES = {
    # name:            id  peak  slide  rolling  Poly Haven texture
    "asphalt":        {"id": 1, "peak": 1.00, "slide": 0.75, "rolling": 0.012, "texture": "asphalt_pit_lane"},
    "asphalt_worn":   {"id": 2, "peak": 0.95, "slide": 0.72, "rolling": 0.013, "texture": "asphalt_02"},
    "concrete":       {"id": 3, "peak": 0.95, "slide": 0.70, "rolling": 0.011, "texture": "concrete_floor_01"},
    "broken_asphalt": {"id": 4, "peak": 0.90, "slide": 0.70, "rolling": 0.016, "texture": "road_damaged_2"},
    "gravel":         {"id": 5, "peak": 0.60, "slide": 0.50, "rolling": 0.030, "texture": "rock_ground_02"},
    "dirt":           {"id": 6, "peak": 0.70, "slide": 0.55, "rolling": 0.025, "texture": "dirt"},
    "mud":            {"id": 7, "peak": 0.35, "slide": 0.30, "rolling": 0.080, "texture": "brown_mud_03"},
    "grass":          {"id": 8, "peak": 0.50, "slide": 0.40, "rolling": 0.050, "texture": "grass_ground"},
    "forest":         {"id": 9, "peak": 0.50, "slide": 0.40, "rolling": 0.055, "texture": "forrest_ground_01"},
    "rock":           {"id": 10, "peak": 0.80, "slide": 0.60, "rolling": 0.012, "texture": "rock_face_03"},
    "sand":           {"id": 11, "peak": 0.45, "slide": 0.40, "rolling": 0.120, "texture": "sand_03"},
    "pavement":       {"id": 12, "peak": 0.90, "slide": 0.70, "rolling": 0.012, "texture": "concrete_pavement_03"},
    # An escape lane's loose gravel bed (zone 7); rolling resistance rises with depth (see the arrester_bed feature).
    "arrester_gravel": {"id": 14, "peak": 0.55, "slide": 0.45, "rolling": 0.25, "texture": "gravel_floor"},
    "water":          {"id": 13, "peak": 0.0, "slide": 0.0, "rolling": 1.0, "texture": None},
}

BY_ID = {v["id"]: k for k, v in SURFACES.items()}

# How each texture is adjusted to look like the real surface: colour scale and roughness added. Poly Haven's
# asphalt samples are glossier than a road's worn binder. The ground's own layers get their colour from GROUND.
TONE = {"asphalt": (1.0, 0.18), "asphalt_worn": (1.0, 0.12), "broken_asphalt": (0.75, 0.0), "concrete": (0.8, 0.1),
        "pavement": (0.7, 0.0)}

# What the ground is made of: the layers of the game's two texture arrays, in this order (src/scene/worldGround.ts), and
# of Blender's terrain material. Each Poly Haven texture is graded: `saturation` towards its own brightness, then scaled so
# its mean colour is `mean` (linear). The samples read wrong on this island otherwise (sand damp and grey, grass
# brown, rock and gravel orange). `relief` is the depth of the texture's bumps in metres, `rough` is added to its roughness.
GROUND = {
    "grass":    {"texture": "grass_ground", "saturation": 1.0, "mean": (0.100, 0.130, 0.035), "relief": 0.030, "rough": 0.0},
    "forest":   {"texture": "forrest_ground_01", "saturation": 0.8, "mean": (0.140, 0.108, 0.060), "relief": 0.030, "rough": 0.0},
    "soil":     {"texture": "dirt", "saturation": 0.9, "mean": (0.128, 0.092, 0.057), "relief": 0.020, "rough": 0.0},
    "pebbles":  {"texture": "forest_ground_04", "saturation": 0.9, "mean": (0.158, 0.120, 0.078), "relief": 0.040, "rough": 0.0},
    "scree":    {"texture": "rocks_ground_01", "saturation": 0.75, "mean": (0.215, 0.187, 0.150), "relief": 0.080, "rough": 0.0},
    "rock":     {"texture": "rock_face_03", "saturation": 0.6, "mean": (0.212, 0.167, 0.124), "relief": 0.100, "rough": 0.0},
    "sand":     {"texture": "sand_03", "saturation": 1.0, "mean": (0.440, 0.320, 0.170), "relief": 0.012, "rough": 0.0},
    "asphalt":  {"texture": "asphalt_pit_lane", "saturation": 0.5, "mean": (0.066, 0.065, 0.063), "relief": 0.004, "rough": 0.18},
    "worn":     {"texture": "asphalt_02", "saturation": 0.8, "mean": (0.094, 0.091, 0.085), "relief": 0.010, "rough": 0.12},
    "gravel":   {"texture": "rock_ground_02", "saturation": 0.6, "mean": (0.190, 0.156, 0.114), "relief": 0.035, "rough": 0.0},
    "mud":      {"texture": "brown_mud_03", "saturation": 1.0, "mean": (0.048, 0.034, 0.021), "relief": 0.030, "rough": -0.12},
}
# The layer a surface shows.
LAYER = {"grass": "grass", "forest": "forest", "dirt": "soil", "sand": "sand", "rock": "rock", "gravel": "gravel",
         "asphalt": "asphalt", "asphalt_worn": "worn", "mud": "mud"}

# Blender materials drawn by the game's ground shader (bake.py `_ground`): (layer, brightness).
PIECES = {
    "WB_asphalt": ("asphalt", 1.0), "WB_asphalt_worn": ("worn", 1.0), "WB_gravel": ("gravel", 1.0), "WB_dirt": ("soil", 1.0),
    "WB_mud": ("mud", 1.0), "WB_forest_mud": ("mud", 1.0), "WB_mt_arrester_gravel": ("gravel", 1.3),
    "WB_rock_garden_dirt": ("soil", 1.0), "WB_rock_garden_shoulder": ("soil", 1.0),
    "WB_potholes_lane": ("worn", 1.0), "WB_potholes_shoulder": ("soil", 1.0),
    "WB_potholes_wall": ("worn", 1.0), "WB_potholes_floor": ("worn", 1.0), "WB_potholes_patch": ("asphalt", 0.8),
    "WB_potholes_crack": ("worn", 1.0), "WB_potholes_tar": ("asphalt", 1.0),
    "WB_rock_garden_rock": ("rock", 0.85),
}
# Of those, what stands up off the ground keeps a mesh of its own: it casts a shadow.
STANDING = ("WB_rock_garden_rock",)
# The roads that are more than a surface (revamp, phase 5): drawn with the shader's full account of ruts, water, broken edges
# and worn rock, from one more attribute (bake_ground.py _DETAIL). By the start of their objects' names.
ROUGH = ("Road_rock_garden", "Road_forest_trail", "Forest_TrailDetail", "Road_pothole_lane", "Potholes_")

# What a road's shoulder is made of, by the road's surface.
SHOULDER = {"asphalt": "gravel", "asphalt_worn": "gravel", "broken_asphalt": "dirt", "gravel": "dirt", "dirt": "dirt"}
