// src/components/okizeme/OkizemeTreeView.tsx
// 置き攻め木（キャラクター横断の共有ライブラリ）の表示・編集画面本体。
// ComboTreePage.tsxの木構造キャンバス（computeTreeLayout + ConnectionsOverlay、
// ズームのscale transform、サイドドロワーの開閉）と同じ考え方で作る。ヘッダー・
// ズーム状態・ドロワー開閉状態はComboTreePage側から渡され、コンボ表示と共通
// （2026-10-09ユーザー指摘：木の中身（キャンバス・ドロワーの中の編集フォーム）だけが
// 変わる見た目にしたい）。名前付きグループ・コピー/グループ化モード・パン（ドラッグでの
// 画面移動）・開閉アニメーションなどコンボ側の高度な機能は持たないシンプルな作り
// （Phase 1のスコープ）。1キャラが複数の置き攻め木を持てるが、コンボのように全木を
// 縦に並べて同時表示はせず、タブで1本だけを選んで表示する（置き攻め木はコンボほど
// 多数にならない想定のため）。

import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useAppStore } from '../../store';
import type { OkizemeNode, OkizemeTree } from '../../types';
import {
  computeTreeLayout,
  useNodeHeights,
  ConnectionsOverlay,
  type TreeColumn,
} from '../../lib/tree';
import { TREE_LAYOUT_CONFIG, CANVAS_PADDING, DRAWER_WIDTH } from '../../pages/ComboTreePage.config';
import { okizemeNodeWidthFor } from '../../utils/okizemeNodeSizing';
import { OkizemeNodeCircle } from './OkizemeNodeCircle';
import { OkizemeSideDrawerPanel } from './OkizemeSideDrawerPanel';

/** 木を辿って、ノードIDごとのラベル実測幅を集める（computeTreeLayoutのwidths引数用） */
function collectOkizemeNodeWidths(node: OkizemeNode, widths: Record<string, number>): void {
  widths[node.id] = okizemeNodeWidthFor(node);
  for (const child of node.children) collectOkizemeNodeWidths(child, widths);
}

const EMPTY_COLLAPSED_SET = new Set<string>();

type Props = {
  characterId: string;
  okizemeTrees: OkizemeTree[];
  isReadOnly: boolean;
  zoom: number;
  isDrawerOpen: boolean;
};

export function OkizemeTreeView({ characterId, okizemeTrees, isReadOnly, zoom, isDrawerOpen }: Props) {
  const selectedNodeId = useAppStore((state) => state.selectedNodeId);
  const selectNode = useAppStore((state) => state.selectNode);
  const moveOkizemeTree = useAppStore((state) => state.moveOkizemeTree);
  const deleteOkizemeTree = useAppStore((state) => state.deleteOkizemeTree);
  const renameOkizemeTree = useAppStore((state) => state.renameOkizemeTree);

  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(okizemeTrees[0]?.id ?? null);
  const selectedTree = okizemeTrees.find((tree) => tree.id === selectedTreeId) ?? okizemeTrees[0] ?? null;

  const nodeHeights = useNodeHeights(1, 'node-');

  const { layout, columns } = useMemo(() => {
    if (!selectedTree) {
      return { layout: { positions: new Map(), dropZones: [], width: 0, height: 0 }, columns: [] as TreeColumn<OkizemeNode>[] };
    }

    const nodeWidths: Record<string, number> = {};
    collectOkizemeNodeWidths(selectedTree.root, nodeWidths);
    const layout = computeTreeLayout(
      selectedTree.root,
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
    visit(selectedTree.root, 0);

    return { layout, columns };
  }, [selectedTree, nodeHeights]);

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
                    const rootPos = layout.positions.get(selectedTree.root.id);
                    if (!rootPos) return null;
                    return (
                      <PositionedNode x={rootPos.x} y={rootPos.y} width={okizemeNodeWidthFor(selectedTree.root)}>
                        <OkizemeNodeCircle
                          node={selectedTree.root}
                          isSelected={selectedNodeId === selectedTree.root.id}
                          onClick={() => selectNode(selectedTree.root.id)}
                        />
                      </PositionedNode>
                    );
                  })()}

                  {columns.flatMap((column) =>
                    column.nodes.map((node) => {
                      const pos = layout.positions.get(node.id);
                      if (!pos) return null;
                      return (
                        <PositionedNode key={node.id} x={pos.x} y={pos.y} width={okizemeNodeWidthFor(node)}>
                          <OkizemeNodeCircle
                            node={node}
                            isSelected={selectedNodeId === node.id}
                            onClick={() => selectNode(node.id)}
                          />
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
