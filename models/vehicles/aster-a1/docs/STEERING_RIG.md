# Steering rig

Rack-and-pinion steering, driven from one number: the **steering wheel angle α** in radians,
positive for a left turn (anticlockwise as the driver sees it), limited to ±1.5 turns.
Points are glTF axes (X to the car's left, Y up, Z forward), metres. Everything sits at α = 0
in the exported model.

Nodes carry `steerMotion` in their glTF `extras`:

| `steerMotion` | Nodes | What to do |
|---|---|---|
| `turn` | `Int_SteeringWheel`, `Steer_ColumnShaft`, `Steer_UpperShaft`, `Steer_LowerShaft`, `Steer_Pinion` | Rotate by `ratio × α` about `axis` (parent frame), on top of the rest rotation |
| `rack` | `Steer_RackBar` | Move `metresPerRadian × α` along `axis` |
| `knuckle` | `FL_SteerPivot`, `FR_SteerPivot`, `Susp_KnuckleL`, `Susp_KnuckleR` | Rotate about that side's kingpin by its wheel angle δ |
| `tierod` | `Steer_TieRodL`, `Steer_TieRodR` | Put the origin on the rack joint and point local +X at the steering arm's end |
| `hub` | `Trans_DriveShaftL`, `Trans_DriveShaftR` | Swing about the inner joint so the shaft still points at its hub (`hub`, turned about the kingpin) |

`Steering_Assembly` holds the geometry: for each side (`L`, `R`) `kingpinPoint`, `kingpinAxis`,
`armEnd` and `rackJoint`, plus `tieRodLength`; and `pinionRadius`, `maxTurns`, `wheelbase` and `track`.

The rack moves `−pinionRadius × α`. Each wheel angle δ is the one that keeps the tie rod its true
length: the steering arm end, turned by δ about the kingpin, must be `tieRodLength` from the rack
joint. `src/sim/steering.ts` solves this by Newton's method and `tests/steering.test.ts` checks it.

The steering arms are angled in, so the inner wheel turns more than the outer (Ackermann
geometry): 39° against 30° at full lock, a 10.3 m turning circle. The values are illustrative.
