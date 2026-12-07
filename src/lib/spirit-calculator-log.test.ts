import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSpiritCalcLog,
  listSpiritCalcLog,
  pushSpiritCalcLog,
} from './spirit-calculator-log';

describe('spirit-calculator-log', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      store: {} as Record<string, string>,
      getItem(key: string) {
        return this.store[key] ?? null;
      },
      setItem(key: string, value: string) {
        this.store[key] = value;
      },
      removeItem(key: string) {
        delete this.store[key];
      },
    });
    clearSpiritCalcLog();
  });

  it('keeps at most ten entries', () => {
    for (let i = 0; i < 12; i += 1) {
      pushSpiritCalcLog({
        tool: 'true-proof',
        toolLabel: 'True proof',
        headline: `${i} proof`,
        inputs: {},
        steps: [],
      });
    }
    expect(listSpiritCalcLog()).toHaveLength(10);
    expect(listSpiritCalcLog()[0]?.headline).toBe('11 proof');
  });
});