// src/components/okizeme/OkizemeNodeCircle.tsx
// 置き攻め木の1ノード。MoveNodeCircleと違い技マスタ由来の属性バッジは持たないが、
// 基本的な作り（ラベルに応じて幅が可変・2行までの折り返し・｜での手動改行）は
// MoveNodeCircleと揃えている（2026-10-09ユーザー指摘：置き攻めのスペースの作り方が
// コンボと違ってしまっていた。基本的なつくりはコンボと同じにする）。

import type { CSSProperties } from 'react';
import type { OkizemeNode } from '../../types';
import { OKIZEME_POSITION_LABELS } from '../../types';
import { NODE_DEFAULT_HEIGHT } from '../../utils/nodeSizing';
import { applyManualLineBreaks } from '../../utils/textDisplay';
import { okizemeNodeWidthFor } from '../../utils/okizemeNodeSizing';
import {
  bestFrameRating,
  formatFrameRatingLabel,
  overallFrameRange,
  sortFrameRatingsForDisplay,
} from '../../utils/okizemeFrameRating';

type Props = {
  node: OkizemeNode;
  isSelected: boolean;
  onClick: () => void;
  // グループ化モード関連（MoveNodeCircleと同じ考え方。グループ化モード中でない時はすべて
  // 未指定でよい。置き攻め木にはドラッグ並び替えが無いため、onDragMouseDownは持たない）
  isGroupModeActive?: boolean;
  isGroupAnchor?: boolean;
  isGroupCandidate?: boolean;
  isGroupSelected?: boolean;
  // 展開表示中の名前付きグループの先頭ノードにのみ渡す。「折りたたむ」バッジを出す
  groupBadge?: { groupName: string; onCollapse: () => void };
};

export function OkizemeNodeCircle({
  node,
  isSelected,
  onClick,
  isGroupModeActive = false,
  isGroupAnchor = false,
  isGroupCandidate = false,
  isGroupSelected = false,
  groupBadge,
}: Props) {
  const { position, frameRatings } = node.stats;
  const hasBadge = position !== null || frameRatings.length > 0;
  const range = overallFrameRange(frameRatings);
  const best = bestFrameRating(frameRatings);

  const isPicked = isGroupAnchor || isGroupSelected;
  const borderColor = isPicked ? 'var(--accent)' : isSelected ? 'var(--accent)' : 'var(--border)';
  const isInactiveDuringMode = isGroupModeActive && !isGroupAnchor && !isGroupCandidate;

  return (
    <div
      id={`node-${node.id}`}
      onClick={onClick}
      className="flex flex-col items-center justify-center select-none"
      style={{
        width: okizemeNodeWidthFor(node),
        minHeight: NODE_DEFAULT_HEIGHT,
        borderRadius: 'var(--radius-lg)',
        position: 'relative',
        background: 'var(--bg-surface)',
        border: `${isSelected || isPicked ? 3 : 1.5}px ${isGroupAnchor ? 'dashed' : 'solid'} ${borderColor}`,
        boxShadow: isSelected ? '0 0 0 3px var(--accent-glow)' : 'none',
        padding: '5px 6px',
        textAlign: 'center',
        opacity: isInactiveDuringMode ? 0.35 : 1,
        cursor: isInactiveDuringMode ? 'default' : 'pointer',
        transition: 'border-color 0.15s, box-shadow 0.15s, opacity 0.15s',
      }}
    >
      {isGroupSelected && (
        <span
          title="グループ化対象"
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

      <span
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: 'var(--text-secondary)',
          lineHeight: 1.2,
          wordBreak: 'break-word',
          whiteSpace: 'pre-line',
          overflow: 'hidden',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
        }}
        title={node.label}
      >
        {applyManualLineBreaks(node.label)}
      </span>

      {hasBadge && (
        <span
          style={badgeStyle}
          title={[
            ...sortFrameRatingsForDisplay(frameRatings).map(
              ({ band }) => `${formatFrameRatingLabel(band)}: ${band.rating !== null ? `評価${band.rating}` : '評価未設定'}`,
            ),
            position !== null ? OKIZEME_POSITION_LABELS[position] : null,
          ]
            .filter(Boolean)
            .join(' / ')}
        >
          {range ? formatFrameRatingLabel(range) : ''}
          {best !== null ? ` ★${best.rating}` : ''}
        </span>
      )}
    </div>
  );
}

const badgeStyle: CSSProperties = {
  marginTop: 1,
  fontSize: 9,
  fontWeight: 700,
  color: 'var(--text-secondary)',
  lineHeight: 1,
  whiteSpace: 'nowrap',
};
