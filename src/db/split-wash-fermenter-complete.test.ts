import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import initSqlJs, { type Database } from 'sql.js';
import { SCHEMA } from './schema';
import { bindSqlHandle } from './sql-session';
import {
  getFermenterWashSourceFermenters,
  getMashFermenterAssignments,
  saveDistillationRun,
} from './queries';

let db: Database;
let SQL: Awaited<ReturnType<typeof initSqlJs>>;

function assignmentStatus(mashBatchId: number, equipmentId: number): string | undefined {
  return getMashFermenterAssignments(mashBatchId).find((a) => a.floor_equipment_id === equipmentId)?.status;
}

beforeAll(async () => {
  SQL = await initSqlJs();
});

beforeEach(() => {
  db = new SQL.Database();
  db.run(SCHEMA);
  bindSqlHandle(() => db as never);
  db.run(`INSERT INTO floor_plans (id, name, width_ft, height_ft) VALUES (1, 'Floor', 100, 80)`);
  db.run(`INSERT INTO floor_equipment (id, floor_plan_id, name, equipment_type, capacity_gal, status)
          VALUES (11, 1, 'Fermenter 1', 'fermenter', 600, 'in_use'),
                 (12, 1, 'Fermenter 2', 'fermenter', 600, 'in_use'),
                 (20, 1, 'Strip Still', 'pot_still', 500, 'empty'),
                 (21, 1, 'Spirit Still', 'pot_still', 500, 'empty')`);
  db.run(`INSERT INTO mash_batches (id, batch_number, recipe_name, grain_type, grain_lbs, water_gal, start_date, status)
          VALUES (1, 'W-SPLIT', 'Molasses', 'molasses', 100, 800, '2026-12-01', 'fermenting')`);
  db.run(`INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal, status)
          VALUES (1, 11, 400, 'fermenting'),
                 (1, 12, 400, 'fermenting')`);
});

describe('split wash distillation', () => {
  it('keeps the second fermenter fermenting when the first is charged on a wash run', () => {
    saveDistillationRun({
      batch_number: 'D-SPLIT-1',
      run_type: 'wash',
      source_mash_batch_id: 1,
      source_fermenter_equipment_id: 11,
      source_holding_tank_equipment_id: null,
      dest_holding_tank_equipment_id: null,
      still_name: 'Strip Still',
      run_date: '2026-12-10',
      charge_volume_gal: 400,
      charge_abv: 9,
      proof_spirit_gal: null,
      proof_spirit_abv: null,
      proof_water_gal: 0,
      proof_place: null,
      stillage_volume_gal: null,
      stillage_discarded: 0,
      stillage_holding_tank_equipment_id: null,
      status: 'running',
      assigned_user_id: null,
      assigned_user_name: 'Operator',
      notes: '',
      gin_recipe_id: null,
      gin_recipe_name: '',
    });

    expect(getMashFermenterAssignments(1).find((a) => a.floor_equipment_id === 11)).toBeUndefined();
    const fermenter2 = getMashFermenterAssignments(1).find((a) => a.floor_equipment_id === 12);
    expect(fermenter2?.volume_gal).toBeCloseTo(400, 1);
    expect(assignmentStatus(1, 12)).toBe('fermenting');
  });

  it('lists the second fermenter in the distillation source picker after the first is charged', () => {
    saveDistillationRun({
      batch_number: 'D-SPLIT-1',
      run_type: 'wash',
      source_mash_batch_id: 1,
      source_fermenter_equipment_id: 11,
      source_holding_tank_equipment_id: null,
      dest_holding_tank_equipment_id: null,
      still_name: 'Strip Still',
      run_date: '2026-12-10',
      charge_volume_gal: 400,
      charge_abv: 9,
      proof_spirit_gal: null,
      proof_spirit_abv: null,
      proof_water_gal: 0,
      proof_place: null,
      stillage_volume_gal: null,
      stillage_discarded: 0,
      stillage_holding_tank_equipment_id: null,
      status: 'running',
      assigned_user_id: null,
      assigned_user_name: 'Operator',
      notes: '',
      gin_recipe_id: null,
      gin_recipe_name: '',
    });

    const sources = getFermenterWashSourceFermenters();
    expect(sources.map((row) => row.floor_equipment_id)).toEqual([12]);
  });

  it('allows a second low wine run from the sibling fermenter after the first is charged', () => {
    saveDistillationRun({
      batch_number: 'D-SPLIT-1',
      run_type: 'wash',
      source_mash_batch_id: 1,
      source_fermenter_equipment_id: 11,
      source_holding_tank_equipment_id: null,
      dest_holding_tank_equipment_id: null,
      still_name: 'Strip Still',
      run_date: '2026-12-10',
      charge_volume_gal: 400,
      charge_abv: 9,
      proof_spirit_gal: null,
      proof_spirit_abv: null,
      proof_water_gal: 0,
      proof_place: null,
      stillage_volume_gal: null,
      stillage_discarded: 0,
      stillage_holding_tank_equipment_id: null,
      status: 'running',
      assigned_user_id: null,
      assigned_user_name: 'Operator',
      notes: '',
      gin_recipe_id: null,
      gin_recipe_name: '',
    });

    expect(getMashFermenterAssignments(1).some((row) => row.floor_equipment_id === 12)).toBe(true);

    saveDistillationRun({
      batch_number: 'D-SPLIT-2',
      run_type: 'wash',
      source_mash_batch_id: 1,
      source_fermenter_equipment_id: 12,
      source_holding_tank_equipment_id: null,
      dest_holding_tank_equipment_id: null,
      still_name: 'Spirit Still',
      run_date: '2026-12-11',
      charge_volume_gal: 400,
      charge_abv: 9,
      proof_spirit_gal: null,
      proof_spirit_abv: null,
      proof_water_gal: 0,
      proof_place: null,
      stillage_volume_gal: null,
      stillage_discarded: 0,
      stillage_holding_tank_equipment_id: null,
      status: 'running',
      assigned_user_id: null,
      assigned_user_name: 'Operator',
      notes: '',
      gin_recipe_id: null,
      gin_recipe_name: '',
    });

    expect(getMashFermenterAssignments(1)).toHaveLength(0);
  });
});