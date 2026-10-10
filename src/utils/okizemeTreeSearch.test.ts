// src/utils/okizemeTreeSearch.test.ts
import { describe, expect, it } from 'vitest';
import { flattenOkizemeTree } from './okizemeTreeSearch';
import type { OkizemeNode, OkizemeTree } from '../types';

function makeNode(id: string, label: string, children: OkizemeNode[] = []): OkizemeNode {
  return {
    id,
    label,
    specialNote: '',
    stats: { requiredPlusFrame: null, position: null, evaluationRating: null },
    createdBy: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    children,
  };
}

describe('flattenOkizemeTree', () => {
  it('root単体の木は1件だけ返し、pathLabelはroot.labelそのもの', () => {
    const tree: OkizemeTree = { id: 't1', label: '後ろ投げ', root: makeNode('root', '後ろ投げ') };

    const flattened = flattenOkizemeTree(tree);

    expect(flattened).toHaveLength(1);
    expect(flattened[0]).toEqual({ node: tree.root, pathLabel: '後ろ投げ' });
  });

  it('root→子2件→孫1件を、DFS（親→子）の順でパンくず付きフラット化する', () => {
    const grandchild = makeNode('gc', '中足払い重ね');
    const child1 = makeNode('c1', '投げ', [grandchild]);
    const child2 = makeNode('c2', '中段');
    const root = makeNode('root', '後ろ投げ', [child1, child2]);
    const tree: OkizemeTree = { id: 't1', label: '後ろ投げ', root };

    const flattened = flattenOkizemeTree(tree);

    expect(flattened.map((entry) => entry.node.id)).toEqual(['root', 'c1', 'gc', 'c2']);
    expect(flattened.map((entry) => entry.pathLabel)).toEqual([
      '後ろ投げ',
      '後ろ投げ → 投げ',
      '後ろ投げ → 投げ → 中足払い重ね',
      '後ろ投げ → 中段',
    ]);
  });
});
