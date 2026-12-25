"""Collision from the drawn model alone, on a world already built (task 10 phase 2): for trying wb/collision.py.

    blender --background --factory-startup <world.blend> --python world/collision_run.py -- --out <export dir>

Reads the drawn objects from the open .blend and rewrites <export dir>/features.json (never the open world.blend: headless only).
"""
import importlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from wb import collision, footprint  # noqa: E402

importlib.reload(footprint)
importlib.reload(collision)
a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = a[a.index("--out") + 1] if "--out" in a else os.path.join(HERE, "export")
collision.run(out)
