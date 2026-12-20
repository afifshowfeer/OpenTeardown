"""Thinned copies of the heaviest merged meshes (world revamp, phase 4): the road surfaces are drawn at a metre's step
everywhere, which is felt by the wheels but not seen from a street away. objects_far.glb holds a copy of each tile of
them with a fraction of the triangles; the Light level draws it for tiles away from the camera (src/scene/World.tsx),
the Full level never loads it. Vertex attributes (the ground shader's, colours) are carried along by the collapse.

The collapse runs in a second Blender with nothing open (this file is its script) and a time limit, so a tile that
makes it run for ever stops the build and never freezes the Blender somebody is working in.
"""

import os
import subprocess
import sys
import tempfile

import numpy as np

# Material: share of the triangles kept, and the tiles too small to bother with.
KEEP = {"WB_ground": 0.11, "WB_ground_rough": 0.11, "WB_ground_standing": 0.18, "WB_plain": 0.33, "WB_plain_metal": 0.33}
LEAST = 400


def thin(attrs, index, keep):
    """(attributes, index) of a glTF primitive (N x k arrays, T x 3) after an edge collapse to `keep` of its triangles."""
    import bpy
    pos = attrs["POSITION"]
    me = bpy.data.meshes.new("WB_tmp_far")
    me.vertices.add(len(pos))
    me.vertices.foreach_set("co", pos.astype(np.float32).ravel())
    me.loops.add(index.size)
    me.loops.foreach_set("vertex_index", index.astype(np.int32).ravel())
    me.polygons.add(len(index))
    me.polygons.foreach_set("loop_start", np.arange(0, index.size, 3, dtype=np.int32))
    others = [k for k in attrs if k != "POSITION"]
    for k in others:
        a = np.zeros((len(pos), 4), np.float32)
        v = attrs[k].reshape(len(pos), -1)
        a[:, :v.shape[1]] = v
        me.attributes.new(k, "FLOAT_COLOR", "POINT").data.foreach_set("color", a.ravel())
    me.update(calc_edges=True)
    me.validate()  # a doubled or folded face makes the collapse run for ever
    obj = bpy.data.objects.new("WB_tmp_far", me)
    scene = bpy.context.scene
    scene.collection.objects.link(obj)
    mod = obj.modifiers.new("thin", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = keep
    mod.use_collapse_triangulate = True
    layer = scene.view_layers[0]
    layer.update()
    ev = obj.evaluated_get(layer.depsgraph)
    out = ev.to_mesh()
    n = len(out.vertices)
    co = np.empty(n * 3, np.float32)
    out.vertices.foreach_get("co", co)
    out.calc_loop_triangles()
    tri = np.empty(len(out.loop_triangles) * 3, np.int32)
    out.loop_triangles.foreach_get("vertices", tri)
    new = {"POSITION": co.reshape(-1, 3)}
    for k in others:
        a = np.empty(n * 4, np.float32)
        out.attributes[k].data.foreach_get("color", a)
        width = attrs[k].reshape(len(pos), -1).shape[1]
        a = a.reshape(-1, 4)[:, :width]
        if k == "NORMAL":
            a = a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-6)
        new[k] = (a[:, 0] if attrs[k].ndim == 1 else a).astype(attrs[k].dtype)
    ev.to_mesh_clear()
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(me)
    tri = tri.reshape(-1, 3)
    used, back = np.unique(tri, return_inverse=True)
    return {k: np.ascontiguousarray(v[used]) for k, v in new.items()}, back.reshape(-1, 3).astype(np.uint32)


def thin_all(tiles):
    """[(attributes, index)] thinned, for [(attributes, index, share kept)]; an attribute may be (array, normalized)."""
    import bpy
    if not tiles:
        return []
    with tempfile.TemporaryDirectory(prefix="wb_far_") as tmp:
        given, made = os.path.join(tmp, "in.npz"), os.path.join(tmp, "out.npz")
        data = {"keep": np.array([k for _, _, k in tiles])}
        flags = []
        for n, (attrs, index, _) in enumerate(tiles):
            data[f"{n}|index"] = index.reshape(-1, 3)
            flags.append({k: v[1] for k, v in attrs.items() if isinstance(v, tuple)})
            for k, v in attrs.items():
                data[f"{n}|{k}"] = v[0] if isinstance(v, tuple) else v
        np.savez(given, **data)
        run = subprocess.run([bpy.app.binary_path, "--background", "--factory-startup", "--python-exit-code", "3",
                              "--python", os.path.abspath(__file__), "--", given, made],
                             capture_output=True, text=True, errors="replace", timeout=300)
        if run.returncode or not os.path.exists(made):
            raise RuntimeError("thinning the road meshes failed:\n" + run.stdout[-2000:] + run.stderr[-2000:])
        out = [({}, None) for _ in tiles]
        with np.load(made) as z:
            for name in z.files:
                n, k = name.split("|", 1)
                n = int(n)
                if k == "index":
                    out[n] = (out[n][0], z[name])
                else:
                    out[n][0][k] = (z[name], flags[n][k]) if k in flags[n] else z[name]
    return out


def _main(given, made):
    out = {}
    with np.load(given) as z:
        tiles = {}
        for name in z.files:
            if name != "keep":
                n, k = name.split("|", 1)
                tiles.setdefault(int(n), {})[k] = z[name]
        for n, attrs in tiles.items():
            attrs, index = thin(attrs, attrs.pop("index"), float(z["keep"][n]))
            out[f"{n}|index"] = index
            out.update((f"{n}|{k}", v) for k, v in attrs.items())
    np.savez(made, **out)


if __name__ == "__main__":
    _main(*sys.argv[sys.argv.index("--") + 1:])
