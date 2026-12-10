// src/utils/cancelType.test.ts
import { describe, expect, it } from 'vitest';
import { deriveCancelableSuperArtNames } from './cancelType';
import type { MoveHitStats } from '../types';

function makeHit(overrides: Partial<MoveHitStats> = {}): MoveHitStats {
  return {
    damage: null,
    modifier: '',
    dGaugeGain: null,
    saGaugeGain: null,
    dGaugeChip: null,
    dGaugeChipPunishCounter: null,
    minDamageGuaranteePercent: null,
    dGaugeGainDuringRush: null,
    cancelType: null,
    cancelableSuperArts: [],
    ...overrides,
  };
}

describe('deriveCancelableSuperArtNames', () => {
  it('各段のcancelableSuperArtsの和集合を返す', () => {
    const hits = [makeHit({ cancelableSuperArts: ['SA2'] }), makeHit({ cancelableSuperArts: ['SA3'] })];
    expect(deriveCancelableSuperArtNames(hits)).toEqual(['SA2', 'SA3']);
  });

  it('同じレベルが複数段にあっても重複しない', () => {
    const hits = [makeHit({ cancelableSuperArts: ['SA3'] }), makeHit({ cancelableSuperArts: ['SA3'] })];
    expect(deriveCancelableSuperArtNames(hits)).toEqual(['SA3']);
  });

  it('全ての段が空配列なら空配列を返す', () => {
    const hits = [makeHit(), makeHit()];
    expect(deriveCancelableSuperArtNames(hits)).toEqual([]);
  });

  it('hitsが空配列でも空配列を返す（例外を投げない）', () => {
    expect(deriveCancelableSuperArtNames([])).toEqual([]);
  });
});
