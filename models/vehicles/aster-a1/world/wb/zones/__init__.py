"""The zones in detail (world step 4, docs/TEST_DRIVE.md section 3.6). One module per zone, so each can be
built and reviewed on its own.

A zone module may define any of these (all optional):

    NAME = "yard"                                  # the module's short name, as in ORDER below
    shape_ground(ctx)                              # after terrain.build, before the terrain mesh: edit
                                                   # ctx.ground.grid.height (numpy) for ramps, ruts, dips
    build(ctx) -> list[dict]                       # make the zone's objects; return its physics features
    checks(ctx, check)                             # headless checks: check(ok: bool, what: str)

`ctx` (a SimpleNamespace) carries: roads (list), by_name (dict name -> road), nodes, ground, mats (the material
library; add a zone's own materials with wb.materials.flat/paint/pbr), opts, and coll(name), which gives the
zone's own collection WB_Zone_<name> (emptied each run). Features are dicts with at least "kind" and "zone"
(the zone number of section 3.2) plus the shape the physics needs, in the build's axes (X east, Y north, Z up).

Zone modules own only their own file (and any data or helper files named after them, such as yard_*.py).
They do not edit layout.py, terrain.py, roads.py, export.py or build.py.
"""

import importlib
import types

# Build order. A module missing from wb/zones/ is skipped.
ORDER = ["yard", "skid_pad", "potholes", "rock_garden", "mountain", "straight", "town", "forest", "suspension", "sights"]


def modules(only=None):
    found = []
    for name in ORDER:
        if only and name not in only:
            continue
        try:
            mod = importlib.import_module(f"wb.zones.{name}")
        except ModuleNotFoundError as e:
            if e.name == f"wb.zones.{name}":
                continue
            raise
        importlib.reload(mod)
        found.append(mod)
    return found


def context(roads, nodes, ground, mats=None, opts=None):
    from .. import scene
    return types.SimpleNamespace(
        roads=roads, by_name={r.name: r for r in roads}, nodes=nodes, ground=ground, mats=mats, opts=opts or {},
        coll=lambda name: scene.collection(f"Zone_{name}"),
    )


def shape_ground(ctx, only=None):
    for mod in modules(only):
        if hasattr(mod, "shape_ground"):
            mod.shape_ground(ctx)


def build(ctx, only=None):
    from . import mountain_kit
    mountain_kit.use_ground(ctx.ground)  # posts are buried to reach the coarse terrain levels
    features = []
    for mod in modules(only):
        if hasattr(mod, "build"):
            got = mod.build(ctx) or []
            print(f"[world]   zone {mod.__name__.split('.')[-1]}: {len(got)} features", flush=True)
            features.extend(got)
    return features


def checks(ctx, check, only=None):
    for mod in modules(only):
        if hasattr(mod, "checks"):
            mod.checks(ctx, check)
