import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import { SCHEMA } from './schema';
import { bindSqlHandle } from './sql-session';
import { saveHoldingTankTransfer } from './queries';

let db: Database;

beforeAll(async () => {
  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.run(SCHEMA);
  bindSqlHandle(() => db as never);
  db.run(`INSERT INTO floor_plans (id, name) VALUES (1, 'Floor')`);
  db.run(`INSERT INTO floor_equipment (id, floor_plan_id, name, equipment_type, capacity_gal, status)
          VALUES (1, 1, 'Tank A', 'holding_tank', 500, 'in_use'),
                 (2, 1, 'Tank B', 'holding_tank', 500, 'empty')`);
  db.run(`INSERT INTO distillation_runs (id, batch_number, run_type, still_name, run_date, status)
          VALUES (1, 'D-1', 'rum', 'Still', '2026-11-01', 'complete')`);
  db.run(`INSERT INTO distillation_cuts (distillation_run_id, cut_type, start_time, volume_gal, abv, holding_tank_equipment_id)
          VALUES (1, 'hearts', '2026-11-01 10:00:00', 100, 60, 1)`);
});

describe('saveHoldingTankTransfer assignee', () => {
  it('requires an employee on the transfer', () => {
    expect(() => saveHoldingTankTransfer({
      source_tank_equipment_id: 1,
      dest_tank_equipment_id: 2,
      volume_gal: 5,
      abv: 40,
      transfer_date: '2026-12-01',
      notes: '',
      assigned_user_id: null,
      assigned_user_name: null,
    })).toThrow(/employee/i);
  });
});