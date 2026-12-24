# Collision audit

Made by `world/collision_audit.py` on 2026-12-25 from `world/export` (objects.glb, sights_near.glb, scatter.glb) against the game's own solids (`docs/collision/solids.ts`, from `src/world/terrain.ts`). Headless; the open world.blend is not touched.

Band: 0.2 to 1.4 m above the felt ground (provisional), seen from above; grid 4 cm (coarser for objects over 100 m, given per row). Criteria (PERF_PHYSICS_REVAMP.md section 3): a solid passes with intersection over union ≥ 0.9 (counted with one cell's tolerance, "IoU ±1 cell": provisional, task 10 phase 2) and no felt edge more than 10 cm outside the drawn one. Distances are within about 8 % plus one cell.

**Written kinds:** solid (something is felt there), movable (a cone or prop knocked over), drive-through (drawn in the band, nothing felt), ground (nothing drawn in the band: flat things, kerbs, paint, low stones and logs, which the ground height carries).

## Summary

| | count |
|---|---|
| drive-through | 5 |
| fails IoU and gap | 44 |
| fails gap | 19 |
| ground | 7 |
| movable | 28 |
| nothing felt | 3 |
| passes | 337 |
| solids (all) | 44375 (36887 from the scatter, audited by kind) |
| solids with nothing drawn (under half covered) | 22 |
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

1. **sight whale** near solid:sight_whale at [44.7, -522.8]: IoU 0.15, worst gap > 2 m, uncovered 63 %, felt from solid:sight_whale@z0. ![](worst/01.png)
2. **sight keep** near solid:sight_keep at [-281.0, 137.0]: IoU 0.45, worst gap > 2 m, uncovered 9 %, felt from solid:sight_keep@z0. ![](worst/02.png)
3. **sight ship_bow** near solid:sight_ship_bow at [-515.7, -502.1]: IoU 0.09, worst gap > 2 m, uncovered 17 %, felt from solid:sight_ship_bow@z0. ![](worst/03.png)
4. **sight ship_stern**  at [258.7, -536.3]: IoU 0.13, worst gap > 2 m, uncovered 8 %, felt from solid:sight_ship_stern@z0. ![](worst/04.png)
5. **sight lighthouse** near solid:sight_lighthouse at [-441.2, 498.2]: IoU 0.15, worst gap > 2 m, uncovered 7 %, felt from solid:sight_lighthouse@z0. ![](worst/05.png)
6. **sight chapel** near solid:sight_chapel at [379.9, 391.0]: IoU 0.33, worst gap > 2 m, uncovered 3 %, felt from solid:sight_chapel@z0. ![](worst/06.png)
7. **sight rocking_stone** near solid:sight_rocking_stone at [-308.2, 263.2]: IoU 0.71, worst gap 1.96 m, uncovered 5 %, felt from solid:sight_rocking_stone@z0. ![](worst/07.png)
8. **sight windmill** near solid:sight_windmill at [566.0, -489.0]: IoU 0.32, worst gap 1.84 m, uncovered 18 %, felt from solid:sight_windmill@z0. ![](worst/08.png)
9. **sight lighthouse** near solid:sight_lighthouse at [-465.4, 485.8]: IoU 0.56, worst gap 1.92 m, uncovered 5 %, felt from solid:sight_lighthouse@z0. ![](worst/09.png)
10. **sight croft** near solid:sight_croft at [-386.3, -130.7]: IoU 0.41, worst gap 1.36 m, uncovered 1 %, felt from solid:sight_croft@z0. ![](worst/10.png)

Pictures: north up, grey drawn only (the car goes into it), red felt only (an invisible wall), green both.

## Every drawn object

| object | near | at | written | IoU | IoU ±1 cell | worst gap | uncovered drawn | how deep | solids | verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| sight whale | solid:sight_whale | [44.7, -522.8] | solid | 0.15 | 0.28 | > 2 m | 63 % | > 2 m | 2 | fails IoU and gap |
| sight keep | solid:sight_keep | [-281.0, 137.0] | solid | 0.45 | 0.64 | > 2 m | 9 % | > 2 m | 2 | fails IoU and gap |
| sight ship_bow | solid:sight_ship_bow | [-515.7, -502.1] | solid | 0.09 | 0.18 | > 2 m | 17 % | 1.40 m | 4 | fails IoU and gap |
| sight ship_stern |  | [258.7, -536.3] | solid | 0.13 | 0.25 | > 2 m | 8 % | 0.64 m | 2 | fails IoU and gap |
| sight lighthouse | solid:sight_lighthouse | [-441.2, 498.2] | solid | 0.15 | 0.28 | > 2 m | 7 % | 0.36 m | 1 | fails IoU and gap |
| sight chapel | solid:sight_chapel | [379.9, 391.0] | solid | 0.33 | 0.52 | > 2 m | 3 % | 0.32 m | 1 | fails IoU and gap |
| sight rocking_stone | solid:sight_rocking_stone | [-308.2, 263.2] | solid | 0.71 | 0.84 | 1.96 m | 5 % | 0.92 m | 1 | fails IoU and gap |
| sight windmill | solid:sight_windmill | [566.0, -489.0] | solid | 0.32 | 0.51 | 1.84 m | 18 % | 0.32 m | 1 | fails IoU and gap |
| sight lighthouse | solid:sight_lighthouse | [-465.4, 485.8] | solid | 0.56 | 0.74 | 1.92 m | 5 % | 0.88 m | 11 | fails IoU and gap |
| sight croft | solid:sight_croft | [-386.3, -130.7] | solid | 0.41 | 0.62 | 1.36 m | 1 % | 0.08 m | 1 | fails IoU and gap |
| sight old_boat | solid:sight_old_boat | [154.9, -495.6] | solid | 0.14 | 0.33 | 1.28 m | 3 % | 0.20 m | 1 | fails IoU and gap |
| sight hollow_trunk | solid:sight_hollow_trunk | [191.5, 484.5] | solid | 0.80 | 0.91 | 1.40 m | 2 % | 0.56 m | 1 | fails gap |
| sight dolmen | solid:sight_dolmen | [109.8, 183.0] | solid | 0.20 | 0.36 | 1.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| sight cargo | solid:sight_cargo | [-294.6, -494.9] | solid | 0.50 | 0.70 | 1.16 m | 3 % | 0.40 m | 1 | fails IoU and gap |
| sight beacon | solid:sight_beacon | [-372.4, 430.0] | solid | 0.33 | 0.59 | 1.08 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight watch_corner | solid:sight_watch_corner | [-159.0, 408.1] | solid | 0.86 | 0.97 | 0.20 m | 7 % | 1.84 m | 2 | fails gap |
| sight headstones | solid:sight_headstones | [268.2, 418.7] | solid | 0.16 | 0.32 | 0.96 m | 1 % | 0.08 m | 1 | fails IoU and gap |
| sight deer | solid:sight_deer | [328.5, 79.0] | solid | 0.37 | 0.59 | 0.64 m | 18 % | 0.56 m | 1 | fails IoU and gap |
| sight hives | solid:sight_hives | [162.9, -3.1] | solid | 0.36 | 0.58 | 0.72 m | 17 % | 0.24 m | 1 | fails IoU and gap |
| sight field_wall | solid:sight_field_wall | [48.9, -196.0] | solid | 0.71 | 0.91 | 0.56 m | 7 % | 0.64 m | 2 | fails gap |
| sight stair | solid:sight_stair | [62.2, 460.9] | solid | 0.57 | 0.77 | 0.84 m | 2 % | 0.20 m | 1 | fails IoU and gap |
| sight deer | solid:sight_deer | [326.8, 81.4] | solid | 0.37 | 0.59 | 0.68 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight boats | solid:sight_boats | [482.9, -356.9] | solid | 0.81 | 0.92 | 0.76 m | 5 % | 0.16 m | 1 | fails gap |
| sight keepers_door | solid:sight_keepers_door | [-521.3, 442.9] | solid | 0.64 | 0.82 | 0.16 m | 32 % | 1.12 m | 2 | fails IoU and gap |
| sight wind_thorn | solid:sight_wind_thorn | [-134.9, 234.6] | solid | 0.26 | 0.48 | 0.52 m | 20 % | 0.24 m | 1 | fails IoU and gap |
| sight deer | solid:sight_deer | [329.8, 82.9] | solid | 0.38 | 0.60 | 0.64 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight anchor | solid:sight_anchor | [385.0, -467.3] | solid | 0.41 | 0.66 | 0.64 m | 0 % | 0.00 m | 2 | fails IoU and gap |
| sight cairn | solid:sight_cairn | [-242.4, 493.3] | solid | 0.80 | 0.92 | 0.48 m | 6 % | 0.32 m | 1 | fails gap |
| sight lime_kiln | solid:sight_lime_kiln | [449.4, 266.3] | solid | 0.73 | 0.88 | 0.48 m | 8 % | 0.24 m | 1 | fails IoU and gap |
| sight ammonite | solid:sight_ammonite | [-349.1, -14.3] | solid | 0.71 | 0.88 | 0.36 m | 13 % | 0.32 m | 1 | fails IoU and gap |
| sight leaning_stone | solid:sight_leaning_stone | [-224.2, 406.7] | solid | 0.74 | 0.90 | 0.40 m | 8 % | 0.24 m | 1 | fails gap |
| sight west_flock | solid:sight_west_flock | [-126.3, -53.7] | solid | 0.61 | 0.83 | 0.16 m | 29 % | 0.60 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-133.0, -57.9] | solid | 0.61 | 0.83 | 0.16 m | 30 % | 0.60 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-425.8, 153.9] | solid | 0.15 | 0.41 | 0.16 m | 71 % | 0.40 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-443.2, 152.0] | solid | 0.17 | 0.45 | 0.16 m | 69 % | 0.40 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-464.1, 150.5] | solid | 0.18 | 0.46 | 0.16 m | 68 % | 0.40 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-90.2, 300.7] | solid | 0.70 | 0.88 | 0.40 m | 6 % | 0.12 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-437.3, 151.8] | solid | 0.16 | 0.45 | 0.20 m | 57 % | 0.28 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-120.0, -65.9] | solid | 0.62 | 0.84 | 0.16 m | 28 % | 0.48 m | 1 | fails IoU and gap |
| sight sheepfold | solid:sight_sheepfold | [-191.7, 458.7] | solid | 0.63 | 0.85 | 0.16 m | 27 % | 0.48 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-456.4, 150.6] | solid | 0.24 | 0.56 | 0.16 m | 52 % | 0.32 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-38.7, 325.1] | solid | 0.69 | 0.88 | 0.20 m | 16 % | 0.40 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-120.6, -60.3] | solid | 0.63 | 0.84 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-126.4, -59.1] | solid | 0.63 | 0.84 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-123.9, -59.8] | solid | 0.63 | 0.85 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| sight boat_shed | solid:sight_boat_shed | [-98.1, -186.6] | solid | 0.89 | 0.96 | 0.20 m | 8 % | 0.44 m | 1 | fails gap |
| sight standing_stones | solid:sight_standing_stones | [-73.4, 310.9] | solid | 0.67 | 0.86 | 0.36 m | 0 % | 0.04 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-54.5, 320.7] | solid | 0.71 | 0.89 | 0.32 m | 6 % | 0.08 m | 1 | fails IoU and gap |
| sight arches | solid:sight_arches | [152.5, -210.4] | solid | 0.87 | 0.97 | 0.28 m | 5 % | 0.16 m | 4 | fails gap |
| sight standing_stones | solid:sight_standing_stones | [-83.1, 306.9] | solid | 0.69 | 0.89 | 0.16 m | 16 % | 0.32 m | 1 | fails IoU and gap |
| sight millstones | solid:sight_millstones | [-433.7, -229.5] | solid | 0.88 | 0.97 | 0.24 m | 6 % | 0.12 m | 2 | fails gap |
| sight seven_crosses | solid:sight_seven_crosses | [-430.9, 153.8] | solid | 0.21 | 0.51 | 0.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-450.1, 152.4] | solid | 0.22 | 0.53 | 0.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| sight bellcote | solid:sight_bellcote | [-471.5, 249.4] | solid | 0.81 | 0.94 | 0.16 m | 18 % | 0.20 m | 1 | fails gap |
| sight standing_stones | solid:sight_standing_stones | [-106.2, 291.9] | solid | 0.79 | 0.95 | 0.24 m | 3 % | 0.12 m | 1 | fails gap |
| sight tall_stone | solid:sight_tall_stone | [371.1, -352.6] | solid | 0.84 | 0.96 | 0.24 m | 5 % | 0.08 m | 1 | fails gap |
| sight carved_stones | solid:sight_carved_stones | [99.7, 300.5] | solid | 0.75 | 0.93 | 0.16 m | 1 % | 0.04 m | 1 | fails gap |
| sight standing_stones | solid:sight_standing_stones | [-63.5, 314.6] | solid | 0.79 | 0.96 | 0.16 m | 4 % | 0.12 m | 1 | fails gap |
| sight standing_stones | solid:sight_standing_stones | [-99.4, 298.2] | solid | 0.89 | 0.99 | 0.16 m | 4 % | 0.08 m | 1 | fails gap |
| sight scarecrow | solid:sight_scarecrow | [-228.6, -250.5] | solid | 0.75 | 0.93 | 0.12 m | 1 % | 0.04 m | 1 | fails gap |
| sight carved_stones | solid:sight_carved_stones | [96.6, 301.5] | solid | 0.79 | 0.96 | 0.12 m | 1 % | 0.04 m | 1 | fails gap |
| sight carved_stones | solid:sight_carved_stones | [102.8, 301.7] | solid | 0.80 | 0.97 | 0.12 m | 4 % | 0.08 m | 1 | fails gap |
| sight well | solid:sight_well | [45.3, 99.3] | solid | 0.91 | 0.99 | 0.12 m | 0 % | 0.00 m | 1 | fails gap |
| sight sea_arch |  | [-627.3, -105.4] | drive-through | | | | 100 % | | 0 | nothing felt |
| sight sea_arch |  | [-675.4, -101.5] | drive-through | | | | 100 % | | 0 | nothing felt |
| sight swan_pond |  | [-118.0, -445.0] | drive-through | | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | prop:photocell_stand | [344.4, -285.0] | movable | | | | 100 % | | 0 | movable |
| WB_plain + WB_plain_metal | prop:photocell_stand | [335.6, -285.0] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [77.5, -201.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [93.7, -209.6] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [110.4, -216.4] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [127.3, -222.5] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [210.7, -255.9] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [226.0, -265.5] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [144.3, -228.4] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [161.4, -234.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [178.3, -240.4] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [194.8, -247.4] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [336.8, -292.3] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [331.2, -305.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [320.8, -316.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [307.3, -321.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [292.7, -321.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [279.2, -316.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [268.8, -305.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [263.2, -292.3] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [263.2, -277.7] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [268.8, -264.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [331.2, -264.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [336.8, -277.7] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [279.2, -253.8] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [292.7, -248.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [307.3, -248.2] | movable | | | | 100 % | | 0 | movable |
| WB_plain | cone | [320.8, -253.8] | movable | | | | 100 % | | 0 | movable |
| sight gateway | solid:sight_gateway | [14.0, 20.1] | solid | 0.78 | 0.92 | 0.08 m | 21 % | 0.56 m | 2 | passes |
| sight sheepfold | solid:sight_sheepfold | [-192.1, 453.6] | solid | 0.98 | 1.00 | 0.08 m | 1 % | 0.64 m | 3 | passes |
| sight high_cross | solid:sight_high_cross | [-35.7, 432.7] | solid | 0.94 | 1.00 | 0.00 m | 6 % | 0.08 m | 1 | passes |
| sight window_wall | solid:sight_window_wall | [387.5, 168.4] | solid | 0.85 | 0.97 | 0.08 m | 14 % | 0.32 m | 1 | passes |
| sight hut | solid:sight_hut | [-230.6, -3.6] | solid | 0.90 | 0.97 | 0.08 m | 9 % | 1.16 m | 1 | passes |
| WB_plain_metal |  | [-501.7, 67.6] | solid | 0.72 | 1.00 | 0.08 m | 28 % | 0.16 m | 599 | passes |
| WB_plain_metal |  | [-514.4, -3.4] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-499.3, 65.1] | solid | 0.69 | 1.00 | 0.08 m | 31 % | 0.16 m | 544 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-325.2, -384.8] | solid | 0.90 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-434.8, -384.8] | solid | 0.98 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-325.2, -275.2] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-434.8, -275.2] | solid | 0.98 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-316.2, -391.0] | solid | 0.88 | 1.00 | 0.00 m | 12 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-317.2, -392.8] | solid | 0.94 | 1.00 | 0.00 m | 6 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-319.0, -393.8] | solid | 0.84 | 1.00 | 0.04 m | 13 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-327.2, -386.0] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-326.1, -385.6] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-324.4, -383.9] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-324.0, -382.8] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-435.8, -394.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-444.0, -386.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-436.0, -382.8] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-435.6, -383.9] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-433.9, -385.6] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-432.8, -386.0] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-316.0, -274.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-324.0, -277.2] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-324.4, -276.1] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-326.1, -274.4] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-327.2, -274.0] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-323.5, -266.1] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-432.8, -274.0] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-433.9, -274.4] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-435.6, -276.1] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-436.0, -277.2] | solid | 0.97 | 1.00 | 0.00 m | 3 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-444.0, -270.2] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb:kerb | [-436.5, -266.1] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal | kerb | [-382.6, -275.6] | solid | 0.97 | 1.00 | 0.04 m | 1 % | 0.04 m | 1 | passes |
| WB_plain_metal | kerb | [-376.8, -273.9] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | kerb | [-380.0, -275.3] | solid | 0.39 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal |  | [-325.6, -340.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal |  | [-314.4, -318.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 3 | passes |
| WB_plain_metal | speed_table | [-324.1, -351.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-325.6, -310.6] | solid | 0.93 | 1.00 | 0.00 m | 7 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-324.1, -309.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-314.4, -373.6] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-315.9, -372.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal | kerb | [-315.9, -330.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-314.4, -289.6] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-315.9, -288.0] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-445.6, -340.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal |  | [-434.4, -318.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 3 | passes |
| WB_plain_metal |  | [-444.1, -351.0] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-445.6, -310.6] | solid | 0.91 | 1.00 | 0.00 m | 9 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-444.1, -309.0] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-434.4, -373.6] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-435.9, -372.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal | kerb | [-435.9, -330.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-434.4, -289.6] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-435.9, -288.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-370.0, -395.6] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal |  | [-392.0, -384.4] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain_metal | speed_bump | [-359.0, -394.1] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-399.4, -395.6] | solid | 0.93 | 1.00 | 0.00 m | 7 % | 0.04 m | 1 | passes |
| WB_plain_metal | speed_bump | [-401.0, -394.1] | solid | 0.90 | 1.00 | 0.04 m | 5 % | 0.04 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-336.4, -384.4] | solid | 0.94 | 1.00 | 0.00 m | 6 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-338.0, -385.9] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal | kerb | [-380.0, -385.9] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-420.4, -384.4] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-422.0, -385.9] | solid | 0.90 | 1.00 | 0.04 m | 5 % | 0.04 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-370.0, -275.6] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal |  | [-392.0, -264.4] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain_metal |  | [-359.0, -274.1] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-399.4, -275.6] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-401.0, -274.1] | solid | 0.90 | 1.00 | 0.04 m | 5 % | 0.04 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-336.4, -264.4] | solid | 0.94 | 1.00 | 0.00 m | 6 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-338.0, -265.9] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal | kerb | [-380.0, -265.9] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal |  | [-420.4, -264.4] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 1 | passes |
| WB_plain_metal |  | [-422.0, -265.9] | solid | 0.95 | 1.00 | 0.00 m | 5 % | 0.04 m | 2 | passes |
| WB_plain_metal |  | [-400.0, -486.9] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal |  | [-400.0, -473.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [-350.0, -473.5] | solid | 0.59 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [-300.0, -473.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-300.0, -486.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 12 | passes |
| WB_plain + WB_plain_metal |  | [-436.9, -259.7] | solid | 0.72 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal |  | [-445.7, -256.7] | solid | 0.90 | 1.00 | 0.04 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal |  | [-459.9, -487.4] | solid | 0.89 | 1.00 | 0.04 m | 2 % | 0.04 m | 21 | passes |
| WB_plain_metal | sign:gradient | [-503.2, -2.3] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-482.0, -15.3] | solid | 0.82 | 1.00 | 0.04 m | 1 % | 0.04 m | 9 | passes |
| WB_plain_metal |  | [-481.8, -14.4] | solid | 0.59 | 1.00 | 0.04 m | 0 % | 0.00 m | 3 | passes |
| WB_plain + WB_plain_metal | rut | [-398.5, -37.3] | solid | 0.80 | 1.00 | 0.04 m | 2 % | 0.04 m | 16 | passes |
| WB_plain + WB_plain_metal |  | [-386.5, -53.7] | solid | 0.67 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal | rut | [-493.4, -21.5] | solid | 0.87 | 1.00 | 0.08 m | 3 % | 0.04 m | 29 | passes |
| WB_plain_metal | rut | [-394.6, -46.3] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | rut | [-392.8, -39.2] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | rut | [-487.4, -22.1] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | rut | [-485.5, -15.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-387.8, -58.5] | solid | 0.90 | 1.00 | 0.04 m | 0 % | 0.04 m | 12 | passes |
| WB_plain_metal | pothole | [-445.9, -246.5] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | pothole | [-438.4, -245.7] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-383.6, -63.4] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-376.4, -61.1] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-328.9, 148.3] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-327.7, 149.2] | solid | 0.60 | 1.00 | 0.08 m | 1 % | 0.04 m | 47 | passes |
| WB_plain_metal | sign:escape_lane | [-401.6, 240.7] | solid | 0.78 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:escape_lane | [-400.8, 241.6] | solid | 0.71 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain_metal |  | [-455.4, 255.1] | solid | 0.87 | 1.00 | 0.04 m | 1 % | 0.04 m | 171 | passes |
| WB_plain_metal |  | [-286.8, 297.1] | solid | 0.68 | 1.00 | 0.08 m | 32 % | 0.16 m | 722 | passes |
| WB_plain_metal |  | [-288.3, 292.8] | solid | 0.67 | 1.00 | 0.08 m | 33 % | 0.16 m | 767 | passes |
| WB_plain_metal |  | [-506.9, 2.4] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-299.5, 388.6] | solid | 0.92 | 1.00 | 0.04 m | 0 % | 0.00 m | 47 | passes |
| WB_plain + WB_plain_metal |  | [-298.2, 391.8] | solid | 0.95 | 1.00 | 0.04 m | 1 % | 0.04 m | 42 | passes |
| WB_plain_metal |  | [-309.2, 390.7] | solid | 0.76 | 1.00 | 0.04 m | 2 % | 0.04 m | 105 | passes |
| WB_plain_metal | sign:escape_lane | [-486.3, 262.7] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:escape_lane | [-485.7, 263.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:escape_lane | [-509.6, 452.7] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:escape_lane | [-508.7, 452.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-260.0, 412.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-260.8, 412.3] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-271.7, 413.9] | solid | 0.72 | 1.00 | 0.08 m | 12 % | 0.04 m | 6 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-272.4, 414.2] | solid | 0.46 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-279.2, 420.8] | solid | 0.62 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-279.6, 421.5] | solid | 0.76 | 1.00 | 0.04 m | 0 % | 0.00 m | 12 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-275.3, 482.7] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-275.9, 483.1] | solid | 0.81 | 1.00 | 0.04 m | 6 % | 0.04 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-284.4, 487.5] | solid | 0.66 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-285.2, 487.7] | solid | 0.65 | 1.00 | 0.08 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-294.7, 486.6] | solid | 0.67 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-295.4, 486.3] | solid | 0.65 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-302.7, 480.2] | solid | 0.60 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-303.1, 479.5] | solid | 0.81 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain_metal | sign:gradient | [-295.3, 444.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-376.2, 455.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-396.4, 455.8] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-334.0, 412.2] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-337.2, 389.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-297.9, 307.9] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-313.1, 317.1] | solid | 0.78 | 1.00 | 0.00 m | 22 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-260.2, 412.6] | solid | 0.50 | 1.00 | 0.04 m | 20 % | 0.04 m | 2 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-260.7, 412.5] | solid | 0.83 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal |  | [-352.0, 430.2] | solid | 0.81 | 1.00 | 0.08 m | 2 % | 0.04 m | 148 | passes |
| WB_plain_metal |  | [-454.4, 262.2] | solid | 0.89 | 1.00 | 0.04 m | 1 % | 0.04 m | 133 | passes |
| WB_plain_metal |  | [-365.6, 430.6] | solid | 0.79 | 1.00 | 0.08 m | 2 % | 0.04 m | 200 | passes |
| WB_plain_metal |  | [-262.2, 436.7] | solid | 0.81 | 1.00 | 0.08 m | 1 % | 0.04 m | 190 | passes |
| WB_plain_metal |  | [-296.4, 451.5] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.04 m | 55 | passes |
| WB_plain_metal |  | [-287.7, 463.4] | solid | 0.85 | 1.00 | 0.08 m | 1 % | 0.04 m | 188 | passes |
| WB_plain_metal |  | [-313.5, 413.6] | solid | 0.85 | 1.00 | 0.08 m | 1 % | 0.04 m | 50 | passes |
| WB_plain_metal |  | [-318.6, 418.6] | solid | 0.81 | 1.00 | 0.08 m | 2 % | 0.04 m | 55 | passes |
| WB_plain + WB_plain_metal |  | [-294.3, 435.1] | solid | 0.95 | 1.00 | 0.04 m | 1 % | 0.04 m | 17 | passes |
| WB_plain_metal | sign:gradient | [-295.3, 446.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-304.7, 446.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [-334.6, 416.8] | solid | 0.85 | 1.00 | 0.08 m | 3 % | 0.04 m | 32 | passes |
| WB_plain_metal |  | [-343.8, 424.8] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-351.3, 418.8] | solid | 0.75 | 1.00 | 0.08 m | 2 % | 0.04 m | 9 | passes |
| WB_plain_metal |  | [-328.0, 380.4] | solid | 0.97 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-338.2, 380.2] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [-250.0, -473.5] | solid | 0.60 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-200.0, -473.5] | solid | 0.55 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-100.0, -473.5] | solid | 0.55 | 1.00 | 0.08 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-0.0, -473.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-100.0, -486.5] | solid | 0.55 | 1.00 | 0.08 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [-200.0, -486.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal |  | [-9.0, -38.6] | solid | 0.95 | 1.00 | 0.04 m | 4 % | 0.04 m | 6 | passes |
| WB_plain + WB_plain_metal |  | [-7.7, -78.4] | solid | 0.89 | 1.00 | 0.08 m | 2 % | 0.04 m | 25 | passes |
| WB_plain + WB_plain_metal |  | [-8.3, -43.4] | solid | 0.87 | 1.00 | 0.04 m | 3 % | 0.04 m | 28 | passes |
| WB_plain_metal + WB_yk_concrete_box |  | [-17.5, -48.4] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 12 | passes |
| WB_plain_metal |  | [-25.0, -73.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 4 | passes |
| WB_plain_metal |  | [1.5, -80.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal + WB_yk_concrete_box + WB_yk_glass |  | [-21.0, -45.5] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-3.7, -10.0] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-200.2, 213.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-215.1, 197.1] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [-200.3, 213.9] | solid | 0.61 | 1.00 | 0.08 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-130.6, 481.9] | solid | 0.74 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-131.2, 482.5] | solid | 0.70 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-139.4, 487.3] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-140.1, 487.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-151.1, 486.4] | solid | 0.81 | 1.00 | 0.04 m | 5 % | 0.04 m | 6 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-151.8, 486.1] | solid | 0.45 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-158.9, 479.8] | solid | 0.62 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-159.3, 479.1] | solid | 0.60 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-154.9, 417.8] | solid | 0.77 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-155.5, 417.2] | solid | 0.74 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-163.8, 412.6] | solid | 0.60 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-164.6, 412.4] | solid | 0.74 | 1.00 | 0.04 m | 3 % | 0.04 m | 12 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-175.4, 413.7] | solid | 0.66 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-176.2, 414.1] | solid | 0.65 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-183.1, 420.6] | solid | 0.67 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-183.5, 421.3] | solid | 0.77 | 1.00 | 0.08 m | 0 % | 0.00 m | 13 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-179.2, 482.5] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-179.7, 483.0] | solid | 0.83 | 1.00 | 0.04 m | 12 % | 0.04 m | 3 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-188.2, 487.5] | solid | 0.64 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-189.0, 487.7] | solid | 0.77 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-199.8, 486.1] | solid | 0.65 | 1.00 | 0.08 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-200.6, 485.7] | solid | 0.61 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-207.3, 479.1] | solid | 0.55 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-207.7, 478.3] | solid | 0.62 | 1.00 | 0.08 m | 0 % | 0.00 m | 12 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-203.5, 417.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-204.1, 416.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-212.6, 412.4] | solid | 0.64 | 1.00 | 0.04 m | 0 % | 0.00 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-213.4, 412.3] | solid | 0.78 | 1.00 | 0.04 m | 3 % | 0.04 m | 10 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-222.9, 413.5] | solid | 0.70 | 1.00 | 0.08 m | 0 % | 0.00 m | 13 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-223.6, 413.8] | solid | 0.61 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-230.8, 420.0] | solid | 0.62 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-231.2, 420.7] | solid | 0.68 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-226.7, 482.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:hairpin_chevrons | [-227.3, 482.7] | solid | 0.88 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-235.6, 487.4] | solid | 0.61 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-236.4, 487.5] | solid | 0.73 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-247.3, 486.4] | solid | 0.60 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-248.0, 486.0] | solid | 0.63 | 1.00 | 0.04 m | 0 % | 0.00 m | 4 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-255.0, 479.6] | solid | 0.53 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-255.4, 478.9] | solid | 0.72 | 1.00 | 0.08 m | 3 % | 0.04 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-251.1, 417.6] | solid | 0.76 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-251.6, 417.1] | solid | 0.77 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain_metal | sign:gradient | [-127.3, 444.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-8.7, 321.1] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [-29.7, 308.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-204.1, 416.8] | solid | 0.73 | 1.00 | 0.04 m | 11 % | 0.04 m | 2 | passes |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-226.9, 482.1] | solid | 0.62 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [-8.7, 321.5] | solid | 0.56 | 1.00 | 0.04 m | 10 % | 0.04 m | 3 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [-29.7, 307.7] | solid | 0.58 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain_metal |  | [-157.2, 437.3] | solid | 0.91 | 1.00 | 0.04 m | 1 % | 0.04 m | 185 | passes |
| WB_plain_metal |  | [-209.1, 436.5] | solid | 0.82 | 1.00 | 0.04 m | 1 % | 0.04 m | 188 | passes |
| WB_plain_metal | kerb | [-142.8, 476.6] | solid | 0.80 | 1.00 | 0.08 m | 1 % | 0.04 m | 121 | passes |
| WB_plain_metal | solid:sight_sheepfold | [-189.2, 463.4] | solid | 0.88 | 1.00 | 0.08 m | 1 % | 0.04 m | 189 | passes |
| WB_plain_metal |  | [-236.8, 463.2] | solid | 0.88 | 1.00 | 0.08 m | 1 % | 0.04 m | 191 | passes |
| WB_plain_metal |  | [-136.7, 450.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-127.3, 450.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [-122.9, 416.3] | solid | 0.87 | 1.00 | 0.04 m | 4 % | 0.04 m | 31 | passes |
| WB_plain_metal |  | [-114.6, 410.2] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal |  | [-109.8, 416.2] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:distance | [100.0, -473.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [200.0, -473.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [250.0, -486.5] | solid | 0.60 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal | sign:distance | [200.0, -486.5] | solid | 0.55 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:distance | [100.0, -486.5] | solid | 0.54 | 1.00 | 0.08 m | 0 % | 0.00 m | 11 | passes |
| WB_plain + WB_plain_metal | sign:distance | [0.0, -486.5] | solid | 0.55 | 1.00 | 0.08 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal |  | [248.0, -255.0] | solid | 0.87 | 1.00 | 0.04 m | 4 % | 0.04 m | 27 | passes |
| WB_plain + WB_plain_metal |  | [235.5, -278.0] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 13 | passes |
| WB_plain + WB_plain_metal |  | [241.2, -269.8] | solid | 0.90 | 1.00 | 0.04 m | 1 % | 0.04 m | 9 | passes |
| WB_plain_metal | sign:gradient | [5.5, -28.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [5.9, -28.2] | solid | 0.63 | 1.00 | 0.04 m | 8 % | 0.04 m | 2 | passes |
| WB_plain_metal |  | [61.5, -69.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 16 | passes |
| WB_plain_metal + WB_yk_concrete_box | marking:turning_circle | [17.5, -45.4] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain + WB_plain_metal |  | [31.3, -77.5] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 7 | passes |
| WB_plain_metal |  | [60.5, -71.9] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 86 | passes |
| WB_plain_metal |  | [60.5, -76.1] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 93 | passes |
| WB_plain + WB_plain_metal |  | [61.8, -197.9] | solid | 0.87 | 1.00 | 0.04 m | 0 % | 0.00 m | 15 | passes |
| WB_plain + WB_plain_metal |  | [67.8, -189.8] | solid | 0.92 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal |  | [25.1, -78.6] | solid | 0.90 | 1.00 | 0.04 m | 3 % | 0.04 m | 20 | passes |
| WB_plain + WB_plain_metal |  | [8.1, -20.1] | solid | 0.92 | 1.00 | 0.04 m | 2 % | 0.04 m | 15 | passes |
| WB_plain_metal |  | [5.8, -10.1] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal |  | [58.2, -46.6] | solid | 0.88 | 1.00 | 0.04 m | 1 % | 0.04 m | 7 | passes |
| WB_plain_metal |  | [60.9, -53.9] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [121.9, 162.9] | solid | 0.89 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | sign:gradient | [122.0, 188.7] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal | sign:gradient | [121.6, 188.9] | solid | 0.75 | 1.00 | 0.04 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal |  | [400.0, -486.9] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 2 | passes |
| WB_plain_metal |  | [400.0, -473.1] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 2 | passes |
| WB_plain + WB_plain_metal | sign:distance | [300.0, -473.5] | solid | 0.57 | 1.00 | 0.04 m | 0 % | 0.00 m | 5 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [350.0, -486.5] | solid | 0.57 | 1.00 | 0.08 m | 0 % | 0.00 m | 9 | passes |
| WB_plain + WB_plain_metal | sign:braking_marker | [300.0, -486.5] | solid | 0.56 | 1.00 | 0.08 m | 0 % | 0.00 m | 8 | passes |
| WB_plain + WB_plain_metal |  | [322.6, -327.1] | solid | 0.92 | 1.00 | 0.04 m | 3 % | 0.04 m | 21 | passes |
| WB_plain |  | [-514.4, -3.7] | solid | 0.50 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain | sign:gradient | [-506.6, 2.4] | solid | 0.81 | 1.00 | 0.04 m | 7 % | 0.04 m | 2 | passes |
| WB_plain |  | [-384.5, 229.1] | solid | 0.69 | 1.00 | 0.08 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-384.2, 216.8] | solid | 0.76 | 1.00 | 0.04 m | 5 % | 0.04 m | 6 | passes |
| WB_plain | kerb | [-380.0, -275.6] | solid | 0.99 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-329.9, 157.6] | solid | 0.73 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-336.0, 165.5] | solid | 0.71 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain |  | [-342.1, 173.5] | solid | 0.86 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain |  | [-348.1, 181.4] | solid | 0.86 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain |  | [-354.2, 189.4] | solid | 0.67 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain |  | [-360.3, 197.3] | solid | 0.83 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain |  | [-366.3, 205.3] | solid | 0.83 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-372.4, 213.2] | solid | 0.73 | 1.00 | 0.04 m | 0 % | 0.00 m | 8 | passes |
| WB_plain |  | [-378.4, 221.2] | solid | 0.73 | 1.00 | 0.04 m | 10 % | 0.04 m | 6 | passes |
| WB_plain |  | [-335.7, 153.2] | solid | 0.86 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-341.7, 161.2] | solid | 0.79 | 1.00 | 0.04 m | 0 % | 0.00 m | 9 | passes |
| WB_plain |  | [-347.8, 169.1] | solid | 0.83 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-353.9, 177.1] | solid | 0.83 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain |  | [-359.9, 185.0] | solid | 0.78 | 1.00 | 0.04 m | 5 % | 0.04 m | 6 | passes |
| WB_plain |  | [-366.0, 193.0] | solid | 0.95 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-372.0, 200.9] | solid | 0.67 | 1.00 | 0.04 m | 0 % | 0.00 m | 7 | passes |
| WB_plain |  | [-378.1, 208.9] | solid | 0.82 | 1.00 | 0.04 m | 0 % | 0.00 m | 6 | passes |
| WB_plain |  | [-303.5, 383.2] | solid | 0.75 | 1.00 | 0.08 m | 1 % | 0.04 m | 45 | passes |
| WB_plain |  | [-338.4, 380.1] | solid | 0.58 | 1.00 | 0.04 m | 21 % | 0.04 m | 3 | passes |
| WB_plain |  | [-28.6, -77.3] | solid | 0.92 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-27.3, -78.7] | solid | 0.93 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-28.6, -78.6] | solid | 0.92 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-11.9, -47.8] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-12.0, -43.2] | solid | 0.93 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-12.0, -41.9] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-7.3, -40.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-13.3, -40.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-28.7, -40.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-13.3, -50.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [-28.7, -50.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [97.5, -78.8] | solid | 0.96 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [98.8, -78.8] | solid | 0.93 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [98.8, -63.2] | solid | 0.96 | 1.00 | 0.04 m | 1 % | 0.04 m | 1 | passes |
| WB_plain |  | [33.6, -78.5] | solid | 0.92 | 1.00 | 0.08 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [27.3, -41.5] | solid | 0.94 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [28.6, -41.4] | solid | 0.91 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_plain |  | [7.3, -40.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 |  | [-356.0, -308.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 |  | [-404.0, -352.0] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 |  | [-305.8, -291.0] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 |  | [-306.6, -340.0] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.52 m | 35 | passes |
| WB_town_facade_0 |  | [-334.1, -403.4] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 |  | [-385.1, -404.2] | solid | 0.96 | 0.98 | 0.04 m | 4 % | 1.56 m | 36 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_3 |  | [-403.5, -256.7] | solid | 0.99 | 1.00 | 0.08 m | 1 % | 0.64 m | 17 | passes |
| WB_town_facade_0 + WB_town_facade_2 + WB_town_facade_4 |  | [-332.8, -330.0] | solid | 0.99 | 1.00 | 0.08 m | 1 % | 0.84 m | 31 | passes |
| WB_town_facade_0 |  | [-427.8, -301.9] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_2 + WB_town_facade_4 |  | [-427.7, -338.7] | solid | 0.87 | 0.93 | 0.08 m | 13 % | > 2 m | 17 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 + WB_town_facade_4 |  | [-380.0, -283.3] | solid | 0.93 | 0.97 | 0.08 m | 7 % | > 2 m | 34 | passes |
| WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_4 |  | [-453.7, -303.5] | solid | 0.98 | 0.99 | 0.04 m | 2 % | 1.00 m | 14 | passes |
| WB_town_facade_1 + WB_town_facade_3 + WB_town_facade_4 |  | [-354.6, -256.3] | solid | 0.96 | 0.98 | 0.08 m | 4 % | 1.88 m | 18 | passes |
| WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 + WB_town_facade_4 |  | [-373.7, -377.4] | solid | 1.00 | 1.00 | 0.08 m | 0 % | 0.88 m | 31 | passes |
| WB_town_facade_2 |  | [-380.0, -330.0] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_3 |  | [-352.0, -352.0] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.00 m | 1 | passes |
| WB_town_facade_3 + WB_town_facade_4 |  | [-453.7, -351.2] | solid | 1.00 | 1.00 | 0.04 m | 0 % | 0.32 m | 19 | passes |
| WB_town_facade_4 |  | [-423.2, -377.6] | solid | 1.00 | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |

## Solids with nothing drawn

| solid | from | at | share with something drawn within 10 cm | felt area |
|---|---|---|---|---|
| cylinder | solid:sight_lighthouse@z0 | [-441.0, 498.0] | 20 % | 173.25 m² |
| box | solid:sight_keep@z0 | [-285.0, 137.0] | 49 % | 165.05 m² |
| box | solid:sight_chapel@z0 | [380.0, 391.0] | 40 % | 129.0 m² |
| box | solid:sight_ship_stern@z0 | [264.5, -538.6] | 21 % | 125.0 m² |
| box | solid:sight_ship_stern@z0 | [252.9, -533.9] | 14 % | 125.0 m² |
| cylinder | solid:sight_windmill@z0 | [566.0, -489.0] | 39 % | 78.41 m² |
| box | solid:sight_ship_bow@z0 | [-520.6, -511.2] | 11 % | 73.91 m² |
| box | solid:sight_ship_bow@z0 | [-517.3, -505.1] | 10 % | 73.91 m² |
| box | solid:sight_ship_bow@z0 | [-514.1, -499.0] | 16 % | 73.91 m² |
| box | solid:sight_ship_bow@z0 | [-510.9, -493.0] | 14 % | 73.91 m² |
| box | solid:sight_whale@z0 | [42.7, -523.3] | 1 % | 42.59 m² |
| box | solid:sight_old_boat@z0 | [154.9, -495.6] | 32 % | 28.89 m² |
| box | solid:sight_headstones@z0 | [268.2, 418.7] | 28 % | 20.29 m² |
| box | solid:sight_dolmen@z0 | [109.8, 183.0] | 28 % | 18.0 m² |
| box | solid:sight_lighthouse@z0 | [-473.4, 486.1] | 35 % | 9.93 m² |
| box | solid:sight_hives@z0 | [162.9, -3.1] | 48 % | 9.8 m² |
| cylinder | solid:sight_deer@z0 | [326.8, 81.3] | 50 % | 3.16 m² |
| cylinder | solid:sight_wind_thorn@z0 | [-134.9, 234.6] | 42 % | 1.25 m² |
| hull | solid:RockGarden_cairns | [-437.7, -30.7] | 0 % | 0.25 m² |
| hull | solid:RockGarden_cairns | [-429.6, -32.8] | 0 % | 0.16 m² |
| hull | solid:RockGarden_cairns | [-474.6, -21.5] | 0 % | 0.11 m² |
| hull | solid:Mountain_Barriers_mt_galvanised | [-530.5, 39.4] | 0 % | 0.01 m² |
