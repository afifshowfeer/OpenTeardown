# Truck fuzz 2026-12-29T05:45

```
{
  "date": "2026-12-29T05:45:03.845Z",
  "seed": 1,
  "workers": 14,
  "kmAsked": 30,
  "minutesAsked": 8,
  "km": 19.3,
  "offRoadKm": 10.7,
  "simHours": 2.26,
  "cpuMinutes": 98.8,
  "wallMinutes": 8,
  "episodes": 101,
  "byMode": {
    "land": 58,
    "road": 29,
    "sight": 13,
    "sea": 1
  },
  "chaos": {
    "floor it": 113,
    "brake": 149,
    "hand valve": 117,
    "front drive": 51,
    "gear": 124,
    "split": 89,
    "driver: drive and locks": 240,
    "driver: backs away": 280,
    "steer": 220,
    "range": 66,
    "locks": 73,
    "stalk": 55
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 2,
    "resetSea": 10,
    "resetSeaNotAimed": 10,
    "resetRighted": 8,
    "stuck": 34,
    "blocked": 34
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 31
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## launch (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## nan (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## rescue (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## solid (2)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100703024 | sight | 12.5 | (-422, 221) | off | 12 | 0.35 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 0 |
| 100803027 | land | 81.7 | (316, -444) | off | -4 | 0.31 | body, axle or beam in a solid | Helped, ballast 2, 8x8, locks 3 |

## reset (18)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100103005 | land | 28.4 | (121, -13) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 0 |
| 100203008 | road | 81.0 | (-489, 431) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x8, locks 1 |
| 100203009 | land | 24.2 | (19, -544) | off | 0 | 1.00 | sea | Automatic, ballast 2, 8x8, locks 0 |
| 100303011 | road | 37.3 | (-279, 429) | on | 0 | 2.00 | righted | Automatic, ballast 0, 8x4, locks 0 |
| 100303013 | road | 36.0 | (583, -451) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 0 |
| 100303015 | land | 11.8 | (-537, -432) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x4, locks 2 |
| 100403014 | land | 99.8 | (-107, -428) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 3 |
| 100403016 | road | 49.0 | (-286, 410) | off | 0 | 2.00 | righted | Automatic, ballast 1, 8x4, locks 1 |
| 100503018 | land | 58.6 | (488, -534) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 2 |
| 100603019 | land | 20.4 | (522, 365) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x4, locks 1 |
| 100703024 | sight | 14.9 | (-409, 222) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x4, locks 0 |
| 100803024 | road | 33.1 | (-300, -264) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 0 |

## stuck (34)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003001 | land | 52.0 | (-286, -194) | off | 16 | 0.09 | tilt 9°, running, gear 9 | Automatic, ballast 0, 8x4, locks 0 |
| 100003002 | land | 186.0 | (57, 44) | off | -0 | 0.24 | tilt 16°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100003003 | road | 106.0 | (-425, -98) | off | 0 | 0.70 | tilt 32°, running, gear 5 | Helped, ballast 0, 8x4, locks 0 |
| 100103003 | road | 67.0 | (-396, -5) | off | -0 | 0.21 | tilt 31°, running, gear 14 | Automatic, ballast 2, 8x4, locks 0 |
| 100203006 | land | 81.0 | (-20, -303) | off | -0 | 0.22 | tilt 19°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100203011 | land | 130.0 | (322, -233) | off | 20 | 0.14 | tilt 11°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100203012 | land | 80.0 | (-146, -74) | off | 0 | 0.50 | tilt 36°, running, gear 5 | Helped, ballast 0, 8x4, locks 0 |
| 100303009 | land | 74.0 | (48, 19) | off | 16 | 0.06 | tilt 5°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100303010 | land | 39.0 | (-431, -215) | off | 0 | 0.03 | tilt 2°, running, gear 5 | Automatic, ballast 0, 8x4, locks 0 |
| 100303012 | land | 102.0 | (-50, -264) | off | 10 | 0.21 | tilt 14°, running, gear 4 | Automatic, ballast 0, 8x8, locks 0 |
| 100503015 | land | 68.0 | (94, -431) | off | 0 | 0.11 | tilt 14°, running, gear 13 | Helped, ballast 2, 8x8, locks 3 |
| 100503016 | sight | 59.0 | (-255, 348) | off | 13 | 0.16 | tilt 8°, running, gear 7 | Helped, ballast 0, 8x8, locks 0 |

## blocked (34)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003000 | road | 119.9 | (-251, 205) | on | -1 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100103004 | land | 125.3 | (134, -371) | off | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 100103006 | land | 121.9 | (57, 139) | off | 0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 100103007 | sight | 45.3 | (33, 282) | off | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 1 |
| 100103008 | land | 118.8 | (-146, -505) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 1 |
| 100203007 | land | 168.9 | (35, -73) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100203010 | sight | 36.5 | (-120, 282) | off | 1 | 0.00 | against solids, six times | Automatic, ballast 2, 8x4, locks 0 |
| 100303014 | road | 98.5 | (-445, -261) | on | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 0 |
| 100403012 | road | 126.1 | (-430, -274) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 1 |
| 100403013 | land | 92.5 | (-290, -196) | off | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 0 |
| 100403015 | land | 75.3 | (143, -402) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100503022 | land | 42.0 | (329, 214) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
