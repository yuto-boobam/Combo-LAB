// src/data/moveDefinitionsSeed.ts
// アプリに同梱する技の登録情報（MoveDefinition。技名・カテゴリ・強度モード・コマンド等。
// shortNameを除く）の「正本」。moveStatsSeed.tsと全く同じ考え方：ゲスト・ログインユーザーを
// 問わず、このサイトを開いた瞬間から全員が同じ内容を見られるよう、ローカル保存に依存せず
// ビルドに埋め込む。
//
// 運用: キャラ選択画面の「バックアップ」→「技登録情報をエクスポート」で書き出したJSON
// （キャラID→MoveDefinition配列）を、そのまま src/data/moveDefinitionsSources/ に置いて
// コミットする。ファイル名は自由。複数ファイルにまたがっていても、キャラ・技名単位で
// マージされる（同じキャラの同じ技名が複数ファイルにあった場合は、後から読み込まれた方が
// 優先される）。
//
// 編集はメンテナが手元で `npm run dev` した時だけ行える（詳細は
// src/utils/localEditAccess.ts の canEditMoveDefinitionsLocally 参照）。

import type { MoveDefinition } from '../types';

const sourceModules = import.meta.glob('./moveDefinitionsSources/*.json', {
  eager: true,
}) as Record<string, { default: Record<string, MoveDefinition[]> }>;

const mergedByName: Record<string, Map<string, MoveDefinition>> = {};

for (const mod of Object.values(sourceModules)) {
  for (const [characterId, moves] of Object.entries(mod.default)) {
    const byName = mergedByName[characterId] ?? new Map<string, MoveDefinition>();
    for (const move of moves) {
      byName.set(move.name, move);
    }
    mergedByName[characterId] = byName;
  }
}

const merged: Record<string, MoveDefinition[]> = {};
for (const [characterId, byName] of Object.entries(mergedByName)) {
  merged[characterId] = Array.from(byName.values());
}

export const MOVE_DEFINITIONS_SEED: Record<string, MoveDefinition[]> = merged;
