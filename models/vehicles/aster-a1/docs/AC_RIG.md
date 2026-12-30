# Climate rig: air conditioning and heater

A vapour-compression loop with R134a, and a heater core fed by the engine's coolant. Points are
glTF axes (X to the car's left, Y up, Z forward), metres.

## The loop

Compressor (belt-driven, electromagnetic clutch, swashplate with five pistons) → discharge line,
hot high-pressure gas → condenser in front of the radiator, where it gives up heat and turns
liquid → receiver-drier → liquid line along the left of the bay → expansion valve on the
bulkhead, where the pressure drops → evaporator in the heater box behind the dashboard, where it
boils and cools the air the blower pushes through → suction line, cool low-pressure gas, along
the right of the bay → back to the compressor.

The compressor's pulley is on the accessory belt (`BELT_CIRCLES` in `blender/build.py`),
low at the front of the engine; the idler sits low too so the belt still wraps it.

## The heater

Behind the evaporator sits the heater core, a small radiator that hot coolant from the engine
runs through all the time (the heater hoses go from the thermostat housing, through the bulkhead,
and back to the lower radiator hose). The temperature knob moves a sliding blend door: at full
cold it covers the core and the air goes over it; at full hot it uncovers the core and closes the
way over, so all the air goes through. Between the two the streams mix before the vents. With
A/C and heat together the air is cooled (and dried) first, then warmed: how a car demists.

## Data

`AC_Assembly` carries `acRig`, a JSON string: `pipes` (sections `discharge`, `condenser`,
`liquid`, `evaporator`, `suction`, each a polyline in the direction of flow), `air` (streams
through the heater box, each with a `side`: `in` before the evaporator, `cooled` through it,
then `over` the heater core or `through` it, and `out` from where they mix to the vents) and
`pulleyRatio`. The heater's coolant routes (`heaterFeed`, `heaterCore`, `heaterReturn`) are in the
cooling rig's data, see [COOLING_RIG.md](COOLING_RIG.md).

Nodes carry `acMotion` in their `extras`:

| `acMotion` | Nodes | What to do |
|---|---|---|
| `pulley` | `AC_Pulley` | Rotate about `axis` by the crank angle × the pulley ratio, always |
| `shaft` | `AC_Swashplate` | Rotate about `axis` by the shaft angle (turning only while the clutch holds it) |
| `clutch` | `AC_ClutchPlate` | As `shaft`, and slide `travel` along `axis` onto the pulley when the clutch is energised |
| `piston` | `AC_Piston1`–`5` | Move `−amplitude × cos(phase − shaft angle)` along `axis` |
| `blower` | `AC_Blower` | Rotate about `axis` at the blower's speed |
| `blend` | `AC_BlendDoor` | Slide `travel × blend` along `axis` (0 full cold, 1 full hot); a motor moves it at a finite speed |

Belt pulleys keep their `motion: rotate, shaft: crank` from the drive rig.

## Physics

`src/sim/aircon.ts` (the refrigerant and the air), `src/sim/cooling.ts` (the coolant),
`src/sim/beltEngine.ts` (the engine that turns the belt) and `src/sim/climate.ts`, which steps them
together: the heater core's heat comes out of the coolant, the condenser's goes into the radiator's
air, and the compressor's power comes from the crankshaft. `tests/aircon.test.ts`,
`tests/climate.test.ts` and `tests/cooling.test.ts` check them. Lumped heat balances: the
evaporator (seconds), the condenser and the cabin (minutes). Pressures follow R134a's saturation
curve at the condenser and evaporator temperatures while the compressor runs, and even out when it
stops. A thermostat drops the clutch at 1 °C at the evaporator and pulls it in again at 4 °C; a
pressure switch stops the compressor above 28 bar. The air leaving the heater core gets 65% of
the way to the core's temperature. The engine starts cold, at the outside temperature, so the
heater blows cold until the engine warms up. Values are illustrative.

The engine is the Engine view's (`drivetrain.ts`: its torque, friction and inertia), out of gear and
held at the speed chosen. The compressor's drag, its power over the crankshaft's speed (about 14 N·m
at idle), lands on it as the clutch pulls in: the revs fall by some 60 rpm, the throttle opens and
catches them, and the control works off what is left within a few seconds; when the clutch lets go
they flare up for a moment. The engine and the clutch run in real time, whatever clock the
temperatures run on. The control unit keeps the clutch open until the engine runs by itself.
