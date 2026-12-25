> The sights alone (task 10 phase 3): `world/collision_audit.py -- --only sights`. Every sight's picture is here by its name (grey drawn only, red felt only, green both). The other objects' rows are in `../audit.md` (phase 2; their collision has not changed). *animal*: its written cylinder kept, it walks off as a car comes; *moving*: a sight's moving part (sails, a lens, gulls, swans), no solid.

# Collision audit

Made by `world/collision_audit.py` on 2026-12-25 from `world/export` (objects.glb, sights_near.glb, scatter.glb) against the game's own solids (`docs/collision/solids.ts`, from `src/world/terrain.ts`). Headless; the open world.blend is not touched.

Band: 0.2 to 1.4 m above the felt ground (provisional), seen from above; grid 4 cm (coarser for objects over 100 m, given per row). Criteria (PERF_PHYSICS_REVAMP.md section 3): a solid passes with intersection over union ≥ 0.9 (counted with one cell's tolerance, "IoU ±1 cell": provisional, task 10 phase 2) and no felt edge more than 10 cm outside the drawn one. Distances are within about 8 % plus one cell.

**Written kinds:** solid (something is felt there), movable (a cone or prop knocked over), drive-through (drawn in the band, nothing felt), ground (nothing drawn in the band: flat things, kerbs, paint, low stones and logs, which the ground height carries).

## Summary

| | count |
|---|---|
| animal | 13 |
| drive-through | 5 |
| fails IoU | 1 |
| fails gap | 5 |
| ground | 7 |
| moving | 5 |
| passes | 65 |
| solids (all) | 49465 (36887 from the scatter, audited by kind) |
| solids with nothing drawn (under half covered) | 0 |
| drawn ground (WB_ground meshes) standing 0.2 m or more above the felt ground | 33 pieces, 115 m²; largest at [-193, 452], [-415, -191], [-281, 449], [-452, -25], [19, 450] |
| meshes with nothing in the band (ground), by material | WB_concrete 2, WB_ground 40, WB_ground_rough 13, WB_kerb_stone 1, WB_line_white 18, WB_mt_display_amber 2, WB_pavement 1, WB_plain 8, WB_stud 16, WB_susp_yellow 1, WB_town_lamp 1, WB_town_yellow 1, WB_yk_flood 1, WB_yk_lamp 1, WB_yk_paint_white_c 2, WB_yk_paint_yellow 2, WB_yk_slab 2 |

## The scatter, kind by kind (at scale 1; every placement is the same shape turned and scaled)

| kind | placements | written | IoU | IoU ±1 cell | worst gap | uncovered drawn | how deep | verdict |
|---|---|---|---|---|---|---|---|---|
| hedge | 617 | drive-through | 0.00 | 0.00 | 0.00 m | 100 % | > 2 m | drive-through |
| wall | 494 | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.04 m | passes |
| outcrop | 253 | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.04 m | passes |
| fir | 2570 | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | passes |
| fir_young | 1042 | solid | 0.25 | 1.00 | 0.04 m | 50 % | 0.04 m | passes |
| broadleaf | 1563 | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | passes |
| broadleaf_b | 802 | solid | 0.94 | 1.00 | 0.04 m | 1 % | 0.04 m | passes |
| rock_l | 124 | solid | 0.97 | 1.00 | 0.08 m | 0 % | 0.04 m | passes |
| beach_rock | 142 | solid | 0.97 | 1.00 | 0.08 m | 0 % | 0.04 m | passes |
| fallen_trunk | 108 | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.04 m | passes |
| rock_m | 1045 | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.00 m | passes |
| rock_s | 2406 | ground | 0.93 | 1.00 | 0.04 m | 4 % | 0.04 m | ground |
| driftwood | 165 | solid | 0.93 | 1.00 | 0.08 m | 1 % | 0.04 m | passes |
| stump | 246 | solid | 0.93 | 1.00 | 0.04 m | 0 % | 0.04 m | passes |
| gorse | 4272 | drive-through | 0.00 | 0.00 | 0.00 m | 100 % | > 2 m | drive-through |
| bush | 2299 | drive-through | 0.00 | 0.00 | 0.00 m | 100 % | > 2 m | drive-through |
| fern | 5451 | drive-through | 0.00 | 0.00 | 0.00 m | 100 % | > 2 m | drive-through |
| flowers | 286 | drive-through | 0.00 | 0.00 | 0.00 m | 100 % | > 2 m | drive-through |

## The ten worst

1. **sight sea_arch**  at [-627.3, -105.4]: IoU 0.80, worst gap 0.08 m, uncovered 20 %, felt from solid:sea_arch_20. ![](worst/01.png)
2. **sight lighthouse**  at [-441.3, 499.0]: IoU 0.82, worst gap 0.28 m, uncovered 2 %, felt from solid:lighthouse_9. ![](worst/02.png)
3. **sight old_boat**  at [155.0, -495.5]: IoU 0.85, worst gap 0.12 m, uncovered 2 %, felt from solid:old_boat_92. ![](worst/03.png)
4. **sight chapel**  at [379.6, 390.6]: IoU 0.95, worst gap 0.12 m, uncovered 0 %, felt from solid:chapel_39. ![](worst/04.png)
5. **sight windmill**  at [566.0, -489.0]: IoU 0.95, worst gap 0.12 m, uncovered 0 %, felt from solid:windmill_37. ![](worst/05.png)
6. **sight keep**  at [-282.2, 137.0]: IoU 0.96, worst gap 0.12 m, uncovered 0 %, felt from solid:keep_0. ![](worst/06.png)
7. **scatter wall**  at [0, 0]: IoU 0.96, worst gap 0.04 m, uncovered 0 %, felt from its kind. ![](worst/07.png)
8. **scatter outcrop**  at [0, 0]: IoU 0.98, worst gap 0.08 m, uncovered 0 %, felt from its kind. ![](worst/08.png)
9. **scatter fir**  at [0, 0]: IoU 0.89, worst gap 0.04 m, uncovered 0 %, felt from its kind. ![](worst/09.png)
10. **scatter fir_young**  at [0, 0]: IoU 0.25, worst gap 0.04 m, uncovered 50 %, felt from its kind. ![](worst/10.png)

Pictures: north up, grey drawn only (the car goes into it), red felt only (an invisible wall), green both.

## Every drawn object

| object | near | at | written | IoU | IoU ±1 cell | worst gap | uncovered drawn | how deep | solids | verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| sight sea_arch |  | [-627.3, -105.4] | solid | 0.80 | 0.89 | 0.08 m | 20 % | > 2 m | 161 | fails IoU |
| sight lighthouse |  | [-441.3, 499.0] | solid | 0.82 | 0.99 | 0.28 m | 2 % | 0.08 m | 131 | fails gap |
| sight old_boat |  | [155.0, -495.5] | solid | 0.85 | 1.00 | 0.12 m | 2 % | 0.08 m | 180 | fails gap |
| sight chapel |  | [379.6, 390.6] | solid | 0.95 | 1.00 | 0.12 m | 0 % | 0.04 m | 66 | fails gap |
| sight windmill |  | [566.0, -489.0] | solid | 0.95 | 1.00 | 0.12 m | 0 % | 0.04 m | 41 | fails gap |
| sight keep |  | [-282.2, 137.0] | solid | 0.96 | 1.00 | 0.12 m | 0 % | 0.04 m | 194 | fails gap |
| sight lighthouse |  | [-457.3, 485.8] | drive-through | | | | 100 % | | 0 | moving |
| sight ship_bow |  | [-521.2, -512.2] | drive-through | | | | 100 % | | 0 | moving |
| sight swan_pond |  | [-118.0, -445.0] | drive-through | | | | 100 % | | 0 | moving |
| sight ship_stern |  | [268.3, -540.3] | drive-through | | | | 100 % | | 0 | moving |
| sight windmill |  | [565.9, -488.8] | drive-through | | | | 100 % | | 0 | moving |
| sight sheepfold | solid:sight_sheepfold | [-192.2, 453.6] | solid | 0.94 | 1.00 | 0.08 m | 1 % | 0.28 m | 35 | animal |
| sight sheepfold | solid:sight_sheepfold | [-193.1, 453.9] | solid | 0.62 | 0.83 | 0.16 m | 29 % | 0.56 m | 1 | animal |
| sight sheepfold | solid:sight_sheepfold | [-193.2, 452.1] | solid | 0.62 | 0.84 | 0.16 m | 28 % | 0.44 m | 1 | animal |
| sight sheepfold | solid:sight_sheepfold | [-191.7, 458.7] | solid | 0.63 | 0.85 | 0.16 m | 27 % | 0.48 m | 1 | animal |
| sight deer | solid:sight_deer | [326.8, 81.4] | solid | 0.37 | 0.59 | 0.68 m | 5 % | 0.20 m | 1 | animal |
| sight deer | solid:sight_deer | [328.5, 79.0] | solid | 0.37 | 0.59 | 0.64 m | 18 % | 0.56 m | 1 | animal |
| sight deer | solid:sight_deer | [329.8, 82.9] | solid | 0.38 | 0.60 | 0.64 m | 5 % | 0.20 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-123.9, -59.8] | solid | 0.63 | 0.85 | 0.16 m | 28 % | 0.44 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-126.4, -59.1] | solid | 0.63 | 0.84 | 0.16 m | 28 % | 0.44 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-120.6, -60.3] | solid | 0.63 | 0.84 | 0.16 m | 28 % | 0.44 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-126.3, -53.7] | solid | 0.61 | 0.83 | 0.16 m | 29 % | 0.60 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-120.0, -65.9] | solid | 0.62 | 0.84 | 0.16 m | 28 % | 0.48 m | 1 | animal |
| sight west_flock | solid:sight_west_flock | [-133.0, -57.9] | solid | 0.61 | 0.83 | 0.16 m | 30 % | 0.60 m | 1 | animal |
| sight standing_stones |  | [-106.2, 291.9] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight standing_stones |  | [-99.4, 298.2] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight standing_stones |  | [-90.3, 300.6] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.04 m | 1 | passes |
| sight standing_stones |  | [-83.2, 306.8] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight standing_stones |  | [-73.4, 311.0] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight standing_stones |  | [-63.5, 314.6] | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.04 m | 1 | passes |
| sight standing_stones |  | [-54.5, 320.6] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.04 m | 1 | passes |
| sight standing_stones |  | [-38.7, 325.0] | solid | 0.96 | 1.00 | 0.08 m | 0 % | 0.04 m | 1 | passes |
| sight lighthouse |  | [-466.2, 485.7] | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.08 m | 70 | passes |
| sight ship_bow |  | [-517.1, -502.4] | solid | 0.94 | 1.00 | 0.08 m | 0 % | 0.08 m | 217 | passes |
| sight sea_arch |  | [-675.3, -101.5] | solid | 0.61 | 1.00 | 0.08 m | 1 % | 0.04 m | 36 | passes |
| sight ship_stern |  | [261.0, -539.2] | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.08 m | 267 | passes |
| sight croft |  | [-386.3, -130.6] | solid | 0.94 | 1.00 | 0.08 m | 0 % | 0.08 m | 76 | passes |
| sight arches |  | [152.4, -210.5] | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.24 m | 98 | passes |
| sight whale |  | [44.1, -522.0] | solid | 0.91 | 1.00 | 0.08 m | 4 % | 0.24 m | 452 | passes |
| sight gateway |  | [14.0, 20.1] | solid | 0.95 | 1.00 | 0.08 m | 0 % | 0.04 m | 34 | passes |
| sight well |  | [45.3, 99.3] | solid | 0.98 | 1.00 | 0.04 m | 1 % | 0.04 m | 1 | passes |
| sight dolmen |  | [109.7, 182.9] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.04 m | 4 | passes |
| sight carved_stones |  | [99.7, 300.5] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight carved_stones |  | [102.8, 301.7] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight carved_stones |  | [96.6, 301.5] | solid | 0.93 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight wind_thorn |  | [-135.2, 234.3] | solid | 0.91 | 1.00 | 0.08 m | 1 % | 0.04 m | 1 | passes |
| sight rocking_stone |  | [-308.8, 263.2] | solid | 0.91 | 1.00 | 0.08 m | 2 % | 0.20 m | 57 | passes |
| sight beacon |  | [-372.4, 430.0] | solid | 0.93 | 1.00 | 0.08 m | 1 % | 0.04 m | 290 | passes |
| sight leaning_stone |  | [-224.0, 406.8] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.04 m | 1 | passes |
| sight cairn |  | [-242.3, 493.3] | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.08 m | 33 | passes |
| sight watch_corner |  | [-158.7, 407.9] | solid | 0.92 | 1.00 | 0.08 m | 0 % | 0.04 m | 32 | passes |
| sight high_cross |  | [-35.6, 432.7] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| sight stair |  | [61.8, 460.6] | solid | 0.96 | 1.00 | 0.08 m | 0 % | 0.04 m | 32 | passes |
| sight headstones |  | [268.2, 418.6] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.04 m | 32 | passes |
| sight hollow_trunk |  | [191.4, 484.5] | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.04 m | 46 | passes |
| sight lime_kiln |  | [449.3, 266.3] | solid | 0.97 | 1.00 | 0.08 m | 0 % | 0.00 m | 32 | passes |
| sight window_wall |  | [387.5, 168.4] | solid | 0.94 | 1.00 | 0.08 m | 0 % | 0.00 m | 10 | passes |
| sight hives |  | [162.9, -3.1] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.04 m | 35 | passes |
| sight keepers_door |  | [-521.3, 442.9] | solid | 0.96 | 1.00 | 0.08 m | 0 % | 0.04 m | 11 | passes |
| sight bellcote |  | [-471.5, 249.4] | solid | 0.96 | 1.00 | 0.08 m | 0 % | 0.04 m | 32 | passes |
| sight seven_crosses |  | [-425.8, 153.9] | solid | 0.74 | 0.97 | 0.04 m | 13 % | 0.12 m | 11 | passes |
| sight seven_crosses |  | [-430.9, 153.9] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| sight seven_crosses |  | [-437.4, 151.7] | solid | 0.70 | 1.00 | 0.04 m | 8 % | 0.04 m | 7 | passes |
| sight seven_crosses |  | [-443.2, 151.9] | solid | 0.80 | 1.00 | 0.04 m | 7 % | 0.04 m | 10 | passes |
| sight seven_crosses |  | [-450.1, 152.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| sight seven_crosses |  | [-456.5, 150.6] | solid | 0.90 | 1.00 | 0.04 m | 2 % | 0.04 m | 6 | passes |
| sight seven_crosses |  | [-464.1, 150.4] | solid | 0.90 | 1.00 | 0.04 m | 2 % | 0.04 m | 9 | passes |
| sight ammonite |  | [-349.0, -14.4] | solid | 0.94 | 1.00 | 0.08 m | 1 % | 0.08 m | 26 | passes |
| sight hut |  | [-231.0, -3.5] | solid | 0.98 | 1.00 | 0.04 m | 0 % | 0.56 m | 4 | passes |
| sight millstones |  | [-434.1, -229.7] | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.04 m | 32 | passes |
| sight scarecrow |  | [-228.6, -250.5] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| sight boat_shed |  | [-98.1, -186.6] | solid | 0.98 | 1.00 | 0.08 m | 0 % | 0.04 m | 32 | passes |
| sight cargo |  | [-295.2, -494.7] | solid | 0.96 | 1.00 | 0.08 m | 0 % | 0.04 m | 37 | passes |
| sight anchor |  | [385.0, -466.9] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.04 m | 25 | passes |
| sight boats |  | [482.5, -357.1] | solid | 0.98 | 1.00 | 0.04 m | 0 % | 0.04 m | 1 | passes |
| sight tall_stone |  | [371.1, -352.7] | solid | 0.98 | 1.00 | 0.04 m | 0 % | 0.04 m | 1 | passes |
| sight field_wall |  | [49.0, -196.2] | solid | 0.94 | 1.00 | 0.08 m | 0 % | 0.08 m | 64 | passes |

## Solids with nothing drawn

| solid | from | at | share with something drawn within 10 cm | felt area |
|---|---|---|---|---|
