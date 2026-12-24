# Collision audit

Made by `world/collision_audit.py` on 2026-12-23 from `world/export` (objects.glb, sights_near.glb, scatter.glb) against the game's own solids (`docs/collision/solids.ts`, from `src/world/terrain.ts`). Headless; the open world.blend is not touched.

Band: 0.2 to 1.4 m above the felt ground (provisional), seen from above; grid 4 cm (coarser for objects over 100 m, given per row). Criteria (PERF_PHYSICS_REVAMP.md section 3): a solid passes with intersection over union ≥ 0.9 and no felt edge more than 10 cm outside the drawn one. Distances are within about 8 % plus one cell.

**Written kinds:** solid (something is felt there), movable (a cone or prop knocked over), drive-through (drawn in the band, nothing felt), ground (nothing drawn in the band: flat things, kerbs, paint, low stones and logs, which the ground height carries).

## Summary

| | count |
|---|---|
| fails IoU | 230 |
| fails IoU and gap | 91 |
| fails gap | 1 |
| ground | 7 |
| movable | 28 |
| nothing felt | 55 |
| passes | 34 |
| solids (all) | 8992 (8275 from the scatter, audited by kind) |
| solids with nothing drawn (under half covered) | 21 |
| drawn ground (WB_ground meshes) standing 0.2 m or more above the felt ground | 36 pieces, 116 m²; largest at [-193, 452], [-281, 449], [-415, -191], [-452, -25], [19, 450] |
| meshes with nothing in the band (ground), by material | WB_concrete 1, WB_ground 40, WB_ground_rough 13, WB_kerb_stone 1, WB_line_white 18, WB_mt_display_amber 2, WB_pavement 1, WB_plain 8, WB_stud 16, WB_susp_yellow 1, WB_town_lamp 1, WB_town_yellow 1, WB_yk_flood 1, WB_yk_lamp 1, WB_yk_paint_white_c 2, WB_yk_paint_yellow 1, WB_yk_slab 1 |

## The scatter, kind by kind (at scale 1; every placement is the same shape turned and scaled)

| kind | placements | written | IoU | worst gap | uncovered drawn | how deep | verdict |
|---|---|---|---|---|---|---|---|
| hedge | 617 | drive-through | 0.00 | 0.00 m | 100 % | > 2 m | nothing felt |
| wall | 494 | solid | 0.92 | 0.00 m | 8 % | 0.16 m | passes |
| outcrop | 248 | solid | 0.68 | 0.92 m | 10 % | 0.64 m | fails IoU and gap |
| fir | 2594 | solid | 0.04 | 0.12 m | 95 % | > 2 m | fails IoU and gap |
| fir_young | 1032 | solid | 0.00 | 0.24 m | 100 % | > 2 m | fails IoU and gap |
| broadleaf | 1527 | solid | 0.66 | 0.08 m | 0 % | 0.00 m | fails IoU |
| broadleaf_b | 837 | solid | 0.15 | 0.00 m | 85 % | 0.48 m | fails IoU |
| rock_l | 123 | solid | 0.50 | 0.68 m | 10 % | 0.72 m | fails IoU and gap |
| beach_rock | 142 | solid | 0.58 | 0.80 m | 0 % | 0.08 m | fails IoU and gap |
| fallen_trunk | 108 | solid | 0.53 | 0.40 m | 31 % | 0.56 m | fails IoU and gap |
| rock_m | 1038 | solid | 0.83 | 0.08 m | 15 % | 0.24 m | fails IoU |
| rock_s | 2451 | ground | 0.31 | 0.24 m | 36 % | 0.12 m | ground |
| driftwood | 165 | solid | 0.00 | 0.00 m | 100 % | > 2 m | fails IoU |
| stump | 247 | solid | 0.78 | 0.12 m | 1 % | 0.04 m | fails IoU and gap |
| gorse | 4263 | drive-through | 0.00 | 0.00 m | 100 % | > 2 m | nothing felt |
| bush | 2298 | drive-through | 0.00 | 0.00 m | 100 % | > 2 m | nothing felt |
| fern | 5447 | drive-through | 0.00 | 0.00 m | 100 % | > 2 m | nothing felt |
| flowers | 282 | drive-through | 0.00 | 0.00 m | 100 % | > 2 m | nothing felt |

## The ten worst

1. **sight whale** near solid:sight_whale at [44.7, -522.8]: IoU 0.15, worst gap > 2 m, uncovered 63 %, felt from solid:sight_whale@z0. ![](worst/01.png)
2. **sight keep** near solid:sight_keep at [-281.0, 137.0]: IoU 0.45, worst gap > 2 m, uncovered 9 %, felt from solid:sight_keep@z0. ![](worst/02.png)
3. **sight ship_bow** near solid:sight_ship_bow at [-515.7, -502.1]: IoU 0.09, worst gap > 2 m, uncovered 17 %, felt from solid:sight_ship_bow@z0. ![](worst/03.png)
4. **sight ship_stern** near solid:sight_ship_stern at [258.8, -536.3]: IoU 0.13, worst gap > 2 m, uncovered 8 %, felt from solid:sight_ship_stern@z0. ![](worst/04.png)
5. **sight lighthouse** near solid:sight_lighthouse at [-441.2, 498.2]: IoU 0.15, worst gap > 2 m, uncovered 7 %, felt from solid:sight_lighthouse@z0. ![](worst/05.png)
6. **sight chapel** near solid:sight_chapel at [379.9, 391.0]: IoU 0.33, worst gap > 2 m, uncovered 3 %, felt from solid:sight_chapel@z0. ![](worst/06.png)
7. **sight rocking_stone** near solid:sight_rocking_stone at [-308.2, 263.2]: IoU 0.71, worst gap 1.96 m, uncovered 5 %, felt from solid:sight_rocking_stone@z0. ![](worst/07.png)
8. **sight windmill** near solid:sight_windmill at [566.0, -489.0]: IoU 0.32, worst gap 1.84 m, uncovered 18 %, felt from solid:sight_windmill@z0. ![](worst/08.png)
9. **sight lighthouse** near solid:sight_lighthouse at [-465.6, 485.9]: IoU 0.56, worst gap 1.92 m, uncovered 5 %, felt from solid:sight_lighthouse@z0. ![](worst/09.png)
10. **scatter fir_young**  at [0, 0]: IoU 0.00, worst gap 0.24 m, uncovered 100 %, felt from its kind. ![](worst/10.png)

Pictures: north up, grey drawn only (the car goes into it), red felt only (an invisible wall), green both.

## Every drawn object

| object | near | at | written | IoU | worst gap | uncovered drawn | how deep | solids | verdict |
|---|---|---|---|---|---|---|---|---|---|
| sight whale | solid:sight_whale | [44.7, -522.8] | solid | 0.15 | > 2 m | 63 % | > 2 m | 2 | fails IoU and gap |
| sight keep | solid:sight_keep | [-281.0, 137.0] | solid | 0.45 | > 2 m | 9 % | > 2 m | 2 | fails IoU and gap |
| sight ship_bow | solid:sight_ship_bow | [-515.7, -502.1] | solid | 0.09 | > 2 m | 17 % | 1.40 m | 1 | fails IoU and gap |
| sight ship_stern | solid:sight_ship_stern | [258.8, -536.3] | solid | 0.13 | > 2 m | 8 % | 0.64 m | 1 | fails IoU and gap |
| sight lighthouse | solid:sight_lighthouse | [-441.2, 498.2] | solid | 0.15 | > 2 m | 7 % | 0.36 m | 1 | fails IoU and gap |
| sight chapel | solid:sight_chapel | [379.9, 391.0] | solid | 0.33 | > 2 m | 3 % | 0.32 m | 1 | fails IoU and gap |
| sight rocking_stone | solid:sight_rocking_stone | [-308.2, 263.2] | solid | 0.71 | 1.96 m | 5 % | 0.92 m | 1 | fails IoU and gap |
| sight windmill | solid:sight_windmill | [566.0, -489.0] | solid | 0.32 | 1.84 m | 18 % | 0.32 m | 1 | fails IoU and gap |
| sight lighthouse | solid:sight_lighthouse | [-465.6, 485.9] | solid | 0.56 | 1.92 m | 5 % | 0.88 m | 1 | fails IoU and gap |
| sight croft | solid:sight_croft | [-386.3, -130.7] | solid | 0.41 | 1.36 m | 1 % | 0.08 m | 1 | fails IoU and gap |
| sight old_boat | solid:sight_old_boat | [154.9, -495.6] | solid | 0.14 | 1.28 m | 3 % | 0.20 m | 1 | fails IoU and gap |
| sight hollow_trunk | solid:sight_hollow_trunk | [191.5, 484.5] | solid | 0.80 | 1.40 m | 2 % | 0.56 m | 1 | fails IoU and gap |
| sight dolmen | solid:sight_dolmen | [109.8, 183.0] | solid | 0.20 | 1.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| sight cargo | solid:sight_cargo | [-294.6, -494.9] | solid | 0.50 | 1.16 m | 3 % | 0.40 m | 1 | fails IoU and gap |
| sight beacon | solid:sight_beacon | [-372.4, 430.0] | solid | 0.33 | 1.08 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight watch_corner | solid:sight_watch_corner | [-159.0, 408.1] | solid | 0.86 | 0.20 m | 7 % | 1.84 m | 2 | fails IoU and gap |
| sight headstones | solid:sight_headstones | [268.2, 418.7] | solid | 0.16 | 0.96 m | 1 % | 0.08 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid | [-380.0, -275.3] | solid | 0.17 | 0.92 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid:signpost | [-7.7, -78.4] | solid | 0.02 | 0.00 m | 98 % | 1.72 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:signpost | [-8.3, -43.4] | solid | 0.02 | 0.00 m | 98 % | 1.72 m | 1 | fails IoU |
| WB_plain_metal |  | [-237.2, 463.0] | solid | 0.43 | 0.80 m | 16 % | 0.28 m | 13 | fails IoU and gap |
| sight deer | solid:sight_deer | [328.5, 79.0] | solid | 0.37 | 0.64 m | 18 % | 0.56 m | 1 | fails IoU and gap |
| sight hives | solid:sight_hives | [162.9, -3.1] | solid | 0.36 | 0.72 m | 17 % | 0.24 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid:ramp_sign_posts | [31.3, -77.5] | solid | 0.08 | 0.76 m | 4 % | 0.04 m | 1 | fails IoU and gap |
| sight field_wall | solid:sight_field_wall | [48.9, -196.0] | solid | 0.71 | 0.56 m | 7 % | 0.64 m | 2 | fails IoU and gap |
| sight stair | solid:sight_stair | [62.2, 460.9] | solid | 0.57 | 0.84 m | 2 % | 0.20 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid | [-482.0, -15.3] | solid | 0.07 | 0.00 m | 93 % | 1.36 m | 1 | fails IoU |
| sight deer | solid:sight_deer | [326.8, 81.4] | solid | 0.37 | 0.68 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight boats | solid:sight_boats | [482.9, -356.9] | solid | 0.81 | 0.76 m | 5 % | 0.16 m | 1 | fails IoU and gap |
| sight keepers_door | solid:sight_keepers_door | [-521.3, 442.9] | solid | 0.64 | 0.16 m | 32 % | 1.12 m | 2 | fails IoU and gap |
| sight wind_thorn | solid:sight_wind_thorn | [-134.9, 234.6] | solid | 0.26 | 0.52 m | 20 % | 0.24 m | 1 | fails IoU and gap |
| sight deer | solid:sight_deer | [329.8, 82.9] | solid | 0.38 | 0.64 m | 5 % | 0.20 m | 1 | fails IoU and gap |
| sight anchor | solid:sight_anchor | [385.0, -467.3] | solid | 0.41 | 0.64 m | 0 % | 0.00 m | 2 | fails IoU and gap |
| sight cairn | solid:sight_cairn | [-242.4, 493.3] | solid | 0.80 | 0.48 m | 6 % | 0.32 m | 1 | fails IoU and gap |
| sight lime_kiln | solid:sight_lime_kiln | [449.4, 266.3] | solid | 0.73 | 0.48 m | 8 % | 0.24 m | 1 | fails IoU and gap |
| WB_plain_metal | kerb | [-142.9, 476.4] | solid | 0.47 | 0.40 m | 16 % | 0.28 m | 13 | fails IoU and gap |
| WB_plain_metal | solid:sight_sheepfold | [-189.4, 463.2] | solid | 0.44 | 0.36 m | 17 % | 0.28 m | 12 | fails IoU and gap |
| WB_plain_metal |  | [-262.3, 436.8] | solid | 0.44 | 0.36 m | 16 % | 0.28 m | 12 | fails IoU and gap |
| sight ammonite | solid:sight_ammonite | [-349.1, -14.3] | solid | 0.71 | 0.36 m | 13 % | 0.32 m | 1 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-157.4, 437.4] | solid | 0.42 | 0.32 m | 17 % | 0.28 m | 12 | fails IoU and gap |
| WB_plain_metal |  | [-209.3, 436.7] | solid | 0.43 | 0.32 m | 16 % | 0.28 m | 13 | fails IoU and gap |
| sight leaning_stone | solid:sight_leaning_stone | [-224.2, 406.7] | solid | 0.74 | 0.40 m | 8 % | 0.24 m | 1 | fails IoU and gap |
| WB_plain_metal |  | [-287.8, 463.3] | solid | 0.44 | 0.32 m | 17 % | 0.28 m | 12 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-454.4, 262.2] | solid | 0.46 | 0.32 m | 16 % | 0.28 m | 12 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid | [-398.5, -37.3] | solid | 0.06 | 0.00 m | 94 % | 0.76 m | 2 | fails IoU |
| WB_plain_metal | barrier:w_beam | [-313.5, 413.6] | solid | 0.46 | 0.32 m | 16 % | 0.28 m | 14 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-352.1, 430.1] | solid | 0.48 | 0.32 m | 16 % | 0.28 m | 12 | fails IoU and gap |
| WB_plain_metal |  | [-499.2, 65.1] | solid | 0.62 | 0.32 m | 20 % | 0.32 m | 12 | fails IoU and gap |
| WB_plain_metal |  | [-288.1, 292.9] | solid | 0.63 | 0.32 m | 20 % | 0.32 m | 12 | fails IoU and gap |
| WB_plain_metal |  | [-501.5, 67.6] | solid | 0.63 | 0.32 m | 19 % | 0.32 m | 12 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-126.3, -53.7] | solid | 0.61 | 0.16 m | 29 % | 0.60 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-133.0, -57.9] | solid | 0.61 | 0.16 m | 30 % | 0.60 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-425.8, 153.9] | solid | 0.15 | 0.16 m | 71 % | 0.40 m | 1 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-318.5, 418.6] | solid | 0.47 | 0.28 m | 16 % | 0.28 m | 14 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-443.2, 152.0] | solid | 0.17 | 0.16 m | 69 % | 0.40 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-464.1, 150.5] | solid | 0.18 | 0.16 m | 68 % | 0.40 m | 1 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-365.6, 430.6] | solid | 0.48 | 0.28 m | 16 % | 0.28 m | 12 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-90.2, 300.7] | solid | 0.70 | 0.40 m | 6 % | 0.12 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-437.3, 151.8] | solid | 0.16 | 0.20 m | 57 % | 0.28 m | 1 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-296.5, 451.5] | solid | 0.37 | 0.24 m | 19 % | 0.28 m | 12 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-120.0, -65.9] | solid | 0.62 | 0.16 m | 28 % | 0.48 m | 1 | fails IoU and gap |
| WB_plain_metal |  | [-286.7, 297.2] | solid | 0.63 | 0.24 m | 20 % | 0.32 m | 12 | fails IoU and gap |
| sight sheepfold | solid:sight_sheepfold | [-191.7, 458.7] | solid | 0.63 | 0.16 m | 27 % | 0.48 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-456.4, 150.6] | solid | 0.24 | 0.16 m | 52 % | 0.32 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-38.7, 325.1] | solid | 0.69 | 0.20 m | 16 % | 0.40 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-120.6, -60.3] | solid | 0.63 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-126.4, -59.1] | solid | 0.63 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| sight west_flock | solid:sight_west_flock | [-123.9, -59.8] | solid | 0.63 | 0.16 m | 28 % | 0.44 m | 1 | fails IoU and gap |
| WB_plain_metal | barrier:w_beam | [-455.4, 255.2] | solid | 0.46 | 0.20 m | 16 % | 0.28 m | 12 | fails IoU and gap |
| sight boat_shed | solid:sight_boat_shed | [-98.1, -186.6] | solid | 0.89 | 0.20 m | 8 % | 0.44 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-73.4, 310.9] | solid | 0.67 | 0.36 m | 0 % | 0.04 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-54.5, 320.7] | solid | 0.71 | 0.32 m | 6 % | 0.08 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid | [-386.5, -53.7] | solid | 0.02 | 0.00 m | 98 % | 0.44 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-436.9, -259.7] | solid | 0.08 | 0.00 m | 92 % | 0.44 m | 1 | fails IoU |
| sight gateway | solid:sight_gateway | [14.0, 20.1] | solid | 0.78 | 0.08 m | 21 % | 0.56 m | 2 | fails IoU |
| sight arches | solid:sight_arches | [152.5, -210.4] | solid | 0.87 | 0.28 m | 5 % | 0.16 m | 4 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-83.1, 306.9] | solid | 0.69 | 0.16 m | 16 % | 0.32 m | 1 | fails IoU and gap |
| WB_plain_metal | solid:timing_gantry_W_leg | [-400.0, -486.9] | solid | 0.18 | 0.00 m | 82 % | 0.40 m | 1 | fails IoU |
| WB_plain_metal | solid:timing_gantry_W_leg | [-400.0, -473.1] | solid | 0.18 | 0.00 m | 82 % | 0.40 m | 1 | fails IoU |
| WB_plain_metal | solid:timing_gantry_E_leg | [400.0, -486.9] | solid | 0.18 | 0.00 m | 82 % | 0.40 m | 1 | fails IoU |
| WB_plain_metal | solid:timing_gantry_E_leg | [400.0, -473.1] | solid | 0.18 | 0.00 m | 82 % | 0.40 m | 1 | fails IoU |
| WB_concrete + WB_plain + WB_plain_metal + WB_yk_slab | wall:ramp_barrier_left | [61.5, -69.5] | solid | 0.43 | 0.00 m | 57 % | 0.44 m | 1 | fails IoU |
| sight millstones | solid:sight_millstones | [-433.7, -229.5] | solid | 0.88 | 0.24 m | 6 % | 0.12 m | 2 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-430.9, 153.8] | solid | 0.21 | 0.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| sight seven_crosses | solid:sight_seven_crosses | [-450.1, 152.4] | solid | 0.22 | 0.16 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-236.4, 487.5] | solid | 0.06 | 0.00 m | 94 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-279.6, 421.5] | solid | 0.06 | 0.00 m | 94 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-294.7, 486.6] | solid | 0.07 | 0.00 m | 93 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-188.2, 487.5] | solid | 0.07 | 0.00 m | 93 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-213.4, 412.3] | solid | 0.07 | 0.00 m | 93 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-223.6, 413.8] | solid | 0.07 | 0.00 m | 93 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-279.2, 420.7] | solid | 0.07 | 0.00 m | 93 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-302.7, 480.2] | solid | 0.08 | 0.00 m | 92 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-231.2, 420.7] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-272.4, 414.2] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-164.6, 412.4] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-189.0, 487.7] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-285.2, 487.7] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-295.4, 486.3] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-130.6, 481.9] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-199.8, 486.1] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-207.7, 478.3] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-248.0, 486.0] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-255.4, 478.9] | solid | 0.09 | 0.00 m | 91 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-155.5, 417.2] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-183.1, 420.6] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-200.6, 485.8] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-222.9, 413.5] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-247.3, 486.4] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-251.1, 417.6] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal + WB_yk_paint_yellow | wall:ramp_barrier_right | [60.5, -76.1] | solid | 0.60 | 0.00 m | 40 % | 0.44 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-303.1, 479.5] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-337.2, 389.1] | solid | 0.00 | 0.04 m | 100 % | 0.12 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-131.2, 482.5] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-212.6, 412.4] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-251.6, 417.1] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-284.4, 487.5] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-158.9, 479.8] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-163.8, 412.6] | solid | 0.10 | 0.00 m | 90 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-334.5, 416.8] | solid | 0.61 | 0.20 m | 35 % | 0.04 m | 3 | fails IoU and gap |
| sight bellcote | solid:sight_bellcote | [-471.5, 249.4] | solid | 0.81 | 0.16 m | 18 % | 0.20 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-159.3, 479.1] | solid | 0.11 | 0.00 m | 89 % | 0.24 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-503.2, -2.3] | solid | 0.11 | 0.08 m | 83 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-275.9, 483.2] | solid | 0.11 | 0.00 m | 89 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-255.0, 479.6] | solid | 0.11 | 0.00 m | 89 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-271.7, 413.9] | solid | 0.12 | 0.00 m | 88 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-176.2, 414.0] | solid | 0.12 | 0.00 m | 88 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-154.9, 417.8] | solid | 0.13 | 0.00 m | 87 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-183.5, 421.3] | solid | 0.13 | 0.00 m | 87 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-175.4, 413.7] | solid | 0.14 | 0.00 m | 86 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-230.8, 420.0] | solid | 0.14 | 0.00 m | 86 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-207.3, 479.1] | solid | 0.15 | 0.00 m | 85 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-151.8, 486.1] | solid | 0.16 | 0.00 m | 84 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-179.7, 483.0] | solid | 0.18 | 0.00 m | 82 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-151.1, 486.4] | solid | 0.18 | 0.00 m | 82 % | 0.24 m | 1 | fails IoU |
| sight standing_stones | solid:sight_standing_stones | [-106.2, 291.9] | solid | 0.79 | 0.24 m | 3 % | 0.12 m | 1 | fails IoU and gap |
| WB_plain_metal | sign:gradient | [-376.2, 455.1] | solid | 0.10 | 0.04 m | 89 % | 0.12 m | 1 | fails IoU |
| sight tall_stone | solid:sight_tall_stone | [371.1, -352.6] | solid | 0.84 | 0.24 m | 5 % | 0.08 m | 1 | fails IoU and gap |
| sight window_wall | solid:sight_window_wall | [387.5, 168.4] | solid | 0.85 | 0.08 m | 14 % | 0.32 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_gantry_post | [58.2, -46.6] | solid | 0.26 | 0.00 m | 74 % | 0.24 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-235.6, 487.4] | solid | 0.18 | 0.00 m | 82 % | 0.20 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-295.3, 444.0] | solid | 0.10 | 0.04 m | 89 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-127.3, 444.0] | solid | 0.10 | 0.04 m | 89 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-29.8, 308.1] | solid | 0.10 | 0.04 m | 88 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-297.9, 307.8] | solid | 0.11 | 0.04 m | 88 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [121.9, 162.8] | solid | 0.11 | 0.04 m | 88 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-396.4, 455.8] | solid | 0.18 | 0.04 m | 78 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-313.1, 317.1] | solid | 0.18 | 0.04 m | 78 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [122.0, 188.8] | solid | 0.18 | 0.04 m | 78 % | 0.08 m | 1 | fails IoU |
| WB_plain | solid:info_board | [-303.5, 383.3] | solid | 0.39 | 0.12 m | 0 % | 0.00 m | 1 | fails IoU and gap |
| WB_plain_metal | sign:gradient | [-215.1, 197.1] | solid | 0.20 | 0.04 m | 75 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-334.0, 412.2] | solid | 0.22 | 0.04 m | 75 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-8.7, 321.1] | solid | 0.22 | 0.04 m | 75 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:gate_board | [-9.0, -38.6] | solid | 0.33 | 0.04 m | 54 % | 0.12 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [-200.2, 213.6] | solid | 0.25 | 0.04 m | 67 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:gradient | [5.5, -28.2] | solid | 0.25 | 0.04 m | 67 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal + WB_yk_paint_yellow | wall:ramp_barrier_left | [60.5, -71.9] | solid | 0.50 | 0.00 m | 50 % | 0.24 m | 1 | fails IoU |
| sight carved_stones | solid:sight_carved_stones | [99.7, 300.5] | solid | 0.75 | 0.16 m | 1 % | 0.04 m | 1 | fails IoU and gap |
| sight standing_stones | solid:sight_standing_stones | [-63.5, 314.6] | solid | 0.79 | 0.16 m | 4 % | 0.12 m | 1 | fails IoU and gap |
| WB_plain_metal | sign:hairpin_chevrons | [-260.8, 412.3] | solid | 0.22 | 0.00 m | 78 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-139.4, 487.3] | solid | 0.22 | 0.00 m | 78 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-226.7, 482.1] | solid | 0.22 | 0.00 m | 78 % | 0.08 m | 1 | fails IoU |
| sight standing_stones | solid:sight_standing_stones | [-99.4, 298.2] | solid | 0.89 | 0.16 m | 4 % | 0.08 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | solid:timing_gantry_post | [67.8, -189.8] | solid | 0.50 | 0.00 m | 50 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:braking_marker | [300.0, -486.5] | solid | 0.70 | 0.08 m | 20 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:braking_marker | [-300.0, -473.5] | solid | 0.71 | 0.08 m | 19 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:timing_gantry_post | [241.2, -269.8] | solid | 0.53 | 0.00 m | 47 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:timing_gantry_post | [61.8, -197.9] | solid | 0.53 | 0.00 m | 47 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:braking_marker | [350.0, -486.5] | solid | 0.73 | 0.08 m | 19 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:timing_gantry_post | [235.5, -278.0] | solid | 0.54 | 0.00 m | 46 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:braking_marker | [-350.0, -473.5] | solid | 0.74 | 0.08 m | 19 % | 0.08 m | 1 | fails IoU |
| sight scarecrow | solid:sight_scarecrow | [-228.6, -250.5] | solid | 0.75 | 0.12 m | 1 % | 0.04 m | 1 | fails IoU and gap |
| WB_plain + WB_plain_metal | sign:braking_marker | [-250.0, -473.5] | solid | 0.76 | 0.08 m | 18 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:braking_marker | [250.0, -486.5] | solid | 0.76 | 0.08 m | 18 % | 0.08 m | 1 | fails IoU |
| sight carved_stones | solid:sight_carved_stones | [96.6, 301.5] | solid | 0.79 | 0.12 m | 1 % | 0.04 m | 1 | fails IoU and gap |
| sight carved_stones | solid:sight_carved_stones | [102.8, 301.7] | solid | 0.80 | 0.12 m | 4 % | 0.08 m | 1 | fails IoU and gap |
| WB_plain_metal | solid | [-401.0, -394.1] | solid | 0.42 | 0.00 m | 58 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-422.0, -385.9] | solid | 0.42 | 0.00 m | 58 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-401.0, -274.1] | solid | 0.42 | 0.00 m | 58 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-422.0, -265.9] | solid | 0.42 | 0.00 m | 58 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-260.0, 412.5] | solid | 0.33 | 0.00 m | 67 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-203.5, 417.1] | solid | 0.33 | 0.00 m | 67 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-204.1, 416.6] | solid | 0.33 | 0.00 m | 67 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:info_board | [248.0, -255.0] | solid | 0.86 | 0.04 m | 13 % | 0.16 m | 1 | fails IoU |
| WB_plain_metal | solid | [-324.1, -351.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-324.1, -309.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-315.9, -372.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-315.9, -330.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-315.9, -288.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-444.1, -351.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-444.1, -309.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-435.9, -372.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-435.9, -330.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-435.9, -288.0] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-359.0, -394.1] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-338.0, -385.9] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-380.0, -385.9] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-359.0, -274.1] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-338.0, -265.9] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid | [-380.0, -265.9] | solid | 0.47 | 0.00 m | 53 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [-300.0, -486.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [0.0, -473.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [-200.0, -486.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [100.0, -473.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [200.0, -473.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [300.0, -473.5] | solid | 0.67 | 0.00 m | 33 % | 0.16 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-275.3, 482.7] | solid | 0.38 | 0.00 m | 62 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-140.1, 487.5] | solid | 0.38 | 0.00 m | 62 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-179.2, 482.5] | solid | 0.38 | 0.00 m | 62 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [-200.0, -473.5] | solid | 0.69 | 0.00 m | 31 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [200.0, -486.5] | solid | 0.69 | 0.00 m | 31 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [-100.0, -473.5] | solid | 0.70 | 0.00 m | 30 % | 0.16 m | 1 | fails IoU |
| WB_plain_metal | solid | [-481.8, -14.4] | solid | 0.40 | 0.00 m | 60 % | 0.04 m | 1 | fails IoU |
| sight well | solid:sight_well | [45.3, 99.3] | solid | 0.91 | 0.12 m | 0 % | 0.00 m | 1 | fails gap |
| WB_plain + WB_plain_metal | sign:distance | [-100.0, -486.5] | solid | 0.72 | 0.00 m | 28 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [0.0, -486.5] | solid | 0.72 | 0.00 m | 28 % | 0.16 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | sign:distance | [100.0, -486.5] | solid | 0.73 | 0.00 m | 27 % | 0.16 m | 1 | fails IoU |
| WB_plain | solid:gate_pillar | [-7.3, -40.5] | solid | 0.50 | 0.00 m | 50 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:gate_pillar | [7.3, -40.5] | solid | 0.50 | 0.00 m | 50 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-327.2, -386.0] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-326.1, -385.6] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-324.4, -383.9] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-324.0, -382.8] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-436.0, -382.8] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-435.6, -383.9] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-433.9, -385.6] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-432.8, -386.0] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-324.0, -277.2] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-324.4, -276.1] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-326.1, -274.4] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-327.2, -274.0] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-432.8, -274.0] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-433.9, -274.4] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-435.6, -276.1] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-436.0, -277.2] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-343.8, 424.8] | solid | 0.61 | 0.00 m | 39 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [322.6, -327.1] | solid | 0.63 | 0.00 m | 37 % | 0.08 m | 3 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-387.8, -58.4] | solid | 0.64 | 0.00 m | 36 % | 0.08 m | 3 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-122.9, 416.3] | solid | 0.64 | 0.00 m | 36 % | 0.08 m | 3 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [25.0, -78.6] | solid | 0.66 | 0.00 m | 34 % | 0.08 m | 3 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-316.0, -274.0] | solid | 0.56 | 0.00 m | 44 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-460.0, -487.4] | solid | 0.66 | 0.00 m | 34 % | 0.08 m | 3 | fails IoU |
| WB_plain_metal | sign:hairpin_chevrons | [-227.3, 482.7] | solid | 0.57 | 0.00 m | 43 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-445.7, -256.6] | solid | 0.69 | 0.00 m | 31 % | 0.08 m | 3 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-438.4, -245.7] | solid | 0.59 | 0.00 m | 41 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-383.6, -63.4] | solid | 0.60 | 0.00 m | 40 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-351.2, 418.9] | solid | 0.60 | 0.00 m | 40 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-325.2, -384.8] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 2 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-434.8, -384.8] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 2 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-325.2, -275.2] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 2 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-434.8, -275.2] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 2 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-317.2, -392.8] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-3.7, -10.0] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [60.9, -53.9] | solid | 0.62 | 0.00 m | 38 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-485.5, -15.0] | solid | 0.63 | 0.00 m | 37 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-493.4, -21.5] | solid | 0.64 | 0.00 m | 36 % | 0.04 m | 3 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-328.0, 380.4] | solid | 0.65 | 0.00 m | 35 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal |  | [-309.2, 390.7] | solid | 0.75 | 0.00 m | 25 % | 0.08 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-514.4, -3.4] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-392.8, -39.2] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-445.9, -246.5] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-376.4, -61.1] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-316.2, -391.0] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-323.5, -266.0] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-436.5, -266.0] | solid | 0.66 | 0.00 m | 34 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-435.8, -394.0] | solid | 0.67 | 0.00 m | 33 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-444.0, -270.2] | solid | 0.67 | 0.00 m | 33 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid | [-376.8, -273.9] | solid | 0.67 | 0.00 m | 33 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-338.2, 380.2] | solid | 0.67 | 0.00 m | 33 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [8.1, -20.1] | solid | 0.68 | 0.00 m | 32 % | 0.04 m | 3 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-319.0, -393.8] | solid | 0.68 | 0.00 m | 32 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-506.9, 2.4] | solid | 0.68 | 0.00 m | 32 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-109.8, 416.2] | solid | 0.68 | 0.00 m | 32 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid:challenge_board | [-294.3, 435.0] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 3 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-114.6, 410.2] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [5.8, -10.1] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-295.3, 446.0] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-304.7, 446.0] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-136.7, 450.0] | solid | 0.69 | 0.00 m | 31 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-487.4, -22.1] | solid | 0.70 | 0.00 m | 30 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-394.6, -46.3] | solid | 0.72 | 0.00 m | 28 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [98.8, -78.8] | solid | 0.83 | 0.00 m | 17 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-444.0, -386.5] | solid | 0.75 | 0.00 m | 25 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-370.0, -395.6] | solid | 0.85 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-392.0, -384.4] | solid | 0.85 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-370.0, -275.6] | solid | 0.85 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-392.0, -264.4] | solid | 0.85 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [98.8, -63.2] | solid | 0.85 | 0.00 m | 15 % | 0.08 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [-12.0, -41.9] | solid | 0.86 | 0.00 m | 14 % | 0.08 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-325.6, -340.0] | solid | 0.86 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-314.4, -318.0] | solid | 0.86 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-445.6, -340.0] | solid | 0.86 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-434.4, -318.0] | solid | 0.86 | 0.04 m | 2 % | 0.04 m | 1 | fails IoU |
| WB_plain_metal | solid:challenge_gantry_post | [-127.3, 450.0] | solid | 0.77 | 0.00 m | 23 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [-28.6, -77.3] | solid | 0.87 | 0.00 m | 13 % | 0.08 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [97.5, -78.8] | solid | 0.87 | 0.00 m | 13 % | 0.08 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [-28.6, -78.6] | solid | 0.83 | 0.00 m | 17 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [-12.0, -43.2] | solid | 0.85 | 0.00 m | 15 % | 0.04 m | 1 | fails IoU |
| WB_plain | solid:tyre_stack | [28.6, -41.4] | solid | 0.89 | 0.00 m | 11 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-325.6, -310.6] | solid | 0.89 | 0.00 m | 11 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-445.6, -310.6] | solid | 0.89 | 0.00 m | 11 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-314.4, -373.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-314.4, -289.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-434.4, -373.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-434.4, -289.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-399.4, -395.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-336.4, -384.4] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-420.4, -384.4] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-399.4, -275.6] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-336.4, -264.4] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| WB_plain + WB_plain_metal | solid | [-420.4, -264.4] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | fails IoU |
| sight sea_arch |  | [-627.3, -105.4] | drive-through | | | 100 % | | 0 | nothing felt |
| sight sea_arch |  | [-675.4, -101.5] | drive-through | | | 100 % | | 0 | nothing felt |
| sight swan_pond |  | [-118.0, -445.0] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal |  | [-328.9, 148.3] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal |  | [-327.6, 149.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal | sign:escape_lane | [-401.6, 240.7] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:escape_lane | [-400.8, 241.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal | sign:escape_lane | [-486.3, 262.7] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal | sign:escape_lane | [-485.7, 263.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal | sign:escape_lane | [-509.6, 452.7] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain_metal | sign:escape_lane | [-508.7, 452.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-260.2, 412.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-260.7, 412.5] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:gradient | [-200.3, 213.9] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-204.1, 416.8] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:hairpin_chevrons | [-226.9, 482.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:gradient | [-8.7, 321.5] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:gradient | [-29.7, 307.7] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:gradient | [5.9, -28.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | sign:gradient | [121.6, 188.9] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain + WB_plain_metal | prop:photocell_stand | [344.4, -285.0] | movable | | | 100 % | | 0 | movable |
| WB_plain + WB_plain_metal | prop:photocell_stand | [335.6, -285.0] | movable | | | 100 % | | 0 | movable |
| WB_plain | solid:challenge_gantry_post | [-514.4, -3.7] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:challenge_gantry_post | [-506.6, 2.4] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-384.5, 229.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-384.2, 216.8] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-329.9, 157.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-336.0, 165.5] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-342.1, 173.5] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-348.1, 181.4] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-354.2, 189.4] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-360.3, 197.3] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-366.3, 205.3] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-372.4, 213.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-378.4, 221.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-335.7, 153.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-341.7, 161.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-347.8, 169.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-353.9, 177.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-359.9, 185.0] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-366.0, 193.0] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-372.0, 200.9] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-378.1, 208.9] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-358.0, 183.3] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:panorama_board | [-300.0, 385.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:challenge_gantry_post | [-338.4, 380.1] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-324.6, 391.2] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:challenge_gantry_post | [-351.4, 418.8] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:tyre_stack | [-13.3, -40.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | wall:yard_fence | [-28.7, -40.6] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | solid:tyre_stack | [-13.3, -50.4] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain |  | [-28.7, -50.4] | drive-through | | | 100 % | | 0 | nothing felt |
| WB_plain | cone | [77.5, -201.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [93.7, -209.6] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [110.4, -216.4] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [127.3, -222.5] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [210.7, -255.9] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [226.0, -265.5] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [144.3, -228.4] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [161.4, -234.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [178.3, -240.4] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [194.8, -247.4] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [336.8, -292.3] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [331.2, -305.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [320.8, -316.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [307.3, -321.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [292.7, -321.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [279.2, -316.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [268.8, -305.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [263.2, -292.3] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [263.2, -277.7] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [268.8, -264.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [331.2, -264.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [336.8, -277.7] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [279.2, -253.8] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [292.7, -248.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [307.3, -248.2] | movable | | | 100 % | | 0 | movable |
| WB_plain | cone | [320.8, -253.8] | movable | | | 100 % | | 0 | movable |
| sight sheepfold | solid:sight_sheepfold | [-192.1, 453.6] | solid | 0.98 | 0.08 m | 1 % | 0.64 m | 3 | passes |
| sight high_cross | solid:sight_high_cross | [-35.7, 432.7] | solid | 0.94 | 0.00 m | 6 % | 0.08 m | 1 | passes |
| sight hut | solid:sight_hut | [-230.6, -3.6] | solid | 0.90 | 0.08 m | 9 % | 1.16 m | 1 | passes |
| WB_plain + WB_plain_metal | solid | [-382.6, -275.7] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | solid:panorama_board | [-299.5, 388.6] | solid | 0.90 | 0.04 m | 4 % | 0.04 m | 1 | passes |
| WB_plain + WB_plain_metal | solid:bench | [-298.2, 391.8] | solid | 0.94 | 0.00 m | 6 % | 0.04 m | 1 | passes |
| WB_plain_metal + WB_yk_concrete_box | solid:workshop | [-17.5, -48.4] | solid | 0.98 | 0.00 m | 2 % | 0.08 m | 2 | passes |
| WB_plain_metal | solid:tyre_stack | [-25.0, -73.5] | solid | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain_metal | wall:yard_fence | [1.5, -80.0] | solid | 1.00 | 0.00 m | 0 % | 0.00 m | 1 | passes |
| WB_plain + WB_plain_metal + WB_yk_concrete_box + WB_yk_glass | solid:workshop | [-21.0, -45.5] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_plain_metal + WB_yk_concrete_box | marking:turning_circle | [17.5, -45.4] | solid | 0.98 | 0.00 m | 2 % | 0.08 m | 2 | passes |
| WB_plain | solid:tyre_stack | [-27.3, -78.7] | solid | 0.93 | 0.04 m | 6 % | 0.04 m | 1 | passes |
| WB_plain | solid:tyre_stack | [-11.9, -47.8] | solid | 0.93 | 0.00 m | 7 % | 0.04 m | 1 | passes |
| WB_plain | solid:tyre_stack | [33.6, -78.5] | solid | 0.90 | 0.00 m | 10 % | 0.04 m | 1 | passes |
| WB_plain | solid:tyre_stack | [27.3, -41.5] | solid | 0.92 | 0.00 m | 8 % | 0.04 m | 1 | passes |
| WB_town_facade_0 | solid | [-356.0, -308.0] | solid | 0.98 | 0.00 m | 2 % | 0.08 m | 1 | passes |
| WB_town_facade_0 | solid | [-404.0, -352.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_town_facade_0 | solid | [-305.8, -291.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 | solid | [-307.1, -340.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 7 | passes |
| WB_town_facade_0 | solid | [-334.1, -403.4] | solid | 1.00 | 0.00 m | 0 % | 0.04 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 | solid | [-385.3, -403.9] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 8 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_3 | solid | [-403.3, -257.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 4 | passes |
| WB_town_facade_0 + WB_town_facade_2 + WB_town_facade_4 | solid | [-332.0, -330.1] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 6 | passes |
| WB_town_facade_0 | solid | [-427.8, -301.9] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_town_facade_0 + WB_town_facade_2 + WB_town_facade_4 | solid | [-428.2, -338.6] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 5 | passes |
| WB_town_facade_0 + WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 + WB_town_facade_4 | solid | [-380.3, -282.8] | solid | 1.00 | 0.00 m | 0 % | 0.08 m | 9 | passes |
| WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_4 | solid | [-453.7, -303.4] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 3 | passes |
| WB_town_facade_1 + WB_town_facade_3 + WB_town_facade_4 | solid | [-354.5, -256.3] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 5 | passes |
| WB_town_facade_1 + WB_town_facade_2 + WB_town_facade_3 + WB_town_facade_4 | solid | [-373.7, -377.7] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 7 | passes |
| WB_town_facade_2 | solid | [-380.0, -330.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_town_facade_3 | solid | [-352.0, -352.0] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |
| WB_town_facade_3 + WB_town_facade_4 | solid | [-453.5, -351.6] | solid | 1.00 | 0.00 m | 0 % | 0.08 m | 4 | passes |
| WB_town_facade_4 | solid | [-423.2, -377.6] | solid | 0.99 | 0.00 m | 1 % | 0.08 m | 1 | passes |

## Solids with nothing drawn

| solid | from | at | share with something drawn within 10 cm | felt area |
|---|---|---|---|---|
| box | solid:sight_ship_bow@z0 | [-515.7, -502.1] | 13 % | 295.62 m² |
| box | solid:sight_ship_stern@z0 | [258.7, -536.3] | 17 % | 250.0 m² |
| cylinder | solid:sight_lighthouse@z0 | [-441.0, 498.0] | 20 % | 173.25 m² |
| box | solid:sight_keep@z0 | [-285.0, 137.0] | 49 % | 165.05 m² |
| box | solid:sight_chapel@z0 | [380.0, 391.0] | 40 % | 129.0 m² |
| cylinder | solid:sight_windmill@z0 | [566.0, -489.0] | 39 % | 78.41 m² |
| box | solid:sight_whale@z0 | [42.7, -523.3] | 1 % | 42.59 m² |
| box | solid:sight_old_boat@z0 | [154.9, -495.6] | 32 % | 28.89 m² |
| box | solid:sight_headstones@z0 | [268.2, 418.7] | 28 % | 20.29 m² |
| box | solid:sight_dolmen@z0 | [109.8, 183.0] | 28 % | 18.0 m² |
| box | solid:sight_hives@z0 | [162.9, -3.1] | 48 % | 9.8 m² |
| box | solid:406@z9 | [-380.0, -275.3] | 40 % | 5.55 m² |
| cylinder | solid:sight_deer@z0 | [326.8, 81.3] | 50 % | 3.16 m² |
| cylinder | solid:ramp_sign_posts@z1 | [31.3, -77.5] | 23 % | 1.79 m² |
| cylinder | solid:sight_wind_thorn@z0 | [-134.9, 234.6] | 42 % | 1.25 m² |
| cylinder | solid:133@z4 | [-474.6, -21.5] | 0 % | 0.21 m² |
| cylinder | solid:134@z4 | [-437.7, -30.7] | 0 % | 0.21 m² |
| cylinder | solid:135@z4 | [-429.6, -32.8] | 0 % | 0.21 m² |
| cylinder | sign:escape_lane@z7 | [-509.1, 452.4] | 0 % | 0.0 m² |
| cylinder | sign:escape_lane@z7 | [-486.1, 263.2] | 0 % | 0.0 m² |
| cylinder | sign:escape_lane@z7 | [-401.3, 241.1] | 0 % | 0.0 m² |
