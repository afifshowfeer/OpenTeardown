# Engine cooling rig

The engine's liquid cooling, and the heater it feeds. Points are glTF axes (X to the car's left,
Y up, Z forward), metres.

## The circuit

The water pump, on the accessory belt at the timing end, pushes coolant into the block. It runs
along both sides of the cylinders and through the head to the thermostat housing at the flywheel
end. From there it has three ways back to the pump:

- **Bypass**, inside the castings: while the thermostat is shut, nearly all the coolant takes it,
  so the engine warms up quickly and evenly and the radiator stays cold.
- **Radiator**: once the coolant passes 88 °C the thermostat's wax pellet melts and swells,
  pushing the valve off its seat. Coolant goes along the upper hose into the radiator's top tank,
  down through its tubes (handing its heat to the air), and back along the lower hose. The
  thermostat opens only as far as it takes to hold the engine near 90 °C; it is fully open by
  100 °C.
- **Heater core**, always: from the top of the thermostat housing, through the bulkhead, through
  the heater core behind the dashboard, and back to a tee on the lower hose.

Air goes through the radiator because of the car's speed; standing still, or when that is not
enough, the engine control unit runs the two fans above 99 °C and stops them below 94 °C. With
the air conditioning on they also run for its condenser, up to 80 km/h. The condenser sits in front
of the radiator and warms the air on its way in, so the radiator has less to cool with. The
expansion tank takes the coolant that swells out of the radiator's top tank as it warms; its
pressure cap holds the system at up to 1.1 bar, which raises the boiling point to about 125 °C.

## Data

`Bay_CoolantHoses` carries `coolRig`, a JSON string:

- `pipes`: each route as `{ role, points }`, a polyline in the direction of flow. Roles: `engine`
  (pump to the block and the three passages to the thermostat), `bypass`, `upper`, `radTop`,
  `radCore0`–`radCore2` (the tubes, top, middle and bottom thirds), `radBottom`, `lower`,
  `heaterFeed`, `heaterCore`, `heaterReturn`.
- `air`: straight paths through the grille, condenser and radiator, `side` `in` before the
  radiator and `out` after it.
- `pumpRatio`: water pump turns per crank turn.

Nodes carry `coolMotion` in their `extras`:

| `coolMotion` | Nodes | What to do |
|---|---|---|
| `fan` | `Bay_FanL`, `Bay_FanR` | Rotate about `axis` at the fan's speed (about 2500 rpm when on; at speed the passing air turns them a little) |
| `thermostat` | `Eng_ThermostatValve` | Move `travel × opening` along `axis` (0 shut, 1 fully open) |

The water pump's impeller (`Eng_WaterPumpImpeller`) and pulley keep `motion: rotate, shaft: crank`
from the drive rig, so they turn in the drive view too.

## Physics

`src/sim/cooling.ts`, run by `src/sim/climate.ts` together with the air conditioning
([AC_RIG.md](AC_RIG.md)); `tests/cooling.test.ts` and `tests/climate.test.ts` check it. Lumped heat
balances for the engine with
the coolant in it (30 kJ/K), the radiator (6 kJ/K) and the heater core (1.5 kJ/K), joined by the
coolant flows. The pump moves 0.42 kg/s per 1000 rpm; 25% goes through the heater core, up to 72%
through the radiator as the thermostat opens, and the rest takes the bypass. The wax lags the
coolant by about 15 s. The radiator's heat to the air uses its conductance (700 W/K at 1.5 kg/s of
air, rising with the air flow) and the air's heat capacity. The engine's heat into the coolant is
set by what the car is doing: 4 kW idling, 9 kW in town, 22 kW on the motorway, 36 kW towing uphill,
and as much again as the compressor takes with the air conditioning on (about as much of the fuel's
energy ends up in the coolant as in the crankshaft). The condenser's heat, the cabin's and the
compressor's together, warms the radiator's air by its flow and heat capacity: about 1.5 °C towing
uphill at 40 °C, where the engine then runs 4 °C hotter. Values are illustrative.
