// src/utils/okizemeNodeSizing.ts
// 置き攻めノードの幅計算。src/utils/nodeSizing.tsのnodeWidthFor（MoveNode専用）と同じ
// 考え方で、ラベルの実際の長さに応じて幅を可変させる（2026-10-09ユーザー指摘：
// 置き攻めのスペースの作り方がコンボと違ってしまっていた。基本的なつくりはコンボと
// 揃える）。置き攻めノードは属性バッジ・特殊記入ぶんの追加幅を持たないため、
// estimateNodeWidthForLabelの結果をそのまま使うだけで済む

import type { OkizemeNode } from '../types';
import { estimateNodeWidthForLabel } from './nodeSizing';

export function okizemeNodeWidthFor(node: Pick<OkizemeNode, 'label'>): number {
  return estimateNodeWidthForLabel(node.label);
}
