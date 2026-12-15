"""The island, as data: junctions, roads, zones. docs/TEST_DRIVE.md section 3 is the design this follows.

World axes (Blender): X east, Y north, Z up, metres; sea level is Z = 0. The island spans about ±560 m.
Heights of junctions are fixed here; a None height is worked out from the road that arrives there.
"""

# Island outline: a rounded square, half-size and corner radius, with the coast pushed in and out by noise.
ISLAND = {"half": 560.0, "corner": 300.0, "coast_noise": 55.0, "shelf": 60.0, "sea_floor": -9.0}
WORLD_HALF = 760.0  # the terrain mesh reaches this far, so the sea floor shows past the coast
SEED = 1973

# Junctions: name -> (x, y, height or None).
NODES = {
    # Workshop yard: 60 x 40 m of concrete at 10 m, its gates on each side.
    "yard_N": (0.0, -40.0, 10.0),
    "yard_E": (30.0, -55.0, 10.0),
    "yard_SE": (18.0, -80.0, 10.0),
    "yard_SW": (-15.0, -80.0, 10.0),
    "yard_W": (-30.0, -62.0, 10.0),
    # Summit lookout, 140 m.
    "summit": (-330.0, 400.0, 140.0),
    "switch_top": (-300.0, 430.0, None),
    "switch_bottom": (None, None, None),  # placed by the switchback generator
    "descent_end": (-500.0, -15.0, None),
    # The rock garden sits on a shelf part-way down the west side.
    "rock_end": (-385.0, -45.0, 22.0),
    # Town: a square of streets, junctions at its corners.
    "town_NW": (-440.0, -270.0, 6.0),
    "town_NE": (-320.0, -270.0, 6.0),
    "town_SW": (-440.0, -390.0, 5.0),
    "town_SE": (-320.0, -390.0, 5.0),
    # Long straight along the south coast, 1 km, dead flat.
    "straight_W": (-500.0, -480.0, 4.0),
    "straight_E": (500.0, -480.0, 4.0),
    # Skid pad: an 80 m circle at 6 m.
    "pad_S": (300.0, -330.0, 6.0),
    "pad_W": (255.0, -285.0, 6.0),
}

# Road kinds set the cross-section: width (m), camber (fall to each side), shoulder (m).
KINDS = {
    "road": {"width": 6.5, "camber": 0.02, "shoulder": 1.0},
    "mountain": {"width": 6.0, "camber": 0.025, "shoulder": 0.8},
    # A street's "shoulder" is its kerb and pavement: the ground stays clear of them.
    "street": {"width": 7.0, "camber": 0.02, "shoulder": 2.6, "verge": 0.08},
    "lane": {"width": 4.5, "camber": 0.02, "shoulder": 0.6},
    "track": {"width": 4.5, "camber": 0.03, "shoulder": 0.5},
    "straight": {"width": 8.0, "camber": 0.015, "shoulder": 1.5},
}

# Roads, each from one junction to another.
#  via:     control points between the two ends (a smooth curve passes through them all)
#  profile: ("grades", [(length, grade), ...]) from the start's height, a None length taking the rest;
#           ("fit",) a smooth blend between the ends' heights; ("flat",) the start's height throughout.
ROADS = [
    {
        "name": "hill_climb", "zone": 5, "kind": "mountain", "surface": "asphalt",
        "from": "yard_N", "to": "summit",
        "via": [(8, 40), (60, 100), (120, 170), (130, 250), (70, 305), (-20, 315), (-100, 280), (-170, 225),
                (-235, 200), (-285, 240), (-300, 300), (-322, 345), (-333, 378)],
        # 8 % rising to 22 %, the steepest part near the top; then an easier run-in to the lookout, its grade
        # whatever is left to reach the summit's height.
        "profile": ("grades", [(260, 0.08), (250, 0.12), (220, 0.16), (170, 0.22), (None, None)]),
    },
    {
        "name": "switchbacks_link", "zone": 6, "kind": "mountain", "surface": "asphalt",
        "from": "summit", "to": "switch_top", "via": [(-315, 418)], "profile": ("grades", [(None, -0.05)]),
    },
    {
        "name": "switchbacks", "zone": 6, "kind": "mountain", "surface": "asphalt",
        "from": "switch_top", "to": "switch_bottom",
        # Eight legs of 40 m running north and south, seven hairpins of 12 m radius stepping east.
        "generate": {"switchbacks": {"along": (0, 1), "across": (1, 0), "legs": 8, "leg_length": 40.0, "radius": 12.0}},
        # Legs 13 % down, hairpins 7 % (the inside of a hairpin is far steeper than its centreline).
        "profile": ("switchbacks", {"leg": -0.13, "hairpin": -0.07}),
    },
    {
        "name": "forest_trail", "zone": 8, "kind": "track", "surface": "gravel",
        "from": "switch_bottom", "to": "yard_E",
        "via": [(-95, 405), (-20, 430), (60, 470), (150, 485), (240, 445), (320, 405), (400, 345), (440, 255),
                (400, 170), (340, 105), (270, 55), (180, 15), (100, -25), (60, -50)],
        "profile": ("fit",),
    },
    {
        "name": "ridge_descent", "zone": 7, "kind": "mountain", "surface": "asphalt",
        "from": "summit", "to": "descent_end",
        "via": [(-370, 445), (-430, 472), (-495, 460), (-525, 400), (-520, 320), (-480, 265), (-420, 250),
                (-385, 205), (-410, 150), (-480, 135), (-520, 80), (-525, 25)],
        # A gentle run-in, then 14 % all the way down.
        "profile": ("grades", [(80, -0.06), (None, -0.14)]),
    },
    {
        "name": "rock_garden", "zone": 4, "kind": "track", "surface": "dirt",
        "from": "descent_end", "to": "rock_end", "via": [], "profile": ("fit",),
    },
    {
        "name": "west_link", "zone": None, "kind": "road", "surface": "asphalt",
        "from": "yard_W", "to": "rock_end", "via": [(-120, -45), (-230, -15), (-330, -20)], "profile": ("fit",),
    },
    {
        "name": "pothole_lane", "zone": 3, "kind": "lane", "surface": "broken_asphalt",
        "from": "rock_end", "to": "town_NW", "via": [(-370, -110), (-395, -175), (-440, -215)], "profile": ("fit",),
    },
    {"name": "town_north", "zone": 9, "kind": "street", "surface": "asphalt", "from": "town_NW", "to": "town_NE", "via": [], "profile": ("fit",)},
    {"name": "town_south", "zone": 9, "kind": "street", "surface": "asphalt", "from": "town_SW", "to": "town_SE", "via": [], "profile": ("fit",)},
    {"name": "town_west", "zone": 9, "kind": "street", "surface": "asphalt", "from": "town_NW", "to": "town_SW", "via": [], "profile": ("fit",)},
    {"name": "town_east", "zone": 9, "kind": "street", "surface": "asphalt", "from": "town_NE", "to": "town_SE", "via": [], "profile": ("fit",)},
    {
        "name": "town_link", "zone": None, "kind": "road", "surface": "asphalt",
        "from": "town_NE", "to": "yard_SW", "via": [(-250, -245), (-130, -190), (-45, -135)], "profile": ("fit",),
    },
    {
        "name": "straight_link_W", "zone": None, "kind": "road", "surface": "asphalt",
        "from": "town_SW", "to": "straight_W", "via": [(-455, -440)], "profile": ("fit",),
    },
    {"name": "long_straight", "zone": 10, "kind": "straight", "surface": "asphalt", "from": "straight_W", "to": "straight_E", "via": [], "profile": ("flat",)},
    {
        "name": "straight_link_E", "zone": None, "kind": "road", "surface": "asphalt",
        "from": "straight_E", "to": "pad_S", "via": [(535, -440), (490, -375), (395, -345)], "profile": ("fit",),
    },
    {
        "name": "slalom", "zone": 2, "kind": "road", "surface": "asphalt",
        "from": "pad_W", "to": "yard_SE", "via": [(200, -250), (60, -190), (25, -130)], "profile": ("fit",),
    },
]

# Areas where the land itself is levelled before the roads are laid (no surface is drawn): the town sits on
# flat ground, not in a dip with banks up to its pavements. Height at the centre, a gentle fall (metres per metre
# east and north, so rain drains as the streets do), size, and how far the land takes to blend back.
FLATS = [
    {"name": "town", "centre": (-380.0, -330.0), "rect": (220.0, 220.0), "z": 5.5, "fall": (0.0, 1 / 120),
     "falloff": 60.0},
]

# Flat areas: (name, zone, surface, centre x, y, height, shape, size).
PADS = [
    {"name": "workshop_yard", "zone": 1, "surface": "concrete", "centre": (0.0, -60.0), "z": 10.0, "rect": (60.0, 40.0)},
    {"name": "skid_pad", "zone": 2, "surface": "asphalt", "centre": (300.0, -285.0), "z": 6.0, "circle": 45.0},
]
