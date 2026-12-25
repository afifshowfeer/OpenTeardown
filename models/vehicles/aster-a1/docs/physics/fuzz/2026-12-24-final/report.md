# Fuzz 2026-12-24T12:39

```
{
  "date": "2026-12-24T12:39:48.568Z",
  "seed": 15,
  "workers": 14,
  "kmAsked": 500,
  "km": 501.9,
  "offRoadKm": 273.7,
  "simHours": 77.44,
  "cpuMinutes": 2572.9,
  "wallMinutes": 16.8,
  "episodes": 4385,
  "byMode": {
    "land": 2924,
    "road": 811,
    "sight": 491,
    "sea": 159
  },
  "counts": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "resetSea": 365,
    "resetSeaNotAimed": 360,
    "resetRighted": 59,
    "resetNet": 0,
    "stuck": 1165,
    "blocked": 2604
  },
  "offRoad": {
    "fall": 0,
    "launch": 0,
    "nan": 0,
    "stuck": 1071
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


## reset (424)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1500045006 | sight | 0.0 | (-272, 575) | off | -0 | 1.00 | sea |
| 1500045009 | land | 12.5 | (-205, 356) | off | 0 | 2.00 | righted |
| 1500045032 | sight | 11.4 | (-89, -419) | off | -0 | 1.00 | sea |
| 1500045049 | land | 44.1 | (569, -464) | off | 0 | 1.00 | sea |
| 1500045055 | road | 57.3 | (-35, -455) | off | 0 | 1.00 | sea |
| 1500045059 | road | 25.4 | (-121, -495) | off | 0 | 2.00 | righted |
| 1500045059 | road | 76.6 | (548, -479) | off | 0 | 1.00 | sea |
| 1500045066 | land | 7.8 | (-141, -418) | off | 0 | 1.00 | sea |
| 1500045090 | land | 6.9 | (-536, -375) | off | -0 | 1.00 | sea |
| 1500045096 | sight | 10.9 | (-133, -421) | off | 0 | 1.00 | sea |
| 1500045099 | road | 26.0 | (-487, -516) | off | -0 | 2.00 | righted |
| 1500045099 | road | 79.2 | (-524, -433) | off | 0 | 1.00 | sea |

## stuck (1165)

| seed | mode | s | where | road | km/h | value | what |
|---|---|---|---|---|---|---|---|
| 1500045000 | land | 136.0 | (216, -175) | off | -0 | 0.20 | tilt 11°, running, gear 1 |
| 1500045003 | road | 151.0 | (-453, 429) | off | -0 | 2.05 | tilt 66°, running, gear 1 |
| 1500045009 | land | 137.0 | (-205, 356) | off | 0 | 0.14 | tilt 3°, running, gear 5 |
| 1500045010 | land | 140.0 | (-401, -516) | off | -0 | 0.17 | tilt 13°, running, gear 5 |
| 1500045013 | land | 151.0 | (21, -215) | off | -0 | 0.29 | tilt 24°, running, gear 2 |
| 1500045017 | land | 137.0 | (42, 282) | off | -0 | 0.58 | tilt 35°, running, gear 5 |
| 1500045020 | land | 136.0 | (-472, 203) | off | 0 | 0.09 | tilt 25°, running, gear 5 |
| 1500045021 | land | 152.0 | (-199, -520) | off | -0 | 0.16 | tilt 13°, running, gear 1 |
| 1500045022 | road | 151.0 | (-473, 135) | on | 0 | 0.14 | tilt 8°, running, gear 1 |
| 1500045029 | land | 147.0 | (-527, -280) | off | 1 | 0.03 | tilt 2°, running, gear 1 |
| 1500045030 | land | 151.0 | (-340, -137) | off | 0 | 0.33 | tilt 20°, running, gear 3 |
| 1500045031 | land | 145.0 | (183, -374) | off | -0 | 0.24 | tilt 18°, running, gear 5 |
