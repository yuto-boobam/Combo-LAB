// src/utils/nodeVisualStyle.ts
// 属性の組み合わせから、ノードの見た目（本体色・枠線色）を導出する。
//
// ルール（企画書13ページ + ユーザー指示による変更）:
// - 本体色は「このノード自身の技がどう終わるか」を示す属性（ガード/空振り/状況限）で決まる。
//   優先順位: ガード > 空振り > 状況限。状況限は属性エディタの「状況限」ボタン(situational)
//   単体のほか、キャラ限定のメモ欄でも同じ本体色になる（どちらか一方でも該当）。
//   位置限定（端限定／その他の位置限定）は登録数が非常に多く、状況限の一要素に埋もれさせると
//   見分けが付かないため、本体色グループには含めず独立したバッジで示す（2026-10-04ユーザー指摘。
//   hasCornerLimited/positionLimitedNote参照）。
// - 枠線色・接続線色は「このノード自身の技がカウンター/パニッシュカウンター/ラッシュだったか」で決まる。
//   優先順位: パニッシュカウンター > カウンター > ラッシュ。
//   接続線（親→このノード）もこのノード自身の枠線色に合わせる。つまり「2中P→2中Kがカウンターで
//   つながる」場合は 2中K 側にカウンター属性を付ける（2中P側は通常のまま）。
//   「キャンセルラッシュ」ノードの緑色もこの優先順位の中の「ラッシュ」相当として扱うため、
//   カウンター/パニッシュカウンター属性を付ければそちらが優先される（「カウンター時に
//   キャンセルラッシュした」という状況を表現できるようにするため。ユーザー確認済み）。
// - 「キャンセルラッシュ」「生ラッシュ」ノードだけは目立たせるため、属性に関わらず
//   本体色を常に緑にする（優先順位より上位の特例）。ただし枠線色・接続線色まで緑に
//   するのは「キャンセルラッシュ」だけで、「生ラッシュ」の枠線・接続線は通常のまま
//   （かつ「キャンセルラッシュ」側も上記の通りカウンター/パニッシュカウンター属性には負ける）。
// - 空振りは色に加えて点線枠にする（枠線色とは独立）。
// - 枠線色が有効なノード・空振りノードは視認性のため枠線を太くする。
// - ディレイは色ではなく、独立したディレイマーク（丸バッジ）のフラグにする。バッジにカーソルを
//   合わせるとspecialNote（「xF~yFディレイ」のような自由記述）がツールチップで見える
//   （2026-10-13ユーザー要望でディレイに限らず汎用化。ノード全体にもホバーで同じ内容を
//   表示するようにし、実キャラのノードでは常時テキスト表示をやめた。詳細はMoveNodeCircle.tsx
//   のtitle属性・src/utils/nodeSizing.tsのnodeWidthFor参照）。

import type { NodeAttribute, NodeAttributeType } from '../types';

/**
 * これらの技名のノードだけ、属性に関わらず本体色を緑にして目立たせる
 * （src/data/commonMoves.ts の技名。どちらも「ラッシュ」系の共通システム技）
 */
export const RUSH_HIGHLIGHT_MOVE_NAMES = ['キャンセルラッシュ', '生ラッシュ'];

/**
 * 「キャンセルラッシュ」だけは、本体色に加えて枠線色・接続線色も緑にする
 * （「生ラッシュ」は本体色のみ）。木のノード上での改行位置指定にも使う
 */
export const CANCEL_RUSH_MOVE_NAME = 'キャンセルラッシュ';

/**
 * 共通システム技「インパクト」の技名。壁やられ・スタン・空中パニカンはこの技でしか
 * 起こらないため、AttributeEditor.tsx側でこの技名のノードだけにそれらのチェックボックスを
 * 出す判定に使う（2026-09-30ユーザー指定）
 */
export const IMPACT_MOVE_NAME = 'インパクト';

export type NodeBodyColorKind = 'default' | 'guard' | 'whiff' | 'situational' | 'rush';
export type NodeBorderColorKind = 'default' | 'counter' | 'punishCounter' | 'rush';

export type NodeVisualStyle = {
  bodyColorKind: NodeBodyColorKind;
  borderColorKind: NodeBorderColorKind;
  borderWidth: 'normal' | 'thick';
  borderStyle: 'solid' | 'dashed';
  hasDelay: boolean;
  // 「コンボ終了」が付いているかどうか。ディレイと同じ丸バッジ方式で示す
  // （2026-09-30ユーザー要望：チェックを入れたことが見た目でも分かるようにしたい）
  hasComboEnd: boolean;
  // 「端限定」が付いているかどうか。専用バッジ（「端」の文字）で示す
  // （2026-10-04ユーザー要望：登録数が多いため状況限から独立させ、ひと目で分かるようにしたい）
  hasCornerLimited: boolean;
  // 「位置限定（端以外）」のNodeAttribute.note（未設定ならnull）。専用バッジ（「所」の文字）で
  // 示し、バッジのツールチップに具体的な場所（例:「画面中央限定」）を表示する
  positionLimitedNote: string | null;
  // 「入れ替え」が付いているかどうか。専用バッジ（「替」の文字）で示す
  // （2026-11-05ユーザー要望：ヒットすると攻撃側と防御側の位置が入れ替わる技を表現したい）
  hasPositionSwap: boolean;
};

const BODY_COLOR_PRIORITY: NodeAttributeType[] = ['guard', 'whiff', 'situational'];
const BORDER_COLOR_PRIORITY: NodeAttributeType[] = ['punishCounter', 'counter', 'rush'];

/** 自分自身の技名・属性から、自分の枠線・接続線（親→自分）の色を決める */
export function resolveBorderColorKind(moveName: string, attributes: NodeAttribute[]): NodeBorderColorKind {
  const types = new Set(attributes.map((attribute) => attribute.type));
  const fromAttribute = BORDER_COLOR_PRIORITY.find((type) => types.has(type)) as
    | NodeBorderColorKind
    | undefined;

  // カウンター/パニッシュカウンター属性は、キャンセルラッシュの緑色より優先する
  // （「カウンター時にキャンセルラッシュした」という状況を表現できるようにするため）
  if (fromAttribute === 'punishCounter' || fromAttribute === 'counter') return fromAttribute;

  if (moveName === CANCEL_RUSH_MOVE_NAME) return 'rush';

  return fromAttribute ?? 'default';
}

export function resolveNodeVisualStyle(moveName: string, attributes: NodeAttribute[]): NodeVisualStyle {
  const types = new Set(attributes.map((attribute) => attribute.type));
  // 位置限定(cornerLimited/positionLimited)は専用バッジで示すため、本体色の状況限には含めない
  const isSituational = types.has('characterLimited');

  const bodyColorKind: NodeBodyColorKind =
    RUSH_HIGHLIGHT_MOVE_NAMES.includes(moveName)
      ? 'rush'
      : ((BODY_COLOR_PRIORITY.find((type) => types.has(type)) as NodeBodyColorKind | undefined) ??
        (isSituational ? 'situational' : 'default'));

  const borderColorKind = resolveBorderColorKind(moveName, attributes);
  const isWhiff = types.has('whiff');
  const positionLimitedAttr = attributes.find(
    (attribute): attribute is Extract<NodeAttribute, { type: 'positionLimited' }> =>
      attribute.type === 'positionLimited',
  );

  return {
    bodyColorKind,
    borderColorKind,
    borderWidth: borderColorKind !== 'default' || isWhiff ? 'thick' : 'normal',
    borderStyle: isWhiff ? 'dashed' : 'solid',
    hasDelay: types.has('delay'),
    hasComboEnd: types.has('comboEnd'),
    hasCornerLimited: types.has('cornerLimited'),
    positionLimitedNote: positionLimitedAttr ? positionLimitedAttr.note : null,
    hasPositionSwap: types.has('positionSwap'),
  };
}

/** ノード本体の背景色に使うCSS変数（index.cssに定義） */
export const NODE_BODY_COLOR_VAR: Record<NodeBodyColorKind, string> = {
  default: 'var(--bg-surface)',
  guard: 'var(--node-guard-bg)',
  whiff: 'var(--node-whiff-bg)',
  situational: 'var(--node-situational-bg)',
  rush: 'var(--node-rush-bg)',
};

/** ノード枠線に使うCSS変数（index.cssに定義） */
export const NODE_BORDER_COLOR_VAR: Record<NodeBorderColorKind, string> = {
  default: 'var(--border)',
  counter: 'var(--node-counter-border)',
  punishCounter: 'var(--node-punish-counter-border)',
  rush: 'var(--node-rush-border)',
};

/** 接続線に使うCSS変数。カウンター/パニッシュカウンター/ラッシュの色は枠線と共通だが、
 * 通常時は --border だと線としては薄すぎるため、少し主張の強い色にする */
export const NODE_LINE_COLOR_VAR: Record<NodeBorderColorKind, string> = {
  ...NODE_BORDER_COLOR_VAR,
  default: 'var(--text-primary)',
};

/**
 * このノードに表示される角の折り目（ドッグイヤー）の個数（0〜3）。右上（コンボ終了・端限定・
 * 位置限定）と左上（ディレイ）の両方を合計する。端限定と位置限定は同時に起こらない前提
 * （2026-10-07ユーザー確認：位置限定は「端限定ではない方の位置限定」という定義のため）
 * なので、まとめて1つと数える。ディレイも2026-10-07ユーザー要望で同じ見た目（角の折り目）に
 * 統一したため、左右どちらの折り目も技名と重ならないよう合計個数ぶんノード幅を広げる
 * （src/utils/nodeSizing.tsのnodeWidthFor、詳細はMoveNodeCircle.tsx参照）
 */
export function countCornerFolds(attributes: NodeAttribute[]): number {
  const types = new Set(attributes.map((attribute) => attribute.type));
  let count = 0;
  if (types.has('comboEnd')) count += 1;
  if (types.has('cornerLimited') || types.has('positionLimited')) count += 1;
  if (types.has('positionSwap')) count += 1;
  if (types.has('delay')) count += 1;
  return count;
}
