"""Builds the Test drive world in Blender. docs/TEST_DRIVE.md section 3.6 is the plan.

Headless, from the repository root (Blender 5.3):

    blender --background --python models/vehicles/aster-a1/world/build.py -- [--res 1k|2k] [--no-export] [--save] [--sights]

Or in a running Blender (as the MCP does), so the world can be watched as it is built:

    exec(open(path_to_this_file).read(), {"__file__": path_to_this_file, "__name__": "__main__", "WB_ARGS": [...]})

Each run deletes and rebuilds everything in the WB_ collections; the Reference car is kept once imported.
"""

import importlib
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402

# A live Blender keeps modules between runs: drop every wb module so helpers (scatter_*, bake_*, zone kits) are
# read fresh too, not only the modules reloaded by name below.
for _m in [m for m in sys.modules if m == "wb" or m.startswith("wb.")]:
    del sys.modules[_m]

import wb  # noqa: E402
from wb import export, geom, land, layout, materials, network, reference, roads, roughness, scene, surfaces, terrain  # noqa: E402
from wb import zones  # noqa: E402

# Pick up edits to the modules when re-run inside the same Blender session.
for module in (geom, layout, surfaces, network, terrain, scene, materials, land, roads, reference, export):
    importlib.reload(module)
importlib.reload(zones)


def _args():
    argv = globals().get("WB_ARGS")
    if argv is None:
        argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {"res": "2k", "export": True, "save": False, "car": True, "zones": None, "out": None, "blend": None,
            "no_scatter": False, "sights": False}
    it = iter(argv)
    for a in it:
        if a == "--res":
            opts["res"] = next(it)
        elif a == "--no-export":
            opts["export"] = False
        elif a == "--save":
            opts["save"] = True
        elif a == "--no-car":
            opts["car"] = False
        elif a == "--no-scatter":  # skip step 5 (quicker trial builds of a zone)
            opts["no_scatter"] = True
        elif a == "--sights":  # only the sights along the roads, into an export that is there (wb/bake_sights.py alone)
            opts["sights"] = True
        elif a == "--zones":  # build only these zones (comma separated); the rest of the island is always built
            opts["zones"] = next(it).split(",")
        elif a == "--out":  # export somewhere other than world/export (for trial runs)
            opts["out"] = next(it)
        elif a == "--blend":  # save the .blend somewhere other than world/world.blend (implies --save)
            opts["blend"] = next(it)
            opts["save"] = True
    return opts


def _optional(name):
    """A wb module that may not exist yet, reloaded so a live Blender picks up edits."""
    try:
        return importlib.reload(importlib.import_module(name))
    except ModuleNotFoundError as e:
        if e.name == name:
            return None
        raise


def _redraw():
    """Lets a live Blender show the stage just finished (does nothing headless)."""
    if bpy.app.background:
        return
    try:
        bpy.ops.wm.redraw_timer(type="DRAW_WIN_SWAP", iterations=1)
    except RuntimeError:
        pass


def main():
    opts = _args()
    times = {}

    def stage(name, fn):
        t = time.time()
        result = fn()
        times[name] = time.time() - t
        print(f"[world] {name}: {times[name]:.1f} s", flush=True)
        _redraw()
        return result

    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.length_unit = "METERS"
    # Poly Haven through the MCP is switched on per scene: keep it on in the world's file.
    if hasattr(bpy.context.scene, "blendermcp_use_polyhaven"):
        bpy.context.scene.blendermcp_use_polyhaven = True

    built, nodes, problems = stage("road network", lambda: network.build(strict=False))
    for p in problems:
        print(f"[world] PROBLEM: {p}")
    print(network.report(built, nodes, problems))
    ground = stage("terrain", lambda: terrain.build(built, nodes))
    if opts["sights"]:
        from wb import bake_sights
        zctx = zones.context(built, nodes, ground, None, opts)
        stage("zones: ground", lambda: zones.shape_ground(zctx))
        stage("sights", lambda: bake_sights.alone(opts["out"] or os.path.join(HERE, "export"), zctx))
        return
    mats = stage("materials", lambda: materials.library(opts["res"]))
    zctx = zones.context(built, nodes, ground, mats, opts)
    stage("zones: ground", lambda: zones.shape_ground(zctx, opts["zones"]))
    stage("terrain mesh", lambda: land.terrain_object(ground, mats))
    stage("sea, sun and sky", lambda: (land.sea(mats), land.sun_and_sky()))
    features = stage("roads", lambda: roads.build(built, nodes, mats))
    features = features + stage("zones", lambda: zones.build(zctx, opts["zones"]))
    features.append(roughness.grit())  # the loose shoulders' unevenness: felt, not drawn
    # Step 5: nature and scatter (wb/scatter.py, when present). Returns {kind: [[x, y, z, yaw, scale], ...]}.
    scatter_mod = _optional("wb.scatter")
    placements = stage("scatter", lambda: scatter_mod.build(zctx, features)) if scatter_mod and not opts["no_scatter"] else {}
    from wb import stones as loose
    importlib.reload(loose)
    stones = stage("loose stones", lambda: loose.build(zctx))
    if opts["car"]:
        stage("reference car", lambda: reference.place_car(at=(0.0, -60.0, layout.PADS[0]["z"] + roads.LIFT)))
    if opts["export"]:
        out = opts["out"] or os.path.join(HERE, "export")
        sizes = stage("export", lambda: export.write(out, ground, built, nodes, features, scatter=placements, stones=stones))
        for name, size in sorted(sizes.items()):
            print(f"[world]   {out}/{name}: {size / 1024:.0f} KB")
        # Task 10 phase 2: every solid drawn object's collision worked out from its mesh (docs/collision/kinds.md).
        from wb import collision, footprint
        importlib.reload(footprint)
        importlib.reload(collision)
        stage("collision", lambda: collision.run(out))
    if opts["export"] and not opts["out"]:
        with open(os.path.join(HERE, "CREDITS.md"), "w", encoding="utf-8") as f:
            f.write("# World credits\n\nTextures from [Poly Haven](https://polyhaven.com), all CC0 (no credit required; "
                    "listed so it is clear where each came from).\n\n")
            f.write("\n".join(materials.credits() + land.credits()) + "\n")
            if scatter_mod and hasattr(scatter_mod, "credits"):
                f.write("\nModels from Poly Haven, all CC0 (step 5, nature and scatter):\n\n"
                        + "\n".join(scatter_mod.credits()) + "\n")
    if opts["save"]:
        bpy.ops.wm.save_as_mainfile(filepath=opts["blend"] or os.path.join(HERE, "world.blend"))
    print(f"[world] done in {sum(times.values()):.1f} s")


if __name__ == "__main__":
    main()
