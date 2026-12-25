"""Collision audit (PERF_PHYSICS_REVAMP.md phase 0, step 6): drawn against felt, object by object.

Run headless, never on the open world.blend (it imports the shipped glbs into an empty scene and writes nothing back):

    blender --background --factory-startup --python world/collision_audit.py -- [--export world/export] [--out docs/collision]
        [--pictures fails|all] [--only sights]  (--only sights: the sights' rows and pictures alone, into another --out)

For every drawn object in objects.glb and sights_near.glb, and for each of the scatter's kinds, its footprint in the car's
height band (BAND above the felt ground: where bumpers, doors and wheel arches meet things) against the footprint of the
game's own solids there (docs/collision/solids.ts dumps them from terrain.ts, so this is what the car feels).

  drawn:  the object's triangles between BAND[0] and BAND[1] above the ground, seen from above, closed shells filled.
  felt:   the solids' slices in the same band (cylinder, box, boulder, wall), exactly as src/sim/vehicle.ts meets them.

Per object: written kind (solid when something is felt there, movable, drive-through when nothing is), intersection over
union, worst gap (felt edge outside the drawn one: an invisible wall), uncovered drawn area (drawn, nothing felt: the car
goes into it) and how deep. And every solid with nothing drawn. Writes docs/collision/audit.md, audit.json and pictures
of the ten worst (grey drawn only, red felt only, green both).

Grid: CELL (4 cm) for objects up to 100 m across, coarser past that (the table gives the cell). All figures provisional.
"""

import json
import math
import os
import subprocess
import sys
import time

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)  # models/vehicles/aster-a1

BAND = (0.2, 1.4)  # m above the felt ground (provisional)
TRUNK = (0.2, 0.3)  # a tree's trunk below its lowest branches (provisional)
CELL = 0.04
MAX_CELLS = 2500
IOU_MIN = 0.9  # section 3
GAP_MAX = 0.10  # section 3: no felt edge more than 10 cm outside the drawn one
REACH = 2.0  # distances are measured up to this far


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opt = {'export': os.path.join(HERE, 'export'), 'out': os.path.join(ROOT, 'docs', 'collision')}
    for i in range(0, len(a) - 1, 2):
        opt[a[i].lstrip('-')] = a[i + 1]
    return opt


OPT = args()
EXPORT = os.path.abspath(OPT['export'])
OUT = os.path.abspath(OPT['out'])
os.makedirs(os.path.join(OUT, 'worst'), exist_ok=True)
T0 = time.time()


def log(*a):
    print(f'[audit {time.time() - T0:6.1f}s]', *a, flush=True)


# ------------------------------------------------------------------ the felt side, from the game's own code

DUMP = os.path.join(OUT, '.solids')
subprocess.run(['node', '--experimental-strip-types', '--no-warnings', os.path.join(ROOT, 'docs', 'collision', 'solids.ts'), DUMP, EXPORT],
               check=True, cwd=ROOT)
with open(os.path.join(DUMP, 'solids.json'), encoding='utf8') as f:
    FELT = json.load(f)
GH = FELT['ground']
GROUND = np.fromfile(os.path.join(DUMP, 'ground.f32'), dtype='<f4').reshape(GH['size'][1], GH['size'][0])
_fine = FELT.get('fine') or {'step': 0.1, 'windows': []}
FINE_STEP = _fine['step']
FINE_W = [(w['origin'], w['size'], w['offset']) for w in _fine['windows']]
FINE = np.fromfile(os.path.join(DUMP, 'fine.f32'), dtype='<f4') if FINE_W else np.zeros(0, dtype='<f4')
COVER = np.zeros(GROUND.shape, dtype=bool)  # the 1 m cells some window touches: only points there are looked up again
for (_x0, _y0), (_nx, _ny), _ in FINE_W:
    _i0, _j0 = int(_x0 - GH['origin'][0]), int(_y0 - GH['origin'][1])
    COVER[max(0, _j0):_j0 + int(_ny * FINE_STEP) + 2, max(0, _i0):_i0 + int(_nx * FINE_STEP) + 2] = True


def ground(x, y):
    """height() bilinear from the 1 m grid (x, y arrays)."""
    u = np.clip(np.asarray(x, dtype=np.float64) - GH['origin'][0], 0, GH['size'][0] - 1.001)
    v = np.clip(np.asarray(y, dtype=np.float64) - GH['origin'][1], 0, GH['size'][1] - 1.001)
    i = np.floor(u).astype(np.int64)
    j = np.floor(v).astype(np.int64)
    fu, fv = u - i, v - j
    g = GROUND
    out = (g[j, i] * (1 - fu) * (1 - fv) + g[j, i + 1] * fu * (1 - fv) + g[j + 1, i] * (1 - fu) * fv + g[j + 1, i + 1] * fu * fv)
    if not FINE_W:
        return out
    # Over the shapes with steps (a ramp's side, a kerb), the highest felt ground within 10 to 20 cm: a drawn step face is the
    # ground's own, felt by the ground, not a thing standing in the band.
    shape = np.shape(out)
    at = np.nonzero(np.broadcast_to(COVER[j, i], shape).reshape(-1))[0]
    if not len(at):
        return out
    xf = np.broadcast_to(np.asarray(x, dtype=np.float64), shape).reshape(-1)[at]
    yf = np.broadcast_to(np.asarray(y, dtype=np.float64), shape).reshape(-1)[at]
    of = np.array(out, dtype=np.float64).reshape(-1)
    for (x0, y0), (nx, ny), off in FINE_W:
        m = (xf >= x0) & (xf <= x0 + (nx - 1) * FINE_STEP) & (yf >= y0) & (yf <= y0 + (ny - 1) * FINE_STEP)
        if not m.any():
            continue
        ii = np.clip(np.floor((xf[m] - x0) / FINE_STEP).astype(np.int64), 0, nx - 2)
        jj = np.clip(np.floor((yf[m] - y0) / FINE_STEP).astype(np.int64), 0, ny - 2)
        w = FINE[off:off + nx * ny].reshape(ny, nx)
        of[at[m]] = np.max([w[np.clip(jj + b, 0, w.shape[0] - 1), np.clip(ii + a, 0, w.shape[1] - 1)] for a in (-1, 0, 1, 2) for b in (-1, 0, 1, 2)], axis=0)
    return of.reshape(shape) if shape else float(of[0])


# ------------------------------------------------------------------ the drawn side

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)


def load(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(EXPORT, name))
    return [o for o in bpy.data.objects if o not in before and o.type == 'MESH']


def tris_of(obj, matrix=None):
    m = obj.data
    m.calc_loop_triangles()
    nv, nt = len(m.vertices), len(m.loop_triangles)
    co = np.empty(nv * 3, dtype=np.float64)
    m.vertices.foreach_get('co', co)
    co = co.reshape(nv, 3)
    t = np.empty(nt * 3, dtype=np.int64)
    m.loop_triangles.foreach_get('vertices', t)
    t = t.reshape(nt, 3)
    M = np.array(matrix if matrix is not None else obj.matrix_world)
    co = co @ M[:3, :3].T + M[:3, 3]
    return co, t


def connect(n, a, b):
    """Connected components of n nodes joined by edges (a, b): a label per node (repeated min and pointer jumping)."""
    parent = np.arange(n)
    while True:
        pa, pb = parent[a], parent[b]
        diff = pa != pb
        if not diff.any():
            break
        m = np.minimum(pa[diff], pb[diff])
        np.minimum.at(parent, pa[diff], m)
        np.minimum.at(parent, pb[diff], m)
        while True:
            p2 = parent[parent]
            if np.array_equal(p2, parent):
                break
            parent = p2
    return parent


def components(n, tris):
    """Loose parts: a label per vertex."""
    return connect(n, np.concatenate([tris[:, 0], tris[:, 1]]), np.concatenate([tris[:, 1], tris[:, 2]]))


def band_samples(co, tris, flat=False, band=None):
    """Points on the triangles, CELL/2 apart, that lie in the band: (x, y, triangle index)."""
    BAND = band or globals()['BAND']
    p = co[tris]  # (n, 3, 3)
    if flat:
        h = p[:, :, 2]
    else:
        h = p[:, :, 2] - ground(p[:, :, 0], p[:, :, 1])
    keep = (h.min(axis=1) <= BAND[1]) & (h.max(axis=1) >= BAND[0])
    idx = np.nonzero(keep)[0]
    if len(idx) == 0:
        return np.zeros((0, 2)), np.zeros(0, dtype=np.int64)
    p = p[idx]
    e = np.maximum(np.maximum(np.linalg.norm(p[:, 1] - p[:, 0], axis=1), np.linalg.norm(p[:, 2] - p[:, 1], axis=1)),
                   np.linalg.norm(p[:, 0] - p[:, 2], axis=1))
    steps = np.clip(np.ceil(e / (CELL / 2)).astype(np.int64), 1, 1500)
    xs, ys, ts = [], [], []
    for s in np.unique(steps):
        sel = np.nonzero(steps == s)[0]
        i, j = np.meshgrid(np.arange(s + 1), np.arange(s + 1), indexing='ij')
        ok = (i + j) <= s
        u = (i[ok] / s)[None, :, None]
        v = (j[ok] / s)[None, :, None]
        for c0 in range(0, len(sel), max(1, 4_000_000 // u.shape[1])):
            q = p[sel[c0:c0 + max(1, 4_000_000 // u.shape[1])]]
            pts = q[:, 0:1] * (1 - u - v) + q[:, 1:2] * u + q[:, 2:3] * v  # (k, m, 3)
            hh = pts[..., 2] if flat else pts[..., 2] - ground(pts[..., 0], pts[..., 1])
            inb = (hh >= BAND[0]) & (hh <= BAND[1])
            k = np.nonzero(inb)
            xs.append(pts[..., 0][k])
            ys.append(pts[..., 1][k])
            ts.append(idx[sel[c0:c0 + max(1, 4_000_000 // u.shape[1])]][k[0]])
    return np.stack([np.concatenate(xs), np.concatenate(ys)], axis=1), np.concatenate(ts)


def dilate(m, square):
    o = m.copy()
    o[1:, :] |= m[:-1, :]
    o[:-1, :] |= m[1:, :]
    o[:, 1:] |= m[:, :-1]
    o[:, :-1] |= m[:, 1:]
    if square:
        o[1:, 1:] |= m[:-1, :-1]
        o[:-1, :-1] |= m[1:, 1:]
        o[1:, :-1] |= m[:-1, 1:]
        o[:-1, 1:] |= m[1:, :-1]
    return o


def fill_holes(m):
    """Cells not reachable from the border without crossing the drawn: inside a closed shell."""
    pad = np.pad(m, 1)
    free = ~pad
    idx = np.arange(pad.size).reshape(pad.shape)
    h = free[:, :-1] & free[:, 1:]
    v = free[:-1, :] & free[1:, :]
    a = np.concatenate([idx[:, :-1][h], idx[:-1, :][v]])
    b = np.concatenate([idx[:, 1:][h], idx[1:, :][v]])
    lab = connect(pad.size, a, b)
    outside = (lab == lab[0]).reshape(pad.shape)  # the padded border is all outside
    return ~outside[1:-1, 1:-1]


class Part:
    """A loose part's footprint in the band, on the global CELL lattice: mask over [i0, i0+w) x [j0, j0+h)."""

    def __init__(self, label, xy):
        ij = np.floor(xy / CELL).astype(np.int64)
        self.label = label
        self.i0, self.j0 = int(ij[:, 0].min()), int(ij[:, 1].min())
        w, h = int(ij[:, 0].max()) - self.i0 + 1, int(ij[:, 1].max()) - self.j0 + 1
        self.mask = np.zeros((h, w), dtype=bool)
        self.mask[ij[:, 1] - self.j0, ij[:, 0] - self.i0] = True
        self.box = (self.i0 * CELL, self.j0 * CELL, (self.i0 + w) * CELL, (self.j0 + h) * CELL)


# ------------------------------------------------------------------ felt footprints

def felt_mask(s, x0, y0, cell, w, h, flat=False):
    """The solid's slice in the band, sampled at cell centres of the raster at (x0, y0)."""
    xs = x0 + (np.arange(w) + 0.5) * cell
    ys = y0 + (np.arange(h) + 0.5) * cell
    X, Y = np.meshgrid(xs, ys)
    sh = s['shape']
    if sh == 'hulls':
        out = None
        for p in s['pieces']:
            m = felt_mask(p, x0, y0, cell, w, h, flat)
            if m is not None:
                out = m if out is None else out | m
        return out
    if sh == 'cylinder':
        g = 0.0 if flat else float(ground(s['x'], s['y']))
        top = s['z1'] + (0.3 if s.get('low') else 0)
        if s['z0'] > g + BAND[1] or top < g + BAND[0]:
            return None
        return (X - s['x']) ** 2 + (Y - s['y']) ** 2 < s['radius'] ** 2
    if sh == 'hull':
        pts = s['points']
        # In the band somewhere under it: its top over the lowest ground at its corners (a kerb's top level with the pad behind it
        # stands over the road before it), its foot under the highest.
        gc = np.zeros(1) if flat else np.asarray(ground(np.array([p[0] for p in pts]), np.array([p[1] for p in pts])), dtype=np.float64)
        if s['z0'] > float(gc.max()) + BAND[1] or s['z1'] < float(gc.min()) + BAND[0]:
            return None
        inside = np.ones(X.shape, dtype=bool)
        n = len(pts)
        area2 = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
        sgn = 1 if area2 > 0 else -1
        for i in range(n):
            ax, ay = pts[i]
            bx, by = pts[(i + 1) % n]
            inside &= sgn * ((bx - ax) * (Y - ay) - (by - ay) * (X - ax)) > 0
        if not flat and inside.any():
            # Felt in the band cell by cell, over each cell's own ground (a sign's board at roof height dips into the band only
            # where the ground falls away under it).
            jj, ii = np.nonzero(inside)
            gz = np.asarray(ground(X[jj, ii], Y[jj, ii]), dtype=np.float64)
            out = (s['z0'] > gz + BAND[1]) | (s['z1'] < gz + BAND[0])
            inside[jj[out], ii[out]] = False
        return inside
    if sh in ('box', 'ellipsoid'):
        cx, cy, cz = s['centre']
        g = 0.0 if flat else float(ground(cx, cy))
        c, sn = math.cos(s['yaw']), math.sin(s['yaw'])
        lx = c * (X - cx) + sn * (Y - cy)
        ly = -sn * (X - cx) + c * (Y - cy)
        if sh == 'box':
            sx, sy, sz = s['size']
            if cz - sz / 2 > g + BAND[1] or cz + sz / 2 < g + BAND[0]:
                return None
            return (np.abs(lx) < sx / 2) & (np.abs(ly) < sy / 2)
        a, b, cc = s['radii']
        lo, hi = max(cz - cc, g + BAND[0]), min(cz + cc, g + BAND[1])
        if lo > hi:
            return None
        zc = min(max(cz, lo), hi)
        wide = 1 - ((zc - cz) / cc) ** 2
        if wide <= 0:
            return None
        k = math.sqrt(wide)
        return (lx / (a * k)) ** 2 + (ly / (b * k)) ** 2 < 1
    # wall: each segment a strip `thickness` wide, half a thickness past its ends
    out = np.zeros(X.shape, dtype=bool)
    half = s['thickness'] / 2
    any_ = False
    pts = s['points']
    for p0, p1 in zip(pts[:-1], pts[1:]):
        ex, ey = p1[0] - p0[0], p1[1] - p0[1]
        ln = math.hypot(ex, ey)
        if ln < 1e-6:
            continue
        mx, my = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
        g = 0.0 if flat else float(ground(mx, my))
        base = (p0[2] + p1[2]) / 2
        if base > g + BAND[1] or base + s['height'] < g + BAND[0]:
            continue
        any_ = True
        ux, uy = ex / ln, ey / ln
        along = (X - p0[0]) * ux + (Y - p0[1]) * uy
        side = -(X - p0[0]) * uy + (Y - p0[1]) * ux
        out |= (along > -half) & (along < ln + half) & (np.abs(side) < half)
    return out if any_ else None


def felt_box(s):
    sh = s['shape']
    if sh == 'cylinder':
        r = s['radius']
        return (s['x'] - r, s['y'] - r, s['x'] + r, s['y'] + r)
    if sh == 'hulls':
        bs = [felt_box(p) for p in s['pieces']]
        return (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))
    if sh == 'hull':
        xs = [p[0] for p in s['points']]
        ys = [p[1] for p in s['points']]
        return (min(xs), min(ys), max(xs), max(ys))
    if sh == 'box':
        r = math.hypot(s['size'][0], s['size'][1]) / 2
    elif sh == 'ellipsoid':
        r = max(s['radii'][0], s['radii'][1])
    else:
        xs = [p[0] for p in s['points']]
        ys = [p[1] for p in s['points']]
        t = s['thickness']
        return (min(xs) - t, min(ys) - t, max(xs) + t, max(ys) + t)
    return (s['centre'][0] - r, s['centre'][1] - r, s['centre'][0] + r, s['centre'][1] + r)


# ------------------------------------------------------------------ measuring one object

def measure(drawn, felt, cell):
    """IoU, worst gap (felt outside drawn), uncovered drawn share and depth (drawn outside felt), in metres."""
    both = drawn & felt
    union = drawn | felt
    iou = both.sum() / max(1, union.sum())
    steps = int(REACH / cell)

    def reach(src, dst):
        # How far src must grow to cover dst (octagonal metric, within ~8 % of straight-line).
        need = dst & ~src
        if not need.any():
            return 0.0
        if not src.any():
            return None
        r = src
        for k in range(1, steps + 1):
            r = dilate(r, k % 2 == 0)
            if not (need & ~r).any():
                return k * cell
        return None  # further than REACH
    gap = reach(drawn, felt) if felt.any() else 0.0
    uncovered = (drawn & ~felt).sum() / max(1, drawn.sum())
    depth = reach(felt, drawn) if felt.any() else None
    return float(iou), gap, float(uncovered), depth


def iou_within(drawn, felt):
    """Intersection over union with one cell's tolerance (task 10 phase 2, provisional): a cell agrees when the other side
    has something within one cell of it. On a 4 cm grid a 4 cm board or post cannot reach 0.9 by plain IoU however well it is
    fitted (2 mm would do it); this is the figure the verdict uses, the plain one stays in the table."""
    if not drawn.any() and not felt.any():
        return 1.0
    dd, df = dilate(drawn, True), dilate(felt, True)
    agree = (felt & dd).sum() + (drawn & df).sum()
    disagree = (felt & ~dd).sum() + (drawn & ~df).sum()
    return float(agree / max(1, agree + disagree))


def picture(path, drawn, felt, scale):
    h, w = drawn.shape
    img = np.ones((h, w, 4), dtype=np.float32)
    img[..., :3] = 0.08
    img[drawn & ~felt, :3] = (0.75, 0.75, 0.75)
    img[felt & ~drawn, :3] = (0.9, 0.15, 0.1)
    img[drawn & felt, :3] = (0.2, 0.7, 0.3)
    k = max(1, int(scale))
    img = np.repeat(np.repeat(img, k, axis=0), k, axis=1)
    im = bpy.data.images.new('audit', img.shape[1], img.shape[0], alpha=True)
    im.pixels.foreach_set(img.ravel())
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    bpy.data.images.remove(im)


# ------------------------------------------------------------------ 1. the scatter's kinds (each at scale 1, flat ground)

log('importing glbs')
scatter_objs = {o.name: o for o in load('scatter.glb')}
sight_objs = {o.name: o for o in load('sights_near.glb')}
world_objs = [o for o in load('objects.glb') if o.name != 'Sea']

with open(os.path.join(EXPORT, 'scatter.json'), encoding='utf8') as f:
    SCATTER = json.load(f)
rows = []
pictures = {}
for kind, info in FELT['scatterKinds'].items():
    node = SCATTER['kinds'][kind].get('near', {}).get('node') or f'Scatter_{kind}'
    o = scatter_objs.get(node)
    row = {'object': f'scatter {kind}', 'source': 'scatter.glb', 'count': info['count'], 'written': info['written'], 'cell': CELL}
    if o is None:
        row['note'] = f'no mesh {node}'
        rows.append(row)
        continue
    co, t = tris_of(o, np.eye(4))
    # A tree (crown materials): the trunk between its roots and its lowest branches is the solid; the branches above
    # are drive-through (the car brushes through them). Provisional.
    tree = any('crown' in m.name for m in o.data.materials) and info['solid'] is not None
    band = TRUNK if tree else BAND
    row['band'] = list(band)
    if tree:
        # Its trunk only: the needles and leaves (cards) are brushed through (docs/collision/kinds.md, task 10 phase 2).
        mi = np.empty(len(o.data.loop_triangles), dtype=np.int64)
        o.data.loop_triangles.foreach_get('material_index', mi)
        trunk = np.array([not any(w in (m.name if m else '') for w in ('twigs', 'leaves')) for m in o.data.materials])
        t = t[trunk[mi]]
    xy, _ = band_samples(co, t, flat=True, band=band)
    sol = info['solid']
    fit = info.get('fit')
    row['fitted'] = bool(fit)
    if len(xy) == 0:
        row.update(drawn=False, note='nothing drawn in the band')
        rows.append(row)
        continue
    part = Part(kind, xy)
    pad = 10
    x0, y0 = (part.i0 - pad) * CELL, (part.j0 - pad) * CELL
    h, w = part.mask.shape[0] + 2 * pad, part.mask.shape[1] + 2 * pad
    drawn = np.zeros((h, w), dtype=bool)
    drawn[pad:pad + part.mask.shape[0], pad:pad + part.mask.shape[1]] = part.mask
    drawn = fill_holes(drawn)
    felt = np.zeros_like(drawn)
    if sol:
        s = dict(sol)
        if fit and fit['shape'] == 'cylinder':
            s = dict(shape='cylinder', x=fit['offset'][0], y=fit['offset'][1], radius=fit['radius'], z0=0, z1=fit['height'], low=fit['height'] < 1)
        elif fit and fit['shape'] == 'ellipsoid':
            s = dict(shape='ellipsoid', centre=[fit['offset'][0], fit['offset'][1], 0], radii=fit['radii'], yaw=fit['yaw'])
        elif fit and fit['shape'] == 'hull':
            s = dict(shape='hulls', pieces=[dict(shape='hull', points=p, z0=fit['z0'], z1=fit['height']) for p in fit['pieces']])
        elif s['shape'] == 'cylinder':
            s.update(x=0, y=0, z0=0, z1=s['height'], low=s['height'] < 1)
        elif s['shape'] == 'box':
            s.update(centre=[0, 0, 0], yaw=0)
        else:
            s.update(centre=[0, 0, 0], yaw=0)
        # Grow the raster to hold the whole solid.
        bx = felt_box(s)
        x1 = max(x0 + w * CELL, bx[2] + pad * CELL)
        y1 = max(y0 + h * CELL, bx[3] + pad * CELL)
        oi = max(0, int(math.ceil((x0 - (bx[0] - pad * CELL)) / CELL)))
        oj = max(0, int(math.ceil((y0 - (bx[1] - pad * CELL)) / CELL)))
        x0, y0 = x0 - oi * CELL, y0 - oj * CELL
        W, H = max(oi + w, int(math.ceil((x1 - x0) / CELL))), max(oj + h, int(math.ceil((y1 - y0) / CELL)))
        d2 = np.zeros((H, W), dtype=bool)
        d2[oj:oj + h, oi:oi + w] = drawn
        drawn = d2
        fm = felt_mask(s, x0, y0, CELL, W, H, flat=True)
        felt = fm if fm is not None else np.zeros_like(drawn)
    iou, gap, unc, depth = measure(drawn, felt, CELL)
    row.update(drawn=True, iou=iou, iou1=iou_within(drawn, felt), gap=gap, uncovered=unc, depth=depth, at=[0, 0], solids=1 if sol else 0)
    rows.append(row)
    pictures[row['object']] = (drawn, felt)
    picture(os.path.join(OUT, 'worst', f'scatter_{kind}.png'), drawn[::-1], felt[::-1], max(1, min(8, 600 // max(drawn.shape))))
log('scatter kinds done')

# ------------------------------------------------------------------ 2. the sights and the world's objects, placed

with open(os.path.join(EXPORT, 'sights.json'), encoding='utf8') as f:
    SIGHTS = json.load(f)
C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], dtype=np.float64)  # glTF axes -> build axes
parts = []
missing = []
MOVING, ANIMALS = set(), set()
for n, thing in enumerate(SIGHTS['things']):
    o = sight_objs.get(thing['g'])
    if o is None:
        missing.append(thing['g'])
        continue
    m = np.array(thing['m'], dtype=np.float64).reshape(3, 3).T  # column by column
    M = np.eye(4)
    M[:3, :3] = C @ m @ C.T
    M[:3, 3] = C @ np.array(thing['p'])
    M = M @ np.array(o.matrix_world)
    co, t = tris_of(o, M)
    xy, _ = band_samples(co, t)
    label = f"sight {thing.get('sight', '?')}/{thing['g']}"
    if thing.get('move'):
        MOVING.add(label)  # a moving part (sails, a lens, gulls, swans): no solid, by docs/collision/kinds.md
    elif thing['g'].startswith(('sheep', 'deer')):
        ANIMALS.add(label)  # the animals keep their written cylinders: they move off as a car comes (sightReactions.ts)
    if len(xy) == 0:
        rows.append({'object': label, 'source': 'sights_near.glb', 'written': 'ground', 'drawn': False, 'note': 'nothing drawn in the band'})
        continue
    parts.append(Part(label, xy))
log(f'sights: {len(parts)} with something in the band; missing meshes {sorted(set(missing))}')

flat_parts = {}
import pickle
stamp = [os.path.getsize(os.path.join(EXPORT, 'objects.glb')), os.path.getmtime(os.path.join(EXPORT, 'objects.glb')), BAND, CELL, 2]
CACHE = os.path.join(DUMP, 'parts.pkl')
cached = None
if os.path.exists(CACHE):
    with open(CACHE, 'rb') as f:
        cached = pickle.load(f)
    if cached.get('stamp') != stamp:
        cached = None
if cached:
    parts += cached['parts']
    flat_parts = cached['flat']
else:
    mine_parts = []
    for o in world_objs:
        co, t = tris_of(o)
        if len(t) == 0:
            continue
        xy, tri = band_samples(co, t)
        mat = o.name.split('|')[0]
        if len(xy) == 0:
            flat_parts[mat] = flat_parts.get(mat, 0) + 1
            continue
        comp = components(len(co), t)[t[tri, 0]]
        for c in np.unique(comp):
            mine_parts.append(Part(f'{o.name}', xy[comp == c]))
    with open(CACHE, 'wb') as f:
        pickle.dump({'stamp': stamp, 'parts': mine_parts, 'flat': flat_parts}, f)
    parts += mine_parts
# The ground's own meshes (verges, embankments) are ground, never solids: where they stand in the band, the drawn ground
# is above the felt ground there. Kept apart and counted.
raised = [p for p in parts if p.label.startswith('WB_ground')]
parts = [p for p in parts if not p.label.startswith('WB_ground')]
raised_area = sum(float(p.mask.sum()) * CELL * CELL for p in raised)
raised_top = sorted(raised, key=lambda p: -p.mask.sum())[:8]
log(f'drawn ground above the felt ground by {BAND[0]} m or more: {len(raised)} parts, {raised_area:.0f} m2')
log(f'objects.glb: {len(parts)} parts in the band; meshes with nothing in the band: {flat_parts}')

# Solids the drawn objects meet (the scatter's are audited above, by kind).
solids = [s for s in FELT['solids'] if not s['from'].startswith('scatter:')]
sboxes = np.array([felt_box(s) for s in solids])
pboxes = np.array([p.box for p in parts])

# Objects: parts whose boxes touch, or that share a solid, are one object.
n = len(parts)
parent = list(range(n))


def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


def union(a, b):
    a, b = find(a), find(b)
    if a != b:
        parent[max(a, b)] = min(a, b)


def touches(ai0, aj0, am, bi0, bj0, bm, grow=1):
    """Do two lattice masks meet, within `grow` cells?"""
    i0, j0 = max(ai0, bi0) - grow, max(aj0, bj0) - grow
    i1 = min(ai0 + am.shape[1], bi0 + bm.shape[1]) + grow
    j1 = min(aj0 + am.shape[0], bj0 + bm.shape[0]) + grow
    if i1 <= i0 or j1 <= j0:
        return False

    def cut(oi, oj, m):
        out = np.zeros((j1 - j0, i1 - i0), dtype=bool)
        si0, sj0 = max(i0, oi), max(j0, oj)
        si1, sj1 = min(i1, oi + m.shape[1]), min(j1, oj + m.shape[0])
        if si1 > si0 and sj1 > sj0:
            out[sj0 - j0:sj1 - j0, si0 - i0:si1 - i0] = m[sj0 - oj:sj1 - oj, si0 - oi:si1 - oi]
        return out
    a = cut(ai0, aj0, am)
    for _ in range(grow):
        a = dilate(a, True)
    return bool((a & cut(bi0, bj0, bm)).any())


M_ = 0.1
for i in range(n):
    b = pboxes[i]
    hit = np.nonzero((pboxes[:, 0] <= b[2] + M_) & (pboxes[:, 2] >= b[0] - M_) & (pboxes[:, 1] <= b[3] + M_) & (pboxes[:, 3] >= b[1] - M_))[0]
    for j in hit:
        if j > i and find(i) != find(j):
            P, Q = parts[i], parts[j]
            if touches(P.i0, P.j0, P.mask, Q.i0, Q.j0, Q.mask):
                union(i, j)
# Parts one solid's felt slice meets are one object too.
solid_parts = {}
for k, b in enumerate(sboxes):
    hit = np.nonzero((pboxes[:, 0] <= b[2]) & (pboxes[:, 2] >= b[0]) & (pboxes[:, 1] <= b[3]) & (pboxes[:, 3] >= b[1]))[0]
    if len(hit) == 0:
        solid_parts[k] = hit
        continue
    i0, j0 = int(math.floor(b[0] / CELL)) - 1, int(math.floor(b[1] / CELL)) - 1
    W, H = int(math.ceil(b[2] / CELL)) - i0 + 2, int(math.ceil(b[3] / CELL)) - j0 + 2
    fm = felt_mask(solids[k], i0 * CELL, j0 * CELL, CELL, W, H)
    if fm is None:
        solid_parts[k] = hit[:0]
        continue
    hit = np.array([j for j in hit if touches(i0, j0, fm, parts[j].i0, parts[j].j0, parts[j].mask, grow=int(GAP_MAX / CELL))], dtype=np.int64)
    solid_parts[k] = hit
    for j in hit[1:]:
        union(hit[0], j)
groups = {}
for i in range(n):
    groups.setdefault(find(i), []).append(i)
log(f'{len(groups)} drawn objects from {n} parts; {len(solids)} solids to meet')

with open(os.path.join(EXPORT, 'features.json'), encoding='utf8') as f:
    FEATURES = json.load(f)['features']
movables = FELT['movables']

drawn_cover = {}  # solid index -> share of its felt slice with something drawn within GAP_MAX
shells = []  # each drawn object's footprint, closed shells filled: (x0, y0, cell, mask, box), for solids inside one
ONLY_SIGHTS = OPT.get('only') == 'sights'  # `--only sights --out <folder>`: the sights' rows and pictures alone (a short run)
for gi, members in groups.items():
    if ONLY_SIGHTS and not any(parts[p].label.startswith('sight') for p in members):
        continue
    box = pboxes[members]
    x0, y0 = box[:, 0].min(), box[:, 1].min()
    x1, y1 = box[:, 2].max(), box[:, 3].max()
    mine = sorted({int(k) for k, hit in solid_parts.items() if np.isin(hit, members).any()})
    for k in mine:
        x0, y0 = min(x0, sboxes[k][0]), min(y0, sboxes[k][1])
        x1, y1 = max(x1, sboxes[k][2]), max(y1, sboxes[k][3])
    x0, y0, x1, y1 = x0 - 0.3, y0 - 0.3, x1 + 0.3, y1 + 0.3
    f = max(1, int(math.ceil(max(x1 - x0, y1 - y0) / CELL / MAX_CELLS)))
    cell = CELL * f
    i0, j0 = int(math.floor(x0 / cell)), int(math.floor(y0 / cell))
    W, H = int(math.ceil(x1 / cell)) - i0 + 1, int(math.ceil(y1 / cell)) - j0 + 1
    drawn = np.zeros((H, W), dtype=bool)
    for p in members:
        P = parts[p]
        jj, ii = np.nonzero(P.mask)
        drawn[(jj + P.j0) // f - j0, (ii + P.i0) // f - i0] = True
    drawn = fill_holes(drawn)
    felt = np.zeros_like(drawn)
    froms = []
    for k in mine:
        fm = felt_mask(solids[k], i0 * cell, j0 * cell, cell, W, H)
        if fm is None:
            continue
        felt |= fm
        froms.append(solids[k]['from'])
        near = dilate(drawn, True)
        for _ in range(int(GAP_MAX / cell) - 1):
            near = dilate(near, True)
        drawn_cover[k] = float((fm & near).sum() / max(1, fm.sum()))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    labels = sorted({parts[p].label for p in members})
    mov = [m for m in movables if x0 <= m['x'] <= x1 and y0 <= m['y'] <= y1]
    if felt.any():
        written = 'solid'
    elif mov:
        written = 'movable'
    else:
        written = 'drive-through'
    # What it is: the nearest named feature.
    best, bd = '', 6.0
    for ft in FEATURES:
        p = ft.get('centre') or ft.get('position') or (ft['points'][len(ft['points']) // 2] if ft.get('points') else None)
        if p is None:
            continue
        d = math.hypot(p[0] - cx, p[1] - cy)
        if d < bd:
            best, bd = f"{ft['kind']}:{ft.get('name', ft.get('type', ''))}".rstrip(':'), d
    iou, gap, unc, depth = measure(drawn, felt, cell)
    sights_here = sorted({lb.split('/')[0][6:] for lb in labels if lb.startswith('sight')})
    name = ('sight ' + ' + '.join(sights_here)) if sights_here else ' + '.join(sorted({lb.split('|')[0] for lb in labels}))
    rows.append({'object': name, 'near': best, 'source': 'sights_near.glb' if labels[0].startswith('sight') else 'objects.glb',
                 'at': [round(float(cx), 1), round(float(cy), 1)], 'size': [round(float(x1 - x0), 1), round(float(y1 - y0), 1)], 'written': written,
                 'drawn': True, 'cell': cell, 'iou': iou, 'iou1': iou_within(drawn, felt), 'gap': gap, 'uncovered': unc, 'depth': depth,
                 'solids': len(froms), 'from': sorted(set(froms))[:6], 'parts': len(members),
                 'moving': all(lb in MOVING for lb in labels), 'animal': all(lb in ANIMALS or lb in MOVING for lb in labels) and any(lb in ANIMALS for lb in labels)})
    rows[-1]['key'] = f"{name} @ {round(cx)},{round(cy)}"
    pictures[rows[-1]['key']] = (drawn, felt)
    if drawn.any():
        shells.append((i0 * cell, j0 * cell, cell, drawn, (x0, y0, x1, y1)))
log('objects measured')

# Solids with nothing drawn.
nothing = []
for k, s in enumerate(solids):
    if ONLY_SIGHTS:
        break
    if drawn_cover.get(k, 0.0) < 0.5:
        b = sboxes[k]
        # A piece inside a closed building (its walls far off) is drawn round, not nothing: measured against the building's
        # footprint with its inside filled, as the building's own row is.
        for sx0, sy0, sc, sm, sb in shells:
            if sb[0] <= b[0] and sb[1] <= b[1] and sb[2] >= b[2] and sb[3] >= b[3]:
                fm = felt_mask(s, sx0, sy0, sc, sm.shape[1], sm.shape[0])
                if fm is not None and fm.any():
                    drawn_cover[k] = max(drawn_cover.get(k, 0.0), float((fm & sm).sum() / fm.sum()))
        if drawn_cover.get(k, 0.0) >= 0.5:
            continue
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        fm = felt_mask(s, b[0] - 0.1, b[1] - 0.1, 0.05, int((b[2] - b[0]) / 0.05) + 5, int((b[3] - b[1]) / 0.05) + 5)
        if fm is None or not fm.any():
            continue  # outside the band: nothing for the car's side to meet there
        nothing.append({'solid': s['shape'], 'from': s['from'], 'at': [round(float(cx), 1), round(float(cy), 1)],
                        'covered': round(drawn_cover.get(k, 0.0), 2), 'area': round(float(fm.sum()) * 0.0025, 2)})
log(f'{len(nothing)} solids with nothing (or under half) drawn')


# ------------------------------------------------------------------ verdicts, table, pictures

def verdict(r):
    if not r.get('drawn'):
        return 'ground'
    if r.get('moving'):
        return 'moving'  # task 10 phase 3: a sight's moving part has no solid
    if r.get('animal'):
        return 'animal'  # its written cylinder, kept: it walks off
    if r['written'] != 'solid':
        # Plants the recipe writes as drive-through (docs/collision/kinds.md) are meant to be felt by nothing.
        if r['written'] == 'drive-through' and r['source'] == 'scatter.glb':
            return 'drive-through'
        return 'nothing felt' if r['written'] == 'drive-through' else r['written']
    bad = []
    if r.get('iou1', r['iou']) < IOU_MIN:
        bad.append('IoU')
    if r['gap'] is None or r['gap'] > GAP_MAX:
        bad.append('gap')
    return 'fails ' + ' and '.join(bad) if bad else 'passes'


for r in rows:
    r['verdict'] = verdict(r)


def badness(r):
    # Invisible walls first (felt outside drawn), then drawn parts the car goes into, then the overlap.
    if r['verdict'].startswith('fails'):
        g = REACH + 0.5 if r['gap'] is None else r['gap']
        d = (REACH + 0.5 if r['depth'] is None else r['depth']) if r['uncovered'] >= 0.05 else 0.0
        return g + 0.5 * d + 0.2 * (1 - r['iou'])
    return -1


solid_rows = [r for r in rows if r['written'] == 'solid' and r.get('drawn')]
worst = sorted(solid_rows, key=badness, reverse=True)[:10]
for i, r in enumerate(worst):
    d, fe = pictures[r.get('key', r['object'])]
    scale = max(1, min(8, 600 // max(d.shape)))
    r['picture'] = f'worst/{i + 1:02d}.png'
    picture(os.path.join(OUT, r['picture']), d[::-1], fe[::-1], scale)  # north up
if OPT.get('pictures') in ('fails', 'all'):
    # Every failing object's picture, for fitting (`--pictures fails`; `all`: every solid object's, for before and after),
    # named by where it is.
    os.makedirs(os.path.join(OUT, 'fails'), exist_ok=True)
    for r in solid_rows:
        if (OPT['pictures'] == 'all' or r['verdict'].startswith('fails')) and not r['object'].startswith('scatter'):
            d, fe = pictures[r.get('key', r['object'])]
            at = r.get('at', [0, 0])
            picture(os.path.join(OUT, 'fails', f"{'sight' if r['object'].startswith('sight') else 'obj'}_{at[0]:.0f}_{at[1]:.0f}.png"),
                    d[::-1], fe[::-1], max(1, min(8, 600 // max(d.shape))))

# Every sight's picture by its name (task 10 phase 3: docs/collision/sights/), several rows of one sight told apart by place.
os.makedirs(os.path.join(OUT, 'sights'), exist_ok=True)
_sight_rows = [r for r in rows if r['object'].startswith('sight ') and r.get('drawn') and r.get('key', r['object']) in pictures]
_names = {}
for r in _sight_rows:
    _names[r['object']] = _names.get(r['object'], 0) + 1
for r in _sight_rows:
    d, fe = pictures[r.get('key', r['object'])]
    at = r.get('at', [0, 0])
    stem = r['object'][6:].replace(' + ', '+').replace(' ', '_')
    if _names[r['object']] > 1:
        stem += f"_{at[0]:.0f}_{at[1]:.0f}"
    r['picture_sight'] = f'sights/{stem}.png'
    picture(os.path.join(OUT, r['picture_sight']), d[::-1], fe[::-1], max(1, min(8, 600 // max(d.shape))))


def fm(v, unit=' m', none='> 2 m'):
    return none if v is None else f'{v:.2f}{unit}'


counts = {}
for r in rows:
    counts[r['verdict']] = counts.get(r['verdict'], 0) + 1
summary = {
    'date': time.strftime('%Y-%m-%d'), 'band': BAND, 'cell': CELL, 'criteria': {'iou': IOU_MIN, 'gap': GAP_MAX},
    'objects': len(rows), 'verdicts': counts, 'solids': len(FELT['solids']), 'solidsNotScatter': len(solids),
    'nothingDrawn': len(nothing), 'flatMeshes': flat_parts,
    'raisedGround': {'parts': len(raised), 'area_m2': round(raised_area, 1),
                     'largest': [{'at': [round((p.box[0] + p.box[2]) / 2, 1), round((p.box[1] + p.box[3]) / 2, 1)], 'area_m2': round(float(p.mask.sum()) * CELL * CELL, 1), 'mesh': p.label} for p in raised_top]}, 'missingSightMeshes': sorted(set(missing)),
    'scatterKinds': {r['object']: {k: r.get(k) for k in ('written', 'count', 'iou', 'gap', 'uncovered', 'depth', 'verdict')} for r in rows if r['object'].startswith('scatter')},
}
with open(os.path.join(OUT, 'audit.json'), 'w', encoding='utf8') as f:
    json.dump({'summary': summary, 'objects': rows, 'nothingDrawn': nothing}, f, indent=1)

L = []
L.append('# Collision audit\n')
L.append(f"Made by `world/collision_audit.py` on {summary['date']} from `world/export` (objects.glb, sights_near.glb, scatter.glb) "
         'against the game\'s own solids (`docs/collision/solids.ts`, from `src/world/terrain.ts`). Headless; the open world.blend is not touched.\n')
L.append(f'Band: {BAND[0]} to {BAND[1]} m above the felt ground (provisional), seen from above; grid {CELL * 100:.0f} cm (coarser for objects over 100 m, '
         'given per row). Criteria (PERF_PHYSICS_REVAMP.md section 3): a solid passes with intersection over union ≥ 0.9 (counted '
         'with one cell\'s tolerance, "IoU ±1 cell": provisional, task 10 phase 2) and no felt edge more than 10 cm outside the drawn one. Distances are within about 8 % plus one cell.\n')
L.append('**Written kinds:** solid (something is felt there), movable (a cone or prop knocked over), drive-through (drawn in the band, '
         'nothing felt), ground (nothing drawn in the band: flat things, kerbs, paint, low stones and logs, which the ground height carries).\n')
L.append('## Summary\n')
L.append('| | count |\n|---|---|')
for k in sorted(counts):
    L.append(f'| {k} | {counts[k]} |')
L.append(f"| solids (all) | {len(FELT['solids'])} ({len(FELT['solids']) - len(solids)} from the scatter, audited by kind) |")
L.append(f'| solids with nothing drawn (under half covered) | {len(nothing)} |')
L.append(f"| drawn ground (WB_ground meshes) standing {BAND[0]} m or more above the felt ground | {len(raised)} pieces, {raised_area:.0f} m²; largest at "
         f"{', '.join(str([round((p.box[0] + p.box[2]) / 2), round((p.box[1] + p.box[3]) / 2)]) for p in raised_top[:5])} |")
L.append(f"| meshes with nothing in the band (ground), by material | {', '.join(f'{k} {v}' for k, v in sorted(flat_parts.items()))} |\n")
L.append('## The scatter, kind by kind (at scale 1; every placement is the same shape turned and scaled)\n')
L.append('| kind | placements | written | IoU | IoU ±1 cell | worst gap | uncovered drawn | how deep | verdict |\n|---|---|---|---|---|---|---|---|---|')
for r in rows:
    if r['object'].startswith('scatter'):
        L.append(f"| {r['object'][8:]} | {r.get('count', '')} | {r['written']} | {r.get('iou', 0):.2f} | {r.get('iou1', 0):.2f} | {fm(r.get('gap'))} | "
                 f"{r.get('uncovered', 0) * 100:.0f} % | {fm(r.get('depth'))} | {r['verdict']} |" if r.get('drawn') else
                 f"| {r['object'][8:]} | {r.get('count', '')} | {r['written']} | | | | | | {r['verdict']} ({r.get('note', '')}) |")
L.append('\n## The ten worst\n')
for i, r in enumerate(worst):
    L.append(f"{i + 1}. **{r['object']}** {('near ' + r['near']) if r.get('near') else ''} at {r.get('at')}: IoU {r['iou']:.2f}, "
             f"worst gap {fm(r['gap'])}, uncovered {r['uncovered'] * 100:.0f} %, felt from {', '.join(r.get('from', [])) or 'its kind'}. "
             f"![]({r['picture']})")
L.append('\nPictures: north up, grey drawn only (the car goes into it), red felt only (an invisible wall), green both.\n')
L.append('## Every drawn object\n')
L.append('| object | near | at | written | IoU | IoU ±1 cell | worst gap | uncovered drawn | how deep | solids | verdict |\n|---|---|---|---|---|---|---|---|---|---|---|')
for r in sorted([r for r in rows if not r['object'].startswith('scatter') and r.get('drawn')], key=lambda r: (r['verdict'] == 'passes', -badness(r))):
    if r['written'] == 'solid':
        L.append(f"| {r['object']} | {r.get('near', '')} | {r['at']} | solid | {r['iou']:.2f} | {r.get('iou1', r['iou']):.2f} | {fm(r['gap'])} | {r['uncovered'] * 100:.0f} % | "
                 f"{fm(r['depth'])} | {r['solids']} | {r['verdict']} |")
    else:
        L.append(f"| {r['object']} | {r.get('near', '')} | {r['at']} | {r['written']} | | | | 100 % | | 0 | {r['verdict']} |")
L.append('\n## Solids with nothing drawn\n')
L.append('| solid | from | at | share with something drawn within 10 cm | felt area |\n|---|---|---|---|---|')
for s in sorted(nothing, key=lambda s: -s['area']):
    L.append(f"| {s['solid']} | {s['from']} | {s['at']} | {s['covered'] * 100:.0f} % | {s['area']} m² |")
with open(os.path.join(OUT, 'audit.md'), 'w', encoding='utf8') as f:
    f.write('\n'.join(L) + '\n')
log('wrote', os.path.join(OUT, 'audit.md'), json.dumps(counts))
