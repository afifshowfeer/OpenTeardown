"""A small glTF 2.0 binary (.glb) writer and reader, numpy and the standard library only (world step 7).

Writing glTF ourselves is much faster than Blender's exporter for 600 terrain chunks, and it lets the bake choose
exactly what goes in (vertex layout, names, extras). Draco compression is a separate pass (bake_compress.mjs).

Axes: the build's X east, Y north, Z up become glTF's X east, Y up, Z south: (x, y, z) -> (x, z, -y), a rotation,
so triangle winding is kept.
"""

import json
import struct

import numpy as np

ARRAY_BUFFER, ELEMENT_ARRAY_BUFFER = 34962, 34963
COMPONENT = {np.dtype("float32"): 5126, np.dtype("uint32"): 5125, np.dtype("uint16"): 5123,
             np.dtype("uint8"): 5121, np.dtype("int16"): 5122, np.dtype("int8"): 5120}
TYPE = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}


def to_gltf(v):
    """Build axes (..., 3) to glTF axes."""
    v = np.asarray(v)
    return np.stack([v[..., 0], v[..., 2], -v[..., 1]], axis=-1)


class Glb:
    """Collects meshes, materials, images and nodes; `write(path)` makes one .glb with everything embedded."""

    def __init__(self, generator="openteardown world bake"):
        self.json = {"asset": {"version": "2.0", "generator": generator}, "scene": 0, "scenes": [{"nodes": []}],
                     "nodes": [], "meshes": [], "accessors": [], "bufferViews": [], "buffers": []}
        self.blobs = []
        self.length = 0
        self._images = {}
        self._materials = {}

    # ---------------------------------------------------------------- binary
    def _view(self, data, target=None):
        data = bytes(data)
        pad = (-self.length) % 4
        if pad:
            self.blobs.append(b"\x00" * pad)
            self.length += pad
        view = {"buffer": 0, "byteOffset": self.length, "byteLength": len(data)}
        if target:
            view["target"] = target
        self.blobs.append(data)
        self.length += len(data)
        self.json["bufferViews"].append(view)
        return len(self.json["bufferViews"]) - 1

    def accessor(self, arr, target=ARRAY_BUFFER, normalized=False, minmax=False):
        arr = np.ascontiguousarray(arr)
        comps = 1 if arr.ndim == 1 else arr.shape[1]
        acc = {"bufferView": self._view(arr.tobytes(), target), "componentType": COMPONENT[arr.dtype],
               "count": int(arr.shape[0]), "type": TYPE[comps]}
        if normalized:
            acc["normalized"] = True
        if minmax:
            a2 = arr.reshape(len(arr), -1)
            acc["min"] = [float(x) for x in a2.min(0)]
            acc["max"] = [float(x) for x in a2.max(0)]
        self.json["accessors"].append(acc)
        return len(self.json["accessors"]) - 1

    # ---------------------------------------------------------------- textures and materials
    def image(self, key, data, mime):
        """An embedded image (bytes), shared by key; returns the texture index."""
        if key in self._images:
            return self._images[key]
        j = self.json
        j.setdefault("images", []).append({"name": key, "mimeType": mime, "bufferView": self._view(data)})
        j.setdefault("samplers", [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}])
        tex = {"sampler": 0, "source": len(j["images"]) - 1}
        if mime == "image/webp":
            tex = {"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(j["images"]) - 1}}}
            for k in ("extensionsUsed", "extensionsRequired"):
                if "EXT_texture_webp" not in j.setdefault(k, []):
                    j[k].append("EXT_texture_webp")
        j.setdefault("textures", []).append(tex)
        self._images[key] = len(j["textures"]) - 1
        return self._images[key]

    def material(self, name, mat):
        """`mat` is a glTF material dict without its name; shared by name."""
        if name in self._materials:
            return self._materials[name]
        self.json.setdefault("materials", []).append({"name": name, **mat})
        self._materials[name] = len(self.json["materials"]) - 1
        return self._materials[name]

    # ---------------------------------------------------------------- meshes and nodes
    def mesh(self, name, primitives):
        """primitives: [{"attributes": {name: (array, normalized)}, "indices": array, "material": index}]."""
        prims = []
        for p in primitives:
            attrs = {}
            for k, val in p["attributes"].items():
                arr, norm = val if isinstance(val, tuple) else (val, False)
                attrs[k] = self.accessor(arr, normalized=norm, minmax=(k == "POSITION"))
            idx = np.asarray(p["indices"]).ravel()
            idx = idx.astype(np.uint16 if idx.max(initial=0) < 65535 else np.uint32)
            prim = {"attributes": attrs, "indices": self.accessor(idx, ELEMENT_ARRAY_BUFFER), "mode": 4}
            if p.get("material") is not None:
                prim["material"] = p["material"]
            prims.append(prim)
        self.json["meshes"].append({"name": name, "primitives": prims})
        return len(self.json["meshes"]) - 1

    def node(self, name, mesh=None, translation=None, scale=None, extras=None):
        n = {"name": name}
        if mesh is not None:
            n["mesh"] = mesh
        if translation is not None:
            n["translation"] = [float(x) for x in translation]
        if scale is not None:
            n["scale"] = [float(x) for x in scale]
        if extras:
            n["extras"] = extras
        self.json["nodes"].append(n)
        self.json["scenes"][0]["nodes"].append(len(self.json["nodes"]) - 1)
        return len(self.json["nodes"]) - 1

    def write(self, path):
        binary = b"".join(self.blobs)
        binary += b"\x00" * ((-len(binary)) % 4)
        self.json["buffers"] = [{"byteLength": len(binary)}]
        text = json.dumps(self.json, separators=(",", ":")).encode("utf-8")
        text += b" " * ((-len(text)) % 4)
        total = 12 + 8 + len(text) + 8 + len(binary)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total))
            f.write(struct.pack("<II", len(text), 0x4E4F534A))
            f.write(text)
            f.write(struct.pack("<II", len(binary), 0x004E4942))
            f.write(binary)
        return total


def read_json(path):
    """The JSON chunk of a .glb (header checked). Raises ValueError if the file is not a valid glb."""
    with open(path, "rb") as f:
        head = f.read(20)
        if len(head) < 20:
            raise ValueError("too short")
        magic, version, total = struct.unpack("<III", head[:12])
        clen, ctype = struct.unpack("<II", head[12:20])
        if magic != 0x46546C67 or version != 2 or ctype != 0x4E4F534A:
            raise ValueError("not a glTF 2.0 binary")
        data = f.read(clen)
    return json.loads(data.decode("utf-8")), total
