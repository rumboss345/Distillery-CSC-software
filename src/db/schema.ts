export const SCHEMA = `
CREATE TABLE IF NOT EXISTS inventory_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  unit TEXT NOT NULL DEFAULT 'lbs',
  quantity REAL NOT NULL DEFAULT 0,
  reorder_level REAL NOT NULL DEFAULT 0,
  cost_per_unit REAL,
  notes TEXT NOT NULL DEFAULT '',
  package_size_ml REAL,
  density_g_per_ml REAL,
  density_reference TEXT,
  abv REAL,
  sugar_mass_fraction REAL,
  solids_mass_fraction REAL,
  density_temp_c REAL,
  spec_status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory_usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  delta REAL NOT NULL,
  balance_after REAL,
  source_kind TEXT NOT NULL DEFAULT 'system',
  source_ref TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inventory_usage_item ON inventory_usage_log(inventory_item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS inventory_cost_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  previous_cost REAL,
  new_cost REAL,
  changed_by TEXT NOT NULL DEFAULT '',
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inventory_cost_history_item ON inventory_cost_history(inventory_item_id, changed_at);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  spirit_type TEXT NOT NULL DEFAULT '',
  grain_type TEXT NOT NULL DEFAULT '',
  grain_lbs REAL NOT NULL DEFAULT 0,
  water_gal REAL NOT NULL DEFAULT 0,
  yeast_strain TEXT NOT NULL DEFAULT '',
  yeast_lbs REAL NOT NULL DEFAULT 0,
  target_brix REAL,
  target_final_brix REAL,
  notes TEXT NOT NULL DEFAULT '',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recipe_nutrients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'lbs',
  inventory_item_id INTEGER REFERENCES inventory_items(id),
  notes TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_recipe_nutrients_recipe ON recipe_nutrients(recipe_id);

CREATE TABLE IF NOT EXISTS mash_batch_nutrients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mash_batch_id INTEGER NOT NULL REFERENCES mash_batches(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  lbs REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'lbs',
  inventory_item_id INTEGER REFERENCES inventory_items(id)
);

CREATE INDEX IF NOT EXISTS idx_mash_batch_nutrients_batch ON mash_batch_nutrients(mash_batch_id);

CREATE TABLE IF NOT EXISTS mash_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_number TEXT NOT NULL UNIQUE,
  recipe_name TEXT NOT NULL,
  grain_type TEXT NOT NULL,
  grain_lbs REAL NOT NULL,
  grain_inventory_item_id INTEGER REFERENCES inventory_items(id),
  water_gal REAL NOT NULL,
  yeast_strain TEXT NOT NULL DEFAULT '',
  yeast_lbs REAL NOT NULL DEFAULT 0,
  yeast_inventory_item_id INTEGER REFERENCES inventory_items(id),
  start_date TEXT NOT NULL,
  fermentation_start_date TEXT,
  expected_completion_date TEXT,
  target_brix REAL,
  actual_brix REAL,
  target_final_brix REAL,
  actual_final_brix REAL,
  status TEXT NOT NULL DEFAULT 'planned',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fermentation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mash_batch_id INTEGER NOT NULL REFERENCES mash_batches(id) ON DELETE CASCADE,
  floor_equipment_id INTEGER REFERENCES floor_equipment(id),
  logged_at TEXT NOT NULL DEFAULT (datetime('now')),
  temperature_f REAL,
  brix REAL,
  ph REAL,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS distillation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_number TEXT NOT NULL UNIQUE,
  run_type TEXT NOT NULL DEFAULT 'wash',
  source_mash_batch_id INTEGER REFERENCES mash_batches(id),
  source_fermenter_equipment_id INTEGER REFERENCES floor_equipment(id),
  source_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  dest_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  still_name TEXT NOT NULL DEFAULT '',
  run_date TEXT NOT NULL,
  charge_volume_gal REAL NOT NULL DEFAULT 0,
  charge_abv REAL,
  alcohol_charged_gal REAL,
  alcohol_collected_gal REAL,
  alcohol_loss_gal REAL,
  alcohol_charge_basis TEXT,
  charge_source_alcohol_variance_gal REAL,
  charge_committed_at TEXT,
  charge_liquid_label TEXT NOT NULL DEFAULT '',
  proof_spirit_gal REAL,
  proof_spirit_abv REAL,
  proof_water_gal REAL NOT NULL DEFAULT 0,
  proof_place TEXT,
  stillage_volume_gal REAL,
  stillage_discarded INTEGER NOT NULL DEFAULT 0,
  stillage_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  status TEXT NOT NULL DEFAULT 'planned',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  gin_recipe_id INTEGER,
  /** Recipe name when the saved id does not match this database (production vs local). */
  gin_recipe_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS distillation_cuts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  distillation_run_id INTEGER NOT NULL REFERENCES distillation_runs(id) ON DELETE CASCADE,
  cut_type TEXT NOT NULL,
  holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  start_time TEXT NOT NULL,
  end_time TEXT,
  volume_gal REAL NOT NULL DEFAULT 0,
  abv REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS distillation_run_botanicals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  distillation_run_id INTEGER NOT NULL REFERENCES distillation_runs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  inventory_item_id INTEGER REFERENCES inventory_items(id),
  amount REAL NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 0,
  weight_unit TEXT NOT NULL DEFAULT 'g',
  place TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_run_botanicals_run ON distillation_run_botanicals(distillation_run_id);

CREATE TABLE IF NOT EXISTS distillation_run_tank_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  distillation_run_id INTEGER NOT NULL REFERENCES distillation_runs(id) ON DELETE CASCADE,
  holding_tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL,
  abv REAL NOT NULL DEFAULT 0,
  liquid_label TEXT NOT NULL DEFAULT '',
  drawn_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_distillation_tank_sources_run ON distillation_run_tank_sources(distillation_run_id);
CREATE INDEX IF NOT EXISTS idx_distillation_tank_sources_tank ON distillation_run_tank_sources(holding_tank_equipment_id);

CREATE TABLE IF NOT EXISTS gin_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gin_recipe_botanicals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gin_recipe_id INTEGER NOT NULL REFERENCES gin_recipes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 0,
  weight_unit TEXT NOT NULL DEFAULT 'g',
  place TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_gin_recipe_botanicals_recipe ON gin_recipe_botanicals(gin_recipe_id);

CREATE TABLE IF NOT EXISTS barrels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barrel_number TEXT NOT NULL UNIQUE,
  wood_type TEXT NOT NULL DEFAULT 'American Oak',
  capacity_gal REAL NOT NULL DEFAULT 53,
  fill_date TEXT NOT NULL,
  spirit_type TEXT NOT NULL DEFAULT '',
  source_run_id INTEGER REFERENCES distillation_runs(id),
  source_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  initial_abv REAL NOT NULL DEFAULT 0,
  current_volume_gal REAL NOT NULL DEFAULT 0,
  warehouse_location TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aging',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS warehouse_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS barrel_fills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barrel_id INTEGER NOT NULL REFERENCES barrels(id) ON DELETE CASCADE,
  source_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL,
  abv REAL NOT NULL,
  fill_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_barrel_fills_barrel ON barrel_fills(barrel_id);
CREATE INDEX IF NOT EXISTS idx_barrel_fills_tank ON barrel_fills(source_holding_tank_equipment_id);

CREATE TABLE IF NOT EXISTS bottling_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_number TEXT NOT NULL UNIQUE,
  source_barrel_id INTEGER REFERENCES barrels(id),
  source_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  source_volume_gal REAL,
  source_abv REAL,
  bottled_volume_gal REAL,
  volume_variance_gal REAL,
  alcohol_variance_gal REAL,
  variance_reason TEXT,
  variance_changed_by TEXT,
  return_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  return_volume_gal REAL,
  source_run_id INTEGER REFERENCES distillation_runs(id),
  bottling_date TEXT NOT NULL,
  packaging_bottle TEXT NOT NULL DEFAULT '',
  bottle_size_ml INTEGER NOT NULL DEFAULT 750,
  bottle_count INTEGER NOT NULL DEFAULT 0,
  final_abv REAL NOT NULL DEFAULT 0,
  measured_abv REAL,
  measured_abv_observed REAL,
  measured_temp_f REAL,
  assigned_user_id INTEGER,
  assigned_user_name TEXT,
  product_name TEXT NOT NULL,
  lot_number TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'complete',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bottling_run_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bottling_run_id INTEGER NOT NULL REFERENCES bottling_runs(id) ON DELETE CASCADE,
  packaging_bottle TEXT NOT NULL DEFAULT '',
  packaging_label TEXT NOT NULL DEFAULT '',
  packaging_bottle_item_id INTEGER REFERENCES inventory_items(id),
  packaging_label_item_id INTEGER REFERENCES inventory_items(id),
  bottle_size_ml INTEGER NOT NULL DEFAULT 750,
  bottle_count INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_bottling_run_lines_run ON bottling_run_lines(bottling_run_id);

CREATE TABLE IF NOT EXISTS bottling_run_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bottling_run_id INTEGER NOT NULL REFERENCES bottling_runs(id) ON DELETE CASCADE,
  holding_tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_bottling_run_returns_run ON bottling_run_returns(bottling_run_id);
CREATE INDEX IF NOT EXISTS idx_bottling_run_returns_tank ON bottling_run_returns(holding_tank_equipment_id);

CREATE TABLE IF NOT EXISTS bottling_run_equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bottling_run_id INTEGER NOT NULL REFERENCES bottling_runs(id) ON DELETE CASCADE,
  floor_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_bottling_run_equipment_run ON bottling_run_equipment(bottling_run_id);
CREATE INDEX IF NOT EXISTS idx_bottling_run_equipment_equipment ON bottling_run_equipment(floor_equipment_id);

CREATE TABLE IF NOT EXISTS blend_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  product_name TEXT NOT NULL DEFAULT '',
  target_abv REAL,
  target_brix REAL,
  target_sugar_g_per_l REAL,
  target_volume_gal REAL,
  scale_factor REAL NOT NULL DEFAULT 1,
  source_type TEXT NOT NULL DEFAULT 'tank',
  notes TEXT NOT NULL DEFAULT '',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blend_recipe_spirit_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_recipe_id INTEGER NOT NULL REFERENCES blend_recipes(id) ON DELETE CASCADE,
  spirit_label TEXT NOT NULL DEFAULT '',
  volume_gal REAL NOT NULL DEFAULT 0,
  abv REAL NOT NULL DEFAULT 0,
  barrel_id INTEGER REFERENCES barrels(id),
  entered_amount REAL,
  entered_unit TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blend_recipe_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_recipe_id INTEGER NOT NULL REFERENCES blend_recipes(id) ON DELETE CASCADE,
  ingredient_type TEXT NOT NULL DEFAULT 'other',
  name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'gal',
  abv REAL,
  density_g_per_ml REAL,
  density_assumption TEXT,
  sugar_mass_fraction REAL,
  solids_mass_fraction REAL,
  density_temp_c REAL,
  spec_status TEXT,
  spec_source TEXT,
  cost_per_unit REAL,
  lot_number TEXT NOT NULL DEFAULT '',
  inventory_item_id INTEGER REFERENCES inventory_items(id),
  notes TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_blend_recipe_spirit_sources_recipe ON blend_recipe_spirit_sources(blend_recipe_id);
CREATE INDEX IF NOT EXISTS idx_blend_recipe_ingredients_recipe ON blend_recipe_ingredients(blend_recipe_id);

CREATE TABLE IF NOT EXISTS blend_recipe_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_recipe_id INTEGER NOT NULL REFERENCES blend_recipes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (blend_recipe_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_blend_recipe_versions_recipe ON blend_recipe_versions(blend_recipe_id);

CREATE TABLE IF NOT EXISTS blend_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_number TEXT NOT NULL UNIQUE,
  product_name TEXT NOT NULL,
  source_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  base_spirit_volume_gal REAL NOT NULL DEFAULT 0,
  base_spirit_abv REAL NOT NULL DEFAULT 0,
  blend_date TEXT NOT NULL,
  target_abv REAL,
  target_brix REAL,
  scale_factor REAL NOT NULL DEFAULT 1,
  formula_version INTEGER NOT NULL DEFAULT 1,
  formulation_phase TEXT NOT NULL DEFAULT 'theoretical',
  final_volume_gal REAL NOT NULL DEFAULT 0,
  final_abv REAL NOT NULL DEFAULT 0,
  theoretical_volume_gal REAL,
  theoretical_abv REAL,
  theoretical_density REAL,
  theoretical_brix REAL,
  actual_volume_gal REAL,
  actual_weight_lbs REAL,
  actual_abv REAL,
  actual_density REAL,
  actual_brix REAL,
  status TEXT NOT NULL DEFAULT 'draft',
  executed_at TEXT,
  output_holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  blend_recipe_id INTEGER REFERENCES blend_recipes(id),
  blend_recipe_version_id INTEGER REFERENCES blend_recipe_versions(id),
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blend_spirit_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_product_id INTEGER NOT NULL REFERENCES blend_products(id) ON DELETE CASCADE,
  holding_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  barrel_id INTEGER REFERENCES barrels(id),
  volume_gal REAL NOT NULL DEFAULT 0,
  emptied_volume_gal REAL,
  abv REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blend_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_product_id INTEGER NOT NULL REFERENCES blend_products(id) ON DELETE CASCADE,
  ingredient_type TEXT NOT NULL DEFAULT 'other',
  name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'gal',
  abv REAL,
  density_g_per_ml REAL,
  density_assumption TEXT,
  sugar_mass_fraction REAL,
  solids_mass_fraction REAL,
  density_temp_c REAL,
  spec_status TEXT,
  spec_source TEXT,
  cost_per_unit REAL,
  lot_number TEXT NOT NULL DEFAULT '',
  inventory_item_id INTEGER REFERENCES inventory_items(id),
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS blend_formula_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  blend_product_id INTEGER NOT NULL REFERENCES blend_products(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_blend_products_tank ON blend_products(source_holding_tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_blend_products_output_tank ON blend_products(output_holding_tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_blend_spirit_sources_product ON blend_spirit_sources(blend_product_id);
CREATE INDEX IF NOT EXISTS idx_blend_spirit_sources_tank ON blend_spirit_sources(holding_tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_blend_ingredients_product ON blend_ingredients(blend_product_id);
CREATE INDEX IF NOT EXISTS idx_blend_formula_versions_product ON blend_formula_versions(blend_product_id);

CREATE TABLE IF NOT EXISTS holding_tank_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spirit_type TEXT NOT NULL DEFAULT 'low_wines',
  source_tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  dest_tank_equipment_id INTEGER REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL DEFAULT 0,
  abv REAL NOT NULL DEFAULT 0,
  transfer_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  liquid_label TEXT NOT NULL DEFAULT '',
  assigned_user_id INTEGER,
  assigned_user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tank_transfers_source ON holding_tank_transfers(source_tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_tank_transfers_dest ON holding_tank_transfers(dest_tank_equipment_id);

CREATE TABLE IF NOT EXISTS fermenter_wash_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mash_batch_id INTEGER NOT NULL REFERENCES mash_batches(id) ON DELETE CASCADE,
  batch_number TEXT NOT NULL DEFAULT '',
  source_fermenter_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  dest_fermenter_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL,
  transfer_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_fermenter_wash_transfers_date ON fermenter_wash_transfers(transfer_date DESC);
CREATE INDEX IF NOT EXISTS idx_fermenter_wash_transfers_mash ON fermenter_wash_transfers(mash_batch_id);

CREATE TABLE IF NOT EXISTS holding_tank_opening_balances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tank_equipment_id INTEGER NOT NULL UNIQUE REFERENCES floor_equipment(id),
  volume_gal REAL NOT NULL,
  alcohol_gal REAL NOT NULL,
  measured_volume_gal REAL NOT NULL,
  measured_abv REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  liquid_label TEXT NOT NULL DEFAULT '',
  labelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tank_opening_tank ON holding_tank_opening_balances(tank_equipment_id);

CREATE TABLE IF NOT EXISTS holding_tank_volume_variances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  book_volume_gal REAL NOT NULL,
  book_abv REAL NOT NULL,
  set_volume_gal REAL NOT NULL,
  set_abv REAL NOT NULL,
  variance_gal REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  liquid_label TEXT NOT NULL DEFAULT '',
  changed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tank_volume_variances_tank ON holding_tank_volume_variances(tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_tank_volume_variances_date ON holding_tank_volume_variances(recorded_at);

CREATE TABLE IF NOT EXISTS tank_set_volume_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('set', 'clear')),
  volume_gal REAL,
  abv REAL,
  liquid_label TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_at TEXT,
  decided_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tank_set_volume_requests_pending
  ON tank_set_volume_requests(tank_equipment_id, status);

CREATE TABLE IF NOT EXISTS holding_tank_dilutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tank_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  spirit_volume_gal REAL NOT NULL,
  spirit_abv REAL NOT NULL,
  water_gal REAL NOT NULL,
  finished_volume_gal REAL NOT NULL,
  finished_abv REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  changed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tank_dilutions_tank ON holding_tank_dilutions(tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_tank_dilutions_date ON holding_tank_dilutions(recorded_at);

CREATE INDEX IF NOT EXISTS idx_fermentation_mash ON fermentation_logs(mash_batch_id);
CREATE INDEX IF NOT EXISTS idx_fermentation_fermenter ON fermentation_logs(floor_equipment_id);
CREATE INDEX IF NOT EXISTS idx_cuts_run ON distillation_cuts(distillation_run_id);
CREATE INDEX IF NOT EXISTS idx_cuts_holding_tank ON distillation_cuts(holding_tank_equipment_id);
CREATE INDEX IF NOT EXISTS idx_barrels_status ON barrels(status);

CREATE TABLE IF NOT EXISTS warehouse_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS floor_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT 'Production Floor',
  width_ft REAL NOT NULL DEFAULT 80,
  height_ft REAL NOT NULL DEFAULT 60,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS floor_equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  floor_plan_id INTEGER NOT NULL DEFAULT 1 REFERENCES floor_plans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  equipment_type TEXT NOT NULL DEFAULT 'fermenter',
  icon TEXT NOT NULL DEFAULT '',
  pos_x_ft REAL NOT NULL DEFAULT 4,
  pos_y_ft REAL NOT NULL DEFAULT 4,
  process_pos_x REAL,
  process_pos_y REAL,
  width_ft REAL NOT NULL DEFAULT 8,
  depth_ft REAL NOT NULL DEFAULT 8,
  capacity_gal REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'empty',
  linked_mash_batch_id INTEGER REFERENCES mash_batches(id),
  notes TEXT NOT NULL DEFAULT '',
  maintenance_status TEXT,
  maintenance_notes TEXT NOT NULL DEFAULT '',
  cleaned_at TEXT,
  cleaned_by_user_id INTEGER,
  cleaned_by_user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_floor_equipment_plan ON floor_equipment(floor_plan_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_floor_equipment_name_lower ON floor_equipment(lower(trim(name)));

CREATE TABLE IF NOT EXISTS equipment_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  icon TEXT NOT NULL DEFAULT 'other',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS equipment_maintenance_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  floor_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  maintenance_status TEXT,
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_user_id INTEGER,
  recorded_by_user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_equipment_maintenance_log_equipment ON equipment_maintenance_log(floor_equipment_id);
CREATE INDEX IF NOT EXISTS idx_equipment_maintenance_log_created ON equipment_maintenance_log(created_at);

CREATE TABLE IF NOT EXISTS production_status_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_kind TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  floor_equipment_id INTEGER,
  previous_status TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  changed_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_production_status_logs_record
  ON production_status_logs(record_kind, record_id, changed_at);

CREATE TABLE IF NOT EXISTS mash_fermenter_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mash_batch_id INTEGER NOT NULL REFERENCES mash_batches(id) ON DELETE CASCADE,
  floor_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id) ON DELETE CASCADE,
  volume_gal REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'fermenting',
  UNIQUE(mash_batch_id, floor_equipment_id)
);

CREATE INDEX IF NOT EXISTS idx_mash_fermenter_mash ON mash_fermenter_assignments(mash_batch_id);
CREATE INDEX IF NOT EXISTS idx_mash_fermenter_equipment ON mash_fermenter_assignments(floor_equipment_id);

CREATE TABLE IF NOT EXISTS discarded_fermentations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mash_batch_id INTEGER REFERENCES mash_batches(id),
  source_fermenter_equipment_id INTEGER NOT NULL REFERENCES floor_equipment(id),
  batch_number TEXT NOT NULL DEFAULT '',
  fermenter_name TEXT NOT NULL DEFAULT '',
  volume_gal REAL NOT NULL,
  discarded_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  changed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_discarded_fermentations_date ON discarded_fermentations(discarded_date);

CREATE TABLE IF NOT EXISTS distillery_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS production_cost_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sugar_cost_per_lb REAL NOT NULL DEFAULT 0,
  default_yeast_cost_per_lb REAL NOT NULL DEFAULT 0,
  water_cost_per_gal REAL NOT NULL DEFAULT 0.04,
  labour_wash_per_batch REAL NOT NULL DEFAULT 0,
  labour_ferment_per_day REAL NOT NULL DEFAULT 0,
  labour_distill_per_run REAL NOT NULL DEFAULT 0,
  labour_bottle_per_run REAL NOT NULL DEFAULT 0,
  labour_per_bottle REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS production_cost_monthly_overhead (
  year_month TEXT PRIMARY KEY,
  master_distiller REAL NOT NULL DEFAULT 0,
  electric REAL NOT NULL DEFAULT 0,
  gas_propane REAL NOT NULL DEFAULT 0,
  process_water REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export const SEED_DATA = `
INSERT OR IGNORE INTO inventory_categories (name) VALUES
  ('sugar'),
  ('yeast'),
  ('nutrients'),
  ('barrels'),
  ('bottles'),
  ('packaging'),
  ('labels'),
  ('other');

INSERT OR IGNORE INTO inventory_items (id, name, category, unit, quantity, reorder_level, notes) VALUES
  (1, 'Blackstrap Molasses', 'sugar', 'lbs', 1000, 200, 'Primary fermentable for rum wash'),
  (2, 'Cane Syrup', 'sugar', 'lbs', 650, 150, 'High-test molasses / cane syrup'),
  (3, 'Raw Cane Sugar', 'sugar', 'lbs', 300, 100, 'Crystal sugar for wash'),
  (4, 'Distillers Yeast DADY', 'yeast', 'lbs', 25, 5, 'High attenuation yeast'),
  (5, 'New American Oak Barrels', 'barrels', 'each', 12, 4, '53 gallon standard'),
  (6, '750ml Bottles', 'bottles', 'each', 2000, 500, 'Standard spirit bottles'),
  (7, 'Front Labels', 'labels', 'each', 1500, 300, 'Primary product labels'),
  (8, '1L Hutchings', 'packaging', 'each', 0, 100, '1000 ml bottle'),
  (9, '1L Governors', 'packaging', 'each', 0, 100, '1000 ml bottle'),
  (10, '1L Bobos', 'packaging', 'each', 0, 100, '1000 ml bottle'),
  (11, '750mL 7F', 'packaging', 'each', 0, 200, '750 ml bottle'),
  (12, '750mL Pirate', 'packaging', 'each', 0, 200, '750 ml bottle'),
  (13, '750mL Gin', 'packaging', 'each', 0, 200, '750 ml bottle'),
  (14, '750mL Muse', 'packaging', 'each', 0, 200, '750 ml bottle'),
  (15, '375mL Oslo', 'packaging', 'each', 0, 100, '375 ml bottle'),
  (16, '200mL Flask', 'packaging', 'each', 0, 100, '200 ml bottle'),
  (17, '50mL Airplane', 'packaging', 'each', 0, 200, '50 ml bottle'),
  (18, 'Diammonium Phosphate (DAP)', 'nutrients', 'lbs', 50, 10, 'Yeast nutrient for molasses wash'),
  (19, 'Ammonium Sulphate', 'nutrients', 'lbs', 25, 5, 'Yeast nutrient for molasses wash');

INSERT OR IGNORE INTO recipes (id, name, spirit_type, grain_type, grain_lbs, water_gal, yeast_strain, yeast_lbs, target_brix, target_final_brix, notes) VALUES
  (1, 'Molasses Wash', 'Rum', 'Blackstrap Molasses', 400, 150, 'Distillers Yeast DADY', 2, 16.0, 2.5, 'Standard molasses wash for rum production'),
  (2, 'Cane Sugar Wash', 'Rum', 'Raw Cane Sugar', 750, 225, 'Distillers Yeast DADY', 3, 17.1, 2.0, 'High-test cane sugar wash');

INSERT OR IGNORE INTO recipe_nutrients (recipe_id, name, amount, unit, inventory_item_id, notes) VALUES
  (1, 'Diammonium Phosphate (DAP)', 5, 'lbs', 18, 'Added at wort prep'),
  (1, 'Ammonium Sulphate', 2, 'lbs', 19, '');

INSERT OR IGNORE INTO mash_batches (id, batch_number, recipe_name, grain_type, grain_lbs, water_gal, yeast_strain, start_date, target_brix, actual_brix, target_final_brix, actual_final_brix, status, notes) VALUES
  (1, 'M-2025-001', 'Molasses Wash', 'Blackstrap Molasses', 400, 150, 'Distillers Yeast DADY', '2025-06-01', 16.0, 15.5, 2.5, 3.0, 'complete', 'Clean fermentation, ready for still'),
  (2, 'M-2025-002', 'Cane Sugar Wash', 'Raw Cane Sugar', 750, 225, 'Distillers Yeast DADY', '2025-06-15', 17.1, 16.8, 2.0, NULL, 'fermenting', 'Day 5 of fermentation');

INSERT OR IGNORE INTO distillation_runs (id, batch_number, source_mash_batch_id, still_name, run_date, charge_volume_gal, status, notes) VALUES
  (1, 'D-2025-001', 1, 'Latina 500L', '2025-06-10', 150, 'complete', 'First run of the season');

INSERT OR IGNORE INTO distillation_cuts (id, distillation_run_id, cut_type, holding_tank_equipment_id, start_time, end_time, volume_gal, abv, notes) VALUES
  (1, 1, 'heads', NULL, '2025-06-10T08:00', '2025-06-10T08:45', 2.1, 82, 'Discarded'),
  (2, 1, 'hearts', 12, '2025-06-10T08:45', '2025-06-10T14:30', 25.1, 68, 'Clean hearts cut'),
  (3, 1, 'tails', 17, '2025-06-10T14:30', '2025-06-10T16:00', 5.8, 25, 'Set aside for re-distillation'),
  (4, 1, 'heads', 18, '2025-06-10T16:00', '2025-06-10T16:20', 3.2, 78, 'Collected in Latina 500L');

INSERT OR IGNORE INTO barrels (id, barrel_number, wood_type, capacity_gal, fill_date, spirit_type, source_run_id, initial_abv, current_volume_gal, warehouse_location, status, notes) VALUES
  (1, 'B-001', 'American Oak', 53, '2025-06-11', 'New Make Spirit', 1, 63.5, 50, 'Warehouse A - Row 1', 'aging', 'Filled from D-2025-001 hearts'),
  (2, 'B-002', 'American Oak', 53, '2024-03-01', 'Aged Rum', NULL, 60, 51, 'Warehouse A - Row 1', 'aging', 'Oldest barrel in row 1'),
  (3, 'B-003', 'French Oak', 53, '2026-01-15', 'New Make Spirit', NULL, 62, 0, 'Warehouse A - Row 1', 'empty', ''),
  (4, 'B-010', 'American Oak', 53, '2023-09-01', 'Heavy Rum', NULL, 58, 49, 'Rickhouse B', 'aging', ''),
  (5, 'B-011', 'American Oak', 53, '2025-12-01', 'Heavy Rum', NULL, 55, 0, 'Rickhouse B', 'dumped', '');

INSERT OR IGNORE INTO warehouse_locations (name) VALUES
  ('Rickhouse B'),
  ('Warehouse A - Row 1');

INSERT OR IGNORE INTO bottling_runs (id, batch_number, source_barrel_id, bottling_date, bottle_size_ml, bottle_count, final_abv, product_name, lot_number, notes) VALUES
  (1, 'BT-2024-012', NULL, '2025-05-20', 750, 480, 43, 'Island Reserve Rum', 'L-2405', 'Previous season bottling');

INSERT OR IGNORE INTO floor_plans (id, name, width_ft, height_ft, notes) VALUES
  (1, 'Inside', 160, 120, 'Indoor production area'),
  (2, 'Outside', 160, 120, 'Outdoor equipment area');

INSERT OR IGNORE INTO mash_fermenter_assignments (id, mash_batch_id, floor_equipment_id, volume_gal) VALUES
  (1, 2, 1, 112.5),
  (2, 2, 2, 112.5);

INSERT OR IGNORE INTO fermentation_logs (id, mash_batch_id, floor_equipment_id, logged_at, temperature_f, brix, ph, notes) VALUES
  (1, 2, 1, '2025-06-15T08:00:00', 72, 16.8, 4.5, 'Pitched yeast'),
  (2, 2, 1, '2025-06-16T08:00:00', 78, 14.2, 4.3, 'Active ferment'),
  (3, 2, 1, '2025-06-17T08:00:00', 80, 11.6, 4.1, ''),
  (4, 2, 2, '2025-06-15T08:00:00', 73, 16.7, 4.5, 'Pitched yeast'),
  (5, 2, 2, '2025-06-16T08:00:00', 79, 14.0, 4.2, 'Active ferment'),
  (6, 2, 2, '2025-06-17T08:00:00', 81, 11.4, 4.1, '');
`;
