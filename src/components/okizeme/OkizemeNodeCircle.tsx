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
};

export function OkizemeNodeCircle({ node, isSelected, onClick }: Props) {
  const { position, frameRatings } = node.stats;
  const hasBadge = position !== null || frameRatings.length > 0;
  const range = overallFrameRange(frameRatings);
  const best = bestFrameRating(frameRatings);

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
        border: `${isSelected ? 3 : 1.5}px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
        boxShadow: isSelected ? '0 0 0 3px var(--accent-glow)' : 'none',
        padding: '5px 6px',
        textAlign: 'center',
        cursor: 'pointer',
        transition: 'border-color 0.15s, box-shadow 0.15s',
      }}
    >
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
