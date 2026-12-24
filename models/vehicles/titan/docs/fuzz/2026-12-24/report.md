# Truck fuzz 2026-12-24T17:10

```
{
  "date": "2026-12-24T17:10:17.527Z",
  "seed": 1,
  "workers": 14,
  "kmAsked": 30,
  "minutesAsked": 8,
  "km": 31.9,
  "offRoadKm": 16.6,
  "simHours": 4.23,
  "cpuMinutes": 72.8,
  "wallMinutes": 8,
  "episodes": 278,
  "byMode": {
    "land": 164,
    "road": 67,
    "sight": 38,
    "sea": 9
  },
  "chaos": {
    "floor it": 216,
    "brake": 270,
    "hand valve": 195,
    "front drive": 77,
    "gear": 221,
    "split": 150,
    "driver: drive and locks": 483,
    "driver: backs away": 598,
    "steer": 370,
    "locks": 135,
    "range": 137,
    "stalk": 81
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "rescue": 0,
    "solid": 4,
    "resetSea": 12,
    "resetSeaNotAimed": 12,
    "resetRighted": 14,
    "stuck": 167,
    "blocked": 78
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 142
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
| 100403014 | land | 36.4 | (-230, -416) | off | -4 | 0.31 | body, axle or beam in a solid | Helped, ballast 0, 8x8, locks 3 |
| 100603020 | road | 39.3 | (-361, -207) | off | 3 | 0.31 | body, axle or beam in a solid | Automatic, ballast 2, 8x4, locks 0 |
| 101003064 | road | 43.6 | (-213, -239) | off | -0 | 0.35 | body, axle or beam in a solid | Helped, ballast 2, 8x8, locks 0 |
| 101203047 | sight | 24.8 | (-232, -188) | off | -5 | 0.38 | body, axle or beam in a solid | Automatic, ballast 1, 8x8, locks 2 |

## reset (26)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100103008 | land | 292.5 | (-239, -555) | off | 0 | 1.00 | sea | Helped, ballast 1, 8x8, locks 1 |
| 100203008 | road | 30.6 | (-478, 404) | off | 0 | 2.00 | righted | Automatic, ballast 0, 8x8, locks 1 |
| 100203009 | land | 25.3 | (20, -539) | off | 0 | 1.00 | sea | Automatic, ballast 2, 8x8, locks 0 |
| 100203014 | road | 101.3 | (378, -337) | on | 0 | 2.00 | righted | Helped, ballast 2, 8x8, locks 0 |
| 100303013 | land | 48.7 | (508, 429) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 0 |
| 100303033 | land | 20.6 | (544, -216) | off | 0 | 1.00 | sea | Helped, ballast 2, 8x8, locks 0 |
| 100403016 | road | 36.1 | (-296, 420) | off | 0 | 2.00 | righted | Automatic, ballast 1, 8x4, locks 1 |
| 100403017 | road | 71.1 | (127, 163) | off | 0 | 2.00 | righted | Automatic, ballast 2, 8x4, locks 1 |
| 100403021 | land | 15.7 | (-423, -103) | off | 0 | 2.00 | righted | Automatic, ballast 1, 8x4, locks 0 |
| 100503018 | land | 53.1 | (490, -540) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 2 |
| 100703024 | sight | 21.5 | (-432, 201) | off | 0 | 2.00 | righted | Helped, ballast 2, 8x4, locks 0 |
| 100703026 | land | 14.1 | (-62, -571) | off | 0 | 1.00 | sea | Helped, ballast 0, 8x8, locks 0 |

## stuck (167)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003004 | land | 65.0 | (-41, -499) | off | -0 | 0.06 | tilt 5°, running, gear 13 | Automatic, ballast 0, 8x4, locks 0 |
| 100103003 | road | 63.0 | (-396, -5) | off | 1 | 0.33 | tilt 22°, running, gear 1 | Automatic, ballast 2, 8x4, locks 0 |
| 100103004 | land | 108.0 | (40, -397) | off | 0 | 0.13 | tilt 7°, running, gear 4 | Helped, ballast 2, 8x4, locks 0 |
| 100103005 | land | 24.0 | (112, -18) | on | -0 | 0.03 | tilt 26°, running, gear 5 | Automatic, ballast 2, 8x4, locks 0 |
| 100103010 | sea | 16.0 | (435, 222) | on | -0 | 0.12 | tilt 12°, running, gear 0 | Automatic, ballast 2, 8x4, locks 0 |
| 100103012 | land | 18.0 | (457, -370) | off | -0 | 0.05 | tilt 4°, running, gear 0 | Automatic, ballast 1, 8x4, locks 0 |
| 100203006 | land | 276.0 | (-286, -330) | off | 15 | 0.02 | tilt 2°, running, gear 7 | Automatic, ballast 0, 8x8, locks 3 |
| 100203011 | land | 138.0 | (399, -380) | off | 3 | 0.04 | tilt 2°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |
| 100203012 | land | 88.0 | (-146, -74) | off | 0 | 0.55 | tilt 38°, running, gear 6 | Helped, ballast 0, 8x4, locks 0 |
| 100203015 | land | 166.0 | (-485, 479) | off | 0 | 0.20 | tilt 14°, running, gear 1 | Helped, ballast 0, 8x8, locks 0 |
| 100203016 | land | 41.0 | (-163, -68) | off | 0 | 0.20 | tilt 30°, running, gear 1 | Helped, ballast 2, 8x8, locks 2 |
| 100303009 | land | 68.0 | (32, 16) | off | 15 | 0.15 | tilt 8°, running, gear 0 | Automatic, ballast 0, 8x8, locks 3 |

## blocked (78)

| seed | mode | s | where | road | km/h | value | what | setup |
|---|---|---|---|---|---|---|---|---|
| 100003000 | road | 112.5 | (-245, 205) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100003001 | land | 52.2 | (-289, -195) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x4, locks 0 |
| 100003002 | land | 81.7 | (88, 52) | off | -0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 3 |
| 100003003 | road | 88.9 | (-439, -249) | on | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100003006 | land | 128.8 | (-243, -521) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 1 |
| 100103006 | land | 33.9 | (-9, -76) | on | -0 | 0.00 | against solids, six times | Helped, ballast 2, 8x4, locks 0 |
| 100103011 | road | 93.1 | (-342, -394) | on | 1 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100103013 | land | 134.0 | (455, -246) | off | -0 | 0.00 | against solids, six times | Helped, ballast 0, 8x8, locks 0 |
| 100203007 | land | 120.9 | (-13, -58) | off | 1 | 0.00 | against solids, six times | Helped, ballast 0, 8x4, locks 0 |
| 100203010 | sight | 62.8 | (-120, 282) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 2, 8x4, locks 0 |
| 100203013 | land | 38.7 | (-17, -37) | off | 0 | 0.00 | against solids, six times | Automatic, ballast 0, 8x8, locks 2 |
| 100203017 | land | 151.1 | (-442, -356) | on | -0 | 0.00 | against solids, six times | Helped, ballast 1, 8x4, locks 0 |
