# Test drive: design

Status: **design, not built yet** (tracker task 4). This document is the plan. It covers the world, how the car meets the
world, the physics that joins them, the cameras, the learning layer, the code layout and the order of building.
Points are in glTF axes (X to the car's left, Y up, Z forward), metres, SI units, as in the other rig docs.

## 1. The idea

An open world to drive the Aster A1 through, built so every system has something to react to. It plays like an
off-road driving sandbox, but the point is the machinery, not crashes. Climb a hill and the engine labours, the revs
sag, the coolant warms and the fans cut in. Drop a wheel into a pothole and the strut hits its bump stop. Lift a wheel
on a rock and the open differential sends the drive into the air. Brake all the way down a long descent and the discs
glow and fade.

The camera can be moved onto any system while driving, the body goes see-through, and time can be slowed or the
last few seconds replayed, so what just happened can be watched again from the right place.

Principles:

1. **Real physics, real time.** The car is simulated in real time at full speed. Slow motion slows the whole world,
   physics included, so the parts and the ground never disagree. (The bench Drive view draws parts slower than the
   physics; that does not work once the car moves over ground.)
2. **Mechanisms, not damage.** Nothing breaks and nothing bends. Hitting a rock face is a firm, soft stop. Heat, wear
   and abuse show up as readings, colours and messages, not as broken parts.
3. **Every place teaches something.** Each zone of the world is built to bring out one system (section 3).
4. **The existing simulations are reused.** Drivetrain, steering geometry, suspension kinematics, brakes and cooling
   already exist and are tested. The test drive joins them up; it does not replace them.
5. **Manual only.** Clutch, five-speed gate, ignition and stalling, exactly as in the Drive view. Driving it well is
   part of the lesson.

## 2. What it is like to play

1. Press **Test drive** in the toolbar. The car is standing at the **Workshop** yard in the middle of the map, engine
   off, in neutral, body solid, chase camera behind.
2. Start the engine, select first, feed in the clutch, drive out. Signposts at the yard gate point to each zone.
3. While driving, the number keys of the camera bar (or `C` to cycle) move the camera to a system: the front left
   strut, the engine, the gearbox, the steering rack, a brake, the radiator. The body fades to glass when a system
   camera is chosen, and the parts of that system are drawn solid and bright.
4. At an interesting moment (a bump stop hit, a stall, a wheel spinning in the air, the fans starting) a small
   message appears: *Front left bump stop hit at 38 km/h. Replay?* Pressing `Replay` (or `Q`) plays the last eight
   seconds again at one tenth speed from that system's camera.
5. Each zone has a challenge board at its entrance. Driving through the start gate begins it; the result card at
   the end explains what happened and links to that system's own working view for a closer look.

## 3. The world

### 3.1 Size and shape

A square island, **1.2 km × 1.2 km**, framed by sea, so the edge is natural and cannot be driven off. That is about
a minute and a half across at motorway speed and gives room for a 3 km road loop. Heights range from sea level
to a 140 m summit.

The map is fixed and built by hand on top of generated detail: the roads, zones and big shapes are drawn as data,
and small-scale noise is added by a fixed seed, so every visit is the same world and the tests can rely on it.

```
                      N
   +-------------------------------------------+
   |  sea                                      |
   |    (7) Ridge summit 140 m                 |
   |      \\  switchbacks (6)                  |
   |       \\___                               |
   |   (5) Hill climb road, 8 % → 22 %         |
   |          \\                (8) Forest     |
   |  (4) Rock     \\               gravel     |
   |   garden ---- (1) WORKSHOP ---- trail     |
   |       |          yard      \\             |
   |  (3) Pothole lane      (2) Skid pad,      |
   |       |                    slalom         |
   |  (9) Town block ------ (10) Long straight  |
   |   speed bumps              1 km, flat      |
   |    sea                                    |
   +-------------------------------------------+
```

### 3.2 Zones, and what each one teaches

| # | Zone | Ground | What it is built to show |
|---|---|---|---|
| 1 | **Workshop yard** | Flat concrete, 60 × 40 m | Start, stop, clutch take-up, hill-start ramp (a 15 % ramp 20 m long), turning circle (a painted circle the size `turningCircle()` gives for full lock) |
| 2 | **Skid pad and slalom** | Flat asphalt, 80 m circle, cones at 18 m | Steering geometry (Ackermann: inner wheel turns more), body roll, load moving to the outside wheels, the anti-roll bar twisting, understeer |
| 3 | **Pothole lane** | Broken asphalt, 250 m | Single-wheel hits: potholes 0.3–0.8 m wide, 4–15 cm deep. Bump stops, dampers in bump and rebound, the tyre wrapping round a sharp edge |
| 4 | **Rock garden** | A rock crawl over 77 m of a 120 m dirt track (world revamp 8A): bedrock slabs, a ledge staircase, a twisting gully, a boulder choke, a crest with a blind drop and diagonal humps, packed dirt and loose stones between. Two lines marked with paint dots and cairns: yellow (easy: ledges to 15 cm, nothing touches) and red (hard: 20 cm ledges, the floor scrapes) | Articulation, ground clearance, approach, departure and breakover angles: one wheel up, its opposite down, the twist beam and anti-roll bar twisting, the open differential spinning the light wheel; reading a line, low gear and clutch control |
| 5 | **Hill climb** | Asphalt, rising 8 % to 22 % over 1 km (10 m to 140 m) | Engine load: revs falling, full throttle, changing down, lugging, the stall. Coolant warming, thermostat opening, fans. Weight moving back so the front (driven) wheels lose grip |
| 6 | **Switchbacks** | Asphalt, 7 hairpins of 12 m radius (widened up to 2.5 m), legs 13 %, hairpins 7 % | Full steering lock, rack at its stops, low-speed clutch work uphill and downhill |
| 7 | **Ridge descent** | Asphalt, 840 m from the summit (140 m) to 29 m; 760 m of it at 14 % | Brake heat and fade, engine braking in a low gear, the difference between them |
| 8 | **Forest trail** | Gravel and mud, 1.2 km, washboard section | Low grip (wheelspin, slides), a surface that never lets the dampers rest (0.11 m/s at 40 km/h, nothing on asphalt), washboard ripples (damper working fast), long-wave dips (body pitch and heave) |
| 9 | **Town block** | Asphalt grid, 4 junctions, 6 speed bumps | Stop and go: clutch, first and second, braking to a line. Speed bumps taken at 10, 30 and 50 km/h show the damper's job: the damper speed rises (0.9, 2.0 and 2.4 m/s) and the strut reaches its bump stop at 30 and 50, not at 10 (50 mm of its 60); the 3.6 m speed table shows travel instead |
| 10 | **Long straight** | Flat asphalt, 1 km | Top speed in each gear, gear ratios, air drag growing with speed, braking distance from 100 km/h |
| 11 | **Suspension road** | The town link, 60–220 m from the town: six rollers (4 m, 6 cm, 7 m apart), eight one-side humps (1 m, 6 cm) alternating under each lane's wheel tracks, 51 ripples (35 cm, 2 cm, every 0.8 m) | The suspension at an ordinary 30 km/h, between the pothole lane's sharp edges and the rock garden's crawl: body pitch and heave near its own bounce (rollers), roll with the anti-roll bar and rear beam twisting (one side), fast damper work with a calm body (ripples). At 30 km/h in either lane: travel up to 52 mm, roll 2°, no bump stop, nothing under the car touches (added 2026-12-16, `wb/zones/suspension.py`) |

The car is a front-wheel-drive road hatchback, so it is *meant* to struggle in zones 4 and 8. Finding out why is the lesson.

Zone 9's figures are those since world revamp phase 6, measured by `tests/zones.test.ts`; the tyre that came down on one point gave 1.2, 2.4 and 3.0 m/s.
Cones on the skid pad and the slalom fall over when hit and stand again after a reset (4.7).

Why these numbers (worked out from the car's own data):

- Tractive force in first at peak torque: 112 N·m × 3.42 × 4.06 / 0.31 m ≈ **5020 N**. Holding the car on a 22 % grade
  takes about 1150 × 9.81 × sin(12.4°) ≈ 2420 N plus rolling resistance. So first gear climbs the steepest part
  easily; second (≈ 2860 N at peak torque, less the engine's friction and pumping at climbing revs) is marginal
  there, and third (≈ 1880 N) fails at about 15 %. Each change down on the hill climb becomes necessary at a
  predictable place. (Final drive 4.06 since 2026-12-16; it was 3.46, which let first run to 63 km/h and second to
  111, about a third taller than a small hatchback's. Now first runs out at 54 km/h, second at 94, third at 144.)
- On gravel (grip 0.6) the front tyres can push with about 0.6 × 62 % × 11 280 N ≈ 4200 N on the flat, less uphill as
  weight moves back. First gear at full throttle on a gravel climb spins the wheels: a front-wheel-drive lesson.
- Suspension travel is 6 cm in bump. A 10 cm pothole reaches the bump stop at 15 km/h and at 40 km/h, in two
  different ways: slowly, the wheel drops right in and the strut runs out of travel climbing the far edge; fast, the
  wheel barely drops and the far edge slams it into the stop. Slowing down does not save the stop on a deep hole;
  steering round it does. (Decided 2026-12-15: the quarter-car model with section 4's numbers showed the first draft,
  "at 15 km/h it does not", was wrong; the suspension was kept and the claim changed.)
- Holding 60 km/h down 14 % on the brakes alone puts about 26 kW into them. At the front discs' 4600 J/K that is
  roughly 4 K a second before cooling: they reach fade temperatures in about a minute, not in second gear.

### 3.3 Ground surfaces

Each point of the ground has a surface. The surface sets the tyre's grip, its rolling resistance and the colour.

| Surface | Peak grip μ | Sliding μ | Rolling resistance | Notes |
|---|---|---|---|---|
| Asphalt | 1.0 | 0.75 | 0.012 | Roads, skid pad, long straight |
| Concrete | 0.95 | 0.7 | 0.011 | Workshop yard |
| Broken asphalt | 0.9 | 0.7 | 0.016 | Pothole lane |
| Gravel | 0.6 | 0.5 | 0.03 | Forest trail; the peak comes at larger slip |
| Packed dirt | 0.7 | 0.55 | 0.025 | Rock garden's low spots and its track |
| Mud | 0.35 | 0.3 | 0.08 | Patches on the forest trail; drags hard |
| Grass | 0.5 | 0.4 | 0.05 | Off-road everywhere else |
| Rock | 0.8 | 0.6 | 0.012 | Rock tops |

On the loose surfaces (gravel, dirt, mud, grass, sand) the table stands for a wheel carrying 3 kN and rolling without slip
(world revamp 6.5, `src/sim/looseGround.ts`; all *illustrative*):

- The part of the rolling resistance above 0.012 is the tyre sinking in. It goes with the cube root of the load, and rises
  up to 2.5 times as the wheel slips: spinning digs in.
- A tyre sliding past its peak ploughs up a bank and gets back 60 % of the grip it would lose. A locked wheel keeps 96 % of
  its grip on gravel, 79 % on asphalt, so locked wheels stop the car *sooner* than ABS on gravel (24.8 m against 27.2 m from 60 km/h).
- Grip differs by up to 8 % from place to place, in patches about 1.7 m across.

A surface map is stored as a small image (one texel = 2 m) plus the zones' own shapes, which override it.

### 3.4 The ground's shape: made in Blender, read by the physics

The world is modelled in Blender for detail, but what the tyres feel must be exactly what is drawn. So the ground is
split by scale, and each scale has one source:

| Scale | Made in Blender as | The physics reads | Precision |
|---|---|---|---|
| **Land** (hills, valleys, coast) | A sculpted terrain mesh | A height grid baked from it, one sample per 0.5 m (1 m away from the roads), bicubic between samples | ± 1 cm on drivable ground |
| **Roads** | Curves with a width, camber and grade per point | The centrelines as data: height across the road is the centreline's height plus camber (2 % to each side), blending to the land over a 4 m shoulder | Exact: the hill climb's 8–22 % is what the curve says |
| **Tyre-scale features** (potholes, rocks, bumps, kerbs, washboard, dips) | Objects with parameters (custom properties: depth, radius, wall angle, height…). The build script makes their detailed mesh *from* those parameters | The same parameters, as closed-form shapes | Exact |

`height(x, z)` and `surface(x, z)` in `src/world/terrain.ts` add these together: the baked land, then the roads,
then the features. Features are kept in a spatial grid (16 m cells) so `height` only looks at the few that are near.

The tyre-scale features and their physics shapes:

- *Pothole:* an ellipse with a flat floor and a steep wall (45–70°), depth 4–15 cm. Drawn with broken edges, cracks
  running out from it, loose stones on its floor and sometimes standing water; the physics uses the clean ellipse.
- *Rock crawl* (world revamp 8A, `world/wb/zones/rock_crawl.py`, `src/world/rockField.ts`): zone 4's rock is one shape
  too large and too varied for parameters, so the drawn mesh itself is felt: a 5 cm height field made into about 135 000
  triangles (within 8 mm of it; split to 20 cm where rock meets dirt and at the edges of the lines' wheel tracks, so the
  rock is drawn where it is felt), written to `rock_field.bin` and drawn as `RockGarden_field`. Inside its rectangle the
  physics asks those triangles first, with their surface (rock, packed dirt, loose stones) from a 10 cm map; the loose
  stones are drawn as the stones pressed into the mesh and the soil's pebbles. Where soil lies over rock less than 1.5 cm
  proud it is drawn as the dirt beside it, so the rock's edge, which follows its triangles, does not show. At its edges
  it meets the track and the land within a few millimetres. (Until phase 8A: 52 rounded lumps, `h·(1 − (d/r)²)^0.6`.)
- *Speed bump:* a circular-arc hump across the road, 7.5 cm high, 0.4 m long (and a 3.6 m long, 7 cm "speed table"
  in the town). Drawn with painted chevrons and wear.
- *Kerb:* 12 cm step with a 45° chamfer, painted red and white on the switchbacks.
- *Washboard:* `0.018 · sin(2π s / 0.7)` along the trail, faded in and out over 5 m.
- *Dip and crest:* long-wave cosine bumps 20 m long, ± 0.4 m, on the forest trail.

- *Rough ground* (world revamp 6.3, `world/wb/roughness.py`, `src/world/roughness.ts`): the same sine waves in both, by
  ISO 8608: class C on the forest trail's gravel (4.9 mm rms; the rock garden's dirt, class D until phase 8A, is now in
  its rock crawl's mesh), fading out at junctions, gates and the washboard. Waves of 1 to 10 m are drawn and felt; those of 0.5 to
  1 m, at most 3 mm, are felt only. On the shoulders of the other roads only those short ones. None on asphalt.
- *Low things* (world revamp 6.4, `world/wb/low_things.py`, `src/world/lowThings.ts`): the 2,745 stones, logs and stumps
  lower than 0.45 m are ground to climb, each with its model's own shape on a 2 cm grid (`top` in `scatter.json`).

Detail smaller than a tyre can feel (cracks, patch seams, gravel texture, tyre marks) is drawn only: in the mesh's
normal map and materials, not in the physics. The rule for any new detail: if a tyre would feel it, it is a feature
with parameters; if not, it is drawn only.

A test (`tests/terrain.test.ts`) samples the exported terrain mesh against `height()` at random points on drivable
ground and fails if they differ by more than 1 cm.

### 3.5 Drawing the world

- **Terrain:** exported from Blender in square chunks of 64 m, each with five levels of detail chosen by distance
  from the car: 1, 2, 4, 8 and 16 m between vertices, drawn out to 24, 96, 240, 480 and 1000 m. The coarsest reaches
  about 1 km so the far side of the island still shows from the summit (decided 2026-12-15, instead of thicker fog);
  at the worst spot that is 142 600 triangles, inside the budget (section 8.4). Potholes, rocks and bumps are in the mesh itself, not decals.
- **Roads:** their own meshes along each curve, with markings, kerbs and drains, laid exactly on the road's surface.
- **Rocks and props:** instanced, each with a near and a far version (trees and bushes also a middle one, then pictures). Trees, cones, signposts, the workshop, walls
  and challenge boards are for orientation and scale; trees and walls are solid (section 4.7).
- **Materials:** physically based (colour, roughness, normal maps), shared through a material library (section
  3.6, step 2). Each material carries its surface ID, which the export bakes into the surface map.
- **Sky and light:** one sun with shadows near the car (a 60 m shadow frustum following the car), a photographed
  sky, and haze that thins with height. Past the shadow frustum the shadows are baked into a map of the island, with the ambient
  occlusion (2026-12-19, [WORLD_REVAMP.md](WORLD_REVAMP.md) phase 2).
- **Floating origin:** the car is always drawn at the origin and the world is moved under it (the world group is
  placed at the inverse of the car's position and heading). The 3D model, the explorer's picking, the camera
  framing and all the existing rigs keep working in the car's own frame, and numbers stay small and precise.
  The car's pitch, roll and bounce are applied to the car model's root, so the camera can stay level with the horizon.

### 3.6 Building the world, step by step

The world is built in Blender a step at a time, not in one go, and the detail matters more than the size. The
source of truth is a script, `world/build.py`, as for the car (`blender/build.py`): the world can always be rebuilt
from it and every change can be reviewed. Blender is driven live through the Blender MCP while working (build,
render, look, adjust), and every change made that way is written back into the script.

Each step ends with renders from the chase camera's height and a check in the browser, and is reviewed before the
next one starts.

**Step 0. Set-up**
- The Blender MCP connected to Claude Code; Blender 5.3.
- Folders: `models/vehicles/aster-a1/world/` with `build.py`, `zones/` (one module per zone), `materials/` and
  `export/` (generated, not edited).
- Conventions: 1 unit = 1 m, the car's axes, names such as `Zone_Potholes_Feature_012`, feature parameters as
  custom properties.
- The export pipeline: glTF chunks, the baked height grid, the surface map and the features' JSON.
- The car model placed in the scene, so everything is built against its real size: 0.31 m wheels, 1.53 m track,
  2.55 m wheelbase, its ground clearance.

**Step 1. Blockout of the island (layout only, low detail)**
- Coastline, rough terrain, the summit and valleys.
- Every road as a curve with its planned grades.
- The ten zones' footprints as flat placeholders.
- In the browser: drive the rough island to check distances, drive times and grades. Cheap to change now,
  expensive later.

**Step 2. Material library** (before any detailed zone)
- New, worn and broken asphalt; concrete; gravel; packed dirt; mud; grass; rock; kerb paint. Each with its surface ID.
- Detail layers: cracks, patch repairs, oil stains, tyre marks, puddles.
- Rendered on test tiles next to the car, for scale.
- Source: Poly Haven (polyhaven.com) textures, HDRI skies and nature models, all CC0, so they can ship under the
  models' CC BY 4.0 licence. Each one used is listed with its link in `world/CREDITS.md` (CC0 needs no credit, but the
  list says where everything came from). Textures for the web build are 1k or 2k, compressed at export (task 1's
  pipeline); 4k only for the Blender renders.

**Step 3. Road network**
- Road meshes from the curves: camber, shoulders, verges, ditches.
- Kerbs, lane and edge lines, drains and manholes, road edges blended into the land, widened hairpins.

**Status of steps 0 to 3 (2026-12-14): done.** What was built, and what differs from the plan above:
- `world/build.py` drives modules in `world/wb/` (layout, network, terrain, materials, land, roads, export) rather
  than `zones/` and `materials/` folders; zone modules arrive with step 4. Run it inside Blender (live through the
  MCP, about 20 s) or headless; `--save` writes `world/world.blend` (not committed, rebuilt from the script).
- `world/check.py` runs headless and fails on: wrong grades or heights, hairpins too tight, holes, ground poking
  through a road, a level area that is not level, an export that does not match its header.
- The land is a 1 m height grid over ±620 m, made in numpy: roads are cut and banked into it (slope 1:1.6, ditches
  in cuttings, a straight bank where two roads' banks meet), level areas (`FLATS`: the town block, tilted 1 in 120
  between its 6 m and 5 m streets) are laid first, and the coast is kept 70 m from every road. Ground steeper than
  220 % is raised into a rugged cliff.
- Roads: 7.07 km in 17 roads, as listed in `wb/layout.py`. Crowned carriageways with shoulders, edge and centre
  lines (solid double on bends under 90 m), red and white kerbs on the hairpins, street kerbs and pavements in the
  town, manholes, drains and road studs.
- Materials: 12 Poly Haven textures (listed in `world/CREDITS.md`), each with its surface ID; the land blends
  grass, forest floor, dirt, sand and rock by slope and height.
- Export (`world/export/`): `height.bin` (1 m grid, 2.5 mm steps; 3 MB, packed to 1.1 since revamp 4b), `surface.png` (2 m cells), `roads.json`
  (centre lines, widths and heights) and `features.json` (kerbs, so far).

Left for step 4: pavement corners at the town junctions; detail layers on the asphalt (cracks, patches, stains);
the hill-start ramp and the zones' features. The ridge descent is 840 m, not the 1.1 km first planned, because the
summit is only 140 m high; whether one run heats the brakes enough to fade is an open question (section 11).

**Status of steps 4 to 7 (2026-12-15): all done; step 8 is next.** Built by parallel agents, each owning its own files;
the running log, what is left and the merge to-do list are in `world/README.md` ("Progress, steps 4 to 7").

**Step 4. The zones, one at a time, in full detail**

| Order | Zone | What it needs |
|---|---|---|
| 4a | Workshop yard (start) | Concrete slabs with joints, the 15 % hill-start ramp, painted turning circle, workshop building, gate, signposts, tyre stacks |
| 4b | Pothole lane | 20–30 potholes of mixed size and depth, broken edges, crack networks, patches, loose gravel, water in some, warning signs |
| 4c | Rock garden | 40–60 sculpted rocks (10–35 cm), packed-dirt floor, ruts, marker posts showing the line, a ground-clearance gauge (rebuilt as a rock crawl in world revamp 8A: see 3.2) |
| 4d | Hill climb, switchbacks, ridge descent | Graded road, crash barriers, gradient signs (8 %, 14 %, 22 %), escape lane, hairpin kerbs, summit lookout |
| 4e | Skid pad and slalom | Wide asphalt pad, painted circle, cones, timing gates, run-off |
| 4f | Town block | Street grid, six speed bumps and a speed table, stop lines, pavements, simple buildings, street furniture |
| 4g | Forest trail | Gravel track, washboard section, mud patches, dips and crests, ruts, puddles |
| 4h | Long straight | Flat road, distance boards every 100 m, braking markers, timing gantry |

Each zone also gets its challenge gate, its information board, and its features' parameters for the physics. Traffic keeps
right: the town's stop lines and the mountain's signs and escape lane are built that way. The challenge gates and
boards for zones 3, 4, 8 and 9 move to step 8, where the challenge code that uses them is written (decided 2026-12-15).

**Step 5. Nature and scatter.** Trees, bushes, grass clumps and roadside rocks, instanced with far versions; shore,
beach and sea. Kept off drivable ground by masks.

**Step 6. Light and atmosphere.** Sun angle, sky, fog distances, baked ambient occlusion; a look check from the
driving and system cameras.

**Step 7. Bake and export.** Terrain chunks with levels of detail, the height grid, the surface map, the features'
JSON; sizes and draw counts checked against the budget (section 8.4).

**Step 8. Joining it to the game.** Load each zone in the Test drive view and check its physics against section
3.2's figures; fix anything where what is seen and what the tyre feels disagree.

Steps 0, 1 and 4a give the first drivable world; building order phase 1 (section 10) uses the workshop yard.

## 4. How the car meets the world: the vehicle model

### 4.1 Bodies

Seven moving things:

- **The body** (sprung mass): 1150 kg less the four corners' 140 kg = 1010 kg, centre of mass 0.55 m above the
  ground at rest, 62 % of the weight on the front axle. Moments of inertia (illustrative): roll 380 kg·m², pitch
  1500 kg·m², yaw 1650 kg·m². It moves in all six directions. Its turning is stepped so that, with nothing pushing on it,
  it keeps its turning energy: spun fast about two axes at once (a nose strike off a cliff), it used to gain energy in the
  air as the spin squared, 8 kJ in 17 ms at 21 rad/s (task 10 phase 1).
- **Where those figures come from** (task 10 phase 4, `src/sim/mass.ts`, *provisional*): a table of the big parts (engine
  105 kg, gearbox 42, doors, seats, glass, bumpers and the rest, 547 kg in all), each a box at the middle of its meshes in
  model.glb; the fuel (a 42 l tank, 0.745 kg/l, starting at the gauge's 74 %, 23 kg); the driver (75 kg in the right-hand
  seat: the car is right-hand drive); and the body shell, what is left (365 kg), solved so that the car as it starts is
  exactly the figures above. Burning fuel makes it lighter a litre at a time, and Settings → Driving → Load adds a passenger
  (1225 kg, 60.7 % front, centre 0.56 m up) or five people and 40 kg of luggage (1490 kg, 51 % front, 0.58 m; the rear sits
  4-5 cm lower on its springs, pitch 1970 kg·m²). Readouts show the weight on each wheel and the car's total.
- **The corners carried along:** across the body's up axis the corners move with it, so their weight and their being
  accelerated act at the wheel centres, and a tyre's push turns nothing about its wheel centre but what the arms carry (task 10
  phase 4). Before, braking moved 10 % too much load to the front and cornering 14 % too much to the outside, and a car
  pitching in the air was turned back level by its own wheels' weight (tests/weightTransfer.test.ts, tests/flight.test.ts).
- **Four corners** (unsprung mass): wheel, tyre, hub, brake, knuckle and part of the arm, 38 kg at the front and
  32 kg at the rear. Each one moves only up and down relative to the body, along its suspension path, which comes
  from the existing `cornerPose()` (so camber change and scrub are the real geometry's).
- **Each wheel's spin:** four wheel speeds, so a wheel can spin up, lock, or turn slower than the road.
- **The driveline** (the existing `Drivetrain`): crankshaft, gearbox input shaft, and now the differential carrier.

### 4.2 Where each tyre touches the ground

Each tyre is a circle of 0.31 m radius in its wheel plane. The ground is sampled at **7 points** across the bottom of
the circle (from −35° to +35° about the lowest point) and at **3 points** across the tread width. Every bit of ground
between them that lies inside the circle presses towards the hub, harder the deeper it is (world revamp 6.1,
`src/sim/contactPatch.ts`; until then the highest point alone pushed). So the tyre wraps round a stone, rides over a sharp
pothole edge as a real one does, and does not fall into gaps narrower than its footprint. Ground found above the rim
is taken as level between the rays; that correction is held for rays closer to level than 30° (a wheel pitched far over
against a cliff face), where it stood the patch out of the face and the tyre pushed harder than its squeeze (task 10
phase 1: 10.5 kJ in 75 ms falling down the north-west cliffs). The middle of all that pressure
gives the contact normal: hitting the far wall of a pothole pushes the wheel backwards as well as up, which is what makes
a pothole jolt.

Tyre deflection (what flat ground would need for the same pressure) times the tyre's vertical stiffness (200 kN/m, exact
on flat ground), plus a little damping, is the tyre's load. If the ground is below the circle the tyre is in the air and has no load.

### 4.3 Suspension forces

Between each corner and the body:

- **Spring:** `RATES.spring` (30 kN/m front, 24 kN/m rear) times its compression from the static load, using the
  geometry's motion ratio from `motionRatio()`.
- **Damper:** the existing `damperForce()` (1400 N·s/m in bump, 3800 in rebound).
- **Bump and rebound stops:** at the ends of the travel (6 cm bump, 7.5 cm rebound) a rubber stop that starts soft and
  stiffens fast (zero at contact, 40 kN/m after 5 mm, 400 kN/m after 15 mm). Coming off it, it gives back 30 % of that
  (rubber; task 10 phase 4: before it gave all back, and a car dropped on one side hopped off its stops). A stop hit is an
  event (section 6.3).
- **The tyre squashed hard:** past 4 cm (standing it is squashed 1.4-1.7 cm) the sidewall gives back only 30 % of what it
  takes beyond that, and past 8.5 cm the rim meets the ground through the folded tyre (2 MN/m, also 30 %): a landing is
  taken by the tyres, the stops and then the body, each limited (task 10 phase 4, *provisional*). Dropped from 0.5 to 4 m
  level, nose down 20° or on its side, the car bounces under 7 % of the drop and is still within 1.2 s
  (tests/drops.test.ts).
- **Anti-roll bar and twist beam:** a torque from the difference in travel between left and right, from `RATES`.

The corner's travel each step is passed to `cornerPose()`, so the suspension rig moves the struts, springs, arms,
drive shafts, tie rods, the anti-roll bar and the twist beam exactly as in the Suspension view.

### 4.4 Tyre forces

Per tyre, from its load `Fz`, the surface, and two slips:

- **Longitudinal slip** `κ = (ω r − v_x) / max(|v_x|, 0.5)`: wheel spinning faster than the road (drive) or slower (braking).
- **Slip angle** `α = atan2(v_y, |v_x|)`: the tyre's sideways sliding.

A simplified Magic Formula curve for each, peak at κ ≈ 0.1 and α ≈ 7° (larger on gravel), scaled by the surface's
grip and load sensitivity (`μ` falls 8 % per doubling of load). The two are combined so their resultant stays inside
the **friction circle** of radius `μ·Fz`: a tyre that is braking hard cannot also corner hard. Below 2 km/h the slips
are replaced by a stiff spring and damper on contact patch movement so the car stands still on a hill without
creeping. The existing brake model's `tyreGrip()` uses the same peak, so ABS behaves as in the Brake view.

Both slips take some rolling to build up (the *relaxation length*, world revamp 6.2): 0.35 m sideways and 0.15 m lengthways
on roads, 0.5 and 0.25 m on loose ground. At 30 km/h a flick of the wheel reaches half its cornering force after 26 ms.
Below 8 m/s more and more of the slip counts at once, so nothing shakes at walking pace.

Rolling resistance (from the surface, 3.3) and the tyre's self-aligning torque (shown only as a readout) are added.

Where the forces act (task 10 phase 4): each tyre's push reaches the body through its corner at the wheel centre, so it turns
the body only as much as the arms carry, and the load each tyre feels comes from the car's real mass and centre of mass
(4.1). The tyre curves themselves did not change in task 10.

### 4.5 Driveline: engine to the front wheels

The `Drivetrain` class today ties the wheels rigidly to the car's speed. For the test drive it is extended
(behind a flag, so the Drive view and its tests keep their current behaviour) to end at the **differential carrier**:

- In gear, the input shaft is geared to the carrier through the gear and final drive, as now.
- An **open differential** splits the carrier torque equally between the left and right front wheels and lets them
  turn at different speeds: carrier speed = the average of the two. When one wheel is in the air (rock garden) it
  takes almost no torque, so the other gets almost none either, and the light one spins: the classic open diff lesson.
- Road load is no longer a formula inside `Drivetrain`: it is whatever the tyres push back with, plus gravity along
  the slope, which now comes from the world. **Air drag** (½·ρ·CdA·v², the Drive view's 0.66 m²) acts on the body at
  its centre of mass. *Added in phase 5:* before it the body had none, and the car reached 284 km/h; it now tops out
  near 160 km/h in fourth and coasts down from 120 km/h at about 0.45 m/s².
- **Engine braking:** closed-throttle pumping loss is added to the engine's friction (about 25 N·m at 3000 rpm),
  so a low gear on the descent really holds the car back.
- The physics step stays at 1/4000 s for the driveline (the clutch is a stiff coupling); the body and suspension
  step at 1/1000 s; the world's height lookups are cached per step.

### 4.6 Brakes and steering

- **Brakes:** the existing `BrakeSystem` takes the pedal and gives each axle's pressure and the brake torque, with ABS
  per axle. Brake heat goes into each disc and drum; above 350 °C the pad friction falls (fade), to 70 % at 550 °C.
  The glow colour follows the temperature, as in the Brake view.
- **Steering:** the steering wheel angle goes through `steer()` to the rack shift and the true left and right knuckle
  angles, so the road wheels point exactly where the real geometry puts them (Ackermann, the inner wheel more).
  Bump steer from the tie rods is taken from the suspension pose. Steering at the keyboard ramps the wheel at a rate
  that falls with speed (full lock in 0.7 s parked, 2 s at 100 km/h) and centres when released.
- **Handbrake** (a new control, `Space`): a cable on the rear drums. In the model since phase 4 (`build.py`
  `build_handbrake`): the lever on the console (pulled up by up to 26°, `brakeMotion: 'handbrake'`), the front cable
  to an equaliser under the rear seat, two cables to the drums, and an expander strut and lever in each drum; the
  rear shoes close with it.

### 4.7 Solid things, and keeping it upright

- **Walls, trees, the workshop, boulders:** simple shapes (boxes, cylinders; boulders over 0.45 m are ellipsoids) the body
  cannot pass through. Contact pushes
  the body back with a soft spring and lots of damping and takes away its speed into the wall: the car stops, it does
  not bounce, nothing breaks. They are met at ten points round the body's outline and, for posts, trunks, stumps and
  boulders, anywhere along the edges between them, with the body's side reaching 0.3 m down from them when the car is on
  its wheels (task 10 phase 1: a post or a small boulder used to slip through the 1.8 m between the side points), and at
  the upper body's points (below). A point goes out of a solid the way it came in, by the nearer side, or up onto its top
  when that is nearer: a car come down onto a house, a sheepfold, a stump or a boulder is held up by it (a boulder's top
  pushes square to its dome), one driven into its side is pushed back out of the side. A point that came into a boulder or
  a trunk from beyond its middle (a boulder under the car's rear half, met by the tail) goes back out that way, and one on a
  wall belongs to the length of wall it met, not to the next length round a corner.
- **Shaped from the drawing** (task 10 phases 2 and 3, `wb/collision.py`, `docs/collision/kinds.md`): solids are no longer
  placed by hand. The build cuts each solid object of the island into convex pieces (about 7,400 from 60 objects, in
  `collision.bin`) and each sight into its own (about 5,200 and 33 grids of climbable tops, in `collision_sights.bin`, loaded
  after the first view); a table of kinds says for each thing whether it is solid, ground, drive-through or movable. So
  what is drawn is what is felt: doorways, gaps in ruined walls, the gateway and the space under the arches are open where
  the car fits; steps, plinths, low walls and fallen stones can be climbed; sheep and the rocking stone push back
  (`world/collision_audit.py` checks drawn against felt; every sight passes a drive from four sides at 20 km/h).
- **The body against the ground** (world revamp 8B, `src/sim/vehicle.ts` `BODY_OUTLINE`, `tests/bodyContact.test.ts`): the
  six underbody points (the sump, the gearbox, the rear beam, the sills) and about 90 more on the body's lower outline as
  measured from `model.glb` (bumpers and their faces, the front underside and arch liners, the floor and its rails, the
  fuel tank, the exhaust), each looking over a small patch of body. A point on the floor is pushed up and out; one on a
  bumper's face meeting a ledge is pushed back along the ground's slope, so the nose stops at a step it cannot climb
  (about 19° approach, 11.6° breakover, a 15 cm step under both front wheels or 20 cm under one). A face is told from
  ground under the body by looking round the point, on the car's side, for where the ground drops below it, and its way
  out is square to the face, so a car scraping along a step's side is pushed off it (task 10 phase 1). A point only looks
  at the ground when it could reach it within the next steps, which keeps the cost down (`tests/cost.test.ts`). These lower
  outline points meet solids too, when a post, a trunk, a boulder or a box could be under the car (task 10 phase 1): a car
  come down onto a post under its middle rests on its floor (before, only the outline met solids, and a 1 m post rose 0.77 m
  into the body from below at (29, -42)); a stump lower than the floor still passes under it untouched.
- **The upper body** (task 10 phase 1, `UPPER` in `src/sim/vehicle.ts`): 106 points about 0.4 m apart on the roof and its
  edges, the windscreen, the bonnet, the faces above the bumpers, the tailgate and the sides (shoulders and glass, and a row
  along the sills below the hull, not over the wheel arches), on the skin of `model.glb`. They meet the ground as the lower
  outline does and solids as the hull does, so a car on its roof lies on its roof and one on its side on its side, on the
  ground or on a boulder (before, nothing above 0.55 m met anything: a car on its roof sank 1.3 m into the ground, and a
  boulder came up 0.6 m into a car on its side). The body reaches down from each of them as from the hull, but never below
  the sills' bottom (0.2 m). The message says what touched: the roof, the windscreen, the side, the bonnet, the front or
  rear, the tailgate.
- **One contact rule** (task 10 phase 1, `CONTACT` in `src/sim/vehicle.ts`; *provisional* figures): every body point and
  hull point pushes with a spring and a damper that never pull, with no cap on the force (before, the floor's 80 kN and
  the faces' 200 kN caps let a nose landing from a drop sink 0.5 m into the ground: the car fell into the void). What
  keeps it calm is that all the contacts together can do no more in one step than the step can hold (damping and
  stiffness budgets), a point is eased out no faster than 1 m/s, and gives back at most 0.3 of its squeeze. A body point
  at rest holds still by friction up to its grip (it is no longer slid off a slope by the tyres). Should a point ever be
  found more than 0.5 m inside the ground or a solid, a safety net moves the car out and counts it; the tests and the fuzz
  drive show it is never needed. When one touches,
  the touching part flashes and the message says which (approach, departure, breakover): grounding out is a lesson about
  ground clearance, not a crash.
- **Cones and photocell stands** (world revamp 6.6, `src/sim/movables.ts`): 28 light things on the skid pad and the slalom that the
  car knocks over. Each is one simple body (3 to 4 kg) pushed by the bumper and the wheels, at most 16 moving at once. The car
  feels nothing of them, so no challenge changes. Any reset of the car stands them up; a replay shows them as they were.
- **Rolling over:** if the body, at rest, tips past 60° from the ground under it for a second, it is pushed back onto its
  wheels by forces, the physics running throughout (task 10 phase 4, decision 9; `RIGHTING` in vehicle.ts): a torque that
  rolls it over its side (about its long axis while it lies along the ground) at up to 1.6 rad/s, with part of its weight
  lifted while it is well over, until three tyres carry load. From its roof it stands again in about 2.2 s, from its side
  in about 1.2, never going into the ground; stuck (against a wall), it stops after 5 s and tries the other way round. The
  message says so. Before, it was turned upright in 1 s as an animation with the physics off. The tilt is from the ground,
  not the world, so a car on its wheels on a steep rock face is left to slide down it (task 10 phase 1; before, it was set
  upright again and again).
- **Water:** the sea is a hard edge; driving into the shallows stops the car and puts it back at the last road it was on.

### 4.8 Cooling and fuel

- The existing `EngineCooling` gets its heat from the engine: about 30 % of the fuel burnt becomes useful work and
  roughly as much goes into the coolant, so full throttle up the hill climb heats it far faster than cruising. The air
  through the radiator follows the car's real speed; the fans follow their switch temperatures. Starting cold at 20 °C,
  the thermostat opens on a long climb and the fans come on near the summit.
- Fuel flow (already in `Drivetrain`) moves the petrol beads in the feed line, as in the Drive view.

### 4.9 Time, slow motion and replay

- The simulation advances in fixed steps. A `timeScale` of 1, 0.25 or 0.1 scales the real time fed in. That is
  true slow motion: everything, the road included, moves slower together.
- **Pause** (`P`) stops time; the camera can still move round the frozen car.
- **Replay:** the last 12 s of the full state (body pose, corner travel, wheel and shaft angles, pedals, steering,
  temperatures) are recorded at 120 Hz into a ring buffer (about 1.5 MB). Replay plays it back through the same rigs
  at any speed, scrubbing forwards and back, without running the physics.
  *Built (phase 4):* `src/sim/replay.ts`, 1,440 samples of 85 numbers (979 KB), one per 1/120 s slot of simulated
  time; at 60 frames a second that is one a frame, so up to 24 s are held. Shaft and wheel angles are accumulated, so
  they interpolate linearly; the body's rotation as a quaternion. `Z` replays everything held (again to drive on);
  during a replay `P` and `T` work its playback and a bar scrubs it. Any jump or reset clears the recording.
- **Where the physics run** (perf revamp phase 6, 2026-12-25): in a Web Worker of their own wherever the browser has
  workers (`src/sim/carWorker.ts`, `carWorkerCore.ts`), so the page's processor is left to draw. Each frame the page
  sends the inputs and the frame's time, and the worker sends back the car's frame (the contact points, the movables
  and the drivetrain's figures with it) packed into one reused buffer (`framePack.ts`, `carLink.ts`); what the page
  reads is always the frame answered two frames back, so the car moves the same step every frame however soon the
  worker answers (reading the newest answer, as at first, moved it in uneven steps on phones, seen as the view shaking;
  fixed 2026-12-25): two frames between a key and the picture, one more than with the physics on the page (*provisional*).
  A worker that reports an error, fails to load or has not answered within 15 s at the start is stopped and the physics
  run on the page (a phone once stayed on the loading screen); one that fails or goes quiet for 3 s while driving is
  given up the same way, the car carried on from where it was last seen. Events from every answered frame are kept, so moments, effects, sound, replay and the
  corner camera read what they read before. The same drive gives the same numbers to the last digit in the worker as on
  the page (`tests/physicsWorker.test.ts`). `?physics=main` keeps them on the page (as do the tests, and any browser
  where the worker does not start); the collision overlay's contact dots need that. The worker loads the island's
  ground itself, so the ground is held twice. The bug recorder and its watchdog run in the worker beside the simulation
  and hand their recordings to the page.
  *Since 2026-12-29:* a worker that has fallen behind is not sent every frame. With more than two answers missing and the
  oldest over 45 ms old, the frame's time goes along with the next ones (`packages/drive/src/sim/frameDebt.ts`), so the
  steering stays a few frames behind at most; commands and switches always go at once. The 3 s of quiet are counted in the
  page's own frames, so a page that was put away, or busy for seconds, does not give up a healthy worker. The worker of a
  closed drive stops after a minute (`workerRest.ts`), its ground with it; the next opening starts one as the first did.
  Opening the drive again while it is open (Retry) starts only what failed: the ground, the physics or `sights.json`.
  After a worker went quiet (not after one that failed) the next opening of the drive tries another, once a visit.
  Physics on the page run no more steps than fit in 8 ms of a frame, or a third of a long frame, by the cost measured as the
  drive goes (`packages/drive/src/sim/stepBudget.ts`): on a computer too slow for them the car drives in slow motion and the
  picture stays smooth, where every long frame used to ask for more steps than the last.

## 5. Cameras

### 5.1 Driving cameras

| Camera | Key | What it does |
|---|---|---|
| **Chase** | `V` cycles | Behind and above, follows heading with a lag, stays level with the horizon |
| **Bonnet** | | Low over the bonnet, looking ahead |
| **Orbit** | | Free orbit round the moving car with the mouse (the explorer's usual controls, following the car) |
| **Trackside** | | Fixed points along each zone; the camera hops to the nearest one and turns to follow |

*Built (phase 5):* trackside is the fourth driving camera. It needs no hand-placed points: it stands about two
seconds ahead along the way the car is going (22–70 m), 1.7 m above the ground. On a road it stands on the verge,
3 m beyond the road's edge, which the tree scatter keeps clear; off the road it stands 7 m to the side. It turns to
follow the car past it, and once the car is 18 m past (or 110 m away) it hops ahead to the other side of the road.
The lens narrows with distance (55° to 14°), so the car keeps about the same size (`tracksideStep` in
`testDriveLogic.ts`).

**Vibration** (`src/sim/feel.ts`, `src/ui/haptics.ts`): on phones that can (not iPhones), bump stops and knocks on the
underside give a buzz of 18 or 35 ms, and the engine is felt as a beat that follows the revs: one pulse per engine cycle (two
turns), so 6.5 a second at idle and 50 at 6000 rpm, each 8 ms long and up to 14 with the throttle open. A browser can only switch the
motor on and off, not set its strength. Knocks and the clutch's tick come first; the beat stops in a replay and when paused, and
slows with slow motion. Each has its switch in Settings, Sound and display. The cameras do not shake (taken out 2026-12-21).

### 5.2 System cameras

Each is fixed to the car (it moves with the body), uses the body see-through, draws the system's parts solid and
lit, and can be orbited a little around its own aim point with the mouse. `C` cycles them; `1`–`9` on the numeric
pad (or clicking the camera bar) picks one; `V` goes back to the driving camera.

| Camera | Looks at | Best place to use it |
|---|---|---|
| **Suspension, all four** | From the side and slightly below, the body glass: all four wheels, springs, struts, the twist beam | Pothole lane, rock garden, forest dips |
| **Suspension, front left / front right** | Inside the wheel arch, from behind the wheel: strut, spring, control arm, drive shaft, tie rod, bump stop | Pothole lane, kerbs, speed bumps |
| **Suspension, rear** | Underneath, from behind: twist beam, trailing arms, springs and dampers | Rock garden (beam twisting), speed bumps |
| **Anti-roll bar** | From below the front: the bar and its drop links | Skid pad, slalom, rock garden |
| **Steering** | From below the front: rack, tie rods, knuckles, both front wheels from above | Switchbacks, skid pad |
| **Engine** | Into the bay from above: pistons, crank, valves, through the glass block | Hill climb |
| **Clutch and gearbox** | Shafts, sleeves and forks, as in the Drive view's gearbox look | Gear changes anywhere |
| **Differential** | The ring gear and spider gears, front-on | Rock garden, tight turns |
| **Brakes** | Front left disc and caliper, close | Ridge descent, long straight |
| **Cooling** | Radiator, fans, thermostat and hoses, coolant coloured by temperature | Hill climb, idling after the summit |

The ten system cameras reuse the existing views' `LOOKS` data (frame node names and direction) wherever one exists,
so they stay correct if the model changes.

### 5.3 Picture in picture

With **Picture in picture** on (`B`), the driving camera fills the screen and the chosen system camera is drawn in a
corner window (a second viewport of the same scene: no second copy of the model). So one can drive the pothole lane
looking ahead and watch the front left strut at the same time. The windows can be swapped (`J`).
*Built (phase 4):* `scene/PictureInPicture.tsx` draws the scene a second time into a window 32 % of the width in the
top right, through its own camera rig; the casings are switched see-through or solid for that draw, whichever the
window's camera needs, and the shadow map is reused.

*Easier to find and to use (2026-12-16, `ui/PipControls.tsx`):* a **⧉ Watch parts** button (on the dock and the
touch layout's top row; marked with a dot until it has been used once) opens it on the suspension; the window's own
bar has a list of every camera, swap and close. On a road where the suspension is busy (pothole lane, rock garden,
the suspension road, the forest trail, the town's bumps) a tip offers it once a visit, on the camera that shows that
road best. Dragging inside the window turns the window's own camera, a pinch or the mouse wheel over it zooms, and a
double tap puts it back; the main view is not touched. On a touch screen it is 24 % of the width, higher, clear of
the pedals, and its system cameras look a little above their parts so they sit below the bar.

*Camera handling (2026-12-16):* a system camera now turns right round its aim point and from well above to well
below (it was limited to about 70° each way), and zooms from 0.35 to 3 times its distance. A drag from a driving
camera is a look round: let go while the car is moving and after 2.5 s the view goes back to the camera it came from
(Orbit picked from the list stays). A double tap or double click puts the camera back.

*Line of sight (world revamp phase 11, 2026-12-23, provisional):* a system camera low beside the car rises over ground that
stands between it and its parts (rock in the rock garden hid them at about a quarter of the places along its lines),
at once and only by what clears the lines from the parts' middle and both ends; it settles back at 0.8 m/s once clear,
1.5 m at most (`testDriveCameras.ts` `SIGHT`). For pictures, `&camera=suspension` (any camera) opens the test drive in that camera.

## 6. The learning layer

### 6.1 Always-on readouts (the side panel)

Grouped by system, each a small live figure:

- **Driving:** speed, rpm (dial with the rev limiter and the torque peak marked), gear, the slope under the car in %,
  the surface under each tyre, the weight on each wheel (kg) and the car's total with fuel and people.
- **Tyres:** a top-down diagram of the car with a circle at each tyre: its size is the load on it, its arrow is the
  force it is making, the ring round it is its friction circle. Load moving forward under braking and outward in a
  turn is plain to see.
- **Suspension:** a bar per corner for travel, red at the stops; the anti-roll bar and twist beam twist in degrees.
- **Driveline:** engine, input, carrier and both front wheel speeds side by side, so diff action and clutch slip show
  as unequal bars.
- **Heat:** coolant, thermostat opening, fans, brake temperatures front and rear, clutch heat.
- **Graphs:** the last 10 s of rpm, speed and the four corners' travel, scrolling.

### 6.2 In the 3D view

Shown only with the system camera that needs them, so the view stays clean:

- **Force arrows** at each contact patch (tyre force) and along each spring (its force).
- **Torque path:** the driveline parts tinted from the engine to the wheels by the torque they carry; the slipping
  clutch orange, the spinning wheel blue.
- **Heat colours:** brake discs, clutch disc and coolant, as in the existing views.
- **Labels:** small names on the parts in the frame, fading out after a few seconds of driving.

*Built (phase 4):* force arrows (`scene/forceArrows.ts`) with the suspension, anti-roll bar and steering cameras:
blue up for each tyre's load, green flat for the force it makes (orange while it slides), 1 m to 5 kN, drawn over
everything; spring forces are not drawn yet. The torque path (`DrivelinePoser.torquePath`) with the engine, gearbox
and differential cameras: each shaft's parts yellow by the share of full torque it carries (engine 150 N·m, a front
wheel 900 N·m), a spinning front wheel's parts blue, the slipping clutch orange over it. Labels are not built.

### 6.3 Moments

A watcher runs every step and recognises events worth explaining. Each one gives a short message with a reason and
the action `Replay` (slow, from the right camera):

| Event | Detected by | Message (example) |
|---|---|---|
| Bump stop hit | travel within 3 mm of the stop | Front left bump stop hit at 38 km/h: the spring ran out of travel. Slow down for potholes. |
| Wheel in the air | tyre load 0 for 0.2 s | Right front wheel off the ground: the open differential lets it spin and the car stops pulling. |
| Wheelspin | κ > 0.25 on a driven wheel | Front wheels spinning on gravel: weight moved back on the slope, off the driven wheels. |
| Lugging | rpm < 1300 at > 80 % throttle in gear 3–5 | Engine labouring at 1100 rpm on a 14 % grade: change down. |
| Stall | the existing stall | Stalled on a 15 % slope: hold the brake, clutch down, restart. |
| Rev limiter | rpm at 6400 | On the rev limiter: change up. |
| Lock-up and ABS | the brake model's ABS mode | ABS releasing the front brakes: the wheels were about to lock. |
| Brake fade | disc > 350 °C | Front discs at 410 °C and fading: use a lower gear down the hill. |
| Thermostat opens | opening > 10 % | Thermostat opening at 89 °C: coolant now goes through the radiator. |
| Fans on | the fan switch | Coolant at 99 °C, slow and climbing: the fans switched on. |
| Grounding | an underbody point touching | Sump touched the rock: 14 cm of ground clearance. |
| Understeer | front slip angle far above rear | Running wide: the front tyres are at their grip limit. |

Each message is shown once per zone visit, so it does not nag. All of them can be switched off.

*Changed 2026-12-16:* moments no longer pop up while driving (they got in the way of the road). Each kind is kept,
with how often it happened, in the Readouts panel ("What the car did"); challenge result cards likewise stay in the
panel's results after a brief HUD line. (An end-of-drive summary on Leave was tried and dropped at the user's word.)

*Built (phase 4):* every row above except a separate lock-up message (ABS covers it). A moment's message had a
`Replay` button: from 2.5 s before the event, at ¼ speed, through the camera that shows it (bump stop: that
corner's suspension camera; wheel in the air or wheelspin: differential; stall: clutch and gearbox; lugging and
the limiter: engine; ABS and fade: brakes; thermostat and fans: cooling; grounding: suspension; understeer:
steering). Understeer is the front tyres' mean slip angle over 0.1 rad and 0.06 rad above the rear's for 0.3 s
above 8 m/s. A zone visit ends when the nearest road's zone (roads.json) changes; "into the sea" and "set back on
its wheels" are status messages, always shown. The setting is *Moments* in the dock.

### 6.4 Challenges

One per zone, started by driving through its gate, timed or scored, with a result card that explains the outcome:

- **Yard:** hill start on the 15 % ramp without rolling back more than 20 cm.
- **Skid pad:** hold the circle at 40 km/h; the card shows the roll angle and the load on each tyre.
- **Pothole lane:** reach the end with no bump stop hits, as fast as possible.
- **Rock garden:** cross the rock crawl inside 150 s without grounding the sump and without losing drive for more than
  2 s (the time limit is provisional, from the test drives: the scripted driver takes the easy line in about a minute).
  The easy (yellow) line can be driven with nothing touching; on the hard (red) one the floor and the tank scrape, which
  is allowed: only the sump fails it, and every touch is listed on the card.
- **Hill climb:** summit without stalling and without the coolant passing 105 °C.
- **Switchbacks:** up and down without hitting the kerbs.
- **Ridge descent:** bottom with front discs under 150 °C. One run on the brakes alone ends near 180 °C; in second or
  third gear 70–130 °C. Fade (350 °C) takes about two runs on the brakes.
- **Forest trail:** a lap under a target time.
- **Town:** all six speed bumps under 20 km/h and stopped on every junction line.
- **Long straight:** top speed in each gear; the card draws the car's real gear chart from the run. Speeds count from
  where the car enters the straight (first gear runs out before the start gantry); at least three gears are needed.

Each card ends with a link to the system's own working view (for example **Open the Suspension view**), where the
same part can be studied on the bench.

## 7. Controls (provisional)

Task 2 is redesigning the controls for all views, and the test drive will follow what it settles on. Until then:

| Action | Keys | Mouse / pad |
|---|---|---|
| Steer | `←` `→` | Steering wheel on screen (drag), gamepad left stick |
| Accelerator | `↑` or `W` | Pedal on screen (drag, stays put), right trigger |
| Brake | `↓` or `S` | Pedal, left trigger |
| Clutch | `Shift` (left) | Pedal, `LB` |
| Gear | `E` / `Q` up and down, `R`, `N` | The gate on screen, `Y` / `X` up and down a gear (down from neutral is reverse) |
| Ignition | `I` | Button, `Start` |
| Handbrake | `Space` | `B` |
| Driving camera | `V` | `A` |
| System camera | `C` cycles | Camera bar, `Back` |
| Orbit camera | Mouse drag | Right stick |
| Sound | `M` | Settings |
| Places | `1`–`9`, `Home` the yard | Places in the dock's settings |
| Picture in picture | `B`; swap with `J` | `RB` |
| Slow motion | `T` (1 → ¼ → 1/10) | D-pad up |
| Pause / replay | `P` / `Z` | D-pad down / left |
| Back to the yard | `Home` | |

*Full screen (added 2026-12-16):* the test drive is an immersive view (`WorkingView.immersive` in the core): while it
is open the explorer's header, parts list, breadcrumb and toolbar are put away and the 3D view fills the window. A
slim bar along the top has **Leave test drive** (as Esc, for touch screens), **Full screen** where the browser
allows it (it also asks a phone for landscape; iPhone Safari cannot, so the button is not shown there) and
**Readouts**, which opens the side panel as a drawer. Leaving puts everything back. The layout keeps clear of a
phone's notch (`viewport-fit=cover` with safe-area insets), and a phone held upright is told to turn sideways.

*Touch screens (added 2026-12-16, `ui/TouchDrive.tsx`; redesigned the same day for two thumbs):* phones and
tablets get their own layout, landscape only (held upright, a screen asks to turn the phone; opening the test drive
from a tap also asks for full screen and landscape where the browser allows). The first layout put all three pedals
under the left thumb, so clutch and accelerator could not be held together. Now the thumbs work as the feet do,
with a layout for each way of steering (chosen on the first-time card or in Settings, Steering):

- **Tilt** (the phone is the wheel; full lock at 40°, a 2° dead zone, **Centre** and **Reverse tilt** in Settings,
  iPhones ask permission): left thumb, the **clutch** alone at the left edge with the handbrake beside it; right
  thumb, **brake and accelerator** side by side at the right edge with the gear lever just inside them.
- **Wheel** (the 900° wheel, 450° each way, one to one with the car): left thumb, the wheel, with the clutch as a
  strip at the very edge beside it; right thumb, brake and accelerator, the gear lever and the handbrake. Let go,
  the wheel winds back as caster would: fully from 20 km/h, a fifth as fast at a standstill, so it is still turned
  after the thumb has been on the clutch at a junction.

The **clutch** (`ui/TouchClutch.tsx`) is worked as a left foot works it: put the thumb on it and it is fully down,
slide the thumb down and the pedal comes up with it through the biting point (a blue band on the pedal, 90 % to 30 %
of its travel) to fully up; lift the thumb and it comes up through the keys' ramp and anti-stall from where it
was. Its whole height is its travel, so the bite has most of the pedal to be found in; a phone that can vibrate
ticks as it starts to bite. With the thumb on it the player has it entirely (no automatic clutch). **Brake and
accelerator** (`ui/TouchFoot.tsx`) are one pad: the thumb presses the one it is on, higher for more (the top sixth
fully down), and rocks across from one to the other without lifting. Along the top: speed, revs and gear, the
engine, the camera list, **⧉ Watch parts** (the corner window), **?** (how to drive) and Settings, which opens as a
sheet down the right side. The first time, a card shows the two thumbs' jobs, how to pull away, and the corner
window; **?** shows it again.

*Cameras and settings:* the camera buttons are now two lists, **Camera** and **Corner** (picture in picture: off,
or any driving or system camera), with **Swap** while the corner is on; the keys `V`, `C`, `B` and `J` still
work. Settings are grouped: Camera, Steering (touch), Time and replay, Places (a list), Driving aids, Sound and
display, Controller.

*Every control can be reassigned.* Keys: the dock's **Keys** drawer (click an action, press the new key; kept in
the browser). Controller: **Settings, Controller (gamepad, wheel, pedals)** (`ui/PadPanel.tsx`, bindings in
`sim/padBindings.ts`, kept in the browser). Click a control, then press its button, or push the pedal, stick or
wheel all the way and let go. Letting go also measures the input's rest and travel, so a wheel's pedals that rest
at −1 (or +1) and run to the other end work, as do browsers that report an untouched axis as 0. Any action can go
on any button or axis direction; giving an input to one control takes it from whichever had it. Each row shows how
far its input is pressed now. Esc cancels; **Reset controller to defaults** puts back the table above.

*Analogue or on/off.* Accelerator, brake, clutch, handbrake and both steering directions each have a switch. An
axis or a trigger starts **analogue**: the control follows how far it is pressed (pedals from 4 % in; steering
with a 12 % dead zone and a |x|^1.6 curve, then the same speed limit as the keys). Any other button starts
**on/off**: it works as a key does, through the keys' ramps and, for the clutch, the anti-stall. A controller
button held on/off is kept apart from the keyboard's keys, so letting go of one never lets go of the other. An
analogue clutch goes straight to the pedal, as the on-screen pedal does; the anti-stall still adds its foot.

*Defaults:* the browser's standard mapping (`defaultPadMap`): triggers analogue, `LB` and `B` on/off, `Y` up and `X`
down (*provisional*: the top button changes up), and the rest as in the table. A non-standard controller (most
wheels) gets the same numbers, which may not match its labels; the connect message says to set it in Settings.

*Anti-stall (phase 5):* it now does what a driver's left foot does in three more cases. When braking to a stop in
gear, it presses the clutch quickly once the revs fall towards idle. When the revs collapse (pulling against the
handbrake), it presses faster the nearer the engine is to stalling. And when pulling away in too high a gear, it
keeps the clutch slipping until the gearbox side turns fast enough. With anti-stall off, the engine stalls in each
case. The stall message now names the cause: either the clutch came up too fast, or the revs fell too low in gear.

*First drive (2026-12-29):* the anti-stall is on for a visitor's first drive, and a line over the view says so and switches it
off, until the car has driven 20 m (`ui/FirstDriveNote.tsx`). Later drives start without it, as decided on 2026-12-16, unless
the visitor has set it, there or in Settings; the choice is kept between visits.

The Drive view uses `A`, `S`, `D` for clutch, brake and accelerator. With steering added, `A` and `D` are needed for
other things, so the test drive moves the clutch to `Shift`. That difference is left for task 2 to resolve.

## 8. How it is built

### 8.1 Files in the model pack (`models/vehicles/aster-a1/`)

| File | What it holds |
|---|---|
| `world/build.py`, `world/zones/*.py`, `world/materials/` | Builds the world in Blender (section 3.6); the source of truth |
| `world/export/` | Generated by `world/build.py`, not edited: terrain chunks (glTF), `height.bin` (baked land grid), `surface.png`, `roads.json`, `features.json` |
| `src/world/terrain.ts` | `height()`, `surface()`: baked land + roads + features, and the feature grid. No 3D code; tested |
| `src/sim/vehicle.ts` | The body, corners, tyres and contact: section 4. No 3D code; tested |
| `src/sim/tyre.ts` | The tyre force model and the surfaces' grip |
| `src/sim/contactPatch.ts`, `looseGround.ts`, `movables.ts`, `feel.ts` | The tyre on uneven ground, loose surfaces, cones, vibration on phones (world revamp phase 6) |
| `src/sim/testDrive.ts` | Joins `vehicle`, the extended `Drivetrain`, `BrakeSystem`, `steer()` and `EngineCooling`; the fixed-step loop; time scale; the replay buffer |
| `src/sim/moments.ts` | The event watcher, section 6.3 |
| `src/sim/challenges.ts` | Gates, scoring, the result cards' figures |
| `src/sim/testDriveStore.ts` | The view's zustand store: open, camera, picture in picture, time scale, readouts |
| `src/scene/World.tsx` | Terrain chunks and levels of detail, roads, rocks, props, sky and fog, the floating origin |
| `src/scene/TestDriveRig.tsx` | Moves the car from the state: calls the shared posers below |
| `src/scene/pose/*.ts` | The moving-part code pulled out of `DriveRig`, `SteerRig`, `SuspRig` and `BrakeRig`, so the bench views and the test drive share it |
| `src/scene/TestDriveCameras.tsx` | The driving and system cameras, picture in picture |
| `src/ui/TestDriveControls.tsx`, `TestDriveReadouts.tsx` | Controls overlay and side panel |
| `tests/terrain.test.ts`, `vehicle.test.ts`, `testDrive.test.ts` | See section 9 |

Pulling the posers out of the four existing rigs changes those files but not what they do; their tests and the
bench views must behave the same afterwards.

### 8.2 What the core (`packages/core`) needs

The core knows nothing about cars and should stay that way. The test drive needs four general additions:

1. **A world slot:** `WorkingView.World?: ComponentType` drawn inside the canvas, outside the model's root.
2. **Camera ownership:** `WorkingView.ownsCamera?: boolean`. When set, `CameraRig` and the orbit limits (`maxDistance
   14`, `maxPolarAngle`) stand aside and the view moves the camera itself.
3. **A pose for the model root:** a way for the view's rig to set the root's position and rotation (for pitch, roll
   and bounce), which `ModelView` keeps and does not reset.
4. **A second viewport** for picture in picture: an optional `Inset` the view can provide, drawn with scissor in a corner.

The contact shadow and the home lighting are switched off when a view provides a world.

### 8.3 What the model needs (`blender/build.py`)

- **Differential:** the spider gears and side gears are now part of one mesh (`Trans_Differential`). Split them into
  their own nodes with rotation data, so the differential camera can show them turning when the wheels' speeds differ.
- **Handbrake:** lever, cables to the rear drums, and the drums' shoe expander. *Done (phase 4).*
- **Rotation data on the rear wheels**, if not already present, so all four can spin at their own speeds.
- **Underbody contact points:** six named empties (sump, gearbox, beam, sills) for section 4.7.

### 8.4 Performance budget

Desktop, 60 frames a second: physics under 3 ms a frame (about 66 driveline steps and 16 body steps per frame, each
cheap), terrain under 150 000 triangles drawn, the car model as today. Terrain chunks are built in a web worker so
driving into a new area never stutters.

*Measured (phase 5, 2026-12-16, headless Chrome on a desktop GPU at 1280 × 720):*
- **Graphics levels, sharpness and frame rate on laptops and phones: `PERFORMANCE.md` (2026-12-21).** The figures below are older.
- Physics: 0.22 ms a frame. Posing the car: 0.25 ms.
- Terrain: 127 000 triangles at the long straight.
- Drawing (20 frames back to back, the GPU waited for): 6.6–6.9 ms with 835 draw calls in the chase camera.
- The car's parts under the bonnet (engine, gearbox, clutch, and the AC's compressor and lines) are a third of
  those draw calls. The solid body hides them from the chase and trackside cameras, so those cameras now leave
  them out. A pixel comparison found no change in chase and 8 pixels in trackside, out of 921 600. Drawing then
  takes 3.8 ms at the yard and 4.6 ms in the forest, with 497–535 calls.
- The orbit, bonnet and system cameras still draw everything. The bonnet camera's 0.3 m near plane cuts the
  bonnet's back edge just under the picture, so the engine shows through a thin strip, mostly behind the
  controls dock.
- The tree scatter costs about 0.7 ms in the forest and nothing measurable at the yard. Phones (task 3) will need the 0.5 m terrain level only right under the car and
lower shadow quality.

## 9. Testing

The simulation has no 3D code, so it is tested like the other systems (`node --test`):

- **Terrain:** grades on the hill climb match the map; a pothole's depth and a rock's height are what the map says;
  `height` is continuous across chunk edges.
- **Standing still:** parked on the 15 % ramp with the brake on, the car does not creep (< 1 cm in 10 s). On the flat,
  the static loads come out at `RATES.load` within 2 %.
- **Hill climb:** at full throttle from rest, the car makes 22 % in first and fails in third; a stall happens if the
  clutch is dumped in third.
- **Suspension:** a 10 cm pothole hits the front bump stop at 40 km/h and also at 15 km/h (section 3.2). Body bounce frequency
  on the flat is 1.3–1.6 Hz.
- **Steering:** at walking pace on full lock, the turning circle matches `turningCircle()` within 5 %.
- **Differential:** with one front wheel lifted, its speed rises and the car does not move off.
- **Brakes:** from 100 km/h on asphalt the car stops in 40–46 m with ABS on (27.8 m/s at about 0.9 g); the descent in neutral brings the front
  discs past 350 °C, in second it does not.
- **Cooling:** the summit climb from cold opens the thermostat and switches the fans on.
- **Replay:** recording and playing back gives the same poses.
- **Handling (phase 5, `tests/handling.test.ts`):**
  - Air drag: top speed in fourth and fifth is 145–180 km/h, and the coast-down from 120 km/h is about 0.45 m/s².
  - ABS works in reverse.
  - Driven through the real key ramps and speed limit, the car stays composed at 50, 80 and 110 km/h: body slip
    stays under 6° and all four wheels stay down in lane changes, slaloms, a held bend, and lifting off mid-bend.
    Measured: 0.46–0.72 g and body slip up to 4.5°. At the input the keys allow at 80 km/h, the steering is a
    lesson in itself. A quarter of full lock (four times what the keys give) lifts the inside rear wheel, and the
    car falls into a slide that a straight wheel does not recover.
  - Anti-stall: braking to a stop in third and braking out of reverse do not stall. Pulling against the handbrake
    and pulling away in third on the gamepad's trigger do not stall either. With anti-stall off, the engine stalls
    and the message says why.
- **Phase 5 logic (`tests/phase5.test.ts`):** the gamepad mapping, the trackside camera's points, the world-to-scene
  turn, and the sound mix.
- **Controls (`tests/controls.test.ts`):** a wheel pedal axis resting at −1 as an analogue clutch; plain buttons
  on/off and triggers analogue; any action on an axis; learning a button, a pedal (reported as 0 until touched)
  and a stick; and in the store, pulling away on an analogue clutch pedal with anti-stall off, and a controller
  button letting go without letting go of a key held on the keyboard.
- **Engine sound (`tests/engineSound.test.ts`):** see 11, *Sound*.
- **World revamp phase 6:** `contactPatch`, `relaxation`, `roughGround`, `lowThings`, `looseGround`, `movables`, `feel` and `cost`
  (`tests/*.test.ts`), one for each step: the tyre over a rock, slip building up, gravel against asphalt, stones and stumps, loose
  ground, cones, vibration, and what the physics costs (at most 95 ground lookups a millisecond).
- **Existing tests** all still pass with the `Drivetrain` extension switched off.

## 10. Building order

Each phase ends with something to drive.

1. **Flat test pad.** World steps 0, 1 and 4a (section 3.6). Core additions (world slot, camera ownership, root pose). `vehicle.ts` and `tyre.ts`, the
   extended `Drivetrain`, steering and brakes joined up. A flat 400 m square with cones; chase and orbit cameras;
   controls and a minimal panel. *Done when:* the car can be started, driven, steered, braked and parked, and the
   engine, gearbox, steering and brakes move as in their bench views.
2. **Terrain and suspension.** World steps 2, 3, 4b and 4c; `terrain.ts` reading the export. Suspension
   from the world; posers pulled out of the four rigs; the suspension cameras. *Done when:* the pothole lane and the
   rock garden work and look right from the suspension cameras.
3. **Every zone and system.** World steps 4d–4h and 5–7, surfaces, cooling, fuel, the differential, underbody contact, slow
   motion and pause, every system camera, the readouts. *Done when:* each zone shows what section 3.2 says it shows.
4. **Learning layer.** Moments, replay, picture in picture, force arrows and torque path, challenges and result cards,
   the handbrake in the model. Documentation (this file, the README, `docs/ADDING_A_MODEL.md` for the core additions).
   *Done 2026-12-16* (see 4.6, 4.9, 5.3, 6.2, 6.3). Left: spring force arrows, part labels, the readout graphs and
   the tyre diagram of 6.1.
5. **Polish.** Engine and tyre sound (the engine note following rpm and load is itself a lesson), gamepad, trackside
   cameras, performance pass. *Done 2026-12-16.*
   - Sound (`sim/sound.ts`, `sim/engineVoice.ts`, `scene/carSound.ts`) is Web Audio: tyre squeal past
     grip on hard ground, crunch on loose ground, road roar and wind, and a knock for bump stops and solids. The
     engine is a physical model of this engine, with short recordings round it (see 11, *Sound*). It starts on the
     first press, pitches down in slow motion, and is quiet when paused. `M` or Settings turns it off.
   - Gamepad and trackside camera: see 5.1 and 7. Every key and controller input can be reassigned, and the
     pedals and steering can be analogue or on/off (7, *added 2026-12-16*).
   - Performance: see 8.4.
   - A handling and controls check fixed four things. The body had no air drag. ABS did not work in reverse.
     The anti-stall let the engine stall when stopping in gear, against the handbrake, and when pulling away in
     a high gear. The stall message blamed the clutch in every case. See 4.5, 7 and 9.
   - Left: the bonnet camera's near-plane strip (8.4), spring force arrows, part labels, and the readout graphs
     and tyre diagram of 6.1.
6. **Second round of feel (2026-12-16).**
   - Off the course: Reset (`↺ Reset`, Backspace, Settings) puts the car on its wheels, stopped, on the nearest road
     from anywhere on the island (it used to set it down in place past 15 m from a road), never on the escape lane's
     bed or the rock garden. Into the sea comes back on a road too, not the beach it rolled off. Far from every road
     for 4 s, or driven without moving for 4 s (wedged, beached, on the sills, against the handbrake), the HUD offers
     Reset.
   - Handbrake as a switch: a tap puts it on or off (also the parking hold a new place starts with); held longer it
     works only while held, for a handbrake turn. With it on and the driver pulling away, the HUD says so. A
     controller's handbrake stays a plain lever.
   - Orbit stays: a look round no longer glides back to the chase camera as the car drives on; it follows the
     car's heading with the chase camera's lag. Double tap goes back.
   - The starter's square-wave whirr (heard as a beep) is gone; the engine's own model turning over is the sound.
   - Anti-stall off by default: the clutch is the driver's own; Settings turns its foot on.
   - No loading words after the first screen: a small spinner instead; only failures are written out.
   - After 30 s of loading (2026-12-25, *provisional*), a card replaces the silence (ui/LoadingPanel.tsx): what is
     still loading, how much of the island has come in and when its last file came (a slow network keeps them coming;
     a hang does not), the page's last errors, the graphics level, chip and browser, and two buttons: Reload, and Reload
     on Light with the physics on the page. A screenshot of it says what is stuck on a phone nobody can debug.
   - The first screenshot of it (an Android phone, Mali-G615, 2026-12-25) showed the island all in for 42 s and stuck at
     "Getting the island ready…", with one error: the sound handed Web Audio a value that is not a number. The throw
     came every frame inside the canvas's frame, so the island's warm-up after it and the drawing never ran: the
     screen stayed the sky's colour. Now the sound leaves such values out and cannot throw out of the frame, and a
     camera or car not at a number, or such a sound value, is said once on the card (titled "Something went wrong",
     shown after loading too), with the figures it came from, to find where the value starts.
7. **Third round (2026-12-17).**
   - Reset is a small `↺` button, always on screen (touch bar and dock; Backspace). On a road it puts the car back
     on its wheels where it is (the same spot across the road, kept 1 m inside its edges, facing along it); on made
     ground off the roads (the yard, the hill-start ramp, gravel areas) it stays where it is too. Anywhere else, or
     on ground steeper than 35 %, it goes to the nearest road. Off the course the button glows and one line points
     at it; the yard and the ramp no longer count as off the course.
   - A car set upright by the righting on ground too steep to stand on (a cliff, a bank: it only tumbled down again)
     goes to the nearest road instead.
   - The shore's shallow water has no grip at all; the tyre's slide-to-peak ratio was then 0 / 0 and the whole car
     turned to NaN (it vanished and the sound failed). Fixed in `tyre.ts`, and the store now puts the car back where
     its numbers were last sound if anything else ever does it.
   - Replay is back as a small `⏪` button (and `Z`): it plays the newest moment slowly from its camera (a dot shows
     there is one), else the last 12 s. Each moment in the Readouts list has its own Replay while the recording holds it.
   - A finished challenge's line (the hill start's, say) stays 8 s with a Result button that opens its card (1.5 s
     was too short to see).

## 11. Open questions

- **Controls:** final keys and on-screen controls come from task 2.
- **Island or larger?** 1.2 km keeps it quick to cross and cheap to draw. A bigger world would need streaming the
  height data.
- **Sound** is listed for phase 5. It could move earlier: hearing the engine labour is one of the clearest signals.
  *Built in phase 5; the engine replaced 2026-12-16 by a physical model, and 2026-12-26 by the voice the user picked
  in a listening test (below).* The first version was a sawtooth at the
  firing frequency, and treated the engine as a four (rpm / 30 Hz); the Aster's engine is an inline three
  (ENGINE_RIG.md: firing order 1-3-2, every 240°), whose note is at rpm / 40 Hz with the three's uneven thrum.

  Ways to make it accurate without recording, as weighed: (1) recorded loops crossfaded or granulated by rpm, the
  games' usual way, need recordings of a car like this one at many revs and loads (free CC0 sets exist, such as
  OpenGameArt's racing engine loops, but they are other engines); (2) neural synthesis (DDSP, pulse-train and
  resonator models) needs recordings to train on; (3) a physically informed model, after Baldan, Lachambre,
  Delle Monache and Boussard (2015), needs only the engine's own facts. (3) is built: `sim/engineVoice.ts`, run in
  an AudioWorklet (`scene/engineWorklet.ts`), with the oscillator note kept only where AudioWorklet is missing.

  That first model, until 2026-12-26: the crank turns at the simulation's revs; each cylinder's exhaust valve opens 130° after it fires and
  lets out a blowdown pulse (120° long) as strong as its load, with a 9 % spread from firing to firing, the
  cylinders 240° apart. The pulses run down three manifold runners (0.36 to 0.48 m) into a chain of waveguide tubes
  with the exhaust's parts and lengths from the model (`Exhaust_System` runs 3.1 m along the car): converter, front
  pipe, centre resonator, mid pipe, rear silencer, tailpipe, about 3.7 m with the manifold, gas at 510 m/s. Each
  change of section reflects part of the wave (the chambers' areas are their effective ones, the perforated pipe
  through them included), the converter and silencer damp the highs, the open tailpipe reflects most of the wave
  back and radiates the rest. The intake draws suction pulses out through runner, plenum, duct, airbox and snorkel,
  louder with the throttle open; the firing knocks ring three block resonances. The camera's place sets the mix
  (`listenerMix`): behind the car the exhaust leads, in front the intake and engine; from the bonnet camera the
  cabin's walls take the highs; far away it falls as 1/r and loses its highs to the air.

  Measured (`tests/engineSound.test.ts`): the firing harmonics (75, 150, 225 Hz at 3000 rpm) stand over four times
  above the half orders between them, and the same code built as a four puts its note at 100 Hz; full load is
  about 10 dB louder at 5000 rpm than at 900 and 3 times the overrun at the same revs; switched off it falls
  silent; one second of sound takes about 20 ms to make (2 % of one core). In the browser: silent off, 0.015 rms
  at idle, 0.17 to 0.20 revving or pulling. What is still guessed: the valve timing, the chambers' effective
  areas and losses, and the block's resonances.

  *Replaced 2026-12-26.* That model hummed: at 3000 rpm and full load 12 % of its energy was above 160 Hz, below which
  a phone plays little. Three candidates were made to be heard against it (docs/sound/README.md), and the user picked
  **D, warm hatch**, as it was. The voice now has six parts, each with its own level and side for where the camera is:
  exhaust (sharp blowdowns through unequal runners, an open rear silencer, crackle off the accelerator after a hard pull),
  weight (the block and body shaken by each firing, overdriven so that its overtones carry the low note), intake,
  mechanical (injectors, tappets, chain, pumps), tyres (road, wind, loose ground, stones in the arches, squeal), and the rest
  (gears' whine, starter, gear lever). Starter, lever and squeal are six short CC0 recordings (`sounds/`). The place comes
  after the parts: the ground's echoes outside; in the cabin the bulkhead, the box's boom and its short echoes.
  **The recipe (`RECIPE`) is the user's choice by ear: no change to it without samples to hear first.**

  The load is the torque that burning makes, worked out from the frame (`burningTorque`), so the limiter's cuts and the
  overrun are heard, and a replay sounds as the drive did.

  Checked: `docs/sound/check.ts` (the voice alone) and `docs/sound/live.ts` (everything the game plays, recorded in Chrome)
  hold it against the pick over eight moments, outside and in the cabin: levels within 0.2 dB of each other as picked, no
  third octave more than 1 dB out, and the whole as loud as the sound before it. One second takes as long to make as with
  the model before (about 40 ms each, side by side on a busy laptop). *Provisional*, since the listening test had only the
  views from behind and inside: how the parts change towards the front and beside the car (`LISTENER.front`, `along`), and
  loose ground other than gravel. Not checked: a real phone.
- **Damage:** this design has none. A *wear* layer (pad thickness, clutch wear over a session) would fit the idea
  of mechanisms without crashes, if wanted later.
- **Ridge descent length:** at 840 m (760 m of it at 14 %) one run may not heat the front discs enough to show
  fade. Options: a higher summit, a longer descent looping round the ridge, or a challenge of two runs back to back.
  *Answered in step 8 (2026-12-15):* one run ends near 180 °C on the brakes alone, so fade needs about two runs; the
  challenge's limit is 150 °C, which riding the brakes fails and a low gear passes.
