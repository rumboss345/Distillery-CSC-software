import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import {
  getHoldingTankContents,
  holdingTankContentsLabel,
  saveDistillationRun,
  type DistillationTankSourceInput,
} from './queries';
import { SCHEMA } from './schema';
import { bindSqlHandle } from './sql-session';

let db: Database;

beforeAll(async () => {
  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.run(SCHEMA);
  bindSqlHandle(() => db as never);
  db.run(`INSERT INTO floor_plans (id, name) VALUES (1, 'Floor')`);
  db.run(`INSERT INTO floor_equipment (id, floor_plan_id, name, equipment_type, capacity_gal, status)
          VALUES (1, 1, 'LW A', 'holding_tank', 500, 'in_use'),
                 (2, 1, 'LW B', 'holding_tank', 500, 'in_use'),
                 (3, 1, 'Carl', 'pot_still', 500, 'in_use'),
                 (4, 1, 'Dummy Still', 'pot_still', 500, 'in_use')`);
  db.run(`INSERT INTO distillation_runs (id, batch_number, run_type, still_name, run_date, status, charge_volume_gal, charge_abv)
          VALUES (1, 'FILL-A', 'low_wines', 'Dummy Still', '2026-11-13', 'complete', 0, 0)`);
  db.run(`INSERT INTO distillation_cuts (distillation_run_id, cut_type, start_time, volume_gal, abv, holding_tank_equipment_id)
          VALUES (1, 'tails', '2026-11-13 08:00:00', 200, 60, 1)`);
  db.run(`INSERT INTO distillation_runs (id, batch_number, run_type, still_name, run_date, status, charge_volume_gal, charge_abv)
          VALUES (2, 'FILL-B', 'low_wines', 'Dummy Still', '2026-11-14', 'complete', 0, 0)`);
  db.run(`INSERT INTO distillation_cuts (distillation_run_id, cut_type, start_time, volume_gal, abv, holding_tank_equipment_id)
          VALUES (2, 'tails', '2026-11-14 07:00:00', 50, 70, 2)`);
});

describe('distillation tank charge commit on running', () => {
  it('deducts source volume at commit time so a later transfer is not blended into the charge', () => {
    expect(getHoldingTankContents(1).volume_gal).toBe(200);
    expect(getHoldingTankContents(2).volume_gal).toBe(50);

    const planned = {
      batch_number: 'D-TANK-COMMIT',
      run_type: 'low_wines' as const,
      source_mash_batch_id: null,
      source_fermenter_equipment_id: null,
      source_holding_tank_equipment_id: null,
      dest_holding_tank_equipment_id: null,
      still_name: 'Carl',
      run_date: '2026-11-14',
      charge_volume_gal: 0,
      charge_abv: null,
      status: 'planned' as const,
      assigned_user_id: 1,
      assigned_user_name: 'Test',
      notes: '',
      stillage_volume_gal: null,
      stillage_discarded: 0,
      stillage_holding_tank_equipment_id: null,
    };
    const runId = saveDistillationRun(planned);
    const sources: DistillationTankSourceInput[] = [{ tankId: 1, volumeGal: 150, abv: 60 }];
    saveDistillationRun(
      {
        ...planned,
        status: 'running',
        charge_volume_gal: 150,
        charge_abv: 60,
        source_holding_tank_equipment_id: 1,
      },
      runId,
      undefined,
      sources,
    );
    expect(getHoldingTankContents(1).volume_gal).toBeCloseTo(50, 1);
    expect(holdingTankContentsLabel(1)).toMatch(/Tails/i);

    db.run(`INSERT INTO holding_tank_transfers
              (spirit_type, source_tank_equipment_id, dest_tank_equipment_id, volume_gal, abv, transfer_date, created_at,
               assigned_user_id, assigned_user_name)
            VALUES ('low_wines', 2, 1, 30, 70, '2026-11-14', '2026-11-14 12:00:00', 1, 'Test')`);
    expect(getHoldingTankContents(1).volume_gal).toBeCloseTo(80, 1);
    const label = holdingTankContentsLabel(1) ?? '';
    expect(label).toMatch(/Tails/i);
    expect(label).not.toMatch(/70\.0% ABV/);
  });
});