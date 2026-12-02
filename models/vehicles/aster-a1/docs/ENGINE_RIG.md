# Engine and drivetrain rig

The model is built so the engine can be animated from one number: the **crank angle θ**, in degrees,
as a right-handed rotation about **+X** (glTF axes: X to the car's left, Y up, Z forward).
At θ = 0 every part sits in the pose exported in `model.glb`, with
cylinder 1 (the timing-chain end) at firing top dead centre.

Each moving part is its own node. Its origin is on the axis it turns or slides along, and its
motion is stored in the node's glTF `extras` (three.js puts them in `object.userData`).
Store each node's position, rotation and scale at load time, then each frame apply:

| `motion` | Extras | What to do |
|---|---|---|
| `rotate` | `shaft`, `axis`, `ratio` | Rotate about `axis` by `ratio ×` the angle of `shaft`, added to the rest rotation |
| `piston` | `phaseDeg`, `throw`, `rod` | Move along +Y by `s(phaseDeg + θ) − s(phaseDeg)` |
| `conrod` | same as piston | Same move as its piston, and set rotation.x to `β(phaseDeg + θ)` |
| `valve` | `axis`, `lift`, `peakDeg`, `halfDurationDeg` | Move along `axis` by `L(θ) − L(0)` |
| `spring` | as valve, plus `length` | Set scale.y to `(length − L(θ)) / length` |

`shaft` is `crank` (the crank angle θ), `input` (the gearbox input shaft, which the clutch can let
slip behind the crank) or `wheel` (the road wheels; positive rolls the car forwards). Apply the turn
in the parent's frame: `quaternion = turn(axis, angle) × restQuaternion`.

Lengths are in metres and angles in degrees:

```text
s(a) = throw·cos a + sqrt(rod² − (throw·sin a)²)       wrist pin height above the crank axis
β(a) = −asin(throw·sin a / rod)                        connecting rod angle about +X
d    = wrap((θ − peakDeg) / 2) to [−180, 180)          cam degrees from full lift
L(θ) = lift · (1 + cos(π·d / halfDurationDeg)) / 2     when |d| < halfDurationDeg, else 0
```

The cam lobes are built from the same `L(θ)`, so a valve stays in contact with its lobe at every
angle. A spring scales along its own local Y, which is the valve's axis.

## Ratios

| Part | Node | Ratio to its shaft |
|---|---|---|
| Crankshaft, crank pulley, flywheel and pressure plate | `Eng_Crankshaft`, `Eng_CrankPulley`, `Clutch_Flywheel`, `Clutch_PressurePlate` | 1 × crank |
| Both camshafts (21-tooth crank sprocket, 42-tooth cam sprockets) | `Eng_CamIntake`, `Eng_CamExhaust` | 0.5 × crank |
| Alternator, water pump and idler pulleys | `Bay_AlternatorPulley`, `Eng_WaterPumpPulley`, `Eng_IdlerPulley` | crank pulley radius ÷ pulley radius |
| Clutch disc, gearbox input shaft, 3-4 and 5 synchronisers | `Clutch_Disc`, `Trans_InputShaft`, `Trans_Synchro34`, `Trans_Synchro5` | 1 × input |
| Reverse idler | `Trans_ReverseIdler` | −0.9 × input |
| Output shaft and 1-2 synchroniser | `Trans_OutputShaft`, `Trans_Synchro12` | −final drive × wheel |
| Differential, drive shafts, wheels, brake discs and drums | `Trans_Differential`, `Trans_DriveShaft*`, wheel parts | 1 × wheel |

In gear, input = wheel × gear ratio × final drive (reverse: −3.11 × final drive). The drive view in
the app does all of this; its physics is in `src/sim/drivetrain.ts` and the posing in `src/scene/DriveRig.tsx`.

## Changing gear

Every gear pair is always in mesh, and each gear is its own node with a `gear` number (1 to 5, −1 for
reverse). 1st and 2nd turn freely on the output shaft, 3rd to 5th freely on the input shaft: a free gear
follows its partner on the other shaft until a synchroniser sleeve locks it, which is why those gears
carry `shaft` and `ratio` from the other shaft.

Sleeves (`Trans_Sleeve12`, `Trans_Sleeve34`, `Trans_Sleeve5`), their forks (`Trans_Fork*`) and the reverse
idler gear (`Trans_ReverseGear`) carry `slideAxis`, `slideGears` and `slideOffsets`: when the selected gear is
`slideGears[i]`, move the node `slideOffsets[i]` metres along `slideAxis` from where it was exported
(neutral); otherwise leave it there. The drive view slides them at 12 mm/s and lights the engaged gear
pair and sleeve green once the sleeve is fully across.

`Trans_Assembly` also carries `gearRatios` and `finalDrive`. The chain and the belt are single
static meshes: to show them moving, scroll a texture or swap in a chain that follows the path.

## Engine data

Inline three, firing order 1-3-2 (one cylinder every 240° of crank). Bore 75 mm, stroke 90.4 mm,
rods 140 mm. Two valves per side per cylinder, leaning 18° out from vertical, 8 mm lift, worked
directly by bucket tappets. Crank pin phases are 0°, 240° and 120° for cylinders 1 to 3.
All of it is illustrative: this is a fictional engine.

## Checking a change

`blender/build.py` is the single source. After editing it, rebuild and run `npm test`.
The test `every moving engine part carries its animation data` checks the counts, ratios and valve axes.
