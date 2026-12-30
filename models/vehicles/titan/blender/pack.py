"""Makes a finished .glb smaller without changing what is drawn: `pack` (three.js reads the result with no decoder), then `compress`.

Normals go from three 32-bit floats to three signed bytes (KHR_mesh_quantization, half a degree at worst), and texture coordinates
that no texture uses are dropped. Meshes with shape keys keep their float normals: their shape keys' normals add to them. Meshes
whose data are byte for byte the same share one copy (the hubs' planets, the brake shoes' springs)."""
import json
import struct
import subprocess
from pathlib import Path

import numpy as np

REPOSITORY = Path(__file__).resolve().parents[4]

FLOAT, BYTE = 5126, 5120
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}


def read(path):
    raw = path.read_bytes()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + n])
    at = 20 + n
    return doc, raw[at + 8:at + 8 + struct.unpack_from("<I", raw, at)[0]]


def pack(path):
    doc, blob = read(path)
    views, accs = doc["bufferViews"], doc["accessors"]

    def data(a):
        v = views[a["bufferView"]]
        at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return blob[at:at + a["count"] * WIDTH[a["type"]] * SIZE[a["componentType"]]]

    textured = {i for i, m in enumerate(doc.get("materials", [])) if "Texture" in json.dumps(m)}
    normals = set()
    for mesh in doc["meshes"]:
        for p in mesh["primitives"]:
            at = p["attributes"]
            if p.get("material") not in textured:
                for k in [k for k in at if k.startswith("TEXCOORD")]:
                    del at[k]
            if "NORMAL" in at and not p.get("targets"):
                normals.add(at["NORMAL"])
    for mesh in doc["meshes"]:  # one accessor may serve two primitives: leave it as floats when a shape key's mesh needs it
        for p in mesh["primitives"]:
            if p.get("targets"):
                normals.discard(p["attributes"].get("NORMAL"))
    out, seen, new_views, new_accs, moved = bytearray(), {}, [], [], {}

    def put(b, stride=None, target=None):
        while len(out) % 4:
            out.append(0)
        view = {"buffer": 0, "byteOffset": len(out), "byteLength": len(b)}
        if stride:
            view["byteStride"] = stride
        if target:
            view["target"] = target
        out.extend(b)
        new_views.append(view)
        return len(new_views) - 1

    def place(i):
        """Copies accessor i into the new buffer once, however many use it or hold the same bytes."""
        if i in moved:
            return moved[i]
        a = dict(accs[i])
        if "sparse" in a:  # a shape key's offsets: only the moved vertices are kept
            sp = json.loads(json.dumps(a["sparse"]))
            for part, size in (("indices", SIZE[sp["indices"]["componentType"]]), ("values", WIDTH[a["type"]] * SIZE[a["componentType"]])):
                v, n = views[sp[part]["bufferView"]], sp["count"] * size
                at = v.get("byteOffset", 0) + sp[part].pop("byteOffset", 0)
                sp[part]["bufferView"] = put(blob[at:at + n])
            a["sparse"] = sp
            if "bufferView" in a:
                a["bufferView"] = put(data(accs[i]))
                a.pop("byteOffset", None)
            new_accs.append(a)
            moved[i] = len(new_accs) - 1
            return moved[i]
        assert "byteStride" not in views[a["bufferView"]], "Blender writes each accessor on its own"
        b, stride = data(a), None
        if i in normals:
            v = np.frombuffer(b, np.float32).reshape(-1, 3)
            q = np.zeros((len(v), 4), np.int8)
            q[:, :3] = np.clip(np.round(v * 127), -127, 127)
            b, stride = q.tobytes(), 4
            a["componentType"], a["normalized"] = BYTE, True
            a.pop("min", None), a.pop("max", None)
        target = views[accs[i]["bufferView"]].get("target")
        key = (b, a["componentType"], a["type"])
        if key not in seen:
            a["bufferView"] = put(b, stride, target)
            a.pop("byteOffset", None)
            new_accs.append(a)
            seen[key] = len(new_accs) - 1
        moved[i] = seen[key]
        return moved[i]

    for mesh in doc["meshes"]:
        for p in mesh["primitives"]:
            for k in p["attributes"]:
                p["attributes"][k] = place(p["attributes"][k])
            if "indices" in p:
                p["indices"] = place(p["indices"])
            for t in p.get("targets", []):
                for k in t:
                    t[k] = place(t[k])
    for im in doc.get("images", []):  # pictures ride along as they are
        if "bufferView" in im:
            v = views[im["bufferView"]]
            im["bufferView"] = put(blob[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
    while len(out) % 4:
        out.append(0)
    doc["bufferViews"], doc["accessors"], doc["buffers"] = new_views, new_accs, [{"byteLength": len(out)}]
    if normals:
        for k in ("extensionsUsed", "extensionsRequired"):
            doc[k] = sorted(set(doc.get(k, [])) | {"KHR_mesh_quantization"})
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(out)) + struct.pack("<I4s", len(text), b"JSON") + text
                     + struct.pack("<I4s", len(out), b"BIN\0") + bytes(out))
    return path.stat().st_size


def compress(path):
    """Draco-compresses a packed .glb in place, as the car's model is: a quarter of the size, no vertex more than 0.2 mm from where it was,
    shape keys as they were. Needs Node and the repository's packages (npm ci)."""
    subprocess.run(["node", str(REPOSITORY / "scripts" / "compress-model.mjs"), str(path)], cwd=REPOSITORY, check=True)
    return path.stat().st_size
