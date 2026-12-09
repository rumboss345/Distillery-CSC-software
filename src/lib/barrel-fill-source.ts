import type { Barrel, BarrelFill } from '../types';

export type BarrelAlcoholSourceFill = Pick<
  BarrelFill,
  'volume_gal' | 'abv' | 'fill_date' | 'source_holding_tank_equipment_id' | 'notes'
>;

/** One line describing where spirit in a fill came from. */
export function barrelFillAlcoholSourceLabel(
  fill: BarrelAlcoholSourceFill,
  tankNameById: ReadonlyMap<number, string>,
): string {
  if (fill.source_holding_tank_equipment_id) {
    const name = tankNameById.get(fill.source_holding_tank_equipment_id) ?? 'Tank';
    return `${name} · ${fill.volume_gal.toFixed(1)} gal @ ${fill.abv.toFixed(1)}% ABV`;
  }
  const note = fill.notes?.trim();
  if (note) return `Manual fill · ${fill.volume_gal.toFixed(1)} gal @ ${fill.abv.toFixed(1)}% ABV (${note})`;
  return `Manual fill · ${fill.volume_gal.toFixed(1)} gal @ ${fill.abv.toFixed(1)}% ABV`;
}

/** Primary alcohol source on the barrel record (legacy run or last-known tank). */
export function barrelRecordAlcoholSourceLabel(
  barrel: Pick<Barrel, 'source_holding_tank_equipment_id' | 'source_run_id'>,
  tankName: string | undefined,
  runBatchNumber: string | undefined,
  fills?: readonly BarrelAlcoholSourceFill[],
  tankNameById?: ReadonlyMap<number, string>,
): string | null {
  if (barrel.source_holding_tank_equipment_id && tankName) {
    return tankName;
  }
  if (barrel.source_run_id && runBatchNumber) {
    return `Distillation ${runBatchNumber}`;
  }
  const latestWithTank = fills?.find((f) => f.source_holding_tank_equipment_id);
  if (latestWithTank?.source_holding_tank_equipment_id && tankNameById) {
    return tankNameById.get(latestWithTank.source_holding_tank_equipment_id) ?? 'Holding tank';
  }
  const latestManual = fills?.[0];
  if (latestManual && !latestManual.source_holding_tank_equipment_id) {
    return `Manual fill (${latestManual.abv.toFixed(1)}% ABV)`;
  }
  return null;
}