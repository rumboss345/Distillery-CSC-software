import type { DistillationRun } from '../types';
import { runConsumesSource } from './still-charge';
import { isTankSourcedRun } from './distillation-run-types';

/** Tank draws use the commit instant so same-day transfers are not blended with the charge. */
export const DISTILLATION_CHARGE_DRAWN_AT_SQL = `
  COALESCE(s.drawn_at, r.charge_committed_at, r.run_date)
`;

export const DISTILLATION_CHARGE_DRAWN_AT_RUN_SQL = `
  COALESCE(r.charge_committed_at, r.run_date)
`;

export function distillationTankChargeCommitted(run: Pick<DistillationRun, 'charge_committed_at' | 'status'> | null | undefined): boolean {
  if (!run?.charge_committed_at?.trim()) return false;
  return runConsumesSource(run.status);
}

export function distillationRunNeedsChargeReturn(
  previous: Pick<DistillationRun, 'status' | 'charge_committed_at' | 'run_type'> | null | undefined,
  nextStatus: string,
): boolean {
  if (!previous || !distillationTankChargeCommitted(previous)) return false;
  if (previous.status !== 'running') return false;
  if (nextStatus === 'running' || nextStatus === 'complete') return false;
  return isTankSourcedRun(previous.run_type);
}

export interface DistillationChargeReturnInput {
  destTankId: number;
  assigned_user_id: number;
  assigned_user_name: string;
}