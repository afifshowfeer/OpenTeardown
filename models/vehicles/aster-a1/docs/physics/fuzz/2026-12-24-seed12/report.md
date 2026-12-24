# Fuzz 2026-12-24T11:28

```
{
  "date": "2026-12-24T11:28:59.933Z",
  "seed": 12,
  "workers": 14,
  "kmAsked": 500,
  "km": 504.2,
  "offRoadKm": 273.9,
  "simHours": 74.61,
  "cpuMinutes": 2515.2,
  "wallMinutes": 15.2,
  "episodes": 4165,
  "byMode": {
    "land": 2725,
    "road": 818,
    "sight": 449,
    "sea": 173
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 327,
    "resetSeaNotAimed": 325,
    "resetRighted": 44,
    "resetNet": 1,
    "stuck": 1091,
    "blocked": 2490
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 1004
  }
}
```

## fall (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## launch (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## nan (0)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|


## reset (372)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1200036022 | land | 33.9 | (539, -165) | off | 0 | 1.00 | sea |
| 1200036025 | land | 35.3 | (193, -523) | off | 0 | 1.00 | sea |
| 1200036043 | land | 7.3 | (465, 481) | off | 0 | 1.00 | sea |
| 1200036052 | land | 33.6 | (565, 84) | off | 0 | 1.00 | sea |
| 1200036060 | sight | 0.0 | (-563, -590) | off | 0 | 1.00 | sea |
| 1200036065 | land | 5.4 | (575, -451) | off | 0 | 1.00 | sea |
| 1200036071 | sight | 0.0 | (-17, -581) | off | -0 | 1.00 | sea |
| 1200036088 | sight | 1.0 | (-149, 149) | off | 0 | 2.00 | righted |
| 1200036096 | sight | 13.5 | (-264, 363) | off | -0 | 2.00 | righted |
| 1200036106 | road | 80.7 | (-534, 484) | off | -0 | 2.00 | righted |
| 1200036113 | land | 3.9 | (567, -57) | off | 0 | 1.00 | sea |
| 1200036125 | sight | 0.0 | (198, -578) | off | -0 | 1.00 | sea |

## stuck (1091)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1200036006 | land | 151.0 | (-179, -207) | off | -0 | 0.17 | tilt 11°, running, gear 5 |
| 1200036011 | sea | 151.0 | (396, -54) | off | -0 | 0.14 | tilt 8°, running, gear 2 |
| 1200036019 | road | 141.0 | (-441, -32) | on | 0 | 0.09 | tilt 7°, running, gear 5 |
| 1200036020 | road | 151.0 | (-378, 294) | off | -0 | 0.51 | tilt 14°, running, gear 3 |
| 1200036033 | land | 137.0 | (429, 76) | off | 0 | 0.27 | tilt 20°, running, gear 1 |
| 1200036035 | land | 136.0 | (-132, -525) | off | 0 | 0.22 | tilt 13°, running, gear 2 |
| 1200036039 | land | 151.0 | (484, 2) | off | 0 | 0.37 | tilt 28°, running, gear 5 |
| 1200036042 | road | 151.0 | (-328, 393) | on | -0 | 0.09 | tilt 3°, running, gear 2 |
| 1200036050 | sea | 150.0 | (-402, 429) | off | -0 | 0.58 | tilt 27°, running, gear 5 |
| 1200036058 | sea | 136.0 | (-174, -74) | off | -0 | 0.19 | tilt 25°, running, gear 1 |
| 1200036061 | land | 151.0 | (-156, -148) | off | -0 | 0.30 | tilt 14°, off, gear 2 |
| 1200036064 | land | 140.0 | (94, 255) | off | -0 | 0.36 | tilt 18°, running, gear 3 |
