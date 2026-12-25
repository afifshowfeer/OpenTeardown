"""The game's solids as a `Draft_collision` collection in the open world.blend (PERF_PHYSICS_REVAMP.md phase 0, step 5).

The same solids the game's collision overlay (F9, `?debug=collision`) draws, from docs/collision/solids.ts (terrain.ts's
own build), as wireframes in one mesh per kind, coloured as in the game: cylinders green (low ones pale green), boxes
orange, boulders yellow, walls red, pieces fitted to the drawn model (hulls) purple, movables cyan. Build axes are Blender's (X east, Y north, Z up), so they sit on the
drawn world as they are.

Run it inside the open Blender (Text Editor > Run Script, or the MCP add-on) after
`node --experimental-strip-types docs/collision/solids.ts docs/collision/.solids` has written solids.json. It replaces any
earlier Draft_collision and does not save: save the file yourself when it looks right (the standing rule: never write
world.blend headless while Blender is open).
"""

import json
import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(bpy.data.filepath)) if bpy.data.filepath else os.getcwd()
SOLIDS = os.environ.get('DRAFT_SOLIDS') or os.path.join(HERE, '..', 'docs', 'collision', '.solids', 'solids.json')
NAME = 'Draft_collision'
COLOURS = {
    'cylinder': (0.25, 0.81, 0.35, 1), 'cylinder_low': (0.66, 0.94, 0.63, 1), 'box': (1.0, 0.55, 0.1, 1),
    'ellipsoid': (1.0, 0.85, 0.15, 1), 'wall': (0.95, 0.15, 0.1, 1), 'movable': (0.1, 0.9, 0.95, 1),
    'hull': (0.82, 0.38, 1.0, 1),
}
SEG = 12


def ring(cx, cy, z, rx, ry, yaw=0.0):
    c, s = math.cos(yaw), math.sin(yaw)
    out = []
    for k in range(SEG):
        a = 2 * math.pi * k / SEG
        x, y = rx * math.cos(a), ry * math.sin(a)
        out.append((cx + c * x - s * y, cy + s * x + c * y, z))
    return out


class Lines:
    def __init__(self):
        self.v, self.e = [], []

    def loop(self, pts):
        b = len(self.v)
        self.v += pts
        self.e += [(b + i, b + (i + 1) % len(pts)) for i in range(len(pts))]
        return b

    def seg(self, a, b):
        i = len(self.v)
        self.v += [a, b]
        self.e.append((i, i + 1))


def build(data):
    kinds = {k: Lines() for k in COLOURS}
    for s in data['solids']:
        sh = s['shape']
        if sh == 'cylinder':
            L = kinds['cylinder_low' if s.get('low') else 'cylinder']
            a = L.loop(ring(s['x'], s['y'], s['z0'], s['radius'], s['radius']))
            b = L.loop(ring(s['x'], s['y'], s['z1'], s['radius'], s['radius']))
            for k in range(0, SEG, 3):
                L.e.append((a + k, b + k))
        elif sh == 'box':
            L = kinds['box']
            (cx, cy, cz), (sx, sy, sz), yaw = s['centre'], s['size'], s['yaw']
            c, sn = math.cos(yaw), math.sin(yaw)
            corners = [(cx + c * x - sn * y, cy + sn * x + c * y) for x, y in ((-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2))]
            a = L.loop([(x, y, cz - sz / 2) for x, y in corners])
            b = L.loop([(x, y, cz + sz / 2) for x, y in corners])
            for k in range(4):
                L.e.append((a + k, b + k))
        elif sh == 'hull':
            L = kinds['hull']
            a = L.loop([(x, y, s['z0']) for x, y in s['points']])
            b = L.loop([(x, y, s['z1']) for x, y in s['points']])
            for k in range(len(s['points'])):
                L.e.append((a + k, b + k))
        elif sh == 'ellipsoid':
            L = kinds['ellipsoid']
            (cx, cy, cz), (ra, rb, rc), yaw = s['centre'], s['radii'], s['yaw']
            for f in (-0.6, 0.0, 0.6):
                w = math.sqrt(1 - f * f)
                L.loop(ring(cx, cy, cz + f * rc, ra * w, rb * w, yaw))
        else:
            L = kinds['wall']
            pts = s['points']
            for p0, p1 in zip(pts[:-1], pts[1:]):
                L.seg(tuple(p0), tuple(p1))
                L.seg((p0[0], p0[1], p0[2] + s['height']), (p1[0], p1[1], p1[2] + s['height']))
            for p in (pts[0], pts[-1]):
                L.seg(tuple(p), (p[0], p[1], p[2] + s['height']))
    for m in data['movables']:
        L = kinds['movable']
        h = m.get('height', 0.7)
        a = L.loop(ring(m['x'], m['y'], m['z'], m.get('foot', 0.2), m.get('foot', 0.2)))
        b = L.loop(ring(m['x'], m['y'], m['z'] + h, m.get('top', 0.06), m.get('top', 0.06)))
        for k in range(0, SEG, 3):
            L.e.append((a + k, b + k))
    return kinds


def main():
    with open(SOLIDS, encoding='utf8') as f:
        data = json.load(f)
    old = bpy.data.collections.get(NAME)
    if old:
        for o in list(old.objects):
            bpy.data.objects.remove(o)
        bpy.data.collections.remove(old)
    col = bpy.data.collections.new(NAME)
    bpy.context.scene.collection.children.link(col)
    for kind, L in build(data).items():
        if not L.v:
            continue
        me = bpy.data.meshes.new(f'{NAME}_{kind}')
        me.from_pydata(L.v, L.e, [])
        ob = bpy.data.objects.new(f'{NAME}_{kind}', me)
        ob.color = COLOURS[kind]
        ob.show_in_front = True
        col.objects.link(ob)
    print(f'{NAME}: {len(data["solids"])} solids, {len(data["movables"])} movables')


main()
