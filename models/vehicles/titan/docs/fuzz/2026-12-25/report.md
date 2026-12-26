# Truck fuzz 2026-12-25T02:48

```
{
  "date": "2026-12-25T02:48:25.838Z",
  "seed": 2,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 38.4,
  "offRoadKm": 22,
  "simHours": 6.27,
  "cpuMinutes": 106.5,
  "wallMinutes": 8,
  "episodes": 467,
  "byMode": {
    "land": 285,
    "road": 115,
    "sight": 51,
    "sea": 16
  },
  "chaos": {
    "hand valve": 246,
    "brake": 396,
    "steer": 561,
    "floor it": 262,
    "range": 225,
    "gear": 318,
    "split": 217,
    "locks": 199,
    "driver: backs away": 799,
    "driver: drive and locks": 781,
    "stalk": 133,
    "front drive": 137
  },
  "counts": {
    "fall": 0,
    "launch": 1,
    "nan": 0,
    "rescue": 0,
    "solid": 7,
    "resetSea": 14,
    "resetSeaNotAimed": 14,
    "resetRighted": 17,
    "stuck": 309,
    "blocked": 104
  },
  "offRoad": {
    "fall": 0,
    "launch": 1,
    "nan": 0,
    "stuck": 253
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## launch (1)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 200206021 | land | 9.4 | (-371, 77) | off | 5 | 194542.88 | rising at 0.0 m/s | Automatic, ballast 2, 8x8, locks 0 |

## nan (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## rescue (0)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|


## solid (7)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 200006013 | sight | 15.3 | (80, 173) | off | 10 | 0.35 | body, axle or beam in a solid | Automatic, ballast 2, 8x8, locks 0 |
| 200106020 | land | 71.8 | (-84, 255) | off | -1 | 0.30 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 2 |
| 200206011 | land | 135.1 | (-179, -380) | off | 8 | 0.33 | body, axle or beam in a solid | Automatic, ballast 0, 8x4, locks 0 |
| 200306009 | sight | 131.8 | (-223, -204) | off | -1 | 0.33 | body, axle or beam in a solid | Automatic, ballast 0, 8x8, locks 2 |
| 200606019 | road | 47.3 | (-478, -412) | off | 5 | 0.39 | body, axle or beam in a solid | Helped, ballast 1, 8x8, locks 0 |
| 200606054 | land | 51.8 | (389, -355) | off | 1 | 0.30 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 2 |
| 201106052 | land | 180.6 | (253, -357) | off | -0 | 0.30 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 1 |

## reset (31)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 200006001 | land | 41.3 | (-37, -554) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 200006003 | road | 26.4 | (-371, 493) | off | 0 | 2.00 | righted | Helped, ballast 0, 8x8, locks 1 |
| 200006009 | land | 23.9 | (-11, -552) | off | 0 | 1.00 | sea | Automatic, ballast 0, 8x8, locks 0 |
| 200006045 | land | 18.8 | (511, -318) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 0 |
| 200106015 | land | 58.5 | (-60, -572) | off | 0 | 1.00 | sea | Helped, ballast 2, 8x4, locks 0 |
| 200206016 | road | 60.2 | (-507, 469) | off | 0 | 2.00 | righted | Helped, ballast 0, 8x8, locks 3 |
| 200206021 | land | 10.6 | (-386, 74) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 200306015 | land | 12.6 | (440, -356) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 200406027 | road | 115.3 | (-508, -23) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |
| 200406038 | land | 169.4 | (554, -170) | off | 0 | 1.00 | sea | Automatic, ballast 2, 8x8, locks 1 |
| 200506018 | land | 28.4 | (-520, 285) | off | 0 | 2.00 | righted | Automatic, ballast 1, 8x4, locks 1 |
| 200506021 | land | 91.7 | (3, 109) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x8, locks 0 |

## stuck (309)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 200006000 | road | 116.0 | (-2, -42) | on | 17 | 0.01 | tilt 4°, running, gear 7 | Automatic, ballast 0, 8x4, locks 3 |
| 200006004 | land | 52.0 | (185, -380) | off | -0 | 0.16 | tilt 6°, running, gear 5 | Automatic, ballast 1, 8x8, locks 0 |
| 200006005 | land | 90.0 | (-373, -416) | off | -0 | 0.01 | tilt 6°, running, gear 0 | Automatic, ballast 0, 8x8, locks 1 |
| 200006007 | land | 47.0 | (-437, -90) | off | -0 | 0.18 | tilt 16°, running, gear 4 | Automatic, ballast 0, 8x4, locks 0 |
| 200006008 | road | 136.0 | (434, 300) | on | 0 | 0.19 | tilt 19°, running, gear 1 | Helped, ballast 2, 8x4, locks 1 |
| 200006010 | sight | 16.0 | (441, 454) | off | -0 | 0.26 | tilt 17°, running, gear 3 | Automatic, ballast 0, 8x4, locks 3 |
| 200006011 | land | 59.0 | (439, -332) | off | -0 | 0.03 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 200006012 | sight | 16.0 | (-463, -444) | on | 0 | 0.08 | tilt 5°, running, gear 0 | Helped, ballast 0, 8x4, locks 2 |
| 200006014 | land | 16.0 | (77, 311) | off | 0 | 0.15 | tilt 9°, running, gear 0 | Automatic, ballast 0, 8x8, locks 0 |
| 200006015 | land | 16.0 | (-428, -424) | off | -0 | 0.01 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 200006016 | land | 54.0 | (139, -123) | off | -1 | 0.37 | tilt 23°, running, gear 1 | Automatic, ballast 1, 8x4, locks 1 |
| 200006017 | land | 16.0 | (336, 279) | off | 0 | 0.26 | tilt 12°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |

## blocked (104)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 200006002 | land | 51.2 | (422, 345) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 200006006 | land | 69.0 | (104, -411) | off | 1 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 1 |
| 200006013 | sight | 43.9 | (81, 170) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 0 |
| 200006022 | land | 48.9 | (153, -500) | off | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 2 |
| 200006028 | road | 27.0 | (-16, -81) | on | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 1 |
| 200006029 | road | 27.0 | (-437, -271) | on | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 200006033 | land | 37.8 | (-457, 463) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 2 |
| 200006034 | land | 53.9 | (185, -51) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 1, 8x8, locks 0 |
| 200006044 | land | 74.8 | (392, -231) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x4, locks 0 |
| 200106003 | road | 101.5 | (-469, -2) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 200106004 | land | 113.6 | (254, -523) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 0 |
| 200106010 | sea | 37.6 | (-121, 337) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 1 |
