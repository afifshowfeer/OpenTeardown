# Fuzz 2026-12-24T06:55

```
{
  "date": "2026-12-24T06:55:16.819Z",
  "seed": 11,
  "workers": 14,
  "kmAsked": 2000,
  "km": 2004.4,
  "offRoadKm": 1099.3,
  "simHours": 282.6,
  "cpuMinutes": 7031.8,
  "wallMinutes": 39.5,
  "episodes": 16177,
  "byMode": {
    "land": 10587,
    "road": 3208,
    "sight": 1708,
    "sea": 674
  },
  "counts": {
    "fall": 0,
    "launch": 7,
    "nan": 0,
    "resetSea": 1292,
    "resetSeaNotAimed": 1265,
    "resetRighted": 650,
    "resetNet": 96,
    "stuck": 4110,
    "blocked": 9641
  },
  "offRoad": {
    "fall": 0,
    "launch": 7,
    "nan": 0,
    "stuck": 3760
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## launch (7)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1100033170 | land | 7.5 | (-416, 528) | off | 62 | 7504.67 | rising at -35.0 m/s |
| 1100033776 | land | 47.7 | (-583, 336) | off | -17 | 10853.82 | rising at -27.9 m/s |
| 1100033937 | sight | 16.1 | (-417, 528) | off | -143 | 6921.31 | rising at -36.9 m/s |
| 1100333228 | road | 16.2 | (-378, 287) | off | -7 | 6228.45 | rising at -13.9 m/s |
| 1100533376 | land | 122.7 | (-308, 268) | off | -9 | 43060.92 | rising at -0.0 m/s |
| 1101133930 | road | 22.5 | (-579, 380) | off | -30 | 11859.99 | rising at -24.6 m/s |
| 1101234039 | road | 16.9 | (-375, 296) | off | -45 | 6205.27 | rising at -21.4 m/s |

## nan (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## reset (2038)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1100033003 | road | 24.2 | (-350, 305) | off | 0 | 2.00 | righted |
| 1100033005 | land | 32.8 | (554, 42) | off | 0 | 1.00 | sea |
| 1100033026 | road | 78.2 | (526, -523) | off | 0 | 1.00 | sea |
| 1100033027 | land | 11.2 | (238, 241) | off | -0 | 2.00 | righted |
| 1100033033 | land | 13.1 | (-15, -527) | off | 0 | 1.00 | sea |
| 1100033034 | sight | 5.1 | (-151, 284) | off | -0 | 2.00 | righted |
| 1100033038 | road | 32.2 | (-363, 36) | off | 0 | 2.00 | righted |
| 1100033044 | land | 12.0 | (-537, 454) | off | 0 | 2.00 | righted |
| 1100033052 | land | 36.4 | (503, -514) | off | 0 | 1.00 | sea |
| 1100033054 | land | 68.7 | (13, -547) | off | 0 | 1.00 | sea |
| 1100033059 | road | 38.4 | (-159, 237) | on | 0 | 2.00 | righted |
| 1100033063 | road | 47.7 | (-538, -466) | off | 0 | 1.00 | sea |

## stuck (4110)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1100033006 | land | 136.0 | (-531, -473) | off | -0 | 0.07 | tilt 4°, running, gear 1 |
| 1100033009 | land | 151.0 | (229, 251) | off | -0 | 0.43 | tilt 32°, off, gear 1 |
| 1100033014 | land | 137.0 | (-152, -152) | off | -0 | 0.29 | tilt 20°, running, gear 5 |
| 1100033024 | land | 138.0 | (398, -94) | off | 0 | 0.23 | tilt 14°, running, gear 1 |
| 1100033027 | land | 137.0 | (237, 242) | off | -0 | 0.16 | tilt 21°, running, gear 5 |
| 1100033030 | land | 151.0 | (294, -227) | off | -0 | 0.21 | tilt 20°, running, gear 5 |
| 1100033037 | land | 151.0 | (106, -512) | off | -0 | 0.19 | tilt 19°, running, gear 5 |
| 1100033043 | land | 136.0 | (-356, 493) | off | -0 | 0.06 | tilt 2°, running, gear 5 |
| 1100033047 | land | 147.0 | (219, 123) | off | 0 | 0.05 | tilt 4°, running, gear 5 |
| 1100033049 | land | 137.0 | (-331, 161) | off | 0 | 0.42 | tilt 21°, running, gear 5 |
| 1100033058 | sea | 141.0 | (-167, 29) | off | -0 | 0.28 | tilt 19°, running, gear 2 |
| 1100033059 | road | 151.0 | (-159, 236) | on | -0 | 0.15 | tilt 10°, running, gear 4 |
