// src/lib/tree/okizemeGroupView.ts
// 置き攻め木の「共通の分岐をグループとして折りたたむ」機能の表示変換。
// groupView.ts（コンボ木向け）のOkizemeNode版。ロジックは完全に同一で、型だけ置き換えた
// 並行実装（このセッションのokizeme機能は一貫してこの方式を取っている。既存のコンボ側の
// groupView.tsを汎用化せず、動作中のコンボ機能に影響を与えないようにするため。
// 2026-10-13ユーザー要望）。

import type { OkizemeNode } from '../../types';

export type OkizemeGroupPillMeta = {
  groupId: string;
  groupName: string;
  /** 区間内の実ノードID（先頭→末尾の順）。長さ1以上 */
  memberIds: string[];
};

export type OkizemeGroupView = {
  viewRoot: OkizemeNode;
  /** ピルとして描画すべきノードID（=区間先頭の実ID）→メタ情報 */
  pillMetaById: Map<string, OkizemeGroupPillMeta>;
  /** 展開表示中の区間について、先頭ノードID→メタ情報（「折りたたむ」バッジの表示に使う） */
  expandedGroupStartMetaById: Map<string, OkizemeGroupPillMeta>;
};

/** node から続く同じgroupIdの連結された部分木全体を辿り、区間のメンバーID一覧と、
 * 区間の外に出た子ノード（分岐していれば複数になり得る）を返す */
export function collectOkizemeGroupChain(
  node: OkizemeNode,
  groupId: string,
): { memberIds: string[]; boundaryChildren: OkizemeNode[] } {
  const memberIds: string[] = [];
  const boundaryChildren: OkizemeNode[] = [];

  const visit = (current: OkizemeNode) => {
    memberIds.push(current.id);
    current.children.forEach((child) => {
      if (child.groupId === groupId) {
        visit(child);
      } else {
        boundaryChildren.push(child);
      }
    });
  };

  visit(node);
  return { memberIds, boundaryChildren };
}

export function buildOkizemeGroupView(
  root: OkizemeNode,
  groupNameById: Map<string, string>,
  expandedGroupIds: Set<string>,
): OkizemeGroupView {
  const pillMetaById = new Map<string, OkizemeGroupPillMeta>();
  const expandedGroupStartMetaById = new Map<string, OkizemeGroupPillMeta>();

  const transform = (node: OkizemeNode, parentGroupId: string | undefined): OkizemeNode => {
    const startsNewGroup = Boolean(node.groupId) && node.groupId !== parentGroupId;

    if (startsNewGroup) {
      const groupId = node.groupId as string;
      const { memberIds, boundaryChildren } = collectOkizemeGroupChain(node, groupId);
      const meta: OkizemeGroupPillMeta = {
        groupId,
        groupName: groupNameById.get(groupId) ?? '(不明なグループ)',
        memberIds,
      };

      if (!expandedGroupIds.has(node.id)) {
        pillMetaById.set(node.id, meta);

        return {
          ...node,
          children: boundaryChildren.map((child) => transform(child, undefined)),
        };
      }

      expandedGroupStartMetaById.set(node.id, meta);
    }

    return {
      ...node,
      children: node.children.map((child) => transform(child, node.groupId)),
    };
  };

  return { viewRoot: transform(root, undefined), pillMetaById, expandedGroupStartMetaById };
}
