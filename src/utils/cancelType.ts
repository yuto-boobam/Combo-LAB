// src/utils/cancelType.ts
// 技の各段（MoveHitStats.cancelableSuperArts）から、MoveStats.cancelableSuperArtNamesを
// 自動導出する（全段のcancelableSuperArtsの和集合。2026-10-20ユーザー指定）。

import type { MoveHitStats } from '../types';

export function deriveCancelableSuperArtNames(hits: MoveHitStats[]): string[] {
  const levels = new Set<string>();
  for (const hit of hits) {
    for (const level of hit.cancelableSuperArts) levels.add(level);
  }
  return Array.from(levels);
}
