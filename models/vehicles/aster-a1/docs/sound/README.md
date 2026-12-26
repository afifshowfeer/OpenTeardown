# The Aster A1's sound: listening test

A sound chosen by ear first, as for the Titan. **The user picked D, warm hatch, every slider at 100 %, on 2026-12-26.** It is in the
game: `src/sim/engineVoice.ts` (the voice), `src/scene/engineWorklet.ts`, `src/scene/carSound.ts` (the places and the recordings).
`voice.ts` stays as it was heard, for the game's voice to be held against. No change to the sound without samples to hear first.

| File | What it is |
|---|---|
| `record.ts` | Drives the simulation through eight moments (start and rev, pulling away, full load, gear changes, off the accelerator, cruising, a hard bend, gravel) and writes them down, 60 frames a second: `data/tracks.json` |
| `voice.ts` | Three candidate voices for the inline three, worked out from the crank, in six parts: exhaust, weight, intake, mechanical, tyres, the rest |
| `check.ts` | Holds the game's voice against the pick: each part's level and spectrum, and what it costs. Half a minute |
| `live.ts` | Records everything the game plays, in Chrome, and holds that against the pick, outside and in the cabin. A minute |
| `page.mjs`, `page/` | Builds the listening page: today's sound (recorded from the game's own code) against the candidates, at matched loudness |

```
node --experimental-strip-types docs/sound/record.ts
node docs/sound/page.mjs <out folder>
node --experimental-strip-types docs/sound/check.ts
node --experimental-strip-types docs/sound/live.ts [out folder]
```

`real-start.wav` and `real-away.wav` in the out folder add a real three to compare with: "Small gasoline engine" from 2.0 to 12.5 s
and "Car on a Road" from 3.0 to 13.5 s (below), each 1.5 times louder.

The page's sound A, "today's", is recorded from the game's own code: built now, it is the new sound. The old one needs the code as it
was at 8ac12bd.

## What was wrong with the sound before

Measured, not heard: at 3,000 rpm and full load nearly all of its energy is in one band round the firing note, 75 Hz. That is a hum, and
phone and laptop speakers hardly play it. A real one-litre three beside a microphone has most of its energy from 160 to 2,500 Hz.

## Recordings

`data/samples.json` holds six short cuts, one channel, 48 kHz, 16 bit. All are CC0: no credit is required, but we give it.

| Name | From | Seconds used |
|---|---|---|
| `starter` | ["Small gasoline engine"](https://bigsoundbank.com/small-gasoline-engine-s0966.html), a one-litre Peugeot 107, by Joseph Sardin, BigSoundBank | 2.53 to 3.15 |
| `squealA` | ["Screeching Tires #3"](https://bigsoundbank.com/screeching-tires-3-s2370.html), BigSoundBank | 0.30 to 1.40, looped, loudness evened out |
| `squealB` | ["Screeching Tires #1"](https://bigsoundbank.com/screeching-tires-1-s2368.html), BigSoundBank | 0.15 to 1.35, the same |
| `gearIn`, `gearIn2`, `gearOut` | `gear07`, `gear10`, `gear09` of ["Some sounds"](https://opengameart.org/node/166538) by Ziph, OpenGameArt | 0.22 to 0.62, 0.22 to 0.62, 0.17 to 0.47 |

To compare only, not in the voices: "Small gasoline engine" again, and ["Car on a Road"](https://bigsoundbank.com/car-on-a-road-s1286.html),
the same model of car driving, by Joseph Sardin, BigSoundBank, CC0.
