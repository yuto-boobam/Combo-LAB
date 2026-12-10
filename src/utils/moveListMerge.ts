// src/utils/moveListMerge.ts
// Character.moveListを、ビルドに同梱された技登録情報の正本（MOVE_DEFINITIONS_SEED）と
// 突き合わせる。シードにある技は、ユーザー自身が設定したid・shortName（呼び名）だけを
// 引き継ぎ、残りの全フィールド（category/strengthMode/command/requiredPrecedingMoveName等）
// はシード側を採用する。シードに無い技（まだ登録されていないキャラ・独自に追加した技）は
// そのまま保持し、データを消さない（2026-10-24ユーザー要望：技名・コマンド等は個人ごとに
// 異なるべきデータではなく、サイト初期から入っているべき情報。呼び名とコンボ・置き攻めの
// データだけがユーザーごとでよい）。
//
// store.ts（永続化データの読み込み・バックアップのインポート）とcomboShowcase.ts
// （ゲストモードのショーケースデータ構築）の両方から使う共通関数。

import { MOVE_DEFINITIONS_SEED } from '../data/moveDefinitionsSeed';
import type { MoveDefinition } from '../types';

export function mergeMoveListWithSeed(moveList: MoveDefinition[], characterId: string): MoveDefinition[] {
  const seed = MOVE_DEFINITIONS_SEED[characterId] ?? [];
  const persistedByName = new Map(moveList.map((move) => [move.name, move]));

  const merged = seed.map((seedMove) => {
    const persisted = persistedByName.get(seedMove.name);
    return persisted ? { ...seedMove, id: persisted.id, shortName: persisted.shortName } : seedMove;
  });

  const seedNames = new Set(seed.map((move) => move.name));
  const customOnly = moveList.filter((move) => !seedNames.has(move.name));

  return [...merged, ...customOnly];
}
