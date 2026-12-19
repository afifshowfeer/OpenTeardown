"""The material library (world step 2): Poly Haven textures (CC0) as physically based materials.

Textures are downloaded once into world/.cache/polyhaven (not in git) and checked against Poly Haven's md5.
Every material is mapped in metres: meshes carry UVs in metres, and each texture is scaled by its real size,
so a 2 m asphalt sample covers 2 m of road. Each material carries its surface name and id as custom
properties, which the export turns into the surface map.
"""

import hashlib
import json
import os
import urllib.request

import bpy
import numpy as np

from . import surfaces

API = "https://api.polyhaven.com"
AGENT = "openteardown-world-build"
MAPS = {"Diffuse": "diff", "nor_gl": "nor", "Rough": "rough", "AO": "ao", "Displacement": "disp"}
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(HERE, ".cache", "polyhaven")


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def _download(url, path, md5):
    if os.path.exists(path):
        with open(path, "rb") as f:
            if hashlib.md5(f.read()).hexdigest() == md5:
                return False
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    if hashlib.md5(data).hexdigest() != md5:
        raise IOError(f"checksum mismatch for {url}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return True


def fetch(asset, res="2k"):
    """Downloads (if needed) an asset's maps. Returns ({role: path}, size in metres)."""
    folder = os.path.join(CACHE, asset, res)
    meta_path = os.path.join(folder, "meta.json")
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            meta = json.load(f)
        if meta.get("roles") == sorted(MAPS.values()) and all(os.path.exists(p) for p in meta["maps"].values()):
            return meta["maps"], meta["size"]
    files = _get_json(f"{API}/files/{asset}")
    info = _get_json(f"{API}/info/{asset}")
    size = float(info.get("dimensions", [2000, 2000])[0]) / 1000.0
    maps = {}
    for key, role in MAPS.items():
        entry = files.get(key, {}).get(res, {}).get("jpg")
        if not entry:
            continue
        path = os.path.join(folder, f"{asset}_{role}_{res}.jpg")
        _download(entry["url"], path, entry["md5"])
        maps[role] = path
    os.makedirs(folder, exist_ok=True)
    with open(meta_path, "w") as f:
        json.dump({"maps": maps, "roles": sorted(MAPS.values()), "size": size, "source": f"https://polyhaven.com/a/{asset}"}, f, indent=1)
    return maps, size


def _image(path, colour):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return img


LUMA = (0.2126, 0.7152, 0.0722)
_GRADES = {}


def grade(layer, res="2k"):
    """How a ground layer's texture is graded (surfaces.GROUND): (saturation, the colour it is multiplied by)."""
    spec = surfaces.GROUND[layer]
    if layer not in _GRADES:
        maps, _ = fetch(spec["texture"], res)
        img = bpy.data.images.load(maps["diff"], check_existing=False)
        img.scale(256, 256)
        px = np.empty(256 * 256 * 4, np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        c = px.reshape(-1, 4)[:, :3].astype(float)
        c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).mean(0)
        flat = float(np.dot(c, LUMA))
        c = flat + (c - flat) * spec["saturation"]
        _GRADES[layer] = (spec["saturation"], tuple(float(t / v) for t, v in zip(spec["mean"], c)))
    return _GRADES[layer]


def _multiply(nt, a, b):
    """The colour `a` (a socket) times `b` (a colour or a socket)."""
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(a, mul.inputs[6])
    if isinstance(b, tuple):
        mul.inputs[7].default_value = (*b, 1.0)
    else:
        nt.links.new(b, mul.inputs[7])
    return mul.outputs[2]


def _graded(nt, colour, layer, res="2k"):
    saturation, scale = grade(layer, res)
    if saturation != 1.0:
        grey = nt.nodes.new("ShaderNodeRGBToBW")
        nt.links.new(colour, grey.inputs[0])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs["Factor"].default_value = saturation
        nt.links.new(grey.outputs[0], mix.inputs[6])
        nt.links.new(colour, mix.inputs[7])
        colour = mix.outputs[2]
    return _multiply(nt, colour, scale)


_MADE = set()  # groups made in this build run


def texture_group(name, maps, size, box=False, untile=False, layer=None):
    """A node group: Vector (metres) in; Color, Roughness, Normal (a normal-map colour) and Height (0..1) out. The colour
    of a ground `layer` is graded (surfaces.GROUND).

    With `untile`, each map is read twice, the second time turned 37° and 2.3 times larger, and the two are
    mixed by a slow noise: ground seen across 100 m then shows no repeating pattern."""
    # One group per surface and options, made once per build: remaking it would strip the group out of the
    # materials already built from it (they then render flat white). build.py reloads this module each run,
    # which empties _MADE, so a new run still rebuilds every group from scratch.
    gname = f"WB_Tex_{name}" + ("_untile" if untile else "")  # the terrain blend reads each map twice
    group = bpy.data.node_groups.get(gname)
    if group and gname in _MADE:
        return group
    if group:
        bpy.data.node_groups.remove(group)
    _MADE.add(gname)
    group = bpy.data.node_groups.new(gname, "ShaderNodeTree")
    group.interface.new_socket("Vector", in_out="INPUT", socket_type="NodeSocketVector")
    group.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")
    group.interface.new_socket("Roughness", in_out="OUTPUT", socket_type="NodeSocketFloat")
    group.interface.new_socket("Normal", in_out="OUTPUT", socket_type="NodeSocketColor")
    group.interface.new_socket("Height", in_out="OUTPUT", socket_type="NodeSocketFloat")
    n, l = group.nodes, group.links
    gin = n.new("NodeGroupInput")
    gout = n.new("NodeGroupOutput")
    mapping = n.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1 / size, 1 / size, 1 / size)
    l.new(gin.outputs["Vector"], mapping.inputs["Vector"])

    if untile:
        mapping2 = n.new("ShaderNodeMapping")
        k = 1 / (size * 2.3)
        mapping2.inputs["Scale"].default_value = (k, k, k)
        mapping2.inputs["Rotation"].default_value = (0.0, 0.0, 0.646)
        mapping2.inputs["Location"].default_value = (0.37, 0.71, 0.0)
        l.new(gin.outputs["Vector"], mapping2.inputs["Vector"])
        noise = n.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 0.06
        noise.inputs["Detail"].default_value = 2.0
        l.new(gin.outputs["Vector"], noise.inputs["Vector"])
        mask = n.new("ShaderNodeMapRange")
        mask.inputs["From Min"].default_value = 0.42
        mask.inputs["From Max"].default_value = 0.58
        l.new(noise.outputs["Fac"], mask.inputs["Value"])

    class _Pair:
        """One image read once, or twice and mixed; `.outputs["Color"]` like an image node."""
        def __init__(self, socket):
            self.outputs = {"Color": socket}

    def read(role, colour, vector):
        node = n.new("ShaderNodeTexImage")
        node.image = _image(maps[role], colour)
        node.interpolation = "Cubic" if role == "nor" else "Linear"
        if box:
            node.projection = "BOX"
            node.projection_blend = 0.25
        l.new(vector, node.inputs["Vector"])
        return node

    def tex(role, colour):
        a = read(role, colour, mapping.outputs["Vector"])
        if not untile:
            return a
        b = read(role, colour, mapping2.outputs["Vector"])
        mix = n.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        l.new(mask.outputs["Result"], mix.inputs["Factor"])
        l.new(a.outputs["Color"], mix.inputs[6])
        l.new(b.outputs["Color"], mix.inputs[7])
        return _Pair(mix.outputs[2])

    diff = tex("diff", True)
    colour = diff.outputs["Color"]
    if "ao" in maps:
        ao = tex("ao", False)
        mul = n.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 0.6
        l.new(colour, mul.inputs[6])
        l.new(ao.outputs["Color"], mul.inputs[7])
        colour = mul.outputs[2]
    if layer:
        colour = _graded(group, colour, layer)
        l.new(tex("disp", False).outputs["Color"], gout.inputs["Height"])
    l.new(colour, gout.inputs["Color"])
    l.new(tex("rough", False).outputs["Color"], gout.inputs["Roughness"])
    l.new(tex("nor", False).outputs["Color"], gout.inputs["Normal"])
    return group


def _principled(mat):
    return next(node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED")


def _fresh(name):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for node in list(nt.nodes):
        if node.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(node)
    if not any(n.type == "BSDF_PRINCIPLED" for n in nt.nodes):
        nt.nodes.new("ShaderNodeBsdfPrincipled")
    if not any(n.type == "OUTPUT_MATERIAL" for n in nt.nodes):
        nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = _principled(mat)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    return mat


def _tag(mat, surface):
    mat["surface"] = surface
    mat["surface_id"] = surfaces.SURFACES[surface]["id"] if surface in surfaces.SURFACES else 0


def _variation(nt, colour_socket, scale, amount):
    """Large-scale colour variation, so a texture that repeats every 2 m does not look tiled across 100 m."""
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 3.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value = 1 - amount
    ramp.inputs["To Max"].default_value = 1 + amount
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(colour_socket, mul.inputs[6])
    nt.links.new(ramp.outputs["Result"], mul.inputs[7])
    return mul.outputs[2]


# What shows through at the ragged edges of a road's parts: [(layer, channel of the road mesh's `wb_edge`)].
EDGES = {"asphalt": [("gravel", "Green")], "gravel": [("pebbles", "Red"), ("grass", "Blue")],
         "dirt": [("pebbles", "Red"), ("grass", "Blue")]}


def _ragged_edges(nt, colour, coord, res, over):
    """A road's colour with the next material coming in along its edges in patches, not along a line. The road meshes'
    `wb_edge` colour says how far (roads.carriageway); a mesh without it has none. The game's shader does the same."""
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "wb_edge"
    split = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(attr.outputs["Color"], split.inputs["Color"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.5
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ragged = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", noise.outputs[0], 0.5), 1.8)
    for name, channel in over:
        maps, size = fetch(surfaces.GROUND[name]["texture"], res)
        node = nt.nodes.new("ShaderNodeGroup")
        node.node_tree = texture_group(f"land_{name}", maps, size, untile=True, layer=name)
        nt.links.new(coord.outputs["Object"], node.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        share = split.outputs[channel]
        # No noise where there is no edge near: share 0 stays 0.
        there = _math(nt, "ADD", share, _math(nt, "MULTIPLY", ragged, _ramp(nt, share, 0.0, 0.3)))
        nt.links.new(_ramp(nt, there, 0.4, 0.6), mix.inputs["Factor"])
        nt.links.new(colour, mix.inputs[6])
        nt.links.new(node.outputs["Color"], mix.inputs[7])
        colour = mix.outputs[2]
    return colour


def pbr(surface, res="2k", name=None, variation=0.12, box=False):
    """A material for one surface from its Poly Haven texture, mapped by UV in metres."""
    asset = surfaces.SURFACES[surface]["texture"]
    maps, size = fetch(asset, res)
    group = texture_group(surface, maps, size, box=box, layer=surfaces.LAYER.get(surface))
    mat = _fresh(name or f"WB_{surface}")
    nt = mat.node_tree
    bsdf = _principled(mat)
    node = nt.nodes.new("ShaderNodeGroup")
    node.node_tree = group
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["Object" if box else "UV"], node.inputs["Vector"])
    colour = node.outputs["Color"]
    if variation:
        colour = _variation(nt, colour, 0.02, variation)
    tone, rough_add = surfaces.TONE.get(surface, (1.0, 0.0))
    rough = node.outputs["Roughness"]
    if tone != 1.0:
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        nt.links.new(colour, mul.inputs[6])
        mul.inputs[7].default_value = (tone, tone, tone, 1.0)
        colour = mul.outputs[2]
    if rough_add:
        add = nt.nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        add.use_clamp = True
        nt.links.new(rough, add.inputs[0])
        add.inputs[1].default_value = rough_add
        rough = add.outputs[0]
    if surface in EDGES:
        colour = _ragged_edges(nt, colour, coord, res, EDGES[surface])
    nt.links.new(colour, bsdf.inputs["Base Color"])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(node.outputs["Normal"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    _tag(mat, surface)
    mat["source"] = f"https://polyhaven.com/a/{asset}"
    return mat


def flat(name, colour, roughness=0.5, metallic=0.0, surface=None, emission=None):
    mat = _fresh(name)
    bsdf = _principled(mat)
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.3
    if surface:
        _tag(mat, surface)
    return mat


def paint(name, colour, on="asphalt", res="2k"):
    """Road paint: flat colour, worn through to the road surface in places, with the road's normal map so the
    paint follows the grain of the asphalt under it."""
    mat = pbr(on, res, name=name, variation=0)
    nt = mat.node_tree
    bsdf = _principled(mat)
    group = next(n for n in nt.nodes if n.type == "GROUP")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 8.0
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    wear = nt.nodes.new("ShaderNodeMapRange")
    wear.inputs["From Min"].default_value = 0.56
    wear.inputs["From Max"].default_value = 0.62
    nt.links.new(noise.outputs["Fac"], wear.inputs["Value"])
    # Factor 0 is paint; 1 is the road showing through where the paint has worn away.
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(wear.outputs["Result"], mix.inputs["Factor"])
    mix.inputs[6].default_value = (*colour, 1.0)
    nt.links.new(group.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    for link in list(nt.links):
        if link.to_socket == bsdf.inputs["Roughness"]:
            nt.links.remove(link)
    bsdf.inputs["Roughness"].default_value = 0.55
    mat["surface"] = on
    return mat


def _math(nt, op, a, b=None, c=None, clamp=False):
    node = nt.nodes.new("ShaderNodeMath")
    node.operation = op
    node.use_clamp = clamp
    for socket, v in zip(node.inputs, (a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            socket.default_value = v
        else:
            nt.links.new(v, socket)
    return node.outputs[0]


def _ramp(nt, v, lo, hi):
    """0 below `lo` to 1 above `hi`, smooth."""
    node = nt.nodes.new("ShaderNodeMapRange")
    node.interpolation_type = "SMOOTHSTEP"
    node.inputs["From Min"].default_value = lo
    node.inputs["From Max"].default_value = hi
    nt.links.new(v, node.inputs["Value"])
    return node.outputs[0]


# The land's layers with each one's place in the blend: laid over the ones before it, its stones showing first.
LAND = ("grass", "forest", "soil", "pebbles", "sand", "scree", "rock")


def terrain_material(res="2k"):
    """The land: the layers of surfaces.GROUND, each laid over the last by its share from the mesh's `wb_masks` (R rock,
    G sand, B forest, A dirt) and `wb_looks` (R scree, G damp, B bare) colour attributes. Where two meet, the higher
    of their bumps shows (stones stand out of the soil, grass grows between them) instead of one fading into the other:
    the same rules as the game's shader (src/scene/worldGround.ts), more simply."""
    mat = _fresh("WB_terrain")
    nt = mat.node_tree
    link = nt.links.new
    bsdf = _principled(mat)
    coord = nt.nodes.new("ShaderNodeTexCoord")

    def attribute(name):
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = name
        split = nt.nodes.new("ShaderNodeSeparateColor")
        link(attr.outputs["Color"], split.inputs["Color"])
        return [split.outputs["Red"], split.outputs["Green"], split.outputs["Blue"], attr.outputs["Alpha"]]

    rock, sand, forest, _ = attribute("wb_masks")
    scree, damp, bare, _ = attribute("wb_looks")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.8
    noise.inputs["Detail"].default_value = 5.0
    link(coord.outputs["Object"], noise.inputs["Vector"])
    ragged = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", noise.outputs[0], 0.5), 1.6)
    with_noise = lambda v, k: _math(nt, "ADD", v, _math(nt, "MULTIPLY", ragged, k))
    share = {
        "forest": _ramp(nt, with_noise(forest, 0.8), 0.2, 0.8),
        "soil": _ramp(nt, with_noise(bare, 0.5), 0.55, 0.95),
        "pebbles": _ramp(nt, with_noise(bare, -0.6), 0.72, 1.0),
        "sand": _ramp(nt, with_noise(sand, 0.5), 0.2, 0.8),
        "scree": _ramp(nt, with_noise(scree, 0.7), 0.3, 0.7),
        "rock": _ramp(nt, with_noise(rock, 0.5), 0.3, 0.7),
    }
    under = None
    for name in LAND:
        maps, size = fetch(surfaces.GROUND[name]["texture"], res)
        node = nt.nodes.new("ShaderNodeGroup")
        box = name in ("rock", "scree")
        node.node_tree = texture_group(f"land_{name}", maps, size, box=box, untile=True, layer=name)
        link(coord.outputs["Object" if box else "UV"], node.inputs["Vector"])
        colour, rough, normal, height = (node.outputs[k] for k in ("Color", "Roughness", "Normal", "Height"))
        if name == "grass":
            # Dry crests are straw, damp hollows green.
            dry = _ramp(nt, with_noise(damp, 0.5), 0.6, 0.25)
            straw = _multiply(nt, colour, (1.75, 1.2, 1.5))
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            link(dry, mix.inputs["Factor"])
            link(colour, mix.inputs[6])
            link(straw, mix.inputs[7])
            under = (_variation(nt, mix.outputs[2], 0.015, 0.18), rough, normal, height)
            continue
        # Over the rest where its share, with its own bumps' height over theirs, passes a half.
        lead = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", height, under[3]), 0.5)
        edge = _math(nt, "MULTIPLY", _ramp(nt, _math(nt, "ADD", share[name], lead), 0.38, 0.62), _ramp(nt, share[name], 0.0, 0.1))
        over = []
        for a, b, kind in zip(under, (colour, rough, normal, height), ("RGBA", "FLOAT", "RGBA", "FLOAT")):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = kind
            at = (6, 7, 2) if kind == "RGBA" else (2, 3, 0)
            link(edge, mix.inputs["Factor"])
            link(a, mix.inputs[at[0]])
            link(b, mix.inputs[at[1]])
            over.append(mix.outputs[at[2]])
        under = tuple(over)
    link(under[0], bsdf.inputs["Base Color"])
    link(under[1], bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    link(under[2], nmap.inputs["Color"])
    link(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    _tag(mat, "grass")
    return mat


def library(res="2k"):
    """Every material the world uses, by name."""
    lib = {s: pbr(s, res) for s in ("asphalt", "asphalt_worn", "concrete", "broken_asphalt", "gravel", "dirt",
                                    "mud", "pavement", "sand")}
    lib["rock"] = pbr("rock", res, box=True)
    lib["terrain"] = terrain_material(res)
    lib["line_white"] = paint("WB_line_white", (0.82, 0.82, 0.78))
    lib["kerb_red"] = flat("WB_kerb_red", (0.55, 0.06, 0.04), 0.6, surface="concrete")
    lib["kerb_white"] = flat("WB_kerb_white", (0.8, 0.8, 0.78), 0.6, surface="concrete")
    lib["kerb_stone"] = pbr("pavement", res, name="WB_kerb_stone", variation=0.05)
    lib["iron"] = flat("WB_iron", (0.08, 0.08, 0.08), 0.55, metallic=1.0)
    lib["stud"] = flat("WB_stud", (0.85, 0.85, 0.8), 0.3, emission=(0.6, 0.6, 0.5))
    lib["water"] = flat("WB_water", (0.02, 0.09, 0.12), 0.04)
    return lib


def credits():
    """Every Poly Haven asset in the cache, for world/CREDITS.md."""
    lines = []
    if not os.path.isdir(CACHE):
        return lines
    for asset in sorted(os.listdir(CACHE)):
        lines.append(f"- `{asset}`: https://polyhaven.com/a/{asset} (CC0)")
    return lines
