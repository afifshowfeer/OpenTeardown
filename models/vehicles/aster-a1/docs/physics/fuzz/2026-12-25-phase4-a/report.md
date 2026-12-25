# Fuzz 2026-12-25T03:19

```
{
  "date": "2026-12-25T03:19:53.853Z",
  "seed": 20,
  "workers": 14,
  "kmAsked": 250,
  "km": 251.9,
  "offRoadKm": 137.6,
  "simHours": 34.52,
  "cpuMinutes": 1124.6,
  "wallMinutes": 7.7,
  "episodes": 2177,
  "byMode": {
    "land": 1412,
    "road": 453,
    "sight": 227,
    "sea": 85
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 141,
    "resetSeaNotAimed": 136,
    "resetRighted": 21,
    "resetNet": 0,
    "stuck": 476,
    "blocked": 1444
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 427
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


## reset (162)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 2000060000 | land | 24.1 | (-52, -564) | off | 0 | 1.00 | sea |
| 2000060011 | road | 51.6 | (493, -482) | on | 0 | 1.00 | sea |
| 2000060076 | road | 13.5 | (-490, -470) | on | 0 | 1.00 | sea |
| 2000060090 | land | 11.6 | (331, -157) | off | 1 | 2.00 | righted |
| 2000060095 | land | 16.0 | (523, -285) | off | 0 | 1.00 | sea |
| 2000060122 | land | 18.6 | (49, -538) | off | 0 | 1.00 | sea |
| 2000060128 | land | 3.7 | (-538, -290) | off | 0 | 1.00 | sea |
| 2000060146 | sight | 0.3 | (-563, 266) | off | -0 | 1.00 | sea |
| 2000060156 | sight | 0.0 | (262, -610) | off | -0 | 1.00 | sea |
| 2000060158 | land | 92.8 | (545, -452) | off | 0 | 1.00 | sea |
| 2000160005 | land | 10.7 | (-536, -368) | off | 0 | 1.00 | sea |
| 2000160041 | sea | 10.5 | (-533, -211) | off | 0 | 1.00 | sea |

## stuck (476)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 2000060001 | land | 136.0 | (-52, -199) | off | -0 | 0.05 | tilt 2°, running, gear 2 |
| 2000060010 | land | 151.0 | (-178, 264) | off | 0 | 0.72 | tilt 39°, running, gear 5 |
| 2000060017 | road | 138.0 | (-438, -33) | on | -0 | 0.18 | tilt 5°, running, gear 1 |
| 2000060029 | road | 151.0 | (-236, 465) | off | -0 | 0.48 | tilt 33°, running, gear 5 |
| 2000060033 | land | 151.0 | (-7, -248) | off | -0 | 0.28 | tilt 20°, running, gear 2 |
| 2000060035 | land | 137.0 | (-374, 86) | off | 0 | 1.69 | tilt 70°, running, gear 5 |
| 2000060036 | land | 136.0 | (400, 114) | off | 0 | 0.21 | tilt 12°, running, gear 1 |
| 2000060038 | land | 137.0 | (-462, 378) | off | -0 | 0.40 | tilt 23°, running, gear 2 |
| 2000060040 | land | 136.0 | (554, 100) | off | 0 | 0.15 | tilt 9°, running, gear 1 |
| 2000060041 | land | 143.0 | (-204, -127) | off | -0 | 0.24 | tilt 15°, running, gear 5 |
| 2000060049 | land | 151.0 | (-99, 244) | off | 1 | 0.11 | tilt 6°, running, gear 2 |
| 2000060059 | road | 150.0 | (55, 10) | off | -0 | 0.21 | tilt 15°, running, gear 2 |
