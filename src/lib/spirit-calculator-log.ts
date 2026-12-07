const STORAGE_KEY = 'csc_spirit_calculator_log_v1';
const MAX_ENTRIES = 10;

export type SpiritCalcToolId =
  | 'true-proof'
  | 'proof-down'
  | 'gauge'
  | 'conversions'
  | 'concentration'
  | 'correction';

export interface SpiritCalcLogEntry {
  id: string;
  tool: SpiritCalcToolId;
  toolLabel: string;
  savedAt: number;
  headline: string;
  subline?: string;
  inputs: Record<string, string>;
  steps: string[];
}

function readRaw(): SpiritCalcLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is SpiritCalcLogEntry => (
      row != null
      && typeof row === 'object'
      && typeof (row as SpiritCalcLogEntry).id === 'string'
      && typeof (row as SpiritCalcLogEntry).headline === 'string'
    ));
  } catch {
    return [];
  }
}

export function listSpiritCalcLog(): SpiritCalcLogEntry[] {
  return readRaw().slice(0, MAX_ENTRIES);
}

export function pushSpiritCalcLog(entry: Omit<SpiritCalcLogEntry, 'id' | 'savedAt'>): SpiritCalcLogEntry[] {
  const full: SpiritCalcLogEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: Date.now(),
  };
  const next = [full, ...readRaw()].slice(0, MAX_ENTRIES);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearSpiritCalcLog(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function latestLogForTool(tool: SpiritCalcToolId): SpiritCalcLogEntry | null {
  return readRaw().find((row) => row.tool === tool) ?? null;
}

export function latestTrueProofFromLog(): { proof: number; abv: number } | null {
  const row = readRaw().find((e) => e.tool === 'true-proof');
  if (!row) return null;
  const proof = parseFloat(row.inputs.trueProof ?? row.inputs.proof ?? '');
  const abv = parseFloat(row.inputs.abv ?? '');
  if (!Number.isFinite(proof) || proof <= 0) return null;
  return {
    proof,
    abv: Number.isFinite(abv) && abv > 0 ? abv : proof / 2,
  };
}