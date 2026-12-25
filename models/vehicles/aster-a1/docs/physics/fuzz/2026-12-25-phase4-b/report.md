# Fuzz 2026-12-25T03:33

```
{
  "date": "2026-12-25T03:33:10.115Z",
  "seed": 21,
  "workers": 14,
  "kmAsked": 250,
  "km": 251.9,
  "offRoadKm": 138.1,
  "simHours": 38.89,
  "cpuMinutes": 1255.7,
  "wallMinutes": 8.2,
  "episodes": 2301,
  "byMode": {
    "land": 1470,
    "road": 484,
    "sight": 246,
    "sea": 101
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 160,
    "resetSeaNotAimed": 155,
    "resetRighted": 16,
    "resetNet": 0,
    "stuck": 562,
    "blocked": 1448
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 510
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


## reset (176)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 2100063001 | sight | 1.2 | (12, 198) | off | -0 | 2.00 | righted |
| 2100063010 | land | 5.4 | (-268, -545) | off | 0 | 1.00 | sea |
| 2100063014 | land | 3.1 | (454, 484) | off | 0 | 1.00 | sea |
| 2100063017 | land | 10.2 | (-530, -493) | off | 0 | 1.00 | sea |
| 2100063036 | land | 22.9 | (560, 81) | off | 0 | 1.00 | sea |
| 2100063037 | road | 26.1 | (-499, -514) | off | 0 | 1.00 | sea |
| 2100063042 | land | 12.2 | (527, -346) | off | 0 | 1.00 | sea |
| 2100063043 | road | 22.5 | (-527, -260) | off | 0 | 1.00 | sea |
| 2100063050 | road | 27.7 | (-421, 280) | off | 1 | 2.00 | righted |
| 2100063076 | land | 6.4 | (532, -210) | off | 0 | 1.00 | sea |
| 2100063092 | land | 11.7 | (-75, -429) | off | 0 | 1.00 | sea |
| 2100063116 | sight | 6.2 | (-419, 345) | off | -1 | 2.00 | righted |

## stuck (562)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 2100063000 | land | 138.0 | (309, 534) | off | -0 | 0.22 | tilt 13°, running, gear 5 |
| 2100063007 | land | 137.0 | (-527, -364) | off | -0 | 0.04 | tilt 2°, running, gear 1 |
| 2100063018 | land | 140.0 | (-170, -203) | off | -0 | 0.17 | tilt 11°, running, gear 5 |
| 2100063023 | road | 151.0 | (80, 114) | on | 1 | 0.31 | tilt 23°, running, gear 1 |
| 2100063027 | land | 146.0 | (91, 330) | off | -0 | 0.41 | tilt 26°, running, gear 5 |
| 2100063030 | sea | 137.0 | (163, -515) | off | 0 | 0.23 | tilt 17°, running, gear 1 |
| 2100063032 | land | 149.0 | (-19, -194) | off | 0 | 0.14 | tilt 11°, running, gear 5 |
| 2100063033 | land | 138.0 | (-188, 266) | off | -0 | 0.20 | tilt 11°, running, gear 5 |
| 2100063035 | sea | 151.0 | (85, -256) | off | -0 | 0.27 | tilt 14°, running, gear 5 |
| 2100063040 | road | 151.0 | (-133, 413) | off | -0 | 1.27 | tilt 52°, running, gear 3 |
| 2100063041 | land | 148.0 | (-63, 94) | off | -0 | 0.22 | tilt 16°, running, gear 2 |
| 2100063044 | land | 142.0 | (499, 92) | off | 0 | 0.36 | tilt 23°, running, gear 5 |
