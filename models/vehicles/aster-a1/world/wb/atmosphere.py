"""Light and atmosphere (world step 6, docs/TEST_DRIVE.md 3.5 and 3.6): the sun, the sky, the fog, and ambient
occlusion baked onto the terrain. Called from land.sun_and_sky(), after the terrain mesh exists.

The same numbers drive the Blender renders and the browser: web_settings() is what the game reads (written to
export/atmosphere.json by write()), and the Blender scene is set up to show what the browser will show (a
compositor fog close to the browser's, the same sun, the same sky picture).

The sky is a photograph (sky.py), and the ambient light and the fog's colours are measured from it, so they agree.

Sun: late morning, 40° up, from the north-east (045°): a southern-hemisphere morning sun, chosen for the island's
shape. Looking from the yard up at the hill (north-west) it lights from the side, so the hill and the climb's
cuttings are modelled rather than flat; the switchbacks' legs run north-south down an east-facing slope, so their
banks catch it on one side and shade on the other. Shadows fall south-west, about 1.2 times an object's height.
"""

import math
import os
import time

import bpy
import numpy as np

from . import sky as sky_picture

# --- the numbers -------------------------------------------------------------------------------------------------

SUN = {
    "azimuth": 45.0,       # degrees clockwise from north that the light comes FROM
    "elevation": 40.0,     # degrees above the horizon (the sky picture's own sun, at 48, is brought down to it)
    "strength": 4.2,       # W/m² (Blender sun strength; same scale as three.js DirectionalLight intensity)
    "colour": (1.0, 0.93, 0.82),  # linear; a warm late-morning sun (about 4900 K)
    "angle": 0.6,          # degrees: the sun's disc, sets how soft shadow edges are
}
FOG = {
    # Air that thins with height, clear close by: hidden = 1 - exp(-(density * metres * thinning) ^ power), where
    # thinning is the mean over the line of sight of exp(-height / falloff). At sea level 14 % at 300 m, 31 % at
    # 600 m, 50 % at 1 km, 89 % at 2.5 km; from the summit the whole island stays readable.
    "density": 0.00078,
    "falloff": 70.0,
    "power": 1.25,
}
# AgX with one of Blender's own looks: plain AgX is flat and grey for a sunny day. Three.js has only the base curve, so
# the browser gets the look's numbers (from Blender's config.ocio) and adds them (worldSky.ts useLook): contrast round
# `pivot` in AgX's log space. Keep the two in step.
VIEW = {"transform": "AgX", "look": "AgX - Medium High Contrast", "exposure": 0.0, "gamma": 1.0}
LOOK = {"contrast": 1.2, "pivot": 0.4}
AO = {
    "enabled": True,       # numpy on the 1 m grid; about 2 s for the whole island
    "directions": 16,
    "distances": (1, 2, 3, 4, 6, 8, 11, 16, 22, 32, 45, 64),  # metres: ditches and banks up to valley sides
    "strength": 0.85,      # 0 = none, 1 = full; mixed into the terrain colour
    "floor": 0.35,         # darkest allowed
}

GROUND_ALBEDO = (0.14, 0.15, 0.08)  # the terrain's mean colour (grass, dirt, rock), for the ground bounce

_STATE = {}  # the baked AO grid, kept for write()


def sun_vector():
    """Unit vector from the ground towards the sun, build axes (X east, Y north, Z up)."""
    a, e = math.radians(SUN["azimuth"]), math.radians(SUN["elevation"])
    return (math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))


def to_gltf(v):
    """Build axes (X east, Y north, Z up) to glTF / three.js (X east, Y up, Z south)."""
    return (v[0], v[2], -v[1])


def light():
    """The sky's light, measured from its picture (sky.measured)."""
    return sky_picture.measured(SUN["azimuth"], SUN["elevation"])


def fog_colour():
    """The haze low in the sky, away from the sun."""
    return tuple(light()["haze"])


# --- Blender -----------------------------------------------------------------------------------------------------

def apply():
    """Everything: sun, sky, colour management, fog, baked AO. Returns the sun object."""
    from . import scene
    coll = scene.collection("WB_Light")
    sun = _sun(coll)
    _sky()
    _view()
    _fog()
    if AO["enabled"]:
        t = time.time()
        ao_terrain()
        print(f"[world]   terrain AO baked in {time.time() - t:.1f} s", flush=True)
    return sun


def _sun(coll):
    from mathutils import Vector
    light = bpy.data.lights.get("WB_Sun") or bpy.data.lights.new("WB_Sun", "SUN")
    light.energy = SUN["strength"]
    light.color = SUN["colour"]
    light.angle = math.radians(SUN["angle"])
    sun = bpy.data.objects.new("Sun", light)
    # A sun lamp shines along its -Z: point that away from the sun.
    sun.rotation_euler = (-Vector(sun_vector())).to_track_quat("-Z", "Y").to_euler()
    coll.objects.link(sun)
    return sun


def _sky():
    """The sky picture all round, the haze below the horizon (sky.py)."""
    world = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_WORLD":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_WORLD")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(sky_picture.make(SUN["azimuth"], SUN["elevation"])["panorama"], check_existing=True)
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def _view():
    vs = bpy.context.scene.view_settings
    vs.view_transform = VIEW["transform"]
    try:
        vs.look = VIEW["look"]
    except TypeError:
        vs.look = "None"
    vs.exposure = VIEW["exposure"]
    vs.gamma = VIEW["gamma"]


def _fog():
    """The browser's fog as a compositor pass on the depth, as if seen from 30 m up everywhere (a compositor has no
    heights) and in one colour. The sky (infinite depth) is left alone."""
    sc = bpy.context.scene
    for vl in sc.view_layers:
        vl.use_pass_z = True
    ng = bpy.data.node_groups.get("WB_Fog")
    if ng:
        bpy.data.node_groups.remove(ng)
    ng = bpy.data.node_groups.new("WB_Fog", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    rl = ng.nodes.new("CompositorNodeRLayers")
    out = ng.nodes.new("NodeGroupOutput")

    def math_node(op, a, b=None):
        n = ng.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                ng.links.new(v, n.inputs[i])
        return n.outputs[0]

    depth = rl.outputs["Depth"]
    x = math_node("MULTIPLY", depth, FOG["density"] * math.exp(-30.0 / FOG["falloff"]))
    x = math_node("POWER", x, FOG["power"])
    keep = math_node("EXPONENT", math_node("MULTIPLY", x, -1.0))
    fogged = math_node("SUBTRACT", 1.0, keep)
    solid = math_node("LESS_THAN", depth, 1.0e5)  # the background has a huge depth: not fogged
    fac = math_node("MULTIPLY", fogged, solid)
    col = ng.nodes.new("CompositorNodeRGB")
    col.outputs[0].default_value = (*fog_colour(), 1.0)
    mix = ng.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    ng.links.new(fac, mix.inputs[0])
    ng.links.new(rl.outputs["Image"], mix.inputs[6])
    ng.links.new(col.outputs[0], mix.inputs[7])
    ng.links.new(mix.outputs[2], out.inputs[0])
    sc.compositing_node_group = ng
    sc.render.use_compositing = True


# --- ambient occlusion -------------------------------------------------------------------------------------------

def _terrain_objects():
    return sorted((o for o in bpy.data.objects if o.name.startswith("Terrain_") and o.type == "MESH"),
                  key=lambda o: o.name)


def _grid_from_meshes(objs):
    """The height grid back from the terrain chunks (their vertices sit exactly on the 1 m grid)."""
    cos = []
    for o in objs:
        v = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", v)
        cos.append(v.reshape(-1, 3))
    allv = np.concatenate(cos)
    lo = float(allv[:, 0].min())
    cell = float(np.diff(np.unique(allv[:1000, 0])).min()) if len(np.unique(allv[:1000, 0])) > 1 else 1.0
    n = int(round((float(allv[:, 0].max()) - lo) / cell)) + 1
    h = np.zeros((n, n), np.float32)
    idx = []
    for v in cos:
        c = np.rint((v[:, 0] - lo) / cell).astype(int)
        r = np.rint((v[:, 1] - lo) / cell).astype(int)
        h[r, c] = v[:, 2]
        idx.append((r, c))
    return h, lo, cell, idx


def horizon_ao(h, cell=1.0, directions=None, distances=None):
    """Ambient occlusion of a height grid (rows south to north), horizon based: for each of `directions`
    azimuths, the highest elevation angle seen within `distances`, measured from the local slope (so an even
    slope is not occluded, only hollows, ditches, cuttings and the feet of banks are). Returns 0..1, 1 = open sky.
    Pure numpy: bilinear shifted copies of the grid (nearest-cell shifts leave contour-like stripes on slopes)."""
    directions = directions or AO["directions"]
    distances = distances or AO["distances"]
    h = h.astype(np.float32)
    n0, n1 = h.shape
    pad = int(max(distances) / cell) + 3
    hp = np.pad(h, pad, mode="edge")

    def at(fr, fc):
        """The grid moved by a fractional (rows, cols) offset, bilinear."""
        r0, c0 = math.floor(fr), math.floor(fc)
        tr, tc = fr - r0, fc - c0
        out = None
        for dr, dc, w in ((0, 0, (1 - tr) * (1 - tc)), (1, 0, tr * (1 - tc)), (0, 1, (1 - tr) * tc), (1, 1, tr * tc)):
            if w < 1e-6:
                continue
            part = hp[pad + r0 + dr:pad + r0 + dr + n0, pad + c0 + dc:pad + c0 + dc + n1] * np.float32(w)
            out = part if out is None else out + part
        return out

    gy, gx = np.gradient(h, cell)  # rows run north, columns east
    vis = np.zeros_like(h)
    for k in range(directions):
        a = 2 * math.pi * (k + 0.5) / directions
        ux, uy = math.sin(a), math.cos(a)  # east, north
        slope = gx * ux + gy * uy
        best = np.full_like(h, -1e9)
        for dist in distances:
            np.maximum(best, (at(dist * uy / cell, dist * ux / cell) - h) / dist, out=best)
        rel = np.arctan(best) - np.arctan(slope)
        vis += 1.0 - np.sin(np.clip(rel, 0.0, math.pi / 2))
    vis /= directions
    # A light 3 x 3 blur: the grid's own 1 m noise should not show as speckle.
    vp = np.pad(vis, 1, mode="edge")
    vis = sum(vp[1 + dr:1 + dr + n0, 1 + dc:1 + dc + n1] for dr in (-1, 0, 1) for dc in (-1, 0, 1)) / 9.0
    return vis.astype(np.float32)


def ao_terrain():
    """Bakes AO into each terrain chunk as a `wb_ao` colour attribute (one value per vertex, exported with the
    mesh as a vertex colour) and multiplies it into the terrain material's colour."""
    objs = _terrain_objects()
    if not objs:
        return None
    h, lo, cell, idx = _grid_from_meshes(objs)
    raw = horizon_ao(h, cell)
    ao = np.clip(1.0 - AO["strength"] * (1.0 - raw), AO["floor"], 1.0).astype(np.float32)
    _STATE.update(ao=ao, origin=lo, cell=cell)
    for o, (r, c) in zip(objs, idx):
        me = o.data
        old = me.color_attributes.get("wb_ao")
        if old:
            me.color_attributes.remove(old)
        a = ao[r, c]
        attr = me.color_attributes.new(name="wb_ao", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", np.column_stack([a, a, a, np.ones_like(a)]).astype(np.float32).ravel())
    for mat in {s.material for o in objs for s in o.material_slots if s.material}:
        _multiply_ao(mat)
    return ao


def _multiply_ao(mat):
    """Puts `colour * wb_ao` in front of the material's Base Color (once)."""
    nt = mat.node_tree
    if nt is None or nt.nodes.get("WB_AO"):
        return
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return
    base = bsdf.inputs["Base Color"]
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.name = "WB_AO"
    attr.attribute_name = "wb_ao"
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    if base.links:
        src = base.links[0].from_socket
        nt.links.remove(base.links[0])
        nt.links.new(src, mul.inputs[6])
    else:
        mul.inputs[6].default_value = base.default_value
    nt.links.new(attr.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], base)


# --- the browser -------------------------------------------------------------------------------------------------

def _srgb_hex(c):
    def enc(x):
        x = max(0.0, min(1.0, x))
        return 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055
    return "#" + "".join(f"{round(enc(x) * 255):02x}" for x in c)


def _norm(c):
    """A colour split into a 0..1 colour (largest channel 1) and an intensity."""
    m = max(c) or 1.0
    return [round(x / m, 4) for x in c], round(m, 4)


def web_settings():
    """What the browser needs to light the world like the Blender renders. Colours are linear Rec.709 (three.js
    working colour space); `hex` versions are sRGB-encoded for convenience. Directions are unit vectors pointing
    from the ground TOWARDS the sun, in both axis systems."""
    sun_b = sun_vector()
    sun_col, _ = _norm(SUN["colour"])
    sky = light()
    zen, horizon = sky["zenith"], sky["horizon"]
    amb = [e / math.pi for e in sky["irradiance"]]
    sky_col, sky_l = _norm(amb)
    # Light bounced up from the ground: albedo times what falls on it (sun on the flat plus the sky), over pi.
    e = SUN["strength"] * sun_vector()[2]
    bounce = [GROUND_ALBEDO[i] * (e * SUN["colour"][i] + math.pi * amb[i]) / math.pi for i in range(3)]
    ground_col, ground_l = _norm(bounce)
    return {
        "note": "World step 6 (wb/atmosphere.py). Linear colours; build axes X east Y north Z up, glTF X east Y up Z south.",
        "sun": {
            "direction_build": [round(x, 5) for x in sun_b],
            "direction_gltf": [round(x, 5) for x in to_gltf(sun_b)],
            "azimuth_deg": SUN["azimuth"], "elevation_deg": SUN["elevation"],
            "colour": sun_col, "colour_hex": _srgb_hex(sun_col),
            # Blender sun strength in W/m²; three.js (physically based lights, r155+) DirectionalLight.intensity
            # uses the same scale, so this goes in as is.
            "intensity": SUN["strength"],
            "angular_diameter_deg": SUN["angle"],
            "shadow": {"frustum_m": 60.0, "follow": "car", "map_size": 2048, "bias": -0.0004, "normal_bias": 0.03},
        },
        "ambient": {
            # Sky light as a three.js HemisphereLight(sky, ground, intensity) (physically based lights, r155+).
            # Its irradiance is colour * intensity, which under a sky of radiance L must be pi * L: so the colours
            # are normalised to the sky's brightest channel and intensity = pi * that channel. The ground colour
            # is the light bounced up off the terrain, on the same scale.
            "type": "hemisphere",
            "sky": sky_col, "sky_hex": _srgb_hex(sky_col),
            "ground": [round(c * ground_l / sky_l, 4) for c in ground_col],
            "intensity": round(math.pi * sky_l, 4),
            "sky_radiance": [round(x, 4) for x in amb],
        },
        "sky": {
            # The picture (sky.py): the upper half of the sky, bearing (0 = north, clockwise) across, height 90 to 0
            # degrees down; radiance = range * value ^ gamma. The game draws the sun's disc itself.
            "file": "sky.webp", "half": "sky_half.webp", "range": sky_picture.RANGE, "gamma": sky_picture.GAMMA,
            "source": sky["source"],
            # What shows until it has loaded: a gradient by elevation in degrees, radiance values.
            "stops": [
                {"elevation_deg": 0.0, "colour": [round(x, 4) for x in fog_colour()]},
                {"elevation_deg": sky_picture.HAZE_TOP, "colour": [round(x, 4) for x in horizon]},
                {"elevation_deg": 90.0, "colour": [round(x, 4) for x in zen]},
            ],
            "below_horizon": [round(x, 4) for x in fog_colour()],
            "curve": "smoothstep between the first two stops; between the last two, by sin(elevation) ^ 0.5",
        },
        "fog": {
            "density": FOG["density"], "falloff_m": FOG["falloff"], "power": FOG["power"],
            "colour": [round(x, 4) for x in fog_colour()], "colour_sunward": sky["haze_sunward"],
            "sunward_power": sky_picture.HAZE_POWER,
            "note": "hidden = 1 - exp(-(density * metres * mean of exp(-height / falloff_m) along the sight line) ^ "
                    "power); colour mixed towards colour_sunward by ((1 + cos(bearing - the sun's)) / 2) ^ "
                    "sunward_power, as the sky's lowest degrees are. Radiance: before tone mapping",
        },
        "tone_mapping": {"operator": "AgX", "three": "THREE.AgXToneMapping", "exposure": 2 ** VIEW["exposure"],
                         "blender_look": VIEW["look"], "look": LOOK, "output": "sRGB"},
        "ambient_occlusion": {
            "file": "island.png, channel A (island_map.py)",
            "use": "terrain only: multiply into its base colour (as the Blender material does)",
            "strength": AO["strength"], "floor": AO["floor"],
        },
    }


def write(out_dir):
    """export/atmosphere.json (web_settings()) and the sky's two pictures. Returns {file name: bytes}."""
    import json
    import shutil
    os.makedirs(out_dir, exist_ok=True)
    names = ["atmosphere.json"]
    with open(os.path.join(out_dir, "atmosphere.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(web_settings(), f, indent=1)
    if os.path.exists(os.path.join(out_dir, "ao.png")):  # from before the island map took it in
        os.remove(os.path.join(out_dir, "ao.png"))
    pictures = sky_picture.make(SUN["azimuth"], SUN["elevation"])
    for key, name in (("full", "sky.webp"), ("half", "sky_half.webp")):
        shutil.copyfile(pictures[key], os.path.join(out_dir, name))
        names.append(name)
    return {n: os.path.getsize(os.path.join(out_dir, n)) for n in names}
