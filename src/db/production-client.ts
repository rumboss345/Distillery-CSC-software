import { getStoredToken } from '../lib/auth-api';
import { adminApprovalFor, clearAdminApproval } from '../lib/admin-approval';
import {
  decodeProductionSnapshot,
  type ProductionSnapshotEncoding,
} from '../lib/production-snapshot-codec';

interface ProductionBridge {
  revision: () => number;
  apply: (sqliteBytes: Uint8Array, revision: number) => void;
  notify: (message: string) => void;
  dismiss?: () => void;
}

let bridge: ProductionBridge | null = null;

export function configureProductionBridge(next: ProductionBridge): void {
  bridge = next;
}

export function productionUsesRemoteMutations(): boolean {
  return bridge != null;
}

type MutationResponseBody = {
  error?: string;
  result?: unknown;
  revision?: number;
  snapshot?: string;
  database?: string;
  snapshotEncoding?: ProductionSnapshotEncoding;
};

function sqliteBytesFromMutationBody(body: MutationResponseBody): Uint8Array | undefined {
  const encoded = mutationSnapshot(body);
  if (!encoded) return undefined;
  return decodeProductionSnapshot(encoded, body.snapshotEncoding);
}

function applyMutationResponse(
  name: string,
  status: number,
  body: MutationResponseBody,
): unknown {
  if (!bridge) throw new Error('PostgreSQL is not ready.');
  const snapshotBytes = sqliteBytesFromMutationBody(body);
  if (status === 409 && snapshotBytes && body.revision != null) {
    bridge.apply(snapshotBytes, body.revision);
    bridge.notify(body.error ?? 'Someone else saved this record. The screen now shows their version.');
    throw new Error(body.error ?? 'Someone else saved this record. The screen now shows their version.');
  }
  if (status < 200 || status >= 300) {
    throw new Error(body.error ?? 'The change could not be saved.');
  }
  const approval = adminApprovalFor(name);
  if (approval) clearAdminApproval();
  // A successful lab/approve/produce save must adopt this revision. Otherwise the
  // next step still sends the old revision and looks like someone else edited it.
  if (snapshotBytes && body.revision != null) bridge.apply(snapshotBytes, body.revision);
  bridge.dismiss?.();
  return body.result;
}

function mutationRequestHeaders(name: string): Headers {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const approval = adminApprovalFor(name);
  if (approval) headers.set('X-Admin-Approval', approval);
  return headers;
}

/** Async mutate — avoids blocking the browser during large PostgreSQL snapshots. */
export async function invokeProductionMutationAsync(name: string, args: unknown[]): Promise<unknown> {
  if (!bridge) throw new Error('PostgreSQL is not ready.');
  const response = await fetch('/api/production/mutate', {
    method: 'POST',
    headers: mutationRequestHeaders(name),
    body: JSON.stringify({ name, args, baseRevision: bridge.revision() }),
  });
  const body = await response.json().catch(() => ({})) as MutationResponseBody;
  await new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
  return applyMutationResponse(name, response.status, body);
}

export function invokeProductionMutation(name: string, args: unknown[]): unknown {
  if (!bridge) throw new Error('PostgreSQL is not ready.');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/production/mutate', false);
  const headers = mutationRequestHeaders(name);
  headers.forEach((value, key) => xhr.setRequestHeader(key, value));
  xhr.send(JSON.stringify({ name, args, baseRevision: bridge.revision() }));
  const body = xhr.responseText ? JSON.parse(xhr.responseText) as MutationResponseBody : {};
  return applyMutationResponse(name, xhr.status, body);
}

/** Server success uses `snapshot`; conflict and older replies use `database`. */
export function mutationSnapshot(body: { snapshot?: string; database?: string }): string | undefined {
  if (typeof body.snapshot === 'string' && body.snapshot) return body.snapshot;
  if (typeof body.database === 'string' && body.database) return body.database;
  return undefined;
}

export async function fetchProductionSnapshot(): Promise<{
  revision: number;
  database: string;
  snapshotEncoding?: ProductionSnapshotEncoding;
}> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch('/api/production/snapshot', { headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'The shared distillery record is not reachable.');
  return body;
}

export async function fetchProductionRevision(): Promise<number> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch('/api/production/revision', { headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'The shared distillery record is not reachable.');
  return Number(body.revision ?? 0);
}
