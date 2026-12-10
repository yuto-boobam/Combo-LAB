// src/utils/okizemeFrameRating.ts
// OkizemeStats.frameRatings（帯ごとの評価の配列）だけを扱う小さな純粋関数群。
// 木構造を辿るokizemeTreeSearch.tsとは別ファイルにする（これらは配列/オブジェクト単体への
// 操作で、木を辿る処理が一切無いため）。

import type { OkizemeFrameRating, Rating5 } from '../types';

type FrameRange = { minFrame: number; maxFrame: number };

/** 全帯をまとめた有効フレーム範囲（最小〜最大）。1件も無ければnull */
export function overallFrameRange(frameRatings: OkizemeFrameRating[]): FrameRange | null {
  if (frameRatings.length === 0) return null;

  let minFrame = frameRatings[0].minFrame;
  let maxFrame = frameRatings[0].maxFrame;
  for (const band of frameRatings) {
    if (band.minFrame < minFrame) minFrame = band.minFrame;
    if (band.maxFrame > maxFrame) maxFrame = band.maxFrame;
  }
  return { minFrame, maxFrame };
}

/** 指定フレームを含む帯を探す（複数該当する場合は配列の先頭を優先。重複登録のバリデーションは行わない） */
export function findMatchingFrameRating(
  frameRatings: OkizemeFrameRating[],
  frame: number,
): OkizemeFrameRating | undefined {
  return frameRatings.find((band) => frame >= band.minFrame && frame <= band.maxFrame);
}

/** 範囲1件の表示用ラベル（例: "+8F" / "+3~+6F"）。帯本体・overallFrameRangeの両方で使う */
export function formatFrameRatingLabel(range: FrameRange): string {
  return range.minFrame === range.maxFrame ? `+${range.minFrame}F` : `+${range.minFrame}~+${range.maxFrame}F`;
}

/**
 * 表示順（maxFrame降順。有利フレームが大きい＝一般に質の良い帯から並べる）に並べつつ、
 * 元のindex（編集時にOkizemeStats.frameRatingsへ書き込む先）を保持する
 */
export function sortFrameRatingsForDisplay(
  frameRatings: OkizemeFrameRating[],
): { band: OkizemeFrameRating; originalIndex: number }[] {
  return frameRatings
    .map((band, originalIndex) => ({ band, originalIndex }))
    .sort((a, b) => b.band.maxFrame - a.band.maxFrame);
}

/**
 * 最も評価が良い帯（ratingが最大のもの。未評価(null)の帯は無視する。同率ならmaxFrameが
 * 大きい方を優先）。1件も無ければnull。置き攻めノードバッジの代表値表示に使う
 */
export function bestFrameRating(frameRatings: OkizemeFrameRating[]): OkizemeFrameRating | null {
  let best: OkizemeFrameRating | null = null;
  for (const band of frameRatings) {
    if (band.rating === null) continue;
    if (best === null || band.rating > (best.rating as Rating5) || (band.rating === best.rating && band.maxFrame > best.maxFrame)) {
      best = band;
    }
  }
  return best;
}
