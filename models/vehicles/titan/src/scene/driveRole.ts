import type { Object3D } from 'three'

/**
 * What the truck's test drive shows: the whole truck. The cab (shell, glass, doors, interior), the gearbox's and transfer
 * case's cases, the engine's block, the tanks, the ballast, the frame's rails and crossmembers, the side rails, the rack, the
 * spare wheel and the exhaust are casings: the system cameras (gearbox, engine, under) turn them see-through so the parts
 * inside can be watched while driving.
 */
const CASING = /^(Cab$|GearboxCase$|ClutchCover$|EngineBlock$|IntakeManifold$|AirCleaner$|SideRails$|Rack$|Catwalk$|FuelTankBrackets$|TransferCaseShell$|FuelTank|AirTanks$|BatteryBox$|Ballast$|CoolingPack$|Mudguard_|Steps_|Rail_[LR]$|Crossmembers$|SpareWheel$|SpareCarrier$|Silencer$|ExhaustPipe$)/

export function driveRole(object: Object3D | null): 'part' | 'casing' {
  for (let node = object; node; node = node.parent) if (CASING.test(node.name)) return 'casing'
  return 'part'
}
