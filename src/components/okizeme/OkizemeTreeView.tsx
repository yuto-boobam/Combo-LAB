// src/components/okizeme/OkizemeTreeView.tsx
// 置き攻め木（キャラクター横断の共有ライブラリ）の表示・編集画面本体。
// ComboTreePage.tsxの木構造キャンバス（computeTreeLayout + ConnectionsOverlay、
// ズームのscale transform、サイドドロワーの開閉）と同じ考え方で作る。ヘッダー・
// ズーム状態・ドロワー開閉状態はComboTreePage側から渡され、コンボ表示と共通
// （2026-10-09ユーザー指摘：木の中身（キャンバス・ドロワーの中の編集フォーム）だけが
// 変わる見た目にしたい）。名前付きグループ機能はコンボ側と同じ考え方で実装している
// （2026-10-13ユーザー要望）。コピー/グループ化モード・パン（ドラッグでの画面移動）・
// 開閉アニメーションなど、それ以外のコンボ側の高度な機能は引き続き持たないシンプルな作り。
// 1キャラが複数の置き攻め木を持てるが、コンボのように全木を縦に並べて同時表示はせず、
// タブで1本だけを選んで表示する（置き攻め木はコンボほど多数にならない想定のため）。

import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useAppStore } from '../../store';
import type { NamedComboGroup, OkizemeNode, OkizemeTree } from '../../types';
import {
  computeTreeLayout,
  useNodeHeights,
  ConnectionsOverlay,
  buildOkizemeGroupView,
  type TreeColumn,
} from '../../lib/tree';
import { TREE_LAYOUT_CONFIG, CANVAS_PADDING, DRAWER_WIDTH } from '../../pages/ComboTreePage.config';
import { okizemeNodeWidthFor } from '../../utils/okizemeNodeSizing';
import { GROUP_PILL_WIDTH } from '../../utils/nodeSizing';
import { findNodeInOkizemeTrees } from '../../utils/okizemeTreeSearch';
import { OkizemeNodeCircle } from './OkizemeNodeCircle';
import { OkizemeSideDrawerPanel } from './OkizemeSideDrawerPanel';
import { GroupPillNode } from '../GroupPillNode';

/** 木を辿って、ノードIDごとのラベル実測幅を集める（computeTreeLayoutのwidths引数用）。
 * pillIdsに含まれるノードは折りたたみピル表示になるため、GROUP_PILL_WIDTH（固定幅）を使う
 * （ComboTreePage.tsxのcollectNodeWidthsと同じ考え方） */
function collectOkizemeNodeWidths(
  node: OkizemeNode,
  widths: Record<string, number>,
  pillIds?: Set<string>,
): void {
  widths[node.id] = pillIds?.has(node.id) ? GROUP_PILL_WIDTH : okizemeNodeWidthFor(node);
  for (const child of node.children) collectOkizemeNodeWidths(child, widths, pillIds);
}

const EMPTY_COLLAPSED_SET = new Set<string>();

type Props = {
  characterId: string;
  okizemeTrees: OkizemeTree[];
  namedOkizemeGroups: NamedComboGroup[];
  isReadOnly: boolean;
  zoom: number;
  isDrawerOpen: boolean;
};

export function OkizemeTreeView({
  characterId,
  okizemeTrees,
  namedOkizemeGroups,
  isReadOnly,
  zoom,
  isDrawerOpen,
}: Props) {
  const selectedNodeId = useAppStore((state) => state.selectedNodeId);
  const selectNode = useAppStore((state) => state.selectNode);
  const moveOkizemeTree = useAppStore((state) => state.moveOkizemeTree);
  const deleteOkizemeTree = useAppStore((state) => state.deleteOkizemeTree);
  const renameOkizemeTree = useAppStore((state) => state.renameOkizemeTree);
  const groupModeActive = useAppStore((state) => state.groupModeActive);
  const groupModeAnchorId = useAppStore((state) => state.groupModeAnchorId);
  const groupSelectedIds = useAppStore((state) => state.groupSelectedIds);
  const setGroupModeAnchor = useAppStore((state) => state.setGroupModeAnchor);
  const setGroupSelectedIds = useAppStore((state) => state.setGroupSelectedIds);
  const expandedGroupIds = useAppStore((state) => state.expandedGroupIds);
  const toggleOkizemeGroupExpanded = useAppStore((state) => state.toggleOkizemeGroupExpanded);

  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(okizemeTrees[0]?.id ?? null);
  const selectedTree = okizemeTrees.find((tree) => tree.id === selectedTreeId) ?? okizemeTrees[0] ?? null;

  const nodeHeights = useNodeHeights(1, 'node-');

  const groupNameById = useMemo(
    () => new Map(namedOkizemeGroups.map((group) => [group.id, group.name])),
    [namedOkizemeGroups],
  );
  const expandedGroupSet = useMemo(() => new Set(expandedGroupIds), [expandedGroupIds]);

  // ── グループ化モード: 起点から分岐のない一本道だけが選択候補になる
  // （ComboTreePage.tsxと同じ考え方。木をまたいで選べるようokizemeTrees全体から探す）
  const groupChainIds = useMemo(() => {
    if (!groupModeAnchorId) return null;

    const anchorNode = findNodeInOkizemeTrees(okizemeTrees, groupModeAnchorId)?.node ?? null;
    if (!anchorNode) return null;

    const chain: string[] = [];
    let cursor: OkizemeNode | null = anchorNode;
    while (cursor) {
      chain.push(cursor.id);
      cursor = cursor.children.length === 1 ? cursor.children[0] : null;
    }
    return chain;
  }, [okizemeTrees, groupModeAnchorId]);

  const groupCandidateIds = useMemo(
    () => (groupChainIds ? new Set(groupChainIds) : null),
    [groupChainIds],
  );
  const groupSelectedSet = useMemo(() => new Set(groupSelectedIds), [groupSelectedIds]);

  const handleNodeClick = (nodeId: string) => {
    if (groupModeActive) {
      if (!groupModeAnchorId) {
        setGroupModeAnchor(nodeId);
        return;
      }
      if (groupChainIds && groupModeAnchorId !== nodeId && groupCandidateIds?.has(nodeId)) {
        const index = groupChainIds.indexOf(nodeId);
        setGroupSelectedIds(groupChainIds.slice(1, index + 1));
      }
      return;
    }
    selectNode(nodeId);
  };

  const { layout, columns, pillMetaById, expandedGroupStartMetaById } = useMemo(() => {
    if (!selectedTree) {
      return {
        layout: { positions: new Map(), dropZones: [], width: 0, height: 0 },
        columns: [] as TreeColumn<OkizemeNode>[],
        pillMetaById: new Map(),
        expandedGroupStartMetaById: new Map(),
      };
    }

    const { viewRoot, pillMetaById, expandedGroupStartMetaById } = buildOkizemeGroupView(
      selectedTree.root,
      groupNameById,
      expandedGroupSet,
    );

    const nodeWidths: Record<string, number> = {};
    collectOkizemeNodeWidths(viewRoot, nodeWidths, new Set(pillMetaById.keys()));
    const layout = computeTreeLayout(
      viewRoot,
      EMPTY_COLLAPSED_SET,
      nodeHeights,
      TREE_LAYOUT_CONFIG,
      nodeWidths,
    );

    const columns: TreeColumn<OkizemeNode>[] = [];
    const visit = (node: OkizemeNode, depth: number) => {
      if (node.children.length === 0) return;
      columns.push({ parentId: node.id, nodes: node.children, depth });
      for (const child of node.children) visit(child, depth + 1);
    };
    visit(viewRoot, 0);

    return { layout, columns, pillMetaById, expandedGroupStartMetaById };
  }, [selectedTree, nodeHeights, groupNameById, expandedGroupSet]);

  return (
    <div className="flex-1 flex overflow-hidden">
      <div className="flex-1 overflow-auto" style={{ position: 'relative' }}>
        {okizemeTrees.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center gap-4 h-full"
            style={{ padding: '0 24px' }}
          >
            <div className="text-6xl">🛡️</div>
            <p style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
              まだ置き攻め木がありません。右のパネルから新しい木を作成しましょう。
            </p>
          </div>
        ) : (
          <>
            <TreeTabs
              trees={okizemeTrees}
              selectedTreeId={selectedTree?.id ?? null}
              onSelect={setSelectedTreeId}
              onMove={isReadOnly ? undefined : (treeId, dir) => moveOkizemeTree(characterId, treeId, dir)}
              onDelete={
                isReadOnly
                  ? undefined
                  : (treeId, label) => {
                      const ok = window.confirm(`「${label}」を削除しますか？`);
                      if (ok) deleteOkizemeTree(characterId, treeId);
                    }
              }
              onRename={
                isReadOnly ? undefined : (treeId, label) => renameOkizemeTree(characterId, treeId, label)
              }
            />

            {selectedTree && (
              <div
                style={{
                  position: 'relative',
                  width: (layout.width + CANVAS_PADDING * 2 + DRAWER_WIDTH) * zoom,
                  height: (layout.height + CANVAS_PADDING * 2) * zoom,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: layout.width + CANVAS_PADDING * 2 + DRAWER_WIDTH,
                    height: layout.height + CANVAS_PADDING * 2,
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <ConnectionsOverlay columns={columns} zoom={zoom} layout={layout} />

                  {(() => {
                    const rootId = selectedTree.root.id;
                    const rootPos = layout.positions.get(rootId);
                    if (!rootPos) return null;
                    const rootPillMeta = pillMetaById.get(rootId);
                    return (
                      <PositionedNode
                        x={rootPos.x}
                        y={rootPos.y}
                        width={rootPillMeta ? GROUP_PILL_WIDTH : okizemeNodeWidthFor(selectedTree.root)}
                      >
                        {rootPillMeta ? (
                          <GroupPillNode
                            id={rootId}
                            groupName={rootPillMeta.groupName}
                            memberCount={rootPillMeta.memberIds.length}
                            onExpand={() => toggleOkizemeGroupExpanded(rootId)}
                            readOnly={isReadOnly}
                            isDisabledByOtherMode={groupModeActive}
                          />
                        ) : (
                          <OkizemeNodeCircle
                            node={selectedTree.root}
                            isSelected={selectedNodeId === rootId}
                            onClick={() => handleNodeClick(rootId)}
                            isGroupModeActive={groupModeActive && groupModeAnchorId !== null}
                            isGroupAnchor={groupModeAnchorId === rootId}
                            isGroupCandidate={groupCandidateIds?.has(rootId) ?? false}
                            isGroupSelected={groupSelectedSet.has(rootId)}
                            groupBadge={
                              expandedGroupStartMetaById.has(rootId)
                                ? {
                                    groupName: expandedGroupStartMetaById.get(rootId)!.groupName,
                                    onCollapse: () => toggleOkizemeGroupExpanded(rootId),
                                  }
                                : undefined
                            }
                          />
                        )}
                      </PositionedNode>
                    );
                  })()}

                  {columns.flatMap((column) =>
                    column.nodes.map((node) => {
                      const pos = layout.positions.get(node.id);
                      if (!pos) return null;
                      const pillMeta = pillMetaById.get(node.id);
                      return (
                        <PositionedNode
                          key={node.id}
                          x={pos.x}
                          y={pos.y}
                          width={pillMeta ? GROUP_PILL_WIDTH : okizemeNodeWidthFor(node)}
                        >
                          {pillMeta ? (
                            <GroupPillNode
                              id={node.id}
                              groupName={pillMeta.groupName}
                              memberCount={pillMeta.memberIds.length}
                              onExpand={() => toggleOkizemeGroupExpanded(node.id)}
                              readOnly={isReadOnly}
                              isDisabledByOtherMode={groupModeActive}
                            />
                          ) : (
                            <OkizemeNodeCircle
                              node={node}
                              isSelected={selectedNodeId === node.id}
                              onClick={() => handleNodeClick(node.id)}
                              isGroupModeActive={groupModeActive && groupModeAnchorId !== null}
                              isGroupAnchor={groupModeAnchorId === node.id}
                              isGroupCandidate={groupCandidateIds?.has(node.id) ?? false}
                              isGroupSelected={groupSelectedSet.has(node.id)}
                              groupBadge={
                                expandedGroupStartMetaById.has(node.id)
                                  ? {
                                      groupName: expandedGroupStartMetaById.get(node.id)!.groupName,
                                      onCollapse: () => toggleOkizemeGroupExpanded(node.id),
                                    }
                                  : undefined
                              }
                            />
                          )}
                        </PositionedNode>
                      );
                    }),
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <OkizemeSideDrawerPanel characterId={characterId} okizemeTrees={okizemeTrees} isOpen={isDrawerOpen} />
    </div>
  );
}

function PositionedNode({
  x,
  y,
  width,
  children,
}: {
  x: number;
  y: number;
  width: number;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: CANVAS_PADDING,
        top: CANVAS_PADDING,
        width,
        transform: `translate(${x}px, ${y}px)`,
      }}
    >
      {children}
    </div>
  );
}

function TreeTabs({
  trees,
  selectedTreeId,
  onSelect,
  onMove,
  onDelete,
  onRename,
}: {
  trees: OkizemeTree[];
  selectedTreeId: string | null;
  onSelect: (treeId: string) => void;
  onMove?: (treeId: string, direction: 'up' | 'down') => void;
  onDelete?: (treeId: string, label: string) => void;
  onRename?: (treeId: string, label: string) => void;
}) {
  return (
    <div style={styles.tabRow}>
      {trees.map((tree, index) => (
        <div
          key={tree.id}
          style={{
            ...styles.tab,
            borderColor: tree.id === selectedTreeId ? 'var(--accent)' : 'var(--border)',
            background: tree.id === selectedTreeId ? 'var(--accent)' : 'var(--bg-surface)',
            color: tree.id === selectedTreeId ? '#fff' : 'var(--text-primary)',
          }}
        >
          <button
            type="button"
            onClick={() => onSelect(tree.id)}
            onDoubleClick={() => {
              if (!onRename) return;
              const next = window.prompt('木の名前を変更', tree.label);
              if (next !== null) onRename(tree.id, next);
            }}
            style={styles.tabLabel}
            title="ダブルクリックで名前を変更"
          >
            {tree.label}
          </button>
          {onMove && (
            <>
              <button
                type="button"
                style={styles.tabIconButton}
                disabled={index === 0}
                onClick={() => onMove(tree.id, 'up')}
              >
                ↑
              </button>
              <button
                type="button"
                style={styles.tabIconButton}
                disabled={index === trees.length - 1}
                onClick={() => onMove(tree.id, 'down')}
              >
                ↓
              </button>
            </>
          )}
          {onDelete && (
            <button type="button" style={styles.tabIconButton} onClick={() => onDelete(tree.id, tree.label)}>
              ✕
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  tabRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    padding: CANVAS_PADDING,
    paddingBottom: 0,
  },
  tab: {
    display: 'flex',
    alignItems: 'center',
    gap: 2,
    borderRadius: 10,
    border: '1.5px solid var(--border)',
    overflow: 'hidden',
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: 700,
    padding: '6px 10px',
  },
  tabIconButton: {
    fontSize: 11,
    padding: '6px 8px',
    color: 'inherit',
    opacity: 0.8,
  },
};
