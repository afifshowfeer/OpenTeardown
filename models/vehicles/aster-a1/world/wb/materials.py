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

from . import surfaces

API = "https://api.polyhaven.com"
AGENT = "openteardown-world-build"
MAPS = {"Diffuse": "diff", "nor_gl": "nor", "Rough": "rough", "AO": "ao"}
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
        if all(os.path.exists(p) for p in meta["maps"].values()):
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
        json.dump({"maps": maps, "size": size, "source": f"https://polyhaven.com/a/{asset}"}, f, indent=1)
    return maps, size


def _image(path, colour):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return img


_MADE = set()  # groups made in this build run


def texture_group(name, maps, size, box=False, untile=False):
    """A node group: Vector (metres) in; Color, Roughness and Normal (a normal-map colour) out.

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


def pbr(surface, res="2k", name=None, variation=0.12, box=False):
    """A material for one surface from its Poly Haven texture, mapped by UV in metres."""
    asset = surfaces.SURFACES[surface]["texture"]
    maps, size = fetch(asset, res)
    group = texture_group(surface, maps, size, box=box)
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


def terrain_material(res="2k"):
    """The ground: grass, blended to rock on steep slopes, sand at the shore, forest floor and dirt, by the
    mesh's `wb_masks` colour attribute (R rock, G sand, B forest, A dirt)."""
    mat = _fresh("WB_terrain")
    nt = mat.node_tree
    bsdf = _principled(mat)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "wb_masks"
    split = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(attr.outputs["Color"], split.inputs["Color"])
    weights = {"rock": split.outputs["Red"], "sand": split.outputs["Green"], "forest": split.outputs["Blue"],
               "dirt": attr.outputs["Alpha"]}
    layers = {}
    for surface in ("grass", "forest", "dirt", "sand", "rock"):
        maps, size = fetch(surfaces.SURFACES[surface]["texture"], res)
        node = nt.nodes.new("ShaderNodeGroup")
        node.node_tree = texture_group(surface, maps, size, box=(surface == "rock"), untile=True)
        nt.links.new(coord.outputs["Object" if surface == "rock" else "UV"], node.inputs["Vector"])
        layers[surface] = node
    tinted = {}
    for surface, node in layers.items():
        tint = surfaces.TINT.get(surface)
        if tint is None:
            tinted[surface] = node.outputs["Color"]
            continue
        mul = nt.nodes.new("ShaderNodeMix")  # colour correction (surfaces.TINT), as the exported textures carry
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.clamp_result = True
        mul.inputs[0].default_value = 1.0
        nt.links.new(node.outputs["Color"], mul.inputs[6])
        mul.inputs[7].default_value = (*tint, 1.0)
        tinted[surface] = mul.outputs[2]
    colour = _variation(nt, tinted["grass"], 0.015, 0.18)
    rough = layers["grass"].outputs["Roughness"]
    normal = layers["grass"].outputs["Normal"]
    for surface in ("forest", "dirt", "sand", "rock"):
        out = []
        for socket, kind in ((colour, "RGBA"), (rough, "FLOAT"), (normal, "RGBA")):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = kind
            nt.links.new(weights[surface], mix.inputs["Factor"])
            a_in = mix.inputs[6] if kind == "RGBA" else mix.inputs[2]
            b_in = mix.inputs[7] if kind == "RGBA" else mix.inputs[3]
            nt.links.new(socket, a_in)
            layer = layers[surface]
            nt.links.new(tinted[surface] if socket is colour else
                         layer.outputs["Roughness"] if socket is rough else layer.outputs["Normal"], b_in)
            res_out = mix.outputs[2] if kind == "RGBA" else mix.outputs[0]
            out.append(res_out)
        colour, rough, normal = out
    nt.links.new(colour, bsdf.inputs["Base Color"])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(normal, nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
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
