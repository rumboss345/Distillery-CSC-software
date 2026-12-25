import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import initSqlJs, { type Database as SqlDatabase } from 'sql.js';
import {
  ADMIN_APPROVAL_REQUIRED_ERROR,
  mutationNeedsAdminApproval,
  mutationTargetId,
  PRODUCTION_MUTATIONS,
} from '../src/db/production-catalog.ts';
import { isAdminRole } from '../src/lib/roles.ts';
import { PG_BACKUP_FORMAT, PG_BACKUP_VERSION, pgBackupError, type PgBackupFile } from '../src/lib/pg-backup.ts';
import { SCHEMA } from '../src/db/schema.ts';
import { setMutationActorRole } from '../src/db/mutation-actor.ts';
import { bindSqlHandle, type SqlHandle } from '../src/db/sql-session.ts';
import * as queries from '../src/db/queries.ts';
import {
  ARCHIVE_OLD_AUDIT_DELETE,
  ARCHIVE_OLD_AUDIT_INSERT,
  auditArchiveCutoff,
} from '../src/lib/audit-archive.ts';
import {
  encodeProductionSnapshot,
  type ProductionSnapshotEncoding,
} from '../src/lib/production-snapshot-codec.ts';
import { getPool, redactDatabaseUrl } from './pg.ts';
import { tankSetVolumeRequiresOwnerAck } from '../src/lib/tank-set-volume-notify.js';
import {
  notifyOwnersOfTankSetVolume,
  tankSetVolumeNoticeFromMutation,
} from './tank-set-volume-notify.js';

export interface AuditEventRow {
  id: number;
  email: string;
  action: string;
  summary: string;
  created_at: string;
}

const wasmPath = join(dirname(fileURLToPath(import.meta.url)), '../node_modules/sql.js/dist/sql-wasm.wasm');

export class ProductionConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProductionConflict';
  }
}

export class AdminApprovalRequired extends Error {
  constructor() {
    super(ADMIN_APPROVAL_REQUIRED_ERROR);
    this.name = 'AdminApprovalRequired';
  }
}

/** The administrator who re-entered their credentials for this staff change. */
export interface AdminApproval {
  id: number;
  email: string;
}

interface Actor {
  id: number;
  email: string;
  role?: string;
}

let SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;
let memory: SqlDatabase | null = null;
let memoryRevision = -1;
const rowHashes = new Map<string, { rev: number; hash: string }>();

function coerceSqliteValue(value: unknown, declaredType: string): unknown {
  if (value == null) return null;
  const type = declaredType.toUpperCase();
  const numeric = type.includes('INT')
    || type === 'REAL'
    || type.includes('DOUBLE')
    || type.includes('FLOAT')
    || type.includes('NUMERIC');
  if (numeric) {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : value;
    }
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString().replace('T', ' ').slice(0, 19);
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function normalizeHashValue(value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : null;
  }
  if (value instanceof Date) {
    return value.toISOString().replace('T', ' ').slice(0, 19);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed !== '' && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) return Math.round(parsed * 1e6) / 1e6;
    }
    const iso = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/);
    if (iso) return `${iso[1]} ${iso[2]}`;
  }
  return value;
}

/** Same row from SQLite and PostgreSQL must hash the same after a round-trip. */
export function hashRow(row: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = {};
  for (const key of Object.keys(row).sort()) {
    normalized[key] = normalizeHashValue(row[key]);
  }
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function rowHashMap(db: SqlDatabase): Map<string, string> {
  const hashes = new Map<string, string>();
  for (const table of tableNames(db)) {
    for (const row of rowsOf(db, table)) {
      const id = Number(row.id);
      if (!Number.isFinite(id)) continue;
      hashes.set(`${table}:${id}`, hashRow(row));
    }
  }
  return hashes;
}

function tableNames(db: SqlDatabase): string[] {
  const stmt = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const names: string[] = [];
  while (stmt.step()) names.push(String(stmt.get()[0]));
  stmt.free();
  return names;
}

function columns(db: SqlDatabase, table: string): string[] {
  return columnInfo(db, table).map((column) => column.name);
}

function columnInfo(db: SqlDatabase, table: string): { name: string; type: string }[] {
  const stmt = db.prepare(`PRAGMA table_info(${table})`);
  const cols: { name: string; type: string }[] = [];
  while (stmt.step()) {
    const row = stmt.get();
    cols.push({ name: String(row[1]), type: String(row[2] ?? '') });
  }
  stmt.free();
  return cols;
}

function rowsOf(db: SqlDatabase, table: string): Record<string, unknown>[] {
  const stmt = db.prepare(`SELECT * FROM ${table}`);
  const rows: Record<string, unknown>[] = [];
  const cols = columns(db, table);
  while (stmt.step()) {
    const values = stmt.get();
    const row: Record<string, unknown> = {};
    cols.forEach((col, index) => {
      row[col] = values[index] ?? null;
    });
    rows.push(row);
  }
  stmt.free();
  return rows;
}

async function sqlModule(): Promise<Awaited<ReturnType<typeof initSqlJs>>> {
  if (!SQL) {
    SQL = await initSqlJs({ wasmBinary: readFileSync(wasmPath) });
  }
  return SQL;
}

function attach(db: SqlDatabase): void {
  memory = db;
  bindSqlHandle(() => memory as unknown as SqlHandle | null);
}

async function reloadFromPostgres(client: import('pg').PoolClient): Promise<void> {
  const sql = await sqlModule();
  const db = new sql.Database();
  db.run('PRAGMA foreign_keys = OFF');
  db.run(SCHEMA);
  const names = tableNames(db);
  db.run('BEGIN TRANSACTION');
  try {
    for (const table of names) {
      const info = columnInfo(db, table);
      const cols = info.map((column) => column.name);
      const result = await client.query(`SELECT ${cols.map((col) => `"${col}"`).join(', ')} FROM ${table}`);
      const placeholders = cols.map(() => '?').join(', ');
      const insert = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`);
      for (const row of result.rows) {
        insert.run(info.map((column) => coerceSqliteValue(row[column.name], column.type)));
      }
      insert.free();
    }
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  const revisions = await client.query('SELECT table_name, row_id, change_rev, row_hash FROM production_row_revisions');
  rowHashes.clear();
  for (const row of revisions.rows) {
    rowHashes.set(`${row.table_name}:${row.row_id}`, { rev: Number(row.change_rev), hash: String(row.row_hash) });
  }
  const meta = await client.query('SELECT revision FROM production_meta WHERE id = 1');
  memoryRevision = Number(meta.rows[0]?.revision ?? 0);
  if (memory) memory.close();
  attach(db);
  queries.clearOrphanDistillationGinRecipeIds();
  queries.clearOrphanFermenterWashTransfers();
}

/** Keep each INSERT under PostgreSQL's bind-parameter limit on wide tables. */
function insertChunkSize(columnCount: number): number {
  const cap = Math.floor(55_000 / Math.max(columnCount, 1));
  return Math.max(1, Math.min(300, cap));
}

async function insertPgRows(
  client: import('pg').PoolClient,
  table: string,
  cols: string[],
  rows: Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;
  const colList = cols.map((col) => `"${col}"`).join(', ');
  const chunkSize = insertChunkSize(cols.length);
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const valueGroups: string[] = [];
    const params: unknown[] = [];
    let param = 1;
    for (const row of chunk) {
      valueGroups.push(`(${cols.map(() => `$${param++}`).join(', ')})`);
      for (const col of cols) params.push(row[col] ?? null);
    }
    await client.query(
      `INSERT INTO ${table} (${colList}) VALUES ${valueGroups.join(', ')}`,
      params,
    );
  }
}

type RevisionInsertRow = { table: string; id: number; rev: number; hash: string };

async function insertRevisionRows(
  client: import('pg').PoolClient,
  revisionRows: RevisionInsertRow[],
): Promise<void> {
  if (revisionRows.length === 0) return;
  const chunkSize = insertChunkSize(4);
  for (let offset = 0; offset < revisionRows.length; offset += chunkSize) {
    const chunk = revisionRows.slice(offset, offset + chunkSize);
    const valueGroups: string[] = [];
    const params: unknown[] = [];
    let param = 1;
    for (const row of chunk) {
      valueGroups.push(`($${param++}, $${param++}, $${param++}, $${param++})`);
      params.push(row.table, row.id, row.rev, row.hash);
    }
    await client.query(
      `INSERT INTO production_row_revisions (table_name, row_id, change_rev, row_hash) VALUES ${valueGroups.join(', ')}`,
      params,
    );
  }
}

async function persistToPostgres(
  client: import('pg').PoolClient,
  nextRevision: number,
  hashesBefore?: Map<string, string>,
): Promise<void> {
  if (!memory) throw new Error('Database not initialized');
  const names = tableNames(memory);
  await client.query('SET CONSTRAINTS ALL DEFERRED');
  if (names.length > 0) {
    await client.query(`TRUNCATE TABLE ${names.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
  await client.query('DELETE FROM production_row_revisions');
  const revisionRows: RevisionInsertRow[] = [];
  for (const table of names) {
    const cols = columns(memory, table);
    const rows = rowsOf(memory, table);
    await insertPgRows(client, table, cols, rows);
    for (const row of rows) {
      const id = Number(row.id);
      if (!Number.isFinite(id)) continue;
      const key = `${table}:${id}`;
      const hash = hashRow(row);
      const previous = rowHashes.get(key);
      // Compare to the row as it was after reload, not the last stored hash.
      // A PostgreSQL round-trip must not look like an edit of this recipe or batch.
      const unchanged = hashesBefore
        ? hashesBefore.get(key) === hash
        : previous?.hash === hash;
      const rev = unchanged && previous ? previous.rev : nextRevision;
      rowHashes.set(key, { rev, hash });
      revisionRows.push({ table, id, rev, hash });
    }
    const maxId = rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0);
    if (maxId > 0) {
      await client.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), $2, true)`, [table, maxId]);
    }
  }
  await insertRevisionRows(client, revisionRows);
  await client.query('UPDATE production_meta SET revision = $1, updated_at = to_char(CURRENT_TIMESTAMP AT TIME ZONE \'UTC\', \'YYYY-MM-DD HH24:MI:SS\') WHERE id = 1', [nextRevision]);
  memoryRevision = nextRevision;
}

export async function initProductionEngine(): Promise<void> {
  const client = await getPool().connect();
  try {
    await reloadFromPostgres(client);
  } finally {
    client.release();
  }
}

export function productionRevision(): number {
  return memoryRevision < 0 ? 0 : memoryRevision;
}

export function productionSnapshotWire(): { snapshot: string; snapshotEncoding: ProductionSnapshotEncoding } {
  if (!memory) throw new Error('Database not initialized');
  const { database, snapshotEncoding } = encodeProductionSnapshot(new Uint8Array(memory.export()));
  return { snapshot: database, snapshotEncoding };
}

/** @deprecated Prefer productionSnapshotWire for API responses. */
export function productionSnapshot(): string {
  return productionSnapshotWire().snapshot;
}

/** Read the server snapshot through the same query module that saves use. */
export function readProduction<T>(read: (api: typeof queries) => T): T {
  return read(queries);
}

function auditSummary(name: string, targetId: number | null): string {
  const words = name.replace(/([A-Z])/g, ' $1').trim();
  const sentence = words.charAt(0).toUpperCase() + words.slice(1);
  const text = targetId != null ? `${sentence} #${targetId}` : sentence;
  return text.slice(0, 500);
}

function callMutation(name: string, args: unknown[]): unknown {
  const fn = (queries as Record<string, unknown>)[name];
  if (typeof fn !== 'function') throw new Error('That action is not available.');
  return fn(...args);
}

export async function runProductionMutation(
  name: string,
  args: unknown[],
  actor: Actor,
  baseRevision: number,
  adminApproval: AdminApproval | null = null,
): Promise<{ result: unknown; revision: number; snapshot: string; snapshotEncoding: ProductionSnapshotEncoding }> {
  const mutation = PRODUCTION_MUTATIONS[name];
  if (!mutation) throw new Error('That action is not available.');
  const client = await getPool().connect();
  let snapshotBefore: Uint8Array | null = null;
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL statement_timeout = '120000'`);
    await client.query('SELECT pg_advisory_xact_lock($1)', [841_234]);
    const locked = await client.query('SELECT revision FROM production_meta WHERE id = 1 FOR UPDATE');
    const pgRevision = Number(locked.rows[0]?.revision ?? 0);
    if (!memory || memoryRevision !== pgRevision) {
      await reloadFromPostgres(client);
    }
    queries.resetDeferredEquipmentStatusSync();
    const hashesBefore = rowHashMap(memory!);
    const targetId = mutationTargetId(mutation, args);
    if (mutation.table && targetId != null) {
      const current = rowHashes.get(`${mutation.table}:${targetId}`);
      if (current && current.rev > baseRevision) {
        throw new ProductionConflict('Someone else saved this record. The screen now shows their version.');
      }
    }
    const needsApproval = !isAdminRole(actor.role) && mutationNeedsAdminApproval(name, args);
    if (needsApproval && !adminApproval) throw new AdminApprovalRequired();
    let tankSetBook: { volume_gal: number; abv: number } | null = null;
    if (name === 'saveHoldingTankOnHand' && args[0] && typeof args[0] === 'object') {
      const tankId = Number((args[0] as { tankEquipmentId?: number }).tankEquipmentId);
      if (Number.isInteger(tankId) && tankId > 0) {
        const book = queries.getHoldingTankContents(tankId);
        tankSetBook = { volume_gal: book.volume_gal, abv: book.abv };
      }
    }
    const staffQueuedTankSet = tankSetVolumeRequiresOwnerAck(actor.role)
      && (name === 'saveHoldingTankOnHand' || name === 'clearHoldingTankOnHand');
    const callName = staffQueuedTankSet ? 'queueTankSetVolumeRequest' : name;
    const callArgs = staffQueuedTankSet
      ? [name, args, actor.email ?? '']
      : args;
    snapshotBefore = memory!.export();
    setMutationActorRole(actor.role ?? null);
    let result: unknown;
    try {
      result = callMutation(callName, callArgs);
      queries.flushDeferredEquipmentStatusSync();
    } finally {
      setMutationActorRole(null);
    }
    queries.clearOrphanDistillationGinRecipeIds();
    queries.clearOrphanFermenterWashTransfers();
    const nextRevision = memoryRevision + 1;
    await persistToPostgres(client, nextRevision, hashesBefore);
    const summary = needsApproval && adminApproval
      ? `${auditSummary(name, targetId)} (approved by ${adminApproval.email})`
      : auditSummary(name, targetId);
    await client.query(
      `INSERT INTO audit_events (user_id, email, action, summary) VALUES ($1, $2, $3, $4)`,
      [actor.id, actor.email, callName, summary.slice(0, 500)],
    );
    await client.query('COMMIT');
    if (staffQueuedTankSet && result && typeof result === 'object') {
      const queued = result as { pending?: boolean; requestId?: number };
      if (queued.pending && queued.requestId) {
        try {
          const tankNameFor = (tankId: number) => (
            queries.getFloorEquipment().find((row) => row.id === tankId)?.name ?? `Tank #${tankId}`
          );
          const notice = tankSetVolumeNoticeFromMutation(name, args, tankNameFor);
          if (notice) {
            if (tankSetBook) {
              notice.bookVolumeGal = tankSetBook.volume_gal;
              notice.bookAbv = tankSetBook.abv;
            }
            await notifyOwnersOfTankSetVolume(
              actor.id,
              actor.role ?? 'user',
              notice,
              queued.requestId,
            );
          }
        } catch {
          // Messaging failure must not undo a queued request.
        }
      }
    }
    const wire = productionSnapshotWire();
    return { result: result ?? null, revision: memoryRevision, ...wire };
  } catch (error) {
    await client.query('ROLLBACK');
    if (snapshotBefore && SQL) {
      if (memory) memory.close();
      attach(new SQL.Database(snapshotBefore));
    }
    const message = error instanceof Error ? error.message : 'The change could not be saved.';
    if (error instanceof ProductionConflict || error instanceof AdminApprovalRequired) throw error;
    throw new Error(redactDatabaseUrl(message));
  } finally {
    client.release();
  }
}

export async function exportProductionBackup(): Promise<PgBackupFile> {
  if (!memory) await initProductionEngine();
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const table of tableNames(memory!)) {
    tables[table] = rowsOf(memory!, table);
  }
  return {
    format: PG_BACKUP_FORMAT,
    version: PG_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

export async function restoreProductionBackup(value: unknown, actor: Actor): Promise<{ revision: number; snapshot: string; snapshotEncoding: ProductionSnapshotEncoding }> {
  const error = pgBackupError(value);
  if (error) throw new Error(error);
  const backup = value as PgBackupFile;
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [841_234]);
    await reloadFromPostgres(client);
    const sql = await sqlModule();
    const db = new sql.Database();
    db.run('PRAGMA foreign_keys = OFF');
    db.run(SCHEMA);
    const known = new Set(tableNames(db));
    for (const [table, rows] of Object.entries(backup.tables)) {
      if (!known.has(table) || !Array.isArray(rows)) continue;
      const cols = columns(db, table);
      const insert = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
      for (const row of rows) {
        insert.run(cols.map((col) => (row as Record<string, unknown>)[col] ?? null));
      }
      insert.free();
    }
    if (memory) memory.close();
    attach(db);
    rowHashes.clear();
    const nextRevision = memoryRevision + 1;
    await persistToPostgres(client, nextRevision);
    await client.query(
      `INSERT INTO audit_events (user_id, email, action, summary) VALUES ($1, $2, $3, $4)`,
      [actor.id, actor.email, 'restore', 'Restored a PostgreSQL backup'],
    );
    await client.query('COMMIT');
    return { revision: memoryRevision, ...productionSnapshotWire() };
  } catch (error) {
    await client.query('ROLLBACK');
    await initProductionEngine();
    const message = error instanceof Error ? error.message : 'The backup could not be restored.';
    throw new Error(redactDatabaseUrl(message));
  } finally {
    client.release();
  }
}

export async function clearProductionData(actor: Actor): Promise<{ revision: number; snapshot: string; snapshotEncoding: ProductionSnapshotEncoding }> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [841_234]);
    const meta = await client.query('SELECT revision FROM production_meta WHERE id = 1 FOR UPDATE');
    const sql = await sqlModule();
    const db = new sql.Database();
    db.run('PRAGMA foreign_keys = OFF');
    db.run(SCHEMA);
    if (memory) memory.close();
    attach(db);
    rowHashes.clear();
    memoryRevision = Number(meta.rows[0]?.revision ?? 0);
    await reloadStructure(client);
    const nextRevision = memoryRevision + 1;
    await persistToPostgres(client, nextRevision);
    await client.query(
      `INSERT INTO audit_events (user_id, email, action, summary) VALUES ($1, $2, $3, $4)`,
      [actor.id, actor.email, 'clear', 'Cleared production records'],
    );
    await client.query('COMMIT');
    return { revision: memoryRevision, ...productionSnapshotWire() };
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : 'Production records could not be cleared.';
    throw new Error(redactDatabaseUrl(message));
  } finally {
    client.release();
  }
}

async function reloadStructure(client: import('pg').PoolClient): Promise<void> {
  const categories = await client.query('SELECT name FROM inventory_categories ORDER BY id');
  const plans = await client.query('SELECT id, name, width_ft, height_ft, notes FROM floor_plans ORDER BY id');
  if (!memory) return;
  for (const row of categories.rows) {
    memory.run('INSERT INTO inventory_categories (name) VALUES (?)', [row.name]);
  }
  for (const row of plans.rows) {
    memory.run(
      'INSERT INTO floor_plans (id, name, width_ft, height_ft, notes) VALUES (?, ?, ?, ?, ?)',
      [row.id, row.name, row.width_ft, row.height_ft, row.notes],
    );
  }
}

export async function archiveOldAuditEvents(now = new Date()): Promise<number> {
  const cutoff = auditArchiveCutoff(now);
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(ARCHIVE_OLD_AUDIT_INSERT, [cutoff]);
    const deleted = await client.query(ARCHIVE_OLD_AUDIT_DELETE, [cutoff]);
    await client.query('COMMIT');
    return deleted.rowCount ?? 0;
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : 'The audit log could not be archived.';
    throw new Error(redactDatabaseUrl(message));
  } finally {
    client.release();
  }
}

export async function listAuditEvents(limit = 100, now = new Date()): Promise<AuditEventRow[]> {
  await archiveOldAuditEvents(now);
  const cutoff = auditArchiveCutoff(now);
  const result = await getPool().query(
    `SELECT id, email, action, summary, created_at
     FROM audit_events
     WHERE created_at >= $1
     ORDER BY id DESC
     LIMIT $2`,
    [cutoff, Math.min(Math.max(limit, 1), 200)],
  );
  return result.rows;
}

export async function listArchivedAuditEvents(limit = 100): Promise<AuditEventRow[]> {
  const result = await getPool().query(
    `SELECT id, email, action, summary, created_at
     FROM audit_events_archive
     ORDER BY id DESC
     LIMIT $1`,
    [Math.min(Math.max(limit, 1), 200)],
  );
  return result.rows;
}

export async function resetProductionEngineForTests(): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
    await client.query('GRANT ALL ON SCHEMA public TO distillery');
  } finally {
    client.release();
  }
  if (memory) {
    memory.close();
    memory = null;
  }
  memoryRevision = -1;
  rowHashes.clear();
}
