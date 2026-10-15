// src/components/combo/OkizemeLibraryPicker.tsx
// 置き攻めライブラリ（Character.okizemeTrees）から1ノードを選ぶピッカー。
// MoveNamePicker.tsxと同じ構成（AccordionSection＋ボタン列、検索欄なし）だが、
// OkizemeNode自体が木構造のため、flattenOkizemeTreeで平坦化しパンくず付きの
// ボタン列として扱う（2026-10-09ユーザー要望：コンボ木の「普通の置き攻め」選択用）

import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { OkizemeTree } from '../../types';
import { OKIZEME_POSITION_LABELS, type OkizemePosition } from '../../types';
import { flattenOkizemeTree } from '../../utils/okizemeTreeSearch';
import { formatFrameRatingLabel, overallFrameRange } from '../../utils/okizemeFrameRating';

type OkizemeNodeRef = { treeId: string; nodeId: string };

type Props = {
  okizemeTrees: OkizemeTree[];
  value: OkizemeNodeRef | null;
  onChange: (next: OkizemeNodeRef | null) => void;
  readOnly: boolean;
};

export function OkizemeLibraryPicker({ okizemeTrees, value, onChange, readOnly }: Props) {
  // 現在値を含む木だけを初期展開する（MoveNamePicker.tsxのcomputeInitialOpenSectionsと同じ考え方）
  const [openTreeIds, setOpenTreeIds] = useState<Set<string>>(
    () => new Set(value ? [value.treeId] : []),
  );

  const toggleTree = (treeId: string) => {
    setOpenTreeIds((prev) => {
      const next = new Set(prev);
      if (next.has(treeId)) next.delete(treeId);
      else next.add(treeId);
      return next;
    });
  };

  if (okizemeTrees.length === 0) {
    return (
      <p style={styles.emptyHint}>
        置き攻めライブラリにまだ何も登録されていません。先に「置き攻め」タブで登録してください。
      </p>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {okizemeTrees.map((tree) => {
        const entries = flattenOkizemeTree(tree);
        const isOpen = openTreeIds.has(tree.id);

        return (
          <div key={tree.id} style={styles.treeBox}>
            <button
              type="button"
              style={styles.treeHeader}
              onClick={() => toggleTree(tree.id)}
            >
              <span>🛡️ {tree.label}</span>
              <span style={styles.treeHeaderRight}>
                <span style={styles.treeCount}>{entries.length}</span>
                <span style={{ transform: isOpen ? 'rotate(180deg)' : 'none' }}>⌄</span>
              </span>
            </button>

            {isOpen && (
              <div style={styles.buttonRow}>
                {entries.map(({ node, pathLabel }) => {
                  const range = overallFrameRange(node.stats.frameRatings);
                  return (
                    <OkizemeNodePill
                      key={node.id}
                      pathLabel={pathLabel}
                      frameRangeLabel={range ? formatFrameRatingLabel(range) : null}
                      position={node.stats.position}
                      active={value?.nodeId === node.id}
                      disabled={readOnly}
                      onClick={() =>
                        onChange(value?.nodeId === node.id ? null : { treeId: tree.id, nodeId: node.id })
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function OkizemeNodePill({
  pathLabel,
  frameRangeLabel,
  position,
  active,
  disabled,
  onClick,
}: {
  pathLabel: string;
  frameRangeLabel: string | null;
  position: OkizemePosition | null;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const detailParts: string[] = [];
  if (frameRangeLabel !== null) detailParts.push(frameRangeLabel);
  if (position) detailParts.push(OKIZEME_POSITION_LABELS[position]);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        ...styles.pill,
        borderColor: active ? 'var(--accent)' : 'var(--border)',
        background: active ? 'var(--accent)' : 'var(--bg-elevated)',
        color: active ? '#fff' : 'var(--text-secondary)',
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      <span>{pathLabel}</span>
      {detailParts.length > 0 && (
        <span style={{ ...styles.pillDetail, color: active ? 'rgba(255,255,255,0.85)' : 'var(--text-muted)' }}>
          {detailParts.join(' / ')}
        </span>
      )}
    </button>
  );
}

const styles: Record<string, CSSProperties> = {
  treeBox: {
    border: '1px solid var(--border)',
    borderRadius: 10,
    overflow: 'hidden',
  },
  treeHeader: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    border: 'none',
    background: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    padding: '8px 10px',
    fontSize: 12,
    fontWeight: 800,
    cursor: 'pointer',
  },
  treeHeaderRight: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    color: 'var(--text-muted)',
  },
  treeCount: {
    fontSize: 11,
    fontWeight: 700,
  },
  buttonRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
    padding: 8,
  },
  pill: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 2,
    border: '1px solid var(--border)',
    borderRadius: 10,
    padding: '6px 8px',
    fontSize: 12,
    fontWeight: 700,
    textAlign: 'left',
  },
  pillDetail: {
    fontSize: 10,
    fontWeight: 600,
  },
  emptyHint: {
    fontSize: 12,
    color: 'var(--text-muted)',
  },
};
