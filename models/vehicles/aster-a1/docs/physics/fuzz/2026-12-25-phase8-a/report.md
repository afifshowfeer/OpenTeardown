# Fuzz 2026-12-25T05:26

```
{
  "date": "2026-12-25T05:26:36.455Z",
  "seed": 81,
  "workers": 14,
  "kmAsked": 250,
  "km": 252.3,
  "offRoadKm": 136.6,
  "simHours": 36.37,
  "cpuMinutes": 1185.8,
  "wallMinutes": 9,
  "episodes": 2246,
  "byMode": {
    "land": 1441,
    "road": 470,
    "sight": 258,
    "sea": 77
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 164,
    "resetSeaNotAimed": 161,
    "resetRighted": 18,
    "resetNet": 0,
    "stuck": 514,
    "blocked": 1437
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 472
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


## reset (182)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 3805275718 | land | 6.5 | (-145, -558) | off | 0 | 1.00 | sea |
| 3805275720 | road | 22.5 | (-549, -274) | off | 0 | 1.00 | sea |
| 3805275729 | land | 4.3 | (557, -90) | off | 0 | 1.00 | sea |
| 3805275758 | land | 6.8 | (463, -531) | off | 0 | 1.00 | sea |
| 3805275759 | road | 60.3 | (-521, 409) | on | -0 | 1.00 | sea |
| 3805275760 | land | 62.1 | (-166, -473) | off | -0 | 1.00 | sea |
| 3805275765 | land | 18.5 | (243, -554) | off | 0 | 1.00 | sea |
| 3805275767 | sight | 0.0 | (-580, -482) | off | -0 | 1.00 | sea |
| 3805275770 | land | 139.4 | (197, -538) | off | 0 | 1.00 | sea |
| 3805275784 | land | 4.9 | (268, -569) | off | 0 | 1.00 | sea |
| 3805275808 | land | 58.7 | (-144, -430) | off | -0 | 1.00 | sea |
| 3805275816 | sight | 17.4 | (-88, -468) | off | 0 | 1.00 | sea |

## stuck (514)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 3805275707 | land | 137.0 | (212, 429) | off | 0 | 0.34 | tilt 18°, running, gear 5 |
| 3805275709 | road | 144.0 | (-283, 464) | off | 0 | 0.54 | tilt 30°, running, gear 4 |
| 3805275719 | land | 137.0 | (-136, 18) | off | -0 | 0.09 | tilt 5°, running, gear 2 |
| 3805275721 | land | 137.0 | (-430, 18) | off | 0 | 0.17 | tilt 9°, running, gear 3 |
| 3805275725 | land | 137.0 | (550, -121) | off | 0 | 0.13 | tilt 7°, running, gear 1 |
| 3805275726 | land | 137.0 | (436, -53) | off | -0 | 0.24 | tilt 15°, running, gear 2 |
| 3805275735 | land | 151.0 | (159, 79) | off | 0 | 0.24 | tilt 13°, running, gear 1 |
| 3805275736 | land | 140.0 | (-67, -111) | off | -0 | 0.26 | tilt 14°, running, gear 1 |
| 3805275738 | road | 151.0 | (-401, 226) | on | -0 | 0.43 | tilt 22°, running, gear 3 |
| 3805275745 | land | 144.0 | (-51, -221) | off | -0 | 0.11 | tilt 6°, running, gear 3 |
| 3805275746 | land | 143.0 | (292, -549) | off | 0 | 0.20 | tilt 12°, running, gear 2 |
| 3805275752 | road | 145.0 | (7, 115) | off | -0 | 0.14 | tilt 5°, running, gear 3 |
