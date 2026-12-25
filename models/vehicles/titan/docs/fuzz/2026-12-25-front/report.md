# Truck fuzz 2026-12-25T06:33

```
{
  "date": "2026-12-25T06:33:42.912Z",
  "seed": 3,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 40.1,
  "offRoadKm": 21.2,
  "simHours": 5.42,
  "cpuMinutes": 107,
  "wallMinutes": 8,
  "episodes": 327,
  "byMode": {
    "land": 200,
    "road": 85,
    "sight": 33,
    "sea": 9
  },
  "chaos": {
    "range": 173,
    "driver: drive and locks": 643,
    "brake": 314,
    "gear": 299,
    "steer": 456,
    "front drive": 114,
    "split": 195,
    "locks": 179,
    "driver: backs away": 735,
    "floor it": 255,
    "hand valve": 192,
    "stalk": 100
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 2,
    "resetSea": 17,
    "resetSeaNotAimed": 17,
    "resetRighted": 20,
    "stuck": 174,
    "blocked": 95
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 148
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
| 300009002 | road | 60.8 | (-510, -377) | off | 11 | 0.35 | body, axle or beam in a solid | Automatic, ballast 2, 8x4, locks 2 |
| 301109036 | road | 33.0 | (-442, -433) | off | 0 | 0.42 | body, axle or beam in a solid | Automatic, ballast 0, 8x4, locks 0 |

## reset (37)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009000 | land | 41.6 | (-494, 323) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x4, locks 1 |
| 300009004 | land | 95.3 | (524, -327) | off | 0 | 1.00 | sea | Helped, ballast 2, 8x4, locks 0 |
| 300009008 | road | 44.8 | (286, 414) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 0 |
| 300009010 | land | 29.7 | (-544, 346) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 0 |
| 300009016 | road | 22.2 | (501, -365) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 3 |
| 300009019 | land | 52.5 | (370, 298) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 2 |
| 300209010 | land | 60.1 | (-445, -552) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 300209016 | land | 94.4 | (-356, 319) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 3 |
| 300309010 | road | 18.9 | (-118, -190) | on | 0 | 2.00 | righted | Automatic, ballast 1, 8x4, locks 2 |
| 300309019 | road | 16.5 | (-323, -374) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300309035 | road | 33.7 | (-338, -16) | on | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 0 |
| 300409012 | road | 27.9 | (271, -484) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |

## stuck (174)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009002 | road | 148.0 | (-525, -399) | off | 11 | 0.07 | tilt 6°, running, gear 5 | Automatic, ballast 2, 8x4, locks 2 |
| 300009009 | land | 16.0 | (-314, -534) | off | -0 | 0.11 | tilt 8°, running, gear 5 | Helped, ballast 0, 8x4, locks 0 |
| 300009013 | land | 16.0 | (159, -178) | off | -0 | 0.13 | tilt 13°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300009014 | road | 16.0 | (-329, 401) | on | 0 | 0.03 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 3 |
| 300009015 | land | 16.0 | (108, -528) | off | 0 | 0.07 | tilt 4°, running, gear 0 | Helped, ballast 0, 8x8, locks 0 |
| 300009018 | sight | 16.0 | (-187, -301) | off | -0 | 0.20 | tilt 15°, running, gear 0 | Helped, ballast 0, 8x4, locks 0 |
| 300009020 | land | 16.0 | (-53, 285) | off | 0 | 0.16 | tilt 14°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300009021 | land | 22.0 | (113, -18) | on | -0 | 0.03 | tilt 11°, running, gear 5 | Automatic, ballast 2, 8x8, locks 3 |
| 300009022 | land | 16.0 | (-172, -490) | off | -0 | 0.07 | tilt 4°, running, gear 0 | Helped, ballast 0, 8x8, locks 0 |
| 300009023 | land | 16.0 | (362, -286) | off | -0 | 0.01 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x8, locks 1 |
| 300009024 | sight | 24.0 | (523, 223) | off | -0 | 0.31 | tilt 26°, running, gear 1 | Automatic, ballast 1, 8x8, locks 0 |
| 300109003 | road | 128.0 | (442, -546) | off | 0 | 0.05 | tilt 3°, running, gear 5 | Automatic, ballast 2, 8x8, locks 0 |

## blocked (95)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009001 | land | 120.8 | (311, 313) | off | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 300009003 | sight | 97.1 | (153, -501) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 0 |
| 300009005 | land | 257.5 | (-251, -373) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 2 |
| 300009006 | road | 45.9 | (-441, -31) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300009011 | land | 89.7 | (-89, -397) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 1, 8x4, locks 0 |
| 300009012 | road | 79.9 | (-400, -480) | on | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
| 300009017 | road | 27.0 | (-321, -388) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 3 |
| 300109004 | land | 142.7 | (-249, -364) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300109005 | land | 89.0 | (-475, -222) | off | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 3 |
| 300109007 | road | 69.2 | (-284, 478) | on | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 1 |
| 300109012 | road | 27.0 | (-31, -62) | on | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 300109013 | land | 60.4 | (-176, -204) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 1, 8x8, locks 0 |
