# Titan: specification and hand calculations

The Titan is a fictional 8x8 heavy chassis cab, built to show real truck mechanics: a turbo diesel with engine brake, a
twin-plate clutch with a clutch brake, an 18-speed range-splitter gearbox, a transfer case with lockable differentials,
air brakes with spring parking brakes, leaf-sprung solid front axles and a walking-beam bogie. The brief is `TRUCK.md`
(task 12). This is the final specification (phase 12): what it is, how phase 0 checked it by hand, every figure a later phase
changed and why (section 3), and the truck as built against every target (section 7).

Every figure lives in one place, [`src/spec.ts`](../src/spec.ts). The simulation, the tests, the bench and (from phase 8)
the Blender build all read it. To change a figure: change it there, note it in `TRUCK.md` section 8, and run
`npm run bench -w @openteardown/titan -- spec`. That rewrites the calculations below, and `npm test` checks them against
section 4's targets (`tests/spec.test.ts`).

All figures are illustrative and plausible for a 2020s European 8x8 off-road chassis cab. None is a real truck's.

## 1. Frame of reference

As the car's: X to the truck's left, Y up, Z forward, metres. The origin is on the ground on the centre line, midway between
axle 1 and axle 4, with the truck empty and at rest. Axles sit at Z = +3.10, +1.40, −1.65 and −3.10; the bogie's trunnions
are at −2.375. Wheels are numbered axle by axle, left then right (0 = 1L … 7 = 4R).

## 2. From the reference pictures

The three pictures in `mod 2/truck reference/` stay out of the repo. They look like screenshots from a commercial game.

**Taken from them (the kind of machine, its layout and proportions only):**

- A cab-over rigid truck with four axles: the front two steered and close together, a long gap, then a rear tandem close together.
- Single wide tyres on every wheel: road tread in picture 1, off-road tread in pictures 2 and 3. Wheel diameter about a third
  of the cab's roof height (1.20 m against 3.35 m).
- A day cab (no sleeper) set high over axle 1, its floor well above the tyres, with big mirrors and a low grille between the lamps.
- Behind the cab a bare ladder frame (pictures 2 and 3) or a flatbed (picture 1). A fuel tank hangs on the frame's side between
  axles 2 and 3. Air tanks and boxes sit along the frame. A coil-sprung damper is visible at the front, and the front axles are
  on leaf springs.
- A deep front bumper with towing points, high enough for steep approaches. Beacons on the cab roof (picture 3).
- Picture 3: climbing a rock face with the axles twisted against each other. This is the articulation the walking-beam bogie
  and solid axles must give (section 4, "Articulation").

**Not taken:** any name, logo, badge, lettering or number ("450", the operator's mark, the maker's badge), number plates, the
exact shapes of the cab, grille, lamps, bumper or mirrors, and the paint and liveries. The plain model (phase 8) is a simple
box cab correctly sized. The look comes in a later task, from our own design.

## 3. What phase 0 changed, and why

Phase 0 checked every figure of TRUCK.md section 2 against the calculations below. These did not hold up, or were not
precise enough to build from. The changes are provisional, like everything else here.

| Figure | Brief | Now | Why |
|---|---|---|---|
| Axle loads, empty | 3,700 / 3,700 / 3,400 / 3,400 kg | **4,960 / 4,960 / 2,140 / 2,140 kg** | Summed from the parts table (task 10's mass-from-parts method), with the cab, engine, cooling package and bumper where a cab-over truck has them: the centre of mass is 2.24 m behind axle 1, not the 2.9 m the brief's split needed. Real empty chassis cabs are this nose-heavy (about 70 / 30). The front axles' springs are preloaded to share equally, as twin-steer designs do. |
| Centre of mass height, empty | 1.15 m | **1.08 m** | From the parts table. |
| Body (sprung) inertia | about 9,000 / 62,000 / 64,000 kg·m² | **6,680 / 59,900 / 59,900**, Iyz 5,880 | From the parts table. Roll is lower because the heavy parts sit near the centre line. The roll-yaw product tips the principal roll axis 6° nose down; the chassis keeps the full tensor. |
| Bogie centre behind axle 2 | 4.025 m | **3.775 m** | Arithmetic: 3.05 + 1.45 / 2. |
| Crown wheel | 1.93 | **29:15 = 1.933** | So that 1.933 × 3.00 gives the 5.80 the gear table uses (1.93 × 3.00 is 5.79). |
| Turbo spool | "about 1.2 s at 1,000 rpm, 0.4 s at 1,800" | **time constants 0.70 s and 0.24 s** | The same thing, stated so it can be built: those are the times to 90 % of full torque, which is 1.70 time constants with the smoke limit's 45 % floor. |
| Steering box | 22:1 | **24.4:1** | With 5.5 turns lock to lock and the left wheel swinging 45° + 36° = 81°, the ratio must be 24.4. |
| Axle 2's inside lock | about 30° | **34.6°** | Ackermann about a centre level with the bogie's middle. |
| Service brake torque | 10 kN·m a wheel at 8 bar | **18 kN·m** | At 10 kN·m a laden truck could brake at only 0.47 g. At 18 kN·m it reaches 0.84 g, past the tyres' grip, as a real one does at its gross weight. |
| Breakover angle | about 25° | **about 48°** | The tangent construction between axles 2 and 3, with 0.62 m under the frame and 0.60 m tyres. It is not a target. |
| Target: crawl in gear 1 at idle | 1.8 to 2.2 km/h | **1.5 to 1.7 km/h** | 600 rpm in gear 1 is 1.59 km/h. |
| Target: turning circle | 21 to 24 m | **20 to 23 m** | The geometry (45° inside lock, centre at the bogie's middle, bumper corner) gives 20.8 m wall to wall. |
| Target: engine brake | stage 2 holds 60 km/h at 2,000 rpm in gear 14 on 6 %, empty | **laden: stage 2 holds 60 km/h on 8 %; empty: stage 0 holds it on 6 %** | 60 km/h in gear 14 is 2,220 rpm, not 2,000. And empty on 6 %, the exhaust brake alone already holds the truck (11.4 % since phase 1's friction), so the old target tested nothing. |
| Target: spring brakes | hold empty on 25 % | **empty: 25 % facing uphill, 18 % facing downhill; laden: 18 % either way** | Nose-heavy and facing downhill, the empty truck's bogie carries too little to grip on 25 % (23 % is its limit on dry asphalt). 18 % is the EU's figure for a laden truck. |
| Tyre's nominal load | not given | **24 kN** | The load at which grip is 0.8 on dry asphalt: a front wheel's static load, empty. |

**Changed by phase 1** (provisional):

| Figure | Phase 0 | Now | Why |
|---|---|---|---|
| Engine layout (task 13) | 12.8 l straight six, firing order 1-5-3-6-2-4 | **12.8 l 90° V6, 132 x 156 mm, firing order 1-4-2-5-3-6 at gaps of 90° and 150° in turn, three crank throws with two rods on each** (`ENGINE`, `ENGINE_LAYOUT`, `src/sim/crank.ts`) | The user's choice (2026-12-25). Torque, turbo, clutch and engine brake figures, the 1,450 kg and its centre are kept, so it drives as before to the last digit; the engine brake's stage 1 is one bank. Shorter and wider, it stands 25 cm further forward, and the cab's tunnel is to be widened for its heads. The sound (phase 10) still plays the six. |
| Gear teeth, drawn (task 13) | none | whole teeth for every gear (`GEAR_TEETH`, `DRIVE_TEETH`), all 22 ratios within 1.5 % of the ones driven (worst 1.45 %) | The simulation keeps its own ratios; the difference shows nowhere (`src/scene/trains.ts`). The centre differential is a planetary of 40, 10 and 60 teeth, which gives the 40 : 60 split by itself; the hubs' 24, 12 and 48 give 3 : 1. |
| Valve gear (task 13) | none | one camshaft in the valley, pushrods and rockers; exhaust open 135 to 370°, intake 345 to 590° after firing, 13 and 12 mm (`VALVE_GEAR`, `src/sim/valves.ts`) | Drawn and read out only; usual figures for a truck diesel, *provisional*. |
| Friction and pumping | 70 N·m at idle, 140 at 1,800, 170 at 2,150 | **155 at idle, 185 at 1,200, 220 at 1,800, 245 at 2,150** | Idling on 2.5 l/h burns about 25 kW of fuel, 10 kW at the crank: about 160 N·m at 600 rpm, as a friction mean effective pressure of 1.5 to 2.5 bar gives 12.8 l. With the old curve the engine took 5 s to fall from 2,150 rpm to idle; now about 3. The engine brake's hold grades rise a little (stage 0 empty 10.5 → 11.4 %, stage 2 laden 11.1 → 11.5 %). |
| What the torque table means | full-load torque | **at the flywheel**, as published curves are | Fuel burns into the table's torque plus friction, so the flywheel gives the table. |
| Clutch brake | acts on the pedal alone (a phase 0 draft) | **only with the main box in neutral**, as 3.2 says | Floored while rolling in neutral it still stops the input shaft, heats and is reported. |

**Changed or added by phase 2** (provisional):

| Figure | Before | Now | Why |
|---|---|---|---|
| Splitter | a dog collar | **a dog behind a small synchroniser cone** (400 N·m at the range shaft), air-pushed, going in only within 5 rpm (the blocker ring) | With a bare dog the light shafts behind a split (mainshaft, range shaft) could never be brought into the dog's window while the main box is in neutral. Real range-splitter boxes synchronise the splitter for this reason. |
| Range cone | not given | **600 N·m** at the mainshaft, in within 5 rpm | Brings the mainshaft through the 3.74 change within the 0.4 s air time. |
| Main collar travel, knock interval | not given | **0.05 s** to the teeth; a knock every **0.025 s** while grinding | So a careful driver can always shift cleanly, and a grind sounds like one. |
| Lever | not given | moves at 8 gate units a second; the neutral rail and slots ±0.15 wide; the teeth met halfway along a slot | shifter.ts's gate. |
| Target: split time | 0.2 ± 0.05 s | **kept, measured from the splitter leaving to going in** | Met with the driver's usual technique: on an up-split the engine brake is left on, so the revs fall quickly once the splitter is out. With a plain lift, up-splits in low range wait 0.3 to 0.4 s for the revs to fall on friction (tested too). |

**Changed or added by phase 3** (provisional):

| Figure | Before | Now | Why |
|---|---|---|---|
| Front drive switch | "8x4 / 8x8" | **a two-sided dog on the centre differential's front side gear**: in 8x8 it joins that gear to the front output; in 8x4 it joins it to the differential's carrier, which locks the centre differential while the front axles roll free | With a centre differential the front side cannot just be let go: an open differential with one free side drives nothing. Either way the collar carries torque under drive (40 % of the input in 8x4), so it is held in like a lock and the driver stops with the clutch down to change it. |
| Front drive cone | not given | **300 N·m** at the side gear, slip scale 3 rad/s | Between its sides the side gear turns free, so a bare dog could never find the other side's speed. |
| Lock hold | not given | **300 N·m** through a dog | A return spring of about 300 N against teeth of 0.06 m radius and friction 0.12 lets go near 150 N·m; the teeth's back-taper doubles it. Wind-up in a 10 m circle puts 1,700 to 7,000 N·m through the locks. |
| Lock travel, least air | not given | **0.15 s** to the teeth; **5 bar** | Air-pushed dogs, as the range and splitter. |
| Propshaft damping | 40 N·m·s/rad | **400** | It lumps the joints', splines' and bearings' drag the shafts leave out. With 40 the clutched-out gearbox rang on its propshaft for seconds (damping ratio 0.01); 400 gives about 0.1. |
| Driveline inertias | not given | transfer carrier 0.25, side gears 0.04, front output 0.03, inter-axle carrier 0.06 and sides 0.03, pinions 0.04, axle carriers 0.6, half-shafts 0.06 kg·m², each at its own shaft | Scaled from the parts' sizes. |
| Target: locks | "longitudinal locks, no climb if one axle is on ice both sides" | **read as: on the split surface the longitudinal locks do not climb; with one axle on ice both sides they do** | Physics: an axle on ice both sides limits the others only through the open inter-axle and centre differentials, which the longitudinal locks take out. The split surface needs the cross-axle locks, because each axle's own differential gives its grippy wheel only the ice wheel's torque. |

**Changed or added by phase 4** (provisional):

| Figure | Before | Now | Why |
|---|---|---|---|
| Protection valve | parking opens at 6.0 bar, auxiliary at 6.5 | the same, on the pressure in a **2 l gallery** behind the dryer's check valve, each valve opening over 0.2 bar, **20 bar·l a second per bar** across it; air flows back out of a circuit only above **7.0 bar** | Above 7 bar the four tanks share one store, as a real four-circuit valve's open valves let them; below it each keeps its own, so a burst circuit is fed only down to its valve's closing pressure. The governor senses the gallery, so any circuit used brings the compressor in. |
| Air per full application from 8.5 bar | 0.53 bar (each service circuit alone) | **0.43 bar** | Above 7 bar the 162 l share what the eight chambers take. Below 7 the circuits part and each application takes 0.38 to 0.33 bar, as phase 0's. **10** applications to the warning (phase 0: 9). |
| Spring brakes off, from empty at idle | 6.9 min | **4.8 min** (cut-out 8.0 min, phase 0: 7.7) | Once parking's valve opens, its empty 20 l tank takes most of the flow (the flow follows the pressure difference), where phase 0 shared it by volume. |
| Foot valve | not given | **pedal × 8.5 bar**, never above the circuit's tank; the chambers' return springs take **0.3 bar** | A floored pedal gives the tank's pressure. |
| ABS | "as the car's" | the car's rule per wheel: release above **20 %** slip, hold, reapply below **8 %**, standing down under **1.5 m/s**; the modulator vents with a **0.03 s** time constant and reapplies at most **25 bar/s** | The car's thresholds; the bench tyre peaks near 12 % slip. |
| Spring chambers | "on when empty, released above 5.5 bar" | full torque below **0.5 bar**, none above **5.5**, linear between; the relay valve fills them with a **0.3 s** time constant and vents them with **0.15 s**; the hand valve grades between released and applied | The spring is fully extended in an empty chamber and fully compressed at the release pressure. |
| Anti-compounding | not given | on axles 3 and 4 the **larger** of service and spring torque acts, not their sum | As real anti-compounding valves do, so a parked truck's drums are not overloaded when the pedal is pressed too. |
| Blending | "with the brake pedal's first travel" | over the first **15 %** the engine brake comes in stage by stage (exhaust brake from 2 %, three cylinders from 5 %, six from 10 %); the service brakes answer only the travel past it, **unless the engine brake cannot act** (clutch down, accelerator touched, under 900 rpm, engine off), when they answer the pedal from the start | A light touch on a descent then costs no drum heat, and a hard stop is never short of service brake. It can be switched off (a setting). |
| Clutch assist | "only changes how far a touch pedal travels" | below **5 bar** in the auxiliary circuit the pedal reaches less of its travel, down to **90 %** with no air; one use of air (0.4 l) per press | Without air the clutch still frees (at 85 %) but the clutch brake (from 95 %) is out of reach. |
| Lock and front drive air | 5 bar to work | 5 bar to **start**; once moving or in, held down to **4.5 bar** | With no margin, at 5.0 bar a lock started, took its air, fell below 5 and dropped out, then started again every few milliseconds and emptied the auxiliary tank. |
| Horn | 2 l/s | **2 l of free air a second** | Read as free air: 2 l/s at 8 bar would empty the 20 l tank by nearly 1 bar a second. |

**Changed or added by phase 6, the chassis** (provisional; `spec.ts` comments say why):

| Figure | Before | Now | Why |
|---|---|---|---|
| Front dampers | 8,000 / 20,000 N·s/m (bump / rebound) | **22,500 / 56,000**, and a `rearDamper` the same on the bogie | With phase 0's, a dropped truck bounced for 3 to 4 s; the drops row asks it to settle in 2 s. |
| Tyre damping | 2,000 N·s/m | **10,000** (6,000 until task 13) | The same drops; 10,000 since the chassis has its true inertias (task 13 phase 12). |
| Axle stops' damping | 30,000 N·s/m | **100,000** | The same drops (an axle meeting its stop rang). |
| Bogie beam twist | 0.25 m | **0.4 m** | At 0.25 the bogie step (0.3 m under axle 3) lifted axle 4. build.py draws the beam's limit from it. |
| Leaf friction | not given | the leaves' give damped over **0.01 s** while the friction holds | Without it a parked truck rang on its springs. |
| Ballast height | on the frame | on its bed, **0.46 m** above the rails, as phase 8 drew it | The laden centre of mass rises from 1.43 to 1.67 m; the full-ballast tilt falls from 35.7° to 31.5° (section 4 asks 33° only empty). |
| Chassis figures | not given | a `CHASSIS` block: kingpin and damper positions, the trunnion's height, stops and straps, frame twist (on), beam pivot damping, the contact figures (task 10's: body 20 MN/m, axles 8 MN/m, solids), contact samples every 0.5 m | What the solid axles, the bogie and the contacts need. Each axle rests at the height of its own static load, so the empty truck rests level. |

**Changed or added by phase 8, the model** (provisional):

| Figure | Before | Now | Why |
|---|---|---|---|
| Rear bump stops | none: an axle end could rise 0.275 m (trunnion bump 0.15 m plus the beam's twist) | `SUSPENSION.rearEndStop` **0.2 m**: each rear axle's end rises at most 0.2 m from static at its spring seat, against rubber stops under the rails | The model's clearance check: only 0.21 m of room lies between a rear axle housing and the rails above it. Phase 6 makes it a stop in the sim. |
| Ballast height (drawn only) | on the frame (`massProps.ts`: bottom at 1.25 m) | on a bed **0.46 m** above the rails, bottom at 1.71 m | The 2.3 m wide block overhangs the bogie's tyres, which reach 1.59 m at full articulation and swing in over the rails as the axle rolls. The sim still has the block on the frame: phase 6 decides (raise it, about 0.46 m more laden CG height, or narrow it to fit between the tyres). |

**Changed by the looks pass** (provisional; drawn only, the sim's figures are the same):

| Figure | Before | Now | Why |
|---|---|---|---|
| Doors' hinge limits (about +Y) | `Door_L` [0, 70]°, `Door_R` [−70, 0]° | `Door_L` **[−70, 0]°**, `Door_R` **[0, 70]°** | The old signs swung each door into the cab. |
| `Turbo` and `Fan` nodes' origins | at the truck's origin | on their own axes | Their `spin` rigs turn them about their origins. |
| Cooling package | 1.1 m wide, top at 1.85 m: up through the cab floor into both footwells | 0.8 m wide between the rails, top at 1.43 m, under the floor; the fan in a drum shroud; the cab's tunnel 0.1 m longer over it | A cab-over's radiator sits under the cab. |
| Rear lamp bar | one bar across, over the coupling | two halves, open over the coupling jaw; the plate holder on the right | A trailer's eye can reach the jaw. |

**Changed for the front's articulation** (after phase 12, the looks task; provisional): section 4's 0.5 m block under a front
wheel, open since phase 6, now passes. Phase 6's sweep had found what it needs; the model now allows it.

| Figure | Before | Now | Why |
|---|---|---|---|
| Load-sharing rockers (`CHASSIS.frontRocker`) | built, off | **on**: on each side the two front springs carry one load, free to 0.4 m between their seats | Two independent leaf-sprung axles 1.7 m apart lifted the same side's partner off past a 0.22 m block. |
| Front travel (`frontBump`, `frontRebound`) | 0.12 / 0.14 m | **0.15 / 0.20 m** (the springs' shape keys drawn to match) | With the rockers, 0.12 m of bump still left the partner at 0; 0.14 m left 0.23 of its load. |
| Front anti-roll bars (`frontBar`) | 150 kN·m/rad an axle | **50 kN·m/rad** | The stiffer bar lifted the other front wheel (0.19 of its load). |
| Steering linkage (`LINKAGE`, new, task 13) | drawn at guessed angles; the links missed their joints and ran through the front tyres | **solved from the road wheels** (`src/sim/linkage.ts`): the pitman arm, relay lever, two drag links and two tie rods meet their ball joints within 1 mm at every steering position and axle height | The felt wheel angles are unchanged; the drawn ones differ by up to 0.4°, the tie rods' own error. The relay link changes length by up to 5 mm level and 2 cm at full travel, standing in for the bump steer the physics leaves out. |
| Power steering's oil (`STEERING.hydraulics`, new, task 13, *provisional*) | the handwheel turned at 1.5 turns a second whatever the engine did | a 6 cm³ pump on the timing gears, 5.6 l/min at most, an 86 mm piston, a relief valve at 180 bar (`src/sim/hydraulics.ts`) | The pump's flow sets the wheel's speed: 1.5 turns a second from 800 rpm, as before; 1.1 at idle; 0.3 by arm with the engine off. The pressure is drawn and read out only |
| Brake valves and pipes (`BRAKES.valves`, task 13, *provisional*) | each chamber chased the pedal with one lag of 0.1 s | **a two-part foot valve, a relay valve for each circuit and one for the spring brakes, an ABS valve a wheel, and their pipes, as volumes and openings that choke** (`src/sim/brakes.ts`) | 95 % of full braking 0.3 s after the pedal, now from the parts. A chamber takes 0.9 l and each circuit's pipes 0.4 l, so a full application still takes 4 l a circuit. What leaves a tank equals what its pipes and chambers hold and have let out (tested) |
| Front roll stop (`frontRollStop`, new) | none: an axle could roll 20° (one seat in bump, the other in rebound) | **9°**, rubber stops on the bar's drop links (the seats' stop law) | Without it the tyres at full lock reached the rails, the engine and the exhaust; the block needs 7.8°. With it a tyre rises less than the old model allowed (0.23 m at the wheel against 0.26). |
| The rockers (drawn) | none: fixed eyes ahead, shackles behind | a rocker on a bracket under each rail between axle 1's rear eye and axle 2's front eye, a shackle from each end to a spring's eye (`Rocker_L`/`_R`, rig `rocker`; `RockerShackle_*`) | A **stand-in**: it rocks up to 20° (`drawnAngle`) as the seats part by the rocker's travel, the springs' eyes stay put. The real eyes would move by the whole difference (0.38 m on the block), more than any rocker in the 0.3 m between the springs. |
| Fan shroud | 0.385 m radius | **0.37 m** (blades 0.36) | Axle 1's housing passes under it at full bump. |
| Gearbox main case | 0.65 m wide, one depth | its right side (x < −0.06 m, only the mainshaft's gears inside) **3 cm shallower** | Axle 2's housing passes under it at full bump. |
| Bogie mudguards' inner stays | upright, to the guard's top | **slanted out** to the guard's inner lip | With phase 6's beam twist (0.4 m) their tops touched the rails at full articulation (the looks pass's check had run before it). |

Laden, axles 1 and 2 now carry equal loads (the rockers share them): the hand calculation below models the pair as one spring
midway between the axles.

**Task 10's phase 8 merged in** (main's PR #52): the island's rocks and props may now be hull solids (`shape: 'hull'`, a
convex footprint between a bottom and a top, `ground.ts`). The truck meets them as the car does: `contact.ts`'s `hullPush`
is a copy of the car's (`vehicle.ts`), with the way out kept in `SOLID.way` (16 + i a face, 4 the top); the near list and the
wheels' step height (`chassis.ts`) take a hull's centre, reach and top. The car's extra pass along its outline's edges for
narrow hulls (`EDGE_SMALL`) has no counterpart: the truck has no outline, its body meets solids at its own points.

**Fixed while driving it after that merge** (provisional): a gear asked for at Helped or Automatic while the truck rolled
slowly in neutral (0.4 to 1.5 m/s, a slope with the brakes off) was put in as at a standstill, the clutch brake stopping the
shafts, into a mainshaft still turning 300 to 1,300 rpm: refused, and tried again for as long as the truck rolled (in the
test drive, the rock garden's start). Now the lever goes in with the shafts stopped only while the mainshaft turns under
**140 rpm** (`STILL_DELTA`, the collars' grind limit less their hysteresis); faster, the assist matches the revs as for a
moving shift once the gear's revs are within the engine's reach, and waits in neutral, the clutch down, until then.

**Added by phase 12** (provisional):

| Figure | Before | Now | Why |
|---|---|---|---|
| Main box synchronisers (Real only, 2026-12-26) | none at any level | a cone of **350 N·m** at the input shaft on the gear being selected, in within **10 rpm**, refused after **0.8 s** or at once if the gear would turn the input past **2,400 rpm**; works only with the clutch down (`GEARBOX.synchro`). *Provisional.* | The user asked for Real to shift like a car. A real box of this kind has bare dogs: that is Ultra real, called Real until then (also in this file). |
| Gear ratios (2026-12-29) | main L 3.81, 1 2.30, 2 1.64, 3 1.18, R 3.51; low range 3.73; high split 0.852 | main L **3.85**, 1 **2.29**, 2 **1.62**, 3 **1.17**, 4 0.86, R **4.03**; low range **3.74**; high split **0.8525** | The user asked for the published ratios of this gearbox. The family's published table (RTLO-18918B): 14.40 / 12.29, 8.56 / 7.30, 6.05 / 5.16, 4.38 / 3.74, 2.73 (9th's direct is 3.20), 2.29 / 1.95, 1.62 / 1.38, 1.17 / 1.00, 0.86 / 0.73; reverse 15.06, 12.85, 4.03, 3.43. These sections give all 18 within 0.51 % (the most is 4D: 3.216 against 3.20; the table is rounded to two places). Reverse's drawn teeth became 30 and 15 (were 28 and 16). |
| Realistic and Ultra Realistic (2026-12-29) | Real, Ultra real | the names of the two manual modes; same gearbox, clutch and masses in both. Realistic adds only: the synchroniser torque above (standing for the driver's revs matching, with the engine's own revs matched too), a splitter held while going direct would pass **2,050 rpm**, and hints. Ultra Realistic adds nothing. "Real" and "Ultra real" elsewhere in this file mean these two | The user's brief for the two modes. |
| Range switch at Realistic (2026-12-29) | followed the lever (4 to 5 by itself) | the driver's, set beforehand while still in gear; it changes as the lever passes neutral | The same brief: the range must be preselected. |
| LOW range guard, every level (`GEARBOX.rangeLowMax`) | none | LOW is not taken while it would turn the main box's output shaft past **2,800 rpm** (about 28 km/h in direct, 33 in overdrive; 4D at 28 km/h is 2,400 rpm at the input); the switch stays set and it goes over once slow enough. *Provisional.* | The brief: no unsafe range change. Without it the range cone would drag that shaft to 8,000 rpm at 80 km/h. |
| Wear of a gear's teeth (`GEARBOX.wear`) | none | **0.0008** a knock and **0.006** a refusal, kept per gear for the drive; a fully worn gear engages within windows up to **35 %** narrower. *Provisional.* | The brief: repeated bad engagement adds wear. No source for the rate: set so that a few clumsy shifts are not felt and a habit is. |
| Stuck in gear (`GEARBOX.dog.stuckAfter`, 2026-12-29) | told the instant the lever pulled at loaded teeth | told once it has held **0.25 s**. *Provisional.* | A moment of it, while the shafts let go, is part of a good shift: the message came on shifts done right. |
| Double-clutch time's floor | 1.0 s | **0.95 s** | 7OD to 8D is now a step of 1.160 (was 1.169), so the revs have less to fall: 0.98 s (it was 1.00). |
| Lever between planes (`shifter.ts`, 2026-12-26) | 1 to 3 or 2 to 4 in one pull stopped at the teeth | the lever goes back to the rail first, then across | A bug: the hand never came back to the rail, so the lever hung there. |
| Anti-stall (Real) | "as the car's (off by default)", not built | the car's rule with the truck's figures (`assists.ts`, `ANTI_STALL`): the clutch may not come up further below **540 rpm**, is pressed back down below **470** (faster the nearer the stall at 300), is pressed at **6 a second** when stopping in gear (brake on, accelerator off) below **590 rpm** or at a standstill, and the floor drops at **0.8 a second** once the revs recover; off by default | A clutch dumped in gear 9 from rest then slips the truck away instead of stalling, and a stop in gear leaves the clutch down. The crawl in gear 1 at idle is untouched (the idle governor holds 600 rpm). |
| 0 to 60 km/h target | 20 to 30 s "with good shifts (Helped)" | **at Real with good double-clutched shifts** (21.3 s from gear 5, 23.0 s from gear 3); Helped's 16.5 s is quicker because its assist shifts in about 0.6 s, as an automated manual does | Phase 0's estimate (20.2 s) assumed 1.2 s a shift, a driver's double clutch. The truck's power and gearing meet the target; the assist was not slowed to match it. |
| Automatic's matching (`assists.ts`) | a shift matched the gear it chose, however long it took | a target whose revs the engine cannot reach (past **2,050 rpm**, `REACH_RPM`, just under the cut; or under idle while rolling) is given up for the gear for this speed; a split still waiting for its splitter after **0.5 s** with its revs out of reach becomes a whole shift | Down the switchbacks at full accelerator the truck ran on while a 5 to 6 split waited; gear 6's revs passed the governor and the box stayed in neutral for 580 m. |
| Automatic's upshift guess | every shift guessed at 0.7 s plus the revs' fall at 1,500 rpm/s; drag from the engine's force less the truck's acceleration; landing at 1,000 to 1,350 rpm | a split alone guessed at **0.35 s** (`SPLIT_TIME`); the drag at least the slope's and the tyres'; no whole shift when the new gear's revs would fall (as the truck slows) faster than **450 rpm/s**, 90 % of what the engine falls on its friction alone near the target (`REV_FALL` 500, measured 475 to 585); on the governor the landing floor drops to **1,100 rpm** | Up the switchbacks Automatic sat in gear 3 or 4 at the governor (9 to 10 km/h), then once shifted 4 to 5 on a 10 % climb and stopped in neutral (the revs and the new gear's fell together and never met). Now it climbs them in 125 s (136 before) with no stop; the hill climb empty takes 129 s (110 before), laden 131 s (the same). |

**Added by phase 0** (provisional; the brief left them open): front dampers 8 / 20 kN·s/m (bump / rebound), front anti-roll
bars 150 kN·m/rad, Cd·A 6.0 m², spring brake torque 9 kN·m a wheel, the air tanks (60, 60, 20, 20 l), the compressor (600 l/min
at 1,800 rpm), chamber volumes, protection valve pressures, the engine's friction curve, the engine brake's growth with rpm,
the fuel map's shape, clutch heat, the dog collars' windows, propshaft give, lock window, relaxation lengths, the contact
patch spring, the ballast's place (centre 1.0 m behind the origin, a 3.0 × 2.3 m concrete block). The calculations also
assume ABS holds 90 % of the tyres' peak and a roll axis about 0.8 m up. Phases 1 to 7 measure what these assume.

**Worth knowing for later phases:**

- Empty, the bogie carries only 4,280 kg. In 8x4 on dry asphalt the empty truck can climb 32 % at most, and it spins its rear
  wheels when pulling away hard. That is realistic, and it is why 8x8 and the locks matter.
- Laden, the tilt-table estimate is 31.9°. Section 4 asks 33° only empty (42.8°), but phase 6 should report the laden figure.
- The ballast is shared by a rigid frame on three springy supports, so it loads axle 2 (7,790 kg) more than axle 1
  (7,030 kg). Every tyre stays under 4,000 kg, within a 14.00R20's rating.
- Every mode of axle and body is under 10 Hz: the 1 kHz body step needs no sub-stepping (ω·h ≤ 0.062).

### Task 13 phase 7: body, guards and lamps (2026-12-25)

| Part | Value | Why |
|---|---|---|
| Guards (`GUARDS`) | 180 kg: bull bar, stone guards, sump plate, side rails, rack; counted in the 14,200 kg | Standard fit. Taken off in the menu, their mass and contact points go too. *Provisional* masses. |
| Bumper | 380 kg, three pieces, ends raised | Approach angle at least 30° with the guards fitted (`tests/model.test.ts`). |
| Wiring | 551 kg, middle at Z −0.25 | Keeps the axle loads where they were after the parts above moved. |
| Headlamps | 1.32 m above the ground, in the band under the cab | UN R48: the dipped beam's lamp at most 1.5 m up on an off-road truck (N3G). |
| Main beams | bull bar's or roof's driving lamps, never both | UN R48: at most two pairs of main beams lit. |
| Flashers | 90 a minute | UN R48: 60 to 120. |
| Cab tunnel | 0.56 m each side of the middle, to Z 2.68 | The V6's banks (`ENGINE_LAYOUT.envelope`). |

## 4. Calculations

Written by the bench from `src/spec.ts` (`tests/bench/handCalc.ts`). The single figures are also in
[`bench/spec-figures.json`](bench/spec-figures.json).

<!-- calc:begin (written by `npm run bench -w @openteardown/titan -- spec`; do not edit by hand) -->

### Mass, centre of mass and inertia, summed from the parts table

Inertia about the centre of mass: roll about Z, pitch about X, yaw about Y; Iyz is the roll-yaw product (the principal roll axis is tipped nose down by 6.3°). Z is from the origin midway between axles 1 and 4; axle 1 is at +3.10 m. The body is the sprung mass.

|  | kg | CG Z, m | CG height, m | roll, kg·m² | pitch, kg·m² | yaw, kg·m² | Iyz, kg·m² |
|---|---|---|---|---|---|---|---|
| Sprung body, empty | 10600 | 1.212 | 1.260 | 6725 | 60141 | 60042 | 5980 |
| Sprung body, full ballast | 26600 | -0.119 | 1.821 | 20582 | 110125 | 110282 | -7182 |
| Whole truck, empty | 14200 | 0.856 | 1.087 | 9255 | 88141 | 88036 | 8542 |
| Whole truck, full ballast | 30200 | -0.127 | 1.673 | 26754 | 136499 | 133006 | -6898 |

### Static axle and wheel loads, spring and tyre deflections

Empty: the axle loads of spec.ts (the parts table gives 4960, 4960, 2140, 2140 kg with the front axles' springs preloaded to share equally, as a twin-steer design does). Ballast: shared by a rigid frame on three springy supports (axle 1, axle 2, the bogie), the bogie's spring progressive; so the ballast loads axle 2 more than axle 1.

| Ballast | axle 1, kg | axle 2, kg | axle 3, kg | axle 4, kg | sum, kg | front wheel, kN | rear wheel, kN | front spring, mm | bogie spring, mm | most tyre, mm |
|---|---|---|---|---|---|---|---|---|---|---|
| Empty | 4960 | 4960 | 2140 | 2140 | 14200 | 24.3 | 10.5 | 78 | 19 | 22 |
| Half | 6149 | 6149 | 4951 | 4951 | 22200 | 30.2 | 24.3 | 100 | 63 | 27 |
| Full | 7338 | 7338 | 7762 | 7762 | 30200 | 36.0 | 38.1 | 122 | 101 | 35 |

### Speed and tractive force in every gear

Axle ratio 5.800, rolling radius 0.58 m. Force at the tyres at 2,300 N·m (the plateau) through every mesh (1.5 % each) and three differentials (1 % each). Grades are what the engine could climb with rolling resistance 0.006; grip decides first in low gears (next table). ∞: more force than the weight.

| Gear | lever, range, split | ratio | step | overall | km/h at 1,000 | at 1,500 | at 1,800 | efficiency | force, kN | grade, empty | grade, laden |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | L low lo | 14.399 | – | 83.5 | 2.6 | 3.9 | 4.7 | 0.847 | 280 | ∞ | 288 % |
| 2 | L low hi | 12.275 | 17 % | 71.2 | 3.1 | 4.6 | 5.5 | 0.822 | 232 | ∞ | 124 % |
| 3 | 1 low lo | 8.565 | 43 % | 49.7 | 4.4 | 6.6 | 7.9 | 0.847 | 167 | ∞ | 67 % |
| 4 | 1 low hi | 7.301 | 17 % | 42.3 | 5.2 | 7.7 | 9.3 | 0.822 | 138 | 691 % | 52 % |
| 5 | 2 low lo | 6.059 | 21 % | 35.1 | 6.2 | 9.3 | 11.2 | 0.847 | 118 | 157 % | 43 % |
| 6 | 2 low hi | 5.165 | 17 % | 30.0 | 7.3 | 10.9 | 13.1 | 0.822 | 98 | 97 % | 34 % |
| 7 | 3 low lo | 4.376 | 18 % | 25.4 | 8.6 | 12.9 | 15.5 | 0.847 | 85 | 76 % | 29 % |
| 8 | 3 low hi | 3.730 | 17 % | 21.6 | 10.1 | 15.2 | 18.2 | 0.822 | 70 | 58 % | 24 % |
| 9 | 4 low lo | 3.216 | 16 % | 18.7 | 11.7 | 17.6 | 21.1 | 0.847 | 63 | 50 % | 21 % |
| 10 | 4 low hi | 2.742 | 17 % | 15.9 | 13.7 | 20.6 | 24.7 | 0.822 | 52 | 39 % | 17 % |
| 11 | 1 high lo | 2.290 | 20 % | 13.3 | 16.5 | 24.7 | 29.6 | 0.873 | 46 | 34 % | 15 % |
| 12 | 1 high hi | 1.952 | 17 % | 11.3 | 19.3 | 29.0 | 34.8 | 0.847 | 38 | 28 % | 12 % |
| 13 | 2 high lo | 1.620 | 21 % | 9.4 | 23.3 | 34.9 | 41.9 | 0.873 | 33 | 23 % | 10 % |
| 14 | 2 high hi | 1.381 | 17 % | 8.0 | 27.3 | 40.9 | 49.1 | 0.847 | 27 | 19 % | 9 % |
| 15 | 3 high lo | 1.170 | 18 % | 6.8 | 32.2 | 48.3 | 58.0 | 0.873 | 23 | 16 % | 7 % |
| 16 | 3 high hi | 0.997 | 17 % | 5.8 | 37.8 | 56.7 | 68.0 | 0.847 | 19 | 13 % | 6 % |
| 17 | 4 high lo | 0.860 | 16 % | 5.0 | 43.8 | 65.8 | 78.9 | 0.873 | 17 | 12 % | 5 % |
| 18 | 4 high hi | 0.733 | 17 % | 4.3 | 51.4 | 77.1 | 92.6 | 0.847 | 14 | 10 % | 4 % |
| R1 | R low lo | 15.072 | – | 87.4 | 2.5 | 3.8 | 4.5 | 0.834 | 289 | ∞ | 437 % |
| R2 | R low hi | 12.849 | – | 74.5 | 2.9 | 4.4 | 5.3 | 0.809 | 239 | ∞ | 135 % |
| R3 | R high lo | 4.030 | – | 23.4 | 9.4 | 14.0 | 16.8 | 0.860 | 80 | 69 % | 27 % |
| R4 | R high hi | 3.436 | – | 19.9 | 11.0 | 16.5 | 19.8 | 0.834 | 66 | 53 % | 22 % |

### Hill starts: grip against the engine in L

Grip 0.8 on dry asphalt at 24 kN a wheel, 8 % less per doubling of load; with 8x4 only the bogie drives, and its load rises on the climb by the centre of mass's height over the span between the front pair and the bogie. The engine at 2,300 N·m in L is far beyond grip: the truck starts in L on any grade it can grip. The clutch hardly warms on a start in L.

|  | grip limit | engine in L | target |
|---|---|---|---|
| Empty, 8x8 | 85 % | ∞ | 40 % |
| Empty, 8x4 | 32 % | ∞ | – |
| Full ballast, 8x8 | 78 % | 288 % | 25 % |
| Full ballast, 8x4 | 51 % | 288 % | – |
| Clutch heat, laden start in L on 25 % | 678 N·m at the clutch | 71 kJ | +3.9 °C |

### Spring brakes (axles 3 and 4) holding on a grade

9 kN·m a wheel with the chamber empty; the hold is the lesser of the brake and the bogie's grip. Facing downhill the weight moves off the bogie, so an empty truck, nose-heavy, slides first.

|  | brake alone | grip, facing uphill | grip, facing downhill | holds, uphill | holds, downhill | target up / down |
|---|---|---|---|---|---|---|
| Empty | 50 % | 33 % | 23 % | 33 % | 23 % | 25 % / 18 % |
| Full ballast | 21 % | 52 % | 31 % | 21 % | 21 % | 18 % / 18 % |

### Service brakes: 80 to 0 km/h on dry asphalt with ABS

18 kN·m a wheel at 8 bar; ABS holds about 90 % of the tyres' peak (provisional); the chamber lag (time constant 0.1 s, about 0.3 s to full) costs v × τ. Driver's reaction not counted.

|  | brake capacity | deceleration | distance | target |
|---|---|---|---|---|
| Empty | 1.78 g | 7.28 m/s² | 36.1 m | ≤ 45 m |
| Full ballast | 0.84 g | 6.70 m/s² | 39.1 m | – |

### Engine brake: the steepest downhill held at 60 km/h in gear 14 (2198 rpm) with no pedal

Retarding torque grows in proportion to rpm above 700; engine friction adds to it, and so do the driveline's losses; air drag 1000 N (Cd·A 6 m²).

|  | kW at 2,100 rpm | kW at 2198 rpm | grade held, empty | grade held, full ballast |
|---|---|---|---|---|
| Off (engine friction only) | – | 57 | 4.2 % | – |
| Stage 0 | 120 | 134 | 11.1 % | 5.5 % |
| Stage 1 | 220 | 246 | 17.0 % | 8.2 % |
| Stage 2 | 330 | 370 | 23.7 % | 11.2 % |

### Natural frequencies, and what they ask of the 1 kHz step

Springs in series with the tyres for the body; tyres and springs in parallel for the axles. ω·h is the step's share of a radian at 1 kHz: under 0.1 is comfortable for the explicit body step; nothing here needs sub-stepping. Leaf friction (5 % of the load) stiffens small movements further and is not counted.

| Mode | Hz | ω·h at 1 kHz |
|---|---|---|
| Body, empty: bounce and pitch (coupled) | 1.54 | 0.010 |
|  | 2.76 | 0.017 |
| Body, full ballast | 1.33 | 0.008 |
|  | 1.61 | 0.010 |
| Front axle hop | 9.00 | 0.057 |
| Front axle tramp (roll) | 9.64 | 0.061 |
| Rear axle hop (both together) | 8.64 | 0.054 |
| Rear axles against each other (beam pitch) | 7.66 | 0.048 |
| Rear axle tramp | 8.89 | 0.056 |

### Static rollover threshold (tilt table)

Rigid: atan(half track / CG height). Estimate: the body rolls on its springs and tyres about a roll axis near 0.8 m (roll stiffness 594 kN·m/rad for the whole truck), moving its centre of mass outwards; tyre side-wall give not counted.

|  | rigid | with body roll (estimate) | target |
|---|---|---|---|
| Empty | 43.3° | 42.5° | ≥ 33° |
| Full ballast | 31.5° | 23.2° | – |

### Angles and turning

Tyre radius 0.6 m unloaded. Breakover between axles 2 and 3 under the lowest thing there (0.62 m); between the other pairs the tyres nearly touch. The turning centre is level with the bogie's middle; the bogie's tyres scrub about it.

|  | value | brief |
|---|---|---|
| Approach angle (bumper's lower edge 0.75 m) | 30.2° | about 30° |
| Departure angle (rear crossmember 0.62 m) | 40.4° | about 40° |
| Breakover angle (axles 2 to 3) | 47.8° | about 25° |
| Axle 1 lock, inside / outside | 45° / 36.0° | 45° |
| Axle 2 lock, inside / outside (Ackermann) | 34.6° / 26.6° | about 30° |
| Handwheel turns lock to lock at 24.4:1 | 5.49 | 5.5 |
| Turning circle, kerb to kerb | 19.0 m | – |
| Turning circle, wall to wall | 20.8 m | about 22 m |

### Air: use per brake application, and filling from empty

Service circuits 60 l each, four 0.9 l chambers each; Boyle's law, the compressor stopped. Filling: 600 l/min of free air at 1800 rpm in proportion to rpm, 80 % of it at cut-out; parking opens at 6 bar in the service circuits, auxiliary at 6.5.

|  | value |
|---|---|
| Pressure drop of one full application from 8.5 bar | 0.53 bar |
| Full applications from cut-out to the low air warning (5 bar) | 9 |
| From empty at idle (600 rpm): spring brakes released (5.5 bar) | 6.9 min |
| From empty at idle: every tank at cut-out | 7.7 min |
| From empty at 1,200 rpm: spring brakes released | 3.4 min |
| From empty at 1,200 rpm: every tank at cut-out | 3.8 min |

### Crawl, acceleration, top speed, turbo lag

0 to 60 km/h: a quasi-static run, empty, 8x4 on dry asphalt; start in gear 3, full throttle to 1,800 rpm, then the highest gear that lands at 1,250 rpm or more (skipping), each shift a torque break of 1.2 s (main box) or 0.3 s (split only); torque limited by the bogie's grip with load transfer; the engine's and wheels' inertia counted; boost falls away in each torque break and builds again with the turbo's time constant.

|  | value | target |
|---|---|---|
| Crawl in gear 1 at idle (600 rpm), no slip | 1.57 km/h | 1.5 to 1.7 km/h |
| 0 to 60 km/h, empty, 8x4 (estimate) | 20.2 s, gears 3, 5, 7, 9, 11, 13, 15, 17 | 20 to 30 s |
| Engine speed at 90 km/h in gear 18 | 1750 rpm | limiter at 90 km/h |
| Power needed at 90 km/h on the flat, empty | 91 kW of 338 | – |
| Time to 90 % torque from no boost at 1,000 rpm | 1.19 s | 1 to 1.6 s |

<!-- calc:end -->

## 5. The bench

`tests/bench/` runs any module, or later the whole truck, headless under Node, faster than real time. It writes CSV and SVG
plots to [`docs/bench/`](bench/). It uses no browser and no dependency.

```
npm run bench -w @openteardown/titan              every case
npm run bench -w @openteardown/titan -- car       one case
```

- `lib/road.ts`: the roads. A point-mass vehicle with any number of driven wheels on the flat, a slope, split grip (each
  wheel its own grip) or a rolling road. Its tyres give each wheel the outside torque and stiffness that `contracts.ts`'s
  `WheelLoads` carries, so a driveline under test is joined exactly as the chassis will join it. Weight transfer is not
  modelled. Phase 6 adds the tilt table, ramps and the real island.
- `lib/plot.ts`, `lib/record.ts`: SVG line plots (one axis each, the dataviz skill's validated colours) and CSV.
- `handCalc.ts`: the calculations above. `carRunUp.ts`: the bench's proof on the car.

**Proved on the car** (phase 0 step 5). The Aster A1's own `drivetrain.ts` runs with its open differential, as the test drive
uses it, unchanged and imported. A scripted driver starts the engine, pulls away and changes up at 6,000 rpm:

- [Run-up through the gears](bench/car-runup-speed.svg): 0 to 100 km/h in about 17 s, first gear to 49 km/h.
- [Engine and gearbox input through each change](bench/car-runup-rpm.svg): the input shaft is brought to the next gear's
  speed and the engine follows as the clutch comes up.
- [Hill start on 15 %](bench/car-hill15.svg): it holds on the brake, then pulls away.
- [One front wheel on ice](bench/car-split.svg): the open differential spins the icy wheel to the limiter while the car
  creeps. Phase 3's locks must make this case climb.

**Phase 1: the engine and clutch** (`lib/powertrain.ts`, `engineBench.ts`; `npm run bench -w @openteardown/titan -- engine clutch`).
The engine and clutch sit on a dyno holding the crank at an rpm, on the gearbox's input shaft alone (neutral, with a pump
on the crank for load steps), or on a rolling road: the input shaft geared rigidly to the truck's mass through one gear's
ratio and efficiency (losses on the way out and on the way back), with grade, air drag, rolling resistance and service
brakes. Phase 2's gearbox replaces the fixed ratio.

- [Full-load torque](bench/engine-torque.svg) and [power](bench/engine-power.svg): 2,300 N·m from 1,000 to 1,400 rpm, a
  constant-power plateau of 338 kW to 1,900, then the governor's fade to nothing at 2,150.
- [Turbo spool](bench/turbo-boost.svg) and [turbo lag](bench/turbo-torque.svg): floored at 1,000 rpm, 90 % of full torque
  after 1.25 s; at 1,500 rpm after 0.65 s.
- [The governor's droop](bench/governor-droop.svg) and [a free-revving snap](bench/engine-snap.svg).
- [The engine brake's stages against rpm](bench/engine-brake-stages.svg) and [how it cuts and comes back](bench/engine-brake-cut.svg)
  when the accelerator is touched or the clutch pressed (gone within 0.1 s, back within 0.15 s).
- Descents from 60 km/h in gear 14 at each stalk position: [laden 8 % speed](bench/descent-laden-speed.svg),
  [rpm](bench/descent-laden-rpm.svg); [empty 6 % speed](bench/descent-empty-speed.svg), [rpm](bench/descent-empty-rpm.svg).
  Laden, stage 2 holds and slows to 46 km/h, stage 1 just holds 60, stage 0 and off run away. Empty, stage 0 holds.
- [Idle under a load step](bench/idle-load-step.svg): up to 500 N·m it dips and recovers; 700 N·m stalls it before the
  turbo can help.
- [Clutch heat on a laden 25 % hill start](bench/clutch-hill-heat.svg) and [the speeds](bench/clutch-hill-speeds.svg): in L
  with the hand throttle the plates warm 3 K; started in gear 4 and slipped for 10 s, 39 K.

**Phase 2: the 18-speed gearbox** (`lib/geartrain.ts`, `drivers.ts`, `gearboxBench.ts`; `npm run bench -w @openteardown/titan -- gearbox`).
The engine, clutch, lever and gearbox sit on a rolling road, with the truck's mass reflected at the output through the axle
ratio. Scripted drivers work only the pedals, the lever (where the hand pulls it), the range switch and the splitter button.
Each plot shows the engine, input shaft, mainshaft and output through one shift:

- [Double-clutched upshift, 8 to 9](bench/shift-upshift.svg): the splitter changes while the lever is in neutral, the revs
  fall onto the new gear's speed, and the engine is pulled up as the clutch comes up.
- [Blipped downshift, 9 to 8](bench/shift-downshift.svg): the blip in neutral lifts the input above the lower gear, and it
  falls onto it as the lever goes in.
- [Float shift, 12 to 13](bench/shift-float.svg): no clutch; out at zero torque, the revs brought down with the accelerator.
- [Range change, 10 to 11](bench/shift-range.svg): the cone drags the mainshaft from low to high ratio in 0.4 s while the
  lever crosses neutral.
- [Split, 13 to 14](bench/shift-split.svg): lift, the splitter leaves, the engine brake brings the revs down, and it goes in
  after 0.2 s.
- [The clumsy driver's grind, 15 to 14](bench/shift-grind.svg): no blip and the clutch held down. The collar grinds 11
  times, each knock bringing the speeds 10 % closer, before it can go in.
- [All 18 gears and back](bench/gearbox-all-gears-speed.svg) ([rpm](bench/gearbox-all-gears-rpm.svg)): 35 shifts, no
  grind; the driver's log is [gearbox-driver-log.csv](bench/gearbox-driver-log.csv).

**Phase 3: the driveline** (`lib/eightWheels.ts`, `lib/driverig.ts`, `drivelineBench.ts`; `npm run bench -w @openteardown/titan -- driveline`).
The engine, clutch, lever, gearbox and the whole driveline stand on eight wheels: either each on its own roller (a mass and a
load), or the truck as a point mass on a straight road or round a circle, on a grade, each wheel with its own grip. The bench
tyre follows its slip over the relaxation length, so a stopped tyre holds its twist (wind-up stays wound), and its carcass
is damped as the car's contact patch is. Loads are static: no weight transfer until phase 7.

- [Torque into each wheel by lock position](bench/driveline-split-wheel-torque.svg), left side on ice (grip 0.1), 10 %, and
  [how far each climbs](bench/driveline-split-climb.svg). Over time: [position 0](bench/driveline-split-p0.svg),
  [1](bench/driveline-split-p1.svg), [2](bench/driveline-split-p2.svg), [3](bench/driveline-split-p3.svg). Positions 0 and 1
  roll back; 2 climbs at 2.6 km/h on axles 3 and 4; 3 climbs at 5.5 km/h.
- [Axle 2 on ice both sides, 10 %](bench/driveline-axle-on-ice.svg): open it stays put; position 1 climbs.
- [Wheel 1L lifted](bench/driveline-lifted-wheel-torque.svg): open, it spins at 30 times the others' speed and every wheel
  gets only what it takes to spin up (the truck creeps on that); position 1, axle 1 drives nothing; position 3, all but 1L drive.
- [On rollers](bench/driveline-rollers.svg), front rollers loaded three times the rear: open, exactly 10 % to each front
  wheel and 15 % to each rear; every lock in, the share follows the load.
- [Wind-up in a 10 m circle](bench/driveline-windup.svg) with the longitudinal locks in: the steered axles run on bigger arcs,
  so the front propshafts wind back against the rear (−2,400 and +3,400 N·m). Stopped, the twist stays; switched to 0, the
  wound centre and front inter-axle locks stay in (the rear one, between two axles on one arc, carries nothing and comes
  out); rolled back a third of a metre, they let go.
- [60 s round the circle with every lock in](bench/driveline-all-locks-60s.svg): the wind-up settles where the tyres scrub
  and holds steady.
- [Locks waiting for matching speeds](bench/driveline-lock-waits.svg): asked while the ice wheels spin, the locks across
  them wait; stopped, they go in within 1.2 s; away again it climbs.
- [The front drive switch](bench/driveline-front-drive.svg), 10 % in L: held under load both ways; stopped with the clutch
  down, in within 1.5 to 1.7 s; in 8x8 the front axles take 40 %.

**Phase 4: air and brakes** (`brakesBench.ts`; `npm run bench -w @openteardown/titan -- air`). Phase 3's rig with
`{ airBrakes: true }`: the air system and the brakes join, the pedal is 0 to 1, the compressor turns with the crank, and the
gearbox, locks and clutch assist work on the auxiliary circuit. The bench tyre then sticks when a slide ends (a locked wheel
coming to rest): its slide past the force's peak becomes the stretch that gives the same force, so a stopped truck rocks
back a few centimetres instead of being pushed backwards by a slide that has ended. Phase 3's runs keep the old tyre.

- A hard stop from 80 km/h on dry asphalt, pedal floored at 0.2 s: [speed](bench/air-stop80-speed.svg): empty with ABS
  **38.2 m** in 3.3 s (target 45 m), empty with the wheels locked 44.4 m, full ballast with ABS 34.5 m. [The foot valve and
  the chambers](bench/air-stop80-chambers.svg): each chamber chases the valve with a 0.1 s lag, then ABS vents and reapplies
  each wheel on its own (72 releases). [Slip](bench/air-stop80-slip.svg): ABS keeps each wheel between 8 and 20 %, until it
  stands down under 1.5 m/s. [The service tanks](bench/air-stop80-tanks.svg) fall from 8.5 to 7.2 (front) and 6.9 (rear)
  and the compressor brings them back.
- [ABS on a split surface](bench/air-split-slip.svg), left wheels on ice, from 60 km/h: 39.5 m with ABS, the ice wheels
  turning (mean slip 0.16, against 0.98 locked); 46.5 m locked. The brakes' yaw moment peaks at 55 kN·m: the chassis steers against it in phase 7,
  where the straight line (within 0.5 m) is checked.
- A long descent, full ballast, 12 km of 10 % held at 60 km/h by the pedal: [drum temperatures](bench/air-descent-drums.svg)
  and [the pedal](bench/air-descent-pedal.svg). Service brakes alone, the drums reach **349 °C** and fade to 93 % friction,
  and the pedal creeps down from 0.118 to 0.125. With the engine brake on stage 2 the drums stay at 20 °C and the pedal is
  never touched (the truck settles at 57 km/h).
- A cold start at idle, every tank empty: [the tanks](bench/air-cold-start.svg) and [the spring brakes](bench/air-cold-start-springs.svg).
  The service circuits reach 6.0 bar at 3.9 min and parking opens, auxiliary at 5.2 min; the low air lamp goes out at 3.4 min,
  the spring brakes are off at **4.8 min**, cut-out at 8.0 min.
- [Pumping the brakes, engine off](bench/air-pump-down.svg), full applications from cut-out: 8.50, 8.07, 7.68, 7.32, 6.98,
  6.60, 6.20, 5.81, 5.46, 5.12, 4.81 bar: the low air warning after **10** applications.

## 6. Contracts between the lanes

[`src/sim/contracts.ts`](../src/sim/contracts.ts) fixes how lane A (engine, clutch, gearbox, driveline, air, brakes) meets
lane B (chassis, axles, bogie, steering, tyres), so both can work at once:

- **Chassis → driveline, every 1/4000 s:** `WheelLoads`, eight wheels' outside torque and its stiffness. This is the car's
  `WheelLoad` widened from two wheels to eight, with the same signs. Brakes and rolling resistance add theirs with
  `addFriction`, which is the car's rule (a damper of capacity / max(|ω|, 1e-4)).
- **Driveline → chassis:** every wheel's speed, each axle housing's torque reaction about the axle (`housingTorque`, about
  +X: axle wrap, the bogie's load shift; negative under drive) and about the truck's long axis (`housingRoll`, about +Z: the
  pinion's reaction; negative under drive; added by phase 3), and the gearbox and transfer case's reaction on the frame
  (`engineReaction`; phase 7 adds the crank's).
- **Controls:** one flat record of numbers per body step (pedals, the hand on the lever as a position in the gate, range,
  splitter, stalk, locks, front drive, assists), packed for replays and the bug recorder.
- **State:** one Float64Array for the whole truck. Each module reserves its slices and keeps views, so a snapshot, a replay,
  a determinism check or task 10's worker copies one buffer.
- **Time steps:** the car's. Body, axles, contacts and air at 1 kHz, driveline at 4 kHz, assists at 100 Hz.
- The ground type is imported from the car's pack for now. Phase 5 moves it to `packages/drive`.

## 7. As built (phase 12, 2026-12-25)

Every target of `TRUCK.md` section 4, measured on the truck as it is now: the bench (`npm run bench -w @openteardown/titan -- truck`,
under `perf.lock`), the tests, the fuzz and the drives (`docs/proof/drives.md`).

| Target | Asked | As built | |
|---|---|---|---|
| Engine on the bench | idle 600 ± 15 rpm; full-load torque within 2 %; cut-off 2,150 ± 25; turbo lag 1.0 to 1.6 s | idle 600.0 rpm on 2.5 l/h; 2,300 N·m from 1,000 to 1,400 rpm, 338 kW; cut-off 2,150; lag 1.25 s (phase 1, tests unchanged) | pass |
| Crawl | 1.5 to 1.7 km/h in gear 1 at idle | **1.591 km/h**, steady, no stall | pass |
| Gear engagement | nothing in over 150 rpm; a good script through all 18 with no grind; bad timing grinds or refuses | as phase 2; at Real the island drives' good hands shifted 17 to 44 times a drive with **0 knocks** | pass |
| Shift times (Real) | range 0.4 ± 0.1 s; split 0.2 ± 0.05; double clutch 0.95 to 1.8 | range 0.40 s; split 0.20 to 0.22; double clutch 0.98 to 1.73 (0.98 since the published ratios) | pass |
| 0 to 60 km/h, empty, 8x4 | 20 to 30 s with good shifts | **Real 21.3 s** (from gear 5; 23.0 from gear 3), 0 knocks, 0 refusals; Helped 16.5 s and Automatic 14.6 s are quicker (their shifts take 0.3 to 0.6 s) | pass at Real (*provisional*, the target read as Real: section 3) |
| Top speed | held at 90 km/h by the limiter | **89.15 km/h** | pass |
| Hill starts | 40 % empty in L, 8x8; 25 % laden | 40 %: 37.8 m climbed, no roll-back; 25 % laden: 41.5 m, no roll-back | pass |
| Spring brakes | hold empty 25 % up and 18 % down, laden 18 % both | creep 0.3, 0.2, 1.9, 2.1 mm | pass |
| Braking from 80 km/h, ABS | at most 45 m, within 0.5 m of the line, 0.3 s air lag | **33.07 m**, 6.7 cm off the line, chambers 0.222 s; 38.63 m without ABS | pass |
| Engine brake | laden 8 % held at 60 km/h by stage 2; empty 6 % by stage 0 | most 60.11 km/h laden, 60.07 empty (187.6 with it off) | pass |
| Static loads | within 0.5 % of the weight, each axle within 2 % | within 0.7 % of the table at every ballast (the table with the rockers: axles 1 and 2 equal) | pass |
| Articulation | 30 % kept with a wheel on a 0.5 m block; bogie share within 10 % on a 0.3 m step | **every wheel takes the 0.5 m block**: front 0.36 to 0.56 of the least other wheel's load, rear 0.58 to 0.64; bogie 2.3 % (after phase 12: the rockers, the front travel, the softer bar and the roll stop above) | pass |
| Tilt table | 33° empty | 41.2° empty | pass |
| Turning circle | 20 to 23 m; the bogie scrubs | 21.9 / 22.0 m wall to wall, the bogie scrubs | pass |
| Locks | split slope: 0 and 1 no climb, 3 climbs; wind-up in a tight circle | split slope: −120.3 / −47.1 / +34.6 / +33.1 m (0 and 1 slide back, 2 and 3 climb); steered side force 8,879 → 23,569 N with all locks, wind-up 183 → 806 | pass |
| Drops | bounce under 15 %, settled in 2 s, nothing deeper than 3 cm | bounce ≤ 12.8 %, settled ≤ 1.59 s, 0 cm (after task 13's phase 12, with the tyres' damping at 10,000 N·s/m) | pass |
| Fuzz | 10,000 km, half off road: 0 falls, launches, NaN, resets | 8 minutes at the user's word (10,000 km would take days): **41.1 km, 22.5 off road, 437 episodes: 0 falls, 0 launches, 0 NaN, 0 rescues** (the final code); an earlier run before the Automatic fix had one launch, not reproduced alone; after the front's change (`docs/fuzz/2026-12-25-front`) 40.1 km, 21.2 off road, 327 episodes: 0 falls, launches, NaN, rescues (the truck righted itself 20 times, 13 before); after the published ratios (`docs/fuzz/2026-12-29`, Helped and Automatic) 19.3 km, 10.7 off road, 101 episodes: 0 falls, launches, NaN, rescues (shorter because the machine was shared) | pass on what was driven (*provisional*: 41 km, not 10,000) |
| Same input, same drive | to the last digit | the same drive twice and a resumed drive: no difference (worker: phase 5, the join) | pass on the main thread |
| Cost | physics ≤ 1.5 ms a frame on the PC | **0.79 ms flat, 1.67 on the hill climb** at phase 12; after the looks body and the front's change 0.82 and 1.82 (measured while task 10's jobs ran on the same PC; the looks body alone read 0.84 and 1.86); with task 10's phase 8 merged in, the PC quiet under perf.lock, **0.80 flat, 1.25 on the hill climb**, and again after the assist fix 0.79 / 1.30 | **pass** (two readings on a quiet PC; the earlier misses were read with other jobs running) |
| The car | every car test passes; pictures unchanged | every car test passes; still pictures with the seam against main's World.tsx: beach identical, car, climb, forest, rocks and town within 1 level on 3 to 41 pixels (run-to-run noise) | pass |
| Tests | npm test, typecheck, build | 587 tests: 586 pass in the full run, the car's terrain timing test fails only under task 10's load and passes alone; typecheck and build pass. With task 10's phase 8 merged in: **646 pass** | pass |

**Island drives:** every road the truck fits, end to end at Real, Helped and Automatic, with no stall, rescue, sea or righting;
at Real no knock. The rock garden (the car's line, narrower than the truck) stops at 57 m of 119 at every level; the rock
crawl's easy line, fitted to the truck, is done. The island has no ford: the forest trail's mud in 8x8 stands in. Table and
what was wrong: [`proof/drives.md`](proof/drives.md).

*After task 10's phase 8 merged in* (Helped and Automatic driven again; Real not): every road as before but **town_east**, which
now stops 3 m from its end (116.9 m, 0.1 m short of "done"): the ring of posts round the square there, cylinders of 0.10 m
from 0.3 m up before, are now task 10's fitted hulls of 0.18 m down to the ground, and the truck's right front corner meets
one as the pilot brakes for the line's end. The truck stops against it as it should; the hit at 10 km/h leaves it 6 cm in
(3.5 cm while pushed after), more than the 3 cm of the bench's slow push. *Open:* end the proof's line short of the posts,
or let the pilot steer round them.

**Phones:** the truck's phone lap on the emulated phone (390 × 844 at 3x, processor 4x slower, Light, on a build): mean **30.0 ms**, 99 % within 67, worst 433 (where the lap jumps to new ground). With the physics paused for the lap the main thread is still busy about 23 ms a frame, and the physics adds about 10 ms in driving. Task 10's emulated target (mean ≤ 11 ms, p99 ≤ 20, worst ≤ 50) is **missed**: the truck's physics moves to task 10's worker at the join (phase 5), and its drawing needs a profile. The user's two phones were not waited for (TRUCK.md phase 12 notes say how they send).

**Provisional at the end:** every figure marked so in sections 3 and 4; the 0 to 60 km/h target read as Real; the anti-stall
figures; Automatic's matching and upshift figures; the phone report's copy of the car's lap (`src/ui/truckLap.ts`,
`TruckPerformance.tsx`, shared at the join).
