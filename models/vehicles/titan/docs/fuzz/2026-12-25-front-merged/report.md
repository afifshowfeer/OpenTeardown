# Truck fuzz 2026-12-25T07:06

```
{
  "date": "2026-12-25T07:06:25.083Z",
  "seed": 3,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 33.5,
  "offRoadKm": 18.2,
  "simHours": 4.59,
  "cpuMinutes": 108.9,
  "wallMinutes": 8,
  "episodes": 265,
  "byMode": {
    "land": 163,
    "road": 67,
    "sight": 25,
    "sea": 10
  },
  "chaos": {
    "range": 135,
    "driver: drive and locks": 537,
    "brake": 266,
    "gear": 252,
    "steer": 422,
    "front drive": 89,
    "split": 168,
    "locks": 162,
    "driver: backs away": 603,
    "floor it": 225,
    "hand valve": 167,
    "stalk": 97
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 1,
    "resetSea": 12,
    "resetSeaNotAimed": 12,
    "resetRighted": 13,
    "stuck": 148,
    "blocked": 69
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 128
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


## solid (1)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 301209049 | sight | 61.0 | (524, 299) | off | -0 | 0.31 | body, axle or beam in a solid | Automatic, ballast 2, 8x8, locks 0 |

## reset (25)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009000 | land | 41.6 | (-494, 323) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x4, locks 1 |
| 300009004 | land | 79.7 | (516, -523) | off | 0 | 1.00 | sea | Helped, ballast 2, 8x4, locks 0 |
| 300009008 | road | 44.8 | (285, 414) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 0 |
| 300009009 | land | 20.8 | (-543, -491) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x4, locks 0 |
| 300009010 | land | 29.7 | (-544, 346) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 0 |
| 300109007 | road | 68.8 | (-316, 467) | off | 0 | 2.00 | righted | Helped, ballast 0, 8x8, locks 1 |
| 300209010 | land | 66.0 | (-445, -552) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 300209015 | land | 7.1 | (554, -143) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 300209016 | land | 126.1 | (-298, 186) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 3 |
| 300309019 | road | 16.5 | (-323, -374) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300409012 | road | 27.9 | (271, -484) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300409014 | land | 58.3 | (-415, -555) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x4, locks 0 |

## stuck (148)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009002 | road | 74.0 | (-479, -381) | off | 18 | 0.01 | tilt 3°, running, gear 0 | Automatic, ballast 2, 8x4, locks 2 |
| 300009005 | land | 162.0 | (-262, -529) | off | 2 | 0.36 | tilt 18°, running, gear 2 | Helped, ballast 0, 8x4, locks 2 |
| 300009014 | land | 16.0 | (-80, -283) | off | 0 | 0.15 | tilt 11°, running, gear 5 | Automatic, ballast 0, 8x4, locks 3 |
| 300109003 | road | 117.0 | (379, -384) | off | 0 | 0.16 | tilt 23°, running, gear 0 | Automatic, ballast 2, 8x8, locks 0 |
| 300109004 | land | 71.0 | (46, 281) | off | 0 | 0.65 | tilt 24°, running, gear 2 | Helped, ballast 0, 8x4, locks 0 |
| 300109006 | land | 136.0 | (416, -62) | off | 13 | 0.12 | tilt 16°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300109009 | land | 16.0 | (251, -173) | off | -0 | 0.05 | tilt 1°, running, gear 5 | Automatic, ballast 0, 8x4, locks 0 |
| 300109010 | sight | 22.0 | (-11, -175) | off | 0 | 0.23 | tilt 13°, running, gear 5 | Automatic, ballast 0, 8x4, locks 1 |
| 300109012 | land | 18.0 | (-215, -435) | off | 0 | 0.01 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300209006 | land | 49.0 | (9, -388) | off | 10 | 0.04 | tilt 4°, running, gear 8 | Automatic, ballast 1, 8x4, locks 0 |
| 300209007 | road | 43.0 | (165, -236) | on | 0 | 0.01 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300209009 | land | 54.0 | (-357, -200) | off | 9 | 0.11 | tilt 6°, running, gear 5 | Automatic, ballast 0, 8x4, locks 2 |

## blocked (69)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009001 | land | 128.8 | (308, 312) | off | 0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 300009006 | road | 82.0 | (-436, -32) | on | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300009011 | land | 100.6 | (-90, -396) | off | 1 | 0.00 | against solids, six times | Automatic, ballast 1, 8x4, locks 0 |
| 300009013 | land | 85.8 | (196, -172) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 300109005 | land | 86.8 | (-478, -223) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 3 |
| 300109008 | land | 102.5 | (220, -165) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300109011 | road | 117.9 | (-484, 131) | on | -0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 2 |
| 300209008 | land | 90.3 | (388, -253) | off | -1 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 1 |
| 300209011 | road | 121.4 | (172, -303) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x4, locks 3 |
| 300209013 | road | 60.1 | (-356, -392) | on | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
| 300209018 | land | 73.9 | (-78, -387) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 1, 8x8, locks 3 |
| 300209019 | road | 137.5 | (421, 328) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
