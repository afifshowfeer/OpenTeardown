"""Light and atmosphere (world step 6, docs/TEST_DRIVE.md 3.5 and 3.6): the sun, the sky, the fog, and ambient
occlusion baked onto the terrain. Called from land.sun_and_sky(), after the terrain mesh exists.

The same numbers drive the Blender renders and the browser: web_settings() is what the game reads (written to
export/atmosphere.json by write()), and the Blender scene is set up to show what the browser will show (a
compositor fog with the browser's formula, the same sun, a sky clamped at the horizon to the fog colour).

Sun: late morning, 34° up, from the north-east (045°): a southern-hemisphere morning sun, chosen for the island's
shape. Looking from the yard up at the hill (north-west) it lights from the side, so the hill and the climb's
cuttings are modelled rather than flat; the switchbacks' legs run north-south down an east-facing slope, so their
banks catch it on one side and shade on the other. Shadows fall south-west, about 1.5 times an object's height.
"""

import math
import os
import time

import bpy
import numpy as np

# --- the numbers -------------------------------------------------------------------------------------------------

SUN = {
    "azimuth": 45.0,       # degrees clockwise from north that the light comes FROM
    "elevation": 34.0,     # degrees above the horizon
    "strength": 3.0,       # W/m² (Blender sun strength; same scale as three.js DirectionalLight intensity)
    "colour": (1.0, 0.95, 0.88),  # linear; a slightly warm late-morning sun (about 5200 K)
    "angle": 0.6,          # degrees: the sun's disc, sets how soft shadow edges are
}
SKY = {
    "strength": 0.08,      # the sky texture is far too bright for a 3.0 sun; at 0.08 the shade gets about 40 % of the
                           # light a sunlit flat gets (a clear day), so slopes read; 0.12 left the hill flat
    "air_density": 1.0,
    "aerosol_density": 1.0,
    "horizon_blend": 5.0,  # degrees above the horizon over which the sky fades into the fog colour
}
FOG = {
    # Browser fog: THREE.FogExp2(colour, density): fogged = 1 - exp(-(density * depth)^2), depth along the view.
    # 0.0016 gives 21 % at 300 m, 60 % at 600 m (the draw distance), 81 % at 800 m, 92 % at 1 km.
    "density": 0.0016,
    # The same curve as linear THREE.Fog (TEST_DRIVE.md 3.5's "300 m to 800 m"): equal at 600 m.
    "near": 300.0,
    "far": 800.0,
}
# Base AgX (no look): three.js AgXToneMapping is the base curve, so the renders and the browser agree.
VIEW = {"transform": "AgX", "look": "None", "exposure": 0.0, "gamma": 1.0}
AO = {
    "enabled": True,       # numpy on the 1 m grid; about 2 s for the whole island
    "directions": 16,
    "distances": (1, 2, 3, 4, 6, 8, 11, 16, 22, 32, 45, 64),  # metres: ditches and banks up to valley sides
    "strength": 0.85,      # 0 = none, 1 = full; mixed into the terrain colour
    "floor": 0.35,         # darkest allowed
}

# Measured by measure_sky() (a Cycles panorama of the sky texture with SUN and SKY above, times SKY strength);
# linear Rec.709 radiance. Re-run it after changing the sun or sky:
#   blender -b --factory-startup --python-expr "import sys; sys.path.insert(0, r'<world>'); from wb import atmosphere; atmosphere.measure_sky()"
SKY_MEASURED = {
    "zenith": (0.081, 0.163, 0.333),
    "horizon": (0.968, 1.174, 1.216),
    "ambient": (0.183, 0.314, 0.547),   # cosine-weighted mean over the upper hemisphere (what lights the ground)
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


def fog_colour():
    """The fog is the horizon sky, a little darker and bluer than its mean (which the sun's side brightens), so
    distant hills turn pale blue-grey rather than white. The sky is blended into it at the horizon (_sky())."""
    return tuple(round(c * k, 4) for c, k in zip(SKY_MEASURED["horizon"], (0.72, 0.76, 0.80)))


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


def _sky(blend=True):
    world = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_WORLD":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_WORLD")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    # Sky models are named differently between Blender versions: take whichever this one has.
    kinds = [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items]
    for want in ("MULTIPLE_SCATTERING", "NISHITA", "HOSEK_WILKIE", "PREETHAM"):
        if want in kinds:
            sky.sky_type = want
            break
    # The sun lamp lights the scene; the sky gives only its colour and soft light, without a second sun.
    if hasattr(sky, "sun_disc"):
        sky.sun_disc = False
    # sun_rotation is a compass bearing (0 = north, 90° = east), checked with a panorama render.
    for attr, value in (("sun_elevation", math.radians(SUN["elevation"])), ("sun_rotation", math.radians(SUN["azimuth"])),
                        ("air_density", SKY["air_density"]), ("aerosol_density", SKY["aerosol_density"])):
        if hasattr(sky, attr):
            setattr(sky, attr, value)
    # Below the horizon the sky model turns dark; the browser shows fog there, so look along the horizon instead.
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    clamp = nt.nodes.new("ShaderNodeMath")
    clamp.operation = "MAXIMUM"
    clamp.inputs[1].default_value = 0.002
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs[0], comb.inputs[0])
    nt.links.new(sep.outputs[1], comb.inputs[1])
    nt.links.new(sep.outputs[2], clamp.inputs[0])
    nt.links.new(clamp.outputs[0], comb.inputs[2])
    nt.links.new(comb.outputs[0], sky.inputs["Vector"])
    # Near the horizon the sky turns into the fog colour, all the way round: the browser's fog has one colour,
    # and this is what lets fogged land and sea meet the sky without a seam.
    near = nt.nodes.new("ShaderNodeMapRange")
    near.inputs["From Min"].default_value = 0.0
    near.inputs["From Max"].default_value = math.sin(math.radians(SKY["horizon_blend"]))
    near.interpolation_type = "SMOOTHSTEP"
    nt.links.new(sep.outputs[2], near.inputs["Value"])
    fog = nt.nodes.new("ShaderNodeMix")
    fog.data_type = "RGBA"
    nt.links.new(near.outputs["Result"], fog.inputs[0])
    fog.inputs[6].default_value = (*[c / SKY["strength"] for c in fog_colour()], 1.0)
    nt.links.new(sky.outputs["Color"], fog.inputs[7])
    nt.links.new(fog.outputs[2] if blend else sky.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = SKY["strength"]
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
    """The browser's FogExp2 as a compositor pass on the depth, so renders show what the game will. The sky
    (infinite depth) is left alone, as the browser's sky dome is drawn without fog."""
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
    x = math_node("MULTIPLY", depth, FOG["density"])
    x = math_node("MULTIPLY", x, x)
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
    zen, horizon, amb = SKY_MEASURED["zenith"], SKY_MEASURED["horizon"], SKY_MEASURED["ambient"]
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
            # A gradient dome drawn without fog (fog: false), unlit, tone mapped like everything else. Stops by
            # elevation in degrees, radiance values; at and below the horizon it is the fog colour, which is what
            # lets fogged land and sea meet the sky without a seam (the Blender sky does the same).
            "stops": [
                {"elevation_deg": 0.0, "colour": [round(x, 4) for x in fog_colour()]},
                {"elevation_deg": SKY["horizon_blend"], "colour": [round(x, 4) for x in horizon]},
                {"elevation_deg": 90.0, "colour": [round(x, 4) for x in zen]},
            ],
            "below_horizon": [round(x, 4) for x in fog_colour()],
            "curve": "smoothstep between the first two stops; between the last two, by sin(elevation) ^ 0.5",
        },
        "fog": {
            "type": "exp2", "density": FOG["density"], "three": "new THREE.FogExp2(colour, density)",
            "colour": [round(x, 4) for x in fog_colour()], "colour_hex": _srgb_hex(fog_colour()),
            "fogged_at_m": {str(d): round(1 - math.exp(-(FOG["density"] * d) ** 2), 3) for d in (100, 300, 600, 800, 1000)},
            "linear_alternative": {"near": FOG["near"], "far": FOG["far"], "three": "new THREE.Fog(colour, near, far)"},
            "note": "depth along the view, as three.js does it; the Blender renders apply the exp2 curve",
        },
        "tone_mapping": {"operator": "AgX", "three": "THREE.AgXToneMapping", "exposure": 2 ** VIEW["exposure"],
                         "blender_look": VIEW["look"], "output": "sRGB"},
        "ambient_occlusion": {
            "file": "ao.png", "rows": "north to south", "cell": _STATE.get("cell", 1.0),
            "origin": [_STATE.get("origin", -620.0)] * 2, "encoding": "8-bit grey, value / 255 = AO (1 open sky)",
            "use": "terrain only: multiply into its base colour (as the Blender material does), sampled by world "
                   "X, Y bilinearly; or read the terrain chunks' vertex colour wb_ao once step 7 exports them",
            "strength": AO["strength"], "floor": AO["floor"],
        },
    }


def write(out_dir):
    """export/atmosphere.json (web_settings()) and export/ao.png (the baked terrain AO, 1 m, rows north to
    south like surface.png). Returns {file name: bytes}."""
    import json
    from .export import _png_grey
    os.makedirs(out_dir, exist_ok=True)
    names = ["atmosphere.json"]
    with open(os.path.join(out_dir, "atmosphere.json"), "w", encoding="utf-8") as f:
        json.dump(web_settings(), f, indent=1)
    ao = _STATE.get("ao")
    if ao is not None:
        _png_grey(os.path.join(out_dir, "ao.png"), np.rint(ao[::-1] * 255).astype(np.uint8))
        names.append("ao.png")
    return {n: os.path.getsize(os.path.join(out_dir, n)) for n in names}


# --- measuring the sky (a tool, not part of the build) -------------------------------------------------------------

def measure_sky(size=(256, 128)):
    """Renders the sky texture (set up as in _sky()) to an equirectangular panorama with Cycles and prints the
    zenith, horizon and cosine-weighted ambient radiance, for SKY_MEASURED. Run in an empty Blender."""
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    _sky(blend=False)
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 8
    cd = bpy.data.cameras.new("sky_probe")
    cd.type = "PANO"
    cd.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new("sky_probe", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "OPEN_EXR"
    path = os.path.join(bpy.app.tempdir, "wb_sky_probe.exr")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    w, hgt = size
    px = np.array(img.pixels[:], np.float32).reshape(hgt, w, 4)[..., :3]
    elev = (np.arange(hgt) + 0.5) / hgt * math.pi - math.pi / 2  # row 0 = straight down
    up = elev > 0
    wgt = (np.sin(elev) * np.cos(elev))[up][:, None, None]
    amb = (px[up] * wgt).sum((0, 1)) / (wgt.sum() * w)
    hor = px[(elev > math.radians(1)) & (elev < math.radians(4))].mean((0, 1))
    zen = px[elev > math.radians(80)].mean((0, 1))
    res = {"zenith": tuple(round(float(x), 3) for x in zen), "horizon": tuple(round(float(x), 3) for x in hor),
           "ambient": tuple(round(float(x), 3) for x in amb)}
    print("[atmosphere] SKY_MEASURED =", res)
    return res
