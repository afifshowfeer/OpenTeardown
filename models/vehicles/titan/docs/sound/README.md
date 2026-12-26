# The Titan's sound: listening test

TRUCK_REVAMP.md 4.8, phase 9: it existed so that a sound could be chosen by ear first. **The user picked D, open and raw, with rumble 145 % and
turbo 120 % (2026-12-26).** The game plays it since phase 10: `src/sim/truckVoice.ts` (the engine), `src/sim/truckSound.ts` (levels and places),
`src/scene/truckSound.ts` (Web Audio). What is here is kept as the measure of it, and for the next change of sound.

| File | What it is |
|---|---|
| `record.ts` | Drives the simulation through six moments (idle, blip, pulling away, full load, an upshift, the engine brake) and writes them down, 60 frames a second: `data/tracks.json` |
| `voice.ts` | Three candidate voices for the V6, worked out from the crank, in six parts: exhaust, rumble, knock, turbo, air, the rest |
| `measure.ts` | Writes the candidates as WAV files, to measure |
| `page.mjs`, `page/` | Builds the listening page: the game's sound (recorded from its own code; since phase 10 that is D) against the candidates, at matched loudness |
| `check.ts` | Holds the game's engine voice against D as it was picked, part by part, with what it costs |
| `live.mjs`, `livecheck.ts` | Record the game's whole sound in Chrome, and hold that against the pick: loudness, peaks, left against right, spectrum |

```
node --experimental-strip-types docs/sound/record.ts docs/sound/data/tracks.json
node docs/sound/page.mjs <out folder>
node --experimental-strip-types docs/sound/check.ts
node docs/sound/live.mjs <out folder>
node --experimental-strip-types docs/sound/livecheck.ts <out folder>
```

`real-idle.wav` and `real-away.wav` in the out folder (Joseph Sardin's "Truck engine" 1 and 2, CC0) add a real truck to compare with.

## Recordings

`data/samples.json` holds four short cuts, one channel, 48 kHz, 16 bit:

| Name | From | Licence |
|---|---|---|
| `release` | ["Bus, Air Brake, A"](https://freesound.org/people/InspectorJ/sounds/361546/) by InspectorJ, Freesound; cut, low end removed | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): **credit it wherever it plays** |
| `purge`, `puff` | ["Air (or steam) pressure release"](https://freesound.org/people/brunoboselli/sounds/457294/) by brunoboselli, Freesound | CC0 |
| `clunk` | ["Pneumatic brake released"](https://bigsoundbank.com/pneumatic-brake-released-s1490.html) by Joseph Sardin, BigSoundBank | CC0 |
