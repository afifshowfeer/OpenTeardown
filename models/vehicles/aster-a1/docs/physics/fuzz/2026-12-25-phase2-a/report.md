# Fuzz 2026-12-24T19:18

```
{
  "date": "2026-12-24T19:18:56.511Z",
  "seed": 16,
  "workers": 14,
  "kmAsked": 250,
  "km": 252.8,
  "offRoadKm": 137.1,
  "simHours": 38.7,
  "cpuMinutes": 1184.7,
  "wallMinutes": 8.1,
  "episodes": 2269,
  "byMode": {
    "land": 1488,
    "road": 443,
    "sight": 261,
    "sea": 77
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 162,
    "resetSeaNotAimed": 159,
    "resetRighted": 16,
    "resetNet": 0,
    "stuck": 561,
    "blocked": 1405
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 507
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


## reset (178)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1600048002 | land | 18.3 | (553, 6) | off | 0 | 1.00 | sea |
| 1600048020 | road | 36.7 | (-474, -538) | off | 0 | 1.00 | sea |
| 1600048042 | land | 5.5 | (-539, -362) | off | 0 | 1.00 | sea |
| 1600048082 | sight | 0.0 | (-611, 434) | off | -0 | 1.00 | sea |
| 1600048093 | land | 6.5 | (343, 308) | off | 0 | 2.00 | righted |
| 1600048131 | sight | 0.0 | (-564, -518) | off | -0 | 1.00 | sea |
| 1600048134 | land | 20.3 | (167, -533) | off | 0 | 1.00 | sea |
| 1600048135 | land | 13.8 | (-545, -201) | off | 0 | 1.00 | sea |
| 1600048163 | sight | 0.0 | (-681, -166) | off | -0 | 1.00 | sea |
| 1600148003 | land | 140.9 | (539, 40) | off | 0 | 1.00 | sea |
| 1600148005 | sight | 0.0 | (-619, -162) | off | -0 | 1.00 | sea |
| 1600148010 | land | 5.6 | (36, -540) | off | 0 | 1.00 | sea |

## stuck (561)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1600048001 | land | 138.0 | (-264, 145) | off | -0 | 0.44 | tilt 9°, running, gear 2 |
| 1600048003 | land | 136.0 | (-416, 341) | off | -0 | 0.18 | tilt 11°, running, gear 5 |
| 1600048005 | sea | 137.0 | (85, -255) | off | -0 | 0.15 | tilt 8°, running, gear 4 |
| 1600048007 | land | 151.0 | (86, -256) | off | 0 | 0.12 | tilt 7°, running, gear 2 |
| 1600048011 | road | 151.0 | (-497, 241) | off | 0 | 0.47 | tilt 20°, running, gear 2 |
| 1600048012 | land | 144.0 | (17, -218) | off | -0 | 0.11 | tilt 7°, running, gear 5 |
| 1600048014 | land | 151.0 | (-174, 128) | off | -0 | 0.06 | tilt 5°, off, gear 2 |
| 1600048015 | road | 151.0 | (-427, -99) | off | -0 | 0.21 | tilt 11°, off, gear 2 |
| 1600048016 | land | 151.0 | (79, -127) | off | -0 | 0.24 | tilt 15°, running, gear 5 |
| 1600048022 | land | 137.0 | (186, 254) | off | -0 | 0.10 | tilt 10°, running, gear 5 |
| 1600048024 | land | 136.0 | (-480, -521) | off | -0 | 0.17 | tilt 8°, running, gear 2 |
| 1600048028 | land | 137.0 | (-99, 92) | off | 0 | 0.20 | tilt 13°, running, gear 2 |
