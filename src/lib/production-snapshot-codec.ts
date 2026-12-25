import { gunzipSync, gzipSync } from 'fflate';

export const SNAPSHOT_ENCODING_GZIP_BASE64 = 'gzip-base64' as const;

export type ProductionSnapshotEncoding = typeof SNAPSHOT_ENCODING_GZIP_BASE64 | undefined;

function base64ToBytes(encoded: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(encoded, 'base64'));
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

/** SQLite export bytes → wire format for JSON APIs. */
export function encodeProductionSnapshot(sqliteBytes: Uint8Array): {
  database: string;
  snapshotEncoding: typeof SNAPSHOT_ENCODING_GZIP_BASE64;
} {
  return {
    database: bytesToBase64(gzipSync(sqliteBytes)),
    snapshotEncoding: SNAPSHOT_ENCODING_GZIP_BASE64,
  };
}

/** JSON API payload → SQLite bytes for sql.js. */
export function decodeProductionSnapshot(database: string, encoding?: ProductionSnapshotEncoding): Uint8Array {
  const payload = base64ToBytes(database);
  if (encoding === SNAPSHOT_ENCODING_GZIP_BASE64) return gunzipSync(payload);
  return payload;
}