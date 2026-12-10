// src/components/MoveNodeCircle.tsx
// 角丸長方形の技ノード（企画書7〜8ページ）。Rootedの矩形カード(TaskNodeCard)とは異なり、
// 基本は技名のみ表示する。ドラッグ&ドロップの実装パターンはTaskNodeCardを踏襲。
// 幅は固定し、高さは技名の行数（最大2行）に応じて伸縮させることで、
// 円形だった頃より縦のスペースを取らないようにしている。

import { Fragment, useMemo, type CSSProperties } from 'react';
import type { MoveNode } from '../types';
import { resolveNodeVisualStyle, NODE_BODY_COLOR_VAR, NODE_BORDER_COLOR_VAR } from '../utils/nodeVisualStyle';
import {
  CORNER_FOLD_EXTRA_WIDTH_PER_BADGE,
  CORNER_FOLD_SIZE,
  isTutorialNode,
  minHeightForCornerFolds,
  nodeWidthFor,
} from '../utils/nodeSizing';
import { applyManualLineBreaks, resolveDisplayLabel } from '../utils/textDisplay';
import { useDragOverZone, useIsDragSource } from '../utils/nodeDragController';
import { useAppStore, useVisibleCharacters } from '../store';
import { buildMoveCommandLookup, resolveCommandIconDisplay } from '../utils/moveCommandDisplay';
import { CommandIconLabel } from './CommandIconLabel';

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
 * （nodeSizing.tsのCORNER_FOLD_EXTRA_WIDTH_PER_BADGE）と合わせて安全マージンにしている。
 * リボンは三角形の斜辺と同じ傾きのまま、縦方向の範囲を三角形と同じ範囲に固定し、
 * 重なるたびに真横（右方向）にだけずらしていく（2026-10-09ユーザー指摘：三角形だけで
 * 十分収まる高さに文字を描ける以上、帯が増えてもノードを縦に大きくする必要はないはず、
 * という指摘を受けての変更。以前は角から斜めに遠ざかる方式で、重なるたびに縦方向にも
 * 場所を取っていた）。
 * 三角形・リボンとも縦方向の位置やクリップ範囲は固定pxではなく「ノードの実際の高さに
 * 対する割合（%やclip-pathの100%）」で指定している。技名が2行になったり特殊記入が
 * 付いたりしてノードの実際の高さがminHeightForCornerFolds()の既定値を超える時、
 * 固定pxのままだと下側に隙間ができてしまっていたため（2026-10-09ユーザー指摘：高さが
 * ずれている）、常にノードの上端から下端までぴったり埋まるようにした
 */
type CornerFold = { letter: string; color: string; title: string };

// 三角形（一番右上＝最優先の1つ）の横方向（角からの奥行き）の長さ。リボンはこのすぐ
// 内側から積み重ね始める（nodeSizing.tsのCORNER_FOLD_SIZEと同じ値を使う）。縦方向は
// 固定値ではなくノードの実際の高さいっぱい（clip-pathの100%）になるため、縦方向にも
// 場所を取っていた従来の45度（横の辺・縦の辺が同じ長さ）とは違い、縦方向の制約なく
// 横方向だけで角度を選べるようになった。30度相当（≈19.6px）だと文字が三角形に収まり
// きらず潰れて見えたため、文字が収まる26pxへ拡大した（2026-10-09ユーザー指摘）
const TRIANGLE_SIZE = CORNER_FOLD_SIZE;
// リボン1本を重ねるたびに真横にずらす距離（＝見た目の太さを決める値）。帯に垂直な
// 方向の太さが、45度の時（RIBBON_EDGE_SPAN=22、太さ約15.6px相当）と同じになるよう、
// TRIANGLE_SIZEに応じて計算し直した値
const RIBBON_EDGE_SPAN = 20;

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
  if (visual.hasPositionSwap) {
    folds.push({
      letter: '替',
      color: 'var(--node-position-swap-badge)',
      title: '入れ替え（ヒットすると攻撃側と防御側の位置が入れ替わります）',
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

// 技名が2行になったり特殊記入(specialNote)が付いたりすると、ノードの実際の高さは
// minHeightForCornerFolds()が返す既定値(NODE_DEFAULT_HEIGHT)を超えることがある
// （minHeightはあくまで最小値のため）。角のマークの縦方向を固定pxにしていると、
// ノードがそれより高くなった時に下側へ隙間ができてしまっていた（2026-10-09ユーザー
// 指摘：高さがずれている）。そのため角のマークは三角形・リボンとも縦方向を固定pxでは
// なく「ノードの実際の高さに対する割合(%)」で指定し、ノードが何px になっても常に
// 上端から下端までぴったり埋まるようにする。横方向（角からの奥行き）は従来通り固定px
// のまま（技名との間隔をnodeWidthFor側で確保しているのと同じ考え方）

function cornerFoldTriangleStyle(): CSSProperties {
  return {
    position: 'absolute',
    inset: 0,
    clipPath: `polygon(100% 0, calc(100% - ${TRIANGLE_SIZE}px) 0, 100% 100%)`,
  };
}

// 文字の縦位置（ノードの実際の高さに対する割合）。三角形・リボンの両方でこの同じ値を
// 使う（2026-10-09ユーザー指摘：三角形だけ別の計算式になっていて、文字が積み重なった
// 時に縦にズレて見えていた）。三角形は角の先端（右上）から離れるほど横幅が狭くなる形
// のため、深い位置（50%等）に文字を置くと角度が小さい（鋭い）三角形ほど横に収まる
// 余地がなくなる。三角形の重心（3頂点の平均）が位置する1/3を採用することで、
// 30度のような鋭い角度でも文字が収まる余地を確保している
const LABEL_DEPTH_FRACTION = 1 / 3;
const LABEL_DEPTH_PERCENT = `${(LABEL_DEPTH_FRACTION * 100).toFixed(3)}%`;

// 横方向は角から三角形の一辺の長さぶん×LABEL_DEPTH_FRACTION（三角形の重心のx座標）
function cornerFoldTriangleLabelStyle(): CSSProperties {
  return {
    position: 'absolute',
    top: LABEL_DEPTH_PERCENT,
    right: TRIANGLE_SIZE * LABEL_DEPTH_FRACTION,
    transform: 'translate(50%, -50%)',
  };
}

// ribbonIndex（リボンだけの連番。0が三角形のすぐ内側）が増えるごとに、帯をRIBBON_EDGE_SPAN
// ぶんずつ「真横」にずらして重ねる（下のcornerFoldRibbonStyle参照。2026-10-09ユーザー要望：
// 帯の縦方向の範囲を三角形と同じ範囲に固定できれば、何本重ねてもノードの高さを広げなくて
// 済むはず、という指摘を受けての変更）
function ribbonHorizontalOffsets(ribbonIndex: number): { near: number; far: number } {
  const near = ribbonIndex * RIBBON_EDGE_SPAN;
  return { near, far: near + RIBBON_EDGE_SPAN };
}

// 帯は三角形の斜辺と同じ傾きの平行四辺形だが、三角形のように角から斜めに遠ざかるのではなく、
// 縦方向の範囲は三角形と同じ0%〜100%（＝ノードの実際の高さいっぱい）に固定したまま、
// 真横（右上原点からの距離near/farぶん）にずらして重ねる。1本目(near=0)の斜辺は三角形の
// 斜辺と完全に同じ直線になるため、隙間なく連続してつながる。縦方向にはみ出さないため、
// 何本重ねてもノードの高さを広げる必要がない（2026-10-09ユーザー要望。以前は三角形と
// 同じように角から斜めに遠ざかる方式だったが、重なるたびに縦方向にも場所を取り、
// ノードの高さが伸び続けていた）
function cornerFoldRibbonStyle(ribbonIndex: number): CSSProperties {
  const { near, far } = ribbonHorizontalOffsets(ribbonIndex);
  return {
    position: 'absolute',
    inset: 0,
    clipPath: `polygon(
      calc(100% - ${TRIANGLE_SIZE + near}px) 0,
      calc(100% - ${TRIANGLE_SIZE + far}px) 0,
      calc(100% - ${far}px) 100%,
      calc(100% - ${near}px) 100%
    )`,
  };
}

// 帯の縦方向の幅は上辺(0%)でも下辺(100%)でも帯の太さ(RIBBON_EDGE_SPAN)で一定なので、
// 縦位置はどこに置いても横に収まる余地は変わらない。三角形とそろえてLABEL_DEPTH_FRACTION
// の深さに置く。横方向の中心は、その深さでの帯の左右端（三角形の斜辺を真横にずらした線）
// の中点
function cornerFoldRibbonLabelStyle(ribbonIndex: number): CSSProperties {
  const { near, far } = ribbonHorizontalOffsets(ribbonIndex);
  return {
    position: 'absolute',
    top: LABEL_DEPTH_PERCENT,
    right: TRIANGLE_SIZE * (1 - LABEL_DEPTH_FRACTION) + (near + far) / 2,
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
  // 指定時、ノードに表示する技名ラベルをこの文字列に差し替える（node.moveName/displayName
  // 自体は変更しない、見かけだけの上書き）。「グループ」タブの各出現の先頭ノードに
  // グループ名を表示するために使う（2026-10-14ユーザー要望）
  displayLabelOverride?: string;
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
  displayLabelOverride,
}: Props) {
  const isLeaf = node.children.length === 0;
  const visual = resolveNodeVisualStyle(node.moveName, node.attributes);
  const cornerFolds = resolveCornerFolds(node, visual);

  // 技名⇔コマンド表示のアプリ全体トグル。木を開いている画面（コンボ/置き攻め共通）の
  // どのノードもこのフックで直接判定することで、5箇所あるMoveNodeCircleの呼び出し元
  // 全てにpropsを配線せずに済ませている（2026-10-31ユーザー要望）
  const commandDisplayMode = useAppStore((state) => state.commandDisplayMode);
  const selectedCharacterId = useAppStore((state) => state.selectedCharacterId);
  const characters = useVisibleCharacters();
  const commandLookup = useMemo(() => {
    if (!commandDisplayMode) return null;
    const character = characters.find((item) => item.id === selectedCharacterId);
    return character ? buildMoveCommandLookup(character.moveList) : null;
  }, [commandDisplayMode, characters, selectedCharacterId]);
  // グループ名で上書き表示中（displayLabelOverride）は、グループ名自体がコマンドでは
  // 表せないため、コマンド表示モードでも従来通り技名（グループ名）のまま見せる
  const commandIcon =
    commandLookup && !displayLabelOverride
      ? resolveCommandIconDisplay(node.moveName, commandLookup)
      : null;
  // 角のマーク（ドッグイヤー）ぶんの追加幅（nodeWidthForのCORNER_FOLD_EXTRA_WIDTH_PER_BADGE
  // と同じ計算）。この分だけ右側のpaddingに回すことで、ノード全体を広げても技名の表示
  // 位置が動かず、右側だけにマーク用のスペースが追加されるようにする
  // （2026-10-09ユーザー指摘：ノード左側のスペースが駄々余りしている。技名の位置は
  // そのままに右側にだけ大きくしたい）
  const cornerFoldExtraWidth = cornerFolds.length * CORNER_FOLD_EXTRA_WIDTH_PER_BADGE;

  const displayLabel = displayLabelOverride ?? resolveDisplayLabel(node);

  // ホバーで見せる注記。specialNote（ディレイ/状況限で共用）に加え、moveNameを「/」で
  // 束ねたノードならbundleNote（束ねた理由）も続けて表示する（2026-11-05ユーザー要望）
  const hoverNote = [node.specialNote, node.moveName.includes('/') ? node.bundleNote : null]
    .filter((text): text is string => Boolean(text))
    .join('\n');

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
      // specialNote（詳細記入。ディレイ/状況限で共用）とbundleNote（束ねた理由）は、技名などの
      // 他の要素にカーソルが乗っていない間はこのノード全体のホバーで見せる（チュートリアル用
      // ノードは別途常時テキストでも表示するため、内容は重複するが実害はない。2026-10-13
      // ユーザー要望：ディレイに限らず、詳細記入の内容を常にホバーで見られるようにしたい）
      title={hoverNote || undefined}
      onMouseDown={(event) => {
        if (isRoot || readOnly || isDisabledMode) return;
        onDragMouseDown?.(event);
      }}
      onClick={onClick}
      className="flex flex-col items-center justify-center select-none"
      style={{
        width: nodeWidthFor(node, commandIcon),
        minHeight: minHeightForCornerFolds(),
        borderRadius: 'var(--radius-lg)',
        position: 'relative',
        background: NODE_BODY_COLOR_VAR[visual.bodyColorKind],
        // 枠線の太さは技自身の属性（visual.borderWidth）だけで決め、isPicked/isDragOverChildでは
        // 変えない。border-boxでは枠線が太くなるぶんコンテンツ幅が削られ、特にコマンド表示中は
        // ギリギリの幅で収めているため、ドラッグでノードの上を通過した瞬間に改行してしまい
        // ドロップ判定がズレて誤操作しやすくなっていた（2026-11-05ユーザー指摘）。
        // ハイライト自体は下のboxShadow（光るリング）と枠線色の変化で十分に伝わる
        border: `${visual.borderWidth === 'thick' ? 3 : 1.5}px ${isCopyAnchor || isGroupAnchor ? 'dashed' : visual.borderStyle} ${borderColor}`,
        boxShadow: isSelected || isDragOverChild ? '0 0 0 3px var(--accent-glow)' : 'none',
        // 右だけcornerFoldExtraWidthぶん追加する。左右対称のpaddingだとflexの中央寄せが
        // 広がった幅全体を基準にしてしまい、技名が右へ（＝見た目には左に余白ができる
        // ように）動いてしまうため、右paddingだけ広げて技名側の表示位置を固定する
        padding: `5px ${6 + cornerFoldExtraWidth}px 5px 6px`,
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
                <Fragment key={fold.letter}>
                  <span
                    title={fold.title}
                    style={{ ...cornerFoldTriangleStyle(), background: fold.color }}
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
        style={
          commandIcon
            ? { display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 4 }
            : {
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
              }
        }
        title={
          displayLabelOverride
            ? `${displayLabelOverride}（実際の技名: ${node.moveName}）`
            : isRoot && node.startingMoveOptions && node.startingMoveOptions.length > 0
              ? `汎用コンボ（対象の始動技: ${node.startingMoveOptions.map((chain) => chain.join('→')).join('、')}）`
              : node.moveName
        }
      >
        {commandIcon ? (
          <CommandIconLabel icon={commandIcon} moveLabel={displayLabel} />
        ) : (
          applyManualLineBreaks(displayLabel)
        )}
      </span>

      {/* 実キャラのノードは、specialNoteを常時テキストでは出さずノード全体のホバー
          （上のtitle属性）だけで見せる（2026-10-13ユーザー要望：ディレイに限らず、詳細記入
          の内容は常に見えている必要は無く、ホバーで見られれば十分）。チュートリアル用
          ノードだけは、ホバーに気付けない初見の人向けの説明文のため、引き続き常時テキストで
          折り返して全文見せる */}
      {node.specialNote && isTutorialNode(node) && (
        <span
          style={{
            // デフォルトズームを100%→75%に下げた分を考慮しつつ、大きすぎると
            // 幅に収まらずすぐ省略記号(…)で見切れてしまうため、8pxと12pxの間で調整
            // （ユーザー確認済み）。あわせてこの特殊記入があるノードだけ横幅を広げている
            // （nodeWidthFor参照）
            fontSize: 10,
            color: 'var(--text-secondary)',
            marginTop: 1,
            maxWidth: '100%',
            overflowWrap: 'break-word' as const,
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
