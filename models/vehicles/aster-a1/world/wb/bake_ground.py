"""What the game's ground shader reads (src/scene/worldGround.ts), besides the island's maps (island_map.py):

  layers()     the textures: two for each layer of surfaces.GROUND, all the same size, which the game stacks in two
               texture arrays. `colour` holds the graded colour with its occlusion, and the height in alpha;
               `normal` the normal map, and the roughness in alpha.
  Pieces       the roads and everything else that lies on the ground (surfaces.PIECES), drawn as one material. Each
               vertex says where on its road it is and what it is made of:
                 _ROAD   across the road from its middle (m, + left); past the carriageway's edge (m, negative on it);
                         past the shoulder's outer edge (m, negative inside); how much traffic marks it (0 at a junction)
                 _ALONG  metres along the road, less a multiple of FOLD
                 _DETAIL on the rough roads (surfaces.ROUGH) and the rocks, from the mesh's colour attribute wb_detail: metres
                         under standing water (negative: dry); how worn or hollow (0..1); on broken asphalt, metres outside
                         a hole's rim, on a track outside the mud, on a rock above its foot; on a track, the middle of
                         the wheels' two lines (m, + left), on a rock, rubber (0..1)
                 _KIND   the layer it is made of and the layer beside it (indices in surfaces.GROUND), how much mud
                         lies on it (0..1), and its brightness
"""

import math

import bpy
import numpy as np

from . import bake_objects, materials, roads as road_mesh, surfaces

LAYERS = list(surfaces.GROUND)
NONE = -20.0  # no edge near
REACH = 60.0  # metres from a junction within which its roads are checked against each other
FOLD = 180.0  # metres: distances along a road are kept short by whole multiples of this, so they keep their precision
MARKS = 14.0  # metres past a junction over which the traffic's marks come in


def _read(path, colour, res):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    if max(img.size) > res:
        img.scale(res, res)
    px = bake_objects._pixels(img).copy()
    bpy.data.images.remove(img)
    assert px.shape[:2] == (res, res), f"{path}: {px.shape}"
    return px[..., :3] if colour else px


def _srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def layers(res="2k", size=bake_objects.RES):
    """[{"name", "size_m", "relief_m", "mean", "roughness", "colour", "normal", "source"}], in the arrays' order."""
    out = []
    for name, spec in surfaces.GROUND.items():
        maps, size_m = materials.fetch(spec["texture"], res)
        px = _read(maps["diff"], True, size).astype(float)
        c = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
        if "ao" in maps:
            c *= 0.4 + 0.6 * _read(maps["ao"], False, size)[..., :1]
        grey = c @ np.array(materials.LUMA)
        c = grey[..., None] + (c - grey[..., None]) * spec["saturation"]
        c = np.clip(c * (np.array(spec["mean"]) / c.reshape(-1, 3).mean(0)), 0, 1)
        high = _read(maps["disp"], False, size)[..., 0]
        lo, hi = np.percentile(high, (1, 99))
        high = np.clip((high - lo) / max(hi - lo, 1e-6), 0, 1)
        rough = np.clip(_read(maps["rough"], False, size)[..., 0] + spec["rough"], 0.04, 1)
        nor = _read(maps["nor"], False, size)[..., :3]
        out.append({
            "name": name, "size_m": size_m, "relief_m": spec["relief"],
            "mean": [round(float(v), 4) for v in c.reshape(-1, 3).mean(0)], "roughness": round(float(rough.mean()), 3),
            "colour": bake_objects.store(f"layer_{name}", np.dstack([_srgb(c), high]), "layer_colour"),
            "normal": bake_objects.store(f"layer_{name}_nor", np.dstack([nor, rough]), "layer_normal"),
            "source": f"https://polyhaven.com/a/{spec['texture']}"})
    return out


class Pieces:
    def __init__(self, roads, nodes):
        self.by = {r.name: r for r in roads}
        self.nodes = nodes
        self.at = {}
        for r in roads:
            for end in (r.spec["from"], r.spec["to"]):
                self.at.setdefault(end, []).append(r)
        self.radius = {n: road_mesh._junction_radius(n, self.at) for n, rs in self.at.items()
                       if len(rs) >= 2 and not n.startswith(road_mesh.PAD_NODES)}

    def layer(self, surface):
        return LAYERS.index(surfaces.LAYER[surface])

    def _on_road(self, road, uv):
        across, s = uv[:, 0], uv[:, 1]
        half = np.interp(s, road.s, road.width_at() / 2)
        past = np.abs(across) - half
        sh = road.kind["shoulder"]
        land = past - sh if sh > 0 else np.full_like(past, NONE)
        if sh == 0:  # a street: its edge is under the kerb
            past = np.full_like(past, NONE)
        marks = np.ones_like(s)
        for end, d in ((road.spec["from"], s), (road.spec["to"], road.length - s)):
            marks = np.minimum(marks, np.clip((d - self.radius.get(end, 4.0)) / MARKS, 0, 1))
        return np.column_stack([across, past, land, marks]), s

    def _disc(self, name, pos):
        """Past the hard surface's edge and past the shoulder's, for points near junction `name`."""
        x, y, _ = self.nodes[name]
        dx, dy = pos[:, 0] - x, pos[:, 1] - y
        r = np.hypot(dx, dy)
        rim = self.radius[name]
        past, land = r - (rim - 1.2), r - (rim - 0.2)
        if not any(self._hard(road) for road in self.at[name]):
            return past, land
        # Where a dirt or gravel road comes in, the asphalt stops short of the road's own end, which lies from 1.2 m
        # inside the rim outwards, and no shoulder crosses it.
        for road in self.at[name]:
            if not self._hard(road):
                on = self._beside(road, name, pos) < float(road.width_at().max()) / 2 + 0.3
                past = np.where(on, r - (rim - 1.8), past)
                land = np.where(on, r - (rim - 1.5), land)
        return past, land

    @staticmethod
    def _hard(road):
        return "asphalt" in road.surface

    @staticmethod
    def _beside(road, node, pos):
        """Distance from the road's middle line, near its end at junction `node`; inf past that end."""
        s = road.s if road.spec["from"] == node else road.length - road.s
        near = np.flatnonzero(s < REACH + 10)
        xy, t = road.xy[near], road.tangents()[near]
        out = np.full(len(pos), np.inf)
        for i in range(0, len(pos), 4096):
            d = pos[i:i + 4096, None, :2] - xy[None]
            k = np.argmin((d ** 2).sum(-1), 1)
            d = d[np.arange(len(k)), k]
            along, aside = (d * t[k]).sum(1), np.abs(d[:, 0] * -t[k, 1] + d[:, 1] * t[k, 0])
            out[i:i + 4096] = np.where(np.abs(along) < 0.75, aside, np.inf)
        return out

    def _meet(self, pos, road_at, nodes, own=None):
        """Where hard roads meet, a point belongs to whichever it is furthest inside: no road's shoulder lies on
        another's asphalt, and a junction and the roads leaving it agree where the edge is."""
        flat, back = np.unique(np.round(pos[:, :2], 4), axis=0, return_inverse=True)
        back = back.ravel()
        past, land = np.full(len(flat), np.inf), np.full(len(flat), np.inf)
        for name in nodes:
            if name not in self.radius or any(r.kind["shoulder"] == 0 for r in self.at[name]) \
                    or not any(self._hard(r) for r in self.at[name]):
                continue
            x, y, _ = self.nodes[name]
            near = np.flatnonzero(np.hypot(flat[:, 0] - x, flat[:, 1] - y) < REACH)
            if not len(near):
                continue
            p = flat[near]
            if own is not None:  # a junction's own edge is already in road_at
                a, b = self._disc(name, p)
                past[near], land[near] = np.minimum(past[near], a), np.minimum(land[near], b)
            for r in self.at[name]:
                if r is own or not self._hard(r):
                    continue
                a = self._beside(r, name, p) - float(r.width_at()[0 if r.spec["from"] == name else -1]) / 2
                past[near], land[near] = np.minimum(past[near], a), np.minimum(land[near], a - r.kind["shoulder"])
        road_at[:, 1] = np.minimum(road_at[:, 1], past[back])
        road_at[:, 2] = np.minimum(road_at[:, 2], land[back])

    def _on_junction(self, name, pos):
        if any(road.kind["shoulder"] == 0 for road in self.at[name]):
            return np.tile([NONE, NONE, NONE, 0.0], (len(pos), 1))
        past, land = self._disc(name, pos)
        x, y, _ = self.nodes[name]
        out = np.column_stack([np.full(len(pos), NONE), past, land, np.zeros(len(pos))])
        if any(self._hard(road) for road in self.at[name]):
            self._meet(pos, out, [name])
            return out
        r = np.hypot(pos[:, 0] - x, pos[:, 1] - y)
        a = np.arctan2(pos[:, 1] - y, pos[:, 0] - x)
        for ang, _, _, wide, half, _ in road_mesh.junction_legs(name, self.at, self.nodes, self.radius[name]):
            along, aside = r * np.cos(a - ang), np.abs(r * np.sin(a - ang))
            out[:, 1] = np.where(along > 0, np.minimum(out[:, 1], aside - half), out[:, 1])
            out[:, 2] = np.where(along > 0, np.minimum(out[:, 2], aside - wide), out[:, 2])
        return out

    def attributes(self, obj, c):
        """(_ROAD, _ALONG, _KIND, _DETAIL) for every corner of mesh_corners' `c`; corners of other materials get zeros."""
        n = len(c["pos"])
        road_at = np.tile([NONE, NONE, NONE, 0.0], (n, 1))
        along = np.zeros(n)
        kind = np.zeros((n, 4))
        kind[:, 3] = 1.0
        names = [m.name if m else "" for m in c["slots"]]
        slot = np.repeat(c["mat"], 3)
        for i, name in enumerate(names):
            if name in surfaces.PIECES:
                layer, bright = surfaces.PIECES[name]
                kind[slot == i, 0] = LAYERS.index(layer)
                kind[slot == i, 3] = bright
        kind[:, 1] = kind[:, 0]
        road = self.by.get(obj.get("road") or ("forest_trail" if obj.name == "Forest_TrailDetail" else ""))
        if road is not None:
            road_at, along = self._on_road(road, c["uv"])
            if self._hard(road):
                self._meet(c["pos"], road_at, (road.spec["from"], road.spec["to"]), road)
            base, beside = self.layer(self._drawn(road)), self.layer(surfaces.SHOULDER.get(road.surface, "dirt"))
            # A triangle of the shoulder's material still belongs to the carriageway's side of the edge.
            own = {i for i, name in enumerate(names) if name.endswith(("_edge", "_patch", "_tar"))}
            kind[~np.isin(slot, list(own)), 0] = base
            kind[:, 1] = beside
            self._soften(c["pos"], kind, slot, names)
        elif obj.name.startswith("Junction_"):
            name = obj.name[len("Junction_"):]
            road_at = self._on_junction(name, c["pos"])
            kind[:, 1] = self.layer("gravel" if names[0].startswith("WB_asphalt") else "dirt")
        elif obj.name == "Pad_skid_pad" or obj.name == "Zone_SkidPad_Runoff":
            from . import layout
            spec = next(p for p in layout.PADS if p["name"] == "skid_pad")
            r = np.hypot(c["pos"][:, 0] - spec["centre"][0], c["pos"][:, 1] - spec["centre"][1])
            if obj.name.startswith("Pad"):
                road_at[:, 1] = r - (spec["circle"] - 0.12)
                kind[:, 1] = self.layer("gravel")
            else:
                road_at[:, 2] = r - (r.max() - 0.5)
        if "wb_bright" in c["cols"]:
            kind[:, 3] *= c["cols"]["wb_bright"][:, 0]
        return road_at, along, kind, c["cols"].get("wb_detail", np.tile([-0.1, 0.0, 0.6, 0.0], (n, 1)))

    @staticmethod
    def _drawn(road):
        return "asphalt_worn" if road.surface == "broken_asphalt" else road.surface

    @staticmethod
    def _soften(pos, kind, slot, names):
        """Mud and ruts: shares that fall off over the mesh's next points, so the shader can give them ragged edges."""
        mud = np.isin(slot, [i for i, n in enumerate(names) if n.endswith("_mud")])
        rut = np.isin(slot, [i for i, n in enumerate(names) if n.endswith("_rut")])
        if not (mud.any() or rut.any()):
            return
        _, at = np.unique(np.round(pos * 500).astype(np.int64), axis=0, return_inverse=True)
        at = at.ravel()
        count = np.bincount(at)
        kind[:, 2] = (np.bincount(at, mud) / count)[at]
        kind[:, 3] = (np.bincount(at, np.where(mud, 1.0, kind[:, 3])) / count)[at]


def primitive(parts):
    """One indexed primitive from [{"pos", "nrm", "road", "along", "kind"}] corner arrays (glTF axes)."""
    from .bake_gltf import to_gltf
    keys = ("pos", "nrm", "road", "along", "kind") + (("detail",) if "detail" in parts[0] else ())
    for p in parts:
        p["along"] = p["along"] - FOLD * np.floor(p["along"].min() / FOLD)
    flat = np.concatenate([np.column_stack([p[k] for k in keys]) for p in parts]).astype(np.float32)
    flat = np.ascontiguousarray(flat)
    keyed = flat.view(np.dtype((np.void, flat.dtype.itemsize * flat.shape[1]))).ravel()
    _, first, inverse = np.unique(keyed, return_index=True, return_inverse=True)
    v = flat[first]
    return ({"POSITION": to_gltf(v[:, 0:3]).astype(np.float32), "NORMAL": to_gltf(v[:, 3:6]).astype(np.float32),
             "_ROAD": v[:, 6:10], "_ALONG": v[:, 10:11].copy().ravel(), "_KIND": v[:, 11:15],
             **({"_DETAIL": v[:, 15:19]} if v.shape[1] > 15 else {})},
            inverse.reshape(-1, 3).astype(np.uint32))
