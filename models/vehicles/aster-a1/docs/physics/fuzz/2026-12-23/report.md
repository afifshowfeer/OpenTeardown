# Fuzz 2026-12-23T16:39

```
{
  "date": "2026-12-23T16:39:20.951Z",
  "seed": 1,
  "workers": 14,
  "kmAsked": 2000,
  "km": 2003.4,
  "offRoadKm": 1107.1,
  "simHours": 240.28,
  "cpuMinutes": 5645.6,
  "wallMinutes": 33.1,
  "episodes": 10849,
  "byMode": {
    "land": 6158,
    "road": 3035,
    "sight": 1202,
    "sea": 454
  },
  "counts": {
    "fall": 748,
    "launch": 840,
    "nan": 0,
    "resetSea": 1276,
    "resetSeaNotAimed": 1248,
    "resetRighted": 3387,
    "stuck": 3697,
    "blocked": 4933
  },
  "offRoad": {
    "fall": 644,
    "launch": 719,
    "nan": 0,
    "stuck": 3379
  }
}
```

## fall (748)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 100003003 | road | 175.5 | (-302, 407) | off | 29 | 0.81 | front bumper |
| 100003024 | road | 7.0 | (-278, 445) | on | 32 | 1.03 | front bumper |
| 100003036 | land | 9.2 | (-163, -458) | off | 40 | 0.53 | front bumper |
| 100003041 | road | 118.0 | (-333, 429) | off | 14 | 0.34 | front bumper |
| 100003047 | road | 20.0 | (-536, 453) | off | 42 | 0.97 | front bumper |
| 100003047 | road | 24.6 | (-539, 478) | off | -52 | 0.82 | rear bumper |
| 100003065 | land | 66.9 | (182, -541) | off | 1 | 0.43 | front bumper |
| 100003084 | land | 24.9 | (259, 118) | off | 34 | 0.35 | front bumper |
| 100003085 | sea | 36.4 | (189, -367) | off | 6 | 0.39 | front bumper |
| 100003100 | land | 24.6 | (346, -523) | off | -2 | 0.31 | front bumper |
| 100003112 | land | 14.9 | (485, 2) | off | 22 | 0.67 | front bumper |
| 100003119 | road | 27.8 | (-177, 164) | off | 40 | 0.33 | front bumper |

## launch (840)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 100003003 | road | 175.6 | (-302, 406) | off | -11 | 8132.45 | rising at 2.1 m/s |
| 100003036 | land | 9.3 | (-163, -458) | off | 28 | 6082.25 | rising at 4.7 m/s |
| 100003039 | road | 23.4 | (-318, -415) | off | -16 | 11621.11 | rising at 0.2 m/s |
| 100003041 | road | 118.0 | (-333, 429) | off | -8 | 6666.48 | rising at 3.6 m/s |
| 100003047 | road | 20.1 | (-537, 453) | off | -8 | 9988.30 | rising at 4.1 m/s |
| 100003047 | road | 25.9 | (-542, 498) | off | 25 | 19910.62 | rising at -0.3 m/s |
| 100003047 | road | 26.5 | (-533, 466) | off | -16 | 6215.54 | rising at -1.5 m/s |
| 100003060 | road | 89.0 | (-511, -422) | off | -7 | 11035.97 | rising at 0.3 m/s |
| 100003062 | land | 0.6 | (-335, -331) | off | -7 | 27021.08 | rising at -1.1 m/s |
| 100003062 | land | 6.3 | (-336, -331) | off | -5 | 24620.86 | rising at -0.5 m/s |
| 100003062 | land | 11.0 | (-336, -331) | off | -4 | 16344.55 | rising at -0.2 m/s |
| 100003062 | land | 14.1 | (-336, -331) | off | -4 | 16552.28 | rising at 0.3 m/s |

## nan (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## reset (4663)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 100003003 | road | 177.4 | (-298, 407) | off | 0 | 2.00 | righted |
| 100003014 | land | 39.4 | (506, -508) | off | -0 | 1.00 | sea |
| 100003024 | road | 8.2 | (-264, 448) | off | -0 | 2.00 | righted |
| 100003025 | sight | 16.9 | (119, 338) | off | 0 | 2.00 | righted |
| 100003032 | sight | 2.0 | (319, 506) | off | 0 | 2.00 | righted |
| 100003032 | sight | 4.0 | (320, 508) | off | 0 | 2.00 | righted |
| 100003032 | sight | 9.2 | (326, 525) | off | -0 | 2.00 | righted |
| 100003035 | land | 14.1 | (-75, 307) | off | 0 | 2.00 | righted |
| 100003036 | land | 11.7 | (-164, -468) | off | 0 | 2.00 | righted |
| 100003041 | road | 120.3 | (-330, 432) | off | 0 | 2.00 | righted |
| 100003041 | road | 127.8 | (-329, 451) | off | -1 | 2.00 | righted |
| 100003041 | road | 130.6 | (-330, 451) | off | -1 | 2.00 | righted |

## stuck (3697)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 100003000 | road | 151.0 | (-176, 431) | on | 0 | 0.11 | tilt 3°, running, gear 2 |
| 100003003 | road | 191.0 | (-298, 406) | off | 0 | 0.51 | tilt 32°, running, gear 4 |
| 100003006 | land | 151.0 | (-357, -528) | off | -0 | 0.23 | tilt 16°, running, gear 5 |
| 100003007 | land | 144.0 | (-21, -195) | off | 0 | 0.21 | tilt 19°, running, gear 5 |
| 100003011 | sea | 150.0 | (-116, -3) | off | 0 | 0.16 | tilt 7°, running, gear 2 |
| 100003015 | land | 143.0 | (-169, -146) | off | -0 | 0.15 | tilt 11°, running, gear 2 |
| 100003024 | road | 151.0 | (-263, 429) | off | -0 | 0.29 | tilt 17°, running, gear 4 |
| 100003026 | land | 137.0 | (68, -51) | on | -0 | 0.36 | tilt 24°, running, gear 5 |
| 100003029 | land | 151.0 | (335, -167) | off | -0 | 0.24 | tilt 11°, running, gear 5 |
| 100003030 | land | 137.0 | (-279, 186) | off | -0 | 0.04 | tilt 5°, running, gear 1 |
| 100003031 | land | 136.0 | (-11, 65) | off | 0 | 0.19 | tilt 11°, running, gear 2 |
| 100003038 | land | 151.0 | (367, -226) | off | 0 | 0.17 | tilt 11°, running, gear 1 |
