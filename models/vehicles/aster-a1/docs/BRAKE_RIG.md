# Brake rig

Hydraulic brakes with ABS, driven from one number: the **pedal position** (0 up, 1 floored).
Points are glTF axes (X to the car's left, Y up, Z forward), metres. Everything sits with the
pedal up in the exported model.

## Path of the force

Pedal (4.1 : 1 lever) → pushrod → vacuum servo (×5) → tandem master cylinder (22.2 mm bore) →
two circuits, diagonally split (A: front left + rear right, B: front right + rear left) →
ABS module (2 inlets, 4 outlets, rear pressure limited above 30 bar) → single-piston floating
calipers (54 mm) at the front, leading/trailing drum shoes (19 mm wheel cylinders) at the rear.

## Nodes

Nodes carry `brakeMotion` in their glTF `extras`:

| `brakeMotion` | Nodes | What to do |
|---|---|---|
| `pedal` | `Brake_PedalArm` | Rotate by `pedal × maxAngle` about `axis` (parent frame), on top of the rest rotation |
| `pushrod` | `Brake_Pushrod` | Turn `clevis` about `pivot` and `axis` by the pedal angle; put the origin there and point local +X at `towards` |
| `piston` | `Brake_ServoPlate`, `Brake_PrimaryPiston`, `Brake_SecondaryPiston` | Move `ratio × travel` along `axis`, where travel is the pushrod's travel along its own line |
| `chamber` | `Brake_FluidA`, `Brake_FluidB` | Origin is the chamber's front end; move it `front × travel` along `axis` and scale local Z by `(length − travel × (rear − front)) / length` |
| `clamp` | pads, caliper pistons, caliper bodies, drum shoes | Move `travel × c` along `axis`, where c (0 to 1) is how far the running clearance has closed at that axle's pressure |

Road wheels, discs and drums keep their `motion: rotate, shaft: wheel` from the drive rig;
names starting `RL_`, `RR_` or `Drum_` turn with the rear wheel speed, `FL_` and `FR_` with the front.

`Brake_Lines` carries `brakePipes`, a JSON string: for each pipe its `circuit`, where its fluid
comes `from` (`mc` or `abs`), the `wheels` it feeds and its `points`, from source to brake. The app
draws the fluid inside each pipe coloured by pressure, with beads that move by the volume the
brakes downstream have taken, so the fluid moves only while the pressure changes.

The running clearance (`PAD_GAP`, 2.5 mm) is drawn about ten times its real size.

## Physics

`src/sim/braking.ts`; `tests/braking.test.ts` checks it. Pedal travel sets the master cylinder
pressure (free play, then take-up of the clearance at under 3 bar, then a steep rise to 120 bar).
Each axle's pressure follows through ABS, whose channel releases above 20 % slip, holds, and
builds again below 8 %. Tyre grip follows a simplified Pacejka curve (peak near 14 % slip, two
thirds of the peak when locked), with weight transfer to the front. Off the brake, the engine
holds the chosen speed. The figures are illustrative.
