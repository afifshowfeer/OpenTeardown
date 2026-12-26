# Truck fuzz 2026-12-25T09:35

```
{
  "date": "2026-12-25T09:35:08.404Z",
  "seed": 1,
  "workers": 14,
  "kmAsked": 10000,
  "minutesAsked": 8,
  "km": 28.9,
  "offRoadKm": 14.4,
  "simHours": 4.6,
  "cpuMinutes": 107.9,
  "wallMinutes": 8,
  "episodes": 351,
  "byMode": {
    "land": 218,
    "road": 77,
    "sight": 40,
    "sea": 16
  },
  "chaos": {
    "floor it": 224,
    "brake": 327,
    "hand valve": 203,
    "front drive": 101,
    "driver: drive and locks": 564,
    "gear": 246,
    "split": 166,
    "range": 146,
    "stalk": 109,
    "steer": 406,
    "locks": 143,
    "driver: backs away": 611
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 4,
    "resetSea": 8,
    "resetSeaNotAimed": 8,
    "resetRighted": 18,
    "stuck": 232,
    "blocked": 76
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 194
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


## solid (4)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100303037 | land | 42.1 | (-3, -37) | on | -1 | 0.31 | body, axle or beam in a solid | Helped, ballast 1, 8x8, locks 0 |
| 100703024 | sight | 12.9 | (-422, 221) | off | 10 | 0.39 | body, axle or beam in a solid | Helped, ballast 2, 8x4, locks 0 |
| 100703027 | road | 66.5 | (-438, -20) | off | 3 | 0.38 | body, axle or beam in a solid | Helped, ballast 0, 8x8, locks 0 |
| 101103033 | land | 20.4 | (50, -515) | off | -2 | 0.31 | body, axle or beam in a solid | Helped, ballast 2, 8x8, locks 2 |

## reset (26)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003000 | road | 210.0 | (-491, 398) | off | 0 | 2.00 | righted | Helped, ballast 0, 8x8, locks 0 |
| 100103005 | land | 28.3 | (118, -15) | on | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 0 |
| 100103007 | sight | 15.2 | (26, 274) | off | 0 | 2.00 | righted | Helped, ballast 1, 8x8, locks 1 |
| 100203008 | road | 30.9 | (-499, 422) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x8, locks 1 |
| 100203009 | land | 24.3 | (19, -544) | off | 0 | 1.00 | sea | Automatic, ballast 2, 8x8, locks 0 |
| 100203017 | land | 95.8 | (-442, -548) | off | 0 | 1.00 | sea | Helped, ballast 1, 8x4, locks 0 |
| 100203020 | sight | 7.9 | (272, 438) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x4, locks 0 |
| 100303011 | road | 64.4 | (-316, 469) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x4, locks 0 |
| 100303040 | road | 32.3 | (-405, -200) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x4, locks 0 |
| 100403017 | road | 52.6 | (84, 306) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 1 |
| 100403023 | sight | 26.9 | (-186, 266) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 3 |
| 100503022 | land | 15.8 | (335, 219) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x8, locks 0 |

## stuck (232)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003001 | land | 180.0 | (-131, -257) | off | 10 | 0.14 | tilt 5°, running, gear 0 | Automatic, ballast 0, 8x4, locks 0 |
| 100003002 | land | 41.0 | (78, 23) | off | -0 | 0.17 | tilt 8°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100003005 | road | 110.0 | (149, -328) | off | 15 | 0.20 | tilt 7°, running, gear 9 | Automatic, ballast 0, 8x8, locks 3 |
| 100003007 | land | 71.0 | (471, -152) | off | -0 | 0.24 | tilt 19°, running, gear 0 | Automatic, ballast 0, 8x8, locks 0 |
| 100003008 | land | 16.0 | (61, -290) | off | -0 | 0.07 | tilt 5°, running, gear 0 | Helped, ballast 0, 8x4, locks 2 |
| 100003009 | land | 16.0 | (-338, -493) | off | -0 | 0.01 | tilt 1°, running, gear 0 | Automatic, ballast 0, 8x4, locks 3 |
| 100003010 | land | 16.0 | (122, -21) | off | 0 | 0.02 | tilt 1°, running, gear 0 | Helped, ballast 0, 8x4, locks 3 |
| 100003012 | land | 16.0 | (476, -426) | off | -0 | 0.09 | tilt 5°, running, gear 0 | Helped, ballast 0, 8x4, locks 0 |
| 100003015 | land | 16.0 | (-432, -59) | off | 0 | 0.06 | tilt 5°, running, gear 0 | Automatic, ballast 0, 8x8, locks 0 |
| 100103003 | road | 66.0 | (-396, -5) | off | -0 | 0.34 | tilt 27°, running, gear 14 | Automatic, ballast 2, 8x4, locks 0 |
| 100103006 | land | 63.0 | (43, 92) | off | 0 | 0.08 | tilt 9°, running, gear 4 | Helped, ballast 2, 8x4, locks 0 |
| 100103010 | sea | 39.0 | (436, 216) | on | 5 | 0.08 | tilt 11°, running, gear 3 | Automatic, ballast 2, 8x4, locks 0 |

## blocked (76)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003003 | road | 113.7 | (-430, -233) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100003004 | land | 188.3 | (101, -400) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 100003006 | land | 94.5 | (-256, -366) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 1 |
| 100003011 | sea | 27.0 | (-92, -235) | off | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100003013 | road | 27.0 | (-321, -387) | on | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 1 |
| 100003014 | land | 48.8 | (399, -3) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x8, locks 3 |
| 100103004 | land | 128.6 | (143, -380) | off | 0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 100103008 | land | 132.5 | (-186, -365) | off | 0 | 0.00 | against solids, six times | Helped, ballast 1, 8x8, locks 1 |
| 100103011 | road | 95.9 | (-317, -347) | on | 0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100103013 | land | 99.9 | (465, -410) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100103014 | land | 59.2 | (256, -77) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100103015 | sea | 99.8 | (228, 40) | on | 1 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 2 |
