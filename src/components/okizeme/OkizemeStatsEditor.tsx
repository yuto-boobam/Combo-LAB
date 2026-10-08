// src/components/okizeme/OkizemeStatsEditor.tsx
// 置き攻めノード1件ぶんの数値編集フォーム。必要プラスフレーム・位置（4択）・評価（5段階）。
// コンボ側のBranchStatsEditor.tsxのNumberField/RatingFieldと同じ見た目・操作感にしている
// （2026-10-09実装。置き攻めはコンボと違い評価項目を1つだけに絞っているため単純な作り）。

import type { CSSProperties } from 'react';
import type { OkizemePosition, OkizemeStats, Rating5 } from '../../types';
import { OKIZEME_POSITIONS, OKIZEME_POSITION_LABELS } from '../../types';

type Props = {
  stats: OkizemeStats;
  onChange: (next: OkizemeStats) => void;
  readOnly: boolean;
};

export function OkizemeStatsEditor({ stats, onChange, readOnly }: Props) {
  return (
    <div style={styles.wrapper}>
      <label style={styles.fieldLabel}>
        <span>何フレーム有利から行けるか</span>
        <input
          type="number"
          className="input-field"
          style={styles.numberInput}
          value={stats.requiredPlusFrame ?? ''}
          readOnly={readOnly}
          onChange={(event) =>
            onChange({
              ...stats,
              requiredPlusFrame: event.target.value === '' ? null : Number(event.target.value),
            })
          }
        />
      </label>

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

      <label style={styles.fieldLabel}>
        <span>置き攻めの評価</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {([1, 2, 3, 4, 5] as Rating5[]).map((n) => (
            <button
              key={n}
              type="button"
              disabled={readOnly}
              onClick={() =>
                onChange({ ...stats, evaluationRating: stats.evaluationRating === n ? null : n })
              }
              style={{
                ...styles.ratingButton,
                borderColor: stats.evaluationRating === n ? 'var(--accent)' : 'var(--border)',
                background: stats.evaluationRating === n ? 'var(--accent)' : 'var(--bg-elevated)',
                color: stats.evaluationRating === n ? '#fff' : 'var(--text-secondary)',
                cursor: readOnly ? 'default' : 'pointer',
              }}
            >
              {n}
            </button>
          ))}
        </div>
      </label>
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
    gap: 4,
    fontSize: 12,
    color: 'var(--text-secondary)',
    fontWeight: 700,
    minWidth: 0,
  },
  numberInput: {
    fontSize: 12,
    padding: '6px 10px',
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
};
