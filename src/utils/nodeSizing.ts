// src/utils/nodeSizing.ts
// ノードカードの寸法定数・幅計算。MoveNodeCircle.tsx（コンポーネントファイル）から
// 分離している（react-refresh/only-export-componentsの制約により、コンポーネントの
// ファイルは基本的にコンポーネントのみをexportする必要があるため）。

import type { MoveNode } from '../types';
import { applyManualLineBreaks, resolveDisplayLabel } from './textDisplay';
import { countCornerFolds } from './nodeVisualStyle';

// ノード幅の下限値。以前は「一番長い技名でも改行させない」方針で
// 72→88→68→76→92→100pxと技名が長くなるたびに広げ続けていたが、それでも
// 別の少し長い技名が出るたびに同じ不満が繰り返されるため方針を転換。
// 技名がこれを超える時だけnodeWidthFor側で技名の実際の長さに応じて幅を可変させる
// （＝改行が必要なほど長い技名の時だけ広がる）運用自体は変えていない。それでも
// 改行させたい場合は技名に「｜」を入れて明示的に改行位置を指定する
// （2026-09-30ユーザー指摘：技によって柔軟にノードサイズを変えるべき）。
//
// 下限自体は80pxで固定していたが、「構え」のような短い技名でも常にこの幅まで
// 引き伸ばされてしまい、分岐の少ない一本道のコンボが横に長くなりすぎる原因になって
// いた（2026-10-17ユーザー指摘）。短い技名ほど実際の幅に近づけるよう44pxへ縮小した。
// 短い技名同士はこの下限で揃うため、技名の長さが近いノード同士の見た目のまとまり
// 自体は保たれる
export const NODE_WIDTH = 44;
// nodeWidthForの可変計算で使う定数。MoveNodeCircle.tsxの技名span（fontSize 10,
// fontWeight 700）とノード本体のpadding（'5px 6px'）の実測に合わせている
const NODE_LABEL_FONT_SIZE = 10;
const NODE_LABEL_PADDING_X = 12; // padding '5px 6px' の左右合計
// index.cssの body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif }
// と同じフォント指定。Interは日本語グリフを持たないため、技名の日本語部分はOS標準の
// 日本語フォント（Windows/Mac/Linuxでそれぞれ異なる）にフォールバックして描画される。
// このフォールバック先フォントの全角文字は文字コード判定だけの概算より広く描画される
// ことがあり、それが「改行されないはずが改行される」不具合の原因だった
// （2026-09-30ユーザー指摘）
const NODE_LABEL_FONT = `700 ${NODE_LABEL_FONT_SIZE}px 'Inter', -apple-system, BlinkMacSystemFont, sans-serif`;
// 実測値そのままだと、ブラウザのCSSテキストレイアウトとCanvas計測の間のわずかな
// 誤差（字間の丸め等）で改行してしまう余地が残るため、少し余裕を持たせる
const NODE_LABEL_WIDTH_SAFETY_MARGIN = 1.08;

let measureContext: CanvasRenderingContext2D | null | undefined;

// ブラウザ実行時だけ使えるCanvas 2Dコンテキストを1つだけ作って使い回す（同じfontを
// 使う限りコンテキストを毎回作り直す必要は無い）。テスト環境（Node、documentが無い）
// ではnullを返し、呼び出し側は文字種ベースの概算にフォールバックする
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) return measureContext;
  if (typeof document === 'undefined') {
    measureContext = null;
    return measureContext;
  }
  const ctx = document.createElement('canvas').getContext('2d');
  if (ctx) ctx.font = NODE_LABEL_FONT;
  measureContext = ctx;
  return measureContext;
}

// 全角文字（ひらがな・カタカナ・CJK漢字・全角記号）はほぼ正方形でフォントサイズと
// 同じ幅、半角文字（英数字・半角記号）はその約0.6倍、という単純な近似。Canvas計測が
// 使えない環境（テスト等）でのフォールバック専用
function isFullWidthChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x3000 && code <= 0x30ff) || // 全角記号・ひらがな・カタカナ
    (code >= 0x4e00 && code <= 0x9fff) || // CJK統合漢字
    (code >= 0xff00 && code <= 0xffef) // 全角英数・記号
  );
}

function estimateTextWidthByCharType(text: string): number {
  let width = 0;
  for (const char of text) {
    width += isFullWidthChar(char) ? NODE_LABEL_FONT_SIZE : NODE_LABEL_FONT_SIZE * 0.62;
  }
  return width;
}

function estimateTextWidth(text: string): number {
  const ctx = getMeasureContext();
  if (ctx) return ctx.measureText(text).width * NODE_LABEL_WIDTH_SAFETY_MARGIN;
  return estimateTextWidthByCharType(text);
}

/**
 * 表示ラベルのうち、実際に描画される行（「｜」で改行された場合は各行）の中で
 * 最も幅が必要な行を基準に、ラベル部分に必要な最小幅を求める
 */
function estimateLabelWidth(label: string): number {
  const lines = applyManualLineBreaks(label).split('\n');
  return Math.max(...lines.map(estimateTextWidth));
}

/**
 * ラベル文字列から、改行なしで収まるノード幅を求める（NODE_WIDTHを下回らない）。
 * MoveNode専用のnodeWidthFor（属性バッジ・特殊記入ぶんの追加幅を持つ）と、置き攻め
 * ノード（okizemeNodeSizing.tsのokizemeNodeWidthFor）の両方が、このラベル文字列だけに
 * 基づく基本計算を共有する
 */
export function estimateNodeWidthForLabel(label: string): number {
  const requiredForLabel = Math.ceil(estimateLabelWidth(label)) + NODE_LABEL_PADDING_X;
  return Math.max(NODE_WIDTH, requiredForLabel);
}
// 実測前（マウント直後）の仮の高さ。1〜2行の技名がだいたい収まる目安値で、
// 実際の高さはuseNodeHeightsの実測値にすぐ置き換わる（NODE_WIDTHと同じ比率で縮小）
export const NODE_DEFAULT_HEIGHT = 34;
// 特殊記入（ディレイ等）があるノードは、その1行が見切れやすいため少し横に広げる
// （ユーザー確認済み）。ComboTreePage側のcomputeTreeLayoutへ渡すwidthsマップも
// nodeWidthForで同じ値を使い、レイアウトと実際の見た目がズレないようにする
export const SPECIAL_NOTE_EXTRA_WIDTH = 20;
// 角の折り目（ドッグイヤー。コンボ終了/端限定/位置限定/ディレイ）1つにつき、技名と
// 重ならないよう少し横に広げる（2026-10-07ユーザー要望：ドッグイヤーが技名にかぶる
// 可能性があるため、登録した時だけノードを少し大きくしたい）。CORNER_FOLD_SIZE
// （三角形の一辺の長さ）と連動させている
export const CORNER_FOLD_EXTRA_WIDTH_PER_BADGE = 24;
// 三角形（一番右上＝最優先の1つ）の横方向（角からの奥行き）の長さ。MoveNodeCircle.tsxの
// TRIANGLE_SIZEと同じ値にしている。縦方向は固定pxではなくノードの実際の高さいっぱいに
// なる（MoveNodeCircle.tsxのcornerFoldTriangleStyle参照）ため、この値は横方向だけに
// 影響し、ノードの高さには影響しない。30度相当（34×tan(30°)≈19.6px）だと文字が三角形に
// 収まりきらず潰れて見えたため、文字が収まる26pxへ拡大した（2026-10-09ユーザー指摘：
// 終の文字が少しつぶれている）。角度は30度よりやや開く（約37度）ことになるが、
// 文字の可読性を優先している
export const CORNER_FOLD_SIZE = 26;

/**
 * 折り目（コンボ終了・端限定・位置限定・ディレイ）がいくつ重なっても、ノードの高さは
 * 広げる必要がない。角の三角形の縦方向の範囲(0〜CORNER_FOLD_SIZE)の中に収まるよう、
 * 2つ目以降のリボンは縦方向ではなく真横にだけ重ねていく実装になっているため
 * （MoveNodeCircle.tsxのcornerFoldRibbonStyle参照）、折り目の数に関わらず必要な高さは
 * 一定（2026-10-09ユーザー指摘：三角形だけで文字が収まる高さがあるなら、帯が増えても
 * 縦に大きくする必要はないはず、という指摘を受けての変更。以前は角から斜めに遠ざかる
 * 方式で、重なるたびに縦方向にも場所を取っていた）
 */
export function minHeightForCornerFolds(): number {
  return NODE_DEFAULT_HEIGHT;
}
// 名前付きグループの折りたたみピル(GroupPillNode)専用の幅。技名1つ分より長くなりがちな
// グループ名が見切れにくいよう、通常ノードより広めにする（2026-08-23ユーザー指定）。
// 96pxだと9文字目で改行が起きていたため、あと1〜2文字ぶん改行なしで収まるよう
// 116pxへ拡大（2026-08-25ユーザー指定）
export const GROUP_PILL_WIDTH = 116;

// チュートリアル用キャラクターのノードだけ、注記（specialNote）に長めの説明文を
// 入れているため通常より広く・折り返し表示にしたい。実キャラのノードサイズには
// 影響させたくない（以前「ノードが少し大きすぎる」というフィードバックで68pxへ
// 縮小した経緯があるため）ので、tutorialCharacter.tsが振るノードid（"tut-node-"始まり）
// で判定する（characterIdをMoveNodeCircle/レイアウト計算まで持ち回さずに済む）
export function isTutorialNode(node: Pick<MoveNode, 'id'>): boolean {
  return node.id.startsWith('tut-node-');
}

// チュートリアルノードの追加幅（実キャラの特殊記入ぶんの拡張とは別に、さらに広げる）
export const TUTORIAL_NODE_EXTRA_WIDTH = 60;

export function nodeWidthFor(
  node: Pick<MoveNode, 'specialNote' | 'id' | 'moveName' | 'displayName' | 'attributes'>,
): number {
  const dynamicBase = estimateNodeWidthForLabel(resolveDisplayLabel(node));
  // 実キャラのノードはspecialNoteを常時テキストで出さずホバーだけで見せるため、横幅を
  // 広げる必要が無い（MoveNodeCircle.tsx参照）。チュートリアル用ノードだけは引き続き
  // 常時テキストで表示するため、その分の幅をここで確保する
  const withSpecialNote =
    node.specialNote && isTutorialNode(node) ? dynamicBase + SPECIAL_NOTE_EXTRA_WIDTH : dynamicBase;
  const base = withSpecialNote + countCornerFolds(node.attributes) * CORNER_FOLD_EXTRA_WIDTH_PER_BADGE;
  return isTutorialNode(node) ? base + TUTORIAL_NODE_EXTRA_WIDTH : base;
}
