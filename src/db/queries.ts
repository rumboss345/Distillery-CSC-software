import { useCallback, useEffect, useState } from 'react';
import { volumeWeightedAverageFillDate } from '../lib/barrel-age';
import { gallonsRestoredToEmptiedBarrel, sortBarrelsForBlendPicker } from '../lib/barrel-blending';
import {
  barrelBlendSpiritChargeForExecution,
  parseBarrelSoleraFromNotes,
  type BarrelSoleraReturn,
} from '../lib/barrel-blend-solera';
import { BARREL_STOCK_CATEGORY, BARREL_STOCK_ITEM_NAME } from '../lib/barrel-inventory';
import {
  bottlingAlcoholVarianceGal,
  bottlingCompleteOutputError,
  bottlingReturnsError,
  bottlingVolumeVarianceGal,
  normalizeBottlingStatus,
} from '../lib/bottling-lines';
import {
  barrelBottlingDrawGal,
  barrelBottlingHeadroomGal,
  barrelFillDateAfterSoleraTop,
  barrelFillDateWhenEmptied,
  barrelStatusAfterVolume,
  barrelVolumeAfterDraw,
  barrelVolumeAfterRestore,
  bottledVolumeFromBottlingLines,
} from '../lib/bottling-barrel';
import {
  collectionVesselAcceptsIncomingCut,
  collectionVesselContentsLabel,
  collectionVesselCutMixMessage,
  inflowsAreStillageOnly,
  inflowsIncludeNonStillage,
  storedCutTypeFromInflows,
  type StoredCutType,
  type VesselInflow,
} from '../lib/collection-vessel-cuts';
import { stillChargeSourceAlcoholVarianceGal } from '../lib/distillation-charge-variance';
import { distillationAlcoholBalance, distillationRecordsLoss, washChargeAbvFromBrix, type AlcoholChargeBasis, type DistillationAlcoholBalance } from '../lib/distillation-loss';
import { mapTankHistoryToInOutEntry } from '../lib/holding-tank-in-out-history';
import { buildLiquidMovements } from '../lib/reporting/movements';
import type { ReportDateRange } from '../lib/reporting/period';
import type { MonthlyProduction } from '../lib/reporting/productivity';
import { buildTankHistory } from '../lib/reporting/tank-history';
import { isFermenterSourcedRun, isSpiritStyleRun, isTankSourcedRun, runTypeLabel, stillChargeSourcePhrase } from '../lib/distillation-run-types';
import { DISTILLATION_SOURCE_TANK_REQUIRED } from '../lib/distillation-source-tanks';
import {
  DISTILLATION_CHARGE_DRAWN_AT_RUN_SQL,
  DISTILLATION_CHARGE_DRAWN_AT_SQL,
  type DistillationChargeReturnInput,
  distillationRunNeedsChargeReturn,
  distillationTankChargeCommitted,
} from '../lib/distillation-tank-charge-commit';
import { activeGinBotanicals, ginBotanicalPlaceError, normalizeBotanicalWeightUnit } from '../lib/gin-botanicals';
import { preparedIngredientName } from '../lib/quick-ingredient';
import type { InventoryAdjustSource } from '../lib/inventory-usage';
import { suggestInventoryItemName } from '../lib/inventory-item-match';
import {
  chargeExceedsStillCapacity,
  plannedRecordSkipsEquipmentStatus,
  fermenterChargeSkipsCleaningGate,
  runConsumesSource,
  stillAlreadyOccupiedMessage,
  stillChargeCapacityMessage,
  stillRunOccupiesEquipment,
  distillationRunAllowsCutChanges,
} from '../lib/still-charge';
import {
  equipmentBlocksProduction,
  equipmentUnavailableForProduction,
  maintenanceStatusLabel,
} from '../lib/equipment-maintenance';
import { CALENDAR_CLEANING_EQUIPMENT_TYPES, equipmentCleaningStatusLabel, equipmentNeedsCleaning, equipmentStatusWhenReturningToPlanned } from '../lib/equipment-cleaning';
import {
  bottlingEquipmentToMarkDirty,
  bottlingEquipmentToRelease,
  isBottlingEquipmentType,
  isBottlingLineEquipment,
  uniqueEquipmentIds,
} from '../lib/bottling-equipment';
import { assertEnteredAbv } from '../lib/abv-limits';
import { planTankProofDown } from '../lib/tank-proof-down';
import { roundThousandths, tankReadingChanged, tankVolumeVarianceGal, volumeChangeReasonError } from '../lib/tank-volume-variance';
import { EQUIPMENT_TYPES, isSpiritLedgerEquipmentType, resolveEquipmentIcon } from '../lib/equipment';
import { equipmentTypeDeleteError, equipmentTypeNameError, normalizeEquipmentTypeName } from '../lib/equipment-type';
import {
  floorEquipmentNameConflictMessage,
  normalizeFloorEquipmentName,
} from '../lib/floor-equipment-name';
import { countActiveFermentations, fermenterShowsAssignedWash } from '../lib/mash-fermenter-fill';
import { compareStoredDatesDesc } from '../lib/date-input';
import {
  applyTankWithdrawals,
  BLENDED_SPIRIT_TYPE,
  consumeOldestLots,
  distillationLabelsFromLots,
  instantBefore,
  transferIntakeSummary,
  transferredLiquidPhrase,
  intakeAtOrBefore,
  primaryTankLiquidLabel,
  productNamesFromRemainingLots,
  TANK_PRODUCT_WALK_LIMIT,
  type TankLot,
  type TankWithdrawal,
} from '../lib/tank-product-name';
import {
  ACTUAL_START_BRIX_LOG_NOTE,
  defaultExpectedCompletionDate,
  expectedCompletionDateError,
  fermentersForStartBrixLog,
  parseFermentationReadyMaxBrix,
} from '../lib/fermentation';
import { eventDateWhenLeavingPlanned, localIsoDate, localIsoDateTime } from '../lib/planned-event-date';
import { choosePlannedFermenterRun } from '../lib/planned-fermenter-distillation';
import { deleteStatusDateLog, recordStatusDateLog } from './status-logs';
import { DISCARD_DESTINATION, fermenterTransferError } from '../lib/fermenter-transfer';
import {
  distillationStillageTankError,
  isStillageTankType,
  persistedStillage,
  stillageSaveError,
  stillageTransferError,
} from '../lib/stillage';
import {
  normalizeWarehouseLocationName,
  warehouseLocationNameError,
} from '../lib/warehouse-locations';
import { normalizeNutrientUnit, nutrientAmountInUnit } from '../lib/wash-recipe-nutrients';
import {
  blendRecipeSnapshotKey,
  buildBlendRecipeSnapshot,
  parseBlendRecipeSnapshot,
} from '../lib/blend-recipe-version';
import {
  packagingCountsByItemId,
  packagingInventoryAdjustmentsById,
} from '../lib/inventory-packaging-usage';
import { inventoryCategoryLabel, inventoryQuantityDelta } from '../lib/inventory-units';
import { mashStatusFromFermentations } from '../lib/wash-stage';
import type {
  EquipmentMaintenanceLogEventType,
  EquipmentMaintenanceLogView,
  EquipmentMaintenanceStatus,
} from '../types';
import { notifySharedRefresh, subscribeSharedRefresh } from './refresh';
import { getMutationActorRole } from './mutation-actor';
import { forwardProductionMutation, queryAll, queryOne, runQuery, insertRow } from './sql-session';
import type {
  Barrel,
  BarrelFill,
  WarehouseLocation,
  BlendFormulaVersion,
  BlendIngredient,
  BlendIngredientInput,
  BlendProduct,
  BlendProductView,
  BlendRecipe,
  BlendRecipeIngredient,
  BlendRecipeSpiritSource,
  BlendRecipeSpiritSourceInput,
  BlendRecipeVersion,
  BlendRecipeView,
  BlendSpiritSource,
  BlendSpiritSourceInput,
  BottlingRun,
  BottlingRunLine,
  BottlingRunLineInput,
  BottlingRunReturn,
  BottlingRunReturnInput,
  BottlingRunView,
  CutType,
  DistillationCut,
  DistillationCutView,
  HoldingTankContents,
  HoldingTankIntakeEntry,
  DiscardedFermentation,
  FermenterWashTransferView,
  HoldingTankTransfer,
  HoldingTankTransferView,
  HoldingTankDilutionView,
  DistillationRun,
  DistillationRunBotanical,
  DistillationRunType,
  DistillationRunView,
  GinBotanicalInput,
  GinRecipe,
  GinRecipeBotanical,
  FermentationLog,
  FermentationLogView,
  FermentationAssignmentStatus,
  MashFermenterAssignment,
  FloorEquipment,
  FloorEquipmentView,
  FloorPlan,
  InventoryItem,
  InventoryUsageLog,
  InventoryCostChange,
  MashBatch,
  MashStatus,
  Recipe,
  RecipeNutrient,
  RecipeNutrientInput,
  RecipeView,
  MashBatchNutrient,
  MashBatchNutrientInput,
  ProductionSummary,
  EquipmentVolumeReport,
  YieldReport,
  ProductionCostSettings,
  ProductionCostMonthlyOverhead,
  SpiritTransferType,
} from '../types';
import { mlToGallons } from '../types';
import {
  DASHBOARD_THRESHOLDS_SETTING_KEY,
  parseDashboardThresholds,
  type DashboardThresholds,
} from '../lib/dashboard/thresholds';
import { reconcileRecipeProofingWater } from '../lib/blend-abv-confirm';
import {
  computeTheoreticalBlend,
  proofingRecordForBlend,
  reconcileBatchProofingWater,
  reconcileMeasurements,
  type AdditiveInput,
  type SpiritSourceInput,
} from '../lib/blend-formulation';

/** Statuses that draw spirit from holding tanks (formula saves do not). */
const BLEND_LEDGER_STATUSES_SQL = "('executed', 'bottled', 'blended')";

function onlyProductionUsable<T extends FloorEquipment>(items: T[]): T[] {
  return items.filter((e) => !equipmentUnavailableForProduction(e));
}

function appendEquipmentMaintenanceLog(entry: {
  floor_equipment_id: number;
  event_type: EquipmentMaintenanceLogEventType;
  maintenance_status?: EquipmentMaintenanceStatus | null;
  notes?: string;
  recorded_by_user_id?: number | null;
  recorded_by_user_name?: string;
}): void {
  insertRow(
    `INSERT INTO equipment_maintenance_log (
      floor_equipment_id, event_type, maintenance_status, notes, recorded_by_user_id, recorded_by_user_name
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entry.floor_equipment_id,
      entry.event_type,
      entry.maintenance_status ?? null,
      entry.notes?.trim() ?? '',
      entry.recorded_by_user_id ?? null,
      entry.recorded_by_user_name?.trim() ?? '',
    ],
  );
}

/** Drop an in-use or cleaning hold created by a record that is planned again. */
function releaseEquipmentWithoutCleaningHold(equipmentId: number, hasContents = false): void {
  const eq = queryOne<{ status: string }>(
    'SELECT status FROM floor_equipment WHERE id = ?',
    [equipmentId],
  );
  if (!eq) return;
  const next = equipmentStatusWhenReturningToPlanned(eq.status, hasContents);
  if (!next || next === eq.status) return;
  if (eq.status === 'cleaning') {
    runQuery(
      `DELETE FROM equipment_maintenance_log
       WHERE id = (
         SELECT id FROM equipment_maintenance_log
         WHERE floor_equipment_id = ? AND event_type = 'needs_cleaning'
         ORDER BY id DESC LIMIT 1
       )`,
      [equipmentId],
    );
  }
  runQuery(
    `UPDATE floor_equipment SET status=?, linked_mash_batch_id=NULL WHERE id=?`,
    [next, equipmentId],
  );
}

function markEquipmentNeedsCleaningAfterUse(equipmentId: number): void {
  const eq = queryOne<FloorEquipment>('SELECT status FROM floor_equipment WHERE id = ?', [equipmentId]);
  if (!eq || eq.status === 'offline') return;
  if (eq.status === 'in_use') {
    runQuery(
      `UPDATE floor_equipment SET status='cleaning', linked_mash_batch_id=NULL WHERE id=?`,
      [equipmentId],
    );
    appendEquipmentMaintenanceLog({
      floor_equipment_id: equipmentId,
      event_type: 'needs_cleaning',
      notes: 'Equipment emptied after production use.',
    });
  }
}

function assertEquipmentUsableForProduction(equipmentId: number, role = 'Equipment'): void {
  const eq = queryOne<FloorEquipment>('SELECT * FROM floor_equipment WHERE id = ?', [equipmentId]);
  if (!eq) throw new Error(`${role} not found.`);
  if (equipmentNeedsCleaning(eq)) {
    throw new Error(
      `${eq.name} is ${equipmentCleaningStatusLabel().toLowerCase()} and cannot be used until marked clean.`,
    );
  }
  if (equipmentBlocksProduction(eq)) {
    throw new Error(
      `${eq.name} is ${maintenanceStatusLabel(eq.maintenance_status).toLowerCase()} and cannot be used until returned to service.`,
    );
  }
}

export function markEquipmentCleaned(
  equipmentId: number,
  cleanedByUserId: number,
  cleanedByUserName: string,
): void {
  const __remote = forwardProductionMutation('markEquipmentCleaned', [equipmentId, cleanedByUserId, cleanedByUserName]);
  if (__remote.forwarded) return __remote.value as never;

  const eq = queryOne<FloorEquipment>('SELECT * FROM floor_equipment WHERE id = ?', [equipmentId]);
  if (!eq) throw new Error('Equipment not found.');
  if (!equipmentNeedsCleaning(eq)) {
    throw new Error(`${eq.name} is not waiting to be cleaned.`);
  }
  if (!cleanedByUserId) {
    throw new Error('Select who cleaned this equipment.');
  }
  runQuery(
    `UPDATE floor_equipment SET status='empty', cleaned_at=datetime('now'), cleaned_by_user_id=?, cleaned_by_user_name=? WHERE id=?`,
    [cleanedByUserId, cleanedByUserName.trim(), equipmentId],
  );
  appendEquipmentMaintenanceLog({
    floor_equipment_id: equipmentId,
    event_type: 'marked_cleaned',
    notes: 'Marked clean and returned to empty status.',
    recorded_by_user_id: cleanedByUserId,
    recorded_by_user_name: cleanedByUserName,
  });
}

function assertStillUsableByName(stillName: string): void {
  const trimmed = stillName.trim();
  if (!trimmed) return;
  const eq = queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment
     WHERE name = ? AND equipment_type IN ('pot_still', 'column_still')`,
    [trimmed],
  );
  if (eq) assertEquipmentUsableForProduction(eq.id, 'Still');
}

function blendTankDrawsSql(tankParam: string, excludeBlendParam: string): string {
  return `
    SELECT COALESCE(SUM(vol), 0) as volume_gal, COALESCE(SUM(gpa), 0) as gpa FROM (
      SELECT bss.volume_gal as vol, bss.volume_gal * bss.abv / 100 as gpa
      FROM blend_spirit_sources bss
      JOIN blend_products b ON b.id = bss.blend_product_id
      WHERE bss.holding_tank_equipment_id = ${tankParam}
        AND b.status IN ${BLEND_LEDGER_STATUSES_SQL}
        AND (${excludeBlendParam} IS NULL OR b.id != ${excludeBlendParam})
      UNION ALL
      SELECT b.base_spirit_volume_gal, b.base_spirit_volume_gal * b.base_spirit_abv / 100
      FROM blend_products b
      WHERE b.source_holding_tank_equipment_id = ${tankParam}
        AND b.status IN ${BLEND_LEDGER_STATUSES_SQL}
        AND (${excludeBlendParam} IS NULL OR b.id != ${excludeBlendParam})
        AND NOT EXISTS (SELECT 1 FROM blend_spirit_sources bss WHERE bss.blend_product_id = b.id)
    )
  `;
}

function toSpiritInputs(sources: BlendSpiritSourceInput[]): SpiritSourceInput[] {
  return sources
    .filter((s) => s.volume_gal > 0)
    .map((s) => ({ volumeGal: s.volume_gal, abv: s.abv }));
}

function toAdditiveInputs(ingredients: BlendIngredientInput[]): AdditiveInput[] {
  return ingredients
    .filter((i) => i.amount > 0 || i.name.trim())
    .map((i) => ({
      ingredientType: i.ingredient_type,
      name: i.name,
      amount: i.amount,
      unit: i.unit,
      abv: i.abv,
      densityGPerMl: i.density_g_per_ml ?? null,
      densityAssumption: i.density_assumption ?? null,
      sucroseMassFraction: i.sugar_mass_fraction ?? null,
      specStatus: i.spec_status ?? null,
      costPerUnit: i.cost_per_unit ?? undefined,
      lotNumber: i.lot_number,
      inventoryItemId: i.inventory_item_id ?? undefined,
    }));
}

export function computeBlendFormulation(
  spiritSources: BlendSpiritSourceInput[],
  ingredients: BlendIngredientInput[],
  actual?: {
    volume_gal?: number | null;
    abv?: number | null;
    density?: number | null;
    brix?: number | null;
  },
  targetAbv?: number | null,
) {
  const theoretical = computeTheoreticalBlend(
    toSpiritInputs(spiritSources),
    toAdditiveInputs(ingredients),
    targetAbv,
  );
  const reconciliation = reconcileMeasurements(
    {
      volumeGal: theoretical.volumeGal,
      abv: theoretical.abv,
      density: theoretical.density,
      brix: theoretical.brix,
    },
    {
      volumeGal: actual?.volume_gal ?? null,
      abv: actual?.abv ?? null,
      density: actual?.density ?? null,
      brix: actual?.brix ?? null,
    },
  );
  return { theoretical, reconciliation };
}

export function useRefreshKey() {
  const [key, setKey] = useState(0);
  const refresh = useCallback(() => setKey((k) => k + 1), []);
  useEffect(() => subscribeSharedRefresh(refresh), [refresh]);
  return { key, refresh };
}

// ── Inventory ──────────────────────────────────────────────

export function getInventoryItems(): InventoryItem[] {
  return queryAll<InventoryItem>(
    'SELECT * FROM inventory_items ORDER BY category, name',
  );
}

export function getInventoryByCategory(category: InventoryItem['category']): InventoryItem[] {
  return queryAll<InventoryItem>(
    'SELECT * FROM inventory_items WHERE category = ? ORDER BY name',
    [category],
  );
}

function findInventoryItem(category: InventoryItem['category'], name: string): InventoryItem | undefined {
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  const exact = queryOne<InventoryItem>(
    'SELECT * FROM inventory_items WHERE category = ? AND name = ? COLLATE NOCASE',
    [category, trimmed],
  );
  if (exact) return exact;
  const fuzzyName = suggestInventoryItemName(getInventoryByCategory(category), trimmed);
  if (!fuzzyName) return undefined;
  return queryOne<InventoryItem>(
    'SELECT * FROM inventory_items WHERE category = ? AND name = ? COLLATE NOCASE',
    [category, fuzzyName],
  ) ?? undefined;
}

function getInventoryItemById(id: number): InventoryItem {
  const item = queryOne<InventoryItem>('SELECT * FROM inventory_items WHERE id = ?', [id]);
  if (!item) {
    throw new Error(
      `Inventory item #${id} was not found. It may have been deleted. Restore the item or update the production record.`,
    );
  }
  return item;
}

function requireInventoryItem(category: InventoryItem['category'], name: string): InventoryItem {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error(`A ${inventoryCategoryLabel(category)} item name is required for inventory.`);
  }
  const item = findInventoryItem(category, trimmed);
  if (!item) {
    const suggestion = suggestInventoryItemName(getInventoryByCategory(category), trimmed);
    throw new Error(
      suggestion
        ? `Inventory item "${trimmed}" was not found in ${inventoryCategoryLabel(category)}. Select "${suggestion}" from the list, or add "${trimmed}" on Inventory.`
        : `Inventory item "${trimmed}" was not found in ${inventoryCategoryLabel(category)}. Add it on Inventory.`,
    );
  }
  return item;
}

function inventoryItemIdForUsage(
  category: InventoryItem['category'],
  name: string,
  storedId: number | null | undefined,
): number {
  if (storedId != null && storedId > 0) return getInventoryItemById(storedId).id;
  return requireInventoryItem(category, name).id;
}

function applyInventoryDeltaByItemId(
  itemId: number,
  delta: number,
  source?: InventoryAdjustSource,
): void {
  if (delta === 0) return;
  getInventoryItemById(itemId);
  const summary = source?.summary ?? (source?.kind === 'bottling'
    ? 'Packaging or labels'
    : source?.kind === 'wash'
      ? 'Wash batch'
      : source?.kind === 'distillation'
        ? 'Gin botanicals'
        : 'Production use');
  adjustInventory(itemId, delta, {
    kind: source?.kind ?? 'system',
    reference: source?.reference,
    summary,
    changedBy: source?.changedBy,
  });
}

function deductOneBarrelFromInventory(barrelNumber?: string): void {
  const item = findInventoryItem(BARREL_STOCK_CATEGORY, BARREL_STOCK_ITEM_NAME);
  if (!item) {
    throw new Error(
      `Inventory item "${BARREL_STOCK_ITEM_NAME}" was not found. Add it under the barrels category on Inventory.`,
    );
  }
  adjustInventory(item.id, -1, {
    kind: 'barrel',
    reference: barrelNumber?.trim() ?? '',
    summary: 'Barrel filled from stock',
  });
}

type BottlingPackagingInventoryLine = Pick<
  BottlingRunLine,
  | 'packaging_bottle'
  | 'packaging_label'
  | 'packaging_bottle_item_id'
  | 'packaging_label_item_id'
  | 'bottle_count'
>;

function resolveBottlingLineItemIds(line: BottlingRunLineInput): {
  bottleId: number | null;
  labelId: number | null;
} {
  const bottleName = line.packaging_bottle.trim();
  const labelName = line.packaging_label?.trim() ?? '';
  const bottleId = bottleName
    ? inventoryItemIdForUsage('packaging', bottleName, line.packaging_bottle_item_id)
    : null;
  const labelId = labelName
    ? inventoryItemIdForUsage('labels', labelName, line.packaging_label_item_id)
    : null;
  return { bottleId, labelId };
}

function syncBottlingPackagingInventory(
  previousLines: BottlingPackagingInventoryLine[],
  nextLines: BottlingPackagingInventoryLine[],
  batchNumber?: string,
): void {
  const source: InventoryAdjustSource = {
    kind: 'bottling',
    reference: batchNumber?.trim() ?? '',
    summary: 'Bottling run',
  };
  const prevBottles = packagingCountsByItemId(
    previousLines.map((line) => ({
      itemId: line.packaging_bottle_item_id
        ?? (line.packaging_bottle.trim()
          ? inventoryItemIdForUsage('packaging', line.packaging_bottle, null)
          : null),
      count: line.bottle_count,
    })),
  );
  const nextBottles = packagingCountsByItemId(
    nextLines.map((line) => ({
      itemId: line.packaging_bottle_item_id
        ?? (line.packaging_bottle.trim()
          ? inventoryItemIdForUsage('packaging', line.packaging_bottle, null)
          : null),
      count: line.bottle_count,
    })),
  );
  for (const [itemId, delta] of packagingInventoryAdjustmentsById(prevBottles, nextBottles)) {
    applyInventoryDeltaByItemId(itemId, delta, { ...source, summary: 'Bottles used' });
  }

  const prevLabels = packagingCountsByItemId(
    previousLines.map((line) => ({
      itemId: line.packaging_label_item_id
        ?? (line.packaging_label?.trim()
          ? inventoryItemIdForUsage('labels', line.packaging_label, null)
          : null),
      count: line.bottle_count,
    })),
  );
  const nextLabels = packagingCountsByItemId(
    nextLines.map((line) => ({
      itemId: line.packaging_label_item_id
        ?? (line.packaging_label?.trim()
          ? inventoryItemIdForUsage('labels', line.packaging_label, null)
          : null),
      count: line.bottle_count,
    })),
  );
  for (const [itemId, delta] of packagingInventoryAdjustmentsById(prevLabels, nextLabels)) {
    applyInventoryDeltaByItemId(itemId, delta, { ...source, summary: 'Labels used' });
  }
}

function toPackagingInventoryLine(line: BottlingRunLine): BottlingPackagingInventoryLine {
  return {
    packaging_bottle: line.packaging_bottle,
    packaging_label: line.packaging_label,
    packaging_bottle_item_id: line.packaging_bottle_item_id ?? null,
    packaging_label_item_id: line.packaging_label_item_id ?? null,
    bottle_count: line.bottle_count,
  };
}

function normalizeBottlingRunLine(row: BottlingRunLine): BottlingRunLine {
  return {
    ...row,
    packaging_bottle_item_id: row.packaging_bottle_item_id ?? null,
    packaging_label_item_id: row.packaging_label_item_id ?? null,
  };
}

/** Create an inventory ingredient, or return the same-category item that already has this name. */
export function ensureInventoryItem(input: {
  name: string;
  category: string;
  unit?: string;
}): InventoryItem {
  const __remote = forwardProductionMutation('ensureInventoryItem', [input]);
  if (__remote.forwarded) return __remote.value as never;

  const name = preparedIngredientName(input.name);
  const category = input.category.trim().toLowerCase();
  if (!category) throw new Error('Choose an ingredient category.');
  const existing = findInventoryItem(category, name);
  if (existing) return existing;
  const unit = input.unit?.trim() || 'lbs';
  runQuery('INSERT OR IGNORE INTO inventory_categories (name) VALUES (?)', [category]);
  saveInventoryItem({
    name,
    category,
    unit,
    quantity: 0,
    reorder_level: 0,
    notes: '',
    cost_per_unit: null,
    package_size_ml: null,
    density_g_per_ml: null,
    density_reference: '',
    abv: null,
  });
  const created = findInventoryItem(category, name);
  if (!created) throw new Error('Could not save that ingredient.');
  return created;
}

export function saveInventoryItem(
  item: Omit<InventoryItem, 'id' | 'created_at' | 'updated_at'>,
  id?: number,
  changedBy?: string,
): void {
  const __remote = forwardProductionMutation('saveInventoryItem', [item, id, changedBy]);
  if (__remote.forwarded) return __remote.value as never;

  const packageSizeMl = item.category === 'packaging' && item.package_size_ml != null && item.package_size_ml > 0
    ? item.package_size_ml
    : null;
  const density = item.density_g_per_ml != null && item.density_g_per_ml > 0 ? item.density_g_per_ml : null;
  const densityReference = item.density_reference?.trim() ? item.density_reference.trim() : null;
  const abv = item.abv != null && Number.isFinite(item.abv) ? item.abv : null;
  const costPerUnit = item.cost_per_unit != null && Number.isFinite(item.cost_per_unit) && item.cost_per_unit >= 0
    ? item.cost_per_unit
    : null;
  const sugarFraction = fractionOrNull(item.sugar_mass_fraction);
  const solidsFraction = fractionOrNull(item.solids_mass_fraction);
  const densityTemp = item.density_temp_c != null && Number.isFinite(item.density_temp_c) ? item.density_temp_c : null;
  const specStatus = item.spec_status === 'verified' || item.spec_status === 'estimated' ? item.spec_status : null;
  if (id) {
    const previous = queryOne<{ quantity: number; cost_per_unit: number | null }>(
      'SELECT quantity, cost_per_unit FROM inventory_items WHERE id = ?',
      [id],
    );
    runQuery(
      `UPDATE inventory_items SET name=?, category=?, unit=?, quantity=?, reorder_level=?, cost_per_unit=?, notes=?, package_size_ml=?, density_g_per_ml=?, density_reference=?, abv=?, sugar_mass_fraction=?, solids_mass_fraction=?, density_temp_c=?, spec_status=?, updated_at=datetime('now') WHERE id=?`,
      [item.name, item.category, item.unit, item.quantity, item.reorder_level, costPerUnit, item.notes, packageSizeMl, density, densityReference, abv, sugarFraction, solidsFraction, densityTemp, specStatus, id],
    );
    if (previous && Math.abs(previous.quantity - item.quantity) > 1e-9) {
      recordInventoryUsage(id, item.quantity - previous.quantity, item.quantity, {
        kind: 'count_edit',
        summary: 'On-hand count edited',
      });
    }
    if (previous) recordInventoryCostChange(id, previous.cost_per_unit, costPerUnit, changedBy);
  } else {
    const newId = insertRow(
      `INSERT INTO inventory_items (name, category, unit, quantity, reorder_level, cost_per_unit, notes, package_size_ml, density_g_per_ml, density_reference, abv, sugar_mass_fraction, solids_mass_fraction, density_temp_c, spec_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [item.name, item.category, item.unit, item.quantity, item.reorder_level, costPerUnit, item.notes, packageSizeMl, density, densityReference, abv, sugarFraction, solidsFraction, densityTemp, specStatus],
    );
    recordInventoryCostChange(newId, null, costPerUnit, changedBy);
  }
}

function recordInventoryCostChange(
  itemId: number,
  previousCost: number | null,
  newCost: number | null,
  changedBy?: string,
): void {
  if (!itemId) return;
  const before = previousCost ?? null;
  if (before === newCost || (before != null && newCost != null && Math.abs(before - newCost) < 1e-9)) return;
  insertRow(
    `INSERT INTO inventory_cost_history (inventory_item_id, previous_cost, new_cost, changed_by) VALUES (?, ?, ?, ?)`,
    [itemId, before, newCost, changedBy?.trim() ?? ''],
  );
}

export function getInventoryCostHistory(itemId: number): InventoryCostChange[] {
  return queryAll<InventoryCostChange>(
    `SELECT * FROM inventory_cost_history
     WHERE inventory_item_id = ?
     ORDER BY datetime(changed_at) DESC, id DESC`,
    [itemId],
  );
}

export function getAllInventoryCostHistory(): InventoryCostChange[] {
  return queryAll<InventoryCostChange>(
    `SELECT * FROM inventory_cost_history ORDER BY datetime(changed_at), id`,
  );
}

function fractionOrNull(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return value > 1 ? value / 100 : value;
}

export const DEFAULT_WATER_COST_PER_GAL = 0.04;

export const DEFAULT_PRODUCTION_COST_SETTINGS: ProductionCostSettings = {
  water_cost_per_gal: DEFAULT_WATER_COST_PER_GAL,
  labour_wash_per_batch: 0,
  labour_ferment_per_day: 0,
  labour_distill_per_run: 0,
  labour_bottle_per_run: 0,
  labour_per_bottle: 0,
};

export function getProductionCostSettings(): ProductionCostSettings {
  const row = queryOne<ProductionCostSettings>(
    `SELECT water_cost_per_gal, labour_wash_per_batch,
            labour_ferment_per_day, labour_distill_per_run, labour_bottle_per_run, labour_per_bottle
     FROM production_cost_settings WHERE id = 1`,
  );
  if (!row) return DEFAULT_PRODUCTION_COST_SETTINGS;
  return {
    ...DEFAULT_PRODUCTION_COST_SETTINGS,
    ...row,
    water_cost_per_gal: row.water_cost_per_gal ?? DEFAULT_WATER_COST_PER_GAL,
  };
}

const FERMENTATION_READY_MAX_BRIX_SETTING_KEY = 'fermentation_ready_max_brix';

export function getFermentationReadyMaxBrix(): number {
  const row = queryOne<{ value: string }>(
    'SELECT value FROM distillery_settings WHERE key = ?',
    [FERMENTATION_READY_MAX_BRIX_SETTING_KEY],
  );
  return parseFermentationReadyMaxBrix(row?.value);
}

export function saveFermentationReadyMaxBrix(brix: number): void {
  const __remote = forwardProductionMutation('saveFermentationReadyMaxBrix', [brix]);
  if (__remote.forwarded) return __remote.value as never;

  const value = parseFermentationReadyMaxBrix(brix);
  runQuery(
    `INSERT INTO distillery_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [FERMENTATION_READY_MAX_BRIX_SETTING_KEY, String(value)],
  );
  notifySharedRefresh();
}

export function getDashboardThresholds(): DashboardThresholds {
  const row = queryOne<{ value: string }>(
    'SELECT value FROM distillery_settings WHERE key = ?',
    [DASHBOARD_THRESHOLDS_SETTING_KEY],
  );
  return parseDashboardThresholds(row?.value);
}

export function saveDashboardThresholds(thresholds: DashboardThresholds): void {
  const __remote = forwardProductionMutation('saveDashboardThresholds', [thresholds]);
  if (__remote.forwarded) return __remote.value as never;

  const value = parseDashboardThresholds(thresholds);
  runQuery(
    `INSERT INTO distillery_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [DASHBOARD_THRESHOLDS_SETTING_KEY, JSON.stringify(value)],
  );
  notifySharedRefresh();
}

export function saveProductionCostSettings(settings: ProductionCostSettings): void {
  const __remote = forwardProductionMutation('saveProductionCostSettings', [settings]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('INSERT OR IGNORE INTO production_cost_settings (id) VALUES (1)');
  runQuery(
    `UPDATE production_cost_settings SET
      water_cost_per_gal = ?,
      labour_wash_per_batch = ?,
      labour_ferment_per_day = ?,
      labour_distill_per_run = ?,
      labour_bottle_per_run = ?,
      labour_per_bottle = ?,
      updated_at = datetime('now')
     WHERE id = 1`,
    [
      settings.water_cost_per_gal,
      settings.labour_wash_per_batch,
      settings.labour_ferment_per_day,
      settings.labour_distill_per_run,
      settings.labour_bottle_per_run,
      settings.labour_per_bottle,
    ],
  );
  notifySharedRefresh();
}

export function getProductionCostMonthlyOverhead(): ProductionCostMonthlyOverhead[] {
  return queryAll<ProductionCostMonthlyOverhead>(
    `SELECT year_month, master_distiller, electric, gas_propane,
            COALESCE(process_water, 0) AS process_water
     FROM production_cost_monthly_overhead ORDER BY year_month DESC`,
  );
}

export function saveProductionCostMonthlyOverhead(entries: ProductionCostMonthlyOverhead[]): void {
  const __remote = forwardProductionMutation('saveProductionCostMonthlyOverhead', [entries]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('DELETE FROM production_cost_monthly_overhead');
  for (const row of entries) {
    const ym = row.year_month.trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const master = row.master_distiller >= 0 ? row.master_distiller : 0;
    const electric = row.electric >= 0 ? row.electric : 0;
    const gas = row.gas_propane >= 0 ? row.gas_propane : 0;
    const processWater = row.process_water >= 0 ? row.process_water : 0;
    if (master === 0 && electric === 0 && gas === 0 && processWater === 0) continue;
    runQuery(
      `INSERT INTO production_cost_monthly_overhead
       (year_month, master_distiller, electric, gas_propane, process_water, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      [ym, master, electric, gas, processWater],
    );
  }
  notifySharedRefresh();
}

function recordInventoryUsage(
  itemId: number,
  delta: number,
  balanceAfter: number | null,
  source?: InventoryAdjustSource,
): void {
  if (delta === 0) return;
  const kind = source?.kind ?? 'system';
  const summary = source?.summary?.trim()
    ?? (kind === 'manual' ? 'Manual adjustment' : 'Stock change');
  insertRow(
    `INSERT INTO inventory_usage_log (
      inventory_item_id, delta, balance_after, source_kind, source_ref, summary, changed_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      delta,
      balanceAfter,
      kind,
      source?.reference?.trim() ?? '',
      summary,
      source?.changedBy?.trim() ?? '',
    ],
  );
}

export function adjustInventory(id: number, delta: number, source?: InventoryAdjustSource): void {
  const __remote = forwardProductionMutation('adjustInventory', [id, delta, source]);
  if (__remote.forwarded) return __remote.value as never;

  if (delta === 0) return;
  runQuery(
    `UPDATE inventory_items SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?`,
    [delta, id],
  );
  const row = queryOne<{ quantity: number }>(
    'SELECT quantity FROM inventory_items WHERE id = ?',
    [id],
  );
  recordInventoryUsage(id, delta, row?.quantity ?? null, source);
}

export function getInventoryUsageLog(itemId: number, limit = 100): InventoryUsageLog[] {
  return queryAll<InventoryUsageLog>(
    `SELECT * FROM inventory_usage_log
     WHERE inventory_item_id = ?
     ORDER BY datetime(created_at) DESC, id DESC
     LIMIT ?`,
    [itemId, limit],
  );
}

function detachInventoryItemReferences(itemId: number): void {
  const refUpdates: { sql: string; params: number[] }[] = [
    {
      sql: 'UPDATE mash_batches SET grain_inventory_item_id = NULL WHERE grain_inventory_item_id = ?',
      params: [itemId],
    },
    {
      sql: 'UPDATE mash_batches SET yeast_inventory_item_id = NULL WHERE yeast_inventory_item_id = ?',
      params: [itemId],
    },
    { sql: 'UPDATE mash_batch_nutrients SET inventory_item_id = NULL WHERE inventory_item_id = ?', params: [itemId] },
    { sql: 'UPDATE recipe_nutrients SET inventory_item_id = NULL WHERE inventory_item_id = ?', params: [itemId] },
    {
      sql: 'UPDATE distillation_run_botanicals SET inventory_item_id = NULL WHERE inventory_item_id = ?',
      params: [itemId],
    },
    {
      sql: 'UPDATE bottling_run_lines SET packaging_bottle_item_id = NULL WHERE packaging_bottle_item_id = ?',
      params: [itemId],
    },
    {
      sql: 'UPDATE bottling_run_lines SET packaging_label_item_id = NULL WHERE packaging_label_item_id = ?',
      params: [itemId],
    },
    {
      sql: 'UPDATE blend_recipe_ingredients SET inventory_item_id = NULL WHERE inventory_item_id = ?',
      params: [itemId],
    },
    { sql: 'UPDATE blend_ingredients SET inventory_item_id = NULL WHERE inventory_item_id = ?', params: [itemId] },
  ];
  for (const { sql, params } of refUpdates) {
    runQuery(sql, params);
  }
}

export function deleteInventoryItem(id: number): void {
  const __remote = forwardProductionMutation('deleteInventoryItem', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const item = queryOne<{ id: number; name: string }>(
    'SELECT id, name FROM inventory_items WHERE id = ?',
    [id],
  );
  if (!item) {
    throw new Error('That inventory item is not on file. Refresh the page and try again.');
  }
  detachInventoryItemReferences(id);
  runQuery('DELETE FROM inventory_items WHERE id = ?', [id]);
}

export function getInventoryCategories(): string[] {
  const fromTable = queryAll<{ name: string }>(
    'SELECT name FROM inventory_categories ORDER BY name COLLATE NOCASE',
  ).map((row) => row.name);

  if (fromTable.length > 0) {
    return fromTable;
  }

  const fromItems = queryAll<{ category: string }>(
    'SELECT DISTINCT category FROM inventory_items WHERE category IS NOT NULL AND trim(category) != "" ORDER BY category COLLATE NOCASE',
  ).map((row) => row.category);

  return fromItems.length > 0 ? fromItems : ['other'];
}

export function addInventoryCategory(name: string): string {
  const __remote = forwardProductionMutation('addInventoryCategory', [name]);
  if (__remote.forwarded) return __remote.value as never;

  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    throw new Error('Category name is required.');
  }

  const existing = queryOne<{ name: string }>(
    'SELECT name FROM inventory_categories WHERE name = ? COLLATE NOCASE',
    [normalized],
  );
  if (existing) {
    throw new Error(`Category "${inventoryCategoryLabel(existing.name)}" already exists.`);
  }

  insertRow('INSERT INTO inventory_categories (name) VALUES (?)', [normalized]);
  return normalized;
}

export function deleteInventoryCategory(name: string): void {
  const __remote = forwardProductionMutation('deleteInventoryCategory', [name]);
  if (__remote.forwarded) return __remote.value as never;

  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    throw new Error('Choose a category to delete.');
  }

  const existing = queryOne<{ name: string }>(
    'SELECT name FROM inventory_categories WHERE name = ? COLLATE NOCASE',
    [normalized],
  );
  if (!existing) {
    throw new Error('That category is not in the list.');
  }

  const used = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM inventory_items WHERE category = ? COLLATE NOCASE',
    [normalized],
  );
  if ((used?.count ?? 0) > 0) {
    throw new Error(`Move or delete the items in "${inventoryCategoryLabel(existing.name)}" first.`);
  }

  runQuery('DELETE FROM inventory_categories WHERE name = ? COLLATE NOCASE', [normalized]);
}

// ── Recipes ────────────────────────────────────────────────

function attachRecipeNutrients(recipes: Recipe[]): RecipeView[] {
  const nutrients = queryAll<RecipeNutrient>(
    'SELECT * FROM recipe_nutrients ORDER BY id',
  );
  const byRecipe = new Map<number, RecipeNutrient[]>();
  for (const row of nutrients) {
    const bucket = byRecipe.get(row.recipe_id) ?? [];
    bucket.push(row);
    byRecipe.set(row.recipe_id, bucket);
  }
  return recipes.map((recipe) => ({
    ...recipe,
    nutrients: byRecipe.get(recipe.id) ?? [],
  }));
}

function persistRecipeNutrients(recipeId: number, nutrients: RecipeNutrientInput[]): void {
  runQuery('DELETE FROM recipe_nutrients WHERE recipe_id = ?', [recipeId]);
  nutrients
    .filter((n) => n.amount > 0 && n.name.trim())
    .forEach((n) => {
      const name = n.name.trim();
      const itemId = inventoryItemIdForUsage('nutrients', name, n.inventory_item_id);
      insertRow(
        `INSERT INTO recipe_nutrients (recipe_id, name, amount, unit, inventory_item_id, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          recipeId,
          name,
          n.amount,
          normalizeNutrientUnit(n.unit),
          itemId,
          n.notes ?? '',
        ],
      );
    });
}

export function getMashBatchNutrients(mashBatchId: number): MashBatchNutrient[] {
  return queryAll<MashBatchNutrient>(
    `SELECT id, mash_batch_id, name, lbs AS amount,
            COALESCE(NULLIF(unit, ''), 'lbs') AS unit,
            inventory_item_id
     FROM mash_batch_nutrients
     WHERE mash_batch_id = ?
     ORDER BY id`,
    [mashBatchId],
  );
}

function persistMashBatchNutrients(mashBatchId: number, nutrients: MashBatchNutrientInput[]): void {
  runQuery('DELETE FROM mash_batch_nutrients WHERE mash_batch_id = ?', [mashBatchId]);
  nutrients
    .filter((n) => n.amount > 0 && n.name.trim())
    .forEach((n) => {
      const name = n.name.trim();
      const itemId = inventoryItemIdForUsage('nutrients', name, n.inventory_item_id);
      insertRow(
        `INSERT INTO mash_batch_nutrients (mash_batch_id, name, lbs, unit, inventory_item_id)
         VALUES (?, ?, ?, ?, ?)`,
        [mashBatchId, name, n.amount, normalizeNutrientUnit(n.unit), itemId],
      );
    });
}

function nutrientUsageByItemId(rows: MashBatchNutrientInput[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const row of rows) {
    const name = row.name.trim();
    if (!name || row.amount <= 0) continue;
    const itemId = inventoryItemIdForUsage('nutrients', name, row.inventory_item_id);
    const item = getInventoryItemById(itemId);
    const inventoryUnit = item.unit?.trim() || 'lbs';
    const qty = nutrientAmountInUnit(row.amount, row.unit || 'lbs', inventoryUnit);
    map.set(itemId, (map.get(itemId) ?? 0) + qty);
  }
  return map;
}

function applyMashNutrientInventory(
  previous: MashBatchNutrientInput[],
  next: MashBatchNutrientInput[],
  batchNumber?: string,
): void {
  const source: InventoryAdjustSource = {
    kind: 'wash',
    reference: batchNumber?.trim() ?? '',
    summary: 'Wash nutrients',
  };
  const prevMap = nutrientUsageByItemId(previous);
  const nextMap = nutrientUsageByItemId(next);
  const ids = new Set([...prevMap.keys(), ...nextMap.keys()]);
  for (const itemId of ids) {
    const prevLbs = prevMap.get(itemId) ?? 0;
    const nextLbs = nextMap.get(itemId) ?? 0;
    applyInventoryDeltaByItemId(itemId, prevLbs - nextLbs, source);
  }
}

export function getRecipes(): RecipeView[] {
  const recipes = queryAll<Recipe>('SELECT * FROM recipes ORDER BY name');
  return attachRecipeNutrients(recipes);
}

export function getRecipe(id: number): RecipeView | undefined {
  const recipe = queryOne<Recipe>('SELECT * FROM recipes WHERE id = ?', [id]);
  if (!recipe) return undefined;
  return attachRecipeNutrients([recipe])[0];
}

export function saveRecipe(
  recipe: Omit<Recipe, 'id' | 'created_at' | 'updated_at'>,
  id?: number,
  nutrients: RecipeNutrientInput[] = [],
): number {
  const __remote = forwardProductionMutation('saveRecipe', [recipe, id, nutrients]);
  if (__remote.forwarded) return __remote.value as never;

  let recipeId = id;
  if (recipeId) {
    runQuery(
      `UPDATE recipes SET name=?, spirit_type=?, grain_type=?, grain_lbs=?, water_gal=?, yeast_strain=?, yeast_lbs=?, target_brix=?, target_final_brix=?, notes=?, assigned_user_id=?, assigned_user_name=?, updated_at=datetime('now') WHERE id=?`,
      [
        recipe.name,
        recipe.spirit_type,
        recipe.grain_type,
        recipe.grain_lbs,
        recipe.water_gal,
        recipe.yeast_strain,
        recipe.yeast_lbs,
        recipe.target_brix,
        recipe.target_final_brix,
        recipe.notes,
        recipe.assigned_user_id,
        recipe.assigned_user_name ?? '',
        recipeId,
      ],
    );
  } else {
    recipeId = insertRow(
      `INSERT INTO recipes (name, spirit_type, grain_type, grain_lbs, water_gal, yeast_strain, yeast_lbs, target_brix, target_final_brix, notes, assigned_user_id, assigned_user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        recipe.name,
        recipe.spirit_type,
        recipe.grain_type,
        recipe.grain_lbs,
        recipe.water_gal,
        recipe.yeast_strain,
        recipe.yeast_lbs,
        recipe.target_brix,
        recipe.target_final_brix,
        recipe.notes,
        recipe.assigned_user_id,
        recipe.assigned_user_name ?? '',
      ],
    );
  }
  persistRecipeNutrients(recipeId, nutrients);
  return recipeId;
}

export function deleteRecipe(id: number): void {
  const __remote = forwardProductionMutation('deleteRecipe', [id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('DELETE FROM recipe_nutrients WHERE recipe_id = ?', [id]);
  runQuery('DELETE FROM recipes WHERE id = ?', [id]);
}

// ── Wash & Fermentation ────────────────────────────────────

export function getMashBatches(): MashBatch[] {
  return queryAll<MashBatch>(
    'SELECT * FROM mash_batches ORDER BY start_date DESC',
  );
}

export function getMashBatch(id: number): MashBatch | undefined {
  return queryOne<MashBatch>('SELECT * FROM mash_batches WHERE id = ?', [id]) ?? undefined;
}

export function saveMashBatch(batch: Omit<MashBatch, 'id' | 'created_at'>, id?: number): number {
  const __remote = forwardProductionMutation('saveMashBatch', [batch, id]);
  if (__remote.forwarded) return __remote.value as never;

  if (id) {
    runQuery(
      `UPDATE mash_batches SET batch_number=?, recipe_name=?, grain_type=?, grain_lbs=?, grain_inventory_item_id=?, water_gal=?, yeast_strain=?, yeast_lbs=?, yeast_inventory_item_id=?, start_date=?, fermentation_start_date=?, expected_completion_date=?, target_brix=?, actual_brix=?, target_final_brix=?, status=?, assigned_user_id=?, assigned_user_name=?, notes=? WHERE id=?`,
      [batch.batch_number, batch.recipe_name, batch.grain_type, batch.grain_lbs, batch.grain_inventory_item_id, batch.water_gal, batch.yeast_strain, batch.yeast_lbs, batch.yeast_inventory_item_id, batch.start_date, batch.fermentation_start_date || null, batch.expected_completion_date || null, batch.target_brix, batch.actual_brix, batch.target_final_brix, batch.status, batch.assigned_user_id, batch.assigned_user_name ?? '', batch.notes, id],
    );
    return id;
  }
  return insertRow(
    `INSERT INTO mash_batches (batch_number, recipe_name, grain_type, grain_lbs, grain_inventory_item_id, water_gal, yeast_strain, yeast_lbs, yeast_inventory_item_id, start_date, fermentation_start_date, expected_completion_date, target_brix, actual_brix, target_final_brix, actual_final_brix, status, assigned_user_id, assigned_user_name, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [batch.batch_number, batch.recipe_name, batch.grain_type, batch.grain_lbs, batch.grain_inventory_item_id, batch.water_gal, batch.yeast_strain, batch.yeast_lbs, batch.yeast_inventory_item_id, batch.start_date, batch.fermentation_start_date || null, batch.expected_completion_date || null, batch.target_brix, batch.actual_brix, batch.target_final_brix, batch.actual_final_brix, batch.status, batch.assigned_user_id, batch.assigned_user_name ?? '', batch.notes],
  );
}

function applyWashIngredientInventory(
  previous: { itemId: number | null; lbs: number },
  next: { itemId: number | null; lbs: number },
  source: InventoryAdjustSource,
  consumeSummary: string,
  restoreSummary: string,
): void {
  if (
    previous.itemId != null
    && next.itemId != null
    && previous.itemId === next.itemId
  ) {
    applyInventoryDeltaByItemId(
      next.itemId,
      previous.lbs - next.lbs,
      { ...source, summary: consumeSummary },
    );
    return;
  }
  if (previous.itemId != null && previous.lbs > 0) {
    applyInventoryDeltaByItemId(previous.itemId, previous.lbs, { ...source, summary: restoreSummary });
  }
  if (next.itemId != null && next.lbs > 0) {
    applyInventoryDeltaByItemId(next.itemId, -next.lbs, { ...source, summary: consumeSummary });
  }
}

function withMashInventoryLinks(
  batch: Omit<MashBatch, 'id' | 'created_at'>,
): Omit<MashBatch, 'id' | 'created_at'> {
  return {
    ...batch,
    grain_inventory_item_id: batch.grain_lbs > 0 && batch.grain_type.trim()
      ? inventoryItemIdForUsage('sugar', batch.grain_type, batch.grain_inventory_item_id)
      : null,
    yeast_inventory_item_id: batch.yeast_lbs > 0 && batch.yeast_strain.trim()
      ? inventoryItemIdForUsage('yeast', batch.yeast_strain, batch.yeast_inventory_item_id)
      : null,
  };
}

function applyMashInventoryUsage(
  next: Omit<MashBatch, 'id' | 'created_at'>,
  previous?: MashBatch,
  previousNutrients: MashBatchNutrientInput[] = [],
  nextNutrients: MashBatchNutrientInput[] = [],
): void {
  const source: InventoryAdjustSource = {
    kind: 'wash',
    reference: next.batch_number?.trim() ?? previous?.batch_number?.trim() ?? '',
    summary: 'Wash batch',
  };
  const prevGrainId = previous?.grain_inventory_item_id
    ?? (previous && previous.grain_lbs > 0 && previous.grain_type.trim()
      ? inventoryItemIdForUsage('sugar', previous.grain_type, null)
      : null);
  const nextGrainId = next.grain_inventory_item_id;
  applyWashIngredientInventory(
    { itemId: prevGrainId ?? null, lbs: previous?.grain_lbs ?? 0 },
    { itemId: nextGrainId ?? null, lbs: next.grain_lbs ?? 0 },
    source,
    'Wash sugar',
    'Wash sugar restored',
  );

  const prevYeastId = previous?.yeast_inventory_item_id
    ?? (previous && previous.yeast_lbs > 0 && previous.yeast_strain.trim()
      ? inventoryItemIdForUsage('yeast', previous.yeast_strain, null)
      : null);
  const nextYeastId = next.yeast_inventory_item_id;
  applyWashIngredientInventory(
    { itemId: prevYeastId ?? null, lbs: previous?.yeast_lbs ?? 0 },
    { itemId: nextYeastId ?? null, lbs: next.yeast_lbs ?? 0 },
    source,
    'Wash yeast',
    'Wash yeast restored',
  );

  applyMashNutrientInventory(previousNutrients, nextNutrients, source.reference);
}

export interface FermenterAssignmentInput {
  equipmentId: number;
  volumeGal: number;
  status?: FermentationAssignmentStatus;
}

function assignmentStatus(status: string | null | undefined): FermentationAssignmentStatus {
  if (status === 'complete' || status === 'discarded') return status;
  return 'fermenting';
}

export function getMashFermenterAssignments(mashBatchId: number): (MashFermenterAssignment & { equipment_name: string })[] {
  return queryAll(
    `SELECT a.*, fe.name as equipment_name
     FROM mash_fermenter_assignments a
     JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
     WHERE a.mash_batch_id = ?
     ORDER BY a.id`,
    [mashBatchId],
  );
}

export function getAllMashFermenterAssignments(): (MashFermenterAssignment & { equipment_name: string; batch_number: string })[] {
  return queryAll(
    `SELECT a.*, fe.name as equipment_name, m.batch_number
     FROM mash_fermenter_assignments a
     JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
     JOIN mash_batches m ON m.id = a.mash_batch_id
     ORDER BY m.start_date DESC`,
  );
}

export function isFermenterAvailable(equipmentId: number, forMashBatchId?: number): boolean {
  const active = queryOne<{ mash_batch_id: number }>(`
    SELECT a.mash_batch_id FROM mash_fermenter_assignments a
    JOIN mash_batches m ON m.id = a.mash_batch_id
    WHERE a.floor_equipment_id = ?
      AND a.volume_gal > 0.01
      AND COALESCE(a.status, 'fermenting') != 'discarded'
      AND m.status IN ('fermenting', 'complete')
  `, [equipmentId]);
  if (!active) return true;
  return forMashBatchId !== undefined && active.mash_batch_id === forMashBatchId;
}

export interface FermenterWashSourceOption extends MashFermenterAssignment {
  equipment_name: string;
  batch_number: string;
  recipe_name: string;
}

/** @deprecated Use FermenterWashSourceOption */
export type HeavyRumSourceFermenterOption = FermenterWashSourceOption;

/** Fermenters holding wash (fermenting or fermentation complete) — distillation source picker. */
export function getFermenterWashSourceFermenters(
  excludeRunId?: number,
): FermenterWashSourceOption[] {
  const rows = queryAll<{
    id: number;
    mash_batch_id: number;
    floor_equipment_id: number;
    volume_gal: number;
    status: FermentationAssignmentStatus;
    equipment_name: string;
    batch_number: string;
    recipe_name: string;
  }>(`
    SELECT a.id, a.mash_batch_id, a.floor_equipment_id, a.volume_gal, a.status,
           fe.name as equipment_name, m.batch_number, m.recipe_name
    FROM mash_fermenter_assignments a
    JOIN mash_batches m ON m.id = a.mash_batch_id
    JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
    WHERE a.volume_gal > 0.01
      AND COALESCE(a.status, 'fermenting') != 'discarded'
      AND m.status IN ('fermenting', 'complete')
      AND fe.equipment_type = 'fermenter'
    ORDER BY fe.name COLLATE NOCASE, m.batch_number COLLATE NOCASE
  `);

  const options: FermenterWashSourceOption[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const chargeable = getChargeableFermentersForMash(row.mash_batch_id, excludeRunId);
    if (!chargeable.some((c) => c.floor_equipment_id === row.floor_equipment_id)) continue;
    const key = `${row.mash_batch_id}:${row.floor_equipment_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      id: row.id,
      mash_batch_id: row.mash_batch_id,
      floor_equipment_id: row.floor_equipment_id,
      volume_gal: row.volume_gal,
      status: assignmentStatus(row.status),
      equipment_name: row.equipment_name,
      batch_number: row.batch_number,
      recipe_name: row.recipe_name,
    });
  }
  return options;
}

export function getHeavyRumSourceFermenters(
  excludeRunId?: number,
): FermenterWashSourceOption[] {
  return getFermenterWashSourceFermenters(excludeRunId);
}

export function getChargeableFermentersForMash(
  mashBatchId: number,
  excludeRunId?: number,
): (MashFermenterAssignment & { equipment_name: string })[] {
  const assignments = getMashFermenterAssignments(mashBatchId);
  return assignments.filter((a) => {
    if (a.volume_gal <= 0.01) return false;
    if (assignmentStatus(a.status) === 'discarded') return false;
    const washRunUsingFermenter = queryOne<{ id: number }>(
      `SELECT id FROM distillation_runs
       WHERE source_mash_batch_id = ?
         AND source_fermenter_equipment_id = ?
         AND run_type = 'wash'
         AND status IN ('running', 'complete')
         AND (? IS NULL OR id != ?)
       LIMIT 1`,
      [mashBatchId, a.floor_equipment_id, excludeRunId ?? null, excludeRunId ?? -1],
    );
    return !washRunUsingFermenter;
  });
}

/** Wash left in fermenter assignment, plus charge already on an edited heavy rum run. */
export function getFermenterChargeCapacityGal(
  mashBatchId: number,
  equipmentId: number,
  excludeRunId?: number,
): number {
  const assignment = findFermenterAssignmentForMashCharge(mashBatchId, equipmentId);
  let available = assignment?.volume_gal ?? 0;
  if (excludeRunId) {
    const run = queryOne<{ charge_volume_gal: number; run_type: string }>(
      'SELECT charge_volume_gal, run_type FROM distillation_runs WHERE id = ?',
      [excludeRunId],
    );
    if (run?.run_type === 'heavy_rum') {
      available += run.charge_volume_gal ?? 0;
    }
  }
  return available;
}

export function getAvailableFermenters(forMashBatchId?: number): FloorEquipment[] {
  return onlyProductionUsable(getFloorEquipment().filter(
    (e) => e.equipment_type === 'fermenter' && isFermenterAvailable(e.id, forMashBatchId),
  ));
}

type EquipmentListOptions = { includeUnavailable?: boolean };

function listForProduction<T extends FloorEquipment>(
  items: T[],
  options?: EquipmentListOptions,
): T[] {
  return options?.includeUnavailable ? items : onlyProductionUsable(items);
}

export function getPotStills(options?: EquipmentListOptions): FloorEquipment[] {
  return listForProduction(getFloorEquipment().filter(
    (e) => e.equipment_type === 'pot_still' || e.equipment_type === 'column_still',
  ), options);
}

/** Floor equipment shown as a bottling line (bottling line icon). */
export function getBottlingLines(options?: EquipmentListOptions): FloorEquipment[] {
  return listForProduction(
    getFloorEquipment().filter((e) => resolveEquipmentIcon(e.icon, e.equipment_type) === 'bottling_line'),
    options,
  );
}

export function getActiveBottlingRunOnEquipment(
  equipmentId: number,
  excludeRunId?: number,
): { id: number; batch_number: string; status: string } | undefined {
  if (equipmentId <= 0) return undefined;
  return queryOne<{ id: number; batch_number: string; status: string }>(
    `SELECT b.id, b.batch_number, b.status
     FROM bottling_runs b
     JOIN bottling_run_equipment e ON e.bottling_run_id = b.id
     WHERE e.floor_equipment_id = ?
       AND b.status IN ('running', 'planned')
       AND (? IS NULL OR b.id != ?)
     ORDER BY CASE b.status WHEN 'running' THEN 0 ELSE 1 END, b.id DESC
     LIMIT 1`,
    [equipmentId, excludeRunId ?? null, excludeRunId ?? -1],
  ) ?? undefined;
}

export function getStillCapacityByName(stillName: string): number | null {
  const trimmed = stillName.trim();
  if (!trimmed) return null;
  const row = queryOne<{ capacity_gal: number }>(
    `SELECT capacity_gal FROM floor_equipment
     WHERE name = ? AND equipment_type IN ('pot_still', 'column_still')`,
    [trimmed],
  );
  return row?.capacity_gal ?? null;
}

export function getActiveDistillationRunOnStill(
  stillName: string,
  excludeRunId?: number,
): { id: number; batch_number: string; status: string; charge_volume_gal: number } | undefined {
  const trimmed = stillName.trim();
  if (!trimmed) return undefined;
  return queryOne<{ id: number; batch_number: string; status: string; charge_volume_gal: number }>(
    `SELECT id, batch_number, status, charge_volume_gal FROM distillation_runs
     WHERE still_name = ? AND status = 'running'
     AND (? IS NULL OR id != ?)
     LIMIT 1`,
    [trimmed, excludeRunId ?? null, excludeRunId ?? -1],
  ) ?? undefined;
}

/** Planned wash or heavy rum run already scheduled from this fermenter. */
export function getPlannedDistillationForFermenter(
  fermenterId: number,
  preferRunType?: string,
): DistillationRunView | undefined {
  const planned = getDistillationRuns().filter((run) => (
    run.source_fermenter_equipment_id === fermenterId
    && run.status === 'planned'
    && (run.run_type === 'wash' || run.run_type === 'heavy_rum')
  ));
  return choosePlannedFermenterRun(planned, preferRunType);
}

/** Running run first, otherwise a planned run, so the process menu can open cuts. */
export function getDistillationRunForCuts(
  stillName: string,
): { id: number; batch_number: string; status: string } | undefined {
  const trimmed = stillName.trim();
  if (!trimmed) return undefined;
  return queryOne<{ id: number; batch_number: string; status: string }>(
    `SELECT id, batch_number, status FROM distillation_runs
     WHERE still_name = ? AND status IN ('running', 'planned')
     ORDER BY CASE status WHEN 'running' THEN 0 ELSE 1 END, id DESC
     LIMIT 1`,
    [trimmed],
  ) ?? undefined;
}

function assertStillAvailableForCharge(stillName: string, excludeRunId?: number): void {
  const occupied = getActiveDistillationRunOnStill(stillName, excludeRunId);
  if (!occupied) return;
  throw new Error(
    stillAlreadyOccupiedMessage(
      stillName.trim(),
      occupied.batch_number,
      occupied.status,
      occupied.charge_volume_gal,
    ),
  );
}

export function getHoldingTanks(options?: EquipmentListOptions): FloorEquipment[] {
  syncHoldingTankStatuses();
  return listForProduction(
    getFloorEquipment().filter((e) => e.equipment_type === 'holding_tank'),
    options,
  );
}

export function getCollectionVessels(options?: EquipmentListOptions): FloorEquipment[] {
  syncHoldingTankStatuses();
  return listForProduction(
    getFloorEquipment().filter((e) => e.equipment_type === 'collection_vessel'),
    options,
  );
}

export function getStillageTanks(options?: EquipmentListOptions): FloorEquipment[] {
  syncHoldingTankStatuses();
  return listForProduction(
    getFloorEquipment().filter((e) => isStillageTankType(e.equipment_type)),
    options,
  );
}

/** Cut type of the spirit still in the vessel. Empty vessels are not locked to a run or a cut. */
export function getCollectionVesselStoredCutType(
  vesselId: number,
  excludeCutId?: number,
): StoredCutType | null {
  let volume = getHoldingTankContents(vesselId).volume_gal;
  if (excludeCutId) {
    const excluded = queryOne<{ volume_gal: number; holding_tank_equipment_id: number | null; status: string }>(
      `SELECT c.volume_gal, c.holding_tank_equipment_id, r.status
       FROM distillation_cuts c
       JOIN distillation_runs r ON r.id = c.distillation_run_id
       WHERE c.id = ?`,
      [excludeCutId],
    );
    if (
      excluded?.holding_tank_equipment_id === vesselId
      && runConsumesSource(excluded.status)
    ) {
      volume -= excluded.volume_gal;
    }
  }

  const cuts = queryAll<{ cut_type: CutType; volume_gal: number; occurred_at: string }>(
    `SELECT c.cut_type, c.volume_gal, c.start_time as occurred_at
     FROM distillation_cuts c
     JOIN distillation_runs r ON r.id = c.distillation_run_id
     WHERE c.holding_tank_equipment_id = ?
       AND c.volume_gal > 0
       AND r.status IN ('running', 'complete')
       AND (? IS NULL OR c.id != ?)`,
    [vesselId, excludeCutId ?? null, excludeCutId ?? 0],
  );
  const transfers = queryAll<{
    volume_gal: number;
    occurred_at: string;
    source_tank_equipment_id: number;
  }>(
    `SELECT volume_gal, transfer_date as occurred_at, source_tank_equipment_id
     FROM holding_tank_transfers
     WHERE dest_tank_equipment_id = ?
       AND volume_gal > 0`,
    [vesselId],
  );

  const stillage = queryAll<{ volume_gal: number; occurred_at: string }>(`
    SELECT stillage_volume_gal as volume_gal, run_date as occurred_at
    FROM distillation_runs
    WHERE stillage_holding_tank_equipment_id = ?
      AND status = 'complete'
      AND COALESCE(stillage_discarded, 0) = 0
      AND stillage_volume_gal > 0
  `, [vesselId]);

  const inflows = [
    ...cuts.map((cut) => ({
      occurredAt: cut.occurred_at,
      volumeGal: cut.volume_gal,
      cutType: cut.cut_type as CutType,
      proofingWater: false,
    })),
    ...transfers.map((transfer) => ({
      occurredAt: transfer.occurred_at,
      volumeGal: transfer.volume_gal,
      cutType: singleCutTypeOnEquipment(transfer.source_tank_equipment_id),
      proofingWater: false,
    })),
    ...stillage.map((row) => ({
      occurredAt: row.occurred_at,
      volumeGal: row.volume_gal,
      cutType: null as CutType | null,
      proofingWater: false,
    })),
    ...proofingWaterInflows(vesselId),
  ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  return storedCutTypeFromInflows(inflows, volume);
}

/** Gauge rise from watering down alcohol that stayed in the tank. */
function proofingWaterInflows(tankId: number): {
  occurredAt: string;
  volumeGal: number;
  cutType: CutType | null;
  proofingWater: true;
}[] {
  return queryAll<{ volume_gal: number; occurred_at: string }>(`
    SELECT (finished_volume_gal - spirit_volume_gal) as volume_gal, recorded_at as occurred_at
    FROM holding_tank_dilutions
    WHERE tank_equipment_id = ?
      AND finished_volume_gal > spirit_volume_gal + 0.001
  `, [tankId]).map((row) => ({
    occurredAt: row.occurred_at,
    volumeGal: row.volume_gal,
    cutType: null,
    proofingWater: true as const,
  }));
}

/** Cut type from cuts on a vessel, without following transfers (avoids a lookup loop). */
function singleCutTypeOnEquipment(equipmentId: number): CutType | null {
  const volume = getHoldingTankContents(equipmentId).volume_gal;
  const cuts = queryAll<{ cut_type: CutType; volume_gal: number; occurred_at: string }>(
    `SELECT c.cut_type, c.volume_gal, c.start_time as occurred_at
     FROM distillation_cuts c
     JOIN distillation_runs r ON r.id = c.distillation_run_id
     WHERE c.holding_tank_equipment_id = ?
       AND c.volume_gal > 0
       AND r.status IN ('running', 'complete')
     ORDER BY c.start_time DESC`,
    [equipmentId],
  );
  const inflows = [
    ...cuts.map((cut) => ({
      occurredAt: cut.occurred_at,
      volumeGal: cut.volume_gal,
      cutType: cut.cut_type,
      proofingWater: false,
    })),
    ...proofingWaterInflows(equipmentId),
  ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const stored = storedCutTypeFromInflows(inflows, volume);
  return stored === 'mixed' || stored == null ? null : stored;
}

export function collectionVesselAcceptsCutType(
  vesselId: number,
  cutType: CutType,
  excludeCutId?: number,
): boolean {
  return collectionVesselAcceptsIncomingCut(
    getCollectionVesselStoredCutType(vesselId, excludeCutId),
    cutType,
  );
}

/** Collection vessels that are empty or already hold this cut type only. */
export function getCollectionVesselsForCutType(
  cutType: CutType,
  excludeCutId?: number,
  options?: EquipmentListOptions,
): FloorEquipment[] {
  return getCollectionVessels(options).filter((v) =>
    collectionVesselAcceptsCutType(v.id, cutType, excludeCutId),
  );
}

/** Holding tanks, stillage tanks, and collection vessels — equipment on the spirit ledger. */
export function getSpiritTransferVessels(): FloorEquipment[] {
  syncHoldingTankStatuses();
  return onlyProductionUsable(getFloorEquipment().filter(
    (e) => isSpiritLedgerEquipmentType(e.equipment_type),
  ));
}

export function getSpiritTransferVesselsWithContents(): (FloorEquipment & HoldingTankContents)[] {
  return getSpiritTransferVessels().map((tank) => ({
    ...tank,
    ...getHoldingTankContents(tank.id),
  }));
}

function assertSpiritTransferVessel(equipmentId: number, role: 'source' | 'destination'): void {
  const row = queryOne<{ equipment_type: string; name: string }>(
    'SELECT equipment_type, name FROM floor_equipment WHERE id = ?',
    [equipmentId],
  );
  if (!row) {
    throw new Error(`${role === 'source' ? 'Source' : 'Destination'} tank not found.`);
  }
  if (!isSpiritLedgerEquipmentType(row.equipment_type)) {
    throw new Error(`${row.name} cannot be used for spirit transfers — choose a holding tank, stillage tank, or collection vessel.`);
  }
}

/** Gallons of tails removed from a source tank. Proofing water stays out of that total. */
const TANK_CHARGE_DRAWN_GAL_SQL = `
  CASE
    WHEN COALESCE(proof_water_gal, 0) > 0.001 AND proof_spirit_gal IS NOT NULL
    THEN proof_spirit_gal
    ELSE charge_volume_gal
  END
`;

/** Alcohol gallons removed from a source tank, using the tails ABV before proofing water. */
const TANK_CHARGE_DRAWN_GPA_SQL = `
  CASE
    WHEN COALESCE(proof_water_gal, 0) > 0.001 AND proof_spirit_gal IS NOT NULL
    THEN proof_spirit_gal * COALESCE(proof_spirit_abv, 0) / 100.0
    ELSE charge_volume_gal * COALESCE(charge_abv, 0) / 100.0
  END
`;

function computeHoldingTankContents(
  tankId: number,
  excludeRunId?: number,
  excludeBlendId?: number,
  excludeBottlingRunId?: number,
): HoldingTankContents & { production_volume_gal: number; production_gpa: number } {
  const ins = queryOne<{ volume_gal: number; gpa: number; run_count: number; cut_count: number }>(`
    SELECT
      COALESCE(SUM(c.volume_gal), 0) as volume_gal,
      COALESCE(SUM(c.volume_gal * c.abv / 100), 0) as gpa,
      COUNT(DISTINCT c.distillation_run_id) as run_count,
      COUNT(*) as cut_count
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    WHERE c.holding_tank_equipment_id = ?
      AND r.status IN ('running', 'complete')
  `, [tankId]);

  const runOuts = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(drawn_gal), 0) as volume_gal,
      COALESCE(SUM(drawn_gpa), 0) as gpa
    FROM (
      SELECT s.volume_gal as drawn_gal, s.volume_gal * COALESCE(s.abv, 0) / 100.0 as drawn_gpa,
        ${DISTILLATION_CHARGE_DRAWN_AT_SQL} as drawn_at
      FROM distillation_run_tank_sources s
      JOIN distillation_runs r ON r.id = s.distillation_run_id
      WHERE s.holding_tank_equipment_id = ?
        AND r.status IN ('running', 'complete')
        AND (? IS NULL OR r.id != ?)
      UNION ALL
      SELECT ${TANK_CHARGE_DRAWN_GAL_SQL} as drawn_gal, ${TANK_CHARGE_DRAWN_GPA_SQL} as drawn_gpa,
        ${DISTILLATION_CHARGE_DRAWN_AT_RUN_SQL} as drawn_at
      FROM distillation_runs r
      WHERE r.source_holding_tank_equipment_id = ?
        AND r.status IN ('running', 'complete')
        AND (? IS NULL OR r.id != ?)
        AND NOT EXISTS (
          SELECT 1 FROM distillation_run_tank_sources s WHERE s.distillation_run_id = r.id
        )
    ) AS tank_draws
  `, [
    tankId, excludeRunId ?? null, excludeRunId ?? -1,
    tankId, excludeRunId ?? null, excludeRunId ?? -1,
  ]);

  const blendOuts = queryOne<{ volume_gal: number; gpa: number }>(
    blendTankDrawsSql('?', '?'),
    [
      tankId, excludeBlendId ?? null, excludeBlendId ?? -1,
      tankId, excludeBlendId ?? null, excludeBlendId ?? -1,
    ],
  );

  const bottlingOuts = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(source_volume_gal), 0) as volume_gal,
      COALESCE(SUM(
        source_volume_gal * COALESCE(source_abv, final_abv, 0) / 100
      ), 0) as gpa
    FROM bottling_runs
    WHERE source_holding_tank_equipment_id = ?
      AND source_volume_gal > 0
      AND (? IS NULL OR id != ?)
  `, [tankId, excludeBottlingRunId ?? null, excludeBottlingRunId ?? -1]);

  const bottlingReturns = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(r.volume_gal), 0) as volume_gal,
      COALESCE(SUM(r.volume_gal * COALESCE(b.final_abv, 0) / 100.0), 0) as gpa
    FROM bottling_run_returns r
    JOIN bottling_runs b ON b.id = r.bottling_run_id
    WHERE r.holding_tank_equipment_id = ?
      AND COALESCE(r.volume_gal, 0) > 0
      AND (? IS NULL OR b.id != ?)
  `, [tankId, excludeBottlingRunId ?? null, excludeBottlingRunId ?? -1]);

  const barrelFillOuts = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(volume_gal), 0) as volume_gal,
      COALESCE(SUM(volume_gal * abv / 100), 0) as gpa
    FROM barrel_fills
    WHERE source_holding_tank_equipment_id = ?
  `, [tankId]);

  const transferIns = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(volume_gal), 0) as volume_gal,
      COALESCE(SUM(volume_gal * abv / 100), 0) as gpa
    FROM holding_tank_transfers
    WHERE dest_tank_equipment_id = ?
  `, [tankId]);

  const transferOuts = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(volume_gal), 0) as volume_gal,
      COALESCE(SUM(volume_gal * abv / 100), 0) as gpa
    FROM holding_tank_transfers
    WHERE source_tank_equipment_id = ?
  `, [tankId]);

  const blendIns = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(final_volume_gal), 0) as volume_gal,
      COALESCE(SUM(final_volume_gal * final_abv / 100), 0) as gpa
    FROM blend_products
    WHERE output_holding_tank_equipment_id = ?
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
      AND final_volume_gal > 0
  `, [tankId]);

  const stillageIns = queryOne<{ volume_gal: number; gpa: number }>(`
    SELECT
      COALESCE(SUM(stillage_volume_gal), 0) as volume_gal,
      COALESCE(SUM(
        CASE
          WHEN COALESCE(alcohol_loss_gal, 0) > 0 AND COALESCE(stillage_volume_gal, 0) > 0
          THEN MIN(alcohol_loss_gal, stillage_volume_gal)
          ELSE 0
        END
      ), 0) as gpa
    FROM distillation_runs
    WHERE stillage_holding_tank_equipment_id = ?
      AND status = 'complete'
      AND COALESCE(stillage_discarded, 0) = 0
      AND stillage_volume_gal > 0
  `, [tankId]);

  const opening = queryOne<{ volume_gal: number; alcohol_gal: number }>(`
    SELECT volume_gal, alcohol_gal
    FROM holding_tank_opening_balances
    WHERE tank_equipment_id = ?
  `, [tankId]);

  const dilutionIns = queryOne<{ volume_gal: number }>(`
    SELECT COALESCE(SUM(finished_volume_gal - spirit_volume_gal), 0) as volume_gal
    FROM holding_tank_dilutions
    WHERE tank_equipment_id = ?
      AND finished_volume_gal > spirit_volume_gal
  `, [tankId]);

  const volumeIn = (ins?.volume_gal ?? 0) + (transferIns?.volume_gal ?? 0) + (blendIns?.volume_gal ?? 0)
    + (stillageIns?.volume_gal ?? 0) + (bottlingReturns?.volume_gal ?? 0)
    + (dilutionIns?.volume_gal ?? 0);
  const volumeOut = (runOuts?.volume_gal ?? 0) + (blendOuts?.volume_gal ?? 0)
    + (bottlingOuts?.volume_gal ?? 0) + (barrelFillOuts?.volume_gal ?? 0) + (transferOuts?.volume_gal ?? 0);
  const gpaIn = (ins?.gpa ?? 0) + (transferIns?.gpa ?? 0) + (blendIns?.gpa ?? 0)
    + (bottlingReturns?.gpa ?? 0) + (stillageIns?.gpa ?? 0);
  const gpaOut = (runOuts?.gpa ?? 0) + (blendOuts?.gpa ?? 0)
    + (bottlingOuts?.gpa ?? 0) + (barrelFillOuts?.gpa ?? 0) + (transferOuts?.gpa ?? 0);
  const productionVolume = volumeIn - volumeOut;
  const productionGpa = gpaIn - gpaOut;
  const netVolume = productionVolume + (opening?.volume_gal ?? 0);
  const netGpa = productionGpa + (opening?.alcohol_gal ?? 0);
  const TANK_EMPTY_GAL = 0.05;
  let volume_gal = Math.max(0, netVolume);
  const gpaRemaining = Math.max(0, netGpa);
  let abv = 0;
  if (volume_gal <= TANK_EMPTY_GAL) {
    volume_gal = 0;
    abv = 0;
  } else if (gpaRemaining > 0) {
    abv = (gpaRemaining / volume_gal) * 100;
  }

  return {
    volume_gal,
    abv,
    run_count: ins?.run_count ?? 0,
    cut_count: ins?.cut_count ?? 0,
    production_volume_gal: productionVolume,
    production_gpa: productionGpa,
  };
}

export function getHoldingTankContents(
  tankId: number,
  excludeRunId?: number,
  excludeBlendId?: number,
  excludeBottlingRunId?: number,
): HoldingTankContents {
  const ledger = computeHoldingTankContents(
    tankId,
    excludeRunId,
    excludeBlendId,
    excludeBottlingRunId,
  );
  return {
    volume_gal: ledger.volume_gal,
    abv: ledger.abv,
    run_count: ledger.run_count,
    cut_count: ledger.cut_count,
  };
}

export interface HoldingTankOnHand {
  id: number;
  tank_equipment_id: number;
  measured_volume_gal: number;
  measured_abv: number;
  recorded_at: string;
  notes: string;
  liquid_label: string;
}

export interface HoldingTankVolumeVariance {
  id: number;
  tank_equipment_id: number;
  tank_name: string;
  book_volume_gal: number;
  book_abv: number;
  set_volume_gal: number;
  set_abv: number;
  variance_gal: number;
  recorded_at: string;
  notes: string;
  changed_by: string | null;
  liquid_label: string;
}

function recordHoldingTankVolumeVariance(input: {
  tankEquipmentId: number;
  bookVolumeGal: number;
  bookAbv: number;
  setVolumeGal: number;
  setAbv: number;
  recordedAt: string;
  notes: string;
  changedBy: string;
  liquidLabel?: string;
}): void {
  const bookVolume = roundThousandths(input.bookVolumeGal);
  const setVolume = roundThousandths(input.setVolumeGal);
  insertRow(
    `INSERT INTO holding_tank_volume_variances
      (tank_equipment_id, book_volume_gal, book_abv, set_volume_gal, set_abv, variance_gal, recorded_at, notes, changed_by, liquid_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.tankEquipmentId,
      bookVolume,
      roundThousandths(input.bookAbv),
      setVolume,
      roundThousandths(input.setAbv),
      tankVolumeVarianceGal(bookVolume, setVolume),
      input.recordedAt,
      input.notes,
      input.changedBy,
      input.liquidLabel?.trim() ?? '',
    ],
  );
}

export function getHoldingTankVolumeVariances(): HoldingTankVolumeVariance[] {
  return queryAll<HoldingTankVolumeVariance>(`
    SELECT v.id, v.tank_equipment_id, e.name as tank_name,
           v.book_volume_gal, v.book_abv, v.set_volume_gal, v.set_abv,
           v.variance_gal, v.recorded_at, v.notes, v.changed_by, COALESCE(v.liquid_label, '') as liquid_label
    FROM holding_tank_volume_variances v
    JOIN floor_equipment e ON e.id = v.tank_equipment_id
    ORDER BY v.recorded_at DESC, v.id DESC
  `);
}

export function getHoldingTankOnHand(tankId: number): HoldingTankOnHand | null {
  return queryOne<HoldingTankOnHand>(
    `SELECT id, tank_equipment_id, measured_volume_gal, measured_abv, recorded_at, notes,
            COALESCE(liquid_label, '') as liquid_label
     FROM holding_tank_opening_balances
     WHERE tank_equipment_id = ?`,
    [tankId],
  );
}

/** Below this a tank reading is empty and needs no description. */
const TANK_LABEL_MIN_GAL = 0.05;

export function getPendingTankSetVolumeRequests(): import('../types').TankSetVolumeRequestView[] {
  return queryAll<import('../types').TankSetVolumeRequestView>(`
    SELECT r.*, fe.name AS tank_name
    FROM tank_set_volume_requests r
    JOIN floor_equipment fe ON fe.id = r.tank_equipment_id
    WHERE r.status = 'pending'
    ORDER BY r.created_at DESC
  `).map((row) => {
    const book = getHoldingTankContents(row.tank_equipment_id);
    return {
      ...row,
      tank_name: row.tank_name,
      book_volume_gal: book.volume_gal,
      book_abv: book.abv,
    };
  });
}

export function queueTankSetVolumeRequest(
  mutationName: 'saveHoldingTankOnHand' | 'clearHoldingTankOnHand',
  mutationArgs: unknown[],
  requestedBy: string,
): { pending: true; requestId: number; tankEquipmentId: number } {
  const __remote = forwardProductionMutation('queueTankSetVolumeRequest', [mutationName, mutationArgs, requestedBy]);
  if (__remote.forwarded) return __remote.value as never;

  if (mutationName === 'saveHoldingTankOnHand' && mutationArgs[0] && typeof mutationArgs[0] === 'object') {
    const input = mutationArgs[0] as {
      tankEquipmentId: number;
      volumeGal: number;
      abv: number;
      recordedAt: string;
      notes?: string;
      changedBy?: string;
      liquidLabel?: string;
    };
    assertSpiritTransferVessel(input.tankEquipmentId, 'destination');
    if (!Number.isFinite(input.volumeGal) || input.volumeGal < 0) {
      throw new Error('Enter the gallons on hand.');
    }
    if (!Number.isFinite(input.abv) || input.abv < 0) {
      throw new Error('Enter an ABV from 0 to 99.');
    }
    assertEnteredAbv(input.abv, 'ABV');
    if (!input.recordedAt?.trim()) {
      throw new Error('Enter the date of this reading.');
    }
    const measuredVolume = Math.round(input.volumeGal * 1000) / 1000;
    const liquidLabel = measuredVolume > TANK_LABEL_MIN_GAL ? (input.liquidLabel?.trim() ?? '') : '';
    if (measuredVolume > TANK_LABEL_MIN_GAL && !liquidLabel) {
      throw new Error('Enter what is in the tank.');
    }
    const production = computeHoldingTankContents(input.tankEquipmentId);
    const notes = input.notes?.trim() ?? '';
    if (tankReadingChanged(production.volume_gal, measuredVolume, production.abv, input.abv)) {
      const reasonError = volumeChangeReasonError(notes);
      if (reasonError) throw new Error(reasonError);
    }
    runQuery(
      `UPDATE tank_set_volume_requests SET status = 'rejected', decided_at = datetime('now'),
         decided_by = 'Superseded by newer request'
       WHERE tank_equipment_id = ? AND status = 'pending'`,
      [input.tankEquipmentId],
    );
    const requestId = insertRow(
      `INSERT INTO tank_set_volume_requests
        (tank_equipment_id, action, volume_gal, abv, liquid_label, recorded_at, notes, requested_by)
       VALUES (?, 'set', ?, ?, ?, ?, ?, ?)`,
      [
        input.tankEquipmentId,
        measuredVolume,
        Math.round(input.abv * 1000) / 1000,
        liquidLabel,
        input.recordedAt,
        input.notes?.trim() ?? '',
        requestedBy.trim() || input.changedBy?.trim() || 'Unknown',
      ],
    );
    return { pending: true, requestId, tankEquipmentId: input.tankEquipmentId };
  }
  if (mutationName === 'clearHoldingTankOnHand') {
    const tankId = Number(mutationArgs[0]);
    const reason = typeof mutationArgs[1] === 'string' ? mutationArgs[1] : '';
    const reasonError = volumeChangeReasonError(reason);
    if (reasonError) throw new Error(reasonError);
    if (!Number.isInteger(tankId) || tankId <= 0) {
      throw new Error('Tank not found.');
    }
    runQuery(
      `UPDATE tank_set_volume_requests SET status = 'rejected', decided_at = datetime('now'),
         decided_by = 'Superseded by newer request'
       WHERE tank_equipment_id = ? AND status = 'pending'`,
      [tankId],
    );
    const requestId = insertRow(
      `INSERT INTO tank_set_volume_requests
        (tank_equipment_id, action, recorded_at, notes, requested_by)
       VALUES (?, 'clear', ?, ?, ?)`,
      [tankId, localIsoDate(), reason.trim(), requestedBy.trim() || String(mutationArgs[2] ?? 'Unknown')],
    );
    return { pending: true, requestId, tankEquipmentId: tankId };
  }
  throw new Error('Invalid tank set volume request.');
}

export function approveTankSetVolumeRequest(requestId: number, decidedBy: string): void {
  const __remote = forwardProductionMutation('approveTankSetVolumeRequest', [requestId, decidedBy]);
  if (__remote.forwarded) return __remote.value as never;

  const row = queryOne<import('../types').TankSetVolumeRequest>(
    'SELECT * FROM tank_set_volume_requests WHERE id = ?',
    [requestId],
  );
  if (!row || row.status !== 'pending') {
    throw new Error('This request is no longer pending.');
  }
  if (row.action === 'set') {
    if (row.volume_gal == null || row.abv == null) {
      throw new Error('This request is missing volume or ABV.');
    }
    saveHoldingTankOnHand({
      tankEquipmentId: row.tank_equipment_id,
      volumeGal: row.volume_gal,
      abv: row.abv,
      recordedAt: row.recorded_at,
      notes: row.notes,
      changedBy: row.requested_by,
      liquidLabel: row.liquid_label,
    });
  } else {
    clearHoldingTankOnHand(row.tank_equipment_id, row.notes, row.requested_by);
  }
  runQuery(
    `UPDATE tank_set_volume_requests
     SET status = 'approved', decided_at = datetime('now'), decided_by = ?
     WHERE id = ?`,
    [decidedBy.trim() || 'Owner', requestId],
  );
}

export function rejectTankSetVolumeRequest(requestId: number, decidedBy: string, reason?: string): void {
  const __remote = forwardProductionMutation('rejectTankSetVolumeRequest', [requestId, decidedBy, reason]);
  if (__remote.forwarded) return __remote.value as never;

  const row = queryOne<{ status: string }>(
    'SELECT status FROM tank_set_volume_requests WHERE id = ?',
    [requestId],
  );
  if (!row || row.status !== 'pending') {
    throw new Error('This request is no longer pending.');
  }
  const note = reason?.trim() ? reason.trim() : '';
  runQuery(
    `UPDATE tank_set_volume_requests
     SET status = 'rejected',
         decided_at = datetime('now'),
         decided_by = ?,
         notes = CASE WHEN ? != '' THEN trim(notes || ' Rejected: ' || ?) ELSE notes END
     WHERE id = ?`,
    [decidedBy.trim() || 'Owner', note, note, requestId],
  );
}

/** Record the gallons and ABV already in a tank, without inventing a distillation or transfer. */
export function saveHoldingTankOnHand(input: {
  tankEquipmentId: number;
  volumeGal: number;
  abv: number;
  recordedAt: string;
  notes?: string;
  changedBy: string;
  /** What the liquid is. Required when the tank holds anything. */
  liquidLabel?: string;
}): void {
  const __remote = forwardProductionMutation('saveHoldingTankOnHand', [input]);
  if (__remote.forwarded) return __remote.value as never;

  assertSpiritTransferVessel(input.tankEquipmentId, 'destination');
  if (!Number.isFinite(input.volumeGal) || input.volumeGal < 0) {
    throw new Error('Enter the gallons on hand.');
  }
  if (!Number.isFinite(input.abv) || input.abv < 0) {
    throw new Error('Enter an ABV from 0 to 99.');
  }
  assertEnteredAbv(input.abv, 'ABV');
  if (!input.recordedAt?.trim()) {
    throw new Error('Enter the date of this reading.');
  }
  const measuredVolume = Math.round(input.volumeGal * 1000) / 1000;
  const measuredAbv = Math.round(input.abv * 1000) / 1000;
  const liquidLabel = measuredVolume > TANK_LABEL_MIN_GAL ? (input.liquidLabel?.trim() ?? '') : '';
  if (measuredVolume > TANK_LABEL_MIN_GAL && !liquidLabel) {
    throw new Error('Enter what is in the tank.');
  }
  const production = computeHoldingTankContents(input.tankEquipmentId);
  const notes = input.notes?.trim() ?? '';
  if (tankReadingChanged(production.volume_gal, measuredVolume, production.abv, measuredAbv)) {
    const reasonError = volumeChangeReasonError(notes);
    if (reasonError) throw new Error(reasonError);
  }
  recordHoldingTankVolumeVariance({
    tankEquipmentId: input.tankEquipmentId,
    bookVolumeGal: production.volume_gal,
    bookAbv: production.abv,
    setVolumeGal: measuredVolume,
    setAbv: measuredAbv,
    recordedAt: input.recordedAt,
    notes,
    changedBy: input.changedBy.trim() || 'Unknown',
    liquidLabel,
  });
  const adjustmentVolume = Math.round((measuredVolume - production.production_volume_gal) * 1000) / 1000;
  const adjustmentAlcohol = Math.round((measuredVolume * measuredAbv / 100 - production.production_gpa) * 1000) / 1000;
  const existing = queryOne<{ id: number }>(
    'SELECT id FROM holding_tank_opening_balances WHERE tank_equipment_id = ?',
    [input.tankEquipmentId],
  );
  const noAdjustment = Math.abs(adjustmentVolume) < 0.001 && Math.abs(adjustmentAlcohol) < 0.001;
  if (noAdjustment && !liquidLabel) {
    if (existing) {
      runQuery('DELETE FROM holding_tank_opening_balances WHERE id = ?', [existing.id]);
    }
  } else if (existing) {
    runQuery(
      `UPDATE holding_tank_opening_balances
       SET volume_gal = ?, alcohol_gal = ?, measured_volume_gal = ?, measured_abv = ?, recorded_at = ?, notes = ?,
           liquid_label = ?, labelled_at = datetime('now')
       WHERE id = ?`,
      [
        adjustmentVolume, adjustmentAlcohol, measuredVolume, measuredAbv, input.recordedAt, notes,
        liquidLabel, existing.id,
      ],
    );
  } else {
    insertRow(
      `INSERT INTO holding_tank_opening_balances
        (tank_equipment_id, volume_gal, alcohol_gal, measured_volume_gal, measured_abv, recorded_at, notes,
         liquid_label, labelled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [
        input.tankEquipmentId, adjustmentVolume, adjustmentAlcohol, measuredVolume, measuredAbv,
        input.recordedAt, notes, liquidLabel,
      ],
    );
  }
  syncHoldingTankStatuses();
}

export function clearHoldingTankOnHand(tankId: number, reason: string, changedBy: string): void {
  const __remote = forwardProductionMutation('clearHoldingTankOnHand', [tankId, reason, changedBy]);
  if (__remote.forwarded) return __remote.value as never;

  const existing = queryOne<{ notes: string }>(
    'SELECT notes FROM holding_tank_opening_balances WHERE tank_equipment_id = ?',
    [tankId],
  );
  if (!existing) return;
  const ledger = computeHoldingTankContents(tankId);
  const returnedVolume = Math.max(0, ledger.production_volume_gal);
  const returnedGpa = Math.max(0, ledger.production_gpa);
  const returnedAbv = returnedVolume > 0 ? (returnedGpa / returnedVolume) * 100 : 0;
  const why = reason.trim();
  const reasonError = volumeChangeReasonError(why);
  if (reasonError) throw new Error(reasonError);
  const priorNotes = existing.notes.trim();
  recordHoldingTankVolumeVariance({
    tankEquipmentId: tankId,
    bookVolumeGal: ledger.volume_gal,
    bookAbv: ledger.abv,
    setVolumeGal: returnedVolume,
    setAbv: returnedAbv,
    recordedAt: localIsoDate(),
    notes: priorNotes ? `On-hand reading removed. ${why} ${priorNotes}` : `On-hand reading removed. ${why}`,
    changedBy: changedBy.trim() || 'Unknown',
  });
  runQuery('DELETE FROM holding_tank_opening_balances WHERE tank_equipment_id = ?', [tankId]);
  syncHoldingTankStatuses();
}

export function getChargeableHoldingTanks(
  excludeRunId?: number,
  options?: EquipmentListOptions,
): (FloorEquipment & {
  available_gal: number;
  available_abv: number;
})[] {
  return getHoldingTanks(options)
    .map((tank) => {
      const contents = getHoldingTankContents(tank.id, excludeRunId);
      return {
        ...tank,
        available_gal: contents.volume_gal,
        available_abv: contents.abv,
      };
    })
    .filter((tank) => tank.available_gal > 0);
}

/** Holding tanks, stillage tanks, and collection vessels that still hold liquid. */
export function getChargeableSourceTanks(
  excludeRunId?: number,
  options?: EquipmentListOptions,
): (FloorEquipment & {
  available_gal: number;
  available_abv: number;
})[] {
  syncHoldingTankStatuses();
  return listForProduction(
    getFloorEquipment().filter((tank) => isSpiritLedgerEquipmentType(tank.equipment_type)),
    options,
  )
    .map((tank) => {
      const contents = getHoldingTankContents(tank.id, excludeRunId);
      return {
        ...tank,
        available_gal: contents.volume_gal,
        available_abv: contents.abv,
      };
    })
    .filter((tank) => tank.available_gal > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function getHighWinesDestinationTanks(
  excludeTankId?: number | null,
  options?: EquipmentListOptions,
): FloorEquipment[] {
  return getHoldingTanks(options).filter((t) => t.id !== excludeTankId);
}

/** Holding tanks that may receive hearts/tails on a spirit run (high wines / high-proof spirit storage). */
export function getSpiritRunCutHoldingTanks(
  excludeTankId?: number | null,
  options?: EquipmentListOptions,
): FloorEquipment[] {
  return getHighWinesDestinationTanks(excludeTankId, options).filter((t) => {
    const name = t.name.toLowerCase();
    if (name.includes('blending') || name.includes('canning') || name.includes('low wine')) return false;
    return name.includes('spirit') || name.includes('high wine') || name.includes('high wines storage');
  });
}

export function isSpiritRunCutHoldingTank(equipmentId: number): boolean {
  return getSpiritRunCutHoldingTanks().some((t) => t.id === equipmentId);
}

export function getCutDestinationsForRun(
  cutType: CutType,
  runType: string | undefined,
  excludeCutId?: number,
  options?: EquipmentListOptions,
): FloorEquipment[] {
  const vessels = getCollectionVesselsForCutType(cutType, excludeCutId, options);
  if (!isSpiritStyleRun(runType) || cutType === 'heads') return vessels;
  const holding = getSpiritRunCutHoldingTanks(undefined, options);
  const seen = new Set(vessels.map((v) => v.id));
  return [...vessels, ...holding.filter((h) => !seen.has(h.id))];
}

/** Holding tanks and collection vessels that still hold liquid. Stillage tanks are not a blend source. */
export function getChargeableHoldingTanksForBlend(excludeBlendId?: number): (FloorEquipment & {
  available_gal: number;
  available_abv: number;
})[] {
  return getSpiritTransferVessels()
    .filter((tank) => tank.equipment_type !== 'stillage_tank')
    .map((tank) => {
      const contents = getHoldingTankContents(tank.id, undefined, excludeBlendId);
      return {
        ...tank,
        available_gal: contents.volume_gal,
        available_abv: contents.abv,
      };
    })
    .filter((tank) => tank.available_gal > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function getChargeableHoldingTanksForBottling(excludeBottlingRunId?: number): (FloorEquipment & {
  available_gal: number;
  available_abv: number;
})[] {
  return getHoldingTanks()
    .map((tank) => {
      const contents = getHoldingTankContents(tank.id, undefined, undefined, excludeBottlingRunId);
      return {
        ...tank,
        available_gal: contents.volume_gal,
        available_abv: contents.abv,
      };
    })
    .filter((tank) => tank.available_gal > 0);
}

export function defaultBlendingOutputTankId(excludeTankIds: number[] = []): number | null {
  const exclude = new Set(excludeTankIds.filter((id) => id > 0));
  const tanks = getHoldingTanks().filter((t) => !exclude.has(t.id));
  const preferred = tanks.find(
    (t) => t.name.toLowerCase().includes('blending') || t.name.toLowerCase().includes('canning'),
  );
  return preferred?.id ?? tanks[0]?.id ?? null;
}

export function defaultHighWinesTankId(excludeTankId?: number | null): number | null {
  const tanks = getHighWinesDestinationTanks(excludeTankId);
  const preferred = tanks.find(
    (t) => t.name.toLowerCase().includes('spirit') || t.name.toLowerCase().includes('high'),
  );
  return preferred?.id ?? tanks[0]?.id ?? null;
}

export function defaultLowWinesTankId(excludeTankId?: number | null): number | null {
  const tanks = getHighWinesDestinationTanks(excludeTankId);
  const preferred = tanks.find((t) => {
    const name = t.name.toLowerCase();
    return name.includes('vendome') && name.includes('low wine');
  });
  return preferred?.id
    ?? findTankByKeywords(['low wines collection', 'vendome'], excludeTankId)
    ?? findTankByKeywords(['low wine', 'low wines'], excludeTankId)
    ?? tanks[0]?.id
    ?? null;
}

/** Hearts on a low wine run (wash) default to the Vendome low wines collection vessel. */
export function defaultLowWineRunHeartsCollectionVesselId(
  excludeTankId?: number | null,
  excludeCutId?: number,
): number | null {
  const vessels = getCollectionVesselsForCutType('hearts', excludeCutId)
    .filter((t) => t.id !== excludeTankId);
  const preferred = vessels.find((t) => {
    const name = t.name.toLowerCase();
    return name.includes('vendome') && name.includes('low wine');
  });
  if (preferred) return preferred.id;
  const byName = vessels.find((t) =>
    t.name.toLowerCase().includes('low wines collection tank of vendome'),
  );
  return byName?.id ?? null;
}

export function defaultDestTankIdForRunType(
  runType: string,
  excludeTankId?: number | null,
): number | null {
  if (runType === 'low_wines' || runType === 'vodka') return defaultLowWinesTankId(excludeTankId);
  return null;
}

function findTankByKeywords(keywords: string[], excludeTankId?: number | null): number | null {
  const tanks = getHoldingTanks().filter((t) => t.id !== excludeTankId);
  const match = tanks.find((t) => {
    const name = t.name.toLowerCase();
    return keywords.some((k) => name.includes(k));
  });
  return match?.id ?? null;
}

function findCollectionVesselByKeywords(
  keywords: string[],
  excludeTankId?: number | null,
  cutType?: CutType,
  excludeCutId?: number,
): number | null {
  const vessels = (cutType != null
    ? getCollectionVesselsForCutType(cutType, excludeCutId)
    : getCollectionVessels()
  ).filter((t) => t.id !== excludeTankId);
  const match = vessels.find((t) => {
    const name = t.name.toLowerCase();
    return keywords.some((k) => name.includes(k));
  });
  return match?.id ?? vessels[0]?.id ?? null;
}

function tankVolumeInflows(tankId: number, seen: Set<number>): VesselInflow[] {
  const cuts = queryAll<{ cut_type: CutType; volume_gal: number; occurred_at: string }>(`
    SELECT c.cut_type, c.volume_gal, c.start_time as occurred_at
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    WHERE c.holding_tank_equipment_id = ?
      AND c.volume_gal > 0
      AND r.status IN ('running', 'complete')
  `, [tankId]);
  const transfers = queryAll<{
    volume_gal: number;
    occurred_at: string;
    source_tank_equipment_id: number;
  }>(`
    SELECT volume_gal, transfer_date as occurred_at, source_tank_equipment_id
    FROM holding_tank_transfers
    WHERE dest_tank_equipment_id = ?
      AND volume_gal > 0
  `, [tankId]);
  const stillage = queryAll<{ volume_gal: number; occurred_at: string }>(`
    SELECT stillage_volume_gal as volume_gal, run_date as occurred_at
    FROM distillation_runs
    WHERE stillage_holding_tank_equipment_id = ?
      AND status = 'complete'
      AND COALESCE(stillage_discarded, 0) = 0
      AND stillage_volume_gal > 0
  `, [tankId]);
  return [
    ...cuts.map((cut) => ({
      occurredAt: cut.occurred_at,
      volumeGal: cut.volume_gal,
      cutType: cut.cut_type,
      stillage: false,
      proofingWater: false,
    })),
    ...transfers.map((transfer) => ({
      occurredAt: transfer.occurred_at,
      volumeGal: transfer.volume_gal,
      cutType: null as CutType | null,
      stillage: sourceHoldsStillage(transfer.source_tank_equipment_id, seen),
      proofingWater: false,
    })),
    ...stillage.map((row) => ({
      occurredAt: row.occurred_at,
      volumeGal: row.volume_gal,
      cutType: null as CutType | null,
      stillage: true,
      proofingWater: false,
    })),
    ...proofingWaterInflows(tankId).map((row) => ({
      occurredAt: row.occurredAt,
      volumeGal: row.volumeGal,
      cutType: null as CutType | null,
      stillage: false,
      proofingWater: true,
    })),
  ]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .map(({ volumeGal, cutType, stillage, proofingWater }) => ({
      volumeGal,
      cutType,
      stillage,
      proofingWater,
    }));
}

/**
 * True when this tank's gallons are stillage.
 * An empty stillage tank still counts, so stillage moved out of it stays stillage.
 */
function sourceHoldsStillage(tankId: number, seen = new Set<number>()): boolean {
  if (seen.has(tankId) || seen.size > 8) return false;
  seen.add(tankId);
  const tank = queryOne<{ equipment_type: string }>(
    'SELECT equipment_type FROM floor_equipment WHERE id = ?',
    [tankId],
  );
  if (!tank) return false;
  const volume = getHoldingTankContents(tankId).volume_gal;
  if (volume <= 0.05) return isStillageTankType(tank.equipment_type);
  const inflows = tankVolumeInflows(tankId, seen);
  if (inflowsAreStillageOnly(inflows, volume)) return true;
  if (!isStillageTankType(tank.equipment_type)) return false;
  return !inflowsIncludeNonStillage(inflows, volume);
}

/** True when the gallons available to transfer are stillage. */
export function transferSourceIsStillage(tankId: number): boolean {
  if (getHoldingTankContents(tankId).volume_gal <= 0.05) return false;
  return sourceHoldsStillage(tankId);
}

function assertStillageTransferDestination(sourceId: number, destId: number | null): void {
  const sourceIsStillage = transferSourceIsStillage(sourceId);
  if (destId == null) {
    const message = stillageTransferError({
      sourceIsStillage,
      destIsStillageTank: false,
      destName: 'Discarded',
      destDiscarded: true,
    });
    if (message) throw new Error(message);
    return;
  }
  const dest = queryOne<{ equipment_type: string; name: string }>(
    'SELECT equipment_type, name FROM floor_equipment WHERE id = ?',
    [destId],
  );
  if (!dest) return;
  const message = stillageTransferError({
    sourceIsStillage,
    destIsStillageTank: isStillageTankType(dest.equipment_type),
    destName: dest.name,
  });
  if (message) throw new Error(message);
}

function assertCollectionVesselCutTransfer(sourceId: number, destId: number): void {
  if (!isCollectionVesselEquipmentId(destId)) return;
  if (transferSourceIsStillage(sourceId)) return;
  const destCut = getCollectionVesselStoredCutType(destId);
  const sourceCut = getCollectionVesselStoredCutType(sourceId);
  if (sourceCut === 'mixed') {
    throw new Error(
      'That source holds more than one cut. Do not transfer a mix of heads, hearts, and tails into a collection vessel.',
    );
  }
  if (destCut === 'mixed') {
    throw new Error(
      'That collection vessel already holds more than one cut. Empty it before transferring into it.',
    );
  }
  if (destCut && sourceCut && destCut !== sourceCut) {
    throw new Error(collectionVesselCutMixMessage(destCut, sourceCut));
  }
  if (destCut && !sourceCut) {
    throw new Error(
      `This collection vessel already holds ${destCut}. Only transfer ${destCut} into it.`,
    );
  }
}

function isCollectionVesselEquipmentId(equipmentId: number): boolean {
  const row = queryOne<{ equipment_type: string }>(
    'SELECT equipment_type FROM floor_equipment WHERE id = ?',
    [equipmentId],
  );
  return row?.equipment_type === 'collection_vessel';
}

/** Suggested holding tank for a cut type; reuses tank from an earlier cut of the same type on this run. */
export function defaultTankForCutType(
  cutType: CutType,
  options?: {
    run?: Pick<DistillationRun, 'run_type' | 'dest_holding_tank_equipment_id' | 'source_holding_tank_equipment_id'>;
    existingCuts?: Pick<DistillationCut, 'cut_type' | 'holding_tank_equipment_id'>[];
    excludeTankId?: number | null;
    excludeCutId?: number;
  },
): number | null {
  const { run, existingCuts, excludeTankId, excludeCutId } = options ?? {};
  const priorSameType = existingCuts?.find(
    (c) => c.cut_type === cutType && c.holding_tank_equipment_id,
  );
  if (
    priorSameType?.holding_tank_equipment_id
    && isCollectionVesselEquipmentId(priorSameType.holding_tank_equipment_id)
    && collectionVesselAcceptsCutType(priorSameType.holding_tank_equipment_id, cutType, excludeCutId)
  ) {
    return priorSameType.holding_tank_equipment_id;
  }

  switch (cutType) {
    case 'heads':
      return null;
    case 'hearts':
      if (run?.run_type === 'wash') {
        const lowWineHearts = defaultLowWineRunHeartsCollectionVesselId(excludeTankId, excludeCutId);
        if (lowWineHearts) return lowWineHearts;
      }
      if (isSpiritStyleRun(run?.run_type)) {
        const highWinesTank = defaultHighWinesTankId(excludeTankId);
        if (highWinesTank) return highWinesTank;
      }
      if (
        run?.run_type === 'heavy_rum'
        && run.dest_holding_tank_equipment_id
        && isCollectionVesselEquipmentId(run.dest_holding_tank_equipment_id)
        && collectionVesselAcceptsCutType(run.dest_holding_tank_equipment_id, cutType, excludeCutId)
      ) {
        return run.dest_holding_tank_equipment_id;
      }
      return findCollectionVesselByKeywords(
        ['latina', 'vendome', 'collection'],
        excludeTankId,
        cutType,
        excludeCutId,
      );
    case 'tails':
      return findCollectionVesselByKeywords(
        ['latina', 'low wine', 'vendome', 'collection'],
        excludeTankId,
        cutType,
        excludeCutId,
      );
    default:
      return null;
  }
}

export function holdingTankIntakeKey(entry: Pick<HoldingTankIntakeEntry, 'kind' | 'id'>): string {
  return `${entry.kind}:${entry.id}`;
}

/** Recent cuts and transfers that added spirit to a holding tank (newest first). */
export function getHoldingTankIntakeHistory(
  tankId: number,
  limit = 5,
): HoldingTankIntakeEntry[] {
  const cuts = queryAll<{
    id: number;
    distillation_run_id: number;
    occurred_at: string;
    cut_type: string;
    volume_gal: number;
    abv: number;
    notes: string;
    batch_number: string;
    run_type: string;
    still_name: string;
    mash_batch: string | null;
    assigned_user_name: string;
  }>(`
    SELECT
      c.id,
      r.id as distillation_run_id,
      c.start_time as occurred_at,
      c.cut_type,
      c.volume_gal,
      c.abv,
      c.notes,
      r.batch_number,
      r.run_type,
      r.still_name,
      r.assigned_user_name,
      m.batch_number as mash_batch
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    LEFT JOIN mash_batches m ON m.id = r.source_mash_batch_id
    WHERE c.holding_tank_equipment_id = ?
      AND c.volume_gal > 0
  `, [tankId]);

  const transfers = queryAll<{
    id: number;
    occurred_at: string;
    volume_gal: number;
    abv: number;
    notes: string;
    source_tank_name: string;
    source_tank_equipment_id: number;
    spirit_type: string;
    transfer_date: string;
    liquid_label: string;
  }>(`
    SELECT
      t.id,
      COALESCE(t.created_at, t.transfer_date) as occurred_at,
      t.volume_gal,
      t.abv,
      t.notes,
      t.spirit_type,
      t.transfer_date,
      COALESCE(t.liquid_label, '') as liquid_label,
      src.name as source_tank_name,
      t.source_tank_equipment_id
    FROM holding_tank_transfers t
    JOIN floor_equipment src ON src.id = t.source_tank_equipment_id
    WHERE t.dest_tank_equipment_id = ?
  `, [tankId]);

  const blends = queryAll<{
    id: number;
    occurred_at: string;
    volume_gal: number;
    abv: number;
    batch_number: string;
    product_name: string;
    notes: string;
    blend_date: string;
    assigned_user_name: string;
  }>(`
    SELECT
      id,
      COALESCE(executed_at, created_at) as occurred_at,
      final_volume_gal as volume_gal,
      final_abv as abv,
      batch_number,
      product_name,
      blend_date,
      assigned_user_name,
      notes
    FROM blend_products
    WHERE output_holding_tank_equipment_id = ?
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
      AND final_volume_gal > 0
  `, [tankId]);

  const entries: HoldingTankIntakeEntry[] = [
    ...cuts.map((c) => {
      const cutLabel = c.cut_type.charAt(0).toUpperCase() + c.cut_type.slice(1);
      const runLabel = runTypeLabel(c.run_type);
      const detailParts = [c.still_name, c.mash_batch ? `wash ${c.mash_batch}` : null].filter(Boolean);
      return {
        kind: 'cut' as const,
        id: c.id,
        distillationRunId: c.distillation_run_id,
        occurred_at: c.occurred_at,
        volume_gal: c.volume_gal,
        abv: c.abv,
        summary: `${runLabel} · ${cutLabel} from ${c.batch_number}`,
        detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
        notes: c.notes?.trim() || undefined,
        batchNumber: c.batch_number,
        runType: c.run_type,
        cutType: c.cut_type,
        stillName: c.still_name || undefined,
        mashBatch: c.mash_batch?.trim() || undefined,
        recordedBy: c.assigned_user_name?.trim() || undefined,
      };
    }),
    ...transfers.map((t) => {
      const moved = withdrawnDetails(
        t.source_tank_equipment_id,
        t.occurred_at,
        t.volume_gal,
        new Set(),
      );
      const stored = t.liquid_label?.trim() || '';
      const liquid = stored || transferredLiquidPhrase(moved.productName, moved.distillationLabel);
      const spiritType: SpiritTransferType = t.spirit_type === 'blended' || moved.productName?.trim()
        ? 'blended'
        : t.spirit_type === 'high_wines' ? 'high_wines' : 'low_wines';
      return {
        kind: 'transfer' as const,
        id: t.id,
        occurred_at: t.occurred_at,
        volume_gal: t.volume_gal,
        abv: t.abv,
        summary: transferIntakeSummary(t.source_tank_name, liquid),
        detail: SPIRIT_TRANSFER_DETAILS[spiritType],
        notes: t.notes?.trim() || undefined,
        sourceTankId: t.source_tank_equipment_id,
        sourceTankName: t.source_tank_name,
        spiritType,
        transferDate: t.transfer_date,
      };
    }),
    ...blends.map((b) => ({
      kind: 'blend' as const,
      id: b.id,
      occurred_at: b.occurred_at,
      volume_gal: b.volume_gal,
      abv: b.abv,
      summary: `Blend ${b.batch_number} — ${b.product_name}`,
      detail: 'Finished batch',
      notes: b.notes?.trim() || undefined,
      productName: b.product_name,
      batchNumber: b.batch_number,
      blendDate: b.blend_date,
      recordedBy: b.assigned_user_name?.trim() || undefined,
    })),
    ...queryAll<{
      id: number;
      occurred_at: string;
      volume_gal: number;
      batch_number: string;
      run_type: string;
      still_name: string;
      notes: string;
      assigned_user_name: string;
    }>(`
      SELECT id, run_date as occurred_at, stillage_volume_gal as volume_gal,
             batch_number, run_type, still_name, assigned_user_name, notes
      FROM distillation_runs
      WHERE stillage_holding_tank_equipment_id = ?
        AND status = 'complete'
        AND COALESCE(stillage_discarded, 0) = 0
        AND stillage_volume_gal > 0
    `, [tankId]).map((row) => ({
      kind: 'stillage' as const,
      id: row.id,
      distillationRunId: row.id,
      occurred_at: row.occurred_at,
      volume_gal: row.volume_gal,
      abv: 0,
      summary: `${runTypeLabel(row.run_type)} · Stillage from ${row.batch_number}`,
      detail: row.still_name || undefined,
      notes: row.notes?.trim() || undefined,
      batchNumber: row.batch_number,
      runType: row.run_type,
      stillName: row.still_name || undefined,
      recordedBy: row.assigned_user_name?.trim() || undefined,
    })),
    ...queryAll<{
      id: number;
      occurred_at: string;
      volume_gal: number;
      abv: number;
      alcohol_gal: number;
      notes: string;
      liquid_label: string;
    }>(`
      SELECT id, recorded_at as occurred_at, measured_volume_gal as volume_gal,
             measured_abv as abv, alcohol_gal, notes, COALESCE(liquid_label, '') as liquid_label
      FROM holding_tank_opening_balances
      WHERE tank_equipment_id = ?
    `, [tankId]).map((row) => ({
      kind: 'opening' as const,
      id: row.id,
      occurred_at: row.occurred_at,
      volume_gal: row.volume_gal,
      abv: row.abv,
      summary: row.volume_gal > 0
        ? (row.liquid_label.trim() ? `On hand · ${row.liquid_label.trim()}` : 'On hand')
        : 'On hand cleared',
      detail: row.notes?.trim() || 'Recorded when tracking started',
      notes: row.notes?.trim() || undefined,
      alcoholGal: row.alcohol_gal,
    })),
  ];

  entries.sort((a, b) => compareStoredDatesDesc(a.occurred_at, b.occurred_at));
  return entries.slice(0, limit);
}

const HOLDING_TANK_IN_OUT_ALL: ReportDateRange = {
  preset: 'all',
  from: null,
  to: null,
  label: 'All',
};

function floorLiquidVesselsForHistory(): { id: number; name: string }[] {
  return getFloorEquipment()
    .filter((e) => e.equipment_type === 'holding_tank'
      || e.equipment_type === 'stillage_tank'
      || e.equipment_type === 'collection_vessel')
    .map((t) => ({ id: t.id, name: t.name }));
}

/** Combined liquid in/out ledger for a holding or collection vessel (process sidebar). */
export function getHoldingTankInOutHistory(
  tankId: number,
  limit = 12,
) {
  const tankList = floorLiquidVesselsForHistory();
  const movements = buildLiquidMovements(HOLDING_TANK_IN_OUT_ALL, { includePlannedBottlings: true });
  const history = buildTankHistory(movements, tankList, tankId);
  history.sort((a, b) => compareStoredDatesDesc(a.occurred_at, b.occurred_at));
  return history.slice(0, limit).map(mapTankHistoryToInOutEntry);
}

export { holdingTankInOutKey } from '../lib/holding-tank-in-out-history';

function tankLotsOnHand(tankId: number, asOf: string | null): { ins: TankLot[]; outs: TankWithdrawal[] } {
  const within = (at: string) => asOf == null || intakeAtOrBefore(at, asOf);
  const ins: TankLot[] = [];
  const outs: TankWithdrawal[] = [];

  for (const row of queryAll<{ at: string; volume_gal: number; cut_type: string; run_type: string }>(`
    SELECT c.start_time as at, c.volume_gal, c.cut_type, r.run_type
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    WHERE c.holding_tank_equipment_id = ?
      AND r.status IN ('running', 'complete')
      AND c.volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    ins.push({
      at: row.at,
      volumeGal: row.volume_gal,
      kind: 'cut',
      cutType: row.cut_type,
      runType: row.run_type,
    });
  }

  for (const row of queryAll<{
    at: string;
    volume_gal: number;
    source_tank_equipment_id: number;
    liquid_label: string;
    spirit_type: string;
  }>(`
    SELECT COALESCE(created_at, transfer_date) as at, volume_gal, source_tank_equipment_id,
           COALESCE(liquid_label, '') as liquid_label, spirit_type
    FROM holding_tank_transfers
    WHERE dest_tank_equipment_id = ? AND volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    ins.push({
      at: row.at,
      volumeGal: row.volume_gal,
      kind: 'transfer',
      sourceTankId: row.source_tank_equipment_id,
      transferLiquidLabel: row.liquid_label?.trim() || null,
      transferBlended: row.spirit_type === 'blended',
    });
  }

  for (const row of queryAll<{ at: string; volume_gal: number; product_name: string }>(`
    SELECT COALESCE(executed_at, created_at) as at, final_volume_gal as volume_gal, product_name
    FROM blend_products
    WHERE output_holding_tank_equipment_id = ?
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
      AND final_volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    ins.push({
      at: row.at,
      volumeGal: row.volume_gal,
      kind: 'blend',
      productName: row.product_name,
    });
  }

  for (const row of queryAll<{ at: string; volume_gal: number; run_type: string }>(`
    SELECT run_date as at, stillage_volume_gal as volume_gal, run_type
    FROM distillation_runs
    WHERE stillage_holding_tank_equipment_id = ?
      AND status = 'complete'
      AND COALESCE(stillage_discarded, 0) = 0
      AND stillage_volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    ins.push({
      at: row.at,
      volumeGal: row.volume_gal,
      kind: 'stillage',
      runType: row.run_type,
    });
  }

  const labelledReading = queryOne<{ at: string; measured_volume_gal: number; liquid_label: string }>(`
    SELECT labelled_at as at, measured_volume_gal, liquid_label
    FROM holding_tank_opening_balances
    WHERE tank_equipment_id = ?
      AND TRIM(COALESCE(liquid_label, '')) != ''
      AND labelled_at IS NOT NULL
  `, [tankId]);

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT recorded_at as at, volume_gal
    FROM holding_tank_opening_balances
    WHERE tank_equipment_id = ? AND ABS(volume_gal) > 0.001
  `, [tankId])) {
    if (labelledReading) continue;
    if (!within(row.at)) continue;
    // volume_gal is the gauge adjustment, not the measured total.
    // A short gauge removes the oldest liquid; a long gauge is unnamed stock.
    if (row.volume_gal > 0) {
      ins.push({ at: row.at, volumeGal: row.volume_gal, kind: 'opening' });
    } else {
      outs.push({ at: row.at, volumeGal: Math.abs(row.volume_gal) });
    }
  }

  for (const row of queryAll<{ at: string; volume_gal: number; product_name: string }>(`
    SELECT b.bottling_date as at, r.volume_gal, b.product_name
    FROM bottling_run_returns r
    JOIN bottling_runs b ON b.id = r.bottling_run_id
    WHERE r.holding_tank_equipment_id = ? AND r.volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    ins.push({
      at: row.at,
      volumeGal: row.volume_gal,
      kind: 'return',
      productName: row.product_name,
    });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT COALESCE(created_at, transfer_date) as at, volume_gal
    FROM holding_tank_transfers
    WHERE source_tank_equipment_id = ? AND volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT bottling_date as at, source_volume_gal as volume_gal
    FROM bottling_runs
    WHERE source_holding_tank_equipment_id = ? AND source_volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT COALESCE(NULLIF(TRIM(created_at), ''), fill_date) as at, volume_gal
    FROM barrel_fills
    WHERE source_holding_tank_equipment_id = ? AND volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
      SELECT ${DISTILLATION_CHARGE_DRAWN_AT_SQL} as at, s.volume_gal
      FROM distillation_run_tank_sources s
      JOIN distillation_runs r ON r.id = s.distillation_run_id
      WHERE s.holding_tank_equipment_id = ?
        AND s.volume_gal > 0
        AND r.status IN ('running', 'complete')
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT ${DISTILLATION_CHARGE_DRAWN_AT_RUN_SQL} as at, ${TANK_CHARGE_DRAWN_GAL_SQL} as volume_gal
    FROM distillation_runs r
    WHERE r.source_holding_tank_equipment_id = ?
      AND r.status IN ('running', 'complete')
      AND NOT EXISTS (
        SELECT 1 FROM distillation_run_tank_sources s WHERE s.distillation_run_id = r.id
      )
  `, [tankId])) {
    if (!(row.volume_gal > 0) || !within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT COALESCE(b.executed_at, b.created_at) as at, bss.volume_gal
    FROM blend_spirit_sources bss
    JOIN blend_products b ON b.id = bss.blend_product_id
    WHERE bss.holding_tank_equipment_id = ?
      AND b.status IN ${BLEND_LEDGER_STATUSES_SQL}
      AND bss.volume_gal > 0
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  for (const row of queryAll<{ at: string; volume_gal: number }>(`
    SELECT COALESCE(executed_at, created_at) as at, base_spirit_volume_gal as volume_gal
    FROM blend_products b
    WHERE source_holding_tank_equipment_id = ?
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
      AND base_spirit_volume_gal > 0
      AND NOT EXISTS (SELECT 1 FROM blend_spirit_sources s WHERE s.blend_product_id = b.id)
  `, [tankId])) {
    if (!within(row.at)) continue;
    outs.push({ at: row.at, volumeGal: row.volume_gal });
  }

  if (labelledReading && within(labelledReading.at)) {
    return labelledTankLots(ins, outs, labelledReading);
  }
  return { ins, outs };
}

/**
 * A reading that says what is in the tank replaces everything before it:
 * the measured gallons become one lot with that name, and later ins and outs
 * apply on top.
 */
function labelledTankLots(
  ins: TankLot[],
  outs: TankWithdrawal[],
  reading: { at: string; measured_volume_gal: number; liquid_label: string },
): { ins: TankLot[]; outs: TankWithdrawal[] } {
  const after = (at: string) => !intakeAtOrBefore(at, reading.at);
  const label = reading.liquid_label.trim();
  const blendName = label.startsWith(`${BLENDED_SPIRIT_TYPE} · `)
    ? label.slice(BLENDED_SPIRIT_TYPE.length + 3).trim()
    : '';
  const readingLot: TankLot = {
    at: reading.at,
    volumeGal: reading.measured_volume_gal,
    kind: 'opening',
    transferLiquidLabel: label,
    ...(blendName ? { productName: blendName, transferBlended: true } : { distillationLabel: label }),
  };
  return {
    ins: [readingLot, ...ins.filter((lot) => after(lot.at))],
    outs: outs.filter((out) => after(out.at)),
  };
}

function annotateTransferLots(lots: TankLot[], seen: Set<number>): void {
  for (const lot of lots) {
    if (lot.kind !== 'transfer' || !lot.sourceTankId) continue;
    if (lot.productName?.trim() && lot.distillationLabel?.trim()) continue;
    const details = withdrawnDetails(lot.sourceTankId, lot.at, lot.volumeGal, seen);
    if (!lot.productName?.trim()) lot.productName = details.productName;
    if (!lot.productName?.trim() && lot.transferBlended) lot.productName = lot.transferLiquidLabel ?? null;
    if (!lot.distillationLabel?.trim()) lot.distillationLabel = details.distillationLabel;
  }
}

/** What a transfer or barrel fill took: a blend name, or the distillation and cut. */
function withdrawnDetails(
  tankId: number,
  at: string,
  volumeGal: number,
  seen: Set<number>,
): { productName: string | null; distillationLabel: string | null } {
  if (seen.has(tankId) || seen.size >= TANK_PRODUCT_WALK_LIMIT) {
    return { productName: null, distillationLabel: null };
  }
  seen.add(tankId);
  const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(at.trim()) ? `${at.trim()} 23:59:59` : at;
  const { ins, outs } = tankLotsOnHand(tankId, instantBefore(cutoff));
  const present = applyTankWithdrawals(ins, outs);
  annotateTransferLots(present, seen);
  const taken = consumeOldestLots(present, volumeGal);
  return {
    productName: productNamesFromRemainingLots(taken),
    distillationLabel: distillationLabelsFromLots(taken),
  };
}

/** Product names of the gallons a transfer or barrel fill took from a tank. */
function productWithdrawnFromTank(
  tankId: number,
  at: string,
  volumeGal: number,
  seen: Set<number>,
): string | null {
  return withdrawnDetails(tankId, at, volumeGal, seen).productName;
}

function blendProductNameAt(
  tankId: number,
  asOf: string | null,
  seen: Set<number>,
): string | null {
  if (seen.has(tankId) || seen.size >= TANK_PRODUCT_WALK_LIMIT) return null;
  seen.add(tankId);
  const { ins, outs } = tankLotsOnHand(tankId, asOf);
  const remaining = applyTankWithdrawals(ins, outs);
  annotateTransferLots(remaining, seen);
  return productNamesFromRemainingLots(remaining);
}

/** Distillation type and cut for spirit still in the tank, when it is not a blend. */
function distillationContentsAt(
  tankId: number,
  seen: Set<number>,
): string | null {
  if (seen.has(tankId) || seen.size >= TANK_PRODUCT_WALK_LIMIT) return null;
  seen.add(tankId);
  const { ins, outs } = tankLotsOnHand(tankId, null);
  const remaining = applyTankWithdrawals(ins, outs);
  annotateTransferLots(remaining, seen);
  return distillationLabelsFromLots(remaining);
}

/** Cut and distillation for gallons still in the tank. Blends stay unlabeled here. */
export function holdingTankDistillationContents(tankId: number, volumeGal?: number): string | null {
  const volume = volumeGal ?? getHoldingTankContents(tankId).volume_gal;
  if (!(volume > 0.05)) return null;
  return distillationContentsAt(tankId, new Set());
}

/** Blend product name for spirit still in the tank. Empty tanks stay unlabeled. */
export function holdingTankProductName(tankId: number, volumeGal?: number): string | null {
  const volume = volumeGal ?? getHoldingTankContents(tankId).volume_gal;
  if (!(volume > 0.05)) return null;
  return blendProductNameAt(tankId, null, new Set());
}

function tankRemainingLots(tankId: number, asOf: string | null): TankLot[] {
  const { ins, outs } = tankLotsOnHand(tankId, asOf);
  const remaining = applyTankWithdrawals(ins, outs);
  annotateTransferLots(remaining, new Set());
  return remaining;
}

/**
 * Best single label for what is in a tank now: finished blend names first,
 * then saved transfer phrases, then distillation cuts still on hand.
 */
export function holdingTankContentsLabel(tankId: number, volumeGal?: number): string | null {
  const volume = volumeGal ?? getHoldingTankContents(tankId).volume_gal;
  if (!(volume > 0.05)) return null;
  return primaryTankLiquidLabel(tankRemainingLots(tankId, null));
}

const SPIRIT_TRANSFER_DETAILS: Record<SpiritTransferType, string> = {
  low_wines: 'Low wines transfer',
  high_wines: 'High wines transfer',
  blended: 'Blended transfer',
};

/** What a transfer moves, and whether it is a finished blend. Blends keep their name in every later tank. */
function withdrawnLiquidForTransfer(
  sourceTankId: number,
  at: string,
  volumeGal: number,
): { label: string; blended: boolean } {
  const details = withdrawnDetails(sourceTankId, at, volumeGal, new Set());
  const blended = Boolean(details.productName?.trim());
  const phrase = transferredLiquidPhrase(details.productName, details.distillationLabel);
  if (phrase?.trim()) return { label: phrase.trim(), blended };
  return { label: holdingTankContentsLabel(sourceTankId) ?? '', blended };
}

/** Product name of a tank at a fill or transfer, even if that tank is empty now. */
export function holdingTankProductNameAsOf(tankId: number, asOf: string): string | null {
  const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(asOf.trim()) ? `${asOf.trim()} 23:59:59` : asOf;
  return blendProductNameAt(tankId, cutoff, new Set());
}

/** Blend product that was filled into this barrel. Older blends are not included. */
export function barrelBlendProductName(barrelId: number): string | null {
  const fill = queryOne<{
    source_holding_tank_equipment_id: number;
    fill_date: string;
    created_at: string;
    volume_gal: number;
  }>(`
    SELECT source_holding_tank_equipment_id, fill_date, created_at, volume_gal
    FROM barrel_fills
    WHERE barrel_id = ?
      AND volume_gal > 0
      AND source_holding_tank_equipment_id IS NOT NULL
    ORDER BY datetime(
      CASE WHEN TRIM(COALESCE(created_at, '')) = '' THEN fill_date ELSE created_at END
    ) DESC, id DESC
    LIMIT 1
  `, [barrelId]);
  if (fill?.source_holding_tank_equipment_id) {
    return productWithdrawnFromTank(
      fill.source_holding_tank_equipment_id,
      fill.created_at?.trim() || fill.fill_date,
      fill.volume_gal,
      new Set(),
    );
  }
  const barrel = queryOne<{
    source_holding_tank_equipment_id: number | null;
    fill_date: string;
    current_volume_gal: number;
  }>(
    'SELECT source_holding_tank_equipment_id, fill_date, current_volume_gal FROM barrels WHERE id = ?',
    [barrelId],
  );
  if (!barrel?.source_holding_tank_equipment_id) return null;
  return productWithdrawnFromTank(
    barrel.source_holding_tank_equipment_id,
    barrel.fill_date,
    barrel.current_volume_gal,
    new Set(),
  );
}

export function getHoldingTankTransfers(): HoldingTankTransferView[] {
  return queryAll(
    `SELECT t.*,
            src.name as source_tank_name,
            dest.name as dest_tank_name
     FROM holding_tank_transfers t
     JOIN floor_equipment src ON src.id = t.source_tank_equipment_id
     LEFT JOIN floor_equipment dest ON dest.id = t.dest_tank_equipment_id
     ORDER BY t.transfer_date DESC, t.id DESC`,
  );
}

export function getHoldingTanksWithContents(): (FloorEquipment & HoldingTankContents)[] {
  return getHoldingTanks().map((tank) => ({
    ...tank,
    ...getHoldingTankContents(tank.id),
  }));
}

export function saveHoldingTankTransfer(
  transfer: Omit<HoldingTankTransfer, 'id' | 'created_at' | 'spirit_type'> & {
    spirit_type?: HoldingTankTransfer['spirit_type'];
  },
): void {
  const __remote = forwardProductionMutation('saveHoldingTankTransfer', [transfer]);
  if (__remote.forwarded) return __remote.value as never;

  const discarding = transfer.dest_tank_equipment_id == null;
  if (!discarding && transfer.source_tank_equipment_id === transfer.dest_tank_equipment_id) {
    throw new Error('Source and destination tanks must be different.');
  }
  if (transfer.volume_gal <= 0) {
    throw new Error('Transfer volume must be greater than zero.');
  }
  if (!transfer.assigned_user_id) {
    throw new Error('Select the employee who performed this transfer.');
  }
  const assigneeName = transfer.assigned_user_name?.trim();
  if (!assigneeName) {
    throw new Error('Select the employee who performed this transfer.');
  }
  assertEnteredAbv(transfer.abv, 'Transfer ABV');
  assertSpiritTransferVessel(transfer.source_tank_equipment_id, 'source');
  assertEquipmentUsableForProduction(transfer.source_tank_equipment_id, 'Source tank');
  if (!discarding && transfer.dest_tank_equipment_id != null) {
    assertSpiritTransferVessel(transfer.dest_tank_equipment_id, 'destination');
    assertEquipmentUsableForProduction(transfer.dest_tank_equipment_id, 'Destination tank');
    assertCollectionVesselCutTransfer(
      transfer.source_tank_equipment_id,
      transfer.dest_tank_equipment_id,
    );
  }
  assertStillageTransferDestination(
    transfer.source_tank_equipment_id,
    discarding ? null : transfer.dest_tank_equipment_id,
  );
  const available = getHoldingTankContents(transfer.source_tank_equipment_id);
  if (transfer.volume_gal > available.volume_gal + 0.01) {
    throw new Error(`Only ${available.volume_gal.toFixed(1)} gal available in the source tank.`);
  }
  const occurredAt = transfer.transfer_date?.trim() || localIsoDate(new Date());
  const withdrawn = withdrawnLiquidForTransfer(
    transfer.source_tank_equipment_id,
    occurredAt,
    transfer.volume_gal,
  );
  insertRow(
    `INSERT INTO holding_tank_transfers
      (spirit_type, source_tank_equipment_id, dest_tank_equipment_id, volume_gal, abv, transfer_date, notes, liquid_label, assigned_user_id, assigned_user_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      withdrawn.blended ? 'blended' : transfer.spirit_type ?? 'low_wines',
      transfer.source_tank_equipment_id,
      transfer.dest_tank_equipment_id,
      transfer.volume_gal,
      transfer.abv,
      transfer.transfer_date,
      transfer.notes,
      withdrawn.label,
      transfer.assigned_user_id,
      assigneeName,
    ],
  );
  syncHoldingTankStatuses();
}

export function deleteHoldingTankTransfer(id: number): void {
  const __remote = forwardProductionMutation('deleteHoldingTankTransfer', [id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('DELETE FROM holding_tank_transfers WHERE id = ?', [id]);
  syncHoldingTankStatuses();
}

export function getHoldingTankDilutions(): HoldingTankDilutionView[] {
  return queryAll<HoldingTankDilutionView>(`
    SELECT d.id, d.tank_equipment_id, e.name as tank_name,
           d.spirit_volume_gal, d.spirit_abv, d.water_gal,
           d.finished_volume_gal, d.finished_abv,
           d.recorded_at, d.notes, d.changed_by, d.created_at
    FROM holding_tank_dilutions d
    JOIN floor_equipment e ON e.id = d.tank_equipment_id
    ORDER BY d.recorded_at DESC, d.id DESC
  `);
}

/** Add proofing water to alcohol that is already in a tank. The spirit stays in that tank. */
export function saveHoldingTankDilution(input: {
  tankEquipmentId: number;
  targetAbvPercent?: number | null;
  waterGal?: number | null;
  recordedAt: string;
  notes?: string;
  changedBy: string;
}): void {
  const __remote = forwardProductionMutation('saveHoldingTankDilution', [input]);
  if (__remote.forwarded) return __remote.value as never;

  assertSpiritTransferVessel(input.tankEquipmentId, 'destination');
  assertEquipmentUsableForProduction(input.tankEquipmentId, 'Tank');
  const tank = queryOne<{ name: string; equipment_type: string; capacity_gal: number }>(
    'SELECT name, equipment_type, capacity_gal FROM floor_equipment WHERE id = ?',
    [input.tankEquipmentId],
  );
  if (!tank) throw new Error('Tank not found.');
  if (isStillageTankType(tank.equipment_type)) {
    throw new Error(`${tank.name} holds stillage. Water down alcohol in a holding tank or collection vessel.`);
  }
  if (!input.recordedAt?.trim()) {
    throw new Error('Enter the date of this watering down.');
  }
  if (input.targetAbvPercent != null) assertEnteredAbv(input.targetAbvPercent, 'Target ABV');
  const contents = getHoldingTankContents(input.tankEquipmentId);
  const plan = planTankProofDown({
    spiritGal: contents.volume_gal,
    spiritAbvPercent: contents.abv,
    capacityGal: tank.capacity_gal,
    tankName: tank.name,
    targetAbvPercent: input.targetAbvPercent,
    waterGal: input.waterGal,
  });
  if (!plan.ok) {
    throw new Error(plan.message ?? 'Could not water down this tank.');
  }
  insertRow(
    `INSERT INTO holding_tank_dilutions
      (tank_equipment_id, spirit_volume_gal, spirit_abv, water_gal, finished_volume_gal, finished_abv, recorded_at, notes, changed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.tankEquipmentId,
      plan.spiritGal,
      plan.spiritAbvPercent,
      plan.waterGal,
      plan.finishedGal,
      plan.finishedAbvPercent,
      input.recordedAt.trim(),
      input.notes?.trim() ?? '',
      input.changedBy.trim() || 'Unknown',
    ],
  );
  syncHoldingTankStatuses();
}

export function deleteHoldingTankDilution(id: number): void {
  const __remote = forwardProductionMutation('deleteHoldingTankDilution', [id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('DELETE FROM holding_tank_dilutions WHERE id = ?', [id]);
  syncHoldingTankStatuses();
}

export interface FermenterWithWash extends Omit<FermenterWashSourceOption, 'status'> {
  capacity_gal: number;
  status: FloorEquipment['status'];
  latest_brix: number | null;
}

/** Fermenters that still hold fermenting or finished wash. */
export function getFermentersWithWash(): FermenterWithWash[] {
  const rows = queryAll<{
    id: number;
    mash_batch_id: number;
    floor_equipment_id: number;
    volume_gal: number;
    equipment_name: string;
    capacity_gal: number;
    status: FloorEquipment['status'];
    batch_number: string;
    recipe_name: string;
  }>(`
    SELECT a.id, a.mash_batch_id, a.floor_equipment_id, a.volume_gal,
           fe.name as equipment_name, fe.capacity_gal, fe.status,
           m.batch_number, m.recipe_name
    FROM mash_fermenter_assignments a
    JOIN mash_batches m ON m.id = a.mash_batch_id
    JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
    WHERE a.volume_gal > 0.01
      AND COALESCE(a.status, 'fermenting') != 'discarded'
      AND m.status IN ('fermenting', 'complete')
      AND fe.equipment_type = 'fermenter'
    ORDER BY fe.name COLLATE NOCASE, m.batch_number COLLATE NOCASE
  `);
  return rows.map((row) => ({
    ...row,
    latest_brix: getLatestFermentationBrix(row.mash_batch_id, row.floor_equipment_id),
  }));
}

export interface FermenterTransferDestination {
  id: number;
  name: string;
  capacity_gal: number;
  volume_gal: number;
  batch_number: string | null;
}

/** Empty fermenters, or fermenters already holding this same wash. */
export function getFermenterTransferDestinations(
  sourceEquipmentId: number,
  mashBatchId: number,
): FermenterTransferDestination[] {
  const fermenters = queryAll<FloorEquipment>(
    `SELECT * FROM floor_equipment
     WHERE equipment_type = 'fermenter' AND id != ?
     ORDER BY name COLLATE NOCASE`,
    [sourceEquipmentId],
  );
  const destinations: FermenterTransferDestination[] = [];
  for (const fermenter of fermenters) {
    if (fermenter.status === 'offline') continue;
    if (equipmentNeedsCleaning(fermenter) || equipmentBlocksProduction(fermenter)) continue;
    const other = queryOne<{ id: number }>(
      `SELECT a.id FROM mash_fermenter_assignments a
       WHERE a.floor_equipment_id = ? AND a.mash_batch_id != ? AND a.volume_gal > 0.01
         AND COALESCE(a.status, 'fermenting') != 'discarded'
       LIMIT 1`,
      [fermenter.id, mashBatchId],
    );
    if (other) continue;
    const same = queryOne<{ volume_gal: number; batch_number: string }>(
      `SELECT a.volume_gal, m.batch_number
       FROM mash_fermenter_assignments a
       JOIN mash_batches m ON m.id = a.mash_batch_id
       WHERE a.floor_equipment_id = ? AND a.mash_batch_id = ?`,
      [fermenter.id, mashBatchId],
    );
    destinations.push({
      id: fermenter.id,
      name: fermenter.name,
      capacity_gal: fermenter.capacity_gal,
      volume_gal: same?.volume_gal ?? 0,
      batch_number: same?.batch_number ?? null,
    });
  }
  return destinations;
}

export function getDiscardedFermentations(): DiscardedFermentation[] {
  return queryAll(
    `SELECT * FROM discarded_fermentations
     ORDER BY discarded_date DESC, id DESC`,
  );
}

export function getFermenterWashTransfers(): FermenterWashTransferView[] {
  return queryAll(
    `SELECT t.*,
            src.name AS source_fermenter_name,
            dest.name AS dest_fermenter_name
     FROM fermenter_wash_transfers t
     JOIN floor_equipment src ON src.id = t.source_fermenter_equipment_id
     JOIN floor_equipment dest ON dest.id = t.dest_fermenter_equipment_id
     ORDER BY t.transfer_date DESC, t.id DESC`,
  );
}

function moveFermentationLogsBetweenFermenters(
  mashBatchId: number,
  fromEquipmentId: number,
  toEquipmentId: number,
): void {
  if (fromEquipmentId === toEquipmentId) return;
  runQuery(
    `UPDATE fermentation_logs SET floor_equipment_id = ?
     WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
    [toEquipmentId, mashBatchId, fromEquipmentId],
  );
}

/** Move wash to another fermenter, or record unusable gallons as leftovers. */
export function saveFermenterWashTransfer(input: {
  sourceEquipmentId: number;
  destEquipmentId: number | null;
  discarded: boolean;
  volumeGal: number;
  transferDate: string;
  notes: string;
  changedBy: string;
}): void {
  const __remote = forwardProductionMutation('saveFermenterWashTransfer', [input]);
  if (__remote.forwarded) return __remote.value as never;

  const sources = queryAll<{
    id: number;
    mash_batch_id: number;
    volume_gal: number;
    batch_number: string;
    fermenter_name: string;
  }>(`
    SELECT a.id, a.mash_batch_id, a.volume_gal, m.batch_number,
           fe.name as fermenter_name
    FROM mash_fermenter_assignments a
    JOIN mash_batches m ON m.id = a.mash_batch_id
    JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
    WHERE a.floor_equipment_id = ?
      AND a.volume_gal > 0.01
      AND COALESCE(a.status, 'fermenting') != 'discarded'
      AND m.status IN ('fermenting', 'complete')
      AND fe.equipment_type = 'fermenter'
  `, [input.sourceEquipmentId]);
  if (sources.length === 0) {
    throw new Error('This fermenter has no wash to transfer.');
  }
  if (sources.length > 1) {
    throw new Error('This fermenter holds more than one wash.');
  }
  const source = sources[0];
  const discarded = input.discarded || input.destEquipmentId === DISCARD_DESTINATION;

  let dest: FloorEquipment | null = null;
  let destVolume = 0;
  let destHoldsOtherMash = false;
  if (!discarded && input.destEquipmentId) {
    dest = queryOne<FloorEquipment>(
      'SELECT * FROM floor_equipment WHERE id = ?',
      [input.destEquipmentId],
    );
    if (dest) {
      destHoldsOtherMash = !!queryOne<{ id: number }>(
        `SELECT id FROM mash_fermenter_assignments
         WHERE floor_equipment_id = ? AND mash_batch_id != ? AND volume_gal > 0.01
           AND COALESCE(status, 'fermenting') != 'discarded'
         LIMIT 1`,
        [dest.id, source.mash_batch_id],
      );
      destVolume = queryOne<{ volume_gal: number }>(
        `SELECT volume_gal FROM mash_fermenter_assignments
         WHERE floor_equipment_id = ? AND mash_batch_id = ?`,
        [dest.id, source.mash_batch_id],
      )?.volume_gal ?? 0;
    }
  }

  const error = fermenterTransferError({
    volumeGal: input.volumeGal,
    availableGal: source.volume_gal,
    discarded,
    destId: discarded ? null : input.destEquipmentId,
    sourceId: input.sourceEquipmentId,
    destType: dest?.equipment_type ?? null,
    destName: dest?.name,
    destHoldsOtherMash,
    destVolumeGal: destVolume,
    destCapacityGal: dest?.capacity_gal,
    destNeedsCleaning: dest ? equipmentNeedsCleaning(dest) : false,
    destBlocked: dest ? equipmentBlocksProduction(dest) : false,
    destOffline: dest?.status === 'offline',
  });
  if (error) throw new Error(error);
  if (!input.transferDate.trim()) {
    throw new Error('Enter the transfer date.');
  }
  if (discarded) {
    const reasonError = volumeChangeReasonError(input.notes);
    if (reasonError) throw new Error(reasonError);
  }

  const remaining = source.volume_gal - input.volumeGal;
  if (remaining <= 0.01) {
    releaseFermenterForMash(source.mash_batch_id, input.sourceEquipmentId);
  } else {
    runQuery(
      'UPDATE mash_fermenter_assignments SET volume_gal = ? WHERE id = ?',
      [remaining, source.id],
    );
  }

  if (discarded) {
    insertRow(
      `INSERT INTO discarded_fermentations
        (mash_batch_id, source_fermenter_equipment_id, batch_number, fermenter_name, volume_gal, discarded_date, notes, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        source.mash_batch_id,
        input.sourceEquipmentId,
        source.batch_number,
        source.fermenter_name,
        input.volumeGal,
        input.transferDate,
        input.notes.trim(),
        input.changedBy.trim() || 'Unknown',
      ],
    );
    // Only these gallons are unusable. The fermentation is not discarded.
  } else if (dest) {
    const same = queryOne<{ id: number; volume_gal: number }>(
      `SELECT id, volume_gal FROM mash_fermenter_assignments
       WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
      [source.mash_batch_id, dest.id],
    );
    if (same) {
      runQuery(
        `UPDATE mash_fermenter_assignments
         SET volume_gal = ?,
             status = CASE WHEN status = 'discarded' THEN 'fermenting' ELSE status END
         WHERE id = ?`,
        [same.volume_gal + input.volumeGal, same.id],
      );
    } else {
      insertRow(
        'INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal) VALUES (?, ?, ?)',
        [source.mash_batch_id, dest.id, input.volumeGal],
      );
    }
    moveFermentationLogsBetweenFermenters(
      source.mash_batch_id,
      input.sourceEquipmentId,
      dest.id,
    );
    const mashExists = queryOne<{ id: number }>(
      'SELECT id FROM mash_batches WHERE id = ?',
      [source.mash_batch_id],
    );
    if (!mashExists) {
      throw new Error('This wash batch no longer exists. Refresh the screen and try again.');
    }
    insertRow(
      `INSERT INTO fermenter_wash_transfers
        (mash_batch_id, batch_number, source_fermenter_equipment_id, dest_fermenter_equipment_id,
         volume_gal, transfer_date, notes, changed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        source.mash_batch_id,
        source.batch_number,
        input.sourceEquipmentId,
        dest.id,
        input.volumeGal,
        input.transferDate,
        input.notes.trim(),
        input.changedBy.trim() || 'Unknown',
      ],
    );
    if (remaining <= 0.01) {
      runQuery(
        `UPDATE distillation_runs
         SET source_fermenter_equipment_id = ?
         WHERE source_mash_batch_id = ?
           AND source_fermenter_equipment_id = ?
           AND status = 'planned'
           AND run_type IN ('wash', 'heavy_rum')`,
        [dest.id, source.mash_batch_id, input.sourceEquipmentId],
      );
    }
  }

  syncFermenterAndStillStatuses();
}

/** Put discarded gallons back when the fermenter is empty or still holds that wash. */
export function deleteDiscardedFermentation(id: number): void {
  const __remote = forwardProductionMutation('deleteDiscardedFermentation', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const row = queryOne<DiscardedFermentation>(
    'SELECT * FROM discarded_fermentations WHERE id = ?',
    [id],
  );
  if (!row) return;

  const fermenter = queryOne<FloorEquipment>(
    'SELECT * FROM floor_equipment WHERE id = ?',
    [row.source_fermenter_equipment_id],
  );
  if (!fermenter) {
    throw new Error('That fermenter no longer exists.');
  }
  if (!row.mash_batch_id) {
    throw new Error('This discard record has no wash batch to restore.');
  }
  const mash = queryOne<{ id: number; status: string }>(
    'SELECT id, status FROM mash_batches WHERE id = ?',
    [row.mash_batch_id],
  );
  if (!mash) {
    throw new Error('The wash batch for this discard no longer exists.');
  }
  if (fermenter.status === 'offline') {
    throw new Error(`${fermenter.name} is offline and cannot receive the restored wash.`);
  }
  if (equipmentBlocksProduction(fermenter)) {
    throw new Error(`${fermenter.name} is out of service and cannot receive the restored wash.`);
  }
  const other = queryOne<{ id: number }>(
    `SELECT id FROM mash_fermenter_assignments
     WHERE floor_equipment_id = ? AND mash_batch_id != ? AND volume_gal > 0.01
     LIMIT 1`,
    [fermenter.id, mash.id],
  );
  if (other) {
    throw new Error(`${fermenter.name} now holds a different wash.`);
  }

  const same = queryOne<{ id: number; volume_gal: number }>(
    `SELECT id, volume_gal FROM mash_fermenter_assignments
     WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
    [mash.id, fermenter.id],
  );
  const nextVolume = (same?.volume_gal ?? 0) + row.volume_gal;
  if (fermenter.capacity_gal > 0 && nextVolume > fermenter.capacity_gal + 0.01) {
    throw new Error(
      `${fermenter.name} does not have room to restore ${row.volume_gal.toFixed(1)} gal.`,
    );
  }

  if (mash.status === 'discarded') {
    runQuery(`UPDATE mash_batches SET status = 'fermenting' WHERE id = ?`, [mash.id]);
  }
  if (same) {
    runQuery(
      'UPDATE mash_fermenter_assignments SET volume_gal = ? WHERE id = ?',
      [nextVolume, same.id],
    );
  } else {
    insertRow(
      'INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal) VALUES (?, ?, ?)',
      [mash.id, fermenter.id, row.volume_gal],
    );
  }
  runQuery('DELETE FROM discarded_fermentations WHERE id = ?', [id]);
  syncFermenterAndStillStatuses();
}

/** Clear spirit from every holding tank (cuts, transfers, charges, blend draws). */
export function emptyAllHoldingTanks(): {
  transfersRemoved: number;
  cutsCleared: number;
  runsCleared: number;
  blendsCleared: number;
} {
  const __remote = forwardProductionMutation('emptyAllHoldingTanks', []);
  if (__remote.forwarded) return __remote.value as never;

  const transfersRemoved = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM holding_tank_transfers',
  )?.count ?? 0;
  runQuery('DELETE FROM holding_tank_transfers');
  runQuery('DELETE FROM holding_tank_dilutions');

  const cutsCleared = queryOne<{ count: number }>(`
    SELECT COUNT(*) as count FROM distillation_cuts
    WHERE holding_tank_equipment_id IS NOT NULL AND volume_gal > 0
  `)?.count ?? 0;
  runQuery(`
    UPDATE distillation_cuts
    SET volume_gal = 0, holding_tank_equipment_id = NULL
    WHERE holding_tank_equipment_id IS NOT NULL AND volume_gal > 0
  `);

  const runsCleared = queryOne<{ count: number }>(`
    SELECT COUNT(*) as count FROM distillation_runs
    WHERE source_holding_tank_equipment_id IS NOT NULL AND charge_volume_gal > 0
  `)?.count ?? 0;
  runQuery(`
    DELETE FROM distillation_run_tank_sources
    WHERE distillation_run_id IN (
      SELECT id FROM distillation_runs
      WHERE source_holding_tank_equipment_id IS NOT NULL AND charge_volume_gal > 0
    )
  `);
  runQuery(`
    UPDATE distillation_runs
    SET charge_volume_gal = 0, charge_abv = NULL,
        proof_spirit_gal = NULL, proof_spirit_abv = NULL,
        proof_water_gal = 0, proof_place = NULL
    WHERE source_holding_tank_equipment_id IS NOT NULL AND charge_volume_gal > 0
  `);
  runQuery(`
    UPDATE distillation_runs
    SET stillage_volume_gal = 0, stillage_holding_tank_equipment_id = NULL, stillage_discarded = 1
    WHERE stillage_holding_tank_equipment_id IS NOT NULL
      AND COALESCE(stillage_volume_gal, 0) > 0
  `);

  const blendsCleared = queryOne<{ count: number }>(`
    SELECT COUNT(*) as count FROM blend_products
    WHERE source_holding_tank_equipment_id IS NOT NULL
      AND base_spirit_volume_gal > 0
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
  `)?.count ?? 0;
  runQuery(`
    UPDATE blend_products
    SET base_spirit_volume_gal = 0, base_spirit_abv = 0, status = 'draft', executed_at = NULL
    WHERE source_holding_tank_equipment_id IS NOT NULL
      AND base_spirit_volume_gal > 0
      AND status IN ${BLEND_LEDGER_STATUSES_SQL}
  `);
  runQuery(`DELETE FROM blend_spirit_sources`);

  syncHoldingTankStatuses();

  return { transfersRemoved, cutsCleared, runsCleared, blendsCleared };
}

let pendingHoldingTankStatusSync = false;
let pendingFermenterStillStatusSync = false;

export function resetDeferredEquipmentStatusSync(): void {
  pendingHoldingTankStatusSync = false;
  pendingFermenterStillStatusSync = false;
}

export function flushDeferredEquipmentStatusSync(): void {
  if (pendingHoldingTankStatusSync) {
    pendingHoldingTankStatusSync = false;
    applyHoldingTankStatusSync();
  }
  if (pendingFermenterStillStatusSync) {
    pendingFermenterStillStatusSync = false;
    applyFermenterAndStillStatusSync();
  }
}

function applyHoldingTankStatusSync(): void {
  const tanks = queryAll<FloorEquipment>(
    "SELECT * FROM floor_equipment WHERE equipment_type IN ('holding_tank', 'stillage_tank', 'collection_vessel')",
  );
  for (const tank of tanks) {
    const contents = getHoldingTankContents(tank.id);
    if (contents.volume_gal > 0) {
      runQuery(`UPDATE floor_equipment SET status='in_use' WHERE id=?`, [tank.id]);
    } else if (tank.status === 'in_use') {
      markEquipmentNeedsCleaningAfterUse(tank.id);
    }
  }
}

export function syncHoldingTankStatuses(): void {
  if (getMutationActorRole() != null) {
    pendingHoldingTankStatusSync = true;
    return;
  }
  applyHoldingTankStatusSync();
}

function applyFermenterAndStillStatusSync(): void {
  const fermenters = queryAll<FloorEquipment>(
    "SELECT * FROM floor_equipment WHERE equipment_type = 'fermenter'",
  );
  for (const f of fermenters) {
    const row = queryOne<{ mash_batch_id: number; status: string; volume_gal: number }>(`
      SELECT a.mash_batch_id, m.status, a.volume_gal
      FROM mash_fermenter_assignments a
      JOIN mash_batches m ON m.id = a.mash_batch_id
      WHERE a.floor_equipment_id = ?
        AND m.status IN ('fermenting', 'complete')
        AND COALESCE(a.status, 'fermenting') != 'discarded'
      LIMIT 1
    `, [f.id]);

    const shouldBeInUse = !!row
      && row.volume_gal > 0.01
      && fermenterShowsAssignedWash(row.status as MashStatus);

    if (shouldBeInUse) {
      runQuery(
        `UPDATE floor_equipment SET status='in_use', linked_mash_batch_id=? WHERE id=?`,
        [row.mash_batch_id, f.id],
      );
    } else if (f.status === 'in_use') {
      markEquipmentNeedsCleaningAfterUse(f.id);
    }
  }

  const stills = queryAll<FloorEquipment>(
    "SELECT * FROM floor_equipment WHERE equipment_type IN ('pot_still', 'column_still')",
  );
  for (const s of stills) {
    if (s.status === 'offline') continue;
    const runningRun = queryOne<{ id: number }>(
      "SELECT id FROM distillation_runs WHERE still_name = ? AND status = 'running' LIMIT 1",
      [s.name],
    );
    if (runningRun) {
      runQuery(`UPDATE floor_equipment SET status='in_use' WHERE id=?`, [s.id]);
    } else if (s.status === 'in_use') {
      const plannedRun = queryOne<{ id: number }>(
        "SELECT id FROM distillation_runs WHERE still_name = ? AND status = 'planned' LIMIT 1",
        [s.name],
      );
      if (plannedRun) {
        // A plan does not occupy the still. Release it without a cleaning hold.
        runQuery(`UPDATE floor_equipment SET status='empty' WHERE id=?`, [s.id]);
      } else {
        markEquipmentNeedsCleaningAfterUse(s.id);
      }
    }
  }
  syncBottlingEquipmentStatuses();
}

export function syncFermenterAndStillStatuses(): void {
  if (getMutationActorRole() != null) {
    pendingFermenterStillStatusSync = true;
    return;
  }
  applyFermenterAndStillStatusSync();
}

/** Bottling lines and auxiliary gear show in use while a run is running, like stills. */
export function syncBottlingEquipmentStatuses(): void {
  const ids = new Set<number>();
  for (const row of queryAll<{ floor_equipment_id: number }>(
    'SELECT DISTINCT floor_equipment_id FROM bottling_run_equipment',
  )) {
    ids.add(row.floor_equipment_id);
  }
  // Query directly — getFloorEquipment() runs syncFermenterAndStillStatuses(), which calls this again.
  for (const eq of queryAll<FloorEquipment>('SELECT * FROM floor_equipment')) {
    if (isBottlingLineEquipment(eq)) ids.add(eq.id);
  }
  for (const equipmentId of ids) {
    const eq = queryOne<FloorEquipment>('SELECT * FROM floor_equipment WHERE id = ?', [equipmentId]);
    if (!eq || eq.status === 'offline') continue;
    const running = queryOne<{ id: number }>(
      `SELECT b.id FROM bottling_runs b
       JOIN bottling_run_equipment e ON e.bottling_run_id = b.id
       WHERE e.floor_equipment_id = ? AND b.status = 'running' LIMIT 1`,
      [equipmentId],
    );
    if (running) {
      runQuery(`UPDATE floor_equipment SET status='in_use' WHERE id=?`, [equipmentId]);
      continue;
    }
    const planned = queryOne<{ id: number }>(
      `SELECT b.id FROM bottling_runs b
       JOIN bottling_run_equipment e ON e.bottling_run_id = b.id
       WHERE e.floor_equipment_id = ? AND b.status = 'planned' LIMIT 1`,
      [equipmentId],
    );
    if (planned) {
      if (eq.status === 'in_use') {
        runQuery(`UPDATE floor_equipment SET status='empty' WHERE id=?`, [equipmentId]);
      }
      continue;
    }
    if (eq.status === 'in_use') {
      markEquipmentNeedsCleaningAfterUse(equipmentId);
    }
  }
}

export function saveMashFermenterAssignments(
  mashBatchId: number,
  assignments: FermenterAssignmentInput[],
): void {
  const __remote = forwardProductionMutation('saveMashFermenterAssignments', [mashBatchId, assignments]);
  if (__remote.forwarded) return __remote.value as never;

  const batch = getMashBatch(mashBatchId);
  const batchStatus = batch?.status;
  const planOnly = plannedRecordSkipsEquipmentStatus(batchStatus);
  const previousAssignments = queryAll<{ floor_equipment_id: number; status: string | null }>(
    'SELECT floor_equipment_id, status FROM mash_fermenter_assignments WHERE mash_batch_id = ?',
    [mashBatchId],
  );
  const previousStatusByEquipment = new Map(
    previousAssignments.map((row) => [row.floor_equipment_id, assignmentStatus(row.status)]),
  );
  if (planOnly) {
    const fermenters = queryAll<{ floor_equipment_id: number }>(
      'SELECT floor_equipment_id FROM mash_fermenter_assignments WHERE mash_batch_id = ?',
      [mashBatchId],
    );
    for (const fermenter of fermenters) {
      releaseEquipmentWithoutCleaningHold(fermenter.floor_equipment_id, false);
    }
  }
  runQuery('DELETE FROM mash_fermenter_assignments WHERE mash_batch_id = ?', [mashBatchId]);
  for (const a of assignments) {
    if (a.equipmentId <= 0) continue;
    const status = assignmentStatus(a.status);
    if (!planOnly && status !== 'discarded') assertEquipmentUsableForProduction(a.equipmentId, 'Fermenter');
    insertRow(
      `INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal, status) VALUES (?, ?, ?, ?)`,
      [mashBatchId, a.equipmentId, a.volumeGal, status],
    );
    const hadEquipment = previousStatusByEquipment.has(a.equipmentId);
    recordStatusDateLog({
      recordKind: 'fermentation',
      recordId: mashBatchId,
      floorEquipmentId: a.equipmentId,
      previousStatus: hadEquipment ? previousStatusByEquipment.get(a.equipmentId) : '',
      status,
      changedBy: batch?.assigned_user_name,
    });
  }
  syncFermenterAndStillStatuses();
}

function getPrimaryWashTank(): FloorEquipment | undefined {
  const named = queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment WHERE equipment_type = 'mash_tun' AND name LIKE '%wash%' COLLATE NOCASE ORDER BY id LIMIT 1`,
  );
  return named ?? queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment WHERE equipment_type = 'mash_tun' ORDER BY id LIMIT 1`,
  ) ?? undefined;
}

function releaseWashTankForMashBatch(mashBatchId: number, returningToPlanned = false): void {
  const tanks = queryAll<{ id: number; status: string }>(
    `SELECT id, status FROM floor_equipment
     WHERE equipment_type='mash_tun' AND linked_mash_batch_id=?`,
    [mashBatchId],
  );
  for (const tank of tanks) {
    if (returningToPlanned) {
      releaseEquipmentWithoutCleaningHold(tank.id, false);
      runQuery(
        `UPDATE floor_equipment SET linked_mash_batch_id=NULL WHERE id=? AND linked_mash_batch_id=?`,
        [tank.id, mashBatchId],
      );
      continue;
    }
    if (tank.status === 'in_use') {
      markEquipmentNeedsCleaningAfterUse(tank.id);
    } else {
      runQuery(
        `UPDATE floor_equipment SET linked_mash_batch_id=NULL WHERE id=?`,
        [tank.id],
      );
    }
  }
}

function syncWashTankForMashBatch(mashBatchId: number, status: MashStatus): void {
  releaseWashTankForMashBatch(mashBatchId, plannedRecordSkipsEquipmentStatus(status));
  if (status !== 'mashing') return;
  const tun = getPrimaryWashTank();
  if (!tun) return;
  assertEquipmentUsableForProduction(tun.id, 'Wash tank');
  runQuery(
    `UPDATE floor_equipment SET status='in_use', linked_mash_batch_id=? WHERE id=?`,
    [mashBatchId, tun.id],
  );
}

/** Fail fast before writing mash_batches when equipment is out of service. */
function assertMashBatchEquipmentUsable(
  batch: Pick<MashBatch, 'status'>,
  assignments: FermenterAssignmentInput[],
): void {
  if (plannedRecordSkipsEquipmentStatus(batch.status)) return;
  for (const a of assignments) {
    if (a.equipmentId <= 0) continue;
    if (assignmentStatus(a.status) === 'discarded') continue;
    assertEquipmentUsableForProduction(a.equipmentId, 'Fermenter');
  }
  if (batch.status === 'mashing') {
    const tun = getPrimaryWashTank();
    if (tun) assertEquipmentUsableForProduction(tun.id, 'Wash tank');
  }
}

/** Primary wash tank (mash tun) for UI previews and capacity hints. */
export function getPrimaryWashTankEquipment(): FloorEquipment | undefined {
  return getPrimaryWashTank() ?? undefined;
}

export function saveMashBatchWithFermenters(
  batch: Omit<MashBatch, 'id' | 'created_at'>,
  assignments: FermenterAssignmentInput[],
  nutrients: MashBatchNutrientInput[] = [],
  id?: number,
  options?: { replaceAssignments?: boolean },
): number {
  const __remote = forwardProductionMutation('saveMashBatchWithFermenters', [batch, assignments, nutrients, id, options]);
  if (__remote.forwarded) return __remote.value as never;

  const previous = id ? getMashBatch(id) : undefined;
  const previousNutrients = id
    ? getMashBatchNutrients(id).map((n) => ({
      name: n.name,
      amount: n.amount,
      unit: n.unit,
      inventory_item_id: n.inventory_item_id,
    }))
    : [];
  const datedBatch = withMashInventoryLinks({
    ...batch,
    start_date: eventDateWhenLeavingPlanned(previous?.status, batch.status, batch.start_date),
  });
  assertMashBatchCompleteHasLogs(datedBatch, id);
  assertMashBatchEquipmentUsable(datedBatch, assignments);
  const mashId = saveMashBatch(datedBatch, id);
  let assignmentsToPersist = assignments;
  if (!options?.replaceAssignments && assignmentsToPersist.length === 0 && batch.status === 'complete' && id) {
    assignmentsToPersist = getMashFermenterAssignments(id).map((a) => ({
      equipmentId: a.floor_equipment_id,
      volumeGal: a.volume_gal,
      status: assignmentStatus(a.status),
    }));
  }
  try {
    saveMashFermenterAssignments(mashId, assignmentsToPersist);
    persistMashBatchNutrients(mashId, nutrients);
    applyMashInventoryUsage(datedBatch, previous, previousNutrients, nutrients);
    syncWashTankForMashBatch(mashId, datedBatch.status);
  } catch (err) {
    if (!id) {
      deleteStatusDateLog('wash', mashId);
      deleteStatusDateLog('fermentation', mashId);
      runQuery('DELETE FROM mash_batches WHERE id = ?', [mashId]);
    }
    throw err;
  }
  recordStatusDateLog({
    recordKind: 'wash',
    recordId: mashId,
    previousStatus: previous?.status,
    status: datedBatch.status,
    changedBy: datedBatch.assigned_user_name,
  });
  return mashId;
}

export function fermenterHasFermentationLogs(mashBatchId: number, floorEquipmentId: number): boolean {
  const row = queryOne<{ count: number }>(
    `SELECT COUNT(*) as count FROM fermentation_logs
     WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
    [mashBatchId, floorEquipmentId],
  );
  return (row?.count ?? 0) > 0;
}

/** Mark the fermentation in this fermenter complete. A log on that fermenter is required. */
export function completeFermenterAssignment(equipmentId: number): void {
  const __remote = forwardProductionMutation('completeFermenterAssignment', [equipmentId]);
  if (__remote.forwarded) return __remote.value as never;

  const info = queryOne<{ mash_batch_id: number; status: string }>(`
    SELECT a.mash_batch_id, COALESCE(a.status, 'fermenting') AS status
    FROM mash_fermenter_assignments a
    WHERE a.floor_equipment_id = ?
      AND a.volume_gal > 0.01
      AND COALESCE(a.status, 'fermenting') != 'discarded'
    ORDER BY a.id DESC
    LIMIT 1
  `, [equipmentId]);
  if (!info) throw new Error('This fermenter does not have a fermentation to complete.');
  if (assignmentStatus(info.status) === 'complete') {
    throw new Error('This fermentation is already complete.');
  }
  const assignments = getMashFermenterAssignments(info.mash_batch_id);
  saveFermentationSet(
    info.mash_batch_id,
    assignments.map((assignment) => ({
      equipmentId: assignment.floor_equipment_id,
      volumeGal: assignment.volume_gal,
      status: assignment.floor_equipment_id === equipmentId
        ? 'complete'
        : assignmentStatus(assignment.status),
    })),
  );
}

/** Save one wash's fermenter rows. Mash status follows those fermenters. */
export function saveFermentationSet(
  mashBatchId: number,
  assignments: FermenterAssignmentInput[],
  moveLogs?: { fromEquipmentId: number; toEquipmentId: number },
  options?: { keepStatusWhenEmpty?: boolean; actualStartBrix?: number; expectedCompletionDate?: string },
): void {
  const __remote = forwardProductionMutation('saveFermentationSet', [mashBatchId, assignments, moveLogs, options]);
  if (__remote.forwarded) return __remote.value as never;

  const batch = getMashBatch(mashBatchId);
  if (!batch) throw new Error('Wash batch not found.');

  for (const assignment of assignments) {
    if (assignmentStatus(assignment.status) !== 'complete') continue;
    const logEquipmentId = moveLogs && moveLogs.toEquipmentId === assignment.equipmentId
      ? moveLogs.fromEquipmentId
      : assignment.equipmentId;
    if (!fermenterHasFermentationLogs(mashBatchId, logEquipmentId)) {
      throw new Error('Add at least one fermentation log on this fermenter before marking it complete.');
    }
  }

  if (moveLogs && moveLogs.fromEquipmentId !== moveLogs.toEquipmentId) {
    const conflict = queryOne<{ count: number }>(
      `SELECT COUNT(*) as count FROM fermentation_logs
       WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
      [mashBatchId, moveLogs.toEquipmentId],
    );
    if ((conflict?.count ?? 0) > 0) {
      throw new Error('That fermenter already has logs for this wash.');
    }
  }

  let nextStatus = mashStatusFromFermentations(
    batch.status,
    assignments.map((assignment) => assignmentStatus(assignment.status)),
  );
  // The last fermentation of a completed wash was removed with its logs: the wash is back to washing.
  if (
    assignments.length === 0
    && !options?.keepStatusWhenEmpty
    && nextStatus === 'complete'
    && !mashBatchHasFermentationLogs(mashBatchId)
  ) {
    nextStatus = 'mashing';
  }

  if (assignments.length === 0 && options?.keepStatusWhenEmpty) {
    const status = batch.status === 'discarded' ? 'fermenting' : batch.status;
    if (status !== batch.status) {
      runQuery(`UPDATE mash_batches SET status = ? WHERE id = ?`, [status, mashBatchId]);
      recordStatusDateLog({
        recordKind: 'wash',
        recordId: mashBatchId,
        previousStatus: batch.status,
        status,
        changedBy: batch.assigned_user_name,
      });
    }
    saveMashFermenterAssignments(mashBatchId, []);
    return;
  }

  if (nextStatus === 'mashing' && assignments.length === 0) {
    runQuery(`UPDATE mash_batches SET status = 'mashing' WHERE id = ?`, [mashBatchId]);
    recordStatusDateLog({
      recordKind: 'wash',
      recordId: mashBatchId,
      previousStatus: batch.status,
      status: 'mashing',
      changedBy: batch.assigned_user_name,
    });
    saveMashFermenterAssignments(mashBatchId, []);
    return;
  }

  const nutrients = getMashBatchNutrients(mashBatchId).map((nutrient) => ({
    name: nutrient.name,
    amount: nutrient.amount,
    unit: nutrient.unit,
    inventory_item_id: nutrient.inventory_item_id,
  }));
  const { id: _id, created_at: _created, ...batchFields } = batch;
  const actualStartBrix = options?.actualStartBrix;
  const fermenting = nextStatus === 'fermenting';
  const fermentationStart = batch.fermentation_start_date
    || (fermenting
      ? (batch.status === 'fermenting' ? batch.start_date : localIsoDate())
      : '');
  const submittedCompletion = options?.expectedCompletionDate?.trim() ?? '';
  const expectedCompletion = submittedCompletion
    || batch.expected_completion_date
    || (fermenting ? defaultExpectedCompletionDate(fermentationStart) : '');
  if (fermenting) {
    const dateError = expectedCompletionDateError(expectedCompletion, fermentationStart);
    if (dateError) throw new Error(dateError);
  }
  saveMashBatchWithFermenters(
    {
      ...batchFields,
      status: nextStatus,
      fermentation_start_date: fermenting ? fermentationStart : batch.fermentation_start_date,
      expected_completion_date: expectedCompletion || null,
      ...(actualStartBrix != null && Number.isFinite(actualStartBrix) ? { actual_brix: actualStartBrix } : {}),
    },
    assignments,
    nutrients,
    mashBatchId,
    { replaceAssignments: true },
  );

  if (moveLogs && moveLogs.fromEquipmentId !== moveLogs.toEquipmentId) {
    moveFermentationLogsBetweenFermenters(
      mashBatchId,
      moveLogs.fromEquipmentId,
      moveLogs.toEquipmentId,
    );
  }

  const startBrix = actualStartBrix != null && Number.isFinite(actualStartBrix)
    ? actualStartBrix
    : batch.actual_brix;
  recordActualStartBrixLogs(mashBatchId, assignments, startBrix);
}

/** Record gallons from one fermenter that cannot be used. The fermentation itself stays. */
export function recordFermenterLeftover(input: {
  mashBatchId: number;
  equipmentId: number;
  fermenterName: string;
  volumeGal: number;
  notes: string;
  changedBy: string;
}): void {
  const __remote = forwardProductionMutation('recordFermenterLeftover', [input]);
  if (__remote.forwarded) return __remote.value as never;

  const batch = getMashBatch(input.mashBatchId);
  if (!batch) throw new Error('Wash batch not found.');
  if (!(input.volumeGal > 0)) return;
  const reasonError = volumeChangeReasonError(input.notes);
  if (reasonError) throw new Error(reasonError);
  insertRow(
    `INSERT INTO discarded_fermentations
      (mash_batch_id, source_fermenter_equipment_id, batch_number, fermenter_name, volume_gal, discarded_date, notes, changed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.mashBatchId,
      input.equipmentId,
      batch.batch_number,
      input.fermenterName,
      input.volumeGal,
      localIsoDate(),
      input.notes.trim(),
      input.changedBy.trim() || 'Unknown',
    ],
  );
}

/** Remove one fermenter. Sibling fermenters and the wash batch stay. */
export function deleteOneFermentation(mashBatchId: number, equipmentId: number | null): void {
  const __remote = forwardProductionMutation('deleteOneFermentation', [mashBatchId, equipmentId]);
  if (__remote.forwarded) return __remote.value as never;

  if (equipmentId == null) {
    deleteMashBatch(mashBatchId);
    return;
  }
  const assignments = getMashFermenterAssignments(mashBatchId);
  const remaining = assignments.filter((assignment) => assignment.floor_equipment_id !== equipmentId);
  runQuery(
    'DELETE FROM fermentation_logs WHERE mash_batch_id = ? AND floor_equipment_id = ?',
    [mashBatchId, equipmentId],
  );
  if (remaining.length === assignments.length) return;
  saveFermentationSet(
    mashBatchId,
    remaining.map((assignment) => ({
      equipmentId: assignment.floor_equipment_id,
      volumeGal: assignment.volume_gal,
      status: assignmentStatus(assignment.status),
    })),
  );
}

export function releaseFermentersForMash(mashBatchId: number): void {
  const __remote = forwardProductionMutation('releaseFermentersForMash', [mashBatchId]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('DELETE FROM mash_fermenter_assignments WHERE mash_batch_id = ?', [mashBatchId]);
  syncFermenterAndStillStatuses();
}

export function releaseFermenterForMash(mashBatchId: number, equipmentId: number): void {
  const __remote = forwardProductionMutation('releaseFermenterForMash', [mashBatchId, equipmentId]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery(
    'DELETE FROM mash_fermenter_assignments WHERE mash_batch_id = ? AND floor_equipment_id = ?',
    [mashBatchId, equipmentId],
  );
  markEquipmentNeedsCleaningAfterUse(equipmentId);
  syncFermenterAndStillStatuses();
}

type FermenterWashAssignment = { id: number; volume_gal: number; floor_equipment_id: number };

/** Resolve where wash for this batch lives when the run still names an older fermenter (e.g. after transfer). */
function findFermenterAssignmentForMashCharge(
  mashBatchId: number,
  equipmentId: number,
): FermenterWashAssignment | null {
  const direct = queryOne<{ id: number; volume_gal: number }>(
    'SELECT id, volume_gal FROM mash_fermenter_assignments WHERE mash_batch_id = ? AND floor_equipment_id = ?',
    [mashBatchId, equipmentId],
  );
  if (direct) {
    return { ...direct, floor_equipment_id: equipmentId };
  }
  const active = queryAll<FermenterWashAssignment>(
    `SELECT id, volume_gal, floor_equipment_id
     FROM mash_fermenter_assignments
     WHERE mash_batch_id = ?
       AND volume_gal > 0.01
       AND COALESCE(status, 'fermenting') != 'discarded'`,
    [mashBatchId],
  );
  if (active.length === 1) return active[0] ?? null;
  return null;
}

function chargeHeavyRumFromFermenter(
  mashBatchId: number,
  equipmentId: number,
  chargeVolumeGal: number,
  runId: number | undefined,
  previousChargeGal: number,
): void {
  if (!(chargeVolumeGal > 0)) {
    throw new Error('Charge volume must be greater than zero for heavy rum runs.');
  }

  const assignment = findFermenterAssignmentForMashCharge(mashBatchId, equipmentId);
  if (!assignment) {
    const splits = queryAll<{ floor_equipment_id: number; volume_gal: number; equipment_name: string }>(
      `SELECT a.floor_equipment_id, a.volume_gal, fe.name AS equipment_name
       FROM mash_fermenter_assignments a
       JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
       WHERE a.mash_batch_id = ?
         AND a.volume_gal > 0.01
         AND COALESCE(a.status, 'fermenting') != 'discarded'`,
      [mashBatchId],
    );
    if (splits.length > 1) {
      const list = splits
        .map((row) => `${row.equipment_name} (${row.volume_gal.toFixed(1)} gal)`)
        .join(', ');
      throw new Error(
        `This wash is split across fermenters (${list}). Choose the source fermenter that holds the wash you are charging.`,
      );
    }
    throw new Error('Fermenter assignment not found for this wash batch.');
  }

  const fermenterId = assignment.floor_equipment_id;
  if (fermenterId !== equipmentId && runId) {
    runQuery(
      'UPDATE distillation_runs SET source_fermenter_equipment_id = ? WHERE id = ?',
      [fermenterId, runId],
    );
  }

  const previousCharge = Math.max(0, previousChargeGal);

  const delta = chargeVolumeGal - previousCharge;
  if (Math.abs(delta) < 0.001) return;

  const maxAvailable = assignment.volume_gal + previousCharge;
  if (chargeVolumeGal > maxAvailable + 0.01) {
    throw new Error(
      `Only ${maxAvailable.toFixed(1)} gal available in fermenter; charge is ${chargeVolumeGal.toFixed(1)} gal.`,
    );
  }

  const remaining = assignment.volume_gal - delta;
  if (remaining <= 0.01) {
    releaseFermenterForMash(mashBatchId, fermenterId);
  } else {
    runQuery(
      'UPDATE mash_fermenter_assignments SET volume_gal = ? WHERE id = ?',
      [remaining, assignment.id],
    );
    syncFermenterAndStillStatuses();
  }
}

function restoreHeavyRumChargeToFermenter(
  mashBatchId: number,
  equipmentId: number,
  volumeGal: number,
): void {
  if (!(volumeGal > 0)) return;
  const assignment = queryOne<{ id: number; volume_gal: number }>(
    'SELECT id, volume_gal FROM mash_fermenter_assignments WHERE mash_batch_id = ? AND floor_equipment_id = ?',
    [mashBatchId, equipmentId],
  );
  if (assignment) {
    runQuery(
      'UPDATE mash_fermenter_assignments SET volume_gal = ? WHERE id = ?',
      [assignment.volume_gal + volumeGal, assignment.id],
    );
  } else {
    insertRow(
      'INSERT INTO mash_fermenter_assignments (mash_batch_id, floor_equipment_id, volume_gal) VALUES (?, ?, ?)',
      [mashBatchId, equipmentId, volumeGal],
    );
  }
  syncFermenterAndStillStatuses();
}

function distillationRunActivelyChargesFermenter(status: string): boolean {
  return status === 'running' || status === 'complete';
}

function revertFermenterChargeFromRun(run: DistillationRun): void {
  if (!run.source_mash_batch_id || !run.source_fermenter_equipment_id) return;
  const runType = (run.run_type ?? 'wash') as DistillationRunType;
  if (!isFermenterSourcedRun(runType) || !(run.charge_volume_gal > 0)) return;
  restoreHeavyRumChargeToFermenter(
    run.source_mash_batch_id,
    run.source_fermenter_equipment_id,
    run.charge_volume_gal,
  );
}

/** Deduct fermenter wash only when a low wine or heavy rum run is running or complete. */
function applyFermenterChargeChanges(
  run: Omit<DistillationRun, 'id' | 'created_at'>,
  runType: DistillationRunType,
  runId: number | undefined,
  previous: DistillationRun | null | undefined,
): void {
  if (!isFermenterSourcedRun(runType)) return;

  const prev = previous ?? null;
  const wasCharging = prev != null
    && distillationRunActivelyChargesFermenter(prev.status)
    && prev.source_mash_batch_id
    && prev.source_fermenter_equipment_id;

  const nowCharging = distillationRunActivelyChargesFermenter(run.status)
    && run.source_mash_batch_id
    && run.source_fermenter_equipment_id;

  if (wasCharging && !nowCharging && prev) {
    revertFermenterChargeFromRun(prev);
  }

  if (!nowCharging || !run.source_mash_batch_id || !run.source_fermenter_equipment_id) return;

  if (runType === 'heavy_rum') {
    const previousChargeGal = prev != null
      && distillationRunActivelyChargesFermenter(prev.status)
      && prev.run_type === 'heavy_rum'
      ? (prev.charge_volume_gal ?? 0)
      : 0;
    chargeHeavyRumFromFermenter(
      run.source_mash_batch_id,
      run.source_fermenter_equipment_id,
      run.charge_volume_gal,
      runId,
      previousChargeGal,
    );
    maybeCompleteMashAfterCharge(run.source_mash_batch_id);
    return;
  }

  if (runType === 'wash' && !wasCharging) {
    const resolved = findFermenterAssignmentForMashCharge(
      run.source_mash_batch_id,
      run.source_fermenter_equipment_id,
    );
    const fermenterId = resolved?.floor_equipment_id ?? run.source_fermenter_equipment_id;
    if (runId && resolved && fermenterId !== run.source_fermenter_equipment_id) {
      runQuery(
        'UPDATE distillation_runs SET source_fermenter_equipment_id = ? WHERE id = ?',
        [fermenterId, runId],
      );
    }
    releaseFermenterForMash(run.source_mash_batch_id, fermenterId);
    maybeCompleteMashAfterCharge(run.source_mash_batch_id);
  }
}

/**
 * A fermenter charged on a running or completed low wine or heavy rum run is finished.
 * A planned run leaves that fermentation fermenting. Marking it complete on the
 * Fermentation page is unchanged.
 */
export function completeFermentationsSelectedForDistillation(): void {
  const __remote = forwardProductionMutation('completeFermentationsSelectedForDistillation', []);
  if (__remote.forwarded) return __remote.value as never;

  const selected = queryAll<{ mash_batch_id: number; floor_equipment_id: number; status: string }>(`
    SELECT DISTINCT source_mash_batch_id as mash_batch_id,
           source_fermenter_equipment_id as floor_equipment_id,
           status
    FROM distillation_runs
    WHERE run_type IN ('wash', 'heavy_rum')
      AND source_mash_batch_id IS NOT NULL
      AND source_fermenter_equipment_id IS NOT NULL
  `);
  const mashIds = new Set<number>();
  for (const row of selected) {
    if (!runConsumesSource(row.status)) continue;
    const fermenterId = row.floor_equipment_id;
    const assignment = queryOne<{ id: number; status: string | null }>(
      `SELECT id, status FROM mash_fermenter_assignments
       WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
      [row.mash_batch_id, fermenterId],
    );
    if (!assignment || assignmentStatus(assignment.status) !== 'fermenting') continue;
    const batch = getMashBatch(row.mash_batch_id);
    if (!batch || batch.status === 'discarded') continue;
    runQuery(
      `UPDATE mash_fermenter_assignments SET status = 'complete' WHERE id = ?`,
      [assignment.id],
    );
    recordStatusDateLog({
      recordKind: 'fermentation',
      recordId: row.mash_batch_id,
      floorEquipmentId: fermenterId,
      previousStatus: 'fermenting',
      status: 'complete',
      changedBy: batch.assigned_user_name,
    });
    mashIds.add(row.mash_batch_id);
  }
  for (const mashId of mashIds) {
    const batch = getMashBatch(mashId);
    if (!batch || batch.status === 'discarded' || batch.status === 'complete') continue;
    const statuses = getMashFermenterAssignments(mashId).map((assignment) => assignmentStatus(assignment.status));
    const next = mashStatusFromFermentations(batch.status, statuses);
    if (next === batch.status) continue;
    runQuery(`UPDATE mash_batches SET status = ? WHERE id = ?`, [next, mashId]);
    recordStatusDateLog({
      recordKind: 'wash',
      recordId: mashId,
      previousStatus: batch.status,
      status: next,
      changedBy: batch.assigned_user_name,
    });
  }
  if (mashIds.size > 0) syncFermenterAndStillStatuses();
}

function maybeCompleteMashAfterCharge(mashBatchId: number): void {
  const remaining = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM mash_fermenter_assignments WHERE mash_batch_id = ?',
    [mashBatchId],
  );
  if (remaining?.count === 0) {
    const batch = getMashBatch(mashBatchId);
    if (!batch || (batch.status !== 'fermenting' && batch.status !== 'mashing')) return;
    runQuery(
      `UPDATE mash_batches SET status='complete' WHERE id=? AND status IN ('fermenting', 'mashing')`,
      [mashBatchId],
    );
    recordStatusDateLog({
      recordKind: 'wash',
      recordId: mashBatchId,
      previousStatus: batch.status,
      status: 'complete',
      changedBy: batch.assigned_user_name,
    });
  }
}

export function deleteMashBatch(id: number): void {
  const __remote = forwardProductionMutation('deleteMashBatch', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const batch = getMashBatch(id);
  const nutrients = batch
    ? getMashBatchNutrients(id).map((nutrient) => ({
      name: nutrient.name,
      amount: nutrient.amount,
      unit: nutrient.unit,
      inventory_item_id: nutrient.inventory_item_id,
    }))
    : [];

  releaseWashTankForMashBatch(id);
  releaseFermentersForMash(id);
  if (batch) {
    applyMashInventoryUsage(
      {
        ...batch,
        grain_type: '',
        grain_lbs: 0,
        grain_inventory_item_id: null,
        yeast_strain: '',
        yeast_lbs: 0,
        yeast_inventory_item_id: null,
      },
      batch,
      nutrients,
      [],
    );
  }
  deleteStatusDateLog('wash', id);
  deleteStatusDateLog('fermentation', id);
  // sql.js does not enforce foreign keys. Clear children before the parent so
  // the PostgreSQL snapshot can commit.
  runQuery('DELETE FROM mash_batch_nutrients WHERE mash_batch_id = ?', [id]);
  runQuery('DELETE FROM fermentation_logs WHERE mash_batch_id = ?', [id]);
  runQuery('DELETE FROM mash_fermenter_assignments WHERE mash_batch_id = ?', [id]);
  runQuery('DELETE FROM fermenter_wash_transfers WHERE mash_batch_id = ?', [id]);
  runQuery('UPDATE distillation_runs SET source_mash_batch_id = NULL WHERE source_mash_batch_id = ?', [id]);
  runQuery('UPDATE discarded_fermentations SET mash_batch_id = NULL WHERE mash_batch_id = ?', [id]);
  runQuery('UPDATE floor_equipment SET linked_mash_batch_id = NULL WHERE linked_mash_batch_id = ?', [id]);
  runQuery('DELETE FROM mash_batches WHERE id = ?', [id]);
}

export function getAllFermentationLogs(): FermentationLog[] {
  return queryAll<FermentationLog>(
    'SELECT * FROM fermentation_logs ORDER BY logged_at ASC',
  );
}

export interface FermentationLogSource {
  mash_batch_id: number;
  floor_equipment_id: number | null;
  equipment_name: string;
}

/** Fermenters whose wash was charged to a still. Leftover gallons are not a charge. */
export function getChargedFermenterPairs(): { mash_batch_id: number; floor_equipment_id: number }[] {
  return queryAll(
    `SELECT DISTINCT source_mash_batch_id as mash_batch_id,
            source_fermenter_equipment_id as floor_equipment_id
     FROM distillation_runs
     WHERE source_mash_batch_id IS NOT NULL
       AND source_fermenter_equipment_id IS NOT NULL
       AND status IN ('running', 'complete')
       AND charge_volume_gal > 0`,
  );
}

/** One row per fermenter that has logs, including fermenters released after a still charge. */
export function getAllFermentationLogSources(): FermentationLogSource[] {
  return queryAll<FermentationLogSource>(
    `SELECT fl.mash_batch_id,
            fl.floor_equipment_id,
            COALESCE(fe.name, '') as equipment_name
     FROM fermentation_logs fl
     LEFT JOIN floor_equipment fe ON fe.id = fl.floor_equipment_id
     GROUP BY fl.mash_batch_id, fl.floor_equipment_id
     ORDER BY fl.mash_batch_id, MIN(fl.logged_at)`,
  );
}

export function mashBatchHasFermentationLogs(mashBatchId: number): boolean {
  const row = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM fermentation_logs WHERE mash_batch_id = ?',
    [mashBatchId],
  );
  return (row?.count ?? 0) > 0;
}

function assertMashBatchCompleteHasLogs(
  batch: Omit<MashBatch, 'id' | 'created_at'>,
  id?: number,
): void {
  if (batch.status !== 'complete') return;
  if (!id) {
    throw new Error('Keep the batch fermenting, add fermentation logs, then mark it complete.');
  }
  if (!mashBatchHasFermentationLogs(id)) {
    throw new Error('Add at least one fermentation log before marking this wash batch complete.');
  }
}

export function distillationRunHasRecordedCuts(runId: number): boolean {
  const row = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM distillation_cuts WHERE distillation_run_id = ? AND volume_gal > 0',
    [runId],
  );
  return (row?.count ?? 0) > 0;
}

function assertStillageFitsTank(tankId: number, volumeGal: number, runId?: number): void {
  const tank = queryOne<{ name: string; capacity_gal: number; equipment_type: string }>(
    'SELECT name, capacity_gal, equipment_type FROM floor_equipment WHERE id = ?',
    [tankId],
  );
  if (!tank) throw new Error('Stillage tank not found.');
  const alreadyStoredHere = Boolean(
    runId
    && queryOne<{ id: number }>(`
      SELECT id FROM distillation_runs
      WHERE id = ?
        AND status = 'complete'
        AND stillage_holding_tank_equipment_id = ?
        AND COALESCE(stillage_discarded, 0) = 0
    `, [runId, tankId]),
  );
  if (!isStillageTankType(tank.equipment_type) && !alreadyStoredHere) {
    throw new Error(distillationStillageTankError(tank.name));
  }
  if (!(tank.capacity_gal > 0)) return;
  const contents = getHoldingTankContents(tankId);
  let already = 0;
  if (runId) {
    const prev = queryOne<{
      stillage_volume_gal: number | null;
      stillage_holding_tank_equipment_id: number | null;
      status: string;
      stillage_discarded: number | null;
    }>(
      `SELECT stillage_volume_gal, stillage_holding_tank_equipment_id, status, stillage_discarded
       FROM distillation_runs WHERE id = ?`,
      [runId],
    );
    if (
      prev
      && prev.status === 'complete'
      && prev.stillage_holding_tank_equipment_id === tankId
      && !prev.stillage_discarded
    ) {
      already = prev.stillage_volume_gal ?? 0;
    }
  }
  const occupied = Math.max(0, contents.volume_gal - already);
  if (occupied + volumeGal > tank.capacity_gal + 0.01) {
    throw new Error(
      `Stillage (${volumeGal} gal) does not fit in ${tank.name} (${tank.capacity_gal} gal capacity, ${occupied.toFixed(1)} gal already there).`,
    );
  }
}

function assertDistillationRunCompleteHasCuts(runId: number | undefined, status: string): void {
  if (status !== 'complete') return;
  if (!runId) {
    throw new Error('Save the run, record at least one cut with volume, then mark it complete.');
  }
  if (!distillationRunHasRecordedCuts(runId)) {
    throw new Error('Record at least one cut with volume before marking this distillation run complete.');
  }
}

export function getFermentationLogs(
  mashBatchId: number,
  floorEquipmentId?: number | null,
): FermentationLogView[] {
  if (floorEquipmentId === undefined) {
    return queryAll(
      `SELECT fl.*, fe.name as equipment_name
       FROM fermentation_logs fl
       LEFT JOIN floor_equipment fe ON fe.id = fl.floor_equipment_id
       WHERE fl.mash_batch_id = ?
       ORDER BY fl.logged_at DESC`,
      [mashBatchId],
    );
  }
  return queryAll(
    `SELECT fl.*, fe.name as equipment_name
     FROM fermentation_logs fl
     LEFT JOIN floor_equipment fe ON fe.id = fl.floor_equipment_id
     WHERE fl.mash_batch_id = ?
       AND (fl.floor_equipment_id = ? OR (? IS NULL AND fl.floor_equipment_id IS NULL))
     ORDER BY fl.logged_at DESC`,
    [mashBatchId, floorEquipmentId, floorEquipmentId],
  );
}

/** Write Actual Start Brix as the first log on fermenters that were just set to ferment. */
function recordActualStartBrixLogs(
  mashBatchId: number,
  assignments: FermenterAssignmentInput[],
  startBrix: number | null | undefined,
): void {
  if (startBrix == null || !Number.isFinite(startBrix) || startBrix <= 0) return;
  const withLogs = new Set(
    assignments
      .filter((assignment) => fermenterHasFermentationLogs(mashBatchId, assignment.equipmentId))
      .map((assignment) => assignment.equipmentId),
  );
  const targets = fermentersForStartBrixLog(assignments, withLogs);
  if (targets.length === 0) return;
  const loggedAt = new Date().toISOString();
  for (const equipmentId of targets) {
    insertRow(
      `INSERT INTO fermentation_logs (mash_batch_id, floor_equipment_id, logged_at, temperature_f, brix, ph, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [mashBatchId, equipmentId, loggedAt, null, startBrix, null, ACTUAL_START_BRIX_LOG_NOTE],
    );
  }
}

export function addFermentationLog(log: Omit<FermentationLog, 'id'>): void {
  const __remote = forwardProductionMutation('addFermentationLog', [log]);
  if (__remote.forwarded) return __remote.value as never;

  const batch = getMashBatch(log.mash_batch_id);
  if (!batch) throw new Error('Wash batch not found.');
  if (log.floor_equipment_id) {
    const assignment = queryOne<{ status: string }>(
      `SELECT status FROM mash_fermenter_assignments
       WHERE mash_batch_id = ? AND floor_equipment_id = ?`,
      [log.mash_batch_id, log.floor_equipment_id],
    );
    const open = assignment
      ? assignmentStatus(assignment.status) === 'fermenting'
      : batch.status === 'fermenting';
    if (!open) {
      throw new Error('Fermentation logs can only be added while this fermentation is fermenting.');
    }
  } else if (batch.status !== 'fermenting') {
    throw new Error('Fermentation logs can only be added while this fermentation is fermenting.');
  }
  if (log.temperature_f == null || Number.isNaN(log.temperature_f)) {
    throw new Error('Temperature (°F) is required for fermentation logs.');
  }
  if (log.brix == null || Number.isNaN(log.brix)) {
    throw new Error('Brix is required for fermentation logs.');
  }
  insertRow(
    `INSERT INTO fermentation_logs (mash_batch_id, floor_equipment_id, logged_at, temperature_f, brix, ph, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      log.mash_batch_id,
      log.floor_equipment_id,
      log.logged_at,
      log.temperature_f,
      log.brix,
      log.ph,
      log.notes,
    ],
  );
  syncMashFinalBrixFromLogs(log.mash_batch_id);
}

/** ABV of a wash from its start Brix and the latest Brix on that fermenter. */
export function estimatedWashChargeAbv(
  mashBatchId: number,
  fermenterEquipmentId?: number | null,
): number | null {
  const mash = queryOne<{
    actual_brix: number | null;
    target_brix: number | null;
    actual_final_brix: number | null;
  }>(
    'SELECT actual_brix, target_brix, actual_final_brix FROM mash_batches WHERE id = ?',
    [mashBatchId],
  );
  if (!mash) return null;
  const start = mash.actual_brix ?? mash.target_brix;
  const current = getLatestFermentationBrix(mashBatchId, fermenterEquipmentId) ?? mash.actual_final_brix;
  return washChargeAbvFromBrix(start, current);
}

export function getLatestFermentationBrix(mashBatchId: number, floorEquipmentId?: number | null): number | null {
  const row = floorEquipmentId
    ? queryOne<{ brix: number }>(
        `SELECT brix FROM fermentation_logs
         WHERE mash_batch_id = ? AND floor_equipment_id = ? AND brix IS NOT NULL
         ORDER BY logged_at DESC LIMIT 1`,
        [mashBatchId, floorEquipmentId],
      )
    : queryOne<{ brix: number }>(
        `SELECT brix FROM fermentation_logs
         WHERE mash_batch_id = ? AND brix IS NOT NULL
         ORDER BY logged_at DESC LIMIT 1`,
        [mashBatchId],
      );
  return row?.brix ?? null;
}

function syncMashFinalBrixFromLogs(mashBatchId: number): void {
  const latest = getLatestFermentationBrix(mashBatchId);
  if (latest == null) return;
  runQuery('UPDATE mash_batches SET actual_final_brix = ? WHERE id = ?', [latest, mashBatchId]);
}

// ── Distillation ───────────────────────────────────────────

export function getDistillationRuns(): DistillationRunView[] {
  return queryAll(
    `SELECT r.*,
       src.name as source_holding_tank_name,
       dest.name as dest_holding_tank_name,
       stillage_tank.name as stillage_tank_name,
       COALESCE(NULLIF(r.gin_recipe_name, ''), gin_recipe.name, '') as gin_recipe_name
     FROM distillation_runs r
     LEFT JOIN floor_equipment src ON src.id = r.source_holding_tank_equipment_id
     LEFT JOIN floor_equipment dest ON dest.id = r.dest_holding_tank_equipment_id
     LEFT JOIN floor_equipment stillage_tank ON stillage_tank.id = r.stillage_holding_tank_equipment_id
     LEFT JOIN gin_recipes gin_recipe ON gin_recipe.id = r.gin_recipe_id
     ORDER BY r.run_date DESC`,
  );
}

function stillEquipmentByName(stillName: string): FloorEquipment | undefined {
  const trimmed = stillName.trim();
  if (!trimmed) return undefined;
  return queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment
     WHERE name = ? AND equipment_type IN ('pot_still', 'column_still')`,
    [trimmed],
  ) ?? undefined;
}

/** When a running charge leaves a still, that still needs cleaning. A planned run does not. */
function releaseStillAfterRunningRun(
  previous: DistillationRun | null | undefined,
  nextStillName: string,
  nextStatus: string,
): void {
  if (!previous || !stillRunOccupiesEquipment(previous.status)) return;
  const leftThisStill = previous.still_name !== nextStillName || !stillRunOccupiesEquipment(nextStatus);
  if (!leftThisStill) return;
  const still = stillEquipmentByName(previous.still_name);
  if (!still) return;
  if (plannedRecordSkipsEquipmentStatus(nextStatus)) {
    releaseEquipmentWithoutCleaningHold(still.id, false);
    return;
  }
  if (still.status === 'in_use') {
    markEquipmentNeedsCleaningAfterUse(still.id);
  }
}

function tankHasLiquid(equipmentId: number): boolean {
  return getHoldingTankContents(equipmentId).volume_gal > 0.01;
}

/** Equipment touched by a run that is planned again is not left needing cleaning. */
function releaseDistillationEquipmentForReturnToPlan(run: DistillationRun, runId?: number): void {
  const still = stillEquipmentByName(run.still_name);
  if (still) releaseEquipmentWithoutCleaningHold(still.id, false);
  if (run.source_fermenter_equipment_id) {
    const stillHoldingWash = queryOne<{ volume_gal: number }>(
      `SELECT a.volume_gal
       FROM mash_fermenter_assignments a
       JOIN mash_batches m ON m.id = a.mash_batch_id
       WHERE a.floor_equipment_id = ?
         AND m.status IN ('fermenting', 'complete')
         AND COALESCE(a.status, 'fermenting') != 'discarded'
         AND a.volume_gal > 0.01
       LIMIT 1`,
      [run.source_fermenter_equipment_id],
    );
    releaseEquipmentWithoutCleaningHold(
      run.source_fermenter_equipment_id,
      (stillHoldingWash?.volume_gal ?? 0) > 0.01,
    );
  }
  const tankIds = new Set<number>();
  if (run.source_holding_tank_equipment_id) tankIds.add(run.source_holding_tank_equipment_id);
  if (run.dest_holding_tank_equipment_id) tankIds.add(run.dest_holding_tank_equipment_id);
  if (runId) {
    const cuts = queryAll<{ holding_tank_equipment_id: number | null }>(
      'SELECT holding_tank_equipment_id FROM distillation_cuts WHERE distillation_run_id = ?',
      [runId],
    );
    for (const cut of cuts) {
      if (cut.holding_tank_equipment_id) tankIds.add(cut.holding_tank_equipment_id);
    }
    const sources = queryAll<{ holding_tank_equipment_id: number }>(
      'SELECT holding_tank_equipment_id FROM distillation_run_tank_sources WHERE distillation_run_id = ?',
      [runId],
    );
    for (const source of sources) tankIds.add(source.holding_tank_equipment_id);
  }
  for (const tankId of tankIds) {
    releaseEquipmentWithoutCleaningHold(tankId, tankHasLiquid(tankId));
  }
}

export function getDistillationCollectionLoss(runId: number): DistillationAlcoholBalance | null {
  const run = queryOne<DistillationRun>('SELECT * FROM distillation_runs WHERE id = ?', [runId]);
  if (!run) return null;
  const cuts = queryAll<{ volume_gal: number; abv: number }>(
    'SELECT volume_gal, abv FROM distillation_cuts WHERE distillation_run_id = ?',
    [runId],
  );
  const enteredAbv = run.charge_abv;
  const estimated = enteredAbv == null
    && isFermenterSourcedRun(run.run_type)
    && run.source_mash_batch_id != null;
  const chargeAbv = enteredAbv ?? (
    estimated && run.source_mash_batch_id != null
      ? estimatedWashChargeAbv(run.source_mash_batch_id, run.source_fermenter_equipment_id)
      : null
  );
  return distillationAlcoholBalance({
    chargeVolumeGal: run.charge_volume_gal,
    chargeAbv,
    proofSpiritGal: run.proof_spirit_gal,
    proofSpiritAbv: run.proof_spirit_abv,
    proofWaterGal: run.proof_water_gal,
    estimatedFromBrix: estimated && chargeAbv != null,
    cuts,
  });
}

/** Store the alcohol charged, the alcohol collected, and the loss on the run once it is complete. */
export function recordDistillationCollectionLoss(runId: number): void {
  const __remote = forwardProductionMutation('recordDistillationCollectionLoss', [runId]);
  if (__remote.forwarded) return __remote.value as never;

  const run = queryOne<{ status: string }>('SELECT status FROM distillation_runs WHERE id = ?', [runId]);
  if (!run) return;
  const cutCount = queryOne<{ n: number }>(
    'SELECT COUNT(*) as n FROM distillation_cuts WHERE distillation_run_id = ?',
    [runId],
  );
  if (!cutCount?.n || !distillationRecordsLoss(run.status)) {
    runQuery(
      `UPDATE distillation_runs
       SET alcohol_charged_gal = NULL, alcohol_collected_gal = NULL, alcohol_loss_gal = NULL, alcohol_charge_basis = NULL
       WHERE id = ?`,
      [runId],
    );
    return;
  }
  const balance = getDistillationCollectionLoss(runId);
  if (!balance) return;
  const basis: AlcoholChargeBasis | null = balance.basis === 'unknown' ? null : balance.basis;
  runQuery(
    `UPDATE distillation_runs
     SET alcohol_charged_gal = ?, alcohol_collected_gal = ?, alcohol_loss_gal = ?, alcohol_charge_basis = ?
     WHERE id = ?`,
    [balance.chargedGal, balance.collectedGal, balance.lossGal, basis, runId],
  );
}

function fermenterChargeAbvForSave(run: {
  charge_abv: number | null;
  source_mash_batch_id: number | null;
  source_fermenter_equipment_id: number | null;
}): number | null {
  if (run.charge_abv != null && Number.isFinite(run.charge_abv)) return run.charge_abv;
  if (!run.source_mash_batch_id) return null;
  return estimatedWashChargeAbv(run.source_mash_batch_id, run.source_fermenter_equipment_id);
}

export interface DistillationTankSourceInput {
  tankId: number;
  volumeGal: number;
  abv: number;
}

export interface DistillationTankSourceRow {
  id: number;
  runId: number;
  tankId: number;
  volumeGal: number;
  abv: number;
  tankName: string;
  equipmentType: string;
}

export function listDistillationTankSources(): DistillationTankSourceRow[] {
  return queryAll<{
    id: number;
    distillation_run_id: number;
    holding_tank_equipment_id: number;
    volume_gal: number;
    abv: number;
    tank_name: string;
    equipment_type: string;
  }>(`
    SELECT s.id, s.distillation_run_id, s.holding_tank_equipment_id, s.volume_gal, s.abv,
           fe.name as tank_name, fe.equipment_type
    FROM distillation_run_tank_sources s
    JOIN floor_equipment fe ON fe.id = s.holding_tank_equipment_id
    ORDER BY s.distillation_run_id, s.sort_order, s.id
  `).map((row) => ({
    id: row.id,
    runId: row.distillation_run_id,
    tankId: row.holding_tank_equipment_id,
    volumeGal: row.volume_gal,
    abv: row.abv,
    tankName: row.tank_name,
    equipmentType: row.equipment_type,
  }));
}

export function getDistillationRunTankSources(runId: number): DistillationTankSourceRow[] {
  return listDistillationTankSources().filter((row) => row.runId === runId);
}

export type { DistillationChargeReturnInput } from '../lib/distillation-tank-charge-commit';
export const DISTILLATION_CHARGE_RETURN_REQUIRED = 'Choose where to return the charge that was committed to the still.';

function liquidLabelForTankWithdrawal(tankId: number, volumeGal: number, at: string): string {
  const { ins, outs } = tankLotsOnHand(tankId, instantBefore(at));
  const remaining = applyTankWithdrawals(ins, outs);
  annotateTransferLots(remaining, new Set());
  const taken = consumeOldestLots(remaining, volumeGal);
  return primaryTankLiquidLabel(taken) ?? '';
}

function distillChargeReturnSpiritType(runType: string): string {
  const type = runType.trim().toLowerCase();
  if (type === 'gin' || type === 'vodka') return type === 'gin' ? 'low_wines' : 'low_wines';
  return 'low_wines';
}

function returnVolumeAndAbvFromTankSources(
  run: DistillationRun,
  sources: DistillationTankSourceRow[],
): { volumeGal: number; abv: number } {
  if (sources.length > 0) {
    let volume = 0;
    let alcohol = 0;
    for (const row of sources) {
      if (!(row.volumeGal > 0)) continue;
      volume += row.volumeGal;
      alcohol += row.volumeGal * (row.abv ?? 0);
    }
    return {
      volumeGal: volume,
      abv: volume > 0 ? alcohol / volume : (run.charge_abv ?? 0),
    };
  }
  const proofed = (run.proof_water_gal ?? 0) > 0.001 && run.proof_spirit_gal != null && run.proof_spirit_gal > 0;
  return {
    volumeGal: proofed ? run.proof_spirit_gal! : run.charge_volume_gal,
    abv: proofed ? (run.proof_spirit_abv ?? run.charge_abv ?? 0) : (run.charge_abv ?? 0),
  };
}

function applyDistillationChargeReturn(
  run: DistillationRun,
  sources: DistillationTankSourceRow[],
  input: DistillationChargeReturnInput,
): void {
  if (!(input.destTankId > 0)) throw new Error(DISTILLATION_CHARGE_RETURN_REQUIRED);
  if (!input.assigned_user_id || !input.assigned_user_name?.trim()) {
    throw new Error('Select the employee returning this charge.');
  }
  const primarySourceId = sources[0]?.tankId ?? run.source_holding_tank_equipment_id;
  if (!primarySourceId) throw new Error('This run has no source tank to return from.');

  const { volumeGal, abv } = returnVolumeAndAbvFromTankSources(run, sources);
  if (!(volumeGal > 0)) {
    runQuery(
      `UPDATE distillation_runs SET charge_committed_at = NULL, charge_liquid_label = '' WHERE id = ?`,
      [run.id],
    );
    runQuery('DELETE FROM distillation_run_tank_sources WHERE distillation_run_id = ?', [run.id]);
    return;
  }

  const returnToSources = sources.length > 0
    && sources.every((row) => row.tankId === input.destTankId);

  if (!returnToSources) {
    const label = run.charge_liquid_label?.trim() ?? '';
    insertRow(
      `INSERT INTO holding_tank_transfers
        (spirit_type, source_tank_equipment_id, dest_tank_equipment_id, volume_gal, abv, transfer_date, notes, liquid_label, assigned_user_id, assigned_user_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        distillChargeReturnSpiritType(run.run_type),
        primarySourceId,
        input.destTankId,
        volumeGal,
        abv,
        localIsoDate(new Date()),
        `Returned from still · run ${run.batch_number}`,
        label,
        input.assigned_user_id,
        input.assigned_user_name.trim(),
      ],
    );
    runQuery('DELETE FROM distillation_run_tank_sources WHERE distillation_run_id = ?', [run.id]);
  }

  runQuery(
    `UPDATE distillation_runs SET charge_committed_at = NULL, charge_liquid_label = '' WHERE id = ?`,
    [run.id],
  );
}

type TankSourceCommitMeta = Map<number, { label: string; at: string }>;

function buildTankChargeCommitMeta(
  sources: DistillationTankSourceInput[] | undefined,
): { at: string; runLabel: string; byTank: TankSourceCommitMeta } | null {
  if (!sources?.some((source) => source.tankId > 0 && source.volumeGal > 0)) return null;
  const at = localIsoDateTime();
  const byTank: TankSourceCommitMeta = new Map();
  const labelParts: string[] = [];
  for (const source of sources) {
    if (!(source.tankId > 0) || !(source.volumeGal > 0)) continue;
    const label = liquidLabelForTankWithdrawal(source.tankId, source.volumeGal, at);
    byTank.set(source.tankId, { label, at });
    if (label && !labelParts.includes(label)) labelParts.push(label);
  }
  return { at, runLabel: labelParts.join(' · '), byTank };
}

function persistDistillationTankSources(
  runId: number,
  runType: DistillationRunType,
  sources: DistillationTankSourceInput[] | undefined,
  commitMeta?: TankSourceCommitMeta,
): void {
  if (!isTankSourcedRun(runType)) {
    runQuery('DELETE FROM distillation_run_tank_sources WHERE distillation_run_id = ?', [runId]);
    return;
  }
  if (!sources) return;
  runQuery('DELETE FROM distillation_run_tank_sources WHERE distillation_run_id = ?', [runId]);
  sources.forEach((source, index) => {
    if (!(source.tankId > 0) || !(source.volumeGal > 0)) return;
    const meta = commitMeta?.get(source.tankId);
    insertRow(
      `INSERT INTO distillation_run_tank_sources
        (distillation_run_id, holding_tank_equipment_id, volume_gal, abv, liquid_label, drawn_at, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        source.tankId,
        source.volumeGal,
        source.abv,
        meta?.label ?? '',
        meta?.at ?? null,
        index,
      ],
    );
  });
}

function ginRecipeExists(recipeId: number): boolean {
  return Boolean(queryOne<{ ok: number }>(
    'SELECT 1 as ok FROM gin_recipes WHERE id = ?',
    [recipeId],
  ));
}

/** Never store a gin_recipe_id that is missing on this database (avoids PostgreSQL FK errors). */
function linkedGinRecipeForSave(
  runType: DistillationRunType,
  recipeId: number | null | undefined,
  recipeName: string | null | undefined,
): Pick<DistillationRun, 'gin_recipe_id' | 'gin_recipe_name'> {
  const type = String(runType ?? 'wash').trim().toLowerCase() as DistillationRunType;
  if (type !== 'gin') {
    return { gin_recipe_id: null, gin_recipe_name: '' };
  }
  const trimmedName = recipeName?.trim() ?? '';
  const numericId = Number(recipeId);
  if (Number.isFinite(numericId) && numericId > 0) {
    const byId = queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM gin_recipes WHERE id = ?',
      [numericId],
    );
    if (byId && ginRecipeExists(byId.id)) {
      return { gin_recipe_id: byId.id, gin_recipe_name: byId.name };
    }
  }
  if (trimmedName) {
    const byName = queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM gin_recipes WHERE name = ? COLLATE NOCASE',
      [trimmedName],
    );
    if (byName && ginRecipeExists(byName.id)) {
      return { gin_recipe_id: byName.id, gin_recipe_name: byName.name };
    }
    return { gin_recipe_id: null, gin_recipe_name: trimmedName };
  }
  return { gin_recipe_id: null, gin_recipe_name: '' };
}

/** Postgres rejects snapshots that still reference deleted wash batches. */
export function clearOrphanFermenterWashTransfers(): void {
  runQuery(
    `DELETE FROM fermenter_wash_transfers
     WHERE NOT EXISTS (
       SELECT 1 FROM mash_batches WHERE mash_batches.id = fermenter_wash_transfers.mash_batch_id
     )`,
  );
}

export function clearOrphanDistillationGinRecipeIds(): void {
  runQuery(
  `UPDATE distillation_runs
   SET gin_recipe_id = NULL
   WHERE gin_recipe_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM gin_recipes WHERE gin_recipes.id = distillation_runs.gin_recipe_id)`,
  );
}

function chargeSourceAlcoholVarianceForSave(
  runType: DistillationRunType,
  run: Omit<DistillationRun, 'id' | 'created_at'>,
  tankSources: DistillationTankSourceInput[] | undefined,
): number | null {
  if (!isTankSourcedRun(runType) || !runConsumesSource(run.status)) return null;
  if (!tankSources?.some((source) => source.tankId > 0 && source.volumeGal > 0)) return null;
  const proofed = (run.proof_water_gal ?? 0) > 0.001
    && run.proof_spirit_gal != null
    && run.proof_spirit_gal > 0;
  const spiritVol = proofed ? run.proof_spirit_gal! : run.charge_volume_gal;
  const measuredAbv = proofed ? (run.proof_spirit_abv ?? run.charge_abv) : run.charge_abv;
  return stillChargeSourceAlcoholVarianceGal({
    tankSources: tankSources.map((source) => ({
      volumeGal: source.volumeGal,
      bookAbv: source.abv,
    })),
    spiritVolumeGal: spiritVol,
    measuredSpiritAbv: measuredAbv ?? null,
  });
}

export function saveDistillationRun(
  run: Omit<DistillationRun, 'id' | 'created_at'>,
  id?: number,
  botanicals?: GinBotanicalInput[],
  tankSources?: DistillationTankSourceInput[],
  chargeReturn?: DistillationChargeReturnInput,
): number {
  const __remote = forwardProductionMutation('saveDistillationRun', [run, id, botanicals, tankSources, chargeReturn]);
  if (__remote.forwarded) return __remote.value as never;

  assertEnteredAbv(run.charge_abv, 'Charge ABV');
  assertEnteredAbv(run.proof_spirit_abv, 'Charge ABV');
  const runType = String(run.run_type ?? 'wash').trim().toLowerCase() as DistillationRunType;
  const chargeAbvToStore = isTankSourcedRun(runType) ? run.charge_abv : fermenterChargeAbvForSave(run);
  const planOnly = plannedRecordSkipsEquipmentStatus(run.status);
  const previousRun = id
    ? queryOne<DistillationRun>('SELECT * FROM distillation_runs WHERE id = ?', [id])
    : null;
  const priorTankSources = previousRun ? getDistillationRunTankSources(previousRun.id) : [];
  let tankSourcesToPersist = tankSources;
  if (previousRun && distillationRunNeedsChargeReturn(previousRun, run.status)) {
    if (!chargeReturn) throw new Error(DISTILLATION_CHARGE_RETURN_REQUIRED);
    const returnToSources = priorTankSources.length > 0
      && priorTankSources.every((row) => row.tankId === chargeReturn.destTankId);
    applyDistillationChargeReturn(previousRun, priorTankSources, chargeReturn);
    if (!returnToSources) tankSourcesToPersist = [];
  }
  const fermenterSourceForCharge = (() => {
    if (!isFermenterSourcedRun(runType) || !run.source_mash_batch_id || !run.source_fermenter_equipment_id) {
      return run.source_fermenter_equipment_id ?? null;
    }
    const resolved = findFermenterAssignmentForMashCharge(
      run.source_mash_batch_id,
      run.source_fermenter_equipment_id,
    );
    return resolved?.floor_equipment_id ?? run.source_fermenter_equipment_id;
  })();
  if (!planOnly) {
    assertStillUsableByName(run.still_name);
    if (
      isFermenterSourcedRun(runType)
      && fermenterSourceForCharge
      && !fermenterChargeSkipsCleaningGate(
        previousRun?.status,
        previousRun?.source_fermenter_equipment_id,
        fermenterSourceForCharge,
      )
    ) {
      assertEquipmentUsableForProduction(fermenterSourceForCharge, 'Fermenter');
    }
    if (isTankSourcedRun(runType)) {
      const tankIds = tankSources && tankSources.length > 0
        ? tankSources.map((source) => source.tankId)
        : run.source_holding_tank_equipment_id
          ? [run.source_holding_tank_equipment_id]
          : [];
      for (const tankId of tankIds) {
        if (tankId > 0) assertEquipmentUsableForProduction(tankId, 'Source tank');
      }
    }
  }
  if (isTankSourcedRun(runType) && runConsumesSource(run.status)) {
    const hasPull = (tankSources ?? []).some((source) => source.tankId > 0 && source.volumeGal > 0)
      || ((run.source_holding_tank_equipment_id ?? 0) > 0 && run.charge_volume_gal > 0);
    if (!hasPull) throw new Error(DISTILLATION_SOURCE_TANK_REQUIRED);
  }
  const stillCapacity = getStillCapacityByName(run.still_name);
  if (chargeExceedsStillCapacity(run.charge_volume_gal, stillCapacity)) {
    throw new Error(
      stillChargeCapacityMessage(run.charge_volume_gal, run.still_name, stillCapacity!),
    );
  }
  if (run.still_name.trim() && stillRunOccupiesEquipment(run.status)) {
    assertStillAvailableForCharge(run.still_name, id);
  }
  assertDistillationRunCompleteHasCuts(id, run.status);
  const stillageError = stillageSaveError({
    status: run.status,
    runType,
    volumeGal: run.stillage_volume_gal,
    discarded: Boolean(run.stillage_discarded),
    tankId: run.stillage_holding_tank_equipment_id,
  });
  if (stillageError) throw new Error(stillageError);
  const stillage = persistedStillage({
    status: run.status,
    runType,
    volumeGal: run.stillage_volume_gal,
    discarded: Boolean(run.stillage_discarded),
    tankId: run.stillage_holding_tank_equipment_id,
  });
  if (stillage.tankId && stillage.volumeGal && stillage.volumeGal > 0) {
    assertStillageFitsTank(stillage.tankId, stillage.volumeGal, id);
  }
  const runDate = eventDateWhenLeavingPlanned(previousRun?.status, run.status, run.run_date);
  clearOrphanDistillationGinRecipeIds();
  const ginRecipe = linkedGinRecipeForSave(runType, run.gin_recipe_id, run.gin_recipe_name);
  const primarySourceId = isTankSourcedRun(runType)
    ? (tankSources?.find((source) => source.tankId > 0 && source.volumeGal > 0)?.tankId
      ?? run.source_holding_tank_equipment_id)
    : null;
  const runForFermenterCharge = isFermenterSourcedRun(runType) && fermenterSourceForCharge
    ? { ...run, source_fermenter_equipment_id: fermenterSourceForCharge }
    : run;
  const fermenterSourceId = isFermenterSourcedRun(runType) ? fermenterSourceForCharge : null;
  const chargeSourceAlcoholVariance = chargeSourceAlcoholVarianceForSave(runType, run, tankSourcesToPersist);
  const commitNow = isTankSourcedRun(runType)
    && runConsumesSource(run.status)
    && (!previousRun?.charge_committed_at || previousRun.status === 'planned');
  const commitBundle = commitNow ? buildTankChargeCommitMeta(tankSourcesToPersist) : null;
  const commitMeta = commitBundle?.byTank;
  const chargeCommittedAt = commitBundle?.at ?? previousRun?.charge_committed_at ?? null;
  const chargeLiquidLabel = commitBundle?.runLabel ?? previousRun?.charge_liquid_label ?? '';
  let runId = id ?? 0;
  if (id) {
    runQuery(
      `UPDATE distillation_runs SET batch_number=?, run_type=?, source_mash_batch_id=?, source_fermenter_equipment_id=?, source_holding_tank_equipment_id=?, dest_holding_tank_equipment_id=?, still_name=?, run_date=?, charge_volume_gal=?, charge_abv=?, proof_spirit_gal=?, proof_spirit_abv=?, proof_water_gal=?, proof_place=?, stillage_volume_gal=?, stillage_discarded=?, stillage_holding_tank_equipment_id=?, status=?, assigned_user_id=?, assigned_user_name=?, notes=?, gin_recipe_id=?, gin_recipe_name=?, charge_source_alcohol_variance_gal=?, charge_committed_at=?, charge_liquid_label=? WHERE id=?`,
      [
        run.batch_number,
        runType,
        isFermenterSourcedRun(runType) ? run.source_mash_batch_id : null,
        fermenterSourceId,
        primarySourceId,
        null,
        run.still_name,
        runDate,
        run.charge_volume_gal,
        chargeAbvToStore,
        isTankSourcedRun(runType) ? run.proof_spirit_gal ?? null : null,
        isTankSourcedRun(runType) ? run.proof_spirit_abv ?? null : null,
        isTankSourcedRun(runType) ? run.proof_water_gal ?? 0 : 0,
        isTankSourcedRun(runType) ? run.proof_place ?? null : null,
        stillage.volumeGal,
        stillage.discarded,
        stillage.tankId,
        run.status,
        run.assigned_user_id,
        run.assigned_user_name ?? '',
        run.notes,
        ginRecipe.gin_recipe_id,
        ginRecipe.gin_recipe_name,
        chargeSourceAlcoholVariance,
        chargeCommittedAt,
        chargeLiquidLabel,
        id,
      ],
    );
  } else {
    runId = insertRow(
      `INSERT INTO distillation_runs (batch_number, run_type, source_mash_batch_id, source_fermenter_equipment_id, source_holding_tank_equipment_id, dest_holding_tank_equipment_id, still_name, run_date, charge_volume_gal, charge_abv, proof_spirit_gal, proof_spirit_abv, proof_water_gal, proof_place, stillage_volume_gal, stillage_discarded, stillage_holding_tank_equipment_id, status, assigned_user_id, assigned_user_name, notes, gin_recipe_id, gin_recipe_name, charge_source_alcohol_variance_gal, charge_committed_at, charge_liquid_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        run.batch_number,
        runType,
        isFermenterSourcedRun(runType) ? run.source_mash_batch_id : null,
        fermenterSourceId,
        primarySourceId,
        null,
        run.still_name,
        runDate,
        run.charge_volume_gal,
        chargeAbvToStore,
        isTankSourcedRun(runType) ? run.proof_spirit_gal ?? null : null,
        isTankSourcedRun(runType) ? run.proof_spirit_abv ?? null : null,
        isTankSourcedRun(runType) ? run.proof_water_gal ?? 0 : 0,
        isTankSourcedRun(runType) ? run.proof_place ?? null : null,
        stillage.volumeGal,
        stillage.discarded,
        stillage.tankId,
        run.status,
        run.assigned_user_id,
        run.assigned_user_name ?? '',
        run.notes,
        ginRecipe.gin_recipe_id,
        ginRecipe.gin_recipe_name,
        chargeSourceAlcoholVariance,
        chargeCommittedAt,
        chargeLiquidLabel,
      ],
    );
  }

  if (
    isFermenterSourcedRun(runType)
    && runForFermenterCharge.source_mash_batch_id
    && runForFermenterCharge.source_fermenter_equipment_id
  ) {
    completeFermentationsSelectedForDistillation();
  }
  applyFermenterChargeChanges(runForFermenterCharge, runType, runId, previousRun);
  if (
    id
    && previousRun
    && planOnly
    && !plannedRecordSkipsEquipmentStatus(previousRun.status)
  ) {
    releaseDistillationEquipmentForReturnToPlan({
      ...previousRun,
      still_name: previousRun.still_name || run.still_name,
      source_fermenter_equipment_id: previousRun.source_fermenter_equipment_id ?? run.source_fermenter_equipment_id,
      source_holding_tank_equipment_id: previousRun.source_holding_tank_equipment_id ?? run.source_holding_tank_equipment_id,
      dest_holding_tank_equipment_id: previousRun.dest_holding_tank_equipment_id ?? run.dest_holding_tank_equipment_id,
    }, id);
    if (run.still_name.trim() && run.still_name !== previousRun.still_name) {
      const movedStill = stillEquipmentByName(run.still_name);
      if (movedStill) releaseEquipmentWithoutCleaningHold(movedStill.id, false);
    }
    if (run.source_holding_tank_equipment_id && run.source_holding_tank_equipment_id !== previousRun.source_holding_tank_equipment_id) {
      releaseEquipmentWithoutCleaningHold(run.source_holding_tank_equipment_id, tankHasLiquid(run.source_holding_tank_equipment_id));
    }
    if (run.dest_holding_tank_equipment_id && run.dest_holding_tank_equipment_id !== previousRun.dest_holding_tank_equipment_id) {
      releaseEquipmentWithoutCleaningHold(run.dest_holding_tank_equipment_id, tankHasLiquid(run.dest_holding_tank_equipment_id));
    }
  }
  releaseStillAfterRunningRun(previousRun, run.still_name, run.status);

  if (runType === 'gin') {
    if (botanicals) persistRunBotanicals(runId, botanicals, run.batch_number);
  } else {
    releaseRunBotanicalInventory(runId);
  }
  persistDistillationTankSources(runId, runType, tankSourcesToPersist, commitMeta);
  recordDistillationCollectionLoss(runId);
  syncHoldingTankStatuses();
  syncFermenterAndStillStatuses();
  recordStatusDateLog({
    recordKind: 'distillation',
    recordId: runId,
    previousStatus: previousRun?.status,
    status: run.status,
    changedBy: run.assigned_user_name,
  });
  return runId;
}

function botanicalUsageByItemId(
  lines: GinBotanicalInput[],
): Map<number, number> {
  const map = new Map<number, number>();
  for (const line of activeGinBotanicals(lines)) {
    const itemId = inventoryItemIdForUsage('botanicals', line.name, line.inventory_item_id);
    const unit = getInventoryItemById(itemId).unit?.trim() || 'g';
    const qty = nutrientAmountInUnit(line.weight, line.weight_unit, unit);
    map.set(itemId, (map.get(itemId) ?? 0) + qty);
  }
  return map;
}

function applyGinBotanicalInventory(
  previous: GinBotanicalInput[],
  next: GinBotanicalInput[],
  batchNumber?: string,
): void {
  const source: InventoryAdjustSource = {
    kind: 'distillation',
    reference: batchNumber?.trim() ?? '',
    summary: 'Gin botanicals',
  };
  const prevMap = botanicalUsageByItemId(previous);
  const nextMap = botanicalUsageByItemId(next);
  const ids = new Set([...prevMap.keys(), ...nextMap.keys()]);
  for (const itemId of ids) {
    const delta = (prevMap.get(itemId) ?? 0) - (nextMap.get(itemId) ?? 0);
    applyInventoryDeltaByItemId(itemId, delta, source);
  }
}

function releaseRunBotanicalInventory(runId: number): void {
  const existing = getRunBotanicals(runId);
  if (existing.length === 0) return;
  const run = queryOne<{ batch_number: string }>(
    'SELECT batch_number FROM distillation_runs WHERE id = ?',
    [runId],
  );
  applyGinBotanicalInventory(existing, [], run?.batch_number);
  runQuery('DELETE FROM distillation_run_botanicals WHERE distillation_run_id = ?', [runId]);
}

function persistRunBotanicals(runId: number, botanicals: GinBotanicalInput[], batchNumber?: string): void {
  const lines = activeGinBotanicals(botanicals);
  const placeError = ginBotanicalPlaceError(lines);
  if (placeError) throw new Error(placeError);
  applyGinBotanicalInventory(getRunBotanicals(runId), lines, batchNumber);
  runQuery('DELETE FROM distillation_run_botanicals WHERE distillation_run_id = ?', [runId]);
  lines.forEach((line, index) => {
    const itemId = inventoryItemIdForUsage('botanicals', line.name, line.inventory_item_id);
    insertRow(
      `INSERT INTO distillation_run_botanicals
        (distillation_run_id, name, inventory_item_id, amount, weight, weight_unit, place, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [runId, line.name, itemId, line.amount, line.weight, line.weight_unit, line.place ?? null, index],
    );
  });
}

export function getRunBotanicals(runId?: number): DistillationRunBotanical[] {
  if (runId != null) {
    return queryAll<DistillationRunBotanical>(
      `SELECT * FROM distillation_run_botanicals WHERE distillation_run_id = ? ORDER BY sort_order, id`,
      [runId],
    );
  }
  return queryAll<DistillationRunBotanical>(
    'SELECT * FROM distillation_run_botanicals ORDER BY distillation_run_id, sort_order, id',
  );
}

export function getGinRecipes(): GinRecipe[] {
  const recipes = queryAll<Omit<GinRecipe, 'botanicals'>>('SELECT * FROM gin_recipes ORDER BY name COLLATE NOCASE');
  const lines = queryAll<GinRecipeBotanical>(
    'SELECT * FROM gin_recipe_botanicals ORDER BY sort_order, id',
  );
  const byRecipe = new Map<number, GinRecipeBotanical[]>();
  for (const line of lines) {
    const bucket = byRecipe.get(line.gin_recipe_id) ?? [];
    bucket.push(line);
    byRecipe.set(line.gin_recipe_id, bucket);
  }
  return recipes.map((recipe) => ({
    ...recipe,
    botanicals: byRecipe.get(recipe.id) ?? [],
  }));
}

export function saveGinRecipe(
  recipe: {
    name: string;
    notes: string;
    assigned_user_id?: number | null;
    assigned_user_name?: string | null;
  },
  id: number | undefined,
  botanicals: GinBotanicalInput[],
): number {
  const __remote = forwardProductionMutation('saveGinRecipe', [recipe, id, botanicals]);
  if (__remote.forwarded) return __remote.value as never;

  const name = recipe.name.trim();
  if (!name) throw new Error('Enter a name for the gin recipe.');
  const lines = activeGinBotanicals(botanicals);
  if (lines.length === 0) {
    throw new Error('Add at least one botanical with a weight.');
  }
  const placeError = ginBotanicalPlaceError(lines);
  if (placeError) throw new Error(placeError);
  const named = queryOne<{ id: number }>(
    'SELECT id FROM gin_recipes WHERE name = ? COLLATE NOCASE AND (? IS NULL OR id != ?)',
    [name, id ?? null, id ?? 0],
  );
  if (named) throw new Error(`A gin recipe named "${name}" already exists.`);
  const notes = recipe.notes.trim();
  let recipeId = id ?? 0;
  const assignedUserId = recipe.assigned_user_id ?? null;
  const assignedUserName = recipe.assigned_user_name ?? '';
  if (id) {
    runQuery(
      `UPDATE gin_recipes SET name=?, notes=?, assigned_user_id=?, assigned_user_name=?, updated_at=datetime('now') WHERE id=?`,
      [name, notes, assignedUserId, assignedUserName, id],
    );
  } else {
    recipeId = insertRow(
      'INSERT INTO gin_recipes (name, notes, assigned_user_id, assigned_user_name) VALUES (?, ?, ?, ?)',
      [name, notes, assignedUserId, assignedUserName],
    );
  }
  runQuery('DELETE FROM gin_recipe_botanicals WHERE gin_recipe_id = ?', [recipeId]);
  lines.forEach((line, index) => {
    insertRow(
      `INSERT INTO gin_recipe_botanicals
        (gin_recipe_id, name, amount, weight, weight_unit, place, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [recipeId, line.name, line.amount, line.weight, normalizeBotanicalWeightUnit(line.weight_unit), line.place ?? null, index],
    );
  });
  return recipeId;
}

export function deleteGinRecipe(id: number): void {
  const __remote = forwardProductionMutation('deleteGinRecipe', [id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('UPDATE distillation_runs SET gin_recipe_id = NULL WHERE gin_recipe_id = ?', [id]);
  runQuery('DELETE FROM gin_recipe_botanicals WHERE gin_recipe_id = ?', [id]);
  runQuery('DELETE FROM gin_recipes WHERE id = ?', [id]);
}

export function deleteDistillationRun(id: number, chargeReturn?: DistillationChargeReturnInput): void {
  const __remote = forwardProductionMutation('deleteDistillationRun', [id, chargeReturn]);
  if (__remote.forwarded) return __remote.value as never;

  const run = queryOne<DistillationRun>('SELECT * FROM distillation_runs WHERE id = ?', [id]);
  if (run && distillationTankChargeCommitted(run)) {
    if (!chargeReturn) throw new Error(DISTILLATION_CHARGE_RETURN_REQUIRED);
    applyDistillationChargeReturn(run, getDistillationRunTankSources(run.id), chargeReturn);
  }
  if (run && distillationRunActivelyChargesFermenter(run.status)) {
    revertFermenterChargeFromRun(run);
  }
  if (run && stillRunOccupiesEquipment(run.status)) {
    releaseStillAfterRunningRun(run, '', 'complete');
  }
  releaseRunBotanicalInventory(id);
  // SQLite memory runs with foreign_keys OFF, so ON DELETE CASCADE never fires.
  runQuery('DELETE FROM distillation_cuts WHERE distillation_run_id = ?', [id]);
  runQuery('DELETE FROM distillation_run_tank_sources WHERE distillation_run_id = ?', [id]);
  runQuery('UPDATE barrels SET source_run_id = NULL WHERE source_run_id = ?', [id]);
  runQuery('UPDATE bottling_runs SET source_run_id = NULL WHERE source_run_id = ?', [id]);
  deleteStatusDateLog('distillation', id);
  runQuery('DELETE FROM distillation_runs WHERE id = ?', [id]);
  syncHoldingTankStatuses();
  syncFermenterAndStillStatuses();
}

export function getDistillationCuts(runId: number): DistillationCutView[] {
  return queryAll(
    `SELECT c.*, fe.name as holding_tank_name
     FROM distillation_cuts c
     LEFT JOIN floor_equipment fe ON fe.id = c.holding_tank_equipment_id
     WHERE c.distillation_run_id = ?
     ORDER BY c.start_time`,
    [runId],
  );
}

export function saveDistillationCut(cut: Omit<DistillationCut, 'id'>, id?: number): void {
  const __remote = forwardProductionMutation('saveDistillationCut', [cut, id]);
  if (__remote.forwarded) return __remote.value as never;

  assertEnteredAbv(cut.abv, 'Cut ABV');
  const run = queryOne<{ status: string }>(
    'SELECT status FROM distillation_runs WHERE id = ?',
    [cut.distillation_run_id],
  );
  if (run && !distillationRunAllowsCutChanges(run.status)) {
    throw new Error(
      run.status === 'complete'
        ? 'Cannot add or change cuts on a completed distillation run. Only an owner may edit cuts after a run is complete.'
        : 'Cuts cannot be recorded while this distillation is still planned.',
    );
  }
  if (cut.cut_type === 'heads') {
    const existingHeads = queryOne<{ id: number }>(
      `SELECT id FROM distillation_cuts
       WHERE distillation_run_id = ? AND cut_type = 'heads' AND (? IS NULL OR id != ?)`,
      [cut.distillation_run_id, id ?? null, id ?? 0],
    );
    if (existingHeads) {
      throw new Error('Heads can only be recorded once per run.');
    }
  }
  if (cut.holding_tank_equipment_id != null && cut.volume_gal > 0) {
    const runType = queryOne<{ run_type: string }>(
      'SELECT run_type FROM distillation_runs WHERE id = ?',
      [cut.distillation_run_id],
    )?.run_type;
    const spiritRunHolding = isSpiritStyleRun(runType)
      && cut.cut_type !== 'heads'
      && isSpiritRunCutHoldingTank(cut.holding_tank_equipment_id);
    if (!isCollectionVesselEquipmentId(cut.holding_tank_equipment_id) && !spiritRunHolding) {
      throw new Error('Distillation cuts must be collected into a collection vessel (or leave heads empty to discard).');
    }
    if (!plannedRecordSkipsEquipmentStatus(run?.status)) {
      assertEquipmentUsableForProduction(
        cut.holding_tank_equipment_id,
        spiritRunHolding ? 'High wines storage tank' : 'Collection vessel',
      );
    }
    if (
      isCollectionVesselEquipmentId(cut.holding_tank_equipment_id)
      && !collectionVesselAcceptsCutType(cut.holding_tank_equipment_id, cut.cut_type, id)
    ) {
      const stored = getCollectionVesselStoredCutType(cut.holding_tank_equipment_id, id);
      throw new Error(
        stored
          ? collectionVesselCutMixMessage(stored, cut.cut_type)
          : `This collection vessel cannot accept ${cut.cut_type} cuts.`,
      );
    }
  }
  if (id) {
    runQuery(
      `UPDATE distillation_cuts SET cut_type=?, holding_tank_equipment_id=?, start_time=?, end_time=?, volume_gal=?, abv=?, notes=? WHERE id=?`,
      [
        cut.cut_type,
        cut.holding_tank_equipment_id,
        cut.start_time,
        cut.end_time,
        cut.volume_gal,
        cut.abv,
        cut.notes,
        id,
      ],
    );
  } else {
    insertRow(
      `INSERT INTO distillation_cuts (distillation_run_id, cut_type, holding_tank_equipment_id, start_time, end_time, volume_gal, abv, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cut.distillation_run_id,
        cut.cut_type,
        cut.holding_tank_equipment_id,
        cut.start_time,
        cut.end_time,
        cut.volume_gal,
        cut.abv,
        cut.notes,
      ],
    );
  }
  syncHoldingTankStatuses();
  recordDistillationCollectionLoss(cut.distillation_run_id);
}

export function deleteDistillationCut(id: number): void {
  const __remote = forwardProductionMutation('deleteDistillationCut', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const cut = queryOne<{ distillation_run_id: number }>(
    'SELECT distillation_run_id FROM distillation_cuts WHERE id = ?',
    [id],
  );
  if (cut) {
    const run = queryOne<{ status: string }>(
      'SELECT status FROM distillation_runs WHERE id = ?',
      [cut.distillation_run_id],
    );
    if (run && !distillationRunAllowsCutChanges(run.status)) {
      throw new Error(
        run.status === 'complete'
          ? 'Cannot add or change cuts on a completed distillation run. Only an owner may edit cuts after a run is complete.'
          : 'Cuts cannot be recorded while this distillation is still planned.',
      );
    }
  }
  runQuery('DELETE FROM distillation_cuts WHERE id = ?', [id]);
  if (cut) recordDistillationCollectionLoss(cut.distillation_run_id);
  syncHoldingTankStatuses();
}

// ── Barrels ────────────────────────────────────────────────

export function getWarehouseLocations(): WarehouseLocation[] {
  return queryAll<WarehouseLocation>(
    'SELECT * FROM warehouse_locations ORDER BY name COLLATE NOCASE',
  );
}

export function saveWarehouseLocation(name: string, options?: { rejectDuplicate?: boolean }): WarehouseLocation {
  const __remote = forwardProductionMutation('saveWarehouseLocation', [name, options]);
  if (__remote.forwarded) return __remote.value as never;

  const error = warehouseLocationNameError(name);
  if (error) throw new Error(error);
  const normalized = normalizeWarehouseLocationName(name);
  const existing = queryOne<WarehouseLocation>(
    'SELECT * FROM warehouse_locations WHERE name = ? COLLATE NOCASE',
    [normalized],
  );
  if (existing) {
    if (options?.rejectDuplicate) {
      throw new Error(`${existing.name} is already a warehouse location.`);
    }
    return existing;
  }
  const id = insertRow(
    'INSERT INTO warehouse_locations (name) VALUES (?)',
    [normalized],
  );
  return queryOne<WarehouseLocation>('SELECT * FROM warehouse_locations WHERE id = ?', [id])!;
}

export function deleteWarehouseLocation(id: number): void {
  const __remote = forwardProductionMutation('deleteWarehouseLocation', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const location = queryOne<WarehouseLocation>(
    'SELECT * FROM warehouse_locations WHERE id = ?',
    [id],
  );
  if (!location) return;
  const inUse = queryOne<{ count: number }>(
    `SELECT COUNT(*) as count FROM barrels
     WHERE TRIM(warehouse_location) != ''
       AND warehouse_location = ? COLLATE NOCASE`,
    [location.name],
  );
  if ((inUse?.count ?? 0) > 0) {
    throw new Error(`${location.name} still has barrels. Move them before removing this location.`);
  }
  runQuery('DELETE FROM warehouse_locations WHERE id = ?', [id]);
}

export function getBarrels(): Barrel[] {
  return queryAll<Barrel>(
    'SELECT * FROM barrels ORDER BY fill_date DESC',
  );
}

/** Aging barrels with spirit available for barrel blend recipes and production pulls. */
export function getBarrelsForBlend(): Barrel[] {
  return sortBarrelsForBlendPicker(
    getBarrels().filter((b) => b.status === 'aging' && b.current_volume_gal > 0),
  );
}

/** Barrels eligible to show in the solera-top picker (capacity checked again at produce). */
export function getBarrelsForSoleraRefill(): Barrel[] {
  return sortBarrelsForBlendPicker(
    getBarrels().filter((b) => b.status !== 'dumped'),
  );
}

function applyBarrelSoleraReturns(
  returns: readonly BarrelSoleraReturn[],
  batchNumber: string,
  pulledSpiritAverageFillDate: string | null,
): void {
  for (const row of returns) {
    if (!(row.barrel_id > 0) || !(row.volume_gal > 0)) continue;
    const barrel = queryOne<{
      barrel_number: string;
      capacity_gal: number;
      current_volume_gal: number;
      initial_abv: number;
      status: string;
      fill_date: string;
    }>(
      'SELECT barrel_number, capacity_gal, current_volume_gal, initial_abv, status, fill_date FROM barrels WHERE id = ?',
      [row.barrel_id],
    );
    if (!barrel) {
      throw new Error(`Solera barrel #${row.barrel_id} was not found.`);
    }
    const headspace = barrel.capacity_gal - barrel.current_volume_gal;
    if (row.volume_gal > headspace + 0.02) {
      throw new Error(
        `Only ${headspace.toFixed(1)} gal headspace in ${barrel.barrel_number}, but ${row.volume_gal.toFixed(1)} gal was set aside for solera.`,
      );
    }
    const nextVol = barrel.current_volume_gal + row.volume_gal;
    const nextAbv = barrel.current_volume_gal <= 0.01
      ? row.abv
      : (
        (barrel.current_volume_gal * barrel.initial_abv + row.volume_gal * row.abv) / nextVol
      );
    const nextFillDate = barrelFillDateAfterSoleraTop(
      barrel.current_volume_gal,
      barrel.fill_date,
      row.volume_gal,
      pulledSpiritAverageFillDate,
    );
    runQuery(
      'UPDATE barrels SET current_volume_gal = ?, initial_abv = ?, status = ?, fill_date = ? WHERE id = ?',
      [nextVol, nextAbv, 'aging', nextFillDate, row.barrel_id],
    );
    insertRow(
      `INSERT INTO barrel_fills (barrel_id, source_holding_tank_equipment_id, volume_gal, abv, fill_date, notes, created_at)
       VALUES (?, NULL, ?, ?, date('now'), ?, datetime('now'))`,
      [row.barrel_id, row.volume_gal, row.abv, `Solera top from blend ${batchNumber}`],
    );
  }
}

function reverseBarrelSoleraReturns(returns: readonly BarrelSoleraReturn[]): void {
  for (const row of returns) {
    if (!(row.barrel_id > 0) || !(row.volume_gal > 0)) continue;
    const barrel = queryOne<{ current_volume_gal: number }>(
      'SELECT current_volume_gal FROM barrels WHERE id = ?',
      [row.barrel_id],
    );
    if (!barrel) continue;
    const nextVol = Math.max(0, barrel.current_volume_gal - row.volume_gal);
    const nextStatus = nextVol > 0.01 ? 'aging' : 'empty';
    runQuery(
      nextStatus === 'empty'
        ? 'UPDATE barrels SET current_volume_gal = ?, initial_abv = 0, status = ?, fill_date = ? WHERE id = ?'
        : 'UPDATE barrels SET current_volume_gal = ?, status = ? WHERE id = ?',
      nextStatus === 'empty'
        ? [nextVol, nextStatus, barrelFillDateWhenEmptied(), row.barrel_id]
        : [nextVol, nextStatus, row.barrel_id],
    );
  }
}

function recordManualBarrelFill(
  barrelId: number,
  volumeGal: number,
  abv: number,
  fillDate: string,
): void {
  if (!(volumeGal > 0)) return;
  insertRow(
    `INSERT INTO barrel_fills (barrel_id, source_holding_tank_equipment_id, volume_gal, abv, fill_date, notes, created_at)
     VALUES (?, NULL, ?, ?, ?, ?, datetime('now'))`,
    [barrelId, volumeGal, abv, fillDate, 'Manual fill (no source tank)'],
  );
}

export function saveBarrel(barrel: Omit<Barrel, 'id' | 'created_at'>, id?: number): number | void {
  const __remote = forwardProductionMutation('saveBarrel', [barrel, id]);
  if (__remote.forwarded) return __remote.value as never;

  assertEnteredAbv(barrel.initial_abv, 'Initial ABV');
  const warehouse_location = normalizeWarehouseLocationName(barrel.warehouse_location);
  if (warehouse_location) saveWarehouseLocation(warehouse_location);
  const previous = id
    ? queryOne<{
      status: string;
      initial_abv: number;
      source_holding_tank_equipment_id: number | null;
      source_run_id: number | null;
    }>(
      'SELECT status, initial_abv, source_holding_tank_equipment_id, source_run_id FROM barrels WHERE id = ?',
      [id],
    )
    : undefined;
  let barrelToSave = barrel;
  if (id && (previous?.source_holding_tank_equipment_id || previous?.source_run_id)) {
    barrelToSave = { ...barrel, initial_abv: previous.initial_abv };
  }
  let savedId = id ?? 0;
  if (id) {
    runQuery(
      `UPDATE barrels SET barrel_number=?, wood_type=?, capacity_gal=?, fill_date=?, spirit_type=?, source_run_id=?, source_holding_tank_equipment_id=?, initial_abv=?, current_volume_gal=?, warehouse_location=?, status=?, notes=? WHERE id=?`,
      [
        barrelToSave.barrel_number,
        barrelToSave.wood_type,
        barrelToSave.capacity_gal,
        barrelToSave.fill_date,
        barrelToSave.spirit_type,
        barrelToSave.source_run_id,
        barrelToSave.source_holding_tank_equipment_id,
        barrelToSave.initial_abv,
        barrelToSave.current_volume_gal,
        warehouse_location,
        barrelToSave.status,
        barrelToSave.notes,
        id,
      ],
    );
    savedId = id;
  } else {
    deductOneBarrelFromInventory(barrelToSave.barrel_number);
    savedId = insertRow(
      `INSERT INTO barrels (barrel_number, wood_type, capacity_gal, fill_date, spirit_type, source_run_id, source_holding_tank_equipment_id, initial_abv, current_volume_gal, warehouse_location, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        barrelToSave.barrel_number,
        barrelToSave.wood_type,
        barrelToSave.capacity_gal,
        barrelToSave.fill_date,
        barrelToSave.spirit_type,
        barrelToSave.source_run_id,
        barrelToSave.source_holding_tank_equipment_id,
        barrelToSave.initial_abv,
        barrelToSave.current_volume_gal,
        warehouse_location,
        barrelToSave.status,
        barrelToSave.notes,
      ],
    );
    if (!barrelToSave.source_holding_tank_equipment_id && barrelToSave.current_volume_gal > 0) {
      recordManualBarrelFill(
        savedId,
        barrelToSave.current_volume_gal,
        barrelToSave.initial_abv,
        barrelToSave.fill_date,
      );
    }
  }
  recordStatusDateLog({
    recordKind: 'barrel',
    recordId: savedId,
    previousStatus: previous?.status,
    status: barrelToSave.status,
  });
  return id ? undefined : savedId;
}

/** Register a new barrel and transfer the initial fill from a holding tank (ledger + barrel_fills). */
export function createBarrelFromHoldingTank(
  barrel: Omit<Barrel, 'id' | 'created_at' | 'current_volume_gal' | 'initial_abv'>,
  sourceHoldingTankEquipmentId: number,
  volumeGal: number,
): number {
  const __remote = forwardProductionMutation('createBarrelFromHoldingTank', [barrel, sourceHoldingTankEquipmentId, volumeGal]);
  if (__remote.forwarded) return __remote.value as never;

  if (!(volumeGal > 0)) throw new Error('Initial fill volume must be greater than zero.');
  const id = saveBarrel({
    ...barrel,
    source_holding_tank_equipment_id: sourceHoldingTankEquipmentId,
    source_run_id: null,
    current_volume_gal: 0,
    initial_abv: 0,
  }) as number;
  fillBarrelFromHoldingTank({
    barrelId: id,
    sourceHoldingTankEquipmentId,
    volumeGal,
    fillDate: barrel.fill_date,
    spiritType: barrel.spirit_type,
  });
  return id;
}

export function deleteBarrel(id: number): void {
  const __remote = forwardProductionMutation('deleteBarrel', [id]);
  if (__remote.forwarded) return __remote.value as never;

  deleteStatusDateLog('barrel', id);
  runQuery('DELETE FROM barrels WHERE id = ?', [id]);
}

export function getBarrelFills(barrelId: number): BarrelFill[] {
  return queryAll<BarrelFill>(
    'SELECT * FROM barrel_fills WHERE barrel_id = ? ORDER BY fill_date DESC, id DESC',
    [barrelId],
  );
}

export interface FillBarrelFromTankInput {
  barrelId: number;
  sourceHoldingTankEquipmentId: number;
  volumeGal: number;
  fillDate: string;
  spiritType?: string;
  notes?: string;
}

/** Transfer spirit from a holding tank into a barrel; deducts from tank ledger. */
export function fillBarrelFromHoldingTank(input: FillBarrelFromTankInput): void {
  const __remote = forwardProductionMutation('fillBarrelFromHoldingTank', [input]);
  if (__remote.forwarded) return __remote.value as never;

  const barrel = queryOne<Barrel>('SELECT * FROM barrels WHERE id = ?', [input.barrelId]);
  if (!barrel) throw new Error('Barrel not found.');
  if (barrel.status === 'dumped') throw new Error('Cannot fill a dumped barrel.');
  if (!(input.volumeGal > 0)) throw new Error('Fill volume must be greater than zero.');

  const tank = queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment WHERE id = ? AND equipment_type IN ('holding_tank', 'collection_vessel')`,
    [input.sourceHoldingTankEquipmentId],
  );
  if (!tank) throw new Error('Holding tank not found.');

  const available = getHoldingTankContents(input.sourceHoldingTankEquipmentId);
  if (input.volumeGal > available.volume_gal + 0.01) {
    throw new Error(
      `Only ${available.volume_gal.toFixed(1)} gal available in ${tank.name}; requested ${input.volumeGal.toFixed(1)} gal.`,
    );
  }

  const headroom = barrel.capacity_gal - barrel.current_volume_gal;
  if (input.volumeGal > headroom + 0.01) {
    throw new Error(
      `Barrel ${barrel.barrel_number} has ${headroom.toFixed(1)} gal headroom (${barrel.capacity_gal} gal capacity).`,
    );
  }

  const fillAbv = available.abv;
  const newVolume = Math.round((barrel.current_volume_gal + input.volumeGal) * 1000) / 1000;
  const wasEmpty = barrel.current_volume_gal <= 0.01;
  let newAbv = fillAbv;
  if (!wasEmpty && newVolume > 0) {
    newAbv = ((barrel.current_volume_gal * barrel.initial_abv) + (input.volumeGal * fillAbv)) / newVolume;
    newAbv = Math.round(newAbv * 1000) / 1000;
  }

  insertRow(
    `INSERT INTO barrel_fills (barrel_id, source_holding_tank_equipment_id, volume_gal, abv, fill_date, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    [
      input.barrelId,
      input.sourceHoldingTankEquipmentId,
      input.volumeGal,
      fillAbv,
      input.fillDate,
      input.notes?.trim() ?? '',
    ],
  );

  const spiritType = input.spiritType?.trim() || barrel.spirit_type;
  const fillDate = wasEmpty ? input.fillDate : barrel.fill_date;
  const notes = input.notes?.trim()
    ? `${barrel.notes ? `${barrel.notes}\n` : ''}${input.notes.trim()}`
    : barrel.notes;

  runQuery(
    `UPDATE barrels SET
      current_volume_gal = ?,
      initial_abv = ?,
      status = 'aging',
      fill_date = ?,
      spirit_type = ?,
      notes = ?,
      source_holding_tank_equipment_id = COALESCE(source_holding_tank_equipment_id, ?)
     WHERE id = ?`,
    [
      newVolume,
      newAbv,
      fillDate,
      spiritType,
      notes,
      input.sourceHoldingTankEquipmentId,
      input.barrelId,
    ],
  );

  syncHoldingTankStatuses();
}

// ── Bottling ───────────────────────────────────────────────

function attachBottlingRunLines(runs: BottlingRun[]): BottlingRunView[] {
  const allLines = queryAll<BottlingRunLine>(
    'SELECT * FROM bottling_run_lines ORDER BY sort_order, id',
  );
  const linesByRun = new Map<number, BottlingRunLine[]>();
  for (const line of allLines) {
    const bucket = linesByRun.get(line.bottling_run_id) ?? [];
    bucket.push(normalizeBottlingRunLine(line));
    linesByRun.set(line.bottling_run_id, bucket);
  }
  const allReturns = queryAll<BottlingRunReturn>(
    'SELECT * FROM bottling_run_returns ORDER BY sort_order, id',
  );
  const returnsByRun = new Map<number, BottlingRunReturn[]>();
  for (const line of allReturns) {
    const bucket = returnsByRun.get(line.bottling_run_id) ?? [];
    bucket.push(line);
    returnsByRun.set(line.bottling_run_id, bucket);
  }
  const allEquipment = queryAll<{ bottling_run_id: number; floor_equipment_id: number }>(
    'SELECT bottling_run_id, floor_equipment_id FROM bottling_run_equipment ORDER BY sort_order, id',
  );
  const equipmentByRun = new Map<number, number[]>();
  for (const row of allEquipment) {
    const bucket = equipmentByRun.get(row.bottling_run_id) ?? [];
    bucket.push(row.floor_equipment_id);
    equipmentByRun.set(row.bottling_run_id, bucket);
  }
  return runs.map((run) => {
    const stored = linesByRun.get(run.id);
    const storedReturns = returnsByRun.get(run.id) ?? [];
    const returns = storedReturns.length > 0
      ? storedReturns
      : (run.return_holding_tank_equipment_id && (run.return_volume_gal ?? 0) > 0
        ? [{
          id: 0,
          bottling_run_id: run.id,
          holding_tank_equipment_id: run.return_holding_tank_equipment_id,
          volume_gal: run.return_volume_gal ?? 0,
          sort_order: 0,
        }]
        : []);
    const equipment_ids = equipmentByRun.get(run.id) ?? [];
    if (stored && stored.length > 0) {
      return { ...run, lines: stored, returns, equipment_ids };
    }
    if (run.bottle_count > 0) {
      return {
        ...run,
        returns,
        equipment_ids,
        lines: [{
          id: 0,
          bottling_run_id: run.id,
          packaging_bottle: run.packaging_bottle,
          packaging_label: '',
          packaging_bottle_item_id: null,
          packaging_label_item_id: null,
          bottle_size_ml: run.bottle_size_ml,
          bottle_count: run.bottle_count,
          sort_order: 0,
        }],
      };
    }
    return { ...run, lines: [], returns, equipment_ids };
  });
}

function getBottlingRunEquipmentIds(runId: number): number[] {
  return queryAll<{ floor_equipment_id: number }>(
    'SELECT floor_equipment_id FROM bottling_run_equipment WHERE bottling_run_id = ? ORDER BY sort_order, id',
    [runId],
  ).map((row) => row.floor_equipment_id);
}

function persistBottlingRunEquipment(runId: number, equipmentIds: number[]): void {
  runQuery('DELETE FROM bottling_run_equipment WHERE bottling_run_id = ?', [runId]);
  equipmentIds.forEach((equipmentId, index) => {
    insertRow(
      'INSERT INTO bottling_run_equipment (bottling_run_id, floor_equipment_id, sort_order) VALUES (?, ?, ?)',
      [runId, equipmentId, index],
    );
  });
}

function markEquipmentDirtyAfterBottling(equipmentId: number, batchNumber: string): void {
  const eq = queryOne<FloorEquipment>('SELECT status FROM floor_equipment WHERE id = ?', [equipmentId]);
  if (!eq || eq.status === 'offline' || eq.status === 'cleaning') return;
  runQuery(`UPDATE floor_equipment SET status='cleaning' WHERE id=?`, [equipmentId]);
  appendEquipmentMaintenanceLog({
    floor_equipment_id: equipmentId,
    event_type: 'needs_cleaning',
    notes: `Used during bottling ${batchNumber.trim() || 'run'}.`,
  });
}

function persistBottlingRunReturns(
  runId: number,
  returns: { tankId: number; gallons: number }[],
): void {
  runQuery('DELETE FROM bottling_run_returns WHERE bottling_run_id = ?', [runId]);
  returns.forEach((line, index) => {
    if (line.gallons <= 0 || !line.tankId) return;
    insertRow(
      `INSERT INTO bottling_run_returns (bottling_run_id, holding_tank_equipment_id, volume_gal, sort_order)
       VALUES (?, ?, ?, ?)`,
      [runId, line.tankId, line.gallons, index],
    );
  });
}

function persistBottlingRunLines(runId: number, lines: BottlingRunLineInput[]): void {
  runQuery('DELETE FROM bottling_run_lines WHERE bottling_run_id = ?', [runId]);
  lines.forEach((line, index) => {
    if (line.bottle_count <= 0 || line.bottle_size_ml <= 0) return;
    const { bottleId, labelId } = resolveBottlingLineItemIds(line);
    insertRow(
      `INSERT INTO bottling_run_lines (
        bottling_run_id, packaging_bottle, packaging_label,
        packaging_bottle_item_id, packaging_label_item_id,
        bottle_size_ml, bottle_count, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        line.packaging_bottle,
        line.packaging_label?.trim() ?? '',
        bottleId,
        labelId,
        line.bottle_size_ml,
        line.bottle_count,
        index,
      ],
    );
  });
}

export function getBottlingRuns(): BottlingRunView[] {
  const runs = queryAll<BottlingRun>(
    'SELECT * FROM bottling_runs ORDER BY bottling_date DESC',
  );
  return attachBottlingRunLines(runs);
}

export function getBottlingRunLines(bottlingRunId: number): BottlingRunLine[] {
  return queryAll<BottlingRunLine>(
    'SELECT * FROM bottling_run_lines WHERE bottling_run_id = ? ORDER BY sort_order, id',
    [bottlingRunId],
  );
}

function restoreBarrelVolumeAfterBottling(barrelId: number, restoreGal: number): void {
  if (restoreGal <= 0.001) return;
  const barrel = queryOne<{ current_volume_gal: number }>(
    'SELECT current_volume_gal FROM barrels WHERE id = ?',
    [barrelId],
  );
  if (!barrel) throw new Error('Barrel not found.');
  const volume = barrelVolumeAfterRestore(barrel.current_volume_gal, restoreGal);
  runQuery(
    'UPDATE barrels SET current_volume_gal = ?, status = ? WHERE id = ?',
    [volume, barrelStatusAfterVolume(volume), barrelId],
  );
}

function deductBarrelVolumeForBottling(barrelId: number, drawGal: number): void {
  if (drawGal <= 0.001) return;
  const barrel = queryOne<{ current_volume_gal: number; barrel_number: string }>(
    'SELECT current_volume_gal, barrel_number FROM barrels WHERE id = ?',
    [barrelId],
  );
  if (!barrel) throw new Error('Barrel not found.');
  const volume = barrelVolumeAfterDraw(barrel.current_volume_gal, drawGal);
  if (volume < -0.01) {
    throw new Error(
      `Only ${barrel.current_volume_gal.toFixed(1)} gal available in ${barrel.barrel_number}, but the run bottles ${drawGal.toFixed(1)} gal.`,
    );
  }
  const nextVolume = Math.max(0, volume);
  const nextStatus = barrelStatusAfterVolume(nextVolume);
  runQuery(
    nextStatus === 'empty'
      ? 'UPDATE barrels SET current_volume_gal = ?, initial_abv = 0, status = ?, fill_date = ? WHERE id = ?'
      : 'UPDATE barrels SET current_volume_gal = ?, status = ? WHERE id = ?',
    nextStatus === 'empty'
      ? [nextVolume, nextStatus, barrelFillDateWhenEmptied(), barrelId]
      : [nextVolume, nextStatus, barrelId],
  );
}

function syncBarrelBottlingVolumes(input: {
  previousBarrelId: number | null;
  previousDrawGal: number;
  nextBarrelId: number | null;
  nextDrawGal: number;
}): void {
  if (input.previousBarrelId && input.previousDrawGal > 0.001) {
    restoreBarrelVolumeAfterBottling(input.previousBarrelId, input.previousDrawGal);
  }
  if (input.nextBarrelId && input.nextDrawGal > 0.001) {
    deductBarrelVolumeForBottling(input.nextBarrelId, input.nextDrawGal);
  }
}

function positiveOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function saveBottlingRun(
  run: Omit<BottlingRun, 'id' | 'created_at'> & { returns?: BottlingRunReturnInput[]; equipment_ids?: number[] },
  lines: BottlingRunLineInput[],
  id?: number,
): void {
  const __remote = forwardProductionMutation('saveBottlingRun', [run, lines, id]);
  if (__remote.forwarded) return __remote.value as never;

  assertEnteredAbv(run.final_abv, 'Final ABV');
  const status = normalizeBottlingStatus(run.status);
  const previous = id
    ? queryOne<BottlingRun>('SELECT * FROM bottling_runs WHERE id = ?', [id])
    : null;
  const previousStatus = previous ? normalizeBottlingStatus(previous.status) : null;
  const activeLines = lines.filter((line) => line.bottle_count > 0 && line.bottle_size_ml > 0);
  const previousLines = id && previousStatus !== 'planned'
    ? getBottlingRunLines(id)
    : [];
  const fromTank = run.source_holding_tank_equipment_id != null;
  const sourceBarrelId = fromTank ? null : run.source_barrel_id;
  const sourceTankId = fromTank ? run.source_holding_tank_equipment_id : null;
  const fromBarrel = Boolean(sourceBarrelId);
  const previousBottledGal = previous
    ? (previous.bottled_volume_gal ?? bottledVolumeFromBottlingLines(previousLines) ?? 0)
    : 0;
  const previousDrawGal = barrelBottlingDrawGal(previous?.status ?? null, previousBottledGal);
  if (sourceTankId && status !== 'planned') {
    assertEquipmentUsableForProduction(sourceTankId, 'Source tank');
  }
  if (sourceTankId && status !== 'planned') {
    const other = queryOne<{ batch_number: string }>(
      `SELECT batch_number FROM bottling_runs
       WHERE source_holding_tank_equipment_id = ?
         AND status = 'running'
         AND (? IS NULL OR id != ?)`,
      [sourceTankId, id ?? null, id ?? -1],
    );
    if (other) {
      throw new Error(
        `${other.batch_number} is already bottling from this tank. Add bottles on that run, or finish it first.`,
      );
    }
  }
  const totalCount = activeLines.reduce((sum, line) => sum + line.bottle_count, 0);
  const equipmentIds = uniqueEquipmentIds(run.equipment_ids).filter((eqId) => eqId !== sourceTankId);
  const previousEquipmentIds = id ? getBottlingRunEquipmentIds(id) : [];
  const equipmentUse = {
    selectedIds: equipmentIds,
    previousIds: previousEquipmentIds,
    previousUsed: previousStatus != null && previousStatus !== 'planned',
    nowUsed: status !== 'planned',
  };
  const equipmentToMarkDirty = bottlingEquipmentToMarkDirty({
    selectedIds: equipmentIds,
    previousIds: previousEquipmentIds,
    status,
    previousStatus: previous?.status ?? null,
  });
  const newlySelectedEquipment = equipmentIds.filter((id) => !previousEquipmentIds.includes(id));
  for (const eqId of equipmentIds) {
    const eq = queryOne<FloorEquipment>('SELECT * FROM floor_equipment WHERE id = ?', [eqId]);
    if (!eq) throw new Error('Bottling equipment not found.');
    if (!isBottlingEquipmentType(eq.equipment_type) && !previousEquipmentIds.includes(eqId)) {
      throw new Error(`${eq.name} is a tank, fermenter, or still. Pick it as the Spirit Source instead.`);
    }
  }
  if (status !== 'planned') {
    for (const eqId of newlySelectedEquipment) {
      assertEquipmentUsableForProduction(eqId, 'Bottling equipment');
    }
  }
  if (!fromTank && status !== 'planned' && !sourceBarrelId) {
    throw new Error('Select the barrel to bottle from.');
  }
  let bottledVolumeGal = totalCount > 0
    ? activeLines.reduce((sum, line) => sum + mlToGallons(line.bottle_count * line.bottle_size_ml), 0)
    : null;
  let sourceVolumeGal: number | null = null;
  let sourceAbv: number | null = null;
  let volumeVarianceGal: number | null = null;
  let alcoholVarianceGal: number | null = null;
  const drawsFromTank = status !== 'planned'
    && fromTank
    && sourceTankId
    && bottledVolumeGal != null
    && bottledVolumeGal > 0;
  if (drawsFromTank && sourceTankId) {
    const available = getHoldingTankContents(sourceTankId, undefined, undefined, id);
    sourceAbv = available.abv;
    if (status === 'running') {
      sourceVolumeGal = bottledVolumeGal;
    } else {
      sourceVolumeGal = available.volume_gal;
      volumeVarianceGal = bottledVolumeGal! - sourceVolumeGal;
    }
  }
  const packagingSummary = activeLines.length === 1
    ? activeLines[0].packaging_bottle
    : activeLines.length > 1
      ? 'Multiple'
      : '';
  const headerSizeMl = activeLines.length === 1 ? activeLines[0].bottle_size_ml : 0;
  const nextDrawGal = barrelBottlingDrawGal(status, bottledVolumeGal);
  let barrelSourceAbv: number | null = null;
  if (fromBarrel && status !== 'planned' && sourceBarrelId) {
    const barrel = queryOne<{ initial_abv: number; current_volume_gal: number; barrel_number: string }>(
      'SELECT initial_abv, current_volume_gal, barrel_number FROM barrels WHERE id = ?',
      [sourceBarrelId],
    );
    if (!barrel) throw new Error('Barrel not found.');
    barrelSourceAbv = barrel.initial_abv;
    const headroom = barrelBottlingHeadroomGal(
      barrel.current_volume_gal,
      previousDrawGal,
      previous?.source_barrel_id === sourceBarrelId,
    );
    if ((bottledVolumeGal ?? 0) > headroom + 0.01) {
      throw new Error(
        `Only ${headroom.toFixed(1)} gal available in ${barrel.barrel_number}, but the run bottles ${(bottledVolumeGal ?? 0).toFixed(1)} gal.`,
      );
    }
  }

  const requestedReturns: BottlingRunReturnInput[] = fromTank
    ? (run.returns ?? (
      (run.return_holding_tank_equipment_id != null || (run.return_volume_gal ?? 0) > 0.001)
        ? [{
          holding_tank_equipment_id: run.return_holding_tank_equipment_id ?? null,
          volume_gal: run.return_volume_gal ?? null,
        }]
        : []
    ))
    : [];
  const finishReturnGal = requestedReturns.reduce((sum, line) => {
    const gallons = line.volume_gal ?? 0;
    return sum + (Number.isFinite(gallons) && gallons > 0.001 ? gallons : 0);
  }, 0);
  const completeOutputError = bottlingCompleteOutputError({
    status,
    bottledCount: totalCount,
    returnGal: finishReturnGal,
    fromTank,
  });
  if (completeOutputError) throw new Error(completeOutputError);

  const checkedReturns: {
    tankId: number | null;
    gallons: number;
    name?: string;
    destVolumeGal?: number;
    destCapacityGal?: number;
  }[] = [];
  if (status === 'complete' && fromTank && sourceTankId) {
    const available = getHoldingTankContents(sourceTankId, undefined, undefined, id);
    sourceAbv = available.abv;
    if (sourceVolumeGal == null) {
      sourceVolumeGal = available.volume_gal;
    }
    const bottledGal = bottledVolumeGal ?? 0;
    bottledVolumeGal = bottledGal;
    const unbottled = Math.max(0, (sourceVolumeGal ?? 0) - bottledGal);
    for (const line of requestedReturns) {
      const gallons = line.volume_gal ?? 0;
      const tankId = line.holding_tank_equipment_id;
      const sending = Number.isFinite(gallons) && gallons > 0.001;
      if (!sending && tankId == null) continue;
      let destName: string | undefined;
      let destVolume = 0;
      let destCapacity = 0;
      if (tankId) {
        const dest = queryOne<FloorEquipment>('SELECT * FROM floor_equipment WHERE id = ?', [tankId]);
        if (!dest || !isSpiritLedgerEquipmentType(dest.equipment_type) || dest.equipment_type === 'stillage_tank') {
          throw new Error('Choose a holding tank or collection vessel for the product that is not bottled.');
        }
        assertEquipmentUsableForProduction(tankId, 'Destination tank');
        destName = dest.name;
        destCapacity = dest.capacity_gal;
        destVolume = tankId === sourceTankId
          ? 0
          : getHoldingTankContents(tankId, undefined, undefined, id).volume_gal;
      }
      checkedReturns.push({
        tankId,
        gallons,
        name: destName,
        destVolumeGal: destVolume,
        destCapacityGal: destCapacity,
      });
    }
    const returnError = bottlingReturnsError({
      returns: checkedReturns,
      unbottledGal: unbottled,
      sourceTankId,
    });
    if (returnError) throw new Error(returnError);
    const returnGal = checkedReturns.reduce((sum, line) => sum + (line.gallons > 0 ? line.gallons : 0), 0);
    volumeVarianceGal = bottlingVolumeVarianceGal(sourceVolumeGal ?? 0, bottledGal, returnGal);
    alcoholVarianceGal = bottlingAlcoholVarianceGal({
      sourceGal: sourceVolumeGal ?? 0,
      sourceAbv,
      bottledGal: bottledGal,
      bottledAbv: run.final_abv,
      returnGal,
    });
  }
  const storedReturns = checkedReturns.filter(
    (line): line is { tankId: number; gallons: number; name?: string; destVolumeGal?: number; destCapacityGal?: number } =>
      line.tankId != null && line.gallons > 0.001,
  );
  const storedReturnTankId = storedReturns.length === 1 ? storedReturns[0].tankId : null;
  const storedReturnGal = storedReturns.length === 1 ? storedReturns[0].gallons : null;
  const varianceReason = run.variance_reason?.trim() ?? '';
  const volumeNeedsReason = fromTank && volumeVarianceGal != null && Math.abs(volumeVarianceGal) >= 0.01;
  const alcoholNeedsReason = fromTank && alcoholVarianceGal != null && Math.abs(alcoholVarianceGal) >= 0.01;
  const recordsWho = volumeNeedsReason
    || alcoholNeedsReason
    || (fromTank && storedReturns.some((line) => line.gallons > 0.001));
  if (volumeNeedsReason || alcoholNeedsReason) {
    const reasonError = volumeChangeReasonError(varianceReason);
    if (reasonError) throw new Error(reasonError);
  }
  const header = {
    ...run,
    packaging_bottle: packagingSummary,
    bottle_size_ml: headerSizeMl,
    bottle_count: totalCount,
    source_volume_gal: fromTank
      ? sourceVolumeGal
      : (fromBarrel && status !== 'planned' ? bottledVolumeGal : null),
    source_abv: fromTank ? sourceAbv : (fromBarrel && status !== 'planned' ? barrelSourceAbv : null),
    bottled_volume_gal: (fromTank || fromBarrel) && status !== 'planned' ? bottledVolumeGal : null,
    volume_variance_gal: fromTank ? volumeVarianceGal : null,
    alcohol_variance_gal: fromTank ? alcoholVarianceGal : null,
    variance_reason: volumeNeedsReason || alcoholNeedsReason
      ? varianceReason
      : null,
    variance_changed_by: recordsWho
      ? (run.variance_changed_by?.trim() || 'Unknown')
      : null,
    return_holding_tank_equipment_id: storedReturnTankId,
    return_volume_gal: storedReturnGal,
    status,
  };

  let runId = id;
  if (runId) {
    runQuery(
      `UPDATE bottling_runs SET batch_number=?, source_barrel_id=?, source_holding_tank_equipment_id=?, source_volume_gal=?, source_abv=?, bottled_volume_gal=?, volume_variance_gal=?, alcohol_variance_gal=?, variance_reason=?, variance_changed_by=?, return_holding_tank_equipment_id=?, return_volume_gal=?, source_run_id=?, bottling_date=?, packaging_bottle=?, bottle_size_ml=?, bottle_count=?, final_abv=?, product_name=?, lot_number=?, notes=?, status=? WHERE id=?`,
      [header.batch_number, sourceBarrelId, sourceTankId, header.source_volume_gal, header.source_abv, header.bottled_volume_gal, header.volume_variance_gal, header.alcohol_variance_gal, header.variance_reason, header.variance_changed_by, header.return_holding_tank_equipment_id, header.return_volume_gal, header.source_run_id, header.bottling_date, header.packaging_bottle, header.bottle_size_ml, header.bottle_count, header.final_abv, header.product_name, header.lot_number, header.notes, header.status, runId],
    );
    persistBottlingRunLines(runId, activeLines);
    persistBottlingRunReturns(runId, storedReturns);
  } else {
    runId = insertRow(
      `INSERT INTO bottling_runs (batch_number, source_barrel_id, source_holding_tank_equipment_id, source_volume_gal, source_abv, bottled_volume_gal, volume_variance_gal, alcohol_variance_gal, variance_reason, variance_changed_by, return_holding_tank_equipment_id, return_volume_gal, source_run_id, bottling_date, packaging_bottle, bottle_size_ml, bottle_count, final_abv, product_name, lot_number, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [header.batch_number, sourceBarrelId, sourceTankId, header.source_volume_gal, header.source_abv, header.bottled_volume_gal, header.volume_variance_gal, header.alcohol_variance_gal, header.variance_reason, header.variance_changed_by, header.return_holding_tank_equipment_id, header.return_volume_gal, header.source_run_id, header.bottling_date, header.packaging_bottle, header.bottle_size_ml, header.bottle_count, header.final_abv, header.product_name, header.lot_number, header.notes, header.status],
    );
    persistBottlingRunLines(runId, activeLines);
    persistBottlingRunReturns(runId, storedReturns);
  }
  persistBottlingRunEquipment(runId, equipmentIds);
  runQuery(
    `UPDATE bottling_runs SET measured_abv=?, measured_abv_observed=?, measured_temp_f=?, assigned_user_id=?, assigned_user_name=? WHERE id=?`,
    [
      positiveOrNull(run.measured_abv),
      positiveOrNull(run.measured_abv_observed),
      finiteOrNull(run.measured_temp_f),
      run.assigned_user_id ?? null,
      run.assigned_user_name?.trim() || null,
      runId,
    ],
  );
  for (const eqId of bottlingEquipmentToRelease(equipmentUse)) {
    releaseEquipmentWithoutCleaningHold(eqId);
  }
  for (const eqId of equipmentToMarkDirty) {
    markEquipmentDirtyAfterBottling(eqId, header.batch_number);
  }
  const nextInventory = status === 'planned'
    ? []
    : getBottlingRunLines(runId).map(toPackagingInventoryLine);
  syncBottlingPackagingInventory(
    previousLines.map(toPackagingInventoryLine),
    nextInventory,
    header.batch_number,
  );
  syncBarrelBottlingVolumes({
    previousBarrelId: previous?.source_barrel_id ?? null,
    previousDrawGal,
    nextBarrelId: sourceBarrelId,
    nextDrawGal,
  });
  syncHoldingTankStatuses();
  syncBottlingEquipmentStatuses();
  recordStatusDateLog({
    recordKind: 'bottling',
    recordId: runId,
    previousStatus: previous?.status,
    status,
    changedBy: run.variance_changed_by,
  });

  if (status === 'complete' && sourceTankId) {
    markBlendBottledFromBottlingRun(
      sourceTankId,
      header.lot_number,
      header.product_name,
      run.notes ?? '',
    );
  }
}

function markBlendBottledFromBottlingRun(
  sourceTankId: number,
  lotNumber: string,
  productName: string,
  notes: string,
): void {
  const lot = lotNumber.trim();
  const product = productName.trim();
  const noteText = notes.trim();
  let blendId: number | null = null;

  if (lot) {
    blendId = queryOne<{ id: number }>(
      `SELECT id FROM blend_products
       WHERE status = 'executed'
         AND batch_number = ?
       ORDER BY datetime(COALESCE(executed_at, blend_date)) DESC, id DESC
       LIMIT 1`,
      [lot],
    )?.id ?? null;
  }

  if (blendId == null && product) {
    blendId = queryOne<{ id: number }>(
      `SELECT id FROM blend_products
       WHERE output_holding_tank_equipment_id = ?
         AND status = 'executed'
         AND (
           lower(trim(product_name)) = lower(trim(?))
           OR lower(trim(?)) LIKE '%' || lower(trim(product_name)) || '%'
           OR lower(trim(product_name)) LIKE '%' || lower(trim(?)) || '%'
         )
       ORDER BY datetime(COALESCE(executed_at, blend_date)) DESC, id DESC
       LIMIT 1`,
      [sourceTankId, product, product, product],
    )?.id ?? null;
  }

  if (blendId == null && (product || noteText)) {
    const haystacks = [product, noteText].filter((value) => value.length > 0);
    for (const haystack of haystacks) {
      const row = queryOne<{ id: number }>(
        `SELECT id FROM blend_products
         WHERE status = 'executed'
           AND (
             ? LIKE '%' || batch_number || '%' COLLATE NOCASE
             OR batch_number = ?
           )
         ORDER BY datetime(COALESCE(executed_at, blend_date)) DESC, id DESC
         LIMIT 1`,
        [haystack, lot],
      );
      if (row) {
        blendId = row.id;
        break;
      }
    }
  }

  if (blendId != null) {
    runQuery(
      `UPDATE blend_products SET status = 'bottled' WHERE id = ? AND status = 'executed'`,
      [blendId],
    );
  }
}

export function deleteBottlingRun(id: number): void {
  const __remote = forwardProductionMutation('deleteBottlingRun', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const previous = queryOne<BottlingRun>('SELECT * FROM bottling_runs WHERE id = ?', [id]);
  const previousLines = previous && normalizeBottlingStatus(previous.status) !== 'planned'
    ? getBottlingRunLines(id)
    : [];
  const previousBottledGal = previous
    ? (previous.bottled_volume_gal ?? bottledVolumeFromBottlingLines(previousLines) ?? 0)
    : 0;
  const previousDrawGal = barrelBottlingDrawGal(previous?.status ?? null, previousBottledGal);
  syncBottlingPackagingInventory(previousLines.map(toPackagingInventoryLine), [], previous?.batch_number);
  if (previous?.source_barrel_id && previousDrawGal > 0.001) {
    restoreBarrelVolumeAfterBottling(previous.source_barrel_id, previousDrawGal);
  }
  deleteStatusDateLog('bottling', id);
  if (previous && normalizeBottlingStatus(previous.status) !== 'planned') {
    for (const eqId of getBottlingRunEquipmentIds(id)) {
      releaseEquipmentWithoutCleaningHold(eqId);
    }
  }
  runQuery('DELETE FROM bottling_run_equipment WHERE bottling_run_id = ?', [id]);
  runQuery('DELETE FROM bottling_run_lines WHERE bottling_run_id = ?', [id]);
  runQuery('DELETE FROM bottling_run_returns WHERE bottling_run_id = ?', [id]);
  runQuery('DELETE FROM bottling_runs WHERE id = ?', [id]);
  syncHoldingTankStatuses();
  syncBottlingEquipmentStatuses();
}

// ── Blend Recipes ──────────────────────────────────────────

function attachBlendRecipeDetails(
  recipes: (BlendRecipe & { current_version_number?: number | null })[],
): BlendRecipeView[] {
  const spiritSources = queryAll<BlendRecipeSpiritSource>(
    'SELECT * FROM blend_recipe_spirit_sources ORDER BY sort_order, id',
  );
  const ingredients = queryAll<BlendRecipeIngredient>(
    'SELECT * FROM blend_recipe_ingredients ORDER BY id',
  );
  const spiritsByRecipe = new Map<number, BlendRecipeSpiritSource[]>();
  const ingredientsByRecipe = new Map<number, BlendRecipeIngredient[]>();
  for (const source of spiritSources) {
    const bucket = spiritsByRecipe.get(source.blend_recipe_id) ?? [];
    bucket.push(source);
    spiritsByRecipe.set(source.blend_recipe_id, bucket);
  }
  for (const ingredient of ingredients) {
    const bucket = ingredientsByRecipe.get(ingredient.blend_recipe_id) ?? [];
    bucket.push(ingredient);
    ingredientsByRecipe.set(ingredient.blend_recipe_id, bucket);
  }
  return recipes.map((recipe) => ({
    ...recipe,
    current_version_number: recipe.current_version_number ?? null,
    spirit_sources: spiritsByRecipe.get(recipe.id) ?? [],
    ingredients: ingredientsByRecipe.get(recipe.id) ?? [],
  }));
}

const BLEND_RECIPE_SELECT = `
  SELECT r.*,
    (SELECT MAX(v.version_number) FROM blend_recipe_versions v WHERE v.blend_recipe_id = r.id) AS current_version_number
  FROM blend_recipes r
`;

function persistBlendRecipeSpiritSources(
  recipeId: number,
  sources: BlendRecipeSpiritSourceInput[],
): void {
  runQuery('DELETE FROM blend_recipe_spirit_sources WHERE blend_recipe_id = ?', [recipeId]);
  sources
    .filter((source) => source.volume_gal > 0)
    .forEach((source, index) => {
      insertRow(
        `INSERT INTO blend_recipe_spirit_sources (
          blend_recipe_id, spirit_label, volume_gal, abv, barrel_id, sort_order, entered_amount, entered_unit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recipeId,
          source.spirit_label,
          source.volume_gal,
          source.abv,
          source.barrel_id ?? null,
          index,
          source.entered_amount != null && source.entered_unit ? source.entered_amount : null,
          source.entered_amount != null && source.entered_unit ? source.entered_unit : null,
        ],
      );
    });
}

function persistBlendRecipeIngredients(
  recipeId: number,
  ingredients: BlendIngredientInput[],
): void {
  runQuery('DELETE FROM blend_recipe_ingredients WHERE blend_recipe_id = ?', [recipeId]);
  ingredients
    .filter((ingredient) => ingredient.amount > 0 || ingredient.name.trim())
    .forEach((ingredient) => {
      insertRow(
        `INSERT INTO blend_recipe_ingredients (
          blend_recipe_id, ingredient_type, name, amount, unit, abv, cost_per_unit, lot_number, inventory_item_id, notes,
          density_g_per_ml, density_assumption, sugar_mass_fraction, solids_mass_fraction, density_temp_c, spec_status, spec_source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recipeId,
          ingredient.ingredient_type,
          ingredient.name,
          ingredient.amount,
          ingredient.unit,
          ingredient.abv ?? null,
          ingredient.cost_per_unit ?? null,
          ingredient.lot_number ?? '',
          ingredient.inventory_item_id ?? null,
          ingredient.notes,
          ingredient.density_g_per_ml != null && ingredient.density_g_per_ml > 0 ? ingredient.density_g_per_ml : null,
          ingredient.density_assumption ?? null,
          fractionOrNull(ingredient.sugar_mass_fraction),
          fractionOrNull(ingredient.solids_mass_fraction),
          ingredient.density_temp_c ?? null,
          ingredient.spec_status ?? null,
          ingredient.spec_source ?? null,
        ],
      );
    });
}

export function getBlendRecipes(): BlendRecipeView[] {
  const recipes = queryAll<BlendRecipe & { current_version_number: number | null }>(
    `${BLEND_RECIPE_SELECT} ORDER BY r.name`,
  );
  return attachBlendRecipeDetails(recipes);
}

export function getBlendRecipe(id: number): BlendRecipeView | undefined {
  const recipe = queryOne<BlendRecipe & { current_version_number: number | null }>(
    `${BLEND_RECIPE_SELECT} WHERE r.id = ?`,
    [id],
  );
  if (!recipe) return undefined;
  return attachBlendRecipeDetails([recipe])[0];
}

export function getBlendRecipeVersions(recipeId: number): BlendRecipeVersion[] {
  return queryAll<BlendRecipeVersion>(
    'SELECT * FROM blend_recipe_versions WHERE blend_recipe_id = ? ORDER BY version_number DESC',
    [recipeId],
  );
}

export function getBlendRecipeVersion(id: number): BlendRecipeVersion | null {
  return queryOne<BlendRecipeVersion>(
    'SELECT * FROM blend_recipe_versions WHERE id = ?',
    [id],
  );
}

export function getLatestBlendRecipeVersion(recipeId: number): BlendRecipeVersion | null {
  return queryOne<BlendRecipeVersion>(
    `SELECT * FROM blend_recipe_versions WHERE blend_recipe_id = ? ORDER BY version_number DESC LIMIT 1`,
    [recipeId],
  );
}

function recordBlendRecipeVersion(
  recipeId: number,
  snapshot: ReturnType<typeof buildBlendRecipeSnapshot>,
): number {
  const key = blendRecipeSnapshotKey(snapshot);
  const latest = queryOne<{ id: number; version_number: number; snapshot_json: string }>(
    `SELECT id, version_number, snapshot_json FROM blend_recipe_versions
     WHERE blend_recipe_id = ? ORDER BY version_number DESC LIMIT 1`,
    [recipeId],
  );
  if (latest) {
    const previous = parseBlendRecipeSnapshot(latest.snapshot_json);
    if (previous && blendRecipeSnapshotKey(buildBlendRecipeSnapshot(previous)) === key) {
      return latest.id;
    }
  }
  const next = (latest?.version_number ?? 0) + 1;
  return insertRow(
    `INSERT INTO blend_recipe_versions (blend_recipe_id, version_number, snapshot_json, notes)
     VALUES (?, ?, ?, ?)`,
    [recipeId, next, JSON.stringify(snapshot), ''],
  );
}

export function saveBlendRecipe(
  recipe: Omit<BlendRecipe, 'id' | 'created_at' | 'updated_at'>,
  spiritSources: BlendRecipeSpiritSourceInput[],
  ingredients: BlendIngredientInput[],
  id?: number,
): number {
  const __remote = forwardProductionMutation('saveBlendRecipe', [recipe, spiritSources, ingredients, id]);
  if (__remote.forwarded) return __remote.value as never;

  if (!recipe.name.trim()) throw new Error('Recipe name is required.');
  assertEnteredAbv(recipe.target_abv, 'Target ABV');
  for (const source of spiritSources) assertEnteredAbv(source.abv, 'Spirit ABV');
  for (const ingredient of ingredients) assertEnteredAbv(ingredient.abv, 'Flavoring ABV');

  const sourceType = recipe.source_type ?? 'tank';
  const storedIngredients = recipe.target_abv != null && recipe.target_abv > 0
    ? reconcileRecipeProofingWater(spiritSources, ingredients, recipe.target_abv)
    : ingredients;

  if (id) {
    runQuery(
      `UPDATE blend_recipes SET
        name = ?, product_name = ?, target_abv = ?, target_brix = ?, target_sugar_g_per_l = ?, target_volume_gal = ?,
        scale_factor = ?, source_type = ?, notes = ?, assigned_user_id = ?, assigned_user_name = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        recipe.name.trim(),
        recipe.product_name,
        recipe.target_abv,
        recipe.target_brix,
        recipe.target_sugar_g_per_l ?? null,
        recipe.target_volume_gal ?? null,
        recipe.scale_factor ?? 1,
        sourceType,
        recipe.notes,
        recipe.assigned_user_id,
        recipe.assigned_user_name ?? '',
        id,
      ],
    );
  } else {
    id = insertRow(
      `INSERT INTO blend_recipes (
        name, product_name, target_abv, target_brix, target_sugar_g_per_l, target_volume_gal, scale_factor, source_type, notes, assigned_user_id, assigned_user_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        recipe.name.trim(),
        recipe.product_name,
        recipe.target_abv,
        recipe.target_brix,
        recipe.target_sugar_g_per_l ?? null,
        recipe.target_volume_gal ?? null,
        recipe.scale_factor ?? 1,
        sourceType,
        recipe.notes,
        recipe.assigned_user_id,
        recipe.assigned_user_name ?? '',
      ],
    );
  }

  persistBlendRecipeSpiritSources(id, spiritSources);
  persistBlendRecipeIngredients(id, storedIngredients);
  recordBlendRecipeVersion(id, buildBlendRecipeSnapshot({
    product_name: recipe.product_name,
    target_abv: recipe.target_abv,
    target_brix: recipe.target_brix,
    target_sugar_g_per_l: recipe.target_sugar_g_per_l ?? null,
    target_volume_gal: recipe.target_volume_gal ?? null,
    scale_factor: recipe.scale_factor ?? 1,
    source_type: sourceType,
    notes: recipe.notes,
    spirit_sources: spiritSources,
    ingredients: storedIngredients,
  }));
  return id;
}

export function deleteBlendRecipe(id: number): void {
  const __remote = forwardProductionMutation('deleteBlendRecipe', [id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery(
    'UPDATE blend_products SET blend_recipe_id = NULL, blend_recipe_version_id = NULL WHERE blend_recipe_id = ?',
    [id],
  );
  runQuery('DELETE FROM blend_recipe_spirit_sources WHERE blend_recipe_id = ?', [id]);
  runQuery('DELETE FROM blend_recipe_ingredients WHERE blend_recipe_id = ?', [id]);
  runQuery('DELETE FROM blend_recipe_versions WHERE blend_recipe_id = ?', [id]);
  runQuery('DELETE FROM blend_recipes WHERE id = ?', [id]);
}

export function blendRecipeSpiritSourcesFromWizard(
  sources: BlendSpiritSourceInput[],
): BlendRecipeSpiritSourceInput[] {
  return sources
    .filter((source) => source.volume_gal > 0)
    .map((source, index) => {
      const tank = source.holding_tank_equipment_id
        ? queryOne<{ name: string }>(
          'SELECT name FROM floor_equipment WHERE id = ?',
          [source.holding_tank_equipment_id],
        )
        : null;
      return {
        spirit_label: tank?.name ?? `Spirit ${index + 1}`,
        volume_gal: source.volume_gal,
        abv: source.abv,
      };
    });
}

export function saveBlendRecipeFromWizard(
  name: string,
  product: Pick<
    BlendProduct,
    | 'product_name'
    | 'target_abv'
    | 'target_brix'
    | 'scale_factor'
    | 'notes'
    | 'assigned_user_id'
    | 'assigned_user_name'
  >,
  spiritSources: BlendSpiritSourceInput[],
  ingredients: BlendIngredientInput[],
  id?: number,
): number {
  const __remote = forwardProductionMutation('saveBlendRecipeFromWizard', [name, product, spiritSources, ingredients, id]);
  if (__remote.forwarded) return __remote.value as never;

  return saveBlendRecipe(
    {
      name,
      product_name: product.product_name,
      target_abv: product.target_abv,
      target_brix: product.target_brix,
      scale_factor: product.scale_factor ?? 1,
      source_type: 'tank',
      notes: product.notes,
      target_sugar_g_per_l: null,
      target_volume_gal: null,
      assigned_user_id: product.assigned_user_id ?? null,
      assigned_user_name: product.assigned_user_name ?? null,
    },
    blendRecipeSpiritSourcesFromWizard(spiritSources),
    ingredients.filter((ingredient) => ingredient.amount > 0 || ingredient.name.trim()),
    id,
  );
}

// ── Blending ───────────────────────────────────────────────

export type BlendFormulaSaveInput = Omit<
  BlendProduct,
  'id' | 'created_at' | 'executed_at'
>;

export function getBlendProducts(): BlendProductView[] {
  return queryAll(
    `SELECT b.*, fe.name as source_tank_name, out_fe.name as output_tank_name, br.name as blend_recipe_name,
        brv.version_number as blend_recipe_version_number
     FROM blend_products b
     LEFT JOIN floor_equipment fe ON fe.id = b.source_holding_tank_equipment_id
     LEFT JOIN floor_equipment out_fe ON out_fe.id = b.output_holding_tank_equipment_id
     LEFT JOIN blend_recipes br ON br.id = b.blend_recipe_id
     LEFT JOIN blend_recipe_versions brv ON brv.id = b.blend_recipe_version_id
     ORDER BY b.blend_date DESC`,
  );
}

export function getBlendIngredients(blendProductId: number): BlendIngredient[] {
  return queryAll(
    'SELECT * FROM blend_ingredients WHERE blend_product_id = ? ORDER BY id',
    [blendProductId],
  );
}

export function getBlendSpiritSources(blendProductId: number): BlendSpiritSource[] {
  return queryAll(
    `SELECT bss.*, fe.name as tank_name, b.barrel_number
     FROM blend_spirit_sources bss
     LEFT JOIN floor_equipment fe ON fe.id = bss.holding_tank_equipment_id
     LEFT JOIN barrels b ON b.id = bss.barrel_id
     WHERE bss.blend_product_id = ?
     ORDER BY bss.sort_order, bss.id`,
    [blendProductId],
  );
}

export function getBlendFormulaVersions(blendProductId: number): BlendFormulaVersion[] {
  return queryAll(
    'SELECT * FROM blend_formula_versions WHERE blend_product_id = ? ORDER BY version_number DESC',
    [blendProductId],
  );
}

/** Zero is not a valid floor_equipment FK — use null for barrel-only blends. */
export function blendFloorEquipmentFk(id: number | null | undefined): number | null {
  return id != null && id > 0 ? id : null;
}

function normalizeSpiritSources(
  product: Pick<BlendFormulaSaveInput, 'source_holding_tank_equipment_id' | 'base_spirit_volume_gal' | 'base_spirit_abv'>,
  spiritSources: BlendSpiritSourceInput[],
): BlendSpiritSourceInput[] {
  if (spiritSources.length > 0) return spiritSources;
  if (product.source_holding_tank_equipment_id != null && product.source_holding_tank_equipment_id > 0 && product.base_spirit_volume_gal > 0) {
    return [{
      holding_tank_equipment_id: product.source_holding_tank_equipment_id,
      volume_gal: product.base_spirit_volume_gal,
      abv: product.base_spirit_abv,
    }];
  }
  return [];
}

function persistSpiritSources(blendProductId: number, sources: BlendSpiritSourceInput[]): void {
  runQuery('DELETE FROM blend_spirit_sources WHERE blend_product_id = ?', [blendProductId]);
  sources.forEach((source, index) => {
    if (source.volume_gal <= 0) return;
    insertRow(
      `INSERT INTO blend_spirit_sources (blend_product_id, holding_tank_equipment_id, barrel_id, volume_gal, abv, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        blendProductId,
        blendFloorEquipmentFk(source.holding_tank_equipment_id),
        source.barrel_id ?? null,
        source.volume_gal,
        source.abv,
        index,
      ],
    );
  });
}

function persistIngredients(blendProductId: number, ingredients: BlendIngredientInput[]): void {
  runQuery('DELETE FROM blend_ingredients WHERE blend_product_id = ?', [blendProductId]);
  for (const ing of ingredients) {
    if (ing.amount <= 0 && !ing.name.trim()) continue;
    insertRow(
      `INSERT INTO blend_ingredients
       (blend_product_id, ingredient_type, name, amount, unit, abv, cost_per_unit, lot_number, inventory_item_id, notes,
        density_g_per_ml, density_assumption, sugar_mass_fraction, solids_mass_fraction, density_temp_c, spec_status, spec_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        blendProductId,
        ing.ingredient_type,
        ing.name,
        ing.amount,
        ing.unit,
        ing.abv ?? null,
        ing.cost_per_unit ?? null,
        ing.lot_number ?? '',
        ing.inventory_item_id ?? null,
        ing.notes,
        ing.density_g_per_ml != null && ing.density_g_per_ml > 0 ? ing.density_g_per_ml : null,
        ing.density_assumption ?? null,
        fractionOrNull(ing.sugar_mass_fraction),
        fractionOrNull(ing.solids_mass_fraction),
        ing.density_temp_c ?? null,
        ing.spec_status ?? null,
        ing.spec_source ?? null,
      ],
    );
  }
}

function snapshotFormula(
  blendProductId: number,
  versionNumber: number,
  product: BlendFormulaSaveInput,
  spiritSources: BlendSpiritSourceInput[],
  ingredients: BlendIngredientInput[],
  formulation: ReturnType<typeof computeBlendFormulation>,
): void {
  insertRow(
    `INSERT INTO blend_formula_versions (blend_product_id, version_number, snapshot_json, notes)
     VALUES (?, ?, ?, ?)`,
    [
      blendProductId,
      versionNumber,
      JSON.stringify({
        product,
        spiritSources,
        ingredients,
        theoretical: formulation.theoretical,
        reconciliation: formulation.reconciliation,
        proofing: proofingRecordForBlend(
          toSpiritInputs(spiritSources),
          toAdditiveInputs(ingredients),
          product.target_abv,
          'preview',
        ),
        savedAt: new Date().toISOString(),
      }),
      product.notes,
    ],
  );
}

/** Save formula only — never mutates inventory or tank balances. */
export function saveBlendFormula(
  product: BlendFormulaSaveInput,
  spiritSources: BlendSpiritSourceInput[],
  ingredients: BlendIngredientInput[],
  id?: number,
): number {
  const __remote = forwardProductionMutation('saveBlendFormula', [product, spiritSources, ingredients, id]);
  if (__remote.forwarded) return __remote.value as never;

  assertEnteredAbv(product.target_abv, 'Target ABV');
  assertEnteredAbv(product.actual_abv, 'Measured ABV');
  assertEnteredAbv(product.base_spirit_abv, 'Spirit ABV');
  for (const source of spiritSources) assertEnteredAbv(source.abv, 'Spirit ABV');
  for (const ingredient of ingredients) assertEnteredAbv(ingredient.abv, 'Flavoring ABV');

  const sources = normalizeSpiritSources(product, spiritSources);
  const primary = sources[0];
  const primaryTankId = blendFloorEquipmentFk(
    primary?.holding_tank_equipment_id ?? product.source_holding_tank_equipment_id,
  );
  const primaryVolume = primary?.volume_gal ?? product.base_spirit_volume_gal;
  const primaryAbv = primary?.abv ?? product.base_spirit_abv;

  const spiritInputs: SpiritSourceInput[] = barrelBlendSpiritChargeForExecution(
    product.notes ?? '',
    sources,
  );
  const storedIngredients = product.target_abv != null && product.target_abv > 0 && spiritInputs.length > 0
    ? reconcileBatchProofingWater(spiritInputs, ingredients, product.target_abv)
    : ingredients;

  const formulation = computeBlendFormulation(sources, storedIngredients, {
    volume_gal: product.actual_volume_gal,
    abv: product.actual_abv,
    density: product.actual_density,
    brix: product.actual_brix,
  });

  let formulaVersion = 1;
  if (id) {
    const existingVersion = queryOne<{ formula_version: number }>(
      'SELECT formula_version FROM blend_products WHERE id = ?',
      [id],
    );
    formulaVersion = (existingVersion?.formula_version ?? 1) + 1;
  }

  const finalVolume = formulation.reconciliation.effective.volumeGal ?? formulation.theoretical.volumeGal;
  const finalAbv = formulation.reconciliation.effective.abv ?? formulation.theoretical.abv;

  const row = {
    batch_number: product.batch_number,
    product_name: product.product_name,
    source_holding_tank_equipment_id: primaryTankId,
    base_spirit_volume_gal: primaryVolume,
    base_spirit_abv: primaryAbv,
    blend_date: product.blend_date,
    target_abv: product.target_abv,
    target_brix: product.target_brix,
    scale_factor: product.scale_factor ?? 1,
    formula_version: formulaVersion,
    formulation_phase: product.formulation_phase ?? 'theoretical',
    final_volume_gal: finalVolume ?? 0,
    final_abv: finalAbv ?? 0,
    theoretical_volume_gal: formulation.theoretical.volumeGal,
    theoretical_abv: formulation.theoretical.abv,
    theoretical_density: formulation.theoretical.density,
    theoretical_brix: formulation.theoretical.brix,
    actual_volume_gal: product.actual_volume_gal,
    actual_weight_lbs: product.actual_weight_lbs ?? null,
    actual_abv: product.actual_abv,
    actual_density: product.actual_density,
    actual_brix: product.actual_brix,
    status: product.status,
    output_holding_tank_equipment_id: blendFloorEquipmentFk(product.output_holding_tank_equipment_id),
    blend_recipe_id: product.blend_recipe_id ?? null,
    blend_recipe_version_id: product.blend_recipe_version_id ?? null,
    assigned_user_id: product.assigned_user_id,
    assigned_user_name: product.assigned_user_name ?? '',
    notes: product.notes,
  };

  if (id) {
    const existing = queryOne<{ status: string }>('SELECT status FROM blend_products WHERE id = ?', [id]);
    if (existing?.status === 'executed' || existing?.status === 'bottled') {
      throw new Error('Executed blends cannot be edited — create a new formula version instead.');
    }
    runQuery(
      `UPDATE blend_products SET
        batch_number=?, product_name=?, source_holding_tank_equipment_id=?, base_spirit_volume_gal=?, base_spirit_abv=?,
        blend_date=?, target_abv=?, target_brix=?, scale_factor=?, formula_version=?, formulation_phase=?,
        final_volume_gal=?, final_abv=?, theoretical_volume_gal=?, theoretical_abv=?, theoretical_density=?, theoretical_brix=?,
        actual_volume_gal=?, actual_weight_lbs=?, actual_abv=?, actual_density=?, actual_brix=?, status=?, output_holding_tank_equipment_id=?, blend_recipe_id=?, blend_recipe_version_id=?, assigned_user_id=?, assigned_user_name=?, notes=?
       WHERE id=?`,
      [
        row.batch_number, row.product_name, row.source_holding_tank_equipment_id,
        row.base_spirit_volume_gal, row.base_spirit_abv, row.blend_date,
        row.target_abv, row.target_brix, row.scale_factor, row.formula_version, row.formulation_phase,
        row.final_volume_gal, row.final_abv,
        row.theoretical_volume_gal, row.theoretical_abv, row.theoretical_density, row.theoretical_brix,
        row.actual_volume_gal, row.actual_weight_lbs, row.actual_abv, row.actual_density, row.actual_brix,
        row.status, row.output_holding_tank_equipment_id, row.blend_recipe_id, row.blend_recipe_version_id, row.assigned_user_id, row.assigned_user_name, row.notes, id,
      ],
    );
  } else {
    id = insertRow(
      `INSERT INTO blend_products (
        batch_number, product_name, source_holding_tank_equipment_id, base_spirit_volume_gal, base_spirit_abv,
        blend_date, target_abv, target_brix, scale_factor, formula_version, formulation_phase,
        final_volume_gal, final_abv, theoretical_volume_gal, theoretical_abv, theoretical_density, theoretical_brix,
        actual_volume_gal, actual_weight_lbs, actual_abv, actual_density, actual_brix, status, output_holding_tank_equipment_id, blend_recipe_id, blend_recipe_version_id, assigned_user_id, assigned_user_name, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.batch_number, row.product_name, row.source_holding_tank_equipment_id,
        row.base_spirit_volume_gal, row.base_spirit_abv, row.blend_date,
        row.target_abv, row.target_brix, row.scale_factor, row.formula_version, row.formulation_phase,
        row.final_volume_gal, row.final_abv,
        row.theoretical_volume_gal, row.theoretical_abv, row.theoretical_density, row.theoretical_brix,
        row.actual_volume_gal, row.actual_weight_lbs, row.actual_abv, row.actual_density, row.actual_brix,
        row.status, row.output_holding_tank_equipment_id, row.blend_recipe_id, row.blend_recipe_version_id, row.assigned_user_id, row.assigned_user_name, row.notes,
      ],
    );
  }

  persistSpiritSources(id, sources);
  persistIngredients(id, storedIngredients);
  snapshotFormula(id, row.formula_version, product, sources, storedIngredients, formulation);
  return id;
}

/** @deprecated Use saveBlendFormula — kept for compatibility; does not touch inventory. */
export function saveBlendProduct(
  product: Omit<BlendProduct, 'id' | 'created_at' | 'final_volume_gal' | 'final_abv'>,
  ingredients: BlendIngredientInput[],
  id?: number,
): number {
  const __remote = forwardProductionMutation('saveBlendProduct', [product, ingredients, id]);
  if (__remote.forwarded) return __remote.value as never;

  return saveBlendFormula(
    {
      ...product,
      target_brix: null,
      scale_factor: 1,
      formula_version: 1,
      formulation_phase: 'theoretical',
      final_volume_gal: 0,
      final_abv: 0,
      theoretical_volume_gal: null,
      theoretical_abv: null,
      theoretical_density: null,
      theoretical_brix: null,
      actual_volume_gal: null,
      actual_abv: null,
      actual_density: null,
      actual_brix: null,
    },
    [{
      holding_tank_equipment_id: product.source_holding_tank_equipment_id ?? 0,
      volume_gal: product.base_spirit_volume_gal,
      abv: product.base_spirit_abv,
    }],
    ingredients,
    id,
  );
}

function assertSpiritAvailability(
  sources: BlendSpiritSourceInput[],
  excludeBlendId?: number,
): void {
  for (const source of sources) {
    if (source.volume_gal <= 0) continue;
    if (source.barrel_id) {
      const barrel = queryOne<{ barrel_number: string; current_volume_gal: number }>(
        'SELECT barrel_number, current_volume_gal FROM barrels WHERE id = ? AND status = ?',
        [source.barrel_id, 'aging'],
      );
      if (!barrel) {
        throw new Error('Selected barrel is not available for blending.');
      }
      if (source.volume_gal > barrel.current_volume_gal + 0.01) {
        throw new Error(
          `Only ${barrel.current_volume_gal.toFixed(1)} gal available in ${barrel.barrel_number}, but the formula requires ${source.volume_gal.toFixed(1)} gal.`,
        );
      }
      continue;
    }
    const tankId = source.holding_tank_equipment_id;
    if (!(tankId > 0)) continue;
    const available = getHoldingTankContents(tankId, undefined, excludeBlendId);
    if (source.volume_gal > available.volume_gal + 0.01) {
      const tank = queryOne<{ name: string }>(
        'SELECT name FROM floor_equipment WHERE id = ?',
        [source.holding_tank_equipment_id],
      );
      throw new Error(
        `Only ${available.volume_gal.toFixed(1)} gal available in ${tank?.name ?? 'tank'}, but the formula requires ${source.volume_gal.toFixed(1)} gal.`,
      );
    }
  }
}

function inventoryDeductionsForBlend(
  ingredients: { inventory_item_id: number | null; amount: number; unit: string; name: string }[],
): { id: number; quantity: number }[] {
  const deductions: { id: number; quantity: number }[] = [];
  for (const ing of ingredients) {
    if (!ing.inventory_item_id || ing.amount <= 0) continue;
    const item = queryOne<{ unit: string; name: string }>(
      'SELECT unit, name FROM inventory_items WHERE id = ?',
      [ing.inventory_item_id],
    );
    if (!item) throw new Error(`Inventory item for ${ing.name} not found.`);
    const quantity = inventoryQuantityDelta(ing.amount, ing.unit, item.unit);
    if (quantity == null) {
      throw new Error(
        `${ing.name} is entered in ${ing.unit}, but ${item.name} is tracked in ${item.unit}. Use the same kind of unit before producing.`,
      );
    }
    deductions.push({ id: ing.inventory_item_id, quantity });
  }
  return deductions;
}

/** Approved execution — consumes tank spirit and inventory lots; deposits finished liquid into a holding tank. */
export function executeBlendProduct(id: number, outputTankId: number): void {
  const __remote = forwardProductionMutation('executeBlendProduct', [id, outputTankId]);
  if (__remote.forwarded) return __remote.value as never;

  const product = queryOne<BlendProduct>('SELECT * FROM blend_products WHERE id = ?', [id]);
  if (!product) throw new Error('Blend formula not found.');
  if (product.status === 'executed' || product.status === 'bottled' || product.status === 'blended') {
    throw new Error('This blend has already been executed.');
  }
  if (product.status !== 'approved') {
    throw new Error('Blend must be approved before execution.');
  }
  if (!outputTankId) {
    throw new Error('Choose a holding tank for the finished batch.');
  }

  const outputTank = queryOne<FloorEquipment>(
    `SELECT * FROM floor_equipment WHERE id = ? AND equipment_type = 'holding_tank'`,
    [outputTankId],
  );
  if (!outputTank) throw new Error('Output tank not found.');
  assertEquipmentUsableForProduction(outputTankId, 'Output tank');

  const spiritSources = getBlendSpiritSources(id).map((s) => ({
    holding_tank_equipment_id: s.holding_tank_equipment_id ?? 0,
    barrel_id: s.barrel_id ?? null,
    volume_gal: s.volume_gal,
    abv: s.abv,
  }));
  const sources = normalizeSpiritSources(product, spiritSources);
  if (sources.length === 0 || sources.every((s) => s.volume_gal <= 0)) {
    throw new Error('Add at least one spirit source before execution.');
  }

  assertSpiritAvailability(sources, id);
  for (const source of sources) {
    if (source.holding_tank_equipment_id > 0) {
      assertEquipmentUsableForProduction(source.holding_tank_equipment_id, 'Spirit source tank');
    }
  }

  const ingredients = getBlendIngredients(id);
  const solera = parseBarrelSoleraFromNotes(product.notes ?? '');
  const executionSpiritCharge = barrelBlendSpiritChargeForExecution(product.notes ?? '', sources);
  const formulationSources = executionSpiritCharge.map((source) => ({
    holding_tank_equipment_id: 0,
    volume_gal: source.volumeGal,
    abv: source.abv,
  }));

  const proofing = proofingRecordForBlend(
    executionSpiritCharge,
    ingredients.map((ingredient) => ({
      ingredientType: ingredient.ingredient_type,
      name: ingredient.name,
      amount: ingredient.amount,
      unit: ingredient.unit,
      abv: ingredient.abv,
      inventoryItemId: ingredient.inventory_item_id,
    })),
    product.target_abv,
    'post',
    {
      sourceLot: product.batch_number,
      batchId: String(id),
      trackProofingWater: ingredients.some(
        (ingredient) => ingredient.ingredient_type === 'water' && ingredient.inventory_item_id != null,
      ),
    },
  );
  if (proofing.applies && !proofing.ok) {
    throw new Error(proofing.message ?? 'Proofing validation failed. Inventory was not changed.');
  }

  const sourceTankIds = new Set(
    sources.map((s) => s.holding_tank_equipment_id).filter((tankId) => tankId > 0),
  );
  if (sourceTankIds.has(outputTankId)) {
    throw new Error('Finished batch cannot go into a tank you are pulling spirit from.');
  }

  const pullFillSources: { volume_gal: number; fill_date: string }[] = [];
  for (const source of sources) {
    if (!source.barrel_id || source.volume_gal <= 0) continue;
    const pullBarrel = queryOne<{ fill_date: string }>(
      'SELECT fill_date FROM barrels WHERE id = ?',
      [source.barrel_id],
    );
    if (pullBarrel?.fill_date) {
      pullFillSources.push({ volume_gal: source.volume_gal, fill_date: pullBarrel.fill_date });
    }
  }
  const pulledSpiritAverageFillDate = volumeWeightedAverageFillDate(pullFillSources);

  const emptiedBarrels = new Set<number>();
  for (const source of sources) {
    if (!source.barrel_id || source.volume_gal <= 0 || emptiedBarrels.has(source.barrel_id)) continue;
    const barrel = queryOne<{ current_volume_gal: number }>(
      'SELECT current_volume_gal FROM barrels WHERE id = ?',
      [source.barrel_id],
    );
    if (!barrel) continue;
    emptiedBarrels.add(source.barrel_id);
    const volumeBeforeEmpty = barrel.current_volume_gal;
    runQuery(
      'UPDATE barrels SET current_volume_gal = 0, initial_abv = 0, status = ?, fill_date = ? WHERE id = ?',
      ['empty', barrelFillDateWhenEmptied(), source.barrel_id],
    );
    runQuery(
      `UPDATE blend_spirit_sources
       SET emptied_volume_gal = ?
       WHERE blend_product_id = ? AND barrel_id = ?`,
      [volumeBeforeEmpty, id, source.barrel_id],
    );
  }

  if (solera?.returns?.length) {
    applyBarrelSoleraReturns(solera.returns, product.batch_number, pulledSpiritAverageFillDate);
  }

  for (const deduction of inventoryDeductionsForBlend(ingredients)) {
    adjustInventory(deduction.id, -deduction.quantity, {
      kind: 'blend',
      reference: product.batch_number,
      summary: 'Blend batch',
    });
  }

  const formulation = computeBlendFormulation(formulationSources, ingredients.map((i) => ({
    ingredient_type: i.ingredient_type,
    name: i.name,
    amount: i.amount,
    unit: i.unit,
    abv: i.abv,
    cost_per_unit: i.cost_per_unit,
    lot_number: i.lot_number,
    inventory_item_id: i.inventory_item_id,
    notes: i.notes,
  })), {
    volume_gal: product.actual_volume_gal,
    abv: product.actual_abv,
    density: product.actual_density,
    brix: product.actual_brix,
  });

  let finalVolume = formulation.reconciliation.effective.volumeGal ?? formulation.theoretical.volumeGal ?? 0;
  let finalAbv = formulation.reconciliation.effective.abv ?? formulation.theoretical.abv ?? 0;
  if (solera?.preProofComplete && finalVolume <= 0 && (product.final_volume_gal ?? 0) > 0) {
    finalVolume = product.final_volume_gal;
    finalAbv = product.final_abv ?? finalAbv;
  }

  if (finalVolume <= 0) {
    throw new Error('Expected batch volume must be greater than zero.');
  }

  runQuery(
    `UPDATE blend_products SET
      status = 'executed',
      executed_at = datetime('now'),
      final_volume_gal = ?,
      final_abv = ?,
      base_spirit_volume_gal = ?,
      base_spirit_abv = ?,
      source_holding_tank_equipment_id = ?,
      output_holding_tank_equipment_id = ?
     WHERE id = ?`,
    [
      finalVolume,
      finalAbv,
      sources[0]?.volume_gal ?? product.base_spirit_volume_gal,
      sources[0]?.abv ?? product.base_spirit_abv,
      blendFloorEquipmentFk(sources[0]?.holding_tank_equipment_id ?? product.source_holding_tank_equipment_id),
      outputTankId,
      id,
    ],
  );

  if (proofing.applies && proofing.ok) {
    const version = queryOne<{ version_number: number }>(
      'SELECT COALESCE(MAX(version_number), 0) AS version_number FROM blend_formula_versions WHERE blend_product_id = ?',
      [id],
    );
    insertRow(
      `INSERT INTO blend_formula_versions (blend_product_id, version_number, snapshot_json, notes)
       VALUES (?, ?, ?, ?)`,
      [
        id,
        (version?.version_number ?? 0) + 1,
        proofing.snapshot,
        'Posted proofing calculation. This snapshot is not recomputed when the engine changes.',
      ],
    );
  }

  syncHoldingTankStatuses();
}

/**
 * Reverse an executed blend. The blending page requires an administrator email and password first.
 * Restores inventory and the volume that was in each chosen barrel, and removes
 * the finished batch from the output-tank ledger by returning status to approved.
 */
export function undoBlendProduction(id: number): void {
  const __remote = forwardProductionMutation('undoBlendProduction', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const product = queryOne<BlendProduct>('SELECT * FROM blend_products WHERE id = ?', [id]);
  if (!product) throw new Error('Blend formula not found.');
  if (product.status !== 'executed') {
    throw new Error('Only executed batches can be undone. Bottled or blended batches cannot be reversed here.');
  }

  const outputTankId = product.output_holding_tank_equipment_id;
  if (outputTankId && product.final_volume_gal > 0.001) {
    const outputContents = getHoldingTankContents(outputTankId);
    if (outputContents.volume_gal + 0.01 < product.final_volume_gal) {
      const tank = queryOne<{ name: string }>(
        'SELECT name FROM floor_equipment WHERE id = ?',
        [outputTankId],
      );
      throw new Error(
        `${tank?.name ?? 'Output tank'} holds ${outputContents.volume_gal.toFixed(1)} gal; `
        + `this batch added ${product.final_volume_gal.toFixed(1)} gal. `
        + 'Transfer or adjust spirit before undoing production.',
      );
    }
  }

  const spiritSources = getBlendSpiritSources(id);
  const soleraUndo = parseBarrelSoleraFromNotes(product.notes ?? '');
  if (soleraUndo?.returns?.length) {
    reverseBarrelSoleraReturns(soleraUndo.returns);
  }

  const restoredBarrels = new Set<number>();
  for (const source of spiritSources) {
    if (!source.barrel_id || restoredBarrels.has(source.barrel_id)) continue;
    const restoreGal = gallonsRestoredToEmptiedBarrel(spiritSources, source.barrel_id);
    if (restoreGal <= 0) continue;
    restoredBarrels.add(source.barrel_id);
    const barrel = queryOne<{ current_volume_gal: number }>(
      'SELECT current_volume_gal FROM barrels WHERE id = ?',
      [source.barrel_id],
    );
    if (!barrel) continue;
    const restored = barrel.current_volume_gal + restoreGal;
    const nextStatus = restored > 0.01 ? 'aging' : 'empty';
    runQuery(
      'UPDATE barrels SET current_volume_gal = ?, status = ? WHERE id = ?',
      [restored, nextStatus, source.barrel_id],
    );
    runQuery(
      `UPDATE blend_spirit_sources
       SET emptied_volume_gal = NULL
       WHERE blend_product_id = ? AND barrel_id = ?`,
      [id, source.barrel_id],
    );
  }

  const ingredients = getBlendIngredients(id);
  for (const deduction of inventoryDeductionsForBlend(ingredients)) {
    adjustInventory(deduction.id, deduction.quantity, {
      kind: 'blend',
      reference: product.batch_number,
      summary: 'Blend production undone',
    });
  }

  runQuery(
    `UPDATE blend_products SET status = 'approved', executed_at = NULL WHERE id = ?`,
    [id],
  );

  syncHoldingTankStatuses();
}

/** Save post-production lab measurements on an executed batch. */
export function saveBlendVerification(
  id: number,
  data: Pick<BlendProduct, 'actual_abv' | 'actual_volume_gal' | 'actual_weight_lbs' | 'actual_brix'>,
): void {
  const __remote = forwardProductionMutation('saveBlendVerification', [id, data]);
  if (__remote.forwarded) return __remote.value as never;

  const product = queryOne<{ status: string }>('SELECT status FROM blend_products WHERE id = ?', [id]);
  if (!product) throw new Error('Blend not found.');
  assertEnteredAbv(data.actual_abv, 'Measured ABV');
  if (product.status !== 'executed' && product.status !== 'bottled' && product.status !== 'blended') {
    throw new Error('Final measurements can only be saved after production.');
  }
  runQuery(
    `UPDATE blend_products SET actual_abv = ?, actual_volume_gal = ?, actual_weight_lbs = ?, actual_brix = ? WHERE id = ?`,
    [data.actual_abv, data.actual_volume_gal, data.actual_weight_lbs, data.actual_brix, id],
  );
}

export function deleteBlendProduct(id: number): void {
  const __remote = forwardProductionMutation('deleteBlendProduct', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const product = queryOne<{ status: string }>('SELECT status FROM blend_products WHERE id = ?', [id]);
  if (product?.status === 'executed' || product?.status === 'bottled' || product?.status === 'blended') {
    throw new Error('Cannot delete an executed blend.');
  }
  runQuery('DELETE FROM blend_spirit_sources WHERE blend_product_id = ?', [id]);
  runQuery('DELETE FROM blend_ingredients WHERE blend_product_id = ?', [id]);
  runQuery('DELETE FROM blend_formula_versions WHERE blend_product_id = ?', [id]);
  runQuery('DELETE FROM blend_products WHERE id = ?', [id]);
}

// ── Reports & Dashboard ────────────────────────────────────

export function getProductionSummary(reportMonth?: string, heartsMonth = reportMonth): ProductionSummary {
  const activeMashes = queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM mash_batches WHERE status IN ('mashing', 'fermenting')",
  )?.count ?? 0;

  const activeFermentations = countActiveFermentations(queryAll<{
    equipment_id: number;
    volume_gal: number;
    status: string;
  }>(`
    SELECT a.floor_equipment_id as equipment_id, a.volume_gal, COALESCE(a.status, m.status) as status
    FROM mash_fermenter_assignments a
    JOIN mash_batches m ON m.id = a.mash_batch_id
    JOIN floor_equipment fe ON fe.id = a.floor_equipment_id
    WHERE fe.equipment_type = 'fermenter'
  `).map((row) => ({
    equipmentId: row.equipment_id,
    volumeGal: row.volume_gal,
    status: row.status,
  })));

  const activeRuns = queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM distillation_runs WHERE status IN ('planned', 'running')",
  )?.count ?? 0;

  const barrelsAging = queryOne<{ count: number }>(
    "SELECT COUNT(*) as count FROM barrels WHERE status = 'aging'",
  )?.count ?? 0;

  const totalHeartsGal = heartsMonth
    ? queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(c.volume_gal), 0) as total
       FROM distillation_cuts c
       JOIN distillation_runs r ON r.id = c.distillation_run_id
       WHERE c.cut_type = 'hearts' AND strftime('%Y-%m', r.run_date) = ?`,
      [heartsMonth],
    )?.total ?? 0
    : queryOne<{ total: number }>(
      "SELECT COALESCE(SUM(volume_gal), 0) as total FROM distillation_cuts WHERE cut_type = 'hearts'",
    )?.total ?? 0;

  const bottlesThisMonth = reportMonth
    ? queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(l.bottle_count), 0) as total
       FROM bottling_run_lines l
       JOIN bottling_runs r ON r.id = l.bottling_run_id
       WHERE strftime('%Y-%m', r.bottling_date) = ?
         AND COALESCE(r.status, 'complete') != 'planned'`,
      [reportMonth],
    )?.total ?? queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(bottle_count), 0) as total FROM bottling_runs
       WHERE strftime('%Y-%m', bottling_date) = ?
         AND COALESCE(status, 'complete') != 'planned'`,
      [reportMonth],
    )?.total ?? 0
    : queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(l.bottle_count), 0) as total
       FROM bottling_run_lines l
       JOIN bottling_runs r ON r.id = l.bottling_run_id
       WHERE COALESCE(r.status, 'complete') != 'planned'`,
    )?.total ?? queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(bottle_count), 0) as total FROM bottling_runs
       WHERE COALESCE(status, 'complete') != 'planned'`,
    )?.total ?? 0;

  const bottleSizeRows = queryAll<{ bottle_size_ml: number; bottle_count: number }>(
    reportMonth
      ? `SELECT l.bottle_size_ml, SUM(l.bottle_count) as bottle_count
         FROM bottling_run_lines l
         JOIN bottling_runs r ON r.id = l.bottling_run_id
         WHERE l.bottle_count > 0 AND l.bottle_size_ml > 0
           AND strftime('%Y-%m', r.bottling_date) = ?
           AND COALESCE(r.status, 'complete') != 'planned'
         GROUP BY l.bottle_size_ml
         ORDER BY l.bottle_size_ml DESC`
      : `SELECT l.bottle_size_ml, SUM(l.bottle_count) as bottle_count
         FROM bottling_run_lines l
         JOIN bottling_runs r ON r.id = l.bottling_run_id
         WHERE l.bottle_count > 0 AND l.bottle_size_ml > 0
           AND COALESCE(r.status, 'complete') != 'planned'
         GROUP BY l.bottle_size_ml
         ORDER BY l.bottle_size_ml DESC`,
    reportMonth ? [reportMonth] : [],
  );
  const bottlesBySize = bottleSizeRows.map((row) => ({
    sizeMl: row.bottle_size_ml,
    count: row.bottle_count,
  }));

  const lowStockItems = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM inventory_items WHERE quantity <= reorder_level',
  )?.count ?? 0;

  return { activeMashes, activeFermentations, activeRuns, barrelsAging, totalHeartsGal, bottlesThisMonth, bottlesBySize, lowStockItems };
}

export function getYieldReports(reportMonth?: string): YieldReport[] {
  const monthClause = reportMonth
    ? "AND strftime('%Y-%m', r.run_date) = ?"
    : '';
  const params = reportMonth ? [reportMonth] : [];

  return queryAll<YieldReport>(`
    SELECT
      m.batch_number as mashBatchNumber,
      m.grain_lbs as grainLbs,
      m.water_gal as washVolumeGal,
      COALESCE(SUM(CASE WHEN c.cut_type = 'hearts' THEN c.volume_gal ELSE 0 END), 0) as heartsVolumeGal,
      COALESCE(AVG(CASE WHEN c.cut_type = 'hearts' THEN c.abv END), 0) as heartsAbv,
      COALESCE(SUM(CASE WHEN c.cut_type = 'hearts' THEN c.volume_gal * c.abv / 100 ELSE 0 END), 0) as gpa,
      CASE WHEN m.grain_lbs > 0
        THEN ROUND(COALESCE(SUM(CASE WHEN c.cut_type = 'hearts' THEN c.volume_gal * c.abv / 100 ELSE 0 END), 0) / m.grain_lbs * 100, 1)
        ELSE 0
      END as yieldPercent
    FROM mash_batches m
    INNER JOIN distillation_runs r ON r.source_mash_batch_id = m.id
    LEFT JOIN distillation_cuts c ON c.distillation_run_id = r.id
    WHERE 1=1 ${monthClause}
    GROUP BY m.id
    HAVING heartsVolumeGal > 0
    ORDER BY m.start_date DESC
  `, params);
}

/** Month buckets for the productivity graph. Months are YYYY-MM. */
export function getMonthlyProduction(): MonthlyProduction[] {
  const hearts = queryAll<{ month: string | null; hearts_gal: number; pure_alcohol_gal: number }>(`
    SELECT
      strftime('%Y-%m', r.run_date) as month,
      COALESCE(SUM(c.volume_gal), 0) as hearts_gal,
      COALESCE(SUM(c.volume_gal * c.abv / 100.0), 0) as pure_alcohol_gal
    FROM distillation_cuts c
    JOIN distillation_runs r ON r.id = c.distillation_run_id
    WHERE c.cut_type = 'hearts'
      AND r.status IN ('running', 'complete')
    GROUP BY month
  `);
  const runs = queryAll<{ month: string | null; runs: number }>(`
    SELECT strftime('%Y-%m', run_date) as month, COUNT(*) as runs
    FROM distillation_runs
    WHERE status = 'complete'
    GROUP BY month
  `);
  const bottles = queryAll<{ month: string | null; bottles: number }>(`
    SELECT month, SUM(bottles) as bottles
    FROM (
      SELECT
        strftime('%Y-%m', r.bottling_date) as month,
        CASE
          WHEN COALESCE((
            SELECT SUM(l.bottle_count) FROM bottling_run_lines l WHERE l.bottling_run_id = r.id
          ), 0) > 0
          THEN (
            SELECT SUM(l.bottle_count) FROM bottling_run_lines l WHERE l.bottling_run_id = r.id
          )
          ELSE r.bottle_count
        END as bottles
      FROM bottling_runs r
      WHERE COALESCE(r.status, 'complete') != 'planned'
    )
    GROUP BY month
  `);

  const fermentations = queryAll<{ month: string | null; fermentations: number }>(`
    SELECT month, COUNT(*) as fermentations
    FROM (
      SELECT strftime('%Y-%m', COALESCE(NULLIF(TRIM(m.fermentation_start_date), ''), m.start_date)) as month
      FROM mash_fermenter_assignments a
      JOIN mash_batches m ON m.id = a.mash_batch_id
      UNION ALL
      SELECT strftime('%Y-%m', COALESCE(NULLIF(TRIM(m.fermentation_start_date), ''), m.start_date)) as month
      FROM distillation_runs r
      JOIN mash_batches m ON m.id = r.source_mash_batch_id
      WHERE r.run_type IN ('wash', 'heavy_rum')
        AND r.source_fermenter_equipment_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM mash_fermenter_assignments a
          WHERE a.mash_batch_id = r.source_mash_batch_id
            AND a.floor_equipment_id = r.source_fermenter_equipment_id
        )
      GROUP BY m.id, r.source_fermenter_equipment_id
      UNION ALL
      SELECT strftime('%Y-%m', COALESCE(NULLIF(TRIM(m.fermentation_start_date), ''), m.start_date)) as month
      FROM mash_batches m
      WHERE m.status IN ('fermenting', 'complete', 'discarded')
        AND NOT EXISTS (
          SELECT 1 FROM mash_fermenter_assignments a WHERE a.mash_batch_id = m.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM distillation_runs r
          WHERE r.source_mash_batch_id = m.id
            AND r.source_fermenter_equipment_id IS NOT NULL
        )
    )
    GROUP BY month
  `);

  const byMonth = new Map<string, MonthlyProduction>();
  const bucket = (month: string | null): MonthlyProduction | null => {
    if (!month || !/^\d{4}-\d{2}$/.test(month)) return null;
    const existing = byMonth.get(month);
    if (existing) return existing;
    const created: MonthlyProduction = {
      month,
      heartsGal: 0,
      pureAlcoholGal: 0,
      bottles: 0,
      runs: 0,
      fermentations: 0,
    };
    byMonth.set(month, created);
    return created;
  };

  for (const row of hearts) {
    const month = bucket(row.month);
    if (!month) continue;
    month.heartsGal += row.hearts_gal;
    month.pureAlcoholGal += row.pure_alcohol_gal;
  }
  for (const row of runs) {
    const month = bucket(row.month);
    if (!month) continue;
    month.runs += row.runs;
  }
  for (const row of bottles) {
    const month = bucket(row.month);
    if (!month) continue;
    month.bottles += row.bottles;
  }
  for (const row of fermentations) {
    const month = bucket(row.month);
    if (!month) continue;
    month.fermentations += row.fermentations;
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function getAllFloorEquipmentWithContext(): FloorEquipmentView[] {
  return getFloorPlans().flatMap((plan) => getFloorEquipmentWithContext(plan.id));
}

function collectionVesselContentsDetail(vesselId: number, volumeGal: number): string {
  if (!(volumeGal > 0.05)) return '';
  const distilled = holdingTankDistillationContents(vesselId, volumeGal);
  if (distilled) return distilled;
  const stored = getCollectionVesselStoredCutType(vesselId);
  const stillageGal = queryOne<{ volume: number }>(`
    SELECT COALESCE(SUM(stillage_volume_gal), 0) as volume
    FROM distillation_runs
    WHERE stillage_holding_tank_equipment_id = ?
      AND status = 'complete'
      AND COALESCE(stillage_discarded, 0) = 0
      AND COALESCE(stillage_volume_gal, 0) > 0
  `, [vesselId])?.volume ?? 0;
  return collectionVesselContentsLabel({ volumeGal, stored, stillageGal })
    ?? getHoldingTankIntakeHistory(vesselId, 1)[0]?.summary
    ?? '';
}

export function getEquipmentVolumeReport(): EquipmentVolumeReport[] {
  const equipment = getAllFloorEquipmentWithContext();
  return equipment.map((eq) => {
    if (isSpiritLedgerEquipmentType(eq.equipment_type)) {
      const contents = getHoldingTankContents(eq.id);
      const hasLiquid = contents.volume_gal > 0.05;
      const contentsLabel = hasLiquid
        ? (holdingTankContentsLabel(eq.id, contents.volume_gal)?.trim() || '')
        : '';
      const detail = !hasLiquid
        ? ''
        : contentsLabel
          || (eq.equipment_type === 'collection_vessel'
            ? collectionVesselContentsDetail(eq.id, contents.volume_gal)
            : contents.run_count > 0
              ? `${contents.run_count} distillation run${contents.run_count === 1 ? '' : 's'} · ${contents.cut_count} cut${contents.cut_count === 1 ? '' : 's'}`
              : '');
      return {
        id: eq.id,
        name: eq.name,
        equipment_type: eq.equipment_type,
        status: eq.status,
        capacity_gal: eq.capacity_gal,
        volume_gal: contents.volume_gal,
        abv: contents.volume_gal > 0 ? contents.abv : null,
        detail,
      };
    }

    if (eq.equipment_type === 'fermenter' || eq.equipment_type === 'mash_tun') {
      return {
        id: eq.id,
        name: eq.name,
        equipment_type: eq.equipment_type,
        status: eq.status,
        capacity_gal: eq.capacity_gal,
        volume_gal: eq.active_volume_gal ?? 0,
        abv: null,
        detail: eq.active_batch_number ? `Wash ${eq.active_batch_number}` : '',
      };
    }

    if (eq.equipment_type === 'pot_still' || eq.equipment_type === 'column_still') {
      const running = queryOne<{ batch_number: string; charge_volume_gal: number; charge_abv: number | null; status: string; run_type: string; source_holding_tank_equipment_id: number | null }>(
        `SELECT batch_number, charge_volume_gal, charge_abv, status, run_type, source_holding_tank_equipment_id FROM distillation_runs
         WHERE still_name = ? AND status = 'running'
         ORDER BY run_date DESC LIMIT 1`,
        [eq.name],
      );
      const planned = running ? null : queryOne<{ batch_number: string; charge_volume_gal: number; charge_abv: number | null; status: string; run_type: string; source_holding_tank_equipment_id: number | null }>(
        `SELECT batch_number, charge_volume_gal, charge_abv, status, run_type, source_holding_tank_equipment_id FROM distillation_runs
         WHERE still_name = ? AND status = 'planned'
         ORDER BY run_date DESC LIMIT 1`,
        [eq.name],
      );
      const run = running ?? planned;
      let detail = running
        ? `Run ${running.batch_number} (running)`
        : planned
          ? `Planned ${planned.batch_number} (view only)`
          : '';
      if (
        run
        && isTankSourcedRun(run.run_type as DistillationRunType)
        && run.source_holding_tank_equipment_id
      ) {
        const tankName = queryOne<{ name: string }>(
          'SELECT name FROM floor_equipment WHERE id = ?',
          [run.source_holding_tank_equipment_id],
        )?.name;
        if (tankName) {
          const prefix = stillChargeSourcePhrase(run.run_type);
          detail = `${prefix} ${tankName} · ${detail}`;
        }
      }
      return {
        id: eq.id,
        name: eq.name,
        equipment_type: eq.equipment_type,
        status: eq.status,
        capacity_gal: eq.capacity_gal,
        volume_gal: running?.charge_volume_gal ?? 0,
        abv: running?.charge_abv ?? null,
        detail,
      };
    }

    return {
      id: eq.id,
      name: eq.name,
      equipment_type: eq.equipment_type,
      status: eq.status,
      capacity_gal: eq.capacity_gal,
      volume_gal: 0,
      abv: null,
      detail: '',
    };
  });
}

export function generateBatchNumber(prefix: 'W' | 'M' | 'D' | 'BT' | 'BL'): string {
  const year = new Date().getFullYear();
  const table = prefix === 'W' || prefix === 'M'
    ? 'mash_batches'
    : prefix === 'D'
      ? 'distillation_runs'
      : prefix === 'BL'
        ? 'blend_products'
        : 'bottling_runs';
  const count = queryOne<{ count: number }>(
    `SELECT COUNT(*) as count FROM ${table} WHERE batch_number LIKE ?`,
    [`${prefix}-${year}-%`],
  )?.count ?? 0;
  return `${prefix}-${year}-${String(count + 1).padStart(3, '0')}`;
}

// ── Floor Plan ─────────────────────────────────────────────

export function getFloorPlans(): FloorPlan[] {
  return queryAll<FloorPlan>('SELECT * FROM floor_plans ORDER BY id');
}

export function getFloorPlan(id?: number): FloorPlan {
  if (id != null) {
    return queryOne<FloorPlan>('SELECT * FROM floor_plans WHERE id = ?', [id])
      ?? getFloorPlans()[0]
      ?? { id: 1, name: 'Inside', width_ft: 160, height_ft: 120, notes: '' };
  }
  return getFloorPlans()[0]
    ?? { id: 1, name: 'Inside', width_ft: 160, height_ft: 120, notes: '' };
}

export function addFloorPlan(
  name: string,
  width_ft = 160,
  height_ft = 120,
): number {
  const __remote = forwardProductionMutation('addFloorPlan', [name, width_ft, height_ft]);
  if (__remote.forwarded) return __remote.value as never;

  return insertRow(
    `INSERT INTO floor_plans (name, width_ft, height_ft, notes) VALUES (?, ?, ?, '')`,
    [name.trim(), width_ft, height_ft],
  );
}

export function saveFloorPlan(plan: Omit<FloorPlan, 'id'>, id = 1): void {
  const __remote = forwardProductionMutation('saveFloorPlan', [plan, id]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery(
    `UPDATE floor_plans SET name=?, width_ft=?, height_ft=?, notes=? WHERE id=?`,
    [plan.name, plan.width_ft, plan.height_ft, plan.notes, id],
  );
}

export function getFloorEquipment(planId = 1): FloorEquipment[] {
  syncFermenterAndStillStatuses();
  return queryAll<FloorEquipment>(
    'SELECT * FROM floor_equipment WHERE floor_plan_id = ? ORDER BY name',
    [planId],
  );
}

export function getFloorEquipmentWithContext(planId = 1): FloorEquipmentView[] {
  syncHoldingTankStatuses();
  const equipment = getFloorEquipment(planId);
  return equipment.map((eq) => {
    if (isSpiritLedgerEquipmentType(eq.equipment_type)) {
      const contents = getHoldingTankContents(eq.id);
      if (contents.volume_gal <= 0) return eq;
      return {
        ...eq,
        active_volume_gal: contents.volume_gal,
        active_abv: contents.abv,
        active_run_count: contents.run_count,
        active_liquid_name: holdingTankContentsLabel(eq.id, contents.volume_gal) ?? undefined,
      };
    }
    if (eq.equipment_type === 'mash_tun') {
      let wash = eq.linked_mash_batch_id
        ? queryOne<{ batch_number: string; water_gal: number; status: string }>(
          'SELECT batch_number, water_gal, status FROM mash_batches WHERE id = ?',
          [eq.linked_mash_batch_id],
        )
        : null;
      if (wash?.status !== 'mashing') {
        const primary = getPrimaryWashTank();
        if (primary && primary.id === eq.id) {
          wash = queryOne<{ batch_number: string; water_gal: number; status: string }>(
            `SELECT batch_number, water_gal, status FROM mash_batches
             WHERE status = 'mashing'
             ORDER BY id DESC LIMIT 1`,
          );
        }
      }
      if (wash?.status === 'mashing') {
        return {
          ...eq,
          active_batch_number: wash.batch_number,
          active_volume_gal: wash.water_gal,
          active_mash_status: 'mashing',
        };
      }
    }
    if (eq.equipment_type === 'pot_still' || eq.equipment_type === 'column_still') {
      const running = queryOne<{
        batch_number: string;
        charge_volume_gal: number;
        charge_abv: number | null;
        charge_liquid_label: string | null;
        run_type: string;
      }>(
        `SELECT batch_number, charge_volume_gal, charge_abv, charge_liquid_label, run_type
         FROM distillation_runs
         WHERE still_name = ? AND status = 'running'
         ORDER BY run_date DESC LIMIT 1`,
        [eq.name],
      );
      if (!running || !(running.charge_volume_gal > 0.05)) return eq;
      const label = running.charge_liquid_label?.trim()
        || (running.charge_abv != null ? `${running.charge_abv.toFixed(1)}% ABV` : '');
      return {
        ...eq,
        active_volume_gal: running.charge_volume_gal,
        active_abv: running.charge_abv ?? undefined,
        active_batch_number: running.batch_number,
        active_liquid_name: label || `Run ${running.batch_number}`,
      };
    }
    if (eq.equipment_type !== 'fermenter') return eq;
    const info = queryOne<{
      mash_batch_id: number;
      batch_number: string;
      volume_gal: number;
      status: string;
      actual_brix: number | null;
      target_brix: number | null;
      expected_completion_date: string | null;
    }>(`
      SELECT m.id AS mash_batch_id, m.batch_number, a.volume_gal,
             COALESCE(a.status, m.status) as status, m.actual_brix, m.target_brix,
             m.expected_completion_date
      FROM mash_fermenter_assignments a
      JOIN mash_batches m ON m.id = a.mash_batch_id
      WHERE a.floor_equipment_id = ? AND a.volume_gal > 0.01
        AND COALESCE(a.status, 'fermenting') != 'discarded'
      LIMIT 1
    `, [eq.id]);
    if (!info || !fermenterShowsAssignedWash(info.status as MashStatus)) return eq;
    const logBrix = getLatestFermentationBrix(info.mash_batch_id, eq.id);
    const active_start_brix = info.actual_brix ?? info.target_brix ?? null;
    const active_latest_brix = logBrix ?? info.actual_brix ?? info.target_brix ?? null;
    return {
      ...eq,
      active_batch_number: info.batch_number,
      active_volume_gal: info.volume_gal,
      active_mash_status: info.status as FloorEquipmentView['active_mash_status'],
      active_start_brix,
      active_latest_brix,
      active_expected_completion_date: info.expected_completion_date,
    };
  });
}

export function getAllFloorEquipment(): FloorEquipment[] {
  return queryAll<FloorEquipment>(
    'SELECT * FROM floor_equipment ORDER BY equipment_type, name COLLATE NOCASE',
  );
}

export function getEquipmentMaintenanceLog(
  equipmentId: number,
  limit = 100,
): EquipmentMaintenanceLogView[] {
  return queryAll(
    `SELECT l.*, fe.name AS equipment_name
     FROM equipment_maintenance_log l
     JOIN floor_equipment fe ON fe.id = l.floor_equipment_id
     WHERE l.floor_equipment_id = ?
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ?`,
    [equipmentId, limit],
  );
}

const EQUIPMENT_MAINTENANCE_LOG_SELECT = `SELECT l.*, fe.name AS equipment_name
     FROM equipment_maintenance_log l
     JOIN floor_equipment fe ON fe.id = l.floor_equipment_id
     ORDER BY l.created_at DESC, l.id DESC`;

export function getAllEquipmentMaintenanceLog(limit = 500): EquipmentMaintenanceLogView[] {
  return queryAll(
    `${EQUIPMENT_MAINTENANCE_LOG_SELECT}
     LIMIT ?`,
    [limit],
  );
}

/** Full maintenance and cleaning history for Reports. The working page keeps the latest 10. */
export function getEquipmentMaintenanceReportLog(): EquipmentMaintenanceLogView[] {
  return queryAll(EQUIPMENT_MAINTENANCE_LOG_SELECT);
}

/** Cleaning log rows for the daily staff sheet: tanks, fermenters, and stills. */
/** Latest “needs cleaning” timestamp for each unit currently in cleaning status. */
export function getCleaningFlaggedAtByEquipmentId(): Map<number, string> {
  const rows = queryAll<{ floor_equipment_id: number; flagged_at: string | null }>(`
    SELECT fe.id AS floor_equipment_id, (
      SELECT l.created_at
      FROM equipment_maintenance_log l
      WHERE l.floor_equipment_id = fe.id AND l.event_type = 'needs_cleaning'
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT 1
    ) AS flagged_at
    FROM floor_equipment fe
    WHERE fe.status = 'cleaning'
  `);
  const map = new Map<number, string>();
  for (const row of rows) {
    if (row.flagged_at) map.set(row.floor_equipment_id, row.flagged_at);
  }
  return map;
}

export function getTankCleaningLog(): {
  id: number;
  equipmentId: number;
  equipmentName: string;
  equipmentType: string;
  eventType: 'needs_cleaning' | 'marked_cleaned';
  createdAt: string;
  recordedBy: string;
  status: string;
}[] {
  return queryAll<{
    id: number;
    equipment_id: number;
    equipment_name: string;
    equipment_type: string;
    event_type: 'needs_cleaning' | 'marked_cleaned';
    created_at: string;
    recorded_by: string;
    status: string;
  }>(`
    SELECT l.id, l.floor_equipment_id as equipment_id, fe.name as equipment_name,
           fe.equipment_type, l.event_type, l.created_at,
           l.recorded_by_user_name as recorded_by, fe.status
    FROM equipment_maintenance_log l
    JOIN floor_equipment fe ON fe.id = l.floor_equipment_id
    WHERE l.event_type IN ('needs_cleaning', 'marked_cleaned')
      AND fe.equipment_type IN (${CALENDAR_CLEANING_EQUIPMENT_TYPES.map(() => '?').join(', ')})
    ORDER BY l.created_at, l.id
  `, [...CALENDAR_CLEANING_EQUIPMENT_TYPES]).map((row) => ({
    id: row.id,
    equipmentId: row.equipment_id,
    equipmentName: row.equipment_name,
    equipmentType: row.equipment_type,
    eventType: row.event_type,
    createdAt: row.created_at,
    recordedBy: row.recorded_by,
    status: row.status,
  }));
}

export function updateEquipmentMaintenance(
  equipmentId: number,
  maintenance_status: EquipmentMaintenanceStatus | null,
  maintenance_notes: string,
  recordedByUserId: number,
  recordedByUserName: string,
): void {
  const __remote = forwardProductionMutation('updateEquipmentMaintenance', [equipmentId, maintenance_status, maintenance_notes, recordedByUserId, recordedByUserName]);
  if (__remote.forwarded) return __remote.value as never;

  if (!recordedByUserId) {
    throw new Error('Select who recorded this maintenance action.');
  }
  runQuery(
    'UPDATE floor_equipment SET maintenance_status=?, maintenance_notes=? WHERE id=?',
    [maintenance_status, maintenance_notes.trim(), equipmentId],
  );
  appendEquipmentMaintenanceLog({
    floor_equipment_id: equipmentId,
    event_type: maintenance_status ? 'maintenance_set' : 'returned_to_service',
    maintenance_status,
    notes: maintenance_notes,
    recorded_by_user_id: recordedByUserId,
    recorded_by_user_name: recordedByUserName,
  });
}

export function getEquipmentTypeOptions(): { value: string; label: string; icon: string }[] {
  const custom = queryAll<{ name: string; icon: string | null }>(
    'SELECT name, icon FROM equipment_types ORDER BY name COLLATE NOCASE',
  );
  return [
    ...EQUIPMENT_TYPES.map((type) => ({ value: type.value, label: type.label, icon: type.value })),
    ...custom.map((row) => ({
      value: row.name,
      label: row.name,
      icon: resolveEquipmentIcon(row.icon, 'other'),
    })),
  ];
}

export function addEquipmentType(name: string, icon = 'other'): string {
  const __remote = forwardProductionMutation('addEquipmentType', [name, icon]);
  if (__remote.forwarded) return __remote.value as never;

  const normalized = normalizeEquipmentTypeName(name);
  const existing = queryAll<{ name: string }>('SELECT name FROM equipment_types');
  const error = equipmentTypeNameError(normalized, existing.map((row) => row.name));
  if (error) throw new Error(error);
  insertRow(
    'INSERT INTO equipment_types (name, icon) VALUES (?, ?)',
    [normalized, resolveEquipmentIcon(icon, 'other')],
  );
  return normalized;
}

export interface CustomEquipmentType {
  id: number;
  name: string;
  icon: string;
  equipment_count: number;
}

export function getCustomEquipmentTypes(): CustomEquipmentType[] {
  return queryAll<CustomEquipmentType>(`
    SELECT t.id, t.name, t.icon,
      (
        SELECT COUNT(*)
        FROM floor_equipment fe
        WHERE fe.equipment_type = t.name COLLATE NOCASE
      ) as equipment_count
    FROM equipment_types t
    ORDER BY t.name COLLATE NOCASE
  `);
}

export function deleteEquipmentType(name: string): void {
  const __remote = forwardProductionMutation('deleteEquipmentType', [name]);
  if (__remote.forwarded) return __remote.value as never;

  const normalized = normalizeEquipmentTypeName(name);
  const row = queryOne<{ id: number; name: string }>(
    'SELECT id, name FROM equipment_types WHERE name = ? COLLATE NOCASE',
    [normalized],
  );
  if (!row) throw new Error('Equipment type not found.');
  const count = queryOne<{ count: number }>(
    'SELECT COUNT(*) as count FROM floor_equipment WHERE equipment_type = ? COLLATE NOCASE',
    [row.name],
  )?.count ?? 0;
  const error = equipmentTypeDeleteError(row.name, count);
  if (error) throw new Error(error);
  runQuery('DELETE FROM equipment_types WHERE id = ?', [row.id]);
}

function assertUniqueFloorEquipmentName(name: string, excludeId?: number): string {
  const normalized = normalizeFloorEquipmentName(name);
  if (!normalized) throw new Error(floorEquipmentNameConflictMessage(''));
  const duplicate = queryOne<{ id: number }>(
    `SELECT id FROM floor_equipment WHERE lower(trim(name)) = lower(?) AND id != ?`,
    [normalized, excludeId ?? 0],
  );
  if (duplicate) throw new Error(floorEquipmentNameConflictMessage(normalized));
  return normalized;
}

export function saveFloorEquipment(
  item: Omit<FloorEquipment, 'id' | 'created_at'>,
  id?: number,
): void {
  const __remote = forwardProductionMutation('saveFloorEquipment', [item, id]);
  if (__remote.forwarded) return __remote.value as never;

  const equipmentName = assertUniqueFloorEquipmentName(item.name, id);
  const maintenanceStatus = item.maintenance_status ?? null;
  const maintenanceNotes = item.maintenance_notes ?? '';
  const icon = resolveEquipmentIcon(item.icon, item.equipment_type);
  const previous = id
    ? queryOne<{ status: string }>('SELECT status FROM floor_equipment WHERE id = ?', [id])
    : undefined;
  let savedId = id ?? 0;
  if (id) {
    runQuery(
      `UPDATE floor_equipment SET floor_plan_id=?, name=?, equipment_type=?, icon=?, pos_x_ft=?, pos_y_ft=?, width_ft=?, depth_ft=?, capacity_gal=?, status=?, linked_mash_batch_id=?, notes=?, maintenance_status=?, maintenance_notes=? WHERE id=?`,
      [item.floor_plan_id, equipmentName, item.equipment_type, icon, item.pos_x_ft, item.pos_y_ft, item.width_ft, item.depth_ft, item.capacity_gal, item.status, item.linked_mash_batch_id, item.notes, maintenanceStatus, maintenanceNotes, id],
    );
    savedId = id;
  } else {
    savedId = insertRow(
      `INSERT INTO floor_equipment (floor_plan_id, name, equipment_type, icon, pos_x_ft, pos_y_ft, width_ft, depth_ft, capacity_gal, status, linked_mash_batch_id, notes, maintenance_status, maintenance_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [item.floor_plan_id, equipmentName, item.equipment_type, icon, item.pos_x_ft, item.pos_y_ft, item.width_ft, item.depth_ft, item.capacity_gal, item.status, item.linked_mash_batch_id, item.notes, maintenanceStatus, maintenanceNotes],
    );
  }
  recordStatusDateLog({
    recordKind: 'equipment',
    recordId: savedId,
    previousStatus: previous?.status,
    status: item.status,
  });
}

export function updateEquipmentPosition(id: number, pos_x_ft: number, pos_y_ft: number): void {
  const __remote = forwardProductionMutation('updateEquipmentPosition', [id, pos_x_ft, pos_y_ft]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery('UPDATE floor_equipment SET pos_x_ft=?, pos_y_ft=? WHERE id=?', [pos_x_ft, pos_y_ft, id]);
}

export function updateEquipmentProcessPosition(id: number, process_pos_x: number, process_pos_y: number): void {
  const __remote = forwardProductionMutation('updateEquipmentProcessPosition', [id, process_pos_x, process_pos_y]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery(
    'UPDATE floor_equipment SET process_pos_x=?, process_pos_y=? WHERE id=?',
    [process_pos_x, process_pos_y, id],
  );
}

export function moveEquipmentToPlan(
  equipmentId: number,
  planId: number,
  pos_x_ft = 4,
  pos_y_ft = 4,
): void {
  const __remote = forwardProductionMutation('moveEquipmentToPlan', [equipmentId, planId, pos_x_ft, pos_y_ft]);
  if (__remote.forwarded) return __remote.value as never;

  runQuery(
    'UPDATE floor_equipment SET floor_plan_id=?, pos_x_ft=?, pos_y_ft=? WHERE id=?',
    [planId, pos_x_ft, pos_y_ft, equipmentId],
  );
}

function detachFloorEquipment(id: number): void {
  // SQLite memory runs with foreign_keys OFF, so ON DELETE CASCADE never fires.
  // Drop these children before the piece is removed or Postgres rejects the persist.
  runQuery('DELETE FROM equipment_maintenance_log WHERE floor_equipment_id = ?', [id]);
  runQuery('DELETE FROM mash_fermenter_assignments WHERE floor_equipment_id = ?', [id]);
  runQuery('UPDATE fermentation_logs SET floor_equipment_id = NULL WHERE floor_equipment_id = ?', [id]);
  runQuery('UPDATE distillation_runs SET source_fermenter_equipment_id = NULL WHERE source_fermenter_equipment_id = ?', [id]);
  runQuery('UPDATE distillation_runs SET source_holding_tank_equipment_id = NULL WHERE source_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE distillation_runs SET dest_holding_tank_equipment_id = NULL WHERE dest_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE distillation_runs SET stillage_holding_tank_equipment_id = NULL WHERE stillage_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE distillation_cuts SET holding_tank_equipment_id = NULL WHERE holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE barrels SET source_holding_tank_equipment_id = NULL WHERE source_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE bottling_runs SET source_holding_tank_equipment_id = NULL WHERE source_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE bottling_runs SET return_holding_tank_equipment_id = NULL WHERE return_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE blend_products SET output_holding_tank_equipment_id = NULL WHERE output_holding_tank_equipment_id = ?', [id]);
  runQuery('UPDATE holding_tank_transfers SET dest_tank_equipment_id = NULL WHERE dest_tank_equipment_id = ?', [id]);
  runQuery('UPDATE production_status_logs SET floor_equipment_id = NULL WHERE floor_equipment_id = ?', [id]);

  const blends = queryAll<{ id: number }>(
    'SELECT id FROM blend_products WHERE source_holding_tank_equipment_id = ?',
    [id],
  );
  for (const blend of blends) {
    const other = queryOne<{ holding_tank_equipment_id: number }>(
      `SELECT holding_tank_equipment_id FROM blend_spirit_sources
       WHERE blend_product_id = ? AND holding_tank_equipment_id > 0 AND holding_tank_equipment_id != ?
       ORDER BY sort_order, id LIMIT 1`,
      [blend.id, id],
    );
    if (other) {
      runQuery(
        'UPDATE blend_products SET source_holding_tank_equipment_id = ? WHERE id = ?',
        [other.holding_tank_equipment_id, blend.id],
      );
    } else {
      runQuery('DELETE FROM blend_ingredients WHERE blend_product_id = ?', [blend.id]);
      runQuery('DELETE FROM blend_formula_versions WHERE blend_product_id = ?', [blend.id]);
      runQuery('DELETE FROM blend_spirit_sources WHERE blend_product_id = ?', [blend.id]);
      runQuery('DELETE FROM blend_products WHERE id = ?', [blend.id]);
    }
  }

  runQuery('DELETE FROM distillation_run_tank_sources WHERE holding_tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM barrel_fills WHERE source_holding_tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM bottling_run_returns WHERE holding_tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM bottling_run_equipment WHERE floor_equipment_id = ?', [id]);
  runQuery('DELETE FROM blend_spirit_sources WHERE holding_tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM holding_tank_transfers WHERE source_tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM holding_tank_opening_balances WHERE tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM holding_tank_volume_variances WHERE tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM holding_tank_dilutions WHERE tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM tank_set_volume_requests WHERE tank_equipment_id = ?', [id]);
  runQuery('DELETE FROM discarded_fermentations WHERE source_fermenter_equipment_id = ?', [id]);
  runQuery(
    'DELETE FROM fermenter_wash_transfers WHERE source_fermenter_equipment_id = ? OR dest_fermenter_equipment_id = ?',
    [id, id],
  );
}

export function deleteFloorEquipment(id: number): void {
  const __remote = forwardProductionMutation('deleteFloorEquipment', [id]);
  if (__remote.forwarded) return __remote.value as never;

  const existing = queryOne<{ id: number }>('SELECT id FROM floor_equipment WHERE id = ?', [id]);
  if (!existing) return;

  detachFloorEquipment(id);
  deleteStatusDateLog('equipment', id);
  runQuery('DELETE FROM floor_equipment WHERE id = ?', [id]);
}
