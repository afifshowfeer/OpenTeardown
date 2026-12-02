# Suspension rig

How the suspension view moves each wheel up and down, and what moves with it. Points are glTF axes
(X to the car's left, Y up, Z forward), metres. The body is held still and the wheels move, as if the
road pushed them.

## The layout

- **Front: MacPherson struts.** The strut body is clamped to the knuckle; its piston rod is bolted
  through the top mount to the strut tower. The lower control arm swings about its two bushes and
  holds the bottom of the knuckle at the ball joint. So the knuckle, strut body, hub, brake and wheel
  move as one: their bottom follows the ball joint round its arc, and their strut axis keeps pointing
  at the top mount. The coil spring sits between a seat on the strut body and the top mount.
- **Front anti-roll bar.** Its straight middle runs across the car; each end reaches forward to a drop
  link on the control arm. With both wheels up together the bar turns as one; with one up it twists.
- **Rear: twist beam.** Two trailing arms swing about bushes at their front ends, on one line across the
  car. They carry the wheel, hub and drum brake. The cross beam between them twists when the wheels
  move differently, so it is also the rear anti-roll bar. Springs sit between seats on the arms and the
  rear rails; the dampers between eyes on the arms and the wheelhouse roof.

## Data

`Suspension_Assembly` carries `suspRig`, a JSON string:

- `travel`: `bump` and `rebound`, metres at the wheel centre, to the stops.
- `corners`: `FL`, `FR`, `RL`, `RR`. Each has `wheel` (centre), `carried` (nodes that move rigidly
  with the wheel) and `spring` (`node`, fixed `top`, `seat` on the moving side).
  - `type: "strut"` adds `armPoint` and `armAxis` (the bush axis), `ballJoint`, `strutTop`, `arm` (the
    control arm node), `rod` (the damper's piston rod: `node`, `top`, `end` where it enters the body),
    `shaft` (drive shaft `node` and the `hub` point it reaches), `tieRod` (`node`, `inner`, `outer`)
    and `link` (where the anti-roll bar's drop link meets the arm).
  - `type: "trailing"` adds `pivot` and `axis` (the arm's bush axis) and `shock` (`body`, `rod`,
    lower `eye`, `top`).
- `antiRollBar`, `twistBeam`: `node`, a `point` on the bar's axis, the `axis`, and `straight`.

The spring, damper rod and rear shock nodes have their origins at their fixed tops (the rear shock
body at its lower eye), so they turn about the right point.

## Moving a corner

`src/sim/suspension.ts`; `tests/suspension.test.ts` checks it against the model.

1. Find the arm angle that puts the wheel centre `travel` above its rest height (bisection).
2. Strut: turn the ball joint about the arm's bush axis. The carried parts' rotation takes the old
   strut direction (ball joint to top mount) to the new one, and their move takes the old ball joint
   to the new one. Trailing arm: turn about the bush axis.
3. Apply that move to every `carried` node and to the spring's seat. The spring turns about its top to
   point at its seat and is scaled along its length; the damper's rod turns about its top to keep
   pointing along the strut; the rear shock body follows its eye and points at its top. Drive shaft
   and tie rod swing about their inner joints to reach the moved hub and steering arm.
4. The anti-roll bar's end turns about the bar's axis until its drop link is at the height the arm
   has taken it to. The bars are bent vertex by vertex: beyond ±`straight` each point turns with its
   side, and along the straight middle the turn is shared out linearly. That is the twist.

The scenarios (speed hump, pothole, corner, rough road) set each wheel's travel from a road profile at
10 km/h, front wheels first and the rear a wheelbase later.

Loads use illustrative rates: springs 30 N/mm front and 24 N/mm rear at the spring, scaled by the
motion ratio (spring movement per wheel movement, found numerically); the anti-roll bar 900 N·m/rad
and the twist beam 700 N·m/rad through their levers; dampers 1.4 kN·s/m in bump and 3.8 kN·s/m in
rebound. The tyre loads at rest are 3.45 kN front and 2.55 kN rear.
