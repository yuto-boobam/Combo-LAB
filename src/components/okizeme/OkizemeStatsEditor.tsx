// src/components/okizeme/OkizemeStatsEditor.tsx
// 置き攻めノード1件ぶんの数値編集フォーム。フレーム帯ごとの評価（複数登録可）・位置（4択）。
// コンボ側のBranchStatsEditor.tsxのNumberField/RatingFieldと同じ見た目・操作感にしている
// （2026-10-09実装。2026-10-13、単一の「何フレーム有利から行けるか」+「評価」のペアから、
// 帯ごとに評価を分けられる形へ変更。1つの技が有利フレームの幅（持続フレーム分）のどこで
// ヒットしたかによって結果の質が変わることに対応するため。詳細はtypes.tsのOkizemeStats参照）。

import type { CSSProperties } from 'react';
import type { OkizemeFrameRating, OkizemePosition, OkizemeStats, Rating5 } from '../../types';
import { OKIZEME_POSITIONS, OKIZEME_POSITION_LABELS } from '../../types';
import { sortFrameRatingsForDisplay } from '../../utils/okizemeFrameRating';

type Props = {
  stats: OkizemeStats;
  onChange: (next: OkizemeStats) => void;
  readOnly: boolean;
};

export function OkizemeStatsEditor({ stats, onChange, readOnly }: Props) {
  const updateBand = (originalIndex: number, patch: Partial<OkizemeFrameRating>) => {
    onChange({
      ...stats,
      frameRatings: stats.frameRatings.map((band, i) => (i === originalIndex ? { ...band, ...patch } : band)),
    });
  };

  const removeBand = (originalIndex: number) => {
    onChange({ ...stats, frameRatings: stats.frameRatings.filter((_, i) => i !== originalIndex) });
  };

  const addBand = () => {
    onChange({ ...stats, frameRatings: [...stats.frameRatings, { minFrame: 0, maxFrame: 0, rating: null }] });
  };

  return (
    <div style={styles.wrapper}>
      <div style={styles.fieldLabel}>
        <span>フレーム帯ごとの評価（技を実行する側の有利フレーム基準）</span>

        <div style={{ display: 'grid', gap: 6 }}>
          {sortFrameRatingsForDisplay(stats.frameRatings).map(({ band, originalIndex }) => (
            <FrameRatingRow
              key={originalIndex}
              band={band}
              readOnly={readOnly}
              onChange={(patch) => updateBand(originalIndex, patch)}
              onRemove={() => removeBand(originalIndex)}
            />
          ))}
        </div>

        {!readOnly && (
          <button type="button" className="btn-ghost" style={styles.addButton} onClick={addBand}>
            + フレーム帯を追加
          </button>
        )}
      </div>

      <div style={styles.fieldLabel}>
        <span>位置</span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {OKIZEME_POSITIONS.map((position) => (
            <PositionButton
              key={position}
              position={position}
              active={stats.position === position}
              disabled={readOnly}
              onClick={() =>
                onChange({ ...stats, position: stats.position === position ? null : position })
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function FrameRatingRow({
  band,
  readOnly,
  onChange,
  onRemove,
}: {
  band: OkizemeFrameRating;
  readOnly: boolean;
  onChange: (patch: Partial<OkizemeFrameRating>) => void;
  onRemove: () => void;
}) {
  return (
    <div style={styles.bandRow}>
      <input
        type="number"
        className="input-field"
        style={styles.numberInput}
        value={band.minFrame}
        readOnly={readOnly}
        onChange={(event) => onChange({ minFrame: Number(event.target.value) })}
      />
      <span style={styles.bandSeparator}>〜</span>
      <input
        type="number"
        className="input-field"
        style={styles.numberInput}
        value={band.maxFrame}
        readOnly={readOnly}
        onChange={(event) => onChange({ maxFrame: Number(event.target.value) })}
      />
      <span style={styles.bandSeparator}>F</span>

      <div style={{ display: 'flex', gap: 4 }}>
        {([1, 2, 3, 4, 5] as Rating5[]).map((n) => (
          <button
            key={n}
            type="button"
            disabled={readOnly}
            onClick={() => onChange({ rating: band.rating === n ? null : n })}
            style={{
              ...styles.ratingButton,
              borderColor: band.rating === n ? 'var(--accent)' : 'var(--border)',
              background: band.rating === n ? 'var(--accent)' : 'var(--bg-elevated)',
              color: band.rating === n ? '#fff' : 'var(--text-secondary)',
              cursor: readOnly ? 'default' : 'pointer',
            }}
          >
            {n}
          </button>
        ))}
      </div>

      {!readOnly && (
        <button type="button" aria-label="このフレーム帯を削除" style={styles.removeButton} onClick={onRemove}>
          ×
        </button>
      )}
    </div>
  );
}

function PositionButton({
  position,
  active,
  disabled,
  onClick,
}: {
  position: OkizemePosition;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        ...styles.positionButton,
        borderColor: active ? 'var(--accent)' : 'var(--border)',
        background: active ? 'var(--accent)' : 'var(--bg-elevated)',
        color: active ? '#fff' : 'var(--text-secondary)',
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      {OKIZEME_POSITION_LABELS[position]}
    </button>
  );
}

const styles: Record<string, CSSProperties> = {
  wrapper: {
    display: 'grid',
    gap: 12,
  },
  fieldLabel: {
    display: 'grid',
    gap: 6,
    fontSize: 12,
    color: 'var(--text-secondary)',
    fontWeight: 700,
    minWidth: 0,
  },
  bandRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  bandSeparator: {
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-muted)',
  },
  numberInput: {
    width: 56,
    fontSize: 12,
    padding: '6px 8px',
  },
  positionButton: {
    fontSize: 11,
    fontWeight: 700,
    padding: '5px 10px',
    borderRadius: 8,
    border: '1.5px solid var(--border)',
  },
  ratingButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    border: '1.5px solid var(--border)',
    fontSize: 12,
    fontWeight: 800,
  },
  removeButton: {
    flexShrink: 0,
    width: 18,
    height: 18,
    borderRadius: '50%',
    border: '1px solid var(--border)',
    background: 'var(--bg-surface)',
    color: 'var(--text-muted)',
    fontSize: 11,
    lineHeight: 1,
    cursor: 'pointer',
  },
  addButton: {
    fontSize: 11,
    fontWeight: 700,
    padding: '6px 10px',
    alignSelf: 'start',
  },
};
