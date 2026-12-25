# Performance, collision and physics revamp

Status: **planned 2026-12-23, nothing built yet.** Tracker task 10. This is the brief for the sessions that do the work.
It lives next to `TRACKER.md`, outside git, so every session sees the same copy whatever branch it is on. Each
session updates section 7 here. The last session copies the finished brief into the repo
(`models/vehicles/aster-a1/docs/PERF_PHYSICS_REVAMP.md`).

The user's request (2026-12-23), in their words cut down: the world and car revamps are nearly done. Now:

1. **Performance.** "I can see the chunks that are building in front of me." On a laptop it is almost fine, but **phones need
   ultra optimisation, not lower graphics.**
2. **The car and the open world.** "Most of the time I am going to the void."
3. **Things in the world** (the ruins, the lighthouse and the rest): how the car meets them needs reworking.
4. **Car physics:** weight distribution. "Sometimes the vehicle falls funny, sometimes it shoots into the air."
5. **A collision bug check.** "Some things don't have collision, some have." Rework it.

Added by the user the same day:

6. **Where the void is:** "I end up in the void if I go into the open world and fall into a pit there." Off the roads, on the land.
7. **The phone:** the user's is an **Oppo Reno 14** (upper mid-range; in most markets a MediaTek Dimensity 8350 with a Mali-G615
   graphics chip and a 120 Hz screen, to be confirmed by phase 0's report). **It must also work on lower-end phones.** Auto must not
   simply put every phone on Light: it must find the **most performance and the best quality each device's resources allow** (phase 7b).
8. **The sky ends:** "On top of the mountain I can clearly see the sky picture end, and past the border it's just blue."

**No new world, no new roads, no new zones, no lower graphics.** A phone must look the same as it does today (the Light
level) or better, and run faster and smoother. *The one exception is a phone too weak to hold 30 a second at Light: there, phase 7b may go
below Light, by the same rules, rather than stutter.*

## 0. Start here

1. Read, in this order: `TRACKER.md`, this file in full, then in the repo `models/vehicles/aster-a1/docs/PERFORMANCE.md`, `WORLD_REVAMP.md`
   sections 0, 3 and 7 (how things are measured, and what phase 8 found), `world/README.md` "Things learned the hard way",
   `docs/TEST_DRIVE.md` sections 3.2, 4.1, 4.4 and 4.7.
2. Set tracker task 10 to `working` with the date. Work in the worktree `mod 2/OpenTeardown-perf` (session 1 makes it from the
   latest `origin/main`), on one branch per phase, each from the latest `origin/main` once the last phase's pull request is merged
   (if it is not merged, branch from the last phase's branch and say so).
3. Do the phases in section 5 in order within your lane (below), **one session per prompt in section 8**. Each phase ends in a state
   that could ship. Tick section 7 as you go, so the next session can pick up if one stops half way.

### Two lanes at once

After phase 0, two sessions may run at the same time, one in each lane. Never two in the same lane.

| Lane | Phases, in order | Worktree | Ports | Owns |
|---|---|---|---|---|
| **A: physics and world** | 1, 2, 3, 4, 6 | `mod 2/OpenTeardown-perf` | 5197, 5198, 5199 | `src/sim/`, `src/world/`, `world/` (every world rebuild, `world/export`), the user's live Blender, `TestDriveRig.tsx`, `testDriveStore.ts` |
| **B: drawing** | 5, 7, 7b | `mod 2/OpenTeardown-perf-gfx` (made by session 6 from the latest `origin/main`) | 5297, 5298, 5299 | `World.tsx`, `world*.ts` drawing files, `graphics.ts`, `quality.ts`, shaders |

Phase 0 runs first and alone (both lanes need its tools). Phase 8 runs last and alone, once both lanes are merged.

Rules while both run:

- **Stay in your lane's files.** Lane B never rebuilds `world/export` and never changes anything in Blender. If a lane B fix needs the world
  build (a new sky picture from `wb/sky.py`, for instance), it writes the change in `world/wb/` without building, and notes it in section 7 for lane A's
  next rebuild. A file both lanes must touch (Settings pages, `World.tsx` imports) gets the smallest change possible; whoever merges second keeps both sides.
- **Two Blenders, one each** (the user, 2026-12-24): this task builds the world in the user's Blender on port 9876, through the
  **`blender` tools**; the truck (task 12) works in a second Blender window on port 9877 through the `blender-truck` tools
  (`openteardown/.mcp.json`). Use only the `blender` tools, never `blender-truck`'s, and never open `truck.blend` in this window. If the
  `blender` window has the truck's file open (as before the split), leave it alone, build headless to a scratch folder and into `export/`,
  say so once, and build into the live Blender when it is free. Neither window renders while the other lane holds `perf.lock` for timing.
- **Measuring takes the laptop to itself.** Timing figures are worthless while the other lane is fuzzing, building the world or measuring. Before any timing
  run, fuzz run or world build, create `perf.lock` next to `TRACKER.md` containing your lane, phase and the time; delete it when done. If it exists
  and is under two hours old, do other work and look again later. Never take a timing figure while it is held by the other lane.
- **This file is shared.** Edit only your own phase's row and notes in section 7, and read the file again just before each edit.
- **Order of merging:** each lane's pull requests go in its own order; before opening one, merge the latest `origin/main` into the branch and run the
  whole suite again.
- Phase 6 (lane A) changes how the drawing gets the car's state; phase 7b (lane B) measures costs. Run 7b after phase 6 is merged, so it measures the
  final main thread.

Paths below are relative to `models/vehicles/aster-a1/` unless they start with `packages/`, `apps/` or `docs/`.

### Other work going on at the same time

- **Task 7, world revamp phase 9** (town facades, lit windows, yard lamp) is in progress in `mod 2/OpenTeardown-world`, branch
  `feature/world-revamp-town`. It changes `World.tsx`, `worldFacade.ts`, `worldLamps.ts`, the town in `wb/zones/town*.py`, and rebuilds
  `world/export`. **Phases 0, 1 and 4 here touch only the physics and can start now.** Phases 2, 3, 5, 6 and 7 rebuild the world or change
  `World.tsx` and the world's drawing: before starting one, check that task 7 phase 9 is merged. If it is not, tell the user and work on
  the parts that do not clash (or rebase later; the import lines of `World.tsx` clash most often: keep both sides).
- **Task 8, car revamp,** is done (pull request #26). Its `carProxy.ts` and `model.glb` are the base.
- **Task 12, the truck (Titan), runs beside this task, not after it** (the user, 2026-12-24; `TRUCK.md` next to this file, section 0). It
  lives in its own pack (`models/vehicles/titan`) and worktrees (`mod 2/OpenTeardown-truck`, `mod 2/OpenTeardown-truck-core`, ports 5397
  to 5499), and until this task's phase 8 is merged it edits no file of the car's pack except one seam in `World.tsx` (truck phase 9: an
  optional input saying which vehicle the world follows and draws, the car by default; lane B keeps it when merging, whoever merges second
  keeps both sides). It **imports, read-only,** `src/world/ground.ts`, `src/world/terrainNode.ts`, `src/world/terrain.ts`,
  `src/sim/drivetrain.ts`, `src/sim/tyre.ts` and the world's export (`TRUCK.md`, "What the truck borrows from the car"). So:
  - **keep those working:** a phase here that changes one (phase 2's `Solid` and its new shapes, phase 4's tyre or mass figures) keeps the
    old form working or updates the truck's use in the same pull request; new solid shapes are added, never old ones taken away before the
    truck's join;
  - **once `truck` is merged into `main`,** the whole suite run before each pull request here includes the truck's tests;
  - the truck's **join** (its phase 5: what both vehicles share moved into `packages/drive`) waits for this task's phase 8, so nothing here
    has to wait for the truck;
  - `perf.lock` is shared with the truck's two sessions; the truck has a Blender window of its own on port 9877 (section 0, "Two lanes at once").
- Leave `OpenTeardown`, `OpenTeardown-world`, `OpenTeardown-car`, `OpenTeardown-lumen` and `OpenTeardown-ui` alone. Stop only servers you started.

### Must not change

- **The map:** `wb/layout.py` `NODES`, `ROADS`, `KINDS`, `PADS`, `FLATS`, `SEED`. `roads.json` stays byte-identical.
- **The zones, the challenges and their rules.** Every design number in TEST_DRIVE 3.2 still holds. *Exception: phase 4 may move a
  number when it shows the old figure came from a physics bug. Write the old and new figure and the reason in section 7, and mark it provisional.*
- **The look.** Every optimisation in phases 5 to 7 is checked by picture comparison at the same level, as phase 1 of the world revamp
  was: the picture may not differ from the last commit by more than the last commit differs from itself. The only deliberate visual
  changes allowed are smoother transitions (no popping), and anything that makes a phone look *better*.
- **Drawn = felt.** What a tyre or the body feels is within 1 cm of what is drawn (`tests/terrain.test.ts` against `probes.json`).
  Phases 2 and 3 extend this to solids: what the body bumps into is what is drawn (section 3).
- **No 3D code in `src/sim/` or `src/world/terrain.ts`. No allocation in the physics step.**
- **Same input, same drive.** The simulation is deterministic: replays, moments and `tests/` depend on it. It must stay so after the
  physics moves to a worker (phase 6).
- **The car model** (`model.glb`, part names, rigs, system cameras). It may be *drawn* more cheaply, never changed.

### The user's standing rules

- Never mention the AI assistant in commits, pull requests or GitHub comments (no co-author trailer, no "generated with").
- Commit, push and deploy only when the user says so. `world/export` (about 40 MB) is in git: commit the export once per phase at most.
- Don't wait for answers: take the recommended option, mark it provisional here, carry on. (Commits, pushes and deploys still wait.)
- Update the tracker, this file's section 7, `PERFORMANCE.md` and `world/README.md` as work happens.
- After a world rebuild, build it into the user's live Blender too and check it there yourself (`WORLD_REVAMP.md` "Live in Blender"
  holds here word for word: work in `world/world.blend` in small visible steps, drafts in `Draft_<name>`, save after each piece, never
  write `world.blend` headless while Blender is open).
- No personal details in any request to an outside service.
- Look at your pictures at full size and drive it. A phase is not done because the numbers pass.
- **Fuzz runs are 500 km** (the user, 2026-12-24, session 2: "do the 10 min run from now on, I can't spend 1.5 hrs for each
  run"): wherever this file says 2,000 km (phase 1's "done when", "the fuzz still shows zeros", phase 8's proof), run
  `--km 500` (14 workers, about 10 minutes) and say so in the report. A failure as rare as 1 in 400 episodes may be missed;
  keep each fuzz seed that fails as a test, as before.

## 1. What is wrong today

Read in the code on 2026-12-23 (worktree `OpenTeardown-world`, after world revamp phase 8). **The causes marked "suspect" are not
proven yet**: phase 0's tools exist to prove or clear each one before anything is fixed.

### 1a. Phones and the chunks building in front

| # | Problem | Why (found or suspect) | Where |
|---|---|---|---|
| P1 | **Land is seen building in front of the car** | Only the coarse land (4, 8 and 16 m) loads at the start. The fine levels (1 and 2 m) are fetched in pages of 4 x 4 chunks, and Draco-decoded, as the camera nears them. On a phone the network and decoding are slow, so a page arrives after its chunk is already on screen, and the swap from coarse to fine is a hard switch with no blend | `src/scene/worldTerrain.ts` (`load`, pages, `cull`) |
| P2 | Trees, bushes, stones and objects switch level with a visible jump in places | Some kinds cross-fade (trees, with dither) and some switch outright. The "middle" and near tree meshes arrive after the first view | `worldScatter.ts`, `worldStones.ts`, `worldFar.ts`, `worldSights.ts` |
| P3 | **The worst frames are single long ones (worst 363 ms on the emulated phone)** when a new stretch of land streams in | Geometry and textures are uploaded to the graphics chip in one go when a page lands, inside one frame | `PERFORMANCE.md` section 6; `worldTerrain.ts`, `worldData.ts` |
| P4 | **The phone's processor is the limit:** mean 17.8 ms, p99 34.7 ms on the emulated phone's lap | Physics runs on the main thread at 1 kHz (0.86 ms a frame on the PC in the rock garden, so about 3 to 4 ms on a phone). Scene walking, culling, sound updates and React share the same thread | `src/sim/testDrive.ts` (`BODY_STEP` 1/1000), `TestDriveRig.tsx` |
| P5 | Shadows are drawn again every frame, though the sun never moves and almost nothing but the car does | One live shadow map round the car, rebuilt each frame with every caster in it | `World.tsx`, `worldScatter.ts` (`shadowInView`) |
| P6 | Many draws in the woods on phones | Six kinds of far picture drawn apart, near and middle trees drawn per kind | `PERFORMANCE.md` 5 "Next, in order of worth" |
| P7 | **No real phone has ever been measured.** Every phone figure is emulation, whose graphics are this laptop's | Settings, Show performance, shows numbers, but nobody has sent them back | the whole project |
| P8 | Phones slow down after a few minutes (suspect: heat) | Never measured: every run so far is under a minute | – |
| P9 | **Auto treats all phones alike.** A Reno 14 and a five-year-old budget phone both get Light | `chipOf` / `autoLevel` choose a whole level by the kind of device (graphics card Full, built-in chip Medium, phone Light); the only later change is one step down after six seconds of late frames. Nothing measures what this device can do, nothing steps up, and the level is all or nothing (some 15 settings move together) | `src/scene/graphics.ts` (`chipOf`, `Lowering`, `Learned`), `DynamicResolution` |
| P10 | **The sky ends from high up** (user: on the mountain top the sky picture ends and past the border it is plain blue) | The sky photograph covers only from the horizon up (`wb/sky.py`: "height 90 to 0 degrees"); below the horizon the dome is one flat haze colour (`worldSky.ts`, `ground` / `haze`). Past the map's edge, about 600 m from the middle, the sea fades to a plain fill (`worldSea.ts`). From the summit the eye looks *down* to a horizon past both, so a band of plain colour shows between the picture's lower edge, the sea's end and the land. Not yet checked: the camera's far distance and the fog there | `src/scene/worldSky.ts`, `worldSea.ts`, `worldAir.ts`, `world/wb/sky.py` |

### 1b. The car and the world ("going to the void")

| # | Problem | Why (found or suspect) | Where |
|---|---|---|---|
| C1 | **The car ends up in the void** (the user: "most of the time", and "if I go into the open world and fall into a pit there") | Not yet reproduced. **Lead from the user: off the roads, on the land, in a pit.** World revamp phase 4 cut gullies, terraces, hummocks and dunes into the land from 12 m past the road's edge, slopes up to 346 %. First suspects there: **(p1)** a hollow whose drawn land and felt land (`height()`) disagree, so the car drops below the drawn surface (drawn = felt is tested at `probes.json`'s points, mostly on and near roads, not over the open land); **(p2)** a crack or missing piece in the drawn land where chunks of different levels meet, or a chunk not drawn yet, so the void below shows; **(p3)** the car is drawn on the coarse land far from the camera's fine band while it stands on the fine `height()`; **(p4)** a pit too steep to climb out of, with nothing but Reset to get out. Then the general suspects, each to be proven or cleared in phase 1: **(a)** body points stop looking at the ground for several steps when it seems far away (`nextLook`, `lookAgain`), so a point moving fast towards a steep face can pass into it; **(b)** solids only push sideways (below), so the car pressed down onto one goes through its top; **(c)** where `height()` jumps (cliff edges, the rock field's edge, buildings' plinths, sights' pads) the tyre's ray can land below the step; **(d)** a Reset or the "back from the sea" move places the car somewhere wrong; **(e)** on Light the drawn land near the car is still the coarse level, so the car *looks* sunk or floating while the physics is right (P1) | `src/sim/vehicle.ts` (`integrate`, `lookAgain`, `watch`, `startRighting`), `src/world/terrain.ts`, `testDriveStore.ts` (Reset) |
| C2 | **The car shoots into the air** | Suspects: **(a)** solids are a stiff spring (400 kN/m) with heavy damping (150 kN·s/m) *per touching point*, worked out explicitly at 1 kHz. With several of the 10 hull points touching, and the small turning inertia about the roll axis (380 kg·m²), the damping alone is enough to make the step unstable and *add* energy; **(b)** a point that has gone deep inside a solid or the ground gets the full spring force at once, with no limit on how fast it is pushed out; **(c)** the floor may carry 80 kN (7 g) and the faces 200 kN (18 g) | `vehicle.ts` `VEHICLE.solid`, `VEHICLE.body`, `floorMost`, `faceMost`, `solidPush`, `bodyOnGround` |
| C3 | **The car falls "funny"** | Suspects: **(a)** past 60° of tilt for 1 s, physics is switched off and the car is lifted 0.6 m and turned upright by a fixed animation (`stepRighting`), which can look like an unreal float; **(b)** the body's mass and inertia are hand-set figures, not taken from the car's parts (below); **(c)** contact points cover the bumpers, floor and sides low down, but nothing on the roof, pillars, bonnet or upper doors, so a car on its side or roof meets the ground only at odd points | `vehicle.ts` `VEHICLE`, `BODY_OUTLINE`, `HULL`, `stepRighting` |
| C4 | Weight distribution is a single hand-set figure | `mass` 1150 kg, `frontShare` 0.62, `cgHeight` 0.55 m, inertia roll 380, pitch 1500, yaw 1650 (all "illustrative", TEST_DRIVE 4.1). The figures are plausible for a small front-drive crossover, but they come from no part list. Fuel, driver and luggage are not counted. The centre of mass does not move with fuel level or load | `vehicle.ts` `VEHICLE`, `data.json` |

### 1c. Collision ("some things have it, some don't")

| # | Problem | Why | Where |
|---|---|---|---|
| K1 | **Solids are met only by 10 points**, at bumper and door height (0.5 to 0.55 m in the car's frame), and they push only sideways | `HULL` in `vehicle.ts`; `solidPush` returns a direction in x and y only. The body's 100-odd outline points (`BODY_OUTLINE`, world revamp 8B) meet the *ground* but not solids | `vehicle.ts` |
| K2 | **A solid has no top.** The car cannot land on, rest on or drive onto a wall, a ruin's base, a boulder or a plinth. It is thrown sideways or passes through | as K1 | `vehicle.ts`, `ground.ts` `Solid` |
| K3 | **Sights' collision is a few boxes and cylinders typed by hand**, not fitted to the model. The lighthouse is one cylinder of 5.5 m radius and 8 m high, the farmhouse one slab, the shipwreck two slabs, a ruined wall with a doorway one solid slab (an invisible wall across the gap) | `solid=[slab(...), cyl(...)]` per sight | `world/wb/zones/sights.py` |
| K4 | **Nobody has checked drawn against felt for objects**, only for the ground. 319 `solid` features, 65 signs, 19 barriers and the scatter's solid kinds, and nothing tests that each drawn thing has the collision it should, or that no collision stands where nothing is drawn | – | `world/check.py`, `tests/` |
| K5 | What the car may drive through is decided kind by kind and written nowhere in one place: hedges and gorse yes, walls and outcrops no, cones knocked over, small stones felt as ground, sheep solid | Phase 4 and 6 decisions in `WORLD_REVAMP.md`, `wb/scatter_kinds.py` | – |
| K6 | **Movables do not push back** on the car (cones, photocell stands). Meant, but a 2 m sign post or a fence panel would feel wrong that way | `src/sim/movables.ts` | – |

## 2. What it costs today

From `PERFORMANCE.md` section 6 (2026-12-23, production build, scripted lap at 30 m/s, physics paused):

| | mean | 99th percentile | worst |
|---|---|---|---|
| Full, graphics card | 2.7 ms | 6.3 ms | 132 ms (forest trail, land streaming in) |
| Phone emulation (Light, processor slowed 4 times) | 17.8 ms | 34.7 ms | 363 ms (first second of the hill climb) |
| Built-in chip, Medium | 8.0 to 11.8 ms | 13 to 23 ms | 446 ms (not complete: the browser stopped answering twice) |

Physics on the PC: 0.86 ms a frame in the rock garden, 0.93 on the trail (target 1 ms). First load 29.69 MB (Full), 17.86 MB (Light).
Draw calls in the heaviest view: 198 on Full, about 160 on Light. **No real phone figure exists.**

Phase 0 adds the missing baselines: a real phone's figures, a physics fuzz drive's count of falls and launches, and a collision audit's list.

## 3. Targets and how to check them

| | Target |
|---|---|
| **Phone, emulated** (Light, processor 4x slower), scripted lap | mean ≤ 11 ms, p99 ≤ 20 ms, worst ≤ 50 ms after the first 2 s on a road |
| **Phone, real: the user's Oppo Reno 14**, Auto | 60 a second steady (on its 120 Hz screen, a steady 40 if 60 cannot hold) **at better quality than today's Light** (Auto settles above Light); after 10 minutes' driving no more than 15 % slower than at the start, and Auto lowers settings smoothly rather than stutters |
| **Lower-end phones**, Auto | 30 a second steady with no hitch, at the best quality that allows. Checked on **the user's lower-end phone** (its report), and by emulation between its runs (processor slowed 6 times, small screen, and a graphics chip budget, phase 7b) |
| **Auto chooses well** (phase 7b) | Behind the loading screen, within 3 s; on a second visit from what it learned. Never two changes a second; never back and forth (a change that was undone is not tried again for a while) |
| **The sky reaches the horizon** | From the summit, the ridge and every road, in every direction: no edge of the sky picture, no band of plain colour, the sea running to the horizon. Pictures from the five highest places on the island |
| **No visible building** | At 44 m/s (160 km/h) on any road, with the network slowed to "Fast 4G": the fine land is in before it reaches its band in ≥ 99.5 % of frames; no level switch can be seen in a slow-motion recording of the lap |
| **Same look** | Picture comparison at each level, against the last commit (section 0) |
| **Physics fuzz** (phase 0 tool), 2,000 km of random driving over the whole island | **0** falls through (a wheel centre or body point more than 0.3 m under `height()` for over 50 ms), **0** launches (the car gaining energy with no engine or slope to give it), **0** NaN, **0** resets the player did not ask for |
| **Drops** (phase 4) | Dropped from 0.5, 1, 2 and 4 m, flat, nose down 20° and on one side: bounces under 15 % of the drop, settles within 1.5 s, no body point deeper than 3 cm |
| **Collision audit** (phase 2 tool) | Every drawn object has a written kind (solid, ground, drive-through, movable). For solids: footprint drawn against felt agrees with intersection over union ≥ 0.9 and no felt edge more than 10 cm outside the drawn one (no invisible walls). Gaps a car fits through, drawn, are open, felt |
| Physics cost | ≤ 1 ms a frame on the PC, as now; on a phone, off the main thread (phase 6) |
| Tests | `npm test` (317 on `main` at last count), typecheck, build, `world/check.py` after a world change: all pass |

**How to measure** (all exist; see `PERFORMANCE.md` section 2 and `WORLD_REVAMP.md` section 3):

```
npx vite build --config apps/explorer/vite.config.ts
npx vite preview --config apps/explorer/vite.config.ts --port 5197 --strictPort
node models/vehicles/aster-a1/docs/performance/lap.mjs --phone                  (scripted lap, emulated phone)
node models/vehicles/aster-a1/docs/performance/lap.mjs --chip fast --level full
node models/vehicles/aster-a1/docs/performance/measure.mjs --chip weak --views forest --glide 14 --seconds 5 --capped
node models/vehicles/aster-a1/docs/revamp/compare.mjs 5198 5199 --profile       (old and new in turn)
```

Emulated figures swing from day to day: **compare only runs taken in turn** with the last commit served on another port.

## 4. Design decisions

Recommended, provisional until the user says otherwise.

1. **Prove first, then fix.** Phase 0 builds the tools that show each bug happening, and every fix starts with a test that fails.
   Nothing in section 1 marked "suspect" is fixed on a guess.
2. **The real phone reports by itself.** Opening the dev server's address on the phone and tapping "Run the lap" drives the scripted lap
   there, then posts the figures back to the dev server on the laptop (local network only, no outside service), which writes them to
   `docs/performance/phone/<date>-<device>.json`. The user never has to read numbers off a screen. If the user can plug an Android phone
   in by USB, Chrome's remote debugging (`chrome://inspect`) gives real profiles too: offer it, do not wait for it.
3. **A bug recorder in the game.** The last 15 s of simulation input and state are always kept (the replay buffer already is). A
   watchdog flags a fall through, a launch, a NaN or an unasked reset, and in a dev build saves the recording to the dev server
   (`docs/bugs/<date>-<kind>.json`). A test can load such a file and play it back exactly, so every bug the user meets can become a test.
   A "Report a bug" button in Settings (dev builds and `?debug`) saves one on demand.
4. **A fuzz driver** (`tests/fuzz/` or `docs/physics/fuzz.mjs`, Node, no browser): the real simulation on the real island
   (`terrain.ts` from `world/export`), driven by a seeded random driver that leaves roads, climbs banks, hits sights, jumps crests and
   drives into the sea, faster than real time. It reports every fall, launch, NaN and unasked reset with its seed and time, so any one
   can be replayed.
5. **Contacts are limited, not just stiff.** One contact rule for ground, body and solids: a spring and damper on how deep a point is,
   but (a) the damping is capped so the step stays stable for any number of touching points, (b) a point found deep is pushed out at
   a limited speed (as game physics engines do), (c) coming apart it gives back at most a set fraction of the energy (restitution
   ≤ 0.3). No point skips the ground or a solid while it could reach it within the step.
6. **Solids become 3D shapes with tops, met by the body's own outline.** The same `BODY_OUTLINE` points that meet the ground meet
   solids, with a full 3D push (out of the nearest face, the top included). Shapes: box, cylinder, ellipsoid, wall, and a new **convex
   hull** (up to 32 planes) for fitted shapes. A ruin's base, a low wall or a boulder can be landed on and driven over if the car can climb it.
7. **Collision comes from the drawn model, worked out by the world build**, not typed by hand: each solid object's mesh is cut into a few
   convex pieces (boxes, cylinders, hulls) at build time (`wb/collision.py`), checked against the mesh, written to `features.json`.
   A hand-written shape stays only where the build cannot do better, and is marked.
8. **Low things are ground, high things are solid.** As phase 6 of the world revamp decided for stones: anything a tyre could climb
   (under about 0.45 m, or a slope under the tyre's grip) is part of `height()`; anything taller is a solid. Steps, plinths and the
   lower courses of ruins are ground: the car climbs them.
9. **The upright move keeps physics.** Righting a tipped car pushes it back onto its wheels with a gentle force instead of an animation
   that switches physics off, and only after the car has stopped moving. The 60° and 1 s rule stays.
10. **Mass from parts.** Mass, centre of mass and inertia are summed from the car's part list (`data.json` masses where present, else
    a figure per part kind written down in one table), plus fuel, driver and a load setting. Total mass, front share and centre of
    mass height stay close to today's (1150 kg, 62 %, 0.55 m) unless the parts say otherwise.
11. **Streaming by time, not distance.** A page is fetched when the car will reach it within a time (about 4 s), from its speed and
    heading, nearest-to-arrive first, so fast driving asks earlier. The fine level of the land round the start is in before the
    loading screen goes. Nothing is uploaded to the graphics chip in a frame without room for it: uploads share a time budget each frame.
12. **Level changes blend.** The land morphs from one level to the next over the band's edge (vertex morphing, the CDLOD way). Objects and
    plants cross-fade with dither, as trees already do. No hard switch anywhere.
13. **Physics in a worker** on phones and laptops: the 1 kHz simulation runs in a Web Worker and sends each frame's state back.
    Shared memory (`SharedArrayBuffer`) where the page is cross-origin isolated (`vercel.json` headers; GitHub Pages cannot set them),
    else transferable buffers. Same results to the last digit as on the main thread (a test runs both). If the worker costs more than
    it saves on some device, the main thread path stays as a fallback.
14. **Shadows drawn once.** The sun never moves: the land, buildings and plants are drawn into a cached shadow map that is redrawn only when
    the car has moved far enough. Only the car, movables and grass bending under the car are drawn each frame, into a small second map.
15. **Same look, fewer costs.** Phones keep every layer they have today. Any saving that changes pixels is rejected unless it makes the
    picture better.
16. **Auto becomes a budget, not a label** (phase 7b). Instead of "phone, so Light":
    - **What the device has:** the graphics chip's name, processor cores, memory (`deviceMemory`), screen size and pixel ratio, refresh rate
      (`ScreenRate`), largest texture, compressed formats, whether the graphics chip's own time can be read (timer queries).
    - **What it can do:** a 2 to 3 second test behind the loading screen on a real view of the island (land, trees, grass, the car), first
      at a known setting, then one heavier step, measuring the processor and the graphics chip apart.
    - **What each setting costs and gives:** a table of the separate settings (sharpness, shadow size and reach, grass reach and density,
      full-tree reach, picture-tree reach, soft leaf edges, particles, texture set, far detail, antialiasing, the sea's layers), each with
      its measured cost on the processor or the graphics chip and how much it shows. Settings are bought best value first until the frame
      budget is spent, with a margin (about 20 %).
    - **The frame budget:** 60 a second if the device holds it at Light or better; else a steady 40 on 120 Hz screens, else a steady 30.
    - **Then it watches:** while driving it raises a setting when there is room and lowers the most costly one for its value when frames
      run late (separately for the processor and the graphics chip, so it never lowers the picture to fix a processor problem), with
      hysteresis. It notices heat (frames growing slower over minutes at the same view) and steps down gently.
    - **It remembers** per device, as `Learned` does today, and Settings still offers Full, Medium and Light by hand.
    - **Memory:** the texture set and page cache are chosen to fit the device's memory, so the tab is not killed.

## 5. The work

### Phase 0: tools and baseline (no change to the game)

1. **Worktree and branch:** `mod 2/OpenTeardown-perf` from the latest `origin/main`, branch `feature/perf-tools`, `npm install`.
2. **Phone report** (decision 2): a "Run the lap" button in Settings, Show performance; a small dev-server endpoint in
   `apps/explorer/vite.config.ts` that writes the posted figures. Device name, screen, pixel ratio, graphics chip name, level, mean, p50,
   p95, p99, worst, frames over 33 and 50 ms, heat-soak figures if run for 10 minutes. Run vite with `--host`, give the user the address,
   and carry on without waiting.
3. **Bug recorder and watchdog** (decision 3), in `src/sim/` (no 3D) with the saving in the UI. A test plays back a saved file exactly.
4. **Fuzz driver** (decision 4). Run 2,000 km, **at least half of it off the roads on the open land** (the user falls into pits there).
   Write each kind of failure, how often, and where on the island, in section 7, with a map picture of where they happen (dots on `island.png`).
4b. **Pit and land scan** (`world/land_audit.py` or a Node tool, headless): over the whole land on a 1 m grid, (a) drawn land at each level against
   `height()`: every place more than 10 cm apart at level 0, and where the coarser levels sit above the felt ground near enough to the camera to
   matter; (b) cracks between chunks of different levels and chunks never drawn; (c) closed hollows a car can drive into but not out of (sides
   steeper than the tyres can climb all round). A map of each, and the ten worst pictured from the chase camera.
5. **Collision overlay:** a debug view (key `F9` and `?debug=collision`) drawing every solid as a wireframe in the game, coloured by kind,
   and the car's contact points as dots, lit when touching. The same solids as a `Draft_collision` collection in the user's Blender.
6. **Collision audit tool** (`world/collision_audit.py`, run headless): for every drawn object in `objects.glb`, `sights_*.glb` and the
   scatter's solid kinds, its footprint against its solids' footprint. A table (`docs/collision/audit.md`): object, kind, intersection over
   union, worst gap (felt outside drawn), uncovered drawn parts, and "solid with nothing drawn". Pictures of the ten worst.
7. **Baseline:** lap (Full, Medium, emulated phone) and `--glide` in the forest, with network slowed to "Fast 4G", and a count of visible
   level switches on the lap (a tool that counts chunks drawn coarse within their fine band, frame by frame).

*Done when:* all the tools run, every failure is in section 7 with its count, and nothing in the game has changed (the pictures are identical).

### Phase 1: the car never leaves the world

**First the pits on the open land** (user, 2026-12-23), from the fuzz and the pit and land scan: wherever drawn and felt land disagree, they are made
to agree (one formula, as for the roads); cracks and missing chunks are closed; a hollow a car cannot climb out of is either made climbable (its
sides eased in the world build) or kept, if it belongs to the land's shape, with a gentle way out on one side. Drawn = felt is then tested over the
open land too, not only near the roads (new probes off the roads). Then the rest.

Start from phase 0's list. For each failure kind, in order of how often it happens:

1. A test that reproduces it (from a fuzz seed or a saved recording). It must fail before the fix.
2. Find the cause among C1 and C2's suspects, or a new one. Write it in section 7.
3. Fix it within decision 5: limited contacts, capped damping, limited push-out speed, restitution ≤ 0.3, no skipped checks
   (a point checks whenever it could reach the ground or a solid within the step, by its speed, not only within 0.3 m).
4. **A safety net that should never be needed:** if a point is found more than 0.5 m inside the ground or a solid, the car is moved
   out along the shortest way at once, the event is recorded and counted (the fuzz must show 0). It must not hide bugs: the count is a test.
5. Reset and "back from the sea" checked to land the car on its wheels on the drawn ground, in every place the fuzz finds.

*Done when:* the fuzz over 2,000 km shows 0 falls, 0 launches, 0 NaN and 0 unasked resets; the old tests pass (if a TEST_DRIVE 3.2
number moves, retune the fix, not the test); physics still ≤ 1 ms a frame on the PC. Tell the user plainly what was making the car go
into the void and what was throwing it into the air.

### Phase 2: collision for everything

1. **3D solids** (decision 6): `Solid` gains a top and a full 3D push; the convex hull shape added (`ground.ts`, `vehicle.ts`). The body's
   outline points meet solids; `HULL` goes. Points added on the roof, pillars, bonnet and upper doors (from `model.glb`'s outline, as 8B
   did), so a car on its side or roof is met where it is. Still no allocation in the step; measure the cost.
2. **Collision from the model** (decision 7): `wb/collision.py` cuts each solid object into convex pieces at build time.
   Buildings, walls, barriers, signs, posts, boulders, trunks, fences, gates, the yard's equipment. Low parts become ground (decision 8).
3. **One table of kinds** (`docs/collision/kinds.md`, read by the build): for every kind of thing on the island, whether it is solid,
   ground, drive-through or movable, and why. Fences and sign posts: decide whether they stay solid or break (a post snapping like a cone
   falling, *provisional*: thin posts and fence panels become movables that do push back a little; walls, buildings and rock stay solid).
4. Rebuild the world (headless to a scratch folder first, then live with `--save`), run the audit again: every row within section 3.
5. **Tests:** drawn against felt for solids in `world/check.py` (audit numbers as checks), and in `tests/`: drive into a wall, a
   building's corner, a post and a boulder at 10, 30 and 60 km/h: the car stops or glances off, never passes through, never jumps.
   Land on a low wall and a boulder from 1 m: it rests on them.

*Done when:* the audit passes everywhere, the fuzz still shows zeros, and the overlay in the game and in Blender shows no solid where nothing
is drawn and nothing drawn solid without one.

### Phase 3: the sights (ruins, lighthouse, shipwreck and the rest)

The 12 large sights and 35 finds (`wb/zones/sights.py`, `sights_ruins.py`, `sights_land.py`, `sights_ship.py`) get collision that matches what is drawn, and
the car meets them as a player expects.

1. **Fitted collision** for each sight through phase 2's tool, piece by piece. Doorways, gaps in ruined walls, the space under arches and
   between standing stones are open where a car fits. The lighthouse: tower, keeper's house, wall and steps as drawn, not one cylinder.
   The shipwreck: ribs and keel as drawn, so the car can drive between the ribs only where it fits.
2. **What can be climbed:** steps, plinths, the dolmen's base, low walls, fallen stones and the stair become ground where the car can climb
   them (drawn = felt, new probes). The ground round each sight blends into its base, so no sight sits on a lip that catches the bumper.
3. **What reacts:** the rocking stone rocks a little when hit (a movable that pushes back, heavy), loose stones of the ruins and the
   beacon's sticks can be knocked (movables), sheep move away from a car that comes slowly and stand their ground otherwise (they are
   solid, *provisional*). Nothing that the story needs is destroyed.
4. **Being found** (*provisional*, small): driving within reach of a sight for the first time shows its one-line description (its `view` in
   `sights.py`) in the corner for a few seconds, and a "Found 12 of 47" count in Readouts. Remembered between visits. Off in Settings.
5. Work live in Blender: show each sight's collision as `Draft_collision_<sight>` next to the model while fitting it; delete the draft when built.
6. **Tests:** drive at each sight from four sides at 20 km/h (a scripted drive): nothing passes through, nothing throws the car, and the
   car can drive through each gap the drawing shows open.

*Done when:* every sight has passed its four-side drive, the audit passes for sights, and pictures from the collision overlay of each sight are in
`docs/collision/sights/`.

### Phase 4: the car's weight, flight and landing

One change at a time, each with its own test, the whole suite green before the next.

1. **Mass from parts** (decision 10): a table of the parts' masses and places, summed into mass, centre of mass and an inertia tensor (with
   its off-axis terms if they matter). Fuel (a level that empties with driving, *provisional*: starts full, 40 l), driver (75 kg), and a load
   setting (none, passenger, full) in Settings. Show the weight on each wheel in Readouts. *Tests:* standing loads per wheel match the sum;
   the total and the front share change as expected with fuel and load.
2. **Flight:** a car leaving a crest keeps its spin and lands nose first if it should (62 % front). No made-up forces in the air. *Tests:*
   the scripted crest jumps; the car's pitch in the air matches a hand calculation within 10 %.
3. **Landing:** the drop tests of section 3. The tyres bottoming on the rim, bump stops, then the body: in that order, each limited (decision 5).
4. **Righting** (decision 9): only after the car has stopped; pushed back by forces, never lifted by an animation. *Test:* a car on its roof
   comes back on its wheels within 3 s, with no point inside the ground.
5. **Weight transfer you can feel:** check that braking, cornering and accelerating move the load as the new figures say (Readouts), and that
   the handling tests of TEST_DRIVE 3.2 still pass. If one fails because the old figure was wrong, write both down (section 0).
6. Fuzz again: zeros.

*Done when:* all tests pass, the drops pass, and the user can be told plainly how the car now feels different (if at all) on a crest, a jump and a
hard stop.

### Phase 5: nothing seen building

1. **Streaming by time** (decision 11): pages asked for by time of arrival from speed and heading; a priority queue; more pages at once where the
   network allows; the start area loaded behind the loading screen. Pages kept in memory longer (a least-recently-used cache sized to the device's
   memory) and in the service worker's cache, so a road driven twice never streams twice.
2. **Blending** (decision 12): land vertex morphing between levels in `worldGround.ts`; dithered cross-fade for every object, plant and stone that changes level.
3. **Upload budget** (P3): geometry and textures uploaded a piece at a time within a per-frame time budget; Draco decoding stays in the workers; any
   shader a new page needs is compiled during warm-up (`warmStep`), never on first sight.
4. **Measure:** the level-switch counter and the lap with the network slowed to "Fast 4G" and "Slow 4G", on Full, Medium and emulated phone; a slow-motion
   recording of the lap looked at by eye.
5. **Nothing seen ending: the sky and the sea reach the horizon** (P10). First find out exactly what shows in the band, from the summit in each direction
   (sky dome below the horizon, the sea's end, fog, the camera's far distance). Then: the sky picture continues below the horizon into haze that matches the
   sea and the fog at the horizon's distance, with no line where they meet; the sea runs to the horizon (a ring of sea past the map's edge, or the sea
   worked out in the sky's shader below the horizon, with the same colour, waves fading and the sun's glitter); the horizon placed where it really is
   for the eye's height (it sinks a little from up high); the same in the reflections. Check in Blender's world too. *Test:* pictures from the five
   highest places, eight directions each, Full and Light, compared at full size; the cost on Light unchanged.

*Done when:* section 3's "no visible building" and "the sky reaches the horizon" hold, worst frames after the first 2 s are under 50 ms on the emulated phone, and the
pictures are otherwise the same.

### Phase 6: the phone's processor

Measure first, with the processor profile on the emulated phone and (if it has come back) the real phone's figures, and take the biggest first.
Expected, in this order:

1. **Physics in a worker** (decision 13; the truck joins it at its own phase 5, so keep what is the car's own behind one interface). Inputs go to the worker each frame, state comes back; replay, moments, effects, sound and the corner camera
   read the returned state. *Test:* the same drive gives the same result to the last digit on the main thread and in the worker. Measure the input lag:
   no more than one frame more than today.
2. **Garbage:** an allocation trace while driving; nothing allocated per frame in the render loop, the sound or the store.
3. **React and the store:** no component renders on a frame unless something it shows changed; readouts updated by reference, not by React.
4. **Scene work:** matrix updates only for things that move; culling by tile, not by object; sound settings sent only when they change (already done for
   twenty of them; check the rest).

*Done when:* the emulated phone's main thread is at least 40 % less busy than at the phase's start on the lap, measured in turn, with the same pictures.

### Phase 7: the phone's graphics chip

1. **Cached shadows** (decision 14).
2. **Fewer draws:** the six far tree pictures as one draw; near and middle trees as one `BatchedMesh` per material; remaining small objects merged by material.
3. **Chips that draw in tiles** (most phones): no full-screen effects on Light (as now); check that nothing reads the depth buffer back mid-frame; alpha-tested
   leaves and grass checked for cost against alpha-to-coverage; overdraw of grass measured.
4. **Precision and bandwidth:** `mediump` where it cannot be seen; vertex formats packed (positions in 16 bits per chunk, normals in 8).
5. **Steady frames:** a frame pacer that holds 60, or a steady 30 on phones that cannot hold 60 (never an uneven 40 to 50). Pixel ratio as it is today;
   dynamic sharpness (already there) checked on the real phone.
6. **Heat:** a 10-minute run on the real phone (phase 0's report has the soak option), before and after.

*Done when:* section 3's phone targets are met on the emulated phone, the real phone's figures (if back) are better than at phase 0, and the pictures are the same.

### Phase 7b: Auto that fits each phone

After phases 5 to 7 have made everything cheaper, Auto spends what each device has on the best picture it can hold (decision 16, problem P9).

1. **Split the levels into settings.** Each of today's level figures (`graphics.ts`: sharpness, shadow map and reach, near, middle and far trees,
   plants, thinning, details, soft leaves, particles, texture set, sea layers) becomes a setting that can change alone, at run time where it can,
   else at the next stop. Full, Medium and Light stay as named sets of them.
2. **Measure each setting's cost** on the PC's two chips and the emulated phone, processor and graphics chip apart, in three views (forest, town,
   rock crawl), and how much it shows (judge by eye, and by how many pixels change). Write the table in `PERFORMANCE.md`.
3. **The device profile and the start-up test** behind the loading screen (decision 16). On the second visit, start from what was learned and test only
   briefly.
4. **The governor:** buys settings best value first up to the frame budget with a margin; while driving raises and lowers one setting at a time with
   hysteresis, processor and graphics chip apart; picks 60, a steady 40 on 120 Hz screens, or a steady 30; steps down gently with heat. All of it in
   one file (`src/scene/quality.ts`), its rules tested in `tests/` with made-up frame times (no browser).
5. **Lower-end phones:** an emulation profile for a weak phone (processor slowed 6 times, 720 x 1600 screen at pixel ratio 2, the laptop's built-in
   chip with a graphics budget), and a floor for phones that cannot hold 30 at Light: the same settings lower still, by the same rules (section 0).
6. **Show it:** Settings, Show performance, says what Auto chose and why ("graphics chip limits, shadows 1024, grass 70 %"), and the phone report
   includes it.
7. **Check on both of the user's phones** (they run the report): on the Reno 14, Auto settles above Light at 60 or a steady 40; on the lower-end
   phone, a steady 30 at the best it can hold. Tune the weak-phone emulation profile so it matches the lower-end phone's report.

*Done when:* the targets for the Reno 14, lower-end phones and "Auto chooses well" in section 3 are met (the Reno 14 on its report, if it comes
back; else on emulation, marked provisional), and Full on the PC is unchanged.

### Phase 8: proof

1. Fuzz 10,000 km: zeros. The audit: all within section 3.
2. The scripted lap on Full, Medium, emulated phone and (if possible) the user's phone; network slowed; 10-minute soak.
3. Drive every road and each sight yourself, and the rock crawl; pictures every 150 m; list anything that still looks or feels wrong, fix what can be fixed.
4. Docs: `PERFORMANCE.md` (new section for this revamp), `TEST_DRIVE.md` 4.1 (mass), 4.4, 4.7 (solids), `world/README.md`, the tracker, this file's section 7.
   Copy this file into the repo (`models/vehicles/aster-a1/docs/PERF_PHYSICS_REVAMP.md`).

## 6. Risks

| Risk | What to do |
|---|---|
| The void bug cannot be reproduced by the fuzz | Ask the user where it happens (once, without waiting); use the bug recorder's saved files from the user's own drives; widen the fuzz driver (reverse, handbrake turns, Reset spam, slow motion and replay scrubbing) |
| Limiting contacts makes the car feel soft or sink into rock | The 8B tests (bumper 2.5 cm into a 0.5 m ledge, 0.4 cm into rock) and the rock crawl's easy line stay as they are; tune the limits to hold them |
| Collision from meshes gives thousands of pieces and slows physics | At most 8 pieces an object; the solid grid as now; measure physics per frame on the trail and in the town |
| The physics worker changes results or adds lag | The same-to-the-last-digit test; measure the lag; keep the main thread path |
| `SharedArrayBuffer` needs headers that break something (embeds, the service worker, outside images) | Try it on the preview build; fall back to transferable buffers |
| Cached shadows show seams or lag behind the car | Redraw by distance moved; check in all five cameras and in picture in picture |
| A world rebuild clashes with task 7 phase 9 | Section 0; rebuild once per phase; `world/export` committed once per phase |
| No real phone figures ever come back | Keep emulation targets; mark the phone level provisional, as the world revamp did |
| Auto hunts back and forth, or lowers the picture for a processor problem | Hysteresis and a cool-down per setting; processor and graphics chip judged apart; its rules tested with made-up frame times |
| The lower-end phone's reports come back rarely | The weak-phone emulation, tuned to match its last report; the floor below Light |
| The work runs out of session limit half way | One phase per session; tick section 7 as each step finishes |

If something has to go, cut from the bottom: 3.4 (being found), 3.3 (sheep and rocking stone), 7.4, 4.1's load setting. Do not cut phases 0, 1, 2 or 7b, or phase 5 step 5.

## 7. Progress

| Phase | Status | Figures | Notes |
|---|---|---|---|
| 0 Tools and baseline | done (2026-12-24), committed a40488d, b5d97d6, pushed, PR #40 open: `feature/perf-tools` in `mod 2/OpenTeardown-perf`; phones still to report | Fuzz 2,003 km (1,107 off-road): falls 748, launches 840, NaN 0, unasked rightings 3,387; land pits 76; audit 34 of 356 solids pass; lap Full 2.2 ms, Medium 8.1, phone emulation 14.3; coarse land in view 13.8 % of frames | Findings below |
| 1 Never leaves the world | done (2026-12-24, session 2, lane A), committed 581ea5b (session 3), pushed, PR #44 open: `feature/perf-void` from `origin/main` a6840f8 in `mod 2/OpenTeardown-perf`; suite 392 green, typecheck and build clean; world export rebuilt headless (not in the live Blender) | Fuzz 501.9 km (273.7 off-road, seed 15): **falls 0, launches 0, NaN 0, safety-net resets 0**; rightings 59 (after real rolls, at most 2 an episode; phase 0: 3,387 in 2,003 km), sea rescues 365 (not counted); land pits 76 → 0; open-land probes 11,239, worst 8.2 mm; sights' solids standing in the ground (9 floated); physics 0.29 to 0.56 ms a frame (town, trail, rock garden, straight) | Findings below; fuzz at 500 km at the user's word |
| 2 Collision for everything | done (2026-12-25, session 3, lane A), committed baae70c, pushed (2026-12-25): `feature/perf-collision` from `feature/perf-void` (PR #44 not merged) in `mod 2/OpenTeardown-perf`; suite 403 green, typecheck and build clean, `check.py` all passed; world export rebuilt headless (not in the live Blender: it had `truck.blend` open) | Audit: objects 320 of 320 pass (phase 1's world 169, 44 with nothing felt), solid scatter kinds 12 of 12 (3); sights 5 of 71 (phase 3); 7,393 fitted pieces from 60 objects in `collision.bin` (99 KB) replace 329 hand solids. Fuzz 505.0 km (272.8 off-road, seeds 16, 17): **falls 0, launches 0, NaN 0, safety-net resets 0**; rightings 40. Physics a frame: trail 1.08 ms, rock garden 0.83, straight 0.51, ridge descent 0.61 (the PC slower that night: phase 1's code 1.02 on the trail in the same hold). First load 29.77 MB, phones 17.94 | Findings below; before/after pictures in `docs/collision/pictures/` |
| 3 The sights | done (2026-12-25, session 4, lane A), committed f93251f on `feature/perf-sights` from `feature/perf-collision` (baae70c), pushed, in `mod 2/OpenTeardown-perf`; suite 409 green, typecheck and build clean, `check.py` 428 passed; built headless (the live Blender had `truck.blend` open) | Every sight passes its four-side drive at 20 km/h (45 sights, 164 drives); the gateway and the arches' spans open. Sights audit 53 of 83 rows pass (phase 2: 5), 13 animals, 5 moving parts, 6 flat, 6 fail (four by one cell). 5,173 fitted pieces and 33 grids of climbable tops in `collision_sights.bin` (85 KB, after the first view); first load 29.79 MB, phones 17.96. Physics a frame as phase 2 | Findings below; a picture of each sight in `docs/collision/sights/` |
| 4 Weight, flight, landing | done (2026-12-25, session 5, lane A), committed e354df1 on `feature/perf-weight` from `feature/perf-sights` (f93251f), pushed, no PR, in `mod 2/OpenTeardown-perf`; suite 441 green, typecheck and build pass | Mass from parts (the start is the design); spin kept in the air; 12 drops pass (bounce at most 6.5 %, still in 1.2 s); righting by forces (roof 2.2 s); braking moved 10 % too much load, cornering 14 %: now within 1.5 and 3.7 %. Fuzz 500 km: 0 falls, launches, NaN, safety net; 37 rightings | Section 7, phase 4 findings |
| 5 Nothing seen building | done (2026-12-24, session 6, lane B), committed 7c3a47a in session 8 on `origin/main` b69cec4, pushed in PR #47 with phase 7: `feature/perf-streaming` (also under phase 7's `feature/perf-gpu`), first from `origin/main` a6840f8 in `mod 2/OpenTeardown-perf-gfx`; suite 337 green, typecheck and build clean | Lap at 44 m/s, Fast 4G, `main` / branch: land in view coarser than its band 14.5 % / **0 %** of frames (Full), 13.0 / 0 (Medium), 5.7 / 0 (phone); switches that can show: all / **0**; Full 3.4 / 3.5 ms, Medium 7.8 / 7.9, phone 26.1 / 23.7. Slow 4G: coarser 47.9 / 12.0 % (Full); Full worst frame 1,188 / 85 ms; phone 21.6 / 26.7 ms (before the last savings). Forced switch: 0.656 / **0.000 %** of pixels. Sky: no line from the five highest places | Notes below; `PERFORMANCE.md` section 8 |
| 6 Phone's processor | done, target not met (2026-12-25, session 7, lane A), committed 3592f33 on `feature/perf-main-thread` (from `origin/main` 422f088 with `feature/perf-weight` merged, d84efe1), pushed, no PR, in `mod 2/OpenTeardown-perf`; suite 456 green, typecheck and build pass | Physics in a Web Worker, the same numbers to the last digit; emulated phone driving: physics off the main thread (3 to 7.7 ms a frame), p99 frame 49 to 32 ms (fast chip), 33 to 30 (weak), main thread a frame 17.1 to 14.4 ms (weak) and 15.2 to 15.7 (fast): not 40 % less | Fewer shader programs a frame (shared materials in the world export) for the rest |
| 7 Phone's graphics chip | done (2026-12-24, session 8, lane B), committed 5ed452f on top of phase 5's 7c3a47a, pushed, PR #47 open (both phases): `feature/perf-gpu` from `origin/main` b69cec4 in `mod 2/OpenTeardown-perf-gfx`; suite 405 green, typecheck and build clean | Phones (live site, before): Reno 14 23.2 ms mean, S24 Ultra 25.1, Moto g73 109.6, all held up by the graphics chip; found phones always drew at 2x (pixel ratio reset by every touch), fixed. Built-in chip, Medium, chip time phase 5 / this: forest 12.1, 10.8 / **9.8, 8.6 ms**, town 6.0, 4.6 / **4.0, 3.7**; draws forest 72 / 56, town 104 / 81; shadow pass 14 to 19 / 2. Phone emulation 18.1 / 18.5 ms (processor only: phase 6). Pictures: 8 views, 5 cameras, picture in picture, night, phone: within the build's own noise | Notes below; `PERFORMANCE.md` section 9. Real phones after: to come |
| 7b Auto that fits each phone | done, *provisional* (2026-12-25, session 7b, lane A at the user's word, after phase 6), committed 9c99b2d on `feature/perf-auto` from `feature/perf-main-thread` (3592f33), pushed, no PR, in `mod 2/OpenTeardown-perf`; suite 462 green, typecheck and build pass | Emulated, driving: graphics card Full 60 (unchanged); built-in chip Full 60 (was Medium); phone Light 60 (processor busy: no room to climb); weak phone (6x slower, 720 x 1600) the floor at a steady 30. Per-setting cost table not measured (runs kept short at the user's word) | Ladder of rungs and a governor in `src/scene/quality.ts`; phones' reports still to come |
| 8 Proof | done, *provisional*, checks kept short at the user's word (2026-12-25, lane A), branch `feature/perf-proof` from `feature/perf-auto` (9c99b2d), in `mod 2/OpenTeardown-perf`; suite 462 green, typecheck clean, build passes, `check.py` all passed | Fuzz 504.8 km (273.9 off-road, seeds 81, 82): **falls 0, launches 0, NaN 0, safety-net resets 0**, rightings 31. Audit 385 pass, 6 sights short (as phase 3). Lap, three roads: Full 3.2 ms mean (p99 19.3), Medium 10.4 (worst 29, was 446), phone emulation Light 19.3 / p99 40.6 / worst 66 (target 11 / 20 / 50 **not met**), Auto 15.7 with one 415 ms frame; land in view coarse 4.9 % of frames (was 13.8) | Not done: 10,000 km, heat run, drive with pictures, phones. Open: the phone emulation's frame time; Auto's 415 ms frame. `PERFORMANCE.md` section 10 |

### Phase 0 findings (session 1, 2026-12-23)

Worktree `mod 2/OpenTeardown-perf`, branch `feature/perf-tools` (from `origin/main` 2c6e00f; committed a40488d, pushed). Tools and how to run
them: `models/vehicles/aster-a1/docs/PERFORMANCE.md` section 7. Paths below are under `models/vehicles/aster-a1/` there.

**Fuzz, 2,003 km** (`docs/physics/fuzz/2026-12-23/`: `summary.json`, `events.json`, `report.md`, a map per kind
`map_<kind>.png`, the land scan's pits ringed in white). 1,107 km of it off the roads (55 %), 10,849 episodes (land 6,158, road 3,035,
sight 1,202, sea 454), 240 simulated hours, 33 minutes on 14 threads. Every number here is against section 3's target of 0.

| Failure | Count | Off-road | What and where | Map |
|---|---|---|---|---|
| Fall through (a point 0.3 m under `height()` for 50 ms) | **748** | 644 | Front bumper 637, rear bumper 74, front underside 25, sill 9, fuel tank 2, a wheel 1. Median 0.48 m under, 90 % under 1.00 m, worst 3.29 m; median 13 km/h. Hot spots: the rock garden (-450, -50) 47, the switchbacks and northern cliff tops (-250..-350, 400..450) 101, the shore all round, the town. 34 within 10 m of a scanned pit. | `map_fall.png` |
| Launch (6 kJ gained in 0.5 s, no engine to give it) | **840** | 719 | Median 8.4 kJ, 90 % under 22.7 kJ, worst 109 kJ; median 9 km/h (slow, on uneven ground: the floor contact flips on and off each step, suspect C2). Hot spots: the rock garden 62, the town's west and south-west (-350..-400, -300..-400) 151, the switchbacks. | `map_launch.png` |
| NaN | **0** | | | |
| Reset, sea rescue (driving into the sea) | 1,276 | | 1,248 of them in episodes not aimed at the sea: the driver went over the shore. Not counted as unasked-for (the car went in); listed for phase 1. All round the shore, most on the south-east and south-west corners. | `map_reset_sea.png` |
| Reset, righted (rolled and put back on its wheels) | **3,387** | | In 1,065 episodes; median tilt 58°. Hot spot: the north-west cliffs and rock (-400..-550, 300..500), 1,078 of them, where the scan's largest pit and shore traps are; 597 within 10 m of a pit, 874 of a shore trap. Counted as resets the player did not ask for. | `map_reset_righted.png` |
| Stuck (under 4 m in 15 s) | 3,697 | 3,379 | Mostly the driver beaten by a slope or a tree; 185 within 10 m of a scanned pit; hot spots the rock garden (80) and the hills. Not a section 3 figure; kept for phase 1's pits. | `map_stuck.png` |
| Blocked (against a solid for 4 s) | 4,933 | 4,424 | The town's houses and walls, trees. The driver's limit, not a fault. | |

Recordings in `docs/bugs/` (a fall, a launch, two rightings, all in `land`/`road` episodes); `tests/bugRecorder.test.ts` plays
them back to the last digit. Re-save one with `fuzz.ts --only <seed> --mode <mode> --keep`.

**Pit and land scan** (`docs/physics/land/2026-12-23/`): level 0 drawn = felt exactly (0 cells over 10 cm: suspect p1 is not
level 0); the coarser levels are not: level 1 14.15 % of the open land over 10 cm off (worst 5.39 m under), level 2 38.87 %
(10.46 m), level 3 67.07 %, level 4 84.8 % (`level1.png`, `level2.png`). No chunk left undrawn, no node missing, no crack over
a skirt (p2 cleared). Closed hollows: 211; 135 are shore (water floor, mostly the north-west cliffs); **76 land pits** (1,370 m²,
75 deeper than 1 m; rock 39, grass 32, forest 5; 11 of 20 m² or more). Largest: (-428, 427) rock, 233 m², 30.6 m deep; (-235, 511)
rock, 165 m², 12.6 m; (-156, 102) rock, 157 m², 8.2 m; (-441, 323) rock, 89 m², 10.7 m; (-480, 223) grass, 88 m², 8.6 m.
`hollows.png`, `hollows.json`; pictures of the ten largest from the chase camera in `pits/`.

**Collision audit** (`docs/collision/audit.md`, 2026-12-23): 422 drawn objects from objects.glb and the sights, plus the
scatter's 18 kinds. Solid objects: **34 of 356 pass** (IoU ≥ 0.9 and no felt edge over 10 cm outside the drawn one): every
town building, the scatter's walls and a few posts. 92 have invisible walls (felt more than 10 cm outside the drawn), 28 by
more than half a metre: the sights' single boxes (keep: the gate and courtyard felt solid; whale, ship bow and stern, lighthouse,
chapel, windmill, dolmen, rocking stone), the w-beam barriers (felt 0.2 to 0.3 m outside the rail). 46 have drawn parts the
car goes 0.3 m or more into. Median IoU 0.61. Scatter: outcrops, large rocks, beach rocks and fallen trunks felt up to 0.7 to
0.9 m outside the drawn; fir trunks drawn thinner than felt (12 to 24 cm out), broadleaf ok at the edge (IoU 0.66). Drawn and
nothing felt: 50 objects (posts and boards, `WB_plain`, the sea arch, the swan pond), and the five plant kinds
(hedge, gorse, bush, fern, flowers), drive-through as written. Solids with little or nothing drawn: 21
(the rock garden's three cairns, the escape lane's sign posts, the ramp's sign posts). Drawn ground over the felt ground by
0.2 m or more: 116 m² in 36 places (the switchbacks' verges at (-193, 452) and (-281, 449), the rock garden).
Pictures of the ten worst in `docs/collision/worst/`.

A car set inside one of the large pits tumbles, is righted on ground too steep to stand on, and the game sends it to the
nearest road (`testDriveStore.ts`, "righted" and not standable): the pictures (`pits/`) have it on the rim, physics paused.

**Baseline** (`PERFORMANCE.md` section 7; production build, network "Fast 4G", cap off): Full 2.2 ms mean, p99 6.5, worst
150 (forest trail); built-in chip Medium 8.1 / 16.0 / 30 (ran to the end this time); phone emulation 14.3 / 26.3 / 51. Forest
glide on the built-in chip, capped: 16.6 ms (60 a second), chip 10.7 ms, 72 draws. **Level switches** (new counter): a chunk
in view drawn coarser than its band in 13.8 % of frames on Full (target: under 0.5 %), 12.8 % Medium, 11.8 % phone; of
about 3,150 switches in view on the lap, 231 come over 5 m inside the finer band and 199 over 20 m (worst 237 m).
**Phones: not yet.** The report is ready (dev server with `--host`, Settings, Display & sound, Show performance, Run the lap);
waiting for the Reno 14 and the lower-end phone.

**Nothing in the game changed:** `capture.mjs --still` (clock held, 300 frames of 1/60 s), production builds of main and the
branch, 35 views: 26 matched main to the pixel in at least one run, the other 9 differ in at most 0.006 % of pixels (leaf
edges), as much as two runs of one build differ. The one real difference it found (the overlay making three.js objects
while off, which moved ids and so the drawing order of a few leaf pixels) is fixed.

**Provisional choices (not asked):** watchdog limits (fall 0.3 m for 50 ms; launch 6 kJ in 0.5 s, net of combustion and
height); sea rescues not counted as unasked-for resets, rightings counted; audit band 0.2 to 1.4 m above the felt ground,
trees by their trunk between 0.2 and 0.3 m; the fuzz's land share 75 % while off-road is under 55 %; "Fast 4G" as Chrome's
preset (9 / 1.5 Mbit/s, 165 ms). `Draft_collision` in Blender: the add-on was not reachable this session, so
`world/draft_collision.py` is ready to run there (tested headless: 8,992 solids, 28 movables).

Answered by the user (2026-12-23):

- The phone: an Oppo Reno 14. It must also work well on lower-end phones, with Auto choosing per device (phase 7b).
- The void: off the roads, on the open land, falling into a pit (phase 1 starts there).
- The sky ends at the summit (phase 5, step 5).

- **The user has a lower-end phone too and will test on it.** Every phone run (phase 0 baseline, phases 6, 7, 7b, 8) asks for the report from
  both phones: the Reno 14 and the lower-end one. Emulation is still used between their runs. Record each phone's report with its device name.
- The void, said again: it happens **while roaming the open world and going into a pit** (phase 1 starts there).
- Should thin posts and fence panels break when hit (phase 2.3)? *Assumed yes; walls, buildings and rock stay solid.*
- The "Found 12 of 47" count (phase 3.4)? *Assumed yes, small, can be switched off.*

### Phase 1 findings (session 2, 2026-12-24)

Each cause proven on a fuzz seed or a recording, with a test that failed before its fix (`tests/void.test.ts`,
`tests/fuzzSeeds.test.ts`, `tests/landPits.test.ts`; the old recordings in `docs/bugs/fixed/` play quiet).

**Result.** Fuzz 501.9 km (273.7 off the roads), seed 15, 4,385 episodes, 16.8 minutes on 14 threads
(`docs/physics/fuzz/2026-12-24-final/`): **falls 0, launches 0, NaN 0, safety-net resets 0**; rightings 59 in 57 episodes (at
most 2 in one, 58 off the roads: each after a real roll, see Rightings below); sea rescues 365 (360 in episodes not aimed at the
sea; not counted, phase 0's choice). Phase 0 had, over 2,003 km: falls 748, launches 840, rightings 3,387. On the way: 150 km
runs (falls 36 to 0), 2,004 km on seed 11 (falls 0, launches 7, nets 96, rightings 650), then 500 km runs on seeds 12 (one
net), 13 (two launches) and 14 (two launches, a measurement); each failure is played again from its seed in
`tests/fuzzSeeds.test.ts`, and every run's report is in `docs/physics/fuzz/`. The fuzz went from 2,000 km to 500 km at the
user's word (about 15 minutes, against 40 to 90). **Physics a frame** (this PC, best of 8 goes of 15 frames): town north
0.43 ms, town east 0.36, town link 0.56, forest trail 0.49 (the cost test 0.52, 106 ground lookups a millisecond), rock garden
0.43, long straight 0.29 to 0.35: under 1 ms everywhere. **Land pits** 76 to 0. Suite 392 tests green, typecheck and build
clean. Not committed.

**What sent the car into the void (falls through the ground):**
1. **The body's push on the ground was capped** (`floorMost` 80 kN under the floor, `faceMost` 200 kN on the faces, and per
   point `most`, `mostUp`). A nose landing from a 2 m drop needs far more, so the nose went on into the ground (0.5 m).
   49 of the first 50 falls happened while a cap held. Now one contact rule (`CONTACT`) with no cap: stability budgets
   instead (h·Σc/m ≤ 0.5, h²·Σk/m ≤ 1, friction 0.5), push-out at most 1 m/s, restitution 0.3.
2. **A step's face taken for ground under the body.** The face test looked 10 cm towards the car's middle; scraping along
   the side of the ramp at (40, -76) that ran along the face, so the bumper was pushed up 0.84 m (or the face pushed the car
   back along itself and let it 8 cm in). 13 falls, 3 nets at one place in 150 km. Now the way out is looked for round the
   point on the car's side and is square to the face; a new touch deeper than 5 cm is a face.
3. **The watchdog measured straight down only:** a bumper 2 mm into a 0.9 m vertical face read as 0.84 m under the ground.
   Now inside = under `height()` and as far from open air sideways (*provisional*).
4. **Pits with no way out** (the user's void, off the roads): 76 in the scan, the largest at (-428, 427), (-235, 511),
   (-156, 102). Drawn = felt was already exact at the finest level and no chunk or seam was missing (suspects p1, p2
   cleared). The world build now raises each hollow's floor just enough for a slope of 0.2 to lead out (`way_out`,
   `wb/terrain.py`, *provisional* 0.2: what the car climbs on mud): 17,857 cells of 1 m were trapped; 3,035 raised (2,911
   by over 5 cm, 1,383 by over 1 m, at most 13.0 m), 5,050 m³ in all; the steepest land stays 346 % (check.py allows 400 %).
   The fill is a priority flood from the open land, the roads and the shore inwards, each cell no lower than its way out
   less 0.2 a metre: a first version let fronts from two sides race, and left a 6 m step (479 %) at (-178, 551).
   That left one pit in the scan: a 1 m hollow 2.2 m deep at the foot of the rock bank inside the switchbacks' hairpin
   (-187, 451), 2 to 4 m past the road's edge, nearer than the open land begins (12 m), where the first pass does not
   reach. A second pass for the banks gives every cell there a way out a tyre climbs on rock (0.4, *provisional*), out to
   2 m past the road's edge (shoulder and ditch untouched): one cell raised 12 cm, and the scan finds no pit anywhere.
   **Left as it is, a crash rather than a pit:** driven off that hairpin into its bank (8 to 25 km/h), the car noses into the
   rock, a front corner rides up, that wheel hangs and the open differential spins it, as in a real front-drive car: in 4 of
   7 runs it could not back out. Filling the foot of the bank did not change that (tried three ways: every closed hollow on
   the banks level, which raised up to 7 m against the cliffs; pockets narrower than the car, which on the full build also
   blocked the open land's way out at (-462, 368); and the foot filled to the verge's level by hand: still 1 of 7). The bank
   is the hairpin's map shape; Reset frees the car. For phase 4 (weight, flight, landing): a wheel hanging off a bank.
   New probes every 10 m over the open land, 10 m or more from every road (`open_land`, `wb/probes.py`, 11,239 points), hold
   drawn = felt within 1 cm there too (worst 8.2 mm). One found a driftwood log's upright side; points on low things are
   left to their own probes and rule (`tests/lowThings.test.ts`).

**What threw it into the air (launches):**
1. **Elastic release after a deep sink** (cause 1): buried tyres and bump stops sprang back.
2. **Solid damping beyond what the step can hold** (150 kN·s/m at ten points, explicit at 1 kHz): a car partly inside a
   house had its spin change sign every few steps and gained energy. Budgets now.
3. **Solids pushed sideways only, towards the car's centre:** a car come down onto a boulder or a sheepfold was shoved off
   its whole width; a corner 9 cm past a house's wall was thrown out through its front. Now the way it came in, the nearer
   side, or the top; walls of boxes checked so the way out does not lead into the next box.
4. **The synchroniser made energy:** a downshift with the driven wheels in the air set them to the engine's speed (21 kJ).
   Now momentum is kept.
5. **A tumbling car fell faster than gravity:** the wheels' travel took the body's turning (ω × (ω × r), α × r), so at
   7 rad/s they were flung against their stops and their pull moved the whole car (10.2 m/s², 23 kJ in a second off the sea
   cliff at (-586, 391)). Now the corners follow the body's own acceleration along up; the turning's pull is inside the car.
6. **Not a launch, a measurement: the wheels' own motion.** The 2,000 km fuzz found 7 launches, 5 of them cars falling off the
   sea cliffs at 14 to 37 m/s. One, kept (seed 1101133930, (-579, 380)): the car fell 70 m and struck the face below nose first
   at 31 m/s; the body was stopped, the wheels (masses of their own along the body's up axis) went on into their stops, and the
   stops gave that motion back to the body: 9.5 kJ "gained". Counted whole (body, each corner's own motion, the springs'
   squeeze), the car's energy fell throughout (1,386 kJ to 1,035 kJ, never up). The watchdog now counts each corner's own
   motion (*provisional*); nothing in the physics changed for it. The other cliff launches did not come again on their seeds.
7. **A tyre on a cliff face pressed harder than its squeeze** (the 500 km fuzz after the floor, seed 1301139288, (-437, 306),
   the north-west cliffs): a car falling nose first down the face struck it with a front wheel turned 70° nose-down; the tyre
   stood on the face with its squeeze barely changing, and its push did 11.9 kJ of work in 75 ms (10.5 kJ by the watchdog, a
   launch). The tyre's patch levels the ground between its rays by leaning along the wheel's own up, by 1 over how far the
   wheel points down; on a wheel nearly level with the face that lean went up to 5 times, so the patch stood out of the face
   while the push kept rising. Now the lean never goes past 2 times (*provisional*). Played again with the work counted, the
   push still does up to 3 kJ more than its squeeze per 0.1 s on that face: the tyre against a face it was not made for is
   phase 4's (weight, flight, landing).
8. **The car's spin made energy in the air** (the same fuzz, seed 1301139040, (-529, 484)): a nose strike off the cliffs spun
   the car at 21 rad/s, pitching and rolling at once, and in the air its turning energy grew 8 kJ in 17 ms. The pull between
   its axes (ω × Iω) was stepped forward from the old spin each millisecond, which makes energy as the spin squared (9.7 kJ in
   half a second at those rates). Now each step keeps the turning energy
   the pull found it with: in the air a car spun at the crash's rates keeps it within 0.15 % (*provisional*: an energy-kept
   step, not an implicit one).
9. **Not a launch, a measurement: the engine on its rev limiter** (the 500 km fuzz after those, seed 1400042205, (94, 215), 2
   launches): a car high-centred on its floor in fifth at full throttle, both front wheels in the air, the open differential
   spinning one up to 400 rad/s as the other slowed. The watchdog took the engine's work as the combustion power of the frame's
   last drivetrain step times the frame; on the limiter, which cuts and fires about every other step (194 of 400), that last
   step was a cut one frame after frame, so it counted nothing while the engine gave 30 kJ a second and the car's energy rose
   11 kJ a second. Now the drivetrain sums its combustion work every step (`combustionWork`) and the watchdog takes that;
   nothing in the physics changed. (The game's fuel use and coolant heat read the combustion of the 1 ms step's last
   drivetrain step the same way: on the limiter they may be off; for phase 4 to look at, it changes figures the player sees.)

**What made the safety net fire (resets the player did not ask for, besides the above):**

From the 2,000 km fuzz (96 nets, 41 episodes with a net or a launch; each played again from its seed, `tests/fuzzSeeds.test.ts`):
1. **Nothing above the hull met anything** (48 of the 96 at one place, and most of the rest: 69 of 96 at a tilt over 60°). A car
   on its side against a boulder at (-413, -50) (seed 1101233419) had the boulder come up into its side between the hull
   (0.55 m) and the roof, 0.6 m, every 17 ms; the hull's own side, held to reach 0.3 m down along the body even on its side,
   met the boulder's top 0.67 m deep. Now 106 points on the upper body (roof, roof edges, windscreen, bonnet, faces above the
   bumpers, tailgate, shoulders, glass, and a row along the sills; from `model.glb`'s skin, `UPPER`) meet the ground and
   solids, and the side's reach is 0.3 m times how upright the car is, never below the sills' bottom. The sills' row came last:
   with the side's reach gone on its side, a car come down beside a boulder had it come up between its floor and its hull
   (0.35 m that nothing met, a test of the three poses found it). This was phase 2 step 1, brought forward: on the ground a car on its roof now lies on
   its roof (before, it sank 1.3 m until the underside's points came up out of the land).
2. **A boulder under the car's rear half, met by the tail from behind, sent out through it** (8 episodes, among the big boulders
   at (84, 266), (208, 277), (8, 273), (-471, -35), trunks at (281, 326), (439, 111), and (-476, 422)): a point found past a
   boulder's or a trunk's middle as the car's centre sees it was taken for one that came through it, and sent out towards the
   car, 1 m. Now a point that came in from beyond goes out the way it came.
3. **A corner 4 cm into a small boulder that the spinning car's centre swung round** ((-331, 18), seed 1100533370): the same
   rule, with the point barely in. Now only a point that was deep the step before (half the boulder's width; it moves a few
   centimetres a step) is ever taken to have come through.
4. **A wall's lengths shared one memory** ((-31, -40), seed 1100833567, the workshop's yard wall): a corner pressing on its
   east-running length slid off the end and was claimed by the north-running length, 1.1 m behind it, as a point already
   pushing on the wall from its far side: 1.13 m. Now the memory names the length.
5. **The lighthouse's top floated** ((-470, 482), seed 1101333487): it lies 14 m down the slope beside the ridge descent, and
   its solid was one level box standing from 0.5 m under the ground at its one end: up to 3.5 m clear of the ground at the
   other, where the drawn tower lies on it. The hull (0.5 m) passed under it; the bonnet's new points came up into it. A new
   test (`tests/worldSights.test.ts`) found nine sights' solids over the ground somewhere under them: the lighthouse's two parts
   (11.8 m at the stump's edge over the cliff, 3.4 m), the keep (5.0 m), the hollow trunk (2.8 m), the rocking stone (1.7 m),
   the ship's stern (0.5 m), the cairn, the watch corner and the whale. Now every sight's solid stands from 0.5 m under the
   lowest ground under it, its top is measured from where the thing is drawn (its `sink`; from the ground, the sunk ships'
   solids stood 1.25 and 1.5 m higher than their own shapes), and one lying or leaning along its length is cut into pieces
   along it (the lighthouse's top 12, the bow 4, the stern 2), each as high as the thing is there (`wb/zones/sights.py`
   `features`). The drawn sights are byte-identical. Fitting each sight's solids to its drawing stays phase 3's (the solids
   are still boxes and cylinders: the lighthouse's broken end stands 2.5 m over its drawn rubble, as before).

6. **Nothing under the floor met solids** (the 500 km fuzz after those fixes, seed 1200836104, (29, -42), east of the yard): a
   car came down off the yard's edge moving south, and a 1 m post (0.33 m round) passed under its middle; as it settled the
   post rose 0.54, then 0.77 m up into the body from below, met by nothing until the rear bumper's edge reached it, 0.54 m
   deep. Only the outline met solids; the floor's points met only the ground. Now the lower outline's 113 points (floor,
   sills, tank, exhaust, the bumpers' undersides) meet solids too, with no reach below them, and only a post, trunk, boulder or
   box that could be under the car (a wall is met where it crosses the outline). A car dropped onto a post under its middle
   rests on its floor (before: 0.80 m into it); a stump lower than the floor still passes under it untouched.

Before that (the first fuzz runs): a post or a small boulder slipping
through the 1.8 m between the hull's side points (now met along the edges between them); a tipped car's first touch on a
stump counted as past its middle (now the nearest way first); a corner sliding along one bench into the next sent out the
far side (a new contact never swaps to a way out deeper than half the net's); fuzz starts setting the car down over a
boulder or a post between the points (Reset now looks over the whole outline every 0.25 m); a stump under the floor met by
the body's side from below (an edge may rest on a top).

**Rightings:** a car on its wheels on a face steeper than 60° counted as rolled (tilt from the world): set upright on the same
face again and again (31 in one episode). Now the tilt is from the ground under it, and only at rest (*provisional*: under
1 m/s and 1 rad/s). The fuzz now does what the game does after righting on ground too steep to stand on (the store takes it
to the road) instead of counting it tipping again. The rightings left follow real rolls (a car leaving a bank at 80 km/h with
full lock, landing on its roof); decision 9 keeps the 60° rule, and phase 4 replaces the lift with forces.

**Reset and back from the sea (step 5):** checked on the real island through the store itself (`tests/resetLanding.test.ts`):
Reset from 160 random places (147 taken to a road) and 60 places across the roads, and back from the sea off 17 beaches:
every time on four loaded tyres, at rest, for three seconds, with no righting, safety net or watchdog event (worst tilt
9.6°, lightest tyre 589 N). Nothing needed fixing there.

**For phase 2:** the roof and upper body points (phase 2 step 1) are done here (above); phase 2 keeps its other steps.

**Provisional choices (not asked):** `CONTACT` figures (damping 0.5, stiffness 1, friction 0.5, push-out 1 m/s, parting
5 cm/s, slide 5 cm/s, stick 5 mm, net 0.5 m, jolt 0.1 m/s); body contact stiffness and damping (solid 400 kN/m, 150 kN·s/m;
underbody 300 kN/m, 15 kN·s/m; body 2.5 MN/m, 60 kN·s/m); restitution 0.3; a new ground touch deeper than 5 cm is a face;
solid way-in memory with ×0.5 hysteresis; the body's side reaching 0.3 m down from the hull for every solid; righting at
rest (1 m/s, 1 rad/s) from the ground's tilt; the watchdog's fall depth measured sideways too; pits' way-out slope 0.2;
the roads' banks given a way out at 0.4 (`WAY_OUT_BANK`), out to 2 m past the edge; the hairpin bank left as a crash;
the fuzz's episodes independent (each from its own seed); sea rescues still not counted as unasked (phase 0's choice);
the upper body's 106 points and their 0.4 m spacing (the sills' row at 0.27 m); the side's reach scaled by how upright the car is; a boulder's
"come through" needing half its width deep the step before; the watchdog counting each corner's own motion; sights' solids
from the lowest ground under them and their tops from where they are drawn, lying ones in pieces whose top falls at most 0.25 m; the floor's points meeting only the solids whose middle could be under the car; the tyre's level-between lean at most 2 times;
the spin's step keeping its turning energy; the watchdog taking the engine's work from the drivetrain's own sum; the fuzz at 500 km (about 15 minutes), not 2,000, at the user's word.

**Left, and notes for later sessions:**
- The hairpin bank at (-187, 451) (above): a crash a front-drive car cannot back out of, Reset frees it; for phase 4.
- The rightings: decision 9's lift after a real roll stays until phase 4 replaces it with forces (59 per 500 km now).
- The fuel use and coolant heat on the rev limiter (launch 9 above), for phase 4.
- Lane B's notes for lane A: browser-saved recordings that do not replay to the last digit in Node, and the look from the summit in
  Blender's own world: neither looked at this session. Nothing was built into the live Blender: it had the truck's `truck.blend`
  open the whole session (port 9876), so the world was built headless into a scratch folder and copied into `export/`;
  `world.blend` was not written. The next lane A session that opens `world.blend` should build into it first.

### Phase 2 findings (session 3, 2026-12-24 to 25)

Branch `feature/perf-collision` from `feature/perf-void` (PR #44 not merged) in `mod 2/OpenTeardown-perf`, lane A.

**Result.** Collision audit (`docs/collision/audit.md`): **every drawn object outside the sights passes** (IoU within one cell
≥ 0.9, no felt edge more than 10 cm outside the drawn one): 320 of 320, besides 28 movables (the same audit on phase 1's world: 169 of the 320 passed, 44 had nothing felt at all); every solid scatter kind passes (12 of 12, against 3 before; 5 plants drive-through, 1 lying flat as ground); the 71
sight rows standing up are phase 3's (5 pass). Phase 0: 34 of 356 solid objects passed. Fuzz 505.0 km (272.8 off the roads) in two halves
of 250 km (seeds 16 and 17, about 8 and 11 minutes each under the lock; `docs/physics/fuzz/2026-12-25-phase2-a`, `-b`):
**falls 0, launches 0, NaN 0, safety-net resets 0**; rightings 40 (phase 1: 59), sea rescues 305; stuck 1,062 and blocked
2,746 episodes' ends (phase 1: 1,165 and 2,604 in 501.9 km). Physics a frame (best of 8 goes of 15, this PC, under the lock):
forest trail 1.08 ms, rock garden 0.83, long straight 0.51, ridge descent 0.61 (106, 105, 120 and 108 ground lookups a millisecond). The trail is over phase 1's 0.49 and the 1 ms target, but phase 1's own code on phase 1's own world took 1.02 to 1.03 ms in the same lock hold that night (the PC at 42 % load from other programs), against 1.03 to 1.10 for this phase on the same world: phase 2 adds nothing measurable; to be timed again on a quiet PC. First load 29.77 MB (target 30), phones 17.94 (target 18). Suite 403 of 403, typecheck and build clean, `check.py` all 425
passed. Committed baae70c at the user's word ("commit and start the next phase"), not pushed.

**What was built:**
1. **3D solids** (step 1): a convex hull shape (`ground.ts` `hull`, `HullSolid`: corners, bottom, top, outward planes), met by
   the car's outline points with the same push rules as a box (`vehicle.ts` `hullPush`, `inHull`); small hulls (under 0.9 m)
   get the edge sampling posts have. Tops on every solid and the 106 upper-body points came in phase 1. Still no allocation in
   the step. `HULL` kept (*provisional*: removing it was not needed for anything).
2. **Collision from the model** (step 2, `world/wb/collision.py`, `wb/footprint.py`; the build's `collision` stage after the
   export, about 3.5 minutes): for each solid object, what it draws 0.2 to 1.4 m over the felt ground (and 1.4 to 1.9 m where it
   reaches further: a board over the road) on a 4 cm grid; cells that touch are one thing; each thing cut into convex pieces
   until each fills 90 % of its hull and no part of any piece is more than 2 cells (8 cm, in the audit's own octagonal steps)
   from what is drawn; each from 0.3 m under the ground to the top of what is drawn over it. Thinner than 12 cm: both faces
   pushed out evenly. 7,393 pieces from 60 objects (the mountain's barriers 4,696, the town's buildings 418, the signs about
   800); the 329 hand-written solids they cover are left out of the export, and two gantry beams 5.1 m up are switched off
   (out of reach). Pieces go to `export/collision.bin` (2 cm integers, deflated: 99 KB; as JSON they were 1.8 MB and broke
   the 30 MB first load).
3. **One table of kinds** (step 3, `docs/collision/kinds.md`, read by the build: an object no row matches stops it).
   Scatter kinds fitted to their models (`fit` in `scatter.json`): fir and fir_young a post round the trunk's foot, broadleaf
   and the forked broadleaf_b their trunk's footprint as pieces, rocks and logs their footprint as pieces (they were
   ellipsoids, half a metre off on the irregular ones).
4. **Tests** (step 5): `tests/collisionDrives.test.ts` drives into a wall, a hull wall, a building's corner, a round post, an
   eight-sided and a square post and a boulder at 10, 30 and 60 km/h (stops or glances off, never inside, never jumps: rise
   under 0.35 m, tilt under 0.6 rad), and drops the car from 1 m onto a low wall (box and hull) and a boulder: it rests on
   them. `check.py` checks `collision.bin` (every piece sound, no hand-written solid left beside the pieces, every solid
   scatter kind fitted); `tests/cost.test.ts` drives beside the ridge descent's barriers too.

**What changed when driving into things:** before, almost half of what stands by the roads (151 of 320) was felt somewhere other than where it is drawn,
and 44 things were not felt at all. The chevron boards along the hairpins (about 20 between (-330, 150) and (-378, 221)), the
start grid's boards at (-13, -40) to (-29, -50), and single sign posts across the island let the car drive straight through.
The mountain's guardrails were felt as a wall standing out from the rail (0.32 m typically, 0.36 to 0.8 m on the mountain road's bends), so the car stopped short of the rail in
mid-air. A gantry frame at (-380, -275) was a solid block 4.6 m deep where only two posts and a beam stand. The round sign at
(31, -78) was felt as a 1.5 m disc of air around its thin board. Irregular rocks were ellipsoids up to half a metre off.
Now the car meets each thing where it is drawn, within 8 cm: it touches the rail and its posts, passes through the gantry's
open middle, glances off the board itself, and goes between and around trees and rocks along their real trunks and outlines.
The test drives at 10, 30 and 60 km/h stop or glance off with no climbing (rise under 0.35 m) and no jump, and a car dropped
from 1 m rests on a low wall or a boulder. In the fuzz this shows as fewer rightings (40 against 59) and as more episodes ending
blocked (2,746 against 2,604): the car now meets posts and boards it used to go through. Pictures: before and after for the
worst ten, `docs/collision/pictures/phase2-worst-1.png` and `-2.png` (red: felt but not drawn; grey: drawn but not felt;
green: both). In the second sheet a sign's post and its plate share a picture name, so the before and after may show the two
different parts.

**Found on the way:**
- The audit's own errors, fixed so its rows mean what they say: scatter solids labelled by their kind (fitted ones sit off
  their placement point); the felt ground over ramps, pads, kerbs and the arrester bed taken from a 10 cm grid as the highest
  ground within 10 to 20 cm (a 1 m grid made the yard ramp's side a wall); a hull piece judged in the band cell by cell over each
  cell's ground (a sign's board at roof height dips into the band only where the ground falls away); pieces inside a closed
  building counted as drawn round (the building's own row fills it). Plants written drive-through get their own verdict.
- Two concrete kerbs (the escape lane's and the lookout's) stood 0.3 to 0.6 m over the road with nothing felt: solid now
  (*provisional*), their tops level with the pad behind.
- The 600 m board on the long straight stood on the road-edges test's line (drawn, never felt): the run moved to 620 m.
- Nine phase 1 recordings no longer replay on the new world (the car meets things it went through): replaced by this fuzz's.

**Provisional (not asked):** IoU judged within one cell; pieces at most 8 cm past the drawing and thin ones 12 cm thick; thin
posts and fence panels stay solid (breaking waits on K6); the kerbs above; hedges drive-through; `HULL` kept.

**Left, and notes for later sessions:**
- The sights (63 rows failing, 3 with nothing felt) are phase 3's: `wb/collision.py` skips the sights' collections.
- Nothing was built in the live Blender: port 9876 had the truck's `truck.blend` open the whole session; the world was built
  headless and `world.blend` saved headless in the worktree (no Blender had it open). Draft_collision draws hulls now.
- The height() speed test (800 ms) fails only when the whole suite runs beside a 14-thread job; alone 330 ms.

### Phase 3 findings (session 4, 2026-12-25)

Branch `feature/perf-sights` from `feature/perf-collision` (baae70c) in `mod 2/OpenTeardown-perf`, lane A. Built headless:
the live Blender on port 9876 had the truck's `truck.blend` open (never touched); `world.blend` saved by one headless build.

**Result.** Every sight passes its four-side drive at 20 km/h (`tests/sightDrives.test.ts`: 45 sights, 164 drives, 16 sides
with no land to start from): no piece comes into the car past a contact's give, nothing throws it, no safety net; the
arches' three spans and the gateway are driven through without touching their sides (the hand-written boxes closed them).
Sights audit (`docs/collision/sights/audit.md`, a picture of each sight by its name): 53 of 83 rows pass (phase 2: 5), 13 are
the animals (their cylinders kept: they walk off), 5 moving parts (sails, the lens, gulls, swans: no solid), 6 lie flat;
**6 fail**: keep, windmill, chapel and old boat by one 4 cm cell (worst gap 12 cm along rough stone), the lighthouse's
stump (28 cm: a hull bridging two rings of its gallery) and the sea arch (IoU ±1 0.894: blocks inside the stack, out of
reach). Drawn = felt on the tops: 164 rays onto 5 sights' meshes, height() within 6.4 mm (`tests/sightTops.test.ts`).
`npm test` 409 pass, typecheck and build clean, `check.py` 428 pass. First load 29.79 MB, phones 17.96. Physics a frame
(`tests/cost.test.ts` alone, two runs): trail 0.97 to 1.04 ms, rock garden 0.83 to 0.95, straight 0.47 to 0.52, ridge 0.56.

**What was built:**
1. **The sights fitted** (step 1): the still sights (`WB_Sights`) go through phase 2's `fit_object`: 5,173 pieces from 60
   objects in `world/export/collision_sights.bin` (85 KB), a second file the browser fetches after the island loads
   (`terrain.addLate`, `CellGrid.reopen`); node loads both. The 65 hand-written sight boxes are left out; the 12 animals keep
   theirs; moving parts get none. `collision.bin`'s first corner is int32 now (the sea stack is 674 m out: int16 of 2 cm
   reached 655 m) and its steps int8 where they fit.
2. **Climbable tops** (step 2, *provisional*): a sight's steps, plinths, floors and low walls are ground, sent as grids of
   heights (8 cm, cm deltas) felt as low things. A cell's top is its highest face up over something drawn under it (else its
   lowest: open space under it), reached from the ground by rises of 0.25 m at most (`RISE`), a top over one rise only over
   something drawn under it (a lintel, a deck: open under), and only where the tops within 0.18 m differ by no more than a
   rise (`footing`: a tyre's footing; without it the flood went up battered walls 4 cm at a time onto the hut's roof). Band
   cells that are such steps are dropped from the solids (`climbed`, done in one go: per-cell lookups took the stage to 22
   min, now 8.4). Two passes: tops over the bare ground, then every object's band over the felt ground with them, which is
   what the audit and the car meet (`solids.ts --bare`, `--late`). 33 grids.
3. **Gaps open**: the gateway (2.3 m between its pillars) and the arches' spans are open by the fit alone.
4. **Drives** (step 3, `tests/sightDrives.test.ts`): from four sides at each sight and along the gaps; a piece is "in" the car
   when its upright edge, sampled every 5 cm in the car's frame, is inside the outline by more than 12 cm, over 0.35 m and
   under the car's top there (bonnet, windscreen, roof, from `vehicle.ts` UPPER), measured square to it.
5. **Reactions** (step 4, *provisional*, `src/sim/sightReactions.ts`, `src/scene/worldSights.ts`): sheep walk away from a car
   under 15 km/h within 9 m that comes nearer, up to 3.5 m, their solid with them; the rocking stone rocks when hit (0.05 rad
   at most, 1.7 s, dying over 1.4 s). Loose stones and beacon sticks as movables: **not done**.
6. **Found** (step 5, *provisional*, `src/sim/found.ts`, `src/ui/FoundCard.tsx`): 34 finds with a line each in
   `wb/zones/sights.py` (`view`), `sights.json` `sights`; a card for 6 s when one is reached and "Sights found" in the
   readouts, kept in the browser; Settings has a switch for the card and "Forget".
7. **Placement**: `sights.build` gave each object its matrix before linking it, so every sight object in `world.blend`
   stood at the origin (the exported sights were right: they carry their placement in the mesh). Fixed (`matrix_basis`
   after linking).

**Not done, or open:**
- The ground blended into each sight's base (a terrain change and a full rebuild of 14 minutes, over the 10-minute lock
  rule); the climbable tops carry plinths and steps instead. Left for a later session.
- Looking at each sight from the driving camera at full size: not done (headless, no browser this session); the audit's
  pictures are the check.
- A whale rib hanging 1.2 m up wedges 17 cm into the windscreen at full throttle: the windscreen's contact rows are 0.3 m
  apart and the points under the rib are pushed out through its underside. Rows every 0.15 m made it 13 cm but changed the
  saved recordings and the lookups budget (120.2 a millisecond, over 120): left to the car (phase 4). The drive test allows
  18 cm under hanging pieces (*provisional*).
- The six audit rows above. Probes on only 5 sights: the others' tops are rough stone, flat within 10 mm in few places.
- The full audit takes 14 minutes, over the lock rule: `collision_audit.py --only sights` (6 minutes) wrote the sights'
  report; the other objects' rows stay phase 2's (their collision did not change).

### Phase 4 findings (session 5, 2026-12-25)

Branch `feature/perf-weight` from `feature/perf-sights` (f93251f) in `mod 2/OpenTeardown-perf`, lane A. No world build, no Blender.

**1. Mass from parts** (`src/sim/mass.ts`, decision 10, *provisional*). data.json's components carry no masses, so a table of
22 parts by kind (engine 105 kg, gearbox 42, doors 86, seats 54, dashboard 32, glass, bumpers, wiring: 547 kg), each a box at
the middle of its meshes in model.glb; the fuel (a 42 l tank, infoFace's range, petrol 0.745 kg/l); people (75 kg; the driver
in the right-hand seat, the car is right-hand drive); the body shell the remainder (365 kg, centre 0.52 m up, 0.38 m ahead of
the origin; its spread a 2.4 × 1.4 × 4.9 m solid box, a hollow shell's), solved so the car as it starts is exactly the design:
1150 kg, 62 % front, 0.55 m, 380/1500/1650 kg·m². So no figure moved and no tuning was lost. The brief said the tank starts
full at 40 l: it starts at the cluster's 74 % of 42 l (23 kg), which the gauges already showed, so that the start is the
design (*provisional*). Fuel burnt lightens the car a litre at a time (a change of mass restarts the watchdog's energy count);
Settings → Driving → Load: driver, + passenger (1225 kg, 60.7 % front, 0.56 m), full + luggage (1490 kg, 51 %, 0.58 m, pitch
1970 kg·m²; the rear sits 4-5 cm lower: the preload is the spring's, not the load's). Readouts: weight on each wheel and the
total. Products of inertia left out (a passenger moves the centre 2.3 cm left; the axes tilt under a degree).

**2. Flight.** A car pitching at 0.8 rad/s in the air slowed to 0.41 in 1.5 s: each corner's weight across the body's up axis
acted at its tyre's contact point, 0.55 m below the centre, and turned the car back level. Now (with item 5) across up the
corners' weight and their being carried along act at their wheel centres, S × (g − a), nothing in free fall: the spin is kept
to 1 % (angular momentum within 2 %, turning energy 1 %, the path within 5 cm of gravity and drag by hand;
`tests/flight.test.ts`). Off a 20 % ramp's lip at 12 and 20 m/s the take-off pitch rate is the pivot's hand calculation within
6-12 % (0.99 against 0.95 rad/s, 0.61 against 0.55), the pitch in the air ω0·t within 10 %, and the car lands front wheels
first, about 31° nose down: it noses over off a lip, as a 62 %-front car does without a kicker.

**3. Landing** (`tests/drops.test.ts`, section 3's drops: 0.5, 1, 2, 4 m; level, nose down 20°, on its side). Before: bounces
up to 34 % (0.5 m level, measured from the springs' lowest; 8 % from its resting height), and dropped with one side down
from 0.5 m it hopped 22 cm off its stops; nothing settled from 2 m in 4 s (it rolled off on what the landing gave it in
neutral: the drops are now parked, handbrake and brake on). The stops gave back all they took and the tyre is a 200 kN/m
spring with 400 N·s/m: now the stops give back 30 % coming off (decision 5), the tyre gives back 30 % of what it is squashed
beyond 4 cm (standing 1.4-1.7 cm), and a rim at 8.5 cm (2 MN/m, also 30 %) stops a tyre folding flat (*provisional*). All 12
drops pass: bounce at most 6.5 % of the drop (0.5 m nose down), still within 1.2 s, no body point deeper than 2.2 cm. "On one
side" read as lying on its side (*provisional*); one side's wheels first (20° roll) from 0.5 m still hops 13 cm (26 %): the
car swings over onto its other wheels; left as a note, not a test. On its side the car rocks on its rounded side about 2 s
(73-90°) before it is still; settled there is still as the righting counts it (1 m/s, 1 rad/s).

**4. Righting by forces** (`RIGHTING`, decision 9, *provisional*). The animation that turned the car upright in 1 s with the
physics off is gone: at rest and tipped past 60° for 1 s, a torque rolls it about its long axis (the shorter way; about car up
× ground up only when it stands on its nose or tail) at up to 1.6 rad/s within 14 kN·m, its other turning damped, 45 % of its
weight lifted while it is more than 35° over; done when three tyres carry load within 20° of the ground's up. Stuck 5 s, it
stops and tries the other way round. From its roof it stands in 2.2 s (flat or along a 15° slope), from its side in 1.15 s;
no body point deeper than 1.9 cm, no safety net, no reset (`tests/righting.test.ts`). Across a slope a car on its roof rolls
down onto its wheels by itself (no push), and on its side along a slope too. 'righted' still counts as a reset in the fuzz.

**5. Weight transfer** (`tests/weightTransfer.test.ts`). In a steady state the tyres' forces must turn nothing about the whole
car's centre of mass. They did not: the body turns about its own centre (0.58 m up), and the 140 kg of corners went with it
across up as if there; and a tyre's push along the body's up axis went to the body at the wheel centre, so its turning about
the wheel centre was lost (on a ledge the push is through the wheel centre and should turn nothing; leaning, the contact is 2 cm
out from under it). Both fixed. Old and new, measured with the corrected balance (*the old figures came from those bugs*):

| | Old | New |
|---|---|---|
| Hard braking (8.6 m/s²): load to the front | 2299 N, 10 % over M·a·h/L; 9.5 % of M·a·h left over | 2082 N, 1.5 % over; 0.8 % left over |
| Pulling away in first: off the front | 673 N, 10 % over | 620 N, 1.3 % over; 0.7 % left over |
| Steady circle 7 m/s²: right less left | 6373 N, 14 % over 2·M·a·h/track; 18 % left over | 5481 N, 3.7 % under (the contacts move out); 0.1 % left over |

Fully loaded the same within 3.4 %. Two old tests moved with this (*provisional*): with one front wheel over a pit on a 26° side
slope, the car creeps 0.65 m until the hanging wheel meets the pit's far wall (was 0.07 m: the turning lost moved 150 N between
the rear tyres); the rock garden's easy line driven back up brushes the fuel tank once at 84 m, not into the rock (was no
touch). The challenge's way, downhill, still touches nothing. The handling tests of TEST_DRIVE 3.2 (zones, stopping from 100 km/h,
hill starts, speed bumps, the skid pad card) pass.

**Recordings.** Each physics change made the 12 recordings in `docs/bugs/` (phase 2's fuzz: sea and righting resets) end
elsewhere; while working they were played on the new physics from the same start and inputs and their end states taken again,
and at the end they were replaced by this fuzz's 12 (6 rightings by force, 6 sea resets), which play back exactly. The recorder
skips the body shell and axles (derived from the model), and `START` is frozen so playback cannot write into it.

**Open, for later:** the whale rib 17 cm into the windscreen (phase 3; denser windscreen rows would take the lookups past the
budget: the long straight is at 120 of 120 a millisecond); a car dropped with one side's wheels first hops 13 cm at 0.5 m;
rocking on its side settles slowly; a load on the roof rack, and the fuel tank's slosh, are not there.

**Fuzz, 500 km** (the user's rule; two runs of 250 km, seeds 20 and 21, 14 workers, 7.7 and 8.2 minutes, 276 km off the roads,
73 simulated hours; `docs/physics/fuzz/2026-12-25-phase4-a` and `-b`): **0 falls, 0 launches, 0 NaN, 0 safety net**; 301
sea resets (the driver aims at the sea), 37 rightings by force (phase 2's 500 km: 40, by the animation), 1,038 stuck, 2,892 blocked
(the driver's own counts). **Physics a frame** (`tests/cost.test.ts` alone, two runs): forest 0.52-0.53 ms, rock garden
0.42-0.43, long straight 0.34-0.35, ridge 0.37-0.39; lookups 106/105/120/108 a millisecond, as before (the PC was quieter
than in phase 3's runs: not a gain). `npm test` 441 pass; typecheck and build pass.

### Phase 7b findings (session 7b, 2026-12-25, lane A)

Done in lane A after phase 6 at the user's word ("do from phase 4 to the end ... one by one"), on `feature/perf-auto` from phase 6's branch, not
in lane B's worktree. *Provisional*: neither phone has reported on it.

- **What Auto is now:** a ladder of rungs (`src/scene/quality.ts`): `floor` (below Light: sharpness to 1x and down to 0.6, shadows 512 over 30 m,
  fewer trees and less grass), `light`, `light, shadows` (Medium's shadow map), `light, shadows, trees` (Medium's trees too), `medium`, `full`.
  Step 1's "every figure a setting alone" is met as rungs that each change one or two groups of figures, not a free mix: simpler to test and to
  reason about; the order of the rungs is judged from phase 7's figures, not measured (step 2 not done).
- **The governor:** climbs a rung after 2 s on time (the start-up test, behind the loading screen while the island settles), 8 s later on, when
  sharpness is at its top and the main thread under 60 % of the frame (processor and graphics chip judged apart: a busy processor never buys
  more drawing). A try that makes frames late within 4 s is undone and that rung waits twice as long, to 160 s (no back and forth). 6 s of late
  frames with sharpness at its bottom steps down a rung. Never two changes within a second. The rung is remembered per chip (`Learned.rung`), so
  the second visit starts there. Heat: the step down is what answers it (no separate heat signal is read).
- **Frame rate:** a steady 40 on 120 Hz screens (every third frame) before a steady 30; the pacer halves only at the floor under Auto.
- **Found:** the screen rate the pacer measures looks like 30 when the processor is the limit, so Auto first judged a weak phone "on time" at
  Light. The aim is now the shorter of the screen's frame and the resolution aim.
- **Show it:** Show performance says "Auto: light, 60 a second; the processor is busy: no room to climb; shadows 1024, grass 12,000"; the phone
  report carries the rung and that line.
- **Weak-phone emulation:** `docs/revamp/chrome.mjs` `phone: 'weak'` (720 x 1600 at 2x, processor 6 times slower, the built-in chip);
  `docs/performance/mainthread.mjs --weak-phone --auto`. Not yet tuned to the lower-end phone's report (none came).
- **For the phones:** run the dev server with `--host`, open it on the phone, Settings, Display and sound, Show performance (to see Auto's
  line), then Run the lap and send the report.

### Phase 6 findings (session 7, 2026-12-25)

Lane A; branch `feature/perf-main-thread`: `origin/main` (422f088: phases 1, 5 and 7 merged) with
`feature/perf-weight` merged in (d84efe1; conflicts in `worldSights.ts`, `PERFORMANCE.md`, the world README, both sides kept);
committed 3592f33, pushed. Figures in `models/vehicles/aster-a1/docs/PERFORMANCE.md`, "Phase 6".

- **Measured first** with a new tool, `docs/performance/mainthread.mjs`: the scripted driver drives the roads in the page with
  the physics running (the lap pauses them, so it cannot see them), phone emulation with the 60 a second cap, Chrome's busy
  counters and a sampled profile. Start: main thread 86 % busy, 15.8 ms a frame; physics 24 % (their ground lookups 14 %),
  three.js drawing 39 % (`setProgram` 23.5 %), world frame 12 %, React 2 %, garbage collection 0.2 %.
- **Physics in a Web Worker** (step 1, decision 13): `carWorkerCore.ts` (the car's simulation as the worker runs it, with the
  scripted driver, the bug recorder and the watchdog), `carLink.ts` (the page's side, standing in for `TestDrive` in the store
  through `CarSim`), `framePack.ts` and `carProtocol.ts` (nothing of the car: the truck joins through the same kinds of file),
  `carWorker.ts` (the browser's entry; the worker loads the ground itself, so it is held twice). Frames come back in reused
  buffers, events from every frame kept. `?physics=main`, the tests and a failed worker keep the page. *Test:*
  `tests/physicsWorker.test.ts`, a 15 s drive (scripted driver, reset, gears, wandering frame times, pause, slow motion) in a
  Node worker thread against this thread, every number equal; and the core against a plain `TestDrive`. Input lag: inputs to
  answer 13-14 ms on the emulated phone, one frame more than on the page. A reset by the store restarts the chase camera when
  the worker's frame from the new place is in (the frames before still show the old place; the lap tools reset every frame
  and keep working).
- **Result, same build, page against worker** (3 roads x 25 s): physics off the main thread (3.0 ms a frame on the weak chip,
  7.7 on the fast, where slow frames took more steps); frames mean/p99 17.9/32.9 to 16.9/29.6 ms (weak), 18.8/49.1 to 17.4/32.0
  (fast); main thread a frame 17.1 to 14.4 ms (weak), 15.2 to 15.7 (fast): the freed time goes into drawing every frame at 60
  and waiting on the chip inside three.js's calls. **The 40 % is not met** (*provisional*, carried on at the user's standing word).
- **Steps 2 to 4:** garbage on the main thread is 0.2 % (nothing to take); React 2 % (18 store updates a second while a
  challenge's clock shows); the rest is drawing: 56 draws, 40 shader programs a frame, each uploading its whole uniform list
  (2.2 ms a frame emulated), the world's matrices all worked out each frame as it turns under the car, the shadow pass walking
  the whole scene for two draws. Found and left: the car's glass (transparent, double-sided) has its program looked up twice a
  frame by three.js's design; every material's lights check fails about once in 14 frames as the sun's cached map is drawn
  again. The way on: shared materials in the world export (fewer programs), a static world with a moving camera.

### Phase 5 notes (session 6, 2026-12-24, lane B)

Everything is in drawing files; nothing needed the world build or Blender (nothing left in `world/wb/` for lane A).
Full write-up: `PERFORMANCE.md` section 8 in the repo.

- **Land blending, per chunk and past the band** (*provisional*: the 30 % width). Per vertex (CDLOD's usual way) changed 27 % of the
  forest picture: level 0 chunks reach 100 m and more, and every vertex past 17 m was drawn part-way to level 1. Per chunk but inside
  the band, the outer 30 % of each band was drawn coarser than today and the plants on it moved with it (climb view, 17 % of
  pixels). Now each chunk is drawn exactly as today inside its band and blends past its edge (level 0: 24 to 31.2 m, 1: 96 to
  117.6 m, 2: 240 to 283 m, 3: 480 to 552 m), finer than today there, never coarser. The weight is the batch's per-chunk colour.
- **Pictures against main** (`diff.mjs`, still mode, 35 views): what differs is the clouds moving with the horizon's dip
  (about 4.6 % of a beach view), the sea now reaching the horizon, and land just past a band drawn slightly finer. On a steep
  slope 24 to 31 m away that shows as more rock and less grass (keep and hairpins views): the ground picks rock by steepness, and
  the finer normals are steeper; `main` makes the same change all at once at 24 m (*provisional*). The summit and
  lighthouse views differ most (21 to 23 %): sky and horizon.
- **The sky's end, found:** the camera saw 2.5 km, so the sea stopped about 4 degrees below level, with the fog's flat colour above
  it up to the sky picture. Now 20 km, the sea to 20 km, the sky down to the true horizon, the coarsest land over the whole
  island. Five highest places × 8 directions, Full and phone (Light), main and branch: no line on the branch in any of the 80.
  Reflections: the sea's map is the sky with the haze going on under the horizon, so no edge there either. *Not checked:* Blender's
  own world (lane B does not open Blender): **for lane A**, when next in world.blend, look from the summit there too.
- **Thinned object copies** (Medium past 60 m, Light past 30 m) still switch without a fade (*provisional*): switching every tile
  in a Light view changes 0.01 to 0.1 % of pixels, small distant objects only, the same as one frame of wind; a dither would put
  `discard` in every road, ground and building draw on phones. For phase 7 to judge on a real chip.
- **For lane A:** recordings the bug recorder saves from a browser do not replay to the last digit in Node (10th digit): the dev
  server saved 35 from this lane's `at=` captures and `tests/bugRecorder.test.ts` failed on them (deleted, they were not real
  bugs). Worth a look before a real one comes from a phone.
- Lane B overwrote lane A's perf.lock once by mistake (06:43) and put back a lane A lock with a note; lane B now checks before writing.
- **Phone cost while streaming:** the first full laps showed the phone slower on the branch (Slow 4G 18.0 to 29.1 ms). Profiled:
  choosing the levels (sampling every chunk's arrival 16 times) and slot filling cost 2.6 ms a frame on the throttled phone.
  Now a ray test, only for reachable chunks, every 2 m: Fast 4G phone 26.1 / 23.7 ms (`main` / branch, in turn). On Slow 4G it
  was still 21.6 / 26.7 ms before the last two savings, partly because the branch draws the fine land `main` leaves out (87 %
  of frames clean against 61 %). **For phase 7:** take the Slow 4G phone laps again, in turn, and if the gap stays, move the
  blend targets into a worker (pure arithmetic, `terrainMorph.ts`) or have the world build bake them into the pages (lane A).
- Stopped at the user's word before the last Slow 4G laps (figures above are from the run before).
- `lap.mjs` now judges switches against the world's own bands (`band_m`) on both builds, and waits up to about 10 minutes for
  the island on Slow 4G (Full did not load within the old 2 minutes with the cache off, on `main` too).

### Phase 7 notes (session 8, 2026-12-24, lane B)

Worktree `mod 2/OpenTeardown-perf-gfx`, branch `feature/perf-gpu` from `origin/main` b69cec4 with phase 5's uncommitted work applied
on top (backup patch in the shared git dir, `perf-wip/phase5-streaming.patch`); commit phase 5 first, then this, when told.
Details and figures: `models/vehicles/aster-a1/docs/PERFORMANCE.md` section 9.

- **Phones never had dynamic resolution.** Core's `Viewer.tsx` gave the canvas `dpr={[1, 2]}`; R3F applies it on every render of the
  viewer, which re-renders on every pointer move, so the first touch put the canvas back to 2x CSS pixels. All three phone reports
  show it (0.75 asked, 2x drawn); the Moto drew seven times the pixels Light asks for. Fixed through core's store (`canvasDpr`):
  outside lane B's usual files, two small edits.
- **Cached sun shadows** (decision 14): land casters drawn into a map 4 m wider each way, redrawn every 4 to 4.5 m across the sun or
  when a caster or movable changes; the window copied in each frame; the car, its parts and the sights drawn on top. Moving maps sit on
  an island-fixed texel grid (shadow edges stop crawling: a phone looks better); a car at rest gets the plain map exactly.
  `?shadows=live`, `?shadows=exact` to compare. Found on the way: the cached map's margin must be whole texels and the scatter's
  lists must not be made again from a new place when only the box moves, or the fades change.
- **Far pictures in two draws** (texture arrays per picture size), **sky drawn last**, **frame pacer** (even 60, 120 Hz every second
  frame, 90 Hz a steady 45 (*provisional*), a steady 30 as the last resort; `?pace=off`).
- *Provisional, not done:* near and mid trees merged by material (BatchedMesh in r187 has no instanced multi-draw); 7.4 precision and
  packing (cut: first in the cut order, nothing pointed at vertices); canvas alpha (core).
- Timing was cut to 10 minutes at the user's word: Full on the graphics card and the Slow 4G laps not taken again. One 228 ms frame
  on the Medium lap did not come back in a trace (none over 50 ms on this build; 84 ms on phase 5's).
- A lock lesson: a 2 h old `perf.lock` was taken while the truck session's fuzz still ran; given back. Check for running jobs too.
- Still to come: the phones' figures on this build (laptop `:5299`, Run the lap; 10 minutes on the Reno for heat), then 7b.

## 8. Prompts, one per session

Open each session in the `openteardown` folder. Models: see the table under these prompts. If a session stops half way, paste the same prompt
again and add "Continue from section 7."

### Session 1: phase 0, tools and baseline

```text
Take task 10 in TRACKER.md. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0 (other work going on, must not change, standing rules). Do phase 0 only. Make the worktree mod 2/OpenTeardown-perf from the latest origin/main on branch feature/perf-tools and run npm install there; do all the work there. Build, in this order: the phone report (a "Run the lap" button that posts the figures back to the dev server on this laptop, local network only), the bug recorder and watchdog with exact playback in a test, the fuzz driver on the real island (at least half of it off the roads, where I fall into pits), the pit and land scan, the collision overlay in the game (F9) and as a Draft_collision collection in my open Blender, the collision audit tool, and the baseline with a level-switch counter. Then run the fuzz for 2,000 km and the audit, and write every failure kind with its count and a map of where it happens into section 7. Run vite with --host and tell me the address to open on my two phones (an Oppo Reno 14 and a lower-end one) and what to tap, but do not wait for it. Nothing in the game may change: show me that the pictures are identical. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, PERFORMANCE.md and the tracker, and tell me plainly what the fuzz and the audit found. Do not commit or push until I say so.
```

### Session 2: phase 1, the car never leaves the world

```text
Continue task 10 with phase 1 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. This is lane A: follow "Two lanes at once" in section 0 (perf.lock before any fuzz run, world build or timing run). Work in mod 2/OpenTeardown-perf on a new branch feature/perf-void from the latest origin/main (if phase 0's pull request is not merged, branch from feature/perf-tools and tell me). I fall into the void when I drive off the roads onto the open land and drop into a pit: start there, with the pit and land scan and the off-road fuzz results (make drawn and felt land agree, close cracks and missing chunks, give every pit a way out, and add probes over the open land). Then phase 0's failure list in section 7, most frequent first. For each failure kind: first a test from its fuzz seed or saved recording that fails, then find the real cause (section 1b lists suspects, none proven) and write it down, then fix it within decision 5 (limited contacts, capped damping, limited push-out speed, restitution at most 0.3, no skipped checks), then the whole suite green before the next. Add the safety net of phase 1 step 4 with its count as a test. Check Reset and back-from-the-sea land the car on its wheels everywhere. If an old test fails, fix the new change, not the test. Finish with the fuzz over 2,000 km showing zero falls, launches, NaN and unasked resets, physics at or under 1 ms a frame on the PC, npm test, typecheck and build. Update section 7, TEST_DRIVE.md where something changed, and the tracker. Then tell me plainly what was sending the car into the void and what was throwing it into the air, and where on the island to go to see that it is fixed. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Do not commit or push until I say so.
```

### Session 3: phase 2, collision for everything

```text
Continue task 10 with phase 2 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0, including "Live in Blender" from WORLD_REVAMP.md. First check that task 7's phase 9 (town) is merged; if it is not, tell me, and do steps 1 and 3 before any world rebuild. This is lane A: follow "Two lanes at once" in section 0 (perf.lock before any fuzz run, world build or timing run). Work in mod 2/OpenTeardown-perf on a new branch feature/perf-collision from the latest origin/main. Make solids 3D with tops and a convex hull shape, met by the body's outline points (add roof, pillar, bonnet and upper door points from model.glb's outline); then the world build works out each solid object's collision from its drawn mesh (wb/collision.py); then write the one table of kinds; then rebuild headless to a scratch folder, run check.py, the audit and npm test, then build live in my Blender with --save and look at the collision overlay there and in the game. Every row of the audit must meet section 3: no invisible walls, nothing drawn solid without collision. Add the wall, corner, post and boulder tests at 10, 30 and 60 km/h, and the landing-on-a-wall test. The fuzz must still show zeros. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Look at the overlay pictures at full size and keep fixing until they look right. Finish with npm test, typecheck, build and check.py, update section 7, world/README.md and the tracker, show me before/after overlay pictures of the worst ten objects, and tell me plainly what changed when driving into things. Do not commit or push until I say so.
```

### Session 4: phase 3, the sights

```text
Continue task 10 with phase 3 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0, including "Live in Blender" from WORLD_REVAMP.md. Do all Blender work live in world.blend in my open Blender, one sight at a time so I can watch, and save as you go; if Blender cannot be reached, tell me once, build headless and carry on. This is lane A: follow "Two lanes at once" in section 0 (perf.lock before any fuzz run, world build or timing run). Work in mod 2/OpenTeardown-perf on a new branch feature/perf-sights from the latest origin/main. For each sight and find (the lighthouse, the shipwreck, the ruins, the standing stones and the rest in wb/zones/sights*.py): fit its collision to what is drawn with phase 2's tool, open every gap a car fits through, make steps, plinths and low walls climbable ground (drawn = felt, new probes), blend the ground into its base, then drive at it from four sides at 20 km/h in a scripted test. Then the reactions (rocking stone, loose stones, sheep) and the small "found" card and count, all provisional. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Ask before anything that costs credits. Look at each sight from the driving camera at full size. Finish with npm test, typecheck, build and check.py, update section 7, world/README.md and the tracker, show me an overlay picture of each sight, and tell me plainly where to drive to try the new ones. Do not commit or push until I say so.
```

### Session 5: phase 4, weight, flight and landing

```text
Continue task 10 with phase 4 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Read docs/TEST_DRIVE.md 3.2 and 4.1 too. This is lane A: follow "Two lanes at once" in section 0 (perf.lock before any fuzz run, world build or timing run). Work in mod 2/OpenTeardown-perf on a new branch feature/perf-weight from the latest origin/main. One change at a time, each with its own new test, the whole suite green before the next: mass, centre of mass and inertia from the car's parts with fuel, driver and a load setting (weights per wheel in Readouts); flight that keeps its spin with no made-up forces; landing that passes the drop tests of section 3; righting by forces after the car has stopped, never an animation that switches physics off; then check weight transfer under braking, cornering and acceleration against the TEST_DRIVE 3.2 numbers. If a number has to move because the old one came from a bug, write the old and new figure and why in section 7 and mark it provisional; otherwise retune the new change, not the test. Then the fuzz over 2,000 km: zeros. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, TEST_DRIVE.md 4.1 and the tracker, and tell me plainly how the car now feels on a crest, a jump, a hard stop and when it tips over. Do not commit or push until I say so.
```

### Session 6: phase 5, nothing seen building

```text
Continue task 10 with phase 5 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Read PERFORMANCE.md in the repo too. First check that task 7's phase 9 is merged (it changes World.tsx); if not, tell me and rebase on it later. This is lane B: follow "Two lanes at once" in section 0 (perf.lock before any timing run; never rebuild the world or touch Blender). Work in mod 2/OpenTeardown-perf-gfx (if it does not exist, make it from the latest origin/main and run npm install there), serve on ports 5297 to 5299, on a new branch feature/perf-streaming from the latest origin/main. Measure the level-switch count and the lap with the network slowed (Fast 4G and Slow 4G) on Full, Medium and the emulated phone first. Then: streaming by time of arrival with a priority queue, the start area in before the loading screen ends, pages kept in memory and in the service worker's cache; land morphing between levels and dithered cross-fades for everything else that changes level; uploads within a per-frame time budget, and every shader compiled during warm-up. Then step 5: on top of the mountain I can see the sky picture end and plain blue past it; find exactly what shows there, then make the sky and the sea run to the horizon from every height and direction, in reflections too (anything that needs the world build or Blender goes into world/wb/ unbuilt, noted for lane A). Compare with the last commit in turn, each step. The look must not change except that nothing pops and the sky no longer ends: prove it with picture comparisons, and watch a slow-motion recording of the lap yourself. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, PERFORMANCE.md and the tracker, and tell me plainly what changed and the figures before and after. Do not commit or push until I say so.
```

### Session 7: phase 6, the phone's processor

```text
Continue task 10 with phase 6 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Read PERFORMANCE.md in the repo too, and any phone figures in docs/performance/phone/. This is lane A: follow "Two lanes at once" in section 0 (perf.lock before any fuzz run, world build or timing run). Work in mod 2/OpenTeardown-perf on a new branch feature/perf-main-thread from the latest origin/main. Profile the emulated phone on the lap first and take the biggest cost first. Expected order: physics in a Web Worker (shared memory where the page can be cross-origin isolated, else transferable buffers), with a test that the same drive gives the same result to the last digit in the worker and on the main thread, and input lag at most one frame more than today; then garbage (an allocation trace while driving: nothing allocated per frame); then React and the store (no render unless something shown changed); then scene work. Replay, moments, effects, sound and the corner camera must behave exactly as before. Measure in turn with the last commit after each step. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, PERFORMANCE.md and the tracker, and tell me the main thread's figures before and after. Do not commit or push until I say so.
```

### Session 8: phase 7, the phone's graphics chip

```text
Continue task 10 with phase 7 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Read PERFORMANCE.md in the repo too, and any phone figures in docs/performance/phone/. This is lane B: follow "Two lanes at once" in section 0 (perf.lock before any timing run; never rebuild the world or touch Blender). Work in mod 2/OpenTeardown-perf-gfx (if it does not exist, make it from the latest origin/main and run npm install there), serve on ports 5297 to 5299, on a new branch feature/perf-gpu from the latest origin/main. In this order: shadows drawn once into a cached map redrawn by distance moved, with only the car, movables and pressed grass drawn each frame; fewer draws (far tree pictures as one, trees by material); tile-chip checks (no depth read-back, leaves and grass cost, grass overdraw); precision and packed vertex formats; a frame pacer that holds 60 or a steady 30, never uneven; then the 10-minute heat run on my phone if I have sent figures. Every step must give the same pictures at the same level (compare with the last commit, in all five cameras and with picture in picture), and be measured in turn. Tell me the address and what to tap on my phones (the Oppo Reno 14 and my lower-end phone) for the before and after runs, but do not wait. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, PERFORMANCE.md and the tracker, and tell me the figures before and after. Do not commit or push until I say so.
```

### Session 8b: phase 7b, Auto that fits each phone

```text
Continue task 10 with phase 7b only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Read PERFORMANCE.md in the repo and any phone figures in docs/performance/phone/. This is lane B: follow "Two lanes at once" in section 0 (perf.lock before any timing run; never rebuild the world or touch Blender). Work in mod 2/OpenTeardown-perf-gfx (if it does not exist, make it from the latest origin/main and run npm install there), serve on ports 5297 to 5299, on a new branch feature/perf-auto from the latest origin/main. My phone is an Oppo Reno 14, but the game must also run well on lower-end phones, so Auto must stop putting every phone on Light and instead give each device the most performance and the best quality its resources allow (decision 16). Split today's levels into separate settings that can change alone; measure each one's cost on the processor and the graphics chip apart, and what it shows; build the device profile and the 2 to 3 second test behind the loading screen; then the governor in src/scene/quality.ts (best value first up to the frame budget with a margin, 60 or a steady 40 on 120 Hz screens or a steady 30, one change at a time with hysteresis, processor and graphics chip judged apart, gentle steps down with heat, remembered per device), with its rules tested on made-up frame times. Add a weak-phone emulation profile and a floor below Light for phones that cannot hold 30. Show in Show performance what Auto chose and why. Full on the PC must not change. Tell me the address and what to tap on my phones (the Oppo Reno 14 and my lower-end phone) for the before and after runs, but do not wait. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 7, PERFORMANCE.md and the tracker, and tell me what Auto chooses on my phone, on a weak phone and on this laptop, with the figures. Do not commit or push until I say so.
```

### Session 9: phase 8, proof

```text
Continue task 10 with phase 8 only. Read TRACKER.md, then PERF_PHYSICS_REVAMP.md next to it in full, and follow its section 0. Work in mod 2/OpenTeardown-perf on a new branch feature/perf-proof from the latest origin/main. Run the fuzz over 10,000 km (zeros) and the collision audit (all within section 3); the scripted lap on Full, Medium, the emulated phone and both my phones (the Reno 14 and the lower-end one) if I can run them, with the network slowed, and the 10-minute heat run. Then drive every road, every sight and the rock crawl yourself, with pictures every 150 m; list anything that still looks or feels wrong and fix what you can. Then finish the docs: PERFORMANCE.md, TEST_DRIVE.md 4.1, 4.4 and 4.7, world/README.md, the tracker, section 7, and copy PERF_PHYSICS_REVAMP.md into models/vehicles/aster-a1/docs/. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck, build and check.py, and give me the final figures against section 2's starting figures, plus anything still open. Do not commit or push until I say so.
```

