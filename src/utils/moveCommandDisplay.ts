// src/utils/moveCommandDisplay.ts
// 必殺技(special)の「確定後の技名」(例:「弱百裂脚」「OD息吹の震撼(弱派生)」)を
// {MoveDefinition, 強度}に解決するロジック。元々はMoveStatsPage.tsxの技データ表の
// 行生成だけで使っていたが、コンボ木のノード側でも同じ技名→コマンドアイコンの解決が
// 必要になったため切り出した（技データ表と木のノードで解決規則がズレると混乱するため、
// 一本化しておく。2026-10-31ユーザー要望：技名ではなくコマンド表記でコンボ木を読める
// ようにしたい）

import type { CommandButton, CommandDirection, MoveDefinition, MoveStrength } from '../types';
import { getSpecialVariantOptions } from './specialVariant';
import { calculateOdLevelConstraintForVariant } from './comboGaugeCalc';
import { parseMoveNameBadges, type MoveNameBadge } from './parseNormalMoveName';

const SPECIAL_MOVE_STRENGTHS: MoveStrength[] = ['弱', '中', '強', 'OD'];

export type ResolvedMoveRow = { name: string; move: MoveDefinition; strength?: MoveStrength };

// MoveStatsPage.tsxの技データ表の行生成と全く同じ規則（strengthModeごとの展開規則）で、
// 必殺技1件ずつを「確定後の技名の一覧」に展開する
export function buildSpecialMoveRows(specialMoves: MoveDefinition[]): ResolvedMoveRow[] {
  return specialMoves.flatMap((move) => {
    if (move.strengthMode === 'level') {
      const options = move.specialVariantOptions ?? [];
      return options
        .flatMap((variant) => {
          const constraint = calculateOdLevelConstraintForVariant(variant, move);
          const rows: { name: string; strength?: MoveStrength }[] = [];
          if (constraint !== 'odOnly') rows.push({ name: `${move.name}(${variant})` });
          if (constraint === 'either' || constraint === 'odOnly') {
            rows.push({ name: `${move.name}(OD${variant})`, strength: 'OD' });
          }
          return rows;
        })
        .map((row) => ({ ...row, move }));
    }
    if (move.strengthMode === 'none') return [{ name: move.name, move }];
    if (move.strengthMode === 'fixed') {
      return move.fixedStrength
        ? [{ name: `${move.fixedStrength}${move.name}`, move, strength: move.fixedStrength }]
        : [];
    }
    if (move.strengthMode === 'normalOd') {
      return [
        { name: move.name, move },
        { name: `OD${move.name}`, move, strength: 'OD' as MoveStrength },
      ];
    }
    return SPECIAL_MOVE_STRENGTHS.flatMap((strength) => {
      const options = move.hasSpecialVariant ? getSpecialVariantOptions(move, strength) : [];
      return (
        options.length > 0
          ? options.map((variant) => ({
              name: `${strength}${move.name}(${variant})`,
              strength: move.specialVariantButtonStrengths?.[variant] ?? strength,
            }))
          : [{ name: `${strength}${move.name}`, strength }]
      ).map((row) => ({ ...row, move }));
    });
  });
}

export function buildMoveCommandLookup(moveList: MoveDefinition[]): Map<string, ResolvedMoveRow> {
  const specialRows = buildSpecialMoveRows(moveList.filter((move) => move.category === 'special'));
  // 特殊技(unique)もコマンド欄自体は登録できるため、技データ表（MoveStatsPage.tsx）の
  // moveDefinitionByRowNameと同じく、技名そのまま1行として含める（強度の概念が無いため
  // strengthは付けない）
  const uniqueRows: ResolvedMoveRow[] = moveList
    .filter((move) => move.category === 'unique')
    .map((move) => ({ name: move.name, move }));
  return new Map([...specialRows, ...uniqueRows].map((row) => [row.name, row]));
}

// ODの中でも「弱中」「弱強」「中強」のように、同時押しする2ボタンの組み合わせで性能が
// 変わる技がある（例:「OD神気の巨巌(弱中岩置)」の「弱中」部分）。変種名が弱/中/強のうち
// 異なる2文字で始まる場合だけ、その組み合わせとみなす。組み合わせを明示していないOD技
// （任意のボタン2つ）はnullを返し、呼び出し側でモノクロアイコン2つにフォールバックする
const STRENGTH_CHARS: MoveStrength[] = ['弱', '中', '強'];
export function parseOdComboStrengths(moveName: string): [MoveStrength, MoveStrength] | null {
  const match = /\(([^)]*)\)$/.exec(moveName);
  if (!match) return null;
  const [first, second] = match[1];
  if (
    STRENGTH_CHARS.includes(first as MoveStrength) &&
    STRENGTH_CHARS.includes(second as MoveStrength) &&
    first !== second
  ) {
    return [first as MoveStrength, second as MoveStrength];
  }
  return null;
}

export type CommandIconDisplay =
  // 通常技・コマンド技・ターゲットコンボ（技名自体に規則があり、登録不要で解決できる）
  | { kind: 'badges'; segments: MoveNameBadge[] }
  // 登録済みの必殺技コマンド。強度が決まっている（＝単色アイコン1つ）
  | { kind: 'single'; directions: CommandDirection[]; button: CommandButton; strength?: MoveStrength }
  // OD技で「任意のボタン2つ」を表す（specialVariant名から2ボタンの組み合わせが
  // 読み取れればその色、読み取れなければモノクロ2つ）
  | { kind: 'odDouble'; directions: CommandDirection[]; button: CommandButton; strengths: [MoveStrength, MoveStrength] | null }
  // 入力コマンドが無く、直前の技などから自動的に派生する技
  | { kind: 'automatic' };

/**
 * コンボ木のノードに表示する技名（例:「弱百裂脚」「強P->強K」）から、コマンド表示
 * （矢印＋色付きボタン）用の情報を解決する。技名パターンから自動で読み取れない
 * （登録もしていない）技はnullを返し、呼び出し側は技名表示にフォールバックする
 * （2026-10-31ユーザー要望：コマンド未登録の技は技名表示のままにしたい）
 */
export function resolveCommandIconDisplay(
  moveName: string,
  lookup: Map<string, ResolvedMoveRow>,
): CommandIconDisplay | null {
  // 通常技・特殊技・ターゲットコンボは技名のパターンから登録なしで解決できる
  // （息吹の震撼のような必殺技の特殊性能名と誤って一致しないよう、必殺技側のルックアップ
  // より先に試す。必殺技の確定後の技名はparseMoveNameBadgesのパターンと一致しない
  // ため衝突しない）
  const badges = parseMoveNameBadges(moveName);
  if (badges) return { kind: 'badges', segments: badges };

  const row = lookup.get(moveName);
  if (!row || !row.move.command) return null;
  if (row.move.command.kind === 'automatic') return { kind: 'automatic' };

  const { directions, button, buttonStrength } = row.move.command;
  if (row.strength === 'OD') {
    return { kind: 'odDouble', directions, button, strengths: parseOdComboStrengths(moveName) };
  }
  return { kind: 'single', directions, button, strength: row.strength ?? buttonStrength };
}
