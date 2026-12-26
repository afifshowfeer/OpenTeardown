# Truck fuzz 2026-12-25T04:27

```
{
  "date": "2026-12-25T04:27:47.687Z",
  "seed": 3,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 41.1,
  "offRoadKm": 22.5,
  "simHours": 6.27,
  "cpuMinutes": 108.7,
  "wallMinutes": 8,
  "episodes": 437,
  "byMode": {
    "land": 250,
    "road": 123,
    "sight": 47,
    "sea": 17
  },
  "chaos": {
    "range": 203,
    "driver: drive and locks": 699,
    "brake": 376,
    "gear": 323,
    "steer": 540,
    "front drive": 128,
    "split": 239,
    "locks": 211,
    "driver: backs away": 838,
    "floor it": 289,
    "hand valve": 241,
    "stalk": 124
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 6,
    "resetSea": 15,
    "resetSeaNotAimed": 15,
    "resetRighted": 13,
    "stuck": 283,
    "blocked": 104
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 226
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


## solid (6)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300309012 | land | 31.2 | (-54, 323) | off | -5 | 0.38 | body, axle or beam in a solid | Helped, ballast 0, 8x8, locks 0 |
| 300409013 | land | 47.4 | (106, 73) | off | 2 | 0.33 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 0 |
| 300809030 | land | 34.0 | (-291, -181) | off | -3 | 0.32 | body, axle or beam in a solid | Helped, ballast 1, 8x8, locks 1 |
| 300909029 | land | 88.5 | (-291, -269) | off | 3 | 0.37 | body, axle or beam in a solid | Helped, ballast 1, 8x8, locks 2 |
| 300909031 | road | 157.8 | (-463, -304) | off | 11 | 0.35 | body, axle or beam in a solid | Helped, ballast 0, 8x4, locks 3 |
| 301309054 | road | 89.3 | (-361, -203) | off | -0 | 0.49 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 1 |

## reset (28)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009010 | land | 30.7 | (-545, 348) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 0 |
| 300009016 | road | 25.6 | (511, -361) | off | 0 | 1.00 | sea | Helped, ballast 1, 8x8, locks 3 |
| 300209010 | land | 64.0 | (-445, -547) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 300209016 | road | 15.7 | (409, -485) | on | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 3 |
| 300209040 | road | 41.2 | (102, 476) | on | 0 | 2.00 | righted | Helped, ballast 1, 8x4, locks 3 |
| 300309018 | land | 32.4 | (54, 363) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300309035 | road | 33.7 | (-339, -17) | on | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 0 |
| 300409012 | road | 27.9 | (261, -484) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300409027 | road | 84.9 | (-429, -472) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x4, locks 0 |
| 300409038 | land | 135.6 | (249, -575) | off | 0 | 1.00 | sea | Helped, ballast 1, 8x4, locks 0 |
| 300409041 | road | 146.0 | (49, 470) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 300509036 | road | 104.0 | (-562, -5) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 0 |

## stuck (283)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009000 | land | 43.0 | (-490, 304) | off | -0 | 0.17 | tilt 11°, running, gear 0 | Automatic, ballast 0, 8x4, locks 1 |
| 300009002 | road | 80.0 | (-456, -389) | off | 0 | 0.03 | tilt 3°, running, gear 0 | Automatic, ballast 2, 8x4, locks 2 |
| 300009003 | sight | 16.0 | (245, -470) | off | 0 | 0.05 | tilt 2°, running, gear 0 | Automatic, ballast 2, 8x8, locks 0 |
| 300009004 | land | 16.0 | (495, -506) | off | 0 | 0.11 | tilt 12°, running, gear 0 | Helped, ballast 2, 8x4, locks 0 |
| 300009005 | land | 84.0 | (-150, -449) | off | -0 | 0.00 | tilt 1°, running, gear 5 | Helped, ballast 0, 8x4, locks 2 |
| 300009008 | road | 16.0 | (-132, 430) | on | -0 | 0.08 | tilt 4°, running, gear 0 | Automatic, ballast 2, 8x4, locks 0 |
| 300009009 | land | 16.0 | (-314, -534) | off | -0 | 0.10 | tilt 7°, running, gear 5 | Helped, ballast 0, 8x4, locks 0 |
| 300009012 | road | 67.0 | (-378, -480) | on | -0 | 0.00 | tilt 0°, running, gear 0 | Automatic, ballast 0, 8x8, locks 0 |
| 300009013 | land | 16.0 | (159, -178) | off | -0 | 0.13 | tilt 12°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 300009014 | road | 16.0 | (-329, 401) | on | 0 | 0.03 | tilt 0°, running, gear 0 | Automatic, ballast 0, 8x4, locks 3 |
| 300009015 | land | 16.0 | (108, -528) | off | 0 | 0.07 | tilt 4°, running, gear 0 | Helped, ballast 0, 8x8, locks 0 |
| 300009018 | sight | 16.0 | (-187, -301) | off | -0 | 0.20 | tilt 14°, running, gear 0 | Helped, ballast 0, 8x4, locks 0 |

## blocked (104)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 300009001 | land | 116.7 | (290, 234) | off | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 300009006 | road | 113.1 | (-387, -123) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300009011 | land | 88.2 | (-91, -397) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 1, 8x4, locks 0 |
| 300009017 | road | 27.0 | (-321, -388) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 3 |
| 300009025 | road | 27.0 | (-320, -388) | on | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 0 |
| 300009027 | land | 81.1 | (541, -507) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 0 |
| 300009035 | road | 78.7 | (-418, -57) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 0 |
| 300009042 | sight | 90.4 | (263, -528) | off | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 2 |
| 300009050 | road | 27.0 | (-439, -270) | on | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
| 300109003 | road | 110.4 | (379, -383) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 0 |
| 300109004 | land | 184.4 | (-257, -310) | off | 1 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 300109005 | land | 88.7 | (-476, -223) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 3 |
