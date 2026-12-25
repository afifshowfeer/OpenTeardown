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
