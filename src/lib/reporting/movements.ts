import { queryAll } from '../../db/sql-session';
import { compareStoredDatesDesc } from '../date-input';
import { runTypeLabel } from '../distillation-run-types';
import { laaGalFromVolumeAbv } from './alcohol-units';
import { eventInReportRange, type ReportDateRange } from './period';

export type LiquidMovementType =
  | 'distillation_cut'
  | 'still_charge'
  | 'tank_transfer'
  | 'tank_dilution'
  | 'blend_output'
  | 'blend_draw'
  | 'bottling'
  | 'bottling_planned'
  | 'bottling_return'
  | 'barrel_fill'
  | 'stillage'
  | 'tank_volume_set';

export interface LiquidMovementRow {
  row_key: string;
  occurred_at: string;
  movement_type: LiquidMovementType;
  source_label: string;
  dest_label: string;
  /** Tank or vessel the liquid left. Null for a still, blend, barrel, bottling line, or water. */
  source_tank_id: number | null;
  /** Tank or vessel the liquid went into. Null when it left the tanks. */
  dest_tank_id: number | null;
  /** Volume sets only: the tank reading before it was set. */
  book_volume_gal?: number;
  book_abv?: number;
  product_liquid: string;
  batch_ref: string;
  volume_gal: number;
  abv: number;
  laa_gal: number;
  user_label: string;
  reference: string;
  notes: string;
}

const BLEND_LEDGER = "('executed', 'bottled', 'blended')";
/** Planned runs have not touched any tank yet. */
const RUN_LEDGER = "('running', 'complete')";

/** Charge commits to the still when the run starts; otherwise use the first cut that day. */
const CHARGE_OCCURRED_AT_SQL = `
  COALESCE(
    r.charge_committed_at,
    (SELECT MIN(c.start_time) FROM distillation_cuts c
     WHERE c.distillation_run_id = r.id
       AND c.start_time IS NOT NULL
       AND substr(c.start_time, 1, 10) = substr(r.run_date, 1, 10)),
    r.run_date
  )
`;

export interface LiquidMovementOptions {
  /**
   * Planned bottlings hold their tank gallons in the tank ledger before they
   * run. Include them when balancing a tank's history.
   */
  includePlannedBottlings?: boolean;
}

export function buildLiquidMovements(
  range: ReportDateRange,
  options: LiquidMovementOptions = {},
): LiquidMovementRow[] {
  const rows: LiquidMovementRow[] = [];

  const cuts = queryAll<{
    id: number;
    occurred_at: string;
    cut_type: string;
    volume_gal: number;
    abv: number;
    batch_number: string;
    still_name: string;
    tank_name: string | null;
    tank_id: number | null;
    run_type: string;
    operator: string;
  }>(`
    SELECT c.id, c.start_time as occurred_at, c.cut_type, c.volume_gal, c.abv,
           r.batch_number, r.still_name, fe.name as tank_name, c.holding_tank_equipment_id as tank_id,
           r.run_type, r.assigned_user_name as operator
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    LEFT JOIN floor_equipment fe ON fe.id = c.holding_tank_equipment_id
    WHERE c.volume_gal > 0
      AND r.status IN ${RUN_LEDGER}
  `);
  for (const c of cuts) {
    if (!eventInReportRange(c.occurred_at, range)) continue;
    rows.push({
      row_key: `cut:${c.id}`,
      occurred_at: c.occurred_at,
      movement_type: 'distillation_cut',
      source_label: c.still_name,
      dest_label: c.tank_name ?? (c.cut_type === 'heads' ? 'Discarded' : '—'),
      source_tank_id: null,
      dest_tank_id: c.tank_name ? c.tank_id : null,
      product_liquid: cutLiquidLabel(c.run_type, c.cut_type),
      batch_ref: c.batch_number,
      volume_gal: c.volume_gal,
      abv: c.abv,
      laa_gal: laaGalFromVolumeAbv(c.volume_gal, c.abv),
      user_label: c.operator || '—',
      reference: `Cut ${c.id}`,
      notes: '',
    });
  }

  const charges = queryAll<{
    id: number;
    run_date: string;
    batch_number: string;
    still_name: string;
    tank_name: string | null;
    charge_volume_gal: number;
    charge_abv: number | null;
    proof_water_gal: number | null;
    proof_spirit_gal: number | null;
    proof_spirit_abv: number | null;
    proof_place: string | null;
    operator: string;
    tank_id: number;
  }>(`
    SELECT r.id, ${CHARGE_OCCURRED_AT_SQL} as run_date, r.batch_number, r.still_name, src.name as tank_name,
           r.source_holding_tank_equipment_id as tank_id, r.charge_volume_gal, r.charge_abv, r.proof_water_gal, r.proof_spirit_gal,
           r.proof_spirit_abv, r.proof_place, r.assigned_user_name as operator
    FROM distillation_runs r
    LEFT JOIN floor_equipment src ON src.id = r.source_holding_tank_equipment_id
    WHERE r.source_holding_tank_equipment_id IS NOT NULL AND r.charge_volume_gal > 0
      AND r.status IN ${RUN_LEDGER}
      AND NOT EXISTS (
        SELECT 1 FROM distillation_run_tank_sources s WHERE s.distillation_run_id = r.id
      )
  `);
  const splitCharges = queryAll<{
    id: number;
    source_id: number;
    run_date: string;
    batch_number: string;
    still_name: string;
    tank_name: string | null;
    volume_gal: number;
    abv: number;
    charge_abv: number | null;
    proof_water_gal: number | null;
    proof_place: string | null;
    operator: string;
    tank_id: number;
  }>(`
    SELECT r.id, s.id as source_id, ${CHARGE_OCCURRED_AT_SQL} as run_date, r.batch_number, r.still_name, src.name as tank_name,
           s.holding_tank_equipment_id as tank_id,
           s.volume_gal, s.abv, r.charge_abv, r.proof_water_gal, r.proof_place,
           r.assigned_user_name as operator
    FROM distillation_run_tank_sources s
    JOIN distillation_runs r ON r.id = s.distillation_run_id
    JOIN floor_equipment src ON src.id = s.holding_tank_equipment_id
    WHERE s.volume_gal > 0
      AND r.status IN ${RUN_LEDGER}
  `);
  for (const r of splitCharges) {
    if (!eventInReportRange(r.run_date, range)) continue;
    const proofed = (r.proof_water_gal ?? 0) > 0.001;
    const proofNote = proofed
      ? `Proofed to ${r.charge_abv?.toFixed(1) ?? '—'}% ABV with ${r.proof_water_gal!.toFixed(1)} gal water ${r.proof_place === 'before_still' ? 'before the still' : 'in the still'}`
      : '';
    rows.push({
      row_key: `charge:${r.id}:${r.source_id}`,
      occurred_at: r.run_date,
      movement_type: 'still_charge',
      source_label: r.tank_name ?? 'Tank',
      dest_label: r.still_name,
      source_tank_id: r.tank_id,
      dest_tank_id: null,
      product_liquid: 'Still charge',
      batch_ref: r.batch_number,
      volume_gal: r.volume_gal,
      abv: r.abv,
      laa_gal: laaGalFromVolumeAbv(r.volume_gal, r.abv),
      user_label: r.operator || '—',
      reference: `Run ${r.id}`,
      notes: proofNote,
    });
  }
  for (const r of charges) {
    if (!eventInReportRange(r.run_date, range)) continue;
    const proofed = (r.proof_water_gal ?? 0) > 0.001 && r.proof_spirit_gal != null;
    const volume = proofed ? r.proof_spirit_gal! : r.charge_volume_gal;
    const abv = proofed ? (r.proof_spirit_abv ?? 0) : (r.charge_abv ?? 0);
    const proofNote = proofed
      ? `Proofed to ${r.charge_abv?.toFixed(1) ?? '—'}% ABV with ${r.proof_water_gal!.toFixed(1)} gal water ${r.proof_place === 'before_still' ? 'before the still' : 'in the still'}`
      : '';
    rows.push({
      row_key: `charge:${r.id}`,
      occurred_at: r.run_date,
      movement_type: 'still_charge',
      source_label: r.tank_name ?? 'Tank',
      dest_label: r.still_name,
      source_tank_id: r.tank_id,
      dest_tank_id: null,
      product_liquid: 'Still charge',
      batch_ref: r.batch_number,
      volume_gal: volume,
      abv,
      laa_gal: laaGalFromVolumeAbv(volume, abv),
      user_label: r.operator || '—',
      reference: `Run ${r.id}`,
      notes: proofNote,
    });
  }

  const transfers = queryAll<{
    id: number;
    occurred_at: string;
    spirit_type: string;
    volume_gal: number;
    abv: number;
    source_name: string;
    dest_name: string | null;
    source_id: number;
    dest_id: number | null;
    liquid_label: string;
    notes: string;
    assigned_user_name: string;
  }>(`
    SELECT t.id, COALESCE(t.created_at, t.transfer_date) as occurred_at, t.spirit_type,
           t.volume_gal, t.abv, src.name as source_name, dest.name as dest_name,
           t.source_tank_equipment_id as source_id, t.dest_tank_equipment_id as dest_id,
           COALESCE(t.liquid_label, '') as liquid_label, COALESCE(t.notes, '') as notes,
           COALESCE(t.assigned_user_name, '') as assigned_user_name
    FROM holding_tank_transfers t
    JOIN floor_equipment src ON src.id = t.source_tank_equipment_id
    LEFT JOIN floor_equipment dest ON dest.id = t.dest_tank_equipment_id
    WHERE t.volume_gal > 0
  `);
  for (const t of transfers) {
    if (!eventInReportRange(t.occurred_at, range)) continue;
    rows.push({
      row_key: `transfer:${t.id}`,
      occurred_at: t.occurred_at,
      movement_type: 'tank_transfer',
      source_label: t.source_name,
      dest_label: t.dest_name ?? 'Discarded',
      source_tank_id: t.source_id,
      dest_tank_id: t.dest_id,
      product_liquid: t.liquid_label.trim() || TRANSFER_SPIRIT_LABELS[t.spirit_type] || 'Tank transfer',
      batch_ref: '',
      volume_gal: t.volume_gal,
      abv: t.abv,
      laa_gal: laaGalFromVolumeAbv(t.volume_gal, t.abv),
      user_label: t.assigned_user_name.trim() || '—',
      reference: `Transfer ${t.id}`,
      notes: t.notes.trim(),
    });
  }

  const blendOut = queryAll<{
    id: number;
    occurred_at: string;
    batch_number: string;
    product_name: string;
    volume_gal: number;
    abv: number;
    tank_name: string | null;
    tank_id: number | null;
    operator: string;
    status: string;
  }>(`
    SELECT b.id, COALESCE(b.executed_at, b.created_at) as occurred_at, b.batch_number,
           b.product_name, b.final_volume_gal as volume_gal, b.final_abv as abv,
           out_fe.name as tank_name, out_fe.id as tank_id, b.assigned_user_name as operator, b.status
    FROM blend_products b
    LEFT JOIN floor_equipment out_fe ON out_fe.id = b.output_holding_tank_equipment_id
    WHERE b.status IN ${BLEND_LEDGER} AND b.final_volume_gal > 0
  `);
  for (const b of blendOut) {
    if (!eventInReportRange(b.occurred_at, range)) continue;
    rows.push({
      row_key: `blend_out:${b.id}`,
      occurred_at: b.occurred_at,
      movement_type: 'blend_output',
      source_label: `Blend ${b.batch_number}`,
      dest_label: b.tank_name ?? 'Output tank',
      source_tank_id: null,
      dest_tank_id: b.tank_id,
      product_liquid: b.product_name,
      batch_ref: b.batch_number,
      volume_gal: b.volume_gal,
      abv: b.abv,
      laa_gal: laaGalFromVolumeAbv(b.volume_gal, b.abv),
      user_label: b.operator || '—',
      reference: `Blend ${b.id}`,
      notes: b.status !== 'executed' ? `Status: ${b.status}` : '',
    });
  }

  const blendDraws = queryAll<{
    id: number;
    blend_id: number;
    occurred_at: string;
    batch_number: string;
    product_name: string;
    volume_gal: number;
    abv: number;
    source_label: string;
    tank_id: number | null;
    operator: string;
  }>(`
    SELECT bss.id, b.id as blend_id, fe.id as tank_id, COALESCE(b.executed_at, b.blend_date) as occurred_at,
           b.batch_number, b.product_name, bss.volume_gal, bss.abv,
           COALESCE(fe.name, bar.barrel_number, 'Source') as source_label,
           b.assigned_user_name as operator
    FROM blend_spirit_sources bss
    JOIN blend_products b ON b.id = bss.blend_product_id
    LEFT JOIN floor_equipment fe ON fe.id = bss.holding_tank_equipment_id
    LEFT JOIN barrels bar ON bar.id = bss.barrel_id
    WHERE b.status IN ${BLEND_LEDGER} AND bss.volume_gal > 0
    UNION ALL
    SELECT -b.id as id, b.id as blend_id, fe.id as tank_id, COALESCE(b.executed_at, b.blend_date) as occurred_at,
           b.batch_number, b.product_name, b.base_spirit_volume_gal as volume_gal, b.base_spirit_abv as abv,
           COALESCE(fe.name, 'Source') as source_label,
           b.assigned_user_name as operator
    FROM blend_products b
    JOIN floor_equipment fe ON fe.id = b.source_holding_tank_equipment_id
    WHERE b.status IN ${BLEND_LEDGER}
      AND b.base_spirit_volume_gal > 0
      AND NOT EXISTS (SELECT 1 FROM blend_spirit_sources bss WHERE bss.blend_product_id = b.id)
  `);
  for (const d of blendDraws) {
    if (!eventInReportRange(d.occurred_at, range)) continue;
    rows.push({
      row_key: d.id < 0 ? `blend_base:${d.blend_id}` : `blend_draw:${d.id}`,
      occurred_at: d.occurred_at,
      movement_type: 'blend_draw',
      source_label: d.source_label,
      dest_label: `Blend ${d.batch_number}`,
      source_tank_id: d.tank_id,
      dest_tank_id: null,
      product_liquid: d.product_name,
      batch_ref: d.batch_number,
      volume_gal: d.volume_gal,
      abv: d.abv,
      laa_gal: laaGalFromVolumeAbv(d.volume_gal, d.abv),
      user_label: d.operator || '—',
      reference: d.id < 0 ? `Blend ${d.blend_id}` : `Blend source ${d.id}`,
      notes: '',
    });
  }

  const bottlings = queryAll<{
    id: number;
    bottling_date: string;
    batch_number: string;
    product_name: string;
    source_volume_gal: number | null;
    final_abv: number;
    source_abv: number | null;
    tank_name: string | null;
    tank_id: number;
    variance_changed_by: string | null;
    status: string | null;
    created_at: string | null;
  }>(`
    SELECT br.id, br.bottling_date, br.created_at, br.batch_number, br.product_name,
           br.source_volume_gal, br.final_abv, br.source_abv, fe.name as tank_name,
           br.source_holding_tank_equipment_id as tank_id, br.variance_changed_by, br.status
    FROM bottling_runs br
    LEFT JOIN floor_equipment fe ON fe.id = br.source_holding_tank_equipment_id
    WHERE br.source_holding_tank_equipment_id IS NOT NULL AND br.source_volume_gal > 0
  `);
  for (const b of bottlings) {
    const planned = (b.status ?? 'complete') === 'planned';
    if (planned && !options.includePlannedBottlings) continue;
    const occurredAt = planned ? (b.created_at || b.bottling_date) : b.bottling_date;
    if (!eventInReportRange(occurredAt, range)) continue;
    const vol = b.source_volume_gal ?? 0;
    rows.push({
      row_key: `bottle:${b.id}`,
      occurred_at: occurredAt,
      movement_type: planned ? 'bottling_planned' : 'bottling',
      source_label: b.tank_name ?? 'Tank',
      dest_label: `Bottling ${b.batch_number}`.trim(),
      source_tank_id: b.tank_id,
      dest_tank_id: null,
      product_liquid: b.product_name,
      batch_ref: b.batch_number,
      volume_gal: vol,
      abv: b.source_abv ?? b.final_abv,
      laa_gal: laaGalFromVolumeAbv(vol, b.source_abv ?? b.final_abv),
      user_label: b.variance_changed_by?.trim() || '—',
      reference: `Bottling ${b.id}`,
      notes: planned
        ? `Planned bottling for ${b.bottling_date}: these gallons are held for it and no longer show as available in the tank`
        : '',
    });
  }

  const barrelFills = queryAll<{
    id: number;
    fill_date: string;
    volume_gal: number;
    abv: number;
    tank_name: string;
    tank_id: number;
    barrel_number: string;
  }>(`
    SELECT bf.id, bf.fill_date, bf.volume_gal, bf.abv, fe.name as tank_name,
           bf.source_holding_tank_equipment_id as tank_id, b.barrel_number
    FROM barrel_fills bf
    JOIN floor_equipment fe ON fe.id = bf.source_holding_tank_equipment_id
    JOIN barrels b ON b.id = bf.barrel_id
    WHERE bf.volume_gal > 0
  `);
  for (const f of barrelFills) {
    if (!eventInReportRange(f.fill_date, range)) continue;
    rows.push({
      row_key: `barrel_fill:${f.id}`,
      occurred_at: f.fill_date,
      movement_type: 'barrel_fill',
      source_label: f.tank_name,
      dest_label: `Barrel ${f.barrel_number}`,
      source_tank_id: f.tank_id,
      dest_tank_id: null,
      product_liquid: 'Barrel fill',
      batch_ref: f.barrel_number,
      volume_gal: f.volume_gal,
      abv: f.abv,
      laa_gal: laaGalFromVolumeAbv(f.volume_gal, f.abv),
      user_label: '—',
      reference: `Barrel fill ${f.id}`,
      notes: '',
    });
  }

  const dilutions = queryAll<{
    id: number;
    recorded_at: string;
    water_gal: number;
    spirit_abv: number;
    finished_abv: number;
    finished_volume_gal: number;
    tank_name: string;
    tank_id: number;
    changed_by: string | null;
  }>(`
    SELECT d.id, d.recorded_at, d.finished_volume_gal - d.spirit_volume_gal as water_gal, d.spirit_abv, d.finished_abv,
           d.finished_volume_gal, e.name as tank_name, d.tank_equipment_id as tank_id, d.changed_by
    FROM holding_tank_dilutions d
    JOIN floor_equipment e ON e.id = d.tank_equipment_id
    WHERE d.finished_volume_gal > d.spirit_volume_gal
  `);
  for (const row of dilutions) {
    if (!eventInReportRange(row.recorded_at, range)) continue;
    rows.push({
      row_key: `dilution:${row.id}`,
      occurred_at: row.recorded_at,
      movement_type: 'tank_dilution',
      source_label: 'Water',
      dest_label: row.tank_name,
      source_tank_id: null,
      dest_tank_id: row.tank_id,
      product_liquid: 'Proofing water',
      batch_ref: '',
      volume_gal: row.water_gal,
      abv: 0,
      laa_gal: 0,
      user_label: row.changed_by?.trim() || '—',
      reference: `Watered down ${row.id}`,
      notes: `${row.spirit_abv.toFixed(1)}% ABV to ${row.finished_abv.toFixed(1)}% ABV, tank finishes at ${row.finished_volume_gal.toFixed(1)} gal`,
    });
  }

  const stillage = queryAll<{
    id: number;
    run_date: string;
    batch_number: string;
    run_type: string;
    still_name: string;
    volume_gal: number;
    tank_name: string;
    tank_id: number;
    operator: string;
    alcohol_loss_gal: number | null;
  }>(`
    SELECT r.id, r.run_date, r.batch_number, r.run_type, r.still_name, r.alcohol_loss_gal,
           r.stillage_volume_gal as volume_gal, fe.name as tank_name,
           r.stillage_holding_tank_equipment_id as tank_id, r.assigned_user_name as operator
    FROM distillation_runs r
    JOIN floor_equipment fe ON fe.id = r.stillage_holding_tank_equipment_id
    WHERE r.status = 'complete'
      AND COALESCE(r.stillage_discarded, 0) = 0
      AND r.stillage_volume_gal > 0
  `);
  for (const r of stillage) {
    if (!eventInReportRange(r.run_date, range)) continue;
    const stillageLaa = (r.alcohol_loss_gal ?? 0) > 0 ? Math.min(r.alcohol_loss_gal!, r.volume_gal) : 0;
    rows.push({
      row_key: `stillage:${r.id}`,
      occurred_at: r.run_date,
      movement_type: 'stillage',
      source_label: r.still_name,
      dest_label: r.tank_name,
      source_tank_id: null,
      dest_tank_id: r.tank_id,
      product_liquid: `${runTypeLabel(r.run_type)} · Stillage`,
      batch_ref: r.batch_number,
      volume_gal: r.volume_gal,
      abv: stillageLaa > 0 ? (stillageLaa / r.volume_gal) * 100 : 0,
      laa_gal: stillageLaa,
      user_label: r.operator || '—',
      reference: `Run ${r.id}`,
      notes: '',
    });
  }

  const returns = queryAll<{
    id: number;
    bottling_id: number;
    bottling_date: string;
    batch_number: string;
    product_name: string;
    volume_gal: number;
    final_abv: number;
    tank_name: string;
    tank_id: number;
  }>(`
    SELECT r.id, b.id as bottling_id, b.bottling_date, b.batch_number, b.product_name,
           r.volume_gal, b.final_abv, fe.name as tank_name, r.holding_tank_equipment_id as tank_id
    FROM bottling_run_returns r
    JOIN bottling_runs b ON b.id = r.bottling_run_id
    JOIN floor_equipment fe ON fe.id = r.holding_tank_equipment_id
    WHERE r.volume_gal > 0
  `);
  for (const r of returns) {
    if (!eventInReportRange(r.bottling_date, range)) continue;
    rows.push({
      row_key: `bottling_return:${r.id}`,
      occurred_at: r.bottling_date,
      movement_type: 'bottling_return',
      source_label: `Bottling ${r.batch_number}`,
      dest_label: r.tank_name,
      source_tank_id: null,
      dest_tank_id: r.tank_id,
      product_liquid: r.product_name,
      batch_ref: r.batch_number,
      volume_gal: r.volume_gal,
      abv: r.final_abv,
      laa_gal: laaGalFromVolumeAbv(r.volume_gal, r.final_abv),
      user_label: '—',
      reference: `Bottling ${r.bottling_id}`,
      notes: 'Not bottled; sent back to a tank',
    });
  }

  const volumeSets = queryAll<{
    id: number;
    recorded_at: string;
    book_volume_gal: number;
    book_abv: number;
    set_volume_gal: number;
    set_abv: number;
    tank_name: string;
    tank_id: number;
    notes: string;
    changed_by: string | null;
    liquid_label: string;
  }>(`
    SELECT v.id, COALESCE(v.created_at, v.recorded_at) as recorded_at, v.book_volume_gal, v.book_abv,
           v.set_volume_gal, v.set_abv, fe.name as tank_name, v.tank_equipment_id as tank_id,
           COALESCE(v.notes, '') as notes, v.changed_by, COALESCE(v.liquid_label, '') as liquid_label
    FROM holding_tank_volume_variances v
    JOIN floor_equipment fe ON fe.id = v.tank_equipment_id
    WHERE ABS(v.set_volume_gal - v.book_volume_gal) > 0.001
       OR ABS(v.set_abv - v.book_abv) > 0.001
       OR TRIM(COALESCE(v.liquid_label, '')) != ''
  `);
  for (const v of volumeSets) {
    if (!eventInReportRange(v.recorded_at, range)) continue;
    const change = v.set_volume_gal - v.book_volume_gal;
    const abvOnly = Math.abs(change) <= 0.001;
    const gained = abvOnly ? v.set_abv > v.book_abv : change > 0;
    const volume = abvOnly ? 0 : Math.round(Math.abs(change) * 1000) / 1000;
    rows.push({
      row_key: `volume_set:${v.id}`,
      occurred_at: v.recorded_at,
      movement_type: 'tank_volume_set',
      source_label: gained ? 'Volume set' : v.tank_name,
      dest_label: gained ? v.tank_name : 'Volume set',
      source_tank_id: gained ? null : v.tank_id,
      dest_tank_id: gained ? v.tank_id : null,
      product_liquid: v.liquid_label.trim() || (abvOnly
        ? (gained ? 'ABV set higher' : 'ABV set lower')
        : (gained ? 'Volume set higher' : 'Volume set lower')),
      batch_ref: '',
      volume_gal: volume,
      abv: v.set_abv,
      laa_gal: laaGalFromVolumeAbv(volume, v.set_abv),
      user_label: v.changed_by?.trim() || '—',
      reference: `Volume set ${v.id}`,
      book_volume_gal: v.book_volume_gal,
      book_abv: v.book_abv,
      notes: [
        `Book ${v.book_volume_gal.toFixed(1)} gal set to ${v.set_volume_gal.toFixed(1)} gal at ${v.set_abv.toFixed(1)}% ABV`,
        v.notes.trim(),
      ].filter(Boolean).join(' · '),
    });
  }

  const legacyOpenings = queryAll<{
    id: number;
    recorded_at: string;
    volume_gal: number;
    alcohol_gal: number;
    measured_volume_gal: number;
    measured_abv: number;
    tank_name: string;
    tank_id: number;
    notes: string;
  }>(`
    SELECT o.id, o.recorded_at, o.volume_gal, o.alcohol_gal, o.measured_volume_gal, o.measured_abv,
           fe.name as tank_name, o.tank_equipment_id as tank_id, COALESCE(o.notes, '') as notes
    FROM holding_tank_opening_balances o
    JOIN floor_equipment fe ON fe.id = o.tank_equipment_id
    WHERE (ABS(o.volume_gal) > 0.001 OR ABS(o.alcohol_gal) > 0.001)
      AND NOT EXISTS (
        SELECT 1 FROM holding_tank_volume_variances v WHERE v.tank_equipment_id = o.tank_equipment_id
      )
  `);
  for (const o of legacyOpenings) {
    if (!eventInReportRange(o.recorded_at, range)) continue;
    const gained = o.volume_gal > 0.001 || (Math.abs(o.volume_gal) <= 0.001 && o.alcohol_gal > 0);
    const volume = Math.round(Math.abs(o.volume_gal) * 1000) / 1000;
    const laa = gained ? o.alcohol_gal : -o.alcohol_gal;
    rows.push({
      row_key: `opening:${o.id}`,
      occurred_at: o.recorded_at,
      movement_type: 'tank_volume_set',
      source_label: gained ? 'On-hand reading' : o.tank_name,
      dest_label: gained ? o.tank_name : 'On-hand reading',
      source_tank_id: gained ? null : o.tank_id,
      dest_tank_id: gained ? o.tank_id : null,
      product_liquid: 'On-hand reading',
      batch_ref: '',
      volume_gal: volume,
      abv: volume > 0 && laa > 0 ? (laa / volume) * 100 : 0,
      laa_gal: laa,
      user_label: '—',
      reference: `On-hand reading ${o.id}`,
      notes: [
        `Measured ${o.measured_volume_gal.toFixed(1)} gal at ${o.measured_abv.toFixed(1)}% ABV`,
        o.notes.trim(),
      ].filter(Boolean).join(' · '),
    });
  }

  rows.sort((a, b) => compareStoredDatesDesc(a.occurred_at, b.occurred_at));
  return rows;
}

const TRANSFER_SPIRIT_LABELS: Record<string, string> = {
  low_wines: 'Low wines',
  high_wines: 'High wines',
  blended: 'Blended',
};

const CUT_NAMES: Record<string, string> = { heads: 'Heads', hearts: 'Hearts', tails: 'Tails' };

function cutLiquidLabel(runType: string | null | undefined, cutType: string): string {
  const cut = CUT_NAMES[cutType] ?? (cutType ? cutType.charAt(0).toUpperCase() + cutType.slice(1) : 'Cut');
  return runType ? `${runTypeLabel(runType)} · ${cut}` : cut;
}

export const MOVEMENT_TYPE_LABELS: Record<LiquidMovementType, string> = {
  distillation_cut: 'Distillation cut',
  still_charge: 'Still charge',
  tank_transfer: 'Tank transfer',
  tank_dilution: 'Water added',
  blend_output: 'Blend output',
  blend_draw: 'Blend draw',
  bottling: 'Bottling draw',
  bottling_planned: 'Planned bottling',
  bottling_return: 'Bottling return',
  barrel_fill: 'Barrel fill',
  stillage: 'Stillage',
  tank_volume_set: 'Volume set',
};
