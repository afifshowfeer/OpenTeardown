"""The terrain mesh, the sea, and a first sun and sky (world steps 1 and 2; light is refined in step 6)."""


import bpy
import numpy as np

from . import scene


def terrain_object(ground, mats, split=4):
    """The ground as a few square meshes (split x split), so Blender can draw and cull them separately.
    UVs in metres; the colour attributes `wb_masks` and `wb_looks` carry what it is made of."""
    coll = scene.collection("WB_Terrain")
    g = ground.grid
    n = g.n
    edges = np.linspace(0, n - 1, split + 1).astype(int)
    m = ground.masks
    masks = np.stack([m["rock"], m["sand"], m["forest"], m["dirt"]], axis=-1)
    looks = np.stack([m["scree"], m["damp"], m["bare"], np.ones_like(m["scree"])], axis=-1)
    objs = []
    for i in range(split):
        for j in range(split):
            r0, r1 = edges[i], edges[i + 1] + 1
            c0, c1 = edges[j], edges[j + 1] + 1
            x = g.x[r0:r1, c0:c1]
            y = g.y[r0:r1, c0:c1]
            z = g.height[r0:r1, c0:c1]
            rows, cols = z.shape
            verts = np.column_stack([x.ravel(), y.ravel(), z.ravel()])
            faces = scene.grid_faces(rows, cols)
            uv = scene.loop_values(verts[:, :2], faces)
            me = scene.make_mesh(f"terrain_{i}_{j}", verts, faces, uv)
            scene.point_color(me, "wb_masks", masks[r0:r1, c0:c1].reshape(-1, 4))
            scene.point_color(me, "wb_looks", looks[r0:r1, c0:c1].reshape(-1, 4))
            obj = scene.add_object(f"Terrain_{i}_{j}", me, coll, [mats["terrain"]])
            objs.append(obj)
    return objs


def sea(mats, half=4000.0):
    coll = scene.collection("WB_Sea")
    verts = np.array([[-half, -half, 0], [half, -half, 0], [half, half, 0], [-half, half, 0]], float)
    me = scene.make_mesh("sea", verts, np.array([[0, 1, 2, 3]]), smooth=False)
    obj = scene.add_object("Sea", me, coll, [mats["water"]])
    obj["surface"] = "water"
    return obj


def sun_and_sky():
    """The sun, sky, fog and baked terrain AO: world step 6, in atmosphere.py (reloaded here, since build.py
    reloads only the modules it imports itself). Runs after the terrain mesh, which the AO is baked onto."""
    import importlib
    from . import atmosphere
    importlib.reload(atmosphere.sky_picture)
    importlib.reload(atmosphere)
    return atmosphere.apply()


def credits():
    """CREDITS.md lines: the sky."""
    from . import sky
    return sky.credits()
