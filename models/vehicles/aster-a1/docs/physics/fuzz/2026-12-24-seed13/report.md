# Fuzz 2026-12-24T11:52

```
{
  "date": "2026-12-24T11:52:14.644Z",
  "seed": 13,
  "workers": 14,
  "kmAsked": 500,
  "km": 502.8,
  "offRoadKm": 273.4,
  "simHours": 74.44,
  "cpuMinutes": 2539.3,
  "wallMinutes": 17.2,
  "episodes": 4145,
  "byMode": {
    "land": 2661,
    "road": 841,
    "sight": 482,
    "sea": 161
  },
  "counts": {
    "fall": 0,
    "launch": 2,
    "nan": 0,
    "resetSea": 338,
    "resetSeaNotAimed": 337,
    "resetRighted": 53,
    "resetNet": 0,
    "stuck": 1106,
    "blocked": 2434
  },
  "offRoad": {
    "fall": 0,
    "launch": 2,
    "nan": 0,
    "stuck": 986
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## launch (2)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1301139040 | road | 16.9 | (-529, 484) | off | -65 | 8014.41 | rising at -20.8 m/s |
| 1301139288 | sight | 0.4 | (-437, 306) | off | 72 | 6265.13 | rising at -19.3 m/s |

## nan (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## reset (391)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1300039002 | road | 29.9 | (55, 516) | off | 0 | 2.00 | righted |
| 1300039017 | land | 25.4 | (501, -336) | off | 0 | 1.00 | sea |
| 1300039026 | land | 27.8 | (517, -191) | off | 0 | 1.00 | sea |
| 1300039039 | road | 20.4 | (-505, -300) | off | 0 | 1.00 | sea |
| 1300039044 | sight | 0.0 | (74, -593) | off | -0 | 1.00 | sea |
| 1300039053 | sight | 7.5 | (360, 331) | off | 0 | 2.00 | righted |
| 1300039056 | sight | 18.9 | (136, 418) | off | -0 | 2.00 | righted |
| 1300039065 | road | 30.9 | (-13, -465) | off | 0 | 1.00 | sea |
| 1300039066 | sight | 0.0 | (50, -604) | off | -0 | 1.00 | sea |
| 1300039089 | land | 30.1 | (560, -111) | off | 0 | 1.00 | sea |
| 1300039090 | sight | 14.1 | (-328, 104) | off | 0 | 2.00 | righted |
| 1300039102 | road | 20.2 | (-534, -233) | off | 0 | 1.00 | sea |

## stuck (1106)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1300039003 | land | 141.0 | (48, 23) | off | -0 | 0.14 | tilt 9°, running, gear 4 |
| 1300039004 | road | 151.0 | (-167, -124) | off | -0 | 0.27 | tilt 19°, running, gear 5 |
| 1300039006 | land | 136.0 | (-128, 293) | off | -0 | 0.22 | tilt 13°, running, gear 1 |
| 1300039007 | land | 151.0 | (519, -281) | off | -0 | 0.12 | tilt 7°, running, gear 1 |
| 1300039008 | land | 136.0 | (417, -215) | off | 0 | 0.17 | tilt 10°, running, gear 2 |
| 1300039011 | land | 139.0 | (-471, 187) | off | -0 | 0.22 | tilt 11°, running, gear 5 |
| 1300039014 | land | 151.0 | (269, 128) | off | -0 | 0.23 | tilt 13°, running, gear 1 |
| 1300039015 | land | 139.0 | (260, 232) | off | -0 | 0.09 | tilt 9°, running, gear 3 |
| 1300039021 | land | 137.0 | (91, -526) | off | -0 | 0.21 | tilt 12°, running, gear 1 |
| 1300039030 | land | 151.0 | (-428, -92) | off | 0 | 0.30 | tilt 19°, running, gear 5 |
| 1300039035 | land | 136.0 | (-468, 457) | off | -4 | 0.22 | tilt 13°, off, gear 1 |
| 1300039046 | land | 151.0 | (-140, -122) | off | 0 | 0.38 | tilt 20°, running, gear 2 |
