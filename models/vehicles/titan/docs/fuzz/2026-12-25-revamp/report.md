# Truck fuzz 2026-12-25T18:20

```
{
  "date": "2026-12-25T18:20:04.666Z",
  "seed": 1200,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 33.2,
  "offRoadKm": 18,
  "simHours": 4.23,
  "cpuMinutes": 110,
  "wallMinutes": 8,
  "episodes": 197,
  "byMode": {
    "land": 112,
    "road": 52,
    "sight": 23,
    "sea": 10
  },
  "chaos": {
    "steer": 365,
    "driver: drive and locks": 466,
    "brake": 279,
    "floor it": 175,
    "split": 145,
    "gear": 207,
    "range": 140,
    "driver: backs away": 585,
    "stalk": 108,
    "front drive": 85,
    "locks": 144,
    "hand valve": 187
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 2,
    "resetSea": 11,
    "resetSeaNotAimed": 11,
    "resetRighted": 7,
    "stuck": 79,
    "blocked": 76
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 68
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
| 4040083027 | road | 25.4 | (-439, -20) | off | 5 | 0.39 | body, axle or beam in a solid | Automatic, ballast 0, 8x4, locks 0 |
| 4040683046 | land | 38.0 | (50, -154) | off | -5 | 0.31 | body, axle or beam in a solid | Helped, ballast 0, 8x4, locks 0 |

## reset (18)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 4039483009 | road | 48.3 | (-473, -3) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x8, locks 1 |
| 4039583019 | land | 83.8 | (166, -545) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x4, locks 0 |
| 4039683017 | sight | 17.9 | (-452, 490) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 0 |
| 4039783022 | land | 60.8 | (-294, -548) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x4, locks 0 |
| 4039783023 | land | 63.6 | (547, 27) | off | 0 | 1.00 | sea | Helped, ballast 1, 8x4, locks 2 |
| 4040083033 | land | 35.4 | (23, -549) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x4, locks 0 |
| 4040083037 | land | 6.3 | (507, 421) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 0 |
| 4040083044 | land | 8.8 | (-260, 150) | off | 0 | 2.00 | righted | Helped, ballast 0, 8x8, locks 1 |
| 4040183029 | road | 18.8 | (-369, -475) | on | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 0 |
| 4040183031 | sight | 38.9 | (-578, -101) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x4, locks 0 |
| 4040183039 | land | 59.0 | (536, -344) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 0 |
| 4040483048 | land | 26.2 | (-205, 126) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x4, locks 3 |

## stuck (79)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 4039483008 | sea | 39.0 | (-121, -89) | off | -0 | 0.44 | tilt 26°, running, gear 0 | Helped, ballast 0, 8x8, locks 0 |
| 4039483011 | land | 16.0 | (415, -514) | off | 0 | 0.16 | tilt 15°, running, gear 2 | Helped, ballast 2, 8x4, locks 2 |
| 4039483013 | land | 101.0 | (-223, -512) | off | -0 | 0.07 | tilt 23°, running, gear 0 | Helped, ballast 2, 8x4, locks 0 |
| 4039483015 | sight | 26.0 | (-404, 428) | off | 0 | 0.35 | tilt 39°, running, gear 5 | Automatic, ballast 0, 8x4, locks 1 |
| 4039483018 | land | 20.0 | (-147, -561) | off | 0 | 0.02 | tilt 3°, running, gear 0 | Automatic, ballast 1, 8x4, locks 3 |
| 4039483019 | land | 19.0 | (371, -194) | off | 0 | 0.71 | tilt 42°, running, gear 5 | Automatic, ballast 0, 8x4, locks 3 |
| 4039483021 | sea | 113.0 | (-436, -37) | on | -0 | 0.32 | tilt 14°, running, gear 0 | Helped, ballast 2, 8x4, locks 2 |
| 4039583011 | land | 124.0 | (4, -340) | off | 10 | 0.13 | tilt 9°, running, gear 5 | Automatic, ballast 0, 8x8, locks 0 |
| 4039583014 | land | 60.0 | (-35, -132) | off | 19 | 0.08 | tilt 6°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 4039583016 | land | 113.0 | (75, -252) | off | -0 | 0.28 | tilt 24°, running, gear 6 | Helped, ballast 0, 8x8, locks 2 |
| 4039583018 | road | 33.0 | (41, 41) | off | 1 | 0.37 | tilt 24°, running, gear 1 | Automatic, ballast 1, 8x4, locks 0 |
| 4039683014 | land | 151.0 | (-129, -256) | off | 13 | 0.08 | tilt 3°, running, gear 5 | Automatic, ballast 0, 8x4, locks 1 |

## blocked (76)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 4039483010 | land | 137.7 | (-116, -242) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 2 |
| 4039483012 | sight | 39.2 | (-229, 404) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 3 |
| 4039483014 | land | 102.9 | (204, -96) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 1 |
| 4039483016 | road | 113.7 | (-349, -245) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 4039483022 | land | 89.9 | (96, 213) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 4039483023 | road | 152.3 | (-370, -2) | off | 1 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
| 4039583012 | road | 77.9 | (-438, -26) | on | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 4039583013 | road | 129.7 | (-438, -342) | on | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 0 |
| 4039583015 | land | 109.0 | (263, -540) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 4039583017 | road | 64.9 | (-56, -115) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 2 |
| 4039683021 | road | 89.6 | (-367, 427) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 0 |
| 4039683022 | land | 130.8 | (-321, -387) | on | -1 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 3 |
