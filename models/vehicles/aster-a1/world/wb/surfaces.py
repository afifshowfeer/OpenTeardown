"""Ground surfaces: what the tyres feel (docs/TEST_DRIVE.md section 3.3) and what each looks like.

`id` is what the exported surface map stores. `texture` is a Poly Haven asset (CC0). Pure data, no bpy.
"""

SURFACES = {
    # name:            id  peak  slide  rolling  Poly Haven texture
    "asphalt":        {"id": 1, "peak": 1.00, "slide": 0.75, "rolling": 0.012, "texture": "clean_asphalt"},
    "asphalt_worn":   {"id": 2, "peak": 0.95, "slide": 0.72, "rolling": 0.013, "texture": "asphalt_02"},
    "concrete":       {"id": 3, "peak": 0.95, "slide": 0.70, "rolling": 0.011, "texture": "concrete_floor_01"},
    "broken_asphalt": {"id": 4, "peak": 0.90, "slide": 0.70, "rolling": 0.016, "texture": "road_damaged_2"},
    "gravel":         {"id": 5, "peak": 0.60, "slide": 0.50, "rolling": 0.030, "texture": "gravel_road"},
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
# asphalt samples are lighter and glossier than a road's worn binder (albedo about 0.1).
TONE = {
    "asphalt": (0.42, 0.18), "asphalt_worn": (0.55, 0.12), "broken_asphalt": (0.75, 0.0), "concrete": (0.8, 0.1),
    "pavement": (0.7, 0.0), "gravel": (0.9, 0.0), "dirt": (0.9, 0.0),
}

# The terrain layers' colour correction (linear multiply, per channel). Poly Haven's sand_03 reads grey-brown,
# grass_ground dry and brown, forrest_ground_01 grey-white on this island. Measured in the game (step 8e): mean
# linear albedo sand (0.15, 0.12, 0.08) -> (0.44, 0.32, 0.17), grass (0.16, 0.12, 0.05) -> (0.10, 0.13, 0.035),
# forest floor (0.29, 0.25, 0.12) -> (0.21, 0.17, 0.07). Applied in Blender's terrain material, in the exported
# ground textures and in the albedo the chunks' far colours blend, so the game needs no tint of its own.
TINT = {"sand": (2.9, 2.75, 2.2), "grass": (0.63, 1.09, 0.71), "forest": (0.7, 0.68, 0.6)}

# What a road's shoulder is made of, by the road's surface.
SHOULDER = {"asphalt": "gravel", "asphalt_worn": "gravel", "broken_asphalt": "dirt", "gravel": "dirt", "dirt": "dirt"}
