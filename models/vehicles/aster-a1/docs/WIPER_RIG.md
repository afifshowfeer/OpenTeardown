# Wiper rig

One motor drives both windscreen wipers. Points are glTF axes (X to the car's left, Y up,
Z forward), metres. Everything sits parked in the exported model.

## Mechanism

Motor → worm on its shaft → worm wheel (50 : 1) → crank, which turns continuously →
connecting rod → lever on the driver's spindle, which can only rock (a crank-rocker four-bar
linkage) → tandem link → lever on the passenger's spindle. The tandem link is as long as the
spindles are apart and both levers are the same length, so the two spindles always turn by the
same angle. One turn of the crank is one wipe up and back, about 100°.

All shafts are parallel, at right angles to the glass, so the linkage moves in one plane.

## Data

`Wiper_Assembly` carries `wiperLinkage`, a JSON string:

| Key | Meaning |
|---|---|
| `origin`, `s`, `t`, `n` | The linkage plane: origin, unit vectors across the car and up the glass, and the spindles' axis (out of the glass) |
| `motor`, `driver`, `passenger` | Crank centre and the two spindles, as (s, t) |
| `crank`, `rod`, `lever` | Crank radius, connecting rod length, spindle lever length |
| `phiPark`, `thetaPark` | Crank angle where the spindles are at the bottom of their swing, and the lever angle there |
| `crankDepth`, `linkDepth` | Distance along `n` of the connecting rod and of the tandem link |
| `wormRatio` | Motor turns per crank turn |

Nodes carry `wiperMotion` in their `extras`:

| `wiperMotion` | Nodes | What to do |
|---|---|---|
| `crank` | `Wiper_Crank` | Rotate about `n` by the crank angle past park |
| `worm` | `Wiper_Worm` | Rotate about its `axis` by `wormRatio` × the crank angle |
| `spindle` | `Wiper_SpindleR`, `Wiper_SpindleL`, `Wiper_ArmR`, `Wiper_ArmL` | Rotate about `n` by the lever angle minus `thetaPark` |
| `rod`, `link` | `Wiper_ConnectingRod`, `Wiper_TandemLink` | Put the origin on the first ball joint and point local +X at the second |

The lever angle for a crank angle is where the circle of the lever's end meets the circle the
rod's far end can reach; of the two answers, the one nearest the last frame's.
`src/sim/wipers.ts` solves this and runs the motor and its park switch; `tests/wipers.test.ts`
checks the sweep, the link lengths and the switch.

## Switch

Low 45 and high 65 wipes a minute; intermittent waits 4 s at park between wipes. Switched off
mid-wipe, the motor runs on at low speed until the crank reaches park. Values are illustrative.
