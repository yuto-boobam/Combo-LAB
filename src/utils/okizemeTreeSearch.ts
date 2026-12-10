// src/utils/okizemeTreeSearch.ts
// 複数の置き攻め木（森）をまたいでノードを探すための小さなヘルパー。
// comboTreeSearch.tsのfindNodeInComboTreesと同じ考え方（ノードIDはキャラ内で一意なので、
// 木を特定せずにIDだけで検索できる）。

import { findNode } from '../lib/tree';
import type { OkizemeNode, OkizemeTree } from '../types';

/** ノードIDから、それがどの置き攻め木に属するかとノード本体を探す */
export function findNodeInOkizemeTrees(
  okizemeTrees: OkizemeTree[],
  nodeId: string | null,
): { tree: OkizemeTree; node: OkizemeNode } | null {
  if (!nodeId) return null;

  for (const tree of okizemeTrees) {
    const node = findNode(tree.root, nodeId);
    if (node) return { tree, node };
  }
  return null;
}

export type FlattenedOkizemeNode = { node: OkizemeNode; pathLabel: string };

/**
 * 1本の置き攻め木を、root→各ノードの「パンくず文字列」付きフラットリストに展開する
 * （DFS、親→子の順）。pathLabelはroot.labelから始まり、子孫へ進むごとに" → "で連結する
 * （例: ルート自身="後ろ投げ"、孫="後ろ投げ → 投げ → 中足払い重ね"）。
 * ルート自身も1件として含む（ルート単体しか無い木も選択できるようにするため。
 * 2026-10-09ユーザー要望：コンボ木側から置き攻めライブラリの1ノードを選べるピッカー用）
 */
export function flattenOkizemeTree(tree: OkizemeTree): FlattenedOkizemeNode[] {
  const result: FlattenedOkizemeNode[] = [];

  const walk = (node: OkizemeNode, pathLabels: string[]) => {
    const nextPath = [...pathLabels, node.label];
    result.push({ node, pathLabel: nextPath.join(' → ') });
    node.children.forEach((child) => walk(child, nextPath));
  };

  walk(tree.root, []);
  return result;
}
