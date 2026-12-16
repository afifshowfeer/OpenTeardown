"""Blender side of world step 7: the roads, the zones' objects, the sea and the scatter sources as glTF, with
simple glTF materials made from the Blender ones (Poly Haven textures at 1k).

Merging (bake._objects): every mesh in WB_Roads_* and WB_Zone_* is joined by glTF material across collections,
and split into 512 m tiles so the game can still cull it: one draw per material and tile. Plain-colour materials
share one glTF material per roughness/metalness step, their colours in COLOR_0. The nodes are named
`<material>|<tile>` and list the Blender objects, collections and materials merged into them (`extras`), so a name
from docs/TEST_DRIVE.md 3.6 can still be found. The sea is one node, "Sea". Physics features' custom properties
stay out: they are in features.json.

Materials: the Blender ones are node trees (texture groups, tones, wear masks). Each is read for what glTF can
carry: a colour texture times a colour factor (tones and tints multiplied in), roughness (Poly Haven's rough map
packed into an ORM texture, with its AO), a normal map, emission, an alpha cut for foliage. Procedural detail
(noise mottling, ribbing, colour variation) is dropped; town facades' windows are drawn into a small texture.
"""

import math
import os
import tempfile

import bpy
import numpy as np

from .bake_gltf import Glb, to_gltf

TILE = 512.0  # metres; Draco's 20 bits over a tile is 0.5 mm
RES = 1024  # texture size for the web (TEST_DRIVE 3.6 step 2: 1k or 2k)
JPEG_QUALITY = 85
_TMP = {}


def _tmp():
    if "dir" not in _TMP or not os.path.isdir(_TMP["dir"]):
        _TMP["dir"] = tempfile.mkdtemp(prefix="wb_bake_")
    return _TMP["dir"]


# ---------------------------------------------------------------- reading node trees

def _src(socket):
    if not socket.is_linked:
        return None
    link = socket.links[0]
    return link.from_node, link.from_socket


def _group_output(tree):
    outs = [n for n in tree.nodes if n.type == "GROUP_OUTPUT"]
    return next((n for n in outs if n.is_active_output), outs[0] if outs else None)


def _colour(node, out, stack):
    """What feeds a colour: {"image": (image node, stack) or None, "factor": rgb, "attr": name or None}."""
    t = node.type
    one = np.ones(3)
    if t == "TEX_IMAGE":
        return {"image": (node, stack), "factor": one, "attr": None}
    if t == "GROUP" and node.node_tree:
        gout = _group_output(node.node_tree)
        sock = gout.inputs.get(out.name) if gout else None
        if sock is None:
            return {"image": None, "factor": one, "attr": None}
        got = _src(sock)
        return _colour(*got, stack + [node]) if got else {"image": None, "factor": np.array(sock.default_value[:3]), "attr": None}
    if t == "GROUP_INPUT" and stack:
        parent = stack[-1]
        sock = parent.inputs.get(out.name)
        got = _src(sock) if sock is not None else None
        if got:
            return _colour(*got, stack[:-1])
        return {"image": None, "factor": np.array(sock.default_value[:3]) if sock is not None else one, "attr": None}
    if t == "ATTRIBUTE":
        return {"image": None, "factor": one, "attr": node.attribute_name}
    if t == "HUE_SAT":
        got = _src(node.inputs["Color"])
        return _colour(*got, stack) if got else {"image": None, "factor": np.array(node.inputs["Color"].default_value[:3]), "attr": None}
    if t == "MIX" and node.data_type == "RGBA":
        a, b, fac = node.inputs[6], node.inputs[7], node.inputs[0]

        def side(sock):
            got = _src(sock)
            if got:
                return _colour(*got, stack), True
            return {"image": None, "factor": np.array(sock.default_value[:3]), "attr": None}, False

        if node.blend_type == "MULTIPLY":
            ra, la = side(a)
            rb, lb = side(b)
            f = fac.default_value if not fac.is_linked else 1.0
            img = ra["image"] or rb["image"]
            attr = ra["attr"] or rb["attr"]
            # A constant on one side scales the other (tones, tints); a second image (AO) is left to the ORM map.
            both = ra["image"] is not None and rb["image"] is not None
            k = ra["factor"] if both else ra["factor"] * rb["factor"]
            k = 1 - f + f * k
            return {"image": img, "factor": k, "attr": attr}
        # Plain mix: a wear mask or window pattern between a constant and a texture takes the constant (paint);
        # two textures (the terrain's untiling) take the first.
        if not fac.is_linked:
            return side(b if fac.default_value >= 0.5 else a)[0]
        ra, la = side(a)
        rb, lb = side(b)
        if not la:
            return ra
        if not lb:
            return rb
        return ra
    # Anything else (noise, map range...) is treated as neutral.
    return {"image": None, "factor": one, "attr": None}


def _images_upstream(socket, stack, depth=12):
    """Every image node reachable upstream of an input socket (through groups), nearest first."""
    found = []
    todo = [(socket, stack, 0)]
    seen = set()
    while todo:
        sock, st, d = todo.pop(0)
        got = _src(sock)
        if not got or d > depth:
            continue
        node, out = got
        key = (node.as_pointer(), out.identifier, len(st))
        if key in seen:
            continue
        seen.add(key)
        if node.type == "TEX_IMAGE":
            found.append((node, st))
            continue
        if node.type == "GROUP" and node.node_tree:
            gout = _group_output(node.node_tree)
            s2 = gout.inputs.get(out.name) if gout else None
            if s2 is not None:
                todo.append((s2, st + [node], d + 1))
            continue
        if node.type == "GROUP_INPUT" and st:
            s2 = st[-1].inputs.get(out.name)
            if s2 is not None:
                todo.append((s2, st[:-1], d + 1))
            continue
        for inp in node.inputs:
            if inp.is_linked:
                todo.append((inp, st, d + 1))
    return found


def _mapping(image_node, stack):
    """How an image is placed: ("UV" or "Object", scale, box projection)."""
    scale = 1.0
    box = image_node.projection == "BOX"
    sock, st = image_node.inputs["Vector"], list(stack)
    for _ in range(12):
        got = _src(sock)
        if not got:
            return "UV", scale, box
        node, out = got
        if node.type == "MAPPING":
            scale *= float(node.inputs["Scale"].default_value[0])
            sock = node.inputs["Vector"]
        elif node.type == "GROUP_INPUT" and st:
            sock = st[-1].inputs[out.name]
            st = st[:-1]
        elif node.type == "TEX_COORD":
            return ("Object" if out.name in ("Object", "Generated") else "UV"), scale, box
        else:
            return "UV", scale, box
    return "UV", scale, box


def _role(image):
    name = os.path.basename(image.filepath or image.name).lower()
    for role in ("diff", "nor", "rough", "arm", "alpha", "ao"):
        if f"_{role}" in name:
            return role
    return "diff" if image.colorspace_settings.name == "sRGB" else "data"


def read_material(mat):
    """A Blender material as a plain description: base colour (factor, image, coordinate mapping), roughness,
    metallic, normal map, ORM pieces, emission, alpha cut, vertex colour attribute."""
    d = {"name": mat.name, "base": np.array([0.8, 0.8, 0.8]), "rough": 0.5, "metal": 0.0, "images": {},
         "coord": "UV", "scale": 1.0, "box": False, "attr": None, "alpha": None, "emissive": None,
         "double": False, "surface": mat.get("surface")}
    if not mat.use_nodes or not mat.node_tree:
        d["base"] = np.array(mat.diffuse_color[:3])
        return d
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        d["base"] = np.array(mat.diffuse_color[:3])
        return d
    base = bsdf.inputs["Base Color"]
    got = _src(base)
    if got:
        c = _colour(*got, [])
        d["base"] = c["factor"]
        d["attr"] = c["attr"]
        if c["image"] is not None:
            node, st = c["image"]
            d["images"]["diff"] = node.image
            d["coord"], d["scale"], d["box"] = _mapping(node, st)
            # The same group's other maps: roughness, normal, AO.
            for n2, _ in _images_upstream(bsdf.inputs["Roughness"], []):
                d["images"].setdefault(_role(n2.image), n2.image)
            for n2, _ in _images_upstream(bsdf.inputs["Normal"], []):
                d["images"].setdefault("nor", n2.image)
            if c["image"][1]:  # a texture group: look for its AO map too
                grp = c["image"][1][0].node_tree
                for n2 in grp.nodes:
                    if n2.type == "TEX_IMAGE" and n2.image and _role(n2.image) == "ao":
                        d["images"].setdefault("ao", n2.image)
    else:
        d["base"] = np.array(base.default_value[:3])
    r = bsdf.inputs["Roughness"]
    d["rough"] = float(r.default_value) if not r.is_linked else 1.0
    # Roughness raised or scaled by a constant after its map (tones, wet mud): baked into the ORM texture.
    d["rough_add"], d["rough_mul"] = 0.0, 1.0
    got = _src(r)
    while got and got[0].type == "MATH" and got[0].operation in ("ADD", "MULTIPLY"):
        node = got[0]
        linked = [i for i in node.inputs[:2] if i.is_linked]
        const = [i for i in node.inputs[:2] if not i.is_linked]
        if len(linked) != 1 or len(const) != 1:
            break
        # Walking inwards: the roughness so far is mul * x + add, x being this node's result.
        if node.operation == "ADD":
            d["rough_add"] += d["rough_mul"] * const[0].default_value
        else:
            d["rough_mul"] *= const[0].default_value
        got = _src(linked[0])
    if r.is_linked and not any(k in d["images"] for k in ("rough", "arm")):
        for n2, _ in _images_upstream(r, []):
            d["images"].setdefault(_role(n2.image), n2.image)
    d["metal"] = float(bsdf.inputs["Metallic"].default_value) if not bsdf.inputs["Metallic"].is_linked else 0.0
    if bsdf.inputs["Normal"].is_linked and "nor" not in d["images"]:
        for n2, _ in _images_upstream(bsdf.inputs["Normal"], []):
            if n2.image and n2.image.colorspace_settings.name != "sRGB":
                d["images"]["nor"] = n2.image
                break
    if "diff" not in d["images"]:  # paint: no colour map, but the road's normal map still needs its mapping
        for sock in (bsdf.inputs["Normal"], bsdf.inputs["Roughness"]):
            hits = _images_upstream(sock, [])
            if hits:
                d["coord"], d["scale"], d["box"] = _mapping(*hits[0])
                break
    a = bsdf.inputs["Alpha"]
    if a.is_linked:
        hits = _images_upstream(a, [])
        if hits:
            d["images"]["alpha"] = hits[0][0].image
            d["alpha"] = 0.5
            d["double"] = True
    if not mat.use_backface_culling and d["alpha"] is not None:
        d["double"] = True
    es = bsdf.inputs.get("Emission Strength")
    if es is not None and es.default_value > 0 and not es.is_linked:
        col = np.array(bsdf.inputs["Emission Color"].default_value[:3])
        d["emissive"] = np.clip(col * es.default_value, 0, 1)
    return d


# ---------------------------------------------------------------- textures

def _load(image, res=RES):
    """A private copy of an image file (the scene's own image is left untouched), scaled to `res` at most."""
    path = bpy.path.abspath(image.filepath)
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = image.colorspace_settings.name
    w, h = img.size
    if max(w, h) > res:
        img.scale(min(w, res), min(h, res))
    return img


def _pixels(img):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)


def _save(name, px, fmt, colour=True):
    """RGBA pixels (rows bottom-up, as Blender keeps them) to a file; returns its bytes."""
    h, w = px.shape[:2]
    img = bpy.data.images.new(f"wb_bake_{name}", w, h, alpha=(fmt == "WEBP"))
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    img.pixels.foreach_set(np.ascontiguousarray(px, np.float32).ravel())
    ext = {"JPEG": "jpg", "WEBP": "webp", "PNG": "png"}[fmt]
    path = os.path.join(_tmp(), f"{name}.{ext}")
    img.filepath_raw = path
    img.file_format = fmt
    try:
        img.save(filepath=path, quality=JPEG_QUALITY if fmt == "JPEG" else 90)
    except TypeError:
        img.save()
    bpy.data.images.remove(img)
    with open(path, "rb") as f:
        return f.read(), "image/" + {"jpg": "jpeg"}.get(ext, ext)


_TEX = {}


def texture_bytes(key, build):
    if key not in _TEX:
        _TEX[key] = build()
    return _TEX[key]


def base_texture(d):
    """Colour (and alpha for foliage) as jpg or webp bytes."""
    diff = d["images"]["diff"]
    alpha = d["images"].get("alpha")
    res = d.get("res_base", RES)
    key = f"diff:{diff.filepath}:{alpha.filepath if alpha else ''}:{res}"

    def build():
        img = _load(diff, res)
        px = _pixels(img).copy()
        bpy.data.images.remove(img)
        if alpha is not None:
            al = _load(alpha, res)
            ap = _pixels(al)
            bpy.data.images.remove(al)
            if ap.shape[:2] != px.shape[:2]:
                yy = np.linspace(0, ap.shape[0] - 1, px.shape[0]).astype(int)
                xx = np.linspace(0, ap.shape[1] - 1, px.shape[1]).astype(int)
                ap = ap[yy][:, xx]
            px[..., 3] = ap[..., 0]
            return _save(_slug(diff, res) + "_rgba", px, "WEBP")
        px[..., 3] = 1
        return _save(_slug(diff, res), px, "JPEG")
    return texture_bytes(key, build)


def orm_texture(d):
    """glTF's occlusion-roughness-metallic map: Poly Haven's ARM as it is, or R = AO (or 1), G = roughness."""
    im = d["images"]
    res = d.get("res_maps", RES)
    if "arm" in im:
        arm = im["arm"]

        def build_arm():
            img = _load(arm, res)
            px = _pixels(img).copy()
            bpy.data.images.remove(img)
            return _save(_slug(arm, res), px, "JPEG", colour=False)
        return texture_bytes(f"arm:{arm.filepath}:{res}", build_arm), True
    rough, ao = im.get("rough"), im.get("ao")

    def build():
        img = _load(rough, res)
        px = _pixels(img).copy()
        bpy.data.images.remove(img)
        out = np.ones_like(px)
        out[..., 1] = np.clip(px[..., 0] * d["rough_mul"] + d["rough_add"], 0, 1)
        out[..., 2] = 0.0
        if ao is not None:
            a = _load(ao, res)
            apx = _pixels(a)
            bpy.data.images.remove(a)
            if apx.shape == px.shape:
                out[..., 0] = apx[..., 0]
        tag = "" if (d["rough_add"], d["rough_mul"]) == (0.0, 1.0) else f"_{d['rough_add']:.2f}_{d['rough_mul']:.2f}"
        return _save(_slug(rough, res).replace("_rough", "_orm") + tag, out, "JPEG", colour=False)
    return (texture_bytes(f"orm:{rough.filepath}:{ao.filepath if ao else ''}:{d['rough_add']}:{d['rough_mul']}:{res}", build),
            ao is not None)


def normal_texture(d):
    nor = d["images"]["nor"]
    res = d.get("res_maps", RES)

    def build():
        img = _load(nor, res)
        px = _pixels(img).copy()
        bpy.data.images.remove(img)
        return _save(_slug(nor, res), px, "JPEG", colour=False)
    return texture_bytes(f"nor:{nor.filepath}:{res}", build)


def _slug(image, res=RES):
    base = os.path.splitext(os.path.basename(image.filepath or image.name))[0]
    tag = "_1k" if res >= 1024 else f"_{res}"
    for r in ("_1k", "_2k", "_4k"):
        base = base.replace(r, tag)
    return base


def facade_texture(d, storey):
    """The town's facade windows (town._facade) as a texture: one bay (2.6 m) by one storey, 128 x 128."""
    import importlib
    town = importlib.import_module("wb.zones.town")
    n = 128
    u = (np.arange(n) + 0.5) / n
    fu = u  # fraction of a bay
    fv = u  # fraction of a storey (rows bottom-up)

    def rect(v0, v1, u0, u1):
        return ((fv[:, None] > v0) & (fv[:, None] < v1)) & ((fu[None, :] > u0) & (fu[None, :] < u1))
    mat = bpy.data.materials.get(d["name"])
    wall = list(mat["wb_wall"]) if mat is not None and "wb_wall" in mat else d["base"]
    cols = town._facade_colours(wall)
    lin = np.broadcast_to(np.asarray(wall, float), (n, n, 3)).copy()
    for part in ("streak", "sill", "frame", "glass"):
        lin[rect(*town.FACADE[part])] = cols[part]
    glass = rect(*town.FACADE["glass"])
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.clip(lin, 0, None), 1 / 2.4) - 0.055)
    px = np.concatenate([srgb, np.ones((n, n, 1))], axis=-1)
    rough = np.ones((n, n, 4))
    rough[..., 1] = np.where(glass, 0.08, 0.88)
    rough[..., 2] = 0.0
    return (_save(d["name"] + "_facade", px, "JPEG"), _save(d["name"] + "_facade_orm", rough, "JPEG", colour=False),
            (1 / 2.6, 1 / storey))


def gltf_material(glb, d, facade_storey=None):
    """Adds the glTF material for a read_material() description; returns (index, uv scale, coord, box)."""
    pbr = {"baseColorFactor": [*[float(x) for x in np.clip(d["base"], 0, 1)], 1.0],
           "metallicFactor": float(d["metal"]), "roughnessFactor": float(np.clip(d["rough"], 0, 1))}
    m = {"pbrMetallicRoughness": pbr, "extras": {}}
    if d["surface"]:
        m["extras"]["surface"] = d["surface"]
    uvscale = (d["scale"], d["scale"])
    if facade_storey and d["name"].startswith("WB_town_facade"):
        (cb, cm), (ob, om), uvscale = facade_texture(d, facade_storey)
        pbr["baseColorFactor"] = [1, 1, 1, 1]
        pbr["baseColorTexture"] = {"index": glb.image(d["name"] + "_facade", cb, cm)}
        pbr["metallicRoughnessTexture"] = {"index": glb.image(d["name"] + "_facade_orm", ob, om)}
        pbr["roughnessFactor"] = 1.0
        return glb.material(d["name"], m), uvscale, "UV", False
    if "diff" in d["images"]:
        data, mime = base_texture(d)
        pbr["baseColorTexture"] = {"index": glb.image(_slug(d["images"]["diff"], d.get("res_base", RES))
                                                      + ("_rgba" if d["alpha"] else ""), data, mime)}
    if "rough" in d["images"] or "arm" in d["images"]:
        (data, mime), has_ao = orm_texture(d)
        key = _slug(d["images"].get("arm") or d["images"]["rough"], d.get("res_maps", RES)) + \
            f"_orm_{d['rough_add']:.3f}_{d['rough_mul']:.3f}"
        t = glb.image(key, data, mime)
        pbr["metallicRoughnessTexture"] = {"index": t}
        pbr["roughnessFactor"] = 1.0
        pbr["metallicFactor"] = float(d["metal"]) if "arm" not in d["images"] else 1.0
        if has_ao:
            m["occlusionTexture"] = {"index": t, "strength": 0.6}
    if "nor" in d["images"]:
        data, mime = normal_texture(d)
        m["normalTexture"] = {"index": glb.image(_slug(d["images"]["nor"], d.get("res_maps", RES)), data, mime)}
    if d["alpha"] is not None:
        m["alphaMode"] = "MASK"
        m["alphaCutoff"] = d["alpha"]
    if d["double"]:
        m["doubleSided"] = True
    if d["emissive"] is not None:
        m["emissiveFactor"] = [float(x) for x in d["emissive"]]
    if d["attr"]:
        m["extras"]["vertex_colour"] = d["attr"]
    if not m["extras"]:
        del m["extras"]
    return glb.material(d["name"], m), uvscale, d["coord"], d["box"]


# ---------------------------------------------------------------- geometry

def mesh_corners(obj, world=True):
    """Every triangle corner of an evaluated object: positions and normals (world or local), local positions,
    UVs, colour attributes (by name), material slot per triangle."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    try:
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if nt == 0:
            return None
        loops = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", loops)
        mat_i = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("material_index", mat_i)
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", lv)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3).astype(np.float64)
        cn = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", cn)
        cn = cn.reshape(-1, 3).astype(np.float64)
        uv = None
        if me.uv_layers.active is not None:
            uv = np.empty(len(me.loops) * 2, np.float32)
            me.uv_layers.active.data.foreach_get("uv", uv)
            uv = uv.reshape(-1, 2)[loops]
        cols = {}
        for ca in me.color_attributes:
            arr = np.empty(len(ca.data) * 4, np.float32)
            ca.data.foreach_get("color", arr)
            arr = arr.reshape(-1, 4)
            cols[ca.name] = arr[lv[loops]] if ca.domain == "POINT" else arr[loops]
        local = co[lv[loops]]
        nrm = cn[loops]
        if world:
            mw = np.array(obj.matrix_world)
            pos = local @ mw[:3, :3].T + mw[:3, 3]
            nm = np.linalg.inv(mw[:3, :3]).T
            nrm = nrm @ nm.T
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
        else:
            pos = local
        slots = [s.material for s in obj.material_slots]
        return {"pos": pos, "nrm": nrm, "local": local, "uv": uv, "cols": cols, "mat": mat_i, "slots": slots}
    finally:
        ev.to_mesh_clear()


def _box_uv(local, scale):
    """Box projection (Blender's BOX image projection, unblended): each triangle mapped on the plane its normal
    faces most."""
    p = local.reshape(-1, 3, 3)
    n = np.abs(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]))
    axis = np.argmax(n, axis=1)
    uv = np.where((axis == 0)[:, None, None], p[..., [1, 2]],
                  np.where((axis == 1)[:, None, None], p[..., [0, 2]], p[..., [0, 1]]))
    return uv.reshape(-1, 2) * scale


def build_primitive(parts, uvscale, coord, box, attr, need_uv):
    """Joins corner arrays into one indexed primitive (glTF axes): identical corners shared."""
    pos = np.concatenate([p["pos"] for p in parts])
    nrm = np.concatenate([p["nrm"] for p in parts])
    cols = [pos.astype(np.float32), nrm.astype(np.float32)]
    uv = None
    if need_uv:
        if box or coord == "Object":
            uv = np.concatenate([_box_uv(p["local"], uvscale[0]) for p in parts])
        else:
            uv = np.concatenate([p["uv"] if p["uv"] is not None else np.zeros((len(p["pos"]), 2)) for p in parts])
            uv = uv * np.asarray(uvscale)
        # Whole repeats off, so the numbers stay small (Draco quantises over the range).
        uv = uv - np.floor(uv.min(0))
        cols.append(uv.astype(np.float32))
    col = None
    if attr:
        col = np.concatenate([p["cols"].get(attr, np.ones((len(p["pos"]), 4))) for p in parts])
        cols.append(col.astype(np.float32))
    flat = np.concatenate(cols, axis=1)
    flat = np.ascontiguousarray(flat)
    keyed = flat.view(np.dtype((np.void, flat.dtype.itemsize * flat.shape[1]))).ravel()
    _, first, inverse = np.unique(keyed, return_index=True, return_inverse=True)
    v = flat[first]
    attrs = {"POSITION": to_gltf(v[:, 0:3]).astype(np.float32), "NORMAL": to_gltf(v[:, 3:6]).astype(np.float32)}
    k = 6
    if uv is not None:
        u = v[:, k:k + 2].copy()
        u[:, 1] = 1.0 - u[:, 1]  # glTF's v runs down the image
        attrs["TEXCOORD_0"] = u.astype(np.float32)
        k += 2
    if col is not None:
        attrs["COLOR_0"] = v[:, k:k + 4].astype(np.float32)
    return attrs, inverse.reshape(-1, 3).astype(np.uint32)


def ground_textures(folder, surfaces_used, res="2k"):
    """The terrain's detail textures for the game's own shader: export/textures/ground_<surface>_{diff,nor,orm}.jpg
    at 1k, with each texture's real size in metres. Also returns each surface's mean albedo (linear), which the
    chunks' vertex colour blends. Returns ({surface: {"diff", "nor", "orm", "size_m"}}, {surface: rgb})."""
    from . import materials, surfaces
    os.makedirs(folder, exist_ok=True)
    out, albedo = {}, {}
    for name in surfaces_used:
        maps, size = materials.fetch(surfaces.SURFACES[name]["texture"], res)
        entry = {"size_m": size, "source": f"https://polyhaven.com/a/{surfaces.SURFACES[name]['texture']}"}
        for role in ("diff", "nor", "rough"):
            if role not in maps:
                continue
            img = bpy.data.images.load(maps[role], check_existing=False)
            img.colorspace_settings.name = "sRGB" if role == "diff" else "Non-Color"
            w, h = img.size
            if max(w, h) > RES:
                img.scale(min(w, RES), min(h, RES))
            px = _pixels(img).copy()
            bpy.data.images.remove(img)
            if role == "diff":
                lin = np.where(px[..., :3] <= 0.04045, px[..., :3] / 12.92, ((px[..., :3] + 0.055) / 1.055) ** 2.4)
                tint = surfaces.TINT.get(name)
                if tint is not None:  # colour correction, baked into the exported texture (see surfaces.TINT)
                    lin = np.clip(lin * np.asarray(tint, np.float32), 0.0, 1.0)
                    px[..., :3] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
                albedo[name] = [round(float(x), 4) for x in lin.reshape(-1, 3).mean(0)]
            if role == "rough":
                orm = np.ones_like(px)
                orm[..., 1] = px[..., 0]
                orm[..., 2] = 0
                px, role = orm, "orm"
            data, _ = _save(f"ground_{name}_{role}", px, "JPEG", colour=(role == "diff"))
            fname = f"ground_{name}_{role}.jpg"
            with open(os.path.join(folder, fname), "wb") as f:
                f.write(data)
            entry[role] = "textures/" + fname
        out[name] = entry
    return out, albedo
