# Car revamp: the Aster A1's body, paint, cabin and lights

Status: **all ten phases built** (2026-12-23): the outside, the working lamps and the night, the finished cabin and the things in it, the driver's seat, textures and the paint picker. Section 13 has what each phase left open. Tracker task 8. This is the brief for the sessions that did the work.

The user's request: take the look, feel and realism of the Aster A1 up a level. The exterior body, the colour quality and the
interior, with much more detail, taking inspiration from cars like the Chevrolet Trax. **Not the physics and not how anything works**, with one addition the
same day: **working lights** (brake, reversing, daytime, headlamps, indicators and the rest, section 8).

In one paragraph: the Aster stays the same size and keeps every mechanical part where it is, but its skin goes from a low, soft
hatchback to a compact crossover with an upright nose, a high shoulder, black cladding and a full set of real lamps. The paint gets a
clear coat and something to reflect. The cabin goes from bare painted metal with box seats to a finished interior. Every lamp works.

## 0. Start here

1. Read, in this order: `TRACKER.md` (two folders above the repo), this file, the pack's `README.md`, and the header of
   `src/scene/carProxy.ts` (how the car is drawn in the test drive).
2. Set tracker task 8 to `working`. Work in the git worktree made for it, `mod 2/OpenTeardown-car`, branch `feature/car-revamp`:
   other sessions use the main folder. **The copy of this file in the worktree is the current one** until the branch is merged.
3. Look at [before/](car-revamp/before/) and [trial/](car-revamp/trial/). The first are the pictures to beat.
4. Do the phases in section 10 in order, **one session per prompt in section 14**. Each ends in a state that could ship. Tick the table in
   section 13 as you go.

Paths are relative to `models/vehicles/aster-a1/` unless they start with `packages/` or `apps/`. Coordinates are Blender's, in
metres, unless marked glTF: the car faces −Y, its left is +X, Z is up. In glTF the same car faces +Z with Y up.

### Must not change

- **Physics and simulation:** nothing in `src/sim/` or `src/world/`, except the lights: new files, the switches in `testDriveStore.ts` and one number in `replay.ts` (8.3). They only read the
  simulation. `tyre.ts` keeps its radius (0.31) and width (0.195).
- **Hard points:** section 4. Wheelbase, track, wheel centres, engine, suspension, steering, brakes, AC, fuel and pedals stay put.
- **Node names.** Every name in `model.glb` today stays. New parts get new names. `data.json`, the working views and the tests find parts by name.
- **Material names** `SteelMild`, `SteelHighStrength`, `SteelAdvanced`, `SteelPressHardened` (a test and `paintOver` use them) and `Paint`.
- **The teaching:** the structure still shows its steel grades, the car still explodes, and every working view still shows its system clearly.
- **`model.glb` is made by `blender/build.py`.** No hand modelling in the .glb.

`WORLD_REVAMP.md` says the car model must not change. That rule is for task 7's sessions; this task is the one that changes it.

### Standing rules

- Never mention the AI assistant in commits, pull requests or GitHub comments.
- Commit, push and deploy only when the user says so. Commit `model.glb` at most once per phase: every version stays in the history.
- Don't wait for answers: take the recommended option, mark it provisional in section 13, carry on.
- Update the tracker and section 13 as work happens, not at the end.
- **Never run `build.py` or `look.py` in the user's open Blender.** Both start by emptying the file (`read_factory_settings`), which would wipe
  `world.blend` from under them. Build in a background Blender.
- **Show the result live.** The user likes to watch in `world/world.blend`. After each finished piece, import the new `model.glb` into that open
  file, in a collection named `Draft_Aster` standing in the yard, replacing the previous one. Delete the collection when the task is done.
  If Blender is not reachable, say so once and carry on.

## 1. What is wrong today

Seen in the pictures and the code on 2026-12-19, before any work. Phase 1 fixed 1 to 4 and the body-colour half of 11.

| # | Problem | Why | Where |
|---|---|---|---|
| 1 | **The paint looks like plastic** | One flat colour at metalness 0.55, with no clear coat | `PAINT` in `build.py` |
| 2 | **Nothing to reflect in the explorer** | The home view has four lights and no environment map, so metal, chrome and glass have nothing to mirror | `packages/core/src/scene/Viewer.tsx` |
| 3 | **A crease down the middle** of the roof, windscreen and nose | Each is built as two halves that meet in a seam, and the cross-section does not arrive flat at the centre line | `roof`, `front_bumper`, `glass_part`, `body_section`, `cabin_point` |
| 4 | **Headlamps look like camouflage** | The clear cover's inner face lies exactly on the housing's outer face (0.016 − 0.012 = 0.004), so the two flicker through each other | `headlamp` |
| 5 | **The nose and tail are flat slabs** | Each is closed by a single flat face at one Y | `end_cap` |
| 6 | **Lamps, grilles and plates are stickers** | Boxes standing 5 to 15 mm proud of the slab, with no openings or depth | `front_bumper`, `rear_bumper`, `tailgate` |
| 7 | **The stance is a 1990s saloon's** | Nose only 0.64 to 0.79 high, then a long slope up; a low belt line and tall glass | `BODY_TOP`, `BODY_SHOULDER`, `CABIN_ROOF` |
| 8 | **The sides are one smooth pillow** | One ten-point section, no crease, no hollow, no cladding | `body_section` |
| 9 | **Bare holes round the wheels** | A 52 mm gap shows blue metal, the strut and brackets; only a 13 mm tube trims the arch | `arch_moulding`, `paintOver` |
| 10 | **Wheels look like a toy's** | Eight straight prism spokes, no lip, an open hub, a tyre with no tread or lettering | `rim`, `tyre` |
| 11 | **The underside is body colour, the exhaust hangs out** | `paintOver` paints all the steel with the gloss paint. The silencer is a brown box below the bumper | `index.ts`, exhaust in `build.py` |
| 12 | **The cabin is bare painted metal** | There are no door cards, carpet, headliner, pillar trim or boot trim: you see the shell in body colour | `build_interior` |
| 13 | **Seats are planks** | Extruded boxes with box headrests | `seat` |
| 14 | **The dashboard is a black bar** | One prism, with no vents, controls, glovebox, stalks or stitching, and a blank blue screen | `dashboard`, `cluster`, `infotainment` |
| 15 | **No lamp works** | Every lamp has one fixed faint glow. Nothing switches brake, reversing, indicator or head lamps, in the explorer or the test drive | `LAMP`, `TAIL`, `AMBER`, `DRL`, `TAIL_LED` in `build.py` |
| 16 | **No textures at all** | The model carries only positions and normals, so there is no fabric, grain, dial or number plate | `make` in `build.py` |

Today's model is 602,000 triangles in 582 meshes, 2.2 MB. The engine bay has 226,000 of them. **The whole interior has 8,300**, less than the
two headlamps (9,350). The detail is all under the bonnet; this task puts some where people look first.

![Before: front, rear and nose](car-revamp/before/front34.jpg)
![Before: cabin](car-revamp/before/cabin.jpg)

## 2. What to take from the Trax

The Aster is fictional and stays so. Take the *type* (proportions, layout, how parts are arranged), never the Chevrolet badge, name, grille
pattern, wheel design or exact lamp shapes. If a picture of the finished car could be mistaken for a Trax, it has gone too far.

| | Trax (2024 on) | Aster today | Aster target |
|---|---|---|---|
| Length × width × height, mm | 4,537 × 1,823 × 1,560 [1] | 4,050 × 1,750 × 1,490 | 4,080 × 1,790 × 1,535 |
| Wheelbase, mm | about 2,700 [2] | 2,550 | **2,550, unchanged** |
| Height ÷ length | 0.34 | 0.37 | 0.38 |
| Wheels | 18 in on the Activ [3] | 16 in | 17 in, same outside diameter |

So the Aster is *already* taller for its length than a Trax. It does not look it because its nose is low and its belt line is low. **The fix is
where the volume sits, not more height.**

| Idea | From | How the Aster uses it |
|---|---|---|
| Thin daytime lights up high, the real headlamps low in the bumper beside the grille | [1], [3] | Same layout, the Aster's own shapes (5.2) |
| A slim upper grille that runs into the lights, over a large lower grille | [3] | A gloss black band joins the two light blades; a big lower opening under it |
| A sharp, angular face | [1] | Straight edges with small radii in place of today's soft ovals |
| A driver-angled, asymmetric dashboard with patterned plastics | [1] | Centre screen and vents turned 8° to the driver, mirrored for right-hand drive |
| 8 in instrument screen and 11 in centre screen | [1], [3] | Both, under one hood |
| Coloured vents, dash trim and seats on the Activ | [3] | One accent colour on the vents, stitching and a dash strip |
| High bonnet, strong shoulder, black arch and sill cladding, sporty roofline, wrap-round tail lamps | seen in eight photographs (phase 0) | Sections 5.1 to 5.6. Also seen: the lower-door cladding rises towards the rear, the window line kicks up at the rear quarter, roof rails |

Sources: [1] [Carscoops, first drive](https://www.carscoops.com/2023/05/driven-the-2024-chevrolet-trax-sets-a-new-low-bar/),
[2] [iSeeCars, dimensions](https://www.iseecars.com/car/2025-chevrolet-trax-dimensions) (106.3 in),
[3] [Motor1, review of the Activ](https://www.motor1.com/reviews/691026/2024-chevrolet-trax-review/). The layout was then checked against eight freely licensed photographs on Wikimedia Commons, looked at only; none is in the repo.

## 3. The proportion trial

The body and cabin are smooth surfaces drawn through a few tables of numbers, and the steel structure, glass, doors and wipers are all computed
from them. So new proportions are mostly new tables. Tried on 2026-12-19 in a scratch copy of `build.py`, changing only these six:

```python
# station       nose                                                                           tail
BODY_Y        = [-2.04, -2.00, -1.85, -1.45, -0.90, 0.00, 0.90, 1.60, 1.92, 2.01]   # unchanged
BODY_W        = [0.800, 0.848, 0.872, 0.884, 0.888, 0.884, 0.890, 0.886, 0.860, 0.800]
BODY_TOP      = [0.800, 0.868, 0.915, 0.955, 0.985, 1.000, 1.020, 1.035, 1.030, 0.985]
BODY_SHOULDER = [0.735, 0.805, 0.858, 0.900, 0.932, 0.950, 0.975, 0.995, 0.985, 0.935]
BODY_BOTTOM   = [0.300, 0.240, 0.210, 0.210, 0.210, 0.210, 0.210, 0.235, 0.280, 0.360]
CABIN_Y       = [-0.90, -0.55, -0.20, 0.25, 0.85, 1.35, 1.70, 1.97]                  # unchanged
CABIN_ROOF    = [0.985, 1.215, 1.420, 1.522, 1.535, 1.515, 1.425, 1.050]
CABIN_ROOF_W  = [0.735, 0.675, 0.625, 0.615, 0.615, 0.610, 0.605, 0.620]
```

![Trial: side](car-revamp/trial/side.jpg)
![Trial: front three-quarter](car-revamp/trial/front34.jpg)

What it proved:

- **The mechanics fit.** The closest engine bay part (the oil filler) clears the bonnet's inner face by 122 mm.
- **The structure follows by itself.** Pillars, roof rails and bows moved with the skin.
- **Nothing that works broke.** All 202 of the pack's tests pass with the trial body, as they do with today's (both run on the last commit,
  8863488). That includes the wiper linkage, whose geometry comes from the glass, and the zone drives.

What it also showed: **the tables are not enough.** The nose is the right height and the tail is upright, but it still reads as an estate car
with stickers on. The character has to come from section 5. Use the tables as the starting point and adjust by eye.

## 4. Hard points

Check new surfaces against these. Positions are from today's model.

| What | Where | What it limits |
|---|---|---|
| Wheel centres | x ±0.765, y ±1.275, z 0.31 | Arches stay centred here |
| Tyre | radius 0.31, width 0.195; travel 60 mm up, 75 mm down | Arch edge radius stays 0.362. Cladding and liner must clear the tyre at full bump **and** full lock |
| Strut tower tops | x ±0.622, z 0.758 | Bonnet above them |
| Cam cover top | z 0.817 at y −1.36 | Bonnet (fine in the trial) |
| **Front bumper beam** | front face y −2.03, z 0.44 to 0.56, x ±0.66 | Only 15 mm behind the skin. **No deep opening at this height:** the grille opens above and below it |
| Condenser and radiator | y −1.84 to −1.75, z 0.33 to 0.69, x ±0.43 | The grille openings must be in front of them, so the cooling view still makes sense |
| Heater box behind the dash | x −0.06 to 0.45, y −0.97 to −0.685, z 0.47 to 0.88 | The dashboard must cover it. The AC view draws the dash see-through round it |
| Steering wheel | centre (−0.36, −0.50, 0.80), 0.365 across, tilted on `COLUMN_AXIS` | Same pivot and axis. Instrument hood and stalks fit round it |
| Pedals | pivot (−0.40, −0.87, 0.75), pads at (−0.40, −0.70, 0.34) | Footwell trim leaves them free through their travel |
| Fuel filler | y 1.22, z 0.82, right side | The flap sits flush over it |
| Undertray, sills | underside z 0.165 and 0.215 | `vehicleSim.test.ts` checks them against the model |
| Crash outline in the physics | x ±0.86 at the doors, y −2.05 to 2.02 | Drawn skin stays within ±0.895 and −2.06 to 2.03, or walls cut into the car |
| Bonnet camera | glTF eye (0, 1.20, 0.95) in `testDriveCameras.ts`, 0.21 above the bonnet's back edge (raised in phase 2) | Keep it at least 0.2 above the bonnet, or its near plane cuts in. It is a camera, not physics |

## 5. Exterior

### 5.1 Surface

1. **One panel across the centre.** Build the roof, windscreen, rear glass and the nose's upper strip as single panels from one side to the other.
   Make the sections arrive level at the centre line (mirror the last control point when taking the slope in `spline`). This removes problem 3.
2. **A sculpt layer.** Keep the ten section points, because lamps, doors and trim are placed by their numbers. Add one function, `sculpt(y, v)`, that
   moves the surface in or out, and use it inside `body_point`, `side_x`, `top_z`, `v_at_z` and `v_at_x`, so everything follows it:
   - a **shoulder crease** from the headlamp to the tail lamp, at z 0.84 rising to 0.92, with a 6 mm radius;
   - a **hollow** under it, 10 mm deep at most, centred at z 0.58, fading out before each arch;
   - a **haunch** over the rear wheel, 8 mm out;
   - two **bonnet creases** running from the windscreen's corners to the ends of the light band, 5 mm high.

   Inward moves stay within 10 mm: the pillars and inner arches sit 16 to 20 mm behind the skin.
3. **A nose and tail with shape.** Replace `end_cap` with a surface `face_point(x, z)`: curved in plan (the corners 60 mm further back than the
   middle) and leaning back 6° above the number plate. Split it into strips between curves, so openings are real edges and not steps.
4. **Panel gaps:** 4 mm today, drawn as plain slots. Keep 4 mm, and turn each panel's edge inwards by 12 mm with a 1.5 mm radius, so the
   gap catches a highlight and is dark inside.
5. **Reflections are the test.** Render a striped environment over the body (zebra lines): they must run smoothly across panels, with a break only
   at a crease. Fix the surface, not the smoothing.

### 5.2 Face

From the top down. Heights are for the trial's nose.

| z | Part | Detail |
|---|---|---|
| 0.90 | Bonnet edge | Overlaps the band below by a 5 mm shadow gap |
| 0.80–0.865 | **Light band** | Gloss black, full width, recessed 8 mm, wrapping 0.18 m round the corners. In its outer 0.34 m each side: the daytime light blade, a light guide 14 mm tall with a clear cover and 12 faint segments. It doubles as the indicator (8.1). Badge in the middle |
| 0.70–0.80 | Body colour | Plain, so the band reads |
| 0.56–0.68 | **Headlamps** | One pod each side, x 0.58 to 0.78, set 40 mm into a black surround: two projector lenses (dipped, main), chrome bezels, a finned black housing, one clear cover with a 3 mm wall. Leave 6 mm between housing and cover (problem 4) |
| 0.30–0.68 | **Grille field** | Black trapezium, half width 0.50 at the top and 0.42 at the bottom. Openings above (0.58–0.67) and below (0.30–0.43) the bumper beam, 45 mm deep, with the radiator visible behind. Mesh of slanted bars, the Aster's own pattern. Closed behind the number plate, where the beam is |
| 0.45–0.555 | Number plate | On a holder with two screws, raised lettering `ASTER A1` |
| 0.36–0.50 | Corner inlets | x 0.60 to 0.76, a vertical slot 30 mm deep. Fog lamps go |
| 0.22–0.30 | **Skid plate** | Satin silver, wrapping under, between black corners. Two parking sensors and a tow-eye cover above it |

Badge: the Aster's own, a six-pointed star outline in satin metal, 70 mm across. Same on the tailgate (with `ASTER` below the lamp bar and `A1` at the
right), wheel caps and steering wheel.

### 5.3 Sides

- **Cladding:** satin black, following the arches as a 60 mm band from just outside the arch edge, with a flat face, a soft outer step and squared-off
  shoulders. It joins a sill panel up to z 0.36 and the bumpers' lower corners in one run. Set the body in behind it so the total half width stays
  within 0.895. One satin silver strip along the sill.
- **Arch liner:** close the view into the arch with a black textured liner, holed only where the strut and shafts pass.
- **Glass:** belt line rising 25 mm from mirror to tail, gloss black pillars, a 10 mm satin strip along the belt. Rear door and quarter glass darker
  (privacy glass). Rubber seals at every pane's edge. A kick-up at the rear quarter so the roof seems to float: gloss black panel between the side glass and the tailgate glass.
- **Doors:** pull handles with a real pocket and shadow gap, lock barrel on the driver's door only, a keyless button, a shut line that follows the cladding.
- **Mirrors:** body-colour cap on a gloss black lower half, on a thin foot from the door skin (not a ball on a stick). Glass inset 4 mm, indicator strip in the front edge.
- **Fuel flap:** flush, 3 mm gap, finger notch.

### 5.4 Wheels and tyres

- **17 × 6.5J**, five double spokes: each pair splits at the rim, 18 mm deep with tapered sides, machined face over dark grey pockets. A lip
  and stepped barrel, centre cap with the badge, recessed bolts (still 4, on 100 mm), a valve. The calliper (outer radius 0.158) clears the 17 in barrel (about 0.200).
- **Tyre:** drawn as 205/45 R17, whose real diameter (616 mm) is within 4 mm of today's. Draw it at exactly 0.31 radius and today's width so the physics and the
  clearances still match. Tread with three grooves, shoulder blocks and sipes; sidewall with a rim protector, a raised ring and raised lettering
  (`ASTER TOURING 205/45 R17`). Change the spec text in `data.json`, not `tyre.ts`.
- **All four wheels share one mesh each** for tyre, rim, bolts and hub (`bpy.data.meshes` linked, the right side turned round as now). Today each corner
  stores its own copy: four times the download for the same shape.
- The brake view looks through the wheel: keep the spokes' open area at least what it is now.

### 5.5 Rear

- **Tail lamps:** wrap-round units, z 0.80 to 0.92, with an L-shaped light guide, a dark red outer lens with 4 mm walls, separate brake, indicator and reversing
  chambers behind it (8.2). Split between body and tailgate as today.
- **Lamp bar:** gloss black strip joining the two, with the star badge over it.
- **Tailgate:** upright, with a crease at z 0.78, a number plate recess 25 mm deep with two lamps, a release pad and camera under the lip. The rear
  screen gets a black printed border and thin heater lines; the wiper gets a proper arm and blade.
- **Roof spoiler:** 90 mm deep with side fins and the high brake light set into its edge.
- **Bumper:** black lower half, reflectors upright at the corners, one rear fog lamp on the right, silver skid plate.
- **Exhaust:** silencer raised and reshaped so nothing shows below the bumper from standing height, in aluminised steel and not rust brown, with one turned-down tip. It is
  drawn only; no view animates it.

### 5.6 Roof and underside

- **Roof rails:** raised satin black rails on two feet a side, x ±0.55, y −0.05 to 1.30. Two shallow pressed channels along the roof.
- **Gloss black roof** as an option with the paint picker (6.2). Shark-fin aerial smaller, in the roof's colour.
- **Underside:** dark underseal and not body colour (6.3). Undertray ribs, a heat shield over the exhaust.

## 6. Colour and materials

### 6.1 Something to reflect

Do this first. It changes the picture more than any modelling.

- **Explorer home view:** add a studio environment to `Viewer.tsx`, where `homeLighting` is on: a small scene of soft boxes (long overhead
  panel, two side strips, dark floor with a light horizon) turned into an environment map once with three's `PMREMGenerator`. Nothing to download. Cut
  the hemisphere light to about a third to match. It lives in `packages/core`, so check the Aster Lumen too, and the drawing style, which must stay flat.
- **Test drive:** already has a sky environment from task 7. Only the materials change.

**Built in phase 1:** `packages/core/src/scene/Studio.tsx` (the soft boxes, and a pool of light on the floor so the car stands on something). The drawing style keeps its old lights.
On the island the car has a sky map of its own with a dark treeline along the horizon (`carSky` in `World.tsx`): with bare sky the doors had nothing to mirror. The Light level uses the land's map instead.

### 6.2 Paint

Build it as a car's: coloured base coat under a clear coat. Blender's `Coat Weight` exports as `KHR_materials_clearcoat`, which three reads into a
`MeshPhysicalMaterial`.

| | Today | Solid | Metallic |
|---|---|---|---|
| Metalness | 0.55 | 0 | 0.85 |
| Base roughness | 0.26 | 0.45 | 0.38 |
| Clear coat / its roughness | none | 1.0 / 0.03 | 1.0 / 0.03 |
| Flake | none | none | fine normal map, strength 0.08, desktop only |

Colours are given as you see them (sRGB). `material()` takes linear values, so add an `srgb("#…")` helper.

| Name | sRGB | Type |
|---|---|---|
| **Meridian Blue** (default) | `#12406F` | metallic |
| Glacier White | `#E9EBEA` | solid |
| Graphite | `#3B4046` | metallic |
| Ember Red | `#8E1420` | metallic |
| Moss | `#4E5B47` | solid |
| Citron | `#C6C22E` | solid |

Blue stays the default because the icons and share picture are blue. It goes deeper than today's, so the bright blue hover colour (`#3aa0ff`) still shows
on it. There is no orange: that is the colour of a selected part.

**Paint picker:** six swatches in the explorer's toolbar (and the black roof switch), remembered in the browser. `ModelPack` gets an optional `paints` list;
the `Paint` material's colour, metalness and roughness are set from it. The test drive's copy of the car reads the materials every frame, so it follows.

*Built in phase 10:* `ModelPack.paints` (`packages/core/src/views.ts`) with a `roof` option, `packages/core/src/paint.ts` (the choice per model, kept in `localStorage`), and a **Paint** button in the toolbar opening the six
swatches and a "Black roof" switch over it (`ui/PaintPicker.tsx`; outside the toolbar, which scrolls on phones). The roof is `Panel_Roof` in gloss black; the test drive's copy gives roof paint a colour slot of its own
(`userData.paintGroup`). No flake: section 12 cuts it first, and at 0.38 roughness it would not show.

### 6.3 Everything else

| Material | New or changed | Look |
|---|---|---|
| `Underseal` | new | Near black, rough 0.9. `paintOver.paint` in `index.ts` points here, so steel seen in the arches and underneath is no longer gloss blue |
| `Cladding` | new | `#1C1D1F`, rough 0.7, fine grain |
| `GlossBlack` | new | Black, rough 0.08, clear coat |
| `SatinSilver` | new | Skid plates, strips, badge. Metal 0.5, rough 0.35 |
| `Glass` | changed | Alpha 0.55 to 0.28, metal 0.3 to 0, faint green. The cabin must be readable from outside |
| `GlassPrivacy` | new | Alpha 0.7, rear side and tail glass |
| `ClearLens`, `TailLens` | changed, new | Clear: alpha 0.15. Red: deep red, alpha 0.6, over lit chambers |
| `Rubber` | changed | Slightly lighter and greyer. Pure black hides the tread |
| `Alloy` | changed | Machined face; pockets use `DarkSteel` |
| `SeatFabric`, `Leatherette`, `Carpet`, `Headliner`, `SoftTouch` | new | Section 7, with textures |
| `Accent` | new | Stitching, vent rings, dash strip. `#D9A21B`, warm yellow |
| `SeatLeather` | removed | |
| The `Lit…` circuits | new | Section 8.1. They replace `Lamp`, `TailLamp`, `Amber`, `DaytimeLight` and `TailLED` |

**Built in phase 1:** `Underseal`, `GlossBlack` (windscreen border, door window frames, quarter trim; cladding and lamps follow in their phases), `Glass`, `ClearLens` at alpha 0.10 (at 0.15 it hid the lamp),
`Rubber`, and `SeatLeather` recoloured to grey `#45484C` until phase 9 replaces it. Glass reflections no longer fade with its alpha (`packages/core/src/scene/glass.ts`), in the explorer and the test drive.

**The colour limit is lifted** (phase 1). The test drive packs the car's colours into a palette (`MAX_SLOTS` in `carProxy.ts`) and throws above its size. It was 64, with 53 used; it is now a small texture of 128 (8.4, point 2).
There are 45 materials. This table adds about 9 and the lamps (8.1) about 8 more. Keep the car under 100 slots.

### 6.4 Textures

None today, so this adds UVs. `panel()` already knows where it is on the surface, so it can write UVs in metres; boxes are projected from their
largest side. All textures tile at real size.

| Texture | Size | For |
|---|---|---|
| Grained plastic, normal + roughness | 512 | Dash, door tops, cladding |
| Seat fabric: woven, two tones, normal | 512 | Seat centres, door inserts |
| Leatherette grain, normal | 512 | Bolsters, wheel rim, gaiter |
| Carpet and headliner, normal | 512 | Floor, boot, roof |
| Atlas: instrument and centre screens, switch symbols, labels, plate, warning stickers | 1024 | One image, drawn by a script in the pack so it can be regenerated |
| Paint flake, normal | 128 | Metallic paint, desktop only |

Make them with scripts or take them from Poly Haven (CC0, credited by the build). Ship as KTX2, as the world does (`world/bake_textures.mjs`, `src/scene/worldTextures.ts`; the decoder is already served).

*Built in phase 10:* five normal maps drawn by `textures/make_textures.mjs` from tileable height fields (pebble grain, leatherette plates, a plain weave, carpet loops, felt) and encoded by the world's
`bake_textures.mjs`: 440 KB full size, 120 KB at half for touch screens. They are **not in `model.glb`** (Blender cannot write KTX2): the pack's `dress` step (`ModelPack.dress`, new in `packages/core`)
lays them on the materials by name (`src/scene/carTextures.ts`: tile size in metres and strength each). The materials marked `textured=True` in the build get texture coordinates in metres (`unwrap`).
Left out, provisional: the atlas (the screens, symbols, labels and plate are real geometry since phases 3 and 9, and look sharp at any distance); the fabric's second tone (normal only); the flake.
`look.py` renders do not show the textures, the app does.

## 7. Interior

Two principles. **No painted metal visible** from any seat or through any window with the doors shut. And **everything a hand touches has an
edge, a seam or a gap**: that is what makes a cabin look real.

### 7.1 Parts

Right-hand drive, so the driver is at −X. Every row is a part a user can pick, so each new one needs a `data.json` entry with a name, a description, an
explode direction and specs marked `illustrative`.

| Node | Now | Becomes |
|---|---|---|
| `Int_Dashboard` | one prism | Padded top with a stitched edge, a full-width accent strip, a patterned lower panel, glovebox with latch, vents, defroster slots, side caps. Centre part turned 8° to the driver. Covers the heater box (section 4) |
| `Int_Cluster` | two discs | 8 in screen in a hooded binnacle: speed, revs, fuel, temperature, gear. The dials are drawn at rest (no live values); the warning symbols light up (8.1) |
| `Int_Infotainment` | blank blue | 11 in screen, 3 mm bezel, home screen graphic, volume knob and five keys below it |
| `Int_Steering` | ring and three rods | Flat-bottomed rim, 34 mm thick with thumb rests and stitching, three shaped spokes, switch pads, padded hub with the badge. **`Int_SteeringWheel` keeps its pivot and properties** |
| `Int_Stalks` | new | Indicator and wiper stalks, start button. The indicator stalk moves (8.2) |
| `Int_Console` | box and stick | Gaiter and shaped lever with a 5-speed pattern, handbrake surround, two cup holders, phone tray with USB, armrest with lid |
| `Int_ClimatePanel` | new | Three knurled knobs with displays, a row of switches |
| `Int_FrontSeats` | planks | See 7.2 |
| `Int_RearSeat` | planks | 60:40 split, three headrests, ISOFIX tags, fold-down straps |
| `Int_SeatBelts` | new | Five belts, buckles, pillar anchors |
| `Panel_Door…_Card` (four) | new, **children of each door** so they open and explode with it | Padded top, fabric insert, armrest with window switches, pull, release handle, speaker grille, bottle pocket |
| `Int_Carpet` | new | Moulded floor, tunnel sides, footrest, four mats, sill scuff plates |
| `Int_Headliner` | new | Lining, front and rear lamps (they work, 8.1), sun visors, grab handles |
| `Int_PillarTrim` | new | A, B and C pillar covers, with airbag tags |
| `Int_RearMirror` | new | Frameless mirror on its stem, camera housing behind it |
| `Int_BootTrim` | new | Floor board over the spare wheel well, side linings, parcel shelf, lamp |

### 7.2 Seats

The largest things in the cabin, so they get the most care. Build each from cushions made with `blob`-like rounded shapes, not boxes:

- Cushion and backrest each have a centre panel (fabric) between two bolsters (leatherette), with 4 mm seams sunk 3 mm between them.
- Centre panels have five cross channels, 6 mm deep. Bolsters rise 45 mm on the backrest, 30 mm on the cushion.
- Accent stitching along the bolster seams: a raised dashed line on desktop, part of the texture on phones.
- Backrest raked 22°, shoulders narrower than the hips. Headrest a rounded pad on two posts with collars.
- Plastic side shield with a recline lever and height handle, visible rails, a map pocket at the back.
- Keep today's outline: x ±0.22 about each centre, top of the headrest no higher than z 1.25.

### 7.3 Colour

Dark charcoal below, mid grey seat centres, light grey headliner and pillars, with `Accent` in four places only: vent rings, dash strip, seat stitching, wheel stitching.
The light upper half matters: an all-black cabin is a hole behind the glass.

## 8. Working lights

Added at the user's request on 2026-12-19: brake, reversing, daytime and indicator lamps, headlamps and the rest must **work**, not just glow. Today every
lamp has a fixed faint glow that never changes, and nothing in the app switches one.

They work in three places: the home view (lamps as on a parked car with its lights on), a new **Lights view** beside Drive, Brake and the others (8.6), and the test drive (8.7).

### 8.1 What each lamp does

A *circuit* is a group of lamps that always light together. Each is one material in `build.py`, and that name is how the code finds its lamps.

| Circuit (material) | Lamps | Lit when | Colour |
|---|---|---|---|
| `LitBladeL`, `LitBladeR` | Daytime blades in the light band (5.2) | Engine running: full. Side lights or headlamps on: dimmed to 15%. **While that side indicates: amber**, then white again half a second after the last flash | White, amber |
| `LitTurnL`, `LitTurnR` | Rear indicators, mirror strips (the small lamps on today's front wings go) | Indicator or hazards | Amber |
| `LitDipped` | Outer lens of each headlamp | Switch on dipped, or Auto at night. Needs the key on | White |
| `LitMain` | Inner lens of each headlamp | Main beam with dipped on, or while the flash key is held | White |
| `LitTail` | L-shaped light guides, lamp bar | Side lights, dipped or main | Red, about a fifth of the brake lamps. **Too faint as built: raise it (user, 2026-12-22)** |
| `LitBrake` | Both brake chambers and the high brake light in the spoiler | Brake pedal past 2%, **key on or off**. Not the handbrake. **With the tail lamps on, the two brake chambers also glow partly (about 30%) as tail lamps, then go to full when braking; the high brake light stays dark until braking (user, 2026-12-22)** | Red |
| `LitReverse` | Both reversing chambers | Gear R with the key on | White |
| `LitFog` | One rear fog lamp, right side of the bumper | Its switch, with dipped on | Red |
| `LitPlate` | Two number plate lamps | With `LitTail` | Warm white |
| `LitCabin` | Roof lamps, boot lamp | Switch in the Lights view; on for 5 s after the engine stops | Warm white |
| `Telltale…` (phase 9: one material per symbol, `TelltaleTurnL`, `TurnR`, `Dipped`, `Main`, `Fog`, `Handbrake`; planned as one `LitTelltale`) | Symbols in the instrument screen | As their circuits: green arrows, green dipped, blue main, amber fog, red handbrake (handbrake on, key on) | Set per symbol; the test drive's copy of the car leaves them dark, as no camera outside can read them |

Rules:

- **Key on** means the engine is `cranking` or `running` (`drivetrain.ts` has no separate ignition position). While cranking the daytime blades are out and the headlamps
  drop to 60%, as a real battery sags. Side lights, brake lamps and hazards work with the key off.
- **Indicators** flash 90 times a minute, half on and half off, always starting lit. They cancel themselves once the steering wheel has turned more than 90° that way and
  come back to within 20° of straight. Hazards override them and flash both sides in step.
- **Headlamp switch:** Auto, Off, Side, Dipped. Auto is the default: daytime blades by day, dipped at night.
- **Emergency stop signal:** braking harder than 6 m/s² from above 50 km/h makes the brake lamps flash 4 times a second. Once stopped, the hazards come on until the car moves off.
- The flash clock runs on simulated time, so pause freezes it, slow motion slows it and a replay shows it right.

The flash rate, the blades going amber and the stop signal follow common European practice from general knowledge. Check them against UN Regulation 48 before `data.json` states them as fact.

### 8.2 Building the lamps

Phases 3 and 5 build the lamps, so this shapes them from the start.

- **One chamber per circuit,** each behind the clear or red lens with a black wall between neighbours, so light does not seem to leak. The lamp positions are in 5.2 and 5.5.
- **Something to light up:** inside each chamber a pattern of small faces (12 segments in the blade, a 3 × 5 grid for brake, a row of 6 for the indicator). A flat glowing face looks like a sticker.
- **Good when off.** Unlit chambers are chrome and pale plastic. Amber and white ones look the same until they light. Only the red lens has colour.
- **Glow in the model:** the blades and tail guides have some, so the home view looks alive. Every other circuit has none; the code adds it.
- Keep the node names `Headlights`, `Tail_Lights`, `Headlight_L/R`, `TailLight_L/R`. Mirror strips and the high brake light stay in their own panels.
- `Int_Stalks`: the indicator stalk is a child with a pivot and moves 6° up or down; a hazard button on the centre panel sinks 2 mm.

### 8.3 The logic

New file `src/sim/lights.ts`, plain code with no 3D, tested under node like the rest. It takes the switches and what it *reads* from the simulation's frame (brake pedal, gear, engine
state, steering wheel angle, speed, time) and returns a brightness from 0 to 1 for each circuit, plus the colour of each blade. **It never writes to the simulation**, so handling cannot change.

- `testDriveStore.ts` gets the switches and their actions. Lights default to Auto on opening.
- `replay.ts` gets one more number per sample: a bit for each circuit that is on, taken from the earlier sample as the gear is.

### 8.4 Drawing the light

1. **Lamp faces.** A `LampPoser` in `src/scene/pose/lamps.ts` sets each circuit's glow every frame and puts it back when the view closes. The explorer gives every mesh its own copy of its material,
   so collect them by name, as `BrakePoser` does with the discs.
2. **The test drive's copy of the car** must follow them. Pass the lamps in `glowing` with the circuit's name as the value: materials with the same group and name share **one** slot.
   *Built in phase 1:* `glowing` is a map from material to group (the brakes use it: front, rear, ABS), and the palette is a 128 × 3 data texture read in the vertex shader with `texelFetch`, sent to the
   graphics card only when a number in it changes. That freed 192 uniforms on phones.
3. **Glare.** A soft bright sprite on each lit lamp, facing the camera, fading as the lamp turns away and hidden behind walls like anything else. All lamps in one draw call. By day it is small;
   at night it is most of what makes a lamp look lit. There is no bloom pass, and phones should not get one. None in the drawing style.
4. **Beam on the road.** One `SpotLight` at the nose, 0.62 m up, pointing forwards, with a picture of the beam as its `map` (512 × 256, drawn by a script). Two pictures: dipped, with a flat cut-off 1% below level (so it
   reaches about 60 m) rising to the left, for driving on the left as a right-hand-drive car does; main, a round centre reaching 150 m. No shadows.
   - **Make it with the island and leave it there at zero brightness.** Adding a light or hiding one later makes three.js rebuild every shader, which freezes the picture for a moment.
   - The ground shader uses about 8 of the 16 textures a phone guarantees, so one more fits. Check every island material is lit by it: land, grass, trees, pictures of far trees, sights.
   - Brake and reversing light on the road behind: a second spot, Full only, and only if the frame time allows.

   *Built in phase 7* (`src/scene/headlampBeam.ts`): one spot, as above, but with **both beams in one picture** (dipped in red, main in green, 512 × 512, covering the whole cone as phase 6 found it must). The light's colour
   says how bright each is, so changing beam changes two numbers and no texture. three.js's own spot loop is replaced by `beamLight()`, which does nothing at all while the lamps are dark. The rear light was left out.

**By day the beam is nearly invisible, and that is right:** a real dipped beam puts well under a hundredth of the sun's light on the road 10 m ahead. So by day the lamps read by their bright
faces and glare, with only a faint pool in deep shade. To *see by* them the island needs a night (8.5).

### 8.5 Night on the island

The sun cannot move: the island's shadows and much of its light are baked for one sun position. So use film's old trick, **day for night**: keep the sun where it is and call it the moon.

- Drop the renderer's exposure (`toneMappingExposure` in `World.tsx`) from 1 to about 0.06, and make the sun and sky lights cooler. Sky, fog, sea, far trees and baked shadows all darken together, with no shader changed.
- Multiply lamp faces and glare by 1 ÷ exposure, so they look as bright as by day. The beam gets its own two strengths. Starting points to tune by eye: beam about 25 by day and 5,000 at night (three's candela, decay 2);
  faces, before that multiplying, 8 for white and 3 for coloured. Too much glow washes red and amber out to white.
- A **Day / Night** switch in the test drive, fading over 1.5 s, remembered. Day stays the default. Auto turns the headlamps on.
- A few lit things would help (windows in the town, a lamp in the yard). Offer them afterwards; they are the world's, not the car's.

*Built in phase 7* (`src/scene/worldNight.ts`), after a trial on screenshots. It looks like moonlight, with two changes from the above. Exposure alone gave a dim day, not a night: the colours have to lose strength and turn blue
as they get dark, as they do to the eye, so the tone curve does that wherever the exposure is below 1. And the sky needed darkening of its own, with stars. The sun and sky lights are untouched. The numbers: exposure 0.1 (0.4 for the
system cameras, which look inside the car), beam 25 candela by day and 110,000 by night, glare 1.7 times as large.

Written before it was tried. Likely trouble: a daytime sky with white clouds may need darkening of its own, and the sun's highlight on the sea must pass for a moon's. If it cannot be made to
look good, leave night out and keep the Lights view as the place where beams are seen. `World.tsx` is task 7's file: merge first, and tell that session through the tracker.

### 8.6 The Lights view

A ninth working view, built like the Wipers view: `src/sim/lightStore.ts`, `lightView.ts`, `src/scene/LightRig.tsx`, `src/ui/LightControls.tsx`, `LightReadouts.tsx`, registered in `views.ts`.

- **The place:** a dark garage (the view's own `World`, loaded only when opened) with a plain wall 10 m ahead carrying height marks, as used to set headlamps. The dipped beam's cut-off and its kick to the left show on
  the wall, and main beam fills in above it. One real spot per headlamp here, so covering one shows what the other does. A day / night switch dims the garage.
- **Controls:** the headlamp switch, main, flash, indicator stalk, hazards, fog, cabin lamp, a brake pedal, a reverse button and the key.
- **Looks:** all, front, rear, dashboard.
- **Panel:** a wiring diagram, battery → fuse → switch or relay → lamps, with the live path lit, the current in amps, and one sentence on why the lamp is on ("Reversing lamps: the gearbox is in R and the key is on").
- **Faults, if time allows:** pull a fuse and its lamps go out; fail one indicator lamp and that side flashes twice as fast, which is how a driver finds out.
- The car has no wiring loom, so the diagram stays in the panel. A modelled loom is a separate task.

### 8.7 Controls in the test drive

Free keys today, and all can be changed in the Keys drawer:

| Action | Key | Controller |
|---|---|---|
| Headlamp switch: Auto, Off, Side, Dipped | `H` | |
| Main beam | `F` | |
| Flash, while held | `G` | |
| Indicate left, right | `,` and `.` | Left stick press, right stick press |
| Hazards | `K` | D-pad right |
| Rear fog, day / night | Settings only | |

On touch: one Lights button in the top row opening a small panel, and two indicator arrows beside the speed. Both layouts show green arrows and headlamp symbols beside the speed while lit. Brake, reversing and
daytime lamps need no control: they follow the pedals, the lever and the engine.

**Sound:** the relay's tick and tock, two short clicks of filtered noise in `carSound.ts`, heard in the bonnet camera and faintly from close by. Nothing else.

### 8.8 Proof

`tests/lights.test.ts`, at least: brake lamps with the key off; handbrake lights no outside lamp; reversing lamps only in R with the key on; blades full, dimmed, and amber on one side only; hazards beat an indicator; 90 flashes
a minute at any frame rate and in slow motion; self-cancel both ways; main needs dipped, flash does not; the stop signal at 60 km/h and not at 40; a replay shows what was recorded; **the same scripted drive with lights on and off ends
in exactly the same place**. Also: `model.glb` has lamps for every circuit, and none shares a material with something that should not light.

`data.json`: new descriptions for headlamps and tail lamps (the front fog lamps go), fuses for side lights, indicators, brake and reversing lamps, and fog, all `illustrative`. "Eight working views" becomes nine in both
READMEs and `index.ts`.

## 9. Drawing it: what the app must learn

1. **The test drive draws a copy of the car that ignores clear coat and textures.** `carProxy.ts` keeps position, normal and a colour number per vertex. Without a
   change the new paint would look right in the explorer and flat on the island.
   - *Clear coat, built in phase 1:* a `MeshPhysicalMaterial` with the coat's strength in the palette. No extra draw. The Light level keeps the standard material with smoother paint.
   - *Textures:* leave them out of the copy. From the chase camera the fabric is under a pixel. Number plates, badges and tyre lettering are therefore **real geometry**, not texture.
2. **Hide what trim covers.** With carpets, door cards and headliner in place, `Body_Underbody`, `Body_Sills` and `Body_Sides` no longer show from outside. Add them to the
   `ENCLOSED` list in `testDriveCameras.ts` after a pixel comparison, as the engine was. That pays for most of the new detail.
3. **Shadows:** add the door cards to `ENCLOSED_SHADOWS` in `TestDriveRig.tsx`.
4. **Thinning on phones** merges points within 8 mm. Gaps of 4 mm and the grille mesh can tear. Look at the Light level after every phase; give the copy a simple
   stand-in for the grille if needed.
5. **Repainting** in `ModelView.tsx` copies colour, metalness and roughness. With clear coat it must copy that too, or the structure keeps the wrong finish. *Done in phase 1.*
6. **Compression:** Draco keeps 10 bits of normal. Wide, curved, glossy panels may show bands in their reflections. If so, raise `NORMAL` to 12 in `scripts/compress-model.mjs`.
   Also check that textures and the clear coat survive it.

### Budgets

| | Before | Limit |
|---|---|---|
| Triangles in the model | 602,000 | 850,000 |
| of which the interior, door cards included | 8,300 | 130,000 |
| of which panels, glass, lamps and mirrors, without the bonnet | 97,000 | 210,000 |
| of which four wheels with front brakes and steering pivots | 108,000 | 150,000 |
| Triangles the chase camera draws of the car, shadow included | 452,000 | 492,000 |
| The same from the orbit camera | 684,000 | 724,000 |
| Draw calls for the car, test drive | 6 chase, 9 orbit | 7 and 10 (the lamps' glare is the extra one) |
| Headlamp beam on the island, phone level | none | 0.5 ms a frame; drop the beam's picture, then the beam, if over |
| Meshes in the model (explorer draw calls) | 582 | 680 |
| `model.glb` | 2.2 MB | 3.2 MB |
| Car textures, desktop / phones | none | 1.5 MB / 0.5 MB |

The chase limit is tight on purpose: the island's heaviest view was at 2.44 M triangles of an allowed 2.5 M (1.94 M in the six views measured here). So is the phone download: 17.2 MB of an allowed 18 MB
when last written down (world phase 1; measure again), so the car has about 0.8 MB to grow there. Sharing the wheel meshes (5.4) wins some back. If it does not fit, load the interior's textures
only when the cabin is opened.

## 10. The work

Each phase ends with section 11's checks, new pictures in `docs/car-revamp/after-p<N>/`, and a tick in section 13.

**Phase 0: set up.** Worktree, branch, baseline test run. Measure the car's triangles and calls in the chase camera. Collect 10 to 15 reference photographs of
small crossovers *to look at* (outside the repo) and correct section 2 where they disagree.

**Phase 1: light, paint and the cheap faults.** No new shapes.
1. The colour palette as a texture (8.4, point 2). Studio environment (6.1). Paint with clear coat, in the explorer and the test drive (6.2, 9.1). Glass, rubber and `Underseal` (6.3).
2. Centre seams gone (5.1.1). Headlamp flicker gone (problem 4).
3. `srgb()` helper, UVs in the geometry helpers, shared wheel meshes.

*Done when:* the same car in the same pose looks clearly better, and the roof, nose and glass have no line down the middle.

**Phase 2: the shape.** Section 3's tables, sculpt layer, curved nose and tail, turned-in panel edges, bonnet camera. Old lamps and grilles may sit on it roughly.

*Done when:* in plain grey, with no trim, the side view reads as a small crossover, zebra lines run clean, and all tests pass.

**Phase 3: the face.** Section 5.2, badge and number plate. Headlamps and blades built as circuits (8.2).

**Phase 4: sides and wheels.** Sections 5.3 and 5.4. Check the tyre at full bump and full lock in the steering and suspension views.

**Phase 5: rear, roof and underside.** Sections 5.5 and 5.6. Tail lamps built as circuits (8.2).

*After phase 5 the exterior is finished and could go live without the interior.*

**Phase 6: working lights.** The logic and its tests (8.3, 8.8), lamp faces and glare (8.4, points 1 to 3), controls, sound and replay in the test drive (8.7), the Lights view (8.6).

*Done when:* driving round the yard by day, every lamp in 8.1 outside the cabin does what its row says, in every camera and in a replay, and the Lights view explains why.

**Phase 7: beams and night.** The beam on the road (8.4, point 4), then night (8.5). One screenshot of the exposure trick first; if it looks wrong, say so and stop at the beam.

*Done when:* at night you can drive the forest trail by dipped beam, tell dipped from main at a glance, and see the brake lamps from 200 m, within the phone's frame time.

**Phase 8: a finished cabin.** Carpet, door cards, headliner, pillars, boot trim, dashboard shape. No bare metal left. Then 9.2 and 9.3.

**Phase 9: the things you touch.** Seats, steering wheel, console, climate panel, stalks, screens, belts, mirror. Connect
the parts of section 8 that live inside: the moving stalk, hazard button, warning symbols and roof lamps.

**Phase 10: textures, picker, proof.** Section 6.4's textures, the paint picker, phone level, budgets. Then the words: "hatchback" becomes "compact crossover" in `data.json`, `index.ts`,
`package.json`, both READMEs and `apps/explorer/index.html`; overall sizes and wheel specs in `data.json`; new preview renders; a new `og-image.jpg`.

**Rear lamps by night (user, 2026-12-22), first thing in phase 8.** The tail lamps read too faint with dipped on. Raise `LitTail`, and make the two brake chambers
glow partly (about 30%) whenever the tail lamps are on, going to full on the brake; the high brake light stays dark until braking (8.1). Brake must still be told from tail
at a glance, by day and from 200 m at night, in every camera and in a replay. Update the logic's tests and the Lights view's wiring diagram. Small, so it goes before the cabin.

**Added by the user on 2026-12-22, all three wanted:**

- **Driver's-seat camera** in the test drive, after phase 9 (put it at the end of phase 9, or first in phase 10): a camera at the driver's eyes, right-hand seat, with the
  new cabin drawn with its textures while driving. Watch the phone frame time; the bonnet camera is already the slowest (phase 7 notes).
- **Red light on the road behind** (8.4, left out in phase 7): a faint red pool behind the car from tail and brake lamps, stronger on braking. Do it with the rear lamp change in phase 8.
- **Lit windows in the town and a lamp in the yard** for the night. That is the world's work (task 7): note it in the tracker for that session; anything glowing multiplies by `dusk.lamps`.

## 11. Checks

After every build, from the repository root:

```
blender --background --factory-startup --python-exit-code 1 --python models/vehicles/aster-a1/blender/build.py -- --render
npm run compress-model -- models/vehicles/aster-a1/model.glb
blender -b --factory-startup -P models/vehicles/aster-a1/docs/car-revamp/look.py -- models/vehicles/aster-a1/model.glb models/vehicles/aster-a1/docs/car-revamp/after-p<N>
npm test
npm run typecheck
npm run build
```

The wipers through their sweep and the tyres at every corner of steering and travel, from the app's own steering, suspension and wiper
code (since 12b; exits 1 if anything that shows is touched, and lists what touches out of sight):

```
node --experimental-strip-types models/vehicles/aster-a1/docs/car-revamp/poses.ts models/vehicles/aster-a1/model.glb > poses.json
blender -b --factory-startup -P models/vehicles/aster-a1/docs/car-revamp/clearance.py -- models/vehicles/aster-a1/model.glb poses.json
```

Pictures of the app itself, always from the same places, with what the car costs to draw (`stats.json`). It needs the dev server in another terminal; run it again with `--phone` for the Light level:

```
npx vite --config apps/explorer/vite.config.ts --port 5197 --strictPort
node models/vehicles/aster-a1/docs/car-revamp/capture.mjs models/vehicles/aster-a1/docs/car-revamp/after-p<N>/app
```

Compare with [before/app/](car-revamp/before/app/).

Then, in the browser (full size, desktop and phone emulation):

- [ ] Home view, all six paints, black roof on and off. Drawing style still clean.
- [ ] Explode the whole car, then the interior and the engine bay. No part left behind, none without a name.
- [ ] Body structure opened on its own: steel grades in their colours. Closed: no gloss paint underneath.
- [ ] All eight of the older working views: the system is as easy to see as before.
- [ ] From phase 6: every row of 8.1, in the Lights view, in the test drive (chase, orbit, trackside, a system camera, the corner window) and in a replay. Left and right are not swapped.
- [ ] From phase 6: unlit lamps look like lamps, red stays red and amber stays amber when lit, and no glare shows through the body.
- [ ] From phase 7: switching headlamps or night never freezes the picture, nor does opening any camera for the first time. Day looks exactly as before.
- [ ] Wipers through a full sweep: blades on the glass, not in it, not over the bonnet's edge. `clearance.py` measures it; then watch the Wipers view on HI.
- [ ] Steering at full lock, suspension at full bump: no tyre through cladding or liner. `clearance.py` measures 25 poses a corner.
- [ ] Test drive, every camera: same car as the explorer, no flicker, no holes. Read draws and triangles from Settings, Show performance.
- [ ] Orbit close round the car: nothing floats, no gap shows daylight, no two surfaces fight.
- [ ] Beside `before/`: write down what still looks wrong. A phase is not done because the numbers pass.

## 12. Risks

| Risk | What to do |
|---|---|
| Two sessions in one folder | Own worktree. Shared files are `carProxy.ts`, `testDriveCameras.ts`, `TestDriveRig.tsx`, `World.tsx`, `worldSky.ts` (the world sessions had uncommitted changes in these last two on 2026-12-19) and `packages/core`: merge `main` in before each phase |
| A new surface cuts into a mechanical part | Extend the build with the clearance check from the trial: every engine bay point against the bonnet's inner face, printed and failed under 15 mm |
| The car becomes a Trax copy | Section 2's rule. Own badge, grille pattern, wheels and lamp shapes |
| Detail makes the lesson harder to see | Trim is always separate parts that can be hidden or made see-through. The working views already leave it out |
| `build.py` is 4,348 lines and grows | Put the new work in modules beside it (`body.py`, `cabin.py`, `materials.py`), as `aster-lumen` does. Don't reorganise the engine code |
| The headlamp beam slows every surface on phones | Measured limit in section 9; fall back to lamp faces and glare only |
| Night clashes with task 7's world | Exposure and light colours only, no baked file touched. Its sun stays fixed, as `WORLD_REVAMP.md` assumes. Merge before starting |
| Lights creep into the physics | They only read the frame; a test drives the same route with and without them (8.8) |
| Clear coat is too slow on phones | Standard material on Light (9.1) |
| The session limit runs out half way | Finish and tick one phase before starting the next. Sections 10 and 13 are the hand-over |

If something has to go, cut from the bottom: paint flake, black roof option, roof rails, seat-back pockets, the Lights view's faults, the rear light on the road, phase 10's picker. Do not cut phase 1, phase 2 or the door cards.

## 13. Progress

| Phase | Status | Triangles, size | Notes |
|---|---|---|---|
| Plan and proportion trial | **done 2026-12-19** | 602,000, 2.2 MB (today's car) | Section 3. Trial not in the repo, only its numbers and pictures. Working lights added to the plan the same day (section 8) |
| 0 Set up | **done 2026-12-19** | 602,000, 2.2 MB; chase 451,723 in 6 calls, orbit 683,749 in 9 | Worktree `mod 2/OpenTeardown-car` from `origin/main`. 213 tests passed before any change. Eight photographs looked at (fewer than planned, enough to confirm section 2) |
| 1 Light and paint | **done 2026-12-19** | 604,700, 2.0 MB; chase 456,436 in 6 calls, orbit 688,462 in 9; 16.7 ms a frame as before | 215 tests pass (2 new), types and build clean. Same 363 node names, parents and positions as before. Pictures in [after-p1/](car-revamp/after-p1/). Notes below |
| 2 Shape | **done 2026-12-20** | 603,800, 2.1 MB; chase 445,010 in 6 calls, orbit 677,036 in 9; 16.7 ms a frame as before | 215 tests pass, types and build clean. Same 363 node names; only the wiper parts moved, with the glass. Pictures in [after-p2/](car-revamp/after-p2/), plain grey in `clay/`, stripes in `zebra/`. Notes below |
| 3 Face | **done 2026-12-20** | 607,900, 2.1 MB; chase 449,332 in 6 calls, orbit 681,358 in 9; 16.7 ms a frame as before | 215 tests pass, types and build clean. Same 363 node names, none moved. Pictures in [after-p3/](car-revamp/after-p3/). Notes below |
| 4 Sides and wheels | **done 2026-12-20** | 626,800, 2.1 MB; chase 472,972 in 6 calls, orbit 704,998 in 9; 16.7 ms a frame as before | 217 tests pass, types and build clean. Same 363 node names, none moved. Tyres checked at full lock and full bump by the build. Pictures in [after-p4/](car-revamp/after-p4/). Notes below |
| 5 Rear, roof, underside | **done 2026-12-20** | 600,200, 2.1 MB; chase 448,112 in 6 calls, orbit 680,138 in 9; 16.7 ms a frame as before | 217 tests pass, types and build clean. Same 363 node names, none moved. Pictures in [after-p5/](car-revamp/after-p5/). Notes below |
| 6 Working lights | **done 2026-12-20** | Model unchanged (600,200, 2.1 MB); chase 448,112 in 6 calls, orbit 680,138 in 9, and 1 call more for the glare when lamps are lit; 16.7 ms a frame as before | 238 tests pass (21 new), types and build clean. Pictures in [after-p6/](car-revamp/after-p6/), the lamps themselves in `lights/`. Notes below |
| 7 Beams and night | **done 2026-12-20, committed db46ada, PR #18 merged** | Model unchanged (600,200, 2.1 MB); same calls and triangles as phase 6; 16.7 ms a frame as before | 243 tests pass (5 new), types and build clean. Pictures in [after-p7/](car-revamp/after-p7/) (`night-*` by night). Notes below |
| 8 Rear lamps, red on the road, cabin shell | **done 2026-12-22, committed e9fc4a2, PR #22 open** | 634,800, 2.3 MB; chase 482,116 in 6 calls, orbit 714,142 in 9; explorer 683 calls (was 650), 660 meshes of 680; 16.7 ms a frame as before | 287 tests pass, types and build clean. Same 363 node names, 9 new. The build checks the cabin from four seats (0.17 to 0.33% painted metal, slivers at joins). 9.3 done, 9.2 not (notes). Pictures in [after-p8/](car-revamp/after-p8/), the cabin in `inside/`. Branch `feature/car-revamp-cabin` from `main` (c1fa9ab). Notes below |
| 9 Cabin detail, driver's-seat camera | **done 2026-12-23, committed b7bffd6, PR #24 open** | 647,900, 2.3 MB; chase 486,624 in 6 calls, orbit 718,650 in 9; explorer 709 calls (was 683), **686 meshes of 680 (provisional, notes)**; interior 55,000 of 130,000; 16.7 ms a frame as before | 301 tests pass (14 new), types and build clean. Same node names, 6 new. The cabin check passes from four seats (0.33 to 0.53%). Driver's-seat camera in the test drive, as fast as the bonnet camera on phones. Pictures in [after-p9/](car-revamp/after-p9/), the cabin in `inside/`, the Lights view's Dashboard look in `app/dash-*`, the driver's seat in `app/night-driver` and `night-day-driver`. Branch `feature/car-revamp-touch` from `main` (7a48aa3). Notes below |
| 10 Textures, picker, proof | **done 2026-12-23, committed 3dfde8a, PR #25 open** | 647,900, 2.5 MB, textures 440 KB (120 KB on phones); chase 486,626 in 6 calls, orbit 718,652 in 9; explorer 703 calls, **680 meshes of 680**; 16.7 ms a frame as before | 304 tests pass (3 new), types and build clean. Same node names. Phone emulation: chase 16.7 to 17.3 ms a frame (phase 8: 17 to 19), driver's seat 24.6 and bonnet 27.5 in the same run. Pictures in [after-p10/](car-revamp/after-p10/), the cabin in `inside/`. Branch `feature/car-revamp-finish` from `feature/car-revamp-touch` (PR #24). Notes below |
| 10b Fixes after phase 10 (user, 2026-12-23): instruments, looking round, nothing inside | **done 2026-12-23, committed 3dfde8a with phase 10, PR #25 open** | 647,100, 2.5 MB; meshes 680 of 680 (none added); driver's seat 149 calls | 309 tests pass (5 new), types and build clean. Phone emulation: chase 16.7, forest 17.0, driver's seat 25.9 ms a frame. Pictures in [after-fixes/](car-revamp/after-fixes/). Same branch as phase 10. Notes below |
| 11 A smooth, realistic interior (user, 2026-12-23: "the seats and all interior looks like shapes being put together using tape"; and the infotainment) | **done 2026-12-23, committed 7c33ac9, PR #26 open** | 687,100, 2.6 MB; interior 82,400 plus door cards 13,400 (95,900 of 130,000); chase 491,614 in 6 calls, orbit 723,640 in 9 (both just inside: notes); 653 primitives as before; driver's seat 149 calls | 312 tests pass (3 new), types and build clean. Phone emulation, old and new model back to back: chase 17.4 to 18.4 ms against 16.6 to 17.9, driver's seat 29.7 to 30.0 against 28.2 to 32.5 (the machine was slower all day than at phase 10). Same node names, no new ones. Pictures in [after-p11/](car-revamp/after-p11/), the cabin in `inside/`, the app in `app/`. Branch `feature/car-revamp-interior` from `feature/car-revamp-finish` (PR #25). Notes below |
| 12 Revamp complete | **done 2026-12-23, PR #26** | Model unchanged (687,100, 2.6 MB; the rebuild with `--render` compressed to the same file) | New previews of the car (`blender/previews/car*.png`; the system previews left as they were, their renders differed only by noise) and a new `og-image.jpg` with the sewn seats, made as the root README says: the exploded preview at 0.768 over the old picture's text. The pack README describes the new cabin. Section 11's checklist was gone through with pictures phase by phase. *Corrected in 12b:* the wipers and the tyres at full lock and bump had not been checked by hand, and both had faults; and the rod under the wheel was the brake pedal's bare arm, with no clutch or accelerator beside it, and the floor buried its pad |
| 12b The two things left (user, 2026-12-23: "solve the two things i lookeI into problem": the rod under the wheel, and section 11's wiper and tyre checks done for real) | **done 2026-12-23, committed f087d67, PR #31 open** | 689,400, 2.6 MB; chase 491,686 in 6 calls, orbit 723,848 in 9; explorer 703 calls, 653 primitives (both as before); driver's seat 149 calls | 313 tests pass (1 new), types and build clean. Three new node names (`Panel_Windscreen_Cowl`, `Wiper_BladeL`, `Wiper_BladeR`), none gone or renamed; hard points unchanged. `clearance.py`: all clear. Pictures in [after-p12/](car-revamp/after-p12/), the footwell in `inside/`, the app in `app/` (`mode-wipers-sweeping` with the wipers on LO). Branch `feature/car-revamp-footwell-wipers` from phase 11's (PR #26, merged), `main` merged in (325 tests pass). Notes below |

**Phase 1, what to know for the next phases**

- Gone: the crease in the roof, nose, windscreen and tailgate; the headlamp patches; gloss blue underneath; brown seats. The cabin can be seen through the glass.
- `sample()` in `build.py` makes a section arrive level at the centre line, and `across()` builds a panel in one piece from side to side. Use both for the new surfaces.
- `make(..., shared=…)` and `place()` let parts share one mesh. The four wheels share tyre, rim, bolts and hub.
- `unwrap()` gives texture coordinates, in metres, to meshes whose material was made with `textured=True`. None is yet, so the file carries none.
- Checked in the browser: home, exploded, drawing style, seven working views, parts picked and hovered, body structure alone, seven of the test drive's cameras, corner window, X-ray, and the phone
  level. No errors on the page. The Aster Lumen was tried in the same studio and looks right.
- Not checked: a real phone (only Chrome pretending to be one, where frame times on a busy computer jumped between 21 and 46 ms and say little).
- Still wrong beside `before/`, for later phases: the flat nose with its stuck-on grilles and plate, grey trim and lamp housings (3); open arches and toy wheels (4); the brown silencer below the bumper
  and flat tail lamps (5); bare blue metal inside the cabin (8). The headlamp housings look emptier now that the patches are gone.

**Phase 2, what to know for the next phases**

- The skin is now mathematics in `blender/surface.py`: tables, rounded and bowed ends, sculpting, the nose and tail faces, the cabin. `build.py` lays panels on it. To change the shape, change the
  numbers there; panels, lamps, structure and wipers follow. Section 3's tables were the starting point, then adjusted by eye: higher nose, straighter roof line, steeper rear window, 12 mm narrower sides to leave room for cladding.
- Positions along the body are *stations* `p`: plain y, except over the rounded nose and tail.
- `face(bm, end, z0, z1, x0, x1)` builds a piece of the nose (0) or tail (1) between two heights and widths; None means its edge. Leave a region out and there is a real opening: use it for phase 3's grille. `face_patch` lays
  something on it. `skin` (sides), `deck` (bonnet and tail top) and `across` (roof, glass) do the rest.
- `edges="uUvV"` turns a panel's edges in, as at a shut line. Edges not named butt against the next piece without a trace, because panels carry the surface's exact normals (`surface_normals`).
- The backs of panels have few points. That pays for phase 2's detail: the car costs less to draw than after phase 1.
- The build fails if anything comes within 15 mm of the bonnet (nearest now: the bulkhead, 75 mm) or the skin leaves the outline in section 4. The tail is at 2.028, the number plate at the limit of -2.060.
- `look.py` has `--clay` and `--zebra`.
- The shut lines changed: the rear door runs round the wheel arch, the tailgate is only the middle of the tail, and the bumper meets it at z 0.62.
- Taken early from phase 4, as the side view needed it: the gloss black panel between the side glass and the rear window. From phase 5: a simple spoiler.
- The bonnet camera went up by 0.14 m, not 0.07. That also ends the old fault where a strip of engine showed at the bottom of the picture.
- Lamps, grille, plate and fog lamps are simple stand-ins on the new surface. Phases 3 and 5 replace them.
- Still wrong: drawing style shows two lines down each front corner where the bumper's pieces join (3); open arches, small-looking wheels, mirrors on sticks (4); the brown silencer (5). The stripes are a little
  ragged at the arches' edges, which the cladding covers (4).
- Not checked: a real phone.

**Phase 3, what to know for the next phases**

- The whole front is real openings now, not patches. `panel(..., keep=…)` builds a skin with holes in it and turns their edges in; `well()` lines a hole, `slat()` makes a bar across one, `lettering()` raised letters, `badge()` the
  star. Reuse them for the tail (5) and the wheel caps (4).
- `nose_point(q, z)` runs round the front at one height, from the middle to the wing. `bumper_point(a, r)` is the bumper's own grid, which its openings follow: to move a lamp or an inlet, change `LAMP_A`, `LAMP_Z`, `INLET_A`, `INLET_Z`.
- The bonnet and each wing are one sheet, down to the light band. That ended the false lines in drawing style at the front corners.
- Circuits in the model: `LitBladeL`, `LitBladeR` (a little glow), `LitDipped` (outer lens), `LitMain` (inner lens), each in its own housing. `DaytimeLight` is gone. `Lamp`, `Amber`, `TailLamp` and `TailLED` remain in the tail and mirrors
  until phases 4 and 5. The fog lamps and the small lamps on the front wings are gone.
- Differs from 5.2, on purpose: the band sits lower (z 0.75 to 0.82) and the lamps at 0.56 to 0.66, because phase 2's nose is lower than the trial's. The star has slim rays, as a plain outline looked like two crossed triangles, and is
  64 mm across to fit the band. `SatinSilver` is half metal: bare metal went black in the dark studio. The corner inlets are 64 mm wide, not 160.
- `ClearLens` is now almost black at 10% cover. A pale one veils the lamp behind it.
- The undertray rises at the front to meet the skid plate. Before, it showed from the front as a loose plate.
- Still wrong: the strut top shows through the open arch, mirrors on sticks, small-looking wheels (4); brown silencer, blank rear plate and flat tail lamps (5). In drawing style the grille goes dark at a distance, as its bars are fine.
- Not checked: a real phone, steering at full lock and suspension at full bump (nothing near the wheels changed).

**Phase 4, what to know for the next phases**

- `main` was merged in first (the rocky roads); one conflict, in `World.tsx`, where the car's own sky had to stay.
- The cladding is one sheet round each arch with its feet (`arch_cladding`), in line with the sill's and the bumpers'. Its outer edge is a circle with squared shoulders (`CLAD_RADIUS`, `CLAD_POWER`), and the rear door's
  shut line and the painted edge behind it follow the same curve through `arch_z`.
- `skin(..., hole=(p0, p1, z0, z1))` leaves an opening in a side panel. The finger pockets and the fuel flap use it.
- The build now also fails if a tyre touches its arch at full lock, pushed up 60 mm or hanging 75 mm (`check_tyres`). It found an old fault: the front tyre went up to 26 mm into the liner and the steel behind it. The front
  wheelhouses now bulge where the tyre's shoulders swing. If the steering's lock changes, change `LOCKS`.
- Wheels: 17 x 6.5J with five double spokes, 205/45 R17, still 0.310 m in radius and 0.195 m wide, so the physics is untouched. All four corners share each mesh.
- New circuits `LitTurnL` and `LitTurnR` in the mirrors, pale when off. New material `GlassPrivacy` on the rear doors and quarters; the tail glass follows in phase 5.
- **Triangles are getting tight:** the chase camera draws 472,972 of 492,000. Phases 5, 8 and 9 have 19,000 between them, shadow included, so they must save as they add. The engine (155,000) is the place to look: it is drawn
  with the bonnet shut.
- Phone emulation now shows 18 to 21 ms a frame. Phase 3's car on the same code shows the same, so it is not the car but the merged world or a busy computer. Look at it again on a quiet one.
- Differs from 5.3: the sill's cladding ends at z 0.351, to run level into the front bumper's corners, not 0.36.
- Still wrong: brown silencer, blank rear plate, flat tail lamps (5); a little of the blue spring shows over the front tyre from the side, as on a real car; the seats and bare metal inside (8, 9).
- Not checked: a real phone.

**Phase 5, what to know for the next phases**

- `main` was merged in first (the ruins), without conflicts.
- The tail is built like the nose: `tail_point(q, z)` runs round it at one height, `tail_corner(a, r)` is the corner's own grid with the lamp's opening, and `TAIL_LAMP_A`, `TAIL_LAMP_Z`, `REAR_LINE`, `REAR_SKID`, `PLATE_X`, `PLATE_Z`,
  `FOG_A`, `FOG_Z` place things on it. `facets()` makes the small blunt pyramids a lamp lights up; `ribbon()` a sheet one face thick (heater lines, heat shields).
- **Where each circuit is, for phase 6.** `LitTail`: the L-shaped guides in `TailLight_L/R` and the line across the tailgate. `LitBrake`: a 6 x 3 grid in each `TailLight` and the strip in the spoiler (tailgate). `LitTurnL/R`: six blocks round
  each corner, and the mirrors. `LitReverse`: two grids at the ends of the tailgate's band. `LitFog`: the right bumper lamp only; the left one is a reflector. `LitPlate`: two small lamps over the plate. Only `LitTail` glows in the model.
  `Lamp`, `Amber`, `TailLamp` and `TailLED` are gone.
- **Red turns orange when it is bright.** The app's tone mapping shifts it: `LitTail` at strength 1.5 looked orange, at 0.65 it is red. For the brake lamps use a pure red (no green) and check it in the app, not in Blender.
- The brake and tail lamps are behind `TailLens` (deep red, alpha 0.5), the indicators and reversing lamps behind `ClearLens`, as a red lens would turn them red.
- **Triangles: there is room again.** The wheelhouses and their liners had 36,000 more than their shape needs. The chase camera now draws 448,112 of 492,000, so phases 8 and 9 have about 44,000, shadow included. Phase 4's
  note was wrong about the engine: the chase and trackside cameras already leave it out (`INSIDE` in `testDriveCameras.ts`); only the orbit and system cameras draw it.
- Outside the plan: the spare wheel well is 65 mm shallower, to make room for the silencer above the bumper's lower edge, and the bumper's bottom is about 50 mm lower. The undertray's plate is 9 mm higher and its new ribs reach
  down to where it was, so the physics' ground clearance is the same.
- Differs from 5.5 and 5.6: the lamps are at z 0.812 to 0.900, under the shoulder crease; the spoiler is 165 mm deep, to carry the roof's line over the window; the reversing lamps are in the tailgate; the star sits in the light band,
  as in front; the plate carries `ASTER A1` too. With the roof rails the car is 1.571 m high.
- If the dev server shows an empty page with "Invalid hook call", its cache is stale after a merge: start it once with `--force`.
- Still wrong: grey seats and bare metal inside (8, 9). A little of the springs and dampers shows over the tyres from the side, as on a real car.
- Not checked: a real phone. Phone emulation shows 18 to 20 ms a frame, like phase 4's 18 to 21.

**Phase 6, what to know for the next phases**

- `src/sim/lights.ts` is the car's lamps and their rules, with no 3D in it. `Lights.update()` takes the pedal, gear, engine, steering wheel, speed and time and gives a brightness for each circuit. The test drive
  (`testDriveStore.ts`) and the Lights view (`lightStore.ts`) each have one. Nothing in the simulation reads it; a test drives the same route with the lamps on and off and ends in the same place to the last digit.
- `src/scene/pose/lamps.ts` sets the lamp faces, `src/scene/lampGlare.ts` the glare: one draw call on layer 4, which a camera sees only after `seeGlare(camera, true)`. X-ray and the drawing style leave it off.
- **For phase 7:** `lampOutput()` gives the lamps as driven, or as the replay showing recorded them. `src/sim/beams.ts` draws the beams' pictures (dipped, main, both added) for a `SpotLight.map`; the garage uses them as they are.
  A spot's `map` works with no shadow and no extra pass. The picture must cover the whole cone (square, same angle), or the light outside it is not shaped at all. `Lights` already takes `night`, so Auto needs only the
  switch. Faces and glare are tuned for an exposure of 1.
- Colours: the test drive and the garage share a tone curve (AgX) that washes strong red and amber to pink and cream. So the coloured lamps glow at 1.5 (tail 0.45), not the 3 in 8.5, with purer colours and a darker base while lit. Unlit
  lamps have dark faces, or a bright day makes them look switched on.
- The replay file grew by one number a step, the lamps as bits. The cabin lamp, telltales and stalk are not in it.
- Checked against UN Regulation 48 (06 series), as published in [Australian Design Rule 13/00](https://legislation.gov.au/F2017L01493/asmade/2017-11-17/text/original/word): 90 ± 30 flashes a minute; a failed indicator must show in
  the telltale; a daytime lamp shared with an indicator stays dark for the whole time it flashes, both halves; tail, side and plate lamps switch together, but a flash of main beam does not need them; the rear fog lamp goes off with the headlamps and
  stays off until asked for again; the emergency stop signal works above 50 km/h at 4 ± 1 Hz and ends when the hazards start. The deceleration that starts it (6 m/s²) and ends it (2.5) is from Regulation 13-H.
- **Decided without asking, easy to change:** main beam and the flash need the key on; side lamps stay on with the key off if their switch is on; switching the dipped beam off also clears the main and fog switches; with the key off the
  indicator stalk keeps its place but nothing flashes; new controller buttons are given to people with a saved layout only where the button is free. On phones up to 920 px wide the test drive's top row breaks into two.
- The Lights view has the looks All, Front, Rear and Beam on the wall. **"Dashboard" waits for phase 9**, as do the roof lamps and telltales: the model has no `LitCabin` or `LitTelltale` yet. The cabin lamp's switch already lights
  the cabin, and its faces will follow by name. The faults (pull a fuse, fail an indicator lamp) are in.
- The garage has no shadows, so light from the corner lamps passes through the car's body. It does not show in the pictures, but do not look for it to be right under the car.
- The toolbar now holds nine views: its buttons are a little smaller on windows under 1440 px, and it breaks into two rows rather than run over the side panel (`packages/core/src/styles.css`).
- Checked in the browser: every row of 8.1 except the telltales, in the Lights view (desktop, phone upright and sideways) and in the test drive by day from outside; a drive to 64 km/h and a full stop (brake lamps at 4 Hz, then the hazards by themselves);
  its replay from the chase, trackside, orbit, bonnet and brake cameras; the corner window; drawing style; the eight older views. Leaving the Lights view gives the home view back as it was.
- Not checked: the relay's sound by ear, a real phone, a real controller.

**Phase 7, what to know for the next phases**

- `src/scene/headlampBeam.ts` is the beam, `src/scene/worldNight.ts` the night (`NIGHT` holds every number to tune, `dusk` how dark it is now). `World.tsx` moves both on each frame; `TestDriveRig.tsx` passes `dusk.lamps` and
  `dusk.glare` to the lamps.
- The switch is `night` in `testDriveStore.ts` (kept in `localStorage`; `&night` or `&day` in the address sets it for that visit only). It is at the top of Settings, Lights, and of the Lights button's panel on touch. It has no key, as 8.7 planned.
- **Anything new in the test drive that glows** (telltales, roof lamps: phase 9) must multiply its glow by `dusk.lamps`, or it goes out at night. Anything unlit (`MeshBasicMaterial`) darkens with the exposure like the rest.
- **Anything new on the island** is lit by the beam by itself if its shader includes three's `lights_fragment_begin`. A shader that lights itself must add `beamLight()`.
- Checked that the beam lights, on both graphics levels: land, roads, kerbs, walls and house fronts, markings, boards, sea, grass, flowers, ferns, gorse, bushes, near and middle and far (picture) trees, trunks, stumps, rocks, stones
  and sights. Each was drawn alone with the beam on and off. The busiest shader uses 11 of the 16 textures.
- **Day is unchanged:** eight views on both levels, compared with `main` pixel by pixel with the clock stopped, differ no more than `main` does from itself (wind, birds and shadow steps). The home view is identical to phase 6.
- **No freeze:** headlamps, main, flash, fog, hazards, night and day: worst frame 22 to 24 ms on a desktop and up to 31 ms in phone emulation, and no new shader.
- **Mended on the way, in the warm-up in `World.tsx`.** Three cameras already stopped the picture the first time they opened, because their shaders were made only then, and the beam made those shaders longer. First system camera: 375 to
  640 ms, now about 50; corner window: 300 to 390, now about 45; bonnet: up to 170, now 30. The price is about a second more loading on a phone slowed four times, and nothing that could be measured on a desktop.
- **Cost.** Timed on an AMD chip built into the processor, Light level: 0.1 to 0.4 ms a frame with the lamps lit, within the 0.5 allowed. Phone emulation, five views taken in turn with `main`, three times each: 18.0 ms a frame on `main`, 18.6 by day, 18.8
  by night. The computer was busy then: the six views of `stats-phone.json` gave 16.7 ms before this work, 16.7 on one run after it and 17 to 21 on the last, so compare only runs taken in turn.
- The bonnet camera is the slowest on a phone, 20 to 22 ms in emulation on `main` too, as it draws the real car in 174 calls instead of the copy's 6. The beam is best seen from there, so it is worth a look in phase 10.
- Auto wants the engine running: stall at night and the headlamps go out, as phase 6's rules have it. Main beam is refused without dipped.
- Left out: red light on the road behind (8.4 says only if time allows). The town's windows and the yard have no lamps; that is the world's work, to be offered (8.5).
- Not checked: a real phone. How dark the night looks depends on the screen, so look at it on one; `NIGHT.exposure` is the number to change.
- **For the world session (task 7):** `World.tsx`, `worldIsland.ts`, `worldSky.ts`, `PictureInPicture.tsx`, `TestDriveRig.tsx` and `testDriveStore.ts` changed. Tried against `feature/world-revamp-physics` (pull request #17): all of it goes in by itself except
  the import lines at the top of `World.tsx`, where both sides' lines stay. Dust and spray (its phase 7) should take light from the beam, or they will look grey in it.

**Phase 8, what to know for the next phases**

- **Rear lamps (user, 2026-12-22).** A new circuit `LitBrakeHigh` is the spoiler's high brake light, so `LitBrake` is now the two chambers in `TailLight_L/R` only. With the tail lamps on, the chambers glow at
  `TAIL_GLOW` (0.3, `lights.ts`) and go to full on the pedal; the high brake light stays dark until braking. Each chamber is a lamp of two strengths: the glow is fed with the tail lamps (fuse F06), full light by the pedal
  (F08), so pulling either fuse takes away only its half. The emergency stop signal flashes the chambers between full and their glow. A replay needs no new bit: the chambers are full exactly when the high light is lit.
- Strengths now: `LitTail` 1 (was 0.45), its glare 0.1 m and 0.32; `LitBrake` and `LitBrakeHigh` 4 (was 3). Red still reads red, not orange. Pictures `night-tail`, `night-brake`, `-close`, `-far` and `night-day-brake` from `capture.mjs`.
- **Red light on the road behind:** a second spot at the tail in `headlampBeam.ts` (`HeadlampBeam.rear`), with no picture, so it takes no texture unit; three puts spots with a picture first, so it is `spotLights[1]` in the
  same patched light loop. Red from the tail (0.12), brake (1) and fog (0.7) lamps, white from the reversing lamps (1.2), times `dusk.rear` (`NIGHT.rear` 300, by night only: at day it is zero and costs one test).
- The Lights view's diagram: the side lamps' row includes the brake lamps' glow and says so; the brake row is "Brake lamps, high brake light", lit only on the pedal.
- **The cabin is in `blender/cabin.py`.** `build.py` imports it and calls `cabin.use(globals())` before building, which lends it every helper and makes its materials (`Carpet`, `CarpetMat`, `Headliner`,
  `SoftTouch`, `TrimCharcoal`, `SeatFabric`, `Accent`; `Leatherette` too, unused until the seats). New nodes: `Int_Carpet`, `Int_Headliner`, `Int_PillarTrim`, `Int_BootTrim` under `Interior_Assembly`,
  `Panel_Door{FL,FR,RL,RR}_Card` in each door's group and `Panel_Tailgate_Card` in the tailgate's, so they open and explode with them. `Int_Dashboard` is the new dashboard; `Int_Infotainment` is turned 8° with the stack.
  Every piece lies on the body's surfaces (`side_x`, `cabin_point`, `face_point`) a fixed distance in, so it follows the shape.
- **"No painted metal inside" is a check in the build** (`check_cabin`): 3,000 rays from each seat's eyes, a ray through glass counts as outside. It fails above 0.6% of a seat's view; today 0.17 to 0.33%, slivers at
  joins (A pillar foot, B pillar beside the cards, the tailgate's inner frame). `look.py --inside` renders nine views of the cabin with a lamp in it.
- **Outside the plan: the fuel filler pipe moved.** It ran forward through the rear door's space, where the door card now is. It now goes from the cap down behind the quarter, through the wheelhouse into the gap in front of
  the tyre, under the trailing arm's front pivot and into the tank's side. The cap and tank have not moved. `check_tyres` now also checks the right rear tyre against it at full bump and droop.
- **9.2 not done, on purpose (provisional).** Traced from 108 outside views through the glass, `Body_Sides` is 0.5 to 0.8% of the car's pixels from 5 m: it is the A pillars' outside surface, and shows in the
  shut lines and at the C pillar. `Body_Underbody` and `Body_Sills` show in a few pixels and are only 300 triangles together, so hiding them gains nothing. None of the new trim can be hidden either: all of it
  shows through the windows. The plan's "that pays for most of the new detail" was wrong.
- **9.3 done:** the five cards are in `ENCLOSED_SHADOWS`. The rest of the cabin already was (`Interior_Assembly`).
- **Room left for phase 9 is small.** Chase 482,116 of 492,000 (about 9,900), orbit 714,142 of 724,000, meshes 660 of 680 (20), interior 42,700 of 130,000 triangles. The trim cost 34,600 after thinning
  (flat panels 10 mm thick so `panel` thins their backs; small blobs at 12 segments). Phase 9 must replace the old seats, console and cluster within that, and give new parts existing materials.
- Differs from 7.1: no stitched edge on the dash (Accent is for four places only; a dark stitch is left for phase 9 with the seats' and wheel's), the patterned lower panel waits for phase 10's textures, the armrests
  are `SoftTouch` and the speakers and switch pods charcoal (fewer meshes), and the roof lamps' lenses are plain `Reservoir` until phase 9 lights them. The old seats, console and cluster still stand on the old
  floor, into the carpet, until phase 9 replaces them.
- Selecting a door in the explorer now opens it as an assembly, with its card as the one part inside. The Blender scene could not be reached this session, so no `Draft_Aster` was shown in `world.blend`.

**Phase 9, what to know for the next phases**

- **The things you touch are in `blender/cockpit.py`**, beside `cabin.py`; `build.py` calls `cockpit.use(globals())` after `cabin.use`. Its helpers: `pad` (a rounded cushion with optional stitching, taper and `cone`), `flat` (a raised
  outline: screen graphics, symbols), `frame_matrix` and `axes_matrix` (a frame from a point and two directions; z is x × y, so give x as the viewer's right). The old seats, wheel, console, cluster and
  screens are gone from `build.py`; `DRIVER_X`, `STEERING_CENTRE` and `COLUMN_AXIS` stay there.
- **Seats (7.2):** fabric centres in six slabs between stitched leatherette bolsters, raked backs, headrests on posts, side shields and rails; the rear bench is 60:40 with three headrests, ISOFIX tags and straps, and bolsters
  over the wheelhouses. Steering wheel: flat-bottomed, thumb rests, stitched, three spokes with switch pads, badge; same node, pivot and properties. Console: gaiter, lever with the 5-speed pattern, handbrake slot, cups,
  tray, armrest. Climate panel: three knurled knobs with displays and a switch row. Cluster: 8 in screen, two dials at rest, fuel and temperature bars, gear letter, the six warning symbols. Infotainment: 11 in with a home
  screen, five keys and a knob. Belts with buckles and reels, a frameless mirror on its stem.
- **New nodes:** `Int_Stalks` (wiper stalk, start button) with its child `Int_IndicatorStalk`, `Int_ClimatePanel` with its child `Int_HazardButton`, `Int_SeatBelts`, `Int_RearMirror`. All have `data.json` entries,
  `illustrative`; the old cluster, wheel, console and seat entries have new words and specs.
- **Lit inside (8.1, 8.2):** the stalk carries `cabinMotion: "indicator"` with its axis and 6°, the button `cabinMotion: "press"` with its axis and 2 mm. `src/scene/pose/cabin.ts` (`CabinPoser`) moves them and lights the
  telltales; `Lights.cabin()` in `lights.ts` gives what they show (`telltales()`: arrows as the indicators flash, dipped, main, fog, handbrake above 5% with the key on). The test drive, the Lights view and a replay
  use it; in a replay the stalk and button rest and the symbols follow the recorded lamps. The roof and boot lamps are `LitCabin` (the circuit was already there) and light with the cabin lamp switch.
- **Screens glow by night:** `CabinPoser` multiplies `Screen` and `ScreenInk` by `dusk.lamps` as the telltales are, so the cabin is dark but its screens are not.
- **The Lights view's Dashboard look** frames the cluster only, from the direction of the driver's eyes; framing the wheel too put the camera inside the headrest. Pictures `dash-idle`, `-left`, `-hazards`, `-main`.
- **The warning symbols sit below the middle of the screen,** with the gear letter above them: from the driver's eyes the rim covers the screen's top quarter, where they first were.
- **Driver's-seat camera** (section 10): `driver` in `DRIVING_CAMERAS`, "Driver's seat", between bonnet and orbit on `V`, at the eyes the cabin check uses (x −0.36, 1.16 m up, 0.38 m behind the axle line), 5° down,
  fixed to the body. It draws the real car, not the copy, so it hides what a driver cannot see: everything the outside cameras leave out under the bonnet, plus `UNSEEN` in `testDriveCameras.ts` (wheels, brakes,
  suspension, lower steering, fuel, exhaust, underside, the lamps and bumpers at both ends, the radiator and heater box). That took it from 348 draw calls to 159 and, in phone emulation, from 38 to 41 ms a frame to
  24 to 28, level with the bonnet camera's 25 to 27 in the same runs. The pedals, column and handbrake lever stay. Sound and the relay's tick are heard as in the bonnet camera. **Fixed, no looking round
  (provisional):** mouse or finger look could come in phase 10.
- **Budget, provisional: 686 meshes of 680.** The six telltales each need their own material to light separately; everything else was saved (seat steel, stalk silver, the cluster's housing and the console's plastic
  became shared materials). Phase 10 can win it back by giving the symbols one material and lighting them through the palette or a texture.
- **The test drive's copy thins the cabin at 5 mm** (`CABIN_GRID` in `carProxy.ts`, its own group in each piece), against 8 mm for the rest on phones and none for desktops. Without it the chase camera drew
  495,264 of 492,000. From outside, through the glass, the difference does not show.
- **The cabin check's eyes moved (provisional):** the front ones to y 0.38, where a driver's eyes are with these seats, and the rear ones to y 1.08. From 1.13, inside the new rear headrests, slivers of phase 8's
  tailgate frame reached 0.60%.
- **Decided without asking, easy to change:** headrest posts, stalks and the start button are black plastic, not silver (meshes); the hazard triangle is `TerminalRed`; the wheel is 370 mm; the indicator stalk is on the
  left of the column, as section 13 assumed.
- Still wrong: the steering column shaft and the brake pedal's arm show under the wheel from some angles (older parts, not changed here); the mirror looks large from `look.py`'s driver camera, but right from the
  driver's seat in the app. The seats' fabric and the dash's lower panel wait for phase 10's textures.
- Checked in the browser: home and its six places, exploded, drawing style, the nine working views (pictures), the Lights view's dashboard with the indicator, hazards, main, fog and cabin lamp; the test drive from
  chase, front, side, town, forest, straight, night and the driver's seat, desktop and phone emulation. In the test drive the stalk turns 6° on the indicator, the button sinks 2 mm on the hazards and each symbol lights
  (read from the scene). Not checked: all six paints and the black roof, the wipers' sweep and full lock by hand (nothing near them changed; the build checks the tyres), a replay from the driver's seat, a real phone.
- The Blender scene could not be reached this session (no MCP server running), so no `Draft_Aster` was shown in `world.blend`.

**Phase 10, what to know**

- **Paint picker** (6.2): six colours and a black roof from the toolbar's **Paint** button, remembered per model; works in every working view and follows into the test drive (its copy reads the materials).
  Packs without `paints` show no button (the Aster Lumen).
- **Textures** (6.4): see the note there. The explorer, the Lights view and the test drive's inside cameras (bonnet, driver's seat, systems) show them; the copy outside does not. Leatherette at 0.3 strength, as
  more sparkled on the wheel rim up close.
- **Meshes back to 680 of 680.** The instruments' ink and six warning symbols are one material, `Telltale` (the six `Telltale…` materials and the cluster's `ScreenInk` are gone from `Int_Cluster`): each face's texture coordinate
  says which it is, and `src/scene/telltaleShader.ts` (installed by the dress step) lights each with its own colour and keeps unlit ones dark. `CabinPoser` drives it. Without the app the symbols show as ink.
- **Words:** "compact crossover" in `data.json`, `index.ts`, `package.json`, both READMEs and `apps/explorer/index.html`; the body's sizes from the model (4,081 x 1,790 x 1,571 mm, height with the rails); the wheel specs were right
  since phase 4. The pack's README describes the new body, the paint and the cabin.
- **Previews and share picture:** `build.py -- --render` made new `blender/previews/`; `apps/explorer/public/og-image.jpg` is made from `car_exploded.png` as the root README says, with "Lights" and the night added to its list.
- **Budgets at the end** (section 9): model 647,900 of 850,000; interior 55,000 of 130,000; chase 486,626 of 492,000; orbit 718,652 of 724,000; draw calls 6 and 9 (7 and 10 with glare); meshes 680 of 680;
  `model.glb` 2.5 MB of 3.2; textures 440 KB of 1.5 MB, 120 KB of 0.5 MB on phones.
- Still wrong beside `before/`: the column shaft under the wheel from some angles; the black roof covers the roof panel only, not the spoiler; the textures are subtle from the home view's distance, as they should be,
  but show best in the driver's seat. The checklist in section 11 was gone through with pictures (`after-p10/app`), not every item by hand: paints were tried, the wipers' sweep and full lock not (unchanged).
- **Phone level:** the Light level's chase, front, side and night views look as on the desktop, with no tears from thinning; frame times in the table. The textures come in two sizes and are left out of the
  service worker's install list (`apps/explorer/pwa.ts`): each device caches the one it uses when it first loads it, so a phone downloads about 120 KB for them and the model grew by 0.15 MB.
- The Blender scene could not be reached (no MCP server running), so no `Draft_Aster` was shown in `world.blend`.

**Fixes after phase 10, what to know** (the user, 2026-12-23: "the instrument cluster ... looks cartoonish it needs to be realistic", "the drivers view cam when moved it goes back to orbit view ... I want to see the insides during move", "in that view the dust effects of car movement on mud is also going inside of vehicle")

- **Instruments drawn, not built.** The cluster's dials were raised shapes in the model (arcs, nine ticks, a thick needle, a big gear letter on flat blue). Now `Int_Cluster` is the glass (`ClusterFace`, dark as a
  screen switched off, coordinates 0 to 1 across it) and the six warning symbols (`Telltale`, unchanged scheme, no ink faces left); `src/scene/clusterFace.ts` draws the face on a canvas: speedometer 0 to 200 and rev counter
  0 to 7 with fine graduations, numerals and a red zone from 6,000 (the limiter is 6,380), thin lit needles on dark hubs, the gear in a frame and the speed in figures between them, fuel and coolant as segments along the
  dials' feet, outside temperature and time along the top (under the rim from the seat), the odometer along the bottom. The symbols' places are shared with `cockpit.py` (`TELLTALE_AT`, a test keeps them equal).
- **Live while driving:** needles follow the revs and the road speed, damped; fuel from what has been burnt (42 l tank, starting three quarters full, provisional); the odometer counts on from 12,486 km. Drawn again at
  most 20 times a second (12 on phones, at three quarters the size), only while the driver's seat can see it, in either window; key off dims it to an unlit screen. The explorer and the bench views show it at rest, key on.
- **Its glow comes from the drawing** (a shader patch): the material keeps its dark glow colour as built, since the explorer puts the colour back after every hover and the test drive's copy reads it; that colour only
  scales the drawing (the night's boost, at most 12 times).
- **Looking round from the driver's seat.** A drag (mouse or finger) or the pad's look stick turns the driver's head instead of switching to the orbit camera, and it stays turned while driving; a double tap or choosing
  the camera again looks ahead. The head turns on the neck (8 cm below and 10 cm behind the eyes), up to 2.4 rad either way (over the shoulder to the rear seats), 0.5 up and 0.75 down. The mouse turns the way it moves,
  a finger drags the view. The wheel and pinch do nothing there. The driver's seat's near plane is 0.12 m (the world's 0.3 cut the B pillar open with the head turned to the door).
- **Nothing from outside shows inside the cabin** (`src/scene/cabinCut.ts`): dust, spray, stones and clods (`worldEffects.ts`), and the plants and branches the car drives through (`worldScatter.ts`, the forest
  trail had ferns and fir branches across the rear seats), are cut away inside the cabin's shape measured from the model (carpet to headlining, inside the door glass, behind the dash and windscreen, ahead of the tailgate).
  Dust is cut for every camera; plants only while a camera inside the car draws (driver's seat, bonnet), since every plant paying for the test slowed a phone's chase camera from 16.6 to 24 to 29 ms.
- `docs/car-revamp/look-around.mjs` drives off on loose ground and photographs the driver's seat looking ahead, left, right, back and down.
- Still wrong, not asked for: the infotainment screen is still the old flat blue with white tiles; the explorer's day light makes the cabin's pale trim look washed out. The capture scripts leave their headless Chrome
  running after they exit (`docs/revamp/chrome.mjs` closes it with `Browser.close` and exits at once); stop them by hand between measurements.
- The Blender scene could not be reached, so no `Draft_Aster` was shown in `world.blend`.

**Phase 11, what to know** (the user, 2026-12-23: "revamp infotainment system, also the seats and all interior looks like shapes being put together using tape revampt the interior to more smooth realistic looking one")

- **Seats are sewn covers, not stacked pads.** `cockpit.cushion` lays a rounded box out as a cube's surface (lines straight across the top, a seam on a line) and shapes its top with a height function: bolsters
  rising out of the fabric centre, a sunk seam where they meet, soft channels across the fabric, a shallow dish (cushions) or a lumbar swell (backrests). Each cushion, backrest and headrest is one surface; fabric and
  leatherette are told apart by where a face lies. Twin rows of light grey topstitching beside the seams are flat slivers (two triangles each). The rear bench and both rear backs are made the same way, with the
  places sewn in. Cushions sitting on their frames have no underside.
- **Infotainment drawn, as the instruments are.** `Int_Infotainment` is a slim gloss black housing with rounded edges, a glass (`InfoFace`, coordinates 0 to 1 across it) and a knurled volume knob under it.
  `src/scene/infoFace.ts` draws an 11-inch page: a moving map with the route in blue, the next turn (every 900 m, alternately right and left, counting down) and the arrival; what is playing; the range from the fuel
  gauge (42 l at 6.1 l/100 km, provisional) and the outside air; a status line and seven soft keys. Live while the driver's seat can see it (10 times a second at most, 6 on phones, only when something changed), dark
  with the key off; the glow comes from the drawing through the same patch as the instruments (`glowFromDrawing` in `clusterFace.ts`).
- **Dashboard, doors, console:** the dash fascia swells softly, its steps are finer, the knee panel and glovebox face curve, the vents have rounded satin rims (`cabin.bezel`) instead of square rings. The door cards
  run a smooth curve through their rows instead of straight lines (they looked folded from board), with rounded switch pods. The console has a rounded shoulder, an armrest and lid built like the seats, and rounded
  rims round the cups (nearly round), the tray, the handbrake slot and the gaiter.
- **Colours (provisional):** the yellow accent is now a dark graphite satin (`Accent`, with the trim's grain), the stitching a light grey thread (`Stitching`, new, in place of `Accent` in the seats and wheel, so the
  primitives stay 653). A brighter satin read as a pale band in the app by day. The pale ledge under the dials by day is sunlight on the well's floor (the cabin receives no shadows), as at phase 10.
- **Budgets:** the chase and orbit cameras draw the cabin from the cheap copy, which now thins the cabin to 15 mm (was 5) and the seats to 25 mm: from 3 to 5 m outside, through glass, the channels and stitching
  are under a pixel. That brought the copy back to 491,614 of 492,000 (chase) and 723,640 of 724,000 (orbit): no room left, so the next addition must save as it adds. `thin` now keeps the normals for any grid
  but the shadow's (a 25 mm seat grid equal to the shadow's dropped them and broke the copy).
- The Blender scene could not be reached, so no `Draft_Aster` was shown in `world.blend`.

**12b, what to know** (the user, 2026-12-23: "solve the two things i lookeI into problem")

- **The footwell.** The floor had been 11 cm too high since phase 8: `floor_z` took the larger of the floor and the rear seat rail's height
  (`SEAT_PAN_Z` + rail) everywhere, so the carpet lay at 0.359 instead of 0.246, over the brake pad and the seat runners' feet. The rail
  is now a bump added on the floor, and the heel kick is back. The brake pedal is a pressed-steel arm (`hung_pedal`), straight from the
  pivot and bowed forward into the pad, with a silver face and dark steel strips. Beside it are a clutch, hung the same way from its own
  bracket, and an organ accelerator hinged on the toe pan. Hard points as in section 4: pivot and pad where they were.
- **The clutch and accelerator are in `Int_Carpet`'s mesh** (black plastic and satin silver, which it already had), and the brake arm is
  back to two materials. As parts of their own they cost 8 meshes in the explorer, against none to spare. The wiper blades are a single
  material each, matt black, and `Wiper_Worm`'s second, identical Steel is gone. They do nothing in the model, so nothing needs to move them.
- **Wipers.** Before: arms and blades went through the bonnet, the spindle caps showed through it, blade tips stood up to 38 mm off the
  glass and the passenger blade ran over the wing. Now:
  - The bonnet's back edge is 8 cm further forward (`BAY_REAR` -1.00, was -0.92).
  - A black cowl (`Panel_Windscreen_Cowl`) fills the gap from under that edge to the glass's foot, and the spindles stand up through it.
  - The passenger arm is shorter (0.45 m) and its spindle 1 cm further forward.
  - Each blade is a part of its own (`Wiper_Blade*`), on the arm's tip.
  - `wiper_lift` in the build works out, every 2.5 degrees of the sweep, how far each arm leans on its hinge and each blade rocks on
    its saddle to keep the rubber on the glass (up to 1.4 and 1.6 degrees). The app plays it back (`WiperRig`, `liftAt` in `sim/wipers.ts`).
  - The rubber is now 0.5 to 8.3 mm (driver's) and 0.8 to 10.2 mm (passenger's) off the glass across its 21 points. The largest gaps
    are at the ends of the blade at the top of the sweep, where the glass curves away from a straight blade.
- **Tyres.** Every tyre at 25 poses (travel -75 to +60 mm, the wheel from lock to lock), with the app's own steering and suspension
  code (`poses.ts`):
  - It found the rear tyres 46 mm into the rear seat's side bolsters. This was the case since phase 9; the bolsters now stop at the
    wheelhouse.
  - It found the front tyres grazing the toe pan carpet's outer corners at full lock and bump. These now come in to the wheelhouse line.
  - Least gaps now: front 3 and 4 mm (arch liner, wheelhouse), rear 24 mm (quarter skin) and 4 mm (filler neck, at full rebound).
- **Out of sight, left as found (provisional):**
  - At full lock and rebound the front tyres pass through `Body_FrontCrash`, `Body_Undertray`, `Brake_Lines`, `Eng_Mounts`,
    `Body_Bulkhead`, and at one pose each `Bay_Battery` and `Bay_FuseBox`.
  - The wiper motor, gearbox, crank, rod and frame reach into `Body_Bulkhead`.
  - All of this was so before the revamp, and fixing it moves hard points.
- **Budgets:** the cowl, the pedals and the real floor were paid for as follows:
  - the carpet's crossmember bumps take 5 rows each, not 7 (under the front seats);
  - the mats are 10 mm thick, their backs sunk in the carpet, so the backs need fewer rows;
  - the cowl has 10 steps across.
  The cowl keeps its middle row: without it the slope's quads twist, and their diagonals rise into the parked passenger blade (found
  by `clearance.py`). Orbit is 152 under its limit.
- Not redone: the car previews and `og-image.jpg`. The only outside change is the cowl and the bonnet's shorter back edge, and they
  hardly show from the previews' distance (provisional). Phone frame times were not measured: the car's draw calls and meshes are
  unchanged, and its triangles only 72 (chase) and 208 (orbit) more than at phase 11.
- The Blender scene could not be reached, so no `Draft_Aster` was shown in `world.blend`.

Open for the user (carry on with the recommendation meanwhile):

- The Aster becomes a "compact crossover" instead of a hatchback, at the same size. *Assumed yes.*
- Default paint. *Assumed Meridian Blue.*
- Cabin colours. *Assumed charcoal and grey; since phase 11 a graphite satin trim and light grey stitching instead of yellow.*
- A paint picker for visitors. *Assumed yes, in phase 10.*
- A night switch for the island, so the headlamps can be seen working. *Assumed yes, day stays the default.*
- A ninth working view for the lights. *Assumed yes.*
- Indicator stalk on the left of the wheel, beam set for driving on the left. *Assumed yes.*
- Still right-hand drive. *Assumed yes: the steering, pedals and wipers are built for it.*

## 14. Prompts, one per session

Open each session in the `openteardown` folder. If a session stops half way, paste the same prompt again and add "Continue from section 13."

### Session 1: phases 0 and 1

> Read TRACKER.md, then `mod 2/OpenTeardown/models/vehicles/aster-a1/docs/CAR_REVAMP.md` in full, and follow its "Must not change" and standing rules. Do phases 0 and 1:
> worktree and baseline, then the colour palette as a texture (8.4), the studio environment, clear coat paint in both the explorer and the test drive, glass, underseal, the centre seams and the headlamp flicker. Run
> section 11, look at the pictures beside `before/`, and update section 13 and the tracker. Don't commit until I say so.

### Session 2: phase 2, the shape

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 2: section 3's tables, the sculpt layer, the curved nose and tail, turned-in panel edges and the bonnet
> camera. Judge it in plain grey with zebra lines before adding anything. Run section 11, update section 13 and the tracker.

### Session 3: phase 3, the face

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 3: the light band, headlamps, grille with real depth, number plate, skid plate and the Aster badge
> (section 5.2, mind the bumper beam), with the lamps built as circuits (8.2). Run section 11, update section 13 and the tracker.

### Session 4: phase 4, sides and wheels

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 4: cladding, arch liners, side glass, handles, mirrors, wheels and tyres (sections 5.3 and 5.4). Check
> full bump and full lock. Run section 11, update section 13 and the tracker.

### Session 5: phase 5, rear, roof and underside

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 5 (sections 5.5 and 5.6), with the lamps built as circuits (8.2). The exterior should be finished after this, so compare every picture with
> `before/` and fix what still looks wrong. Run section 11, update section 13 and the tracker.

### Session 6: phase 6, working lights

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 6 (section 8): write `lights.ts` and its tests first, then the lamp faces, the glare, the test drive's controls, sound and
> replay, then the Lights view with its garage and wiring diagram. Nothing may change how the car drives. Check every row of 8.1 in the browser. Run section 11, update section 13 and the tracker.

### Session 7: phase 7, beams and night

> Read TRACKER.md, CAR_REVAMP.md in full and WORLD_REVAMP.md's "Must not change", and merge `main` first. Do phase 7: the headlamp beam on the road (8.4), then the day / night switch by exposure (8.5), trying it
> on one screenshot before building it. Measure the phone level before and after. Run section 11, update section 13 and the tracker.

### Session 8: phase 8, a finished cabin

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. First the rear lamps (section 10, "Rear lamps by night"): brighter tail lamps, brake chambers partly lit with the tail lamps,
> and the red light on the road behind; tests and Lights view updated. Then phase 8: carpet, door cards, headliner, pillar and boot trim and the new dashboard (section 7), with
> data.json entries for every new part, then 9.2 and 9.3. No painted metal may show inside. Run section 11, update section 13 and the tracker.

### Session 9: phase 9, the things you touch

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 9: seats first (7.2), then the steering wheel, console, climate panel, stalks, screens, belts and
> mirror, then connect the stalk, hazard button, warning symbols and roof lamps to the lights (section 8). Then the driver's-seat camera (section 10). Run section 11, update section 13 and the tracker.

### Session 10: phase 10, textures, picker and proof

> Read TRACKER.md and CAR_REVAMP.md in full and follow its rules. Do phase 10: textures, the paint picker, the phone level, the budgets in section 9, then the words, specs, previews
> and share picture. Finish with a full pass of section 11 and final before and after pictures.
