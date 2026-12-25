# Fuzz 2026-12-24T19:29

```
{
  "date": "2026-12-24T19:29:50.962Z",
  "seed": 17,
  "workers": 14,
  "kmAsked": 250,
  "km": 252.2,
  "offRoadKm": 135.7,
  "simHours": 35.38,
  "cpuMinutes": 1102,
  "wallMinutes": 10.6,
  "episodes": 2103,
  "byMode": {
    "land": 1341,
    "road": 478,
    "sight": 182,
    "sea": 102
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 143,
    "resetSeaNotAimed": 141,
    "resetRighted": 24,
    "resetNet": 0,
    "stuck": 501,
    "blocked": 1341
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 465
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


## reset (167)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1700051004 | land | 27.5 | (-551, -152) | off | 0 | 1.00 | sea |
| 1700051038 | land | 45.9 | (570, -36) | off | 0 | 1.00 | sea |
| 1700051105 | land | 21.5 | (-100, -457) | off | 0 | 1.00 | sea |
| 1700051111 | land | 117.0 | (-70, 253) | off | 0 | 2.00 | righted |
| 1700051114 | land | 4.7 | (11, -542) | off | 0 | 1.00 | sea |
| 1700051119 | land | 8.9 | (557, -373) | off | 0 | 1.00 | sea |
| 1700051138 | sight | 0.0 | (-648, -48) | off | 0 | 1.00 | sea |
| 1700051144 | land | 35.9 | (510, -518) | off | 0 | 1.00 | sea |
| 1700051156 | land | 17.8 | (-341, -535) | off | 0 | 1.00 | sea |
| 1700151007 | land | 23.8 | (-531, -449) | off | 0 | 1.00 | sea |
| 1700151011 | road | 60.2 | (541, -479) | off | 0 | 1.00 | sea |
| 1700151017 | sight | 0.0 | (-516, 532) | off | -0 | 1.00 | sea |

## stuck (501)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1700051014 | land | 137.0 | (-17, -257) | off | -0 | 0.07 | tilt 7°, running, gear 5 |
| 1700051015 | land | 137.0 | (-129, -375) | off | 0 | 0.17 | tilt 10°, running, gear 2 |
| 1700051016 | land | 137.0 | (121, 58) | off | -0 | 0.31 | tilt 17°, running, gear 1 |
| 1700051025 | land | 151.0 | (200, 237) | off | -0 | 0.31 | tilt 17°, running, gear 2 |
| 1700051029 | land | 137.0 | (401, 210) | off | -0 | 0.14 | tilt 8°, running, gear 2 |
| 1700051030 | land | 151.0 | (-258, 349) | off | -0 | 0.22 | tilt 6°, running, gear 2 |
| 1700051032 | land | 151.0 | (-237, -96) | off | 0 | 0.30 | tilt 16°, running, gear 1 |
| 1700051037 | land | 151.0 | (176, -516) | off | -0 | 0.20 | tilt 15°, running, gear 5 |
| 1700051044 | land | 136.0 | (-463, -89) | off | 0 | 0.21 | tilt 18°, running, gear 3 |
| 1700051046 | land | 136.0 | (-123, 174) | off | 0 | 0.14 | tilt 6°, running, gear 2 |
| 1700051048 | land | 137.0 | (-402, -3) | off | 0 | 0.20 | tilt 17°, running, gear 5 |
| 1700051054 | land | 137.0 | (-74, -90) | off | -0 | 0.18 | tilt 10°, running, gear 2 |
