# World revamp: quality, realism, physics, speed

Status: **all eight phases done**, phase 8 committed (pull request #27); **phase 9** (the town by day and night, added after the brief) committed, pull request #29; **phase 10** (what phase 9 left) committed, pull request #32; **phase 11** (the finish) done 2026-12-23 (the phone level stays provisional until a real phone is measured; see section 7). Tracker task 7. This is the brief for the session that does the work.

The user's request: take the existing test-drive island up a level in graphics and realism, on phones too. Make the plain
land interesting, make the rocky roads much better, improve the physics, and keep it fast. **No new world, no new
roads, no new zones.** New sights along the existing roads are wanted (phase 4b).

## 0. Start here

1. Read, in this order: `TRACKER.md` (two folders above the repo), this file, `world/README.md` (how the world is built,
   and "Things learned the hard way"), `docs/TEST_DRIVE.md` sections 3.4, 3.5, 4.2, 4.4, 8.4 and 9.
2. Set tracker task 7 to `working`. Branch `feature/world-revamp` from an up-to-date `main`.
3. Look at `docs/revamp/before/*.jpg`. Those are the pictures to beat.
4. Do the phases in section 5 in order, **one session per prompt in section 8** (the first covers phases 0 to 2; "phase 0" is
   this section plus the branch and baseline). Each ends in a state that could ship. Tick the table
   in section 7 as you go.

Paths below are relative to `models/vehicles/aster-a1/` unless they start with `packages/` or `apps/`.

### Must not change

- **The map:** `wb/layout.py` `NODES`, `ROADS`, `KINDS`, `PADS`, `FLATS`, `SEED`. Road centrelines, grades and widths stay
  byte-identical in `roads.json`.
- **The zones, the challenges and their rules.** Every design number in TEST_DRIVE 3.2 still holds. *Exception (user, 2026-12-22): zone 4, the rock garden, is rebuilt in phase 8 (8A); its features, rules and numbers change with it.*
- **Drawn = felt.** What a tyre feels is within 1 cm of what is drawn (`tests/terrain.test.ts` against `probes.json`). A
  shape a tyre would feel exists in both Blender and `src/world/terrain.ts`, from the same parameters.
- **No 3D code in `src/sim/` or `src/world/terrain.ts`.** No allocation in the physics step.
- **The car model** (`model.glb`, part names, rigs, system cameras). The car may be *drawn* more cheaply, never changed.

### The user's standing rules

- Never mention the AI assistant in commits, pull requests or GitHub comments (no co-author trailer, no "generated with").
- Commit, push and deploy only when the user says so. `world/export` (about 40 MB) is in git, and every rebuild that
  changes it adds to the history: commit the export once per phase at most.
- Don't wait for answers: take the recommended option, mark it provisional here, carry on.
- Update the tracker, `world/README.md` and section 7 as work happens. After a world rebuild, build it into the user's
  live Blender too and check it there yourself.
- Textures and models: Poly Haven (CC0) through `materials.fetch`, credits written by the build. No personal details in
  any request.

### Live in Blender

The user wants to **watch the work happen in `world/world.blend`**, open in their Blender. This holds for every phase that changes
anything made in Blender (2, 4, 4b, 5, parts of 1, 3 and 6).

- **First:** check with `get_addon_status`, then that `bpy.data.filepath` is `world/world.blend`. If another file is open with unsaved changes,
  ask before opening it. If Blender is not reachable, tell the user once, go on headless, and bring the result in live later.
- **Work in that file and its main scene**, at the real place on the island, through `execute_blender_code`. No hidden scene, no
  separate .blend. Small steps (one sight, rock or area per call), so things appear one by one.
- **Show where you are:** turn the open 3D viewport to what you are working on when you start each piece, in material preview. Between
  pieces leave the view alone: the user may be looking round.
- **Drafts go in collections named `Draft_<name>`.** A live rebuild empties only the collections starting `WB_`, so drafts survive it.
  When the piece is in the build, rebuild live and delete its draft, so nothing is there twice.
- **Save `world.blend`** after every finished piece and every live rebuild (`--save`).
- **Headless builds are for trials and checks only**, always with `--out` and `--blend` in a scratch folder. Never let one write `world/world.blend`
  while it is open: the user's Blender would go on showing the old file, and the next save there would overwrite the new one.
- The viewport shows Blender's side only. Game-only effects (the ground shader, grass, dust, tracks, physics) are seen in the browser: give the
  user that address too. Where it is cheap, show a stand-in in Blender (grass as a few instanced clumps near the roads).

## 1. What is wrong today

Seen in the screenshots and the code on 2026-12-18. "Where" is the place to fix it.

| # | Problem | Why | Where |
|---|---|---|---|
| 1 | **Far trees look like flying saucers, far bushes like faceted eggs.** The worst thing on screen, visible in most views | The far versions of `broadleaf_b` and `bush` are flat-coloured 8-sided hulls (112 and 80 triangles), used from 60 m and 50 m | `wb/scatter_kinds.py` (`"hull": True`) |
| 2 | **The land is a bare lawn** | One grass texture repeating every 2.5 m, and 21,669 grass clumps over the whole island: about one per 50 m² | `worldTerrainMaterial.ts`, `wb/scatter.py` |
| 3 | **The land's shape is dull near the roads, where you see it** | Relief is faded in over 80 m from the road's edge (`away`), leaving 12 cm ripples | `wb/terrain.py` `build()` |
| 4 | **Rocky roads look like brown plastic** | Flat ribbon with one tiling 1k texture, a ruler-straight edge between road, shoulder and land, ruts with square ends, 52 rocks in only the middle 70 m, no gravel or small stones | `wb/zones/rock_garden.py`, `wb/roads.py` |
| 5 | **The pothole lane reads as mud, not broken asphalt** | `road_damaged_2` is a red-brown texture | `wb/surfaces.py`, `wb/zones/potholes*.py` |
| 6 | **The sky is grey and empty; the light is flat** | Three-colour gradient, no clouds, no visible sun; AgX at exposure 1 on dark albedos | `worldSky.ts`, `wb/atmosphere.py` |
| 7 | **The sea disappears** into the sky at the beach, and the island fades out from the summit | One fog density everywhere (60 % at 600 m); the sea is a static flat colour | `worldSky.ts`, `atmosphere.json` |
| 8 | **Objects past about 30 m have no shadow** and look pasted on | One 60 m shadow box round the car | `World.tsx` |
| 9 | **The ground has no roughness detail, and rock has no normal map** | The `*_orm.jpg` files and `ground_rock_nor.jpg` are exported (0.7 MB in all) but the ground shader never loads them | `worldTerrainMaterial.ts` |
| 10 | **Driving on loose ground leaves nothing behind**: no dust, stones, tracks or splashes | Never built | new |
| 11 | **Gravel and dirt roads feel as smooth as asphalt** | Apart from zone features, `height()` has no roughness; only grip and rolling resistance change | `src/world/terrain.ts` |
| 12 | **Small rocks, stumps and driftwood are ghosts**: the car drives through them | They are solids, but the body's contact points are 0.5 m up, above their tops, and the tyres only feel `features.json` | `terrain.ts` `buildSolids`, `vehicle.ts` `HULL` |
| 13 | **Tyres are harsh on rocks** | Only the single deepest of 21 samples carries the whole load, so force and direction jump from one sample to the next | `vehicle.ts` `contact()` |
| 14 | **Grip arrives instantly** | No relaxation length: the tyre has no build-up, so steering feels digital | `tyre.ts`, `testDrive.ts` |
| 15 | On phones the "Show in a corner" tip covers the first-time controls card | Both open at once | `src/ui` |

## 2. What it costs today

Measured 2026-12-18 with `docs/revamp/capture.mjs` (figures in `before/stats.json` and `stats-phone.json`). Shadow pass included.

| View | Draw calls | of which the car | Triangles | of which trees and plants |
|---|---|---|---|---|
| Rock garden, orbit camera | 741 | 659 | 1.71 M | 0.68 M |
| Town, chase | 530 | 346 | 2.04 M | 0.68 M |
| Yard, chase | 481 | 346 | 2.38 M | 1.17 M |
| Forest, car hidden | 88 | – | 2.99 M | **2.74 M** |
| Summit, car hidden | 212 | – | 1.82 M | 0.88 M |

- **The car is most of the draw calls; the trees are most of the triangles.** Terrain is cheap (5 calls, about 60 k).
- Phone emulation (processor slowed 4 times, Light level): 43 ms a frame at the rock garden *with* the car, 17–22 ms in
  the views *without* it. The phone's main thread is the limit, and the car is what fills it.
- **Texture memory is about 330 MB (estimate):** some 48 textures at 1024 and 45 at 512, held uncompressed (5.6 MB
  and 1.4 MB each with mipmaps). On a phone this risks the tab being killed.
- Download: 37 MB in all, 26 MB on first load.
- **No real phone has ever been measured.** The emulation uses this laptop's RTX 4060 for the graphics, so it says
  nothing about a phone's graphics chip.

## 3. Targets and how to check them

| | Full (desktop) | Light (phones) |
|---|---|---|
| Frame rate | 60, worst frame under 25 ms while driving | 30 steady on a mid-range phone, 60 on a good one |
| Draw calls, chase camera | ≤ 300 | ≤ 180 |
| Triangles | ≤ 2.5 M | ≤ 0.9 M |
| Texture memory | ≤ 200 MB | ≤ 90 MB |
| First load of the island | ≤ 30 MB | ≤ 18 MB |
| Physics | ≤ 1 ms a frame (0.2 today) | ≤ 4 ms |

The emulated frame times change with the machine's mood (43 ms one day, 101 ms the next, for the same code): compare with the old version
**at the same moment** (`git archive` the commit to a scratch folder, `npm ci`, serve it on port 5198, `capture.mjs --port 5198`). A trial export is
served with `WORLD_EXPORT=<folder>`. `compare.mjs 5198 5199` (since phase 4b) measures two servers in turn and, with `--profile`, says which function
takes the time; `--glide 14` does it moving. `capture.mjs --views name=road@metres` photographs any place, `--lap` every road each 150 m. Phase 1, back to back, phone emulation: rock garden 101 to 44 ms, yard 66 to 35, forest 51 to 43, summit 75 to 69
(a third of the summit is the physics' junction lookup).

Run after every phase, and write the results in section 7:

```
npx vite --config apps/explorer/vite.config.ts --port 5199 --strictPort
node models/vehicles/aster-a1/docs/revamp/capture.mjs models/vehicles/aster-a1/docs/revamp/after-p<N>
node models/vehicles/aster-a1/docs/revamp/capture.mjs models/vehicles/aster-a1/docs/revamp/after-p<N> --phone
npm test            (213 pass today)
npm run typecheck
npm run build
blender --background --factory-startup --python models/vehicles/aster-a1/world/check.py     (after a world change)
```

**Look at the pictures** next to `before/`, at full size, and write down what still looks wrong. A phase is not done
because the numbers pass. Also drive it: standing still hides popping, shimmer and stutter.

## 4. Design decisions

Recommended, provisional until the user says otherwise.

1. **Make room first, then add.** Phase 1 cuts the cost of what exists; the new detail spends what it frees.
2. **One ground shader, two qualities.** Phones get the same look from fewer texture reads, not a different look.
3. **Texture arrays.** WebGL2 guarantees only 16 textures per fragment shader, and the ground already uses 9 plus shadow and
   environment. Put all ground layers in two `sampler2DArray`s: `A` = colour + height (alpha), `B` = normal xy +
   roughness + AO. That is two units for any number of layers. Every layer must be the same size and format.
4. **KTX2 (Basis) textures.** They stay compressed on the graphics chip, about a quarter of the memory. three's
   `KTX2Loader` and the transcoder ship with the installed three. The encoder does not: no `ktx`, `toktx` or `basisu` is
   on this machine. Find a WebAssembly encoder on npm first, so a fresh checkout can build; else Khronos KTX-Software.
   Ask the user before installing a program system-wide. Use UASTC for normals, ETC1S for colour; check for banding.
   *Done (2026-12-19):* `ktx2-encoder` 0.6.0 from npm (WebAssembly, MIT). ETC1S for everything, normals too: UASTC normals are 1.3 MB each
   against 0.28, with no difference to be seen on rough ground (provisional).
5. **One "island map" texture**, baked by the world build at 1 m: R = sun visibility, G = grass density, B = wear (verges,
   tracks), A = AO. The sun never moves, so far shadows can be baked: free on phones, and it fixes problem 8.
6. **Grass is drawn by the graphics chip from maps, not placed in `scatter.json`.** One instanced draw whose blades wrap
   round the camera and read height and density from textures.
7. **No full-screen effects on phones.** On Full they come last and must work with the picture-in-picture scissor view.
8. **Real clouds from a picture** (a Poly Haven HDRI) rather than a cloud shader: more real, and cheaper.

Taken while building phase 2 (2026-12-19), provisional:

- **Sky:** `kloofendal_48d_partly_cloudy_puresky`. Its sun stands at 48°; the picture is squeezed to 40° and the lamp set to 40° too (it was
  34°): a lower sun would have bent the clouds too far.
- **Shadows at a distance** fall on the ground, the roads and small plants, not on trees and walls (they would read the ground they stand on).
- **Small plants keep their crossed cards** past the near version: they end at 100 m, where a picture of them would gain nothing.
- **From four metres up to 36° above,** the trees' pictures are blended round the tree but picked per pixel between the two heights.
- **Light only:** the car's outside copy is thinned to 8 mm, and small road furniture ends at 300 m.

Taken while building phase 3 (2026-12-19), provisional:

- **What each array holds:** colour + height, and normal + roughness. Occlusion is multiplied into the colour. 1024 pixels a layer, half that on Light.
- **The arrays are put together in the browser** from one KTX2 file a layer, so no array encoder is needed and a changed layer is one changed file.
- **The land's make-up is read by place, from two maps,** never from the mesh: a road's verge and the land under it come to the same answer.
- **New textures:** `rock_ground_02` for gravel (the old one was orange), `asphalt_pit_lane` for roads (`clean_asphalt` looked like brushed cloth),
  `asphalt_02` for worn roads and the pothole lane (`road_damaged_2` was red-brown), `forest_ground_04` pebbles, `rocks_ground_01` scree.
  Every layer is graded to a set mean colour.
- **Roads are older and paler** than they were: worn areas, cracks, and a repair patch about every 80 m of lane.
- **Steep ground is read from one side,** whichever it faces, not blended from three: the change falls where noise hides it, for a third of the reads.
- **Tiles of 128 m for what lies on the ground** (the rest stays at 256 m), so fewer triangles are drawn out of sight.
- **Blender shows a simpler stand-in:** the same layers and height blending on the land, but not the roads' wear and joins.

Taken while building phase 4 (2026-12-19), provisional:

- **Seven areas** decide the land's shape and what grows there: meadow, heath, alpine, wood, farm, dunes, and pasture for the rest (`wb/areas.py`).
- **A third map, `cover.png`,** says what grows where: grass height, flowers, heather, moss. Two metres a point is enough.
- **Grass is tufts in three squares of growing size** (two on Light) that repeat round the camera, with wild flowers as a second draw. It
  includes the heather and the dunes' marram.
- **Wheel tracks in the grass** are about 14 m long (6 m on Light) and stand up again. Grass stays below the car's floor, never rises across the
  camera, and lies low round the car while a system camera looks at its parts.
- **Wind from the south-west,** for the gusts in the grass and for the firs bent by it near the summit.
- **Hedges and gorse can be driven through; walls, outcrops and fallen trunks are solid.**
- **Five new kinds, not four:** outcrop, wall, hedge, gorse, fallen trunk. Grass and dune grass left the scatter, so there are 18 kinds.
- **Walls are built from blocks made here,** dressed in the rocks' picture: real rocks shrunk to wall stones looked like crumpled paper.
- **All stones come from one grey, mossy set,** painted paler, so they match the cliffs and share one texture.
- **Light draws thinned copies of the roads and buildings** past 30 m (`objects_far.glb`, `wb/bake_far.py`), and live shadows over 42 m, not 60.
- **`?testdrive=at&at=x,y,heading`** opens the drive anywhere, for the capture tool.

Taken while building phase 4b (2026-12-19), provisional:

- **One story** (phase 4b, section 5): every find is what people built and left, what the sea and the weather did, or what lives there now.
- **A quarter to a half larger than life.** At true size most things were specks from a moving car (`BIG` in `sights.py`).
- **No textures.** Colour and shade are in the points, one material for all, so all 97 pieces are one draw call and 3.6 MB.
- **Movement is done in the vertex shader** (spin, rock, round): nothing is worked out per frame on the processor.
- **Far versions load with the island, near and middle ones after the first view** (3.2 MB), so they are not part of the first load.
- **`height.bin` is packed without loss** (3.0 to 1.1 MB): differences between neighbours, then deflate. It is what made room on both levels.
- **Two large sights may be in one picture, but not side by side:** the check allows only one at a time to look
  larger than a seventh of its distance.
- **Nothing hides the road 15 to 45 m ahead,** tested by line of sight from the driver's camera.

Taken while building phase 5 (2026-12-19), provisional:

- **Room came from the plants:** only those the camera can see are drawn (and all within 10 m, and every one that throws a shadow).
  The wood behind the car cost up to 0.45 M triangles.
- **Loose stones are drawn only,** about 126,000 of them in a 1.4 MB file that loads after the first view (`wb/stones.py`). Where wheels run none
  stands more than 1 cm proud; larger ones lie between the wheels' lines and beside the road. Light draws fewer, to 30 m.
- **Water, wet ground, crumbled asphalt edges and packed wheel lines are worked out in the ground shader,** not laid on as meshes: the
  road meshes only say where (`_DETAIL`). The old puddle sheets, gravel heaps and edge pieces are gone.
- **Ruts wander and have a low bank on each side** (6 cm deep as before, 60 cm wide instead of 36 to 40, ends 5.5 m long). One
  formula in `wb/ruts.py` and `terrainRoads.ts`, so the tyre feels what is drawn.
- **The shoulder rolls over into the land** in three steps over 1.1 m instead of one straight 0.8 m slope, and the land starts 7 cm
  below it, not 14 to 25.
- **The feature rocks keep their formula to the millimetre in the physics;** their drawn surface may leave it by 7 mm, for breaks and
  beds. The land under the eight that stand beside the track is held at its old height.
- **Boulders beside the rock garden are solid,** and stand clear of the track and of the way round it.
- **Cracks in the pothole lane run in short straight pieces,** as asphalt breaks; the fields of small cells stay.

Taken while putting right what the audit found in the shadows (2026-12-30), provisional:

- **Round the vehicle the hills' shade comes from the land's heights** (`worldHills.ts`), because the land casts no live shadow. How high the
  shade reaches is worked out once, and the ground, the objects, the plants and the vehicle look it up. Before, a sunlit square travelled
  through a hill's shade with the car, and what stood above a cliff threw its shadow through the rock.
- **The vehicle stands in the shade of trees, houses and hills** (`vehicleShade.ts`): it looks into the map of the land's shadows, which has no
  vehicle in it.
- **A crown takes less than half of its own live shadow, and none by the edge of the shadow map** (`crownLights` in `worldScatter.ts`). The
  leaves' light is worked out as for a round crown already, so the full shadow darkened them twice, and only within 30 m of the car.

## 5. The work

### Phase 1: make room (no visible change)

1. **The car as a few meshes in outside cameras.** For chase, trackside and orbit (solid body), draw a merged copy: static parts
   joined by material and baked into the body's frame; the wheels, steering wheel and anything seen to move kept apart.
   Build it at load from `model.glb`. Swap to the real parts for the bonnet and system cameras, picture in picture, the
   see-through body, part selection, and forces. One simplified mesh casts the car's shadow.
   *Files:* new `src/scene/carProxy.ts`, `TestDriveRig.tsx`, `testDriveCameras.ts`. *Check:* a pixel comparison in chase,
   as phase 5 of TEST_DRIVE did. *Target:* car ≤ 60 calls with shadows in outside cameras.
2. **KTX2** for `objects.glb`, `scatter.glb` and the ground textures (`wb/bake_objects.py`, `bake_compress.mjs`, the loader in
   `worldData.ts`). Share `dirt` and `rock` between ground and objects: they are stored twice today. Phones load a half-size set.
3. **Objects:** `objects.glb` has 59 materials, 22 of them plain colours (`WB_plain_*`). Merge those into one
   vertex-coloured material, with roughness and metalness per vertex if needed. Cull by 256 m tiles.
4. **A real phone.** Add a small readout (Settings, "Show performance": frame time, calls, triangles, resolution) fed by
   `__worldStats`. Run vite with `--host` and give the user the address to open on their phone. Ask for the numbers at
   the forest and rock garden. Carry on meanwhile.

*Done when:* the chase camera meets the draw call targets, texture memory is down at least 60 %, and the pictures match `before/`.

### Phase 2: the quick wins everyone sees

1. **Far trees and bushes.** Replace every `"hull"` and card far version with **impostors**: render each near model in Blender
   from 8 directions round and 2 heights, into one colour atlas and one normal + depth atlas. Draw as a camera-facing
   quad, blending the two nearest views. Two triangles each instead of 80 to 150. Keep the dithered cross-fade
   (`FADE`); keep silhouette and mean colour within 10 % of the near model (`scatter.checks`).
   Add a middle version (about 800 triangles) and bring near in to 35 m on Full, 22 m on Light: that is the forest's fix.
2. **Sky.** A cloudy-bright HDRI with the sun near 34° elevation, turned so its sun is at bearing 045 (the shadows must
   agree). Sky picture: equirectangular, upper half only, 4096 × 1024 (2048 on Light). Use the same HDRI, sun clamped, for the
   environment map instead of the gradient. Keep `skyDome` as the fallback while it loads.
3. **Light and colour.** Tune sun, ambient and exposure together against the pictures. Aim for a sunlit afternoon: clear
   difference between sun and shade, green grass, blue distance. Change `wb/atmosphere.py`, so Blender and the game agree.
4. **Fog that behaves like air:** density falling with height, colour warmer towards the sun. From the summit the whole
   island must be readable. Patch three's fog chunk once, for all materials.
5. **The sea:** two scrolling normal maps, sky reflection by angle, colour by depth (from `height.bin`), a moving foam line at
   the shore. It must read as sea from the beach spot. Light: one normal map, no foam noise.
6. **The baked island map** (decision 5), multiplied into the sun's light outside the live shadow box with a soft blend.

*Done when:* no hull is left in any picture, the sea shows at the beach, and trees at 200 m stand on their shadows.

### Phase 3: the ground itself

Rewrite `worldTerrainMaterial.ts` round the texture arrays.

1. **Blend by height, not by fading:** stones stand out of the dirt, grass grows in the cracks (compare height + mask
   per layer, over a narrow band). This is the biggest single gain for the ground.
2. **Break the repeat:** sample each layer twice at different turns and scales, chosen by noise (Light: once, plus the slow
   colour noise there is now). Mix a large-scale version of the same texture in past 15 m.
3. **Use normal and roughness for every layer**, rock included; project steep dirt and rock on three sides.
4. **More layers** now that they are cheap: pebbly soil, dry grass, scree, wet sand. Drive them by rules in `_masks()`: slope,
   height, distance to the road, curvature (hollows damp and green, crests dry). `_MASKS` has four channels; add a
   second attribute or use the island map.
5. **Micro-shadowing** from the height channel towards the sun; short parallax on Full only, within 12 m.
6. **Roads use the same idea:** a worn centre, polished wheel tracks, cracks, patches and damp edges from one mask per road
   (along = distance, across = offset). Shoulders blend into the land through a ragged, height-blended edge; the straight
   line between road and shoulder must go.

*Done when:* from the orbit camera at 9 m no repeat or straight material edge can be seen, and the ground costs at most 1.5 times
today's GPU time on Full and no more than today's on Light.

### Phase 4: land worth looking at

Scenery only. Every road, zone and challenge stays where it is.

1. **Shape (`wb/terrain.py`):** let relief start 12 m from the road's edge instead of fading in over 80 m. Add shallow gullies that
   follow the fall of the land, terraces and banks, rock outcrops breaking through on slopes, hummocks in the meadows. Ground next to
   a road keeps today's verge, and `limit_slope` still applies. Keep sight lines through bends.
   *Watch:* the "road edges" and "off course" tests, the escape lane, keep-clear areas, and scatter standing on the ground.
2. **Character by area**, so places are recognisable: wildflower meadow round the yard; gorse and boulders on the hill
   climb; thin soil, scree and wind-bent firs near the summit; deep forest with ferns, moss and fallen trunks on the trail;
   hedges, field walls and verges round the town; dunes behind the long straight.
3. **Grass** (decision 6), new `worldGrass.ts`: blades in clumps, 3 shapes, wind, colour from the ground beneath so they
   never clash. Full: about 60,000 blades to 45 m. Light: about 12,000 to 18 m. Thin out with distance, never pop.
   Nothing grows on roads, zones, pads or rock. Wheels press it down (the last few wheel positions as uniforms).
   Remove the `grass` kind from scatter once this works.
4. **Cluster the scatter:** woods with edges and clearings, undergrowth beneath trees, stones gathered below outcrops, instead
   of an even sprinkle. Same kinds, plus at most four new ones (hedge, gorse, fallen trunk, outcrop).

*Done when:* a lap of every road has something worth seeing at each bend, and the Light triangle target holds.

### Phase 4b: sights along the way

The user's request: the land is mostly barren with a few trees. Put interesting things along the drive, **not just buildings**,
and use your own creativity. You are the designer here: the list below is a starting point, not an order. Better ideas win.

**The story** (2026-12-20, provisional; the first one had a travelling fair aboard the ship, and the user found that a fair did not belong in this
landscape). *People have lived on the island for longer than anyone wrote down, and each lot left something standing: rows of stones on the
heath, a chapel in the wood, a keep on the cliff where every ship could be seen, then a mill, crofts and field walls. In the autumn of 1961 the
sea cliff fell in a gale and took the lighthouse with it, and within the hour the coaster* Marigold *broke in two on the rocks below with
seven of her crew; the families left soon after. Nobody has mended anything since: ivy, heather, sheep and deer have it now.*

So every find is one of three things: what people built and left, what the sea and the weather did, or what lives here now. Everything is
stone, weathered timber, rust or fur; nothing is painted but the ship, her boats and the lighthouse. Pieces answer each other: the bow on the west shore and
the stern on the south beach; the cross where the path to the chapel began, the chapel, and its headstones; the mill and the millstones
that never reached it; the seven crosses above the sea and the bell that was rung for boats in fog.

**What was made** (2026-12-19, the ruins 2026-12-20, provisional). Twelve large sights and 35 finds, all from code (`wb/zones/sights.py` says what stands where;
`sights_ruins.py`, `sights_ship.py`, `sights_land.py` make it). Buildings are 4 of the 12 (lighthouse, keep, mill, chapel), all of them ruins. All are drawn
together: one material, one call, and one more for their shadows; the falling water is a third. Walls are laid stone by stone, broken off along a
line, bent a little out of true and grown over with ivy. "Triangles" is the whole sight, near / far. "Seen from" is the best place, which is also its
`sight-` view in `capture.mjs`.

| Large sight | Seen from | What it is for | What moves | Triangles |
|---|---|---|---|---|
| Keep | Ridge descent 495 m; also hill climb, west link | The landmark to steer by, up on the red cliff's brow where it could see every ship | | 24 k / 2.9 k |
| Standing stones (8) | Hill climb 530 m | A row along the brow of the cutting, older than any road | | 29 k / 2.7 k |
| Broken lighthouse | Ridge descent 100 m | Marks the cliff and the way down: the stump first, then its top lying in the heather | Its lens | 3.9 k / 0.8 k |
| Sea arch and stack | Ridge descent 765 m | Frames the sea at the end of the descent | Gulls | 31 k / 2.7 k |
| Waterfall | West link 30 m | A white line down the cliff that ends the view from the yard | The water | 2 calls |
| Bow of the *Marigold* | Straight link W 95 m | Fills the end of the road from the town to the sea | Gulls | 4.1 k / 1.1 k |
| Swan pond | Long straight 318 m | The calm half way along | Five swans | 59 k / 4.9 k |
| Whale | Long straight 480 m | Older than the story: something white on the beach turns out to be ribs | | 5.9 k / 0.7 k |
| Stern of the *Marigold* | Long straight 675 m | Grows on the right for half the straight, and answers the bow | Gulls | 4.5 k / 1.1 k |
| Windmill | Long straight 985 m | The mark to aim at, dead ahead where the straight ends | What is left of the sails, in the wind | 12 k / 1.7 k |
| Chapel | Forest trail 515 m | A gable and its window between the trunks, a tree where the roof was: the reason to look into the wood | | 22 k / 2.5 k |
| Arches | Slalom 84 m | What is left of a bridge, ahead of the car turning for the yard | | 9.4 k / 1.1 k |

| Road | The small finds, in order |
|---|---|
| Hill climb | Gateway with no house behind it; well; dolmen; three carved stones; thorn bent by the wind; rocking stone |
| Switchbacks | Cairn; leaning stone; sheepfold; two walls of the lookout's hut |
| Ridge descent | Beacon; the keeper's front door, still swinging; the fog bell, still rocking; seven crosses for the seven lost |
| Forest trail | High cross; stair to nowhere; hollow trunk; headstones; lime kiln; a wall and its window; a stag and two hinds; beehives |
| West link, pothole lane | Sheep; a hermit's hut of stones; ammonite. Croft without a roof; two millstones |
| Town and east links, slalom | Scarecrow; upturned boat as a shed; rowing boat; tall lone stone; broken field wall |
| Long straight | The *Marigold*'s cargo; ribs of an old boat; anchor |

Blocked out, looked at and dropped as weak: a bell buoy, more sea stacks, sheep on the cliff and in the east. Made, and taken out at the user's wish: the fair.

**What to make**

- **8 to 12 large sights**, each one of a kind, and **about 20 small finds** that reward looking. No more than a third of either
  may be buildings.
- Something new comes into view about every 10 seconds of driving on every road (150 m at 50 km/h, 250 m on the long
  straight). Two sights never compete in the same view.
- Give the island **one story** that ties them together (who lived and worked here, what the sea and weather did), so it feels like a
  place and not a toy box. Write it in three sentences in this section first, then design to it.
- Each sight has a job: a far one to steer by, one framed by a bend, one only seen on the way back.
- At least four of them **move** (water, wind, birds, light), cheaply: in the vertex shader or by turning one node.

**Ideas to beat**

| Where | Ideas |
|---|---|
| Hill climb | A waterfall down the rock face into a pool, with mist; a leaning balanced boulder; a rope bridge across a gully beside the road |
| Summit | A ring of standing stones against the sky; a wind-bent lone tree; cairns left by walkers |
| Switchbacks | An old cable-car line with rusting cabins crossing overhead, well clear of the road; a landslide scar with a crushed sign |
| Ridge descent | A natural sea arch and rock stacks with circling gulls; a stranded ship on the rocks far below |
| West link, rock garden | An abandoned quarry face with a rusted digger and stepped ledges; a fossil skeleton in the cut rock |
| Forest trail | A giant hollow fallen trunk beside the trail; light shafts in a clearing with mushrooms; a mossy stream with stepping stones; deer that look up |
| Town link | A poppy field with a scarecrow; a drystone sheepfold; hot-air balloons in the distance |
| Long straight | A row of slowly turning wind turbines; a beached whale skeleton in the dunes; rowing boats pulled up on the sand |
| Slalom, east coast | A crashed propeller plane half grown over; a lily pond with dragonflies; a lighthouse as the island's landmark |

**Rules**

- Scenery only: at least 4 m beyond the shoulder (or 5.5 m clear above it), outside every zone, gate, board, escape lane and run-off,
  and never hiding a bend, sign or the sea edge. No new road, track or junction leading to them.
- Anything over 0.45 m tall within 30 m of a road has a simple solid (`cylinder`, `box`, `wall`) that matches what is drawn. Lower things
  follow phase 6.4.
- Scatter and grass keep clear of each footprint; the ground is shaped to meet it (no floating, no straight cut-off).
- **Budget for all of it:** ≤ 25 extra draw calls and ≤ 200 k triangles in any one view on Full, ≤ 12 calls and ≤ 70 k on Light; ≤ 5 MB of
  download (≤ 3 MB on Light). Share texture sets and one vertex-coloured material. Each large sight has near, middle and
  impostor versions (phase 2.1), and the biggest stay visible to 600 m or more.

**How: Blender MCP, kept reproducible**

1. Start with `get_addon_status` and `get_scene_info`. Work live in `world.blend`
   ("Live in Blender", section 0), each sight in its own `Draft_<name>` collection.
2. Block out every sight with plain shapes at its real place and look from the chase camera's height (1.6 m, driving towards it) before
   detailing any of them. Drop the ones that do not read in two seconds.
3. Model with `execute_blender_code`, looking often (`look`, small `max_size`). Use `search_assets` / `import_asset` for Poly Haven (CC0) parts.
   Other libraries only where the licence is CC0 or CC-BY, recorded in `CREDITS.md`. **`generate_3d` may cost the user credit: ask
   first**, and do without it if there is no answer.
4. Put it where the build can repeat it. A rebuild empties the `WB_` collections, and a fresh checkout
   has no `world.blend` at all. Either the sight is code, or its finished
   mesh is saved to `world/sights/<name>.glb` (in git, small) and placed by code. Placement, solids and checks go in a new zone module
   `wb/zones/sights.py` (+ `sights_*.py`), with `"sights"` added to the end of `ORDER`.
5. `checks()`: clearances, footprints on the ground, solids matching, and the budget above.
6. Add one `capture.mjs` view per large sight, and a table here: name, place, what it is for, cost.

*Done when:* a scripted lap meets the 10-second rule, every sight reads at driving speed, the budget holds, all tests pass, and the
user has been shown a picture of each.

### Phase 5: the rocky roads

Zone 4 (rock garden) first, then zone 8 (forest trail), zone 3 (pothole lane), and gravel shoulders everywhere.

1. **Rock garden:** rebuild the look around the same 52 feature rocks (same `features.json` geometry: the line, the diagonal pairs
   and the sump rule depend on it).
   - Fit scanned rock surfaces to each feature's shape: strata, chips, worn tops, dirt gathered round the base, tyre scuffs on the
     wheel-track rocks. Within 1 cm of the formula wherever a tyre touches.
   - Fill between them: several thousand stones of 1 to 6 cm, instanced, half sunk. Under 1.5 cm they are drawn only;
     larger ones sit off the wheel tracks or become features.
   - Packed dirt with embedded gravel, ruts with soft shoulders and natural ends, damp hollows, bigger boulders and broken
     bank at the sides, so it reads as a rough mountain track and not a causeway.
2. **Forest trail:** loose gravel thrown to the sides and centre, two packed wheel lines, washboard that shows in the
   light, mud that is dark and wet with standing water in the ruts, leaf litter at the edges.
3. **Pothole lane:** a grey broken-asphalt texture in place of `road_damaged_2`; broken layered edges, loose chunks, wet
   floors, patches with tar seams. Hole shapes unchanged.
4. **Mesh density** where it shows: the rock garden, trail and lane ribbons at 0.25 m near the wheels on LOD 0 only.

*Done when:* `rocks2.jpg`, `forest.jpg` and `potholes.jpg` would pass at a glance for photographs of a rough track, and all
zone tests and `check.py` pass with `features.json` rocks and potholes unchanged.

### Phase 6: physics

One change at a time, each with its own test, and the whole suite green before the next. If a design number in
TEST_DRIVE 3.2 moves, retune the new feature, not the test.

1. **Tyre contact patch.** Replace "deepest sample takes all" with the load shared over all samples that touch: each acts as a
   small spring along its own ray, scaled so flat ground gives exactly today's 200 kN/m; contact point, normal and slope are the
   load-weighted means. The tyre then wraps round a rock. *Tests:* static load and creep as now; force changes smoothly rolling over
   a 15 cm rock at 3 km/h; zone 3 and 4 tests.
2. **Relaxation length.** Slip builds up over distance rolled: about 0.35 m sideways and 0.15 m lengthways (illustrative), more on loose
   ground. Feed the filtered slip to `tyreForces`, and hand over cleanly to the standing-still patch spring. *Tests:* step steer
   reaches 63 % of its force after that distance; no shake at walking pace; ABS stop still 40 to 46 m.
3. **Rough ground you can feel.** A fixed-seed roughness on loose surfaces, following the ISO 8608 road classes: gravel about
   class C (about 5 mm rms over 0.5 to 10 m waves), dirt and forest about D (about 10 mm), asphalt none. The same function in
   `wb/` and `terrain.ts`, like every other feature. Waves over 1 m go in the drawn mesh; shorter ones stay under 3 mm, inside the
   1 cm rule. Fade to zero at junctions, gates and zone features. Regenerate `probes.json`.
4. **Small rocks count** (problem 12): scatter stones, stumps and logs under 0.45 m become ground the tyre climbs (the rock formula,
   in the feature grid), not solids; the underbody points can hit them. Larger ones stay solid, as a real ellipsoid added to
   `Solid` in `ground.ts`, not a box. The line through the rock garden must stay clear.
5. **Loose ground behaves loose:** sinking raises rolling resistance with load and slip; a locked or spinning wheel piles up
   material, so sliding keeps more of its grip; grip varies slightly from place to place (fixed seed, ±8 %).
6. **Movable things:** cones and light props get knocked over (simple body, at most 16 awake, drawn only after hitting; reset with
   the car). They do not push back on the car.
7. **Camera and feel:** a small camera shake from the body's real acceleration (a setting, off in system cameras and replay),
   and a short vibration on phones for bump stops and underbody hits where the browser allows.
8. **Cost:** `height()` is the hot path. Measure `tests/terrain.test.ts` "is fast" before and after; keep 1e6 lookups under 0.8 s.

*Done when:* all old tests pass, the new ones pass, and gravel, dirt and asphalt can be told apart with the eyes shut (sound off too).

### Phase 7: the car touches the world

New `src/scene/worldEffects.ts`. One pooled, instanced draw call; nothing allocated while driving; input from the
simulation frame (slip, load, surface, speed) so it is also right in replay and slow motion.

1. Dust from dry dirt and gravel, by slip and speed, drifting with the wind and lit by the sun. Soft where it meets the ground.
2. Stones thrown by spinning wheels; mud clods and splashes from puddles.
3. **Tracks:** dark lines on asphalt from real slip, pressed tracks in gravel, mud, sand and grass. A ring buffer of ribbon
   pieces per wheel, 60 s (Light: 20 s), drawn over the ground with the overlay's polygon offset.
4. Dust and mud building up on the lower body and wheels (a shader mask on the outside car only); Reset cleans it.
5. Sound to match (`sim/sound.ts`, `carSound.ts`): gravel rattle by surface and speed, stones hitting the arches, a scrape for underbody
   contact, splash.

Light: a quarter of the particles, no soft edges, tracks on.

### Phase 8: phones, polish, proof

**Added by the user on 2026-12-22, done first in phase 8: 8A and 8B.**

**8A. The rock garden rebuilt as real rock crawling.** Today it is a causeway with 52 small upright rocks (the "pillars"). The user wants it gone and
replaced with a proper rock crawling area, in the spirit of the rock crawl areas in sim games like BeamNG.drive (use it as a reference for the *kind* of
terrain, nothing copied): slabs, ledges, steps and boulder fields you pick a line through, with articulation, wheel lift and careful throttle.

- **Hard but drivable.** Every section passable by the Aster A1 as built (open diffs, road tyres, its ground clearance, approach, breakover and departure angles), slowly and with a good line. No wall or step the car cannot physically climb.
  Steps at most about a wheel radius on the easy line, larger on the hard line; slopes on rock within what the tyres grip. A wrong line may get stuck or scrape, the right line must not.
- **No pillars:** the 52 small rocks and their diagonal pairs go. In their place, large connected rock forms: bedrock slabs, rock shelves, a ledge staircase, a twisting gully with a
  side tilt, boulder chokes, a crest with a blind drop. Loose stones between, packed dirt in the low spots.
- **Two lines,** an easier and a harder one, marked with paint dots or cairns as on real trails. The challenge changes with it: no sump touch on the easy line, time limit set from test drives.
- **Same place, same roads:** stays within zone 4 and its entry and exit; `roads.json` unchanged elsewhere.
- **Drawn = felt** still holds: the new rock shape is one formula (or height field) shared by Blender and `terrain.ts`, within 1 cm, with new probes. Rock rendered with the phase 5 rock materials, scuffs on the lines.
- **Tests:** an autodrive along each line gets through; a scripted wrong line gets stuck or scrapes but never goes through the rock; replay and cameras unchanged. Update TEST_DRIVE 3.2 and 6.4 and `features.json`.

**8B. Verify and fix how the car touches the ground.** The user suspects only the tyres collide with the ground. Found 2026-12-22 in `src/sim/vehicle.ts`: the tyres touch the ground,
**six underbody points** (sump, gearbox, both rear beam ends, both sills) touch the ground, and the **hull points** (bumper corners and middles, doors) only touch *solids*, never the ground.
So a rock between two underbody points, a bumper meeting a ledge, or a step against the wheel arch can pass through the car. In the new rock garden this will show at once.

1. **Prove it first:** tests that drive the car slowly into a ledge taller than the bumper, over a rock under the floor between points, and down a drop onto the front overhang. Record what passes through today.
2. **Fix:** check the body against the ground too, not only solids. A low-cost set of points (or a few boxes) covering the bumpers, the overhang
   undersides, the floor between the axles and the wheel arches, with the underbody spring and friction; contacts named for the scrape sound and the challenge. Still no allocation in the step, still cheap (measure per frame on the trail and rock garden).
3. **Then check:** the car hangs up on a crest (breakover), digs its bumper in on a steep entry (approach and departure), and nothing of the body sinks into rock in any camera, on a full lap of the new rock garden and in replay.
   The car's sizes for these come from `model.glb`; the model itself does not change.


*2026-12-21: part of steps 1 and 4 was done ahead of phase 7, at the user's wish: `PERFORMANCE.md` (Medium level, levels by graphics chip,
sharpness that holds 60, far tiles in one draw). Measure from now on with `docs/performance/measure.mjs --chip weak`.*

1. Light level tuned on the user's phone, with a third level "Medium" between if the gap is wide. Automatic choice by a
   two-second measurement behind the loading screen rather than only "is it a touch screen".
2. Full only: MSAA kept; ambient occlusion and a light bloom if the frame time allows; checked with picture in picture.
3. Grass, effects and impostors added to the warm-up (`warmStep`), so nothing compiles or uploads while driving.
4. A scripted lap of every road with `sim/autodrive.ts`, recording mean, 99th percentile and worst frame for Full and phone emulation.
5. Problem 15 (overlapping cards), the service worker's caching of the new files, `CREDITS.md`, `TEST_DRIVE.md` 3.4, 3.5, 4.2, 4.4 and 8.4,
   `world/README.md`, the tracker. Final before/after pictures.

### Phase 9: the town by day and night (*provisional*)

**Added 2026-12-23 after phase 8, at the user's "do next phase"; the scope is the recommended option, taken without asking.** The brief ended
with phase 8, so phase 9 takes what phase 8 found still wrong ("Phase 8, still wrong", section 7) and the user's wish under tracker task 8:
"lit town windows and a yard lamp at night (multiply glow by `dusk.lamps`)".

1. **Town facades with depth** (`src/scene/worldFacade.ts`), drawn by the shader from the walls' UVs alone (bays of 2.6 m, storeys of 3.1 m),
   so nothing is added to the download (Light had 0.14 MB of its first load left): window reveals 14 cm deep, frames, mullions, sills with
   dirt under them, curtains or blinds, rooms 4 m deep behind the glass (interior mapping), doors, shops with glass fronts and a board each,
   a plinth and a band at each floor; past a few centimetres a pixel it fades to its average.
2. **Lit by night:** a share of the rooms (38 %) glow warm, times `dusk.lamps`; the street lamps' glass glows.
3. **Pools of light** under the lamps (`src/scene/worldLamps.ts`): not lights (they would cost every material all day), but two instanced
   draws for all lamps, by night only: the picture brightened under each lamp, so the ground keeps its pattern, and a faint warm wash.
4. **A yard lamp:** a floodlight under the workshop's east gable, over the name board, aimed into the yard (`yard_build.FLOOD_HEIGHT`);
   the workshop's windows lit by night.
5. Not here: the rock terraces' evenness (left as it was), the suspension camera (must not change).

### Phase 10: what phase 9 left (*provisional*)

**Added 2026-12-23 at the user's "do next phase" after phase 9; the scope is the recommended option.** Only the page's drawing
(`worldFacade.ts`, `worldLamps.ts`): no world rebuild and no change to `World.tsx`, so it does not clash with task 10, whose world
phases wait for phase 9.

1. **Lit rooms keep their inside:** a lamp under each lit room's ceiling, bright round it, dim in the corners, a bright patch on the ceiling.
2. **Shops have shelves** of many-coloured goods on their back and side walls, by day and night.
3. **Lamps on walls light their wall:** the floodlight lights the gable and its name board, the door lamp its door. Upright discs in the
   same two instanced draws as the pools, so no draw is added.
4. Left for later: the rock terraces (needs a world rebuild; after task 10's collision phases), the suspension camera (must not change).

### Phase 11: the world revamp's finish (*provisional*)

**Added 2026-12-23: the user asked to complete the world revamp (not the physics revamp, task 10, which is next).** What every
earlier phase left on its "still wrong" list and could be done here:

1. **The rock's terraces, off the lines** (`rock_crawl.relief`): seen from afar the masses beside the lines read as stepped
   pyramids, their ledges rings round each dome. The ledges are now cut from beds that dip (3 % along, 2.5 % across), of uneven
   thickness, some risers worn back to slopes; the gully's walls the same. Within 1.42 m of either line (tyres and the body's
   clearance) the rock is identical to the millimetre, so the lines drive as before.
2. **The suspension camera** (and every other system camera): blocked by rock beside the car (s 84) and clipping a ledge (s 33).
   The user allowed it ("do the things"), so the "must not change" rule on system cameras gives way here, as little as can be: the
   cameras' aims, directions and distances are as they were; only when the ground stands between a camera and the parts it frames
   is it lifted, at once, by what clears it, settling back slowly once clear (`testDriveCameras.ts` `clearView`, `SIGHT`).
3. **The lap on the built-in chip,** which stopped partway twice in phase 8: run road by road. *Not finished:* two roads ran
   (hill climb 8.0 ms mean, p99 14.4, worst 21; switchbacks link 6.2, 10.6, 14) before the run was stopped for the commit; the
   rest is left for task 10's phase 0 baseline, which measures the lap on every level anyway.

## 6. Risks

| Risk | What to do |
|---|---|
| The world rebuild breaks a zone or a test | Build headless to a scratch folder first (`--out`, `--blend`), run `check.py` and `npm test` against it, then build live with `--save` so the user sees it |
| A live Blender build passes the MCP's 180 s limit | Known: the call times out but the build finishes. Check the time on `export/world.json` |
| Patched shaders break on a three update | Keep the patches in one file, and throw if a `#include` to be replaced is not found |
| Phones that only support `mediump` well, or lack a compressed format | `highp` for world positions; KTX2Loader picks a format per device; keep one JPEG fallback path |
| Detail makes the lesson harder to see | Markings, boards, gates and the line through the rocks must stay easy to read. The car's parts are the point of the app |
| The work runs out of session limit half way | Finish and tick one phase before starting the next; sections 5 and 7 are the hand-over |

If something has to go, cut from the bottom: phase 7.4, 6.6, 4.2's extra kinds, 8.2. Do not cut phase 1 or 2.1.

## 7. Progress

| Phase | Status | Calls / triangles (chase, rock garden) Full, Light | Notes |
|---|---|---|---|
| 1 Make room | **done 2026-12-19** | Rock garden (orbit): 97 / 1.64 M, Light 99 / 1.36 M. Town (chase): 166 / 1.89 M, Light 174 / 1.64 M. Yard (chase): 127 / 2.26 M, Light 132 / 1.68 M | 1.1 `carProxy.ts`: the car 659 to 9 calls, same pixels. 1.2 `world/bake_textures.mjs` + `src/scene/worldTextures.ts`: 102 shared KTX2 textures, 84 MB on the graphics chip (was about 330), half-size set for phones 21 MB; first load 27.1 MB, Light 17.2 MB. 1.3 `WB_plain` and `WB_plain_metal` for the 22 plain materials, 256 m tiles. 1.4 Settings, Show performance. Also: junction height lookup a quarter faster (same heights). Triangles on Light wait for phase 2.1 |
| 2 Quick wins | **done 2026-12-19** | Rock garden (orbit): 92 / 1.20 M, Light 84 / 0.84 M. Town (chase): 161 / 1.41 M, Light 142 / 1.21 M. Yard (chase): 124 / 1.27 M, Light 112 / 1.03 M. Forest: 82 / 1.30 M, Light 73 / 0.83 M | 2.1 `wb/impostor.py` + `worldImpostor.ts`: trees and bushes past 75 m (bush 60 m) are pictures, with a middle mesh from 35 m; no hull is left. The second broadleaf and the bush are made from `tree_small_02`'s leafy sprays. 2.2 `wb/sky.py` + `worldSky.ts`: a real sky, also in every reflection. 2.3 stronger sun, AgX with Blender's "Medium High Contrast" look in both. 2.4 `worldAir.ts`: haze that thins with height and glows towards the sun. 2.5 `worldSea.ts`. 2.6 `wb/island_map.py` + `worldIsland.ts`: far shadows. First load 28.3 MB, Light 17.7 MB; textures 90 MB on the graphics chip, Light 23 MB. Phone emulation (processor slowed 4 times), forest 36 to 19 ms a frame, rock garden 40 to 23 ms; physics 6 to 3.5 ms. **Light is over its 0.9 M triangles in 6 of 11 views** (summit 0.97 M, rock garden road 0.98 M, straight 1.01 M, car close up 1.01 M, yard 1.03 M, town 1.21 M): what is left is the road ribbons at full density everywhere (390 k, phase 5.4) and the car (370 k). Pictures: `revamp/after-p2/`, `revamp/before-after-p2.jpg` |
| 3 Ground | **done 2026-12-19** | Rock garden (orbit): 83 / 1.18 M, Light 76 / 0.82 M. Town (chase): 158 / 1.31 M, Light 137 / 1.12 M. Yard (chase): 121 / 1.22 M, Light 109 / 0.97 M. Forest: 79 / 1.25 M, Light 71 / 0.76 M | `worldGround.ts` + `groundNoise.ts` (in place of `worldTerrainMaterial.ts`): one shader for the land and for everything lying on it, from 11 layers in two texture arrays (`wb/bake_ground.py`; `surfaces.GROUND`). 3.1 height blending, 3 layers on Full, 2 on Light. 3.2 each layer laid in patches turned and shifted their own way; a 6.7 times larger copy past 10 m on Full. 3.3 normal and roughness for every layer, steep ground read from the side. 3.4 pebbles, scree, bare crests, dry grass and wet sand by rule (`terrain._looks`, `ground.png`). 3.5 the bumps' shadows and short parallax, Full only. 3.6 roads: wheel tracks, oil, dusty edges, worn areas, cracks, patches, ragged shoulders; where roads meet, the edge is worked out from all of them (`bake_ground._meet`), so the summit's saucer and wedge are gone. **Cost of the ground alone on the graphics chip** (timer queries, old and new in turn at three places): Full 1.16 to 1.38 times the old (RTX 4060, 1280 x 720), Light 0.83 to 0.96 times (AMD integrated chip, 1266 x 585); a real phone is still to be tried. First load 29.7 MB, Light 17.5 MB; textures 74 MB on the graphics chip, Light 18 MB. Map, heights, roads, features, surfaces and plants unchanged (files identical). **Light is still over 0.9 M triangles in 5 of 11 views** (straight 0.94, yard 0.97, summit 0.98, car close up 0.99, town 1.12 M; phase 5.4). Pictures: `revamp/after-p3/`, `revamp/before-after-p3.jpg` |
| 4 Land | **done 2026-12-19** | Rock garden (orbit): 87 / 1.59 M, Light 78 / 0.81 M. Town (chase): 171 / 1.63 M, Light 146 / 0.81 M. Yard (chase): 117 / 1.52 M, Light 101 / 0.73 M. Forest: 90 / 1.50 M, Light 75 / 0.42 M. Heaviest, the trail's glade: 196 / 2.44 M, Light 149 / 0.86 M | 4.1 `wb/areas.py`, `wb/terrain.py`: gullies, terraces, outcrops, hummocks and dunes from 12 m past the road's edge; steepest 346 %. 4.2 each area its own cover: flower meadow round the yard, gorse, heather and boulders on the climb, turf and wind-bent firs near the summit, ferns, moss and fallen trunks on the trail, fields with hedges and drystone walls round the town (`wb/fields.py`), dunes behind the straight. 4.3 `worldGrass.ts` + `wb/cover.py`: blades in the wind, pressed flat by the wheels; about 21,000 tufts of 5 blades to 45 m on Full, 3,000 of 4 to 18 m on Light. 4.4 `wb/scatter.py` plans by area: woods with edges and glades, undergrowth, stones lying below outcrops; nothing hangs in the air any more where far ground is drawn coarsely (`scatter_ground.bin`). **Light is under 0.9 M triangles in all 23 views** (most 0.86 M, 149 calls), Full at most 2.44 M and 196 calls; a picture every 150 m of every road was looked at. First load 29.7 MB, Light 17.7 MB. Full 16.7 ms a frame. Phone emulation is a little slower than before this phase: measured in turn with the last commit, four times each on a quiet PC, yard 27.6 ms against 25.9 and heath 44.1 against 39.3 (about 7 and 12 % more); the extra time is on the main thread, not yet traced, so the next session should look there first. A real phone is still to be tried. Map, roads, zones and challenges unchanged (`roads.json` identical). Built headless: Blender was not open, so `world.blend` was written by the build, not live. Pictures: `revamp/after-p4/`, `revamp/before-after-p4.jpg` (the last commit on the left) |
| 4b Sights along the way | **done 2026-12-19** | Rock garden (orbit): 88 / 1.61 M, Light 79 / 0.81 M. Town (chase): 172 / 1.63 M, Light 147 / 0.81 M. Yard (chase): 120 / 1.54 M, Light 104 / 0.75 M. Forest: 91 / 1.49 M, Light 76 / 0.42 M. Heaviest, the trail: 200 / 2.48 M, Light 158 / 0.87 M | Twelve large sights and 35 finds from one story (section 5, phase 4b, with the table); 12 of them move. **Their cost in any view:** at most 4 calls and 138 k triangles on Full, 4 and 45 k on Light. **First the phone's lost time, found by profile and won back:** three.js worked out the places of 370 island meshes twice a frame though none ever moves (`rideOn`, `World.tsx`), the ground's levels were chosen again every frame (now each metre driven), twenty sound settings were sent every frame, changed or not (`glide`, `carSound.ts`), and the closed Readouts drawer kept redrawing (`Explorer.tsx`). Also older: the car was tested against every piece of a long barrier in each physics step (`solidPush`; a distance check first gives the same answer, compared over 4 million random cases). Phone emulation, phase 4 and now in turn: yard 18.4 to 16.7 ms, heath 22.4 to 16.7, ridge descent 29.0 to 16.7, and 95th percentile 33 to 42 down to 18 to 19; it is also faster than before phase 4. (The PC was quicker that day than when phase 4 was measured: only compare pairs.) Full: worst frame on the move 22 ms. **Room:** `height.bin` packed without loss; first load 28.0 MB (was 29.7), Light 16.0 (was 17.7); 1.9 MB more after the first view. 213 tests and 412 world checks pass; `roads.json` identical, no older feature changed. On Light the first half second after loading has one frame of 60 to 100 ms (70 before phase 4). A real phone is still to be tried. Built headless: Blender could not be reached, so `world.blend` was written by the build, not live. The texture downloader now names itself only `asset-downloader/1.0`. Pictures: `revamp/after-p4b/`, `revamp/before-after-p4b.jpg` (phase 4 on the left), `revamp/sights-p4b.jpg`, `revamp/finds-p4b.jpg` |
| 5 Rocky roads | **done 2026-12-20** | Rock garden (orbit): 76 / 1.50 M, Light 76 / 0.82 M. Town (chase): 163 / 1.47 M, Light 140 / 0.71 M. Yard (chase): 116 / 1.47 M, Light 105 / 0.72 M. Forest: 87 / 1.06 M, Light 78 / 0.35 M. Heaviest, the trail's glade: 200 / 2.05 M, Light 159 / 0.78 M | `wb/stones.py` + `worldStones.ts`: loose stones beside and in the rough roads, the near ones only. `wb/ruts.py`: ruts that wander, with banks. `wb/zones/rock_sculpt.py`: the 52 rocks as broken rock, within 0.8 cm of their formula at every probe. Blocks and rubble beside the rock garden, wet mud and packed wheel lines on the trail, layered holes, crumbled edges and patches on the pothole lane, gravel shoulders that roll over into the land. **All 35 standard views are within budget** (Full at most 2.05 M, Light 0.82 M), and all but `rocks2` on Full, `rocks`, `rocks2` and `sight-stern` on Light draw fewer triangles than in phase 4b; the most seen on Light is 0.895 M, driving into the rock garden. **Phone emulation, the last commit and now in turn, four times each:** standing still level or faster (main thread busy, ms a frame: yard 12.4 to 12.3, rock garden 15.8 and 15.8, trail 14.1 to 11.9, heath 15.8 to 13.5, lane 15.5 to 12.4); at 10 m/s the same (yard 12.1 to 11.0, trail 10.5 to 10.1, heath 11.8 to 11.7, lane 10.7 to 9.9, rock garden 13.3 to 12.1), so the 0.7 ms lost before `Terrain.cull` is won back. Both hold 60 pictures a second nearly everywhere, so the busy time is what tells them apart; a few runs of both had spikes from other programs. **The last checks found three things, put right:** the bank left of the rock garden came up level with the shoulder (the levelling now starts at the shoulder's edge); two probes at the foot of small rocks were 1.1 and 1.3 cm off (more points round each rock, 18,000 triangles more); and `check.py` took the blocks laid beside the rock garden for strays (they have a check of their own now: 1.15 m free beside the shoulder). `roads.json` identical, the 52 rocks and 25 potholes the same; signs, posts and boards follow the new verge by a few centimetres. 415 world checks and 227 tests pass, typecheck and build pass. First load 28.4 MB (was 28.0), Light 16.5 (was 16.0). A real phone is still to be tried. Built headless. Pictures: `revamp/after-p5/`, `revamp/before-after-p5.jpg` (phase 4b on the left) |
| 4b again: ruins instead of the fair | **done 2026-12-20** | Rock garden (orbit): 76 / 1.50 M, Light 76 / 0.82 M. Town (chase): 163 / 1.47 M, Light 140 / 0.71 M. Yard (chase): 116 / 1.47 M, Light 105 / 0.72 M. Forest: 87 / 1.06 M, Light 78 / 0.35 M. Heaviest, the trail's glade: 200 / 2.06 M, Light 159 / 0.79 M | The user liked the shipwreck and the lighthouse but not the fair, which does not suit this landscape. Every piece of it is gone and a ruin, a stone or an animal stands in its place (tables in section 5, phase 4b). New `wb/zones/sights_ruins.py`; `sights_fair.py` deleted, and with it the `hang` and `bob` movements. **Cost of all sights in any view:** at most 4 calls and 91 k triangles on Full (the fair: 138 k), 4 and 33 k on Light (45 k). Download 3.6 MB, all but the far versions (0.36 MB) after the first view. `roads.json` and every feature that is not a sight are identical. 415 world checks and 227 tests pass. Pictures: `revamp/after-ruins/`, `revamp/before-after-ruins.jpg` |
| 6 Physics | **done 2026-12-20** | Unchanged but for the finer rows: trail 92 / 1.03 M (was 1.02), rock garden road 164 / 1.61 M (was 1.58), both from close up on Full | Branch `feature/world-revamp-physics`. Eight steps, each with its own test, ticked off with their figures below the table. `roads.json` identical; zones, challenges and older tests as they were, but for one test tightened (step 8). One measured figure in TEST_DRIVE 3.2 moved: the town's speed bumps at 10, 30 and 50 km/h now work the damper at 0.9, 2.0 and 2.4 m/s (1.2, 2.4 and 3.0), because the tyre wraps round them; the bump stop is still hit at 30 and 50. 246 tests (269 with the car revamp merged in) and all world checks pass, typecheck and build pass. Download 0.1 MB more. Built headless. Pictures: `revamp/after-p6/`, `revamp/before-after-p6.jpg` (the last commit on the left) |
| 7 Effects | **done 2026-12-22** | Two draw calls more while anything is thrown or a track is down (particles, tracks), nothing else: rock garden (chase, driving) 134 / 1.75 M (was 132 / 1.73 M), Light 80 / 0.83 M (78 / 0.82 M) | Branch `feature/world-revamp-effects`, worktree `OpenTeardown-world`. `src/sim/effects.ts` (no 3D, tested in `tests/effects.test.ts`): what each wheel throws by its slip, load, surface and speed, on simulated time, from a fixed seed; tracks; dirt. `src/scene/worldEffects.ts`: one instanced draw for dust, stones, clods, drops and spray from a pool (Full 2,048, Medium 1,536, Light 512, `graphics.ts` `effects`), their paths worked out in the vertex shader; one draw of track ribbons from a ring (8,192 pieces on Full, 2,048 on Light; 60 s, Light 20 s). **Right in replay and slow motion:** the frame and the replay now carry each tyre's contact point, the surfaces, the velocity and the underside's load; time going back clears what is in the air; every track piece knows when it was laid, so a replay shows only those laid by its moment. **Measured in turn with `main` while driving through dust** (four rounds, phone emulation, ms a frame, medians): rock garden 24.6 and 24.6, forest trail 18.7 and 18.7, busy time 19.8 to 19.7 and 12.3 to 12.9 (within the runs' spread); Full holds 60 a second, worst frame 23 ms both. `npm test` 294 pass (284 on `main`, and 10 new, one of them for the frame and the replay), typecheck and build pass. Export unchanged, so no world rebuild and no `check.py` run. Pictures: `revamp/after-p7/`, `revamp/before-after-p7.jpg` (phase 6 on the left; the standard views stand still, where nothing differs, so the set was not taken again) |
| 8 Phones and proof | **done 2026-12-23** (phone level provisional) | Rock garden (chase, in the gully, s 53): 164 / 1.92 M, Light 85 / 0.97 M. Heaviest view, glade: 198 / 2.07 M (phase 5: 200 / 2.05 M). Rock garden start (`rocks2`): 173 / 1.55 M (176 / 1.58 M), Light 93 / 0.64 M (153 / 0.55 M). First load 29.69 MB, Light 17.86 MB | Branch `feature/world-revamp-rockcrawl` from `main` (7a48aa3), worktree `OpenTeardown-world`, not committed. **Built headless:** Blender was not reachable (port 9876 refused all session), so `world/world.blend` is the headless build's, put in place while no Blender was open. **8A** rock crawl (`wb/zones/rock_crawl.py`, `src/world/rockField.ts`): one mesh of about 135,000 triangles, drawn and felt (`rock_field.bin`), within 8 mm of the 5 cm height field; slabs, a ledge staircase, a twisting gully, a boulder choke, a crest with a blind drop, diagonal humps; easy line (yellow dots) and hard line (red dots, 20 cm ledges), three cairns; no posts or small rocks. Easy line down 49.7 s with no touch (card passes, limit 150 s, *provisional*), up 123 s with no touch; hard line through scraping; straight down the middle stuck at s 27. Loose stones are felt (gravel in the surface map) but drawn as the stones pressed into the mesh and the soil's pebbles (a material of their own made hard-edged patches). **8B** body contact (`vehicle.ts` `BODY_OUTLINE`): bumpers, floor, tank and arches from `model.glb`'s outline, no allocation in the step; a 0.5 m ledge now 2.5 cm into the bumper (was 41.5 cm); deepest into the rock 0.4 cm; checked in chase, orbit, front-left, rear and suspension cameras; replay plays the same frames. Physics 0.86 ms a frame in the rock garden, 0.93 on the trail (target 1 ms). **Look, fixed by comparing pictures:** the crest's diagonal quilt (the stone texture repeated at 2.3 times; now 1.15); and dirt in triangle-shaped patches round the rock: the rock's edge follows its triangles, and soil crept over rock barely above the dirt was drawn as plain soil beside the dirt's own mix, so the shader now draws that soil as the dirt beside it (`worldGround.ts`) and `wb_detail` is per face corner. **Scripted lap** (`docs/performance/lap.mjs`, `PERFORMANCE.md` section 6): Full mean 2.7 ms, p99 6.3 ms, worst 132 ms; phone emulation mean 17.8 ms, p99 34.7 ms, worst 363 ms; built-in chip partial (the browser stopped answering twice). **Phone level not tuned:** no measurements from a real phone came back, so Light stays (*provisional*). `npm test` 298 pass, typecheck, build and `check.py` (421) pass; `roads.json` byte-identical. Pictures: `revamp/after-p8/` (all standard views, `rc-*` rock views, `phone/`), `revamp/before-after-p8.jpg` (phases 5 and 6 left), `revamp/before-after-revamp.jpg` (the first `before/` set left) |
| 9 Town by day and night (*provisional*, added after the brief) | **done 2026-12-23** | Town (chase): 163 / 1.48 M (phase 8: 161 / 1.48 M), by night 165; Light 91 / 0.70 M, by night 93. Yard (chase): 118 / 1.50 M (114 / 1.50 M), by night 120; Light by night 84 / 0.74 M. First load 29.69 MB, Light 17.86 MB (unchanged) | Branch `feature/world-revamp-town` from the phase 8 branch, worktree `OpenTeardown-world`, not committed. Built headless (Blender not reachable); `world/world.blend` is that build's, put in place with no Blender open. **Facades** (`worldFacade.ts`): the town's walls drawn by the shader from their UVs, nothing downloaded (section 5, phase 9). Cost, weak chip, Light, town, the same build with and without it in turn: graphics chip 3.8 ms against 3.6 and 4.3 without; by night 4.6 and 5.1 against 4.6 and 5.3; phone emulation too noisy to tell (16 to 54 ms either way). Within the noise. **Lamps** (`worldLamps.ts`): 24 street lamps, the workshop's door lamp and a new floodlight under its east gable; the glass glows by night (times `dusk.lamps`), the workshop's windows are lit, and the pools are two instanced draws for all of them, by night only. **Looked at and changed:** pools first added a flat warm colour, which washed the street to beige and hid the asphalt; now the picture under a lamp is brightened (picture × (1 + pool)) with a faint warm wash, so the ground keeps its pattern. The yard stayed dark with only the door lamp (round the corner from the start), hence the floodlight. The workshop's glass was merged into the export's plain material, so it was given an emission to keep its name. `roads.json` and `features.json` identical; `check.py` 421 pass; `npm test` 321 pass (4 new, `tests/worldTown.test.ts`), typecheck and build pass. Pictures: `revamp/after-p9/` (`phone/` too), `revamp/before-after-p9.jpg` (phase 8 on the left, top row; the rest are phase 9 by night) |
| 10 What phase 9 left (*provisional*) | **done 2026-12-23** | Unchanged draws: town (chase) 163, by night 165; Light by night 93. Weak chip, Light, town, against phase 9 in turn: graphics chip 3.9 ms against 4.4 and 8.1 by day, 3.8 and 3.9 against 3.9 and 3.9 by night (within the noise) | Branch `feature/world-revamp-night` from the phase 9 branch (`main` merged in), not committed. Page only, no world rebuild, no `World.tsx` change. Lit rooms with a ceiling lamp, shops with shelves, wall lamps lighting their wall (`LAMPS.wall`). The one draw and 0.01 M triangles more than the phase 9 figures come from `main` (merged in after them). `npm test` 324 pass, typecheck and build pass. Pictures: `revamp/after-p10/` (`phone/` too), `revamp/before-after-p10.jpg` (phase 9 left, phase 10 right) |
| 11 The finish (*provisional*) | **done 2026-12-23** | Rock garden: `RockGarden_field` 138,980 triangles (133,862); first load 29.74 MB, Light 17.91 MB (limits 30 and 18) | Branch `feature/world-revamp-finish` from the phase 10 branch. Built headless (no Blender open), `world.blend` that build's. **Terraces:** the masses off the lines cut from dipping beds, uneven, some ledges worn to slopes; the gully's walls the same. Within 1.42 m of either line the rock is identical (checked cell by cell), the line points identical, every rock crawl test as before. **System cameras:** a sight count along both lines (the car on its four wheels on the real ground, the suspension camera's line from the parts to it) found rock in the way at 29 % of the places on the easy line and 26 % on the hard one, worst 1.2 m at the boulder choke; now the camera rises by what clears three lines (the parts' middle and both ends), at once, and settles back at 0.8 m/s, 1.5 m at most. Pictures at s 66 and 70 before and after. `&camera=<mode>` in the address for pictures. **Lap on the built-in chip:** two roads only (section 5). `roads.json` identical, `features.json` changed only in the field's counts; `check.py` 421 pass; `npm test` 327 pass (2 new, `tests/systemCameraSight.test.ts`), typecheck and build pass. Pictures: `revamp/after-p11/`, `revamp/before-after-p11.jpg` (phase 8 or the lift off on the left) |

**After phase 11** (2026-12-23): the world revamp's lists are done but for what needs a real phone (the phone level, the
two-second measurement) and the lap on the built-in chip, both part of task 10's phase 0. The easy line's own regular steps at the
slab's foot stay: they are the line's worn ledges, kept for its tests.

**Phase 9, still wrong** (2026-12-23; the first two fixed in phase 10): lit shop windows show a plain warm glow by night, the room behind them lost in it; the floodlight
lights the ground but not the wall and board under it (the pools lie flat); the rock terraces' evenness and the suspension camera, as
below, untouched.

**Phase 8, still wrong after driving every road** (2026-12-23; every road autodriven along its centreline, 40 km/h, 20 on the trail and
lane, the easy line at 5 in the rock garden, and pictured every 150 m):

- **The town looks least finished of all the views:** flat-coloured boxes with black window rectangles, hardly changed since the first
  pictures (`before-after-revamp.jpg`). Not done here: it needs a facade pass of its own, and Light has only 0.14 MB of its first load left.
- **The suspension camera** is blocked by rock at s 84 and its view clips a ledge at s 33. Not changed: the system cameras are on the
  "must not change" list. Lifting it for line of sight is the fix, if the user allows it.
- **The rock's terraces read a little even** from a distance (a stepped mound in `rc-over`); close up they are uneven off the lines.
- Forest trail: the front underside and the fuel tank brush the 11 cm puddles at s 169, 1124 and 1157 (no load); pothole lane: the front
  underside brushes the 13 cm pothole at s 187. Judged right (8B working as meant), not changed.
- The town's speed bumps give jolts of about 1 g at 40 km/h. Left as they are: they are meant to be felt.
- Seen at twice the size, the loose stones at the rock's foot have sharp edges: the shader's "higher bump shows" rule, as everywhere else.
- Not measured: a real phone, the lap on the built-in chip to the end (the browser stopped answering twice), replay by eye after 8B.
- `world.blend` was built headless (Blender was not reachable): open it once in Blender to bring it into the live scene.

**Phase 7, what was built** (decisions *provisional*; every rate and colour is judged by eye, not measured):

- [x] 1 Dust from dirt (most), sand, gravel, the escape lane, forest floor (a little) and grass (hardly any), by rolling speed (from 1.5 m/s, full by 13) and by sliding;
  it slows in the air in about half a second, drifts with the south-west wind, rises a little and spreads to five times its size over 2 to 4 s. Lit as a soft ball by
  the island's own sun and sky (so it darkens by night), brighter looking into the sun, and it fades where it meets the ground (not on Light)
- [x] 2 Stones thrown by a rim turning faster than the ground (gravel, the escape lane, some from dirt and broken asphalt), mud clods from mud; drops and a mist of spray
  from puddles, with a burst as a wheel goes in. *Water* is found where the drawn water is: `Terrain.waterLevel` from each puddle's `water_level`, looked for over the
  tyre's footprint, because a tyre bridges a puddle's hollow and its contact point stays above the water (the four puddles are 1 to 5 cm deep)
- [x] 3 Tracks: rubber on hard ground only from real slip (past 0.18 slip ratio or 0.11 rad, and sliding over 1.5 m/s: a firm corner leaves none, locked wheels do),
  pressed tracks in gravel, dirt, mud, sand and grass whenever a tyre rolls there, each with its tread and colour. *Multiplied over the ground* rather than lit:
  right in shade and by night for nothing. A piece every 0.3 m, longer with speed (at most 1.1 m), joined at bends
- [x] 4 Dirt: dust over distance on dusty ground (about half after a kilometre of dirt), mud quickly in mud and from splashes, water washes dust off; a ragged line up
  the sills and door bottoms, thicker behind each wheel, mud spots and muddy wheels; less shine where it lies. On the outside car only (`carProxy.ts`; the
  inside parts have their own material and stay clean). Reset or any move of the car cleans it; a replay does not change it
- [x] 5 Sound: the crunch's band follows the surface (gravel 2.3 kHz to mud 380 Hz), gravel rattles (a loop of small clicks, faster with speed), stones ping in the arches,
  the underside scrapes, a splash going into water and a hiss while wading. All from the effects, so a replay sounds as it looks
- Not done: no headlamp light on the dust by night (it is lit by the moon only); drops do not land on the car

**Phase 6, step by step** (tick when its own test and the whole suite pass):

- [x] 1 Tyre contact patch: `src/sim/contactPatch.ts`, `tests/contactPatch.test.ts`. Each bit of ground inside the tyre's circle presses towards the hub, harder the deeper (pressure
  as the depth squared), scaled so flat ground is exactly 200 kN/m. Over a 15 cm rock at 3 km/h the largest change of load in a millisecond is 72 N (was 1288), its peak 5.9 kN (7.1).
  The rock garden is got through at 4 to 8 km/h (the old tyre did not finish at 4). *Provisional:* the ground is still placed along each ray as before, which makes a slope 2 to 3 %
  steeper for the car than drawn: without it two older tests (brake heat on 14 %, fans on the climb) miss their limits by 2 %
- [x] 2 Relaxation length: `tyre.ts` (`Slip`, `TYRE.relaxation`), `tests/relaxation.test.ts`. 0.35 m sideways and 0.15 m lengthways on roads, 0.5 and 0.25 m on loose ground (*provisional*); below 8 m/s
  more and more of the slip counts at once, so nothing shakes at walking pace. At 30 km/h a flick of the wheel reaches half its cornering force after 26 ms (was 8). 100-0 with ABS 44.5 m (44.4)
- [x] 3 Rough ground: `wb/roughness.py` and `src/world/roughness.ts` (one feature per road, its waves in `features.json`), `tests/roughGround.test.ts`. The forest trail's gravel is ISO 8608 class C (4.9 mm rms over
  521 m), the rock garden's dirt class D (9.7 mm, between the rocks); rows 0.5 m and 0.25 m apart there, or 1 m rows would have missed by 12 mm. None at junctions, gates, the zones' features, before the washboard or
  within 15 cm of a rock. Shoulders of every other road: waves under 1 m, felt only, at most 3 mm. At 40 km/h the dampers work at 0.11 m/s on the trail (was 0.005), 0.029 with a wheel on an asphalt road's shoulder
  (0.0003), nothing new on asphalt. *The land off the roads was already rougher than class D* (30 to 70 mm rms over 2 to 10 m in the forest), so nothing was added there. `height()` 328 ms
- [x] 4 Small rocks count: `wb/low_things.py` and `src/world/lowThings.ts`, `tests/lowThings.test.ts`. 2,745 stones, logs and stumps under 0.45 m are ground to climb. *Provisional, instead of the rock formula:* each kind's
  own drawn shape on a 2 cm grid (`scatter.json` `top`), because one formula would have been centimetres off these models: felt and drawn agree within 1 cm up, or 1.5 cm across on upright sides (two twig tips in
  1,300 points miss). Boulders are ellipsoids in `Solid` (were boxes with empty corners), and the bumper's lower edge meets those shorter than its middle. The floor now carries at most 40 kN a point, or a
  44 cm stump under it threw the car. A 21 cm stone at 25 km/h: 23 kN on the tyre (it used to pass through). `probes.json` now sees them too. `height()` 309 ms
- [x] 5 Loose ground: `src/sim/looseGround.ts`, `tests/looseGround.test.ts`. The part of the rolling resistance that is from sinking goes with the cube root of the load and up to 2.5 times with slip; a locked,
  spinning or sideways tyre gets back 60 % of what it loses past the peak; grip ±8 % over patches of 1.7 m (all *provisional*, illustrative). The table in TEST_DRIVE 3.3 stands for a wheel at 3 kN. 60-0 km/h on
  gravel: 27.5 m with ABS (27.3), 25.2 m with locked wheels (26.7), so ABS is now the longer one by 9 %, as in reality; asphalt unchanged
- [x] 6 Movable things: `src/sim/movables.ts`, `src/scene/worldMovables.ts`, `tests/movables.test.ts`. The 26 cones and 2 photocell stands fall over, slide and lie still; at most 16 move at once; the car's path is the
  same to the last digit with and without them; any reset stands them up; replays show them. *Provisional, instead of a mesh of their own after a hit:* a thing that moves has its own vertices rewritten in the merged
  mesh, so it costs no draw call and keeps its shadow and thin copy. A cone hit at 50 km/h ends 13 m further on. The car's bumper is rounded a little more than drawn, so cones go off to the side and are not pushed
  along for ever. A light knock sounds
- [x] 7 Camera and feel: `src/sim/feel.ts`, `tests/feel.test.ts`. Chase, bonnet and orbit cameras shake like a head on a neck (4.5 Hz), driven by the body's acceleration only: 0.00° on asphalt, 0.10° rms on the trail at
  40 km/h, 0.68° over a speed bump at 20 (limit 0.7°); the same at 30 and 60 frames a second. Settings, "Camera shake on rough ground"; on at first, off where the system asks for less motion. Phones that can buzz
  18 ms for a bump stop, 35 ms for the underside (iPhones cannot). Sizes *provisional*; the buzz is untried on a real phone. **Camera shake taken out 2026-12-21** at the user's wish; phones got the engine's beat instead (`TEST_DRIVE.md` 5.1)
- [x] 8 Cost: `tests/cost.test.ts`. `height()` for 1e6 lookups, median: 325 ms before the phase, 318 to 357 after (runs differ by that much); limit in the old test now 0.8 s (was 1.5), best of several rounds. Still 90 lookups a
  millisecond. `Math.hypot` replaced in the inner loops (`src/world/lengths.ts`). Physics per 60 Hz frame on the PC: trail 0.37 to 0.44 ms, rock garden 0.35 to 0.40, asphalt 0.22 to 0.26. Cells of 2 or 3 m
  instead of 4 gained nothing

**Left over from phase 6:**

- Nobody has felt it on a real phone, and the buzz has not been tried at all.
- *The scene* is `world/world-p6.blend` (the user's Blender was open); see the next note for what to do with it.

**Left over from phase 5:**

- **`world/world.blend` is still phase 4b's, with the fair:** the user's Blender was open, so the new scene is beside it as `world/world-p6.blend` (neither is in git; it replaces `world-p5.blend` and `world-ruins.blend`). With Blender closed, put it
  in place of `world.blend`, or build with `--save`. Without `--save`, `build.py` writes the export only.

Open for the user (carry on with the recommendation meanwhile):

- Which phone should it run well on? *Assumed: a mid-range Android, 30 frames a second.*
- Is a larger download acceptable on desktop? *Assumed: up to 30 MB first load.*
- The time of day stays fixed. *Assumed yes: baked shadows depend on it.*

## 8. Prompts, one per session

Open each session in the `openteardown` folder. Opus 5.5 on high; xhigh for sessions 2, 4 and 6 if the limit allows. If a session stops
half way, paste the same prompt again and add "Continue from section 7."

### Session 1: phases 0, 1 and 2

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Take task 7. Do phase 0 (section 0: branch, baseline), then phase 1, then phase 2, in that order. Finish, check and tick each phase before starting the next, so the work can be resumed if the session stops. Phase 1 must not change how anything looks; phase 2 must get rid of every saucer-shaped tree and egg-shaped bush, and give a real sky, sunlight, sea and far shadows. Tell me the address to open on my phone for the measurement, but do not wait for it. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 2: phase 3, the ground

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Continue task 7 with phase 3 only. Rewrite the ground shader around texture arrays with height blending, so no repeat and no straight edge between road, shoulder and land can be seen from the driving camera. Check the cost on the Light level as carefully as the look on Full. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 3: phase 4, the land

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Continue task 7 with phase 4 only (not 4b). Make the land itself interesting: shape, areas with their own character, real grass that moves and bends under the wheels, and natural woods and clearings. Roads, zones and challenges stay exactly where they are. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 4: phase 4b, sights along the way

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. If Blender cannot be reached, tell me once, then build headless and carry on. Continue task 7 with phase 4b only, on a new branch from the latest main (check first that the phase 4 pull request is merged; if it is not, branch from `feature/world-revamp-land`). Before adding anything, do two things. First, find and fix why phase 4 made the emulated phone 7 to 12 % slower (yard 27.6 ms against 25.9, heath 44.1 against 39.3; the extra time is on the main thread), measuring old and new in turn on a quiet PC. Second, make room: first load is 29.7 of 30 MB on Full and 17.7 of 18 MB on Light, and the heaviest Light view is 0.86 of 0.9 M triangles, so the sights' budget only fits if they load after the first view or something else gets smaller. The overall limits stay. The land along the roads is still too empty. You are the designer: invent surprising, believable things to discover on the drive, mostly not buildings, tied together by one story for the island. Treat the list in the doc as ideas to beat. Use the Blender MCP to create them (Blender is open with the add-on running): block out all of them in place first, judge them from the driving camera, drop the weak ones, then detail the rest. Keep everything rebuildable by the world build. Ask me before using anything that costs credits. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 5: phase 5, the rocky roads

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Continue task 7 with phase 5 only. Make the rock garden look like a real rough mountain track, then the forest trail, then the pothole lane, then the gravel shoulders. The 52 feature rocks, the potholes and the line through them keep their exact shapes and places. Use the Blender MCP to inspect close-ups. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 6: phase 6, physics

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Continue task 7 with phase 6 only. Make one physics change at a time, each with its own new test, and the whole suite green before the next. If an old test fails, fix the new change, not the test. Tell me plainly how each change feels different to drive. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 7: phase 7, dust, tracks and sound

```text
Continue task 7 with phase 7 (dust, tracks and sound) only.

Read first: in mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md read only "Must not change", "The user's standing rules", "Phase 7: the car touches the world" and, in section 7, the phase 6 row, "Phase 6, step by step" and "Left over from phase 6". In TRACKER.md read only the rows for tasks 7 and 8. Then read docs/TEST_DRIVE.md sections 3.3, 4.4 and 4.9, and "Things learned the hard way" in world/README.md.

Where things stand: phase 6 (physics) is in the pull request "World revamp, phase 6: the tyres feel the ground". Check that it is merged. If it is not, branch from feature/world-revamp-physics instead of main and tell me. The main folder has loose copies of CAR_REVAMP.md and car-revamp that stop it from switching to main, so do not switch it. Make a new worktree mod 2/OpenTeardown-world on a new branch feature/world-revamp-effects from the latest origin/main, run npm install there, and do all the work there. Set task 7 to "working" in the tracker.

Do steps 1 to 5 of phase 7 in order: dust, thrown stones and splashes, tyre tracks, dirt on the car, sound. One at a time, each with its own new test, and the whole suite must pass before the next. If an old test fails, fix the new change, not the test. Tick off each step in section 7 as you finish, so the work can be resumed.

Watch for:
- All particles in one pooled draw call. No memory allocation while driving. Effects only read the simulation: the car must drive exactly as before, and a test must prove it.
- Right in replay, scrubbing back included, and in slow motion. replay.ts does not record the surface under each wheel yet; the effects need it.
- A reset or a jump clears the dust in the air and cleans the car. Decide whether the tracks stay, and mark it provisional.
- The car revamp (task 8) is being worked on at the same time in OpenTeardown-car, and also changes TestDriveRig.tsx, World.tsx and carProxy.ts. It plans a night switch for the island: take the light on dust and splashes from the scene, with no fixed daylight colours. Keep changes there small; put the new code in src/scene/worldEffects.ts. Dirt goes on the outside copy of the car and must not change model.glb or the paint in the other views.
- Light level: a quarter of the particles, no soft edges, tracks on. Compare the cost with the last commit on the emulated phone, in turn, with compare.mjs.
- Movement over ground the tyre feels comes from terrain.ts height(); no 3D code in src/sim/ or src/world/terrain.ts.

This phase should need no new world build. If it does, build headless, never write world/world.blend while my Blender is open, and never close or touch my Blender. roads.json stays byte-identical.

Leave OpenTeardown, OpenTeardown-car, OpenTeardown-lumen and aster-lumen alone. Stop only servers you started. Before taking any pictures, make sure the address is serving this build and not an old one.

Do not ask me design questions: take the recommended option, mark it provisional and carry on. Ask before anything that costs credits.

Look at your pictures at full size and keep improving until they look right, not only until the tests pass. Finish with npm test, typecheck and build (and world/check.py after a world build), then update section 7, the world README, TEST_DRIVE.md where something changed, and the tracker. Then tell me plainly what is new, where on the island to go to see and hear each thing, what it costs on Full and Light, and show me before/after pictures. Do not commit or push until I say so.
```

### Session 8: phase 8, phones and final proof

```text
Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/WORLD_REVAMP.md` in full, and follow its "Must not change", standing rules and "Live in Blender". Do all Blender work live in world.blend in my open Blender, in small steps I can watch, and save it as you go. Continue task 7 with phase 8 only. First 8B's proving tests, then 8A (rebuild the rock garden as hard but drivable rock crawling, no small pillars), then 8B's fix and checks on the new rocks. Then tune the phone level using my measurements, build the scripted lap and report mean, 99th percentile and worst frame. Then drive every road, list anything that still looks or feels wrong, and fix it. Finish all the docs and the final before/after set. Do not ask me design questions: take the recommended option, mark it provisional and carry on. Compare screenshots with the last phase at full size and keep improving until it looks right, not only until tests pass. Finish with npm test, typecheck, build and check.py (after a world change), update section 7, the world README and the tracker, and show me before/after pictures. Do not commit or push until I say so.
```
