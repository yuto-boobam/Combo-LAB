// src/utils/okizemeFrameRating.test.ts
import { describe, expect, it } from 'vitest';
import {
  overallFrameRange,
  findMatchingFrameRating,
  formatFrameRatingLabel,
  sortFrameRatingsForDisplay,
  bestFrameRating,
} from './okizemeFrameRating';
import type { OkizemeFrameRating } from '../types';

describe('overallFrameRange', () => {
  it('空配列はnull', () => {
    expect(overallFrameRange([])).toBeNull();
  });

  it('単一の帯は、そのまま最小〜最大になる', () => {
    expect(overallFrameRange([{ minFrame: 7, maxFrame: 12, rating: 5 }])).toEqual({
      minFrame: 7,
      maxFrame: 12,
    });
  });

  it('複数の帯は、全体の最小〜最大にまとめる', () => {
    const bands: OkizemeFrameRating[] = [
      { minFrame: 10, maxFrame: 12, rating: 5 },
      { minFrame: 7, maxFrame: 9, rating: 3 },
    ];
    expect(overallFrameRange(bands)).toEqual({ minFrame: 7, maxFrame: 12 });
  });
});

describe('findMatchingFrameRating', () => {
  const bands: OkizemeFrameRating[] = [
    { minFrame: 10, maxFrame: 12, rating: 5 },
    { minFrame: 7, maxFrame: 9, rating: 3 },
  ];

  it('該当する帯があればそれを返す', () => {
    expect(findMatchingFrameRating(bands, 8)).toEqual({ minFrame: 7, maxFrame: 9, rating: 3 });
    expect(findMatchingFrameRating(bands, 12)).toEqual({ minFrame: 10, maxFrame: 12, rating: 5 });
  });

  it('範囲外ならundefined', () => {
    expect(findMatchingFrameRating(bands, 13)).toBeUndefined();
    expect(findMatchingFrameRating(bands, 6)).toBeUndefined();
  });

  it('複数の帯が重複して該当する場合は配列の先頭を優先する', () => {
    const overlapping: OkizemeFrameRating[] = [
      { minFrame: 5, maxFrame: 15, rating: 1 },
      { minFrame: 7, maxFrame: 9, rating: 3 },
    ];
    expect(findMatchingFrameRating(overlapping, 8)).toEqual({ minFrame: 5, maxFrame: 15, rating: 1 });
  });
});

describe('formatFrameRatingLabel', () => {
  it('minFrameとmaxFrameが同じなら単一フレーム表記', () => {
    expect(formatFrameRatingLabel({ minFrame: 8, maxFrame: 8 })).toBe('+8F');
  });

  it('異なれば範囲表記', () => {
    expect(formatFrameRatingLabel({ minFrame: 3, maxFrame: 6 })).toBe('+3~+6F');
  });
});

describe('sortFrameRatingsForDisplay', () => {
  it('maxFrame降順に並べ、元のindexを保持する', () => {
    const bands: OkizemeFrameRating[] = [
      { minFrame: 3, maxFrame: 3, rating: 2 }, // index 0
      { minFrame: 8, maxFrame: 8, rating: 5 }, // index 1
      { minFrame: 4, maxFrame: 6, rating: 3 }, // index 2
    ];

    expect(sortFrameRatingsForDisplay(bands)).toEqual([
      { band: bands[1], originalIndex: 1 },
      { band: bands[2], originalIndex: 2 },
      { band: bands[0], originalIndex: 0 },
    ]);
  });
});

describe('bestFrameRating', () => {
  it('1件も無ければnull', () => {
    expect(bestFrameRating([])).toBeNull();
  });

  it('評価が最大の帯を返す', () => {
    const bands: OkizemeFrameRating[] = [
      { minFrame: 3, maxFrame: 3, rating: 2 },
      { minFrame: 8, maxFrame: 8, rating: 5 },
      { minFrame: 4, maxFrame: 6, rating: 3 },
    ];
    expect(bestFrameRating(bands)).toEqual({ minFrame: 8, maxFrame: 8, rating: 5 });
  });

  it('未評価(null)の帯は無視する', () => {
    const bands: OkizemeFrameRating[] = [
      { minFrame: 8, maxFrame: 8, rating: null },
      { minFrame: 4, maxFrame: 6, rating: 3 },
    ];
    expect(bestFrameRating(bands)).toEqual({ minFrame: 4, maxFrame: 6, rating: 3 });
  });

  it('同率ならmaxFrameが大きい方を優先する', () => {
    const bands: OkizemeFrameRating[] = [
      { minFrame: 3, maxFrame: 3, rating: 4 },
      { minFrame: 8, maxFrame: 8, rating: 4 },
    ];
    expect(bestFrameRating(bands)).toEqual({ minFrame: 8, maxFrame: 8, rating: 4 });
  });
});
