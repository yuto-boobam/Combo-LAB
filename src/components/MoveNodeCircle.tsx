// src/components/MoveNodeCircle.tsx
// 角丸長方形の技ノード（企画書7〜8ページ）。Rootedの矩形カード(TaskNodeCard)とは異なり、
// 基本は技名のみ表示する。ドラッグ&ドロップの実装パターンはTaskNodeCardを踏襲。
// 幅は固定し、高さは技名の行数（最大2行）に応じて伸縮させることで、
// 円形だった頃より縦のスペースを取らないようにしている。

import { Fragment, type CSSProperties } from 'react';
import type { MoveNode } from '../types';
import {
  resolveNodeVisualStyle,
  NODE_BODY_COLOR_VAR,
  NODE_BORDER_COLOR_VAR,
} from '../utils/nodeVisualStyle';
import {
  CORNER_FOLD_SIZE,
  isTutorialNode,
  minHeightForCornerFolds,
  nodeWidthFor,
} from '../utils/nodeSizing';
import { applyManualLineBreaks, resolveDisplayLabel } from '../utils/textDisplay';
import { useDragOverZone, useIsDragSource } from '../utils/nodeDragController';

/**
 * コンボ終了・端限定・位置限定・ディレイを示す、ノード右上の角のマーク。一番優先度が高い
 * （＝配列の先頭）の1つだけは角を折ったような三角形で示し、残りは三角形の内側に斜めの
 * リボン帯で重ねて示す。「形＝角のマーク、色＋文字＝意味」という1つの視覚言語に統一し、
 * 枠線色・本体色という既存の2チャンネルと混同しないようにする（2026-10-04ユーザー指摘：
 * 枠線・本体色・下線の3つの色を見比べさせるのは直感的でない。右上の色と文字だけ見れば
 * 初見でも判別できるようにしたい）。
 * 複数ある時、全部を三角形のまま重ねると技名と衝突して崩れて見える不具合があったため、
 * 1本ずつ色分けして判別できるリボン化を試したが、斜めの文字が読みにくいこと、また
 * 一番右上（角そのもの）にリボンを正しく収めるのが難しいことから、「一番右上＝最優先の
 * 1つだけ三角形、残りはリボン」のハイブリッド方式に落ち着いた（2026-10-08ユーザー指示）。
 * リボンは`transform: rotate()`で回転させるのではなく、`clip-path`でノード右上の角を
 * 起点に直接「右上から◯px」で頂点を指定した平行四辺形として切り出す（2026-10-08
 * ユーザー指摘：回転の基準点計算を繰り返し間違えて座標がズレたため、三角形と同じ
 * 「右上原点からの素直な距離」だけで位置が決まる方式に変更し、回転起点のズレという
 * 失敗要因自体をなくした）。文字も回転させないため正面向きのまま表示される。
 * 優先順位（コンボ終了 > 端限定/位置限定 > ディレイ）の順に、三角形の内側からリボンを
 * 隙間なく積み重ねる。技名と重ならないよう、登録した個数ぶんノード幅を広げる処理
 * （nodeSizing.tsのCORNER_FOLD_EXTRA_WIDTH_PER_BADGE）と合わせて安全マージンにしている
 */
type CornerFold = { letter: string; color: string; title: string };

// 三角形（一番右上＝最優先の1つ）の一辺の長さ。リボンはこのすぐ内側から積み重ね始める
// （nodeSizing.tsのCORNER_FOLD_SIZEと同じ値を使う）
const TRIANGLE_SIZE = CORNER_FOLD_SIZE;
// リボン1本が右上の角の「上辺」「右辺」それぞれに沿って占める距離（＝見た目の太さを
// 決める値）。文字の四隅がはみ出さない最小値を逆算して太くしたことがあったが、
// 帯が太すぎる・技名まで隠れてしまうという問題が出たため、文字が収まることは以前の
// 回転リボン方式（太さ16px相当）で確認済みの太さに戻した（2026-10-08ユーザー指摘：
// 帯が太すぎる。以前問題なかった頃の太さを参考にする）。
// ノードの高さ計算に使うnodeSizing.tsのCORNER_FOLD_STEPとはあえて別の値にしている
// （高さを帯の太さに無理に合わせようとすると、重なるたびにノードが縦に大きくなって
// しまうため。高さは文字ラベルが収まる分だけあれば十分で、帯の先端が多少切れても
// 見た目への影響は小さい）
const RIBBON_EDGE_SPAN = 22;

function resolveCornerFolds(
  node: Pick<MoveNode, 'specialNote'>,
  visual: ReturnType<typeof resolveNodeVisualStyle>,
): CornerFold[] {
  const folds: CornerFold[] = [];
  if (visual.hasComboEnd) {
    folds.push({
      letter: '終',
      color: 'var(--node-combo-end-badge)',
      title: 'コンボ終了（ここで1本のコンボが終わり、以降は別のコンボとして計算されます）',
    });
  }
  if (visual.hasCornerLimited) {
    folds.push({
      letter: '端',
      color: 'var(--node-corner-limited-badge)',
      title: '端限定（画面端でないと繋がらないコンボ）',
    });
  } else if (visual.positionLimitedNote !== null) {
    folds.push({
      letter: '所',
      color: 'var(--node-position-limited-badge)',
      title: visual.positionLimitedNote || '端以外',
    });
  }
  if (visual.hasDelay) {
    // 「ディレイ」は4文字で収まらないため単漢字の「遅」にする（ユーザー確認済み：
    // カタカナ1文字だと「中デガジェ」のような技名の頭文字と紛らわしい）
    folds.push({
      letter: '遅',
      color: 'var(--node-delay-badge)',
      title: node.specialNote || 'ディレイ',
    });
  }
  return folds;
}

function cornerFoldTriangleStyle(): CSSProperties {
  return {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 0,
    height: 0,
    borderStyle: 'solid',
    borderWidth: `0 ${TRIANGLE_SIZE}px ${TRIANGLE_SIZE}px 0`,
  };
}

// 三角形の重心（3頂点の平均＝各辺から三角形の一辺の長さの1/3の位置）に文字を置く。
// 下のcornerFoldRibbonLabelStyle（帯の重心に文字を置く）と同じ考え方にすることで、
// 三角形とリボンとで文字の置き方の基準が揃い、積み重なった時に文字の位置が
// バラバラに見えない（2026-10-08ユーザー指摘：複数の時も文字の位置がバラバラ）
function cornerFoldTriangleLabelStyle(): CSSProperties {
  const offset = TRIANGLE_SIZE / 3;
  return {
    position: 'absolute',
    top: offset,
    right: offset,
    transform: 'translate(50%, -50%)',
  };
}

// ribbonIndex（リボンだけの連番。0が三角形のすぐ内側）が増えるごとに、上辺・右辺に沿った
// 距離（near/far）をRIBBON_EDGE_SPANぶんずつ進める。ribbonIndexが増えるほどnear/farが
// 大きくなり＝角から遠い（技名に近い）側へ積み重なる。隣り合うリボンはfar=次のnearに
// 一致するため、隙間も重なりもできない
function ribbonEdgeDistances(ribbonIndex: number): { near: number; far: number } {
  const near = TRIANGLE_SIZE + ribbonIndex * RIBBON_EDGE_SPAN;
  return { near, far: near + RIBBON_EDGE_SPAN };
}

// 右上の角を起点に、上辺上の2点・右辺上の2点をそのまま頂点に使った平行四辺形としてリボンを
// 切り出す（上の大きいコメント参照）。回転させないため、三角形と同じ「右上から◯px」の
// 距離だけで位置が決まり、回転の基準点を間違えるリスクがない
function cornerFoldRibbonStyle(ribbonIndex: number): CSSProperties {
  const { near, far } = ribbonEdgeDistances(ribbonIndex);
  return {
    position: 'absolute',
    inset: 0,
    clipPath: `polygon(calc(100% - ${near}px) 0, 100% ${near}px, 100% ${far}px, calc(100% - ${far}px) 0)`,
  };
}

// リボンの帯（上の台形）の重心あたりに文字を置く。4頂点の平均座標を計算すると、
// 右上からの距離は上辺・右辺どちらも(near+far)/4で一致する（対称な形のため）
function cornerFoldRibbonLabelStyle(ribbonIndex: number): CSSProperties {
  const { near, far } = ribbonEdgeDistances(ribbonIndex);
  const centerOffset = (near + far) / 4;
  return {
    position: 'absolute',
    top: centerOffset,
    right: centerOffset,
    transform: 'translate(50%, -50%)',
  };
}

function cornerFoldLabelStyle(): CSSProperties {
  return {
    fontSize: 12,
    fontWeight: 900,
    lineHeight: 1,
    color: 'var(--node-fold-text)',
    // 帯の色（赤/青/紫/ピンク）によって文字の読みやすさが変わってしまっていたため、縁取り
    // （中身と反対の明るさ）を付けて、どの色の帯でもはっきり見えるようにする
    // （2026-10-07ユーザー指摘）。paintOrderで縁取りを先に描き、中身の文字を上に重ねることで
    // 縁取りが中身を侵食して細い画数が潰れるのを防ぐ
    WebkitTextStroke: '1.6px var(--node-fold-text-outline)',
    paintOrder: 'stroke fill',
  };
}

type Props = {
  node: MoveNode;
  isRoot?: boolean;
  isSelected: boolean;
  onClick: () => void;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  // ドラッグ開始（mousedown）時に呼ぶ。ドラッグ元・ドロップ先の判定や実際の付け替え/
  // 並び替え処理はすべてnodeDragController.tsのstartNodeDragが行うため、呼び出し側
  // （ComboTreePage.tsx）はcharacterId・このノードのidとparentIdを渡すだけの
  // 薄いラッパーを渡せばよい（isRootのノード等、渡さない場合はドラッグ不可になる）
  onDragMouseDown?: (event: React.MouseEvent) => void;
  readOnly?: boolean;
  // コピーモード関連（コピーモード中でない時はすべて未指定でよい）
  isCopyModeActive?: boolean;
  isCopyAnchor?: boolean;
  isCopyCandidate?: boolean;
  isCopySelected?: boolean;
  // グループ化モード関連（コピーモードと同じ考え方。グループ化モード中でない時はすべて未指定でよい）
  isGroupModeActive?: boolean;
  isGroupAnchor?: boolean;
  isGroupCandidate?: boolean;
  isGroupSelected?: boolean;
  // 展開表示中の名前付きグループの先頭ノードにのみ渡す。「折りたたむ」バッジを出す
  groupBadge?: { groupName: string; onCollapse: () => void };
  // trueの間、枠をパルスさせて注意を引く（誘導ガイド向け。呼び出し側が
  // 「今このノードをクリックしてほしい」を判断する）
  isGuideTarget?: boolean;
};

export function MoveNodeCircle({
  node,
  isRoot = false,
  isSelected,
  onClick,
  isExpanded = true,
  onToggleExpand,
  onDragMouseDown,
  readOnly = false,
  isCopyModeActive = false,
  isCopyAnchor = false,
  isCopyCandidate = false,
  isCopySelected = false,
  isGroupModeActive = false,
  isGroupAnchor = false,
  isGroupCandidate = false,
  isGroupSelected = false,
  groupBadge,
  isGuideTarget = false,
}: Props) {
  const isLeaf = node.children.length === 0;
  const visual = resolveNodeVisualStyle(node.moveName, node.attributes);
  const cornerFolds = resolveCornerFolds(node, visual);

  const displayLabel = resolveDisplayLabel(node);

  const isPicked = isCopyAnchor || isCopySelected || isGroupAnchor || isGroupSelected;
  // 他のノードをドラッグ中、自分の上にカーソルが重なっているか、重なっているなら
  // 子として追加('child')・直前/直後に兄弟として挿入('before'/'after')のどれを指しているか。
  // 以前のHTML5 D&D実装ではonDragOver由来のisDragOver状態でこの枠色ハイライトを出していた
  const dragOverZone = useDragOverZone(node.id);
  const isDragOverChild = dragOverZone === 'child';
  // 自分自身がドラッグされている最中か。以前はブラウザの標準D&Dが自動でドラッグ元を
  // 半透明にしていたが、mousedownベースの自前実装ではその見た目が無いため、ここで代替する
  const isDragSource = useIsDragSource(node.id);

  // コピー/グループ化モード中は「起点/候補ではないノード」をクリックできないようにするため、
  // 通常の選択リング（isSelected）ではなくそれ専用の枠色を優先する
  const borderColor = isPicked
    ? 'var(--accent)'
    : isDragOverChild || isSelected
      ? 'var(--accent)'
      : NODE_BORDER_COLOR_VAR[visual.borderColorKind];

  const isDisabledMode = isCopyModeActive || isGroupModeActive;
  const isInactiveDuringMode =
    (isCopyModeActive && !isCopyAnchor && !isCopyCandidate) ||
    (isGroupModeActive && !isGroupAnchor && !isGroupCandidate);

  return (
    <div
      id={`node-${node.id}`}
      onMouseDown={(event) => {
        if (isRoot || readOnly || isDisabledMode) return;
        onDragMouseDown?.(event);
      }}
      onClick={onClick}
      className="flex flex-col items-center justify-center select-none"
      style={{
        width: nodeWidthFor(node),
        minHeight: minHeightForCornerFolds(cornerFolds.length),
        borderRadius: 'var(--radius-lg)',
        position: 'relative',
        background: NODE_BODY_COLOR_VAR[visual.bodyColorKind],
        border: `${visual.borderWidth === 'thick' || isPicked || isDragOverChild ? 3 : 1.5}px ${isCopyAnchor || isGroupAnchor ? 'dashed' : visual.borderStyle} ${borderColor}`,
        boxShadow: isSelected || isDragOverChild ? '0 0 0 3px var(--accent-glow)' : 'none',
        padding: '5px 6px',
        textAlign: 'center',
        opacity: isDragSource ? 0.4 : isInactiveDuringMode ? 0.35 : 1,
        cursor: isInactiveDuringMode ? 'default' : 'pointer',
        transition: 'border-color 0.15s, box-shadow 0.15s, opacity 0.15s',
        ...(isGuideTarget ? { animation: 'tutorialGuidePulse 1.6s ease-in-out infinite' } : {}),
      }}
    >
      {/* ドロップ先の上寄り/下寄りにカーソルがある間だけ、挿入先を示す線を出す
          （中央付近＝子として追加ならisDragOverChildのボーダー光で示すため、ここでは出さない） */}
      {(dragOverZone === 'before' || dragOverZone === 'after') && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            [dragOverZone === 'before' ? 'top' : 'bottom']: -4,
            height: 3,
            borderRadius: 999,
            background: 'var(--accent)',
            boxShadow: '0 0 6px var(--accent)',
            pointerEvents: 'none',
          }}
        />
      )}

      {(isCopySelected || isGroupSelected) && (
        <span
          title={isGroupSelected ? 'グループ化対象' : 'コピー対象'}
          style={{
            position: 'absolute',
            top: -5,
            left: -5,
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: 'var(--accent)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 10,
            fontWeight: 900,
          }}
        >
          ✓
        </span>
      )}

      {groupBadge && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            groupBadge.onCollapse();
          }}
          title={`「${groupBadge.groupName}」として折りたたむ`}
          style={{
            position: 'absolute',
            left: -5,
            bottom: -5,
            width: 16,
            height: 16,
            borderRadius: '50%',
            border: '1.5px solid var(--accent)',
            background: 'var(--bg-surface)',
            color: 'var(--accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 9,
            cursor: 'pointer',
          }}
        >
          🔗
        </button>
      )}

      {/* コンボ終了・端限定・位置限定・ディレイは、ノード右上の角のマーク＋1文字で示す。
          一番優先度が高い（配列の先頭）の1つだけ角の三角形、残りはその内側に斜めのリボン帯
          で重ねる（詳細は上のresolveCornerFoldsの前にある大きいコメント参照）。当初ディレイ
          だけ左上に分けていたが、「同じ視覚言語なのに場所が分かれていると統一感がない」という
          ユーザー指摘（2026-10-07）を受け、右上に統合した。overflow:hiddenな内側のラップで
          ノードの角丸に沿ってクリップし、ノードの外へはみ出さないようにする（このノード自身の
          divにoverflow:hiddenを付けると、左右下に外側へはみ出して配置している他のバッジ・
          ボタンまで切り取られてしまうため、専用のラップを重ねて対処する）。技名と重ならない
          よう、登録した個数ぶんノード幅を広げている（nodeWidthForのCORNER_FOLD_EXTRA_WIDTH_PER_BADGE参照） */}
      {cornerFolds.length > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
          {/* 優先度が高いもの(index0)ほど後から描画し、重なった部分でも上に乗って
              隠れないようにする（DOM順で後のほうが上に表示されるため、配列を逆順にする） */}
          {cornerFolds
            .map((fold, index) =>
              index === 0 ? (
                // 三角形と文字は兄弟要素にする（入れ子にしない）。border三角形は
                // width:0;height:0でも実際のborder分だけ箱が膨らむため、文字を内側に
                // 入れ子にすると、その箱（containing block）はノードの角ではなく
                // 「角からborderの太さぶんズレた点」が基準になってしまい、文字の位置が
                // ズレる（2026-10-08ユーザー指摘で発覚）。兄弟にすれば、文字は三角形とは
                // 独立して、常にノードの角そのものを基準に配置される
                <Fragment key={fold.letter}>
                  <span
                    title={fold.title}
                    style={{
                      ...cornerFoldTriangleStyle(),
                      borderColor: `transparent ${fold.color} transparent transparent`,
                    }}
                  />
                  <span title={fold.title} style={{ ...cornerFoldTriangleLabelStyle(), ...cornerFoldLabelStyle() }}>
                    {fold.letter}
                  </span>
                </Fragment>
              ) : (
                <span
                  key={fold.letter}
                  title={fold.title}
                  style={{ ...cornerFoldRibbonStyle(index - 1), background: fold.color }}
                >
                  <span style={{ ...cornerFoldRibbonLabelStyle(index - 1), ...cornerFoldLabelStyle() }}>
                    {fold.letter}
                  </span>
                </span>
              ),
            )
            .reverse()}
        </div>
      )}

      {node.branchStats?.isFavorite && (
        <span
          title="お気に入り登録済み"
          style={{
            position: 'absolute',
            bottom: -6,
            right: -6,
            fontSize: 12,
            lineHeight: 1,
          }}
        >
          ⭐
        </span>
      )}

      <span
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: 'var(--text-secondary)',
          lineHeight: 1.2,
          wordBreak: 'break-word',
          // 呼び名に含まれる改行（ストック段階などを2行目に分けたい場合）をそのまま活かす
          whiteSpace: 'pre-line',
          overflow: 'hidden',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
        }}
        title={
          isRoot && node.startingMoveOptions && node.startingMoveOptions.length > 0
            ? `汎用コンボ（対象の始動技: ${node.startingMoveOptions.map((chain) => chain.join('→')).join('、')}）`
            : node.moveName
        }
      >
        {applyManualLineBreaks(displayLabel)}
      </span>

      {node.specialNote && (
        <span
          style={{
            // デフォルトズームを100%→75%に下げた分を考慮しつつ、大きすぎると
            // 幅に収まらずすぐ省略記号(…)で見切れてしまうため、8pxと12pxの間で調整
            // （ユーザー確認済み）。あわせてこの特殊記入があるノードだけ横幅を広げている
            // （nodeWidthFor参照）。チュートリアル用ノードだけは説明文が長めなため、
            // 省略せず折り返して全文見せる（実キャラのノードは従来通り1行で省略表示）
            fontSize: 10,
            color: 'var(--text-secondary)',
            marginTop: 1,
            maxWidth: '100%',
            ...(isTutorialNode(node)
              ? { overflowWrap: 'break-word' as const }
              : {
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }),
          }}
          title={node.specialNote}
        >
          {node.specialNote}
        </span>
      )}

      {/* 開閉トグル（子を持つノードのみ） */}
      {!isLeaf && onToggleExpand && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onToggleExpand();
          }}
          title={isExpanded ? '子ノードを閉じる' : '子ノードを開く'}
          style={{
            position: 'absolute',
            right: -5,
            bottom: -5,
            width: 16,
            height: 16,
            borderRadius: '50%',
            border: '1.5px solid var(--border)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <svg
            width="7"
            height="7"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            style={{
              transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 150ms',
            }}
          >
            <polyline points="9,6 15,12 9,18" />
          </svg>
        </button>
      )}
    </div>
  );
}
