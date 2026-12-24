# What the car may drive through: one table of kinds

Task 10 phase 2 (`PERF_PHYSICS_REVAMP.md` decision 7 and 8). **The world build reads this file** (`world/wb/collision.py`): for every
drawn object it takes the first row whose pattern matches the object's name (shell-style: `*` any text) and does what its kind
says. An object no row matches stops the build's collision step with its name, so nothing new is left out unnoticed. The
pieces go to `world/export/collision.bin` (the game: `src/world/terrain.ts` `addFitted`); `collision.json` beside it counts them.

The kinds:

- **solid**: the car cannot pass. The build takes what the object draws between 0.2 and 1.4 m over the felt ground (the car's
  bumpers, doors and arches) and, where it reaches further, between 1.4 and 1.9 m (its roof), on a 4 cm grid; groups the cells
  that touch into things (a barrier's rail, posts and bolts are one thing; a bolt standing alone is a thing too); and cuts each
  thing into convex pieces (round ones as cylinders, the rest as hulls of up to 16 sides), at most 16 a thing, more for a long
  rail. A piece is cut again until it fills 90 % of its hull and no part of it is more than 8 cm from what is drawn. Each piece
  stands from 0.3 m under the ground to the top of what is drawn over it. Anything thinner than 12 cm is felt 12 cm thick,
  both faces pushed out evenly. The felt ground here is the game's `height()`; over the shapes with steps (pads, slabs, the
  ramp, the arrester bed, kerbs) the highest of it within 10 to 20 cm, so a drawn step face counts as the ground's, not as a thing.
- **ground**: part of `height()`, or too low for the body to meet (under the floor's 0.2 m): road furniture flat on the road,
  paint, kerbs, ramps, humps, the rock field. Decision 8: anything a tyre can climb is ground.
- **movable**: knocked over and pushed by the car (`src/sim/movables.ts`), not cut into pieces: the features say where.
- **drive-through**: drawn but felt by nothing: plants the car pushes through.
- **sight**: every object in the sights' collections (`WB_Sights`, `WB_Moving_sights`), whatever its name. Since task 10
  phase 3 (*provisional*): the still ones are fitted piece by piece as **solid** is, and their hand-written boxes and
  cylinders (which stood over doorways, gaps and the space under arches) are left out; what a car climbs on them is ground,
  not solid: each cell's highest face up over something drawn under it (its lowest where the space under it is open: a
  floor under a lintel), where every rise from the ground or the top beside it is no more than 0.25 m (a squared step; the
  scatter's rounded stones go to 0.45), a top higher than that only over something drawn under it (steps, a plinth, the
  dolmen's base, a low wall, fallen stones), and only where the tops within 0.18 m of it differ by no more than that (a
  tyre's footing: a battered wall's face or a roof's eaves, a little higher every 4 cm, is not climbed). Sent to the game as
  grids of heights (collision_sights.bin's tops, felt as the scatter's small stones are). Two passes: the tops over the bare
  ground, then every object's band over the felt ground with them (a car up on a plinth meets what stands 0.2 to 1.4 m over
  it). A face higher than a rise beside open ground stays solid (a stair's side).
  The animals (sheep, deer) keep their hand-written cylinders: the sheep walk away from a slow car (`src/sim/sightReactions.ts`).
  The moving parts (a bell, a door's leaf, the lens, the sails, gulls, swans) are out of the car's reach or ride on a fitted
  still part, and have no solid of their own.
- **scatter**: the scatter's kinds, whose shapes are fitted to their near models by kind (`wb/collision.py` `fit_scatter`, below).
  The recipe's `solid` in `wb/scatter_kinds.py` still says which kinds are drive-through and which placements are low enough to
  be ground (under 0.45 m: `src/world/lowThings.ts`); the fitted `fit` beside it in `scatter.json` is what the game meets.

*All provisional (not asked):* thin posts and fence panels stay solid for now; the brief's "break when hit" (posts and panels as
movables that push back) waits for the movables to push back on the car at all (K6), see section 7 of the brief.

| pattern | kind | why |
|---|---|---|
| `Road_*` | ground | road surfaces |
| `Lines_*` | ground | road markings |
| `Studs_*` | ground | road studs, a centimetre high |
| `Manholes_*` | ground | flush with the road |
| `Drains_*` | ground | flush with the road |
| `Junction_*` | ground | road surface |
| `Pad_*` | ground | the yard's and the skid pad's surfaces |
| `Kerbs_*` | ground | kerbs are in `height()` |
| `Pavement_*` | ground | pavements are in `height()` |
| `Challenge_*_Lines` | ground | paint |
| `Challenge_*_Gantries` | solid | timing gantries over the road: posts and beam |
| `Challenge_*_Board` | solid | a challenge's board on its posts |
| `Forest_TrailDetail` | ground | ruts and gravel, in `height()` |
| `Mountain_Barriers_*` | solid | w-beam barriers: rail and posts |
| `Mountain_Signs_*` | solid | sign boards and their posts |
| `Mountain_EscapeLane_Bed` | ground | the arrester bed, in `height()` |
| `Mountain_EscapeLane_mt_concrete_edge` | solid | its kerb: where it stands up from the road (up to 0.6 m over the felt ground) it is felt as a kerb, its top level with the bed (provisional) |
| `Mountain_EscapeLane_mt_marker_white` | solid | the bed's marker posts |
| `Mountain_EscapeLane_mt_*` | solid | its sign and post |
| `Mountain_Lookout_Park` | ground | the lookout's car park |
| `Mountain_Lookout_mt_concrete_edge` | solid | its kerb, the same (up to 0.3 m over the felt ground; provisional) |
| `Mountain_Lookout_line_white` | ground | paint |
| `Mountain_Lookout_mt_paving` | ground | paving |
| `Mountain_Lookout_mt_*` | solid | the railing, bench, board and its post |
| `Potholes_signs` | solid | signs |
| `Potholes_*` | ground | cracks and patches in the road |
| `RockGarden_field` | ground | the rock crawl, felt as drawn (`rock_field.bin`) |
| `RockGarden_marks` | ground | paint dots on the rock |
| `RockGarden_cairns` | solid | the lines' cairns |
| `RockGarden_gauge` | solid | the clearance gauge |
| `RockGarden_key` | solid | the key board on its posts |
| `Zone_SkidPad_Cones` | movable | cones, knocked over (features `movable`) |
| `Zone_SkidPad_TimingGates` | solid | the gates' posts (the photocell stands in it are movables, left out by position) |
| `Zone_SkidPad_Board` | solid | board |
| `Zone_SkidPad_*` | ground | paint, tyre marks, the run-off |
| `Straight_TimingLines_*` | ground | paint |
| `Straight_*` | solid | boards and gantries along the long straight |
| `Suspension_Humps` | ground | in `height()` |
| `Town_SpeedBumps` | ground | in `height()` |
| `Town_StopLines` | ground | paint |
| `Town_PavementCorners` | ground | pavements |
| `Town_CornerAprons` | ground | road surface |
| `Town_*` | solid | buildings, lamp posts, railings, bins, benches, the shelter, signs, bollards |
| `Zone_Yard_Slabs` | ground | concrete |
| `Zone_Yard_Joints` | ground | concrete |
| `Zone_Yard_Apron_Edge` | ground | concrete |
| `Zone_Yard_Paint_*` | ground | paint |
| `Zone_Yard_Ramp` | ground | the hill-start ramp, in `height()` |
| `Zone_Yard_Ramp_Line` | ground | paint |
| `Zone_Yard_*` | solid | the ramp's barrier and sign, the workshop, the fence, fingerposts, the gate's board, tyre stacks |
| `Terrain_*` | ground | the land |
| `Sea` | ground | the sea is a hard edge of its own |
| `Stones` | ground | loose stones, drawn only |
| `Scatter_*` | scatter | fitted by kind |

## The scatter's kinds

Each solid kind's near model, at scale 1 in its own axes, as `fit` in `scatter.json`; the game turns and scales it with each
placement (`src/world/terrain.ts` `buildSolids`).

| kinds | fitted as | why |
|---|---|---|
| fir, fir_young | a cylinder round the trunk at its foot (0.2 to 0.3 m up), off the origin where the trunk is | needles and branches are brushed through; the trunk is what stops a car |
| broadleaf, broadleaf_b | the trunk's footprint at its foot as hull pieces, where one round post would miss it (broadleaf_b forks into stems at the ground) | the same |
| outcrop, rock_l, rock_m, beach_rock | the rock's footprint in the band as up to 10 hull pieces, to the recipe's height (*provisional*: they were ellipsoids, whose round outline left up to half a metre of drawn rock unfelt) | rock stays solid |
| fallen_trunk, driftwood, stump, wall | the footprint as up to 8 hull pieces | the same |
| rock_s | fitted, but every placement is under 0.45 m: ground | a tyre climbs it |
| hedge, gorse, bush, fern, flowers, grass | drive-through (the recipe writes no solid) | plants the car pushes through (*provisional*: a hedge is soft enough) |
