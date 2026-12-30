# Titan revamp: mechanisms, looks, sound, controls

Status: **planned and decided 2026-12-25 (answers in section 9), every phase built 2026-12-26 (section 8).** Tracker task 13. This is the brief for the
sessions that do the work. It lives next to `TRACKER.md`, outside git, like `TRUCK.md`. The last session copies it into the repo
(`models/vehicles/titan/docs/TRUCK_REVAMP.md`).

The user's request (2026-12-25), in four parts:

1. **Mechanisms and their 3D views.** Engine, gearbox, clutch, differentials researched and made accurate. An **Engine view on the
   truck's page showing everything from the engine to the turning wheels**. The **air brakes** made more accurate. The **steering wheel
   does not turn correctly**: fix it, and give the steering its own view.
2. **Look and feel.** The cab looks like a box: rework it, rich in detail, with crash guards if they suit it. All lights, hazards
   included, more detailed and working.
3. **Sound.** Today's is poor. Accurate, heavy diesel sound (asked for as a V8; the user then settled on a V6, 4.1). **Research what can be done and
   ask the user before building any of it.**
4. **Controls, laptop and phone.** The six-slot lever (R top left, L below it, then 1/5, 2/6, 3/7, 4/8), with range and splitter as proper
   buttons and keys. The phone layout and settings as the Aster A1's, with the new buttons added on the right. The 900° on-screen wheel and tilt
   steering.

## 0. Start here

1. Read, in this order: `TRACKER.md`; this file in full; `TRUCK.md` sections 0, 2, 3 and 4 (what the truck is and its targets) and, in section 8,
   the notes of the phase you are changing. Section 1 here says what is wrong and why; do not work it out again.
2. Set tracker task 13 to `working` with the date. One session per phase (prompts in section 10). Each phase ends in a state that could ship.
   Update section 8 as you go.
3. **Phase 10 (sound) may not start until the user has listened to the samples of phase 9 and chosen.** Everything else follows the
   standing rule: take the recommended option, mark it provisional, carry on.

Paths are relative to `models/vehicles/titan/` unless they start with `packages/`, `apps/` or `models/`.

**Branches and worktrees.** As `TRUCK.md` section 0: each phase on a `feature/titan-…` branch from the latest `origin/truck` (4541dcc or later,
which has everything up to the join), its pull request into `truck`. **Never a pull request into `main`** unless the user names `main`.
Lane A (code) works in `mod 2/OpenTeardown-truck-core`, ports 5497 to 5499; lane B (Blender) in `mod 2/OpenTeardown-truck`, ports 5397 to 5399.
On this laptop Vite listens on `::1` unless given `--host 127.0.0.1`, which the capture scripts need.

**Blender.** Only the `blender-truck` tools (port 9877) with `blender/truck.blend`. It was not reachable on 2026-12-25: the user has to open that
window and start its server. If it cannot be reached, say so once, build headless and carry on.

### Must not change

- **The Aster A1.** Its tests pass, its recordings play back to the last digit, its pictures are the same. Where the truck takes over its
  controls, the shared part is moved, not altered.
- **The island**, its roads and `world/export`.
- **No gear engages because a button said so** (`TRUCK.md` 3.3). New buttons only do what a driver's hand does.
- **Drawn = felt.** New guards, bumpers and steps that can touch the ground or a rock are in the contact outline and the mass table too.
- **No 3D code in `src/sim/`. No allocation in a physics step. Same input, same drive.**
- **Nothing copied from the reference pictures** (`mod 2/truck reference/`) or from a real maker: no names, badges, lettering or exact shapes.

What **may** change here, unlike in task 12: the truck's own figures (brakes, steering, masses; the engine keeps its pull, 4.1). Each change goes in `spec.ts`, old and
new in section 8, and the targets of `TRUCK.md` section 4 are run again.

### The user's standing rules

- Never mention the AI assistant in commits, pull requests or GitHub comments. Commit, push and deploy only when the user says so.
- Don't wait for answers, except where this file says to ask (sound). Mark provisional choices here.
- Work live in the user's truck Blender in small visible steps, drafts in `Draft_<name>`, saving after each piece.
- Truck fuzz runs under 10 minutes; timing runs 10 minutes at most; hold `perf.lock` only while running.
- Update this file and the tracker as work happens. No personal details in any request to an outside service.
- Look at your pictures at full size, and drive it.

## 1. What is wrong today

Checked on 2026-12-25 in the code, the model and the running page. Pictures: `truck-revamp/before/`.

### 1a. Mechanisms

| Found | Evidence | Cause |
|---|---|---|
| **The steering wheel tumbles instead of turning** | The rim's face is 89.8° away from the axis it is turned about (measured from `model.glb`) | `truckPose.ts` turns it about its local Z. That is the column's axis in Blender; the export turns Z-up into Y-up, so in the game it is **local Y**. The note in the model says Z too |
| **The drag links come off their ball joints** | At full left lock the first is about 26 cm too short and the second 22 cm; at full right 12 cm. The tie rods are out by 6 and 17 mm | The pitman arm is turned by a fixed 0.8 of the wheel's angle, not by the linkage's own geometry. Links are aimed, never solved |
| **There is no engine inside the engine** | `Engine` holds a block, two manifolds, fan, flywheel, turbo, compressor and pump. No crankshaft, pistons, rods, valves or injectors | The plain model never had them. There is no Engine view |
| **The gearbox drawn is not the one simulated** | Drawn: one countershaft, splitter at the input, planetary range. Simulated: main box, then range, then splitter | The simulation has the order of a Fuller-type 18-speed (which is what this lever pattern belongs to). The drawing is a different, European layout |
| **Some speeds inside it are invented** | Planets at 1.6 times, reverse idler at 1.2 times, in `truckPose.ts` | Stand-ins |
| **The axles are empty** | Only pinions and housings. No crown wheels, spider gears, half shafts or hub gears | Same |
| **The air view is four tanks, eight drums and a floating pedal** | `before/air.png` | No dryer, valves, pipes, chambers with rods, slack adjusters, cams or shoes in the view |
| **The brakes' delay is one number** | A 0.1 s lag per wheel in `brakes.ts` | Foot valve, relays and pipes are not modelled. (Compressor, governor, four circuits and spring brakes are, and are sound) |

### 1b. Looks

- **A box:** upright flat sides, a flat windscreen, one corner radius all round, no wheel arch, no door depth, a grille cut into a flat panel.
- **No surface detail:** 28 plain materials and **no textures at all**.
- **Inside:** the dash is one grey slab with six loose dials, a bar across the driver's view and blank black pads (`before/cab.png`).
- **Lamps:** two headlamp boxes, four indicators, two tail lamps, two reversing lamps, one beacon. No position, marker, side marker, fog, brake or
  roof lamps of their own. Indicators and hazards do blink, but on four small lamps, and are hidden behind Switches.

### 1c. Sound

- **It is a straight six.** `spec.ts` has 12.8 l firing evenly every 120°. The user had taken it for a V8; it becomes a V6 (decision 1).
- **Why it sounds thin** (the voice run offline, outside mix): at idle 36 % of its energy is at 15 to 60 Hz, which phone and laptop
  speakers hardly play; only **5 % is at 150 to 400 Hz**, where small speakers give weight; half is above 400 Hz. So what is left to
  hear is the rattle. *The figures are measured; that this is what the user dislikes is the likely reading, to be settled in phase 9.*
- Nobody listened to it before it shipped (`TRUCK.md`, phase 10 notes). It is mono, and the hisses and clunks are filtered noise.

### 1d. Controls

- Range and splitter are two labels about 13 px high on the moving knob. The keys (Z and X) exist but nothing shows them.
- The gate always reads 1/5, 2/6…: it never says which is live. The gear is shown as 1 to 18, not as drivers say it (LL, LH, 1L, 1H…).
- The phone steers with a slider. The A1's 900° wheel and tilt steering, its bar, pedals and settings pages were not carried over.
- The same keys do different things in the two vehicles (H is headlamps in the A1, horn in the truck).

**What already works.** The user's own examples were run through the simulation at Real:

| Asked for | Today |
|---|---|
| In L low, press split without the clutch, ease the accelerator: L high | **Works.** Pressed at full accelerator it waits; it goes over 0.33 s after the accelerator lifts (0.43 s from 1L to 1H) |
| Clutch down, press range: 1 to 4 become 5 to 8 | **Half.** The switch is remembered, but the box changes only once the lever passes neutral (then 1/5 gives 5th). The screen barely shows it. See decision 3 |

## 2. What it costs today

| | Now | Budget for this task (*provisional*) |
|---|---|---|
| Triangles, whole truck | 247,120 | 300,000 near, 120,000 on phones (a simpler far copy) |
| Inside parts (engine, gearbox, transfer case, air tanks today) | 28,764, always loaded | up to 350,000 in a **separate file, loaded only by the views that show it** |
| Meshes, materials, textures | 221, 28, 0 | 260 driven, 36, at most 12 MB of compressed textures on a PC, 4 MB on phones |
| `model.glb` | 4.9 MB | 6 MB, plus up to 5 MB of insides on demand |
| Engine voice, on the audio thread | 49 ms per second of sound | 90 ms on a PC, 60 ms on phones |
| Physics, a frame | 1.67 ms on the hill climb | no higher |

## 3. Targets and how to check them

| | Target |
|---|---|
| **Steering wheel** | Its axis within 0.5° of the column, turning left when the truck steers left. A test reads the model, so a new export cannot break it again |
| **Linkage** | Every link end within 1 mm of its ball at 41 steering positions, with the axles level and twisted. The road wheels keep within 0.5° of today's angles |
| **Engine** | Each piston where the crank and rod put it (1e-6 m); valves and firing at their angles for the firing order; one crank for the drawing, the physics and the sound |
| **Gears** | Whole tooth counts giving every one of the 18 ratios within 1.5 % of `spec.ts`; meshing teeth at the same speed; collars, forks and shift rails agree with the simulation at every step of a run from LL to 8H |
| **Driveline** | Crown wheel, spider gears, half shafts and hub gears turn at the solver's speeds: with one wheel on ice the spiders spin, with the lock in they stop |
| **Air** | 0.3 s ± 0.05 to full braking, now from the valves; every braking target of `TRUCK.md` section 4 still passes; air used by a stop equals the air the chambers took, within 1 % |
| **Looks** | Before and after from the same 8 cameras, judged by the user. No part through another (`build.check()`); approach angle at least 30° with the guard on |
| **Lamps** | Every lamp in the table of 4.6 lights from its own switch, on the truck and in the cab. Hazards work with the key off. All indicators in step |
| **Sound** | The user chooses it. In numbers: at least 25 % of its energy between 100 and 400 Hz at idle and full load outside; the V6's uneven 90° and 150° beat present; no clicks over a full run through the gears |
| **Controls** | Everything on a phone at least 44 px, nothing overlapping at 568x320, 667x375, 740x360, 844x390 and 932x430. LL to 8H and back at Real on a phone with two thumbs |
| **Everything else** | All tests, typecheck and build pass; the A1 unchanged; an 8 minute fuzz with no falls, launches or NaN |

## 4. Design decisions

Decisions 1 and 3, the guards (4.5) and the way the sound is made (4.8) were settled by the user on 2026-12-25 (section 9). The rest is recommended,
provisional until the user says otherwise.

### 4.1 Decision 1: the engine becomes a V6 (decided by the user)

The user chose a V6 over the V8 first proposed ("v6 is enough", 2026-12-25). A 90° diesel V6, four valves a cylinder, one turbo between the banks
fed by each bank separately. **The truck drives exactly as now:** only the engine's layout changes, not its pull.

| | Straight six (now) | V6 (decided) |
|---|---|---|
| Displacement | 12.8 l | 12.8 l, 132 x 156 mm |
| Torque, power | 2,300 N·m from 1,000 to 1,400 rpm; 338 kW (460 hp) | The same |
| Firing order | 1-5-3-6-2-4, every 120° | 1-4-2-5-3-6, at gaps of 90° and 150° in turn (cylinders 1 to 3 on one bank, 4 to 6 on the other) |
| Crank | Six throws | Three throws 120° apart, two rods on each |
| Clutch, turbo, engine brake figures | | The same. The engine brake's first stage (three cylinders) is one bank |

- **It is a true size for a truck V6.** The Mercedes-Benz OM 501 LA is a 90° V6 of 11.95 l (130 x 150 mm) giving up to 350 kW and 2,300 N·m [1].
  The Titan stays fictional: nothing of its shape or name is copied.
- **How it will sound:** a V6, not a V8. Two rods share each crank throw, so the cylinders fire in pairs, 90° then 150° apart [2]. That gives a rougher,
  deeper growl than the even straight six, with a beat at half the firing rate (15 Hz at idle, 45 Hz at 1,800 rpm). The firing order and gaps
  were worked out from the crank's geometry; the real engine's own order was not confirmed.
- **Fit:** the maker's sister engines show the change: the V6 is 1.05 m long and 0.99 m wide, the straight six of the same class 1.48 m and 0.75 m [11].
  So it is shorter but wider, and its heads sit above the frame rails: the tunnel is shaped for that (4.5).
- **Mass:** the table's 1,450 kg (with all its ancillaries) and its centre are kept, so the handling stays proven. If the block-out shows the centre
  must move by more than 5 cm, change the table and run the targets again.

### 4.2 Decision 2: draw the gearbox that is simulated

A Fuller-type 18-speed, which has this exact lever pattern and nearly these ratios:

- **Front box:** input shaft, **two countershafts** either side of a floating mainshaft, gears for L, 1, 2, 3, 4 and R, three sliding collars (R/L, 1/2,
  3/4) on three shift rails, each with its fork. No synchronisers.
- **Back box:** two shorter countershafts; the **range** collar with its synchroniser and air cylinder; the **splitter** collar and its cylinder.
- Clutch: twin plates, pressure plate, diaphragm spring, release bearing and fork, the air servo on the pedal's line, the clutch brake.
- The physics keeps its shafts and order. To check in phase 3: the splitter is modelled with a small friction cone, while a real one is thought to
  be a plain toothed collar. If so, take the cone away and let the revs crossing do the work.
- **Source gap:** Eaton's own manuals (TRSM-0670 service, TRDR-0670 driver) refuse automated download, so the details above are from general knowledge
  and secondary guides [3][4]. The user can open them in a browser [5][6]; phase 3 checks the drawing against them if they are saved in
  `truck-revamp/manuals/`.

### 4.3 Decision 3: what range and split do (decided by the user)

| Control | What happens |
|---|---|
| **Split** | Press any time. It waits (the button pulses), then goes over when the accelerator eases or the clutch dips. L low to L high and back, and every other gear. As now, but visible |
| **Range** | Press any time. **The gate changes at once from 1 2 3 4 to 5 6 7 8.** The box itself changes as the lever passes neutral, in 0.4 s |
| **Range with the clutch down, in gear** | The same. So from 4: clutch, Range, pull the lever out and into 1/5: 5th |

Why the gear in use does not itself jump from 4 to 8: a real box cannot do it (the range moves only as the lever passes neutral [3][4]), and it
would be no use. Range is a 3.73 to 1 step, so 4 to 8 at 1,800 rpm drops the engine to about 480, under idle; 8 to 4 at idle spins it to about
2,240, over its limit. 4 to 5 is the change a driver makes. At **Helped**, Range with the clutch down in 4 will also move the lever to
neutral for you, ready for 5.

Gear names everywhere: **LL, LH, 1L, 1H … 8L, 8H, RL, RH**. The number 1 to 18 stays in Readouts.

### 4.4 Decision 4: the views on the truck's page

`Test drive | Engine · Gearbox · Driveline | Steering · Suspension · Air | Lights`

- **Engine** (new, first): **from the engine to the turning wheels**, as the A1's Engine view. The whole line see-through, on rollers, worked by the
  clutch, gate, range, split, accelerator, brake and engine brake. Close looks: the whole line, cylinders, valves and injection, turbo and gas flow, engine
  brake, clutch, front box, back box, transfer case, an axle's differential, a hub. **The path the torque takes is lit** from flywheel to
  wheels and changes with the gear. Slow motion to 1/50.
- **Steering** (new): wheel, column and joints; the **steering box cut open** (worm, balls, piston rack, sector shaft, torsion bar and valve); pump,
  reservoir, hoses coloured by pressure; pitman arm, both drag links, relay lever, knuckles, tie rods. Readouts: turns, each wheel's angle, oil
  pressure, turning circle.
- **Air and brakes** (rebuilt), in the order the air goes: compressor, dryer and governor, four-circuit protection valve, tanks, two-part foot valve,
  relay valves, ABS valves, chambers, push rods, slack adjusters, cams, shoes and drums; the hand valve and spring brakes beside it. Pipes
  coloured by circuit, brighter with pressure. One wheel can be opened up. A "leak" switch per circuit shows what the protection valve is for.
- **Lights** (new): every lamp with its switch, by day or night, as the A1's.
- Gearbox, Driveline and Suspension stay, with the new insides.

### 4.5 Decision 5: the looks

A modern heavy off-road cab-over in its own design (reference pictures for kind and proportions only).

- **Shape:** windscreen raked and curved, sides leaning in towards the roof, a crowned roof with a visor, corner air deflectors, doors with real depth,
  shut lines, handles and steps, a proper wheel arch, a layered nose: grille, lamp units, steel bumper in three pieces. A wider engine tunnel for the V6's two heads.
- **Guards: fitted as standard (decided by the user),** with a switch to take them off: a tubular **bull bar** with two driving lamps, lamp stone guards, a sump guard, side
  guard rails between the axles, a rack behind the cab guarding the rear window and spare wheel. They count in the mass and the contact outline.
- **Chassis:** air and electric lines along the rails, tank straps, battery cover, catwalk, exhaust heat shield, mudflaps, tow points, bolts where they show.
- **Surfaces:** the first textures: paint with fine flake, cast and brushed metal, rubber, moulded plastic, seat cloth, small warning decals of our own.
  Paint picker as the A1's. Road dirt as an option if the budget allows (cut first).
- **Inside:** a wraparound dash facing the driver, a live instrument cluster (revs with green band, speed, two air needles, gear, tell-tales), working
  switches that match their functions, air-sprung seats, the lever with range and split on its knob, pedals, stalks, sun visors, a bunk shelf.

### 4.6 Decision 6: the lamps

| Lamp | Place | Switch |
|---|---|---|
| Position, dipped, main (separate reflectors and bulbs behind clear glass) | Front units | Headlamp switch: Auto, Off, Side, Dipped; main beam and flash |
| Driving lamps | Bull bar; roof bar | With main beam, own switch |
| Front fog | Bumper | Own switch |
| Indicators and **hazards** | Front units, both sides, rear | Stalk; red triangle button; relay tick in the cab |
| Marker lamps | Roof front, rear outer edges; amber along the sides, blinking with the indicators | With position |
| Tail, brake, rear fog, reversing, number plate | Rear units | Pedal, gear, switch |
| Work lamp, two beacons | Behind the cab, roof | Own switches |
| Cab lamp, dash lighting, tell-tales | Cab | Own switch; with position |

The headlamps throw a real beam on the road through the island's existing light, from the truck's own lamp height. Indicators 90 flashes a minute, as the
A1's. The number and kind of lamps follow the usual European truck set; phase 7 checks it against UN Regulation 48.

### 4.7 Decision 7: controls

**Phone, as the A1's, new buttons on the right:**

```
 [x][set]      [ ◀  42 km/h  5L  1,450 rpm  ▶ ]      [engine][lamps][hazard][camera][replay][reset]

 +------+                                        [ RANGE ]  R   1   3
 |clutch|   (  900° wheel  )                     [ LO/HI ]  |---+---|     +-----------------+
 |      |   (              )                     [ SPLIT ]  L   2   4     | brake | accel.  |
 +------+                                        [  L/H  ]  [park][eng.br] +-----------------+
   left thumb                                                     right thumb
```

- **Wheel or tilt**, chosen in Settings and on the first-run card, exactly as the A1's (centre, reverse tilt, winding back). In tilt the clutch has the
  left thumb to itself.
- **900° on the screen is full lock to full lock.** The truck's real wheel turns 5.5 times (1,980°), so the wheel in the cab turns 2.2 times
  as far as the one under the thumb. Setting "Real turns" makes them one to one.
- **RANGE** and **SPLIT:** two buttons of at least 48 px beside the gate, lit for the side they are on and pulsing while they wait. The gate shows only
  the live numbers: 1 2 3 4, or 5 6 7 8.
- One thumb can do a split: lift off, tap Split, back on.
- Locks, front drive, hand throttle and beacons in one tray button. **Settings: the A1's five pages** (Driving, Camera, World, Display and sound, Controls)
  with the truck's rows added.
- The A1's parts (wheel, tilt, clutch, pedals, bar, settings rows) move to a shared place in `packages/`, not copied a second time.

**Laptop.** Same keys as the A1 wherever both have the control. Every key can be changed. On the laptop the gate also gets the two big buttons.

| Keys | Control |
|---|---|
| W S, Shift, A D, I, E Q | Accelerator, brake, clutch, steer, engine, gear up and down (as the A1) |
| 1 2 3 4, 5, R, N | Lever to 1/5, 2/6, 3/7, 4/8; L; reverse; neutral |
| **Z** and **X** | **Range** and **Split** (as now, beside Shift; shown on the buttons) |
| Space | Parking (spring) brakes: tap |
| H, F, G, K, comma, full stop | Headlamps, main beam, flash, **hazards**, indicators (as the A1; several change) |
| B and V, C | Engine brake up a stage; cameras (as the A1) |
| J, O, U, Y | Locks, front drive, beacons, horn |
| M, L, T, P, Backspace, Home | Sound, replay, slow motion, pause, reset, yard |
| ] [ | Hand throttle |

### 4.8 Sound: way C chosen; samples still to be heard

**The user chose C on 2026-12-25: a calculated engine with short real recordings around it.** That settles the method, not the sound: the game's sound is
not touched until the user has heard the samples of phase 9 and picked one. What was on offer:

| | A. Better physical model | B. Recorded engine | **C. Both (chosen)** |
|---|---|---|---|
| How | The engine's voice stays calculated from the crank. Now a V6: two banks with their own pipes, uneven beats, diesel knock at each injection, turbo, silencer, cab body | Real recordings at many revs, on and off load, blended | A for the engine, tuned against real recordings; short real recordings for air hisses, clunks, starter and cab rattles |
| Sounds real | Good, if well tuned | Best, if the recordings are good | Very good |
| Follows revs, load, slow motion, engine brake | Exactly | Only what was recorded | Exactly |
| Download | None | About 3 to 8 MB | Under 1 MB |
| Catch | Takes tuning by ear | Needs a clean set of a like engine that we may publish | A little more work |

- **On recordings.** C needs only short ones: air hisses, clunks, starter, cab rattles. Each must have a licence that allows a public website (CC0 or CC BY
  first), noted in `CREDITS.md`; none has been picked yet: phase 9 finds them. For tuning the engine by ear, phase 9 looks for a truck V6. The best free
  engine recording found so far is a 12.8 l Deutz **V8** [7]: non-commercial, only starting, idle and a little throttle, so it may be listened to for
  diesel character, not shipped and not matched beat for beat. A recording by the user of a real truck would still help.
- **Making it heavy on a phone.** Low notes cannot come out of a phone, but the ear hears a low note when its overtones are there. So the weight is
  built between 100 and 400 Hz, with gentle overdrive, and full lows for headphones and speakers.
- **What else is heard:** turbo whistle and flutter, the engine brake's bark, gear whine by gear, driveline clunk on taking up drive, air dryer
  spit, brake release, chamber hiss, indicator tick, cab creak; each placed left, right, near or far.
- Published work backs the method: one tone per half turn of the crank, with noise and pipe echoes [8]; an open, MIT-licensed
  browser version of a physical engine model exists [9].

**The listening test (phase 9):** a private page playing the same six moments (idle, a blip, pulling away in 1L, full load from 1,000 to 1,800 rpm, an
upshift, engine brake downhill), outside and in the cab, for today's sound and two or three new recipes, with sliders for rumble, knock,
turbo and air. The user picks and says what is wrong. Only then phase 10.

## 5. The work

| Phase | Lane | What |
|---|---|---|
| 0 | A | Baseline |
| 1 | A | Quick fixes everyone sees |
| 2 | A | The V6: crank, firing and fit |
| 3 | B | Insides: engine, clutch, gearbox |
| 4 | B | Insides: transfer case, axles, hubs, steering box, air parts |
| 5 | A | Engine view (after 3 and 4) and Steering view |
| 6 | A | Air and brakes: valves and view (after 4) |
| 7 | B | The new body, guards and lamps (after 3 and 4, same files) |
| 8 | A | Controls: phone and laptop (after 1) |
| 9 | A | **Sound samples, then stop and ask** (after 2) |
| 10 | A | Sound, as chosen |
| 11 | B | The cab inside (after 7) |
| 12 | – | Proof |

**Running in parallel: two sessions at most, one per lane.** Phases 0 and 1 go first, alone: both touch the model's build script and `model.glb`.

| Step | Lane A (code) | Lane B (Blender) |
|---|---|---|
| 1 | 0, then 1 | nothing |
| 2 | 2, then 9 (the user listens early), then 8 | 4, then 3 (3 needs the V6 layout of phase 2) |
| 3 | 6 (needs 4), then 5 (needs 3 and 4) | 7, then 11 |
| 4 | 10, once the user has chosen a sound | nothing |
| 5 | 12, alone | nothing |

- **No lock for ordinary work.** Each lane has its own worktree, branch and ports.
- **`perf.lock`** (next to `TRACKER.md`, shared with task 10) only for timing and fuzz runs: take it, one run of about 10 minutes, free it.
- **One owner for what cannot be merged:** after phase 1 only lane B edits `blender/` and exports `model.glb`; lane A owns `src/sim/` and `spec.ts`. When a phase needs the
  other lane's files (phase 7's masses and contact outline), it writes the request in section 8.
- **A phase that needs another starts only once that one is merged into `truck`,** and branches from there.
- Phase 8 moves the A1's controls into `packages/`: not while a task 10 session is editing the same files.

**Phase 0: baseline.** Take the 8 comparison pictures and the timing figures. Split the model's build so the insides
export to their own file, with nothing visibly changed.

**Phase 1: quick fixes.** The steering wheel's axis, corrected in the build's export and read from there by `truckPose.ts`, with the test of section 3; every
other rig with a turned origin checked the same way. The steering linkage solved, not guessed. Big Range and Split buttons; the gate showing live numbers;
gear names. *Ships as:* the first visible improvement.

**Phase 2: the V6.** Its layout in `spec.ts` (bore, stroke, bank angle, crank throws, firing angles), one table that the drawing, the physics and the sound all read.
Crank angle becomes part of the truck's state. The torque, turbo, clutch and engine brake figures stay, so a recorded drive plays back the same before and
after. Block the engine out with plain boxes and check it clears the cab, rails, axle 1 and steering. The words "straight six" go from `SPEC.md`, the
code's notes and the page. The running sound keeps its six until phase 10.

**Phase 3: engine, clutch, gearbox insides.** The straight six drawn today is replaced by the V6, outside and in: crank with counterweights, rods, pistons, liners, cam and pushrods, rockers, valves, injectors and rail, gear train,
turbo with wheels, both exhaust banks, intercooler pipes, oil sump and pump. The clutch and gearbox of 4.2. Tooth counts chosen by a small script and
tested. Everything a named, rigged node.

**Phase 4: the rest of the insides.** Transfer case gears and centre differential; for each axle the pinion, crown wheel, spider gears, side gears, lock collar,
half shafts and hub reduction; steering box and pump; dryer, valves, pipes, chambers with rods, slack adjusters, cams, shoes.

**Phase 5: Engine and Steering views** (4.4). The poser drives every new part from the simulation, no invented speeds. Steering gets a simple hydraulic
model: assist pressure from the load at the tyres, less flow at idle, heavy with the engine off.

**Phase 6: air and brakes.** Foot valve in two parts, relay valves, ABS valves and pipes as volumes and openings in `brakes.ts` and `air.ts`, replacing the
single lag; rod stroke, slack and cam angle; the new view. The braking targets run again.

**Phase 7: body, guards, lamps** (4.5, 4.6). Draft the shape first as a plain clay model in the user's Blender, with pictures from three sides, before any detail.
Then panels, nose, guards, chassis, textures, lamps and the Lights view. Contact outline and masses written again; clearance check.

**Phase 8: controls** (4.7). Move the A1's touch parts and settings rows to the shared place with the A1's pictures and tests unchanged; build the
truck's layout on them; keys; first-run card; pad. Tested with several simulated fingers at all five sizes.

**Phase 9: sound samples** (4.8). No change to the game. **Stop and ask.**

**Phase 10: sound,** as chosen, in the test drive and quietly in the Engine view. Licences of anything recorded go in `CREDITS.md`.

**Phase 11: the cab inside** (4.5), its live cluster and tell-tales.

**Phase 12: proof.** Every target in section 3, an 8 minute fuzz, drives at Real, Helped and Automatic, a phone lap, before and after pictures, the
players' guide, this file copied into the repo.

## 6. Risks

| Risk | What to do |
|---|---|
| The V6, wider than the six, does not fit under the cab or between the steering parts | Block it out in phase 2 with plain boxes and run the clearance check before drawing anything |
| The insides make phones slow | Separate file, loaded only by the views; test on the built-in chip after phase 3 |
| Changed brakes or masses break a proven target | Bench before and after each change; old figures kept in section 8 |
| Moving the A1's controls changes the A1 | Move first, with no other change, and compare its pictures and tests |
| The sound is tuned to numbers, not ears | The user's ears decide, twice: samples, then in the game |
| Too much on a phone screen | Range, Split, engine brake and park stay out; the rest goes in the tray |
| Two lanes edit the model's build script | Lane B alone owns `blender/`; lane A asks for a node by writing it in section 8 |

## 7. Not in this task

A trailer, a flatbed body, new roads, damage, and any pull request into `main`.

## 8. Progress

| Phase | Status | Notes |
|---|---|---|
| Plan | **done 2026-12-25** | Section 1 measured on `ba56509` (`feature/drive-core`, merged into `truck` as #57). Nothing in the repo changed |
| Answers | **done 2026-12-25** | The user's four answers written through this file: V6, sound C, range as recommended, guards as standard |
| 0 Baseline | **done 2026-12-25, merged (#59)** | On `feature/titan-revamp-base` (from 4541dcc) in `mod 2/OpenTeardown-truck-core`. Notes below |
| 1 Quick fixes | **done 2026-12-25, merged (#59)** | Same branch |
| 2 The V6 | **done 2026-12-25, merged (#59)** | Same branch. The layout, crank and fit; the drawing is still the six until phase 3, the sound until phase 10 |
| 3, 4 Insides | **done 2026-12-25, merged (#60)** | On `feature/titan-insides`. Notes below |
| 5 Engine and Steering views | **done 2026-12-25, merged (#61)** | On `feature/titan-views`, on top of the branch above. Notes below |
| 6 Air and brakes | **done 2026-12-25, merged (#62)** | On `feature/titan-air`, on top of the branch above. Notes below |
| 7 Body, lamps, guards | **done 2026-12-25, merged (#63)** | On `feature/titan-body`, on top of the branch above. Notes below |
| 8 Controls | **done 2026-12-25, merged (#64)** | On `feature/titan-controls`, on top of the branch above. Notes below |
| 9 Sound samples | **done 2026-12-25, merged (#65); the user picked D on 2026-12-26** | On `feature/titan-sound-samples`, on top of phase 8. Listening page: `truck-revamp/sound/listen.html` (double-click), and as a private artifact "Titan sound test" for the phone. Notes below |
| 11 The cab inside | **done 2026-12-25, merged (#66)** | On `feature/titan-cab-inside`, on top of phase 9. Notes below |
| 12 Proof | **done 2026-12-26, merged (#67)** | On `feature/titan-proof`, on top of phase 11. Every target but the sound's (phase 10). Notes below |
| 10 Sound | **done 2026-12-26, in a pull request into `truck`** | On `feature/titan-sound` from `origin/truck` 4c03bcb, in `mod 2/OpenTeardown-truck-core`. Notes below |

### Phases 0 to 2 notes (2026-12-25)

**Phase 0.** Pictures: `truck-revamp/before/cameras/`. The insides are in `insides.glb` (563 KB), fetched only when a view or an opened part shows them
(`ModelPack.insides`); `model.glb` went from 4.90 to 4.38 MB. Timing on the built-in chip, 1280x720, before and after: chase camera 6.5 and 6.7 ms a
frame, gearbox camera 8.6 and 8.2, ready to drive in 13.5 and 13.7 s, a physics step 43.1 and 43.6 µs: no change.

**Phase 1.**
- Steering wheel: its axis is read from the model. Linkage: `src/sim/linkage.ts`, joints in spec `LINKAGE`, mirrored in `build.py`; `tests/linkage.test.ts`
  poses the exported model at 41 positions x 8 axle places. Wheels drawn within 0.4° of felt.
- **Provisional:** the relay link stretches by up to 5 mm level and 2 cm at full travel, instead of steering axle 2 as the axles move (bump steer), which the physics
  leaves out. **For phase 4:** the kingpins sit near the wheels' middle planes, so the tie rod arms pass inside the wheels.
- `build.check()` now tests the steering rods too. The tie rods moved, so `contactPoints.ts` was written again (0 falls or launches in a 4 minute fuzz).
- Range and Split: two buttons of 48 px or more beside the gate (above it under 640 px wide), lit for their side, pulsing while they wait. The gate reads 1 to 4 or 5 to 8
  at once. At Helped, Range with the clutch down in 1 to 8 takes the lever to neutral.
- Gears read LL, LH, 1L … 8H, RL, RH; the two high-range reverses are **R2L, R2H** (provisional names).
- Phones at the five sizes and upright: nothing overlaps among the controls, all at least 44 px. **For phase 8:** at 568 px wide the dashboard's lamps still run under the camera buttons.

**Phase 2.**
- `src/sim/crank.ts`: cylinders, throws, firing (0, 90, 240, 330, 480, 570°), pistons and rods. The crank's angle is in the engine's state. Four scripted drives give
  the same numbers to the last digit before and after.
- The drawing's shafts turned against the physics' crank, and each propshaft's halves against each other: both fixed, all turn clockwise seen from the front.
- Fit: spec `ENGINE_LAYOUT.envelope`, eleven boxes with a first estimate of their masses (`tests/enginefit.test.ts`). Clear of rails, front axle and steering at every angle;
  the closest is the left intake to the relay lever, 2 to 3 cm. The mass table stays: the engine's centre is within 5 cm.
- **For phase 3:** the block's rear face goes from Z 1.78 to **2.03** (to keep the weight where it was), so the clutch housing grows 25 cm or the gearbox comes forward. The fan
  stays at the radiator, 20 cm ahead of the engine: a longer hub, or a hydraulic motor in the shroud.
- **For phase 7:** the tunnel needs 0.52 m each side of the middle up to 1.69 m high, from the cab's back wall (Z 2.39) to Z 2.60. The crossmember at Z 2.0 to 2.3, the exhaust pipe and
  the spare wheel's carrier are in the V6's way.
- **Until phase 3 the page says V6 while the drawing shows a straight six:** do not let this branch reach `main` before then.

### Phases 3 and 4 notes (2026-12-25)

- New build files: `gears.py` (involute-like spur, ring and bevel gears cut in phase, so pairs mesh at rest), `powertrain.py` (V6, clutch, gearbox), `driveparts.py` (transfer
  case, axles, hubs, brakes, steering box, air), `pack.py` (smaller files: normals in bytes, no unused texture coordinates).
- Sizes: `model.glb` 3.4 MB, 250,088 triangles, 195 meshes; `insides.glb` 4.7 MB, 221,476 triangles, 326 meshes, fetched only by the views that open a casing.
- Every turning part names its shafts (`by`, `turns`); `src/scene/trains.ts` works their angles out from the wheels back, so nothing slips or drifts.
- `tests/insides.test.ts`: 22 ratios within 1.5 % (worst 1.27), 20 meshing pairs, planets, pistons to 1e-6 m, valves clear of pistons, a spider that turns on ice and stands locked.
- Kingpins still sit near the wheels' middle planes: the tie rod arms pass inside the wheels (*provisional*, needs new steering geometry in the simulation).
- Slack adjusters, relay and ABS valves are drawn from general knowledge, not a maker's drawing.
- **For phase 7:** the spare wheel's carrier still stands in the V6's space.

**A trap on this laptop:** built from a terminal whose folder is `c:\...` (small c), Vite puts two copies of React in the site and it does not start. Build from `C:\...`. One preview server per worktree.

### Phase 5 notes (2026-12-25)

- **Engine view:** the whole line on rollers, ten close looks, the drive's own controls. `src/sim/torquePath.ts` says which parts carry torque and how much; `src/scene/torqueLight.ts` lights
  them, orange from engine to wheels, blue the other way (also in the Driveline view; switch in Settings). Readouts: each cylinder's stroke and valve lifts, boost, torque along the line.
- **Steering view:** six looks, the wheel by a slider or A and D, hoses lit by pressure. `src/sim/hydraulics.ts`: 4 to 5 s lock to lock at idle, about 18 s with the engine off, 155 bar turning on the spot.
- **The drive changes slightly:** the handwheel turns a little slower at idle and slowly with the engine stopped.
- The torsion bar and valve are drawn as one piece with the worm; the box's drawing is *provisional*.

### Phase 6 notes (2026-12-25)

- `brakes.ts` now has the valves and pipes that are drawn. 0.3 s to 95 % of full braking, front and rear. Stops from 80 km/h: 39 m empty, 35 m laden, 45 m with the ABS off; target 45 m.
- What a tank gives equals what its circuit's pipes and chambers hold and have let out, to a millionth (the target was 1 %).
- **Air view:** each pipe in its circuit's colour, as bright as its own pressure; shoes seen through the drums and lit as they press; foot valve cut open; a leak switch per circuit.
- The gauges' pointers, tanks and compressor are as before. The dryer's purge and the ABS valves light while they work.

### Phase 7 notes (2026-12-25)

- **Body:** a rounded cab with a visor, name band, grab handles, new mirrors and wipers; a three-piece bumper with raised ends; steps, catwalk and chassis lines; the tunnel for the V6
  (0.56 m each side). New build files `blender/cabshell.py` (`Cab`) and `blender/bodyparts.py`. After pictures: `truck-revamp/after/cameras/`, same eight cameras as before.
- **Guards** (bull bar, stone guards, sump plate, side rails, rack): 180 kg, fitted as standard, taken off in the menu; the physics loses their mass and contact points. The truck still weighs 14,200 kg fitted.
- **Lamps:** 19 kinds in `src/sim/lamps.ts`, one head switch (Auto, Off, Side, Dipped), at 90 flashes a minute. The headlamps are in the band under the cab at 1.32 m: at 1.68 m they broke UN R48's limit of
  1.5 m. Driving lamps on the bull bar or on the roof, not both (R48 allows two pairs of main beams). `scene/truckGlare.ts` draws the glare.
- **Night:** in the drive menu, or `&night=1` in the address. The headlamp light is the A1's own, given the truck's lamp places by a small optional addition to three shared files; the A1 draws as before.
- **Lights view:** a dark yard with a measured wall 10 m ahead that shows the dipped beam's edge, every lamp on its own switch, and a list of what each lamp needs to light. Since 2026-12-29 its truck is run whole only while something on it moves (the pedal, the lever, the key and 3 s after); switching lamps runs nothing but their flashers' clock (`bench.ts` `lampsOnly`, `tests/lightsBench.test.ts`).
- **Looks:** six paints; dirt, cast metal and tyre relief made as the page opens, so no texture is downloaded.
- Sizes: `model.glb` 4.33 MB, 285,288 triangles of 300,000, 213 meshes; `insides.glb` 4.78 MB. Clearance check clean but for the known tyre-to-rail grazes. All 227 truck tests pass.
- **For phase 11:** in the cab at night only the gauges' faces show; the lamps on the dash are still to do.
- The user's own open Blender has not been refreshed (`blender-truck` did not answer): the model was built without a window.

### Phase 8 notes (2026-12-25)

- **Shared:** the A1's wheel, tilt, clutch strip, pedals, bar buttons, lamp and camera panels and settings frame are now in `packages/drive/src/ui/` (with `touch.css`), used by both vehicles.
  The A1 is unchanged: 31 pictures of its controls on two phones and a laptop are the same to the pixel.
- **Phone:** the A1's layout with the truck's buttons on the right: Range and Split over the gate, spring brakes, engine brake and a tray (locks, front drive, hand throttle, beacons, horn) under it.
  At 568x320, 667x375, 740x360, 844x390 and 932x430, wheel and tilt, all three help levels: nothing overlaps and every button is 44 px or more.
- **Driven with two thumbs at Real** by a script (one stream of events per finger) at 568x320 and 844x390: LL to 8H and back to a parked stop, 34 shifts, none missed, about 80 s.
- **Settings** are the A1's five pages, with the truck's own rows. "Real turns" makes the wheel 5½ turns lock to lock.
- **Keys** follow the A1 (4.7). Two hold no key now: a stage less on the engine brake, and the lock switch back a position; both go round from their one key.
- Coasting with the accelerator already up, a split waits until the accelerator is touched (the engine's drag loads the splitter). This is as before; the words now say so.
- On a narrow phone the hazards are under the lamps' button and the replay in Settings. *Provisional.*
- **Not tried:** a real phone (buzz, tilt). Phase 12.

### Phase 9: what was done (2026-12-25)

- **Three candidates for the V6**, worked out from the crank with its 90° and 150° between firings: **B** working truck, **C** deep and calm,
  **D** open and raw. Each has six parts (exhaust, rumble, knock, turbo, air, the rest). Air and clunks are short real recordings
  (one CC BY 4.0, needs credit; the others CC0), listed in `docs/sound/README.md`.
- **The page:** six moments driven in the simulation, outside and in the cab; A (today's sound, recorded from the game's own code) against B, C, D
  and two real truck recordings to compare; switching keeps the place in the moment; loudness matched to −19 LUFS; sliders for rumble, knock,
  turbo and air; the pick can be copied as a line of text.
- **Measured:** energy between 100 and 400 Hz, outside: idle 22 % (B), 26 % (C), 27 % (D); full load 35, 37, 38 % (target 25 %: B's idle is a little
  under, to put right in phase 10 if chosen). The V6's half-order beat is there. Against a real idling truck the candidates still pulse more
  (loudness varies by 0.46 to 0.52 of its mean, the real one 0.17). Checked in Chrome only, at 1200x800 and 390x844, no errors.
- **Nothing in the game changed.** Phase 10 starts when the user has chosen.

### Phase 11: what was done (2026-12-25)

- **The cab drawn anew** (`blender/cabinside.py`): wraparound dash, instrument panel, nine rocker switches, headlamp and lock knobs, hand valve, two
  stalks, wheel, seats on air springs, overhead shelf, sun visors, bunk, mats. `model.glb` 4.48 MB, 291,762 triangles of 300,000, nothing through anything.
- **Live:** six dials, 18 tell-tales and the small screen (`src/sim/dash.ts`, drawn by `src/scene/cabFaces.ts`). Dials and switch symbols light with the
  side lamps; the cab lamp lights the cab. The coolant and fuel dials show made-up steady values (*provisional*: neither is simulated, fuel used is).
- **The switches work by hand** from the driver's seat (`src/scene/cabTouch.ts`): a click or tap on any of 16 does what its key does. The viewer's blue
  highlight is off in the cab, where it covered everything.
- **Put right on the way:** the gearbox, engine and underside cameras were blocked by phase 7's side rails and by the engine's block; they now see through both,
  and the first two stand closer, clear of the tyres.
- 239 truck tests pass. Switches checked by mouse at 1200x800 and touch at 844x390. Pictures: `truck-revamp/before/cab/`, `truck-revamp/after/cab/`.
- **Not tried:** a real phone. Phase 12.

### Phase 12: the proof (2026-12-26)

**The fuzz found a real fault, older than the revamp, and it is put right.** A truck that fell on its side was thrown up again: the chassis made energy
from nothing in crashes and tumbles (a truck only spinning in the air at 8 rad/s gained 6.5 times the launch limit in half a second). It was the open launch
of `TRUCK.md` phase 12. The frame's turning, the axles and the frame's twist are now one rigid-body system that pushes both ways (`src/sim/chassis.ts`, `masses` and
`spinning`). Two new tests: spinning in the air, and 16 throws onto every side (the old code lifted itself up to 2.6 m, the new one 0.12 m over 240 throws).
The tyres' damping went from 6,000 to 10,000 N·s/m (*provisional*) to keep the drop from 2 m under its 15 % bounce. Driving on the roads is the same to 1 s.
Each fuzz episode now has a new truck, so `--only <seed>` replays it.

| Target (section 3) | Result |
|---|---|
| Steering wheel, linkage | Pass (tests): axis read from the model, 41 positions x 8 axle places. *Provisional:* the relay link stretches up to 5 mm level, 2 cm at full travel |
| Engine, gears, driveline | Pass (tests): pistons to 1e-6 m, 22 ratios within 1.27 %, a spider that turns on ice and stands locked |
| Air | Pass: 0.3 s to 95 % of full braking; 80 km/h to rest in 33.5 m with the ABS, 39.1 m without (limit 45); air used equals air taken |
| Looks | Eight cameras and the cab, before and after, in `truck-revamp/`: **the user judges**. Nothing through anything but the known tyre-to-rail grazes |
| Lamps | Pass: each from its own switch, in the Lights view and the cab |
| Sound | Chosen by the user: D. Figures in phase 10's notes |
| Controls | Pass at the five sizes, wheel and tilt, three help levels: nothing overlaps, all at least 44 px. LL to 8H and back with two thumbs in phase 8. **Not tried on a real phone** |
| Tests, typecheck, build | Pass: 241 truck tests, 466 for the A1 and the shared code |
| Fuzz, 8 minutes | **33.2 km, 18.0 off road, 197 episodes: 0 falls, 0 launches, 0 NaN, 0 rescues** (2 times a point more than 0.3 m in a solid). `docs/fuzz/2026-12-25-revamp/` |
| Island drives | Real, Helped and Automatic: no stall, rescue, sea or righting (`docs/proof/drives.md`). The rock garden does not fit, as before; town south and town east stop under 10 cm short of the line, against posts past the crossroads |
| Physics, a frame | Flat 0.91 ms, hill climb **1.52** (budget 1.67; the old code on the same evening 0.88 and 1.40) |

**Speed.** The lap at phone size with the processor held to a quarter, old and new: 55.9 and 59.1 ms a frame on the fast chip, 92.6 and 98.0 on the built-in one: 6 % slower.
Uncapped on the built-in chip at 1280x720: gearbox camera 9.0 and 13.4 ms, ready to drive in 14.1 and 15.8 s. A first comparison said 36 against 59 ms; it was
wrong: the old truck had stood still.

### Phase 10: the sound (2026-12-26)

- **The engine** is D as the user heard it, with rumble at 145 % and turbo at 120 % (`src/sim/truckVoice.ts`, `CHOSEN_MIX` in `src/sim/truckSound.ts`),
  worked out live from the V6's own crank table in six parts. Against the listening page's D: each moment's level within 0.2 dB. It costs about 50 ms
  of processor time a second of sound here, against 61 for the old six and 52 for the A1's (the listening page's own way took 160 to 260).
- **Places:** each part has its level and side; outside with the ground's echoes, in the cab with its walls and boom. The exhaust changes
  ear as the camera goes round the truck.
- **Air and clunks** are the four short recordings (`sounds/`, 327 KB, `CREDITS.md`; the CC BY one is credited in Settings, Display and sound).
- **The whole game's sound recorded in Chrome** (`docs/sound/live.mjs`, `livecheck.ts`) against the pick: left against right within 0.6 dB, the tone within
  3 dB in every third octave that matters, the widest gaps below 65 Hz. 31 % of the engine's energy between 100 and 400 Hz at idle, 30 % at full load (target 25).
- **Put right on the way:** peaks reached 1.55 at full load, where a browser cuts off at 1. The volume now comes after the limiter: 0.94 at the usual
  volume, with a soft ceiling above. The truck is about 4 dB quieter than before at the same volume.
- **Engine view:** the same sound, quieter, with a switch and M. In slow motion the crank itself slows and each cylinder knocks as the drawn one fires.
- **Not in the listening test, so the user has not heard them** (*provisional*): the starter, the driveline's clunk as its slack is taken up, the
  indicators' relay in the cab, the puff and clunk of the locks and the front drive. **Left out:** cab creaks and rattles.
- **Idle** still pulses about three times as much as the real truck's recording. Left as it is: it is what the user picked.
- Tests: 255 for the truck and the shared code, 456 for the A1, typecheck and build pass. Driven in Chrome at Helped, outside and in the cab,
  slow motion and pause: no errors. No fuzz: the physics is not touched. **Not heard on a real phone.**

## 9. The user's answers (2026-12-25)

| # | Question | Recommended | Answer |
|---|---|---|---|
| 1 | The truck has a straight six today. Make it a V8? | V8 | **"v6 is enough"**: a V6 (4.1) |
| 2 | Sound: A, B or C (4.8)? | C | **C** |
| 3 | Range changes the gate to 5 to 8 at once, and the gear as the lever passes neutral (4.3)? | Yes | **Yes** |
| 4 | Bull bar and guards fitted as standard, with a switch to remove them (4.5)? | Yes | **Yes** |

Answer 1 is read as a V-shaped six, not as "keep the straight six". *Provisional on that reading*; if the user meant the engine of today, 4.1 falls away, phase 2
shrinks to the crank angle, and phase 3 draws the straight six.

**The sound sample (2026-12-26):** "D, open and raw, with rumble 145 %, turbo 120 %". Nothing is left to ask.

## 10. Prompts, one per session

Open each session in the `openteardown` folder and paste, with the phase's number:

```text
Take task 13 in TRACKER.md. Read TRACKER.md, then TRUCK_REVAMP.md next to it in full, and follow its section 0 (start here, must not change, standing rules). Do phase N only, in its lane's worktree, on a new feature/titan-… branch from the latest origin/truck. Meet the targets of section 3 that belong to it, run all tests, typecheck and build, look at your pictures at full size, and update section 8 and the tracker. Commits, pushes and pull requests wait for my word; pull requests go into truck, never main.
```

- **Phase 9**, add: `Make the listening page only. Do not change the game's sound. Then stop and ask me which one.`
- **Phase 10**, add: `My choice was: … What I did not like: …`
- **If a session stopped half way**, add: `Continue from section 8.`

## Sources

1. [Mercedes-Benz OM 501 LA data](https://mymotorlist.com/engines/mercedes/om501la/): 90° V6, 11,946 cc, 130 x 150 mm, up to 350 kW and 2,300 N·m, 885 kg dry (a secondary site)
2. [V6 engine](https://en.wikipedia.org/wiki/V6_engine): a 90° V6 with shared crankpins fires at gaps of 90° and 150°
3. [How to drive an Eaton 18-speed Roadranger](https://www.roadtrains.com.au/?p=944): preselect, the range changes as the lever passes neutral, L splits, L never in high range
4. [Driving an 18-speed truck gearbox](https://mocktheorytest.com/resources/how-to-drive-smoothly-with-an-18-speed-truck-gearbox/): R and L on the left, no range change in reverse
5. Eaton, [service manual TRSM-0670](https://www.eaton.com/content/dam/eaton/products/transmissions/vehicle-transmissions/service-manuals/eaton-heavy-duty-13-18-speed-manual-transmissions-service-manual-trsm-0670-en-us.pdf): not read, access refused
6. Eaton, [driver instructions TRDR-0670](https://www.eaton.com/content/dam/eaton/products/transmissions/vehicle-transmissions/rt-13/eaton-fuller-heavy-duty-transmission-driver-instructions-trdr0670-en-us.pdf): not read, access refused
7. Freesound, [Diesel V8 Engine Start](https://freesound.org/s/276477) (Magirus-Deutz F8L413), CC BY-NC 4.0
8. [Procedural engine sound, arXiv 2603.07584](https://arxiv.org/html/2603.07584): half-order tones, noise and pipe resonators (CC BY-NC-SA: ideas only, no code or data)
9. [engine-sound-generator](https://github.com/Antonio-R1/engine-sound-generator), MIT, after Baldan et al. 2015
10. Air brakes: [air brake basics](https://www.mvwautomotive.com/air-brake-basics/), [four-circuit protection valve](http://www.kfz-tech.de/Engl/Biblio/Druckluftbremse/Vierkreisschutzventil.htm), [dual circuit system](https://www.gov.nl.ca/airbrakemanual/dual-air-systems/a-simple-dual-circuit-air-system/)
11. [Wajax, Mercedes-Benz engines](https://www.wajax.com/?p=11670): sizes and weights of the OM 457 LA straight six and OM 501 LA V6

Slack adjusters, S-cams, relay and ABS valves, and the steering box's insides were not covered by the pages read: phases 4 to 6 look them up first.
