import { describe, expect, it } from 'vitest';
import { hashRow } from './production-engine';

describe('production persist hashing', () => {
  it('keeps stable hashes across SQLite-like and JSON types', () => {
    const row = { id: 1, volume_gal: 12.3456789, active: 1, notes: null };
    const first = hashRow(row);
    const second = hashRow({ ...row, volume_gal: 12.345679 });
    expect(first).toBe(second);
  });
});