import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  barrelBlendProductName,
  createBarrelFromHoldingTank,
  getBarrelFills,
  holdingTankProductName,
  deleteBarrel,
  deleteWarehouseLocation,
  getBarrels,
  getDistillationRuns,
  getSpiritTransferVesselsWithContents,
  getWarehouseLocations,
  saveBarrel,
  saveWarehouseLocation,
  useRefreshKey,
} from '../db/queries';
import { DatePicker } from '../components/DatePicker';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { StatusDateLog } from '../components/StatusDateLog';
import { BarrelVisual } from '../components/barrels/BarrelVisual';
import { limitAbvInput, MAX_ENTERED_ABV } from '../lib/abv-limits';
import { formatBarrelAgeForBarrel } from '../lib/barrel-age';
import { BARREL_STOCK_ITEM_NAME } from '../lib/barrel-inventory';
import { readCalendarPlanQuery, stripCalendarPlanQuery } from '../lib/calendar-planning';
import { formatDateDisplay } from '../lib/date-input';
import { localIsoDate } from '../lib/planned-event-date';
import { formatGal } from '../components/equipment/equipment-visual-shared';
import { barrelFillAlcoholSourceLabel, barrelRecordAlcoholSourceLabel } from '../lib/barrel-fill-source';
import {
  distillationChargeTypeChoices,
  tanksOfEquipmentType,
} from '../lib/distillation-source-tanks';
import { equipmentTypeLabel } from '../lib/equipment';
import { tankDropdownLabel } from '../lib/tank-menu-label';
import {
  BARREL_DRAG_MIME,
  UNASSIGNED_WAREHOUSE_LOCATION,
  groupBarrelsByLocation,
  isSameWarehouseLocation,
  warehouseLocationFieldFromGroupName,
  warehouseLocationGroupKey,
  type WarehouseLocationGroup,
} from '../lib/warehouse-locations';
import type { Barrel, BarrelStatus } from '../types';
import '../components/equipment/process-view.css';
import '../components/barrels/warehouse-view.css';

const STATUSES: BarrelStatus[] = ['aging', 'empty', 'dumped'];
const NEW_LOCATION = '__new__';
const SOURCE_TANK_UNSET = '';
const SOURCE_TANK_MANUAL = 'manual';

const emptyBarrel = (): Omit<Barrel, 'id' | 'created_at'> => ({
  barrel_number: '',
  wood_type: 'American Oak',
  capacity_gal: 53,
  fill_date: localIsoDate(),
  spirit_type: '',
  source_run_id: null,
  source_holding_tank_equipment_id: null,
  initial_abv: 0,
  current_volume_gal: 0,
  warehouse_location: '',
  status: 'aging',
  notes: '',
});

function barrelContents(barrel: Barrel): string {
  return barrelBlendProductName(barrel.id) || barrel.spirit_type;
}

function barrelVolumeLabel(barrel: Barrel): string {
  if (barrel.status === 'empty' || barrel.current_volume_gal <= 0) {
    return `EMPTY · ${formatGal(barrel.capacity_gal)} gal`;
  }
  if (barrel.status === 'dumped') return `DUMPED · ${formatGal(barrel.current_volume_gal)} gal`;
  return `${formatGal(barrel.current_volume_gal)} gal`;
}

export function Barrels() {
  const [searchParams, setSearchParams] = useSearchParams();
  const calendarPlanHandled = useRef(false);
  const { key, refresh } = useRefreshKey();
  const barrels = getBarrels();
  const locations = getWarehouseLocations();
  const runs = getDistillationRuns();
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number | undefined>();
  const [form, setForm] = useState(emptyBarrel());
  const [addingLocation, setAddingLocation] = useState(false);
  const [newLocationName, setNewLocationName] = useState('');
  const [showLocationForm, setShowLocationForm] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [draggingBarrelId, setDraggingBarrelId] = useState<number | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [sourceTankType, setSourceTankType] = useState('');
  const [sourceTankSelect, setSourceTankSelect] = useState(SOURCE_TANK_UNSET);
  const [showManualFillWarning, setShowManualFillWarning] = useState(false);

  const spiritVessels = getSpiritTransferVesselsWithContents();
  const tanksWithSpirit = spiritVessels.filter(
    (t) => t.volume_gal > 0 && t.equipment_type !== 'stillage_tank',
  );
  const sourceTankTypeOptions = distillationChargeTypeChoices(
    tanksWithSpirit.map((t) => t.equipment_type),
  );
  const tankNameById = new Map(spiritVessels.map((t) => [t.id, t.name]));
  const barrelQuery = search.trim().toLocaleLowerCase();
  const visibleBarrels = barrelQuery
    ? barrels.filter((barrel) => (
      barrel.barrel_number.toLocaleLowerCase().includes(barrelQuery)
      || barrelContents(barrel).toLocaleLowerCase().includes(barrelQuery)
      || barrel.spirit_type.toLocaleLowerCase().includes(barrelQuery)
      || barrel.wood_type.toLocaleLowerCase().includes(barrelQuery)
      || barrel.warehouse_location.toLocaleLowerCase().includes(barrelQuery)
    ))
    : barrels;
  const groups = groupBarrelsByLocation(visibleBarrels, barrelQuery ? [] : locations);
  const selected = barrels.find((barrel) => barrel.id === selectedId) ?? null;
  const selectedContents = selected ? barrelContents(selected) : '';

  void key;

  const selectedNewSourceTank = form.source_holding_tank_equipment_id
    ? spiritVessels.find((t) => t.id === form.source_holding_tank_equipment_id)
    : undefined;
  const abvLockedToSource = Boolean(
    form.source_holding_tank_equipment_id || (editId && form.source_run_id),
  );
  const newBarrelMaxFill = selectedNewSourceTank
    ? Math.min(selectedNewSourceTank.volume_gal, form.capacity_gal)
    : form.capacity_gal;

  const agingCount = barrels.filter((b) => b.status === 'aging').length;
  const totalVolume = barrels.filter((b) => b.status === 'aging').reduce((s, b) => s + b.current_volume_gal, 0);

  const openNew = (planDate?: string, warehouseLocation?: string) => {
    setEditId(undefined);
    setAddingLocation(false);
    setNewLocationName('');
    const num = String(barrels.length + 1).padStart(3, '0');
    setSourceTankType('');
    setSourceTankSelect(SOURCE_TANK_UNSET);
    setShowManualFillWarning(false);
    setForm({
      ...emptyBarrel(),
      barrel_number: `B-${num}`,
      fill_date: planDate ?? emptyBarrel().fill_date,
      warehouse_location: warehouseLocation ?? '',
    });
    setShowForm(true);
  };

  useEffect(() => {
    if (calendarPlanHandled.current) return;
    const recordId = Number(searchParams.get('record')) || 0;
    if (recordId) {
      calendarPlanHandled.current = true;
      setSelectedId(recordId);
      const next = new URLSearchParams(searchParams);
      next.delete('record');
      setSearchParams(next, { replace: true });
      return;
    }
    const plan = readCalendarPlanQuery(searchParams);
    if (!plan || plan.transfer) return;
    calendarPlanHandled.current = true;
    openNew(plan.date ?? undefined);
    setSearchParams(stripCalendarPlanQuery(searchParams), { replace: true });
  }, [searchParams, setSearchParams]);

  const openEdit = (barrel: Barrel) => {
    setEditId(barrel.id);
    setAddingLocation(false);
    setNewLocationName('');
    const tank = barrel.source_holding_tank_equipment_id
      ? spiritVessels.find((t) => t.id === barrel.source_holding_tank_equipment_id)
      : undefined;
    setSourceTankType(tank?.equipment_type ?? '');
    setForm({ ...barrel, source_holding_tank_equipment_id: barrel.source_holding_tank_equipment_id ?? null });
    setShowForm(true);
  };

  const confirmManualBarrelFill = () => {
    setSourceTankSelect(SOURCE_TANK_MANUAL);
    applySourceTankSelection(null);
    setShowManualFillWarning(false);
  };

  const applySourceTankSelection = (tankId: number | null) => {
    const tank = tankId ? spiritVessels.find((t) => t.id === tankId) : undefined;
    if (tank) setSourceTankType(tank.equipment_type);
    const product = tank ? holdingTankProductName(tank.id, tank.volume_gal) : null;
    setForm((prev) => ({
      ...prev,
      source_holding_tank_equipment_id: tankId,
      source_run_id: null,
      spirit_type: editId ? prev.spirit_type : (product ?? (tankId ? prev.spirit_type : '')),
      initial_abv: tank ? tank.abv : (editId ? prev.initial_abv : 0),
      current_volume_gal: tank && !editId
        ? Math.min(tank.volume_gal, prev.capacity_gal)
        : prev.current_volume_gal,
    }));
  };

  const handleSave = () => {
    try {
      let warehouse_location = form.warehouse_location;
      if (addingLocation) {
        warehouse_location = saveWarehouseLocation(newLocationName).name;
      }
      const next = { ...form, warehouse_location };
      if (!editId) {
        const tankId = next.source_holding_tank_equipment_id;
        const volumeGal = next.current_volume_gal;
        const manualFill = sourceTankSelect === SOURCE_TANK_MANUAL;
        if (!tankId && !manualFill) {
          alert('Select a source tank to fill from, or choose None (manual) and confirm the warning.');
          return;
        }
        if (tankId && volumeGal > 0) {
          const id = createBarrelFromHoldingTank(
            {
              barrel_number: next.barrel_number,
              wood_type: next.wood_type,
              capacity_gal: next.capacity_gal,
              fill_date: next.fill_date,
              spirit_type: next.spirit_type,
              source_run_id: null,
              source_holding_tank_equipment_id: tankId,
              warehouse_location: next.warehouse_location,
              status: next.status,
              notes: next.notes,
            },
            tankId,
            volumeGal,
          );
          setSelectedId(id);
        } else if (tankId && volumeGal <= 0) {
          alert('Enter initial fill volume when filling from a holding tank.');
          return;
        } else if (manualFill && next.current_volume_gal > 0 && !(next.initial_abv > 0)) {
          alert('Enter initial ABV when filling without a source tank.');
          return;
        } else if (manualFill) {
          const id = saveBarrel(next, undefined);
          if (typeof id === 'number') setSelectedId(id);
        } else if (!tankId && volumeGal <= 0) {
          alert('Select a source tank and enter fill volume, or confirm a manual fill.');
          return;
        }
      } else {
        saveBarrel(next, editId);
        setSelectedId(editId);
      }
      setShowForm(false);
      setAddingLocation(false);
      refresh();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not save barrel.');
    }
  };

  const handleDelete = (id: number) => {
    if (confirm('Delete this barrel record?')) {
      deleteBarrel(id);
      if (selectedId === id) setSelectedId(null);
      refresh();
    }
  };

  const handleAddLocation = () => {
    try {
      saveWarehouseLocation(locationName, { rejectDuplicate: true });
      setLocationName('');
      setShowLocationForm(false);
      refresh();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not add location.');
    }
  };

  const handleRemoveLocation = (id: number, name: string) => {
    if (!confirm(`Remove ${name}?`)) return;
    try {
      deleteWarehouseLocation(id);
      refresh();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not remove location.');
    }
  };

  const moveBarrelToLocation = (barrelId: number, group: WarehouseLocationGroup<Barrel>) => {
    const barrel = barrels.find((item) => item.id === barrelId);
    if (!barrel) return;
    const warehouse_location = warehouseLocationFieldFromGroupName(group.name);
    if (isSameWarehouseLocation(barrel.warehouse_location, warehouse_location)) return;
    try {
      saveBarrel({ ...barrel, warehouse_location }, barrel.id);
      setSelectedId(barrel.id);
      refresh();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not move barrel.');
    }
  };

  const handleBarrelDragStart = (event: DragEvent, barrelId: number) => {
    event.dataTransfer.setData(BARREL_DRAG_MIME, String(barrelId));
    event.dataTransfer.effectAllowed = 'move';
    setDraggingBarrelId(barrelId);
  };

  const handleBarrelDragEnd = () => {
    setDraggingBarrelId(null);
    setDropTargetKey(null);
  };

  const readDraggedBarrelId = (event: DragEvent): number | null => {
    const raw = event.dataTransfer.getData(BARREL_DRAG_MIME);
    const id = parseInt(raw, 10);
    return Number.isFinite(id) && id > 0 ? id : null;
  };

  const handleLocationDragOver = (event: DragEvent, group: WarehouseLocationGroup<Barrel>) => {
    if (barrelQuery) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetKey(warehouseLocationGroupKey(group));
  };

  const handleLocationDragLeave = (event: DragEvent, group: WarehouseLocationGroup<Barrel>) => {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    const key = warehouseLocationGroupKey(group);
    setDropTargetKey((current) => (current === key ? null : current));
  };

  const handleLocationDrop = (event: DragEvent, group: WarehouseLocationGroup<Barrel>) => {
    event.preventDefault();
    setDropTargetKey(null);
    const barrelId = readDraggedBarrelId(event);
    if (barrelId == null) return;
    moveBarrelToLocation(barrelId, group);
    setDraggingBarrelId(null);
  };

  const selectedAge = selected ? formatBarrelAgeForBarrel(selected) : null;
  const selectedRun = selected ? runs.find((run) => run.id === selected.source_run_id) : undefined;
  const selectedTank = selected?.source_holding_tank_equipment_id
    ? spiritVessels.find((tank) => tank.id === selected.source_holding_tank_equipment_id)
    : undefined;
  const selectedFills = selected ? getBarrelFills(selected.id) : [];
  const selectedAlcoholSource = selected
    ? barrelRecordAlcoholSourceLabel(
      selected,
      selectedTank?.name,
      selectedRun?.batch_number,
      selectedFills,
      tankNameById,
    )
    : null;

  return (
    <div>
      <div className="page-header">
        <h2>Barrel Aging</h2>
        <p>Locations group the barrels. A barrel with liquid starts light gold and darkens each month, reaching dark brown at about two years. Empty barrels show green.</p>
      </div>

      <div className="process-view warehouse-view">
        <div className="process-toolbar">
          <span className="process-toolbar-title">Warehouse</span>
          <span className="process-toolbar-hint">
            Drag barrels between locations. Oldest fill dates stay first in each row (darkest heads on the left).
            {barrelQuery ? ' Clear search to drag.' : ''}
          </span>
          <input
            className="warehouse-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a barrel"
            aria-label="Find a barrel"
          />
          <div className="process-toolbar-actions">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => { setLocationName(''); setShowLocationForm(true); }}>
              + Location
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => openNew()}>
              + New Barrel
            </button>
          </div>
        </div>

        <div className="process-body">
          <div
            className="process-viewport"
            onClick={(event) => {
              const target = event.target as HTMLElement;
              if (target.closest('.warehouse-barrel, .warehouse-location-actions')) return;
              setSelectedId(null);
            }}
          >
            {groups.length === 0 ? (
              <div className="empty-state">
                {barrelQuery ? (
                  <p>No barrels match “{search.trim()}”.</p>
                ) : (
                  <>
                    <p>No warehouse locations yet.</p>
                    <button type="button" className="btn btn-secondary" onClick={() => { setLocationName(''); setShowLocationForm(true); }} style={{ marginTop: '1rem' }}>
                      Add a location
                    </button>
                  </>
                )}
              </div>
            ) : groups.map((group, index) => {
              const groupKey = warehouseLocationGroupKey(group);
              const dropActive = !barrelQuery && dropTargetKey === groupKey;
              const gallons = group.barrels
                .filter((barrel) => barrel.status === 'aging')
                .reduce((sum, barrel) => sum + barrel.current_volume_gal, 0);
              return (
                <section
                  key={group.locationId ?? group.name}
                  className={`process-stage-zone warehouse-location${index % 2 === 0 ? ' process-stage-zone--alt' : ''}${dropActive ? ' warehouse-location--drop-active' : ''}`}
                >
                  <div className="process-stage-header">
                    <span className="process-stage-label">{group.name}</span>
                    <span className="process-stage-count">
                      {group.barrels.length} barrel{group.barrels.length === 1 ? '' : 's'}
                      {gallons > 0 ? ` · ${formatGal(gallons)} gal` : ''}
                    </span>
                    <div className="warehouse-location-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => openNew(undefined, group.name === UNASSIGNED_WAREHOUSE_LOCATION ? '' : group.name)}
                      >
                        + Barrel
                      </button>
                      {group.locationId != null && group.barrels.length === 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => handleRemoveLocation(group.locationId as number, group.name)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    className={`warehouse-barrel-row${group.barrels.length === 0 ? ' warehouse-barrel-row--empty' : ''}${dropActive ? ' warehouse-barrel-row--drop-active' : ''}`}
                    onDragOver={barrelQuery ? undefined : (event) => handleLocationDragOver(event, group)}
                    onDragLeave={barrelQuery ? undefined : (event) => handleLocationDragLeave(event, group)}
                    onDrop={barrelQuery ? undefined : (event) => handleLocationDrop(event, group)}
                  >
                    {group.barrels.length === 0 ? (
                      <p className="warehouse-location-empty">
                        {barrelQuery ? 'No barrels here.' : 'Drop barrels here or use + Barrel.'}
                      </p>
                    ) : (
                      group.barrels.map((barrel) => {
                        const contents = barrelContents(barrel) || barrel.wood_type;
                        const age = formatBarrelAgeForBarrel(barrel);
                        const dragging = draggingBarrelId === barrel.id;
                        return (
                          <button
                            key={barrel.id}
                            type="button"
                            draggable={!barrelQuery}
                            className={`warehouse-barrel${selectedId === barrel.id ? ' warehouse-barrel--selected' : ''}${dragging ? ' warehouse-barrel--dragging' : ''}`}
                            aria-label={barrel.barrel_number}
                            aria-grabbed={dragging}
                            title={[
                              barrel.barrel_number,
                              contents,
                              barrelVolumeLabel(barrel),
                              barrel.initial_abv > 0 && barrel.current_volume_gal > 0
                                ? `${barrel.initial_abv.toFixed(1)}% ABV`
                                : null,
                              age,
                              barrelQuery ? null : 'Drag to another location',
                            ].filter(Boolean).join(' · ')}
                            onClick={() => setSelectedId(barrel.id)}
                            onDragStart={barrelQuery ? undefined : (event) => handleBarrelDragStart(event, barrel.id)}
                            onDragEnd={barrelQuery ? undefined : handleBarrelDragEnd}
                          >
                            <BarrelVisual
                              barrelNumber={barrel.barrel_number}
                              status={barrel.status}
                              volumeGal={barrel.current_volume_gal}
                              fillDate={barrel.fill_date}
                            />
                          </button>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <aside className="process-sidebar">
            <section className="process-sidebar-section process-sidebar-section--summary">
              <div className="process-stat-grid process-stat-grid--compact">
                <div className="process-stat">
                  <span className="process-stat-value">{agingCount}</span>
                  <span className="process-stat-label">Aging</span>
                </div>
                <div className="process-stat">
                  <span className="process-stat-value">{formatGal(totalVolume)}</span>
                  <span className="process-stat-label">Gallons</span>
                </div>
                <div className="process-stat">
                  <span className="process-stat-value">{locations.length}</span>
                  <span className="process-stat-label">Locations</span>
                </div>
                <div className="process-stat">
                  <span className="process-stat-value">{barrels.length}</span>
                  <span className="process-stat-label">Barrels</span>
                </div>
              </div>
            </section>
            <section className="process-sidebar-section process-sidebar-section--detail">
              <div className="process-panel process-panel--detail">
                {!selected ? (
                  <>
                    <h4 className="process-panel-title">Selected barrel</h4>
                    <p className="process-panel-empty">
                      Select a barrel to see its fill, age, and warehouse location.
                    </p>
                  </>
                ) : (
                  <>
                    <h4 className="process-panel-title">{selected.barrel_number}</h4>
                    <p className="process-equipment-detail-code">{selected.wood_type}</p>
                    <dl className="process-equipment-detail-list">
                      <dt>Contents</dt>
                      <dd>{selectedContents || '—'}</dd>
                      <dt>Status</dt>
                      <dd><StatusBadge status={selected.status} /></dd>
                      <dt>Location</dt>
                      <dd>{selected.warehouse_location || UNASSIGNED_WAREHOUSE_LOCATION}</dd>
                      <dt>Fill</dt>
                      <dd>
                        {formatGal(selected.current_volume_gal)} / {formatGal(selected.capacity_gal)} gal
                        {selected.capacity_gal > 0
                          ? ` (${Math.round((selected.current_volume_gal / selected.capacity_gal) * 100)}%)`
                          : ''}
                      </dd>
                      <dt>ABV</dt>
                      <dd>{selected.initial_abv > 0 ? `${selected.initial_abv.toFixed(1)}%` : '—'}</dd>
                      <dt>Filled</dt>
                      <dd>{formatDateDisplay(selected.fill_date)}</dd>
                      <dt>Age</dt>
                      <dd>{selectedAge ?? '—'}</dd>
                      <dt>Alcohol source</dt>
                      <dd>
                        {selectedAlcoholSource
                          ?? (selectedFills.length > 0
                            ? 'See fill history below'
                            : 'Manual (no tank recorded)')}
                      </dd>
                      {selectedFills.length > 0 && (
                        <>
                          <dt>Fill history</dt>
                          <dd>
                            <ul className="barrel-fill-source-list" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                              {selectedFills.map((fill) => (
                                <li key={fill.id}>
                                  {formatDateDisplay(fill.fill_date)}
                                  {' · '}
                                  {barrelFillAlcoholSourceLabel(fill, tankNameById)}
                                </li>
                              ))}
                            </ul>
                          </dd>
                        </>
                      )}
                      {selectedRun && !selectedTank && selectedFills.length === 0 && (
                        <>
                          <dt>Legacy source</dt>
                          <dd>Distillation {selectedRun.batch_number}</dd>
                        </>
                      )}
                      {selected.notes ? (
                        <>
                          <dt>Notes</dt>
                          <dd>{selected.notes}</dd>
                        </>
                      ) : null}
                    </dl>
                    <div className="process-next-actions-row" style={{ marginTop: '0.85rem' }}>
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => openEdit(selected)}>Fill/edit</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => handleDelete(selected.id)}>Delete</button>
                    </div>
                  </>
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>

      {showLocationForm && (
        <Modal title="Add warehouse location" onClose={() => setShowLocationForm(false)}>
          <div className="form-grid">
            <div className="form-group full-width">
              <label>Location name</label>
              <input
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Rickhouse B"
                autoFocus
              />
              <p className="field-hint">The location shows on the warehouse floor even before a barrel is placed there.</p>
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setShowLocationForm(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleAddLocation}>Add location</button>
          </div>
        </Modal>
      )}

      {showForm && (
        <Modal title={editId ? 'Edit Barrel' : 'New Barrel'} onClose={() => setShowForm(false)}>
          {!editId && (
            <p className="field-hint" style={{ marginTop: 0 }}>
              Saving a new barrel deducts 1 from inventory ({BARREL_STOCK_ITEM_NAME}).
            </p>
          )}
          <div className="form-grid">
            <div className="form-group">
              <label>Barrel Number</label>
              <input value={form.barrel_number} onChange={(e) => setForm({ ...form, barrel_number: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Spirit Type</label>
              <input value={form.spirit_type} onChange={(e) => setForm({ ...form, spirit_type: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Wood Type</label>
              <input value={form.wood_type} onChange={(e) => setForm({ ...form, wood_type: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Capacity (gal)</label>
              <input type="number" step="0.1" value={form.capacity_gal || ''} onChange={(e) => setForm({ ...form, capacity_gal: parseFloat(e.target.value) || 0 })} />
            </div>
            <div className="form-group">
              <label>Fill Date</label>
              <DatePicker
                value={form.fill_date}
                onChange={(fill_date) => setForm({ ...form, fill_date })}
              />
            </div>
            {!editId && (
              <>
                <div className="form-group">
                  <label>Source tank type</label>
                  <select
                    value={sourceTankType}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setSourceTankType(nextType);
                      if (form.source_holding_tank_equipment_id) {
                        const current = spiritVessels.find((t) => t.id === form.source_holding_tank_equipment_id);
                        if (!current || current.equipment_type !== nextType) {
                          setSourceTankSelect(SOURCE_TANK_UNSET);
                          applySourceTankSelection(null);
                        }
                      }
                    }}
                  >
                    <option value="">Select type…</option>
                    {sourceTankTypeOptions.map((type) => (
                      <option key={type} value={type}>{equipmentTypeLabel(type)}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group full-width">
                  <label>Source tank</label>
                  <select
                    value={
                      sourceTankSelect === SOURCE_TANK_MANUAL
                        ? SOURCE_TANK_MANUAL
                        : form.source_holding_tank_equipment_id
                          ? String(form.source_holding_tank_equipment_id)
                          : SOURCE_TANK_UNSET
                    }
                    onChange={(e) => {
                      const choice = e.target.value;
                      if (choice === SOURCE_TANK_UNSET) {
                        setSourceTankSelect(SOURCE_TANK_UNSET);
                        applySourceTankSelection(null);
                        return;
                      }
                      if (choice === SOURCE_TANK_MANUAL) {
                        setShowManualFillWarning(true);
                        return;
                      }
                      const source_holding_tank_equipment_id = parseInt(choice, 10);
                      setSourceTankSelect(choice);
                      applySourceTankSelection(source_holding_tank_equipment_id);
                    }}
                  >
                    <option value={SOURCE_TANK_UNSET}>Select source tank…</option>
                    {sourceTankType
                      ? tanksOfEquipmentType(tanksWithSpirit, sourceTankType).map((t) => (
                        <option key={t.id} value={t.id}>
                          {tankDropdownLabel(t.name, t.id)}
                        </option>
                      ))
                      : null}
                    <option value={SOURCE_TANK_MANUAL}>— None (manual volume / ABV) —</option>
                  </select>
                  {!sourceTankType && sourceTankSelect !== SOURCE_TANK_MANUAL && (
                    <span className="field-hint">
                      Choose a tank type, then pick the vessel with spirit to fill from.
                    </span>
                  )}
                  {sourceTankSelect === SOURCE_TANK_MANUAL && (
                    <span className="field-hint" style={{ color: 'var(--danger, #dc2626)' }}>
                      Manual fill — no spirit will be deducted from a tank.
                    </span>
                  )}
                  {form.source_holding_tank_equipment_id ? (
                    <span className="field-hint">
                      Initial fill is transferred from this tank and deducted from the tank ledger on save.
                    </span>
                  ) : null}
                </div>
              </>
            )}
            {editId && (
              <div className="form-group full-width">
                <label>Source tank</label>
                <input
                  readOnly
                  value={
                    selectedNewSourceTank?.name
                    ?? (form.source_run_id ? `Distillation run #${form.source_run_id}` : 'Manual / not from a tank')
                  }
                />
                {form.source_run_id ? (
                  <span className="field-hint">Legacy source run #{form.source_run_id} (distillation).</span>
                ) : null}
              </div>
            )}
            <div className="form-group">
              <label>Initial ABV (%)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={MAX_ENTERED_ABV}
                value={form.initial_abv || ''}
                disabled={abvLockedToSource}
                onChange={(e) => {
                  if (abvLockedToSource) return;
                  const limited = limitAbvInput(e.target.value);
                  setForm({ ...form, initial_abv: limited.trim() === '' ? 0 : parseFloat(limited) || 0 });
                }}
              />
              {form.source_holding_tank_equipment_id && selectedNewSourceTank ? (
                <span className="field-hint">From source tank ({selectedNewSourceTank.abv.toFixed(1)}% ABV).</span>
              ) : null}
              {sourceTankSelect === SOURCE_TANK_MANUAL && !editId ? (
                <span className="field-hint">Enter ABV when filling without a source tank.</span>
              ) : null}
            </div>
            <div className="form-group">
              <label>{editId ? 'Current volume (gal)' : 'Initial fill volume (gal)'}</label>
              <input
                type="number"
                step="0.1"
                value={form.current_volume_gal || ''}
                onChange={(e) => setForm({ ...form, current_volume_gal: parseFloat(e.target.value) || 0 })}
              />
              {!editId && form.source_holding_tank_equipment_id && selectedNewSourceTank ? (
                <span className="field-hint">
                  Max {newBarrelMaxFill.toFixed(1)} gal (tank {selectedNewSourceTank.volume_gal.toFixed(1)} · capacity {form.capacity_gal}).
                </span>
              ) : null}
            </div>
            <div className="form-group">
              <label>Warehouse Location</label>
              <select
                value={addingLocation ? NEW_LOCATION : form.warehouse_location}
                onChange={(e) => {
                  if (e.target.value === NEW_LOCATION) {
                    setAddingLocation(true);
                    setNewLocationName('');
                    return;
                  }
                  setAddingLocation(false);
                  setForm({ ...form, warehouse_location: e.target.value });
                }}
              >
                <option value="">{UNASSIGNED_WAREHOUSE_LOCATION}</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.name}>{location.name}</option>
                ))}
                {form.warehouse_location
                  && !locations.some((location) => location.name.toLocaleLowerCase() === form.warehouse_location.toLocaleLowerCase())
                  && (
                    <option value={form.warehouse_location}>{form.warehouse_location}</option>
                  )}
                <option value={NEW_LOCATION}>+ Add location…</option>
              </select>
              {addingLocation && (
                <input
                  style={{ marginTop: '0.4rem' }}
                  value={newLocationName}
                  onChange={(e) => setNewLocationName(e.target.value)}
                  placeholder="New location name"
                />
              )}
            </div>
            <div className="form-group">
              <label>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as BarrelStatus })}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <p className="field-hint">The date is logged each time this status changes.</p>
            </div>
            <StatusDateLog kind="barrel" recordId={editId} />
            <div className="form-group full-width">
              <label>Notes</label>
              <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSave}>Save Barrel</button>
          </div>
        </Modal>
      )}

      {showManualFillWarning && (
        <Modal variant="danger" title="Warning" onClose={() => setShowManualFillWarning(false)}>
          <p style={{ color: 'var(--danger, #dc2626)', fontWeight: 600 }}>
            You have not selected a source tank.
          </p>
          <p>
            Spirit will not be drawn from tank inventory. Are you sure you want to fill this barrel without a source tank?
          </p>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setShowManualFillWarning(false)}>
              Go back
            </button>
            <button type="button" className="btn btn-danger" onClick={confirmManualBarrelFill}>
              Yes, fill without a source tank
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
