# Where the truck does not fit on the island (phase 7, written by `npm run bench -w @openteardown/titan -- truck`)

| Where | At (x, y) | What |
|---|---|---|
| challenge potholes | -377, -61 | the rule counts the car's bump-stop hits; the truck's axles meet their stops differently (leaf springs, axle travel): it needs its own count |
| challenge rock_garden | -486, -16 | the drawn line is the car's and the truck does not fit it as drawn (phase 6); it crosses on phase 6's easy line, fitted to it (about 110 s, under the 150 s limit, no grounding) |
| challenge hill_climb | -3, -10 | the rule is the car's coolant at 105 °C; the truck has no coolant model and needs its own rule (no stall alone, or the clutch's heat) |
| challenge ridge_descent | -351, 419 | the rule is the car's front discs at 150 °C; the truck has drums (brakes.ts heats them): it needs a drum limit |
| challenge straight | -400, -475 | the rule reads the car's gears; the truck has 18 and a 90 km/h limiter: it needs its own table |
| challenge forest | -110, 416 | the target (120 s over 1,176 m, 35 km/h) is the car's; the truck took 124 s for 1,096 m asked 30 km/h on the trail's 4.5 m and 28 m bends |

## The drives

| Drive | Done | s | mean km/h | most km/h | off line m | tilt ° | wheels from centre m | corners from centre m | least wheel share | most wheels off | stalls | rescues | sea, righted |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| long straight | yes | 56 | 64.0 | 89.2 | 0.01 | 0.6 | 1.23 | 1.29 | 0.57 | 0 | 0 | 0 | 0 |
| hill climb | yes | 117 | 30.8 | 48.5 | 0.34 | 14.1 | 1.71 | 1.94 | 0.24 | 0 | 0 | 0 | 0 |
| hill climb, laden | yes | 215 | 16.8 | 36.7 | 0.23 | 15.9 | 1.64 | 1.94 | 0.31 | 0 | 0 | 0 | 0 |
| rock crawl, easy line | yes | 110 | 3.9 | 4.8 | 0.86 | 15.5 | 2.10 | 2.54 | 0.00 | 2 | 0 | 0 | 0 |
| forest trail mud | yes | 135 | 29.4 | 33.0 | 0.34 | 7.5 | 1.61 | 1.79 | 0.00 | 4 | 0 | 0 | 0 |
| switchbacks | yes | 93 | 22.9 | 30.2 | 0.58 | 9.9 | 2.41 | 3.08 | 0.03 | 0 | 0 | 0 | 0 |
| switchbacks, back | yes | 127 | 16.6 | 24.9 | 0.59 | 10.7 | 2.48 | 3.18 | 0.09 | 0 | 0 | 0 | 0 |
| slalom | yes | 54 | 22.7 | 27.9 | 0.08 | 2.1 | 1.43 | 1.60 | 0.00 | 2 | 0 | 0 | 0 |
| town lap | yes | 100 | 16.8 | 20.9 | 0.76 | 6.2 | 2.85 | 3.60 | 0.00 | 4 | 0 | 0 | 0 |
