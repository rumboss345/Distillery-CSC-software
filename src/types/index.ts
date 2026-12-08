import { ML_PER_US_GALLON } from '../lib/material-densities';

export type InventoryCategory = string;

export type MashStatus =
  | 'planned'
  | 'mashing'
  | 'fermenting'
  | 'complete'
  | 'discarded';

/** Status of one fermenter. A wash can have several of these at once. */
export type FermentationAssignmentStatus = 'fermenting' | 'complete' | 'discarded';

export type RunStatus = 'planned' | 'running' | 'complete';

export type DistillationRunType = 'wash' | 'low_wines' | 'vodka' | 'heavy_rum' | 'gin';

/** Where spirit-run proofing water is mixed. */
export type SpiritProofPlace = 'before_still' | 'in_still';

export type CutType = 'heads' | 'hearts' | 'tails';

export type SpiritTransferType = 'low_wines' | 'high_wines' | 'blended';

export type BarrelStatus = 'aging' | 'empty' | 'dumped';

export type EquipmentType =
  | 'fermenter'
  | 'mash_tun'
  | 'holding_tank'
  | 'stillage_tank'
  | 'collection_vessel'
  | 'pot_still'
  | 'column_still'
  | 'boiler'
  | 'pump'
  | 'hose'
  | 'other';

export type EquipmentStatus = 'empty' | 'in_use' | 'cleaning' | 'offline';

/** Out-of-service tagging from Equipment Maintenance (repair_note does not block use). */
export type EquipmentMaintenanceStatus = 'broken' | 'maintenance' | 'repair_note';

export type EquipmentMaintenanceLogEventType =
  | 'needs_cleaning'
  | 'marked_cleaned'
  | 'maintenance_set'
  | 'returned_to_service';

export interface EquipmentMaintenanceLogEntry {
  id: number;
  floor_equipment_id: number;
  event_type: EquipmentMaintenanceLogEventType;
  maintenance_status: EquipmentMaintenanceStatus | null;
  notes: string;
  recorded_by_user_id: number | null;
  recorded_by_user_name: string;
  created_at: string;
}

export interface EquipmentMaintenanceLogView extends EquipmentMaintenanceLogEntry {
  equipment_name: string;
}

export interface FloorPlan {
  id: number;
  name: string;
  width_ft: number;
  height_ft: number;
  notes: string;
}

export interface FloorEquipment {
  id: number;
  floor_plan_id: number;
  name: string;
  equipment_type: string;
  /** Visual icon. Empty uses the equipment type when that type has a picture. */
  icon: string;
  pos_x_ft: number;
  pos_y_ft: number;
  process_pos_x: number | null;
  process_pos_y: number | null;
  width_ft: number;
  depth_ft: number;
  capacity_gal: number;
  status: EquipmentStatus;
  linked_mash_batch_id: number | null;
  notes: string;
  maintenance_status: EquipmentMaintenanceStatus | null;
  maintenance_notes: string;
  cleaned_at: string | null;
  cleaned_by_user_id: number | null;
  cleaned_by_user_name: string | null;
  created_at: string;
}

export interface MashFermenterAssignment {
  id: number;
  mash_batch_id: number;
  floor_equipment_id: number;
  volume_gal: number;
  status: FermentationAssignmentStatus;
}

export interface FloorEquipmentView extends FloorEquipment {
  active_batch_number?: string;
  active_volume_gal?: number;
  active_abv?: number;
  active_run_count?: number;
  /** Blend product name when that finished batch is what the tank holds. */
  active_liquid_name?: string;
  active_mash_status?: MashStatus;
  /** Latest fermentation log Brix for this fermenter, or mash starting Brix if no logs yet. */
  active_latest_brix?: number | null;
  /** Wash starting gravity (actual or target Brix) for est. ABV on process view. */
  active_start_brix?: number | null;
  /** Expected done date of the wash in this fermenter. */
  active_expected_completion_date?: string | null;
}

export interface InventoryUsageLog {
  id: number;
  inventory_item_id: number;
  delta: number;
  balance_after: number | null;
  source_kind: string;
  source_ref: string;
  summary: string;
  changed_by: string;
  created_at: string;
}

export interface InventoryCostChange {
  id: number;
  inventory_item_id: number;
  previous_cost: number | null;
  new_cost: number | null;
  changed_by: string;
  /** UTC `YYYY-MM-DD HH:MM:SS`. The new cost applies from this moment. */
  changed_at: string;
}

export interface InventoryItem {
  id: number;
  name: string;
  category: InventoryCategory;
  unit: string;
  quantity: number;
  reorder_level: number;
  /** Purchase or standard cost per inventory unit (e.g. per lb, per bottle). Owner costing uses this. */
  cost_per_unit: number | null;
  notes: string;
  /** Bottle or package size in milliliters. Set for packaging items. */
  package_size_ml: number | null;
  /** Optional bulk density. Unknown density is never treated as water. */
  density_g_per_ml?: number | null;
  /** Source or reference temperature note for density. Not a temperature model. */
  density_reference?: string | null;
  /** Alcohol by volume when this ingredient contributes absolute alcohol. */
  abv?: number | null;
  /** Sucrose share of the ingredient mass, from 0 to 1. Null when the supplier spec is unknown. */
  sugar_mass_fraction?: number | null;
  /** Dissolved solids share of the ingredient mass, from 0 to 1. Null when unknown. */
  solids_mass_fraction?: number | null;
  /** Temperature the density was measured at, in °C. Not a gauging correction. */
  density_temp_c?: number | null;
  /** verified = accepted supplier or lab spec. estimated = entered but not confirmed. */
  spec_status?: 'verified' | 'estimated' | null;
  created_at: string;
  updated_at: string;
}

export interface Recipe {
  id: number;
  name: string;
  spirit_type: string;
  grain_type: string;
  grain_lbs: number;
  water_gal: number;
  yeast_strain: string;
  yeast_lbs: number;
  target_brix: number | null;
  target_final_brix: number | null;
  notes: string;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecipeNutrient {
  id: number;
  recipe_id: number;
  name: string;
  amount: number;
  unit: string;
  inventory_item_id: number | null;
  notes: string;
}

export type RecipeNutrientInput = Omit<RecipeNutrient, 'id' | 'recipe_id'>;

export interface RecipeView extends Recipe {
  nutrients: RecipeNutrient[];
}

/** Nutrient line on a wash batch. `amount` is stored in the `lbs` column. */
export interface MashBatchNutrient {
  id: number;
  mash_batch_id: number;
  name: string;
  amount: number;
  unit: string;
  inventory_item_id: number | null;
}

export type MashBatchNutrientInput = Pick<MashBatchNutrient, 'name' | 'amount' | 'unit'> & {
  inventory_item_id?: number | null;
};

export interface MashBatch {
  id: number;
  batch_number: string;
  recipe_name: string;
  grain_type: string;
  grain_lbs: number;
  grain_inventory_item_id: number | null;
  water_gal: number;
  yeast_strain: string;
  yeast_lbs: number;
  yeast_inventory_item_id: number | null;
  start_date: string;
  /** Day the wash was moved into a fermenter. Empty until fermentation starts. */
  fermentation_start_date: string | null;
  /** Day the operator expects this fermentation to finish. */
  expected_completion_date: string | null;
  target_brix: number | null;
  actual_brix: number | null;
  target_final_brix: number | null;
  actual_final_brix: number | null;
  status: MashStatus;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  notes: string;
  created_at: string;
}

export interface FermentationLog {
  id: number;
  mash_batch_id: number;
  floor_equipment_id: number | null;
  logged_at: string;
  temperature_f: number | null;
  brix: number | null;
  ph: number | null;
  notes: string;
}

export interface FermentationLogView extends FermentationLog {
  equipment_name?: string;
}

export interface DistillationRun {
  id: number;
  batch_number: string;
  run_type: DistillationRunType;
  source_mash_batch_id: number | null;
  source_fermenter_equipment_id: number | null;
  source_holding_tank_equipment_id: number | null;
  dest_holding_tank_equipment_id: number | null;
  still_name: string;
  run_date: string;
  charge_volume_gal: number;
  charge_abv: number | null;
  /** Gallons of pure alcohol charged. Null until a run is saved with a known charge ABV. */
  alcohol_charged_gal?: number | null;
  /** Gallons of pure alcohol in the cuts. */
  alcohol_collected_gal?: number | null;
  /** Charged alcohol minus collected alcohol. */
  alcohol_loss_gal?: number | null;
  alcohol_charge_basis?: 'charge' | 'proofed_spirit' | 'estimated_brix' | null;
  /** Measured spirit alcohol minus tank book alcohol on a tank draw (gain when positive). */
  charge_source_alcohol_variance_gal?: number | null;
  /** When a tank charge was committed to the still (run set to running). */
  charge_committed_at?: string | null;
  /** Spirit label committed to the still from the source tank(s). */
  charge_liquid_label?: string | null;
  /** Gallons of tails drawn when this charge was proofed. Null when charged as-is. */
  proof_spirit_gal?: number | null;
  /** ABV of the tails before proofing water. */
  proof_spirit_abv?: number | null;
  /** Water blended into the charge. Zero when the charge is not proofed. */
  proof_water_gal?: number | null;
  proof_place?: SpiritProofPlace | null;
  /** Gallons of spent wash left in the still when a low wine or heavy rum run is completed. */
  stillage_volume_gal?: number | null;
  /** 1 when that stillage was discarded instead of stored. */
  stillage_discarded?: number | null;
  stillage_holding_tank_equipment_id?: number | null;
  status: RunStatus;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  notes: string;
  /** Saved gin recipe on this database, when the id still matches. */
  gin_recipe_id: number | null;
  /** Gin recipe label for this run (always set for gin when a recipe was chosen). */
  gin_recipe_name: string;
  created_at: string;
}

export interface DistillationRunView extends DistillationRun {
  source_holding_tank_name?: string;
  dest_holding_tank_name?: string;
  stillage_tank_name?: string;
}

/** Botanicals either steep in the pot or sit in the gin basket. */
export type BotanicalPlace = 'pot' | 'basket';

export interface GinBotanicalInput {
  name: string;
  inventory_item_id?: number | null;
  /** Count or measure of this botanical, separate from the scale weight. */
  amount: number;
  /** Scale weight. */
  weight: number;
  weight_unit: string;
  /** Where this botanical goes. Empty until the recipe asks. */
  place?: BotanicalPlace | null;
}

export interface DistillationRunBotanical extends GinBotanicalInput {
  id: number;
  distillation_run_id: number;
}

export interface GinRecipeBotanical extends GinBotanicalInput {
  id: number;
  gin_recipe_id: number;
}

export interface GinRecipe {
  id: number;
  name: string;
  notes: string;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  created_at: string;
  updated_at: string;
  botanicals: GinRecipeBotanical[];
}

export interface DistillationCut {
  id: number;
  distillation_run_id: number;
  cut_type: CutType;
  holding_tank_equipment_id: number | null;
  start_time: string;
  end_time: string | null;
  volume_gal: number;
  abv: number;
  notes: string;
}

export interface DistillationCutView extends DistillationCut {
  holding_tank_name?: string;
}

export interface HoldingTankContents {
  volume_gal: number;
  abv: number;
  run_count: number;
  cut_count: number;
}

export type HoldingTankIntakeKind = 'cut' | 'transfer' | 'blend' | 'stillage' | 'opening';

export type HoldingTankInOutDirection = 'in' | 'out';

/** In or out liquid movement on a holding / collection vessel (process sidebar). */
export interface HoldingTankInOutEntry {
  key: string;
  row_key: string;
  direction: HoldingTankInOutDirection;
  movement_type: string;
  movement_label: string;
  occurred_at: string;
  volume_gal: number;
  abv: number;
  laa_gal: number;
  summary: string;
  detail?: string;
  notes?: string;
  counterpart: string;
  batch_ref?: string;
  product_liquid?: string;
  user_label?: string;
  reference?: string;
}

/** A single distillation cut, transfer, or blend that added spirit to a holding tank. */
export interface HoldingTankIntakeEntry {
  kind: HoldingTankIntakeKind;
  id: number;
  occurred_at: string;
  volume_gal: number;
  abv: number;
  summary: string;
  detail?: string;
  notes?: string;
  /** Distillation run this cut or stillage came from. */
  distillationRunId?: number;
  /** Finished-batch name when this intake is a blend. */
  productName?: string;
  /** Tank the spirit came from when this intake is a transfer. */
  sourceTankId?: number;
  batchNumber?: string;
  runType?: string;
  cutType?: string;
  stillName?: string;
  mashBatch?: string;
  recordedBy?: string;
  spiritType?: SpiritTransferType;
  sourceTankName?: string;
  transferDate?: string;
  blendDate?: string;
  /** Absolute alcohol (wine gallons × ABV) for opening-balance rows. */
  alcoholGal?: number;
}

export interface HoldingTankTransfer {
  id: number;
  spirit_type: SpiritTransferType;
  source_tank_equipment_id: number;
  dest_tank_equipment_id: number | null;
  volume_gal: number;
  abv: number;
  transfer_date: string;
  notes: string;
  /** Product / cut phrase withdrawn from the source when this transfer was saved. */
  liquid_label?: string;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  created_at: string;
}

export interface HoldingTankTransferView extends HoldingTankTransfer {
  source_tank_name?: string;
  dest_tank_name?: string;
}

export interface FermenterWashTransfer {
  id: number;
  mash_batch_id: number;
  batch_number: string;
  source_fermenter_equipment_id: number;
  dest_fermenter_equipment_id: number;
  volume_gal: number;
  transfer_date: string;
  notes: string;
  changed_by: string;
  created_at: string;
}

export interface FermenterWashTransferView extends FermenterWashTransfer {
  source_fermenter_name: string;
  dest_fermenter_name: string;
}

export type TankSetVolumeRequestAction = 'set' | 'clear';
export type TankSetVolumeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface TankSetVolumeRequest {
  id: number;
  tank_equipment_id: number;
  action: TankSetVolumeRequestAction;
  volume_gal: number | null;
  abv: number | null;
  liquid_label: string;
  recorded_at: string;
  notes: string;
  requested_by: string;
  status: TankSetVolumeRequestStatus;
  decided_at: string | null;
  decided_by: string | null;
  created_at: string;
}

export interface TankSetVolumeRequestView extends TankSetVolumeRequest {
  tank_name: string;
  book_volume_gal: number;
  book_abv: number;
}

/** Proofing water mixed into alcohol that stays in the same tank. */
export interface HoldingTankDilution {
  id: number;
  tank_equipment_id: number;
  spirit_volume_gal: number;
  spirit_abv: number;
  water_gal: number;
  finished_volume_gal: number;
  finished_abv: number;
  recorded_at: string;
  notes: string;
  changed_by: string | null;
  created_at: string;
}

export interface HoldingTankDilutionView extends HoldingTankDilution {
  tank_name: string;
}

/** Gallons from a fermenter that cannot be used. The fermentation itself stays. */
export interface DiscardedFermentation {
  id: number;
  mash_batch_id: number | null;
  source_fermenter_equipment_id: number;
  batch_number: string;
  fermenter_name: string;
  volume_gal: number;
  discarded_date: string;
  notes: string;
  changed_by?: string | null;
  created_at: string;
}

export interface BarrelFill {
  id: number;
  barrel_id: number;
  source_holding_tank_equipment_id: number | null;
  volume_gal: number;
  abv: number;
  fill_date: string;
  notes: string;
  created_at: string;
}

export interface WarehouseLocation {
  id: number;
  name: string;
  created_at: string;
}

export interface Barrel {
  id: number;
  barrel_number: string;
  wood_type: string;
  capacity_gal: number;
  fill_date: string;
  spirit_type: string;
  source_run_id: number | null;
  source_holding_tank_equipment_id: number | null;
  initial_abv: number;
  current_volume_gal: number;
  warehouse_location: string;
  status: BarrelStatus;
  notes: string;
  created_at: string;
}

export interface BottlingRun {
  id: number;
  batch_number: string;
  source_barrel_id: number | null;
  source_holding_tank_equipment_id: number | null;
  /** Gallons drawn from the source tank. Running draws bottled gallons; finished draws the tank. */
  source_volume_gal: number | null;
  /** ABV of the source tank when the run was saved. */
  source_abv: number | null;
  /** Sum of bottled line volumes (gal). */
  bottled_volume_gal: number | null;
  /** bottled gallons + gallons sent to another tank − source gallons. */
  volume_variance_gal: number | null;
  /** Pure alcohol in bottles and returns, minus pure alcohol drawn. Positive is a gain. */
  alcohol_variance_gal: number | null;
  variance_reason?: string | null;
  variance_changed_by?: string | null;
  /** Tank that receives product from this run that was not bottled. */
  return_holding_tank_equipment_id?: number | null;
  return_volume_gal?: number | null;
  source_run_id: number | null;
  bottling_date: string;
  packaging_bottle: string;
  bottle_size_ml: number;
  bottle_count: number;
  final_abv: number;
  /** Bottled-product ABV checked on the line, corrected to 60 °F. Blank when no check was entered. */
  measured_abv?: number | null;
  /** Hydrometer reading before temperature correction. */
  measured_abv_observed?: number | null;
  /** Liquid temperature (°F) for the measured ABV. */
  measured_temp_f?: number | null;
  assigned_user_id?: number | null;
  assigned_user_name?: string | null;
  product_name: string;
  lot_number: string;
  notes: string;
  /** Planned saves a date and tank. Running deducts bottles so far. Finished closes leftover. */
  status: RunStatus;
  created_at: string;
}

export interface BottlingRunLine {
  id: number;
  bottling_run_id: number;
  packaging_bottle: string;
  packaging_label: string;
  packaging_bottle_item_id: number | null;
  packaging_label_item_id: number | null;
  bottle_size_ml: number;
  bottle_count: number;
  sort_order: number;
}

export interface BottlingRunLineInput {
  packaging_bottle: string;
  packaging_label?: string;
  packaging_bottle_item_id?: number | null;
  packaging_label_item_id?: number | null;
  bottle_size_ml: number;
  bottle_count: number;
}

/** Gallons from a bottling run that were not bottled and were sent to a tank. */
export interface BottlingRunReturn {
  id: number;
  bottling_run_id: number;
  holding_tank_equipment_id: number;
  volume_gal: number;
  sort_order: number;
}

export interface BottlingRunReturnInput {
  holding_tank_equipment_id: number | null;
  volume_gal: number | null;
}

export interface BottlingRunView extends BottlingRun {
  lines: BottlingRunLine[];
  returns?: BottlingRunReturn[];
  /** Bottling line, pumps, hoses, filters, and other equipment used on this run. */
  equipment_ids?: number[];
}

export type BlendStatus = 'draft' | 'trial' | 'approved' | 'executed' | 'bottled';

/** @deprecated Use executed — kept for legacy records */
export type LegacyBlendStatus = 'blended';

export type BlendFormulationPhase = 'theoretical' | 'trial' | 'production';

export type BlendIngredientType = 'water' | 'sugar' | 'syrup' | 'flavoring' | 'color' | 'other';

export interface BlendProduct {
  id: number;
  batch_number: string;
  product_name: string;
  source_holding_tank_equipment_id: number | null;
  base_spirit_volume_gal: number;
  base_spirit_abv: number;
  blend_date: string;
  target_abv: number | null;
  target_brix: number | null;
  scale_factor: number;
  formula_version: number;
  formulation_phase: BlendFormulationPhase;
  final_volume_gal: number;
  final_abv: number;
  theoretical_volume_gal: number | null;
  theoretical_abv: number | null;
  theoretical_density: number | null;
  theoretical_brix: number | null;
  actual_volume_gal: number | null;
  actual_weight_lbs: number | null;
  actual_abv: number | null;
  actual_density: number | null;
  actual_brix: number | null;
  status: BlendStatus | LegacyBlendStatus;
  executed_at: string | null;
  output_holding_tank_equipment_id: number | null;
  blend_recipe_id: number | null;
  blend_recipe_version_id: number | null;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  notes: string;
  created_at: string;
}

export interface BlendSpiritSource {
  id: number;
  blend_product_id: number;
  holding_tank_equipment_id: number | null;
  barrel_id?: number | null;
  volume_gal: number;
  /** Gallons that were in the barrel when production emptied it. Null on tank pulls and older batches. */
  emptied_volume_gal?: number | null;
  abv: number;
  sort_order: number;
  tank_name?: string;
  barrel_number?: string;
}

export interface BlendIngredient {
  id: number;
  blend_product_id: number;
  ingredient_type: BlendIngredientType;
  name: string;
  amount: number;
  unit: string;
  /** ABV % when this additive contributes alcohol (e.g. vanilla extract). */
  abv: number | null;
  density_g_per_ml?: number | null;
  density_assumption?: 'water' | 'cs1-syrup' | 'class-i-caramel' | null;
  sugar_mass_fraction?: number | null;
  solids_mass_fraction?: number | null;
  density_temp_c?: number | null;
  spec_status?: 'verified' | 'estimated' | null;
  spec_source?: string | null;
  cost_per_unit: number | null;
  lot_number: string;
  inventory_item_id: number | null;
  notes: string;
}

export interface BlendProductView extends BlendProduct {
  source_tank_name?: string;
  output_tank_name?: string;
  blend_recipe_name?: string;
  blend_recipe_version_number?: number | null;
}

export interface BlendIngredientInput {
  ingredient_type: BlendIngredientType;
  name: string;
  amount: number;
  unit: string;
  /** ABV % when this additive contributes alcohol (e.g. vanilla extract). */
  abv?: number | null;
  /** Verified density. Null means density has not been verified. */
  density_g_per_ml?: number | null;
  /**
   * Explicit documented density assumption. Null means no assumption was selected.
   * water = water density. cs1-syrup = 1.368 g/mL. class-i-caramel = SG 1.30.
   */
  density_assumption?: 'water' | 'cs1-syrup' | 'class-i-caramel' | null;
  sugar_mass_fraction?: number | null;
  solids_mass_fraction?: number | null;
  density_temp_c?: number | null;
  spec_status?: 'verified' | 'estimated' | null;
  spec_source?: string | null;
  cost_per_unit?: number | null;
  lot_number?: string;
  inventory_item_id?: number | null;
  /** Inventory category chosen in the recipe/wizard picker. Not stored on the blend row. */
  inventory_category?: string;
  notes: string;
}

export interface BlendSpiritSourceInput {
  holding_tank_equipment_id: number;
  barrel_id?: number | null;
  volume_gal: number;
  abv: number;
}

export interface BlendRecipe {
  id: number;
  name: string;
  product_name: string;
  target_abv: number | null;
  target_brix: number | null;
  target_sugar_g_per_l: number | null;
  target_volume_gal: number | null;
  scale_factor: number;
  source_type: BlendRecipeSourceType;
  notes: string;
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  created_at: string;
  updated_at: string;
}

export type BlendRecipeSourceType = 'tank' | 'barrel';

export interface BlendRecipeSpiritSourceInput {
  spirit_label: string;
  volume_gal: number;
  abv: number;
  barrel_id?: number | null;
  /** Quantity the distiller typed. Null when the original entry was not stored. */
  entered_amount?: number | null;
  /** Unit of entered_amount. Null when the original entry was not stored. */
  entered_unit?: string | null;
}

export interface BlendRecipeSpiritSource {
  id: number;
  blend_recipe_id: number;
  spirit_label: string;
  volume_gal: number;
  abv: number;
  barrel_id?: number | null;
  sort_order: number;
  /** Null on older rows that stored gallons only. Do not invent a weight for these. */
  entered_amount?: number | null;
  entered_unit?: string | null;
}

export interface BlendRecipeIngredient {
  id: number;
  blend_recipe_id: number;
  ingredient_type: BlendIngredientType;
  name: string;
  amount: number;
  unit: string;
  abv: number | null;
  density_g_per_ml?: number | null;
  density_assumption?: 'water' | 'cs1-syrup' | 'class-i-caramel' | null;
  sugar_mass_fraction?: number | null;
  solids_mass_fraction?: number | null;
  density_temp_c?: number | null;
  spec_status?: 'verified' | 'estimated' | null;
  spec_source?: string | null;
  cost_per_unit: number | null;
  lot_number: string;
  inventory_item_id: number | null;
  notes: string;
}

export interface BlendRecipeView extends BlendRecipe {
  spirit_sources: BlendRecipeSpiritSource[];
  ingredients: BlendRecipeIngredient[];
  current_version_number: number | null;
}

export interface BlendRecipeVersion {
  id: number;
  blend_recipe_id: number;
  version_number: number;
  snapshot_json: string;
  notes: string;
  created_at: string;
}

export interface BlendFormulaVersion {
  id: number;
  blend_product_id: number;
  version_number: number;
  snapshot_json: string;
  notes: string;
  created_at: string;
}

export interface ProductionSummary {
  activeMashes: number;
  /** Fermenters currently holding a fermenting wash. One fermenter counts as one. */
  activeFermentations: number;
  activeRuns: number;
  barrelsAging: number;
  totalHeartsGal: number;
  bottlesThisMonth: number;
  /** Bottle counts for the same period as bottlesThisMonth, largest size first. */
  bottlesBySize: { sizeMl: number; count: number }[];
  lowStockItems: number;
}

export interface YieldReport {
  mashBatchNumber: string;
  grainLbs: number;
  washVolumeGal: number;
  heartsVolumeGal: number;
  heartsAbv: number;
  gpa: number;
  yieldPercent: number;
}

/** Owner-only production costing rates (USD). Materials use inventory unit costs. */
export interface ProductionCostSettings {
  /** Proofing / process water — not inventoried as stock. */
  water_cost_per_gal: number;
  labour_wash_per_batch: number;
  labour_ferment_per_day: number;
  labour_distill_per_run: number;
  labour_bottle_per_run: number;
  labour_per_bottle: number;
}

/** Fixed overhead for a calendar month (YYYY-MM), entered on Production costing. */
export interface ProductionCostMonthlyOverhead {
  year_month: string;
  master_distiller: number;
  electric: number;
  gas_propane: number;
  /** Facility process water (cooling, cleaning, etc.) — monthly total, not per-gallon spirit water. */
  process_water: number;
}

export interface EquipmentVolumeReport {
  id: number;
  name: string;
  equipment_type: string;
  status: EquipmentStatus;
  capacity_gal: number;
  volume_gal: number;
  abv: number | null;
  detail: string;
}

/** US fluid ounces per gallon. Same exact gallon as formulation conversion. */
export const ML_PER_GALLON = ML_PER_US_GALLON;

export function mlToGallons(ml: number): number {
  return ml / ML_PER_GALLON;
}
