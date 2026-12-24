# Fuzz 2026-12-24T12:17

```
{
  "date": "2026-12-24T12:17:44.107Z",
  "seed": 14,
  "workers": 14,
  "kmAsked": 500,
  "km": 502.2,
  "offRoadKm": 274.7,
  "simHours": 72.23,
  "cpuMinutes": 2424.4,
  "wallMinutes": 14,
  "episodes": 4083,
  "byMode": {
    "land": 2658,
    "road": 848,
    "sight": 410,
    "sea": 167
  },
  "counts": {
    "fall": 0,
    "launch": 2,
    "nan": 0,
    "resetSea": 354,
    "resetSeaNotAimed": 352,
    "resetRighted": 54,
    "resetNet": 0,
    "stuck": 1072,
    "blocked": 2425
  },
  "offRoad": {
    "fall": 0,
    "launch": 2,
    "nan": 0,
    "stuck": 969
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## launch (2)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1400042205 | land | 77.3 | (94, 215) | off | -0 | 6006.42 | rising at -0.0 m/s |
| 1400042205 | land | 94.8 | (94, 215) | off | 0 | 6233.24 | rising at -0.0 m/s |

## nan (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## reset (408)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1400042001 | land | 31.1 | (522, -349) | off | 0 | 1.00 | sea |
| 1400042003 | road | 52.6 | (122, 186) | on | 0 | 2.00 | righted |
| 1400042007 | land | 3.8 | (441, 484) | off | 0 | 1.00 | sea |
| 1400042011 | land | 34.3 | (530, -271) | off | 0 | 1.00 | sea |
| 1400042016 | land | 33.0 | (-449, -552) | off | 0 | 1.00 | sea |
| 1400042043 | land | 10.5 | (-548, -188) | off | 0 | 1.00 | sea |
| 1400042046 | land | 27.1 | (251, -225) | off | 0 | 2.00 | righted |
| 1400042052 | land | 14.5 | (-562, 321) | off | 0 | 1.00 | sea |
| 1400042057 | land | 70.4 | (8, -538) | off | 0 | 1.00 | sea |
| 1400042061 | land | 92.7 | (523, -227) | off | 0 | 1.00 | sea |
| 1400042107 | land | 54.9 | (-99, -462) | off | 0 | 1.00 | sea |
| 1400042109 | land | 29.5 | (-98, -454) | off | 0 | 1.00 | sea |

## stuck (1072)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1400042000 | land | 137.0 | (-348, -537) | off | -0 | 0.22 | tilt 13°, running, gear 1 |
| 1400042005 | land | 136.0 | (-267, 188) | off | -0 | 0.16 | tilt 10°, running, gear 3 |
| 1400042006 | land | 151.0 | (-121, -349) | off | 0 | 0.26 | tilt 16°, running, gear 2 |
| 1400042015 | land | 136.0 | (255, 196) | off | -0 | 0.25 | tilt 11°, running, gear 2 |
| 1400042019 | land | 151.0 | (350, -200) | off | -0 | 0.16 | tilt 10°, running, gear 2 |
| 1400042020 | land | 137.0 | (-284, 335) | off | -0 | 0.28 | tilt 14°, running, gear 4 |
| 1400042031 | road | 151.0 | (-405, 283) | off | -0 | 0.25 | tilt 18°, running, gear 5 |
| 1400042032 | land | 136.0 | (-207, -547) | off | -0 | 0.19 | tilt 11°, running, gear 1 |
| 1400042036 | sea | 136.0 | (-571, -124) | off | 0 | 0.26 | tilt 15°, running, gear 1 |
| 1400042040 | land | 139.0 | (194, -112) | off | 0 | 0.08 | tilt 7°, running, gear 1 |
| 1400042045 | land | 144.0 | (448, -541) | off | -0 | 0.06 | tilt 3°, running, gear 1 |
| 1400042048 | land | 151.0 | (-558, 122) | off | 0 | 0.17 | tilt 11°, running, gear 2 |
