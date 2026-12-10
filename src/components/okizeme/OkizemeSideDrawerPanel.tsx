// src/components/okizeme/OkizemeSideDrawerPanel.tsx
// 置き攻め木の選択ノード編集パネル。コンボ側のSideDrawerPanel.tsxと同じ構造
// （常時開いたドロワー、選択中ノードがあれば編集フォーム、無ければヒント文）だが、
// 置き攻めは属性・ダメージ計算などコンボ専用の仕組みを持たないため、ラベル・メモ・
// OkizemeStatsEditorだけのシンプルな作りにしている。

import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useAppStore } from '../../store';
import { findNodeInOkizemeTrees } from '../../utils/okizemeTreeSearch';
import type { OkizemeNode, OkizemeStats, OkizemeTree } from '../../types';
import { DRAWER_WIDTH } from '../../pages/ComboTreePage.config';
import { TUTORIAL_CHARACTER_ID } from '../../data/tutorialCharacter';
import { OkizemeStatsEditor } from './OkizemeStatsEditor';
import AccordionSection from '../AccordionSection';

type Props = {
  characterId: string;
  okizemeTrees: OkizemeTree[];
  isOpen?: boolean;
};

export function OkizemeSideDrawerPanel({ characterId, okizemeTrees, isOpen = true }: Props) {
  const selectedNodeId = useAppStore((state) => state.selectedNodeId);
  const isGuest = useAppStore((state) => state.isGuest);
  const isReadOnly = isGuest && characterId !== TUTORIAL_CHARACTER_ID;
  const groupModeActive = useAppStore((state) => state.groupModeActive);

  const selectedInfo = findNodeInOkizemeTrees(okizemeTrees, selectedNodeId);

  return (
    <div style={{ ...styles.drawerWrapper, width: isOpen ? DRAWER_WIDTH : 0 }}>
      <aside
        style={{
          ...styles.drawer,
          transform: isOpen ? 'translateX(0)' : 'translateX(24px)',
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? undefined : 'none',
        }}
      >
        <div className="drawer-scroll" style={styles.body}>
          {groupModeActive ? (
            <OkizemeGroupModePanel characterId={characterId} okizemeTrees={okizemeTrees} />
          ) : selectedInfo ? (
            <OkizemeNodeEditor
              key={selectedInfo.node.id}
              characterId={characterId}
              treeId={selectedInfo.tree.id}
              node={selectedInfo.node}
              readOnly={isReadOnly}
            />
          ) : (
            <p style={styles.hint}>
              置き攻め木の中のノードをクリックすると、ここで編集や新しい択の追加ができます。
            </p>
          )}

          {!isReadOnly && !groupModeActive && (
            <NewOkizemeTreeSection characterId={characterId} startOpen={okizemeTrees.length === 0} />
          )}
        </div>
      </aside>
    </div>
  );
}

function OkizemeNodeEditor({
  characterId,
  treeId,
  node,
  readOnly,
}: {
  characterId: string;
  treeId: string;
  node: OkizemeNode;
  readOnly: boolean;
}) {
  const updateOkizemeNodeLabel = useAppStore((state) => state.updateOkizemeNodeLabel);
  const updateOkizemeNodeSpecialNote = useAppStore((state) => state.updateOkizemeNodeSpecialNote);
  const updateOkizemeNodeStats = useAppStore((state) => state.updateOkizemeNodeStats);
  const addOkizemeChildNode = useAppStore((state) => state.addOkizemeChildNode);
  const deleteOkizemeNode = useAppStore((state) => state.deleteOkizemeNode);
  const selectNode = useAppStore((state) => state.selectNode);
  const startGroupMode = useAppStore((state) => state.startGroupMode);
  const ungroupOkizemeNode = useAppStore((state) => state.ungroupOkizemeNode);
  const detachOkizemeNodeFromGroup = useAppStore((state) => state.detachOkizemeNodeFromGroup);
  const namedOkizemeGroups = useAppStore(
    (state) => state.characters.find((item) => item.id === characterId)?.namedOkizemeGroups ?? [],
  );
  const groupName = node.groupId
    ? (namedOkizemeGroups.find((group) => group.id === node.groupId)?.name ?? '（不明なグループ）')
    : null;

  const [labelDraft, setLabelDraft] = useState(node.label);
  const [noteDraft, setNoteDraft] = useState(node.specialNote);
  const [newChildLabel, setNewChildLabel] = useState('');

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <label style={styles.fieldLabel}>
        <span>名称</span>
        <input
          type="text"
          className="input-field"
          value={labelDraft}
          readOnly={readOnly}
          onChange={(event) => setLabelDraft(event.target.value)}
          onBlur={() => {
            if (labelDraft !== node.label) updateOkizemeNodeLabel(characterId, treeId, node.id, labelDraft);
          }}
        />
      </label>

      <label style={styles.fieldLabel}>
        <span>メモ</span>
        <textarea
          className="input-field"
          style={{ minHeight: 60, resize: 'vertical' }}
          value={noteDraft}
          readOnly={readOnly}
          onChange={(event) => setNoteDraft(event.target.value)}
          onBlur={() => {
            if (noteDraft !== node.specialNote) {
              updateOkizemeNodeSpecialNote(characterId, treeId, node.id, noteDraft);
            }
          }}
        />
      </label>

      <OkizemeStatsEditor
        stats={node.stats}
        readOnly={readOnly}
        onChange={(stats: OkizemeStats) => updateOkizemeNodeStats(characterId, treeId, node.id, stats)}
      />

      {!readOnly && (
        <div style={styles.sectionDivider} />
      )}

      {!readOnly &&
        (groupName ? (
          <div style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              グループ「{groupName}」の一員です
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-ghost"
                style={{ flex: 1 }}
                onClick={() => ungroupOkizemeNode(characterId, treeId, node.id)}
              >
                🔗 グループ化を解除（このまとまり全体）
              </button>
              <button
                type="button"
                className="btn-ghost"
                style={{ flex: 1 }}
                onClick={() => detachOkizemeNodeFromGroup(characterId, treeId, node.id)}
              >
                切り離す
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn-ghost" onClick={() => startGroupMode(node.id)}>
            🔗 ここからグループ化開始
          </button>
        ))}

      {!readOnly && (
        <div style={{ display: 'grid', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
            この後に続く択を追加
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="input-field"
              style={{ flex: 1 }}
              placeholder="例: 投げ、中足払い重ね"
              value={newChildLabel}
              onChange={(event) => setNewChildLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !newChildLabel.trim()) return;
                const newId = addOkizemeChildNode(characterId, treeId, node.id, newChildLabel);
                setNewChildLabel('');
                selectNode(newId);
              }}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={!newChildLabel.trim()}
              onClick={() => {
                const newId = addOkizemeChildNode(characterId, treeId, node.id, newChildLabel);
                setNewChildLabel('');
                selectNode(newId);
              }}
            >
              追加
            </button>
          </div>

          <button
            type="button"
            style={styles.dangerButton}
            onClick={() => {
              const ok = window.confirm(`「${node.label}」を削除しますか？（続く択もまとめて削除されます）`);
              if (ok) deleteOkizemeNode(characterId, treeId, node.id);
            }}
          >
            このノードを削除
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 置き攻め木のグループ化モードパネル。コンボ側のGroupModePanel（SideDrawerPanel.tsx）を
 * OkizemeNode向けに書き写したもの。差分はlabelOfの参照先・namedOkizemeGroups・
 * confirmOkizemeGroupSelectionだけ（2026-10-13ユーザー要望）
 */
function OkizemeGroupModePanel({
  characterId,
  okizemeTrees,
}: {
  characterId: string;
  okizemeTrees: OkizemeTree[];
}) {
  const groupModeAnchorId = useAppStore((state) => state.groupModeAnchorId);
  const groupSelectedIds = useAppStore((state) => state.groupSelectedIds);
  const groupModeRuns = useAppStore((state) => state.groupModeRuns);
  const addGroupModeRun = useAppStore((state) => state.addGroupModeRun);
  const removeGroupModeRun = useAppStore((state) => state.removeGroupModeRun);
  const cancelGroupMode = useAppStore((state) => state.cancelGroupMode);
  const confirmOkizemeGroupSelection = useAppStore((state) => state.confirmOkizemeGroupSelection);
  const namedOkizemeGroups = useAppStore(
    (state) => state.characters.find((item) => item.id === characterId)?.namedOkizemeGroups ?? [],
  );
  const [isOpen, setIsOpen] = useState(true);
  const [name, setName] = useState('');

  const labelOf = (nodeId: string) => findNodeInOkizemeTrees(okizemeTrees, nodeId)?.node.label ?? '?';

  const anchorNode = groupModeAnchorId ? findNodeInOkizemeTrees(okizemeTrees, groupModeAnchorId)?.node ?? null : null;
  const currentRunCount = groupModeAnchorId ? groupSelectedIds.length + 1 : 0;
  const totalCount =
    groupModeRuns.reduce((sum, run) => sum + run.selectedIds.length + 1, 0) + currentRunCount;

  const handleConfirm = () => {
    if (!name.trim()) return;
    confirmOkizemeGroupSelection(characterId, name);
    setName('');
  };

  return (
    <AccordionSection
      title="グループ化モード"
      icon="🔗"
      count={totalCount}
      isOpen={isOpen}
      onToggle={() => setIsOpen((open) => !open)}
    >
      <div style={{ display: 'grid', gap: 10 }}>
        {groupModeRuns.length > 0 && (
          <div style={{ display: 'grid', gap: 6 }}>
            <p style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-muted)' }}>登録済みの枝</p>
            {groupModeRuns.map((run, index) => {
              const endId = run.selectedIds[run.selectedIds.length - 1] ?? run.anchorId;
              const count = run.selectedIds.length + 1;
              return (
                <div key={`${run.anchorId}-${index}`} style={styles.runRow}>
                  <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                    {labelOf(run.anchorId)}
                    {endId !== run.anchorId ? ` → ${labelOf(endId)}` : ''}（{count}個）
                  </span>
                  <button
                    type="button"
                    title="この枝を取り消す"
                    style={styles.removeButton}
                    onClick={() => removeGroupModeRun(index)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {groupModeAnchorId ? (
          <>
            <p style={styles.hint}>
              「{anchorNode?.label}」から続く一本道の択をクリックして、まとめる範囲を選んでください
              （分岐がある択より先は選べません）。
            </p>

            <p style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-primary)' }}>
              現在の枝：{currentRunCount}個の択を選択中
            </p>

            <button type="button" className="btn-ghost justify-center" onClick={addGroupModeRun}>
              ＋ この枝を追加して次へ
            </button>
          </>
        ) : (
          <p style={styles.hint}>
            木の中で、次にまとめたい枝の始点になる択をクリックしてください
            （もう枝を追加しない場合は、そのまま下で名前を付けて確定できます）。
          </p>
        )}

        {namedOkizemeGroups.length > 0 && (
          <label style={styles.fieldLabel}>
            既存のグループ名から選ぶ
            <select
              className="input-field"
              style={styles.textInput}
              value=""
              onChange={(event) => {
                if (event.target.value) setName(event.target.value);
              }}
            >
              <option value="">（選択してください）</option>
              {namedOkizemeGroups.map((group) => (
                <option key={group.id} value={group.name}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label style={styles.fieldLabel}>
          グループ名（新規作成、または上で選んだ名前を使う）
          <input
            type="text"
            className="input-field"
            style={styles.textInput}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例: 後ろ投げ共通パターン"
          />
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn-primary justify-center"
            style={{ flex: 1 }}
            disabled={!name.trim() || totalCount === 0}
            onClick={handleConfirm}
          >
            グループ化を確定
          </button>
          <button type="button" style={styles.dangerButton} onClick={cancelGroupMode}>
            キャンセル
          </button>
        </div>
      </div>
    </AccordionSection>
  );
}

function NewOkizemeTreeSection({ characterId, startOpen }: { characterId: string; startOpen: boolean }) {
  const createOkizemeTree = useAppStore((state) => state.createOkizemeTree);
  const selectNode = useAppStore((state) => state.selectNode);
  const [isOpen, setIsOpen] = useState(startOpen);
  const [label, setLabel] = useState('');

  if (!isOpen) {
    return (
      <button type="button" className="btn-ghost" style={{ justifySelf: 'start' }} onClick={() => setIsOpen(true)}>
        ＋ 新しい置き攻め木を追加
      </button>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
        新しい置き攻め木
      </span>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          type="text"
          className="input-field"
          style={{ flex: 1 }}
          placeholder="例: 後ろ投げ"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !label.trim()) return;
            const treeId = createOkizemeTree(characterId, label);
            setLabel('');
            const tree = useAppStore
              .getState()
              .characters.find((c) => c.id === characterId)
              ?.okizemeTrees.find((t) => t.id === treeId);
            if (tree) selectNode(tree.root.id);
          }}
        />
        <button
          type="button"
          className="btn-primary"
          disabled={!label.trim()}
          onClick={() => {
            const treeId = createOkizemeTree(characterId, label);
            setLabel('');
            const tree = useAppStore
              .getState()
              .characters.find((c) => c.id === characterId)
              ?.okizemeTrees.find((t) => t.id === treeId);
            if (tree) selectNode(tree.root.id);
          }}
        >
          作成
        </button>
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  drawerWrapper: {
    flex: '0 0 auto',
    overflow: 'hidden',
    transition: 'width 0.24s ease',
    minHeight: 0,
    display: 'flex',
  },
  drawer: {
    flex: '0 0 auto',
    width: DRAWER_WIDTH,
    borderLeft: '1px solid var(--border)',
    background: 'var(--bg-surface)',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    transition: 'transform 0.24s ease, opacity 0.18s ease',
  },
  body: {
    flex: '1 1 auto',
    minHeight: 0,
    overflowY: 'auto',
    padding: 14,
    display: 'grid',
    gap: 16,
    alignContent: 'start',
  },
  hint: {
    fontSize: 12,
    lineHeight: 1.7,
    color: 'var(--text-muted)',
  },
  fieldLabel: {
    display: 'grid',
    gap: 4,
    fontSize: 12,
    color: 'var(--text-secondary)',
    fontWeight: 700,
    minWidth: 0,
  },
  sectionDivider: {
    borderTop: '1px solid var(--border)',
    margin: '4px 0',
  },
  dangerButton: {
    fontSize: 12,
    fontWeight: 700,
    padding: '8px 10px',
    borderRadius: 10,
    border: '1.5px solid var(--danger)',
    color: 'var(--danger)',
    background: 'transparent',
  },
  textInput: {
    fontSize: 12,
    padding: '8px 10px',
  },
  runRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: '6px 8px',
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--bg-elevated)',
  },
  removeButton: {
    flex: '0 0 auto',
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
};
