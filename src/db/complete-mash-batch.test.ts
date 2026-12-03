import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import { SCHEMA } from './schema';
import { bindSqlHandle } from './sql-session';
import { addFermentationLog, completeMashBatch, getMashBatch } from './queries';

let db: Database;
let SQL: Awaited<ReturnType<typeof initSqlJs>>;

function seedWash() {
  db.run(`INSERT INTO floor_plans (id, name, width_ft, height_ft) VALUES (1, 'Floor', 100, 80)`);
  db.run(`INSERT INTO floor_equipment (id, floor_plan_id, name, equipment_type, capacity_gal, status)
          VALUES (3, 1, 'Fermenter #3', 'fermenter', 500, 'in_use')`);
  db.run(`INSERT INTO mash_batches (id, batch_number, recipe_name, grain_type, grain_lbs, water_gal, yeast_strain, yeast_lbs, start_date, status, assigned_user_name)
          VALUES (8, 'W-2026-008', 'Wash', '', 0, 400, '', 0, '2026-12-01', 'fermenting', 'Operator')`);
  db.run(`INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal, status)
          VALUES (8, 3, 400, 'fermenting')`);
}

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  db = new SQL.Database();
  db.run(SCHEMA);
  bindSqlHandle(() => db as never);
  seedWash();
});

describe('completeMashBatch', () => {
  it('marks the wash and fermenter complete when logs exist', () => {
    addFermentationLog({
      mash_batch_id: 8,
      floor_equipment_id: 3,
      brix: 4.5,
      temperature_f: 78,
      ph: null,
      notes: '',
      logged_at: '2026-12-02 10:00:00',
    });
    completeMashBatch(8);
    expect(getMashBatch(8)?.status).toBe('complete');
  });

  it('refuses when no fermentation log was recorded', () => {
    expect(() => completeMashBatch(8)).toThrow(/log/i);
  });
});