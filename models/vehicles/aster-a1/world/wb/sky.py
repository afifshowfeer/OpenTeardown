"""The sky (world revamp, phase 2.2): a real one, from a Poly Haven HDRI (CC0), and what it says about the light.

make() takes ASSET's 4k picture, turns its sun to the game's bearing, brings its sun from its own height down to the
game's (a gentle squeeze towards the horizon), melts its lowest degrees into the haze the fog uses, and scales it
so the light it gives a flat piece of ground is IRRADIANCE. Out come:

  sky.webp, sky_half.webp   the upper half of the sky for the game, 4096 x 1024 and 2048 x 512: bearing (0 = north,
                            clockwise) across, height 90 to 0 degrees down. A value v (0..1) is radiance RANGE * v ^ GAMMA
  panorama()                the whole sphere for Blender's world (.cache, not exported)
  measured()                the light: sky irradiance, zenith, horizon, the haze's colour away from and towards the sun

The sun's disc itself is cut out of the picture: the sun lamp gives its light, and the game draws the disc.
"""

import json
import math
import os

import numpy as np

from . import materials

ASSET = "kloofendal_48d_partly_cloudy_puresky"
VERSION = 5  # bump to remake the pictures
WIDTH, HEIGHT = 4096, 1024
RANGE, GAMMA = 4.0, 2.2
IRRADIANCE = 1.25  # mean of the channels, on the flat, without the sun: against the sun lamp's strength in atmosphere.SUN
HAZE_TOP = 7.0  # degrees: below this the sky melts into the haze
# The photograph's sky is deep blue down to its lowest degrees; sea air is paler and brighter, and warm towards the sun:
# (how much of the colour is taken out, brightness, tint) away from the sun and towards it.
HAZE_LOOK = ((0.45, 1.55, (0.98, 1.0, 1.04)), (0.6, 1.5, (1.1, 1.0, 0.86)))
HAZE_POWER = 3.0  # how tightly the haze's warm side gathers round the sun's bearing
CACHE = os.path.join(materials.HERE, ".cache", "hdri")


def _fetch(asset, res="4k"):
    path = os.path.join(CACHE, f"{asset}_{res}.hdr")
    if not os.path.exists(path):
        entry = materials._get_json(f"{materials.API}/files/{asset}")["hdri"][res]["hdr"]
        materials._download(entry["url"], path, entry["md5"])
    return path


def _key(azimuth, elevation):
    return f"{ASSET}_v{VERSION}_{azimuth:g}_{elevation:g}_{IRRADIANCE:g}_{HAZE_TOP:g}_{RANGE:g}"


def _paths(azimuth, elevation):
    base = os.path.join(CACHE, _key(azimuth, elevation))
    return {"json": base + ".json", "full": base + ".webp", "half": base + "_half.webp", "panorama": base + "_pano.hdr"}


def _sample(px, row, col):
    """Bilinear, columns wrapping round."""
    h, w = px.shape[:2]
    r0, c0 = np.clip(np.floor(row).astype(int), 0, h - 2), np.floor(col).astype(int)
    tr, tc = np.clip(row - r0, 0, 1)[..., None], (col - c0)[..., None]
    at = lambda r, c: px[r, np.mod(c, w)]
    return ((at(r0, c0) * (1 - tc) + at(r0, c0 + 1) * tc) * (1 - tr)
            + (at(r0 + 1, c0) * (1 - tc) + at(r0 + 1, c0 + 1) * tc) * tr)


def haze(base, sunward, bearing, azimuth):
    """The haze's colour seen along a compass bearing: the same rule as the game's fog (src/scene/worldAir.ts)."""
    k = np.clip(np.cos(np.radians(bearing - azimuth)) * 0.5 + 0.5, 0, 1) ** HAZE_POWER
    return np.asarray(base) * (1 - k[..., None]) + np.asarray(sunward) * k[..., None]


def make(azimuth, elevation):
    """Makes the pictures and the measurements for a sun at (azimuth, elevation) degrees, once; returns their paths."""
    paths = _paths(azimuth, elevation)
    if all(os.path.exists(p) for p in paths.values()):
        return paths
    import bpy
    img = bpy.data.images.load(_fetch(ASSET), check_existing=False)
    img.colorspace_settings.name = "Non-Color"  # the file is linear Rec.709 already
    w, h = img.size
    src = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(src)
    bpy.data.images.remove(img)
    src = src.reshape(h, w, 4)[::-1, :, :3]  # rows from the top
    luma = src @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    sy, sx = np.unravel_index(luma.argmax(), luma.shape)
    sun_el, sun_az = 90 - (sy + 0.5) / h * 180, (sx + 0.5) / w * 360
    # The squeeze: zenith and horizon stay, the sun's height lands on the game's.
    power = math.log(elevation / 90) / math.log(sun_el / 90)
    bearing = (np.arange(WIDTH) + 0.5) / WIDTH * 360
    el = 90 - (np.arange(HEIGHT) + 0.5) / HEIGHT * 90
    from_el = 90 * (el / 90) ** (1 / power)
    rows = np.repeat(((90 - from_el) / 180 * h - 0.5)[:, None], WIDTH, 1)
    cols = np.repeat(((bearing - azimuth + sun_az) / 360 * w - 0.5)[None], HEIGHT, 0)
    sky = _sample(src, rows, cols).astype(np.float32)

    e, b = np.radians(el)[:, None], np.radians(bearing - azimuth)[None]
    weight = np.sin(e) * np.cos(e)  # what each patch adds to flat ground
    to_sun = np.sin(e) * math.sin(math.radians(elevation)) + np.cos(e) * math.cos(math.radians(elevation)) * np.cos(b)
    # The disc and its glare out: nothing brighter than the picture's range.
    top = RANGE / 1.0
    scale = 1.0
    for _ in range(4):
        lit = np.minimum(sky * scale, top)
        got = (lit * weight[..., None]).sum((0, 1)) / (weight.sum() * WIDTH) * math.pi
        scale *= IRRADIANCE / got.mean()
    sky = np.minimum(sky * scale, top)

    mean = lambda sel: [round(float(x), 4) for x in sky[sel].reshape(-1, 3).mean(0)]
    low = (el > 3) & (el < 14)

    def look(columns, k):
        c = sky[low][:, columns].reshape(-1, 3).mean(0)
        grey, bright, tint = HAZE_LOOK[k]
        return (c * (1 - grey) + c @ [0.2126, 0.7152, 0.0722] * grey) * bright * tint
    base, sunward = look(np.cos(b[0]) < 0.3, 0), look(np.cos(b[0]) > 0.85, 1)
    t = np.clip(el / HAZE_TOP, 0, 1)
    t = (t * t * (3 - 2 * t))[:, None, None]
    sky = haze(base, sunward, bearing, azimuth)[None] * (1 - t) + sky * t
    total = (sky * weight[..., None]).sum((0, 1)) / (weight.sum() * WIDTH) * math.pi
    info = {"asset": ASSET, "source": f"https://polyhaven.com/a/{ASSET}", "own_sun_elevation": round(float(sun_el), 2),
            "irradiance": [round(float(x), 4) for x in total], "zenith": mean(el > 75), "horizon": mean((el > 5) & (el < 15)),
            "haze": [round(float(x), 4) for x in base], "haze_sunward": [round(float(x), 4) for x in sunward],
            "sunward_glare": round(float(sky[to_sun > 0.995].mean()), 3)}

    os.makedirs(CACHE, exist_ok=True)
    coded = np.clip(sky / RANGE, 0, 1) ** (1 / GAMMA)
    half = np.clip(sky.reshape(HEIGHT // 2, 2, WIDTH // 2, 2, 3).mean((1, 3)) / RANGE, 0, 1) ** (1 / GAMMA)
    for px, path in ((coded, paths["full"]), (half, paths["half"])):
        _save(px, path, "WEBP", False)
    # Blender's panorama runs from bearing -90 on the left and needs the lower half: the haze.
    small = sky.reshape(HEIGHT // 2, 2, WIDTH // 2, 2, 3).mean((1, 3))
    ground = np.repeat(small[-1:], HEIGHT // 2, 0)
    _save(np.roll(np.concatenate([small, ground]), WIDTH // 8, 1), paths["panorama"], "HDR", True)
    with open(paths["json"], "w", encoding="utf-8") as f:
        json.dump(info, f, indent=1)
    return paths


def _save(px, path, kind, is_float):
    import bpy
    h, w = px.shape[:2]
    img = bpy.data.images.new("WB_sky_tmp", w, h, alpha=False, float_buffer=is_float)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([px[::-1], np.ones((h, w))]).astype(np.float32).ravel())
    img.file_format = kind
    img.filepath_raw = path
    if is_float:
        img.save()
    else:
        img.save(quality=92)
    bpy.data.images.remove(img)


def measured(azimuth, elevation):
    with open(make(azimuth, elevation)["json"], encoding="utf-8") as f:
        return json.load(f)


def credits():
    return [f"- `{ASSET}` (sky): https://polyhaven.com/a/{ASSET} (CC0)"]
