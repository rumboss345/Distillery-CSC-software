import { describe, expect, it } from 'vitest';
import { barrelFillAlcoholSourceLabel, barrelRecordAlcoholSourceLabel } from './barrel-fill-source';

describe('barrel-fill-source', () => {
  const tankNames = new Map([[7, 'Hearts Tank']]);

  it('labels a tank fill', () => {
    expect(
      barrelFillAlcoholSourceLabel(
        {
          source_holding_tank_equipment_id: 7,
          volume_gal: 50,
          abv: 63.2,
          fill_date: '2026-01-01',
          notes: null,
        },
        tankNames,
      ),
    ).toBe('Hearts Tank · 50.0 gal @ 63.2% ABV');
  });

  it('prefers barrel tank record then fill history', () => {
    expect(
      barrelRecordAlcoholSourceLabel(
        { source_holding_tank_equipment_id: 7, source_run_id: null },
        'Hearts Tank',
        undefined,
      ),
    ).toBe('Hearts Tank');
    expect(
      barrelRecordAlcoholSourceLabel(
        { source_holding_tank_equipment_id: null, source_run_id: null },
        undefined,
        undefined,
        [{
          source_holding_tank_equipment_id: 7,
          volume_gal: 40,
          abv: 60,
          fill_date: '2026-01-01',
          notes: null,
        }],
        tankNames,
      ),
    ).toBe('Hearts Tank');
  });
});