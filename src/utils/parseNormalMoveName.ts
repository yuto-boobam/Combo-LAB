// src/utils/parseNormalMoveName.ts
// 通常技・コマンド技（特殊技）の技名（例:「弱P」「2強K」「6中P」「強P->強P」）から、
// 方向・強度・ボタン種別を読み取る。このアプリの通常技・コマンド技の技名は
// 「[方向の数字/J]?[弱|中|強][P|K]」という規則（テンキー表記）に従っているため、
// 技ごとに手でコマンドを登録しなくても名前だけで判定できる（2026-10-24ユーザー要望：
// 色分けしたボタンマークで通常技を見やすくしたい／2026-10-27ユーザー要望：必殺技は
// 矢印でコマンド登録しているが、特殊技は「6」等の方向数字がそのまま矢印に対応するので
// 自動で表現できるはず、という指摘を受けて方向矢印も導出するようにした）。
// 「->」で繋いだターゲットコンボ（例:「強P->強P->強K」）は、各段を同じ規則で分けて
// 複数個のマークを返す。マッチしない技（システム技・流派名だけの必殺技等）や、
// 1段でも規則に合わない段があるチェーン技はnullを返す（中途半端な表示をしないため）

import type { CommandButton, CommandDirection, MoveStrength } from '../types';

// テンキー表記の方向数字→矢印。5（ニュートラル）と、方向ではなく「ジャンプ中」という
// 状態を表すJは、押す方向そのものではないため対応を持たない（undefinedのまま）
const DIRECTION_BY_DIGIT: Record<string, CommandDirection> = {
  '1': '↙',
  '2': '↓',
  '3': '↘',
  '4': '←',
  '6': '→',
  '7': '↖',
  '8': '↑',
  '9': '↗',
};

const SINGLE_SEGMENT_PATTERN = /^([1-9]|J)?(弱|中|強)([PK])$/;

export type MoveNameBadge = { direction?: CommandDirection; strength: MoveStrength; button: CommandButton };

function parseSingleSegment(segment: string): MoveNameBadge | null {
  const match = SINGLE_SEGMENT_PATTERN.exec(segment);
  if (!match) return null;
  const [, digit, strength, button] = match;
  const direction = digit ? DIRECTION_BY_DIGIT[digit] : undefined;
  return { direction, strength: strength as MoveStrength, button: button as CommandButton };
}

// 「->」で繋いだチェーン技の各段を解析する。最終段についている注記（例:
// 「強K->強P|（ホールド）」の「|（ホールド）」）は、強度・ボタンの判定前に取り除く
export function parseMoveNameBadges(name: string): MoveNameBadge[] | null {
  const segments = name.split('->').map((segment) => segment.split('|')[0]);
  const badges = segments.map(parseSingleSegment);
  return badges.every((badge): badge is MoveNameBadge => badge !== null) ? badges : null;
}
