# Titan: a heavy 8x8 truck with real mechanics

Status: **planned 2026-12-23, nothing built yet.** Tracker task 12. This is the brief for the sessions that do the work.
It lives next to `TRACKER.md`, outside git, so every session sees the same copy whatever branch it is on. Each session
updates section 8 here. The last session copies the finished brief into the repo (`models/vehicles/titan/docs/TRUCK.md`).

The user's request (2026-12-23), in their words cut down: after the physics revamp (task 10), **introduce a truck**. A fully
fledged truck, **implemented in detail: the mechanics, engine, differentials, everything.** An **18-speed gearbox with low and
high range and gear shifting, a clutch**, everything. **No trailer now** (another session). **First make sure the physics and the
mechanisms work perfectly; the design and looks can be revamped later, in another project.** Reference pictures are in
`mod 2/truck reference/` (three pictures).

So this task builds **the working machine**: every system modelled as it really works, proven by tests, drivable on the island,
with a plain but correctly sized model whose moving parts move. A good-looking body comes in a later task.

## 0. Start here

1. Read, in this order: `TRACKER.md`; this file in full; in the repo `models/vehicles/aster-a1/docs/TEST_DRIVE.md` sections 4 (the
   vehicle model, all of it), 7, 8 and 9; `PERF_PHYSICS_REVAMP.md` next to this file, sections 4 and 7 (what task 10 changed in contacts,
   solids, mass, the bug recorder, the fuzz driver and the physics worker); `docs/ADDING_A_MODEL.md`. Then the code you will lean on:
   `src/sim/vehicle.ts`, `drivetrain.ts`, `tyre.ts`, `contactPatch.ts`, `testDrive.ts`, `engineVoice.ts` in the car's pack.
2. Set tracker task 12 to `working` with the date. Do the phases in section 6 in order within your lane (below), **one session per
   prompt in section 10**. Each phase ends in a state that is safe to merge into `truck` (below) and from there into `main`: nothing breaks and the car is unchanged. The truck itself stays hidden from players until phase 9 (see "Ships as" under each phase); until then you see each phase as tests, plots and pictures. Tick section 8 as you go, so the next session can pick up if one
   stops half way.
3. **Beside task 10, not after it** (the user, 2026-12-24; until then "task 10 comes first"). The truck is finished while task 10 is still
   open, and without a clash: until task 10's phase 8 is merged into `main`, the truck **never edits, moves or deletes a file of the car's
   pack** (`models/vehicles/aster-a1/`) or of `packages/`, except the one seam of phase 9 in `World.tsx`. It uses the car's code only by
   importing it, read-only, from the entry points in "What the truck borrows from the car" (below). What it needs that task 10 has not
   finished (3D solids, the physics worker) it does without, or keeps as its own copy in its pack, listed in section 8. **Phase 5 (the
   join) comes last,** after phase 12 and after task 10 is merged: it moves what both vehicles share into `packages/drive` and replaces
   the copies. Phases 6, 7 and 9 to 12 do not wait for task 10. *Provisional*, as the order below.

Paths below are relative to `models/vehicles/titan/` unless they start with `packages/`, `apps/`, `docs/` or `models/`.

### Branches

The user's rule (2026-12-23): **the truck has its own branch, `truck`. Every phase's work goes into `truck`, not into `main`.**

- **`truck`** is made once, by phase 0, from the latest `origin/main`. Pushing it to GitHub is a push like any other: it waits for the
  user's word. Until it is pushed, phase 0's work stays local.
- **Each phase** works on its own `feature/truck-…` branch made from the latest `origin/truck`, and its pull request **targets `truck`**.
  Never open a truck pull request against `main`, and never push to `truck` directly: the user merges each pull request, as with `main`.
- **Keeping up with `main`:** before opening a pull request, merge the latest `origin/truck` **and the latest `origin/main`** into the feature
  branch, and run the whole suite again. So `truck` takes in `main`'s changes phase by phase, and the final merge into `main` stays small.
  This matters most for phase 5, which moves the car's shared code: the longer `truck` stays behind `main`, the harder that move merges.
- **Task 10 reaches the truck through `main`:** every phase merges `origin/main` before its pull request, which brings in whatever task 10
  has merged by then; none of them needs task 10 finished. Phase 5 (the join, last) waits until task 10 is merged into `main`.
- **`truck` into `main`** only when the user says. *Provisional:* one pull request from `truck` into `main` after phase 9 (the first drivable
  Titan), and the rest after phase 12, then the join. Before it, the car's proof (section 4, "The car") is run again on `truck`. It may go in
  before task 10 is finished; from then on task 10's pull requests run the truck's tests too (`PERF_PHYSICS_REVAMP.md` section 0).

### Two lanes at once

After phase 0, two sessions may run at the same time, one in each lane. Never two in the same lane.

| Lane | Phases, in order | Worktree | Ports | Owns |
|---|---|---|---|---|
| **A: mechanisms** | 1, 2, 3, 4, then 7 | `mod 2/OpenTeardown-truck` (made by phase 0) | 5397, 5398, 5399 | `src/sim/engine*.ts`, `clutch.ts`, `gearbox*.ts`, `shifter.ts`, `driveline*.ts`, `air.ts`, `brakes.ts`, `assists.ts`, `truck.ts`, `tests/` for those, `tests/bench/` |
| **B: chassis, model, shared core** | 6, 8 (done), then 5 last (the join) | `mod 2/OpenTeardown-truck-core` | 5497, 5498, 5499 | `src/sim/chassis*.ts`, `axle.ts`, `leafSpring.ts`, `bogie.ts`, `steering.ts`, `truckTyre.ts`, the truck's copies (section 8), `blender/`, `model.glb`, `data.json`, the truck's Blender window (port 9877, below); in phase 5 only, after task 10: `packages/drive/` (new) and the car pack's `src/sim/` and `src/world/` while moving them |

Phase 0 runs first and alone. Phase 7 (lane A) and phase 8 (lane B) may run at the same time. Phases 9, then 10 and 11 (these two may run
at the same time, one per lane's worktree), then 12 come after, one lane at a time. Phase 5, the join, comes last, once task 10 is merged.

Rules while both run:

- **Stay in your lane's files.** Both lanes code to the interfaces phase 0 writes in `src/sim/contracts.ts` (section 3.11). A change to
  `contracts.ts` or `src/spec.ts` is the smallest possible, noted in section 8, and whoever merges second keeps both sides.
- **Timing takes the laptop to itself.** Use task 10's `perf.lock` next to `TRACKER.md` (lane, phase, time) before any timing run, fuzz run
  or long bench run; delete it when done. If it is held and under two hours old, do other work and look again later. Up to four sessions
  share it now (task 10's two lanes and these two): the long runs queue, so start yours as soon as it is free.
- **Two Blenders, one each** (the user, 2026-12-24): task 10 builds the world in the user's Blender on port 9876 (the `blender` tools); the
  truck works in a second Blender window on **port 9877**, through the **`blender-truck` tools** (`openteardown/.mcp.json`). Use only
  `blender-truck`'s tools, never `blender`'s, so the two never open a file in each other's window. The second window: open Blender, open
  `blender/truck.blend`, set Port to 9877 in the MCP for Blender panel (the side panel, N) before starting its server; the port is kept in
  the scene, so a saved `truck.blend` keeps it. If `blender-truck` cannot reach a Blender, say so once, build headless and carry on. A
  session started before 2026-12-24 13:55 does not have the `blender-truck` tools: restart it. Never open `world.blend` in the truck's
  window, nor `truck.blend` in task 10's. Neither window renders while the other lane holds `perf.lock` for timing.
- **This file is shared.** Edit only your own phase's row and notes in section 8, and read the file again just before each edit.
- **Order of merging:** each lane's pull requests go into `truck` in its own order; before opening one, merge the latest `origin/truck` and
  `origin/main` into the branch and run the whole suite again (section 0, "Branches").

### Other work going on at the same time

- **Task 10** (performance, collision and physics revamp) is the base. Its brief is `PERF_PHYSICS_REVAMP.md` next to this file. If any of
  its phases is still open when a phase here needs it, tell the user and work on what does not clash.
- **Task 5** (the hybrid Aster Lumen, `mod 2/OpenTeardown-lumen`) is a second pack too. It copies nothing from the car. Do not touch it,
  but look at how it is laid out.
- Leave `OpenTeardown`, `OpenTeardown-world`, `OpenTeardown-car`, `OpenTeardown-lumen`, `OpenTeardown-ui` and task 10's worktrees alone.
  Stop only servers you started.

### What the truck borrows from the car (until the join)

Until task 10 is merged and phase 5 has made `packages/drive`, the car's pack is task 10's to change. The truck only reads it:

- **Imported, read-only, these entry points only:** `src/world/ground.ts` (`Ground`, `Solid`, `SurfaceGrip`, `flatGround`, the surfaces),
  `src/world/terrainNode.ts` (`loadTerrainFromDir`: bench, scripted drives and fuzz in Node), `src/world/terrain.ts` (`Terrain`, in the
  browser), `src/sim/drivetrain.ts` (the bench's comparisons, as now), `src/sim/tyre.ts` (`tyreForces` and its helpers, given the truck's own
  numbers where they take them), and the world's export through the car pack's vite alias. Phase 10 adds `src/sim/engineVoice.ts`
  (`EngineVoice` and its types: it takes the truck's figures, as the session 11 prompt allows). Anything more is a copy.
- **Copies in the truck's pack,** each marked `shared at the join (TRUCK.md phase 5)` and listed in section 8: the rigid body and the
  contact rule (task 10's `CONTACT` and its figures, from `vehicle.ts`), the tyre if it cannot take the truck's numbers, a watchdog and fuzz
  driver for the truck (task 10's rules: falls, launches, NaN, unasked resets), the test drive's shell (rig, store, cameras), and the engine
  voice if it cannot take the truck's figures. When task 10 improves the original before the join, the copy takes the change too (note it).
- **A solid shape the truck's contacts do not know** (task 10's phase 2 adds 3D and convex solids) is met as its bounding box
  (*provisional*), so the truck never drives through something new; the join replaces this with the shared code.
- **If task 10 changes one of these entry points,** it keeps the old form working or updates the truck's use in the same pull request
  (`PERF_PHYSICS_REVAMP.md` section 0 says so). The truck changes none of them.
- **The one seam:** phase 9 gives `World.tsx` (task 10 lane B's file) one optional input saying which vehicle the world follows and draws,
  the car by default, so the car's test drive and pictures are unchanged. A few lines; whoever merges second keeps both sides. **Done in
  phase 9** (`follow`: place, lamps, setWorld; section 8, phase 9 notes). The shell for any vehicle is made at the join.

### Must not change

- **The car.** The Aster A1 drives exactly as before: every car test passes, and a recorded drive (task 10's bug recorder) plays back
  **to the last digit** before and after phase 5 moves shared code. Its pictures are identical.
- **The world.** No new roads, zones or sights, and no change to `world/export` in this task. `roads.json` stays byte-identical. Where the
  truck does not fit (a gate, a challenge, a gap) it is written down in section 8 for the user; the world is not changed for it.
- **Drawn = felt** (TEST_DRIVE 3.4, task 10 section 3) holds for the truck: what each tyre, axle and body point feels is what is drawn.
- **No 3D code in `src/sim/`. No allocation in the physics step. Same input, same drive** (replays, moments, tests and task 10's worker
  depend on it).
- **Nothing copied from the reference pictures but the kind of truck.** They look like screenshots from a commercial game. Take the layout,
  proportions and kind of machine from them; never the names, logos, badges, lettering, number plates or exact shapes. Do not put the
  pictures in the repo.

### The user's standing rules

- Never mention the AI assistant in commits, pull requests or GitHub comments (no co-author trailer, no "generated with").
- Commit, push and deploy only when the user says so.
- Don't wait for answers: take the recommended option, mark it provisional here, carry on. (Commits, pushes and deploys still wait.)
- Update the tracker and this file's section 8 as work happens.
- Blender work is done live in the user's open Blender (the truck's own window on port 9877, `blender-truck`), in small visible steps, drafts in `Draft_<name>`, saving after each piece; never
  write a `.blend` headless while Blender has it open. If Blender cannot be reached, say so once, build headless and carry on.
- No personal details in any request to an outside service.
- Look at your pictures at full size, and drive it. A phase is not done because the numbers pass.

## 1. The truck

**What the references show** (`mod 2/truck reference/1.jpeg` to `3.jpeg`): a **cab-over heavy rigid truck with four axles**, the
**front two steered** and a **rear tandem**, single wide tyres on every wheel. Picture 1 is a flatbed on road tyres (an 8x4 road
truck); pictures 2 and 3 are a bare chassis behind the cab on off-road tyres, with a fuel tank between the second and third axles,
leaf springs and dampers at the front, and in picture 3 climbing a rock face with the axles twisted against each other. A raised cab
with a sleeper-less day cab, a grille low between the lamps, big mirrors.

**What we build** (*provisional*, section 9):

- **The Titan**, a fictional **8x8 heavy chassis cab**: four axles, axles 1 and 2 steered, all eight wheels drivable. A switch takes
  the front axles out of drive (8x4, for the road) or puts them in (8x8). Bare chassis behind the cab, as in pictures 2 and 3, with a
  **ballast setting** (none, half, full payload: a strapped block on the frame) so the physics can be tried laden. No trailer, but the
  frame's rear crossmember, the air system and the mass model leave room for one (section 3.12).
- **Every mechanism really modelled:** a six-cylinder turbo diesel with electronic control, engine brake and exhaust brake; a twin-plate
  clutch with air assist and a clutch brake; an **18-speed range-splitter gearbox with a non-synchronised main box**, a synchronised
  range and a splitter, worked by an H lever, a range switch and a splitter button; a transfer case with a lockable centre differential and
  front drive switch; inter-axle differentials in both tandems and a differential in each axle, all lockable; hub reductions; air
  brakes with spring parking brakes; leaf-sprung solid axles at the front and a walking-beam bogie at the rear; twin-steer power steering.
- **A plain model** (phase 8): correctly sized and placed, every moving part a separate, named, rigged object (wheels, axles, beams,
  springs, steering arms, propshafts, the gearbox's shafts and collars, the clutch), a simple cab you can sit in. No styling effort.

## 2. Specification

All figures are **illustrative and provisional**: the truck is fictional. They are chosen to be plausible for a 2020s European 8x8 off-road
chassis cab. Phase 0 checks them by hand calculation (section 4's targets come from them) and writes them into `src/spec.ts`, the one
place every module and the Blender build read them from. A change later is made there, noted in section 8, and the bench run again.

### 2.1 Size and mass

| | Value |
|---|---|
| Axle spacing | 1 to 2: 1.70 m · 2 to 3: 3.05 m · 3 to 4: 1.45 m (bogie centre 4.025 m behind axle 2) |
| Overhangs, overall | front 1.45 m, rear 0.95 m; length 8.60 m, width 2.55 m, cab roof 3.35 m, frame top 1.25 m |
| Track | 2.05 m all axles |
| Ground clearance | 0.40 m under the axle housings (hub reductions raise the axles), 0.62 m under the frame |
| Approach / departure / breakover | about 30° / 40° / 25° |
| Mass, empty, full fuel, driver | **14,200 kg**: axles 1 and 2 3,700 kg each, axles 3 and 4 3,400 kg each |
| Ballast | half 8,000 kg, full 16,000 kg (gross 30,200 kg), on the frame between axles 2 and 4 |
| Unsprung, per axle | front 850 kg, rear 950 kg (beam, hub reductions, drums, two wheels) |
| Centre of mass, empty | 1.15 m up; laden, from the ballast's own height (summed as in task 10 phase 4) |
| Body inertia | summed from the parts table (task 10's method); expected about roll 9,000, pitch 62,000, yaw 64,000 kg·m² |

### 2.2 Engine

| | Value |
|---|---|
| Kind | 12.8 l, six cylinders, four valves, turbocharged and intercooled, common rail; a 90° V6 firing 1-4-2-5-3-6 since task 13 (it was a straight six, 1-5-3-6-2-4) |
| Torque, power | 2,300 N·m from 1,000 to 1,400 rpm; 338 kW (460 hp) at 1,800 rpm; curve as a table in `spec.ts` |
| Speeds | idle 600 rpm; green band 1,000 to 1,500; peak power 1,800; governor from 1,900, cut 2,150 no load |
| Turbo | 2.4 bar boost at full load from 1,200 rpm; without boost the engine makes about 45 % of its torque (smoke limit); spool time about 1.2 s at 1,000 rpm, 0.4 s at 1,800 |
| Rotating inertia | 3.2 kg·m² (crank, flywheel, clutch pressure plates) |
| Engine brake ("Jake brake") | compression release, 2 stages (3 then 6 cylinders), with the exhaust brake as stage 0: about 120, 220 and 330 kW at 2,100 rpm. It must really work (3.1), not only be a figure |
| Fuel | 400 l tank; specific consumption 190 to 230 g/kWh across the map |
| Control | accelerator asks for torque; idle governor; all-speed hand throttle (crawl rpm hold, *provisional*); road speed limiter 90 km/h |

### 2.3 Clutch

Twin dry plates, 430 mm, air-assisted pedal. Holds 3,200 N·m clamped (1.4 times the engine). Bites from 85 % of pedal travel up, as the
car's does (TEST_DRIVE 4.5), with a longer, gentler build. **Clutch brake** in the last 5 % of the pedal's travel: a friction disc on the
input shaft, about 80 N·m, that stops the gearbox's shafts so a gear can be selected at a standstill. Heat and wear as the car's clutch,
scaled to the plates' mass.

### 2.4 Gearbox: 18 speeds

Three sections in a row, each a dog clutch (section 3.3):

- **Main box, not synchronised:** deep (L), 1, 2, 3, 4 and reverse. Ratios L 3.85, 1 2.29, 2 1.62, 3 1.17, 4 0.86, R 4.03
  (the published RTLO-18918B figures since 2026-12-29; SPEC.md, section 2).
- **Range, synchronised, air-shifted:** low 3.74, high 1.00. Low range gives L and 1 to 4; high range turns 1 to 4 into 5 to 8.
- **Splitter, air-shifted, dog clutch:** low (direct) 1.00, high (overdrive) 0.8525 (a 17 % step).

The screen, the switches and the messages name gears LL, LH, 1L, 1H … 8L, 8H: the second letter is the splitter's side, L (direct, lo below)
or H (overdrive, hi). At the user's word; D and OD were tried on 2026-12-29 and taken out the same day.

| Gear (1 to 18) | Lever, range, split | Ratio | km/h at 1,800 rpm |
|---|---|---|---|
| 1, 2 | L low, lo / hi | 14.4, 12.3 | 4.7, 5.5 |
| 3, 4 | 1 low, lo / hi | 8.56, 7.30 | 7.9, 9.3 |
| 5, 6 | 2 low, lo / hi | 6.06, 5.17 | 11.2, 13.1 |
| 7, 8 | 3 low, lo / hi | 4.38, 3.73 | 15.5, 18.2 |
| 9, 10 | 4 low, lo / hi | 3.22, 2.74 | 21.1, 24.7 |
| 11, 12 | 5 (1 high), lo / hi | 2.29, 1.95 | 29.6, 34.8 |
| 13, 14 | 6 (2 high), lo / hi | 1.62, 1.38 | 41.9, 49.1 |
| 15, 16 | 7 (3 high), lo / hi | 1.17, 0.997 | 58.0, 68.0 |
| 17, 18 | 8 (4 high), lo / hi | 0.86, 0.733 | 79.0, 92.6 (limited to 90) |
| R1 to R4 | R low lo / hi, R high lo / hi | 15.07, 12.85, 4.03, 3.44 | 4.5, 5.3, 16.8, 19.8 |

Speeds use the axle ratio 5.80 and rolling radius 0.58 m (below). L is offered only in low range; the lever's deep slot is blocked in
high range. The gate (lever positions, with the neutral rail across the middle):

```
   R       1/5      3/7          range switch on the front of the knob: down = low (L, 1-4), up = high (5-8)
   |        |        |           splitter button on the side of the knob: lo / hi
   +--------+--------+   <- neutral, spring-centred on the 1/5 - 2/6 rail
   |        |        |
   L       2/6      4/8
```

### 2.5 Driveline after the gearbox

| | Value |
|---|---|
| Transfer case | one speed (1.00), centre differential splitting 40 % to the front pair, 60 % to the rear pair; centre lock; front drive switch (8x4 / 8x8) |
| Inter-axle differentials | one in each tandem (axles 1-2 and 3-4), 50:50, each lockable |
| Axle differentials | in each of the four axles, open, each lockable (cross-axle locks) |
| Axle ratio | 5.80 overall: crown wheel 1.93, hub reduction 3.00 |
| Locks, as the driver works them | one rotary switch: 0 none · 1 longitudinal (centre and both inter-axle) · 2 plus the rear cross-axle locks · 3 plus the front cross-axle locks, as real 8x8s do |
| Propshafts | gearbox to transfer case, transfer case to each tandem, between the axles of each tandem; each with two universal joints (their angles drawn, their speed ripple *not* modelled) and torsional give |

### 2.6 Axles, suspension, steering

| | Value |
|---|---|
| Front axles 1 and 2 | solid steered axles on parabolic leaf springs, 260 kN/m a side, with dampers and an anti-roll bar each; travel +0.12 / −0.14 m; rubber bump stops |
| Rear axles 3 and 4 | a walking-beam bogie: on each side a leaf spring pivots on a trunnion bracket on the frame, its ends on the two axles, so the axles share the load and twist against each other; spring rate 600 kN/m a side at the trunnion, progressive under load; no dampers (leaf friction damps); ±0.25 m difference between the two axles' ends |
| Leaf friction | between the leaves, about 5 % of the spring's load, as Coulomb friction smoothed over 2 mm |
| Steering | power-assisted recirculating ball, 22:1 overall at axle 1, 5.5 turns lock to lock; axle 1 inside wheel 45°, axle 2 about 30° by a relay linkage; both aim for a turning centre level with the bogie's middle; turning circle about 22 m wall to wall |
| Frame | ladder frame; *optional* (phase 6, cut first): one twist between its front and rear halves, about 6 kN·m per degree |

### 2.7 Tyres and wheels

| | Value |
|---|---|
| Size | 14.00R20 off-road single (about 1.20 m tall, 0.375 m wide); rolling radius 0.58 m loaded |
| Wheel | 170 kg with rim, 36 kg·m² with the drum and hub; ten studs |
| Vertical stiffness | about 1.1 MN/m at 7 bar |
| Grip | peak 0.8 on dry asphalt (lower than the car's, as heavy tyres are), falling with load as tyre.ts's load sensitivity does; longer relaxation length than the car's |
| Pressure | 7 bar; *optional* central tyre inflation 2 to 7 bar (phase 6, cut early): softer, longer patch, more grip on loose ground, a speed limit when low |

### 2.8 Air, brakes and electrics

| | Value |
|---|---|
| Compressor | engine-driven, flow rising with rpm; governor cuts in at 7.2 bar, out at 8.5 bar; the dryer purges each cut-out (sound) |
| Reservoirs | two service circuits (front axles, rear axles), a parking circuit and an auxiliary one (gearbox shift cylinders, clutch assist, horn), each with its own pressure |
| Service brakes | air-over drum on every wheel; 10 kN·m a wheel at 8 bar; chamber pressure lags the pedal by about 0.3 s; drums heat and fade |
| Parking brake | spring brakes on axles 3 and 4: on when their chamber is empty, released above 5.5 bar; a hand valve on the dash. Pressure below 5.5 bar puts them on by itself |
| Low air | warning lamp and buzzer below 5.0 bar |
| ABS | per wheel, as the car's ABS does |
| Endurance braking | engine brake and exhaust brake (2.2); a stalk with four positions (off, 0, 1, 2) and blending with the brake pedal's first travel (*provisional*) |
| Electrics | 24 V; only the lamps needed to drive by night here (dipped and main beam, tail, brake, reversing, indicators, a beacon). The rest belongs to the later looks task |

## 3. How each system works

How each is modelled. The common rule of TEST_DRIVE 4: SI units, no allocation in the step, explicit where stable and implicit where stiff,
every number from `spec.ts`.

### 3.1 Engine

- **Torque asked for** from the accelerator (0 to 1) through a pedal map; the idle governor (a PI controller holding 600 rpm) adds what
  idling needs; the hand throttle, when set, holds a chosen rpm the same way. The **high-speed governor** fades torque from 1,900 to
  2,150 rpm; the **road speed limiter** fades it above 90 km/h.
- **Torque given** is the lesser of that and what the fuel allowed by the **boost** gives: `full(rpm) × (0.45 + 0.55 × boost / boostFull(rpm))`.
- **Boost** follows a first-order lag towards the boost the exhaust's energy can make (fuel × rpm), with a time constant that shrinks with
  exhaust flow (2.2). This gives turbo lag: floor it at 1,000 rpm and the torque comes in over a second.
- **Friction and pumping** as the car's, scaled; **engine brake** stages add their torque against the crank when the accelerator is off,
  above 900 rpm, and only while the clutch passes torque.
- **The engine brake ("Jake brake") and the exhaust brake, working as they really do** (user, 2026-12-23: it must work, not just be in
  the table). The exhaust brake (stage 0) closes a flap in the exhaust: the pistons push against back pressure. The compression-release
  brake opens each cylinder's exhaust valve near the top of its compression stroke, so the work done compressing the air is thrown away
  instead of pushing the piston back down: stage 1 on three cylinders, stage 2 on all six. Each is switched by the stalk and acts only
  when it may: accelerator fully off, engine above 900 rpm, the clutch up (pressing the clutch or touching the accelerator cuts it within
  0.1 s, *provisional*), and it comes back by itself when they are let go. Its torque grows with rpm (spec `ENGINE_BRAKE`), it feeds no fuel,
  and it shows as negative engine torque in Readouts. With the stalk off the truck still slows on its service brakes alone (phase 4's fade
  run without it). Hand throttle and cruise do not fight it: the brake wins and the readout says so (*provisional*).
- **Starter** turns the crank for about 1 s; a diesel needs no warm-up here (*provisional*: a cold start is out of scope).
- **Stall:** below 300 rpm. A big diesel with a heavy flywheel is hard to stall: in L at idle it creeps with no accelerator at all.
- **Fuel** flow from the specific consumption map; the tank empties (a 400 l tank lasts the whole of any drive, so it is shown, not a limit).

### 3.2 Clutch

As the car's (`clutchEngagement`, friction torque with tanh slip, heat), with two plates, the 3,200 N·m capacity and the **clutch brake**:
a friction torque on the input shaft only while the pedal is in its last 5 % **and** the main box is in neutral. Using it while the truck
moves heats it and is reported ("The clutch brake is for a standstill"). The pedal's air assist only changes how far a touch pedal travels
for the same foot force: it does not change the physics.

### 3.3 Gearbox

**This is the heart of the task.** No gear may engage because a key said so: every engagement happens when the parts allow it.

**What turns.** Behind the clutch, five speeds matter:

1. The **input shaft with the countershafts and all the main box's gears** (one inertia, about 0.9 kg·m² seen at the input). The
   countershafts carry every main gear, so each main gear's wheel on the mainshaft turns at `input / mainRatio[k]` all the time.
2. The **mainshaft** (about 0.3 kg·m²), joined to one of those gear wheels only by the engaged **main dog collar**.
3. The **range section** between the mainshaft and the splitter, a planetary set joined by a **range synchroniser** (cone friction).
4. The **splitter** gear pair, joined by the **splitter dog collar**.
5. The **output shaft**, geared through the driveline to the wheels.

**Dog collars** (main box and splitter). A collar has three states: engaged, moving, out.

- **Going in:** the lever pushes the collar towards a gear wheel. The teeth slide in only if the **speed difference at the teeth** is small:
  under 40 rpm it goes in cleanly; 40 to 150 rpm it **grinds** (sound, a jolt, the teeth's tips knock the speeds 10 % closer each knock,
  the lever held back); over 150 rpm it **refuses** (the lever is pushed back to neutral). Figures *provisional*, tuned in phase 2 so a
  careful driver with the readout can shift cleanly every time.
- **Coming out:** the teeth hold while they carry torque. Above about 250 N·m at the input (a threshold through the collar's ratio), the
  lever **cannot be pulled out** ("Stuck in gear: ease off the accelerator or press the clutch"). So the driver must either press the
  clutch or ease the accelerator to the point where the engine pushes nothing, which is what float shifting is.
- **Engaged:** a rigid joint, solved inside the driveline's step (3.4).

**Range synchroniser.** The range switch only **preselects**: the shift starts when the main box is in neutral (no torque through it),
moves by air in about 0.4 s (only with air above 5 bar), and its cone brings the parts behind it to speed by friction. **Interlock:** the
lever cannot go into a main gear while the range is moving. A switch flicked while in gear waits for the next neutral.

**Splitter.** The button preselects; the splitter moves when the torque through it falls near zero (the driver lifts the accelerator a
moment, or dips the clutch) and its dog's speeds come within its window; about 0.2 s with air. Under torque it waits; the readout shows
"splitter waiting".

**Reverse** only at under 2 km/h; **L** only in low range.

**What a driver does, and what the model must allow** (each is a test in phase 2):

- **Pulling away:** clutch to the floor (the clutch brake stops the shafts), lever into 1 low (or L on a steep climb or a heavy load),
  clutch up through the bite; on the flat at idle it rolls with no accelerator.
- **Double clutching (upshift):** clutch down, lever to neutral, clutch up, let the revs fall to the next gear's speed, clutch down, lever in, clutch up.
- **Double clutching (downshift):** the same, but in neutral **blip** the accelerator to raise the input to the lower gear's speed.
- **Float shifting:** no clutch: ease to zero torque, slip into neutral, match revs with the accelerator, slide into the next gear.
- **Range change:** in 4 (low range), flick the switch up, shift to 5 (the 1/5 slot): the range changes while the lever crosses neutral.
- **Split shift:** button, lift, back on.
- **Skip shifts:** any gear to any gear if the speeds are matched.

**Driver's assists** (3.10) work through the same parts; they never engage a gear the physics would refuse.

### 3.4 Driveline

A tree of shafts from the gearbox output to eight wheels, solved together each driveline step (`DRIVELINE_STEP`, 1/4000 s, as the car's):

```
 engine ─clutch─ input ─main dog─ mainshaft ─range─ ─split dog─ output ─prop─ TRANSFER (centre diff, lock; front drive switch)
                                                                               ├─ front prop ─ inter-axle diff 1-2 (lock) ─┬─ axle 1 diff (lock) ─ wheels 1L 1R
                                                                               │                                            └─ axle 2 diff (lock) ─ wheels 2L 2R
                                                                               └─ rear prop  ─ inter-axle diff 3-4 (lock) ─┬─ axle 3 diff (lock) ─ wheels 3L 3R
                                                                                                                            └─ axle 4 diff (lock) ─ wheels 4L 4R
```

- **Unknowns:** the speed of each shaft that can turn on its own. An open differential is a **constraint**: the carrier turns at the
  weighted average of its two outputs, and the torque splits in its fixed ratio (40:60 at the centre, 50:50 elsewhere). A **lock** is a
  constraint that its two outputs turn together. An engaged dog is a constraint between its two sides. The front drive switch out cuts the
  front branch (its shafts then turn with the front wheels).
- **Each step** builds a small linear system (at most about 16 unknowns), with each wheel's outside torque and its stiffness (tyre and brake,
  treated implicitly, as `stepWheels` does for the car's two wheels today) and each shaft's inertia, and solves it in place, with no
  allocation. The car's `stepWheels` is the special case of one open differential and two wheels: phase 3's first test is that the new
  solver gives the car's numbers for that case.
- **Propshaft give:** each propshaft is a stiff torsional spring and damper between its ends (*provisional*: about 40 kN·m/rad). This gives
  **wind-up** with locks engaged on grippy ground in a turn, the shunt when the clutch is dropped, and the axles' torque reaction.
- **Locks engage** like dog collars: asked for by the switch, they go in only when the speeds across them are within a small window (the
  driver may have to roll a little), and the lamp lights only when they are in. They do not come out while they carry torque (wind-up holds
  them in until the truck rolls back a little or straightens). *Provisional:* locks are not dropped by speed; above 30 km/h a warning shows.
- **Axle torque reaction:** the torque each axle's crown wheel takes acts on the axle housing and so on the springs (axle wrap and the
  bogie's load shift on a climb). It comes out of the solve and is applied by the chassis.
- **Losses:** each gear mesh 1.5 % (*provisional*), each diff and hub reduction its own; oil churning as a small speed term.

### 3.5 Air

Four reservoirs with pressures in bar, filled by the compressor through the governor and a protection valve (the circuits fill in order:
service circuits first, then parking, then auxiliary, as a four-circuit protection valve does). Each user takes air per use: a brake
application (from the chamber volume and its pressure), a range or splitter shift, the clutch assist, a lock, the spring brakes'
release, the horn. A slow leak *provisional* off. Pressures are state, recorded in replays. Start of a drive: tanks full, spring brakes on
(*provisional*: a "start cold" setting starts them empty, so the driver must wait for air before the spring brakes let go).

### 3.6 Brakes

Each wheel's brake torque comes from its chamber pressure, which chases the valve's demand with a lag (about 0.3 s to full). Drum
temperature rises with brake work and falls with speed-dependent cooling; above about 300 °C the friction fades (*provisional*: down to
70 % at 500 °C). ABS per wheel works on the chamber pressure (hold, release, apply) as the car's does on torque. Spring brakes on axles 3 and
4 add a torque that grows as their chamber empties. The engine brake (3.1) is the endurance brake.

### 3.7 Chassis: frame, axles, bogie, steering

The truck's body moves as task 10's rigid body. What is new is the axles: the car has four independent corners; the truck has **solid axles**.

- **Each axle is a body of its own** with two freedoms against the frame: **heave** and **roll** (it is held fore and aft and sideways by the
  springs' eyes and links: those are treated as rigid). Its wheels sit at its two ends. So one wheel lifted on a rock lifts the other's side
  too: the axle tilts, as in picture 3.
- **Front axles 1 and 2:** at each spring seat a leaf spring (rate, leaf friction, bump stop, rebound strap) and a damper between the axle
  and the frame; an anti-roll bar between the two seats.
- **Rear bogie:** on each side a **walking beam** (the leaf spring) pivoting at the trunnion. Its freedoms: the trunnion's spring deflection
  and the beam's angle. Its ends carry the two rear axles' ends on that side. So axles 3 and 4 each have heave and roll, set by the two
  beams: four freedoms, the same count. The beam keeps load on both axles when one climbs.
- **Torque reaction** from the driveline (3.4) on each housing.
- **Steering:** the wheel turns the steering box; the drag link turns axle 1's knuckle; a relay links axle 2 with its smaller angles. Each
  axle's two wheels follow Ackermann about the turning centre level with the bogie's middle. The power assist is not felt (no force
  feedback), but the steering rate is limited (as a pump limits it), *provisional*.
- **Contacts:** task 10's body outline points and 3D solids, for the truck's own outline (cab, frame rails, tank, bumper, steps) **plus
  points on each axle housing** (the differential housings are what hit rocks off road) **and the walking beams**. Task 10's contact rules
  (capped damping, limited push-out, restitution ≤ 0.3, no skipped checks) unchanged.
- **Frame twist** (*optional*): the frame as two bodies joined about its long axis by a torsion spring; the cab and front axles on the
  front half, the bogie and ballast on the rear. Only if phase 6 shows that a rigid frame lifts wheels unrealistically on the rock crawl.

### 3.8 Tyres

The car's `tyre.ts` and `contactPatch.ts` made to take their numbers from the vehicle instead of the module-level `TYRE` constant (phase 5),
then given the truck's tyre (2.7): radius, width, stiffness, peak grip, load sensitivity, relaxation length, rolling resistance (0.006 on
asphalt; the loose ground's figures from task 10 and the world revamp's phase 6 on dirt and gravel). The contact patch samples scale with
the tyre's size (a 1.2 m tyre needs the same 7 angles x 3 lines, spread over a longer arc).

### 3.9 The truck in the world

The same island, the same `height()`, surfaces, loose ground, solids, movables, sea and Reset rules as the car (task 10's versions). Reset
places the truck on its wheels on a road wide enough for it. The sea edge, the righting rule (task 10's forces, no animation) and the
bug recorder all work for the truck. The truck is much heavier: movables (cones, stands) and drive-through plants behave by their mass rule.

### 3.10 Driver assists

Four modes, two of them manual (*provisional*; asked before the first drive, then in Settings, Driving). Names changed twice: what is now
Ultra Realistic was called Real until 2026-12-26 and Ultra real until 2026-12-29; Realistic was Real between those days. Read "Real" as
Ultra Realistic in everything below and in SPEC.md written before 2026-12-26.

0. **Ultra Realistic:** the gearbox of bare dogs and nothing else. Double clutch, or float it; the driver's own blip; knocks, refusals, wear,
   stalls, the clutch brake. The screen says what happened, not what to do; **shift diagnostics** (off at first; key `;`) show the speed the gear
   needs, how far out it is, the torque on the teeth and how the last shift was done (`sim/transmission.ts`, `ShiftJudge`).
1. **Realistic:** the same gearbox and the same clutch, one clutch operation for every main shift: clutch down, next slot, clutch up. The input
   shaft and the engine are matched for the driver (SPEC.md, `GEARBOX.synchro`). Range and splitter are the driver's, set beforehand: the range
   changes as the lever passes neutral, the splitter as the accelerator is eased, no clutch. With the clutch up a gear is refused, and so is
   one that would spin the input shaft past 2,400 rpm. Hints say the next step (`sim/shiftHints.ts`). No clutch brake. It still stalls.
2. **Helped** (the default otherwise, phones included): the clutch is worked for the driver when pulling away and stopping; on a lever
   move the engine **blips or waits** to match the revs, and the clutch dips, as a skilled driver's feet would. The lever, range and splitter
   are still the driver's.
3. **Automatic:** the same 18 ratios, shifted by a controller (an automated manual): it picks the starting gear by load and slope, skips
   gears when it can, splits and changes range itself, breaks torque for every shift as a real one does (no seamless shifting). A hold mode
   and + / − to pick.

All assists drive the **same parts through the same rules**: they work the pedals and the lever as a driver would, so nothing differs in
the physics but Realistic's synchronisers. Changing to or from a manual mode needs the truck standing in neutral (`modeLock`); Helped and
Automatic change over on the move. Anti-stall as the car's (off by default).

### 3.11 Code layout and time steps

```
models/vehicles/titan/
  index.ts, package.json, data.json, model.glb, styles.css
  blender/build.py                         the model, built from spec.ts's numbers (exported to JSON for Blender)
  docs/                                    SPEC.md (phase 0's hand calculations), bench plots, pictures
  src/spec.ts                              every number in section 2
  src/sim/contracts.ts                     the interfaces between the lanes (below)
  src/sim/engine.ts, turbo.ts, clutch.ts   phase 1
  src/sim/gearbox.ts, dog.ts, shifter.ts   phase 2 (shifter: the lever's gate, range switch, splitter button)
  src/sim/driveline.ts, solve.ts           phase 3
  src/sim/air.ts, brakes.ts                phase 4
  src/sim/chassis.ts, axle.ts, leafSpring.ts, bogie.ts, steering.ts, truckTyre.ts     phase 6
  src/sim/assists.ts, truck.ts             phase 7 (truck.ts: the whole step)
  src/scene/, src/ui/, src/views.ts        phases 8 to 11
  tests/, tests/bench/                     unit tests; bench scripts that write CSV and SVG plots to docs/bench/
packages/drive/                            phase 5: what both vehicles share (below)
```

**`contracts.ts`** (phase 0) fixes how the driveline meets the chassis, so the lanes can work apart:

- The driveline gets, per wheel: the **outside torque** on it (tyre force times radius, from the chassis) and that torque's **stiffness**
  (how fast it falls as the wheel speeds up), plus each axle housing's angle (for the propshaft angles drawn). It gives back each wheel's
  speed and each housing's torque reaction.
- Pedals, lever, switches: one `Controls` record per step (recorded by the replay).
- The whole truck's state is one flat set of typed arrays (for task 10's worker and for exact replays).

**Time steps:** the chassis at 1 kHz (task 10's `BODY_STEP`), the driveline sub-stepped at 4 kHz inside it (the car's `DRIVELINE_STEP`),
the air at 1 kHz, the assists at 100 Hz. The whole step is deterministic.

**`packages/drive`** (phase 5): the island's terrain reader, ground, solids, movables, loose ground, the rigid body and contact code,
`tyre.ts` and `contactPatch.ts` with their numbers made per vehicle, task 10's bug recorder and fuzz driver, and the vite alias for the
world's export (which stays in `models/vehicles/aster-a1/world/`, *provisional*: moving 40 MB and the `.blend` files is not worth the
risk). The car's pack imports them from there; the test drive's shell follows. This is phase 5, the join, now the last phase: until then
each vehicle keeps its own, and the truck borrows from the car only as section 0 says ("What the truck borrows from the car").

### 3.12 Room for a trailer later

Not built, only not blocked: the frame's rear crossmember is a named node in the model with a coupling point; the air system has a
"trailer supply" circuit that is closed; the chassis can take an outside force and moment at the coupling point (one test with a pull
force proves it); the mass model sums attached loads. The trailer task decides drawbar or fifth wheel.

## 4. Targets and how to check them

Phase 0 checks each against a hand calculation from section 2 and may correct a figure (old and new in section 8, *provisional*).

| | Target |
|---|---|
| **Engine on the bench** | idle 600 ± 15 rpm with any load the idle can hold; full-load torque within 2 % of the table at steady speed; no-load cut-off at 2,150 ± 25 rpm; from closed accelerator at 1,000 rpm, 90 % of full torque within 1.0 to 1.6 s (turbo lag) |
| **Crawl** | in gear 1 (L low) on the flat at idle, no accelerator: 1.5 to 1.7 km/h, steady (corrected in phase 0: 600 rpm in gear 1 is 1.59 km/h) |
| **Gear engagement** | no gear engages with more than 150 rpm across its teeth; double clutching, float shifting, range and splitter shifts done by a scripted driver through all 18 gears up and down with no grind; the same script with bad timing grinds or refuses; nothing engages by key alone |
| **Shift times** (scripted good driver, Real) | range change 0.4 ± 0.1 s; split 0.2 ± 0.05 s; main box with double clutch 0.95 to 1.8 s |
| **Acceleration, empty, 8x4, dry asphalt** | 0 to 60 km/h in 20 to 30 s with good shifts (Helped); top speed held at 90 km/h by the limiter |
| **Hill** | starts from rest on 40 % dry asphalt in L, empty, 8x8; laden (full ballast) on 25 %; spring brakes hold empty on 25 % facing uphill and 18 % facing downhill, laden on 18 % either way (corrected in phase 0) |
| **Braking, empty, dry asphalt, ABS** | 80 to 0 km/h in at most 45 m, straight (within 0.5 m of the line); with 0.3 s air lag visible in the readout |
| **Engine brake (Jake brake)** | on the bench: each stage's retarding torque within 5 % of spec at 1,500 and 2,100 rpm, none below 900 rpm, none with the accelerator touched or the clutch pressed (cut within 0.1 s, back when released). On the road: laden (full ballast), stage 2 holds 60 km/h (about 2,220 rpm in gear 14) on 8 % downhill with no pedal; empty, stage 0 alone holds it on 6 % (corrected in phase 0) |
| **Static loads** | the eight wheel loads sum to the weight within 0.5 %; each axle's within 2 % of 2.1's table; the same with ballast |
| **Articulation** | with one wheel at a time on a 0.5 m block, every other wheel keeps at least 30 % of its static load; the bogie's beams share the rear load within 10 % on a 0.3 m step under axle 3 |
| **Tilt table** | stays on its wheels up to at least 33° sideways, empty |
| **Turning circle** | 20 to 23 m wall to wall (corrected in phase 0: the geometry gives 20.8 m); the bogie's tyres scrub (lateral slip visible in Readouts) |
| **Locks** | on a split surface (one side at 0.1 grip) on a 10 % slope: open, no climb; longitudinal locks, no climb if one axle is on ice both sides; cross-axle locks, climbs. Tight circle on asphalt with locks in: wind-up builds, steering heavier (more lateral force), released by rolling back |
| **Drops** (task 10's rule) | from 0.5, 1 and 2 m, flat, nose down and on one side: bounce under 15 % of the drop, settles in 2 s, no body or axle point deeper than 3 cm |
| **Fuzz** (task 10's driver, with the truck) | 2,000 km in phase 7 and 10,000 km in phase 12, half off the roads: **0** falls through, **0** launches, **0** NaN, **0** unasked resets |
| **Same input, same drive** | a 5-minute recorded drive plays back to the last digit, on the main thread and in task 10's worker |
| **Cost** | physics ≤ 1.5 ms a frame on the PC (*provisional*; the car is 1 ms), in the worker on phones; no allocation in the step; drawing within the car's budget on each level |
| **The car** | every car test passes; a recorded car drive plays back to the last digit across phase 5 |
| **Tests** | `npm test`, typecheck, build, after every phase |

**How to measure.** The bench (`tests/bench/`, phase 0) runs any module or the whole truck headless under Node, faster than real time, on a
flat plane, a slope, a split surface, a tilt table, a rolling road or the real island, and writes CSV and SVG plots to `docs/bench/`. Every
target above is a test in `tests/` that runs the same code. Timing as task 10 does it (`PERFORMANCE.md` section 2).

## 5. Design decisions

Recommended, provisional until the user says otherwise.

1. **Mechanisms first, looks later.** A plain model now (phase 8); the styled cab, paint and details in a later task, as the user asked.
2. **No gear engages by decree.** Every engagement comes from the parts' speeds and torques (3.3). Keys and touch only move the lever,
   switch and button; the physics decides what happens.
3. **One driveline solver** for any tree of shafts, differentials, locks and dogs (3.4), with the car's open differential as its first test case.
4. **Solid axles as bodies** with heave and roll, and a walking-beam bogie (3.7); not four car corners stretched to eight.
5. **8x8 with a front drive switch**, bare chassis with a ballast setting, no trailer (1).
6. **Its own pack and page** (`models/vehicles/titan`, "Titan") with its own Test drive view on the same island; not a vehicle
   picker in the car's test drive (*provisional*; phase 9 may add one if the shell makes it free).
7. **Shared code moves to `packages/drive`** once task 10 is merged (phase 5), with the car proven unchanged to the last digit.
8. **Assists drive the same parts** (3.10); the physics is the same at every level.
9. **Everything a driver can learn is shown:** the speed difference at the teeth of the gear the lever is heading for (a "match" meter), the
   range and splitter's preselected and actual states, torque through each shaft and lock, the eight wheel loads, the air pressures, boost,
   drum temperatures. Readouts and a gearbox camera (phase 9), and the working views (phase 11).
10. **Spec in one file** (`src/spec.ts`), read by the simulation, the tests and the Blender build.
11. **No trailer, no styling, no new world** in this task.

## 6. The work

### Phase 0: spec, scaffold and bench (no change to the game)

1. **Branches and worktree:** the task's branch `truck` from the latest `origin/main` (section 0, "Branches"); the worktree `mod 2/OpenTeardown-truck` on
   `feature/truck-spec` from `truck`; `npm install`. Pushing `truck` waits for the user's word.
2. **The pack** `models/vehicles/titan/` (package.json, an `index.ts` that is not yet in the explorer's `MODELS`), `src/spec.ts` with
   every figure of section 2, typed and commented.
3. **Hand calculations** in `docs/SPEC.md`: speed in every gear at 1,000, 1,500 and 1,800 rpm; tractive force in every gear against
   weight and grade; gradeability empty and laden; static axle and wheel loads, spring deflections, natural frequencies of body and axles;
   static rollover threshold; turning circle from the steering geometry; brake force and stopping distance; the engine brake's holding
   grade; air use per brake application; masses and inertias summed from a parts table (task 10's mass-from-parts method). Any figure of
   section 2 that does not hold up is changed in `spec.ts` and here, old and new in section 8.
4. **`src/sim/contracts.ts`** (3.11), reviewed against the car's `drivetrain.ts` (`WheelLoad`) and `vehicle.ts`, so both lanes can code to it.
5. **The bench** (`tests/bench/`): a small runner (Node, no browser, no new dependency) with flat, slope, split-grip and rolling-road
   cases, CSV out, and a few-line SVG line plot writer. Prove it on the car's `drivetrain.ts` (a run-up through its gears).
6. Look at the three reference pictures and write in `docs/SPEC.md` what is taken from them (layout and proportions) and what is not.

*Done when:* `spec.ts`, `SPEC.md`, `contracts.ts` and the bench exist, the hand calculations meet section 4 or the figures were corrected,
and nothing in the game changed (car tests pass, no picture differs).

*Ships as:* Nothing a player sees: the pack is not listed in the explorer. Safe to merge into `truck` (the car's tests and pictures unchanged). You can read `docs/SPEC.md` and the bench's first plots.

### Phase 1: engine and clutch (lane A)

1. `engine.ts` and `turbo.ts` (3.1): torque request and governors, boost and smoke limit, friction, pumping, engine brake and exhaust brake,
   starter, stall, fuel. `clutch.ts` (3.2): two plates, bite, heat, the clutch brake.
2. **Tests and bench:** each engine and clutch target in section 4; plots of the torque and power curves, boost spooling from 1,000 and
   1,500 rpm, the governor's droop, the engine brake's stages, idle holding under a load step, clutch heat over a slipping hill start.
3. **The engine brake works** (3.1): tests that each stage retards by its torque against rpm, that it needs the accelerator off, the clutch up
   and 900 rpm, that it cuts and comes back as it should, and that on the bench's rolling road with the truck's mass (gear 14, a downhill
   pull) stage 2 holds the speed laden and stage 0 empty, as section 4 asks. Plot speed and rpm on that descent for each stalk position.

*Done when:* the engine targets pass, the engine brake is shown working on the bench descent, and the plots look like a real heavy diesel's (compare with published curve shapes; nothing copied).

*Ships as:* Hidden from players. Safe to merge into `truck`. You see it as tests and plots in `docs/bench/` (torque, boost, governor, clutch heat).

### Phase 2: the 18-speed gearbox (lane A)

1. `dog.ts`: a dog collar (in, moving, out; speed window; grind; refuse; held by torque). `gearbox.ts`: the five speeds of 3.3, main box,
   range synchroniser (preselect, air, time, interlock), splitter (preselect, waits for a torque break), reverse and L rules, the clutch brake.
   `shifter.ts`: the gate as a 2D lever position with detents and the neutral spring; the range switch and splitter button; mapping from
   keys, a 6-slot H-shifter with buttons, a pad and touch (the actual bindings are phase 9's).
2. **Driving it on the bench:** a rolling road with the truck's mass reflected at the output (until phase 7 joins the real driveline), and
   a scripted driver that can double clutch, float shift, change range, split and skip, with timing it can get wrong on purpose.
3. **Tests:** every gearbox row of section 4; and the failures: a gear selected with the clutch up at speed refuses; a downshift without a
   blip grinds; pulling out under load is held; reverse at speed refuses; L in high range is blocked; range switch in gear waits; splitter
   under torque waits; nothing at all engages without the parts allowing it.
4. **Messages** for each (the car's style: short, saying what to do).

*Done when:* the scripted good driver goes 1 to 18 and back with no grind, the clumsy one grinds where a real one would, and the plots of input,
mainshaft and output speeds through a double-clutched shift look right.

*Ships as:* Hidden from players. Safe to merge into `truck`. You see it as tests, plots of the shafts' speeds through each kind of shift, and the scripted drivers' logs.

### Phase 3: driveline and differentials (lane A)

1. `solve.ts`: the small implicit solver of 3.4 (shafts, open diffs, locks, dogs, propshaft give), no allocation. First test: it gives the
   car's `stepWheels` numbers for one open diff and two wheels, to 1e-9.
2. `driveline.ts`: the 8x8 tree, the transfer case, centre and inter-axle and cross-axle diffs, the four-position lock switch and the
   front drive switch, lock engagement by speed window, hub reductions, losses, torque reaction per housing.
3. **Tests on the bench** (eight wheels on rollers and simple tyre loads until phase 7): torque splits open and locked; one wheel lifted
   (open: it spins, nothing else moves; locked: the rest drive); one axle on ice; wind-up in a circle with locks in; lock engagement waits
   for matching speeds; the front drive switch out (8x4) and in.

*Done when:* all pass, with plots of torque per wheel in each lock position on a split surface.

*Ships as:* Hidden from players. Safe to merge into `truck`. Plots of the torque per wheel, lock by lock.

### Phase 4: air and brakes (lane A)

1. `air.ts` (3.5): compressor, governor, four circuits and their filling order, use per action, the dryer's purge, low air warning.
2. `brakes.ts` (3.6): chamber lag, drum torque, heat and fade, ABS per wheel, spring brakes on axles 3 and 4 and the hand valve, and the
   endurance brake stalk blended with the pedal.
3. Air feeds the gearbox's range and splitter, the clutch assist and the locks: each refuses below its pressure (a test each).
4. **Tests:** fill time from empty; the spring brakes holding until 5.5 bar; pumping the brakes down to the warning; fade on a long
   descent with and without the engine brake; ABS on a split surface.

*Done when:* all pass, with plots of the pressures through a hard stop, a fade run and a cold start.

*Ships as:* Hidden from players. Safe to merge into `truck`. Plots of the pressures and drum temperatures.

### Phase 5: the join, the shared drive core (lane B; last, after phase 12 and after task 10 is merged)

Moved to the end (the user, 2026-12-24): the truck is finished first on its own copies (section 8's list), and this phase puts what both
vehicles share into `packages/drive` and replaces the copies with it.

1. **Worktree** `mod 2/OpenTeardown-truck-core`, branch `feature/drive-core` from the latest `origin/truck`, with the latest `origin/main` (task 10) merged in.
2. **Before anything moves:** record three car drives with task 10's bug recorder (road, rock crawl, a crash into a wall) and the car's
   pictures in the five cameras. These are the proof.
3. Move into `packages/drive/` (section 3.11): terrain, ground, solids, movables, loose ground, the rigid body and contacts, the bug recorder
   and fuzz driver; make `tyre.ts` and `contactPatch.ts` take their numbers from the vehicle (the car passes its own, unchanged). Keep re-export
   files at the old paths only where other open branches need them, and list them in section 8 for removal later.
4. The rigid body's contacts accept any number of wheels and axle-mounted points (the car's four corners are one user of that).
   **The truck's copies replaced** by the shared code, one at a time, and the test drive's vehicle-free parts (world drawing, cameras,
   replay, settings, controls and HUD frames) taken into `packages/drive` behind a `DriveVehicle` interface, both vehicles on it (was
   phase 9 step 1). Both vehicles in task 10's physics worker, to the last digit (was phase 7 step 4).
5. **Proof:** the three recordings play back to the last digit, every car test passes, the pictures are identical, the physics cost is
   unchanged within noise (measured in turn with the code before the move), the worker of task 10 still runs the car. The truck's own
   proof again on the shared core: its recordings (phase 7's fuzz seeds, phase 9's drives) play back to the last digit, or each
   difference is explained in section 8; its fuzz 2,000 km shows zeros.

*Done when:* the proof holds and the car's pack holds only what is the car's own.

*Ships as:* No change anyone can see or feel: the car drives to the last digit as before. Safe to merge into `truck`; it is what lets the truck share the island.

### Phase 6: chassis, axles, suspension, steering, tyres (lane B)

1. `axle.ts`, `leafSpring.ts` (rate, leaf friction, stops, rebound strap), `bogie.ts` (walking beams on trunnions), `steering.ts` (box,
   drag link, relay, twin-steer Ackermann, rate limit), `truckTyre.ts` (the truck's tyre numbers through the car's tyre functions, imported,
   or a copy), `chassis.ts` (a rigid body for the frame, the four axles, contacts for the truck's outline, the axle housings and the beams,
   in the truck's pack, following task 10's contact rule and figures: a copy until the join, section 0).
2. **On the bench, with the driveline replaced by free-rolling wheels:** static loads, drops, articulation, tilt table, turning circle,
   ramp-over and the rock crawl's easy line pushed by a constant force; leaf friction's damping plotted against a damper's.
3. **Optional, in this order, cut first if time runs short:** frame twist (3.7), central tyre inflation (2.7).

*Done when:* every chassis row of section 4 passes and the truck sits, rolls, articulates and drops as plotted.

*Ships as:* Hidden from players. Safe to merge into `truck`. Plots and bench pictures of the axles and bogie at work.

### Phase 7: the whole truck, headless (lane A, after phases 4 and 6 are merged)

1. `truck.ts`: one step joining chassis, driveline, gearbox, engine, air and brakes through `contracts.ts`; the torque reactions on the
   axle housings; the ballast setting; `assists.ts` (3.10) with the three levels.
2. **The whole truck on the bench and the island:** every remaining row of section 4 (acceleration, hill, braking, engine brake, locks on a
   split slope, crawl), then scripted drives on the real island: the long straight, the hill climb, the rock crawl's easy line, a ford.
3. **Fuzz** 2,000 km with the truck, half off the roads, with a fuzz driver and watchdog of the truck's own, after task 10's (a copy until
   the join), given the truck's controls (random gears, range, splitter, locks, assists); zeros.
4. Determinism: the same drive twice, to the last digit. In task 10's worker at the join (phase 5): the worker comes with task 10's phase 6.
5. **Where the truck does not fit** on the island (gates, challenges, gaps, tight bends): a list with places, for the user (section 8).

*Done when:* all of section 4 passes headless except the drawing rows, the fuzz shows zeros, and the cost is within budget.

*Ships as:* Hidden from players. Safe to merge into `truck`. The whole truck's figures against section 4, scripted drives on the island, the fuzz report.

### Phase 8: the plain model (lane B; may run beside phase 7)

1. `blender/build.py`, from `spec.ts`'s numbers exported to JSON: frame rails and crossmembers, a simple cab (box with glass, a seat, the
   steering wheel, pedals, the gear lever with its switch and button, gauges as flat panels), bumper, steps, fuel and air tanks, engine and
   gearbox blocks, transfer case, propshafts with their joints, the four axles with differential housings and hub reductions, leaf springs,
   the bogie's beams and trunnions, dampers, steering box and linkage, wheels and tyres with a plain off-road tread, drums. Plus a cut-open
   gearbox inside (shafts, gears as simple toothed rings, the three collars, the range planetary) for the gearbox camera and the working view.
2. Every moving part a named node per `docs/ADDING_A_MODEL.md`, with its rig (pivot, axis): wheels spin and steer, axles heave and roll,
   beams pivot, springs bend (shape keys or scaled leaves), propshafts turn at their angles, collars slide, the lever moves in its gate.
   `data.json` parts with the spec's masses.
3. Live in the user's Blender, step by step, saved as you go (`blender/truck.blend`). Proportions checked against the reference pictures
   side by side; **nothing copied** (section 0). Budget: chase view ≤ 300,000 triangles, ≤ 400 meshes (*provisional*).
4. **Checks in the build:** wheels clear the arches and frame at full lock and full articulation (as the car's `clearance.py` does); the
   drawn contact outline matches the physics outline within 1 cm.

*Done when:* the model's every rig moves through its full range in Blender, the clearance check passes, and the previews show it from six sides.

*Ships as:* Seen in your Blender and as preview pictures; not in the app yet. Safe to merge into `truck`.

### Phase 9: the truck's test drive

1. **The truck's own test drive** in its pack: rig, store, cameras, replay and settings of its own, built like the car's (copies until the
   join); the car's test drive files untouched. The island drawn with the car's `World` through the one seam (section 0): an optional input
   to `World.tsx` saying which vehicle to follow and draw, the car by default (the car's tests pass and its pictures are identical). The
   explorer's `MODELS` lists the truck. The shell for any vehicle (`packages/drive`, `DriveVehicle`) is made at the join (phase 5).
2. **Controls,** every one rebindable (the car's binding system): throttle, brake, clutch, steering; the lever (6-slot H-shifter, keys for
   each slot, + / − with the Helped or Automatic level, a pad); range switch; splitter button; engine brake stalk; spring brake valve; lock
   switch; front drive switch; hand throttle; horn; lamps. **Touch:** the two-thumb layout kept; the gear lever becomes an H gate the thumb
   drags in, with the range switch and splitter button on its knob; locks and switches behind one button. Defaults written in section 8.
3. **Dashboard and HUD:** rev counter with the green band, speed, gear as 1 to 18 plus lever, range and split (preselected shown apart
   from engaged), two air gauges, boost, the engine brake stage, lock lamps, the low air lamp and buzzer, spring brake lamp.
4. **Readouts:** the match meter (speed difference at the teeth of the gear the lever is heading for, with the clean window), torque through
   each shaft and lock as a diagram, eight wheel loads, pressures, drum temperatures, wind-up.
5. **Cameras:** chase (further and higher than the car's), cab (driver's seat, look round), each axle from the side (articulation), under
   the truck (the driveline turning, locks lit), the gearbox cut open, and the system cameras the car has where they apply.
6. **Feel:** the cab moves a little on its mounts from the frame's accelerations (drawn only, *provisional*).
7. **Check on a phone layout and a laptop,** keyboard, pad and touch, at each assist level.

*Done when:* a driver who has never driven a truck can drive it at Helped, one who has can drive it at Real, and the car's test drive is unchanged.

*Ships as:* **The first release players see,** once `truck` is merged into `main` (the user's word; *provisional:* right after this phase): the Titan on its own page in the explorer, drivable on the island at all three assist levels, with no engine or mechanism sounds of its own yet (phase 10) and no working views yet (phase 11).

### Phase 10: sound (may run beside phase 11)

1. The car's physical engine voice (`engineVoice.ts`; imported if it takes the truck's figures, else a copy in the truck's pack until the
   join, the car's file untouched) given the six cylinders and their firing order, the bigger exhaust and the turbo
   (whine with boost, a whoosh when the accelerator lifts); the engine brake's bark; the exhaust brake.
2. Mechanism sounds from the simulation's own events: the gear grind (from the collar's knocks), the collars going in, the range and
   splitter's air, the dryer's purge, the brake chambers' hiss on release, the spring brakes, the low air buzzer, the reversing beeper,
   the locks going in, the clutch brake.
3. Tyres on each surface with the truck's load (the car's ground sounds scaled).

*Done when:* each sound follows its cause in the simulation (also in replay and slow motion, as the car's do), and the cost stays within budget.

*Ships as:* An update: the Titan's sounds.

### Phase 11: working views (may run beside phase 10)

The explorer's views for the truck, built on the same modules: **Gearbox** (the cut-open box on a stand: work the clutch, lever, range and
splitter and watch the shafts, gears and collars, with the match meter; try a double clutch), **Driveline** (the truck on rollers with a
grip slider per wheel: watch the torque split, lock by lock), **Air and brakes** (compressor, tanks, valves, chambers, spring brakes,
pressures live), **Suspension** (the truck on a ramp and a twist ramp: axles, beams and springs). *Cut from the bottom if time runs short;
Gearbox stays.*

*Done when:* each view works on a laptop and a phone layout, and agrees with the test drive (same modules, same numbers).

*Ships as:* An update: the Titan's working views (at least Gearbox).

### Phase 12: proof

1. Fuzz 10,000 km: zeros. Every section 4 target again.
2. Drive every road the truck fits, the rock crawl, the hill climb and a ford yourself, at each assist level; pictures every 150 m; list what
   looks or feels wrong; fix what can be fixed.
3. Phones: the truck's test drive on the emulated phone and (if the user can) both of the user's phones (an Oppo Reno 14 and a lower-end one)
   through task 10's phone report; within task 10's targets.
4. Docs: `docs/SPEC.md` final, a `docs/TRUCK_DRIVE.md` for players (how to drive an 18-speed: double clutching, float shifting, range and
   split, locks, air), the tracker, section 8; copy this file into `models/vehicles/titan/docs/TRUCK.md`.

*Done when:* everything above passes, and the user is told plainly what is finished, what is provisional and what the looks task should start from.

*Ships as:* The finished task: proven, documented, with the players' guide, and `truck` ready to merge into `main` when the user says.

## 7. Risks

| Risk | What to do |
|---|---|
| The driveline solver goes unstable with locks and stiff propshafts | Implicit in every stiff term; locks as constraints, not springs; a test with every lock in and all wheels on asphalt in a circle for 60 s |
| Dog collars chatter (in, out, in) at the window's edge | Hysteresis on the window; once in, only torque below the hold limit lets it out |
| The 18-speed is too hard to drive | The three assist levels, the match meter, the player's guide; Helped is the default |
| Phase 5 changes the car by a digit | The three recordings are the test; if one differs, find why before going on |
| Heavy, stiff axles make the 1 kHz step unstable | Natural frequencies from phase 0 (axle hop about 10 Hz is fine at 1 kHz); a test at the stiffest setting; sub-step the axles if needed |
| The truck is too wide or long for parts of the island | Written down (phase 7), not fixed in this task |
| The truck costs too much on phones (eight patches, more shafts) | Measure in phase 7; the worker; fewer patch samples on the rear tandem if needed (*provisional*), checked by drawn = felt |
| Assists hide bugs in the physics | Every gearbox and lock test runs at Real; the assists only work the controls |
| Collision of a long body on crests (breakover) | Frame and tank points; the drop and ramp tests |
| `truck` falls far behind `main` and the final merge clashes (phase 5's move above all) | Merge `origin/main` into every phase's branch before its pull request (section 0, "Branches") |
| The work runs out of session limit half way | One phase per session; tick section 8 as each step finishes |

If something has to go, cut from the bottom: phase 11 except Gearbox, central tyre inflation, frame twist, cab movement, hand throttle,
the ballast setting's half load. **Do not cut** the gearbox's real engagement (2), the driveline solver and locks (3), solid axles and
the bogie (6), or the car-unchanged proof (5).

## 8. Progress

| Phase | Lane | Status | Figures | Notes |
|---|---|---|---|---|
| 0 Spec, scaffold, bench | – | **done 2026-12-23, committed 5b0290c, pushed**, pull request #36 merged into `truck` | 345 tests pass (327 + 18 new), typecheck and build pass; 0 to 60 km/h estimate 20.2 s; 80 to 0 km/h 36 m empty; turning circle 20.8 m; tilt 42.8° empty | Branch `truck` made from `origin/main` 2c6e00f and pushed (2026-12-23, user's word); worktree `mod 2/OpenTeardown-truck` on `feature/truck-spec`. See "Phase 0 notes" below |
| 1 Engine and clutch | A | **done 2026-12-23, committed 24cc44f, pushed**, pull request #37 merged into `truck` | 369 tests pass (345 + 24 new), typecheck and build pass; idle 600.0 rpm on 2.5 l/h; 2,300 N·m at 1,000 to 1,400 rpm, 338 kW; cut-off 2,150 rpm; turbo lag 1.25 s; engine brake within 5 % at 1,500 and 2,100 rpm; laden 8 % stage 2 holds (60.0 max, settles 46 km/h); empty 6 % stage 0 holds; crawl 1.59 km/h | branch `feature/truck-engine` from `feature/truck-spec` (#36 since merged into `truck`). See "Phase 1 notes" below |
| 2 18-speed gearbox | A | **done 2026-12-23, committed cfb07f5, pushed**, pull request #38 into `truck` | 389 tests pass (369 + 20 new), typecheck and build pass; good driver 1 to 18 and back, 35 shifts, no grind; double clutch 1.00 to 1.73 s; range 0.40 s; split 0.20 to 0.22 s; every collar went in under 40 rpm (fuzzed) | branch `feature/truck-gearbox` from `feature/truck-engine` (#37 since merged into `truck`). See "Phase 2 notes" below |
| 3 Driveline and differentials | A | **done 2026-12-24, committed 1cdfd23 on `feature/truck-driveline`, PR #39 into `truck` open** | 416 tests pass (389 + 27 new), typecheck and build pass; solver gives the car's `stepWheels` to 1e-9 a step; open split exactly 40:60 and 50:50; split surface 10 %: positions 0 and 1 roll back, 2 climbs at 2.6 km/h, 3 at 5.5; axle on ice: open holds, 1 climbs; wind-up −2,400 / +3,400 N·m, held when switched off, let go after 0.34 m rolled back; 60 s every lock in steady; front drive in 1.5 to 1.7 s after stopping; 3.7 µs a driveline step (0.25 ms a 60 Hz frame) | branch `feature/truck-driveline` from `origin/truck` 7a14bc2 (#38 merged). See "Phase 3 notes" below |
| 4 Air and brakes | A | **done 2026-12-24, committed 6636e75 on `feature/truck-air`** (origin/truck and origin/main merged in, 4915772; 441 tests pass after), **pushed, PR #41 merged into `truck`** (d44f1e1) | 436 tests pass (416 + 20 new), typecheck and build pass; 80 to 0 km/h empty with ABS 38.2 m (target 45), locked 44.4 m, laden 34.5 m; split surface 39.5 m with ABS, 46.5 m locked; cold start at idle: parking opens 3.9 min, spring brakes off 4.8 min, cut-out 8.0 min; pumping down: warning after 10 applications (0.43 bar the first); spring brakes hold empty 25 % up, 18 % down, laden 18 % both ways; 12 km of 10 % laden: service only 349 °C and 93 % friction, engine brake 20 °C; range, splitter, locks, front drive and clutch assist refuse without air | branch `feature/truck-air` from `feature/truck-driveline` (PR #39 not merged yet). Bench run under `perf.lock` after task 10's fuzz run freed it. See "Phase 4 notes" below |
| 5 Shared drive core (the join) | B | **done 2026-12-25** on `feature/drive-core` (pushed; `origin/main` to #56 and `origin/truck` with #54 merged in; **PR #57 into `truck`**), notes below the table | 652 tests, typecheck, build; car recordings exact, pictures identical; truck in the worker to the last digit; fuzz zeros | **moved to last** (the user, 2026-12-24): after phase 12 and after task 10 is merged. Copies to share then (section 0, "What the truck borrows from the car"): the truck's watchdog and fuzz (phase 7); the test drive's store, replay, pad bindings, key actions, rig, cameras and capture script (phase 9 notes) |
| 6 Chassis | B | **done 2026-12-24, committed 9384f50 on `feature/truck-chassis`, pushed, PR #43 into `truck` open** (merge after #42) in `mod 2/OpenTeardown-truck-chassis` (new worktree; `truck-core` holds the uncommitted looks pass), branch `feature/truck-chassis` from `origin/feature/truck-model` (d4b3f06, PR #42 not merged yet) | 19 new tests pass (`chassis.test.ts`); static loads within 0.9 % of the table at every ballast; rear wheels on a 0.5 m block keep 0.52, bogie step 1.8 %; **front wheels on the 0.5 m block lift a neighbour (open: they manage 0.22 m)**; tilt 41.4°; turning circle 22.2 m wall to wall, the bogie scrubs; drops bounce ≤ 14.8 %, settle ≤ 1.96 s, nothing deeper than 0 cm; 10 kN pull 0.593 m/s² (0.609 expected); the crawl's easy line done, 116.7 m, no rescues; frame twist built and on; central tyre inflation not done | See "Phase 6 notes" below. 467 tests pass (448 + 19 new), typecheck and build pass |
| 7 Whole truck, headless | A | **done 2026-12-24, committed b64ad3e on `feature/truck-whole` (origin/main merged in, c49291b; 540 tests pass), pushed, PR #45 merged into `truck`** in `mod 2/OpenTeardown-truck`, branch `feature/truck-whole` from `origin/truck` (547863a, PRs #41, #42, #43 merged) | 480 tests pass (467 + 13 new), typecheck and build pass; crawl 1.591 km/h; **0 to 60 km/h 16.5 s Helped (target 20 to 30: too quick, open)**, 16.3 Automatic; top 89.15 km/h; hill starts 40 % empty and 25 % laden climb, no roll-back; spring brakes hold (≤ 2.1 mm); stop 80 km/h 33.1 m, 7 cm off line; engine brake holds 60.1 km/h laden and empty; split slope: positions 0 and 1 slide back, 2 and 3 climb; same drive twice and resumed: identical; island drives all done (long straight, hill climb empty and laden, rock crawl, forest mud, switchbacks both ways, slalom, town lap); fuzz 31.9 km (16.6 off road): fall, launch, nan, rescue 0, `solid` 4; **cost 0.86 ms a frame flat, 1.69 on the hill climb (budget 1.5: miss)** | See "Phase 7 notes" below. Fuzz cut to 8 minutes at the user's word (2,000 km is 5 to 7 hours). chassis.ts changed minimally (results unchanged to the bit). No ford on the island; misfits listed |
| 8 Plain model | B | **done 2026-12-24, committed d4b3f06 on `feature/truck-model`, pushed, PR #42 into `truck` open** from `origin/truck` (d44f1e1, #41 merged), worktree `mod 2/OpenTeardown-truck-core`. Started before task 10 finished, at the user's word (section 0 says phases 5 onwards wait for task 10; the model needs only spec.ts) | 448 tests pass (441 + 7 new), typecheck and build pass; headless build and check exit 0; 47,820 triangles, 215 meshes (budget 300,000 / 400); model.glb 1.66 MB, 319 nodes; clearance at full lock and full articulation: no part through another, tyre grazes up to 5.7 mm (allowed 10), rear housings meet their bump stops; nearest gaps 41 mm (bogie mudguard to ballast), 49 mm (axle 2 to gearbox), 51 mm (axle 3 tyre to battery box), 64 mm (axle 1 to sump); outline 287 points, worst 0.5 µm off its drawn part (allowed 1 cm); locks 45 / 36.2° and 34.6 / 26.8° | built live in the user's Blender, piece by piece. One spec change (`SUSPENSION.rearEndStop`). Previews in `blender/previews`. See "Phase 8 notes" below |
| 8b Looks (brought forward) | B | **done 2026-12-24, committed 923cf64 (contact points regenerated and the frame pacer fix a3e46bb; `origin/truck` and `feature/truck-proof` merged in, 4f9ee10), pushed, PR #51 into `truck` open (merge after #50)** on `feature/truck-looks` from `feature/truck-model` (d4b3f06), worktree `mod 2/OpenTeardown-truck-core`, built live in the user's Blender. The user asked for a detailed, realistic body while phase 5 waits for task 10 (section 5 had looks as a later task). Still a bare chassis with the ballast (*provisional*; a flatbed later). Nothing copied from the pictures | 448 tests pass, typecheck and build pass; headless build and check exit 0; 247,188 triangles, 221 meshes (budget 300,000 / 400); model.glb 4.9 MB; clearance: no part through another, tyre grazes up to 5.7 mm (allowed 10); nearest gaps 24 mm (axle 2 to gearbox case), 26 mm (axle 1 to cooling pack); outline 339 points, worst 0.7 µm; previews rendered in EEVEE in a sky studio | New `blender/shapes.py` (bmesh helpers, booleans), `cabshell.py` (pressed cab skin with doors cut from it, glass, seals, grille, visor, wipers, dash, seats), `wheel.py` (lugged tyre, rim with hand holes, hub reduction, drum). Champagne metallic paint with clear coat (*provisional* colour). Detailed: bumper, lower grille, lamps, mirrors, cab interior, wheels, tanks, steps, mudguards, frame (bolted crossmembers, tapered rail ends, coupling jaw), axles, brake chambers, spring hangers, engine (heads, belt, turbo, crossover, filters), gearbox and transfer cases, propshaft joints, cooling pack, precast ballast with ratchet straps. Fixed on the way: doors' hinge signs (they opened into the cab), the cooling pack poked through the cab floor, gears stuck out of the gearbox case, the lamp bar covered the coupling, `Turbo`/`Fan` origins now on their axes (SPEC.md "Changed by the looks pass") |
| 8c Front articulation (looks task) | B | **done 2026-12-25, committed d0fc6ae; `origin/main` merged in (task 10's phase 8, e31da8b); the hulls and the rolling-gear fix b016fe4; pushed, PR #54 into `truck` open** in `mod 2/OpenTeardown-truck`, branch `feature/truck-front` from `origin/truck` e561347 (PRs #50 and #51 merged) | every wheel takes section 4's 0.5 m block (front: the least other wheel keeps 0.36 of its load, target 0.30); clearance check passes (no touches; it had failed on the bogie's mudguards since phase 6's beam twist); 587 tests pass, typecheck and build pass; section 4 unchanged within a few hundredths; drives at three levels as phase 12; fuzz 40.1 km, 0 falls, launches, NaN, rescues | Load-sharing rockers on, front travel 0.15 / 0.20 m, bar 50 kN·m/rad, a new 9° roll stop; the rockers drawn (a stand-in that rocks up to 20°); fan shroud, gearbox case and bogie mudguard stays reshaped for clearance. See "After phase 12" notes |
| 9 Test drive | A | **done 2026-12-25, committed e0ae120 on `feature/truck-drive`, pushed, PR #46 into `truck` open** in `mod 2/OpenTeardown-truck`, branch `feature/truck-drive` from `origin/truck` (92e2247, PRs #42 and #45 merged) | 552 tests pass (540 + 12 new), typecheck and build pass; the car's tests pass and its still pictures match the base (5 views to the pixel, 3 within their own run-to-run noise); driven on a laptop (1280 × 720, keyboard) at Real, Helped and Automatic, and by touch at 844 × 390 and 390 × 844 at all three; a stand-in pad; replay seeks and plays on bit for bit | The one seam in `World.tsx` (`follow`); explorer lists the truck; the car's `?testdrive=` addresses still open the car (explorer, *provisional*). Default keys, pad and touch layout in the phase 9 notes. Open: 0 to 60 km/h, anti-stall not built, real phone and pad not tried. See "Phase 9 notes" below |
| 10 Sound | A | **done 2026-12-25, committed c0cd376 (origin/main merged in, 40f92a7; 575 tests pass), pushed, PR #48 into `truck` open** in `mod 2/OpenTeardown-truck` (not `truck-core` as session 11 says: that worktree holds the uncommitted looks pass), branch `feature/truck-sound` from `feature/truck-drive` (e0ae120: sound needs the test drive's store and replay), fast-forwarded to `origin/truck` d2b1873 once PR #46 was merged (no rebase needed). *Provisional* | 562 tests (552 + 10 new): all pass alone; in the full parallel run the car's terrain timing test (`height() is fast`) fails while task 10's fuzz loads the machine, and passes alone. Typecheck and build pass; main chunk 748 kB (was 734). The six-cylinder voice costs 49 ms a second of sound on the audio thread (the car's three: 45); the main thread 0.03 to 0.05 ms a frame. Headless Chrome: the worklet loads (`physical`), 48 kHz, no console errors, 60 frames a second; a replay plays the same sounds as the drive, and at quarter speed too, pitched 0.66 and stretched 1.5 | Imports the car's `engineVoice.ts` (it takes the truck's figures; session 11 allows it); copies listed in the phase 10 notes. One readout added to `truck.ts` (`gearEvents`), physics unchanged. The HUD's buzzer moved into the sound. Sound and volume in the menu. See "Phase 10 notes" below |
| 11 Working views | B | **done 2026-12-25, committed 8e5d45b (origin/main merged in, 469fd1b; 572 tests pass), pushed, PR #49 into `truck` open** in `mod 2/OpenTeardown-truck-chassis` (not `truck` as session 12 says: that worktree holds phase 10's uncommitted sound), branch `feature/truck-views` from `origin/truck` d2b1873 (PR #46 merged). *Provisional* | 559 tests (552 + 7 new), typecheck and build pass; main chunk 765 kB (734 on `truck`). 60 frames a second in each view at 1280 x 720; the bench costs 1.6 ms a frame (Gearbox), 1.9 (Driveline), 1.6 (Air), 2.3 (Suspension, the treadmill course). The bench truck and the drive truck agree to the bit over the same inputs. Gearbox at Real: double clutch 1/5 to 2/6 goes in; a careless 3/7 is refused with the match needle past 150. Driveline: one wheel on ice spins at 247 rpm against 27 with the locks out; all 61 rpm in lock 1. Air: 10 pumps with the engine off leave 4.84 bar and LOW AIR. Suspension: ramp tilt 14.2°, twist 6.4° rear roll | Four views in the explorer on the slim view bar: Gearbox, Driveline, Air and brakes, Suspension. All four built, nothing cut. Pictures checked at 1280 x 720, 844 x 390 and 390 x 844. Open: on the tall phone the whole truck does not fit the "Everything" look (core's 14 m orbit limit); the closer looks fit. See "Phase 11 notes" below |
| 12 Proof | – | **done 2026-12-25, committed 8dfa0f5 (`origin/truck` merged in, 545b104; the frame pacer fix 3a48a74), pushed, PR #50 into `truck` open** in `mod 2/OpenTeardown-truck`, branch `feature/truck-proof` from `origin/truck` d2b1873 with PRs #48 and #49 merged in (a4dc617, *provisional*) | fuzz (final code) 41.1 km, 22.5 off road: fall, launch, NaN, rescue 0 (an earlier run: one launch, not reproduced); every section 4 row passes but the cost on the hill climb (1.67 ms, budget 1.5) and phase 6's front-wheel block; **0 to 60 km/h at Real 21.3 s** (Helped 16.5, Automatic 14.6); anti-stall built; every road the truck fits done at Real, Helped and Automatic with no stall, rescue or knock (the rock garden is the car's line); Automatic fixed (it coasted down the switchbacks in neutral, and stopped once climbing them); emulated phone lap mean 30.0 ms on a build (task 10's target 11: miss, physics on the main thread until the join); the car's tests pass and its pictures match; 587 tests (586 in the loaded full run, the timing test passes alone), typecheck and build pass | SPEC.md final with section 7 "As built"; `docs/TRUCK_DRIVE.md` (players' guide); `docs/proof/drives.md`; this file copied to `docs/TRUCK.md`. See "Phase 12 notes" below |

### Phase 0 notes (2026-12-23)

**Built** in `models/vehicles/titan/` (only new files, plus the workspace's two lines in `package-lock.json`; not in the explorer's `MODELS`):
`package.json` (with `npm run bench -w @openteardown/titan`), `index.ts` (spec and info only; no ModelPack until phase 8/9), `src/spec.ts` (every
figure of section 2, the parts table, section 4's targets as corrected), `src/sim/massProps.ts` (mass, centre and inertia from parts),
`src/sim/table.ts` (curve lookup), `src/sim/contracts.ts` (the lanes' interfaces), `tests/bench/` (`run.ts` runner, `handCalc.ts`, `carRunUp.ts`,
`lib/road.ts` flat / slope / split grip / rolling road, `lib/plot.ts` SVG, `lib/record.ts` CSV), `docs/SPEC.md` (pictures, changes, calculations,
bench, contracts), `docs/bench/` (the car's run-up, hill start and split-grip plots and CSVs, `spec-figures.json`), and tests `spec.test.ts`,
`contracts.test.ts`, `bench.test.ts`.

**Figures changed** (old → new; reasons in `docs/SPEC.md` section 3; all *provisional*):
- Axle loads, empty: 3,700 / 3,700 / 3,400 / 3,400 → **4,960 / 4,960 / 2,140 / 2,140 kg**, summed from the parts table (cab, engine, cooling and bumper
  forward: centre of mass 2.24 m behind axle 1; real empty cab-overs are about 70 / 30). Centre of mass height 1.15 → **1.08 m**. Body inertia
  9,000 / 62,000 / 64,000 → **6,680 / 59,900 / 59,900 kg·m²** (sprung, from parts; roll-yaw product 5,880).
- Bogie centre behind axle 2: 4.025 → **3.775 m** (arithmetic). Crown wheel 1.93 → **29:15 = 1.933** (so 5.80 overall).
- Turbo "spool 1.2 s / 0.4 s" read as time to 90 % torque: **time constants 0.70 s at 1,000 rpm, 0.24 s at 1,800**.
- Steering box 22:1 → **24.4:1** (5.5 turns over the left wheel's 81°). Axle 2 inside lock about 30° → **34.6°** (Ackermann about the bogie).
- Service brakes 10 → **18 kN·m a wheel at 8 bar** (10 gave a laden truck 0.47 g). Breakover about 25° → **about 48°** (geometry).
- Targets: crawl 1.8–2.2 → **1.5–1.7 km/h** (600 rpm in gear 1 is 1.59); turning circle 21–24 → **20–23 m** (20.8); engine brake → **laden, stage 2
  holds 60 km/h (2,220 rpm in gear 14) on 8 %; empty, stage 0 on 6 %**; spring brakes → **empty 25 % facing uphill, 18 % facing downhill, laden 18 %**
  (nose-heavy, facing downhill the empty bogie can grip only 23 %).
- Added (brief left open): tyre nominal load 24 kN, front dampers 8 / 20 kN·s/m, anti-roll bars 150 kN·m/rad, Cd·A 6.0 m², spring brakes 9 kN·m,
  air tanks 60 / 60 / 20 / 20 l, compressor 600 l/min at 1,800 rpm, ballast centre Z −1.0 m. Full list in SPEC.md 3.

**For the next phases:** empty in 8x4 the truck can climb only 32 % on grip (light bogie); laden tilt estimate 31.9° (target asks 33° empty only:
42.8°); ballast loads axle 2 more than axle 1 (7,790 / 7,030 kg). Every axle and body mode is under 10 Hz: no sub-stepping needed at 1 kHz.
`contracts.ts` imports the car's `Ground` type by relative path (`../../../aster-a1/src/world/ground.ts`): **phase 5 repoints it** to `packages/drive`.
The car's pre-existing timing test "terrain: height() is fast" failed once (of three full runs) under the full suite's load; it passes alone
(512 to 695 ms of 800). Nothing of the truck's touches it.

**Reference pictures:** taken: cab-over four-axle layout, twin steer close together, long gap with the tank, tandem; single wide tyres; high day
cab; bare frame; leaf-sprung front; deep bumper; articulation on rock. Not taken: names, logos, badges, lettering, plates, exact shapes, paint.
Pictures not in the repo.

### Phase 1 notes (2026-12-23)

**Built** in `models/vehicles/titan/`: `src/sim/engine.ts` (pedal map, PI idle and hand-throttle governor with anti-windup, speed limiter,
high-speed governor, smoke limit, friction, the engine brake and exhaust brake latched on the stalk with the accelerator off, the clutch up
and 950 rpm (off below 900), 0.03 s switching, no fuel while braking; starter with rail time, run-up after firing, stall, fuel from the
specific consumption map), `src/sim/turbo.ts` (first-order boost, the smoke limit), `src/sim/clutch.ts` (twin plates, bite, tanh slip,
heat and fade, warning once, the clutch brake in neutral only, reported when used rolling); bench `tests/bench/lib/powertrain.ts` (dyno,
free input shaft with a pump on the crank, rolling road with the truck's mass through a fixed gear), `tests/bench/engineBench.ts` (the
scenarios), `run.ts` cases `engine` and `clutch` (17 plots in `docs/bench/`); tests `engine.test.ts` (18), `clutch.test.ts` (6). All state
in one buffer per module; same inputs give the same buffer to the last digit (tested).

**Figures changed** (all *provisional*; SPEC.md 3): friction and pumping 70 / 140 / 170 → **155 / 220 / 245 N·m** at 600 / 1,800 / 2,150 rpm
(2.5 l/h at idle means about 160 N·m; with the old curve a free engine took 5 s from cut-off to idle, now about 3). The torque table now means
**flywheel** torque (fuel burns into table + friction). Hand calculations re-run: engine brake hold grades stage 0 empty 10.5 → 11.4 %,
stage 2 laden 11.1 → 11.5 %. Clutch brake follows 3.2 (neutral only).

**What the plots show:** a flat 2,300 N·m from 1,000 to 1,400 rpm, constant power to 1,900, linear droop to 2,150; boost 90 % torque in 1.25 s
at 1,000 rpm and 0.65 s at 1,500; engine brake stages growing with rpm, nothing below 900, gone in under 0.1 s when the accelerator is touched
or the clutch pressed and back in 0.15 s; laden on 8 % stage 1 just holds 60 km/h, stage 2 slows to 46, stage 0 and off run away; empty on
6 % stage 0 holds and slows to 36; idle holds a 500 N·m step (dips to 482 rpm) and stalls at 700; a laden 25 % hill start in L on the hand
throttle warms the plates 3 K, one forced in gear 4 with 10 s of slip 39 K.

**For phase 2:** the clutch couples with tanh slip (about 25 rpm of slip at full torque), as the car's; the gearbox's input inertia 0.9 kg·m²
sits in the rig. `Clutch.brakeCapacity(pedal, neutral)` needs the main box's neutral; `heat(..., moving)` needs the truck rolling. The rig's
road load is a gear held rigidly: phase 2 replaces it with the gearbox. Not done here: a cold start (out of scope), clutch wear.

### Phase 2 notes (2026-12-23)

**Built** in `models/vehicles/titan/`:
- `src/sim/dog.ts`: the main box's dog collar (out, moving, grinding, engaged; in under 40 rpm, a knock every 0.025 s bringing the speeds 10 %
  closer up to 150 rpm, refused beyond, no retry until the lever has been to neutral; held in above 250 N·m) and the synchronised collar for the
  range and splitter (air time, cone, in within 5 rpm).
- `src/sim/gearbox.ts`: input, mainshaft, range shaft and output, joined by whichever collars are in and solved as groups with shared momentum.
  The cones are implicit: explicit, the range cone through its 3.73 oscillated on the light range shaft. The torque through each collar comes
  out of the solve. Rules: range interlock, L in low range only, reverse under 2 km/h, the range moves only in neutral, the splitter only when
  the torque breaks, both only with air. Also the match meter, gear number 1 to 18 and R1 to R4, and events with short messages.
- `src/sim/shifter.ts`: the lever as a point in the gate. It moves across only on the neutral rail and along only in a plane, is held at the
  teeth, kicked back on a refusal and held in when stuck. The neutral spring centres it on 1/5 - 2/6, and the detent holds it in gear.
  `slotTarget` and `selection` serve phase 9's bindings.
- Bench: `tests/bench/lib/geartrain.ts`, `drivers.ts` (good and clumsy scripted drivers as generators, with shift logs) and `gearboxBench.ts`.
  `run.ts gearbox` writes 8 plots and the driver's log. Tests: `gearbox.test.ts` (20).

**How a driver shifts it:**
- **Pulling away:** clutch to the floor (the clutch brake stops the input), lever into 1 or L, clutch up.
- **Up the main box:** double clutch. Clutch down, lever to neutral, clutch up, wait for the revs to fall to the new gear's, clutch down,
  lever in, clutch up. Or float: ease to zero torque, out, revs down with the accelerator, in.
- **Down the main box:** the same with a blip in neutral.
- **Splits:** press the button, then lift. The splitter goes when the torque breaks; leaving the engine brake on makes up-splits quick.
- **Range:** flick the switch up before going from 4/8's slot to 1/5's; it shifts while the lever crosses neutral, and the lever is held out
  until it has.

**When they get it wrong:**
- The lever into a gear with the speeds 40 to 150 rpm apart grinds (knocks, the lever held) until the speeds meet. Beyond 150 rpm it is
  refused and kicked out ("Refused: ... match the revs").
- Pulling out under load is held ("Stuck in gear: ease off the accelerator or press the clutch").
- The splitter under torque waits ("Splitter waiting: lift the accelerator a moment").
- The lever during a range change is held ("Wait for the range to change").
- L in high range is blocked. Reverse while rolling is blocked ("Stop before selecting reverse").
- With no air the range and splitter do not move.

**Figures changed or added** (all *provisional*; SPEC.md 3):
- The splitter has a small synchroniser cone (400 N·m) before its dog, as real range-splitters do. A bare dog could never match the light
  shafts in neutral.
- Range cone 600 N·m. Synchronised collars go in within 5 rpm.
- Collar travel 0.05 s.
- Lever speed 8 gate units/s, rail ±0.15, teeth halfway along a slot.
- Split time target kept at 0.2 s, measured from the splitter leaving to going in, with the engine brake on through up-splits. With a plain
  lift, low-range up-splits take 0.3 to 0.4 s (real; tested).

**For phase 3:**
- The output's load enters as inertia, torque and implicit friction (`OutputLoad`). Phase 3's driveline solver should take the gearbox's
  groups into its own system: the main collar's joint becomes a constraint in the tree, and the cones become implicit couplings as here.
- Gear-mesh losses are not in the gearbox yet; the bench puts one efficiency on the axles.
- The range-change plot shows the mainshaft dipping about 80 rpm for 20 ms where the range's and splitter's cones both slip (real for two
  slipping cones in series).

### Phase 3 notes (2026-12-24)

**Built** in `models/vehicles/titan/`:
- `src/sim/solve.ts`: `ShaftSystem`, a small implicit solver for any tree of shafts. Bodies with inertia; rows for gears, open differentials,
  locks and dog collars, switched on and off; couplings (`T0 + D·u`) for propshaft give and synchroniser cones. The rows are eliminated once
  per change of rows (Gauss-Jordan, engine end first, so the wheels stay free speeds), joining is inelastic (momentum kept), and each step is
  one implicit Euler solve (Cholesky) over the free speeds. Every row's torque comes out (λ). No allocation in a step. Its first test: one open
  differential and two wheels gives the car's `stepWheels` to 1e-9 a step in gears 1 to 5 and neutral.
- `src/sim/gearbox.ts` moved onto it: its four shafts are bodies, its collars rows, its cones couplings. All 20 phase 2 tests pass; the
  phase 2 bench reruns the same to 1e-12 (its CSVs left as committed).
- `src/sim/driveline.ts`: the 8x8 tree joined to the gearbox in one system (36 bodies, 31 rows, 10 to 13 free speeds): transfer case with the
  centre differential (40:60), inter-axle differentials in axles 2 and 3 with through shafts to axles 1 and 4, a differential in each axle,
  crown wheels 29:15 and hub reductions 3.0, five propshafts with give, seven locks, the four-position switch, the front drive switch, losses
  (meshes, differentials, churning) as implicit friction, each housing's torque reaction about the axle and about the long axis, the frame's
  share, lamps, events and short messages.
- Bench: `tests/bench/lib/eightWheels.ts` (eight wheels on rollers, or the truck on a road, a grade or a circle, each wheel its own grip and
  load; tyres with relaxation and carcass damping), `lib/driverig.ts` (engine, clutch, lever, driveline, ground), `drivelineBench.ts`, `run.ts
  driveline` (13 plots and 9 CSVs in `docs/bench/`), `lib/plot.ts` grouped columns. Tests `solve.test.ts` (9) and `driveline.test.ts` (18).

**What each lock position does** (the switch asks; the lamp shows a lock in, not the switch):
- **0, open:** every differential free. The torque splits 40 % to the front pair and 60 % to the rear, half to each axle of a pair and half to
  each wheel of an axle, whatever their speeds. One wheel spinning on ice or in the air takes all the engine gives, and every other wheel gets
  only as much as that one holds.
- **1, longitudinal:** the centre and both inter-axle locks. All four axles turn together. Each axle's own differential is still open, so each
  axle drives only twice what its weaker wheel holds. Gets the truck off one axle, or one pair, on ice or in the air; not off one side on ice.
- **2, plus the rear cross-axle locks (axles 3 and 4):** both rear wheels of each rear axle turn together, so the grippy one pulls. The steered
  axles stay open, so steering is unaffected. Climbs the split surface, slowly.
- **3, everything (axles 1 and 2 too):** all eight wheels turn together. The most traction; steering is heavy and every turn winds the
  driveline up. Straight and slow only.
- A lock goes in only when the speed across it is within 10 rpm (ease off, or stop) and with at least 5 bar; travel 0.15 s. Asked out, a lock
  carrying more than 300 N·m stays in (wind-up): roll back a little or straighten. Above 30 km/h with any lock in a warning shows; the locks
  are not dropped by speed.
- **Front drive:** 8x4, the front axles roll free and the rear takes everything; 8x8, the front pair takes 40 %. The collar is held under
  drive both ways: stop with the clutch down and it goes over in about 1.5 s.

**Figures changed or added** (all *provisional*; SPEC.md 3): front drive collar on the centre differential's front side gear (8x4 joins it to
the carrier, locking the centre differential), with a 300 N·m cone; lock hold 300 N·m (a fork's return spring against the teeth's friction and
back-taper; 1,500 at first, which let wound locks out); lock travel 0.15 s, least air 5 bar; propshaft damping 40 → **400** N·m·s/rad (with 40 the
clutched-out gearbox rang on its propshaft for seconds); the driveline's inertias. Section 4's locks target read as: on the split surface the
longitudinal locks do not climb; with one axle on ice both sides they do (the sentence as written has it the wrong way round for the physics).

**Contract changes** (`contracts.ts`, the smallest possible): `housingTorque`'s comment said "positive is nose up (about +X)", which contradicts
itself; it now says about +X, negative under drive. Added `housingRoll` (each housing's reaction about +Z, the pinion's; negative under drive);
`newDrivelineOutput()` makes it. `engineReaction` now says it is the gearbox and transfer case's share; phase 7 adds the crank's. Nothing else
reads them yet.

**For the next phases:**
- Phase 4: brakes enter as `addFriction` on the wheel loads, as the bench does; the tank pressure goes in as `air` (locks and the front drive
  need 5 bar).
- Phases 6 and 7: the tyres need carcass damping at a standstill (the bench tyre has 0.04 s × its stiffness, as the car's patch); without it a
  stopped truck rocks on its tyres. A clutch take-up at a crawl shuffles for about 2 s (the tyres and propshafts damp it). "Steering heavier with locks
  in" needs lateral forces: not tested here. Weight transfer is not in the bench. `engineReaction` lacks the crank's J·α and clutch torque.
- Phase 7/9: phase 2's good driver on the 8x8 driveline shifts 1 to 18 and back with no grind or refusal; once in 35 shifts the lever is held
  for a few milliseconds as the propshafts ring when the clutch goes down.
- Phase 9: `lockLamps`, `frontIn` / `frontOut` / `frontShifting`, `lockWarning`, `DRIVE_MESSAGES`. Phase 11's Driveline view: the rollers
  (`EightWheelGround` with `rollerLoads`) and `svgBars`.
- Not done: gear-mesh losses inside the gearbox (still none); lock teeth meeting tooth-on-tooth (a lock goes in as soon as it has travelled and
  the speeds match); a separate test of the shunt when the clutch is dropped (visible in the split surface plots' take-up).

### Phase 4 notes (2026-12-24)

**Built** in `models/vehicles/titan/`:
- `src/sim/air.ts`: the engine-driven compressor (600 l/min free air at 1,800 rpm, less as the pressure rises), the governor (cut-out 8.5, cut-in
  7.2, read off the protection valve's gallery) with the dryer's 2 s purge at each cut-out, a four-circuit protection valve (2 l gallery; both
  service circuits always open, parking opens at 6.0 bar, auxiliary at 6.5, each over a 0.2 bar ramp; air flows back out of a circuit only
  above 7.0, so above 7 the four share one store and below it each keeps its own), leaks per circuit, the low air lamp (on below 5.0, off above
  5.2), the horn as free air, and the air each action takes: a brake chamber's fill, a range or splitter cylinder, a lock or the front drive
  collar (on the rising edge of each, `watch()`), and the clutch assist (one use a press). Events and short messages (`AIR_MESSAGES`).
- `src/sim/brakes.ts`: the foot valve per circuit (front and rear service), air-over drum brakes with a 0.1 s chamber lag and the chamber's air
  drawn from its circuit, torque from chamber pressure past a 0.3 bar push-out, drum heat and cooling with fade (1 at 300 °C to 0.7 at 500 °C),
  ABS per wheel as the car's (release above 0.2 slip, reapply below 0.08, off below 1.5 m/s), spring brakes on axles 3 and 4 fed from the
  parking circuit through the graded hand valve (full spring torque below 0.5 bar, none above 5.5), anti-compounding (the larger of service and
  spring, never their sum), and the engine brake stalk blended with the pedal: the pedal's first 15 % brings in the engine brake stage by stage,
  and the service brakes then answer only the travel past it, when the engine brake can act (`retarderReady`: engine running, off the throttle,
  clutch in). Events and messages (`BRAKE_MESSAGES`).
- The range, splitter, locks, front drive and clutch assist read their circuit (auxiliary): each refuses below its pressure, with a test each.
- Bench: `lib/driverig.ts` takes `{ airBrakes, startCold }` (without them it is phase 3's rig, unchanged), `brakesBench.ts`, `run.ts air`
  (CSVs and plots `air-*` in `docs/bench/`). Tests `brakes.test.ts` (20). The bench tyre (`lib/eightWheels.ts`) gained
  `stickAfterSlide`, on only in the air rig: a locked wheel coming to rest kept its slide as stretch and pushed the stopped truck
  backwards (0.25 m, at up to 1.5 km/h); now the slide becomes the stretch that gives the same force and the truck rocks back
  a few centimetres (tested under 0.1 m). It also fires in phase 3's runs (front drive, lock waits, split position 3: their
  propshaft torques after a stop change), so it is off there and phase 3's CSVs stay as committed, byte for byte.

**Figures changed or added** (all *provisional*; SPEC.md 3, "Changed or added by phase 4"): the protection valve above; air per brake
application 0.43 bar (phase 0 had 0.53, with no sharing above 7 bar; a real four-circuit valve shares, so the first applications draw on all
four tanks); spring release from empty 4.8 min at idle (cut-out 8.0); foot valve full at 8.5 bar of demand; ABS release and reapply rates; spring chamber
fill 0.3 s and vent 0.15 s; clutch assist: below 5 bar the pedal reaches less of its travel, 0.9 with no air (the clutch still frees but the clutch brake cannot be reached), one 0.4 l use a press past half travel. **Driveline (lane A's own file):**
`lockAirHysteresis` 0.5 bar: a lock or the front drive starts at 5 bar and stays in down to 4.5 (without it a lock at 5.0 took its air, fell
below 5, dropped out and went in again, over and over).

**For the next phases:**
- Phase 7: `brakes.step` and `air.step` run at the body step (1 kHz), `brakes.apply` in every driveline sub-step (friction and drum heat), and
  `air.watch(gearbox, driveline)` after the sub-steps. The bench rig counts sub-steps itself (`sub`), outside the state buffer: `truck.ts` must
  own that phase. ABS needs each wheel's ground speed from the chassis (the bench gives it from the rollers). The straight-line stop (within
  0.5 m) needs the chassis: here the yaw moment from the brakes stands in for it. Weight transfer under braking is not in the bench.
- Phase 9: `AIR_MESSAGES`, `BRAKE_MESSAGES`, the low air lamp, spring lamp, ABS lamp (`absActive`), the gauges (front and rear service,
  parking, auxiliary), the stalk's position.
- Phase 11's Air view: `air-*` plots and the per-circuit readouts (`pressure`, `flow`, `used`, `purging`).
- Phase 6: the tyres must let a slide end (see `stickAfterSlide`), or a braked truck creeps backwards once stopped.
- Not done: a trailer supply (3.12); tyre and road heat; brake wear.

### Phase 6 notes (2026-12-24)

**Built** in `models/vehicles/titan/` (worktree `mod 2/OpenTeardown-truck-chassis`, branch `feature/truck-chassis`, not committed):
- `src/sim/chassis.ts`: the `ChassisModule` of `contracts.ts`. The frame is task 10's rigid body (its reference the sprung centre of mass;
  across its up the whole mass moves, along it the sprung mass). Four solid axles, each with heave and roll against the frame
  (`axle.ts`); front leaf springs with leaf friction, bump stops, rebound straps, dampers and anti-roll bars on axles 1 and 2
  (`leafSpring.ts`); the walking-beam bogie on axles 3 and 4 (`bogie.ts`: the trunnion spring takes the mean of the two seats, each beam
  tilts free between stops at ±`beamTwist`, with pivot damping, end stops and dampers). Twin-steer Ackermann about the bogie's middle
  (`steering.ts`, the same law as build.py's `steer_angles`, tested). The tyre pressed by the car's contact patch (`tyrePatch.ts`) and
  forces from a copy of the car's tyre (`truckTyre.ts`). Contacts by task 10's rule (`contact.ts`) for 2,347 points sampled from model.glb
  (`contactPoints.ts`, written by `blender/exportContacts.ts`: frame 1,434, axles 94/87/130/137, beams 39 each, ballast 387) plus 16 ring
  points round each tyre's sidewalls, which meet solids. Everything in the state buffer: a snapshot put back goes on to the last bit (tested).
- **Frame twist** (the first optional): built and on. The rear half (frame points behind z 0.95 m, the bogie, the ballast) rolls about the
  rails' middle (y 1.09 m) against the front half, on a torsion spring of `SUSPENSION.frameTwist` (6,000 N·m/°) at 0.2 of critical
  damping (`CHASSIS.twist`). On the crawl it reaches 5.2°.
- **The tyres climb low solids.** A stump, stone or block no taller than `CHASSIS.tyreStep` (0.5 m, *provisional*) above the ground under
  its middle is ground to the tyres' patch, and their rings let it by; the body and axle housings still meet it. Taller ones stop the wheel
  (tested both). Without it the truck stopped at the first 0.42 m stump beside the crawl's line: the car's wheels meet those as walls.
- A front load-sharing rocker between axles 1 and 2 (`frontPair` in `axle.ts`, `CHASSIS.frontRocker`): built, **off**. See articulation.
- Bench: `lib/freeWheels.ts` (free-rolling wheels with their own brakes, the tyres at 4 kHz, the body at 1 kHz), `lib/chassisGround.ts`
  (blocks, the tilt table, a ridge), `lib/truckPicture.ts` (the bench pictures), `lib/glb.ts` (model.glb's parts), `chassisBench.ts`,
  `run.ts chassis` (CSVs and plots `chassis-*` in `docs/bench/`). Tests `chassis.test.ts` (19).

**Section 4, chassis rows** (bench, free-rolling wheels):
- Static loads: empty 4,962 / 4,962 / 2,138 / 2,138 kg against the table's 4,960 / 4,960 / 2,140 / 2,140; half ballast 5,957 / 6,387 / 4,927 /
  4,928 against 5,980 / 6,395 / 4,913 / 4,913; full 6,960 / 7,761 / 7,740 / 7,740 against 7,026 / 7,791 / 7,691 / 7,691 (the worst 0.9 %, target
  2 %); the eight sum to the weight within 0.001 % (target 0.5 %).
- Articulation: rear wheels on a 0.5 m block keep every other wheel at 0.52 or more (target 0.30); the bogie on a 0.3 m step
  puts 2,367 and 2,325 kg on axles 3 and 4, 1.8 % apart (target 10 %). **Open: a front wheel on the 0.5 m block lifts its neighbour on the same side** (least 0.00): two separate
  leaf-sprung axles 1.7 m apart cannot follow it. Each front wheel takes 0.22 to 0.23 m with every other at 0.30. Passing needs the
  load-sharing rocker on, 0.15 m of front bump, 0.20 m of rebound and a 50 kN·m/rad front bar (swept: least 0.32 then), which the drawn
  model does not allow (the springs' shape keys are drawn for 0.12 and 0.14, checked by model.test.ts, and the frame's clearance over
  axle 1 leaves no more than 0.15 of bump). A model change for the looks task or phase 12; the test holds the front at 0.2 m meanwhile.
- Tilt table: 41.4° empty (target 33°).
- Turning circle: 22.18 m left and 22.23 m right wall to wall, 19.96 m kerb to kerb (target 20 to 23 m); the bogie's tyres scrub at 9.3 and −4.7° (in the readouts, `vx`, `vy`).
- Drops from 0.5, 1 and 2 m, flat, nose down and on one side: bounce at most 14.8 % (2 m on one side; flat 13.0 %, nose down 4.4 %), settled within 1.96 s of every
  tyre being down (2.09 s from the first touch, 2 m nose down), nothing deeper than 0.0 cm, no rescues. Thin margins: the dampers were raised for it (below).
- 3.12: a 10 kN pull at the coupling: 0.593 m/s² against 0.609 (the pull less rolling resistance, over the mass and the wheels' inertia), the axles'
  loads moved by −6, −2, +4 and +4 kg.
- Ramp-over: a 0.5 m ridge with 1 in 3 sides at 1.5 m/s: over it, nothing but the tyres touched it.
- The rock crawl's easy line, pushed at the coupling by 25 % of the weight (eased above 1.2 m/s), steered by pure pursuit: all 116.7 m in 70 s, at most two wheels off the rock at once, the axles'
  roll to the frame up to 12° apart, nothing deeper than 0.0 cm, no rescues (`chassis-crawl.svg`, pictures `chassis-crawl-1` to `-4.svg`).
  **The car's line does not fit the truck**: it has bends of 4 m (the truck's tightest is 10 m at its middle) and stumps 1.2 to 2 m from
  it (the truck is 2.55 m wide, its front swings 1.5 m wide on a 15 m bend). `truckLine` eases the bends to 12 m and moves the line off
  the three stumps, its outline swept along it with 0.4 m to spare (*provisional*; phase 7 should list this place among those the truck
  does not fit as drawn).
- Leaf friction against the damper (`chassis-leaf-damping.svg`): within the leaves' 2 mm of give they hold (little loss); past it they
  take the most at a few millimetres (20 kN·s/m at 3 to 4 mm at a front seat at 1.5 Hz) and fade as 1/X; the front damper (39.3 kN·s/m, bump and rebound averaged) does
  most of the work.
- Phase 4's question: a truck stopped on locked wheels rocks back 2.8 cm and holds (no creep).

**Figures changed or added** (all *provisional*; spec.ts comments say why):
- `SUSPENSION.frontDamper` 8,000/20,000 → **22,500/56,000** N·s/m and a new `rearDamper` (the same) on the bogie: before, a dropped truck
  bounced 3 to 4 s. `TYRE.damping` 2,000 → **6,000**. `CHASSIS.stop.damping` 30,000 → 100,000.
- `SUSPENSION.beamTwist` 0.25 → **0.4** m: at 0.25 the bogie step lifted axle 4. build.py draws the beam's limit from it: the model shows
  the new limit when it is next built (spec.json is regenerated; the clearance check should run again then).
- `SUSPENSION.leafFrictionTime` 0.01 s: the leaves' give is damped while it holds (without it a parked truck rang on its springs).
- `BALLAST.bed` 0.46 m: the block sits on its subframe, as drawn (the mass properties had it on the rails). The laden centre of mass rises
  from 1.43 to 1.67 m; SPEC.md's tilt for full ballast falls from 35.7° to 31.5° (section 4's row is empty).
- New `CHASSIS` block: kingpin and damper positions, the trunnion's height, stops and straps, the rocker (off), frame twist (on), beam
  pivot damping, the contact figures (task 10's: body 20 MN/m, axles 8 MN/m, solids), `sampleSpacing` 0.5 m, `tyreStep` 0.5 m.
- Each axle's rest height comes from its own static load, so the empty truck rests level; the laden reset solves the static split as
  handCalc does, so leaf friction holds it at its true rest.

**Copies for the join (phase 5)**, each marked "shared at the join" in its header: `contact.ts` (task 10's contact rule, `SOLID.sideZ` 0 for
the truck), `tyrePatch.ts` (contactPatch.ts with r 0.6 m, ACROSS ±0.14 m, D_MAX 0.3 m), `truckTyre.ts` (the car's tyre forces and loose
helpers with the truck's numbers), `pose.ts` (the quaternion helpers), and the rigid body inside `chassis.ts`. Differences from the car to
keep at the join: the axles' inertia on the frame (their mass hangs below the sprung centre: without it a pull at the coupling moved load
the wrong way), the frame's twist joint, per-axle rest heights, ring points that meet solids, the tyres climbing low solids.

**For the next phases:**
- Phase 7: the driveline's `housingTorque` is taken but not applied yet (each housing's reaction to its half-shafts); the engine's reaction
  is. Axle pitch (wind-up) and kingpin scrub are not modelled. On the island a step costs 0.26 ms (0.05 on the flat), most of it the
  2,347 points' ground and solid tests: worth a look in phase 7's timing. The steering's handwheel is in the state (`scalars`).
- Phase 9: readouts for the views: `load`, `deflection`, `seats` (spring, damper, bar, stop forces per seat; trunnion and beam), `roll`,
  `heave`, `twist`, `vx`/`vy` per tyre (the bogie's scrub), `bodyForce`, `solidForce`, `deepest`, `events`.
- Looks task or phase 12: the front articulation gap above; rerun `blender/exportContacts.ts` after any model change (a test fails until
  then); the rear axles' contact points sit about 1 cm off their housings at rest (their rest height comes from the load, the model's from
  the spec).
- Not done: central tyre inflation (the second optional, cut for time), the sea's push, righting a truck on its side.

### Phase 7 notes (2026-12-24)

**What there is.** `src/sim/truck.ts` joins chassis, driveline, gearbox, engine, clutch, air and brakes through `contracts.ts` in one
body step (1 kHz; the driveline in four sub-steps, the assists at 100 Hz), with all state in one `Float64Array` (snapshot and restore are
exact), the ballast setting, the engine's reaction on the frame, the sea return and the righting. `src/sim/assists.ts` holds the three
levels, which work the pedals, the lever, the range and splitter switches and the stalk as a driver would, never the physics.
`src/sim/watchdog.ts` and `tests/bench/fuzz.ts` are the truck's own copies of task 10's, each marked **shared at the join (TRUCK.md phase
5)**. The bench is `tests/bench/truckBench.ts` (flat ground, slopes, split surfaces), `tests/bench/islandDrives.ts` (the real island, with
`tests/bench/lib/pilot.ts` as the driver) and `run.ts truck` (plots, CSVs, pictures, `docs/bench/truck-misfits.md`, the cost). The tests
are in `tests/truck.test.ts` (13). 480 tests pass (467 + 13 new), typecheck and build pass.

**Figures against section 4** (`npm run bench -w @openteardown/titan -- truck`, perf.lock held, the machine otherwise quiet):

| Row | Figure | Target | |
|---|---|---|---|
| Crawl, gear 1 at idle | 1.591 km/h, steady | 1.5 to 1.7 | pass |
| 0 to 60 km/h, empty, 8x4, Helped | **16.54 s** (0 to 40 in 10.70), gears 3 to 18 in turn | 20 to 30 | **miss: too quick** |
| The same, Automatic | 16.29 s (gears 5 6 8 10 12 to 18) | (none) | |
| Top speed | 89.15 km/h on the limiter | 90 | pass |
| Hill start 40 %, empty, 8x8, L | 33.8 m in 30 s, no roll-back, no stall, clutch 21.9 °C | climbs | pass |
| Hill start 25 %, laden | 41.4 m, no roll-back, no stall | climbs | pass |
| Spring brakes: empty 25 % up, 18 % down; laden 18 % both | 0.3, 0.2, 1.9, 2.1 mm in 10 s | hold | pass |
| Stop 80 to 0 km/h, empty, ABS | 33.07 m in 2.95 s, 6.7 cm off the line, chambers at 90 % in 0.22 s | ≤ 45 m, ≤ 0.5 m | pass |
| The same without ABS | 38.63 m | (none) | |
| Engine brake, laden 8 %, stage 2, gear 14 | at most 60.11 km/h (ends 49.5) | holds 60 | pass |
| Engine brake, empty 6 %, stage 0 | at most 60.07 km/h (ends 37.9) | holds 60 | pass |
| The same off, laden 8 % | runs away to 188 km/h in 90 s | (none) | |
| Locks on a split slope (10 %, left on ice): positions 0, 1, 2, 3 | −120.3, −47.1, +34.6, +33.1 m | 0 and 1 no, 2 and 3 climb | pass |
| Every lock in a tight circle | steered tyres' side force 8.9 → 23.6 kN, wind-up 183 → 806 N·m | heavier | pass |
| Same drive twice, and resumed from a snapshot | identical to the last bit (both) | last digit | pass |
| Pull at the coupling, 10 kN | 0.568 m/s² | (3.12) | |
| Cost, a body step | 0.051 ms flat (0.86 ms a frame); **0.101 ms on the hill climb (1.69 ms a frame)** | 1.5 ms a frame | **miss on the island** |

**The near-misses, and why.**
- *0 to 60 km/h in 16.5 s, not 20 to 30.* The assist changes the main box in about 0.6 s with the revs matched, a split in 0.2 s;
  phase 0's estimate (20.2 s) assumed a 1.2 s break per main-box shift. The truck's power and gearing are as specified. Not tuned to the
  figure: the choice is the user's (a driver's pause in neutral in the Helped shift would bring it to about 20 s; or the row reads
  "Helped's shifts", 16 to 20 s). *Open.*
- *Cost.* The island's roadside barriers are walls of 200 points; each wall is now cut to the stretch within reach of the truck (below),
  which took the hill climb from 1.37 to 0.10 ms a step with the same results to the last bit. The rest is spread: solid tests 31 %, the
  contact search 16 %, terrain queries 11 %, placing points 13 %. 1.69 ms a frame on the climb against 1.5; phones run it in the worker.

**Island drives** (`islandDrives.ts`, the pilot driving through the controls only; empty and 8x4 unless said):

| Drive | Done | s | mean / most km/h | off line | tilt | tyres' walls / corners from the line | wheels off at once |
|---|---|---|---|---|---|---|---|
| Long straight, Automatic | yes | 57 | 62.6 / 89.2 | 0.01 m | 0.6° | 1.23 / 1.29 m (half width 4.0) | 0 |
| Hill climb, Automatic | yes | 117 | 30.8 / 48.5 | 0.31 m | 13.4° | 1.69 / 1.92 | 0 |
| Hill climb laden | yes | 273 | 13.2 / 36.6 | 0.21 m | 14.4° | 1.64 / 1.94 | 0 |
| Rock crawl, easy line (Helped, L, 8x8, locks 2) | yes | 110 | 3.9 / 4.9 | 0.86 m | 15.0° | — | 2 |
| Forest trail mud (s 100 to 1,200, 8x8) | yes | 135 | 29.4 / 32.9 | 0.35 m | 7.5° | 1.62 / 1.80 (half width 2.3) | 4 (puddles) |
| Switchbacks down | yes | 91 | 23.1 / 29.1 | 0.58 m | 8.1° | 2.43 / **3.10** (half width 3.0) | 2 |
| Switchbacks up | yes | 138 | 15.3 / 25.1 | 0.57 m | 8.8° | 2.47 / **3.18** | 1 |
| Slalom | yes | 54 | 22.7 / 27.9 | 0.07 m | 2.0° | 1.43 / 1.60 | 2 |
| Town lap, round the block (8 m arcs, both lanes) | yes | 99 | 17.0 / 21.1 | 0.75 m | 4.2° | 2.84 / **3.59** (half width 3.5) | 4 (speed bumps) |

No stall, rescue, sea return or righting in any. Pictures: `docs/bench/truck-island-1.svg`, `-2.svg` (the climb at its steepest).
**No ford:** the island has none (the trail's mud holes and puddles stand in: `forestMud`).

**Where the truck does not fit** (`docs/bench/truck-misfits.md`; geometry found nothing beyond these):
- The switchbacks: the tyres stay on (2.4 to 2.5 m from the centre against 3.0), but the front bumper swings 0.1 to 0.2 m past the edge
  in the hairpins.
- The town: the block's corners take both lanes, and the bumper's corners pass 0.1 m over the kerb line (3.59 against 3.5).
- Challenges whose rules are the car's: potholes (counts the car's bump-stop hits), rock garden (the drawn line is the car's; the truck
  crosses on phase 6's easy line in about 110 s, under the 150 s limit), hill climb (the car's coolant at 105 °C; the truck has no coolant
  model), ridge descent (the car's discs at 150 °C; the truck has drums), straight (reads the car's gears), forest (the car's 120 s target).
  Each needs a rule of the truck's own (phase 9).

**Fuzz** (`tests/bench/fuzz.ts --km 30 --minutes 8`, 14 workers, seed 1; `docs/fuzz/2026-12-24/`): **31.9 km** (16.6 off the roads) in
8 minutes, 278 episodes (164 land, 67 road, 38 sight, 9 sea), Helped and Automatic, every ballast, random gears, range, splitter,
locks, front drive, stalk, hand valve, steering and braking (about 2,400 chaos events), the driver backing away 598 times.
**fall 0, launch 0, nan 0, rescue 0.** `solid` 4 (below); sea returns 12, rightings 14 (each ends its episode); stuck 167, blocked 78
(the island's trees, rocks and banks, made for a car: the truck often cannot get through, and the episode ends). **Shorter than asked
(2,000 km), at the user's word (2026-12-24: a run under 10 minutes; then "no 2k fuzz": the truck's fuzz runs stay under 10 minutes, `--minutes 8`, for this phase and later ones):** the truck covers about 29 km a CPU hour off the roads (it is
often stuck or slow), so 2,000 km is 5 to 7 hours on 14 workers. Found and fixed on the way: the test pilot changing up at walking pace
(it read the slipping engine's revs) and cancelling its own shift in neutral; the assist leading the revs on a hard launch (the
splitter never went in); starts half on a bank (the truck set down into the ground: the fuzz now starts it by the truck's own
`placeNear`, the sea return's rule); the launch limit taken from the empty mass (now the mass with the ballast).

**Provisional choices** (marked in the code):
- Assists: the exhaust brake in an upshift's rev match (full stalk beyond 250 rpm over, the flap alone beyond 80); the revs led 0.15 s for
  a truck slowing (never for one gaining: on a hard launch that held them 170 rpm over the splitter's and it never went in); a gear
  grinding more than 0.15 s goes back to the match; a split too slow for the idle governor is made with the clutch down; the Automatic
  upshift allows for the speed lost while the drive is cut (0.7 s plus the revs to shed at 1,500 rpm/s).
- truck.ts: setting the truck down (sea return, righting) only where it fits: on dry ground, pitch under 0.25 and roll under 0.2 at the
  four wheel corners, the middle within 0.35 m of that plane, no solid within the body's half diagonal; searched in rings every 2 m to
  40 m. (The fuzz found a truck righted onto a 67° cliff face and thrown off it.)
- watchdog.ts: the car's fall (0.3 m for 50 ms, under the ground); launch 70 kJ in 0.5 s beyond the engine's (the car's "lifted half a
  metre" with the truck's 14.2 t); **solid**, the truck's own: a point more than 0.3 m inside a solid for 50 ms, counted apart
  from falls (it is not what the truck stands on).
- The Automatic selector, on the same lever: forward or back anywhere but the gate's left is drive; left forward is reverse; left back
  is drive held in low range (L); the neutral rail is neutral; + and − on `autoShift`, and + in neutral is D.

**Other decisions.**
- `housingTorque` (each axle housing's torque about its own axis) is **not** added: the chassis puts each tyre's force on the frame at
  the patch, and with the axles held in pitch by the springs' eyes and rods that already carries the drive and brake torque to the frame
  (it differs only by the wheels' own spin-up, a few hundred N·m in a hard shift); adding it would count it twice. Each housing's roll
  about the long axis goes to its axle, and the engine's and gearbox's reactions to the frame. Axle wrap is not modelled (*provisional*:
  the join may give the axles a pitch freedom).
- The chassis's events are cleared at the start of each truck step (the truck reads them after).
- The centre of mass sits 2.4 cm left of the middle (phase 6's mass model), so with the wheel held straight the truck drifts slowly
  left; the pilot corrects it, as a driver would.
- The laden hill climb takes its steepest 200 m in gear 2 (L hi): the assist's choice, cautious; kept.
- Anti-stall (3.10) is not built: no bench stalled (*open*, for phase 9).
- The fuzz drives Helped and Automatic, not Real (Real is the driver's own pedals: nothing for the truck to check that the benches do not).
- The chassis never raises its 'solid' event (declared, never used): the fuzz judges "blocked" by place (a solid within 5 m, stopped 3 s).

**Changes to lane B's files (phase 6's), minimal, the results unchanged to the last bit** (the hill climb's state hash after 120 s is the
same before and after, and phase 6's 19 tests pass):
- `chassis.ts` `solidsBy`/`findContacts`: a wall near the truck is handed to `solidPush` as the stretch of its segments within reach
  (5.2 m + its thickness + 1.5 m of the truck's centre), with that stretch's box; the way-keeping key is unchanged. Cost only.
- `chassis.ts`: `deepestGround` and `deepestSolid` beside `deepest` (the watchdog's fall is the ground's, as the car's).

**For the next phases.**
- Phase 6 / looks: the solid contact (1.2 MN/m a point, the car's) lets an axle sink about 0.3 m into a block when the 8x8 pushes on it in
  reverse with every lock in (the fuzz's `solid` events): stiffer solid contact for the truck, or more points on the axles' faces.
- Phase 9: the challenges' rules above; the town's corners; anti-stall if the test drive needs it.
- Phase 5 (the join): the copies are `watchdog.ts` and `tests/bench/fuzz.ts`; the worker comes with task 10's phase 6.

### Phase 8 notes (2026-12-24)

**What there is.** `models/vehicles/titan/blender/build.py` draws the plain truck from `blender/spec.json` (written from `spec.ts` by
`blender/exportSpec.ts`) in 14 pieces: frame, axles, wheels, springs, bogie, engine, gearbox, transfer, propshafts, cab, steering, tanks,
lamps, ballast. Live: `import build; build.piece("cab")`, or `build.build_all()`, then `build.check()` and `build.export()` (model.glb,
outline.json, previews). Headless: `blender --background --factory-startup --python models/vehicles/titan/blender/build.py -- --export`. It
exits 1 if the clearance, outline or budget check fails. `blender/exportData.ts` writes `data.json` (87 parts, the spec's masses and figures,
all "illustrative") from the spec. `tests/model.test.ts` holds spec.json and data.json to their generators and checks that every data.json part
is in the model, every rig is present with the spec's limits, the eight wheels share their meshes, and the outline and budget are in bounds.
`blender/truck.blend` is the live file and stays out of git (`.gitignore`, *provisional*, as the car keeps none): the build makes it. The
pack is still not a ModelPack (phase 9).

**Rigs** (glTF extras on the named nodes, for phases 9 and 11). Axes are in the node's own frame and the truck's frame is X left, Y up, Z forward:
- `Axle_N`: `axle`, with `heave` [rebound, bump] m and `rollLimitDeg` about its own Z.
- `Knuckle_NL/R`: `steer` about local Y, `limitsDeg`; positive turns the wheel's front to the left.
- `Wheel_NL/R`: `spin` about local X, `rollForward` ±1 (the right wheels are turned round).
- `Spring_*`, `BeamSpring_*`: `leaf`, shape keys `Bump` and `Rebound` (morph targets).
- `Beam_L/R`: `beam` about local X, ±9.8°.
- `Prop_N`: `prop`, two halves aimed at each other between its `ends` nodes.
- Links (`DragLink_*`, `TieRod_*`, `RelayLink`, `DamperBody/Rod_*`, `ReactionRod_*`, `RollLink_*`): `link`, `ends`.
- Collars: `slide` along local Z with `stations`. (Task 13 drew the insides again: three main collars, twin countershafts, a V6 with its valve
  gear, differentials and brakes. Turning parts name their shafts in `by` and `turns`; `src/scene/trains.ts` explains them.)
- Pedals, doors and the hand valve: `hinge`.
- `GearLever`: `lever` with its gate.
- `Needle_*`: `needle`.
- `PitmanArm`, `RelayLever`: `crank`.
- `Ballast`: `ballast`, `heights`, hidden for none.

`build.pose(steer, front, rear)` is the reference for how they move together: Ackermann about the bogie's middle, the steering wheel at the
ratio, springs bent to the seats, axle 3 and 4 placed from the beam ends, links and props re-aimed.

**Drawing choices** (all *provisional*):
- Kingpins at x ±1.0 m and the rails' flanges 80 mm wide. At full lock with the axle fully twisted, the solid axle leans the high wheel's top
  inward, so a tyre's shoulder lugs may graze a rail's lower edge by up to 10 mm (`GRAZE`). Rubber lugs are 22 mm.
- The countershaft runs beside the mainshaft, not under it, so axle 2's housing clears the gearbox at full bump.
- Wheel arches in the cab floor over axle 1, and axle 2's mudguards on the frame at 1.56 m.
- The bogie's mudguards ride on their axles, 5 cm over the tyre.
- The small air tanks sit outside the right rail and the fuel tank is shortened, both clear of axle 3.
- The spare wheel is behind the cab, raised.
- The drawn tanks, batteries, exhaust and spare differ in place from `PARTS`' mass boxes. PARTS is unchanged, so the axle loads stand.
  Phase 6 may move the boxes to the drawing.

**Spec change** (the only one): `SUSPENSION.rearEndStop` 0.2 m. With the full beam twist and trunnion bump, an axle end rose 0.275 m against
0.21 m of room under the rails. Bump stops are drawn there and the check stops the articulation at them (reported as stops, not clashes).
Phase 6 makes them a stop in the sim.

**The ballast** (open question in section 9). The block is 2.3 m wide, so it overhangs the bogie's tyres. Those reach 1.59 m at full articulation
(one beam end on its stop, the other side in rebound, rolls the axle, and the wheel sits well outboard of the seat) and swing in over the rails.
On the frame, as `massProps.ts` has it (bottom 1.25 m), the tyres would go 34 cm into it. The drawing puts it on a bed 0.46 m above the rails,
on posts only where no wheel passes, with its bottom at 1.71 m. The sim still has it on the frame: phase 6 should raise it (the laden CG rises
about 0.46 m) or narrow the block to fit between the tyres (1.6 m wide, so taller).

**The check:** `build.check()` tests every mesh each axle carries against every sprung part, at steer −1, 0 and +1 with each front axle's seats
at bump, static and rebound, and at every bogie corner. It also checks the outline and the budget. It takes about 7 s live.

**For the next phases:**
- Phase 6: the bump stops, the ballast's height, the outline (`outline.json`: 'body' points on the frame, 'axle_N' and 'beam_L/R' points on
  those bodies, at rest).
- Phase 9: make the pack a ModelPack and drive the nodes from the sim each frame; the gauges' needles and the lever's gate are rigged.
- Phase 11: the cut-open gearbox (the case is its own node, `GearboxCase`), the collars' stations, and data.json's views (none yet).

### Phase 9 notes (2026-12-25)

**What there is.** The pack is now a `ModelPack` (`index.ts`): the explorer lists it (`apps/explorer/src/models.ts`, MODELS = Aster A1,
Titan) and `?model=titan` opens it. It has one working view, **Test drive** (`src/views.ts`): full screen, on the car's island, with its
own rig, store, cameras, replay, settings, dashboard, readouts and controls. The car's test drive files are untouched.

**The seam** (section 0, "The one seam"). `aster-a1/src/scene/World.tsx` takes one optional input, `follow`, with three fields:
- `place`: build axes and a compass heading, read each frame;
- `lamps()`: the headlamps' output;
- `setWorld`: where the island's loading is told.

Left out, it is the car's test drive, as before. The change is 20 lines in, 7 out. The "ready" word to the store now comes in the same
frame, just after `warmStep` returns instead of inside it, because warmStep cannot see the follower's `setWorld`. The truck's side is
`src/scene/TruckWorld.tsx`. **The shell for any vehicle is made at the join** (phase 5): until then the truck keeps copies, listed below.

The car is unchanged:
- **Tests:** they all pass.
- **Pictures:** `aster-a1/docs/revamp/capture.mjs --still` on car, town, rocks, forest, beach, straight, yard and climb, with the seam and
  with World.tsx from the base commit (put back afterwards). Car, town, rocks, forest and beach are identical to the pixel; car took two
  repeat runs after one cold-server outlier (6 levels on 300 pixels). Straight, yard and climb vary from run to run by the same amount with
  or without the seam (base against base: up to 3, 3 and 23 levels; seam against base: 1, 4 and 42 on the same strip of distant tiles).

*(Since 2026-12-26 there is no picker: the site opens on the car, and an arrow at the edge slides to the Titan, `apps/explorer/src/ModelSlider.tsx`.)*

**Explorer, the car's old addresses.** With two models the explorer opens on its picker, so the car's `?testdrive=…` addresses (its scripts
and pictures use them) no longer opened the car. `apps/explorer/src/main.tsx`: without `?model=`, a `?testdrive=` address opens the car
(*provisional*).

**Copies** (each marked "shared at the join (TRUCK.md phase 5)"; the truck's own versions of the car's test drive pattern, not of its code):
- `src/sim/driveStore.ts`: the store, places, ticking, messages and settings kept in the browser (`openteardown-titan-drive`).
- `src/sim/driveRecord.ts`: the replay, last 30 s, a snapshot a second.
- `src/sim/padBindings.ts`: pad bindings (`openteardown-titan-pad`).
- `src/ui/driveActions.ts`: the key actions, through core's `useKeys` and `KeysPanel`.
- `src/scene/TruckRig.tsx` and `src/scene/driveCameras.ts`: the rig and the cameras.
- `docs/drive/chrome.mjs`: a copy of the car's `docs/revamp/chrome.mjs`, waiting on the truck's store.

New and the truck's own: `src/sim/driveHand.ts` (hands and feet), `src/scene/truckPose.ts` (the model driven from the sim each frame),
`src/scene/truckLamps.ts`, `src/scene/driveRole.ts`, `src/ui/*` (Hud, HGate, Switches, TouchDrive, DriveMenu, DriveControls,
DriveReadouts), `styles.css`, `docs/drive/drive.mjs` (drives it in a headless Chrome), `tests/drive.test.ts`.

**Default keys** (*provisional*, rebindable in Menu, Keys):

| Action | Keys |
|---|---|
| Accelerator / brake | W, ↑ / S, ↓ |
| Clutch | Shift (left or right) |
| Steer left / right | A, ← / D, → |
| Gear up / down (+ / −; not at Ultra real) | E, = / Q, − |
| Lever to slot 1/5, 2/6, 3/7, 4/8 | 1, 2, 3, 4 |
| Lever to L / R | 5 / R |
| Lever to neutral | N, 0 |
| Range switch / splitter button | Z / X |
| Engine brake stalk: a stage more / less | B / G |
| Spring brake valve | Space |
| Lock switch up / down | L / K |
| Front drive switch | F |
| Hand throttle up / down | ] / [ |
| Horn | H |
| Lamps (off, dipped, main) | J |
| Indicators left / right | `,` / `.` |
| Hazards / beacon | `/` / U |
| Key (hold to start, tap to stop) | I |
| Automatic hold | O |
| Camera next / previous | C / V |
| Slow motion, pause, replay | T, P, M |
| Reset where it is / back to the yard | Backspace / Home |

**Default pad bindings** (*provisional*, standard mapping, rebindable in Menu, Pad):

| Action | Pad |
|---|---|
| Accelerator / brake / clutch | RT / LT / LB |
| Steering | left stick X |
| Lever across / along the gate | right stick X / Y (the lever follows it, `src/sim/stickLever.ts`; either stick can be chosen) |
| Gear up / down | d-pad up / down |
| Neutral / range / splitter | X / Y / RB |
| Engine brake stalk (a stage more, round) | B |
| Spring brake valve | A |
| Lock switch up / down | d-pad right / left |
| Front drive / horn | L3 / R3 |
| Camera / pause | View / Menu |
| Lever's stick to the camera (hold, or click on and off) | not bound |
| Stalk back, hand throttle, lamps, key, replay, reset | not bound |

**Touch** (the two thumbs). Left thumb: the steering bar (slide; let go and it centres), with the clutch bar beside it at Real (slide
down; it stays where left; its top and bottom tenth count as fully up and down). Right thumb: the H gate, with the range switch (LOW/HIGH) and
the splitter button (L/H) above it. A press on them that moves more than 8 px becomes a drag of the lever. Beside the gate: + and −
(not at Ultra Realistic), brake and accelerator (higher on the pad is harder). Everything else (spring brakes, stalk, locks, front drive, hand
throttle, lamps, horn, key) is behind one **Switches** button; on a phone held sideways that panel is in two columns. With a mouse: the gate
and + / − bottom right, Switches and Mouse pedals bottom left.

**Dashboard and HUD.** Rev counter (0 to 2,500, green band 1,000 to 1,500, red from the governor), speed, gear (1 to 18, R1 to R4, N),
the lever's slot, range and split with a preselected one shown apart from the engaged one, both air circuits, boost, and lamps for:
- the centre lock, 12 and 34 lengthways, cross-axle locks 1 to 4 (blinking while going in), 8x8;
- the engine brake stage, spring brakes (P), low air (and a buzzer), ABS, hand throttle, Automatic hold.

The match strip shows only while the lever heads for a gear not engaged.

**Readouts** (the drawer):
- the match meter: speed across the teeth, its clean window (40 rpm) and grinding band (150 rpm);
- torque through each shaft and lock as a diagram: axles, transfer case, locks lit, kN·m;
- the eight wheel loads, drum temperatures, the four air tanks and eight brake chambers;
- wind-up: each propshaft's twist and torque.

**Cameras:**
- chase: further and higher than the car's, lagging round corners;
- cab: from the driver's seat, drag to look round;
- orbit;
- each axle from the side;
- under: in the gap at the transfer case, the driveline turning, locked axles lit amber;
- gearbox: cut open, the case and frame ghosted, the gears turning at their speeds, collars sliding;
- engine, steering, brakes.

Drag looks round and the wheel zooms. Chosen in Menu, Camera, or with C and V.

**The cab on its mounts** (drawn only, *provisional*): a damped spring at 1.6 Hz, damping 0.35, 0.22° per m/s², at most 2°, on the cab
node. Nothing in the sim feels it.

**Drives** (headless Chrome through `docs/drive/drive.mjs`; pictures looked at full size):
- **Laptop 1280 × 720, keyboard, Helped:** Space, E (start gear 5), W: up to the governor, E through 6, 7 and 8 with the lever crossing
  the gate, A steers, S stops it, the clutch goes down at a standstill.
- **Laptop, Real:** Shift, 1, W, Shift up: away in gear 3 to 9.4 km/h. A change up floated (accelerator off, N, then 2) went into 2/6 in
  0.5 s as the revs fell into the window. With the clutch held down instead, the input shaft only coasts, the revs never meet the gear,
  and after 4 s the hand lets go and says why. That is how a dog box is (the help says double clutch or float).
- **Laptop, Automatic:** 1 for drive, W: 0 to 67.8 km/h up through gear 17, S stops it, R reverses at 6.2 km/h.
- **Phone 844 × 390, touch:**
  - Helped: Switches, Parked → released, +, then two thumbs (accelerator and steering bar) at once: 12.4 km/h, steering 0.55.
  - Automatic: knob dragged to D, then away and up the gears to 32 km/h.
  - Real: clutch bar down, knob into 1/5, clutch up with a little accelerator: 9 km/h.
- **Phone 390 × 844, touch:** Real as above. Dashboard, readouts and menu pictured.
- **Pad:** a stand-in `navigator.getGamepads` moved by the script (no real pad here): A released the spring brakes, d-pad up gave a gear,
  RT and the left stick drove and steered, LT stopped it, d-pad right put the locks in, View changed the camera.
- **Locks and front drive** put in standing still: all lamps lit, axle housings glow on the under and steering cameras.

**Found and fixed by driving:**
- the truck faced east at the yard (placeNear's heading never set);
- gear meshes flew off: mesh origins sit at the model origin, so pivots are now each mesh's own centre, and the parent's origin for needles;
- the frame rail, silencer and exhaust blocked the gearbox camera (now ghosted with the casings);
- the poser could be built twice under StrictMode (now in an effect);
- the match strip showed while in gear;
- the welcome message went before the island loaded: it now waits for it, and goes when the spring brakes are off;
- the lamp grid overflowed the dashboard on phones; upright, it wraps to its own row;
- the Switches panel hid its Done button on a sideways phone;
- the knob's buttons stopped a drag starting on them;
- a 95 % clutch bar did not count as down;
- the replay's title said 12 s.

**Figures.** 552 tests pass (540 + 12 new in `tests/drive.test.ts`):
- the keys' rates;
- touch and pad over keys;
- + and − at each assist;
- the Automatic selector;
- the switches;
- a Helped pull-away;
- **the replay seeks to the bit and plays on to the live state to the bit**;
- the pad's defaults, dead zone, rebinding and reset;
- every node the poser and cameras name is in model.glb;
- src/sim has no three.js or React.

Typecheck and build pass; the explorer's main chunk is 734 kB (the truck's views load their rig statically, as the car's do).

**Open, for the user:**
- 0 to 60 km/h is still 16.5 s at Helped (phase 7).
- The anti-stall setting is shown as "not built yet".
- The assist does not switch to Real by itself when a clutch pedal is bound (section 9; you choose it in the menu).
- Core's "Loading model… %" line shows behind the readouts drawer while the island streams tiles. It is core's, and core is not ours to
  change before the join.
- Not checked on a real phone or with a real pad: only emulated touch and a stand-in pad.
- The frame cost in the browser was not measured this phase.

### Phase 10 notes (2026-12-25)

**Where:** `mod 2/OpenTeardown-truck`, branch `feature/truck-sound` from `feature/truck-drive` (e0ae120). Not committed (the user's word
waits). *Provisional:* the session prompt says `truck-core` from `origin/truck`, but `truck-core` holds the uncommitted looks pass, and sound
needs phase 9's store and replay, which were not on `truck` until PR #46 was merged. PR #46 is merged now and the branch is fast-forwarded to `origin/truck` d2b1873 (the
work in the tree kept as it was).

**New files** (all in the truck's pack):
- `src/sim/truckSound.ts`: no audio API, tested in Node. The truck's figures for the car's voice (`TITAN_ACOUSTICS`: six cylinders, firing
  order 1-5-3-6-2-4, runners, turbine, downpipe, the exhaust brake's flap, pipe, silencer and aftertreatment, tailpipe; the intake through the
  intercooler and compressor; a heavier block). `truckMix()` turns the truck into the sound's targets once a frame. `SoundEvents` gathers the
  parts' events after each body step (live and in replay). `truckListener()` places the ear.
- `src/scene/truckWorklet.ts`: the audio thread's processor, `new EngineVoice(sampleRate, TITAN_ACOUSTICS)`. A copy of the car's worklet
  pattern, marked `shared at the join (TRUCK.md phase 5)`.
- `src/scene/truckSound.ts`: the Web Audio graph and the one-shots. The car's `carSound.ts` pattern (one context, limiter, the `glide` rule,
  started by the first key, touch or click, slow motion pitch 0.55 + 0.45 × speed, silent when muted, paused, in the menu or hidden), copied
  and marked `shared at the join (TRUCK.md phase 5)`.
- `tests/sound.test.ts`: 10 tests.

**Copied from the car** (marked, to share at the join): the worklet and sound-graph pattern above; the ground sound tables (`HARD_SURFACES`,
`CRUNCH_HZ`, `RATTLE`, `CRUNCH_LEVEL`) in `src/sim/truckSound.ts`. The voice itself is imported, not copied.

**Changed:**
- `src/sim/truck.ts`: one readout, `gearEvents`, a bit for each gearbox event in the body step's four driveline sub-steps. The gearbox
  clears its event every sub-step, so a reader once a body step missed most collars, range and splitter shifts. `s[EVENT]` and every
  physics path are unchanged (the shifter and assists still read the gearbox's own event); all the truck's tests pass unchanged.
- `src/sim/driveStore.ts`: the events are gathered after each live step and each replayed step; reset after every seek and when the replay
  stops. New settings `sound` (on) and `volume` (0.7), kept in the browser.
- `src/sim/driveRecord.ts`: `play()` takes an optional callback after each step (the replay's sound).
- `src/scene/TruckRig.tsx`: makes the sound when the drive opens, places the ear (the engine to the camera, which side, in the cab or not),
  updates it each frame. On the dev server only it is reachable as `__truckSound` for scripts.
- `src/ui/DriveMenu.tsx`, `styles.css`: Sound and Volume in the menu's Drive tab.
- `src/ui/Hud.tsx`: its low air buzzer moved into the sound (it is a sound now, not the HUD's).

**What makes each sound:**

| Sound | From |
|---|---|
| Engine | the voice: rpm, load (throttle and combustion torque), firing; cranking turns it over unfired, and it fires once the engine runs |
| Engine brake bark | stages 2 and 3: firing on with load 0.55 and 0.85 (the compression release) while the engine brakes |
| Exhaust brake | stage 1 and up: the flap muffles the pipe and hisses with rpm |
| Turbo | whine 1,900 to 4,600 Hz with boost; a whoosh when the accelerator lifts with boost over 0.6 bar |
| Gear grind | the collar's knocks; harder with a bigger speed difference |
| Collars | a clunk going in, a tick coming out |
| Range, splitter | short air hisses (range lower and longer) |
| Dryer purge | the compressor cutting out at 8.5 bar |
| Brake chambers | a hiss as the eight chambers let go, louder for a bigger release |
| Spring brakes | on: a long hiss and a clunk; off: a hiss |
| Low air buzzer | below 5.0 bar with the key on |
| Reversing beeper | in reverse with the key on |
| Locks, front drive | a hiss and a clunk going in, a clunk coming out |
| Clutch brake | a squeal when it grips |
| ABS | a 9 Hz chatter while it works |
| Tyres | squeal from slip; crunch, rattle and rumble by surface (the car's tables), louder with each wheel's load |
| Wind | with speed |

**Checks:** the firing order and period (the six beat at rpm / 20 Hz, louder with load); the voice's cost; the events from a stand-in truck
and from drives at Helped and Real; a replay gathers exactly the drive's events; the mix (bark, flap, whine, beeper, buzzer); the listener.
In headless Chrome: the worklet loads, the context starts on the first key, muting takes the master to 0, leaving the drive closes the
context, and a replay (also at quarter speed) plays the same one-shots as the drive. Headless Chrome cannot be heard, so **nobody has
listened to it yet**.

**What to listen for:**
- Idle: a slow, even six-cylinder beat (about 30 Hz at 600 rpm), not the car's buzz. Revving: deeper and rounder, the turbo's whine rising
  as boost builds a second or so after the revs.
- Lift off at high revs: the turbo's whoosh.
- Engine brake stalk: stage 1 muffles the exhaust with a hiss (the flap); stages 2 and 3 bark, louder at higher revs.
- Gears at Real: a grind when the revs are off, a clunk as the collar goes in, a tick coming out; the splitter and range hiss.
- Parked: the spring brakes' hiss when you release them, the dryer's purge when the compressor cuts out, the chambers' hiss as you let the
  brake pedal go.
- Start cold: the low air buzzer until the air is up.
- Reverse: the beeper. Diff locks and front drive: a hiss and a clunk.
- Off road: crunch and rattle grow with load (try Full ballast). Hard cornering on tarmac: tyre squeal.
- In the cab camera: more block, less pipe, and duller. Far away: quieter and duller.
- Replay and slow motion: the same sounds, lower and slower.

**Open:**
- Not heard by anyone (headless only). Levels and pitches are first guesses (*provisional*); tell me what is wrong and by how much.
- The car's terrain timing test fails when the whole suite runs while task 10's fuzz runs; it passes alone.
- Main chunk 748 kB (the car's sound files are not shared yet).

### Phase 11 notes (2026-12-25)

**Where:** `mod 2/OpenTeardown-truck-chassis`, branch `feature/truck-views` from `origin/truck` d2b1873 (PR #46 merged). Not committed
(the user's word waits). *Provisional:* session 12 says `mod 2/OpenTeardown-truck`, but that worktree holds phase 10's uncommitted sound
(on `feature/truck-sound`). The chassis worktree was clean on the merged `feature/truck-chassis`, so phase 11 runs there. Phase 10 and
phase 11 change no file in common, so either can merge first.

**What it is:** four working views in the explorer's Titan pack, on core's `WorkingView` and the slim `ViewBar` that the car's views use.
Each view runs a whole truck from the test drive's modules (`Truck`, `Driver`, the assists, `readout()`), on its own bench ground, through
the same fixed step. Nothing in `src/sim/` was changed apart from new files. The bench truck matches the drive truck to the bit for the
same inputs (tested).

| View | What you work | What you watch |
|---|---|---|
| **Gearbox** | clutch pedal (Shift), H gate with range and splitter on the knob (1–5, R, N, E/Q, Z, X), accelerator and brake (W/S), the key and the park brake; help Real or Helped | the gearbox in the truck with the rest faded and the case see-through; shafts and collars turning; the match meter (big in the readouts, a small one by the gate); gear, rpm, shaft speeds, the last message |
| **Driveline** | gear −/+, accelerator, the lock switch (0–3, by the test drive's names), front drive 8x4/8x8, load, a grip slider per wheel on a plan of the eight wheels ("All dry", "Two on ice") | the truck on eight rollers that turn at the road's speed and are coloured by grip (grey dry, pale blue ice); the torque split and wheel speeds from the test drive's readouts; lock lamps |
| **Air and brakes** | brake pedal, park (spring brakes), the key, "start cold" | the four circuits, the tanks lit blue by pressure, each drum glowing amber with its chamber's pressure, LOW AIR, the compressor (pumping, idling, stopped), spring brakes on or off, ABS |
| **Suspension** | course (ramp or twist ramp), load, Crawl (3 km/h on its own), slow motion | the truck crawling over the course: axles, beams, trunnions, springs, dampers, rods, rails and ballast, the casings faded; tilt, roll, each wheel's load and travel |

Every view has: the test drive's keys, slow motion (1, ¼, 1/10, 1/50; slows the physics, not just the picture), pause (P), see-through,
"Start again" (Backspace), and notes from the parts' own events (a grind, a refused shift, low air, a lock going in).

**New files** (all in the truck's pack, `models/vehicles/titan/`):
- `src/sim/bench.ts`: the course (a ramp 0.4 m high and a twist ramp of 0.3 m waves, repeating every 40 m), `BenchGround` (a grip per
  wheel, found from the contact point), `Bench` (a truck and driver, started from a setup, stepped with the drive's fixed step, its events
  gathered; `crawl()` drives at a set speed and holds the line).
- `src/sim/benchStore.ts`: a view's store (look, see-through, slow motion, pause, options, the readout 10 times a second, the notes).
- `src/sim/viewStores.ts`: the four views' stores and setups. On the dev server only they are reachable as `__truckViews` for scripts.
- `src/scene/benchRoles.ts`: which nodes are parts, casings or hidden in each view, and each view's looks.
- `src/scene/BenchRig.tsx`: makes the bench when the view opens and drops it when it closes; poses the model from the bench truck every
  frame (`TruckPoser`, as the test drive); the rollers, the course, the glowing drums and tanks. On the dev server only `__truckScene`.
- `src/ui/BenchControls.tsx`, `src/ui/BenchReadouts.tsx`, `src/views.css`: the bars, pedals, gate, plan of grips, and the readouts.
- `docs/views/views.mjs`: opens a view in headless Chrome, works it by key or store, takes the pictures at the three sizes.
- `tests/views.test.ts`: 7 tests (bench = drive; double clutch and careless shift; ice and locks; air pumped down and a cold start;
  course heights, tilt, twist and line; roles; the stores).

**Changed:**
- `src/views.ts`: the four views added beside the Test drive.
- `src/ui/HGate.tsx`: `HGate` and `PlusMinus` take an optional source (truck, driver, assist), the drive's by default, so the views use the
  test drive's own gate. The test drive is unchanged.
- `src/ui/DriveReadouts.tsx`: `MatchMeter`, `Driveline` and `Wheels` exported for the views' readouts.

**Choices** (all *provisional*):
- The Gearbox shows the box in place in the truck, with everything else faded and the truck on flat bench ground. It is not a separate
  stand, so the box is driven by the real engine and clutch and loaded by the real truck. Gearbox opens at Real (the double clutch is the
  point), with Helped one click away.
- Driveline rollers are drawn, not simulated: the "road" under each wheel is the bench ground with that wheel's grip. They turn at the
  truck's speed, so a spinning wheel is plain to see.
- Suspension is a treadmill: the course repeats every 40 m and the drawn course moves under the truck. Crawl is 3 km/h at Helped in first,
  steering to hold the line (100 m: within 0.10 m and 1.5°).
- Slow motion slows the physics (the readouts are in sim time), as the test drive's replay does.
- Mudguards are hidden in Suspension. Air glows the drums (the model has no brake chambers to light).

**Checks:**
- Gearbox: a double clutch in the browser (1/5 in from rest after the clutch brake stops the shaft, then 2/6 once the revs fell). A careless
  3/7 was refused with the match needle red. The slow "main" look shows the collars moving.
- Driveline: an ice wheel spins at 247 rpm against 27 with the locks out (6 km/h); all wheels at 61 rpm with lock 1 (13 km/h). The rollers
  were measured under the tyres.
- Air: 4.84 bar after 10 pumps with the engine off and LOW AIR; the drums glow; a cold start fills and the springs hold.
- Suspension: ramp tilt 14.2°, twist rear roll 6.4°; the tyres sit 2 cm into the ground (their deflection).
- Pictures at 1280 x 720, 844 x 390 and 390 x 844 of each view, looked at full size. They are in the scratchpad and were not kept.
- Cost: 60 frames a second in each view; the bench costs 1.6 to 2.3 ms a frame (the Suspension's crawl is the most).
- npm test 559 (552 + 7 new), typecheck and build pass; main chunk 765 kB (734 on `truck`).

**Open:**
- On the tall phone (390 x 844) the "Everything" look of Driveline and Suspension cuts the truck's ends: core's orbit stops at 14 m. The
  closer looks fit. Fixing it means a change in `packages/core`, which waits for task 10.
- From rest in first at Real you hold the clutch about 1.5 s first (the clutch brake stops the shaft). That is what the truck does and was
  left as it is. A careless shift's message comes after 4 s (the test drive's patience).
- A keyboard clutch is all or nothing, so on the move it floors and the clutch brake stops the input shaft. Use the clutch pedal on screen
  or a pad to float it for a double clutch.
- Not tried on a real phone or pad.
- Main chunk 765 kB: the views are not split into their own chunk.

### Phase 12 notes (2026-12-25)

**Where:** `mod 2/OpenTeardown-truck`, branch `feature/truck-proof` from `origin/truck` d2b1873, with `feature/truck-sound` (PR #48)
and `feature/truck-views` (PR #49) merged in (a4dc617, *provisional*: the proof is of the whole truck, so it needs both). **Committed
8dfa0f5, `origin/truck` merged in (545b104), pushed, PR #50 into `truck`** at the user's word. Before it, the same session committed and pushed phases 10 and 11 at the user's word: PRs #48 and #49 into `truck`.

**Fuzz** (`tests/bench/fuzz.ts --km 10000 --minutes 8`, 14 workers, under `perf.lock`; 10,000 km would take days, so 8 minutes at the user's
standing word):
- First run (seed 2, before the Automatic fix): 38.4 km (22.0 off road), 467 episodes: fall 0, NaN 0, rescue 0, **launch 1**, solid 7.
  The launch: seed 200206021, laden, Automatic, off road at (−371, 77). The truck slid down a steep bank and rolled; the watchdog's
  energy check counted the righting. Replayed alone (`--only`) it does not happen again, and the energy trace falls the whole way
  (13.7 → 12.3 → 11.7 MJ). Most likely a false alarm tied to trucks being reused between episodes. *Found in task 13 phase 12:* the chassis made energy in crashes and tumbles; put right there.
- Final run (seed 3, the final code): **41.1 km (22.5 off road), 437 episodes: fall 0, launch 0, NaN 0, rescue 0**; solid 6, sea resets 15,
  righted 13. `docs/fuzz/2026-12-25-final/`; the first run in `docs/fuzz/2026-12-25/`.

**Section 4 again** (bench `run.ts truck` under `perf.lock`, 241 s): every row as phase 7, all within target, except the cost on the hill
climb. Crawl 1.591 km/h; Helped 0 to 60 km/h 16.54 s; Automatic **14.58 s** (16.29 before its fix: it now takes quick splits); top
89.15 km/h; hill starts 40 % empty (33.8 m) and 25 % laden (41.4 m), no roll-back; spring brakes creep at most 2.1 mm; stop from 80 km/h
33.07 m, 6.7 cm off the line, chambers 0.222 s (38.63 m without ABS); engine brake holds 60.11 km/h laden, 60.07 empty; split slope
−120.3 / −47.1 / +34.6 / +33.1 m; lock circle side force 8,879 → 23,569 N, wind-up 183 → 806; same drive twice and resumed: identical;
coupling pull 0.5679 m/s². **Cost 0.79 ms a frame flat, 1.67 on the hill climb (budget 1.5: still a miss).** SPEC.md section 7 has the
whole table against section 4.

**0 to 60 km/h (decided, *provisional*):** the target is met at **Real** with a good driver's double clutch: **21.3 s** from gear 5,
23.0 s from gear 3, no knock, refusal or stall (`tests/proof.test.ts`). Helped (16.5 s) and Automatic (14.6 s) shift in 0.3 to 0.6 s, as
an automated manual does, so they are quicker; the assists were not slowed to match. Section 4 is read as Real; SPEC.md says so.

**Anti-stall (built):** at Real, off by default (menu, Drive). The clutch the parts feel never comes up further below 540 rpm, is
pressed back below 470 (faster nearer the stall at 300), and is pressed when stopping in gear (brake on, accelerator off) below 590 rpm
or at a standstill. `assists.ts` (`ANTI_STALL`, slot `ANTI`). Tested: a clutch dump in gear 9 from rest stalls with it off and moves off
with it on; a stop in gear stalls off and stays running on; the idle crawl in gear 1 is untouched.

**The drives** (`tests/bench/proofDrives.ts`, every road end to end, the switchbacks both ways, the hill climb laden, the forest trail's
mud in 8x8 for the ford the island lacks, the rock crawl's easy line; at Real with a good driver's hands, `tests/bench/lib/realHand.ts`).
At all three levels every road the truck fits is done with **no stall, rescue, sea or righting**; at Real **no knock**. The rock garden
(the car's line) stops at 57 of 119 m, as phase 7 found. Table: `docs/proof/drives.md`. Pictures every 150 m: each saved state put back
in the test drive (`docs/proof/pictures.mjs`), 58 pictures for Automatic, looked at full size.

**What looked wrong, and what was done:**
- **Fixed: Automatic coasted down the switchbacks in neutral** (the pictures showed N at 20 km/h at 150, 300 and 450 m). Down the hill with
  the accelerator down, a split waited while the truck ran on; gear 6's revs passed the governor and the shift matched for ever. Automatic
  now gives up a target it cannot reach for the gear for this speed (`REACH_RPM`, `SPLIT_WAIT`). Down the switchbacks it now holds gear 12.
- **Fixed: Automatic up the switchbacks** held gear 3 or 4 at the governor, then shifted 4 to 5 on a 10 % climb and stopped in neutral.
  Its upshift guess now knows a split is short (`SPLIT_TIME` 0.35 s), takes at least the slope's drag, refuses a whole shift whose revs
  fall faster than the engine's on friction (450 rpm/s), and on the governor lands as low as 1,100 rpm. Up in 125 s (136 before), no stop.
  The empty hill climb is slower (129 s, was 110); laden the same (131 s). *Provisional* figures (SPEC.md, "Added by phase 12").
- **Fixed: the doubled clutch's rev rate** in the bench driver (`tests/bench/drivers.ts`) divided by a fixed step, wrong when called at
  another rate; now by the real time between calls.
- **Bench driver's limits, not the truck's:** at Real the line driver comes down the ridge in gear 3 at about 10 km/h, climbs slowly with
  refusals on the steepest climbs (hill climb 7, switchbacks back 14), and was stuck once in the pothole lane. At Helped it holds a low gear
  up the hill climb laden (372 s). A person drives these better.
- Picture artefacts only: the parked hint on the first drive's pictures, "Loading model" once, and the menu reading Helped over saved
  Automatic states (the page's own level).

**Phones.**
- **Emulated** (390 × 844 at 3x, processor 4x slower, Light): the truck's phone lap (Menu, Drive, Phone report, Run the lap) on the dev server:
  7,705 frames in 238 s, mean 28.8 ms, 99 % within 50, worst 483 (four hitches of 420 to 480 ms, each where the lap jumps to new
  ground). On a build (`vite preview`), the same: 7,381 frames, mean 30.0 ms, 99 % within 67, worst 433. With the physics paused for the lap the main thread is still busy about 23 ms a frame; driving adds about 10 ms of physics. Task 10's emulated target (mean ≤ 11, p99 ≤ 20, worst ≤ 50) is for the car on its worker; the truck's physics still
  runs on the main thread (the worker comes with the join, phase 5), and the lap was measured while task 10's phone work ran beside it.
  *Open:* the truck misses task 10's phone target.
- **The phone report:** `src/ui/truckLap.ts` and `TruckPerformance.tsx`, copies of the car's `phoneLap.ts` and `Performance.tsx` (shared at
  the join). The report says `vehicle: 'titan'`; the dev server writes it to the truck's `docs/performance/phone/`, not the car's
  (`apps/explorer/devReports.ts` takes a vehicle map, *provisional*, shared at the join). The readout gained `physicsMs`; the store gained
  `carryTo` and `writePlace` for the lap and the pictures.
- **The user's phones** (Oppo Reno 14 and the lower-end one): not waited for. To send, the laptop runs
  `npm run dev -- --host --port 5397` in `mod 2/OpenTeardown-truck`; on the phone (same Wi-Fi) open `http://<the laptop's address on the network>:5397/?model=titan` (the dev server prints it as "Network"),
  tap Test drive, then the gear button (Menu), Drive tab, Phone report: tick Show performance, tap **Run the lap**, leave the phone about
  4 minutes; the report lands in `models/vehicles/titan/docs/performance/phone/`. The car's report is task 10's as before.

**Car's proof:** every car test passes (above). Still pictures (`aster-a1/docs/revamp/capture.mjs --still`, car, town, rocks, forest, beach, climb) with the seam and with main's World.tsx put back for the run (then restored, byte for byte): beach identical to the pixel; car, climb, forest, rocks and town differ on 3 to 41 pixels by 1 level at most, under phase 9's run-to-run noise.

**Tests:** 587 tests: 586 pass in the full run, and the car's terrain timing test (`height() is fast`), which failed only while task 10's
phone measurement loaded the machine, passes alone twice. Typecheck and build pass; main chunk 790 kB. New: `tests/proof.test.ts`
(5 tests: anti-stall three ways, the slalom at Real, the Real run-up within 20 to 30 s).

**Docs:** `docs/SPEC.md` final (phase 6 and phase 12 tables, section 7 "As built"), `docs/TRUCK_DRIVE.md` (the players' guide: help
levels, air, the gate and gear table, double clutching up and down, float shifting, range and split, the engine brake, locks, controls on
keys, pad and phone, cameras, the phone report, troubleshooting), `docs/proof/drives.md`, this file copied to `docs/TRUCK.md`.

**Open at the end:**
- Cost on the hill climb 1.67 ms a frame (budget 1.5); on phones the truck's physics is on the main thread until the join.
- The first fuzz run's one launch, not reproduced.
- A front wheel on the 0.5 m block lifts its neighbour (phase 6; a model change).
- The rock garden (the car's line) does not fit the truck.
- On the tall phone the Driveline and Suspension views' widest look cuts the truck's ends (core's 14 m orbit, phase 11).
- Not driven on a real phone or pad by anyone yet; sound not heard by a person yet.

**Found after, while checking the looks pass in the browser (fixed in 3a48a74 on PR #50, and on PR #51):** the frame rails, cab
shell, tanks, lamp bar and engine were missing from the test drive (the plain model's proof pictures too). The island's frame pacer
(task 10, `World.tsx`) hands one frame of +4086 s and one of −4086 s as it takes the render loop over. The truck clamped its frame time
from above only, so the step carry went thousands of seconds negative (no physics, the pedals running away, depending on when the frame
came), and the viewer's easing (`packages/core` ModelView) left the parts it places at NaN. Now the truck keeps its frame time between 0
and 0.1 s, puts any such part back home, and its sound skips values that are not numbers yet (it had thrown every frame while loading,
which stopped the island's load at times). *For the join:* the easing in `ModelView.tsx` should clamp its factor to 0 to 1; task 10 may
want to look at the pacer's first frames (the car's parts use the same easing).

**What the looks task should start from:** the looks pass already built (row 8b, PR #51: cab, interior, wheels, engine, champagne paint,
247,188 triangles, clearance checked). Then the flatbed body for picture 1, keeping every moving node's name and rig (`blender/build.py`, `data.json`) so the test drive's poser and the
views keep working; check the phone cost with the lap above, since the looks pass is five times the plain model's triangles.

### After phase 12: the front's articulation, and the looks body on a phone (2026-12-25)

**Where:** `mod 2/OpenTeardown-truck`, branch `feature/truck-front` from `origin/truck` e561347 (PRs #50 and #51 merged at the
user's word); at the user's "continue", while phase 5 still waits for task 10. Built headless (`blender --background ... build.py
-- --export`): the truck's Blender (9877) was not open.

**The front's articulation (section 4, open since phase 6), now passing.** What phase 6's sweep said it needs, with the model
made to allow it (SPEC.md, "Changed for the front's articulation"):
- `CHASSIS.frontRocker.on` 1; `frontBump` 0.15, `frontRebound` 0.20 m; `frontBar` 50 kN·m/rad. Each alone is not enough (swept:
  without the rockers every front block leaves its partner at 0; 0.12 m of bump or 0.14 leaves 0 or 0.23; the 150 kN·m/rad bar 0.19).
- New `SUSPENSION.frontRollStop` 9° (rubber on the bar's drop links, `axle.ts` `rollStop`). With the softer bar and longer travel an
  axle could roll 20°, and the tyres at full lock met the rails (31 mm), the engine (18) and the exhaust (15). The block needs 7.8°.
  build.py's clearance corners and the previews keep to it.
- Clearance: the fan's shroud 0.385 → 0.37 m (axle 1 at full bump, 4 mm), the gearbox case's right side 3 cm shallower (axle 2,
  5 mm; only the mainshaft's gears there), the bogie mudguards' inner stays slanted out (they touched the rails at full
  articulation since phase 6 raised `beamTwist` to 0.4: the looks pass's check had passed before that merge, and failed after).
- The rockers drawn: `Rocker_L`/`_R` (rig `rocker`) on brackets under the rails between axle 1's rear eye and axle 2's front eye, a
  shackle (`RockerShackle_*`, links) from each end to a spring's eye; build.py's `pose()` and `truckPose.ts` turn them the same way.
  *A stand-in:* the real eyes would move by the whole seat difference (0.38 m on the block), which no rocker in the 0.3 m between
  the springs can; it rocks up to `drawnAngle` 20° at the rocker's travel, the springs keep following their own seats.
- Laden, axles 1 and 2 now carry equal loads; the hand calculation (`handCalc.ts` `ballastShare`) models the pair as one spring.

**Checked:** bench `chassis` (blocks 0.36 to 0.64 on every wheel; bogie 2.3 %; tilt 41.2°; turning 21.9 / 22.0 m; drops bounce ≤ 14.0 %,
settled ≤ 1.77 s; the rock crawl done); bench `truck` (section 4 within a few hundredths of phase 12; the front axles roll a little
more on the roads, the town lap 6.2° against 4.2°; cost 0.82 / 1.82 ms with task 10's jobs running, phase 12 read 0.79 / 1.67, the
looks body alone 0.84 / 1.86); the drives at Real, Helped and Automatic as phase 12 (every road the truck fits, no stall, rescue,
sea or knock; rock garden 58 m of 119); fuzz (8 minutes, seed 3): 40.1 km, 21.2 off road, 327 episodes, fall, launch, NaN, rescue 0,
**righted 20** (13 at phase 12: the softer bar rolls the truck more under the fuzz's floored off-road driving; the tilt table is
unchanged); the Suspension view's twist ramp rocks the rockers ±8.5° in three.js; the test drive drives; 587 tests, typecheck, build.

**The looks body on the emulated phone** (the lap of phase 12, on a build): mean **37.1 ms** (the plain model 30.0), 99 % within 83,
worst 600; the main thread busy 33 ms a frame (23); **411 draw calls** (259) and 466,000 triangles (264,000). Further from task 10's
target (11 ms). *Next for phones:* merge the truck's fixed parts by material at load (most of the 229 meshes never move against the
frame), and a lighter model at Light.

**Task 10's phase 8 merged in** (`origin/main`, its PR #52: the physics worker, collision hulls), before this branch's pull
request, as section 0 asks. No conflicts; the typecheck failed on the car's new `HullSolid` (`ground.ts`: the island's rocks and
props may be convex hulls now). The truck meets them as the car does: `contact.ts` `hullPush` (a copy of the car's), the near list
and the wheels' step height in `chassis.ts`, the bench crawl's solid centre. The car's edge pass for narrow hulls (`EDGE_SMALL`)
has no counterpart (the truck has no outline). A new test: a low hull rock is climbed, a tall one stops the truck. Checked after:
644 tests, typecheck, build; bench `chassis` identical; bench `truck` identical but the rock crawl's misfits (2 → 1) and **cost
0.80 / 1.25 ms**, under the 1.5 ms budget on the hill climb (one reading, the PC quiet under the lock: the earlier misses were
read with other jobs running); fuzz 33.5 km, 18.2 off road, 265 episodes, fall, launch, NaN, rescue 0, righted 13, sea 12. With
task 10 merged, **phase 5 (the join) is unblocked.**

**Driving it after the merge found an assist bug** (phase 7's): at Helped or Automatic a gear asked for while rolling slowly in
neutral (the rock garden's start, brakes off, + at 3.7 km/h) was put in as at a standstill, into a mainshaft still turning: refused
again and again while the truck rolled. Fixed (`assists.ts`, `STILL_DELTA` 140 rpm: SPEC.md "Fixed while driving it"), with a test
on an 8 % slope at both levels (it fails without the fix). In the browser the same start now goes into gear 5 and climbs at
14 km/h. After it: 646 tests; bench `truck` the same, cost 0.79 / 1.30 ms (the second quiet reading under 1.5); the drives at
Helped and Automatic as before but **town_east, now NOT DONE** at 116.9 m of the 117 needed: task 10 fitted the ring of posts
round the square at its end as hulls of 0.18 m down to the ground (cylinders of 0.10 m from 0.3 m up before), and the truck's right
front corner meets one as the pilot brakes for the line's end (the same without the assist fix). It stops as it should; the hit at
10 km/h leaves it 6 cm in, more than the bench's 3 cm on a slow push. *Open:* end the line short of the posts or steer round them.

**Phase 5, the join** (2026-12-25, lane B, `mod 2/OpenTeardown-truck-core`, branch `feature/drive-core` from `origin/feature/truck-front`
(PR #54) with `origin/main` merged in at 0844b5e; seven commits, pushed; the pull request goes into `truck`, never `main`). The proof was
taken first: three car drives recorded with task 10's bug recorder (`aster-a1/docs/bugs/2026-12-25-join-{road,crawl,wall}.json`: the hill
climb at 50 km/h, the rock crawl's easy line at 5 km/h, a drive from town_north into a building at 40 km/h) and the car's 13 pictures (chase
on car, yard, town, rocks and straight; bonnet, driver, orbit and trackside on yard and town; `capture.mjs --still`, a repeat run 0.000 %).

**What moved to `packages/drive`** (`@openteardown/drive`, imports `@openteardown/drive/<folder>/<file>.ts`):
- `world/`: the island's terrain reader and everything under it (ground, lengths, lowThings, rockField, roughness, terrain, terrainNode,
  terrainPng, terrainRoads, terrainTypes), from the car's `src/world`.
- `sim/looseGround.ts`; `sim/contact.ts` (task 10's contact rule, one copy: the truck's copy replaced it; the shared contact state is
  `SOLID {sideZ, way, was}`, set by each vehicle at the start of its search); `sim/tyre.ts` (the tyre forces with the vehicle's
  `TyreFigures`: the car passes its `TYRE` through wrappers with the old signatures, the truck `TRUCK_TYRE`); `sim/contactPatch.ts`
  (`tyrePatch(radius, across, dMax)`: the car's 0.075 m lines and 0.2 m, the truck's 0.14 m and 0.3 m); `sim/watch.ts` (the watchdogs'
  rule figures and event kinds); `sim/framePack.ts` and `sim/workerPort.ts` (task 10's worker's packing and port).
- `drive/`: `driveVehicle.ts` (`DriveVehicle`, `DrivePlace`, `WorldStatus`), `places.ts` (the island's named places), `timeScale.ts`.

**The truck in task 10's worker:** `truckProtocol.ts`, `truckWorkerCore.ts`, `truckWorker.ts`, `truckLink.ts`, `truckFrame.ts`,
`truckMessages.ts`. The worker runs the body steps, the sounds and the messages; each answered frame is copied into the page's truck
(its state buffer and the 816 figures a step leaves outside it: wheel loads, contact points, slip, surfaces, the controls as the
assists left them; the contact solver's arrays and the solids near it stay in the worker), read two frames behind as the car's is.
The replay is recorded on the page from the frames as read. The test drive runs the truck in the worker where there are workers,
on the page with `?truckWorker=0` or if the worker fails or is quiet 3 s (*provisional*). The page's driver reads the page's truck,
two frames old (*provisional*; the assists that work the clutch and lever run in the worker, inside the steps). Since 2026-12-29 a
worker that falls behind gets a frame's steps along with the next, and a closed drive's worker stops after a minute, both as the car's
(aster-a1 `docs/TEST_DRIVE.md`, Where the physics run); the next opening then builds a new truck at the place last chosen.
After a worker went quiet (not after one that failed), a new one is tried once, after 10 s of driving on the page: it takes the truck
over as it stands (`goOn` in `truckProtocol.ts`: the whole state, so nothing jumps, and the replay runs on across the change).
Physics on the page (the test drive's, its replays', the working views') are held to 8 ms of a frame as the car's are: the truck slows down, not the picture
(before, a step dearer than its own millisecond, as against a rock on a slower computer, ended at a few frames a second).
`tests/truckWorker.test.ts`: an island drive (hill climb on Automatic, the rock crawl on Helped, a new truck with full ballast on the
long straight, the key off and on) the same to the last digit on the page, in the core and in a worker thread, frame by frame;
the page's truck reads as the worker's in every field outside the working arrays; the replay recorded from the worker's frames
plays back exactly. Driven in a headless Chrome: physics in the worker, 45 km/h in 10 s on the long straight at Automatic as on the
page (45.3), the replay and drive on work, no errors.

**`DriveVehicle`:** the world drawing (`aster-a1 src/scene/World.tsx`) draws round one: the car's (`carVehicle.ts`, the default) or the
truck's (`TruckWorld.tsx`). The car's `SPOTS` are a copy of the island's places, the truck's those it fits at.

**Decisions (*provisional*):** kept per vehicle, each its own: the stores (settings, messages, the camera lists), the replays (the car
records drawn places, the truck re-runs its steps), the rigs and cameras (each follows its own model's parts), the pad bindings and key
actions (different controls), the rigid bodies (the truck's has the axles' inertia, the frame's twist joint, per-axle rest heights,
ring points), `pose.ts`, the bug recorder (tied to the car's `TestDrive` and its pack's list of skipped fields; the truck keeps
`driveRecord`), the watchdogs and fuzz drivers (sharing `watch.ts`). The world drawing and the world export stay in the car's pack,
reached through `DriveVehicle`. **No re-export files at old paths** (every importer was rewritten).

**Proof:**
- The car: the three recordings play back to the last digit after every step; 652 tests pass; typecheck and build; the 13 pictures
  match after step 1 and after step 7 (0.000 %, largest 0 to 7, as a repeat run of the same code); task 10's worker runs the car
  (`physicsWorker.test.ts`). Cost, ms a 60 Hz frame (the drives of `cost.test.ts`, 900 frames, best of 3, the code
  before the move (0844b5e) and after it run in turn three times under `perf.lock`; means): forest trail 0.512 before, 0.531 after;
  rock garden 0.487, 0.487; long straight 0.357, 0.363; ridge descent 0.690, 0.702. Within noise: the before runs alone differ by up
  to 3 %, and the third round after is as quick or quicker on three roads of four (0.502, 0.474, 0.363, 0.689 against 0.503, 0.481,
  0.357, 0.694).
- The truck: the state hashes after four island drives identical across steps 2 and 4 to 7; step 3 (the shared tyre) changed them by
  rounding only (`hypot` against `length2`: largest 1.13e-5, 175 to 234 of 27,335 numbers, places equal to 6 decimals; hill climb
  0500e2d4ff255881, rock crawl a3dfd22527ed3e3f, town_east 9aed9a2de7c9c0cc, rock_garden 432c94bf15615728). Its fuzz on the shared
  core (8 minutes under `perf.lock`, the user's rule, not 2,000 km; `docs/fuzz/2026-12-25-join/`): 28.9 km, 14.4 off the roads, 351
  episodes; fall, launch, NaN and rescue 0 (righted 18, sea 8, solid 4).
- *Found, not fixed (pre-existing on main):* the car's capture without `--still` stalls in headless Chrome: the listener's gain and
  cutoff come out NaN from the frame pacer, `setTargetAtTime` throws, the island never loads.

## 9. Open questions (assumed answers, provisional)

- **Which truck:** an 8x8 four-axle chassis cab with twin steer and a rear tandem, front drive switchable (8x4 / 8x8), as the pictures show. *Assumed.*
- **Body:** bare chassis with a ballast setting now; a flatbed (picture 1) with the looks task. *Assumed.*
- **Name:** Titan (`titan`). *Decided by the user, 2026-12-23.*
- **Default assist level:** Helped; Real when a clutch pedal or H-shifter is bound. *Assumed.* Phase 9: Helped by default and kept in the browser; it does not switch to Real by itself when a clutch is bound (chosen in the menu). *Provisional.*
- **Test drive controls:** keys, pad and touch as in the phase 9 notes; Switches behind one button on touch; the car's old `?testdrive=` addresses open the car. *Provisional (phase 9).*
- **Sound (phase 10):** run in `mod 2/OpenTeardown-truck` on `feature/truck-sound` from `feature/truck-drive`, not in `truck-core` from
  `origin/truck`; on by default at volume 0.7, kept in the browser; the low air buzzer is the cab's and plays at one level wherever you
  listen from; the reversing beeper 1,150 Hz, half a second in each second. *Provisional.*
- **Working views (phase 11):** run in `mod 2/OpenTeardown-truck-chassis` on `feature/truck-views`, not in `mod 2/OpenTeardown-truck`;
  the gearbox shown in place in the truck (not on a separate stand); Gearbox opens at Real; drawn rollers over a grip per wheel; a
  repeating 40 m course; crawl 3 km/h; slow motion slows the physics. *Provisional.*
- **Air at the start:** tanks full; "start cold" in Settings. *Assumed.*
- **Where it is driven:** its own page and Test drive view on the same island. *Assumed.*
- **Ballast height:** on a bed 0.46 m above the rails so the bogie's tyres clear it at full articulation (drawn in phase 8); the sim follows in phase 6. *Assumed.*
- **Proof (phase 12):** run on `feature/truck-proof` with PRs #48 and #49 merged in; section 4's 0 to 60 km/h read as **Real** (21.3 s), Helped and Automatic left quicker; anti-stall figures as SPEC.md; Automatic's matching and upshift figures (SPEC.md, "Added by phase 12"); the fuzz cut to 8 minutes (41 km); the truck's phone reports written to its own pack's docs; the user's phones not waited for. *Provisional.*

## 10. Prompts, one per session

Open each session in the `openteardown` folder. Models: see the table under these prompts. If a session stops half way, paste the same prompt
again and add "Continue from section 8."

**Order from 2026-12-24** (the truck beside task 10): session 7 (phase 6, lane B) now; session 8 (phase 7, lane A) once phases 4 and 6 are
merged into `truck`; then 10, then 11 and 12 (at the same time, one per worktree), then 13; **session 6 (phase 5, the join) last,** once
task 10 is merged into `main`. Sessions 1 to 5, 7 and 9 are done. Session 8 (phase 7) done, PR #45 merged. Session 10 (phase 9) done, PR #46. Session 11 (phase 10) and session 12 (phase 11) done, PRs #48 and #49 merged into `truck` (origin/main with task 10's PR #47 merged in; the `World.tsx` seam's dependency list kept both sides). Session 13 (phase 12) done 2026-12-25, PR #50 into `truck`; the looks pass (row 8b) PR #51 (merge after #50). Then (2026-12-25, after PRs #50 and #51 were merged) the front's articulation (row 8c). Session 6 (phase 5, the join) is all that is left of the plan, once task 10 is merged into `main` (task 10 is still working, 2026-12-25); then `truck` into `main` at the user's word.

### Session 1: phase 0, spec, scaffold and bench

```text
Take task 12 in TRACKER.md. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0 (start here, must not change, standing rules). Do phase 0 only. Make the task's branch truck from the latest origin/main (if origin/truck exists already, use it), then the worktree mod 2/OpenTeardown-truck on a new branch feature/truck-spec from truck, and run npm install there; do all the work there. Every pull request of this task goes into truck, never into main (section 0, "Branches"). Pushing truck to GitHub waits for my word like any push. Make the pack models/vehicles/titan (not yet listed in the explorer), put every figure of section 2 in src/spec.ts, work out the hand calculations of phase 0 step 3 in docs/SPEC.md and correct any figure that does not hold up (old and new in section 8), write src/sim/contracts.ts against the car's drivetrain.ts and vehicle.ts so the two lanes can work apart, and build the bench in tests/bench (Node, no new dependency, CSV and SVG plots) and prove it on the car's drivetrain. Look at the three pictures in mod 2/truck reference and write down what we take from them (layout and proportions only; no names, logos or exact shapes, and the pictures stay out of the repo). Nothing in the game may change. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me plainly which figures changed and why. Do not commit or push until I say so.
```

### Session 2: phase 1, engine and clutch

```text
Continue task 12 with phase 1 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. This is lane A: follow "Two lanes at once" (perf.lock before any timing or long bench run). Work in mod 2/OpenTeardown-truck on a new branch feature/truck-engine from the latest origin/truck (if phase 0's pull request is not merged into truck, branch from feature/truck-spec and tell me). Build engine.ts, turbo.ts and clutch.ts as section 3.1 and 3.2 say: torque request with idle and high-speed governors and the speed limiter, boost and the smoke limit (turbo lag), friction, pumping, the engine brake (the compression-release "Jake brake", stages 1 and 2) and the exhaust brake (stage 0) working for real as section 3.1 says (only with the accelerator off, the clutch up and above 900 rpm, cut by the clutch or accelerator and back when released), starter, stall, fuel, and the twin-plate clutch with heat and the clutch brake. Every number from src/spec.ts. Write a test for each engine and clutch row of section 4, the engine brake tests of phase 1 step 3 (a downhill on the bench's rolling road with each stalk position), and bench plots (torque and power curves, boost spooling, governor droop, engine brake stages, the descent at each stalk position, idle under a load step, clutch heat on a hill start); look at the plots yourself and keep going until they look like a real heavy diesel's. No allocation in the step, deterministic. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and show me the plots. Do not commit or push until I say so.
```

### Session 3: phase 2, the 18-speed gearbox

```text
Continue task 12 with phase 2 only. Read TRACKER.md, then TRUCK.md next to it in full (section 3.3 most carefully), and follow its section 0. This is lane A: follow "Two lanes at once". Work in mod 2/OpenTeardown-truck on a new branch feature/truck-gearbox from the latest origin/truck (or from the last phase's branch if it is not merged; tell me). Build the 18-speed range-splitter gearbox for real: dog collars that engage only when the speed across their teeth is small, grind in between and refuse beyond, and cannot be pulled out under load; the non-synchronised main box with L, 1 to 4 and reverse; the range synchroniser that is preselected, shifts by air while the main box is in neutral and blocks the lever while it moves; the splitter that is preselected and shifts when the torque breaks; the clutch brake; the lever's gate, range switch and splitter button in shifter.ts. Nothing may ever engage because a key said so. On the bench's rolling road, make a scripted driver that double clutches, float shifts, changes range, splits and skips, and a clumsy one that gets the timing wrong; every gearbox row of section 4 and every failure in phase 2 step 3 is a test, with a short message for each failure in the car's style. Plot input, mainshaft and output speeds through a double-clutched upshift, a blipped downshift, a float shift and a range change, and check them yourself. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me plainly how a driver shifts this box and what happens when they get it wrong. Do not commit or push until I say so.
```

### Session 4: phase 3, driveline and differentials

```text
Continue task 12 with phase 3 only. Read TRACKER.md, then TRUCK.md next to it in full (section 3.4 most carefully), and follow its section 0. This is lane A: follow "Two lanes at once". Work in mod 2/OpenTeardown-truck on a new branch feature/truck-driveline from the latest origin/truck (or from the last phase's branch; tell me). Build the small implicit solver in solve.ts for any tree of shafts, open differentials, locks, dog collars and propshaft give, with no allocation; its first test is that it gives the car's stepWheels numbers for one open differential and two wheels. Then driveline.ts: the 8x8 tree with the transfer case and centre differential, inter-axle differentials in both tandems, a differential in each axle, the four-position lock switch and the front drive switch, locks that engage only when the speeds match and hold under wind-up, hub reductions, losses and each axle housing's torque reaction, joined to phase 2's gearbox. Test on the bench with eight wheels on rollers: torque splits open and locked, a lifted wheel, an axle on ice, a split surface, wind-up in a circle with locks in, 8x4 and 8x8, and a 60 s run with every lock in. Plot torque per wheel in each lock position. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me plainly what each lock position does. Do not commit or push until I say so.
```

### Session 5: phase 4, air and brakes

```text
Continue task 12 with phase 4 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. This is lane A: follow "Two lanes at once". Work in mod 2/OpenTeardown-truck on a new branch feature/truck-air from the latest origin/truck (or from the last phase's branch; tell me). Build air.ts and brakes.ts as sections 3.5 and 3.6 say: the engine-driven compressor with its governor and dryer purge, four circuits filling in order, air used by each brake application, shift, lock and the clutch assist, the low air warning; air-over drum brakes with chamber lag, heat and fade, ABS per wheel, spring brakes on axles 3 and 4 with the hand valve, and the engine brake stalk blended with the pedal. The range, splitter, clutch assist and locks refuse below their pressure. Test every air and brake row of section 4 and phase 4 step 4, and plot the pressures through a hard stop, a fade run on a long descent with and without the engine brake, and a cold start. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker. Do not commit or push until I say so.
```

### Session 6: phase 5, the shared drive core

```text
Continue task 12 with phase 5 only: the join, the last phase (TRUCK.md section 0). Read TRACKER.md, then TRUCK.md next to it in full, then PERF_PHYSICS_REVAMP.md sections 4 and 7, and follow TRUCK.md section 0. First check that task 10 is finished and merged into origin/main, and that phase 12 here is done; if not, stop and tell me what is still open. If it is, origin/main must be merged into your branch before anything moves (section 0, "Branches"). This is lane B: follow "Two lanes at once". Make the worktree mod 2/OpenTeardown-truck-core on a new branch feature/drive-core from the latest origin/truck, merge the latest origin/main into it (task 10's work), and run npm install there. Before moving anything, record three car drives with task 10's bug recorder (a road, the rock crawl, a crash into a wall) and take the car's pictures in the five cameras: they are the proof. Then move what both vehicles share into packages/drive as section 3.11 says (terrain, ground, solids, movables, loose ground, the rigid body and its contacts, the bug recorder and fuzz driver), make tyre.ts and contactPatch.ts take their numbers from the vehicle, and let the contacts take any number of wheels and axle-mounted points. Then replace the truck's copies listed in section 8 with the shared code one at a time, take the test drive's vehicle-free parts into packages/drive behind a DriveVehicle interface with both vehicles on it, and run both in task 10's physics worker. The truck's recordings (phase 7's fuzz seeds, phase 9's drives) must play back to the last digit or each difference be explained, and its fuzz over 2,000 km must show zeros. The car must not change by a single digit: the three recordings must play back exactly, every car test must pass, the pictures must be identical, the physics cost the same within noise measured in turn, and task 10's worker must still run the car. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and list any re-export files left at old paths. Do not commit or push until I say so.
```

### Session 7: phase 6, chassis, axles, suspension, steering, tyres

```text
Continue task 12 with phase 6 only. Read TRACKER.md, then TRUCK.md next to it in full (section 3.7 most carefully), and follow its section 0. This is lane B: follow "Two lanes at once". Work in mod 2/OpenTeardown-truck-core on a new branch feature/truck-chassis from the latest origin/truck. Task 10 is still open: edit, move or delete no file of the car's pack (models/vehicles/aster-a1) or packages/; import from the car only what section 0 "What the truck borrows from the car" lists, and keep anything else as a copy in the truck's pack, listed in section 8 for the join. Build the truck's chassis in its own pack: the frame as a rigid body following task 10's contact rule and figures; four solid axles as bodies with heave and roll; leaf springs with leaf friction, stops and rebound straps, dampers and anti-roll bars on axles 1 and 2; the walking-beam bogie on axles 3 and 4; twin-steer steering with Ackermann about the bogie's middle; the truck's tyre through the car's tyre functions (imported) or a copy; contact points for the truck's outline, the axle housings and the beams. On the bench with free-rolling wheels, pass every chassis row of section 4: static loads, articulation, tilt table, turning circle, drops, and the rock crawl's easy line pushed by a steady force; plot leaf friction's damping. Then, only if time allows and in this order, frame twist and central tyre inflation. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and show me the plots and a few bench pictures of the axles twisted on the crawl. Do not commit or push until I say so.
```

### Session 8: phase 7, the whole truck, headless

```text
Continue task 12 with phase 7 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. Phases 4 and 6 must both be merged into origin/truck; if not, tell me which is missing. This is lane A: follow "Two lanes at once" (perf.lock before the fuzz and any timing run). Work in mod 2/OpenTeardown-truck on a new branch feature/truck-whole from the latest origin/truck. Join everything in truck.ts through contracts.ts: chassis, driveline, gearbox, engine, air and brakes, the torque reactions on the axle housings, the ballast setting, and the three assist levels in assists.ts (they work the pedals and lever as a driver would, never the physics). Pass every remaining row of section 4 headless (acceleration, hills, braking, engine brake, locks on a split slope, the crawl), then scripted drives on the real island (the long straight, the hill climb, the rock crawl's easy line, a ford). Fuzz 2,000 km with the truck, half off the roads, with random gears, range, splitter, locks and assists, using a fuzz driver and watchdog of the truck's own modelled on task 10's (a copy, listed in section 8): zeros. Prove the same drive gives the same result twice to the last digit (the worker comes at the join). Task 10 is still open: edit no file of the car's pack; import only what section 0 "What the truck borrows from the car" lists. List where on the island the truck does not fit. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me the figures against section 4. Do not commit or push until I say so.
```

### Session 9: phase 8, the plain model

```text
Continue task 12 with phase 8 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0, and docs/ADDING_A_MODEL.md. This is lane B: follow "Two lanes at once". Work in mod 2/OpenTeardown-truck-core on a new branch feature/truck-model from the latest origin/truck. Build the plain truck model with blender/build.py from src/spec.ts's numbers, live in my open Blender, piece by piece so I can watch, saving blender/truck.blend as you go (if Blender cannot be reached, tell me once, build headless and carry on): frame, simple cab with seat, wheel, pedals and the gear lever, tanks, engine and gearbox blocks with a cut-open gearbox inside, transfer case, propshafts, four axles with differential housings and hub reductions, leaf springs, the bogie's beams, steering linkage, wheels and tyres. Every moving part a named node with its rig, data.json parts with the spec's masses, a clearance check at full lock and full articulation, and the physics outline matching the drawn one within 1 cm. Check the proportions against the pictures in mod 2/truck reference, but copy no name, logo, badge or exact shape, and keep the pictures out of the repo. This is about working parts, not looks. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Ask before anything that costs credits. Finish with npm test, typecheck and build, update section 8 and the tracker, and show me previews from six sides and the rigs at their limits. Do not commit or push until I say so.
```

### Session 10: phase 9, the truck's test drive

```text
Continue task 12 with phase 9 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. Phases 7 and 8 must be merged into origin/truck; if not, tell me. Work in mod 2/OpenTeardown-truck on a new branch feature/truck-drive from the latest origin/truck. Task 10 is still open, so build the truck's own test drive in its pack (rig, store, cameras, replay and settings like the car's, as copies listed in section 8) and leave the car's test drive files untouched. Draw the island with the car's World through one seam only: an optional input to World.tsx saying which vehicle to follow and draw, the car by default, a few lines, the car's tests passing and its pictures identical; note it in section 8 (the shell for any vehicle is made at the join). Then add the truck: listed in the explorer, its own Test drive view on the island; every control rebindable (pedals, steering, the lever with a 6-slot H-shifter, keys, a pad and + / −, range switch, splitter button, engine brake stalk, spring brake valve, lock switch, front drive switch, hand throttle, horn, lamps); on touch the two-thumb layout with an H gate for the lever and the range switch and splitter button on its knob; the dashboard and HUD; the readouts with the match meter; the cameras of phase 9 step 5; the cab moving a little on its mounts. Write the default bindings in section 8. Check on a laptop and the phone layouts at 1280x720, 844x390 and 390x844, with keyboard, pad and touch, at all three assist levels, and drive it yourself. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me how to drive it on a laptop and on my phone. Do not commit or push until I say so.
```

### Session 11: phase 10, sound

```text
Continue task 12 with phase 10 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. Work in mod 2/OpenTeardown-truck-core on a new branch feature/truck-sound from the latest origin/truck (phase 11 may run at the same time in the other worktree: stay in the sound files and the truck pack's sound settings). Give the car's physical engine voice the truck's six cylinders, firing order, exhaust and turbo (import it if it takes the truck's figures, else a copy in the truck's pack listed in section 8; never edit the car's file); add the engine brake and exhaust brake; then the mechanism sounds from the simulation's own events (gear grind from the collars' knocks, collars going in, range and splitter air, dryer purge, brake chamber hiss, spring brakes, low air buzzer, reversing beeper, locks, clutch brake), and the tyres with the truck's load. Everything must follow the simulation in replay and slow motion as the car's sounds do, within the cost budget. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker, and tell me what to listen for. Do not commit or push until I say so.
```

### Session 12: phase 11, working views

```text
Continue task 12 with phase 11 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. Work in mod 2/OpenTeardown-truck on a new branch feature/truck-views from the latest origin/truck (phase 10 may run at the same time in the other worktree: stay in the views' files). Build the truck's working views in the explorer with the slim view bar the car's views use: Gearbox first (the cut-open 18-speed on a stand, worked with clutch, lever, range and splitter, with the match meter, so a double clutch can be tried and watched), then Driveline (on rollers with a grip slider per wheel, the torque split by lock position), Air and brakes, and Suspension (a ramp and a twist ramp). Same modules and numbers as the test drive. Cut from the bottom if time runs short; Gearbox stays. Check each at 1280x720, 844x390 and 390x844. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, update section 8 and the tracker. Do not commit or push until I say so.
```

### Session 13: phase 12, proof

```text
Continue task 12 with phase 12 only. Read TRACKER.md, then TRUCK.md next to it in full, and follow its section 0. Work in mod 2/OpenTeardown-truck on a new branch feature/truck-proof from the latest origin/truck. Fuzz the truck 10,000 km (zeros) and run every target of section 4 again. Drive every road the truck fits, the rock crawl, the hill climb and a ford yourself at each assist level, with pictures every 150 m; list what looks or feels wrong and fix what you can. Run the truck's test drive on the emulated phone, and give me the address and what to tap so my two phones (the Oppo Reno 14 and the lower-end one) can send task 10's phone report, without waiting for it. Then the docs: docs/SPEC.md final, a players' guide docs/TRUCK_DRIVE.md (how to drive an 18-speed: double clutching, float shifting, range and split, locks, air), the tracker, section 8, and copy TRUCK.md into models/vehicles/titan/docs/. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Finish with npm test, typecheck and build, run the car's proof on truck (section 4, "The car"), and tell me plainly what is finished, what is provisional, and what the looks task should start from. When I say, open the pull request from truck into main. Do not commit or push until I say so.
```

### Which model for each session

Fable 5.2 costs about twice what Opus 5.5 does, so use it where a wrong model of a mechanism costs a whole session.

| Session | Model | Effort | Why |
|---|---|---|---|
| 1 Spec, scaffold, bench | Opus 5.5 | high | Hand calculations and scaffolding, well specified |
| 2 Engine and clutch | Opus 5.5 | high | Well-known models, many tests |
| 3 18-speed gearbox | **Fable 5.2** | high | Dog engagement, synchronisers, interlocks and a driver who can get it wrong: the hardest mechanism |
| 4 Driveline and differentials | **Fable 5.2** | high | A stiff constrained solver that must match the car's to 1e-9 and stay stable with every lock in |
| 5 Air and brakes | Opus 5.5 | high | Well specified |
| 6 Shared drive core | Opus 5.5 | xhigh | A wide move that must not change one digit of the car |
| 7 Chassis | **Fable 5.2** | high | Solid axles and a walking-beam bogie in a stiff 1 kHz contact simulation |
| 8 Whole truck, headless | Opus 5.5 | xhigh | Joining, measuring, fuzzing |
| 9 Plain model | Opus 5.5 | high | Blender work, piece by piece |
| 10 Test drive | Opus 5.5 | xhigh | Broad UI work across devices |
| 11 Sound | Opus 5.5 | high | Extends the car's engine voice |
| 12 Working views | Opus 5.5 | high | UI on finished modules |
| 13 Proof | Opus 5.5 | high | Running, driving, writing up |
