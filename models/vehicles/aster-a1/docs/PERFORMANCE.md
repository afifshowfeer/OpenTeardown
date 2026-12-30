# Performance revamp: smooth on a laptop's own graphics and on phones

Branch `feature/performance`, 2026-12-21. The user drives on a laptop and a phone and found both slow: not single dropped frames
but a drive that is heavy all the time. This page says why, what was changed, what it gained, and what is left.

## 1. What was wrong

| # | Cause | How it was found |
|---|---|---|
| 1 | **Every desktop figure so far was measured on the wrong chip.** The laptop has an RTX 4060 and a Radeon built into its processor. Browsers on Windows use the built-in one; `docs/revamp/chrome.mjs` forced the card | `measure.mjs --chip weak` against `--chip fast` |
| 2 | **Laptops got the Full level.** Auto told only touch screens and very small devices apart | `autoLevel` |
| 3 | **In a wood the trees were three quarters of the frame** on the built-in chip: 15 of 19 ms. Everything else together was 4.5 | `--parts --trees` |
| 4 | **The sharpness never reacted.** It dropped only past 24 ms a frame, so 45 a second was let be | `DynamicResolution` |
| 5 | **Once dropped, it never came back** on a 60 a second screen: it waited for frames under 15 ms, and such a screen gives none under 16.7 | the same |
| 6 | **Phones are held up by the processor**, and a good part of that was waste: a draw call for each far tile of road (45 in the town), and two walks a frame through some 580 hidden parts of the car | processor profile, phone emulation |

Inside cause 3, forest, Full, built-in chip, ms a frame saved by taking one thing away: soft leaf edges about 5, all antialiasing
about 5 (much the same 5), shadows 3 to 4, the leaves' lighting about 3. With a quarter of the pixels the frame still cost 12 of
20 ms, so small triangles are the largest part, not pixels.

## 2. How to measure

```
npx vite build --config apps/explorer/vite.config.ts
npx vite preview --config apps/explorer/vite.config.ts --port 5197 --strictPort
node models/vehicles/aster-a1/docs/performance/measure.mjs --chip weak --views forest --glide 14 --seconds 5 --capped
```

- `--chip weak` or `fast` picks the chip. `--glide 14` moves the car, `--capped` keeps 60 a second: together they are what a player gets.
- Without `--capped` a frame's time is what it costs. `gpu` is the chip's own time. Uncapped, `processor` includes waiting for the chip.
- `--parts` (`--trees`) says what each part of the scene costs. Taking away one layer of trees shows the next, so the parts do not add up.
- `--against 5198` measures an older build served there, in turn with this one. Compare only runs taken in turn.
- `CHROME=<path to msedge.exe>` measures Edge.
- **Measure on the weak chip, moving, in the forest.** Standing in the yard everything looks fine.

## 3. What was changed

**3.1 Nearest first** (`worldScatter.ts`, all levels). Each kind of tree is drawn in order of distance, the near versions before the
land and the pictures after it, so what is hidden is not worked out first. A counting sort, no allocation.

**3.2 Fewer trees nobody sees** (`worldScatter.ts`, all levels). A tree goes through the shadow pass only if its shadow can fall in the
picture (`shadowInView`), and the lists are made 9 degrees wider than the view on each side instead of 15.

**3.3 One draw for the far tiles** (`worldFar.ts`, Medium and Light). The thinned copies of roads, ground and buildings are one
`BatchedMesh` for each material; each tile is still shown and left out by itself. Town 137 to 90 draws, forest 85 to 72.

**3.4 The hidden car is not walked** (`carProxy.ts`, `leaveOut` and `putBack`). While only the copy is shown, the real parts are out of
the tree for the length of the render call.

**3.5 A Medium level** (`graphics.ts`) for built-in chips: full trees to 16 m instead of 32, plain leaf edges, a little over half the
grass, shadows 1536 texels over 48 m, far roads thinned. Textures, ground, sea and lights are as on Full.

**3.6 Auto knows the chip** (`chipOf`), by the name the browser gives: a card Full, a built-in chip Medium, phones Light. If frames stay
a fifth late for six seconds with no sharpness left to give, Auto goes a level down and keeps to it on that chip for a week, or until
a level is chosen in Settings (`Lowering`, `Learned`).

**3.7 Sharpness that holds 60** (`DynamicResolution`). It steps down as soon as frames are 12 % late, to 0.75 (was 1). It comes back by
trying: a step up after four seconds on time, taken back if frames are late again, each failed try doubling the wait. Screens that
give 30 or 50 a second are recognised while the island loads (`ScreenRate`) and nothing is given up for them.

**3.8 Settings** name the chip that draws the picture and say how to give the browser the graphics card. A web page can ask for the
card (it does) but Windows decides: Settings, System, Display, Graphics, add the browser, High performance, restart the browser.

## 4. What it gained

Edge, 1920 x 912, the built-in Radeon, Auto, car moving at 50 km/h, 60 a second at most, in turn with `main`:

| | before | after |
|---|---|---|
| Forest | 49 to 50 a second, 95 % within 23 ms | **60 a second, 95 % within 17 ms** |
| Forest trail at 700 m | 51 to 52 a second, 95 % within 22 ms | **60 a second, 95 % within 17 ms** |
| The chip's own time, both | 18 to 20 ms | **11 ms** |

- **Full, same picture:** forest 22.1 to 18.6 ms a frame uncapped on the built-in chip.
- **Phone emulation** (processor slowed four times, Light, town): processor 16.1 to about 14.9 ms a frame. A modest gain.
- **Pictures:** Full does not differ from `main` by more than `main` does from itself (forest, trail, town). Light in phone emulation is
  identical in the town from the chase, bonnet, front suspension and orbit cameras and with the corner window. Medium differs, as meant.

## 5. Not known, and what is left

- **No real phone has been measured.** The emulation uses this laptop's graphics, so it says nothing about a phone's chip. Settings, Show
  performance, gives the figures to send. The new sharpness rules are the part most likely to help there.
- Phones keep soft leaf edges (`softLeaves`): chips that draw in tiles are said to do them cheaply. To be tried on a real one.
- The trail still has a late frame now and then (37 ms once in ten seconds) as land streams in.
- Next, in order of worth: fewer draws in the woods on phones (the six kinds of far picture as one, near and middle trees by material);
  antialiasing off on weak chips, 3 ms, which needs the canvas made anew; physics off the main thread, under 0.5 ms on a PC and so last.
- World revamp phase 7 (dust, tracks) adds load: measure it on the weak chip, in the forest, moving. About 5 ms are free there now.

## 6. The scripted lap (world revamp phase 8)

`docs/performance/lap.mjs`: the car carried at 30 m/s along every road's centreline in turn (physics paused, so only drawing and
streaming are measured), chase camera, every frame timed, the 60 a second cap off. Production build, 2026-12-23, after
the rock crawl (8A) and body contact (8B):

| | mean | 99th percentile | worst | heaviest road (mean) |
|---|---|---|---|---|
| Full, graphics card (`--chip fast --level full`) | 2.7 ms | 6.3 ms | 132 ms (forest trail, land streaming in) | forest trail and slalom, 3.5 ms |
| Phone emulation (`--phone`: Light, processor slowed 4 times) | 17.8 ms | 34.7 ms | 363 ms (start of the hill climb, the first second's loading) | rock garden, 22.3 ms |
| Built-in chip, Auto (Medium) | 8.0 to 11.8 ms on the first four roads | 13 to 23 ms | 446 ms | the browser stopped answering partway, twice: not complete |

The rock garden's p99 is 5.2 ms on Full and 34 ms in phone emulation. The worst frames are single ones when a new stretch
of land is streamed in, mostly in the first second on a road; the forest trail on Full has a few in a row (p99 38 ms there).

**Phone level: not tuned.** No phone figures have come back yet (Settings, Show performance), so Light stays as it is and
Auto keeps choosing it on phones, lowering itself if frames stay late for six seconds (3.6). *Provisional* until a real
phone is measured; the two-second measurement behind the loading screen (phase 8, step 1) waits for those figures too.

## 7. Phase 0 of the physics and performance revamp: tools and baseline (2026-12-23)

`PERF_PHYSICS_REVAMP.md` (next to `TRACKER.md`) phase 0. Nothing in the game changed: the pictures match `main` (see below).

**The tools**

| Tool | Where | What it does |
|---|---|---|
| Phone report | Settings, Display & sound, Show performance on, *Phone report*: **Run the lap** or **10 minutes** | `src/ui/phoneLap.ts`: the scripted lap in the page (30 m/s along every road, physics paused, chase camera), then the device, the graphics level and the frame times are posted to the dev server (`apps/explorer/devReports.ts`, local network only) and saved as `docs/performance/phone/<date>-<device>.json`; on a hosted copy, **Share report** sends the same file through the phone's share menu. *10 minutes* repeats the lap for the heat soak, a line a minute. |
| Bug recorder and watchdog | `src/sim/bugRecorder.ts`, `src/sim/watchdog.ts`, `src/ui/bugReport.ts` | Dev builds and `?debug`: the last 15 to 20 s of the simulation (a snapshot every 5 s and every input since) are kept; a fall (a wheel centre or body point 0.3 m under `height()` for 50 ms), a launch (6 kJ gained in 0.5 s with no engine to give it), a NaN or a reset the player did not ask for saves a recording to `docs/bugs/`; *Report a bug* in the same menu saves one by hand. `tests/bugRecorder.test.ts` plays every saved recording back to the last digit. |
| Fuzz driver | `docs/physics/fuzz.ts` (+ `fuzzMaps.ts`) | Worker threads drive random smooth paths over the real island (over half of it off the roads), with random steering, braking and handbrake bursts; the watchdog counts each failure, where and how fast. Writes `docs/physics/fuzz/<date>/` (summary, events, one map per kind) and the first recordings of each kind. |
| Pit and land scan | `docs/physics/landScan.ts` | Each drawn terrain level against `height()` on a 1 m grid, cracks between chunks, and closed hollows a car cannot climb out of. `docs/physics/land/<date>/`. |
| Collision overlay | `src/scene/CollisionOverlay.tsx` | `F9` or `?debug=collision`: every solid as a wireframe coloured by kind, the car's contact points as dots, lit when touching. `world/draft_collision.py` makes the same as a `Draft_collision` collection in Blender. |
| Collision audit | `world/collision_audit.py` (+ `docs/collision/solids.ts`) | Headless Blender: each drawn object's footprint in the car's height band against the game's own solids there. `docs/collision/audit.md`. |
| Network and level switches | `docs/performance/lap.mjs --network fast4g --switches` | Chrome's "Fast 4G", and a count, frame by frame, of chunks in view drawn coarser than their band asks for. |
| Pixel-exact pictures | `docs/revamp/capture.mjs --still` | The page's clock held, then exactly 300 frames of 1/60 s: two builds give the same picture to the pixel. |

**Phone figures (to come).** Run the dev server with `--host` on this laptop (`npx vite --config apps/explorer/vite.config.ts
--port 5199 --strictPort --host`), open its Wi-Fi address on the phone (same Wi-Fi; Windows may ask to let Node through
its firewall), start the test drive, then Settings, Display & sound, **Show performance** on, **Run the lap** (about 4
minutes; keep the screen on). The figures arrive in `docs/performance/phone/` named after the device. **10 minutes** is the
heat run. Needed from both phones: the Oppo Reno 14 and the lower-end one.

Away from the laptop, use a hosted copy instead: the Vercel preview of the branch (behind the owner's Vercel login) runs
the same lap, but no laptop takes the report there, so the box says *Not sent* and shows **Share report**: it hands the
report to the phone's share menu as `<date>-<device>.json` (send it to yourself, then put it in
`docs/performance/phone/`). Where there is no share menu (plain http, most desktops) the file is downloaded instead.

**Nothing in the game changed: the pictures.** `capture.mjs --still` on the 35 usual views, production builds of `main`
(2c6e00f) and this branch, each view in a fresh browser. 26 of the 35 matched `main` to the pixel in at least one run; the
other 9 (forest, heath, rocks, lane, fields, hairpins, the arch, the bow, the stones) differ in at most 0.006 % of their
pixels, single leaf-edge pixels, by the same amounts two runs of one build differ from each other. The comparison
found one real change, now gone: the collision overlay made its three.js objects at start even when off, which moved every
later object's and material's id, and three.js breaks ties in its drawing order by them (a few leaf pixels in the climb
view, every time). It now makes nothing until switched on.

**Baseline, production build, 2026-12-23/24**, `lap.mjs --network fast4g --switches` (network slowed as Chrome's "Fast 4G",
cache off), 60 a second cap off:

| | mean | 99th percentile | worst | chunks in view drawn coarser than their band | level switches in view (late: inside the finer band, by over 5 m / over 20 m) |
|---|---|---|---|---|---|
| Full, graphics card (`--chip fast --level full`) | 2.2 ms (2.4 on a second run) | 6.5 ms (5.5) | 150 ms (forest trail, p99 42.5 there) | in 13.8 % of frames (86.2 % clean; target 99.5 %), one level off at most | 3,156; 231 over 5 m, 199 over 20 m, worst 237 m |
| Built-in chip, Medium (`--chip weak --level medium`) | 8.1 ms | 16.0 ms | 30 ms (forest trail, 12.2 ms mean there) | 12.8 % of frames (87.2 % clean) | 3,146 |
| Phone emulation (`--phone`, Light, processor slowed 4 times) | 14.3 ms | 26.3 ms | 51 ms (hill climb, switchbacks, ridge) | 11.8 % of frames (88.2 % clean) | 3,169 |

The Medium lap ran to the end this time (it stopped answering twice in December). Against section 6's figures: Full the
same, phone emulation better (17.8 to 14.3 ms mean; the worst first-second frame was 363 ms, now 78 ms on the trail), but
these were taken with the network slowed and are not a like-for-like pair. The forest glide (`measure.mjs --chip weak
--views forest --glide 14 --seconds 5 --capped`): 16.6 ms (60 a second, capped), p95 17.3, worst 18, chip 10.7 ms,
processor 2.2 ms, 72 draws, 1.03 M triangles, Medium; the same with the network slowed. A "switch" is a chunk in view
changing level; most happen right at the band's edge, as they should; the ones well inside the band (over 20 m, 199 on
the lap) are where the fine land came late, the first second on each road among them (the lap jumps from road to road).
Physics cost and first-load sizes were not measured again (no change to them).

### Phase 1: the car never leaves the world (2026-12-24)

`PERF_PHYSICS_REVAMP.md` phase 1, lane A, branch `feature/perf-void`. Findings, cause by cause, in that file's section 7.

| | Phase 0 (2,003 km) | Phase 1 (501.9 km, seed 15) |
|---|---|---|
| Falls through the ground | 748 | **0** |
| Launches | 840 | **0** |
| NaN | 0 | **0** |
| Safety-net resets (new in phase 1) | | **0** |
| Rightings (after a roll) | 3,387 | 59 (at most 2 an episode; phase 4 replaces the lift) |
| Land pits a car cannot climb out of | 76 | **0** |

`docs/physics/fuzz/2026-12-24-final/` (the runs on the way beside it). Fuzz runs are 500 km now (about 15 minutes on 14 threads).

**Physics a frame** (this PC, best of 8 goes of 15 frames; `tests/cost.test.ts` for the open roads): town north 0.43 ms,
town east 0.36, town link 0.56, forest trail 0.49 to 0.52 (106 ground lookups a millisecond), rock garden 0.43, long straight
0.29 to 0.35. Phase 1 adds 106 upper-body points and lets the lower outline meet solids, but only near solids; under 1 ms
everywhere.

**The watchdog, changed:** a fall is measured sideways from open air too, not straight down only; the energy counts each
corner's own motion, the wheels' spin and the engine's flywheel; the engine's work is the drivetrain's own sum, every step
(on the rev limiter the frame's last step alone counted nothing). New recordings saved before a change to the simulation's
state go to `docs/bugs/fixed/`, where `tests/void.test.ts` plays them and wants no event.

### Phase 2: collision for everything (2026-12-25)

`PERF_PHYSICS_REVAMP.md` phase 2, lane A, branch `feature/perf-collision`. Findings in that file's section 7.

**Collision audit** (`docs/collision/audit.md`, `world/collision_audit.py`: felt against drawn, 0.2 to 1.4 m over the ground,
4 cm cells; a row passes at IoU within one cell ≥ 0.9 and no felt edge more than 10 cm outside the drawn one):

| | Phase 1's world | Phase 2 |
|---|---|---|
| Objects passing (of 320, besides 28 movables) | 169 | **320** |
| Objects with nothing felt | 44 | **0** |
| Solid scatter kinds passing (of 12) | 3 | **12** |
| Sights passing (of 71, phase 3's; 6 more lie flat) | 5 | 5 |

| Fuzz | Phase 1 (501.9 km, seed 15) | Phase 2 (505.0 km, seeds 16 and 17) |
|---|---|---|
| Falls, launches, NaN, safety-net resets | 0, 0, 0, 0 | **0, 0, 0, 0** |
| Rightings (after a roll) | 59 | 40 |
| Episodes ending stuck / blocked | 1,165 / 2,604 | 1,062 / 2,746 |

`docs/physics/fuzz/2026-12-25-phase2-a/` and `-b/`.

**What the build makes:** 7,393 convex pieces from 60 objects in `world/export/collision.bin` (2 cm integers, deflated:
99 KB; as JSON 1.8 MB, which broke the first-load budget), replacing 329 hand-written solids. First load 29.77 MB (Full),
17.94 MB (Light). The build's `collision` stage takes about 3.5 minutes.

**Physics a frame** (this PC, best of 8 goes of 15 frames, `tests/cost.test.ts`): forest trail 1.08 ms, rock garden 0.83,
long straight 0.51, ridge descent beside its barriers 0.61; 105 to 120 ground lookups a millisecond. The PC was slower that
night: phase 1's own code on phase 1's world took 1.02 to 1.03 ms on the trail in the same lock hold (0.49 when phase 1 was
measured), so the pieces add nothing measurable. To be timed again on a quiet PC.

### Phase 3: the sights (2026-12-25)

`PERF_PHYSICS_REVAMP.md` phase 3, lane A, branch `feature/perf-sights`. Findings in that file's section 7. *Provisional* where
marked.

**What the build makes:** the still sights fitted as phase 2's objects are: 5,173 pieces from 60 sight objects, and 33 grids
of climbable tops (steps, plinths, low walls, the chapel's floor), in `world/export/collision_sights.bin` (85 KB), fetched
after the first view, so the first load stays at 29.79 MB (Full) and 17.96 MB (Light). The sights' 65 hand-written solids are
gone; the 12 animals keep their cylinders. The build's `collision` stage takes 8.4 minutes (it was 22 before `climbed` was
done in one go).

**Sights audit** (`docs/collision/sights/audit.md`, a picture of every sight by its name; 83 rows):

| | Phase 2 | Phase 3 |
|---|---|---|
| Passing | 5 | **53** |
| Animals (their cylinders, kept: they walk off) | - | 13 |
| Moving parts (no solid) | - | 5 |
| Lying flat (ground) | 6 | 6 |
| Failing | 66 | 6: keep, windmill, chapel, old boat (worst gap 12 cm, one cell over), lighthouse (28 cm), sea arch (IoU 0.89) |

**Drives** (`tests/sightDrives.test.ts`): 45 sights driven at from four sides at 20 km/h, 164 drives (16 sides have no land to
start from: sea, steep ground or something standing there): none passes through a piece, none is thrown, none needs the safety net; the arches' three spans and the gateway
are driven through without touching their sides. **Drawn = felt** on the tops: 164 rays cast onto 5 sights' meshes
(`probes.json` `sight_tops`), height() within 6.4 mm (`tests/sightTops.test.ts`).

**Physics a frame** (this PC, `tests/cost.test.ts` alone, two runs): forest trail 0.97 to 1.04 ms, rock garden 0.83 to 0.95,
long straight 0.47 to 0.52, ridge descent 0.56; 105 to 120 ground lookups a millisecond: as phase 2.

### Phase 4: the car's weight, flight and landing (2026-12-25)

`PERF_PHYSICS_REVAMP.md` phase 4, lane A, branch `feature/perf-weight`. Findings in that file's section 7. *Provisional* where
marked. No world build.

**What changed in the car** (`src/sim/vehicle.ts`, `mass.ts`, `tyre.ts`): mass, centre and moments from a table of parts, the
fuel and the people (the start is the design's figures; a load setting in Settings); the corners' weight and their being
carried along act at their wheel centres, and the slide of each corner passes its tyre's turning about the wheel centre to
the body (the spin is kept in the air; the tyres' forces balance about the whole car's centre); stops and hard-squashed tyres
give back 30 %, a rim at 8.5 cm; righting by forces with the physics on. A few more sums per corner each step: no ground
lookups added.

| | Before | After |
|---|---|---|
| Pitch rate kept in the air (0.8 rad/s, 1.5 s) | 51 % | 100 % (1 %) |
| Drops (0.5-4 m, level, nose down, on its side): bounce, settled | to 8 % (34 % off one side), 2 m and 4 m not settled in 4 s | at most 6.5 %, within 1.2 s, body at most 2.2 cm in |
| Righting from its roof | 1 s animation, physics off | 2.2 s by forces |
| Load to the front braking hard, over M·a·h/L | +10 % | +1.5 % |
| Load to the outside cornering, over 2·M·a·h/track | +14 % | -3.7 % |
| Fuzz 500 km: falls, launches, NaN, safety net | 0 (phase 2) | 0 |

**Physics a frame** (this PC, `tests/cost.test.ts` alone, two runs): forest trail 0.52-0.53 ms, rock garden 0.42-0.43, long
straight 0.34-0.35, ridge descent 0.37-0.39; ground lookups 106/105/120/108 a millisecond, as phase 3 (the PC was quieter than
in phase 3's runs, so the lower times are not a gain).

### Phase 6: the phone's processor (2026-12-25)

`PERF_PHYSICS_REVAMP.md` phase 6, lane A, branch `feature/perf-main-thread` (`origin/main` with phase 4 merged). Findings in that
file's section 7. *Provisional*: the phase's target is not met (below).

**New tool:** `docs/performance/mainthread.mjs`: the scripted driver (`__testDrive.autodrive`) drives roads with the physics
running, phone emulation (processor slowed 4 times) with the 60 a second cap on; Chrome's counters give the main thread's busy
time, and `--profile` samples it and lists the costs by file, function and caller. `--main` puts the physics back on the page.

**Profile at the start** (physics on the page, driving 50 km/h, Light): main thread busy 86 %, 15.8 ms a frame; the physics
24 % of the main thread's work (their ground lookups 14 %), three.js drawing 39 % (setting uniforms for each material,
`setProgram`, 23.5 %), the world's frame 12 %, React 2 %, garbage collection 0.2 %.

**What changed:** the physics run in a Web Worker (`src/sim/carWorker.ts`, `carWorkerCore.ts`, `carLink.ts`, `framePack.ts`;
see `TEST_DRIVE.md` 4.9). Same numbers to the last digit as on the page (`tests/physicsWorker.test.ts`); inputs to the answer
13-14 ms, so one frame more between a key and the picture.

| Same build, page (`--main`) against worker, 3 roads x 25 s | Page | Worker |
|---|---|---|
| Physics on the main thread, a frame | 3.0 ms (weak chip), 7.7 ms (fast chip: slow frames take more steps, which slow the frame) | 0.16 ms |
| Frame time, mean / 99th percentile (weak chip) | 17.9 / 32.9 ms | 16.9 / 29.6 ms |
| Frame time, mean / 99th percentile (fast chip) | 18.8 / 49.1 ms | 17.4 / 32.0 ms |
| Main thread busy, a frame (weak chip) | 17.1 ms (95.6 %) | 14.4 ms (85.4 %) |
| Main thread busy, a frame (fast chip) | 15.2 ms (81 %) | 15.7 ms (90.5 %) |

The processor's time freed by the physics goes into drawing every frame at 60 and into waiting on the chip inside three.js's
calls (counted as busy): the busy share falls 10 points on the weak chip and none on the fast one, against the 40 % asked. On
the lap (physics paused) the worker changes nothing. What is left is drawing: about 56 draws and 40 shader programs a frame,
each with its whole uniform list uploaded (three.js `WebGLUniforms.upload`, 2.2 ms a frame on the emulated phone), and the world
turning under the car, so every object's matrix is worked out each frame. Fewer materials (shared ones in the world export) is
the way to the rest; garbage (0.2 %) and React (2 %, 18 store updates a second while a challenge's clock runs) are already small.

### Phase 7b: Auto that fits each device (2026-12-25)

`PERF_PHYSICS_REVAMP.md` phase 7b, done by lane A after phase 6 (branch `feature/perf-auto` on `feature/perf-main-thread`).
*Provisional* throughout: the user's phones have not reported on it yet.

**What changed:** Auto no longer puts every phone on Light and leaves it there. `src/scene/quality.ts` sets the levels out as a
ladder of rungs, `floor` (below Light: sharpness to 1x, shadows 512 over 30 m, fewer trees and less grass, for phones that cannot
hold 30 at Light), `light`, `light, shadows` (Medium's shadow map), `light, shadows, trees` (Medium's trees too), `medium`, `full`.
The governor climbs a rung after 2 s on time at first (the start-up test), 8 s later on, with sharpness at its top and the main
thread under 60 % of the frame; a try that makes frames late within 4 s is undone and that rung waits twice as long (to 160 s);
6 s of late frames with nothing left to give step down a rung; never two changes within a second. The rung is remembered per
chip, and the next visit starts there. What a rung changes is live (pixel ratio range, shadow map, scatter distances, grass, small
things); textures and leaves' edges stay as chosen when the island opened. The frame pacer gives a steady 40 on 120 Hz screens
before 30, and halves only at the floor. Show performance says what Auto chose and why ("Auto: light, 60 a second; the processor
is busy: no room to climb; shadows 1024, grass 12,000"), and the phone report carries it. New weak-phone emulation
(`chrome.mjs` `phone: 'weak'`, `mainthread.mjs --weak-phone`: 720 x 1600 at 2x, processor slowed 6 times, the built-in chip).
Rules tested with made-up frame times (`tests/quality.test.ts`).

| Device (driving, 2 roads x 30 s) | Auto chose | Why |
|---|---|---|
| Laptop, graphics card | Full, 60 | the top rung (as before) |
| Laptop, built-in chip | Full, 60 (was Medium) | climbed: on time with room to spare |
| Phone emulation (processor 4x slower) | Light, 60 | the processor is busy: no room to climb |
| Weak phone emulation (6x, 720 x 1600) | floor, a steady 30 | frames late: stepped down, then the pacer halved |

The cost of each setting alone (step 2's table) was not measured this session (runs kept short at the user's word); the ladder's
order is judged from phase 7's figures. The Reno 14's own report is what tells whether it climbs above Light (it is held up by its
graphics chip, where the emulation is held up by the processor).

## 8. Phase 5 of the physics and performance revamp: nothing seen building (2026-12-24)

`PERF_PHYSICS_REVAMP.md` phase 5, lane B, branch `feature/perf-streaming`. All of it is drawing: the map, the roads, the
physics and the world export are untouched, and nothing needs a world rebuild.

**What changed**

| | Where | What |
|---|---|---|
| Land blends between levels | `src/scene/terrainMorph.ts`, `worldTerrain.ts`, `worldGround.ts` (TERRAIN) | Each chunk's vertices carry the next level's height and normal there (read off the coarser chunk's own triangles). Past the outer edge of its band, a chunk slides **as a whole** towards the next level over 30 % of the band's own width (level 0: 24 to 31.2 m, 1: 96 to 117.6 m, 2: 240 to 283 m, 3: 480 to 552 m), and switches once it is drawn exactly as that level. Inside its band a chunk is drawn exactly as before; past it, part-way, i.e. finer than before, never coarser. The weight goes to the shader as the chunk's batch colour (no extra draw, no uniform per chunk); the plants and rocks standing on the land follow it (`worldScatter.ts standOff`). *Provisional:* the 30 %. |
| Pages by time of arrival | `worldTerrain.ts` | Each level 0/1 page is asked for when the camera, going as it goes (velocity smoothed over 0.3 s), will need it within 4 s, or is within 40 m of needing it, soonest first (a priority queue, 3 at once); a level 0 page asks for its level 1 page first. |
| The start's land before the loading screen goes | `World.tsx` (warm-up `land`), `worldTerrain.ts startReady` | The loading screen waits until every chunk within level 1's band is at its level (at most 15 s on a slow network). |
| Pages kept | `worldTerrain.ts keptPages`, `apps/explorer/serviceWorker.js` | Decoded pages kept by least recent use, 32 / 20 / 12 per level by `navigator.deviceMemory` (8, 4, less GB). The service worker answers world files from its cache and checks each against the network once while it runs (it checked again on every fetch, downloading a page driven past twice in the background while the next pages waited). |
| Work within a frame's budget | `worldTerrain.ts tick` | A page's blend targets are worked out a chunk at a time, at most 2 ms a frame (12 ms behind the loading screen). Decoding stays in Draco's workers. Nothing streamed later needs a new shader: every page uses the materials compiled in the warm-up. |
| Sights cross-fade | `worldSights.ts` | A sight changing version (near, middle, far) fades over 0.45 s: the old and new copies drawn together with complementary dither patterns (an ordered 4 x 4 pattern), so the pair is never seen through. |
| The sky and the sea to the horizon | `worldSky.ts`, `views.ts`, `PictureInPicture.tsx` | What showed from the summit: the camera saw only 2.5 km, so the sea (and everything) ended in a line about 4 degrees below level, with the fog's flat colour above it up to where the sky picture starts. Now: the camera sees 20 km, the sea runs to 20 km (the air has hidden it by 8 to 10 km from the top), the sky reaches down to the true horizon for the eye's height (`horizonDip`: 0.39 degrees from 150 m), and the coarsest land is drawn over the whole island. The sea's reflection map is the same sky with the haze carrying on below the horizon, so reflections have no edge either (a mirror at sea level has no dip). |
| Not done | | The thinned copies of objects far away (Medium from 60 m, Light from 30 m; none on Full) still switch without a fade: a dither there needs `discard` in the road, ground and building materials, which turns off early depth testing on phones' tile-based chips for every one of those draws. Measured below; left for phase 7, on a real phone's chip. *Provisional.* |

**Tools added**

- `docs/performance/switchpop.mjs`: with the clock held, forces the chunk in view nearest its switch to its next level and
  counts the pixels that change (what a switch shows).
- `docs/performance/slowlap.mjs`: records the lap as Chrome draws it (its screencast, every frame, real streaming) with every
  level switch in view logged, and writes a player (`index.html`) to watch it at a quarter speed or frame by frame.
- `docs/revamp/diff.mjs`: two folders of pictures compared pixel by pixel (share over a tolerance of 2, largest, red maps).
- `lap.mjs`: judges level switches against the world's own bands (so a build drawing past them is judged like one that
  does not), counts switches made before a chunk had blended all the way, and gives worst frames after 2 s on a road.
- `chrome.mjs`: a "Slow 4G" network, the service worker bypassed when the network is slowed (its own fetches were not slowed),
  and browser events (`on`). `capture.mjs --still` writes PNG.

**Figures, production builds, `main` (a6840f8, port 5298) and this branch (5297) taken in turn**, `lap.mjs --switches --speed 44`
(160 km/h, section 3's target), network slowed, cache off, service worker bypassed:

| Fast 4G | mean | 99th percentile | worst | frames with land in view coarser than its band | switches that can show (after 2 s on a road) |
|---|---|---|---|---|---|
| Full, `main` | 3.4 ms | 7.4 ms | 64 ms | 14.5 % | all 3,127 (no blending) |
| Full, branch | 3.5 ms | 7.4 ms | 58 ms | **0 %** | **0** of 3,416 |
| Medium (built-in chip), `main` | 7.8 ms | 15.7 ms | 33 ms | 13.0 % | all 3,122 |
| Medium, branch | 7.9 ms | 15.0 ms | 28 ms | **0 %** | **0** of 3,423 |
| Phone emulation (Light), `main` | 26.1 ms | 48.8 ms | 84 ms | 5.7 % | all 3,140 |
| Phone emulation, branch | 23.7 ms | 49.6 ms | 101 ms | **0 %** | **0** of 3,433 |

| Slow 4G (one run earlier, before the last two savings below) | mean | 99th percentile | worst | coarser than its band |
|---|---|---|---|---|
| Full, `main` / branch | 2.8 / 2.9 ms | 6.5 / 6.9 ms | **1,188** / 85 ms | 47.9 % / 12.0 % |
| Medium, `main` / branch | 7.4 / 7.6 ms | 14.5 / 14.7 ms | 29 / 30 ms | 47.7 % / 9.6 % |
| Phone emulation, `main` / branch | 21.6 / 26.7 ms | 41.7 / 45.1 ms | 138 / 90 ms | 39.1 % / 13.2 % |

- The phone emulation swings from run to run (`main` 15.9 ms in one run, 26.1 in the next, with other work on the laptop); only
  pairs taken in turn compare. In the run before, Fast 4G: `main` 15.9 ms, branch 16.5.
- On Slow 4G the phone is slower on the branch partly because it draws what `main` leaves out (the fine land, in 87 % of frames
  against 61 %), partly the terrain's own work while pages keep coming: profiled there, choosing the levels cost 2.6 ms a frame and
  working out blend targets 1.3 ms. Since then: arrival worked out by a ray against each chunk's reach instead of 16 samples, only
  for chunks the camera can reach within 4 s; levels chosen every 2 m (the blend still moves every frame); a vertex's own height
  read off its grid. Measured on the long straight after the ray: 1.06 and 0.97 ms; with half as many choices, about 0.5 ms for the first (not measured again). The Slow 4G laps were not taken again after that (*to do* in phase 7).
- "Can show": a switch made before the chunk had blended all the way. Every one of them on the branch is in the first 2 s on a
  road, after the lap jumps there (the whole view changes at once; a player cannot do that, except by Reset).
- `switchpop.mjs`, 7 switches forced with the clock held: branch 0.000 % of pixels change (largest 0.002 %), `main` 0.656 %
  (largest 4.5 %, level 0 to 1 on the hill climb).
- `slowlap.mjs`, the whole lap at 44 m/s on Fast 4G, recorded at 59 frames a second and looked at frame by frame round the nearest
  switches: nothing moves at a switch. 2,189 switches while driving, all blended all the way.
- The sky: the five highest places on the island, eight directions each, Full and phone, both builds: `main` shows the sea's end
  as a line under a flat band in every direction that looks out to sea; the branch shows none.
- Pictures, `capture.mjs --still`, 35 views against `main`: 0.4 % (town) to 23 % (lighthouse) of pixels differ. The causes, each
  looked at full size: the clouds move a little with the horizon's dip (the sky reaches down to the true horizon), the sea now
  runs to the horizon, and land 24 to 31 m (and 96 to 118 m...) away is drawn part-way to the finer level instead of the coarser:
  on a steep slope that is a different share of rock and grass (the keep and hairpins views), which `main` changes all at once
  when the car comes within 24 m. *Provisional*: blending inside the band instead drew land coarser than today and moved the
  plants on it (17 % of the climb view).
- Thinned object copies (Light, every tile switched at once in five road views): 0.01 to 0.1 % of pixels, small objects far
  away, as much as one frame of wind.

## 9. Phase 7 of the physics and performance revamp: the phone's graphics chip (2026-12-24)

`PERF_PHYSICS_REVAMP.md` phase 7, lane B, branch `feature/perf-gpu` (phase 5's work carried over, neither committed yet).
Everything below was checked against phase 5's build by `capture.mjs --still` and is the same picture (see the end).

**The phones (live site, before this phase).** Three phones ran the lap on the deployed site
(`docs/performance/phone/2026-12-24-live-*.json`): every one is held up by its graphics chip, the processor busy 7 to 12 ms of
each frame.

| Phone (chip) | Level | Mean | p50 | p99 | Worst | Processor | Canvas drawn |
|---|---|---|---|---|---|---|---|
| Oppo Reno 14 (Mali-G615 MC6) | Full (chosen) | 23.2 ms | 16.6 | 82.8 | 282 | 7.7 ms | 1855 x 844 |
| Samsung S24 Ultra (Adreno 750) | Full (chosen) | 25.1 ms | 16.7 | 66.6 | 5,412 | 7.1 ms | 1664 x 768 |
| Moto g73 (PowerVR BXM-8-256) | Auto: Light | 109.6 ms | 99.5 | 398 | 863 | 11.8 ms | 1920 x 864 |

What they showed: (1) **dynamic resolution never worked on a phone.** The viewer's canvas was given `dpr={[1, 2]}`, and R3F
applies that again on every render of the viewer, which re-renders on every pointer move: the first touch put the canvas back
to twice its CSS pixels and it stayed there once dynamic resolution had stepped down. Every report says 0.75 and every canvas is
exactly twice the CSS size; the Moto drew 1920 x 864 where Light at its lowest asks for 720 x 324, seven times the pixels. The
scripted lap in the laptop's phone emulation never touches the screen, so it never showed. (2) The S24's frames come at 16.7,
33, 50 and 83 ms: uneven, and slower after about two minutes on the road (heat, likely). (3) The Reno's come at multiples of
11.1 ms: its browser runs the screen at 90 Hz.

**What was changed**

1. **The canvas's pixel ratio is the world's** (`packages/core/src/store.ts` `canvasDpr`, `Viewer.tsx`, `World.tsx`): the canvas
   takes it from the store, which the world sets, so no re-render puts the screen's back. On the emulated phone the canvas now
   stays 1266 x 585 through pointer moves (it went to 1688 x 780 before).
2. **The sun's shadows drawn once** (`src/scene/worldShadow.ts`, decision 14): the land's casters (objects, the plants' shadow
   copies, on layer 5) go into a cached map 4 m wider each way, in whole texels of the same size, drawn again only when the car has
   gone 4 m across the sun, a caster has come or gone, or a movable has moved; each frame its window round the car is copied into
   the sun's map (a depth blit) and only the car, its parts and the sights (layer 6) are drawn on top. Drawn while the car moves, the
   map sits on a texel grid fixed to the island, so shadow edges no longer crawl; a car at rest gets the plain map exactly as before
   (`?shadows=live`: the old way; `?shadows=exact`: the plain map again for any offset at all, for pixel comparisons). Shadow pass
   draws: 14 to 19 → 2. Redrawn once every 4 to 4.5 m (about 7 a second at 30 m/s).
3. **Far tree pictures in two draws** (`worldImpostor.ts`, `worldScatter.ts`, `worldTextures.ts` `stack`): kinds whose pictures are
   the same size share one texture array and one instanced mesh (trees: fir, young fir, both broadleaves; small: hedge, gorse, bush):
   7 draws → 2. `?pictures=apart` draws each kind alone, to compare.
4. **The sky last** (`worldSky.ts`): it was drawn first and shaded every pixel before the land covered it; on the far plane, drawn
   after the solid things, it shades only what nothing covers.
5. **Frame pacer** (`graphics.ts` `FramePacer`, `World.tsx`): the world's own loop draws the screen frames the pacer says: an even
   60 where the screen allows (120 Hz: every second frame; 90 Hz: every second, 45 a second, provisional), and where even that cannot
   be held with no sharpness left (on the last level, or one chosen) a steady 30, trying 60 again after 10 s, then 20, 40... A held
   clock (the tools) draws every frame; `?pace=off` turns it off, and `chrome.mjs` adds that for uncapped runs.

Considered and not done (provisional): near and mid trees by material in one draw (different shapes per kind: needs BatchedMesh,
which in three r187 has no instanced multi-draw, and the fades would move to a data texture; about 10 draws); precision and
packed vertex formats (7.4, first in the cut order; the figures above did not point at vertices); depth read-back (none: the only
depth copies are the shadow blits); the canvas's alpha (in core's Canvas defaults; left).

**What it gained** (production builds, in turn, at most 10 minutes in all; `lap.mjs --roads forest_trail,town_link,rock_garden`)

| | Phase 5's build | This build |
|---|---|---|
| Built-in chip, Medium, the chip's own time (`measure.mjs --chip weak --level medium`, two runs each), forest | 12.1 / 10.8 ms | **9.8 / 8.6 ms** |
| the same, town | 6.0 / 4.6 ms | **3.7 / 4.0 ms** |
| Draws, forest / town (Medium) | 72 / 104 | **56 / 81** |
| Draws on the emulated phone (Light), forest / town / meadow / hairpins | 64 / 91 / 67 / 50 | **48 / 68 / 53 / 41** |
| Medium lap, mean / p99 | 10.7 / 17.9 ms | 10.2 / 23.7 ms (one 228 ms frame; a 2-minute trace of the trail, twice over, found none over 50 ms on this build and an 84 ms one on phase 5's) |
| Phone emulation (processor slowed 4 times), mean / p99 / worst | 18.1 / 33.8 / 66 ms | 18.5 / 34.4 / 62 ms |

The phone emulation slows only the processor and does not show a graphics chip's work, so it does not move; section 3's phone
targets (mean 11 ms, p99 20) are the processor's too and are phase 6's. The real phones' figures after this phase are to come
(`http://<laptop>:5299/?testdrive=yard`, then Settings, Display & sound, Show performance, Run the lap). Full on the graphics card
and the Slow 4G laps were not taken again (the 10-minute limit).

**Same pictures.** `capture.mjs --still` against phase 5's build, with `?shadows=exact`: 8 views (town, straight, yard, meadow,
hairpins, trail, forest, mill) largest difference 4 of 255 on 0.001 % of one view, the build's own noise; the bonnet, driver,
orbit and trackside cameras and picture in picture (3 views each) largest 1 (11 on 0.001 % of one inset); night (3 views)
largest 1; the emulated phone (4 views) largest 3. Without `exact`, a car settling on its springs (a few microns in 300 frames)
keeps its map, and a shadow edge moves by a pixel here and there: 0.02 to 0.03 % of the hairpins and trail views. Looked at full size
and driven: tree shadows on the trail as before, no seams where the map is drawn again.

New tools: `docs/performance/draws.mjs` (every draw call of a frame, by pass and object), `capture.mjs --camera`, `--pip`,
`--frames`, and the shadow map's redraws in `lap.mjs`.

## 10. Phase 8 of the physics and performance revamp: proof (2026-12-25)

Lane A, branch `feature/perf-proof` on phase 7b's `feature/perf-auto` (all of lane A's phases 2, 3, 4, 6 and 7b on top of `origin/main`
422f088, which has phases 1, 5 and 7). Checks kept short at the user's word ("dont take so much time for tests"; each run at most about
10 minutes): the fuzz over 505 km, not 10,000; the lap on three roads, not every road; **not done:** the 10-minute heat run, the drive of
every road and sight with pictures every 150 m, and the user's phones (no report yet). *Provisional* where it says so.

**Against the starting figures** (`PERF_PHYSICS_REVAMP.md` section 2; lap at 30 m/s, physics paused, production build; the start's lap ran
every road, this one forest trail, rock garden and town link, so the means lean on the forest trail, the heaviest):

| | Start (2026-12-23) | Now | Target |
|---|---|---|---|
| Full, graphics card | 2.7 ms mean, p99 6.3, worst 132 | 3.2 ms mean, p99 19.3, worst 106 (Fast 4G) | unchanged (met within the day's swing; p99 from the forest trail's streaming) |
| Built-in chip, Medium | 8.0 to 11.8 ms, p99 13 to 23, worst 446 | 10.4 ms, p99 19.7, **worst 29** | (no target) |
| Phone emulation, Light (4x slower) | 17.8 ms, p99 34.7, worst 363 | 19.3 ms, p99 40.6, worst 66 (59 after 2 s) | mean 11, p99 20, worst 50: **not met** |
| Phone emulation, Auto | (Light) | 15.7 ms, p99 35.9, worst **415** (one, forest trail) | |
| No visible building (Full, Fast 4G) | 13.8 % of frames with coarse land in view | 4.9 % (95.1 % clean); not blended all the way after 2 s on a road: 0 | 99.5 %: **not met** on this three-road run |
| Fuzz | 2,003 km: falls 748, launches 840, NaN 0 | 504.8 km (273.9 off-road, seeds 81, 82): **falls 0, launches 0, NaN 0, safety-net resets 0**; rightings 31; sea 328 (driver went in) | zeros: met |
| Collision audit | 34 of 356 solids pass | 385 pass, 6 fail (sights: four off by one 0.12 m cell, the sea arch's IoU 0.80), 58 of written kinds that are not solid | all: **6 short** (as phase 3) |
| Physics | 0.86 ms a frame (rock garden) | about 1 ms on the PC (phase 2's figures); on a phone off the main thread (0.16 ms left there, phase 6) | met |
| Tests | 317 | 462 pass, typecheck clean, build passes, `check.py` all passed | met |

**Still open (provisional):**
- The phone emulation's frame time is no better than at the start: the time phases 5 and 7 saved and phase 6 freed (the physics) goes
  into drawing at the emulation's high sharpness (3x screen); phase 6 found three.js's own work for about 40 shader programs a frame the
  largest part. Runs on different days swing; an A/B against `main` in turn was not run. The phones' reports decide.
- The 415 ms frame under Auto on the forest trail is most likely Auto trying a rung up (a rung that changes the scatter distances rebuilds
  them); not yet looked into. A change of rung should cost no more than a normal frame: worth a look before release.
- The level-switch figure is lower than phase 5's on the whole lap most likely because this run is short and starts on the forest trail, the heaviest streaming, in a cold page (not looked into); the
  slow-motion recording (phase 5) was not run again.

**Fixes after the phones (2026-12-25, branch `feature/perf-mobile-fixes`).** On the user's phone the test drive sometimes stayed on the
loading screen, the view shook while driving and the picture flickered now and then:
- *Loading screen:* nothing listened for the physics worker failing while it started (no error handler, no time limit), so a worker
  whose script failed, or which the phone dropped while it loaded the island a second time, left the page waiting for ever. Now a
  worker that errs, fails to load or has not answered within 15 s is stopped and the physics run on the page; one that fails or goes
  quiet for 3 s while driving is given up the same way (`carLink.ts`, `testDriveStore.ts`, `tests/carLinkStart.test.ts`).
- *Shaking:* the page read the newest answer from the worker. An answer takes about a frame (13 ms and more), so some frames had no
  new place for the car and the next had two: the car and the chase camera moved in uneven steps. The page now reads the answer two
  frames back, the same every frame (one frame more lag, *provisional*).
  Measured on the weak-phone emulation (processor 6 times slower, Auto, 70 km/h on the long straight; the car's step each frame it
  moved against its speed times the time since its last step; runs in turn, one each, so rough): the worker as it was 23.7 % of steps
  under half or over 1.5 times what they should be (82 % in an earlier run, round trip 35 ms), spread 0.44; fixed 12.3 %, spread
  0.32; the physics on the page 2.4 %, spread 0.21. Better, not yet as smooth as on the page: what is left is that the step shown
  is the one made two frames earlier, with that frame's time. *Open:* drawing the car where it will be (from its speed) or the
  physics on the page on phones whose round trip is long.
- *Flicker:* each of Auto's steps put sharpness back to its top; on a phone held up by its graphics chip the picture sharpened, frames
  went late and it blurred again, the canvas resized each time (a resize can show a blank frame on phones). A step of Auto's now keeps
  sharpness where it was, inside the new rung's range (`World.tsx`).

## 11. The audit's fixes (2026-12-30)

Branch `feature/audit-fixes`; `main` in the table is 9ca5a46. An audit of 2026-12-29 looked for faults and for wasted work on the whole site; this is what
fixing them gained. Headless Edge 159, the laptop's built-in Radeon 780M, 1920×1080 at 60 Hz, pixel ratio 1.25, mains power. Both columns are
local production builds, measured in turn.

| | `main` | The branch |
|---|---|---|
| Test drive ready after the button, car / truck | 22.4 / 24.1 s | 10.6 / 11.8 s |
| Longest standstill while it opens, car / truck | 14.2 / 14.9 s | 1.3 / 2.0 s |
| Titan on the switchbacks, among the rocks | 5 to 6 pictures a second, at half of real time | 60, in real time |
| The truck's physics for one picture there (17 steps), most | 32.4 ms | 9.4 ms |
| First look through the truck's casings, longest standstill | 2.2 to 2.6 s | 0.3 s |
| Draw calls at rest, car / truck | 703 / 389, 60 times a second | 131 / 147, and none while nothing moves |
| Draw calls in the truck's drive, town / forest / hill | 484 / 530 / 506 | 248 / 294 / 270 |
| Island data before the first metre, Full | 29.8 MB | 18.2 MB |
| Left on the graphics card after three drives with the car | 206 MB in meshes, 64 MB in textures | 21 MB, 14 MB |
| Memory of the page after three drives with the car | 296 MB | 141 MB |

**What was the matter, and what to keep in mind:**
- **The drive's opening.** The first frame wanted some hundred shaders at once and waited for them on the page's own thread. Now nothing of
  the scene is drawn while they are made in the background (`World.tsx`, the wrapped `gl.render`), and the loading cover is up meanwhile.
- **The truck among rocks.** Each body step held each of the truck's 2,985 points against each solid within 12 m (up to 207 of them). The
  points that can reach a solid are now found first (`titan/src/sim/chassis.ts`, `packages/drive` `contact.ts`, `rockField.ts`).
  `titan/tests/bench/stepCost.ts` times it, and its `sum` of places must not change when only the speed does.
- **A worker that falls behind** got one message a frame all the same, so the queue only grew, and after 3 s the page took the physics over for
  good. Now the frame's time goes along with the next message (`packages/drive` `frameDebt.ts`), the vehicle slows down instead, and only a
  worker that does not answer at all is left.
- **See-through cameras.** `packages/core` `samples.ts` puts one small sample of each kind of casing into the scene for the warm-up. The real
  parts use its shaders only if their `customProgramCacheKey` is the same to the letter: what patches the vehicle's materials does so in one
  order, the pack's `dress`, then the island's (`World.tsx` `dressVehicle`, once more when the rig is ready). `gl.info.programs` before and
  after shows what does not match.
- **The explorer** draws on demand, and parts that look alike are drawn as one (`batches.ts`). A part is taken out of its batch while it looks
  different; a new way to change how a part looks has to go through its material, or the batch does not see it.
- **What a drive leaves behind:** everything the island makes is freed as it closes, and the physics worker a minute later.
- **Textures** come in half size first and in full size once the drive runs (`worldTextures.ts`).
- **The forest at Full** (section 1, cause 3) was measured again. With Auto it holds 60 pictures a second for 40 s at full sharpness, on `main` as
  well: Auto gives a built-in chip hard leaf edges, 9 ms of its time against 12 with the soft ones that Full by hand has. Shorter distances
  for the near trees, down to half, saved nothing that could be told from the scatter. Left as it is.

**To measure again:** `npm run check` opens the built site in a browser and prints the longest standstills, the truck's pace on the switchbacks
and what a drive leaves on the graphics card. The tools of section 2 are as they were.

## 12. Auto measures the chip (2026-12-30)

Branch `feature/auto-graphics`. "Before" is `main` at c241658.

**How Auto starts.** `packages/core` `chip.ts` has the graphics chip draw a small piece of work off the screen as the page opens (many
small triangles, some arithmetic for each pixel) and times it. The speed is 1 for a good built-in chip (Radeon 780M). `autoStart`
(`graphics.ts`) picks the rung: Full from 1.6, Medium from 0.35, `light, shadows, trees` from 0.2, `light` from 0.13, else `floor`. The
chip's name counts only where the timing fails. The governor (`quality.ts`) climbs and descends from there, as before, and what it
learned on a chip counts for a week.

| Chip | Speed at the first visit | Starts on |
|---|---|---|
| GeForce RTX 4060 Laptop | 4.4 to 4.7 | full |
| Radeon 780M | 0.84 | medium, full after 3 s |
| the same, every draw repeated 4 / 10 / 20 times | about 0.27 / 0.08 to 0.09 / 0.06 | light / floor / floor |
| SwiftShader (the processor draws) | 0.01 | floor |

Repeating every draw call is how a weaker chip was imitated: no old laptop was at hand. 10 times is thought to be near an Intel UHD 620.

**What a first visit is like**, car's drive in the forest, 1536 x 864 at 1.25, frames a second:

| Chip | Before | Now |
|---|---|---|
| 10 times slower | 14 to 30, and 28 s to reach its rung, a steady 30 | about 60 from the third second |
| 20 times slower | not measured | a steady 30 from the fourth second |
| 4 times slower | 23 to 55 for 4 s, then 60 at sharpness 0.75 | 48 to 57 for 7 s, then 60 at sharpness 0.875 |
| Radeon 780M, RTX 4060 | 60 | 60, the same rungs |

**What was wrong:**
- The car's copy was made before the chip's name was known, so what had been learned was not looked up: a slow computer always drew the
  car whole, 400,000 of the 720,000 triangles at `floor`. A rung now says how far the car is thinned (`car`), in the drive as well.
- A page that opened on `floor` kept Light's grass, trees and shadows until the rung changed.
- Frames of over a quarter of a second were all left out as gaps, so a device that slow was never given less (`LongFrames`).
- Too high a start was left by one rung in six seconds. Frames 1.6 times too late now take 1.5 s, and the sharpness goes to where it fits at once.

**Keep in mind:** the first timing cannot be trusted. The graphics card took 2.8 s for it once, waking up, and looked slower than SwiftShader.
At least three are made and the quickest counts.
