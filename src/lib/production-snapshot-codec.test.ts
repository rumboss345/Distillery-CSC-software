import { describe, expect, it } from 'vitest';
import {
  decodeProductionSnapshot,
  encodeProductionSnapshot,
  SNAPSHOT_ENCODING_GZIP_BASE64,
} from './production-snapshot-codec';

describe('production snapshot codec', () => {
  it('round-trips sqlite bytes through gzip-base64', () => {
    const sqlite = new Uint8Array([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33]);
    const wire = encodeProductionSnapshot(sqlite);
    expect(wire.snapshotEncoding).toBe(SNAPSHOT_ENCODING_GZIP_BASE64);
    expect(decodeProductionSnapshot(wire.database, wire.snapshotEncoding)).toEqual(sqlite);
  });

  it('reads legacy uncompressed base64', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const legacy = typeof Buffer !== 'undefined'
      ? Buffer.from(bytes).toString('base64')
      : btoa(String.fromCharCode(...bytes));
    expect(decodeProductionSnapshot(legacy)).toEqual(bytes);
  });
});