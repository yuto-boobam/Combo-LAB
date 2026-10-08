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
